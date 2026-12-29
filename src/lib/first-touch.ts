// First-touch attribution. Captures utm_* params, gclid, the landing URL
// and the referrer on the FIRST page the visitor lands on, and keeps that
// snapshot for 30 days in localStorage. Later enquiries and booking form
// submissions include these fields as hidden inputs so the studio can tell
// paid-ad enquiries apart from organic ones. Subsequent visits never
// overwrite the stored touch — that is the whole point of "first" touch.

const KEY = "as_first_touch";
const TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type FirstTouch = {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
  gclid?: string;
  landing_page?: string;
  referrer?: string;
  captured_at: string;
};

const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "gclid",
] as const;

type Stored = FirstTouch & { expires: number };

export function captureFirstTouch(): void {
  if (typeof window === "undefined") return;
  if (loadFirstTouch()) return;

  const params = new URLSearchParams(window.location.search);
  const touch: FirstTouch = {
    captured_at: new Date().toISOString(),
    landing_page: window.location.pathname + window.location.search,
  };
  for (const key of UTM_KEYS) {
    const v = params.get(key);
    if (v) touch[key] = v;
  }
  const referrer = document.referrer;
  if (referrer && !referrer.includes(window.location.host)) {
    touch.referrer = referrer;
  }

  // Only persist when there is a marketing or referral signal, so purely
  // direct visits don't fill the CRM with empty rows.
  const hasSignal =
    touch.utm_source ||
    touch.utm_medium ||
    touch.utm_campaign ||
    touch.gclid ||
    touch.referrer;
  if (!hasSignal) return;

  try {
    const stored: Stored = { ...touch, expires: Date.now() + TTL_MS };
    localStorage.setItem(KEY, JSON.stringify(stored));
  } catch {
    // Private mode / quota exceeded — safe to ignore.
  }
}

export function loadFirstTouch(): FirstTouch | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Stored;
    if (!parsed.expires || parsed.expires < Date.now()) {
      localStorage.removeItem(KEY);
      return null;
    }
    const { expires: _expires, ...touch } = parsed;
    return touch;
  } catch {
    return null;
  }
}

// Flatten the first-touch object into the dot-free field names used by the
// enquiry and booking payloads. Keys are intentionally snake_case so they
// line up with what Google Ads and server-side logs expect.
export function firstTouchToFields(touch: FirstTouch | null): Record<string, string> {
  if (!touch) return {};
  const out: Record<string, string> = {};
  for (const key of UTM_KEYS) {
    const v = touch[key];
    if (v) out[`first_touch_${key}`] = v;
  }
  if (touch.landing_page) out.first_touch_landing_page = touch.landing_page;
  if (touch.referrer) out.first_touch_referrer = touch.referrer;
  if (touch.captured_at) out.first_touch_captured_at = touch.captured_at;
  return out;
}
