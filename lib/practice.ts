/**
 * Practice factory: Help ke andar asli software ek chhote frame mein, namoone ki factory par.
 * Data sirf us frame ki memory mein rehta hai. Koi bhi API call asli server tak nahi jaati,
 * isliye seekhte waqt asli factory ka data na badalta hai, na dikhta hai.
 */
export const PRACTICE = "madsun-practice";
export const isPractice = () => typeof window !== "undefined" && window.parent !== window && window.name === PRACTICE;
export interface PracticeFrame extends Window { madsunGo?: (href: string) => void; madsunEnglish?: (node: Node) => string | undefined; madsunReady?: boolean }

const MSG = "This is only practice, so nothing was sent or changed.";
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
/** Jo screens store ke bahar se data leti hain, unka namoona. */
function sample(path: string): unknown {
  if (path.startsWith("/api/alerts/notifications")) return { unread: 3, notifications: [
    { id: "p1", type: "low_stock", title: "Low stock: C45 round bar 50 mm", body: "Stock is below the reorder level. Order before production stops.", link: "/items?filter=low", createdAt: ago(1), read: false },
    { id: "p2", type: "pr_approval", title: "PR approval pending", body: "A purchase request is waiting for the Manager.", link: "/purchase?filter=pending-pr", createdAt: ago(3), read: false },
    { id: "p3", type: "challan", title: "Returnable challan overdue", body: "Material is still with the job worker after the return date.", link: "/challans?filter=returnable-pending", createdAt: ago(8), read: false },
    { id: "p4", type: "accounts_followup", title: "Supplier bill not received", body: "Material came in, but the bill has not come.", link: "/reports", createdAt: ago(30), read: true }] };
  if (path.startsWith("/api/alerts/settings")) return { email: { configured: false, provider: "", from: "" }, settings: {
    enabled: { low_stock: true, pr_approval: true, po_overdue: true, challan: true, accounts_followup: true, daily_digest: true, rate_hike: true, dead_stock: true },
    recipients: { manager: ["owner@example.com"], purchase: [], store_keeper: [] } } };
  if (path.startsWith("/api/alerts/log")) return { log: [] };
  if (path.startsWith("/api/users")) return { managerDeviceLock: false, devices: [
    { id: "d1", userId: "u2", username: "ramesh", displayName: "Ramesh (example)", label: "Store PC", status: "pending", createdAt: ago(2), lastSeenAt: ago(2) }],
    users: [["u1", "owner", "Owner (example)", "manager"], ["u2", "ramesh", "Ramesh (example)", "store_keeper"], ["u3", "suresh", "Suresh (example)", "purchase"]]
      .map(([id, username, displayName, role]) => ({ id, username, displayName, role, active: true, mustChangePassword: false, createdAt: ago(900) })) };
  if (path.startsWith("/api/photos")) return { photos: [], counts: {} };
  if (path.startsWith("/api/po/")) return { log: [] };
  if (path.startsWith("/api/audit")) return { entries: [
    { id: 1, at: ago(1), actor: "ramesh", action: "save", entity: "state", entityId: "", summary: "1 material issue added" },
    { id: 2, at: ago(4), actor: "owner", action: "save", entity: "state", entityId: "", summary: "1 PR approved" }] };
  return { ok: false, error: MSG };
}

/** Kisi bhi component ke fetch se pehle. Yeh file import hote hi lag jaata hai. */
if (isPractice()) {
  const real = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
    if (!url.pathname.startsWith("/api/")) return real(input, init); // page ka apna code
    const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    const body = method === "GET" ? sample(url.pathname) : { ok: false, error: MSG };
    return new Response(JSON.stringify(body), { status: method === "GET" ? 200 : 400, headers: { "content-type": "application/json" } });
  };
  window.open = () => null;
  // Chalte hue demo mein sawaal ka dabba screen ko rok deta hai: yahan nakli data hai, isliye seedha haan.
  window.confirm = () => true; window.prompt = (_, d) => d ?? null; window.alert = () => undefined;
  // Browser ka scrollIntoView frame ke bahar ka Help page bhi hila deta hai; yeh sirf andar ghumata hai.
  Element.prototype.scrollIntoView = function (this: Element) {
    for (let p = this.parentElement; p; p = p.parentElement) {
      const root = p === document.documentElement || p === document.body;
      if (p === document.body || (!root && (p.scrollHeight <= p.clientHeight || !/auto|scroll/.test(getComputedStyle(p).overflowY)))) continue;
      const box = this.getBoundingClientRect(), view = root ? { top: 0, height: window.innerHeight } : p.getBoundingClientRect();
      const tall = box.height > view.height * 0.75;
      const by = tall ? box.top - view.top - view.height * 0.12 : box.top + box.height / 2 - view.top - view.height / 2;
      if (root) window.scrollBy(0, by); else p.scrollTop += by;
    }
  };
  // Bahar ke link (WhatsApp, email), file download aur naye tab band; andar ke link isi frame mein.
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a) return;
    const to = new URL(a.href, location.href);
    if (to.origin !== location.origin || to.pathname.startsWith("/api/")) { e.preventDefault(); e.stopPropagation(); }
    else if (a.target === "_blank") { e.preventDefault(); (window as PracticeFrame).madsunGo?.(to.pathname + to.search); }
  }, true);
}
