import type { Metadata } from "next";
import { after } from "next/server";
import { hasStudioWork, runStudioQueue } from "@/lib/studio-worker";
import { cookies } from "next/headers";
import "./globals.css";
import "./themes.css";
import { ThemeProvider } from "@/components/theme-provider";
import { APP_THEME_COOKIE, appThemeStyle, normalizeAppTheme } from "@/lib/app-themes";
import { LanguageProvider } from "@/components/language-provider";
import { SiteHeader } from "@/components/site-header";
import { NavigationHistory } from "@/components/navigation-history";
import { normalizeUiLocale, UI_LOCALE_COOKIE } from "@/lib/ui-locale";
import { accountStatus } from "@/lib/account-server";
import { AccountBoundary } from "@/components/account-boundary";
import { GuestHeader } from "@/components/guest-header";

export async function generateMetadata(): Promise<Metadata> {
  const cookieStore = await cookies();
  const locale = normalizeUiLocale(cookieStore.get(UI_LOCALE_COOKIE)?.value);
  return {
    title: "Card Vault",
    icons: { icon: "/favicon.ico" },
    description: locale === "en"
      ? "A local desktop app for cataloging, managing, showcasing, and sharing sports cards."
      : "个人球星卡的本地录入、管理、展示与分享。"
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const locale = normalizeUiLocale(cookieStore.get(UI_LOCALE_COOKIE)?.value);
  const theme = normalizeAppTheme(cookieStore.get(APP_THEME_COOKIE)?.value);
  const account = await accountStatus();
  if (account.authenticated && hasStudioWork()) after(runStudioQueue);
  return (
    <html lang={locale} data-app-theme={theme} style={appThemeStyle(theme)} data-ui-locale={locale} data-ui-ready={locale === "en" ? "false" : "true"}>
      <body>
        <NavigationHistory />
        <LanguageProvider initialLocale={locale}>
          <ThemeProvider initialTheme={theme}>
            <div className="site-bg" />
            {account.authenticated ? <AccountBoundary>
              <SiteHeader />
              <main className="container">{children}</main>
            </AccountBoundary> : account.guest ? <AccountBoundary guest>
              <GuestHeader />
              <main className="container">{children}</main>
            </AccountBoundary> : <main className="container">{children}</main>}
          </ThemeProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
