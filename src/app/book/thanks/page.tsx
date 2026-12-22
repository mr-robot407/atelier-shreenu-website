"use client";

import { Suspense, useEffect } from "react";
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

export default function ThanksPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-warm-ivory" />}>
      <ThanksPageInner />
    </Suspense>
  );
}

// Booking fee schedule (INR, incl. 18% GST) — mirrors
// src/app/api/booking/create-order/route.ts.
const PURCHASE_VALUE_INR: Record<string, number> = {
  "project_discussion:any": 1770,
  "site_walkthrough:ncr": 3540,
  "site_walkthrough:outside_ncr": 7080,
};

function ThanksPageInner() {
  const params = useSearchParams();
  const kind = params.get("kind") ?? "discovery_call";
  const slot = params.get("slot") ?? "";
  const label = KIND_LABEL[kind] ?? "Appointment";
  const paid = params.get("paid") === "1";
  const paymentId = params.get("payment_id") ?? "";
  const variant = params.get("variant") ?? "any";

  // Marketing conversion events on successful booking payment.
  // Fires Meta Pixel Purchase + dataLayer `purchase` event (GTM routes it to
  // Google Ads via container config). Dedup keyed by payment_id so refreshes
  // and StrictMode double-invokes don't double-count.
  useEffect(() => {
    if (!paid || !paymentId) return;
    if (typeof window === "undefined") return;

    const value = PURCHASE_VALUE_INR[`${kind}:${variant}`];
    if (!value) return;

    const dedupKey = `as_purchase_fired:${paymentId}`;
    if (sessionStorage.getItem(dedupKey)) return;
    sessionStorage.setItem(dedupKey, "1");

    type Fbq = (...args: unknown[]) => void;
    const w = window as unknown as {
      fbq?: Fbq;
      dataLayer?: Record<string, unknown>[];
    };

    if (typeof w.fbq === "function") {
      w.fbq("track", "Purchase", {
        value,
        currency: "INR",
        content_name: KIND_LABEL[kind] ?? "Appointment",
        content_category: "booking",
      }, { eventID: paymentId });
    }

    w.dataLayer = w.dataLayer ?? [];
    w.dataLayer.push({
      event: "purchase",
      ecommerce: {
        transaction_id: paymentId,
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
  }, [paid, paymentId, kind, variant]);

  // Post-payment safety net: for paid tiers, fire the client confirmation +
  // studio notify from the browser once we land back from Razorpay. Uses the
  // booking spec stashed in sessionStorage by /book before the redirect. Runs
  // once per tab; sessionStorage key is cleared on success so a page refresh
  // does not send a duplicate.
  useEffect(() => {
    if (kind !== "project_discussion" && kind !== "site_walkthrough") return;
    if (typeof window === "undefined") return;

    let pending: {
      email?: string;
      first_name?: string;
      slot_iso?: string;
      booking_kind?: string;
      variant?: string;
      site_address?: string;
      map_link?: string;
      razorpay_order_id?: string;
      razorpay_payment_id?: string;
      phone?: string;
      project_type?: string;
      project_location?: string;
      pin_code?: string;
    } | null = null;
    try {
      const raw = sessionStorage.getItem("as_pending_booking");
      if (!raw) return;
      pending = JSON.parse(raw);
    } catch {
      return;
    }
    if (!pending || !pending.email || !pending.slot_iso || !pending.booking_kind) return;

    // Guard against StrictMode double-invoke in dev.
    const inflightKey = `${pending.email}|${pending.slot_iso}|${pending.booking_kind}`;
    if (sessionStorage.getItem("as_confirm_paid_inflight") === inflightKey) return;
    sessionStorage.setItem("as_confirm_paid_inflight", inflightKey);

    fetch("/api/booking/confirm-paid/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...pending,
        // payment_id is set on the thanks URL by the Razorpay success handler
        // in /book; forward it so the bookings row carries both ids.
        razorpay_payment_id: paymentId,
      }),
    })
      .then((res) => {
        if (res.ok) {
          sessionStorage.removeItem("as_pending_booking");
        }
      })
      .catch(() => {
        // Swallow — the Lambda webhook remains the authoritative sender and
        // the user has already seen the thanks page. Nothing to surface.
      })
      .finally(() => {
        sessionStorage.removeItem("as_confirm_paid_inflight");
      });
  }, [kind]);

  return (
    <main className="min-h-dvh bg-warm-ivory font-sans text-charcoal">
      <div className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center px-6 py-16 md:py-24">
        {/* Confirmation header */}
        <section className="text-center animate-fade-in">
          <p className="font-sans text-micro uppercase tracking-widest text-burgundy">
            Confirmed
          </p>

          <h1 className="mt-6 font-serif text-4xl leading-[1.1] tracking-tight md:text-6xl">
            Your {label}
            <br />
            <span className="italic text-burgundy">is confirmed.</span>
          </h1>

          {slot && (
            <div className="mx-auto mt-10 max-w-md border border-charcoal/15 bg-parchment/40 px-6 py-5">
              <p className="font-sans text-micro uppercase tracking-widest text-warm-grey">
                Scheduled For
              </p>
              <p className="mt-2 font-serif text-xl leading-snug md:text-2xl">
                {formatDate(slot)}
              </p>
              <p className="mt-1 font-sans text-micro uppercase tracking-widest text-warm-grey">
                Indian Standard Time
              </p>
            </div>
          )}

          <p className="mx-auto mt-8 max-w-lg text-[15px] leading-relaxed text-warm-grey">
            A confirmation email with the calendar invite is on its way. The
            studio looks forward to the conversation.
          </p>
        </section>

        {/* Instagram invitation — the focal moment */}
        <section className="mt-20 text-center md:mt-24">
          <p className="font-sans text-micro uppercase tracking-widest text-warm-grey">
            While you wait
          </p>
          <h2 className="mt-4 font-serif text-2xl leading-tight md:text-3xl">
            Step inside the studio&rsquo;s world.
          </h2>
          <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-warm-grey">
            Selected projects, material studies, and process notes &mdash;
            shared first on Instagram.
          </p>

          {/* Big bold Instagram button */}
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
      </div>
    </main>
  );
}
