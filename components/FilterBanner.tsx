"use client";
import Link from "next/link";

/**
 * Shown when a list is opened from a dashboard card: says exactly what is
 * open, how many records, and offers clear-filter + back to dashboard.
 */
export default function FilterBanner({ title, count, onClear }: {
  title: string; count: number; onClear: () => void;
}) {
  return (
    <div className="filter-banner" role="status">
      <span className="filter-banner-text">
        <strong>{title}</strong> — showing {count} {count === 1 ? "record" : "records"} (dashboard se khula hai)
      </span>
      <span className="flex filter-banner-actions">
        <button className="btn btn-ghost btn-sm" onClick={onClear}>Show All (filter hatayein)</button>
        <Link className="btn btn-ghost btn-sm" href="/">← Dashboard</Link>
      </span>
    </div>
  );
}
