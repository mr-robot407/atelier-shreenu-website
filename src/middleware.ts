import { NextRequest, NextResponse } from "next/server";
import { createRemoteJWKSet, jwtVerify } from "jose";

const REGION = process.env.NEXT_PUBLIC_COGNITO_REGION!;
const POOL_ID = process.env.NEXT_PUBLIC_COGNITO_USER_POOL_ID!;
const COOKIE = "blog_token";

const JWKS = createRemoteJWKSet(
  new URL(
    `https://cognito-idp.${REGION}.amazonaws.com/${POOL_ID}/.well-known/jwks.json`
  )
);

const APEX_HOST = "ateliershreenu.com";

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const host = (req.headers.get("host") ?? "").toLowerCase();

  // Canonical URL in one hop: force the apex host and the trailing
  // slash on page paths. File paths with an extension (sitemap.xml,
  // feed.xml, llms.txt, webmanifest and anything the matcher didn't
  // skip) keep their exact path. Query string is preserved. Combined
  // with skipTrailingSlashRedirect in next.config.mjs this collapses
  // the old 2–3 hop chain into a single redirect.
  //
  // Status code is chosen per case:
  //   - 308 whenever the path changes (slash added, and/or host also
  //     changes). 308 is a permanent redirect that preserves the
  //     method and body, so POSTs to /api/contact, /api/booking/* and
  //     /api/verify-payment keep working instead of being downgraded
  //     to GET and bouncing off the handler as 405.
  //   - 301 for a host-only change on a URL that already has the
  //     right slash. Safe because GET-only redirects don't need method
  //     preservation; keeps the classic SEO-friendly code for pages.
  const hasExtension = /\.[a-zA-Z0-9]+$/.test(pathname);
  const needsSlash = !hasExtension && !pathname.endsWith("/");
  const isWww = host === `www.${APEX_HOST}`;
  if (isWww || needsSlash) {
    const finalPath = needsSlash ? `${pathname}/` : pathname;
    const scheme = isWww ? "https" : req.nextUrl.protocol.replace(":", "");
    const targetHost = isWww ? APEX_HOST : host;
    const statusCode = needsSlash ? 308 : 301;
    return NextResponse.redirect(
      `${scheme}://${targetHost}${finalPath}${search}`,
      statusCode,
    );
  }

  // /blog/* pages read uncached data (DynamoDB scan via AWS SDK, plus
  // searchParams in the list route), which pushes Next to emit
  // "cache-control: private, no-cache, no-store" even though the route
  // sets revalidate = 60. The on-demand revalidate wiring in the editor
  // API is intact, so it's safe to let CloudFront cache for a minute
  // with stale-while-revalidate: visitors get edge-served pages, and a
  // post publish/edit invalidates in under a second via revalidatePath.
  if (pathname === "/blog" || pathname === "/blog/" || pathname.startsWith("/blog/")) {
    const res = NextResponse.next();
    res.headers.set(
      "Cache-Control",
      "public, s-maxage=60, stale-while-revalidate=300",
    );
    return res;
  }

  // Auth gate for the editor and its admin API only.
  if (
    pathname.startsWith("/shreenu-editor") ||
    pathname.startsWith("/api/admin")
  ) {
    if (pathname.startsWith("/shreenu-editor/login")) {
      return NextResponse.next();
    }
    const token = req.cookies.get(COOKIE)?.value;
    const isApi = pathname.startsWith("/api/");
    if (!token) {
      return isApi
        ? NextResponse.json({ error: "unauthorized" }, { status: 401 })
        : NextResponse.redirect(new URL("/shreenu-editor/login", req.url));
    }
    try {
      await jwtVerify(token, JWKS, {
        issuer: `https://cognito-idp.${REGION}.amazonaws.com/${POOL_ID}`,
      });
      return NextResponse.next();
    } catch {
      return isApi
        ? NextResponse.json({ error: "unauthorized" }, { status: 401 })
        : NextResponse.redirect(new URL("/shreenu-editor/login", req.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  // Run on every page-like URL. Skip Next's internal asset routes and
  // common static file extensions so images, fonts and bundles never
  // pay the middleware cost. Routes that end in .xml, .txt or .json
  // (sitemap, feed, llms.txt, webmanifest) are deliberately NOT in the
  // skip list so the www-to-apex redirect still covers them.
  matcher: [
    "/((?!_next/|.*\\.(?:ico|png|jpg|jpeg|gif|svg|webp|avif|css|js|map|woff|woff2|ttf|otf|eot)$).*)",
  ],
};
