// Studio policy: accept only 10-digit Indian mobile numbers. Strip spaces and
// hyphens, then an optional +91, 91 or leading 0 prefix, then require 10
// digits beginning with 6-9. Shared by Contact + /book/ forms and by the
// /api/contact and /api/booking/* handlers so a bot can't slip past the UI.

export function normalizeIndianMobile(raw: string): string | null {
  const stripped = String(raw ?? "").replace(/[\s-]/g, "");
  const noPrefix = stripped.replace(/^(?:\+?91|0)/, "");
  return /^[6-9]\d{9}$/.test(noPrefix) ? noPrefix : null;
}

export function isValidIndianMobile(raw: string): boolean {
  return normalizeIndianMobile(raw) !== null;
}
