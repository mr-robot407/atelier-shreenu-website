import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Unsubscribe",
  robots: "noindex",
  alternates: { canonical: null },
};

export default function UnsubscribeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
