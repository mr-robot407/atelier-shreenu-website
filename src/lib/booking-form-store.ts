// Shared draft store for the Contact form and the /book/ form.
//
// Agreed in the 24 Nov site-updates meeting: name, email, phone, project type,
// project location, and pin code are mandatory globally and prefill in both
// directions. A visitor who types into either form should see those values
// already filled in when they land on the other, in the same session.
//
// Separate from the as_pending_booking key — that one is the Razorpay-order
// stash owned by /book/ + /book/thanks and has a different lifecycle (gets
// cleared after confirm-paid succeeds).

const STORAGE_KEY = "as_booking_draft";

export type BookingDraft = {
  name?: string;
  email?: string;
  phone?: string;
  projectType?: string;
  projectLocation?: string;
  pinCode?: string;
};

function hasStorage(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const key = "__as_probe__";
    window.sessionStorage.setItem(key, "1");
    window.sessionStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function loadBookingDraft(): BookingDraft {
  if (!hasStorage()) return {};
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    // Defensive — strip anything that isn't a string so bad data from an
    // older schema can't throw downstream.
    const out: BookingDraft = {};
    for (const key of [
      "name",
      "email",
      "phone",
      "projectType",
      "projectLocation",
      "pinCode",
    ] as const) {
      const v = parsed[key];
      if (typeof v === "string") out[key] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function saveBookingDraft(partial: BookingDraft): void {
  if (!hasStorage()) return;
  try {
    const current = loadBookingDraft();
    const next: BookingDraft = { ...current };
    for (const [key, value] of Object.entries(partial) as Array<
      [keyof BookingDraft, string | undefined]
    >) {
      if (value === undefined) continue;
      if (value === "") delete next[key];
      else next[key] = value;
    }
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage quota / private mode. Swallow — the backend persistence we
    // added in /api/booking/create-order is the durable copy.
  }
}

export function clearBookingDraft(): void {
  if (!hasStorage()) return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Same reason as saveBookingDraft — nothing to recover.
  }
}

export const PROJECT_TYPES = [
  "Residential",
  "Commercial",
  "Hospitality",
  "Other",
] as const;

export type ProjectType = (typeof PROJECT_TYPES)[number];
