// Post-payment confirmation email + studio notify for paid booking tiers.
//
// Called from /book/thanks after Razorpay redirects the client back. The
// authoritative sender is the as-email-funnel Lambda (Razorpay webhook).
// This route and /api/booking/reconcile share the same send path via
// src/lib/paid-booking-notify so there's exactly one place to edit copy or
// SES config.
//
// We flip the bookings row to status=confirmed only if the studio notify
// landed — the studio-side alert is the one that's been going missing and
// is the thing the reconciler is here to backfill.

import { NextRequest, NextResponse } from "next/server";
import { ALLOWED_ORIGINS } from "@/lib/allowed-origins";
import {
  sendPaidBookingNotifications,
  type PaidBookingNotifyInput,
} from "@/lib/paid-booking-notify";
import {
  getBooking,
  markBookingConfirmed,
  recordNotifyFailure,
} from "@/lib/bookings-db";
import type { PaidBookingKind, PaidBookingVariant } from "@/lib/email-templates";

const VALID_KINDS = new Set(["project_discussion", "site_walkthrough"]);
const VALID_VARIANTS = new Set(["any", "ncr", "outside_ncr"]);

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin") ?? "";
  if (!ALLOWED_ORIGINS.includes(origin)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let data: {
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
  };
  try {
    data = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }

  const email = (data.email ?? "").trim();
  const firstName = (data.first_name ?? "").trim() || "Guest";
  const slotIso = (data.slot_iso ?? "").trim();
  const kind = (data.booking_kind ?? "").trim();
  const variant = (data.variant ?? "any").trim();
  const siteAddress = (data.site_address ?? "").trim();
  const mapLink = (data.map_link ?? "").trim();
  const orderId = (data.razorpay_order_id ?? "").trim();
  const paymentId = (data.razorpay_payment_id ?? "").trim();
  const phone = (data.phone ?? "").trim();
  const projectType = (data.project_type ?? "").trim();
  const projectLocation = (data.project_location ?? "").trim();
  const pinCode = (data.pin_code ?? "").trim();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "invalid email" }, { status: 400 });
  }
  if (!slotIso || Number.isNaN(Date.parse(slotIso))) {
    return NextResponse.json({ error: "invalid slot_iso" }, { status: 400 });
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

  // The thanks-page stash doesn't carry attribution (it was captured in
  // localStorage, not sessionStorage). Pull the first- and last-touch
  // snapshots off the Dynamo booking row written at create-order time,
  // so the studio notify body matches what reconcile prints.
  const row = orderId ? await getBooking(orderId).catch(() => null) : null;

  const input: PaidBookingNotifyInput = {
    email,
    firstName,
    slotIso,
    bookingKind: kind as PaidBookingKind,
    variant: variant as PaidBookingVariant,
    ...(siteAddress ? { siteAddress } : {}),
    ...(mapLink ? { mapLink } : {}),
    ...(phone ? { phone } : {}),
    ...(projectType ? { projectType } : {}),
    ...(projectLocation ? { projectLocation } : {}),
    ...(pinCode ? { pinCode } : {}),
    ...(row?.firstTouch ? { firstTouch: row.firstTouch } : {}),
    ...(row?.lastTouch ? { lastTouch: row.lastTouch } : {}),
  };

  const result = await sendPaidBookingNotifications(input);

  if (orderId) {
    if (result.studioSent) {
      await markBookingConfirmed(orderId, paymentId || "", "browser");
    } else if (result.errors.length) {
      await recordNotifyFailure(orderId, result.errors.join("; "));
    }
  }

  return NextResponse.json({
    ok: result.studioSent,
    clientSent: result.clientSent,
    studioSent: result.studioSent,
    ...(result.errors.length ? { errors: result.errors } : {}),
  });
}
