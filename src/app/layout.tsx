import type { Metadata } from "next";
import { Outfit } from "next/font/google";
import { LanguageProvider } from "@/components/LanguageProvider";
import "./globals.css";
import { tr } from "@/lib/i18n";
import { loadLanguage, MESSAGES } from "@/lib/language";

// Outfit has no Cyrillic, Devanagari, Chinese or Japanese letters: those come from the system font. Without the adjusted
// Arial that next/font adds, which has one weight only and makes the browser fake every bold letter.
const outfit = Outfit({ subsets: ["latin", "latin-ext"], variable: "--font-body", display: "swap", adjustFontFallback: false });

export async function generateMetadata(): Promise<Metadata> {
  await loadLanguage();
  return {
    title: tr("Spending tracker"),
    description: tr("Track spending, set monthly budgets, see where the money goes. Private, self-hosted."),
    robots: { index: false, follow: false },
    icons: { icon: "/favicon.svg" },
  };
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const language = await loadLanguage();
  return (
    <html lang={language} className={outfit.variable}>
      <body className="font-sans antialiased">
        <LanguageProvider code={language} messages={MESSAGES[language]}>{children}</LanguageProvider>
      </body>
    </html>
  );
}
