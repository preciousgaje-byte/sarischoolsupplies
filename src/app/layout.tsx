import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sari School Supplies",
  description: "Thoughtful paper, notebooks, writing tools, and desk essentials.",
  icons: {
    icon: "/favicon.svg",
  },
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
