"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { COMPANY, ROLE_LABEL } from "@/lib/types";
import { NICHE_IDS, NICHE_LABEL, defaultNiche, type NicheId } from "@/lib/niche-presets";
import AlertBell from "@/components/AlertBell";

/**
 * Left sidebar navigation (Sunny, 27 Dec 2026): dashboard + workflow
 * sections grouped on the left, collapse/expand on desktop (icons only,
 * preference remembered), hamburger drawer on mobile. User, role,
 * change-password and logout live at the sidebar bottom. Flows and
 * steps are unchanged — only navigation/layout.
 */
const GROUPS: { title: string; links: [string, string, string][] }[] = [
  {
    title: "Overview",
    links: [
      ["/", "Dashboard", "🏠"],
      ["/control", "Owner Control", "🎯"],
      ["/alerts", "Alerts", "🔔"],
      ["/reports", "Reports", "📊"],
    ],
  },
  {
    title: "Store",
    links: [
      ["/items", "Items & Stock", "📦"],
      ["/issue", "Issue / Return / Scrap", "↗️"],
      ["/stock-count", "Stock Count", "🧮"],
      ["/masters", "Suppliers & Customers", "👥"],
    ],
  },
  {
    title: "Purchase",
    links: [["/purchase", "Purchase PR → PO → GRN", "🛒"]],
  },
  {
    title: "Production & Dispatch",
    links: [
      ["/production", "Production (BOM)", "🏭"],
      ["/forging", "Forging — Batch & Grade", "🔥"],
      ["/finished", "Finished Goods", "✅"],
      ["/sales", "Sales Orders", "📋"],
      ["/dispatch", "Dispatch", "🚚"],
      ["/challans", "Challans & Job Work", "📋"],
    ],
  },
  {
    title: "Help",
    links: [["/help", "Help & Training", "❓"]],
  },
];

const MANAGER_LINKS: [string, string, string][] = [
  ["/users", "Staff Users", "👤"],
  ["/import", "Import Master Data", "📥"],
  ["/admin", "Backup & Audit", "🛡️"],
  ["/firms", "Company Settings (3 Firms)", "🏢"],
];

