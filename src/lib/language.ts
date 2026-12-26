import { cookies, headers } from "next/headers";
import { cache } from "react";
import { isLanguage, LANGUAGE_CODES, setLanguage, type Language, type Messages } from "./i18n";
import de from "./messages/de.json";
import es from "./messages/es.json";
import fr from "./messages/fr.json";
import hi from "./messages/hi.json";
import it from "./messages/it.json";
import ja from "./messages/ja.json";
import pt from "./messages/pt-BR.json";
import ru from "./messages/ru.json";
import zh from "./messages/zh-CN.json";
import { prisma } from "./prisma";

/** Server only: the browser gets the one language it shows, from the root layout. */
export const MESSAGES: Record<Language, Messages> = { en: {}, "zh-CN": zh, es, "pt-BR": pt, de, fr, it, ja, ru, hi };

/** An English text and what it is called in every other language. */
export function inEveryLanguage(english: string): string[] {
  return [english, ...Object.values(MESSAGES).map((m) => m[english]).filter((t) => typeof t === "string")];
}

/** The choice of this browser: made on the first page, or in Settings. */
export const LANGUAGE_COOKIE = "language";

/** The first language of the browser's list that the app has: "pt-PT" gets Portuguese, "zh-TW" gets Chinese. */
export function fromAcceptLanguage(header: string | null | undefined): Language {
  const wanted = (header ?? "")
    .split(",")
    .map((part) => {
      const [tag, ...rest] = part.trim().split(";");
      const q = rest.map((r) => /^\s*q=([\d.]+)/.exec(r)?.[1]).find(Boolean);
      return { tag: tag.toLowerCase(), q: q === undefined ? 1 : Number(q) };
    })
    .filter((w) => w.tag && w.q > 0)
    .sort((a, b) => b.q - a.q);
  for (const { tag } of wanted) {
    const hit = LANGUAGE_CODES.find((c) => c.toLowerCase() === tag) ?? LANGUAGE_CODES.find((c) => c.split("-")[0] === tag.split("-")[0]);
    if (hit) return hit;
  }
  return "en";
}

/** The language of the login. Before there is one: the choice of this browser, then the demo's, then what the browser asks for. */
export const loadLanguage = cache(async (): Promise<Language> => {
  let code: Language = "en";
  try {
    // The real login sorts before the demo ("admin" < "demo"), as for the main currency.
    const user = await prisma.user.findFirst({ orderBy: { role: "asc" }, select: { language: true, role: true } }).catch(() => null);
    const stored = isLanguage(user?.language) ? user.language : null;
    if (stored && user?.role !== "demo") code = stored;
    else {
      const picked = (await cookies()).get(LANGUAGE_COOKIE)?.value;
      code = isLanguage(picked) ? picked : (stored ?? fromAcceptLanguage((await headers()).get("accept-language")));
    }
  } catch {
    // Outside a request there is nobody to ask: English.
  }
  setLanguage(code, MESSAGES[code]);
  return code;
});
