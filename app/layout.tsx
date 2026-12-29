import "./globals.css";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { StoreProvider } from "@/lib/store";
import { COMPANY } from "@/lib/types";
import { dbConfigured, getCurrentUser, userCount } from "@/lib/auth";
import Sidebar from "@/components/Sidebar";
import LanguageProvider, { LanguageSwitcher } from "@/components/LanguageProvider";

export const metadata = {
  title: `${COMPANY.name} — Demo`,
  description: "Madsun Factory ERP demo — store, purchase, QC and job-work control with dummy data",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  manifest: "/manifest.webmanifest",
  themeColor: "#0b3a63",
  appleWebApp: { capable: true, title: "Madsun ERP", statusBarStyle: "default" as const },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b3a63",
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

  const [count, user] = await Promise.all([
    userCount().catch(() => 0),
    getCurrentUser().catch(() => null),
  ]);

  // First run: no staff accounts yet — only the setup page is open.
  if (count === 0 && pathname !== "/setup") redirect("/setup");
  if (count > 0 && pathname === "/setup") redirect(user ? "/" : "/login");
  if (count > 0 && !user && !isAuthPage) redirect("/login");
  if (user && isAuthPage) redirect("/");

  const showChrome = !!user && !isAuthPage;

  return (
    <html lang="en">
      <body>
        <LanguageProvider>
        <StoreProvider user={user}>
          {showChrome ? (
            <div className="app-shell">
              <Sidebar />
              <div className="main-wrap">
                {stagingBanner}
                <main className="container">{children}</main>
                <footer className="footer no-print">{COMPANY.name} · Demo data · Madsun Media, Ludhiana</footer>
              </div>
            </div>
          ) : (
            <>
              {stagingBanner}
              <div className="auth-lang no-print"><LanguageSwitcher /></div>
              <main className="container">{children}</main>
              <footer className="footer no-print">{COMPANY.name} · Demo data · Madsun Media, Ludhiana</footer>
            </>
          )}
        </StoreProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
