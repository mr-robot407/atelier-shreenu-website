// Shared paid-booking notification path.
//
// Both /api/booking/confirm-paid (user-return flow) and /api/booking/reconcile
// (cron backstop for silent payments) call sendPaidBookingNotifications. It
// sends the client confirmation + studio notify with .ics, and reports which
// sends succeeded so the caller can persist the right status.
//
// SES failures are isolated per message. If the client send fails we still try
// the studio notify, and vice versa. The caller decides whether partial
// success flips the row to confirmed (we currently require studio notify to
// succeed, since that's the one that was going missing).

import { SESClient, SendEmailCommand, SendRawEmailCommand } from "@aws-sdk/client-ses";
import { randomUUID } from "crypto";
import { buildIcs } from "@/lib/ics";
import { signAction } from "@/lib/booking-token";
import {
  bookingTermsFor,
  renderBookingTermsHtml,
  renderBookingTermsText,
  type BookingKind,
  type BookingVariant,
} from "@/content/booking-terms";
import {
  renderPaidBookingConfirmation,
  type PaidBookingKind,
  type PaidBookingVariant,
} from "@/lib/email-templates";
import {
  awsRegion,
  awsAccessKeyId,
  awsSecretAccessKey,
  siteUrl,
} from "@/lib/aws-runtime-config";

export const STUDIO_INBOX = "info@ateliershreenu.com";

const DURATION_BY_KIND: Record<PaidBookingKind, Record<PaidBookingVariant, number>> = {
  project_discussion: { any: 30, ncr: 30, outside_ncr: 30 },
  site_walkthrough: { any: 60, ncr: 60, outside_ncr: 120 },
};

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

