"use client";

import { Outfit } from "next/font/google";
import { tr, trx } from "@/lib/i18n";

const outfit = Outfit({ subsets: ["latin", "latin-ext"], display: "swap" });

// Replaces the root layout when the layout itself throws, so it cannot rely on
// globals.css: the Coastline values are inline and the font is loaded here.
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        className={outfit.className}
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0a2236",
          color: "#eef5fa",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        <div
          style={{
            background: "#0f2d47",
            border: "1px solid rgba(180,214,240,0.18)",
            borderRadius: 20,
            padding: 32,
            maxWidth: 420,
            textAlign: "center",
          }}
        >
          <h1 style={{ fontSize: 24, fontWeight: 500, margin: 0 }}>{tr("This page could not start")}</h1>
          <p style={{ fontSize: 14, color: "#b0c3d3", marginTop: 8 }}>
            {tr("Nothing was saved. Try again. If it keeps failing, run docker compose logs app.")}
          </p>
          {error.digest && (
            <p style={{ fontSize: 12, color: "#b0c3d3" }}>{trx("ref {digest}", { digest: error.digest })}</p>
          )}
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: 16,
              padding: "12px 24px",
              borderRadius: 9999,
              border: "none",
              background: "#ffa88c",
              color: "#2a1208",
              fontFamily: "inherit",
              fontSize: 14,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {tr("Try again")}
          </button>
        </div>
      </body>
    </html>
  );
}
