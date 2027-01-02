import "./globals.css";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { StoreProvider } from "@/lib/store";
import { COMPANY } from "@/lib/types";
import { dbConfigured, getCurrentUser, userCount } from "@/lib/auth";
import { factoryLive } from "@/lib/server-state";
import Sidebar from "@/components/Sidebar";
import LanguageProvider, { LanguageSwitcher } from "@/components/LanguageProvider";

export async function generateMetadata() {
  const live = await factoryLive().catch(() => false);
  return {
  title: live ? COMPANY.name : `${COMPANY.name} — Demo`,
  description: live ? "Store, purchase, QC and job-work control" : "Madsun Factory ERP demo — store, purchase, QC and job-work control with dummy data",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Madsun ERP", statusBarStyle: "default" as const },
  };
}

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0a2e4f",
};

export const dynamic = "force-dynamic";

const AUTH_PAGES = ["/login", "/setup"];

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const pathname = (await headers()).get("x-pathname") || "/";
  const isAuthPage = AUTH_PAGES.includes(pathname);
    const stagingBanner = (
    <div className="staging-banner no-print" role="alert">
      DEMO — Sample data for Madsun Factory ERP. This is not a live factory
      system, and no email is sent from here.
    </div>
  );

  // Login requires the database. Without it, never run unauthenticated.
  if (!dbConfigured()) {
    return (
      <html lang="en">
        <head>
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
          <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Noto+Sans+Devanagari:wght@400;500;600;700&family=Noto+Sans+Gurmukhi:wght@400;500;600;700&display=swap" rel="stylesheet" />
        </head>
        <body>
          {stagingBanner}
          <main className="container">
            <div className="auth-wrap">
              <div className="card auth-card">
                <div className="brand-mark auth-mark">M</div>
                <h1>{COMPANY.name}</h1>
                <p className="sub">Factory ERP — Demo</p>
                <div className="alert alert-info">
                  Demo database is not connected yet. Set DATABASE_URL to the
                  demo PostgreSQL database (see README) and reload this page.
                </div>
              </div>
            </div>
          </main>
        </body>
      </html>
    );
  }

  const [count, user, live] = await Promise.all([
    userCount().catch(() => 0),
    getCurrentUser().catch(() => null),
    factoryLive().catch(() => false),
  ]);

  // First run: no staff accounts yet — only the setup page is open.
  if (count === 0 && pathname !== "/setup") redirect("/setup");
  if (count > 0 && pathname === "/setup") redirect(user ? "/" : "/login");
  if (count > 0 && !user && !isAuthPage) redirect("/login");
  if (user && isAuthPage) redirect("/");

  const showChrome = !!user && !isAuthPage;

  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Noto+Sans+Devanagari:wght@400;500;600;700&family=Noto+Sans+Gurmukhi:wght@400;500;600;700&display=swap" rel="stylesheet" />
      </head>
      <body>
        <LanguageProvider>
        <StoreProvider user={user} live={live}>
          {showChrome ? (
            <div className="app-shell">
              <Sidebar />
              <div className="main-wrap">
                {!live && stagingBanner}
                <main className="container">{children}</main>
                <footer className="footer no-print">{COMPANY.name}{live ? "" : " · Demo data"} · Madsun Media, Ludhiana</footer>
              </div>
            </div>
          ) : (
            <>
              {!live && stagingBanner}
              <div className="auth-lang no-print"><LanguageSwitcher /></div>
              <main className="container">{children}</main>
              <footer className="footer no-print">{COMPANY.name}{live ? "" : " · Demo data"} · Madsun Media, Ludhiana</footer>
            </>
          )}
        </StoreProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
