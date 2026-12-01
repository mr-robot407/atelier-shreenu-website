// Operator-visible health probe for the booking pipeline.
//
// Returns:
//   - latestConfirmedAt: timestamp of the most recent confirmed booking row
//   - confirmedVia: which path confirmed it (webhook / browser / reconcile)
//   - pendingOverOneHour: count of pending rows older than 1 hour
//
// If pendingOverOneHour > 0 the Razorpay webhook is almost certainly silent
// (webhook URL misrouted, Lambda role broken, OAuth bug) and payments are
// only being rescued by the reconciler on best-effort. Point the uptime
// monitor at this endpoint.

import { NextResponse } from "next/server";
import { countPendingOlderThan, latestConfirmed } from "@/lib/bookings-db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [pendingOverOneHour, latest] = await Promise.all([
      countPendingOlderThan(60),
      latestConfirmed(),
    ]);
    return NextResponse.json({
      ok: pendingOverOneHour === 0,
      latestConfirmedAt: latest?.updatedAt ?? null,
      confirmedVia: latest?.confirmedVia ?? null,
      pendingOverOneHour,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 },
    );
  }
}
