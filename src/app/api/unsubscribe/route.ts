import { NextRequest, NextResponse } from "next/server";
import { ALLOWED_ORIGINS } from "@/lib/allowed-origins";

// Proxy for the campaigns Lambda's opt-out endpoint. The /unsubscribe/
// page posts here when the visitor clicks "Confirm unsubscribe", and this
// handler relays the cid + email to the hook. Keeping the proxy server-side
// shields the Lambda URL from CORS and lets us keep /unsubscribe/ as a pure
// HTML form target without any third-party JS.
//
// Mail-user-agent one-click (RFC 8058) still points at the Lambda directly
// via the List-Unsubscribe-Post header set by the campaigns sender, not at
// this route — so this handler only runs for human-initiated opt-outs.

const AGENT_UNSUB_ENDPOINT =
  "https://blm5i0tfba.execute-api.ap-south-1.amazonaws.com/prod/unsubscribe";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin") ?? "";
  if (!ALLOWED_ORIGINS.includes(origin)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let cid = "";
  let email = "";
  try {
    const data = (await req.json()) as { cid?: string; email?: string };
    cid = (data.cid ?? "").trim();
    email = (data.email ?? "").trim().toLowerCase();
  } catch {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }

  if (!cid && !email) {
    return NextResponse.json({ error: "missing" }, { status: 400 });
  }

  try {
    const body = new URLSearchParams();
    if (cid) body.set("cid", cid);
    if (email) body.set("email", email);
    const res = await fetch(AGENT_UNSUB_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      cache: "no-store",
    });
    if (res.ok) return NextResponse.json({ ok: true });
    if (res.status === 400) {
      return NextResponse.json({ error: "missing" }, { status: 400 });
    }
    console.error("unsubscribe: hook returned", res.status);
    return NextResponse.json({ error: "upstream" }, { status: 502 });
  } catch (err) {
    console.error("unsubscribe: hook fetch failed", err);
    return NextResponse.json({ error: "upstream" }, { status: 502 });
  }
}
