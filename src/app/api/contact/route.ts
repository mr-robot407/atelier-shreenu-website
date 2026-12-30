import { NextRequest, NextResponse } from "next/server";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { SESClient, SendEmailCommand, SendRawEmailCommand } from "@aws-sdk/client-ses";
import { randomUUID } from "crypto";
import {
  awsRegion,
  awsAccessKeyId,
  awsSecretAccessKey,
  contactTableName,
} from "@/lib/aws-runtime-config";
import { renderAckEmail, renderPausedProjectAck } from "@/lib/email-templates";
import { classifySubmission, reasonLabels } from "@/lib/spam-filter";
import { ALLOWED_ORIGINS } from "@/lib/allowed-origins";
import { isValidIndianMobile } from "@/lib/phone";
import { site } from "@/content/site";

const credentials =
  awsAccessKeyId
    ? { accessKeyId: awsAccessKeyId, secretAccessKey: awsSecretAccessKey }
    : undefined;

const dynamoClient = new DynamoDBClient({
  region: awsRegion,
  ...(credentials ? { credentials } : {}),
});
const db = DynamoDBDocumentClient.from(dynamoClient);

const sesClient = new SESClient({
  region: awsRegion,
  ...(credentials ? { credentials } : {}),
});

const CONTACT_TABLE = contactTableName;
const RATE_LIMIT_TABLE = "atelier-shreenu-rate-limits";
const NOTIFY_EMAIL = "info@ateliershreenu.com";
const RATE_LIMIT_MAX = 5;        // max submissions
const RATE_LIMIT_WINDOW = 3600;  // per hour (seconds)

const FORM_LABELS: Record<string, string> = {
  project: "New Project Enquiry",
  vendor: "New Vendor Enquiry",
  careers: "New Career Application",
};

function firstNameFrom(fields: Record<string, string>): string {
  // v13 directive: use the plain first name when we have one; otherwise
  // fall back to "Sir / Madam" so the salutation reads
  // "Greetings Sir / Madam," rather than "Greetings there,".
  const raw = (fields.name ?? fields.contact_person ?? "").trim();
  if (!raw) return "Sir / Madam";
  const first = raw.split(/\s+/)[0];
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}

const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  email: "Email",
  phone: "Phone",
  location: "Project Location",
  pincode: "Pin Code",
  project_type: "Project Type",
  service_type: "Service Type",
  consultation_type: "Consultation Type",
  message: "Message",
  company_name: "Company Name",
  contact_person: "Contact Person",
  category: "Category",
  services: "Products / Services Offered",
  website_url: "Website",
  showroom_location: "Showroom / Office Location",
  career_type: "Career Type",
  experience_level: "Experience Level",
  portfolio_url: "Portfolio Link",
  resume_filename: "Attached Resume",
  resume_size_kb: "Resume Size (KB)",
  first_touch_utm_source: "First Source",
  first_touch_utm_medium: "First Medium",
  first_touch_utm_campaign: "First Campaign",
  first_touch_utm_term: "First Term",
  first_touch_utm_content: "First Content",
  first_touch_gclid: "First gclid",
  first_touch_gbraid: "First gbraid",
  first_touch_wbraid: "First wbraid",
  first_touch_landing_page: "First Landing Page",
  first_touch_referrer: "First Referrer",
  first_touch_captured_at: "First Captured",
  last_touch_utm_source: "Last Source",
  last_touch_utm_medium: "Last Medium",
  last_touch_utm_campaign: "Last Campaign",
  last_touch_utm_term: "Last Term",
  last_touch_utm_content: "Last Content",
  last_touch_gclid: "Last gclid",
  last_touch_gbraid: "Last gbraid",
  last_touch_wbraid: "Last wbraid",
  last_touch_landing_page: "Last Landing Page",
  last_touch_referrer: "Last Referrer",
  last_touch_captured_at: "Last Captured",
};

