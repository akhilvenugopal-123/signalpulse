/**
 * Renders the shell around every Next.js page (/, /campaign, /sandbox, /outbox): the <html> and
 * <body> tags, fonts, global styles, the site header and footer, and the soft glow behind the
 * top of each page. The fake company sites, news and job pages don't use it; they are plain HTML
 * from render.ts.
 */
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader, SiteHeaderBar } from "@/components/site-header";

import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "SignalPulse",
  description:
    "Account research and outreach copilot: sourced buying signals, grounded drafts, human approval.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="relative flex min-h-full flex-col">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[560px] bg-[radial-gradient(60%_60%_at_50%_0%,var(--glow),transparent_70%)]"
        />
        {/* The current page is highlighted once the URL is known (request-time data). */}
        <Suspense fallback={<SiteHeaderBar />}>
          <SiteHeader />
        </Suspense>
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
