"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { COMPANY, ROLE_LABEL } from "@/lib/types";
import { FORGE_DEMOS } from "@/lib/forging-demos";
import { NICHE_GROUPS, NICHE_IDS, NICHE_LABEL, defaultNiche, type NicheId } from "@/lib/niche-presets";
import AlertBell from "@/components/AlertBell";
import { LanguageSwitcher } from "@/components/LanguageProvider";
import NavIcon from "@/components/NavIcon";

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
      ["/", "Dashboard", "home"],
      ["/control", "Owner Control", "target"],
      ["/alerts", "Alerts", "bell"],
      ["/reports", "Reports", "chart"],
    ],
  },
  {
    title: "Store",
    links: [
      ["/items", "Items & Stock", "box"],
      ["/issue", "Issue / Return / Scrap", "swap"],
      ["/stock-count", "Stock Count", "count"],
      ["/masters", "Suppliers & Customers", "users"],
    ],
  },
  {
    title: "Purchase",
    links: [["/purchase", "Purchase PR → PO → GRN", "cart"]],
  },
  {
    title: "Production & Dispatch",
    links: [
      ["/production", "Production (BOM)", "factory"],
      ["/forging", "Forging — Batch & Grade", "chart"],
      ["/planning", "Planning", "count"],
      ["/job-cards", "Job Cards", "flame"],
      ["/machines", "Dies & Machines", "gear"],
      ["/quality", "Quality", "shield"],
      ["/finished", "Finished Goods", "check"],
      ["/quotations", "Quotations", "doc"],
      ["/sales", "Sales Orders", "list"],
      ["/dispatch", "Dispatch", "truck"],
      ["/challans", "Challans & Job Work", "doc"],
    ],
  },
  {
    title: "Help",
    links: [["/help", "Help & Training", "help"]],
  },
];

const MANAGER_LINKS: [string, string, string][] = [
  ["/users", "Staff Users", "user"],
  ["/import", "Import Master Data", "download"],
  ["/admin", "Backup & Audit", "shield"],
  ["/firms", "Company Settings (3 Firms)", "building"],
];

export default function Sidebar() {
  const pathname = usePathname() || "/";
  const { db, user, resetDemo, mode, live, saving } = useStore();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const reset = async () => {
    const word = prompt(`This REMOVES all current data and puts the "${NICHE_LABEL[niche]}" forging factory demo. A backup is saved first.\nType RESET to continue:`);
    if (word === null) return;
    alert((await resetDemo(niche, word.trim())) ?? "Demo data is ready. The old data is in Backup & Audit.");
  };
  const [picked, setNiche] = useState<NicheId | "">("");
  // Jo factory abhi chal rahi hai wahi chuni hui dikhe, warna Reset galat demo le aata hai.
  const niche: NicheId = picked || NICHE_IDS.find((id) => FORGE_DEMOS[id].firm === db.firms[0]?.name) || defaultNiche();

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
    links: g.links.filter(([href]) => !["/sales", "/quotations"].includes(href) || user.role === "manager")
      .map(([href, label, icon]) =>
      href === "/masters" && user.role !== "manager"
        ? [href, "Suppliers & Jobs", icon] as [string, string, string]
        : [href, label, icon] as [string, string, string]),
  }));
  const accountsGroup = { title: "Accounts", links: [["/accounts", "Accounts", "ledger"]] as [string, string, string][] };
  // Profit mein rate aur customer dono hain: sirf Manager.
  const ownerAccounts = { ...accountsGroup, links: [["/profit", "Profit", "trend"] as [string, string, string], ...accountsGroup.links] };
  const groups = user.role === "manager"
    ? [...baseGroups.slice(0, 4), ownerAccounts, { title: "Manager", links: MANAGER_LINKS }, baseGroups[4]]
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
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
        </button>
        <div className="mobile-brand">
          <div className="brand-mark brand-mark-sm">M</div>
          <div>
            <div className="brand-name">{COMPANY.name}</div>
            <div className="brand-sub">{live ? "Factory ERP" : "Factory ERP — DEMO"}</div>
          </div>
        </div>
        <LanguageSwitcher compact />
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
            <div className="brand-sub">{live ? COMPANY.tagline.replace(" — DEMO", "") : COMPANY.tagline}</div>
          </div>
          <button
            type="button"
            className="sidebar-close"
            aria-label="Close menu"
            onClick={() => setDrawerOpen(false)}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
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
                  <NavIcon name={icon} />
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
              title={mode === "database" ? "Data is saved in the live PostgreSQL database" : mode === "demo" ? "Sample data, nothing is saved" : "Loading…"}
            >
              {mode === "database" ? "Live" : mode === "demo" ? "Demo" : "Loading"}
            </span>
          </div>
          <LanguageSwitcher />
          <div className="sidebar-actions">
            <Link href="/change-password" className="sidebar-action" title="Change password">
              <NavIcon name="key" /><span className="sidebar-label">Change password</span>
            </Link>
            {user.role === "manager" && !live && (
              <>
                <label className="sidebar-action" title="Choose a factory, then reset the demo">
                  <NavIcon name="factory" />
                  <select
                    aria-label="Demo factory"
                    value={niche}
                    onChange={(e) => setNiche(e.target.value as NicheId)}
                    style={{ background: "transparent", border: "none", color: "inherit", font: "inherit", maxWidth: 190, minWidth: 0, textOverflow: "ellipsis" }}
                  >
                    {NICHE_GROUPS.map(([size, ids]) => (
                      <optgroup key={size} label={`${size} factory`}>{ids.map((n) => <option key={n} value={n}>{NICHE_LABEL[n]}</option>)}</optgroup>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="sidebar-action"
                  title="Reset demo data"
                  disabled={saving}
                  onClick={() => void reset()}
                >
                  <NavIcon name="reset" /><span className="sidebar-label">Reset demo</span>
                </button>
              </>
            )}
            <button type="button" className="sidebar-action" title="Logout" onClick={logout}>
              <NavIcon name="power" /><span className="sidebar-label">Logout</span>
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
