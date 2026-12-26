// Every English text of the app that needs a translation: `node scripts/i18n-keys.mjs` prints them as JSON.
// With a language code it prints only what src/lib/messages/<code>.json is missing: `node scripts/i18n-keys.mjs de`
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const SRC = path.resolve(import.meta.dirname, "../src");

/** @returns {Map<string, { plural: string | null, files: Set<string> }>} English text → the singular (for plurals) and the files */
export function collectKeys() {
  const keys = new Map();
  const add = (text, file, plural = null) => {
    const key = text.trim();
    const entry = keys.get(key) ?? { plural, files: new Set() };
    if (keys.has(key) && (entry.plural === null) !== (plural === null)) throw new Error(`"${key}" is used with and without a number (${file})`);
    entry.files.add(file);
    keys.set(key, entry);
  };
  const literal = (n) => (n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : null);
  for (const name of fs.readdirSync(SRC, { recursive: true })) {
    const file = String(name).replaceAll("\\", "/");
    if (!/\.tsx?$/.test(file) || file === "lib/i18n.ts") continue;
    const sf = ts.createSourceFile(file, fs.readFileSync(path.join(SRC, file), "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const inConstant = (n) => {
      const text = literal(n);
      if (text !== null && !(ts.isPropertyAssignment(n.parent) && n.parent.name === n) && /[a-z]/.test(text) && (/^[A-Z]/.test(text) || (ts.isPropertyAssignment(n.parent) && n.parent.name.getText() === "label"))) add(text, file);
      if (!ts.isFunctionLike(n)) ts.forEachChild(n, inConstant);
    };
    const visit = (n) => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        const fn = n.expression.text;
        if (fn === "tr" || fn === "trx") {
          const text = literal(n.arguments[0]);
          if (text !== null) add(text, file);
          else if (fn === "trx") throw new Error(`trx() needs the text itself (${file})`);
        } else if (fn === "trn" || fn === "trnx") {
          const [one, other] = [literal(n.arguments[0]), literal(n.arguments[1])];
          if (one === null || other === null) throw new Error(`${fn}() needs both texts themselves (${file})`);
          add(other, file, one.trim());
        } else if (fn === "lazy" || fn === "mark") inConstant(n.arguments[0]);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return keys;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const code = process.argv[2];
  const have = code ? JSON.parse(fs.readFileSync(path.join(SRC, `lib/messages/${code}.json`), "utf8")) : {};
  const out = [...collectKeys()].filter(([key]) => !Object.hasOwn(have, key)).map(([text, k]) => ({ text, ...(k.plural ? { singular: k.plural } : {}), seenIn: [...k.files].slice(0, 2) }));
  console.log(JSON.stringify(out, null, 1));
}
