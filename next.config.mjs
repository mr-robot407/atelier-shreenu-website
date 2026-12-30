import blogRedirects from "./src/lib/blog-redirects.json" with { type: "json" };

/** @type {import('next').NextConfig} */
// Report-only CSP. Ships with "Content-Security-Policy-Report-Only" so
// browsers surface violations to /api/csp-report but do NOT block loads.
// Watch the SSR Lambda logs for a day; once we see a clean 24 h window
// (no non-trivial [csp-report] entries) we rename this header to
// Content-Security-Policy and it becomes enforcing.
//
// Allowlist covers everything the site intentionally loads today:
//   - script: Google Tag Manager + GA + Google Ads + Meta Pixel +
//             LinkedIn Insight + Razorpay Checkout + YouTube facade.
//   - style:  'unsafe-inline' is unavoidable while the design system
//             uses inline style attributes; Google Fonts CSS included.
//   - img:    the two blog CloudFront buckets + ad pixels + a broad
//             https wildcard so press images in old post bodies don't
//             trip the report channel while we clean them up.
//   - connect: analytics beacons, Razorpay API, LinkedIn Insight, our
//              own origin (for /api/* fetches).
//   - frame:  Razorpay checkout modal, YouTube embed, GTM preview.
//   - worker-src 'self' blob: — some GTM / fbq paths use blob workers.
//   - object-src 'none' and frame-ancestors 'self' are the hardening.
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  [
    "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    "https://*.googletagmanager.com",
    "https://*.google-analytics.com",
    "https://*.google.com",
    "https://*.googleadservices.com",
    "https://*.doubleclick.net",
    "https://*.googlesyndication.com",
    "https://connect.facebook.net",
    "https://*.facebook.net",
    "https://*.licdn.com",
    "https://snap.licdn.com",
    "https://*.linkedin.com",
    "https://checkout.razorpay.com",
    "https://*.razorpay.com",
    "https://www.youtube.com",
    "https://www.youtube-nocookie.com",
    "https://*.ytimg.com",
    // OpenAI web attribution pixel — loaded by GTM, not us. Narrow host
    // rather than *.openai.com so only the known pixel origin resolves.
    "https://bzrcdn.openai.com",
  ].join(" "),
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  [
    "img-src 'self' data: blob: https:",
  ].join(" "),
  [
    "connect-src 'self'",
    "https://*.google-analytics.com",
    "https://*.googletagmanager.com",
    "https://*.analytics.google.com",
    "https://*.google.com",
    // Explicit google.com and the regional www.google.co.in — the
    // wildcard above does not cover the apex or the ccTLD, and both
    // surface in CSP reports for Google Ads conversion beacons.
    "https://google.com",
    "https://www.google.co.in",
    "https://www.googleadservices.com",
    "https://pagead2.googlesyndication.com",
    "https://*.doubleclick.net",
    "https://*.facebook.com",
    "https://px.ads.linkedin.com",
    "https://*.linkedin.com",
    "https://api.razorpay.com",
    "https://*.razorpay.com",
    "https://lumberjack.razorpay.com",
    // OpenAI web attribution pixel beacons — loaded by GTM on page load
    // and again on form submit. Added so CSP reports stop firing for
    // the OpenAI pixel GTM manages.
    "https://bzr.openai.com",
    "https://bzrcdn.openai.com",
  ].join(" "),
  [
    "frame-src 'self'",
    "https://checkout.razorpay.com",
    "https://api.razorpay.com",
    "https://www.youtube.com",
    "https://www.youtube-nocookie.com",
    "https://td.doubleclick.net",
    "https://*.facebook.com",
    "https://www.googletagmanager.com",
  ].join(" "),
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
  // Trailing slash so the middleware's /api/* trailing-slash redirect
  // (308) doesn't rewrite the browser's one-shot violation POST into a
  // GET and lose the report body.
  "report-uri /api/csp-report/",
].join("; ");

const securityHeaders = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  { key: "Content-Security-Policy-Report-Only", value: CSP_REPORT_ONLY },
];

