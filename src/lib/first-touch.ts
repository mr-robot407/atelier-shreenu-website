// Attribution captured in the browser and forwarded with every enquiry
// and booking submission. Two records are kept side-by-side in
// localStorage:
//
//   - as_first_touch — snapshot of the FIRST visit that carried a
//                      marketing or referral signal. Never overwritten.
//                      30-day TTL.
//   - as_last_touch  — snapshot of the MOST RECENT visit that carried a
//                      marketing signal (utm_*, gclid, gbraid, wbraid).
//                      Overwritten on every such visit so an old gclid
//                      never sits beside a newer gbraid. 30-day TTL.
//
// gbraid and wbraid are Google Ads click IDs for iOS 14+ ATT and web-to-
// app journeys respectively; they appear in place of gclid when the user
// hasn't granted ATT consent. Capture all three so no paid click is lost.
//
// Studio and server see these as first_touch_* and last_touch_* fields on
// every enquiry / booking payload (see firstTouchToFields / lastTouchToFields).

const FIRST_KEY = "as_first_touch";
const LAST_KEY = "as_last_touch";
const TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type Touch = {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
  gclid?: string;
  gbraid?: string;
  wbraid?: string;
  landing_page?: string;
  referrer?: string;
  captured_at: string;
};

// Back-compat alias — existing callers still import { FirstTouch }.
export type FirstTouch = Touch;

const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "gclid",
  "gbraid",
  "wbraid",
] as const;

type Stored = Touch & { expires: number };

// Read URL + referrer into a Touch object. Returns null when no
// marketing or referral signal is present — purely direct visits don't
// write a row either way.
function readTouchFromWindow(): Touch | null {
  const params = new URLSearchParams(window.location.search);
  const touch: Touch = {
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
  const hasSignal =
    touch.utm_source ||
    touch.utm_medium ||
    touch.utm_campaign ||
    touch.gclid ||
    touch.gbraid ||
    touch.wbraid ||
    touch.referrer;
  return hasSignal ? touch : null;
}

function writeTouch(key: string, touch: Touch): void {
  try {
    const stored: Stored = { ...touch, expires: Date.now() + TTL_MS };
    localStorage.setItem(key, JSON.stringify(stored));
  } catch {
    // Private mode / quota exceeded — safe to ignore.
  }
}

function readTouch(key: string): Touch | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Stored;
    if (!parsed.expires || parsed.expires < Date.now()) {
      localStorage.removeItem(key);
      return null;
    }
    const { expires: _expires, ...touch } = parsed;
    return touch;
  } catch {
    return null;
  }
}

export function captureFirstTouch(): void {
  if (typeof window === "undefined") return;
  // First-touch is write-once: do nothing if a row already exists, so
  // the visitor's original source is preserved across repeat visits.
  if (readTouch(FIRST_KEY)) {
    // Still refresh last-touch on this visit.
    captureLastTouch();
    return;
  }
  const touch = readTouchFromWindow();
  if (!touch) return;
  writeTouch(FIRST_KEY, touch);
  // The first marketing visit is also the latest marketing visit —
  // seed last-touch with the same values so a visitor who converts
  // immediately after a single ad click has a complete last-touch row.
  writeTouch(LAST_KEY, touch);
}

export function captureLastTouch(): void {
  if (typeof window === "undefined") return;
  const touch = readTouchFromWindow();
  if (!touch) return;
  // Replace the entire row, not merge: an old gclid must not sit next
  // to a new gbraid. The previous visit's first-touch stays untouched.
  writeTouch(LAST_KEY, touch);
}

export function loadFirstTouch(): Touch | null {
  if (typeof window === "undefined") return null;
  return readTouch(FIRST_KEY);
}

export function loadLastTouch(): Touch | null {
  if (typeof window === "undefined") return null;
  return readTouch(LAST_KEY);
}

// Flatten a Touch object into the dot-free field names used by the
// enquiry and booking payloads. `prefix` controls which namespace they
// land in (first_touch / last_touch) so the studio can tell the two
// snapshots apart on the notify email and in DynamoDB.
function touchToFields(
  touch: Touch | null,
  prefix: "first_touch" | "last_touch",
): Record<string, string> {
  if (!touch) return {};
  const out: Record<string, string> = {};
  for (const key of UTM_KEYS) {
    const v = touch[key];
    if (v) out[`${prefix}_${key}`] = v;
  }
  if (touch.landing_page) out[`${prefix}_landing_page`] = touch.landing_page;
  if (touch.referrer) out[`${prefix}_referrer`] = touch.referrer;
  if (touch.captured_at) out[`${prefix}_captured_at`] = touch.captured_at;
  return out;
}

export function firstTouchToFields(touch: Touch | null): Record<string, string> {
  return touchToFields(touch, "first_touch");
}

export function lastTouchToFields(touch: Touch | null): Record<string, string> {
  return touchToFields(touch, "last_touch");
}

// Convenience: read both snapshots and flatten them to the submission
// field names in one call. Callers used to do this manually for
// first-touch only; last-touch rides along so neither side has to
// remember to include it.
export function attributionFields(): Record<string, string> {
  return {
    ...firstTouchToFields(loadFirstTouch()),
    ...lastTouchToFields(loadLastTouch()),
  };
}
