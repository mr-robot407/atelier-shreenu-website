"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { bookingTermsFor } from "@/content/booking-terms";
import { detectVariant } from "@/lib/ncr-pincodes";
import {
  loadBookingDraft,
  saveBookingDraft,
  PROJECT_TYPES,
} from "@/lib/booking-form-store";
import { loadFirstTouch, firstTouchToFields } from "@/lib/first-touch";
import { isValidIndianMobile } from "@/lib/phone";
import { site } from "@/content/site";

type RazorpayResponse = {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
};
type RazorpayInstance = {
  open: () => void;
  on: (event: string, callback: (payload: unknown) => void) => void;
};
declare global {
  interface Window {
    Razorpay?: new (options: {
      key: string;
      amount: number;
      currency: string;
      order_id: string;
      name: string;
      description?: string;
      image?: string;
      prefill?: { name?: string; email?: string; contact?: string };
      notes?: Record<string, string>;
      theme?: { color?: string };
      handler: (resp: RazorpayResponse) => void;
      modal?: { ondismiss?: () => void };
    }) => RazorpayInstance;
  }
}

const RAZORPAY_SRC = "https://checkout.razorpay.com/v1/checkout.js";

async function ensureRazorpayLoaded(): Promise<void> {
  if (typeof window === "undefined") return;
  if (window.Razorpay) return;
  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${RAZORPAY_SRC}"]`,
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("checkout.js failed to load")), { once: true });
      return;
    }
    const s = document.createElement("script");
    s.src = RAZORPAY_SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("checkout.js failed to load"));
    document.body.appendChild(s);
  });
}

type Kind = "discovery_call" | "project_discussion" | "site_walkthrough";
type Variant = "any" | "ncr" | "outside_ncr";
type Path =
  | "complimentary"
  | "online_meeting"
  | "site_visit_ncr"
  | "site_visit_outside";

const PATHS: {
  key: Path;
  kind: Kind;
  variant: Variant;
  title: string;
  sub: string;
  duration: string;
  price: string;
}[] = [
  {
    key: "complimentary",
    kind: "discovery_call",
    variant: "any",
    title: "Complimentary Discovery Call",
    sub: "A ten-minute introduction with the founding partner.",
    duration: "10 minutes",
    price: "Complimentary",
  },
  {
    key: "online_meeting",
    kind: "project_discussion",
    variant: "any",
    title: "Project Discussion · Online",
    sub: "A thirty-minute review of your brief, on Google Meet.",
    duration: "30 minutes",
    price: "₹1,770 (incl. 18% GST)",
  },
  {
    key: "site_visit_ncr",
    kind: "site_walkthrough",
    variant: "ncr",
    title: "Site Visit · Within NCR",
    sub: "On-site conversation and assessment across Delhi NCR.",
    duration: "60 minutes",
    price: "₹3,540 (incl. 18% GST)",
  },
  {
    key: "site_visit_outside",
    kind: "site_walkthrough",
    variant: "outside_ncr",
    title: "Site Visit · Outside NCR",
    sub: "On-site conversation and assessment beyond NCR.",
    duration: "2 hours on site",
    price: "₹7,080 (incl. 18% GST)",
  },
];

function pathFromQuery(kind: string | null, variant: string | null): Path {
  if (kind === "project_discussion") return "online_meeting";
  if (kind === "site_walkthrough")
    return variant === "outside_ncr" ? "site_visit_outside" : "site_visit_ncr";
  return "complimentary";
}

function todayIsoInIst(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  const d = parts.find((p) => p.type === "day")?.value;
  return `${y}-${m}-${d}`;
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function formatSlot(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Kolkata",
  });
}

function formatDateLabel(iso: string): string {
  return new Date(iso + "T00:00:00").toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Asia/Kolkata",
  });
}

export default function BookPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-warm-ivory" />}>
      <BookPageInner />
    </Suspense>
  );
}

function BookPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const initialPath = pathFromQuery(
    searchParams.get("kind"),
    searchParams.get("variant"),
  );
  const [pathKey, setPathKey] = useState<Path>(initialPath);
  const path = PATHS.find((p) => p.key === pathKey) ?? PATHS[0];
  const isPaid = path.kind !== "discovery_call";
  // Lock the format selection when the URL carries ?lock=1 (used from
  // deep-linked ack emails so the client can't change consultation type mid-flow).
  const locked = searchParams.get("lock") === "1";
  // ?test=<token> → create-order overrides amount to ₹5 when the token matches
  // BOOKING_TEST_TOKEN server-side. For end-to-end verification of the paid flow.
  const testToken = searchParams.get("test") ?? "";
  // The banner is painted only once the server confirms the token — the
  // old client-side "if testToken present, show banner" leaked the env var
  // name to any visitor who appended ?test=anything.
  const [testBannerOn, setTestBannerOn] = useState(false);
  useEffect(() => {
    if (!testToken) return;
    let cancelled = false;
    fetch("/api/booking/validate-test-token/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: testToken }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data?.valid) setTestBannerOn(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [testToken]);

  // Every appointment needs at least 3 days' notice (Ranjeet, 23 Dec).
  // The date picker's min + default both start 3 days out.
  const today = useMemo(() => todayIsoInIst(), []);
  const minDate = useMemo(() => addDaysIso(today, 3), [today]);
  const [date, setDate] = useState<string>(minDate);
  const [slots, setSlots] = useState<string[]>([]);
  const [slotsError, setSlotsError] = useState<"paused" | "unavailable" | null>(
    null,
  );
  const [selectedSlot, setSelectedSlot] = useState<string>("");
  const [loading, setLoading] = useState(false);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [projectType, setProjectType] = useState<string>("");
  const [projectLocation, setProjectLocation] = useState("");
  const [sitePin, setSitePin] = useState("");
  const [siteAddress, setSiteAddress] = useState("");
  const [mapLink, setMapLink] = useState("");
  const [pinMismatch, setPinMismatch] = useState<string | null>(null);

  // Prefill from the shared Contact ↔ Book draft if the visitor typed into
  // the enquiry form earlier in this session. Agreed in the 24 Nov meeting.
  useEffect(() => {
    const draft = loadBookingDraft();
    if (draft.name) setName(draft.name);
    if (draft.email) setEmail(draft.email);
    if (draft.phone) setPhone(draft.phone);
    if (draft.projectType) setProjectType(draft.projectType);
    if (draft.projectLocation) setProjectLocation(draft.projectLocation);
    if (draft.pinCode) setSitePin(draft.pinCode);
  }, []);
  const [status, setStatus] = useState<"idle" | "submitting" | "error">("idle");
  const [errMsg, setErrMsg] = useState<string>("");

  const [termsOpen, setTermsOpen] = useState(false);
  const [ackAll, setAckAll] = useState(false);
  const [holdToken, setHoldToken] = useState<string>("");
  const holdRef = useRef<AbortController | null>(null);

  useEffect(() => {
    // Keep the previous slot grid visible while we refetch. The old grid
    // dims via the `loading` flag instead of being swapped for a "Loading
    // slots." line, which was reading as a flicker on every path change.
    let cancelled = false;
    setLoading(true);
    setSelectedSlot("");
    setHoldToken("");
    if (holdRef.current) holdRef.current.abort();
    const params = new URLSearchParams({ date, kind: path.kind });
    if (path.variant !== "any") params.set("variant", path.variant);
    fetch(`/api/booking/slots/?${params}`)
      .then(async (r) => ({ ok: r.ok, status: r.status, data: await r.json() }))
      .then(({ ok, data }) => {
        if (cancelled) return;
        if (!ok) {
          setSlots([]);
          setSlotsError(data?.error === "bookings_paused" ? "paused" : "unavailable");
          return;
        }
        setSlots(Array.isArray(data.slots) ? data.slots : []);
        setSlotsError(null);
      })
      .catch(() => {
        if (!cancelled) {
          setSlots([]);
          setSlotsError("unavailable");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [date, path.kind, path.variant]);

  function selectPath(next: Path) {
    if (locked) return;
    setPathKey(next);
    setStatus("idle");
    setErrMsg("");
    setAckAll(false);
    setPinMismatch(null);
    // Use the DOM History API directly so the URL stays in sync for sharing
    // and the browser back button, but useSearchParams does not re-render
    // the entire /book/ page on every PATH click (that re-render was
    // visible as a flicker on the cards + the slot grid).
    if (typeof window !== "undefined") {
      const params = new URLSearchParams();
      const p = PATHS.find((x) => x.key === next)!;
      params.set("kind", p.kind);
      if (p.kind === "site_walkthrough") params.set("variant", p.variant);
      if (testToken) params.set("test", testToken);
      window.history.replaceState(
        null,
        "",
        `/book/?${params.toString()}`,
      );
    }
  }

  function selectSlot(slot: string) {
    setSelectedSlot(slot);
    setHoldToken("");
    if (holdRef.current) holdRef.current.abort();
    const ctrl = new AbortController();
    holdRef.current = ctrl;
    fetch("/api/booking/hold/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slot_iso: slot,
        booking_kind: path.kind,
        variant: path.variant === "any" ? "" : path.variant,
      }),
      signal: ctrl.signal,
    })
      .then((r) => r.json())
      .then((data) => {
        if (!ctrl.signal.aborted && data.hold_token) {
          setHoldToken(data.hold_token);
        }
      })
      .catch(() => {});
  }

  async function confirmDiscovery(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSlot) return;
    if (!isValidIndianMobile(phone)) {
      setStatus("error");
      setErrMsg(
        "Please enter a valid Indian mobile number — 10 digits starting with 6, 7, 8 or 9.",
      );
      return;
    }
    setStatus("submitting");
    setErrMsg("");
    try {
      const res = await fetch("/api/booking/confirm-discovery/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          first_name: name,
          slot_iso: selectedSlot,
          hold_token: holdToken,
          phone,
          project_type: projectType,
          project_location: projectLocation,
          pin_code: sitePin,
          ...firstTouchToFields(loadFirstTouch()),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setStatus("error");
        setErrMsg(data.error || "Could not confirm the booking.");
        return;
      }
      // Use the signed token the server mints — /book/thanks/ verifies
      // it before showing the confirmed state, instead of trusting slot
      // from the URL.
      const data = await res.json().catch(() => ({}));
      const tokenParam = data.thanks_token
        ? `?token=${encodeURIComponent(data.thanks_token)}`
        : "";
      router.push(`/book/thanks/${tokenParam}`);
    } catch {
      setStatus("error");
      setErrMsg("Network error. Please try again.");
    }
  }

  function openTerms(e: React.FormEvent) {
    e.preventDefault();
    if (
      !selectedSlot ||
      !name ||
      !email ||
      !phone ||
      !projectType ||
      !projectLocation ||
      sitePin.length !== 6
    )
      return;
    if (!isValidIndianMobile(phone)) {
      setStatus("error");
      setErrMsg(
        "Please enter a valid Indian mobile number — 10 digits starting with 6, 7, 8 or 9.",
      );
      return;
    }
    setTermsOpen(true);
  }

  async function proceedToPayment() {
    if (!ackAll) return;
    setStatus("submitting");
    setErrMsg("");
    try {
      // 1. Ask the server for a Razorpay order — same validation as the old
      //    create-payment-link path, but returns an order_id for on-page
      //    checkout instead of a hosted redirect URL.
      const res = await fetch("/api/booking/create-order/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          first_name: name,
          slot_iso: selectedSlot,
          booking_kind: path.kind,
          variant: path.variant,
          terms_accepted_at: new Date().toISOString(),
          hold_token: holdToken,
          phone,
          project_type: projectType,
          project_location: projectLocation,
          pin_code: sitePin,
          ...(testToken ? { test_token: testToken } : {}),
          ...(path.kind === "site_walkthrough" ? { site_address: siteAddress } : {}),
          ...(path.kind === "site_walkthrough" && mapLink ? { map_link: mapLink } : {}),
          ...firstTouchToFields(loadFirstTouch()),
        }),
      });
      const order = await res.json().catch(() => ({}));
      if (!res.ok || !order.order_id) {
        setStatus("error");
        setErrMsg(order.error || "Could not initialise payment.");
        setTermsOpen(false);
        return;
      }

      // 2. Stash the booking spec so /book/thanks can fire the client
      //    confirmation + studio notify on load. Same safety-net semantics as
      //    the Payment Link flow.
      try {
        sessionStorage.setItem(
          "as_pending_booking",
          JSON.stringify({
            email,
            first_name: name,
            slot_iso: selectedSlot,
            booking_kind: path.kind,
            variant: path.variant,
            razorpay_order_id: order.order_id,
            phone,
            project_type: projectType,
            project_location: projectLocation,
            pin_code: sitePin,
            ...(path.kind === "site_walkthrough" ? { site_address: siteAddress } : {}),
            ...(path.kind === "site_walkthrough" && mapLink ? { map_link: mapLink } : {}),
          }),
        );
      } catch {
        // sessionStorage may be blocked (private mode); Lambda webhook is
        // the primary confirmation path either way.
      }

      // 3. Load checkout.js if not already present.
      await ensureRazorpayLoaded();
      if (!window.Razorpay) throw new Error("checkout.js unavailable");

      // 4. Open the modal.
      const razorpay = new window.Razorpay({
        key: order.key_id,
        amount: order.amount,
        currency: order.currency,
        order_id: order.order_id,
        name: "Atelier Shreenu",
        description: order.description ?? path.title,
        prefill: { name, email },
        notes: {
          booking_kind: path.kind,
          variant: path.variant,
          slot_iso: selectedSlot,
        },
        theme: { color: "#63272C" },
        handler: async (resp) => {
          // 5. Verify the signature server-side. If verification fails we do
          //    NOT send the client to thanks — surface the error instead.
          try {
            const verifyRes = await fetch("/api/verify-payment/", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                razorpay_order_id: resp.razorpay_order_id,
                razorpay_payment_id: resp.razorpay_payment_id,
                razorpay_signature: resp.razorpay_signature,
              }),
            });
            const verifyJson = await verifyRes.json().catch(() => ({}));
            if (!verifyRes.ok || !verifyJson.verified) {
              throw new Error(verifyJson.error ?? "Signature verification failed");
            }

            // 6. Send them to the thanks page. /book/thanks verifies the
            //    Dynamo booking row via /api/booking/thanks-context?order_id=…
            //    before showing the "confirmed" copy, so kind/slot are
            //    read from the server, not the URL. payment_id rides along
            //    only to key the Meta/GA Purchase event and the confirm-
            //    paid retry.
            const params = new URLSearchParams({
              order_id: resp.razorpay_order_id,
              payment_id: resp.razorpay_payment_id,
            });
            router.push(`/book/thanks/?${params.toString()}`);
          } catch (err) {
            setStatus("error");
            setErrMsg(
              (err as Error).message ||
                "We received a payment but could not verify it. Please contact us and we will sort it out.",
            );
            setTermsOpen(false);
          }
        },
        modal: {
          ondismiss: () => {
            setStatus("idle");
            setErrMsg("Payment cancelled. Try again whenever you are ready.");
          },
        },
      });

      razorpay.on("payment.failed", (payload: unknown) => {
        const reason =
          (payload as { error?: { description?: string } })?.error?.description ??
          "Payment failed. Please try again or reach us at info@ateliershreenu.com.";
        setStatus("error");
        setErrMsg(reason);
      });

      razorpay.open();
    } catch (err) {
      setStatus("error");
      setErrMsg(
        (err as Error).message === "checkout.js failed to load"
          ? "Could not reach the payment provider. Check your connection and try again."
          : "Network error. Please try again.",
      );
      setTermsOpen(false);
    }
  }

  const inputBase =
    "block w-full border border-stone bg-warm-ivory px-4 py-3 rounded-[8px] focus:outline-none focus:border-charcoal";
  const fieldLabel = "block text-[13px] text-charcoal/70 mb-2";
  const blockHeading =
    "font-serif text-[22px] md:text-[24px] leading-tight text-charcoal";
  const blockLabel = "text-[11px] uppercase tracking-[0.14em] text-warm-grey";

  return (
    <main className="min-h-screen overflow-x-hidden bg-warm-ivory font-sans text-charcoal">
      {testBannerOn && (
        <div className="bg-amber-100 border-b border-amber-300 text-amber-900 text-center text-xs py-2 px-4 font-medium">
          Test mode. Paid tiers charge ₹5.
        </div>
      )}
      <div className="max-w-3xl mx-auto px-6 py-16">
        <Link
          href="/"
          className="text-[11px] text-warm-grey uppercase tracking-[0.14em] hover:text-charcoal transition-colors"
        >
          Return to the atelier
        </Link>

        {/* Letterhead header — the one quiet moment of the page. Reads like a
            signed letter rather than a Calendly form. Hidden on mobile where
            the viewport is too narrow for the two-column signed-letter shape
            to land; the H1 + sub-head carry the opening instead. */}
        <header className="mt-6 md:mt-10 border-b border-stone/60 pb-8 md:pb-10">
          <div className="hidden md:flex md:flex-row md:items-start md:justify-between md:gap-10">
            <div>
              <p className="font-serif italic text-[20px] text-charcoal">
                Atelier Shreenu
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-warm-grey">
                Celebrity Homes, Palam Vihar<br />Gurugram, Haryana 122017
              </p>
            </div>
            <div className="md:text-right">
              <p className={blockLabel}>By appointment</p>
              <p className="mt-2 text-[13px] leading-relaxed text-charcoal/80">
                Ranjeet Mukherjee, Architect<br />Shreenu Mukherjee, Interior Designer
              </p>
            </div>
          </div>
          <h1 className="mt-6 md:mt-10 font-serif text-[40px] md:text-[56px] leading-[1.05] text-charcoal">
            {"Begin a "}
            <span className="italic">conversation.</span>
          </h1>
          <p className="mt-4 max-w-[52ch] text-[15px] leading-relaxed text-charcoal/70">
            Every project at Atelier Shreenu begins here, by appointment.
          </p>
        </header>

        {/* ── Block 1: The appointment ───────────────────────────────────── */}
        <section className="mt-12">
          <div className="mb-6 flex flex-col gap-2 md:flex-row md:items-baseline md:justify-between md:gap-6">
            <h2 className={blockHeading}>The appointment</h2>
            {locked && (
              <p className="text-[11px] tracking-[0.12em] text-warm-grey">
                Locked from your enquiry.{" "}
                <a href="/book" className="underline hover:text-charcoal">
                  Change
                </a>
              </p>
            )}
          </div>

          <p className={`${blockLabel} mb-3`}>Choose the kind</p>
          <div className="grid gap-3">
            {PATHS.map((p) => {
              const active = p.key === pathKey;
              const dimmed = locked && !active;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => selectPath(p.key)}
                  disabled={dimmed}
                  aria-disabled={dimmed}
                  className={`text-left border p-5 rounded-[12px] transition-colors ${
                    active
                      ? "border-charcoal bg-charcoal text-warm-ivory"
                      : dimmed
                        ? "border-stone/40 bg-warm-ivory opacity-40 cursor-not-allowed"
                        : "border-stone bg-warm-ivory hover:border-charcoal"
                  }`}
                >
                  <div className="flex flex-col gap-1.5 md:flex-row md:items-baseline md:justify-between md:gap-6">
                    <p
                      className={`font-serif text-[20px] leading-snug ${
                        active ? "text-warm-ivory" : "text-charcoal"
                      }`}
                    >
                      {p.title}
                    </p>
                    <p
                      className={`text-[12px] tracking-[0.1em] uppercase md:shrink-0 ${
                        active ? "text-warm-ivory/75" : "text-warm-grey"
                      }`}
                    >
                      {p.duration}, {p.price}
                    </p>
                  </div>
                  <p
                    className={`mt-2 text-[14px] leading-relaxed ${
                      active ? "text-warm-ivory/80" : "text-warm-grey"
                    }`}
                  >
                    {p.sub}
                  </p>
                </button>
              );
            })}
          </div>

          {site.bookingsOpen ? (
            <>
              <div className="mt-8 grid gap-6 md:grid-cols-[auto,1fr] md:items-end">
                <div>
                  <label htmlFor="date" className={blockLabel}>
                    Pick a date
                  </label>
                  <input
                    id="date"
                    type="date"
                    min={minDate}
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className={`${inputBase} mt-2 w-full sm:w-auto`}
                  />
                </div>
                <p className="text-[13px] text-warm-grey">
                  {formatDateLabel(date)}, IST, Monday to Saturday
                </p>
              </div>

              <div className="mt-6">
                <p className={`${blockLabel} mb-3`}>Pick a time</p>
                {slots.length === 0 && !loading ? (
                  <p className="text-[14px] text-warm-grey">
                    {slotsError === "paused"
                      ? "Online booking is paused while we finish a calendar setup. Please email info@ateliershreenu.com to arrange a time."
                      : slotsError === "unavailable"
                        ? "We could not load slots just now. Please try again in a moment, or email info@ateliershreenu.com."
                        : "No slots available on this date. Please choose another."}
                  </p>
                ) : (
                  <div
                    aria-busy={loading}
                    className={`grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2 transition-opacity duration-150 ${
                      loading ? "opacity-50 pointer-events-none" : "opacity-100"
                    }`}
                  >
                    {slots.map((slot) => (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => selectSlot(slot)}
                        disabled={loading}
                        className={`border py-3 text-[14px] rounded-[8px] transition-colors ${
                          selectedSlot === slot
                            ? "border-charcoal bg-charcoal text-warm-ivory"
                            : "border-stone bg-warm-ivory hover:border-charcoal"
                        }`}
                      >
                        {formatSlot(slot)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            // Online booking is paused (site.bookingsOpen === false). Hide
            // the date, time, and details sections entirely so visitors
            // can't fill a form that leads nowhere; show a single
            // paused-state panel that directs them to email the studio.
            <div className="mt-8 border border-stone/60 bg-parchment/40 p-6 md:p-8">
              <p className={`${blockLabel} mb-3`}>Online booking is paused</p>
              <p className="text-[15px] leading-relaxed text-charcoal/80">
                The studio is finishing a calendar setup. To arrange a
                Discovery Call, please{" "}
                <Link
                  href="/#contact"
                  className="underline decoration-charcoal/40 underline-offset-2 hover:decoration-charcoal"
                >
                  send a project enquiry
                </Link>{" "}
                or write to{" "}
                <a
                  href="mailto:info@ateliershreenu.com"
                  className="underline decoration-charcoal/40 underline-offset-2 hover:decoration-charcoal"
                >
                  info@ateliershreenu.com
                </a>
                . The studio replies within two working days.
              </p>
            </div>
          )}
        </section>

        {/* ── Block 2 + 3 + 4: form, grouped visually ───────────────────────
            Rendered only when online booking is open. While paused, the
            details form is hidden so a visitor cannot type a brief into a
            form that leads nowhere; the paused panel above directs them
            to email the studio instead. */}
        {site.bookingsOpen && (
        <form
          onSubmit={isPaid ? openTerms : confirmDiscovery}
          className="mt-14 space-y-12"
        >
          {/* Your details */}
          <section>
            <h2 className={`${blockHeading} mb-6`}>Your details</h2>
            <div className="space-y-5">
              <div>
                <label htmlFor="name" className={fieldLabel}>
                  Name
                </label>
                <input
                  id="name"
                  required
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    saveBookingDraft({ name: e.target.value });
                  }}
                  className={inputBase}
                  placeholder="Full name"
                  autoComplete="name"
                />
              </div>
              <div>
                <label htmlFor="email" className={fieldLabel}>
                  Email
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    saveBookingDraft({ email: e.target.value });
                  }}
                  className={inputBase}
                  placeholder="you@example.com"
                  autoComplete="email"
                />
              </div>
              <div>
                <label htmlFor="phone" className={fieldLabel}>
                  Phone
                </label>
                <input
                  id="phone"
                  type="tel"
                  required
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    saveBookingDraft({ phone: e.target.value });
                  }}
                  className={inputBase}
                  placeholder="Mobile"
                  autoComplete="tel"
                />
              </div>
            </div>
          </section>

          {/* The project */}
          <section>
            <h2 className={`${blockHeading} mb-6`}>The project</h2>
            <div className="space-y-5">
              <div>
                <label htmlFor="projectType" className={fieldLabel}>
                  Project type
                </label>
                <select
                  id="projectType"
                  required
                  value={projectType}
                  onChange={(e) => {
                    setProjectType(e.target.value);
                    saveBookingDraft({ projectType: e.target.value });
                  }}
                  className={inputBase}
                >
                  <option value="" disabled>
                    Select project type
                  </option>
                  {PROJECT_TYPES.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-5 md:grid-cols-[1fr,auto]">
                <div>
                  <label htmlFor="projectLocation" className={fieldLabel}>
                    Project location
                  </label>
                  <input
                    id="projectLocation"
                    required
                    value={projectLocation}
                    onChange={(e) => {
                      setProjectLocation(e.target.value);
                      saveBookingDraft({ projectLocation: e.target.value });
                    }}
                    className={inputBase}
                    placeholder="City, state"
                    autoComplete="address-level2"
                  />
                </div>
                <div className="md:w-[180px]">
                  <label htmlFor="sitePin" className={fieldLabel}>
                    Pin code
                  </label>
                  <input
                    id="sitePin"
                    required
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    value={sitePin}
                    onChange={(e) => {
                      const v = e.target.value.replace(/\D/g, "").slice(0, 6);
                      setSitePin(v);
                      saveBookingDraft({ pinCode: v });
                      setPinMismatch(null);
                      if (v.length === 6 && path.kind === "site_walkthrough") {
                        const detected = detectVariant(v);
                        if (detected && detected !== path.variant) {
                          const label =
                            detected === "ncr" ? "Within NCR" : "Outside NCR";
                          setPinMismatch(label);
                        }
                      }
                    }}
                    className={inputBase}
                    placeholder="110001"
                    autoComplete="postal-code"
                  />
                </div>
              </div>
              {pinMismatch && (
                <p className="text-[13px] text-burgundy">
                  This pin code falls under <strong>{pinMismatch}</strong>.{" "}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => {
                      const target =
                        pinMismatch === "Within NCR"
                          ? "site_visit_ncr"
                          : "site_visit_outside";
                      selectPath(target as Path);
                      setPinMismatch(null);
                    }}
                  >
                    Switch to {pinMismatch}
                  </button>
                </p>
              )}
            </div>
          </section>

          {/* The site — only for site visits */}
          {path.kind === "site_walkthrough" && (
            <section>
              <h2 className={`${blockHeading} mb-6`}>The site</h2>
              <div className="space-y-5">
                <div>
                  <label htmlFor="siteAddress" className={fieldLabel}>
                    Site address
                  </label>
                  <input
                    id="siteAddress"
                    required
                    value={siteAddress}
                    onChange={(e) => setSiteAddress(e.target.value)}
                    className={inputBase}
                    placeholder="Full site address"
                  />
                </div>
                <div>
                  <label htmlFor="mapLink" className={fieldLabel}>
                    Map link{" "}
                    <span className="text-charcoal/40">(optional)</span>
                  </label>
                  <input
                    id="mapLink"
                    type="url"
                    value={mapLink}
                    onChange={(e) => setMapLink(e.target.value)}
                    className={inputBase}
                    placeholder="https://maps.google.com/..."
                  />
                </div>
              </div>
            </section>
          )}

          <div className="pt-2">
            <button
              type="submit"
              disabled={
                !selectedSlot ||
                !name ||
                !email ||
                !phone ||
                !projectType ||
                !projectLocation ||
                sitePin.length !== 6 ||
                (path.kind === "site_walkthrough" && !siteAddress) ||
                status === "submitting"
              }
              className="w-full md:w-auto bg-charcoal text-warm-ivory px-10 py-4 rounded-[8px] text-[13px] uppercase tracking-[0.14em] disabled:opacity-40 hover:bg-burgundy transition-colors"
            >
              {status === "submitting"
                ? isPaid
                  ? "Setting up payment"
                  : "Confirming"
                : "Book this appointment"}
            </button>
            {status === "error" && (
              <p className="mt-3 max-w-[52ch] text-burgundy text-[14px] leading-relaxed">
                {errMsg}
              </p>
            )}
            <p className="mt-4 max-w-[52ch] text-[13px] leading-relaxed text-warm-grey">
              {isPaid
                ? "Paid tiers ask you to accept the studio's pre-signing terms, then a Razorpay payment. The booking confirms once the payment is captured. A receipt and calendar invite follow by email."
                : "A confirmation email with a calendar invite will be sent to the address above."}
            </p>
          </div>
        </form>
        )}
      </div>

      {termsOpen && isPaid && (
        <TermsModal
          path={path}
          ackAll={ackAll}
          setAckAll={setAckAll}
          submitting={status === "submitting"}
          onClose={() => {
            setTermsOpen(false);
            setStatus("idle");
          }}
          onProceed={proceedToPayment}
        />
      )}
    </main>
  );
}

