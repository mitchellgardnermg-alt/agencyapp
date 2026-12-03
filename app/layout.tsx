import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ShiftPilot — Hospitality Staffing",
  description: "A multi-portal staffing operations platform for temporary hospitality agencies.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
