"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { InstagramIcon } from "@/components/ui/SocialIcons";

const INSTAGRAM_URL = "https://www.instagram.com/ateliershreenu/";
const INSTAGRAM_HANDLE = "@ateliershreenu";

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Kolkata",
  });
}

const KIND_LABEL: Record<string, string> = {
  discovery_call: "Discovery Call",
  project_discussion: "Project Discussion",
  site_walkthrough: "Site & Vision Walkthrough",
};

type VerifyResult =
  | { status: "verifying" }
  | {
      status: "confirmed";
      kind: string;
      slot_iso: string;
      variant: string;
      is_test: boolean;
      // Amount captured in paise (as held on the server bookings row).
      // Zero for discovery bookings since there's no payment leg. Any
      // marketing conversion derives its value from this, not from the
      // client-side price list, so a bypassed /book/ URL can't inflate it.
      amount_paise: number;
      // Server-side razorpay_payment_id. Preferred over the URL param
      // because the URL could be replayed or forged.
      payment_id: string;
    }
  | { status: "unconfirmed" };

export default function ThanksPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-warm-ivory" />}>
      <ThanksPageInner />
    </Suspense>
  );
}

function ThanksPageInner() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const orderId = params.get("order_id") ?? "";
  const paymentId = params.get("payment_id") ?? "";

  const [result, setResult] = useState<VerifyResult>({ status: "verifying" });

  // Server-verify the booking before showing the "confirmed" headline. The
  // thanks page must not trust URL params alone — the earlier version
  // printed "confirmed" for any URL and parroted arbitrary slot/kind
  // strings. Now we hit /api/booking/thanks-context/ which decodes the
  // signed token (discovery) or reads the bookings row (paid), and only
  // returns confirmed=true when the booking is real.
  useEffect(() => {
    if (!token && !orderId) {
      setResult({ status: "unconfirmed" });
      return;
    }
    const qs = new URLSearchParams();
    if (token) qs.set("token", token);
    if (orderId) qs.set("order_id", orderId);

    let cancelled = false;
    fetch(`/api/booking/thanks-context/?${qs.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data && data.confirmed) {
          setResult({
            status: "confirmed",
            kind: data.kind,
            slot_iso: data.slot_iso,
            variant: data.variant ?? "any",
            is_test: Boolean(data.is_test),
            amount_paise:
              typeof data.amount_paise === "number" ? data.amount_paise : 0,
            payment_id:
              typeof data.payment_id === "string" ? data.payment_id : "",
          });
        } else {
          setResult({ status: "unconfirmed" });
        }
      })
      .catch(() => {
        if (!cancelled) setResult({ status: "unconfirmed" });
      });
    return () => {
      cancelled = true;
    };
  }, [token, orderId]);

  // Marketing conversion events on successful booking payment.
  // Real paid bookings → dataLayer `purchase` + Meta Pixel Purchase.
  // Test bookings      → dataLayer `purchase_test`, no Meta Purchase. A
  //                       separate event name keeps test rows off the
  //                       Google Ads conversion tag (its GTM trigger
  //                       listens for `purchase` only) and off Meta's
  //                       Purchase pixel entirely.
  // Both the transaction id and the amount come from the server bookings
  // row via thanks-context, so a visitor can't inflate a conversion by
  // editing the URL or the client bundle. Dedup keyed by the server-side
  // payment id so refreshes and StrictMode double-invokes don't double-count.
  useEffect(() => {
    if (result.status !== "confirmed") return;
    const { kind, variant, is_test, amount_paise, payment_id } = result;
    if (kind !== "project_discussion" && kind !== "site_walkthrough") return;
    const serverPaymentId = payment_id || paymentId;
    if (!serverPaymentId) return;
    if (amount_paise <= 0) return;
    const value = amount_paise / 100;
    if (typeof window === "undefined") return;

    const dedupKey = `as_purchase_fired:${serverPaymentId}`;
    if (sessionStorage.getItem(dedupKey)) return;
    sessionStorage.setItem(dedupKey, "1");

    type Fbq = (...args: unknown[]) => void;
    const w = window as unknown as {
      fbq?: Fbq;
      dataLayer?: Record<string, unknown>[];
    };

    if (!is_test && typeof w.fbq === "function") {
      w.fbq(
        "track",
        "Purchase",
        {
          value,
          currency: "INR",
          content_name: KIND_LABEL[kind] ?? "Appointment",
          content_category: "booking",
        },
        { eventID: serverPaymentId },
      );
    }

    w.dataLayer = w.dataLayer ?? [];
    w.dataLayer.push({
      event: is_test ? "purchase_test" : "purchase",
      ecommerce: {
        transaction_id: serverPaymentId,
        value,
        currency: "INR",
        items: [
          {
            item_id: `${kind}:${variant}`,
            item_name: KIND_LABEL[kind] ?? "Appointment",
            item_category: "booking",
            price: value,
            quantity: 1,
          },
        ],
      },
    });
  }, [result, paymentId]);

  // Post-payment safety net: for paid tiers, once we've verified the
  // booking is confirmed server-side, fire the client confirmation +
  // studio notify from the browser. Uses the booking spec stashed in
  // sessionStorage by /book before the redirect. Runs once per tab.
  useEffect(() => {
    if (result.status !== "confirmed") return;
    const { kind } = result;
    if (kind !== "project_discussion" && kind !== "site_walkthrough") return;
    if (typeof window === "undefined") return;

    let pending: Record<string, unknown> | null = null;
    try {
      const raw = sessionStorage.getItem("as_pending_booking");
      if (!raw) return;
      pending = JSON.parse(raw);
    } catch {
      return;
    }
    if (
      !pending ||
      typeof pending.email !== "string" ||
      typeof pending.slot_iso !== "string" ||
      typeof pending.booking_kind !== "string"
    )
      return;

    const inflightKey = `${pending.email}|${pending.slot_iso}|${pending.booking_kind}`;
    if (sessionStorage.getItem("as_confirm_paid_inflight") === inflightKey) return;
    sessionStorage.setItem("as_confirm_paid_inflight", inflightKey);

    fetch("/api/booking/confirm-paid/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...pending,
        razorpay_payment_id: paymentId,
      }),
    })
      .then((res) => {
        if (res.ok) {
          sessionStorage.removeItem("as_pending_booking");
        }
      })
      .catch(() => {
        // Lambda webhook remains the authoritative sender.
      })
      .finally(() => {
        sessionStorage.removeItem("as_confirm_paid_inflight");
      });
  }, [result, paymentId]);

  return (
    <main className="min-h-dvh bg-warm-ivory font-sans text-charcoal">
      <div className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center px-6 py-16 md:py-24">
        {result.status === "verifying" && (
          <section className="text-center">
            <p className="font-sans text-micro uppercase tracking-widest text-warm-grey">
              Verifying
            </p>
            <h1 className="mt-6 font-serif text-3xl leading-[1.1] tracking-tight md:text-5xl">
              Checking your booking,
              <br />
              <span className="italic text-warm-grey">one moment.</span>
            </h1>
          </section>
        )}

        {result.status === "confirmed" && (
          <section className="text-center animate-fade-in">
            <p className="font-sans text-micro uppercase tracking-widest text-burgundy">
              Confirmed
            </p>

            <h1 className="mt-6 font-serif text-4xl leading-[1.1] tracking-tight md:text-6xl">
              Your {KIND_LABEL[result.kind] ?? "Appointment"}
              <br />
              <span className="italic text-burgundy">is confirmed.</span>
            </h1>

            <div className="mx-auto mt-10 max-w-md border border-charcoal/15 bg-parchment/40 px-6 py-5">
              <p className="font-sans text-micro uppercase tracking-widest text-warm-grey">
                Scheduled For
              </p>
              <p className="mt-2 font-serif text-xl leading-snug md:text-2xl">
                {formatDate(result.slot_iso)}
              </p>
              <p className="mt-1 font-sans text-micro uppercase tracking-widest text-warm-grey">
                Indian Standard Time
              </p>
            </div>

            <p className="mx-auto mt-8 max-w-lg text-[15px] leading-relaxed text-warm-grey">
              A confirmation email with the calendar invite is on its way. The
              studio looks forward to the conversation.
            </p>
          </section>
        )}

        {result.status === "unconfirmed" && (
          <section className="text-center">
            <p className="font-sans text-micro uppercase tracking-widest text-warm-grey">
              Thank you
            </p>
            <h1 className="mt-6 font-serif text-3xl leading-[1.1] tracking-tight md:text-5xl">
              Nothing to confirm on
              <br />
              <span className="italic text-warm-grey">this page.</span>
            </h1>
            <p className="mx-auto mt-8 max-w-lg text-[15px] leading-relaxed text-warm-grey">
              If you have just completed a booking, please check your email for
              the confirmation and the calendar invite. If you reached this
              page directly, you can return to the studio or start a Discovery
              Call below.
            </p>
            <div className="mt-10 flex flex-wrap items-center justify-center gap-5 font-sans text-[11px] uppercase tracking-[0.12em]">
              <Link
                href="/"
                className="min-h-[44px] inline-flex items-center border border-charcoal/60 px-7 py-3.5 transition-all hover:bg-charcoal hover:text-warm-ivory"
              >
                Return to the studio
              </Link>
              <Link
                href="/book/"
                className="min-h-[44px] inline-flex items-center border border-charcoal/60 px-7 py-3.5 transition-all hover:bg-charcoal hover:text-warm-ivory"
              >
                Book a Discovery Call
              </Link>
            </div>
          </section>
        )}

        {/* Instagram invitation — shown only when the booking is confirmed,
            so a drive-by visitor doesn't see a "follow the atelier" CTA
            under the "nothing to confirm" message. */}
        {result.status === "confirmed" && (
          <section className="mt-20 text-center md:mt-24">
            <p className="font-sans text-micro uppercase tracking-widest text-warm-grey">
              While you wait
            </p>
            <h2 className="mt-4 font-serif text-2xl leading-tight md:text-3xl">
              Step inside the studio&rsquo;s world.
            </h2>
            <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-warm-grey">
              Selected projects, material studies, and process notes, shared
              first on Instagram.
            </p>

            <a
              href={INSTAGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="group mt-10 flex w-full cursor-pointer items-center justify-center gap-4 border-2 border-charcoal bg-charcoal px-6 py-6 text-warm-ivory transition-all duration-300 hover:border-burgundy hover:bg-burgundy hover:shadow-[0_20px_40px_-15px_rgba(125,32,39,0.45)] focus:outline-none focus:ring-2 focus:ring-burgundy focus:ring-offset-4 focus:ring-offset-warm-ivory motion-safe:hover:-translate-y-1 md:gap-6 md:px-8 md:py-8"
              aria-label={`Follow Atelier Shreenu on Instagram at ${INSTAGRAM_HANDLE}`}
            >
              <InstagramIcon
                className="h-8 w-8 shrink-0 transition-transform duration-300 motion-safe:group-hover:scale-110 md:h-10 md:w-10"
                strokeWidth={1.75}
              />
              <span className="flex flex-col items-start text-left">
                <span className="font-serif text-2xl leading-tight tracking-tight md:text-3xl">
                  Follow the Atelier
                </span>
                <span className="mt-1 font-sans text-micro uppercase tracking-widest text-warm-ivory/70">
                  {INSTAGRAM_HANDLE}
                </span>
              </span>
            </a>

            <Link
              href="/"
              className="mt-10 inline-flex min-h-[44px] items-center font-sans text-micro uppercase tracking-widest text-warm-grey transition-colors duration-200 hover:text-charcoal"
            >
              Return to the studio
            </Link>
          </section>
        )}
      </div>
    </main>
  );
}
