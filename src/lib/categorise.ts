/**
 * Keyword → category-slug map for auto-categorising imported transactions.
 *
 * Single source of truth, shared by the browser import routes and the CLI
 * importer. Keeping one copy means a row imported through the app's own dialog is
 * categorised the same way as one imported from the command line.
 *
 * Order matters: first match wins.
 */
import { inEveryLanguage } from "./language";
import { DEFAULT_CATEGORIES } from "./default-categories";

export const KEYWORDS: [RegExp, string][] = [
  // Loans and insurance before the transfers rule: those rows often name a bank as the payee.
  [/loan repay|mortgage|hypothek|darlehen/i, "loan"],
  [/insurance|versicherung|assurance|\bseguros?\b|assicurazion|\baig\b|allianz/i, "insurance"],
  // Cash before transfers: "withdrawal" alone must not read as a move between own accounts.
  [/\batm\b|cash withdrawal|abhebung|geldautomat|bargeld|cajero|bancomat|retrait/i, "cash"],
  // Transfers = money between the user's OWN accounts, nothing else. The category is left out of every total, so
  // whatever lands here vanishes. "Lastschrift" (direct debit) and "Gutschrift" (credit) are how German banks label
  // rent and salary: they must never match here.
  [/top.?up|transfer between own|own account|money added|credit card payment|payment received\W+thank you|zahlung erhalten|trading 212|interactive brokers|trade republic|scalable capital|degiro|etoro|robinhood|umbuchung|eigen(?:es|e[rn]?)? konto/i, "transfers"],
  [/gov\.uk|hmrc|finanzamt|tax office|\birs\b|agencia tributaria|impots|agenzia entrate|receita federal/i, "tax"],
  [/attorney|lawyer|\bnotar|rechtsanwalt|abogado|avocat|avvocato/i, "legal"],
  // clothing/variety/home retail — ahead of dining/groceries so brand names win
  [
    /\bzara\b|\bh&m|pull ?& ?bear|bershka|stradivarius|deichmann|amazon(?! ?prime)|\bamzn\b|ikea|zalando|\basos\b|\bebay\b|aliexpress|decathlon|mediamarkt|saturn|\bnike\b|adidas|primark|argos|uniqlo|walmart|\btarget\b|\bshein\b|\btemu\b|mercado ?livre|mercadolibre|flipkart|myntra|rakuten|taobao/i,
    "shopping",
  ],
  [
    /airbnb|booking\.?com|trip\.?com|expedia|agoda|edreams|opodo|govoyages|\bhotel\b|hostel|resort|travelodge|marriott|hilton|discovercars/i,
    "travel",
  ],
  [
    /interest charge|late payment|overlimit|annual fee|bank fee|service charge|\bfee\b/i,
    "fees",
  ],
  // entertainment: streaming + games + cinema + going-out/drinking (bars) — BEFORE
  // dining (a "…bar & grill" is going out, not a meal) and BEFORE subscriptions
  // (streaming/games are leisure, not software tools). Bolt is FOOD → dining below.
  [
    /netflix|spotify|\bdisney|youtube ?prem|\bhbo\b|twitch|nintendo|\bsteam\b|playstation|reelshort|cinema|cineplex|\bbar\b|cocktail|\bpub\b|brewery|beach bar|sports bar|nightclub|\blounge\b|aquarium/i,
    "entertainment",
  ],
  // fuel/petrol stations — BEFORE transport (its own category, not "transport")
  [
    /\besso\b|\bshell\b|\bbp\b|\bomv\b|lukoil|lukoyl|petrol|benzin|\bfuel\b|gazprom/i,
    "fuel",
  ],
  [
    /\blidl\b|\baldi\b|carrefour|mercadona|auchan|leclerc|\bconad\b|esselunga|\bcoop\b|whole foods|trader joe|kroger|safeway|costco|tesco|sainsbury|kaufland|\brewe\b|edeka|\bpenny\b|\bnetto\b|\bspar\b|supermarket|billa|pão de açúcar|bigbasket|seven.?eleven|lawson|family ?mart/i,
    "groceries",
  ],
  // "Bolt" without more text is food delivery or a ride; food is the more common of the two.
  [
    /restaurant|cafe|caffe|coffee|starbucks|costa coffee|mcdonald|\bkfc\b|burger|pizza|wolt|deliveroo|uber ?eats|just ?eat|tavern|sushi|bakery|\bnando'?s\b|greggs|glovo|grill|\bwurst\b|croissant|bolt operations|bolt\.eu|bolt food|^bolt$|\bfood\b/i,
    "dining",
  ],
  [
    // `taxi(?![a-z])`: a name that merely starts with "taxi" is not a ride.
    /\buber\b|taxi(?![a-z])|\btaxis\b|\btfl\b|underground|flixbus|ryanair|wizz|easyjet|airline|parking|parkhaus|parkos|grab\.com|\bgrab\b|deutsche bahn|\bsncf\b|\brenfe\b|trenitalia|amtrak|\blyft\b/i,
    "transport",
  ],
  // subscriptions = software / cloud / AI tools only (streaming/games → entertainment)
  [
    /icloud|apple\.com|microsoft|adobe|openai|chatgpt|claude|anthropic|perplexity|github|notion|dropbox|\baws\b|vercel|cloudflare|jetbrains|udemy/i,
    "subscriptions",
  ],
  [/fiverr|paypal \*/i, "services"],
  [
    /pharmacy|apotheke|drogerie|\bgym\b|fitness|doctor|hospital|clinic|dental|farmac|apteka|optic/i,
    "health",
  ],
];

