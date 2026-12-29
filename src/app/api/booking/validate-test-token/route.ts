import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// /book reads ?test=<token> and shows a yellow "TEST MODE" banner when it
// matches BOOKING_TEST_TOKEN. The server still validates the token on
// create-order (that is the real gate on the ₹5 charge), but the banner
// used to show for ANY ?test value, leaking the internal env-var name to
// visitors. This endpoint lets the page confirm the token server-side
// before painting the banner. Returns { valid: true } ONLY when the
// token exactly matches; otherwise { valid: false }.
export async function POST(req: NextRequest) {
  let body: { token?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { valid: false },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  const token = typeof body.token === "string" ? body.token : "";
  const expected = (process.env.BOOKING_TEST_TOKEN ?? "").trim();
  const valid = expected.length > 0 && token === expected;
  return NextResponse.json(
    { valid },
    { headers: { "Cache-Control": "no-store" } },
  );
}
