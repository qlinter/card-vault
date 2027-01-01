"use client";

import { VaultMark, WorkspaceIcon } from "./workspace-icon";
import { UiText } from "@/components/ui-text";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LanguageSwitch } from "@/components/language-switch";
import { useLanguage } from "./language-provider";
import { NavigationStatus } from "./navigation-status";

export function SiteHeader() {
  const pathname = usePathname();
  const { locale } = useLanguage();
  const inSection = (path: string) => pathname === path || pathname.startsWith(path + "/");
  const showcaseActive = inSection("/showcase") || inSection("/shares");
  const homeHref = showcaseActive ? "/showcase" : "/";
  const links = [
    { href: "/", icon: "collection", label: "收藏", active: pathname === "/" || inSection("/cards") || inSection("/collection") },
    { href: "/showcase", icon: "showcase", label: "展示", active: showcaseActive },
    { href: "/portfolio", icon: "statistics", label: "统计", active: inSection("/portfolio") }
  ] as const;

  return (
    <header className="topbar">
      <div className="container topbar-inner">
        <Link href={homeHref} className="brand">
          <VaultMark />Card Vault
          <NavigationStatus />
        </Link>
        <nav className="nav-links" aria-label={locale === "en" ? "Main navigation" : "主导航"}>
          {links.map(({ href, icon, label, active }) => (
            <Link key={href} href={href} className={active ? "active" : undefined} aria-current={active ? "page" : undefined}>
              <WorkspaceIcon name={icon} /><UiText text={label} /><NavigationStatus />
            </Link>
          ))}
        </nav>
        <div className="header-utilities">
          <Link href="/settings" className="header-settings header-tool" aria-current={inSection("/settings") ? "page" : undefined} title={locale === "en" ? "Settings" : "设置"}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 3-1 3-3 1-2 3 2 2-1 3 2 3 3-1 2 3h3l1-3 3-1 2-3-2-2 1-3-2-3-3 1-2-3Z" /><circle cx="11.5" cy="11.5" r="3.5" /></svg>
            <span className="sr-only"><UiText text="设置" /></span><NavigationStatus />
          </Link>
          <LanguageSwitch />
        </div>
      </div>
    </header>
  );
}
