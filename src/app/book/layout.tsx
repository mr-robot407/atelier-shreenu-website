import type { Metadata } from "next";
import { SiteJsonLd } from "@/components/seo/OrgJsonLd";

const title = "Book a Discovery Call";
const description =
  "Atelier Shreenu works by appointment. Every project begins with a Discovery Call to see whether the studio and the family are the right fit.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/book/" },
  openGraph: {
    type: "website",
    url: "https://ateliershreenu.com/book/",
    title: `${title} | Atelier Shreenu`,
    description,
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
    title: `${title} | Atelier Shreenu`,
    description,
    images: ["/og-image.jpg"],
  },
};

export default function BookLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <section className="sr-only">
        <h1>Book a Discovery Call with Atelier Shreenu</h1>
        <p>
          Atelier Shreenu works by appointment. Every project begins with a
          Discovery Call, a short conversation in which the studio and the
          family decide together whether to go further. The studio designs
          second homes and farmhouses, and high end interiors in cities. A note
          on where the property is and when you hope to begin helps the first
          call.
        </p>
      </section>
      {children}
      <SiteJsonLd />
    </>
  );
}
