"use client";
import { Fragment } from "react";
import { translateText, type Lang } from "@/lib/i18n-core";
import type { T } from "@/lib/training/types";

export const pick = (t: T, lang: Lang) => t[lang === "hi" ? 1 : lang === "pa" ? 2 : 0];
/** {Save} ko us bhasha ke asli button ke naam mein dikhata hai. */
export function Say({ t, lang }: { t: T; lang: Lang }) {
  return <>{pick(t, lang).split(/\{([^}]+)\}/).map((x, i) => i % 2 ? <b key={i} className="train-name">{translateText(x, lang)}</b> : <Fragment key={i}>{x}</Fragment>)}</>;
}
