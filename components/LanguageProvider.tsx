"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { LANGS, translateText, type Lang } from "@/lib/i18n-core";
import { isPractice, type PracticeFrame } from "@/lib/practice";

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({
  lang: "en",
  setLang: () => undefined,
});

export const useLang = () => useContext(Ctx);

const ATTRS = ["placeholder", "title", "aria-label"] as const;

/**
 * Applies Hindi/Punjabi UI phrases to rendered text. Original English
 * text is remembered per node so switching back to English is exact.
 * Business data is untouched — only phrases in the dictionary change.
 */
export default function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("madsun-lang");
      if (saved === "hi" || saved === "pa" || saved === "en") setLangState(saved);
    } catch { /* private mode */ }
    // Doosre tab ya Help ke practice frame mein bhi bhasha turant badle.
    const other = (e: StorageEvent) => { if (e.key === "madsun-lang" && (e.newValue === "hi" || e.newValue === "pa" || e.newValue === "en")) setLangState(e.newValue); };
    window.addEventListener("storage", other);
    return () => window.removeEventListener("storage", other);
  }, []);

  const setLang = (l: Lang) => {
    setLangState(l);
    try { localStorage.setItem("madsun-lang", l); } catch { /* ignore */ }
  };

  useEffect(() => {
    document.documentElement.lang = lang === "hi" ? "hi" : lang === "pa" ? "pa" : "en";
    const originals = new WeakMap<Node, string>();
    const attrOriginals = new WeakMap<Element, Map<string, string>>();
    // Help ka guide button ko uske English naam se dhoondhta hai, screen kisi bhi bhasha mein ho.
    if (isPractice()) (window as PracticeFrame).madsunEnglish = (n) => originals.get(n);

    const applyText = (node: Node) => {
      if (node.nodeType !== Node.TEXT_NODE) return;
      const parent = (node as Text).parentElement;
      if (!parent || parent.closest("script,style,textarea,input,select,[data-no-translate]")) return;
      if (!originals.has(node)) originals.set(node, node.textContent || "");
      const original = originals.get(node) || "";
      const next = translateText(original, lang);
      if (node.textContent !== next) node.textContent = next;
    };
    const applyAttrs = (el: Element) => {
      if (el.closest("[data-no-translate]")) return;
      for (const attr of ATTRS) {
        const val = el.getAttribute(attr);
        if (!val) continue;
        let map = attrOriginals.get(el);
        if (!map) { map = new Map(); attrOriginals.set(el, map); }
        if (!map.has(attr)) map.set(attr, val);
        const next = translateText(map.get(attr) || val, lang);
        if (val !== next) el.setAttribute(attr, next);
      }
    };
    const walk = (root: Node) => {
      if (root.nodeType === Node.TEXT_NODE) { applyText(root); return; }
      if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      let n: Node | null;
      while ((n = walker.nextNode())) {
        if (n.nodeType === Node.TEXT_NODE) applyText(n);
        else applyAttrs(n as Element);
      }
    };

    walk(document.body);
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === "characterData") {
          // React updated the text: treat the new value as the original
          // unless it is our own translation of the stored original.
          const node = m.target;
          const stored = originals.get(node);
          const current = node.textContent || "";
          if (stored !== undefined && current !== translateText(stored, lang)) {
            originals.set(node, current);
          }
          applyText(node);
        }
        m.addedNodes.forEach((n) => walk(n));
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [lang]);

  return <Ctx.Provider value={{ lang, setLang }}>{children}</Ctx.Provider>;
}

export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { lang, setLang } = useLang();
  return (
    <label className={`lang-switcher${compact ? " lang-switcher-compact" : ""}`} data-no-translate>
      <span className="lang-switcher-label">Language</span>
      <select
        aria-label="Language"
        value={lang}
        onChange={(e) => setLang(e.target.value as Lang)}
      >
        {LANGS.map((l) => (
          <option key={l.id} value={l.id}>{l.label}</option>
        ))}
      </select>
    </label>
  );
}
