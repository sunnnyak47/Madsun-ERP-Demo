/**
 * Save par poora data nahi, sirf badlaav jata hai (aur wapas aata hai).
 * id wali list mein record ke hisaab se farq, baaki sab cheez poori.
 */
type Rec = { id: string };
type ListPatch = { del?: string[]; set?: Rec[]; add?: [number, Rec][] };
export type Patch = Record<string, { v: unknown } | { l: ListPatch }>;
type Obj = Record<string, unknown>;

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
function isList(x: unknown): x is Rec[] {
  if (!Array.isArray(x)) return false;
  const ids = new Set<string>();
  for (const r of x) {
    if (!r || typeof r !== "object" || typeof r.id !== "string" || ids.has(r.id)) return false;
    ids.add(r.id);
  }
  return true;
}

function listDiff(a: Rec[], b: Rec[]): ListPatch | null {
  const old = new Map(a.map((r) => [r.id, r])), now = new Set(b.map((r) => r.id));
  const del = a.filter((r) => !now.has(r.id)).map((r) => r.id);
  const set: Rec[] = [], add: [number, Rec][] = [], kept: string[] = [];
  b.forEach((r, i) => {
    const o = old.get(r.id);
    if (!o) { add.push([i, r]); return; }
    kept.push(r.id);
    if (!same(o, r)) set.push(r);
  });
  // Purane record ka kram badla ho to poori list bhejo.
  const before = a.filter((r) => now.has(r.id));
  if (before.some((r, i) => r.id !== kept[i])) return null;
  return { ...(del.length && { del }), ...(set.length && { set }), ...(add.length && { add }) };
}

export function diffState(base: object, next: object): Patch {
  const a = base as Obj, b = next as Obj, out: Patch = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (same(a[k], b[k])) continue;
    const l = isList(a[k]) && isList(b[k]) ? listDiff(a[k], b[k]) : null;
    out[k] = l ? { l } : { v: b[k] };
  }
  return out;
}

/** base ko nahi chhedta: naya object deta hai. Galat patch par error. */
export function applyPatch<T extends object>(base: T, patch: Patch): T {
  const out = { ...base } as Obj;
  for (const [k, p] of Object.entries(patch)) {
    if (k === "__proto__" || !p || typeof p !== "object") throw new Error("Invalid change.");
    if (!("l" in p)) { out[k] = p.v; continue; }
    if (!isList(out[k])) throw new Error("Invalid change.");
    const del = new Set(p.l.del), set = new Map((p.l.set ?? []).map((r) => [r.id, r]));
    const kept = (out[k] as Rec[]).filter((r) => !del.has(r.id)).map((r) => set.get(r.id) ?? r);
    const add = new Map(p.l.add ?? []), list: Rec[] = [];
    for (let i = 0, j = 0; i < kept.length + add.size; i++) {
      const fresh = add.get(i) ?? kept[j++];
      if (!fresh) throw new Error("Invalid change.");
      list.push(fresh);
    }
    out[k] = list;
  }
  return out as T;
}
