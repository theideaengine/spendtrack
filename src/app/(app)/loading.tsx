// Every (app) page is force-dynamic and queries Postgres, so navigation used to
// sit on the old page with no feedback until the new one had fully rendered.
import { tr } from "@/lib/i18n";

export default function Loading() {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true" aria-label={tr("Loading")}>
      <div className="h-8 w-48 rounded-lg bg-line" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="card h-24" />
        ))}
      </div>
      <div className="card h-72" />
    </div>
  );
}
