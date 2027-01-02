import type { Role } from "../types";
/** [English, हिन्दी, ਪੰਜਾਬੀ]. {Save} = screen ka naam: chuni hui bhasha mein wahi dikhta hai jo button par likha hai. */
export type T = [string, string, string];
/**
 * Kadam (find ke naam hamesha English mein):
 *   "btn:Save", "tab:Customers"  = dabao        "field:Quantity=5" = bharo ("+7d" = 7 din baad, "#2" = list ka doosra)
 *   ["h:Low stock", T]           = bas dekho    ["btn:Save", T, "click"] = apne shabdon mein batao, phir dabao    "=100" = phir yeh bharo
 * find: nav:/items | tab: | btn: | field: | h:Heading (poora hissa) | css:selector
 */
export type Step = string | [find: string, say: T, act?: "click" | `=${string}`];
export interface Lesson { id: string; title: T; what: T; gain: T; eg: T; steps: Step[]; roles?: Role[] }
export interface Module { id: string; group: GroupId; icon: string; href: string; title: string; intro: T; flow: T[]; lessons: Lesson[]; roles?: Role[] }
export type GroupId = "overview" | "store" | "purchase" | "make" | "sell" | "accounts" | "manager";

export interface Act { find: string; say: T; act?: "click" | "fill"; value?: string }
const name = (find: string) => find.slice(find.indexOf(":") + 1);
export function toAct(step: Step): Act {
  if (typeof step !== "string") return step[2]?.startsWith("=") ? { find: step[0], say: step[1], act: "fill", value: step[2].slice(1) } : { find: step[0], say: step[1], act: step[2] as "click" | undefined };
  const n = name(step);
  if (step.startsWith("field:")) {
    const i = step.indexOf("="), find = step.slice(0, i), f = name(find);
    return { find, act: "fill", value: step.slice(i + 1), say: [`Fill {${f}}.`, `{${f}} भरें।`, `{${f}} ਭਰੋ।`] };
  }
  if (step.startsWith("tab:")) return { find: step, act: "click", say: [`Open {${n}}.`, `{${n}} खोलें।`, `{${n}} ਖੋਲ੍ਹੋ।`] };
  return { find: step, act: "click", say: [`Press {${n}}.`, `{${n}} दबाएँ।`, `{${n}} ਦਬਾਓ।`] };
}
export const lessonActs = (m: Module, l: Lesson): Act[] => [
  { find: `nav:${m.href}`, act: "click", say: [`In the menu, press {${m.title}}.`, `मेनू में {${m.title}} दबाएँ।`, `ਮੇਨੂ ਵਿੱਚ {${m.title}} ਦਬਾਓ।`] },
  ...l.steps.map(toAct)];
