"use client";

import { useEffect } from "react";
import { tr, trx } from "@/lib/i18n";

/** A failing page keeps the menu: this boundary sits inside the app layout. */
export default function PageError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // The digest is the key into `docker compose logs app` for this failure.
    console.error(error);
  }, [error]);

  return (
    <div className="card mx-auto mt-8 w-full max-w-md p-8 text-center">
      <p className="mb-2 text-sm text-coral">{tr("Something broke")}</p>
      <h1>{tr("This page could not load")}</h1>
      <p className="mt-2 text-sm text-ink-muted">
        {trx("Nothing was saved. Try again. If it keeps failing, run {part}.", { part: <code>docker compose logs app</code> })}
      </p>
      {error.digest && <p className="mt-3 text-xs text-ink-muted tabular-nums">{trx("ref {digest}", { digest: error.digest })}</p>}
      <button type="button" onClick={reset} className="btn-primary mt-6">
        {tr("Try again")}
      </button>
    </div>
  );
}
