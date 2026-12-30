import { NextRequest, NextResponse } from "next/server";
import { verifyThanks } from "@/lib/booking-token";
import { getBooking } from "@/lib/bookings-db";

export const dynamic = "force-dynamic";

// /book/thanks/ calls this before showing the "Your X is confirmed" copy.
// Two acceptance paths:
//   1. token=<HMAC>      — minted by /api/booking/confirm-discovery, carries
//                          the kind/slot/variant signed into the payload.
//   2. order_id=<rzp id> — paid tiers. We read the booking row from Dynamo
//                          and only return confirmed=true when status is
//                          "confirmed" (i.e. verify-payment or the webhook
//                          has already run).
// Everything else is answered with confirmed=false and a neutral shape so
// the thanks page falls back to its "if you just booked, check your email"
// state instead of printing "confirmed" for an arbitrary URL.

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const token = url.searchParams.get("token") ?? "";
  const orderId = url.searchParams.get("order_id") ?? "";

  if (token) {
    const payload = verifyThanks(token);
    if (payload) {
      // Discovery path — free tier, never a test, no money leg.
      return NextResponse.json(
        {
          confirmed: true,
          kind: payload.kind,
          slot_iso: payload.slot_iso,
          variant: payload.variant,
          is_test: false,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  if (orderId) {
    try {
      const row = await getBooking(orderId);
      if (row && row.status === "confirmed") {
        // Return is_test + amount so /book/thanks fires `purchase` only
        // for real paid bookings and uses the server's amount, not the
        // price list in the client bundle. Test bookings get
        // `purchase_test` so Google Ads + Meta conversions stay clean.
        return NextResponse.json(
          {
            confirmed: true,
            kind: row.bookingKind,
            slot_iso: row.slotIso,
            variant: row.variant,
            is_test: Boolean(row.isTest),
            amount_paise: row.amountPaise,
            payment_id: row.razorpayPaymentId ?? "",
          },
          { headers: { "Cache-Control": "no-store" } },
        );
      }
    } catch (err) {
      console.error("thanks-context: getBooking failed", err);
      // Fall through to the unconfirmed response so a transient Dynamo
      // blip doesn't break the page; the client will retry a moment later.
    }
  }

  return NextResponse.json(
    { confirmed: false },
    { headers: { "Cache-Control": "no-store" } },
  );
}
