"use client";

import Link from "next/link";
import { useEffect } from "react";
import { tr, trx } from "@/lib/i18n";

export default function Error({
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
    <div className="min-h-[70vh] flex items-center justify-center p-4">
      <div className="card p-8 w-full max-w-md text-center">
        <p className="text-sm text-coral mb-2">
          {tr("Something broke")}
        </p>
        <h1>{tr("This page could not load")}</h1>
        <p className="text-sm text-ink-muted mt-2">
          {trx("Nothing was saved. Try again. If it keeps failing, run {part}.", { part: <code>docker compose logs app</code> })}
        </p>
        {error.digest && (
          <p className="text-xs text-ink-muted mt-3 tabular-nums">{trx("ref {digest}", { digest: error.digest })}</p>
        )}
        <div className="flex items-center justify-center gap-3 mt-6">
          <button type="button" onClick={reset} className="btn-primary">
            {tr("Try again")}
          </button>
          <Link href="/dashboard" className="btn-secondary hover:no-underline">
            {tr("Overview")}
          </Link>
        </div>
      </div>
    </div>
  );
}