function TermsModal(props: {
  path: (typeof PATHS)[number];
  ackAll: boolean;
  setAckAll: (v: boolean) => void;
  submitting: boolean;
  onClose: () => void;
  onProceed: () => void;
}) {
  const { path, ackAll, setAckAll, submitting, onClose, onProceed } = props;

  const blocks = bookingTermsFor(path.kind, path.variant);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="terms-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-charcoal/60 px-4"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-warm-ivory border border-stone shadow-lg">
        <div className="px-6 pt-6 pb-4 border-b border-stone/60">
          <p className="font-serif text-micro uppercase tracking-wide text-warm-grey">
            Atelier Shreenu · Pre-Signing Terms
          </p>
          <h2
            id="terms-title"
            className="font-serif text-2xl md:text-3xl mt-2 leading-tight"
          >
            {path.title}
          </h2>
          <p className="mt-2 text-sm text-warm-grey">
            {path.duration} · {path.price}
          </p>
        </div>

        <div className="px-6 py-6 space-y-6">
          {blocks.map((block) => (
            <div key={block.title}>
              <p className="font-serif text-sm uppercase tracking-wide">
                {block.title}
              </p>
              <p className="mt-2 text-sm leading-relaxed">{block.body}</p>
            </div>
          ))}

          <label className="flex items-start gap-3 cursor-pointer border-t border-stone/60 pt-5">
            <input
              type="checkbox"
              checked={ackAll}
              onChange={(e) => setAckAll(e.target.checked)}
              className="mt-1 h-4 w-4 accent-charcoal"
            />
            <span className="text-sm">
              I have read and accept the 90-day confirmation credit policy, the
              cancellation and refund policy, and the terms set out above.
            </span>
          </label>
        </div>

        <div className="px-6 py-4 border-t border-stone/60 flex flex-col sm:flex-row gap-3 sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="border border-stone px-6 py-3 text-micro uppercase tracking-wide hover:border-charcoal disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onProceed}
            disabled={!ackAll || submitting}
            className="bg-charcoal text-warm-ivory px-6 py-3 text-micro uppercase tracking-wide disabled:opacity-40"
          >
            {submitting ? "Creating payment link…" : "I Accept →"}
          </button>
        </div>
      </div>
    </div>
  );
}
