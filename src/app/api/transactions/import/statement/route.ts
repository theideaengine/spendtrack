import { NextRequest, NextResponse } from "next/server";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { loadRules } from "@/lib/rules";
import { evaluateRules } from "@/lib/rule-engine";
import { categoriseSlug, slugToCategoryId } from "@/lib/categorise";
import { checkTotals, importBlock, type Validation } from "@/lib/reconcile";
import { tr } from "@/lib/i18n";

/**
 * Parse an uploaded BANK STATEMENT (PDF, or a bank's own CSV export) into
 * reviewable rows, the way the CLI pipeline does — same parsers, same
 * reconciliation against the statement's printed totals.
 *
 * The file goes to the parser sidecar (Python; `scripts/statement_service.py`),
 * which detects the bank and returns signed rows plus a validation verdict. This
 * route adds the category guess (learned merchant rules first, then the shared
 * keyword map) and hands the result to the review table. Writes nothing — the
 * client commits via POST /api/transactions/import.
 *
 * A statement that prints totals or a running balance and does not match them is
 * refused here with 422 and no rows, so the review table never shows them. (The commit
 * route takes the rows the user reviewed and cannot know which file they came from.) The totals are compared again in whole cents from the rows themselves; the
 * parser's own verdict is not trusted on its own.
 */
// 15471 = the parser's port in docker-compose.dev.yml.
// Only `npm run dev` on the host ever uses this default; compose sets PARSER_URL.
const PARSER_URL = process.env.PARSER_URL || "http://127.0.0.1:15471";
const MAX_BYTES = 25 * 1024 * 1024;

interface ParserRow {
  Date: string;
  Merchant: string;
  Amount: number;
  Currency?: string;
  Source?: string;
  /** Only set by the Trading 212 reader, which knows its own conventions. */
  Category?: string;
}

interface ParserResponse {
  format: string | null;
  label: string | null;
  account: string | null;
  rows?: ParserRow[];
  validation?: Validation;
  warnings?: string[];
  fallback?: string;
  error?: string;
  hint?: string;
  source?: string;
}

export async function POST(request: NextRequest) {
  const userId = await requireUserId();
  if (!userId) {
    return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  }

  // Refuse on the declared size BEFORE buffering: formData() reads the whole body
  // into memory first, so the size check below only ran after the damage was done.
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > MAX_BYTES + 1024 * 1024) {
    return NextResponse.json({ error: tr("File too large (25MB max)") }, { status: 413 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: tr("Expected a file upload") }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: tr("No file provided") }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: tr("File too large (25MB max)") }, { status: 413 });
  }

  const upstream = new FormData();
  upstream.append("file", file, file.name);

  let res: Response;
  try {
    res = await fetch(`${PARSER_URL}/parse`, {
      method: "POST",
      headers: { "X-Parser-Token": process.env.PARSER_TOKEN ?? "" },
      body: upstream,
      signal: AbortSignal.timeout(120_000),
    });
  } catch (e) {
    logError("statement parser not reachable", { route: "/api/transactions/import/statement", err: e });
    return NextResponse.json(
      {
        error: tr("The statement parser is not reachable."),
        hint: "Start it with: docker compose up -d parser"
      },
      { status: 503 },
    );
  }

  let data: ParserResponse;
  try {
    data = (await res.json()) as ParserResponse;
  } catch (e) {
    // A non-JSON body (uvicorn's plain-text 500, a connection dropped mid-body)
    // must land here with a hint, not escape as a bare Next 500.
    logError("parser answered with something unreadable", { route: "/api/transactions/import/statement", err: e });
    return NextResponse.json(
      {
        error: tr("The statement parser returned an unreadable response."),
        hint: "Check its logs: docker compose logs parser"
      },
      { status: 502 },
    );
  }
  if (!res.ok) {
    // Pass the parser's own diagnosis through verbatim. "0 transactions parsed"
    // is an error there and must stay an error here — a statement that reads as
    // empty is a parser failure, never a quiet success.
    return NextResponse.json(data, { status: res.status });
  }

  // Not a bank export. "generic-csv" → the app's own column mapper; "receipt" →
  // a one-page invoice that should go to the vision model instead. The parser
  // only says "receipt" for a document too short to be a statement, so an
  // unparseable statement still fails loudly rather than being read as one row.
  if (data.fallback) {
    return NextResponse.json({ ...data, rows: [] });
  }

  const verdict = checkTotals(data.rows ?? [], data.validation);
  const block = importBlock(verdict);
  if (block) {
    return NextResponse.json(
      { error: block, blocked: true, format: data.format, label: data.label, account: data.account, validation: verdict, warnings: data.warnings ?? [], source: data.source ?? file.name, rows: [] },
      { status: 422 },
    );
  }

  // A zero-amount line (a free fee row, a 7.77 reversal) is not a transaction, and ImportCommitSchema
  // refuses amount 0 — one such row made the whole commit answer 400.
  const parserRows = (data.rows ?? []).filter((r) => Number.isFinite(Number(r.Amount)) && Number(r.Amount) !== 0);

  const [rules, categories] = await Promise.all([
    loadRules(userId),
    prisma.category.findMany({
      where: { userId, isArchived: false },
      select: { id: true, name: true, defaultKey: true },
    }),
  ]);

  const rows = parserRows.map((r) => {
    const amount = Number(r.Amount);
    const merchant = (r.Merchant || "(unknown)").slice(0, 200);
    const type = amount < 0 ? ("EXPENSE" as const) : ("INCOME" as const);
    const currency = (r.Currency || "EUR").toUpperCase();
    // The parser's own Category outranks everything: only the Trading 212 reader
    // sets one, and it KNOWS deposits/buys/sells are internal movement. A learned
    // rule must not win here, or a rule containing "deposit" could file a broker deposit as spend.
    // Then a learned rule (the user's explicit decision), then the keyword map.
    const suggested =
      (r.Category ? slugToCategoryId(r.Category, categories) : null) ??
      evaluateRules({ merchant, amount: Math.abs(amount), type, accountId: data.account ?? null, currency }, rules).categoryId ??
      slugToCategoryId(categoriseSlug(merchant), categories);
    return {
      date: r.Date,
      merchant,
      amount: Math.abs(amount),
      currency,
      type,
      rawCategory: null,
      note: null,
      source: r.Source ?? data.source ?? null,
      suggestedCategoryId: suggested,
    };
  });

  return NextResponse.json({
    format: data.format,
    label: data.label,
    account: data.account,
    validation: verdict ?? null,
    warnings: data.warnings ?? [],
    source: data.source ?? file.name,
    rows,
  });
}
