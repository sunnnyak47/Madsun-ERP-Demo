import type { Role } from "../types";
import type { GroupId, Lesson, Module, T } from "./types";
import { OVERVIEW } from "./overview";
import { STORE } from "./store";
import { MAKE } from "./make";
import { SELL } from "./sell";
import { MONEY } from "./money";

export const MODULES: Module[] = [...OVERVIEW, ...STORE, ...MAKE, ...SELL, ...MONEY];
export const GROUPS: [GroupId, T][] = [
  ["overview", ["See everything", "सब कुछ देखना", "ਸਭ ਕੁਝ ਦੇਖਣਾ"]],
  ["store", ["Store", "स्टोर", "ਸਟੋਰ"]],
  ["purchase", ["Purchase", "खरीद", "ਖਰੀਦ"]],
  ["make", ["Make pieces", "पीस बनाना", "ਪੀਸ ਬਣਾਉਣਾ"]],
  ["sell", ["Sell and send", "बेचना और भेजना", "ਵੇਚਣਾ ਅਤੇ ਭੇਜਣਾ"]],
  ["accounts", ["Accounts and profit", "हिसाब और मुनाफा", "ਹਿਸਾਬ ਅਤੇ ਮੁਨਾਫ਼ਾ"]],
  ["manager", ["Manager's settings", "मैनेजर की सेटिंग", "ਮੈਨੇਜਰ ਦੀ ਸੈਟਿੰਗ"]],
];
const can = (roles: Role[] | undefined, role: Role) => !roles || roles.includes(role);
/** Jo screen us role ko milti hi nahi, uska guide bhi nahi. */
export const modulesFor = (role: Role): (Module & { lessons: Lesson[] })[] => MODULES.filter((m) => can(m.roles, role))
  .map((m) => ({ ...m, lessons: m.lessons.filter((l) => can(l.roles, role)) })).filter((m) => m.lessons.length);
/** Is screen ka module: /items/xyz bhi Items hai. */
export const moduleAt = (path: string) => MODULES.find((m) => m.href === path) ?? MODULES.find((m) => m.href !== "/" && path.startsWith(m.href + "/"));
