import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { DM_Sans, Fraunces } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import OnboardingWrapper from "@/components/OnboardingWrapper";
import PendingGroceryChanges from "@/components/PendingGroceryChanges";
import ResumeRefresh from "@/components/ResumeRefresh";
import "./globals.css";

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
});

const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  themeColor: "#B8462B",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "Platemate — Weekly Meal Planning",
  description:
    "Plan dinners, track nutrition, and generate grocery lists. Health-aware meal planning for couples.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Platemate",
  },
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/apple-touch-icon.png",
  },
  openGraph: {
    title: "Platemate — Weekly Meal Planning",
    description:
      "Plan dinners, track nutrition, and generate grocery lists. Health-aware meal planning for couples.",
    type: "website",
    siteName: "Platemate",
  },
  twitter: {
    card: "summary",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Render every page per request: its scripts carry a one-time code (src/lib/csp.ts)
  await connection();

  return (
    <html lang="en">
      <body
        className={`${dmSans.variable} ${fraunces.variable} font-sans antialiased`}
      >
        <div className="page-root">{children}</div>
        <OnboardingWrapper />
        <ResumeRefresh />
        <PendingGroceryChanges />
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
