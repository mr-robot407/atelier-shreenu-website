import type { Metadata } from "next";

// The booking thanks page is a per-booking landing page and must never be
// indexed — both because its content depends on a signed token / order id
// unique to the client who just booked, and because an uncritical "Your X
// is confirmed" headline shouldn't live in Google's index. Mirrors the
// noindex on /thank-you/.
export const metadata: Metadata = {
  title: "Booking confirmed",
  robots: "noindex",
  alternates: { canonical: null },
};

export default function BookThanksLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
