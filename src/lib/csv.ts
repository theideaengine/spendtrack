/**
 * CSV import parser for the export of ANY bank. Pure, no database, no dependency.
 *
 * Nothing about the file is taken for granted; everything is read from its content:
 *  - encoding (`decodeCsv`): UTF-8, UTF-16, Windows-1252 / 1251, Shift-JIS, GB18030
 *  - delimiter (; tab , |), quoted fields with line breaks in them
 *  - lines above the header (bank name, account, period), or no header at all
 *  - column names in English, German, Spanish, French, Italian, Portuguese, Russian, Japanese, Chinese and Hindi,
 *    each checked against the cells below it
 *  - 1.234,56 / 1,234.56 / 1,23,456.78, minus in front, behind or as brackets, DR / CR marks
 *  - day-first, month-first (US) and year-first dates, decided for the whole column, never row by row
 *  - one signed amount, separate out / in columns, or an amount plus a debit / credit column
 *
 * What the content cannot settle is reported (`dateUnsure`, `signAssumed`) and can be set by the user (`CsvOptions`).
 */
import { hasRate } from "./currency";
import { tr } from "./i18n";

export type DateOrder = "dmy" | "mdy";
export type ColumnKey = "date" | "merchant" | "amount" | "debit" | "credit" | "direction" | "currency" | "category" | "note";

/** Choices made by the user in the review step. Everything left out is detected. A column index of -1 means "none". */
export interface CsvOptions {
  mapping?: Partial<Record<ColumnKey, number>>;
  dateOrder?: DateOrder;
  /** Used only when the dates do not settle the order themselves, e.g. "mdy" for a US browser. */
  dateOrderHint?: DateOrder;
  decimal?: "," | ".";
  /** How money going out is written in a single amount column. */
  spending?: "negative" | "positive";
}

export interface ParsedRow {
  date: string | null; // ISO yyyy-mm-dd
  merchant: string;
  amount: number; // always positive
  currency: string | null; // native currency code from the file, if present
  type: "EXPENSE" | "INCOME";
  rawCategory: string | null; // category text from the file, if any
  note: string | null;
  error?: string;
}

export interface SkippedRow {
  line: number; // position of the row in the file, 1 = first
  reason: "date" | "amount" | "zero";
  text: string;
}

export interface ParseResult {
  delimiter: string;
  headers: string[];
  mapping: Record<string, number>;
  rows: ParsedRow[];
  skipped: number;
  /** The first rows that were left out, so the user can see that nothing was lost. */
  skippedRows: SkippedRow[];
  /** The first rows under the header as they are in the file, for the column chooser. */
  sample: string[][];
  dateOrder: DateOrder;
  /** True when every date fits both day-first and month-first: the user has to confirm. */
  dateUnsure: boolean;
  decimal: "," | "." | null;
  /**
   * True when a single Amount column held no negative value at all, so the sign
   * carried no information and every row was read as an EXPENSE. Some card exports
   * print charges as positive numbers; reading positive as INCOME flipped
   * the whole file. The review step must say so — a file of pure income exists too.
   */
  signAssumed: boolean;
}

// ─── Text → records ──────────────────────────────────────────────────

/** Records of a delimited text. A quote opens a field only at its start, so 12" pipe stays text. */
export function splitRecords(text: string, delimiter: string): string[][] {
  const records: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let quoted = false;
  let wasQuoted = false;
  const endField = () => {
    row.push(cur.trim());
    cur = "";
    wasQuoted = false;
  };
  const endRow = () => {
    endField();
    if (row.some((c) => c !== "")) records.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cur += ch === "\n" || ch === "\r" ? " " : ch;
      else if (text[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && !wasQuoted && cur.trim() === "") {
      quoted = true;
      wasQuoted = true;
      cur = "";
    } else if (ch === delimiter) endField();
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else cur += ch;
  }
  if (quoted) {
    // A quote that never closes would swallow the rest of the file: read the text without quoting instead.
    return text
      .split(/\r\n|\r|\n/)
      .map((l) => l.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, "")))
      .filter((r) => r.some((c) => c !== ""));
  }
  endRow();
  return records;
}

