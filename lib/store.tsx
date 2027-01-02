"use client";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { isPractice, type PracticeFrame } from "./practice"; // sabse pehle: practice mein fetch yahin band hota hai
import { usePathname, useRouter } from "next/navigation";
import type { AuthUser, DB, Item, Role } from "./types";
import { todayISO } from "./types";
import { seedDB } from "./seed";
import type { NicheId } from "./niche-presets";
import { applyPatch, diffState } from "./patch";
import { emptyDB, normalizeDB } from "./phase2";

/**
 * Data layer.
 * - Live mode: when the server has a PostgreSQL database connected
 *   (DATABASE_URL / POSTGRES_URL), state loads from /api/state and every
 *   change is saved back with a version check; the server re-validates
 *   all business rules (no negative stock, manager-only PR approval...).
 * - Login is required: the user (and role) come from the server session
 *   passed in by app/layout.tsx. There is no role switcher and no demo
 *   bypass — without a database the layout shows a setup message.
 * Stock is derived from ledger entries only — never stored on the item.
 */

export const stockOf = (db: DB, itemId: string) =>
  db.ledger.filter((e) => e.itemId === itemId).reduce((s, e) => s + e.qtyIn - e.qtyOut, 0);

export const poPendingQty = (po: DB["pos"][number]) =>
  po.lines.reduce((s, l) => s + Math.max(0, l.qty - l.receivedQty), 0);

export type StoreMode = "loading" | "database" | "demo";

interface Ctx {
  db: DB; user: AuthUser | null; role: Role; ready: boolean; mode: StoreMode;
  /** True while any save / backend request is in flight (buttons disabled). */
  saving: boolean;
  act: (fn: (db: DB) => string | void, label?: string) => string | null; // returns error message or null
  /** Asli factory chal rahi hai: demo ki patti aur reset band. */
  live: boolean;
  /** Desktop app: internet wale button (WhatsApp, email) nahi dikhte. */
  offline: boolean;
  /** null = ho gaya, warna error. */
  resetDemo: (niche: NicheId, confirm: string) => Promise<string | null>;
}
const StoreCtx = createContext<Ctx | null>(null);
export const useStore = () => {
  const c = useContext(StoreCtx);
  if (!c) throw new Error("useStore outside provider");
  return c;
};