// Any field whose key starts first_touch_ or last_touch_ groups into the
// "Attribution" section of the studio notification body.
const ATTRIBUTION_KEY_PREFIXES = ["first_touch_", "last_touch_"] as const;
function isAttributionKey(key: string): boolean {
  return ATTRIBUTION_KEY_PREFIXES.some((p) => key.startsWith(p));
}

function getClientIp(req: NextRequest): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    req.headers.get("x-real-ip") ??
    "unknown"
  );
}

async function checkRateLimit(ip: string): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  const ttl = now + RATE_LIMIT_WINDOW;

  try {
    const existing = await db.send(
      new GetCommand({ TableName: RATE_LIMIT_TABLE, Key: { ip } })
    );

    if (!existing.Item) {
      // First request from this IP — create record
      await db.send(
        new PutCommand({
          TableName: RATE_LIMIT_TABLE,
          Item: { ip, count: 1, ttl },
        })
      );
      return true;
    }

    if (existing.Item.count >= RATE_LIMIT_MAX) {
      return false;
    }

    // Increment count, refresh TTL
    await db.send(
      new UpdateCommand({
        TableName: RATE_LIMIT_TABLE,
        Key: { ip },
        UpdateExpression: "SET #c = #c + :inc, #t = :ttl",
        ExpressionAttributeNames: { "#c": "count", "#t": "ttl" },
        ExpressionAttributeValues: { ":inc": 1, ":ttl": ttl },
      })
    );
    return true;
  } catch (err) {
    console.error("Rate limit check failed:", err);
    return true; // fail open — don't block legit users if DynamoDB has issues
  }
}

function formatEmailBody(
  formType: string,
  fields: Record<string, string>
): string {
  const details: string[] = [];
  const attribution: string[] = [];
  for (const [key, value] of Object.entries(fields)) {
    if (!value || key === "form-name" || key === "bot-field") continue;
    const label = FIELD_LABELS[key] ?? key;
    const line = `${label}: ${value}`;
    if (isAttributionKey(key)) {
      attribution.push(line);
    } else {
      details.push(line);
    }
  }

  const lines: string[] = [
    `Form: ${FORM_LABELS[formType] ?? formType}`,
    `Submitted: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`,
    "",
    "── Details ─────────────────────────────",
    "",
    ...details,
  ];

  if (attribution.length) {
    lines.push("");
    lines.push("── Attribution ────────────────────────");
    lines.push("");
    lines.push(...attribution);
  }

  lines.push("");
  lines.push("────────────────────────────────────────");
  lines.push("Atelier Shreenu — Contact Form");

  return lines.join("\n");
}

const MAX_FIELD_LENGTH = 2000;
const MAX_FIELDS = 32;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB — must match Contact.tsx
const ALLOWED_UPLOAD_MIME = new Set(["application/pdf"]);

type Attachment = { filename: string; mime: string; bytes: Buffer };

function base64Wrapped(buf: Buffer): string {
  // Wrap at 76 chars per RFC 2045.
  return buf.toString("base64").replace(/.{76}/g, "$&\r\n");
}