const nextConfig = {
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: true },

  // Bake server-side env vars into the bundle at build time.
  // Amplify's managed Lambda doesn't inject runtime env vars, so we embed
  // them from CodeBuild (where Amplify Console vars are available) instead.
  env: {
    BLOG_REGION: process.env.BLOG_REGION ?? "ap-south-1",
    BLOG_ACCESS_KEY_ID: process.env.BLOG_ACCESS_KEY_ID ?? "",
    BLOG_SECRET_ACCESS_KEY: process.env.BLOG_SECRET_ACCESS_KEY ?? "",
    DYNAMODB_TABLE_NAME: process.env.DYNAMODB_TABLE_NAME ?? "atelier-shreenu-blog-posts",
    S3_BUCKET_NAME: process.env.S3_BUCKET_NAME ?? "atelier-shreenu-blog-images",
    NEXT_PUBLIC_CDN_URL: process.env.NEXT_PUBLIC_CDN_URL ?? "https://d3j5o298uybf9b.cloudfront.net",
    ALLOWED_PREVIEW_ORIGINS: process.env.ALLOWED_PREVIEW_ORIGINS ?? "",
    CONTACT_TABLE_NAME: process.env.CONTACT_TABLE_NAME ?? "atelier-shreenu-contact-submissions",
    SITE_URL: process.env.SITE_URL ?? "https://ateliershreenu.com",
    RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID ?? "",
    RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET ?? "",
    NEXT_PUBLIC_RAZORPAY_KEY_ID: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ?? "",
    BOOKING_ACTION_SECRET: process.env.BOOKING_ACTION_SECRET ?? "",
    BOOKING_TEST_TOKEN: process.env.BOOKING_TEST_TOKEN ?? "",
    NEXT_PUBLIC_COGNITO_REGION: process.env.NEXT_PUBLIC_COGNITO_REGION ?? "ap-south-1",
    NEXT_PUBLIC_COGNITO_USER_POOL_ID: process.env.NEXT_PUBLIC_COGNITO_USER_POOL_ID ?? "",
    NEXT_PUBLIC_COGNITO_CLIENT_ID: process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID ?? "",
    FUNNEL_FUNCTION_NAME: process.env.FUNNEL_FUNCTION_NAME ?? "as-email-funnel",
    BOOKINGS_TABLE_NAME: process.env.BOOKINGS_TABLE_NAME ?? "atelier-shreenu-bookings",
    RECONCILE_SECRET: process.env.RECONCILE_SECRET ?? "",
  },

  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 31536000,
    // Cap generated widths at 2048 — the Next default includes 3840 which
    // ships a 4K hero to visitors on retina phones who will never see it.
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "d3j5o298uybf9b.cloudfront.net",
      },
      {
        protocol: "https",
        hostname: "d1pk1m1ehx3wk5.cloudfront.net",
      },
      {
        protocol: "https",
        hostname: "i.ytimg.com",
      },
    ],
  },

  poweredByHeader: false,
  reactStrictMode: true,
  trailingSlash: true,
  // Let middleware.ts emit the slash redirect itself so that the
  // www-to-apex redirect can also add the trailing slash in a single
  // 301 hop, instead of trailingSlash firing first and producing a
  // second hop. Middleware handles slash normalization on every host.
  skipTrailingSlashRedirect: true,

  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },

  async redirects() {
    const slugRedirects = blogRedirects.flatMap(({ from, to }) => [
      {
        source: `/blog/${from}`,
        destination: `/blog/${to}/`,
        permanent: true,
      },
      {
        source: `/blog/${from}/`,
        destination: `/blog/${to}/`,
        permanent: true,
      },
    ]);
    const deadSlugRedirects = [
      {
        source: "/blog/vrindavan-farm-ondhe-thane",
        destination: "/blog/",
        permanent: true,
      },
      {
        source: "/blog/vrindavan-farm-ondhe-thane/",
        destination: "/blog/",
        permanent: true,
      },
    ];
    // www-to-apex is handled in middleware.ts with a single 301 so that
    // the redirect runs before Next's own trailingSlash hop. Do not add
    // it here as well; two redirect layers would re-introduce 2 hops.
    const feedRedirects = [
      {
        source: "/feed",
        destination: "/feed.xml",
        permanent: true,
      },
      {
        source: "/feed/",
        destination: "/feed.xml",
        permanent: true,
      },
    ];
    return [
      ...feedRedirects,
      ...slugRedirects,
      ...deadSlugRedirects,
    ];
  },
};

export default nextConfig;