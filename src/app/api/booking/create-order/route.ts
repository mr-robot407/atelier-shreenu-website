import { NextRequest, NextResponse } from "next/server";
import Razorpay from "razorpay";
import { ALLOWED_ORIGINS } from "@/lib/allowed-origins";
import { createPendingBooking } from "@/lib/bookings-db";
import { normalizeIndianMobile } from "@/lib/phone";
import { isOnOrAfterMinBookingDate } from "@/lib/ist-date";
import type {
  BookingKind,
  BookingVariant,
} from "@/lib/bookings-db";

export const dynamic = "force-dynamic";

const VALID_KINDS = new Set(["project_discussion", "site_walkthrough"]);
const VALID_VARIANTS = new Set(["any", "ncr", "outside_ncr"]);

// v13 fee schedule — amounts in paise, inclusive of 18% GST.
// Kept in sync with /book/page.tsx PATHS and email-templates.ts copy.
const FEES_PAISE: Record<string, number> = {
  "project_discussion:any": 177000,
  "site_walkthrough:ncr": 354000,
  "site_walkthrough:outside_ncr": 708000,
};

const DESCRIPTIONS: Record<string, string> = {
  "project_discussion:any": "Project Discussion · Online (30 min)",
  "site_walkthrough:ncr": "Site Visit · Within NCR (60 min)",
  "site_walkthrough:outside_ncr": "Site Visit · Outside NCR (2 hours)",
};

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin") ?? "";
  if (!ALLOWED_ORIGINS.includes(origin)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    return NextResponse.json(
      { error: "Razorpay credentials not configured" },
      { status: 500 },
    );
  }

  let data: {
    email?: string;
    first_name?: string;
    slot_iso?: string;
    booking_kind?: string;
    variant?: string;
    terms_accepted_at?: string;
    hold_token?: string;
    test_token?: string;
    site_address?: string;
    map_link?: string;
    phone?: string;
    project_type?: string;
    project_location?: string;
    pin_code?: string;
    [key: string]: unknown;
  };
  try {
    data = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }

  const email = (data.email ?? "").trim();
  const firstName = (data.first_name ?? "").trim();
  const slotIso = (data.slot_iso ?? "").trim();
  const kind = (data.booking_kind ?? "").trim();
  const variant = (data.variant ?? "any").trim();
  const termsAcceptedAt = (data.terms_accepted_at ?? "").trim();
  const holdToken = (data.hold_token ?? "").trim();
  const siteAddress = (data.site_address ?? "").trim();
  const mapLink = (data.map_link ?? "").trim();
  const phoneRaw = (data.phone ?? "").trim();
  // Indian mobile only — 10 digits starting 6-9 after stripping +91/91/0.
  // Phone is required on the /book/ flow; store the normalized form so the
  // Dynamo row + Razorpay prefill carry a consistent value.
  const phone = phoneRaw ? normalizeIndianMobile(phoneRaw) : null;
  const projectType = (data.project_type ?? "").trim();
  const projectLocation = (data.project_location ?? "").trim();
  const pinCode = (data.pin_code ?? "").trim();

  // Harvest first- and last-touch attribution fields without putting them
  // in Razorpay notes (that map is capped at 15 keys). They ride along
  // into the Dynamo booking row, where the Lambda / reconciler / studio
  // notify can read them. gbraid and wbraid are Google Ads click IDs
  // that appear in place of gclid for ATT / web-to-app traffic.
  const TOUCH_SUFFIXES = [
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "gclid",
    "gbraid",
    "wbraid",
    "landing_page",
    "referrer",
    "captured_at",
  ] as const;
  const pickTouch = (prefix: "first_touch" | "last_touch") => {
    const out: Record<string, string> = {};
    for (const s of TOUCH_SUFFIXES) {
      const v = data[`${prefix}_${s}`];
      if (typeof v === "string" && v.trim()) out[`${prefix}_${s}`] = v.trim();
    }
    return out;
  };
  const firstTouch = pickTouch("first_touch");
  const lastTouch = pickTouch("last_touch");

  if (!termsAcceptedAt || Number.isNaN(Date.parse(termsAcceptedAt))) {
    return NextResponse.json(
      { error: "terms must be accepted before payment" },
      { status: 400 },
    );
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "invalid email" }, { status: 400 });
  }
  if (!phone) {
    return NextResponse.json({ error: "invalid phone" }, { status: 400 });
  }
  if (!slotIso) {
    return NextResponse.json({ error: "missing slot_iso" }, { status: 400 });
  }
  // 3-day minimum notice in IST.
  if (!isOnOrAfterMinBookingDate(slotIso)) {
    return NextResponse.json({ error: "date_too_soon" }, { status: 400 });
  }
  if (!VALID_KINDS.has(kind)) {
    return NextResponse.json({ error: "invalid booking_kind" }, { status: 400 });
  }
  if (!VALID_VARIANTS.has(variant)) {
    return NextResponse.json({ error: "invalid variant" }, { status: 400 });
  }
  if (kind === "site_walkthrough" && variant === "any") {
    return NextResponse.json(
      { error: "site_walkthrough requires variant=ncr|outside_ncr" },
      { status: 400 },
    );
  }

  const feeKey = `${kind}:${variant}`;
  const configuredAmount = FEES_PAISE[feeKey];
  if (!configuredAmount) {
    return NextResponse.json(
      { error: `no fee configured for ${feeKey}` },
      { status: 400 },
    );
  }

  // Test override: when ?test=<token> matches BOOKING_TEST_TOKEN, charge ₹5
  // instead of the real fee. Lets us drive the full production flow
  // (verify-payment → /book/thanks → /api/booking/confirm-paid → studio notify)
  // without burning real amounts. Token is server-only; the client just
  // forwards whatever is in the URL.
  const testToken = (data.test_token ?? "").trim();
  const expectedTestToken = (process.env.BOOKING_TEST_TOKEN ?? "").trim();
  const isTest =
    expectedTestToken.length > 0 && testToken === expectedTestToken;
  const amountPaise = isTest ? 500 : configuredAmount;

  // Receipt is capped at 40 chars by Razorpay — keep it human but short.
  const receipt = `bk_${kind.slice(0, 4)}_${Date.now().toString(36)}`.slice(0, 40);

  try {
    const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const order = await razorpay.orders.create({
      amount: amountPaise,
      currency: "INR",
      receipt,
      notes: {
        email,
        first_name: firstName,
        slot_iso: slotIso,
        booking_kind: kind,
        variant,
        terms_accepted_at: termsAcceptedAt,
        ...(holdToken ? { hold_token: holdToken } : {}),
        ...(isTest ? { test: "1" } : {}),
        ...(phone ? { phone } : {}),
        ...(projectType ? { project_type: projectType } : {}),
        ...(projectLocation ? { project_location: projectLocation } : {}),
        ...(pinCode ? { pin_code: pinCode } : {}),
        ...(siteAddress ? { site_address: siteAddress } : {}),
        ...(mapLink ? { map_link: mapLink } : {}),
      },
    });

    // Persist the pending booking BEFORE replying. If this write fails we
    // reject the order — a booking we can't track is worse than a failed
    // checkout. The row is the only thing standing between a dropped webhook
    // and a silent "no studio notification" incident.
    try {
      await createPendingBooking({
        razorpayOrderId: order.id,
        email,
        firstName: firstName || "Guest",
        slotIso,
        bookingKind: kind as BookingKind,
        variant: variant as BookingVariant,
        ...(phone ? { phone } : {}),
        ...(projectType ? { projectType } : {}),
        ...(projectLocation ? { projectLocation } : {}),
        ...(pinCode ? { pinCode } : {}),
        ...(siteAddress ? { siteAddress } : {}),
        ...(mapLink ? { mapLink } : {}),
        ...(Object.keys(firstTouch).length ? { firstTouch } : {}),
        ...(Object.keys(lastTouch).length ? { lastTouch } : {}),
        amountPaise,
        isTest,
      });
    } catch (err: unknown) {
      const msg = (err as Error)?.message ?? "booking persist failed";
      console.error("create-order: booking persist failed", err);
      return NextResponse.json(
        { error: `could not record booking: ${msg}` },
        { status: 500 },
      );
    }

    return NextResponse.json({
      order_id: order.id,
      amount: order.amount,
      currency: order.currency,
      key_id: keyId,
      description: DESCRIPTIONS[feeKey],
    });
  } catch (err: unknown) {
    const message = (err as Error)?.message ?? "razorpay error";
    const status = /auth|invalid_api_key/i.test(message) ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
