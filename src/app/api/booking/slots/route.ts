import { NextRequest, NextResponse } from "next/server";
import { invokeFunnel } from "@/lib/funnel-lambda";
import { minBookingDateIst } from "@/lib/ist-date";

const VALID_KINDS = new Set([
  "discovery_call",
  "project_discussion",
  "site_walkthrough",
]);

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const date = searchParams.get("date");
  const kind = searchParams.get("kind") ?? "discovery_call";
  const variant = searchParams.get("variant") ?? "";

  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json(
      { error: "invalid or missing date; expected YYYY-MM-DD" },
      { status: 400 },
    );
  }
  if (!VALID_KINDS.has(kind)) {
    return NextResponse.json({ error: "invalid booking_kind" }, { status: 400 });
  }
  // 3-day minimum notice in IST. Enforced server-side so a bypassed
  // browser can't request slots for tomorrow; the funnel Lambda has its
  // own guard too, but surfacing the error here gives the client a
  // consistent 400 shape rather than falling through to the Lambda's
  // internal response.
  if (date < minBookingDateIst()) {
    return NextResponse.json(
      { error: "date_too_soon", min_date: minBookingDateIst() },
      { status: 400 },
    );
  }

  try {
    const { statusCode, body } = await invokeFunnel({
      source: "booking_slots",
      date,
      booking_kind: kind,
      variant,
    });
    if (statusCode !== 200) {
      return NextResponse.json(
        { error: "failed to fetch slots" },
        { status: 502 },
      );
    }
    // The funnel Lambda returns the string "agent disabled via kill
    // switch — skipped" while /as-email-agent/AGENT_ENABLED is false
    // (currently off because of the Google Calendar OAuth blocker).
    // Surface that as a 503 with a specific reason so the booking page
    // can tell the visitor bookings are paused, instead of silently
    // falling back to an empty slot grid that reads as "no availability
    // on this date".
    if (typeof body === "string") {
      const disabled = /disabled|kill switch|skipped/i.test(body);
      return NextResponse.json(
        {
          error: disabled ? "bookings_paused" : "slots_unavailable",
          reason: body,
        },
        { status: 503 },
      );
    }
    const parsed = body as { slots?: string[] };
    return NextResponse.json({ slots: parsed.slots ?? [] });
  } catch (err) {
    console.error("booking/slots failed:", err);
    return NextResponse.json({ error: "internal error" }, { status: 500 });
  }
}