export function StoreProvider({ children, user, live = false, offline = false }: { children: React.ReactNode; user: AuthUser | null; live?: boolean; offline?: boolean }) {
  const [db, setDb] = useState<DB>(emptyDB); // server ka data aane tak khaali
  const role: Role = user?.role ?? "store_keeper";
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<StoreMode>("loading");
  const versionRef = useRef<number>(0);
  const savingRef = useRef(false);

  /* ---- Loading indicator (Sunny, 27 Dec 2026) ----
     Module switch / button click / backend save thoda time leta hai, to
     "Please wait…" progress dikhao aur double-click roko. Progress staged
     hai (90% par rukta hai) aur 100% sirf server jawab ke baad hota hai —
     jhootha complete kabhi nahi. Reading/scrolling block nahi hota. */
  const pathname = usePathname();
  const [busyCount, setBusyCount] = useState(0);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [busyLabel, setBusyLabel] = useState("Please wait…");
  const [navigating, setNavigating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [showProgress, setShowProgress] = useState(false);
  const busyLabelRef = useRef("Please wait…");
  const busyButtonRef = useRef<HTMLButtonElement | null>(null);
  const busy = busyCount > 0 || navigating || !ready;

  const beginBusy = useCallback((label?: string) => {
    if (label) { busyLabelRef.current = label; setBusyLabel(label); }
    const active = typeof document !== "undefined" ? document.activeElement : null;
    if (active instanceof HTMLButtonElement) busyButtonRef.current = active;
    setBusyCount((c) => c + 1);
  }, []);
  const endBusy = useCallback(() => setBusyCount((c) => Math.max(0, c - 1)), []);

  // Har backend write (POST/PUT/PATCH/DELETE /api/…) par loading dikhao —
  // act() ke alawa import/photo/admin/alerts wale button bhi cover hote hain.
  useEffect(() => {
    const original = window.fetch.bind(window);
    let patched = true;
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
      const isWrite = method !== "GET" && method !== "HEAD" && url.includes("/api/");
      if (isWrite && patched) beginBusy(busyLabelRef.current);
      try {
        return await original(input, init);
      } finally {
        if (isWrite && patched) endBusy();
      }
    };
    return () => { patched = false; window.fetch = original; };
  }, [beginBusy, endBusy]);

  // Module switch: internal link click par turant progress, page badalte hi band.
  useEffect(() => { setNavigating(false); }, [pathname]);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href") || "";
      if (!href.startsWith("/") || href.startsWith("//")) return;
      const target = href.split(/[?#]/)[0];
      if (target === pathname) return;
      busyLabelRef.current = "Please wait… opening page";
      setBusyLabel(busyLabelRef.current);
      setNavigating(true);
      // Safety: navigation kisi wajah se na ho to indicator atka na rahe.
      window.setTimeout(() => setNavigating(false), 15000);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [pathname]);

  // Staged progress: 90% tak badhta hai, jawab aane par 100% phir gayab.
  useEffect(() => {
    if (busy) {
      setShowProgress(true);
      setProgress((p) => (p >= 100 ? 8 : Math.max(p, 8)));
      const timer = window.setInterval(() => {
        setProgress((p) => Math.min(90, p + Math.max(1, Math.round((90 - p) * 0.14))));
      }, 140);
      return () => window.clearInterval(timer);
    }
    if (showProgress) {
      setProgress(100);
      const timer = window.setTimeout(() => { setShowProgress(false); setProgress(0); }, 320);
      return () => window.clearTimeout(timer);
    }
  }, [busy, showProgress]);

  // Busy ke dauraan saare button band (double-click / double-submit rok),
  // click wala button spinner ke saath alag dikhta hai.
  useEffect(() => {
    document.body.classList.toggle("is-busy", busyCount > 0);
    const btn = busyButtonRef.current;
    if (busyCount > 0 && btn) btn.classList.add("btn-busy");
    if (busyCount === 0 && btn) { btn.classList.remove("btn-busy"); busyButtonRef.current = null; }
  }, [busyCount]);

  /* No silent-dead buttons (Sunny, 27 Dec 2026): validation errors were
     rendered at the very top of long pages — clicking "Record Gate Entry"
     far below showed nothing at all. Any alert that appears right after a
     click is scrolled into view so every click visibly responds. */
  useEffect(() => {
    let lastClick = 0;
    const onClick = () => { lastClick = Date.now(); };
    document.addEventListener("click", onClick, true);
    const observer = new MutationObserver((mutations) => {
      if (Date.now() - lastClick > 2500) return;
      for (const m of mutations) {
        for (const node of Array.from(m.addedNodes)) {
          if (!(node instanceof HTMLElement)) continue;
          const alertEl = node.classList?.contains("alert") ? node : node.querySelector?.(".alert-error, .alert-ok");
          if (alertEl) {
            window.setTimeout(() => alertEl.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
            return;
          }
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => { document.removeEventListener("click", onClick, true); observer.disconnect(); };
  }, []);

  /** Server ka data. DB = naya data, "same" = kuch nahi badla, null = nahi mila. */
  const fetchLatest = useCallback(async (probe = false): Promise<DB | "same" | null> => {
    try {
      // Refresh probe: send known version — server replies "unchanged"
      // with one tiny query instead of the whole state (speed fix).
      const url = probe && versionRef.current > 0
        ? `/api/state?version=${versionRef.current}` : "/api/state";
      const res = await fetch(url, { cache: "no-store" });
      if (res.status === 401) { window.location.href = "/login"; return null; }
      const data = await res.json();
      if (data.unchanged) return "same";
      // Beech mein save shuru ho gaya ho to purana jawab uske upar mat rakho.
      if (probe && savingRef.current) return "same";
      if (data.mode === "database" && data.db) {
        versionRef.current = data.version;
        return normalizeDB(data.db);
      }
    } catch { /* caller decides */ }
    return null;
  }, []);
  const loadFromServer = useCallback(async (probe = false): Promise<boolean> => {
    const fresh = await fetchLatest(probe);
    if (fresh && fresh !== "same") { setDb(fresh); setMode("database"); }
    return fresh !== null;
  }, [fetchLatest]);

  const afterSaveRef = useRef<((db: DB) => void) | null>(null); // sirf practice mein
  const router = useRouter();
  useEffect(() => {
    (async () => {
      if (!user) { setReady(true); return; }
      if (isPractice()) {
        const rules = await import("./practice-rules");
        afterSaveRef.current = rules.afterSave;
        document.body.classList.add("practice");
        setDb(rules.practiceDB()); setMode("demo"); setReady(true);
        Object.assign(window as PracticeFrame, { madsunGo: (href: string) => router.push(href), madsunReady: true });
        return;
      }
      const live = await loadFromServer();
      if (!live) { setDb(seedDB()); setMode("demo"); }
      setReady(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadFromServer, user?.id]);

  /* Cross-role live updates (27 Dec 2026): Manager PR approve kare to
     Purchase/Store Keeper ko bina re-login dikhna chahiye. Page badalne,
     window focus aur tab wapas dikhne par latest state le aao (save chal
     raha ho to nahi, warna apna hi kaam overwrite hoga). */
  const lastRefreshRef = useRef(0);
  const refreshLatest = useCallback(() => {
    if (!user || mode !== "database" || savingRef.current) return;
    // Throttle: focus+navigation bursts collapse into one cheap probe.
    const now = Date.now();
    if (now - lastRefreshRef.current < 3000) return;
    lastRefreshRef.current = now;
    void loadFromServer(true);
  }, [user, mode, loadFromServer]);
  const firstPathRef = useRef(true);
  useEffect(() => {
    if (firstPathRef.current) { firstPathRef.current = false; return; }
    refreshLatest();
  }, [pathname, refreshLatest]);
  useEffect(() => {
    const onFocus = () => refreshLatest();
    const onVisible = () => { if (document.visibilityState === "visible") refreshLatest(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshLatest]);

  /** Sirf badlaav bhejo. Beech mein kisi aur ne save kiya ho to taaza data par
   *  wahi entry dobara chalao: stock kam ho gaya ho to niyam khud rok dega. */
  const saveToServer = useCallback(async (start: DB, made: DB, redo: (db: DB) => string | void) => {
    let base = start, next = made;
    const giveUp = async (message: string) => {
      setSaveError(message);
      // Jo save nahi hua wo screen par saved jaisa nahi dikhna chahiye.
      if (!(await loadFromServer())) setDb(base);
    };
    try {
      for (let attempt = 1; ; attempt++) {
        const res = await fetch("/api/state", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ patch: diffState(base, next), version: versionRef.current }),
        });
        if (res.status === 401) { window.location.href = "/login"; return; }
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.patch) {
          setSaveError(null);
          versionRef.current = data.version;
          // Server may have added auto-PRs / drafts — wahi sach hai.
          setDb(normalizeDB(applyPatch(next, data.patch)));
          return;
        }
        if (res.status !== 409 || attempt >= 6)
          return await giveUp((data.error || "Save failed.") + " The latest data has been reloaded — please make the entry again.");
        await new Promise((r) => window.setTimeout(r, 80 * attempt + Math.random() * 200));
        const fresh = await fetchLatest();
        if (!fresh || fresh === "same") throw new Error("offline");
        base = fresh; next = JSON.parse(JSON.stringify(fresh));
        let problem: string | void;
        try { problem = redo(next); } catch (e) { problem = e instanceof Error ? e.message : "Something went wrong"; }
        if (problem) return await giveUp(`Another user saved changes first, so this entry was not saved. ${problem}`);
        setDb(next);
      }
    } catch {
      await giveUp("Could not reach the server. Check your connection, then look if the entry is there before making it again.");
    }
  }, [fetchLatest, loadFromServer]);

  const persist = useCallback((base: DB, next: DB, redo: (db: DB) => string | void) => {
    afterSaveRef.current?.(next);
    setDb(next);
    if (mode === "database") {
      savingRef.current = true;
      // Busy (Please wait + disabled buttons) poori save tak rahe — sirf
      // fetch headers tak nahi, warna agla click "saving previous" par atakta tha.
      beginBusy(busyLabelRef.current);
      void saveToServer(base, next, redo).finally(() => { savingRef.current = false; endBusy(); });
    }
  }, [mode, saveToServer]);

  const resetDemo: Ctx["resetDemo"] = async (niche, confirm) => {
    if (savingRef.current) return "Saving the previous entry… please wait a second and try again.";
    const res = await fetch("/api/state", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reset: true, niche, confirm }),
    }).catch(() => null);
    if (!res?.ok) return (await res?.json().catch(() => null))?.error || "Demo reset failed. Nothing was changed.";
    await loadFromServer();
    return null;
  };

  const act: Ctx["act"] = (fn, label) => {
    // Data aane se pehle ki entry server tak nahi jaati, isliye use saved mat dikhao.
    if (mode === "loading") return "Your data is still opening… please wait a second and try again.";
    if (savingRef.current) return "Saving the previous entry… please wait a second and try again.";
    busyLabelRef.current = label || "Please wait… saving";
    setBusyLabel(busyLabelRef.current);
    const draft: DB = JSON.parse(JSON.stringify(db));
    try {
      const err = fn(draft);
      if (typeof err === "string" && err) return err;
    } catch (e) { return e instanceof Error ? e.message : "Something went wrong"; }
    persist(db, draft, fn);
    return null;
  };

  const value = useMemo<Ctx>(() => ({
    db, user, role, ready, mode, saving: busyCount > 0, act,
    live, offline, resetDemo,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [db, user, role, ready, mode, busyCount, live, offline]);

  return (
    <StoreCtx.Provider value={value}>
      {saveError && (
        <div className="alert alert-error no-print" role="alert" style={{ position: "sticky", top: 8, zIndex: 60, margin: "8px 16px" }}>
          Save failed: {saveError}{" "}
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSaveError(null)}>Close</button>
        </div>
      )}
      {children}
      {showProgress && (
        <div className="loading-wrap no-print" role="status" aria-live="polite" aria-label={busyLabel}>
          <div className="loading-bar" aria-hidden="true">
            <div className="loading-bar-fill" style={{ width: `${progress}%` }} />
          </div>
          <div className="loading-pill">
            <span className="loading-spinner" aria-hidden="true" />
            <span>{busyLabel}</span>
            <strong>{progress}%</strong>
          </div>
        </div>
      )}
    </StoreCtx.Provider>
  );
}

/* ---------- shared business actions (rules live here, UI only calls them) ---------- */
export const nextNumber = (db: DB, prefix: string) => {
  db.counters[prefix] = (db.counters[prefix] || 0) + 1;
  return `${prefix}-${String(db.counters[prefix]).padStart(3, "0")}`;
};
export const uid = () => Math.random().toString(36).slice(2, 10);

export function addLedger(db: DB, itemId: string, docNumber: string, type: string, qtyIn: number, qtyOut: number, note: string) {
  db.ledger.push({ id: uid(), date: todayISO(), itemId, docNumber, type, qtyIn, qtyOut, note });
}

/** Issue / scrap with the no-negative-stock rule enforced in one place. */
export function issueStock(db: DB, item: Item, qty: number): string | null {
  const available = stockOf(db, item.id);
  if (qty <= 0) return "Quantity must be more than zero.";
  if (qty > available)
    return `Not enough stock. ${item.name} available is ${available} ${item.unit}, you are issuing ${qty} ${item.unit}. Issue blocked — stock cannot go negative.`;
  return null;
}
