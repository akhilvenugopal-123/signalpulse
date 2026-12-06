/** The bottom of every app page: what it's built with, and where to look further. */
import { PROVIDER_IDS } from "@signalpulse/llm";
import Link from "next/link";

import { DEMO_VIDEO_URL, REPO_URL } from "./links";
import { LogoMark } from "./logo";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-line">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-8 text-sm text-foreground/60 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-center gap-3">
          <LogoMark size={22} />
          <span>
            LangGraph · MCP · A2A · AG-UI · {PROVIDER_IDS.join(" · ")}. Every company and contact is
            fictional.
          </span>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2">
          <Link href="/sandbox" className="hover:text-foreground">
            Sandbox
          </Link>
          <a
            href={DEMO_VIDEO_URL}
            target="_blank"
            rel="noreferrer"
            className="hover:text-foreground"
          >
            Demo video
          </a>
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="hover:text-foreground">
            GitHub
          </a>
        </nav>
      </div>
    </footer>
  );
}
