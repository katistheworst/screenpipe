import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "LaserAway Call Tracker",
  description: "Track LaserAway sales consultations and sync to Notion",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
