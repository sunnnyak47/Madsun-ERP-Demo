import type { PracticeFrame } from "../practice";
const clean = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** Element ka asli English naam, chahe screen Hindi ya Punjabi mein ho. */
function english(win: PracticeFrame, el: Element): string {
  let out = "";
  const walk = win.document.createTreeWalker(el, 4 /* text */);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) out += win.madsunEnglish?.(n) ?? n.textContent ?? "";
  return clean(out);
}
const seen = (el: Element) => (el as HTMLElement).getClientRects().length > 0;

export function findTarget(win: PracticeFrame, find: string): HTMLElement | null {
  const doc = win.document, i = find.indexOf(":"), kind = find.slice(0, i), name = find.slice(i + 1);
  const all = (css: string) => Array.from(doc.querySelectorAll<HTMLElement>(css)).filter(seen);
  if (kind === "nav") {
    const link = doc.querySelector<HTMLElement>(`.sidebar a[href="${name}"]`), box = link?.getBoundingClientRect();
    // Phone: menu band ho to pehle teen line wala button.
    return link && box && box.right > 0 && box.width > 0 ? link : all(".hamburger")[0] ?? null;
  }
  if (kind === "css") return all(name)[0] ?? null;
  const want = clean(name);
  const pick = (css: string) => { const list = all(css); return list.find((e) => english(win, e) === want) ?? list.find((e) => english(win, e).startsWith(want)) ?? null; };
  if (kind === "tab") return pick("main .tab, main button.btn-sm");
  if (kind === "btn") return pick("main button, main a");
  if (kind === "field") return pick("main label.field > span")?.parentElement ?? null;
  if (kind === "h") { const h = pick("main h1, main h2, main h3, main summary"); return h ? h.closest<HTMLElement>("section.card, .card, details") ?? h : null; }
  return null;
}
export const controlOf = (el: HTMLElement) => el.querySelector<HTMLInputElement | HTMLSelectElement>("input,select,textarea") ?? el;

/** React ke box mein waise hi likho jaise user likhta hai. */
export function typeInto(win: PracticeFrame, el: HTMLElement, value: string) {
  const c = controlOf(el), W = win as unknown as typeof globalThis;
  if (c instanceof W.HTMLSelectElement) {
    const opts = Array.from(c.options).filter((o) => o.value && !o.disabled);
    const o = value.startsWith("#") ? opts[+value.slice(1) - 1]
      : opts.find((x) => clean(x.text).startsWith(clean(value)) || x.value === value) ?? opts.find((x) => clean(x.text).includes(clean(value)));
    if (!o) return false;
    Object.getOwnPropertyDescriptor(W.HTMLSelectElement.prototype, "value")!.set!.call(c, o.value);
    c.dispatchEvent(new W.Event("change", { bubbles: true }));
    return true;
  }
  const P = c instanceof W.HTMLTextAreaElement ? W.HTMLTextAreaElement : W.HTMLInputElement;
  const day = value.match(/^\+(\d+)d$/);
  Object.getOwnPropertyDescriptor(P.prototype, "value")!.set!.call(c, day ? new Date(Date.now() + 330 * 60000 + +day[1] * 86400000).toISOString().slice(0, 10) : value);
  c.dispatchEvent(new W.Event("input", { bubbles: true }));
  return true;
}
