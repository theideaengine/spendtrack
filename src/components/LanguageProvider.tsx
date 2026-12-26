"use client";

import { setLanguage, type Language, type Messages } from "@/lib/i18n";

/** Hands the language to the browser before anything below it renders, so its texts match the server's. */
export function LanguageProvider({ code, messages, children }: { code: Language; messages: Messages; children: React.ReactNode }) {
  setLanguage(code, messages);
  return <>{children}</>;
}
