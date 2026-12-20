import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MeshPay | Offline payment network",
  description: "Monitor and operate the UPI offline mesh payment demo.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
