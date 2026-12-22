import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Backfill alt="" on any <img> tag missing an alt attribute so screen readers
// skip it cleanly instead of announcing the raw src URL. A per-image fallback
// (e.g. the post title) can be passed in; otherwise defaults to empty
// (decorative), which is the safe WCAG choice when we don't know the content.
export function ensureImageAlts(html: string, fallback = ""): string {
  return html.replace(/<img\b([^>]*)>/gi, (match, attrs) => {
    if (/\balt\s*=/i.test(attrs)) return match;
    const safe = fallback.replace(/"/g, "&quot;");
    return `<img${attrs} alt="${safe}">`;
  });
}

// Rewrite insecure http:// variants of known-safe domains to https. Runs at
// save time in the editor API and again at render time as a safety net, so a
// post that was typed with "https" but stored as "http" still comes out right.
const HTTP_TO_HTTPS_PATTERNS: Array<[RegExp, string]> = [
  [/http:\/\/(www\.)?ateliershreenu\.com/gi, "https://ateliershreenu.com"],
  [/http:\/\/(www\.)?thevrindavanproject\.com/gi, "https://thevrindavanproject.com"],
  [/http:\/\/coa\.gov\.in/gi, "https://www.coa.gov.in"],
];

export function normalizeHttpLinks(input: string | null | undefined): string {
  if (!input) return "";
  let out = input;
  for (const [pattern, replacement] of HTTP_TO_HTTPS_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}
