import { NextResponse } from "next/server";

/**
 * Start-before-end check for a PATCH, against the row as stored. The update schemas can only
 * compare two dates that arrive in the SAME request; a PATCH that moves just one of them
 * (the edit dialog sends both, an API call may not) could cross the stored other one.
 * `patch` undefined = field not sent (keep stored), null = cleared.
 */
export function mergedOrderError(
  stored: { first: Date | null; last: Date | null },
  patch: { first?: string | null; last?: string | null },
  message: string,
  field: string,
): NextResponse | null {
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
  const first = patch.first !== undefined ? patch.first : day(stored.first);
  const last = patch.last !== undefined ? patch.last : day(stored.last);
  if (first && last && last < first) {
    return NextResponse.json(
      { error: "Validation failed", details: { formErrors: [], fieldErrors: { [field]: [message] } } },
      { status: 400 },
    );
  }
  return null;
}
