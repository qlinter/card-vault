import type { ReactNode } from "react";
import Link from "next/link";
import { UiText } from "./ui-text";

type HeadingProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  count?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
};

export function PageHeading({ title, count, subtitle, meta, actions, className }: HeadingProps) {
  return <header className={["title-row", "page-heading", className].filter(Boolean).join(" ")}>
    <div className="page-heading-main">
      <h1 className="h1">
        {typeof title === "string" ? <UiText text={title} /> : title}
        {count != null && <span className="page-count" aria-live="polite" aria-atomic="true">{count}</span>}
      </h1>
      {meta}
      {subtitle && <p className="page-subtitle">{subtitle}</p>}
    </div>
    {actions && <div className="title-actions">{actions}</div>}
  </header>;
}

export function BackIcon() {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 4 3 10l6 6M4 10h13" />
    </svg>;
}

export function PageBack({ href, label }: { href: string; label: string }) {
  return <Link className="page-back" href={href}><BackIcon /><UiText text={label} /></Link>;
}
