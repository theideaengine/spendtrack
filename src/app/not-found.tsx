import Link from "next/link";
import { tr } from "@/lib/i18n";

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="card p-8 w-full max-w-md text-center">
        <p className="text-sm text-coral mb-2">404</p>
        <h1>{tr("No such page")}</h1>
        <p className="text-sm text-ink-muted mt-2">
          {tr("This page does not exist.")}
        </p>
        <Link href="/dashboard" className="btn-primary inline-block mt-6">
          {tr("Back to the overview")}
        </Link>
      </div>
    </div>
  );
}
