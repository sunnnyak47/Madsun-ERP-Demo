import type { DB, VoucherLine } from "./types.ts";
import { todayISO } from "./types.ts";
import { accByCode, autoPostSweep, ensureChart, r2 } from "./accounting.ts";
import { pushJournalDraft, secondValue } from "./forging.ts";
import { dataOf, goodOf, isRunning, jobCards, reworkOpen, secondsOf } from "./job-card.ts";

/**
 * Job card ka paisa: steel store se nikla to "Work in Progress" (1202) mein
 * jaata hai, aur job khatam hote hi wahan se poora nikal jaata hai.
 *
 * Entry card ke stages se banti hai, server par, har save ke baad. Isliye
 * Store Keeper (jise rate nahi dikhta) ke save par bhi asli rate lagta hai,
 * aur dobara chalane par doosri entry nahi banti.
 */
const STEPS = ["JobSteel", "JobCut", "JobTrim", "JobCancel", "JobRework", "ScrapTransfer"];

/** Factory ki stock entries: inhe Manager ek saath approve kar sakta hai. */
export const FACTORY_SOURCES = new Set([...STEPS, "ForgingBatch", "Packing", "DispatchCOGS"]);

const batchOf = (db: DB, card: string) => (db.forgingBatches ?? []).find((b) => b.jobCard === card);

/** Is job ka kitna paisa abhi WIP mein hai (draft samet). */
export function jobWip(db: DB, card: string): number {
  const wip = accByCode(db, "1202")?.id, batch = batchOf(db, card)?.number;
  return r2((db.vouchers ?? []).filter((v) => v.status !== "Reversed" &&
    (v.sourceId === card ? STEPS.includes(v.source ?? "") : !!batch && v.source === "ForgingBatch" && v.sourceId === batch))
    .flatMap((v) => v.lines).filter((l) => l.accountId === wip).reduce((s, l) => s + l.debit - l.credit, 0));
}
export function wipSummary(db: DB) {
  const running = jobCards(db).filter((j) => dataOf(j).mat && (isRunning(j) || reworkOpen(dataOf(j)) > 0));
  return { jobs: running.length, value: r2(running.reduce((s, j) => s + jobWip(db, j.number), 0)) };
}

