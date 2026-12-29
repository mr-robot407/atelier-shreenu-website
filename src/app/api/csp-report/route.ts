import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Receives CSP violation reports from the browser. Both the modern
// report-to spec (POST with application/reports+json: an array of
// violation objects) and the legacy report-uri spec (POST with
// application/csp-report: a single { "csp-report": { ... } } body) are
// accepted. We log a compact one-line summary to CloudWatch so the
// Amplify SSR Lambda log tail is enough to review what's being blocked
// while the Content-Security-Policy-Report-Only header is live.
// No PII; no response body — the browser ignores the body of CSP report
// endpoints, so returning 204 is correct.
type LegacyViolation = {
  "csp-report"?: {
    "document-uri"?: string;
    "violated-directive"?: string;
    "effective-directive"?: string;
    "blocked-uri"?: string;
    "source-file"?: string;
    "line-number"?: number;
    "status-code"?: number;
    "disposition"?: string;
  };
};

type ModernViolation = {
  type?: string;
  body?: {
    documentURL?: string;
    effectiveDirective?: string;
    blockedURL?: string;
    sourceFile?: string;
    lineNumber?: number;
    disposition?: string;
  };
};

function logLegacy(v: LegacyViolation["csp-report"]): void {
  if (!v) return;
  console.warn(
    `[csp-report] directive=${v["violated-directive"] ?? v["effective-directive"] ?? "?"} ` +
      `blocked=${v["blocked-uri"] ?? "?"} ` +
      `doc=${v["document-uri"] ?? "?"} ` +
      `src=${v["source-file"] ?? ""}:${v["line-number"] ?? ""} ` +
      `disp=${v.disposition ?? "report"}`,
  );
}

function logModern(v: ModernViolation): void {
  if (!v.body) return;
  console.warn(
    `[csp-report] directive=${v.body.effectiveDirective ?? "?"} ` +
      `blocked=${v.body.blockedURL ?? "?"} ` +
      `doc=${v.body.documentURL ?? "?"} ` +
      `src=${v.body.sourceFile ?? ""}:${v.body.lineNumber ?? ""} ` +
      `disp=${v.body.disposition ?? "report"}`,
  );
}

export async function POST(req: NextRequest) {
  try {
    const text = await req.text();
    if (!text) return new NextResponse(null, { status: 204 });
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) {
      for (const v of parsed as ModernViolation[]) logModern(v);
    } else if (parsed && typeof parsed === "object") {
      if ("csp-report" in parsed) logLegacy((parsed as LegacyViolation)["csp-report"]);
      else logModern(parsed as ModernViolation);
    }
  } catch {
    // Browser malformed report; drop silently — swallow or 400 both are fine
    // per spec, and 204 keeps the browser from retrying.
  }
  return new NextResponse(null, { status: 204 });
}
