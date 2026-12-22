import blogRedirects from "./src/lib/blog-redirects.json" with { type: "json" };

/** @type {import('next').NextConfig} */
const securityHeaders = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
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