/** Lowercase, strip noise (card refs, punctuation), collapse whitespace. */
export function normalizeMerchant(m: string): string {
  return m
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export interface RuleLite {
  matchText: string;
  categoryId: string;
}

/**
 * Best-guess category id for a merchant, given the user's learned rules: an
 * exact normalised match first, then the LONGEST rule whose text appears in the
 * merchant as whole words. Lives here, not in `rules.ts`, because that module
 * opens the Prisma client at import time, and this function is also used without a
 * database (tests).
 *
 * Three things this deliberately does NOT do any more:
 *  - match the other way round (`rule.includes(merchant)`): a broker merchant
 *    `Deposit` matched any rule containing "deposit", so a broker deposit could be
 *    filed as spend under, say, a "carshare deposit" → Transport rule;
 *  - take the first hit in whatever order the DB returned the rules — with
 *    overlapping rules the winner changed between runs. Longest text wins, ties
 *    break on the text itself, so the result is a function of the rules alone;
 *  - match inside a word ("bolt" in "bolton").
 */
const RULE_TEXT_MAX = 60; // learnMerchantRule() slices here — may cut mid-word

export function suggestCategoryId(merchant: string, rules: RuleLite[]): string | null {
  const key = normalizeMerchant(merchant);
  if (!key) return null;
  for (const r of rules) if (r.matchText.trim() === key) return r.categoryId;
  const padded = ` ${key} `;
  let best: RuleLite | null = null;
  for (const r of rules) {
    const text = r.matchText.trim();
    if (!text) continue;
    // A rule cut at the 60-char limit may end mid-word, so only its left edge
    // can be held to a word boundary.
    const needle = r.matchText.length >= RULE_TEXT_MAX ? ` ${text}` : ` ${text} `;
    if (!padded.includes(needle)) continue;
    const bt = best?.matchText.trim() ?? "";
    if (!best || text.length > bt.length || (text.length === bt.length && text < bt)) best = r;
  }
  return best?.categoryId ?? null;
}

/** Category slug for a merchant string, or null when nothing matches. */
export function categoriseSlug(merchant: string): string | null {
  const m = (merchant || "").toLowerCase();
  for (const [re, slug] of KEYWORDS) if (re.test(m)) return slug;
  return null;
}

/**
 * Resolve a keyword slug to one of the user's category ids. Seeded categories
 * carry the id `seed-cat-<slug>`; a user who renamed or rebuilt them is matched
 * on name instead, so categorisation degrades to "uncategorised" rather than
 * throwing a foreign category id at the commit route.
 */
export function slugToCategoryId(
  slug: string | null,
  categories: { id: string; name: string; defaultKey?: string | null }[],
): string | null {
  if (!slug) return null;
  // The default category itself, renamed or not.
  const own = categories.find((c) => c.defaultKey === slug);
  if (own) return own.id;
  const seeded = categories.find((c) => c.id === `seed-cat-${slug}`);
  if (seeded) return seeded.id;
  const byName = categories.find(
    (c) => c.name.toLowerCase().replace(/[^a-z]/g, "") === slug.replace(/[^a-z]/g, ""),
  );
  if (byName) return byName.id;
  // The default categories, created while the app was in another language.
  const english = DEFAULT_CATEGORIES.find((d) => d.name.toLowerCase().replace(/[^a-z]/g, "") === slug.replace(/[^a-z]/g, ""))?.name;
  const names = english ? inEveryLanguage(english) : [];
  return categories.find((c) => names.includes(c.name))?.id ?? null;
}