/** The delimiter that cuts most lines into the same number of columns. */
function detectDelimiter(text: string): string {
  const head = text.slice(0, 20_000);
  let best = ",";
  let bestScore = 0;
  for (const d of [";", "\t", ",", "|"]) {
    const widths = splitRecords(head, d).slice(0, 60).map((r) => r.length);
    const count = new Map<number, number>();
    for (const w of widths) if (w > 1) count.set(w, (count.get(w) ?? 0) + 1);
    let score = 0;
    for (const [w, n] of count) score = Math.max(score, (n / widths.length) * Math.min(w, 12) ** 0.5);
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

// ─── Amounts ─────────────────────────────────────────────────────────

/** Fullwidth and Devanagari digits become 0-9, every kind of minus becomes "-". */
function plainDigits(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 0x0966))
    .replace(/[−–—‐‑]/g, "-");
}

/**
 * `decimal` is the file's decimal mark when the caller knows it (see
 * `detectDecimalMark`). Without it a lone separator is a guess, and the guess was
 * wrong for German exports: "-3.000" parsed as 3.00, not 3,000.
 */
export function parseAmount(raw: string, decimal?: "," | "."): number | null {
  if (raw == null) return null;
  let s = plainDigits(String(raw)).trim();
  if (!s) return null;

  let negative = /\d\s*DR\.?$/i.test(s);
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/Rs\.?/gi, ""); // "Rs. 500": that dot is not part of the number
  s = s.replace(/[^0-9.,\-]/g, "");
  if (s.includes("-")) {
    negative = true;
    s = s.replace(/-/g, "");
  }
  if (!s) return null;

  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  let normalized: string;

  if (decimal === ",") {
    normalized = s.replace(/\./g, "").replace(",", ".");
  } else if (decimal === ".") {
    normalized = s.replace(/,/g, "");
  } else if (lastComma > -1 && lastDot > -1) {
    normalized =
      lastComma > lastDot
        ? s.replace(/\./g, "").replace(",", ".") // comma is decimal
        : s.replace(/,/g, ""); // dot is decimal
  } else if (lastComma > -1) {
    const parts = s.split(",");
    normalized =
      parts.length === 2 && parts[1].length <= 2
        ? s.replace(",", ".") // decimal comma
        : s.replace(/,/g, ""); // thousands
  } else {
    const dots = (s.match(/\./g) || []).length;
    if (dots > 1) {
      const idx = s.lastIndexOf(".");
      // "1.234.567" has only thousands groups, "1.234.56" ends in decimals.
      normalized = /^\d{1,3}(\.\d{3})+$/.test(s)
        ? s.replace(/\./g, "")
        : s.slice(0, idx).replace(/\./g, "") + "." + s.slice(idx + 1);
    } else if (/^\d{1,3}\.\d{3}$/.test(s)) {
      // "1.234" / "3.000": money has two decimals, never three, so a lone dot
      // followed by exactly three digits is a thousands separator.
      normalized = s.replace(".", "");
    } else {
      normalized = s;
    }
  }

  const n = parseFloat(normalized);
  if (Number.isNaN(n)) return null;
  return negative ? -Math.abs(n) : n;
}

/**
 * The decimal mark a column of amounts uses, or undefined when the cells do not
 * settle it. One cell ending ",dd" makes it a comma file — and then every dot in
 * the column is a thousands separator, including the lone one in "3.000".
 */
export function detectDecimalMark(cells: string[]): "," | "." | undefined {
  let comma = 0;
  let dot = 0;
  for (const c of cells) {
    const t = plainDigits(c).replace(/Rs\.?/gi, "").replace(/[^0-9.,]/g, "");
    if (/,\d{1,2}$/.test(t)) comma++;
    else if (/\.\d{1,2}$/.test(t)) dot++;
  }
  if (comma > 0 && dot === 0) return ",";
  if (dot > 0 && comma === 0) return ".";
  return undefined;
}

