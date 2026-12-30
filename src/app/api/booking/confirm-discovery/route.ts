import { NextRequest, NextResponse } from "next/server";
import { SESClient, SendRawEmailCommand } from "@aws-sdk/client-ses";
import { randomUUID } from "crypto";
import { invokeFunnel } from "@/lib/funnel-lambda";
import { buildIcs } from "@/lib/ics";
import { signAction, signThanks } from "@/lib/booking-token";
import {
  awsRegion,
  awsAccessKeyId,
  awsSecretAccessKey,
  siteUrl,
} from "@/lib/aws-runtime-config";
import { ALLOWED_ORIGINS } from "@/lib/allowed-origins";
import { normalizeIndianMobile } from "@/lib/phone";
import { isOnOrAfterMinBookingDate } from "@/lib/ist-date";

const STUDIO_INBOX = "info@ateliershreenu.com";
const DISCOVERY_DURATION_MIN = 10;

const credentials = awsAccessKeyId
  ? { accessKeyId: awsAccessKeyId, secretAccessKey: awsSecretAccessKey }
  : undefined;

const sesClient = new SESClient({
  region: awsRegion,
  ...(credentials ? { credentials } : {}),
});

function base64Wrapped(buf: Buffer): string {
  return buf.toString("base64").replace(/.{76}/g, "$&\r\n");
}