export function runJobAccounts(db: DB, date = todayISO()): string[] {
  const made: string[] = [];
  if (!jobCards(db).length) return made;
  ensureChart(db);
  const rate = (id: string) => db.items.find((i) => i.id === id)?.rate ?? 0;
  for (const op of jobCards(db)) {
    const d = dataOf(op), no = op.number, batch = batchOf(db, no);
    if (!d.mat) continue;
    const has = (source: string, id = no) => (db.vouchers ?? []).some((v) => v.source === source && v.sourceId === id);
    // WIP se pehle ke khatam job: unka steel seedha 1201 se nikal chuka hai.
    if (!has("JobSteel") && (d.closed === "Cancelled" || has("ScrapTransfer") || (batch && has("ForgingBatch", batch.number)))) continue;

    /** [account, rakam] debit; credit hamesha WIP. */
    const out = (source: string, text: string, debits: [string, number, string][], id = no) => {
      const lines: VoucherLine[] = debits.filter(([, amount]) => r2(amount) > 0).map(([code, amount, note]) => ({ accountId: accByCode(db, code)!.id, debit: r2(amount), credit: 0, note }));
      lines.push({ accountId: accByCode(db, "1202")!.id, debit: 0, credit: r2(lines.reduce((s, l) => s + l.debit, 0)), note: "Work in progress" });
      const v = pushJournalDraft(db, date, `${no} ${text}`, lines, source, id);
      if (v) made.push(v.number);
      return v;
    };
    if (!has("JobSteel")) {
      const value = r2(d.mat.kg * rate(d.rawItemId));
      const v = pushJournalDraft(db, date, `${no} ${d.mat.kg} kg steel given, heat ${d.mat.heat}`, [
        { accountId: accByCode(db, "1202")!.id, debit: value, credit: 0, note: "Work in progress" },
        { accountId: accByCode(db, "1201")!.id, debit: 0, credit: value, note: "Raw material reduced" },
      ], "JobSteel", no);
      if (!v) continue; // steel ka rate abhi nahi hai; rate aate hi agle save par banegi
      made.push(v.number);
    }
    const steel = (db.vouchers ?? []).find((v) => v.source === "JobSteel" && v.sourceId === no)!;
    const perKg = steel.lines.reduce((s, l) => s + l.debit, 0) / d.mat.kg;
    const left = () => Math.max(0, jobWip(db, no));
    const scrapValue = (kg: number) => kg * rate(d.scrapItemId);

    if (d.cut && !has("JobCut")) {
      const back = Math.min(left(), r2(d.cut.back * perKg));
      out("JobCut", "cutting: end pieces and returned bar", [
        ["1201", back, "Good bar back in store"], ["1204", Math.min(r2(left() - back), scrapValue(d.cut.scrap)), "End pieces to scrap"]]);
    }
    if (d.trim && !has("JobTrim"))
      out("JobTrim", "trimming scrap", [["1204", Math.min(left(), scrapValue(d.trim.scrap)), "Flash and rejected pieces to scrap"]]);
    if (batch && !has("ForgingBatch", batch.number)) {
      const all = left(), burnt = Math.min(all, r2(batch.burningLossKg * perKg));
      const rejects = Math.min(r2(all - burnt), scrapValue((d.qc?.rej ?? 0) * d.pieceKg));
      // Rework wale piece ki lagat WIP mein hi rehti hai jab tak wo wapas na aayein.
      const made = batch.outputs.reduce((s, o) => s + o.qty, 0), net = r2(all - burnt - r2(rejects)), rew = d.qc?.rew ?? 0;
      const v = out("ForgingBatch", `quality passed: ${made} pieces to finished stock (${batch.number})`, [
        ["1203", r2(net - r2(net * rew / (made + rew))), "Finished goods"], ["1204", rejects, "Pieces rejected in quality to scrap"], ["5007", burnt, "Burning and saw loss"]], batch.number);
      if (v) batch.journalVoucherId = v.id;
    }
    if (d.rw && batch && has("ForgingBatch", batch.number) && !has("JobRework")) {
      const all = left(), unit = all / d.qc!.rew!;
      const into = [[d.gradeId, d.rw.good] as [string, number], ...secondsOf(d.rw)].filter(([, q]) => q > 0)
        .map(([g, q]) => ({ g, q, each: r2(g === d.gradeId ? unit : secondValue(db, op.itemId!, g, unit)) }));
      const goods = Math.min(all, r2(into.reduce((s, x) => s + x.q * x.each, 0)));
      const scrap = Math.min(r2(all - goods), scrapValue(d.rw.rej * d.pieceKg), r2(unit * d.rw.rej));
      for (const x of into) for (const e of db.gradeStock ?? []) if (e.docNumber === no && e.gradeId === x.g && !e.valueRate) e.valueRate = x.each;
      out("JobRework", "back from rework", [
        ["1203", goods, "Finished goods"], ["1204", scrap, "Scrap stock"], ["5009", r2(all - goods - r2(scrap)), "Rejection loss"]]);
    }
    if (d.closed === "Rejected" && !has("ScrapTransfer")) {
      const all = left(), scrap = Math.min(all, r2(scrapValue(goodOf(d, op.qty) * d.pieceKg)));
      out("ScrapTransfer", `failed quality and was scrapped: ${d.closeWhy ?? ""}`, [
        ["1204", scrap, "Scrap stock"], ["5009", r2(all - scrap), "Rejection loss"]]);
    }
    if (d.closed === "Cancelled" && !has("JobCancel"))
      out("JobCancel", "cancelled, steel back in store", [["1201", left(), "Raw material back"]]);
  }
  if (made.length) autoPostSweep(db);
  return made;
}
