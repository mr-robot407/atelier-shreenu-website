"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

// Outreach emails link to https://ateliershreenu.com/unsubscribe/?cid=…&email=…
// (default URL baked into src/campaigns/app.py in the as-email-agent repo).
//
// This page used to proxy the opt-out server-side on page load — which meant
// email security scanners that pre-open links were silently removing real
// contacts. It now reads cid + email from the URL, waits for a Confirm click,
// and posts to /api/unsubscribe/. The Mail-User-Agent one-click (RFC 8058)
// path still works, because it points at the Lambda hook URL via
// List-Unsubscribe-Post, not at this page.
//
// The marketing scripts (GTM, GA, Meta, LinkedIn) are skipped on
// /unsubscribe/* by MarketingScripts, so none of the vendors receive the
// email address in the page location.

export default function UnsubscribePage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-warm-ivory" />}>
      <UnsubscribePageInner />
    </Suspense>
  );
}

type State =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "ok" }
  | { kind: "missing" }
  | { kind: "error" };

function UnsubscribePageInner() {
  const params = useSearchParams();
  const cid = (params.get("cid") ?? "").trim();
  const email = (params.get("email") ?? "").trim().toLowerCase();
  const [state, setState] = useState<State>({ kind: "idle" });

  const hasIdentifiers = Boolean(cid || email);

  async function handleConfirm() {
    setState({ kind: "submitting" });
    try {
      const res = await fetch("/api/unsubscribe/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cid, email }),
      });
      if (res.ok) {
        setState({ kind: "ok" });
        return;
      }
      if (res.status === 400) {
        setState({ kind: "missing" });
        return;
      }
      setState({ kind: "error" });
    } catch {
      setState({ kind: "error" });
    }
  }

  return (
    <main className="min-h-dvh bg-warm-ivory font-sans text-charcoal">
      <div className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-6 py-16 md:py-24 text-center">
        <p className="font-sans text-[11px] uppercase tracking-[0.2em] text-warm-grey">
          Atelier Shreenu
        </p>

        {(state.kind === "idle" || state.kind === "submitting") &&
          hasIdentifiers && (
            <>
              <h1 className="mt-6 font-serif text-[40px] leading-[1.1] text-charcoal md:text-[56px]">
                Confirm your
                <br />
                <span className="italic text-warm-grey">unsubscribe.</span>
              </h1>
              <p className="mx-auto mt-8 max-w-md text-[15px] leading-relaxed text-charcoal/70">
                {email ? (
                  <>
                    Press confirm to remove{" "}
                    <span className="font-medium text-charcoal/90">{email}</span>{" "}
                    from Atelier Shreenu&rsquo;s correspondence. No further
                    messages will be sent.
                  </>
                ) : (
                  <>
                    Press confirm to remove this address from Atelier
                    Shreenu&rsquo;s correspondence. No further messages will be
                    sent.
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={state.kind === "submitting"}
                className="mt-10 inline-flex min-h-[44px] items-center justify-center self-center border border-charcoal bg-charcoal px-10 py-3.5 font-sans text-[11px] uppercase tracking-[0.12em] text-warm-ivory transition-colors duration-200 hover:border-burgundy hover:bg-burgundy disabled:cursor-not-allowed disabled:opacity-60"
              >
                {state.kind === "submitting"
                  ? "Removing…"
                  : "Confirm unsubscribe"}
              </button>
              <p className="mx-auto mt-6 max-w-md text-[13px] leading-relaxed text-warm-grey">
                Changed your mind? Simply close this page and nothing changes.
              </p>
            </>
          )}

        {(state.kind === "idle" || state.kind === "submitting") &&
          !hasIdentifiers && <MissingCopy />}

        {state.kind === "missing" && <MissingCopy />}

        {state.kind === "ok" && (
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

        {state.kind === "error" && (
          <>
            <h1 className="mt-6 font-serif text-[40px] leading-[1.1] text-charcoal md:text-[56px]">
              Something
              <br />
              <span className="italic text-warm-grey">
                didn&rsquo;t go through.
              </span>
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

function MissingCopy() {
  return (
    <>
      <h1 className="mt-6 font-serif text-[40px] leading-[1.1] text-charcoal md:text-[56px]">
        Not quite
        <br />
        <span className="italic text-warm-grey">enough to go on.</span>
      </h1>
      <p className="mx-auto mt-8 max-w-md text-[15px] leading-relaxed text-charcoal/70">
        The unsubscribe link needs to be opened from the email itself so we
        know which address to remove. Please click the
        &ldquo;Unsubscribe&rdquo; link at the foot of the email you received,
        or write to{" "}
        <a
          href="mailto:info@ateliershreenu.com"
          className="underline decoration-charcoal/40 underline-offset-2 hover:decoration-charcoal"
        >
          info@ateliershreenu.com
        </a>
        {" "}and the studio will take you off the list by hand.
      </p>
    </>
  );
}