// Multipart/mixed: plain-text body + .ics calendar file attachment. The .ics
// carries METHOD:REQUEST so Gmail / Outlook / Apple Mail surface the "Add to
// calendar" affordance on open.
function buildNotificationRaw(opts: {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  ics: string;
  icsFilename: string;
}): string {
  const boundary = `--=_AS_${randomUUID()}`;
  const headers = [
    `From: ${opts.from}`,
    `To: ${opts.to}`,
    ...(opts.replyTo ? [`Reply-To: ${opts.replyTo}`] : []),
    `Subject: ${opts.subject}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
  ].join("\r\n");

  const textPart = [
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 7bit",
    "",
    opts.text,
  ].join("\r\n");

  const icsPart = [
    `--${boundary}`,
    `Content-Type: text/calendar; method=REQUEST; charset="UTF-8"; name="${opts.icsFilename}"`,
    `Content-Disposition: attachment; filename="${opts.icsFilename}"`,
    "Content-Transfer-Encoding: base64",
    "",
    base64Wrapped(Buffer.from(opts.ics, "utf-8")),
  ].join("\r\n");

  return [headers, "", textPart, icsPart, `--${boundary}--`, ""].join("\r\n");
}

function formatIstSlot(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Kolkata",
  });
}

type Touch = Record<string, string>;

// Shared label stems used for both first-touch and last-touch rows.
// gbraid / wbraid are Google Ads click IDs that replace gclid when a
// visitor hasn't granted ATT consent (iOS 14+) or lands via a web-to-app
// journey — capture all three.
const TOUCH_FIELD_LABELS: Record<string, string> = {
  utm_source: "Source",
  utm_medium: "Medium",
  utm_campaign: "Campaign",
  utm_term: "Term",
  utm_content: "Content",
  gclid: "Google Click ID",
  gbraid: "Google Ads gbraid",
  wbraid: "Google Ads wbraid",
  landing_page: "Landing Page",
  referrer: "Referrer",
  captured_at: "Captured",
};

const TOUCH_SUFFIXES = Object.keys(TOUCH_FIELD_LABELS);

function keysFor(prefix: "first_touch" | "last_touch"): string[] {
  return TOUCH_SUFFIXES.map((s) => `${prefix}_${s}`);
}

function labelFor(key: string): string {
  const [prefix, ...rest] = key.split("_");
  const suffix = rest.join("_");
  // Strip "first_touch_" / "last_touch_" so the lookup hits the shared
  // label map; the heading above already carries the first / last framing.
  const trimmed =
    prefix === "first" || prefix === "last"
      ? suffix.replace(/^touch_/, "")
      : key;
  return TOUCH_FIELD_LABELS[trimmed] ?? key;
}

function touchLines(touch: Touch, heading: string): string[] {
  const entries = Object.entries(touch).filter(([, v]) => v);
  if (!entries.length) return [];
  const lines: string[] = ["", heading];
  for (const [k, v] of entries) {
    lines.push(`  ${labelFor(k)}: ${v}`);
  }
  return lines;
}

function attributionLines(first: Touch, last: Touch): string[] {
  return [
    ...touchLines(first, "First-touch attribution:"),
    ...touchLines(last, "Last-touch attribution:"),
  ];
}

function pickAttributionFromBody(
  data: Record<string, unknown>,
): { firstTouch: Touch; lastTouch: Touch } {
  const pick = (keys: string[]): Touch => {
    const out: Touch = {};
    for (const key of keys) {
      const v = data[key];
      if (typeof v === "string" && v.trim()) out[key] = v.trim();
    }
    return out;
  };
  return {
    firstTouch: pick(keysFor("first_touch")),
    lastTouch: pick(keysFor("last_touch")),
  };
}

async function sendStudioNotification(opts: {
  clientName: string;
  clientEmail: string;
  slotIso: string;
  phone?: string;
  projectType?: string;
  projectLocation?: string;
  pinCode?: string;
  firstTouch?: Touch;
  lastTouch?: Touch;
}): Promise<void> {
  const slotLabel = formatIstSlot(opts.slotIso);
  const subject = `Discovery Call booked: ${opts.clientName} · ${slotLabel} IST`;

  // Shared UID lets the CANCEL invite (from /api/booking/decline) reference
  // the same event so mail clients drop it from the calendar cleanly.
  const uid = `discovery-${randomUUID()}@ateliershreenu.com`;

  const declineToken = signAction({
    action: "decline_booking",
    uid,
    email: opts.clientEmail,
    first_name: opts.clientName,
    slot_iso: opts.slotIso,
    kind: "discovery_call",
  });
  const declineUrl = `${siteUrl.replace(/\/+$/, "")}/api/booking/decline?token=${declineToken}`;

  const text = [
    `A Discovery Call has been booked through ateliershreenu.com/book.`,
    ``,
    `Client:    ${opts.clientName}`,
    `Email:     ${opts.clientEmail}`,
    ...(opts.phone ? [`Phone:     ${opts.phone}`] : []),
    ...(opts.projectType ? [`Project:   ${opts.projectType}`] : []),
    ...(opts.projectLocation
      ? [`Location:  ${opts.projectLocation}${opts.pinCode ? ` (${opts.pinCode})` : ""}`]
      : opts.pinCode
        ? [`Pin code:  ${opts.pinCode}`]
        : []),
    `Slot:      ${slotLabel} IST (${DISCOVERY_DURATION_MIN} minutes)`,
    ...attributionLines(opts.firstTouch ?? {}, opts.lastTouch ?? {}),
    ``,
    `The .ics attachment adds the call to your calendar.`,
    ``,
    `──`,
    `If this looks like spam or you cannot take the call, decline in one click:`,
    declineUrl,
    `(Sends a cancellation to the client and removes the entry from both calendars.)`,
  ].join("\n");

  const ics = buildIcs({
    uid,
    startIso: opts.slotIso,
    durationMinutes: DISCOVERY_DURATION_MIN,
    summary: `Discovery Call · ${opts.clientName}`,
    description: `Complimentary ten-minute Discovery Call.\nClient: ${opts.clientName}\nEmail: ${opts.clientEmail}`,
    location: "Phone call",
    organizerEmail: STUDIO_INBOX,
    organizerName: "Atelier Shreenu",
  });

  const raw = buildNotificationRaw({
    from: STUDIO_INBOX,
    to: STUDIO_INBOX,
    replyTo: opts.clientEmail,
    subject,
    text,
    ics,
    icsFilename: "discovery-call.ics",
  });

  await sesClient.send(
    new SendRawEmailCommand({
      Source: STUDIO_INBOX,
      Destinations: [STUDIO_INBOX],
      RawMessage: { Data: Buffer.from(raw, "utf-8") },
    }),
  );
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin") ?? "";
  if (!ALLOWED_ORIGINS.includes(origin)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let data: Record<string, unknown>;
  try {
    data = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }

  const asString = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const email = asString(data.email);
  const firstName = asString(data.first_name);
  const slotIso = asString(data.slot_iso);
  const holdToken = asString(data.hold_token);
  const phoneRaw = asString(data.phone);
  // Indian mobile only — 10 digits starting 6-9 after stripping +91/91/0.
  // Phone is required on the /book/ flow; a missing or malformed value is
  // refused server-side so a bypassed browser can't book without one.
  const phone = phoneRaw ? normalizeIndianMobile(phoneRaw) : null;
  if (!phone) {
    return NextResponse.json({ error: "invalid phone" }, { status: 400 });
  }
  const projectType = asString(data.project_type);
  const projectLocation = asString(data.project_location);
  const pinCode = asString(data.pin_code);
  const { firstTouch, lastTouch } = pickAttributionFromBody(data);

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "invalid email" }, { status: 400 });
  }
  if (!slotIso) {
    return NextResponse.json({ error: "missing slot_iso" }, { status: 400 });
  }
  // 3-day minimum notice in IST.
  if (!isOnOrAfterMinBookingDate(slotIso)) {
    return NextResponse.json({ error: "date_too_soon" }, { status: 400 });
  }

  try {
    const { statusCode, body } = await invokeFunnel({
      source: "booking_discovery",
      email,
      first_name: firstName || "Guest",
      slot_iso: slotIso,
      hold_token: holdToken,
      // Forward the brief fields so the Lambda (and any downstream Dynamo
      // write it performs) carries the same context the studio inbox gets.
      ...(phone ? { phone } : {}),
      ...(projectType ? { project_type: projectType } : {}),
      ...(projectLocation ? { project_location: projectLocation } : {}),
      ...(pinCode ? { pin_code: pinCode } : {}),
      // First- and last-touch attribution — persisted to the booking row
      // in the Lambda so paid-ad enquiries can be identified later and
      // the latest tagged visit (gbraid / wbraid / fresh gclid) is kept
      // alongside the original.
      ...firstTouch,
      ...lastTouch,
    });
    if (statusCode !== 200) {
      const text = typeof body === "string" ? body : JSON.stringify(body);
      return NextResponse.json({ error: text }, { status: statusCode });
    }
  } catch (err) {
    console.error("booking/confirm-discovery funnel failed:", err);
    return NextResponse.json({ error: "internal error" }, { status: 500 });
  }

  // Studio notification + calendar. Non-blocking: a failure here should not
  // undo a successful booking on the client side.
  try {
    await sendStudioNotification({
      clientName: firstName || "Guest",
      clientEmail: email,
      slotIso,
      ...(phone ? { phone } : {}),
      ...(projectType ? { projectType } : {}),
      ...(projectLocation ? { projectLocation } : {}),
      ...(pinCode ? { pinCode } : {}),
      ...(Object.keys(firstTouch).length ? { firstTouch } : {}),
      ...(Object.keys(lastTouch).length ? { lastTouch } : {}),
    });
  } catch (err) {
    console.error("booking/confirm-discovery studio notify failed:", err);
  }

  // Short-lived token the client-side /book page forwards to /book/thanks/
  // so the thanks page can prove the booking actually happened (rather than
  // trusting whatever the URL says).
  const thanksToken = signThanks({
    kind: "discovery_call",
    slot_iso: slotIso,
    variant: "any",
  });

  return NextResponse.json({ ok: true, thanks_token: thanksToken });
}