export default function Sidebar() {
  const pathname = usePathname() || "/";
  const { user, resetDemo, mode } = useStore();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [niche, setNiche] = useState<NicheId>(() => defaultNiche());

  useEffect(() => {
    try { setCollapsed(localStorage.getItem("madsun-sidebar-collapsed") === "1"); } catch { /* private mode */ }
  }, []);
  useEffect(() => { setDrawerOpen(false); document.querySelector(".sidebar-link-active")?.scrollIntoView({ block: "nearest" }); }, [pathname]);
  useEffect(() => {
    document.body.classList.toggle("sidebar-collapsed", collapsed);
    try { localStorage.setItem("madsun-sidebar-collapsed", collapsed ? "1" : "0"); } catch { /* ignore */ }
  }, [collapsed]);
  useEffect(() => {
    document.body.style.overflow = drawerOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [drawerOpen]);

  if (!user) return null;

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    router.push("/login");
    router.refresh();
  };

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");

  // Customer master is Manager-only: other roles see "Suppliers & Jobs".
  const baseGroups = GROUPS.map((g) => ({
    ...g,
    // Sales order customer+rate data hai — sirf Manager ko dikhega.
    links: g.links.filter(([href]) => href !== "/sales" || user.role === "manager")
      .map(([href, label, icon]) =>
      href === "/masters" && user.role !== "manager"
        ? [href, "Suppliers & Jobs", icon] as [string, string, string]
        : [href, label, icon] as [string, string, string]),
  }));
  const accountsGroup = { title: "Accounts", links: [["/accounts", "Accounts — Hisaab", "🧾"]] as [string, string, string][] };
  const groups = user.role === "manager"
    ? [...baseGroups.slice(0, 4), accountsGroup, { title: "Manager", links: MANAGER_LINKS }, baseGroups[4]]
    : user.role === "purchase"
      ? [...baseGroups.slice(0, 4), accountsGroup, baseGroups[4]]
      : baseGroups;

  return (
    <>
      {/* Mobile top bar: hamburger + brand + alerts */}
      <header className="mobile-topbar no-print">
        <button
          type="button"
          className="hamburger"
          data-sidebar-toggle
          aria-label="Open menu"
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen(true)}
        >
          ☰
        </button>
        <div className="mobile-brand">
          <div className="brand-mark brand-mark-sm">M</div>
          <div>
            <div className="brand-name">{COMPANY.name}</div>
            <div className="brand-sub">Factory ERP — DEMO</div>
          </div>
        </div>
        <AlertBell compact />
      </header>

      {drawerOpen && (
        <div className="drawer-overlay no-print" aria-hidden="true" onClick={() => setDrawerOpen(false)} />
      )}

      <aside
        className={`sidebar no-print${collapsed ? " sidebar-is-collapsed" : ""}${drawerOpen ? " sidebar-open" : ""}`}
        aria-label="Main navigation"
      >
        <div className="sidebar-brand">
          <div className="brand-mark">M</div>
          <div className="sidebar-brand-text">
            <div className="brand-name">{COMPANY.name}</div>
            <div className="brand-sub">{COMPANY.tagline}</div>
          </div>
          <button
            type="button"
            className="sidebar-close"
            aria-label="Close menu"
            onClick={() => setDrawerOpen(false)}
          >
            ✕
          </button>
        </div>

        <nav className="sidebar-nav">
          {groups.map((g) => (
            <div className="sidebar-group" key={g.title}>
              <div className="sidebar-group-title">{g.title}</div>
              {g.links.map(([href, label, icon]) => (
                <Link
                  key={href}
                  href={href}
                  prefetch={true}
                  className={`sidebar-link${isActive(href) ? " sidebar-link-active" : ""}`}
                  title={label}
                  aria-current={isActive(href) ? "page" : undefined}
                >
                  <span className="sidebar-icon" aria-hidden="true">{icon}</span>
                  <span className="sidebar-label">{label}</span>
                </Link>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-user">
            <div className="sidebar-user-text">
              <strong>{user.displayName}</strong>
              <span>{ROLE_LABEL[user.role]} · @{user.username}</span>
            </div>
            <span
              className={mode === "database" ? "db-badge db-live" : "db-badge db-demo"}
              title={mode === "database" ? "Data is saved in the live PostgreSQL database" : "Loading…"}
            >
              {mode === "database" ? "● Live" : "○ Loading"}
            </span>
          </div>
          <div className="sidebar-actions">
            <Link href="/change-password" className="sidebar-action" title="Change password">
              <span aria-hidden="true">🔑</span><span className="sidebar-label">Change password</span>
            </Link>
            {user.role === "manager" && (
              <>
                <label className="sidebar-action" title="Demo niche chuno, phir Reset demo dabao">
                  <span aria-hidden="true">🏭</span>
                  <select
                    aria-label="Demo niche"
                    value={niche}
                    onChange={(e) => setNiche(e.target.value as NicheId)}
                    style={{ background: "transparent", border: "none", color: "inherit", font: "inherit", maxWidth: 130 }}
                  >
                    {NICHE_IDS.map((n) => (
                      <option key={n} value={n}>{NICHE_LABEL[n]}</option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="sidebar-action"
                  title="Reset demo data"
                  onClick={() => { if (confirm(`Demo data ${NICHE_LABEL[niche]} niche par reset ho jayega. Chalega?`)) resetDemo(niche); }}
                >
                  <span aria-hidden="true">↺</span><span className="sidebar-label">Reset demo</span>
                </button>
              </>
            )}
            <button type="button" className="sidebar-action" title="Logout" onClick={logout}>
              <span aria-hidden="true">⏻</span><span className="sidebar-label">Logout</span>
            </button>
          </div>
          <button
            type="button"
            className="sidebar-toggle"
            data-sidebar-toggle
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((c) => !c)}
          >
            <span aria-hidden="true">{collapsed ? "»" : "«"}</span>
            <span className="sidebar-label">{collapsed ? "Expand" : "Collapse menu"}</span>
          </button>
        </div>
      </aside>
    </>
  );
}
