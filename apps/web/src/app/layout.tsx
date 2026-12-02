/**
 * Renders the shell around every Next.js page: the landing page (/) and the sandbox directory
 * (/sandbox). It sets the <html> and <body> tags, fonts, global styles and the browser tab title.
 * The fake company sites, news and job pages don't use it; they are plain HTML from render.ts.
 */
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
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
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
