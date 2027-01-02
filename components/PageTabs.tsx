"use client";
import { type ReactNode } from "react";
import { useFilterParam } from "@/lib/use-filter";

export interface PageTab { key: string; label: string; view: ReactNode; show?: boolean }
/** Ek page, kai hisse, par ek baar mein ek hi khula. Link se bhi khulta hai: ?tab=key. Pehla tab = page ka asli kaam. */
export default function PageTabs({ title, tabs }: { title: string; tabs: PageTab[] }) {
  const [param, setTab] = useFilterParam("tab");
  const list = tabs.filter((t) => t.show !== false), now = list.find((t) => t.key === param) ?? list[0];
  return (
    <>
      <h1>{title}</h1>
      <div className="tabs" role="group" aria-label="View">{list.map((t) => (
        <button key={t.key} type="button" className={`tab ${t === now ? "tab-active" : ""}`} aria-pressed={t === now}
          onClick={() => setTab(t === list[0] ? "" : t.key)}>{t.label}</button>))}</div>
      {now.view}
    </>
  );
}
