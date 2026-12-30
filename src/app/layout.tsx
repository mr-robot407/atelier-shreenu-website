import type { Metadata } from "next";
import { serif, sans } from "@/styles/fonts";
import { WhatsAppButton } from "@/components/layout/WhatsAppButton";
import { FirstTouchCapture } from "@/components/FirstTouchCapture";
import {
  GtmNoscript,
  GtmScript,
  MarketingScripts,
} from "@/components/analytics/MarketingScripts";
import "./globals.css";

const HOMEPAGE_DESCRIPTION =
  "Atelier Shreenu, formerly The Vrindavan Project, designs luxury second homes and farmhouses in Delhi NCR and the hills, and high end interiors in Gurugram.";

const HOMEPAGE_TITLE =
  "Atelier Shreenu by The Vrindavan Project | Interior Design and Architecture";

export const metadata: Metadata = {
  metadataBase: new URL("https://ateliershreenu.com"),
  title: {
    default: HOMEPAGE_TITLE,
    template: "%s | Atelier Shreenu",
  },
  description: HOMEPAGE_DESCRIPTION,
  alternates: {
    canonical: "/",
    types: {
      "application/atom+xml": [
        { url: "/feed.xml", title: "The Atelier Shreenu Blog" },
      ],
    },
  },
  authors: [{ name: "Atelier Shreenu" }],
  openGraph: {
    type: "website",
    locale: "en_IN",
    url: "https://ateliershreenu.com",
    siteName: "Atelier Shreenu",
    title: HOMEPAGE_TITLE,
    description: HOMEPAGE_DESCRIPTION,
    images: [
      {
        url: "/og-image.jpg",
        width: 1200,
        height: 630,
        alt: "Atelier Shreenu, architecture and interior design studio, Gurugram.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: HOMEPAGE_TITLE,
    description: HOMEPAGE_DESCRIPTION,
    images: ["/og-image.jpg"],
  },
  robots: "index, follow, max-image-preview:large, max-snippet:-1",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    shortcut: "/favicon.ico",
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
  manifest: "/site.webmanifest",
  verification: {
    other: {
      "msvalidate.01": "F926DEBEE0CF557BE49CACD930DC68B6",
      "facebook-domain-verification": "tpe69zs8y6gt84dhtu9guuduez4g06",
    },
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${serif.variable} ${sans.variable}`}>
      <head>
        <GtmScript />
      </head>
      <body className={`${serif.variable} ${sans.variable} font-sans antialiased`}>
        <GtmNoscript />
        <FirstTouchCapture />
        {children}
        <WhatsAppButton />
        <MarketingScripts />
      </body>
    </html>
  );
}