/** A cell that is an amount and nothing else (a currency sign or code and DR / CR may stand next to it). */
function looksLikeAmount(raw: string): boolean {
  const s = plainDigits(raw).trim();
  if (!/\d/.test(s) || s.length > 24) return false;
  return /^[(+\-\s]*(?:[A-Z]{3}|R\$|Rs\.?|zł|[^\p{L}\p{N}\s.,()+-]{1,2})?[\s+\-]*\d[\d.,'’\s]*-?\s*(?:[A-Z]{3}|zł|руб\.?|[円元]|[^\p{L}\p{N}\s.,()+-]{1,2})?\s*(?:CR|DR)?\.?\)?$/iu.test(s);
}

// ─── Dates ───────────────────────────────────────────────────────────

function toIso(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return null;
  // Date.UTC rolls a non-calendar date over (31 Feb -> 3 Mar) instead of failing.
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

// First letters of the month names, accents removed: EN, DE, ES, FR, IT, PT, RU.
const MONTHS: Record<string, number> = {
  jan: 1, ene: 1, gen: 1, янв: 1, feb: 2, fev: 2, фев: 2, mar: 3, mrz: 3, мар: 3, apr: 4, abr: 4, avr: 4, апр: 4,
  may: 5, mai: 5, mag: 5, мая: 5, май: 5, маи: 5, jun: 6, giu: 6, июн: 6, jul: 7, lug: 7, июл: 7, aug: 8, ago: 8, aou: 8, авг: 8,
  sep: 9, set: 9, сен: 9, oct: 10, okt: 10, ott: 10, out: 10, окт: 10, nov: 11, ноя: 11, dec: 12, dez: 12, dic: 12, дек: 12,
};
function monthOf(name: string): number | null {
  const s = fold(name);
  if (s.startsWith("juin")) return 6; // French "juin" and "juil" share their first three letters
  if (s.startsWith("juil")) return 7;
  return MONTHS[s.slice(0, 3)] ?? null;
}
const fullYear = (y: number) => (y < 100 ? y + 2000 : y);

/**
 * One date cell → ISO. `order` decides 05/06/2026; the parser works it out for the whole column (see
 * `detectDateOrder`). A date that is impossible in that order (06/25/2026 day-first) is read the other way.
 */
export function parseDateFlexible(raw: string, order: DateOrder = "dmy"): string | null {
  if (raw == null) return null;
  const s = plainDigits(String(raw)).trim();
  if (!s) return null;

  let m = s.match(/^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/);
  if (m) return toIso(+m[1], +m[2], +m[3]);

  m = s.match(/^((?:19|20)\d{2})(\d{2})(\d{2})(?!\d)/);
  if (m) return toIso(+m[1], +m[2], +m[3]);

  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/);
  if (m) {
    let [d, mo] = order === "mdy" ? [+m[2], +m[1]] : [+m[1], +m[2]];
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    return toIso(fullYear(+m[3]), mo, d);
  }

  // Text dates ("14 Jul 2031", "14. Juli 2031", "05-Jun-26", "3 de março de 2031", "Jul 14, 2031"). Read by hand:
  // Date.parse() reads these in LOCAL time, so the ISO date slid back a day on any host east of UTC.
  m = s.match(/^(\d{1,2})\.?[\s\-/]*(?:de\s+)?(\p{L}{3,})\.?,?[\s\-/]*(?:de\s+)?(\d{4}|\d{2})(?!\d)/u);
  if (m) {
    const mo = monthOf(m[2]);
    return mo ? toIso(fullYear(+m[3]), mo, +m[1]) : null;
  }
  m = s.match(/^(\p{L}{3,})\.?\s+(\d{1,2}),?\s+(\d{4})/u);
  if (m) {
    const mo = monthOf(m[1]);
    return mo ? toIso(+m[3], mo, +m[2]) : null;
  }
  return null;
}

/**
 * Day-first or month-first, decided by the whole column: one 25 in the first place means day-first, one in the
 * second place means month-first. `sure` = false when every date fits both, or the file contradicts itself.
 */
export function detectDateOrder(cells: string[], hint: DateOrder = "dmy"): { order: DateOrder; sure: boolean } {
  let first = 0;
  let second = 0;
  let open = 0;
  for (const c of cells) {
    const m = plainDigits(c).trim().match(/^(\d{1,2})([-/.])(\d{1,2})[-/.](?:\d{4}|\d{2})(?!\d)/);
    if (!m) continue;
    if (+m[1] > 12) first++;
    else if (+m[3] > 12) second++;
    else if (m[2] === ".") first += 0.001; // 05.06.2026 with dots is day-first wherever it is written that way
    else if (m[1].padStart(2, "0") !== m[3].padStart(2, "0")) open++;
  }
  if (first > 0 && second === 0) return { order: "dmy", sure: true };
  if (second >= 1 && first < 1) return { order: "mdy", sure: true };
  if (first >= 1 && second >= 1) return { order: first >= second ? "dmy" : "mdy", sure: false };
  return { order: hint, sure: open === 0 };
}

// ─── Columns ─────────────────────────────────────────────────────────

/** Lower case, no accents, fullwidth letters made plain. */
function fold(s: string): string {
  return s.normalize("NFKC").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/ß/g, "ss").trim();
}

/**
 * Column names, best first (accents removed, lower case). Latin, Cyrillic and Devanagari names match as whole words,
 * Chinese and Japanese ones anywhere in the header, because those scripts have no spaces.
 */
const NAMES: Record<ColumnKey, string[]> = {
  date: [
    "transaction date", "txn date", "tran date", "buchungstag", "buchungsdatum", "buchung", "umsatztag", "fecha operacion", "fecha de operacion", "fecha",
    "date operation", "date de l'operation", "data operazione", "data contabile", "data lancamento", "data", "дата операции", "дата", "取引日", "利用日", "ご利用日", "日付",
    "交易日期", "交易时间", "交易時間", "记账日期", "日期", "दिनांक", "तारीख", "date", "datum", "posted", "posting", "booking", "completed", "started", "day",
    "value date", "valuta", "wertstellung", "fecha valor", "date valeur", "date de valeur", "data valuta",
  ],
  amount: [
    "amount", "betrag", "umsatz", "importe", "monto", "cantidad", "montant", "importo", "valor", "quantia", "сумма", "сумма операции", "取引金額", "利用金額", "ご利用金額", "金額",
    "交易金额", "金额", "राशि", "bedrag", "kwota", "belopp", "value", "sum", "total", "gross", "net",
  ],
  debit: [
    "debit", "withdrawal", "withdrawals", "withdrawal amt", "paid out", "money out", "out", "outflow", "soll", "ausgang", "belastung", "cargo", "cargos", "debe", "gasto", "debito",
    "saida", "sortie", "sorties", "depense", "addebiti", "addebito", "uscite", "uscita", "dare", "расход", "списание", "お支払金額", "支払金額", "お引出し", "引出", "出金", "支出", "借方",
    "付款金额", "निकासी", "नामे", "dr",
  ],
  credit: [
    "credit", "deposit", "deposits", "deposit amt", "paid in", "money in", "in", "inflow", "haben", "eingang", "gutschrift", "abono", "abonos", "haber", "ingreso", "ingresos", "credito",
    "entrada", "entree", "entrees", "recette", "accrediti", "accredito", "entrate", "entrata", "avere", "приход", "поступление", "зачисление", "お預り金額", "預り金額", "お預入れ", "入金",
    "收入", "贷方", "存入", "收款金额", "जमा", "cr",
  ],
  merchant: [
    "merchant", "payee", "counterparty", "beneficiary", "beguenstigter", "begunstigter", "zahlungsempfanger", "empfanger", "auftraggeber", "comercio", "establecimiento", "estabelecimento",
    "beneficiario", "destinatario", "beneficiaire", "esercente", "контрагент", "получатель", "ご利用店名", "利用店名", "店名", "交易对方", "对方户名", "商户名称", "商户",
    "description", "beschreibung", "buchungstext", "concepto", "descripcion", "detalle", "libelle", "descrizione", "causale", "historico", "descricao", "lancamento",
    "описание", "назначение платежа", "назначение", "お取り扱い内容", "取引内容", "摘要", "内容", "交易说明", "商品说明", "商品", "विवरण", "name", "narrative", "narration", "particulars",
    "details", "verwendungszweck", "memo", "reference", "referencia", "payment", "text", "omschrijving", "opis",
  ],
  direction: [
    "debit/credit", "credit/debit", "dr/cr", "cr/dr", "d/c", "c/d", "s/h", "soll/haben", "debit credit indicator", "credit debit indicator", "indicator", "tipo", "sens", "type",
    "收/支", "收支", "借贷", "借贷标志", "入出金", "тип операции", "тип",
  ],
  currency: ["currency", "currency code", "wahrung", "waehrung", "moneda", "divisa", "devise", "moeda", "valuta", "валюта", "通貨", "币种", "मुद्रा", "ccy", "cur"],
  category: ["category", "kategorie", "categoria", "categorie", "категория", "カテゴリ", "类别", "分类", "交易分类", "श्रेणी", "tag"],
  note: ["note", "notes", "notiz", "nota", "notas", "comment", "comments", "commentaire", "remark", "remarks", "комментарий", "備考", "备注", "टिप्पणी"],
};
const CJK = /[\u3040-\u30ff\u4e00-\u9fff]/;
const compile = (n: string) => {
  const f = fold(n);
  if (CJK.test(n)) return new RegExp(n.normalize("NFKC"), "u");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${f.replace(/[/.]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "u");
};
const PATTERNS = Object.fromEntries(
  Object.entries(NAMES).map(([k, list]) => [k, list.map((n) => ({ name: CJK.test(n) ? n.normalize("NFKC") : fold(n), re: compile(n) }))]),
) as Record<ColumnKey, { name: string; re: RegExp }[]>;

// Numbers that are never the amount of the row.
const NOT_MONEY = /(^|[^\p{L}])(balance|saldo|solde|running|kontostand|остаток|баланс|fee|fees|gebuhr|gebuhren|comision|commission|commissione|taxa|rate|kurs|card|karte|number|nummer|no|id)($|[^\p{L}])|残高|余额|餘額|手续费|手数料|शेष/u;

/** How well a header names a column: 0 = not at all. The place in the list counts first, then whole header before a word in it. */
function nameScore(key: ColumnKey, header: string): number {
  const h = CJK.test(header) ? header.normalize("NFKC").trim() : fold(header);
  if (!h) return 0;
  // "in" / "out" / "dr" / "cr" only as the whole header: as a word anywhere they claimed "Logged in" as the credit column.
  const list = PATTERNS[key];
  const bare = h.replace(/\s*[([].*$/, "").trim(); // "Betrag (EUR)" → "betrag"
  for (let i = 0; i < list.length; i++) if (list[i].name === h || list[i].name === bare) return 1005 - 10 * i;
  for (let i = 0; i < list.length; i++) if (list[i].name.length > (CJK.test(list[i].name) ? 1 : 3) && list[i].re.test(h)) return 1000 - 10 * i;
  return 0;
}

const OUT_WORDS = new Set(["debit", "dr", "d", "s", "soll", "withdrawal", "out", "outgoing", "expense", "payment", "cargo", "debito", "gasto", "saida", "sortie", "addebito", "uscita", "расход", "списание", "支出", "借", "出金", "支", "-"]);
const IN_WORDS = new Set(["credit", "cr", "c", "h", "haben", "deposit", "in", "incoming", "income", "refund", "abono", "credito", "ingreso", "entrada", "entree", "accredito", "entrata", "приход", "пополнение", "зачисление", "收入", "贷", "入金", "收", "+"]);

const SYMBOLS: [RegExp, string][] = [[/€/, "EUR"], [/£/, "GBP"], [/₹|\bRs\b/, "INR"], [/₽|руб/i, "RUB"], [/R\$/, "BRL"], [/zł/, "PLN"], [/₺/, "TRY"], [/円/, "JPY"], [/元/, "CNY"]];
/** The currency a text names by a code with a known rate, or by a sign that belongs to one currency only ($ and ¥ do not). */
function currencyIn(text: string): string | null {
  for (const m of text.matchAll(/(?<![A-Za-z])[A-Z]{3}(?![A-Za-z])/g)) if (hasRate(m[0])) return m[0];
  return SYMBOLS.find(([re]) => re.test(text))?.[1] ?? null;
}

const share = (cells: string[], ok: (c: string) => boolean) => {
  const filled = cells.filter((c) => c !== "");
  return filled.length ? filled.filter(ok).length / filled.length : 0;
};
const isDate = (c: string) => parseDateFlexible(c) != null;

function detectColumns(headers: string[], body: string[][]): Partial<Record<ColumnKey, number>> {
  const sample = body.slice(0, 200);
  const cols = headers.map((_, i) => sample.map((r) => r[i] ?? ""));
  const taken = new Set<number>();
  const map: Partial<Record<ColumnKey, number>> = {};
  const pick = (key: ColumnKey, fits: (i: number) => boolean) => {
    let best = -1;
    let bestScore = 0;
    headers.forEach((h, i) => {
      if (taken.has(i) || !fits(i)) return;
      const score = nameScore(key, h);
      if (score > bestScore) [best, bestScore] = [i, score];
    });
    if (best > -1) {
      map[key] = best;
      taken.add(best);
    }
    return best > -1;
  };
  const dates = cols.map((c) => share(c, isDate));
  const money = cols.map((c, i) => (dates[i] > 0.5 ? 0 : share(c, looksLikeAmount)));
  const noName = (i: number) => NOT_MONEY.test(fold(headers[i])) || NOT_MONEY.test(headers[i]);

  if (!pick("date", (i) => dates[i] >= 0.5)) {
    const i = dates.findIndex((s) => s >= 0.7); // no known name: the first column that holds dates
    if (i > -1) {
      map.date = i;
      taken.add(i);
    }
  }
  const isMoney = (i: number) => money[i] >= 0.6 && !noName(i);
  // An empty out / in column (a month without income) still counts by its name.
  const emptyOk = (i: number) => isMoney(i) || (!noName(i) && cols[i].every((c) => c === ""));
  // Out and in columns first, when both exist: "paid out amount" also contains the word amount. One more column that is
  // called amount wins over the pair.
  const pair = pick("debit", emptyOk) && pick("credit", emptyOk);
  const hasAmount = headers.some((h, i) => !taken.has(i) && isMoney(i) && nameScore("amount", h) > 0);
  if (!pair || hasAmount) {
    for (const k of ["debit", "credit"] as const) {
      if (map[k] != null) taken.delete(map[k]!);
      delete map[k];
    }
    pick("amount", isMoney);
  }
  if (map.amount == null && map.debit == null) {
    pick("debit", emptyOk);
    pick("credit", emptyOk);
    if (map.debit == null && map.credit == null) {
      // No known name: the first column of numbers with decimals or a sign.
      const i = cols.findIndex((c, i) => !taken.has(i) && isMoney(i) && c.some((x) => /[.,]\d{1,2}\D*$|-/.test(x)));
      if (i > -1) {
        map.amount = i;
        taken.add(i);
      }
    }
  }
  pick("currency", (i) => share(cols[i], (c) => /^[A-Za-z]{3}$/.test(c) || SYMBOLS.some(([re]) => re.test(c))) >= 0.6);
  if (map.amount != null) {
    const dirOk = (i: number) => {
      const words = cols[i].map(fold).filter(Boolean);
      return words.length > 0 && words.every((w) => OUT_WORDS.has(w) || IN_WORDS.has(w));
    };
    if (!pick("direction", dirOk)) {
      const i = headers.findIndex((_, i) => !taken.has(i) && dirOk(i) && new Set(cols[i].map(fold)).size > 1);
      if (i > -1) {
        map.direction = i;
        taken.add(i);
      }
    }
  }
  pick("category", (i) => dates[i] < 0.5);
  pick("note", (i) => dates[i] < 0.5);
  if (!pick("merchant", (i) => dates[i] < 0.5 && money[i] < 0.6)) {
    // No known name: the column with the longest texts.
    let best = -1;
    let len = 3;
    cols.forEach((c, i) => {
      if (taken.has(i) || dates[i] >= 0.5 || money[i] >= 0.6) return;
      const avg = c.reduce((n, x) => n + (/\p{L}/u.test(x) ? x.length : 0), 0) / (c.length || 1);
      if (avg > len) [best, len] = [i, avg];
    });
    if (best > -1) map.merchant = best;
  }
  return map;
}

/** Other text columns that name the other side, used when the main one is empty (bank fees have no payee). */
function merchantFallbacks(headers: string[], map: Partial<Record<ColumnKey, number>>): number[] {
  const used = new Set(Object.values(map));
  return headers
    .map((h, i) => ({ i, s: used.has(i) ? 0 : nameScore("merchant", h) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.i);
}

/** Index of the header record, or -1 when the file starts with data. Banks print name, account and period above it. */
function findHeader(records: string[][]): number {
  const limit = Math.min(records.length, 40);
  for (let i = 0; i < limit; i++) {
    const r = records[i];
    if (r.length < 2 || r.some((c) => c !== "" && (isDate(c) || (looksLikeAmount(c) && /\d/.test(c))))) continue;
    const named = (k: ColumnKey) => r.some((c) => nameScore(k, c) > 0);
    if (named("date") && (named("amount") || named("debit") || named("credit"))) return i;
  }
  const firstData = records.findIndex((r) => r.some(isDate) && r.some((c) => !isDate(c) && looksLikeAmount(c)));
  if (firstData < 1) return -1;
  return records[firstData - 1].length === records[firstData].length ? firstData - 1 : firstData - 1 - records.length;
}

// ─── The parser ──────────────────────────────────────────────────────

const empty = (delimiter = ",", headers: string[] = []): ParseResult => ({
  delimiter, headers, mapping: {}, rows: [], skipped: 0, skippedRows: [], sample: [], dateOrder: "dmy", dateUnsure: false, decimal: null, signAssumed: false,
});

export function parseCsv(text: string, options: CsvOptions = {}): ParseResult {
  const clean = text.replace(/^\uFEFF/, "").replace(/^sep=(.)\r?\n/i, ""); // BOM and Excel's own first line
  const delimiter = detectDelimiter(clean);
  const records = splitRecords(clean, delimiter);
  if (records.length === 0) return empty();

  let at = findHeader(records);
  let headers: string[];
  if (at >= 0) headers = records[at];
  else {
    // No header. A value below -1 says how many lines of other text stand above the data.
    at = at === -1 ? -1 : at + records.length;
    const width = Math.max(...records.slice(at + 1).map((r) => r.length), 0);
    headers = Array.from({ length: width }, (_, i) => tr("Column {n}", { n: i + 1 }));
  }
  const body = records.slice(at + 1);
  if (body.length === 0) return empty(delimiter, headers);

  const map = detectColumns(headers, body);
  if (options.mapping) {
    for (const [k, v] of Object.entries(options.mapping) as [ColumnKey, number | undefined][]) {
      if (v == null) continue;
      if (v < 0 || v >= headers.length) delete map[k];
      else map[k] = v;
    }
    // One amount column or a pair: choosing one way switches the other off.
    if ((options.mapping.debit ?? -1) >= 0 || (options.mapping.credit ?? -1) >= 0) delete map.amount;
    else if ((options.mapping.amount ?? -1) >= 0) {
      delete map.debit;
      delete map.credit;
    }
  }

  const cell = (r: string[], i: number | undefined) => (i != null && i < r.length ? r[i] : "");
  const found = detectDateOrder(body.map((r) => cell(r, map.date)), options.dateOrderHint);
  const dateOrder = options.dateOrder ?? found.order;
  const moneyCols = [map.amount, map.debit, map.credit].filter((c): c is number => c != null);
  const moneyCells = body.flatMap((r) => moneyCols.map((c) => cell(r, c))).filter(Boolean);
  const decimal = options.decimal ?? detectDecimalMark(moneyCells);

  const single = map.amount != null;
  const marked = single && body.some((r) => /\d\s*(CR|DR)\.?$/i.test(cell(r, map.amount)));
  const anyNegative = single && body.some((r) => (parseAmount(cell(r, map.amount), decimal) ?? 0) < 0);
  const directed = single && map.direction != null && !anyNegative;
  // A single Amount column with no negative anywhere carries no sign information.
  const signAssumed = single && !marked && !directed && !anyNegative && body.length > 1 && options.spending == null;
  const fileCurrency = moneyCols.map((c) => currencyIn(headers[c])).find(Boolean) ?? null;
  const fallbacks = merchantFallbacks(headers, map);

  const rows: ParsedRow[] = [];
  const skippedRows: SkippedRow[] = [];
  let skipped = 0;
  body.forEach((r, n) => {
    const date = parseDateFlexible(cell(r, map.date), dateOrder);
    let amount: number | null = null;
    let type: "EXPENSE" | "INCOME" = "EXPENSE";
    let moneyText = "";

    if (single) {
      moneyText = cell(r, map.amount);
      const v = parseAmount(moneyText, decimal);
      if (v != null) {
        amount = Math.abs(v);
        if (marked) type = /\d\s*CR\.?$/i.test(moneyText) ? "INCOME" : "EXPENSE";
        else if (directed) type = IN_WORDS.has(fold(cell(r, map.direction))) ? "INCOME" : "EXPENSE";
        else if (signAssumed) type = "EXPENSE";
        else if (options.spending === "positive") type = v >= 0 ? "EXPENSE" : "INCOME";
        else type = v >= 0 ? "INCOME" : "EXPENSE";
      }
    } else {
      const debit = parseAmount(cell(r, map.debit), decimal);
      const credit = parseAmount(cell(r, map.credit), decimal);
      if (credit != null && credit !== 0) {
        amount = Math.abs(credit);
        type = "INCOME";
        moneyText = cell(r, map.credit);
      } else if (debit != null) {
        amount = Math.abs(debit);
        moneyText = cell(r, map.debit);
      }
    }

    if (!date || amount == null || amount === 0) {
      skipped++;
      if (skippedRows.length < 20) {
        skippedRows.push({ line: at + 2 + n, reason: !date ? "date" : amount == null ? "amount" : "zero", text: r.filter(Boolean).join(" · ").slice(0, 160) });
      }
      return;
    }

    const merchant = [map.merchant, map.note, ...fallbacks].map((c) => cell(r, c)).find(Boolean) ?? "(unknown)";
    const named = cell(r, map.currency);
    rows.push({
      date,
      merchant: merchant.replace(/\s+/g, " ").slice(0, 200),
      amount,
      currency: named ? (currencyIn(named.toUpperCase()) ?? currencyIn(named) ?? named.trim().toUpperCase()) : (currencyIn(moneyText) ?? fileCurrency),
      type,
      rawCategory: cell(r, map.category) || null,
      note: cell(r, map.note) || null,
    });
  });

  return {
    delimiter,
    headers,
    mapping: map as Record<string, number>,
    rows,
    skipped,
    skippedRows,
    sample: body.slice(0, 5),
    dateOrder,
    dateUnsure: options.dateOrder == null && !found.sure,
    decimal: decimal ?? null,
    signAssumed,
  };
}

// ─── Bytes → text ────────────────────────────────────────────────────

/**
 * The text of a CSV file in whatever encoding the bank used. UTF-8 and UTF-16 are certain; for the old national
 * encodings the one wins in which the file has the most known column names.
 */
export function decodeCsv(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    /* an older encoding */
  }
  let best = "";
  let bestScore = -1;
  for (const enc of ["windows-1252", "windows-1251", "shift_jis", "gb18030"]) {
    let text: string;
    try {
      text = new TextDecoder(enc, { fatal: true }).decode(bytes);
    } catch {
      continue;
    }
    const records = splitRecords(text.slice(0, 20_000), detectDelimiter(text));
    const keys = Object.keys(PATTERNS) as ColumnKey[];
    const score = Math.max(0, ...records.slice(0, 40).map((r) => keys.filter((k) => r.some((c) => nameScore(k, c) > 0)).length));
    if (score > bestScore) [best, bestScore] = [text, score];
  }
  return best || new TextDecoder("windows-1252").decode(bytes);
}

// ─── Writing (net-worth export) ───────────────────────

/**
 * One CSV cell: quoted when it holds a delimiter, quote or line break; a text cell
 * that starts like a formula (= + - @ tab CR) gets a leading apostrophe so a
 * spreadsheet never evaluates it. Numbers are written as-is (negatives stay numbers).
 */
export function csvCell(v: string | number | null | undefined): string {
  if (v == null) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  let s = v;
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Rows → CSV text (comma, CRLF). No BOM; the route adds one for Excel. */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}
