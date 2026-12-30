"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import NavIcon from "@/components/NavIcon";

/** Alerts bell: unread in-app alert count for the logged-in role. */
export default function AlertBell({ compact = false }: { compact?: boolean }) {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch("/api/alerts/notifications")
        .then((r) => r.json())
        .then((d) => { if (alive) setUnread(d.unread ?? 0); })
        .catch(() => undefined);
    load();
    const t = setInterval(load, 60000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  return (
    <Link
      href="/alerts"
      className={compact ? "bell-compact" : "btn btn-ghost btn-sm"}
      title="Alerts / notifications"
      aria-label={`Alerts${unread > 0 ? `, ${unread} unread` : ""}`}
    >
      {compact ? <NavIcon name="bell" /> : "Alerts"}{unread > 0 ? <span className="bell-count">{unread}</span> : null}
    </Link>
  );
}