function buildStudioRaw(opts: {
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

// Pretty-print a touch snapshot (first_touch_* / last_touch_* keys
// stored on the booking row) as indented lines under a heading. Returns
// [] when the snapshot is empty so the caller can spread the result
// into the email body without an orphan heading.
const TOUCH_LABELS: Record<string, string> = {
  utm_source: "Source",
  utm_medium: "Medium",
  utm_campaign: "Campaign",
  utm_term: "Term",
  utm_content: "Content",
  gclid: "gclid",
  gbraid: "gbraid",
  wbraid: "wbraid",
  landing_page: "Landing Page",
  referrer: "Referrer",
  captured_at: "Captured",
};
function touchLines(
  touch: Record<string, string> | undefined,
  heading: string,
): string[] {
  const entries = Object.entries(touch ?? {}).filter(([, v]) => v);
  if (!entries.length) return [];
  const lines: string[] = ["", heading];
  for (const [k, v] of entries) {
    const suffix = k.replace(/^(first|last)_touch_/, "");
    lines.push(`  ${TOUCH_LABELS[suffix] ?? suffix}: ${v}`);
  }
  return lines;
}

function kindSummary(kind: PaidBookingKind, variant: PaidBookingVariant): string {
  if (kind === "project_discussion") return "Project Discussion";
  if (variant === "outside_ncr") return "Site Walkthrough beyond NCR";
  return "Site Walkthrough within NCR";
}

export type PaidBookingNotifyInput = {
  email: string;
  firstName: string;
  slotIso: string;
  bookingKind: PaidBookingKind;
  variant: PaidBookingVariant;
  siteAddress?: string;
  mapLink?: string;
  phone?: string;
  projectType?: string;
  projectLocation?: string;
  pinCode?: string;
  // Attribution snapshots from the visitor's browser (first-touch +
  // last-touch). Printed in the studio notify so paid-ad bookings can
  // be reconciled against ad spend later. Both rows are optional —
  // visitors who arrived without a marketing signal have neither.
  firstTouch?: Record<string, string>;
  lastTouch?: Record<string, string>;
};

export type PaidBookingNotifyResult = {
  clientSent: boolean;
  studioSent: boolean;
  errors: string[];
};

export async function sendPaidBookingNotifications(
  input: PaidBookingNotifyInput,
): Promise<PaidBookingNotifyResult> {
  const {
    email,
    firstName,
    slotIso,
    bookingKind,
    variant,
    siteAddress,
    mapLink,
    phone,
    projectType,
    projectLocation,
    pinCode,
    firstTouch,
    lastTouch,
  } = input;
  const durationMin = DURATION_BY_KIND[bookingKind][variant];
  const slotLabel = formatIstSlot(slotIso);
  const termsBlocks = bookingTermsFor(bookingKind as BookingKind, variant as BookingVariant);
  const termsHtml = renderBookingTermsHtml(termsBlocks);
  const termsText = renderBookingTermsText(termsBlocks);

  const result: PaidBookingNotifyResult = {
    clientSent: false,
    studioSent: false,
    errors: [],
  };

  const clientEmail = renderPaidBookingConfirmation({
    firstName: firstName || "Guest",
    kind: bookingKind,
    variant,
    slotLabel,
    termsHtml,
    termsText,
  });

  try {
    await sesClient.send(
      new SendEmailCommand({
        Source: STUDIO_INBOX,
        Destination: { ToAddresses: [email] },
        ReplyToAddresses: [STUDIO_INBOX],
        Message: {
          Subject: { Data: clientEmail.subject, Charset: "UTF-8" },
          Body: {
            Html: { Data: clientEmail.html, Charset: "UTF-8" },
            Text: { Data: clientEmail.text, Charset: "UTF-8" },
          },
        },
      }),
    );
    result.clientSent = true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    result.errors.push(`client:${msg}`);
    console.error("paid-booking-notify client email failed:", err);
  }

  const uid = `${bookingKind}-${randomUUID()}@ateliershreenu.com`;
  const summary = kindSummary(bookingKind, variant);
  const tokenKind =
    bookingKind === "project_discussion"
      ? "project_discussion"
      : variant === "outside_ncr"
        ? "site_walkthrough_outside_ncr"
        : "site_walkthrough_ncr";

  const declineToken = signAction({
    action: "decline_booking",
    uid,
    email,
    first_name: firstName || "Guest",
    slot_iso: slotIso,
    kind: tokenKind,
  });
  const declineUrl = `${siteUrl.replace(/\/+$/, "")}/api/booking/decline?token=${declineToken}`;

  const notifyText = [
    `A paid booking has been confirmed through ateliershreenu.com/book.`,
    ``,
    `Type:      ${summary}`,
    `Client:    ${firstName || "Guest"}`,
    `Email:     ${email}`,
    ...(phone ? [`Phone:     ${phone}`] : []),
    ...(projectType ? [`Project:   ${projectType}`] : []),
    ...(projectLocation
      ? [`Location:  ${projectLocation}${pinCode ? ` (${pinCode})` : ""}`]
      : pinCode
        ? [`Pin code:  ${pinCode}`]
        : []),
    `Slot:      ${slotLabel} IST (${durationMin} minutes)`,
    ...(siteAddress ? [`Site:      ${siteAddress}`] : []),
    ...(mapLink ? [`Map:       ${mapLink}`] : []),
    ...touchLines(firstTouch, "First-touch attribution:"),
    ...touchLines(lastTouch, "Last-touch attribution:"),
    ``,
    `The .ics attachment adds the appointment to your calendar. Payment was`,
    `handled by Razorpay; the receipt is dispatched separately by Razorpay.`,
    ``,
    `──`,
    `If this looks like spam or you cannot take the appointment, decline in one click:`,
    declineUrl,
    `(Sends a cancellation to the client and removes the entry from both calendars.)`,
  ].join("\n");

  const ics = buildIcs({
    uid,
    startIso: slotIso,
    durationMinutes: durationMin,
    summary: `${summary} · ${firstName || "Guest"}`,
    description: `${summary}.\nClient: ${firstName || "Guest"}\nEmail: ${email}`,
    location:
      bookingKind === "project_discussion"
        ? "Google Meet (link to follow)"
        : siteAddress || "On site (address to follow)",
    organizerEmail: STUDIO_INBOX,
    organizerName: "Atelier Shreenu",
  });

  try {
    await sesClient.send(
      new SendRawEmailCommand({
        Source: STUDIO_INBOX,
        Destinations: [STUDIO_INBOX],
        RawMessage: {
          Data: Buffer.from(
            buildStudioRaw({
              from: STUDIO_INBOX,
              to: STUDIO_INBOX,
              replyTo: email,
              subject: `${summary} booked: ${firstName || "Guest"} · ${slotLabel} IST`,
              text: notifyText,
              ics,
              icsFilename: `${bookingKind}.ics`,
            }),
            "utf-8",
          ),
        },
      }),
    );
    result.studioSent = true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    result.errors.push(`studio:${msg}`);
    console.error("paid-booking-notify studio notify failed:", err);
  }

  return result;
}
