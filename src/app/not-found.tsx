import Link from "next/link";
import type { Metadata } from "next";

// Next's App Router auto-emits <meta name="robots" content="noindex"> for
// not-found segments. The root layout emits "index, follow, ..." which
// would otherwise bleed through. We override with exactly "noindex" so
// both the auto tag and this one carry the identical directive and can't
// be read as conflicting instructions.
export const metadata: Metadata = {
  title: "Page not found",
  robots: "noindex",
  alternates: { canonical: null },
};

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-bone px-6 text-center">
      <div>
        <div className="text-micro text-terracotta">Error 404</div>
        <h1 className="mt-6 font-serif text-5xl md:text-7xl">
          Page not found.
        </h1>
        <p className="mx-auto mt-6 max-w-md text-ink/65">
          The page you are looking for does not exist. It may have been moved, renamed, or
          never built at all.
        </p>
        <div className="mt-10 flex flex-wrap items-center justify-center gap-5 font-sans text-[11px] uppercase tracking-[0.12em]">
          <Link
            href="/"
            className="border border-ink/60 px-7 py-3.5 transition-all hover:bg-ink hover:text-bone"
          >
            Return home
          </Link>
          <Link
            href="/blog/"
            className="border border-ink/60 px-7 py-3.5 transition-all hover:bg-ink hover:text-bone"
          >
            Read the blog
          </Link>
          <Link
            href="/book/"
            className="border border-ink/60 px-7 py-3.5 transition-all hover:bg-ink hover:text-bone"
          >
            Book a Discovery Call
          </Link>
        </div>
      </div>
    </main>
  );
}
