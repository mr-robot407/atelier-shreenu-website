// Scheduled backstop for silent Razorpay payments.
//
// EventBridge hits this every 10 minutes carrying x-reconcile-secret. For every
// pending booking older than MIN_AGE_MINUTES, it asks Razorpay whether the
// order was paid. If a capture exists and the row hasn't been confirmed, it
// re-fires the same SES send path /api/booking/confirm-paid uses and flips the
// row to confirmed. Idempotent: if another path (webhook, browser) got there
// first, the markBookingConfirmed condition check turns our write into a no-op.
//
// This is the single durable path that survives: dropped webhooks, UPI intent
// dropouts, SES transient errors, Lambda OAuth bugs. If Razorpay captured it,
// the studio hears about it.

import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import {
  listPendingOlderThan,
  markBookingConfirmed,
  recordNotifyFailure,
  type BookingRow,
} from "@/lib/bookings-db";
import { sendPaidBookingNotifications } from "@/lib/paid-booking-notify";
import { reconcileSecret } from "@/lib/aws-runtime-config";
import type { PaidBookingKind, PaidBookingVariant } from "@/lib/email-templates";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MIN_AGE_MINUTES = 5;
const MAX_PER_RUN = 25;

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

type RazorpayPayment = {
  id: string;
  status: string;
  captured: boolean;
  order_id: string;
};

async function fetchCapturedPayment(
  orderId: string,
): Promise<RazorpayPayment | null> {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw new Error("razorpay credentials missing");
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const res = await fetch(
    `https://api.razorpay.com/v1/orders/${orderId}/payments`,
    { headers: { Authorization: `Basic ${auth}` }, cache: "no-store" },
  );
  if (!res.ok) {
    throw new Error(`razorpay orders/payments ${res.status}`);
  }
  const body = (await res.json()) as { items?: RazorpayPayment[] };
  const items = body.items ?? [];
  return (
    items.find((p) => p.status === "captured" && p.captured) ?? null
  );
}

async function reconcileOne(row: BookingRow) {
  const payment = await fetchCapturedPayment(row.razorpayOrderId);
  if (!payment) {
    return { orderId: row.razorpayOrderId, action: "skipped_not_captured" };
  }

  const result = await sendPaidBookingNotifications({
    email: row.email,
    firstName: row.firstName,
    slotIso: row.slotIso,
    bookingKind: row.bookingKind as PaidBookingKind,
    variant: row.variant as PaidBookingVariant,
    ...(row.siteAddress ? { siteAddress: row.siteAddress } : {}),
    ...(row.mapLink ? { mapLink: row.mapLink } : {}),
    ...(row.phone ? { phone: row.phone } : {}),
    ...(row.projectType ? { projectType: row.projectType } : {}),
    ...(row.projectLocation ? { projectLocation: row.projectLocation } : {}),
    ...(row.pinCode ? { pinCode: row.pinCode } : {}),
    ...(row.firstTouch ? { firstTouch: row.firstTouch } : {}),
    ...(row.lastTouch ? { lastTouch: row.lastTouch } : {}),
  });

  if (result.studioSent) {
    await markBookingConfirmed(row.razorpayOrderId, payment.id, "reconcile");
    return {
      orderId: row.razorpayOrderId,
      action: "confirmed",
      clientSent: result.clientSent,
    };
  }
  await recordNotifyFailure(row.razorpayOrderId, result.errors.join("; "));
  return {
    orderId: row.razorpayOrderId,
    action: "notify_failed",
    errors: result.errors,
  };
}

export async function POST(req: NextRequest) {
  const provided = req.headers.get("x-reconcile-secret") ?? "";
  if (!reconcileSecret || !constantTimeEqual(provided, reconcileSecret)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  let pending: BookingRow[] = [];
  try {
    pending = await listPendingOlderThan(MIN_AGE_MINUTES, MAX_PER_RUN);
  } catch (err) {
    console.error("reconcile: listPendingOlderThan failed", err);
    return NextResponse.json(
      { error: "list failed", detail: (err as Error).message },
      { status: 500 },
    );
  }

  const outcomes: Array<Awaited<ReturnType<typeof reconcileOne>>> = [];
  for (const row of pending) {
    try {
      outcomes.push(await reconcileOne(row));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await recordNotifyFailure(row.razorpayOrderId, `reconcile:${msg}`);
      outcomes.push({
        orderId: row.razorpayOrderId,
        action: "exception",
        errors: [msg],
      });
    }
  }

  return NextResponse.json({
    ok: true,
    scanned: pending.length,
    outcomes,
  });
}
