import type { Prisma } from "@prisma/client";
import { buildDemo } from "./demo-data";
import { language, setLanguage, tr, type Language } from "./i18n";
import { MESSAGES } from "./language";
import { DEFAULT_CATEGORIES } from "./default-categories";

/**
 * Some texts are stored in the language of the moment they were written: the default categories, and the sample records
 * of the demo. When the language changes they change with it. Only a text that is still exactly what the app wrote is
 * replaced, so a name somebody typed stays as it is.
 */

/** Runs `work` in another language. Everything inside must be synchronous: the language is one setting for the process. */
function inLanguage<T>(code: Language, work: () => T): T {
  const before = language();
  setLanguage(code, MESSAGES[code]);
  try {
    return work();
  } finally {
    setLanguage(before, MESSAGES[before]);
  }
}

/** Walks two versions of the same data side by side and notes every text that differs. */
function pairs(a: unknown, b: unknown, into: Map<string, string>) {
  if (typeof a === "string" && typeof b === "string") {
    if (a !== b && !into.has(a)) into.set(a, b);
  } else if (a && b && typeof a === "object" && typeof b === "object") {
    for (const key of Object.keys(a)) pairs((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], into);
  }
}

/** Old text → new text for everything the demo wrote. */
export function demoTexts(from: Language, to: Language, today = new Date()): Map<string, string> {
  const into = new Map<string, string>();
  pairs(inLanguage(from, () => buildDemo(today)), inLanguage(to, () => buildDemo(today)), into);
  return into;
}

/** Old name → new name of the default categories. */
export function categoryNames(from: Language, to: Language): Map<string, string> {
  const names = (code: Language) => inLanguage(code, () => DEFAULT_CATEGORIES.map((c) => tr(c.name)));
  const into = new Map<string, string>();
  pairs(names(from), names(to), into);
  return into;
}

/** Every column the demo writes a text into. The names are fixed here and never come from a request. */
const DEMO_COLUMNS = [
  ["accounts", "name"], ["transactions", "merchant"], ["goals", "name"], ["net_worth_items", "name"], ["net_worth_items", "note"], ["txn_rules", "name"],
  ["trips", "name"], ["trips", "origin"], ["trips", "purpose"], ["trip_costs", "label"],
  ["moves", "name"], ["moves", "from_address"], ["moves", "to_address"], ["move_costs", "label"],
  ["sales", "name"], ["sales", "buyer"], ["sale_costs", "label"],
] as const;

export async function translateStored(tx: Prisma.TransactionClient, user: { id: string; role: string }, from: Language, to: Language): Promise<void> {
  if (from === to) return;

  const have = await tx.category.findMany({ where: { userId: user.id }, select: { id: true, name: true } });
  const names = categoryNames(from, to);
  const taken = new Set(have.map((c) => c.name));
  const rename = have.filter((c) => names.has(c.name) && (!taken.has(names.get(c.name)!) || names.has(names.get(c.name)!)));
  // Two steps: a new name can be the old name of another category, and a name exists only once per user.
  for (const c of rename) await tx.category.update({ where: { id: c.id }, data: { name: `${c.name} ${c.id}` } });
  for (const c of rename) await tx.category.update({ where: { id: c.id }, data: { name: names.get(c.name)! } });

  if (user.role !== "demo") return;
  const texts = demoTexts(from, to);
  const olds = [...texts.keys()];
  const news = [...texts.values()];
  for (const [table, column] of DEMO_COLUMNS) {
    await tx.$executeRawUnsafe(
      `UPDATE "${table}" t SET "${column}" = m.new FROM unnest($1::text[], $2::text[]) AS m(old, new) WHERE t."user_id" = $3 AND t."${column}" = m.old`,
      olds, news, user.id,
    );
  }
  for (const rule of await tx.txnRule.findMany({ where: { userId: user.id }, select: { id: true, actions: true } })) {
    const actions = rule.actions as Prisma.JsonObject;
    const note = typeof actions.note === "string" ? texts.get(actions.note) : undefined;
    if (note) await tx.txnRule.update({ where: { id: rule.id }, data: { actions: { ...actions, note } } });
  }
}
