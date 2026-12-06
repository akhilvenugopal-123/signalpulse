/**
 * Shared building blocks for the app's own pages: button styles, the page header (eyebrow,
 * title, description) and a section heading. The sandbox's fictional sites don't use these;
 * they're plain HTML from the sandbox package.
 */
import type { ComponentType, ReactNode, SVGProps } from "react";

const BUTTON =
  "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition disabled:pointer-events-none disabled:opacity-40";

/** The main action: the signal gradient. */
export const buttonPrimary = `${BUTTON} bg-signal text-white shadow-md shadow-accent/25 hover:shadow-lg hover:shadow-accent/30 hover:brightness-110`;

/** A second action: a bordered surface. */
export const buttonSecondary = `${BUTTON} border border-line bg-surface hover:border-foreground/20 hover:bg-foreground/[0.03]`;

/** A quiet action: text only. */
export const buttonGhost = `${BUTTON} text-foreground/70 hover:bg-foreground/5 hover:text-foreground`;

export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex w-fit items-center gap-2 rounded-full border border-line bg-surface/70 px-3 py-1 text-xs font-medium text-foreground/70 backdrop-blur">
      <span className="relative flex size-2">
        <span className="animate-signal bg-signal absolute inline-flex size-full rounded-full" />
        <span className="bg-signal relative inline-flex size-2 rounded-full" />
      </span>
      {children}
    </span>
  );
}

/** The top of an inner page: an eyebrow, the title, a line or two of description, extras. */
export function PageHeader({
  eyebrow,
  title,
  children,
}: {
  eyebrow: ReactNode;
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="relative flex flex-col gap-4">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{title}</h1>
      {children}
    </header>
  );
}

/** A section heading with an optional icon and a line of explanation. */
export function SectionHeading({
  id,
  icon: Icon,
  title,
  children,
}: {
  id: string;
  icon?: ComponentType<SVGProps<SVGSVGElement> & { size?: number }>;
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <h2 id={id} className="flex items-center gap-2 text-lg font-semibold tracking-tight">
        {Icon && (
          <span className="flex size-7 items-center justify-center rounded-lg bg-accent/10 text-accent">
            <Icon size={15} />
          </span>
        )}
        {title}
      </h2>
      {children && <p className="max-w-3xl text-sm leading-6 text-foreground/65">{children}</p>}
    </div>
  );
}
