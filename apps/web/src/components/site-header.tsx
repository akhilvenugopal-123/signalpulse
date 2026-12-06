"use client";

/**
 * The bar at the top of every app page: the logo, the three places to go, and the source code.
 * SiteHeader highlights the current page; reading the URL is request-time data, so the layout
 * wraps it in <Suspense> with SiteHeaderBar (no highlight) as the fallback.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Github } from "./icons";
import { REPO_URL } from "./links";
import { Logo } from "./logo";

const NAV = [
  { href: "/campaign", label: "Campaign" },
  { href: "/sandbox", label: "Sandbox" },
  { href: "/outbox", label: "Outbox" },
] as const;

export function SiteHeaderBar({ pathname }: { pathname?: string }) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-background/75 backdrop-blur-xl">
      <div className="mx-auto flex h-14 w-full max-w-7xl items-center gap-4 px-4 sm:px-6">
        <Link href="/" aria-label="SignalPulse home" className="rounded-lg">
          <Logo />
        </Link>
        <nav aria-label="Main" className="ml-auto flex items-center gap-1 text-sm">
          {NAV.map(({ href, label }) => {
            const active = pathname === href || Boolean(pathname?.startsWith(`${href}/`));
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`rounded-lg px-2.5 py-1.5 transition sm:px-3 ${
                  active
                    ? "bg-foreground/[0.06] font-medium text-foreground"
                    : "text-foreground/65 hover:bg-foreground/[0.04] hover:text-foreground"
                }`}
              >
                {label}
              </Link>
            );
          })}
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            aria-label="Source code on GitHub"
            className="ml-1 rounded-lg p-2 text-foreground/65 transition hover:bg-foreground/[0.04] hover:text-foreground"
          >
            <Github size={18} />
          </a>
        </nav>
      </div>
    </header>
  );
}

export function SiteHeader() {
  return <SiteHeaderBar pathname={usePathname()} />;
}