function buildRawEmail(opts: {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  attachment: Attachment;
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

  const safeName = opts.attachment.filename.replace(/["\r\n]/g, "_");
  const filePart = [
    `--${boundary}`,
    `Content-Type: ${opts.attachment.mime}; name="${safeName}"`,
    `Content-Disposition: attachment; filename="${safeName}"`,
    "Content-Transfer-Encoding: base64",
    "",
    base64Wrapped(opts.attachment.bytes),
  ].join("\r\n");

  return [headers, "", textPart, filePart, `--${boundary}--`, ""].join("\r\n");
}

function validateFields(fields: Record<string, string>): boolean {
  if (Object.keys(fields).length > MAX_FIELDS) return false;
  for (const value of Object.values(fields)) {
    if (typeof value !== "string") return false;
    if (value.length > MAX_FIELD_LENGTH) return false;
  }
  return true;
}

// Message is required for project and vendor submissions; careers makes the
// textarea optional. Trim + collapse whitespace so an entry of "    " is
// rejected the same as "". Phone, when supplied, must look like an Indian
// mobile with an optional +91 prefix. Both checks mirror the client-side
// guards in Contact.tsx so a bot or a bypassed browser can't slip past.
function validatePayload(
  formType: string,
  fields: Record<string, string>,
): { ok: true } | { ok: false; error: string } {
  const message = (fields.message ?? fields.services ?? "")
    .replace(/\s+/g, "")
    .trim();
  const messageRequired = formType !== "careers";
  if (messageRequired && message.length < 3) {
    return { ok: false, error: "Please write a short message." };
  }
  const phone = fields.phone ?? "";
  if (phone && !isValidIndianMobile(phone)) {
    return { ok: false, error: "Invalid phone number." };
  }
  return { ok: true };
}

export async function POST(req: NextRequest) {
  // Origin check
  const origin = req.headers.get("origin") ?? "";
  if (!ALLOWED_ORIGINS.includes(origin)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const ip = getClientIp(req);
  const allowed = await checkRateLimit(ip);

  if (!allowed) {
    return NextResponse.json(
      { error: "Too many submissions. Please try again later." },
      { status: 429 }
    );
  }

  let data: Record<string, string>;
  let attachment: Attachment | null = null;
  const contentType = req.headers.get("content-type") ?? "";

  try {
    if (contentType.startsWith("multipart/form-data")) {
      const form = await req.formData();
      const collected: Record<string, string> = {};
      for (const [key, value] of form.entries()) {
        if (typeof value === "string") {
          collected[key] = value;
          continue;
        }
        // File entry (careers resume). Enforce one file, size + MIME allowlist.
        if (value.size === 0) continue;
        if (attachment) {
          return NextResponse.json({ error: "Only one file allowed" }, { status: 400 });
        }
        if (value.size > MAX_UPLOAD_BYTES) {
          return NextResponse.json({ error: "File too large" }, { status: 413 });
        }
        if (!ALLOWED_UPLOAD_MIME.has(value.type)) {
          return NextResponse.json({ error: "Unsupported file type" }, { status: 415 });
        }
        const bytes = Buffer.from(await value.arrayBuffer());
        attachment = { filename: value.name || "resume.pdf", mime: value.type, bytes };
      }
      data = collected;
    } else {
      data = await req.json();
    }
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  // Honeypot — bots fill this, humans don't
  if (data.website) {
    return NextResponse.json({ success: true }); // silent reject
  }

  const { formType, ...fields } = data;
  if (attachment) {
    fields.resume_filename = attachment.filename;
    fields.resume_size_kb = String(Math.round(attachment.bytes.length / 1024));
  }

  if (!formType || !["project", "vendor", "careers"].includes(formType)) {
    return NextResponse.json({ error: "Invalid form type" }, { status: 400 });
  }

  // Input validation — shape (field count, length cap) and semantics
  // (phone format, non-empty message when the form requires one).
  if (!validateFields(fields)) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }
  const payloadCheck = validatePayload(formType, fields);
  if (!payloadCheck.ok) {
    return NextResponse.json({ error: payloadCheck.error }, { status: 400 });
  }

  const submissionId = randomUUID();
  const submittedAt = new Date().toISOString();

  // Spam / imposter classifier — never blocks submission, but flags the notify
  // email (subject prefix + banner) and stores reasons on the DDB record for
  // later review. See src/lib/spam-filter.ts for the rule set.
  const spam = classifySubmission({ ...fields, formType });

  try {
    await db.send(
      new PutCommand({
        TableName: CONTACT_TABLE,
        Item: {
          submissionId,
          submittedAt,
          formType,
          ...fields,
          ...(spam.flagged
            ? { flagged: true, flagReasons: spam.reasons }
            : {}),
        },
      })
    );
  } catch (err) {
    console.error("DynamoDB write failed:", err);
    return NextResponse.json({ error: "Failed to save submission" }, { status: 500 });
  }

  const submitterEmail = fields.email?.trim();
  const validSubmitter =
    submitterEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(submitterEmail)
      ? submitterEmail
      : undefined;

  // 1) Team notification — from info@ to info@; Reply-To → submitter so
  //    hitting Reply in the inbox addresses the enquirer. The inbound Lambda
  //    drops this because sender==info@ (self-loop guard).
  const baseSubject = `${FORM_LABELS[formType] ?? "Contact Form"} — Atelier Shreenu`;
  const notifySubject = spam.flagged ? `[?SPAM] ${baseSubject}` : baseSubject;
  const baseBody = formatEmailBody(formType, fields);
  const notifyText = spam.flagged
    ? [
        `⚠ LIKELY SPAM — matched: ${reasonLabels(spam.reasons).join("; ")}`,
        `Review carefully before responding. This banner is added automatically and`,
        `does not block the enquiry from reaching you.`,
        `────────────────────────────────────────`,
        ``,
        baseBody,
      ].join("\n")
    : baseBody;

  const notifyPromise: Promise<unknown> = attachment
    ? sesClient
        .send(
          new SendRawEmailCommand({
            Source: NOTIFY_EMAIL,
            Destinations: [NOTIFY_EMAIL],
            RawMessage: {
              Data: Buffer.from(
                buildRawEmail({
                  from: NOTIFY_EMAIL,
                  to: NOTIFY_EMAIL,
                  replyTo: validSubmitter,
                  subject: notifySubject,
                  text: notifyText,
                  attachment,
                }),
                "utf-8",
              ),
            },
          }),
        )
        .catch((err) => console.error("SES notification email failed:", err))
    : sesClient
        .send(
          new SendEmailCommand({
            Source: NOTIFY_EMAIL,
            Destination: { ToAddresses: [NOTIFY_EMAIL] },
            ...(validSubmitter ? { ReplyToAddresses: [validSubmitter] } : {}),
            Message: {
              Subject: { Data: notifySubject },
              Body: { Text: { Data: notifyText } },
            },
          }),
        )
        .catch((err) => console.error("SES notification email failed:", err));

  // 2) Acknowledgement to the submitter.
  //    - vendor and careers always get their own template.
  //    - project gets an acknowledgement ONLY while bookings are paused —
  //      Ranjeet's "we will reply personally within two working days to
  //      arrange a Discovery Call" copy. When bookings reopen, the flow
  //      returns to redirecting project enquiries to /book/, which sends
  //      its own confirmation after the slot is held or paid.
  //    - Flagged spam submissions never trigger an ack.
  let ackPromise: Promise<unknown> = Promise.resolve();
  if (validSubmitter && !spam.flagged) {
    const firstName = firstNameFrom(fields);
    const ack =
      formType === "project"
        ? site.bookingsOpen
          ? null
          : renderPausedProjectAck(firstName)
        : renderAckEmail(formType, firstName, fields.consultation_type);
    if (ack) {
      ackPromise = sesClient
        .send(
          new SendEmailCommand({
            Source: NOTIFY_EMAIL,
            Destination: { ToAddresses: [validSubmitter] },
            Message: {
              Subject: { Data: ack.subject, Charset: "UTF-8" },
              Body: {
                Html: { Data: ack.html, Charset: "UTF-8" },
                Text: { Data: ack.text, Charset: "UTF-8" },
              },
            },
          }),
        )
        .catch((err) => console.error("SES acknowledgment email failed:", err));
    }
  }

  // Run the two SES sends in parallel rather than awaiting serially so the
  // response returns in max(notify, ack) time instead of notify + ack. A
  // 6 s overall cap protects the response from a single stuck SES call;
  // SES failures are already logged inside the catch() above, so the cap
  // just lets us answer the client even if SES is slow to acknowledge.
  await Promise.race([
    Promise.all([notifyPromise, ackPromise]),
    new Promise((resolve) => setTimeout(resolve, 6000)),
  ]);

  return NextResponse.json({ success: true });
}
