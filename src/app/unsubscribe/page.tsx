import type { Metadata } from "next";
import Link from "next/link";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Unsubscribe",
  robots: "noindex",
  alternates: { canonical: null },
};

// Outreach emails from the campaigns Lambda link to
// https://ateliershreenu.com/unsubscribe?cid=…&email=…
// (that's the default baked into src/campaigns/app.py in the
// as-email-agent repo). The actual opt-out recording is done by the
// email-agent hooks Lambda behind API Gateway at
// https://blm5i0tfba.execute-api.ap-south-1.amazonaws.com/prod/unsubscribe
// This page is the website-side front door: it proxies the opt-out
// server-side so the contact row flips to DnD, then shows a short
// confirmation under the studio domain.

const AGENT_UNSUB_ENDPOINT =
  "https://blm5i0tfba.execute-api.ap-south-1.amazonaws.com/prod/unsubscribe";

type RecordResult = "ok" | "missing" | "error";

async function recordOptOut(
  cid: string,
  email: string,
): Promise<RecordResult> {
  if (!cid && !email) return "missing";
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
    if (res.ok) return "ok";
    // 400 from the hook Lambda means "missing email or cid" — treat as
    // missing. Any other error path renders the generic "something went
    // wrong" state without leaking the status.
    if (res.status === 400) return "missing";
    console.error("unsubscribe: hook returned", res.status);
    return "error";
  } catch (err) {
    console.error("unsubscribe: hook fetch failed", err);
    return "error";
  }
}

export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: { cid?: string; email?: string };
}) {
  const cid = (searchParams.cid ?? "").trim();
  const email = (searchParams.email ?? "").trim().toLowerCase();
  const result = await recordOptOut(cid, email);

  return (
    <main className="min-h-dvh bg-warm-ivory font-sans text-charcoal">
      <div className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-6 py-16 md:py-24 text-center">
        <p className="font-sans text-[11px] uppercase tracking-[0.2em] text-warm-grey">
          Atelier Shreenu
        </p>

        {result === "ok" && (
          <>
            <h1 className="mt-6 font-serif text-[40px] leading-[1.1] text-charcoal md:text-[56px]">
              You&rsquo;re
              <br />
              <span className="italic text-burgundy">unsubscribed.</span>
            </h1>
            <p className="mx-auto mt-8 max-w-md text-[15px] leading-relaxed text-charcoal/70">
              {email ? (
                <>
                  <span className="font-medium text-charcoal/90">{email}</span>{" "}
                  has been removed from Atelier Shreenu&rsquo;s correspondence.
                  No further messages will be sent.
                </>
              ) : (
                <>
                  Your address has been removed from Atelier
                  Shreenu&rsquo;s correspondence. No further messages will be
                  sent.
                </>
              )}
            </p>
            <p className="mx-auto mt-6 max-w-md text-[13px] leading-relaxed text-warm-grey">
              If this was a mistake, write to{" "}
              <a
                href="mailto:info@ateliershreenu.com"
                className="underline decoration-charcoal/40 underline-offset-2 hover:decoration-charcoal"
              >
                info@ateliershreenu.com
              </a>{" "}
              and the studio will restore it.
            </p>
          </>
        )}

        {result === "missing" && (
          <>
            <h1 className="mt-6 font-serif text-[40px] leading-[1.1] text-charcoal md:text-[56px]">
              Not quite
              <br />
              <span className="italic text-warm-grey">enough to go on.</span>
            </h1>
            <p className="mx-auto mt-8 max-w-md text-[15px] leading-relaxed text-charcoal/70">
              The unsubscribe link needs to be opened from the email itself so
              we know which address to remove. Please click the
              &ldquo;Unsubscribe&rdquo; link at the foot of the email you
              received, or write to{" "}
              <a
                href="mailto:info@ateliershreenu.com"
                className="underline decoration-charcoal/40 underline-offset-2 hover:decoration-charcoal"
              >
                info@ateliershreenu.com
              </a>
              {" "}and the studio will take you off the list by hand.
            </p>
          </>
        )}

        {result === "error" && (
          <>
            <h1 className="mt-6 font-serif text-[40px] leading-[1.1] text-charcoal md:text-[56px]">
              Something
              <br />
              <span className="italic text-warm-grey">didn&rsquo;t go through.</span>
            </h1>
            <p className="mx-auto mt-8 max-w-md text-[15px] leading-relaxed text-charcoal/70">
              The studio couldn&rsquo;t record the request just now. Please
              write to{" "}
              <a
                href="mailto:info@ateliershreenu.com"
                className="underline decoration-charcoal/40 underline-offset-2 hover:decoration-charcoal"
              >
                info@ateliershreenu.com
              </a>{" "}
              and we will remove the address by hand.
            </p>
          </>
        )}

        <Link
          href="/"
          className="mt-12 inline-flex min-h-[44px] items-center font-sans text-[11px] uppercase tracking-[0.12em] text-warm-grey transition-colors duration-200 hover:text-charcoal"
        >
          Return to the studio
        </Link>
      </div>
    </main>
  );
}
