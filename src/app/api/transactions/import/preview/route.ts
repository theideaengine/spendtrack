import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { parseCsv } from "@/lib/csv";
import { loadRules } from "@/lib/rules";
import { evaluateRules } from "@/lib/rule-engine";
import { IMPORT_PREVIEW_MAX_CHARS, ImportPreviewSchema } from "@/lib/validators";
import { mainCurrency } from "@/lib/currency";
import { loadMainCurrency } from "@/lib/fx";
import { tr } from "@/lib/i18n";

/**
 * Parse an uploaded CSV and return reviewable rows with a best-guess category
 * for each (from learned merchant rules, falling back to a name match on the
 * file's own category column). Does NOT write anything — the client reviews,
 * then commits via POST /api/transactions/import.
 */
export async function POST(request: NextRequest) {
  const userId = await requireUserId();
  if (!userId) {
    return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: tr("Invalid JSON body") }, { status: 400 });
  }

  // Validated through the schema like every other body. The two refusals keep the
  // wording and status codes the import dialog already shows (413 for size).
  const checked = ImportPreviewSchema.safeParse(body);
  if (!checked.success) {
    const raw = (body as { csv?: unknown } | null)?.csv;
    if (typeof raw === "string" && raw.length > IMPORT_PREVIEW_MAX_CHARS) {
      return NextResponse.json({ error: tr("File too large (2MB max)") }, { status: 413 });
    }
    return NextResponse.json({ error: tr("No CSV provided") }, { status: 400 });
  }
  const { csv, options } = checked.data;

  const parsed = parseCsv(csv, options);
  const detected = {
    delimiter: parsed.delimiter,
    headers: parsed.headers,
    mapping: parsed.mapping,
    sample: parsed.sample,
    dateOrder: parsed.dateOrder,
    dateUnsure: parsed.dateUnsure,
    decimal: parsed.decimal,
  };
  if (parsed.rows.length === 0) {
    return NextResponse.json(
      {
        error:
          parsed.headers.length > 1
            ? tr("The columns of this file were not recognised. Choose them below.")
            : tr("This does not look like a CSV file with transactions."),
        detected,
        skippedRows: parsed.skippedRows,
      },
      { status: 422 },
    );
  }

  const [rules, categories] = await Promise.all([
    loadRules(userId),
    prisma.category.findMany({
      where: { userId, isArchived: false },
      select: { id: true, name: true },
    }),
  ]);

  const byLowerName = new Map(
    categories.map((c) => [c.name.toLowerCase(), c.id]),
  );

  await loadMainCurrency();
  const rows = parsed.rows.map((r) => {
    let suggested = evaluateRules(
      { merchant: r.merchant, amount: r.amount, type: r.type, accountId: null, currency: r.currency ?? mainCurrency() },
      rules,
    ).categoryId;
    if (!suggested && r.rawCategory) {
      suggested = byLowerName.get(r.rawCategory.toLowerCase()) ?? null;
    }
    return { ...r, suggestedCategoryId: suggested };
  });

  return NextResponse.json({
    rows,
    skipped: parsed.skipped,
    signAssumed: parsed.signAssumed,
    skippedRows: parsed.skippedRows,
    detected,
  });
}
