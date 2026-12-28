"use client";
import { useCallback, useEffect, useState } from "react";

/**
 * Deep-linkable list filter backed by a URL query param (default `filter`).
 * Dashboard cards link to e.g. /items?filter=low — refresh and the browser
 * back button keep the filtered view. Reading happens in an effect (not
 * during render) so server/client markup never mismatches.
 */
export function useFilterParam(param = "filter"): [string, (v: string) => void] {
  const [value, setValue] = useState("");
  useEffect(() => {
    const read = () => setValue(new URLSearchParams(window.location.search).get(param) ?? "");
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, [param]);
  const set = useCallback((v: string) => {
    setValue(v);
    const url = new URL(window.location.href);
    if (v) url.searchParams.set(param, v); else url.searchParams.delete(param);
    window.history.replaceState(null, "", url.toString());
  }, [param]);
  return [value, set];
}

/** Read a one-shot query param (e.g. ?serial=, ?job=) after mount. */
export function useQueryParam(param: string): string {
  const [value, setValue] = useState("");
  useEffect(() => {
    setValue(new URLSearchParams(window.location.search).get(param) ?? "");
  }, [param]);
  return value;
}

export const scrollToId = (id: string) => {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
};
