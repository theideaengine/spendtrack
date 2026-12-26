import { createElement, Fragment, type ReactNode } from "react";

/**
 * The texts of the app in ten languages. English is written in the code itself; every other language is one file in
 * src/lib/messages, with the English text as the key. tests/i18n.test.ts fails when a file misses a text.
 *
 *   tr("Delete {name}?", { name })                             a text
 *   trx("Read the {link}.", { link: <a>…</a> })                a text with elements inside
 *   trn("{n} bill", "{n} bills", n, { n })  /  trnx(…)         a text that depends on a number
 *   lazy({ BANK: "Bank" })                                     a constant that is created before the language is known
 *   mark(["Rent"])                                             texts that reach tr() later, through a variable
 */
export const LANGUAGES = {
  en: { name: "English", locale: "en-GB" },
  "zh-CN": { name: "简体中文", locale: "zh-CN" },
  es: { name: "Español", locale: "es-ES" },
  "pt-BR": { name: "Português (Brasil)", locale: "pt-BR" },
  de: { name: "Deutsch", locale: "de-DE" },
  fr: { name: "Français", locale: "fr-FR" },
  it: { name: "Italiano", locale: "it-IT" },
  ja: { name: "日本語", locale: "ja-JP" },
  ru: { name: "Русский", locale: "ru-RU" },
  hi: { name: "हिन्दी", locale: "hi-IN" },
} as const;

export type Language = keyof typeof LANGUAGES;
export const LANGUAGE_CODES = Object.keys(LANGUAGES) as [Language, ...Language[]];
/** A text, or one text per plural form of the language (one, few, many, other). */
export type Messages = Record<string, string | Record<string, string>>;
type Params = Record<string, ReactNode>;

let current: Language = "en";
let messages: Messages = {};

export function isLanguage(code: unknown): code is Language {
  return typeof code === "string" && Object.hasOwn(LANGUAGES, code);
}

export function setLanguage(code: Language, texts: Messages): void {
  current = code;
  messages = texts;
}

export const language = (): Language => current;
/** For Intl: dates, numbers and currency names. */
export const locale = (): string => LANGUAGES[current].locale;

function lookup(text: string, count?: number): string {
  const key = text.trim();
  const found = Object.hasOwn(messages, key) ? messages[key] : undefined;
  const value = typeof found === "object" ? (found[new Intl.PluralRules(locale()).select(count ?? 0)] ?? found.other) : found;
  return value ? text.replace(key, () => value) : text;
}

const isEmpty = (v: ReactNode) => v === null || v === undefined || typeof v === "boolean";

function fill(text: string, params?: Params): string {
  if (!params) return text;
  return text.replace(/\{([A-Za-z0-9]+)\}/g, (whole, name: string) => (name in params ? (isEmpty(params[name]) ? "" : String(params[name])) : whole));
}

function fillNodes(text: string, params: Params): ReactNode {
  const parts = text.split(/(\{[A-Za-z0-9]+\})/).map((part) => {
    const name = /^\{([A-Za-z0-9]+)\}$/.exec(part)?.[1];
    return name && name in params ? params[name] : part;
  });
  return createElement(Fragment, null, ...parts);
}

export const tr = (text: string, params?: Params): string => fill(lookup(text), params);
export const trx = (text: string, params: Params): ReactNode => fillNodes(lookup(text), params);

function plural(one: string, other: string, count: number): string {
  const found = lookup(other, Math.abs(count));
  return found === other && Math.abs(count) === 1 ? one : found;
}
export const trn = (one: string, other: string, count: number, params?: Params): string => fill(plural(one, other, count), params);
export const trnx = (one: string, other: string, count: number, params: Params = {}): ReactNode => fillNodes(plural(one, other, count), params);

export const mark = <T,>(value: T): T => value;

const proxies = new WeakMap<object, object>();

/** The same object or list, with every text in it translated at the moment it is read. */
export function lazy<T extends object>(value: T): T {
  const known = proxies.get(value);
  if (known) return known as T;
  const proxy = new Proxy(value, {
    get(target, key, receiver) {
      const v: unknown = Reflect.get(target, key, receiver);
      if (typeof v === "string") return tr(v);
      const plain = v !== null && typeof v === "object" && !("$$typeof" in v) && (Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype);
      return plain ? lazy(v as object) : v;
    },
  });
  proxies.set(value, proxy);
  return proxy;
}
