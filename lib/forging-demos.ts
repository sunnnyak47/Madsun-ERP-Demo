/**
 * Forging ki alag-alag factory ke demo: chhoti dukaan se badi factory tak.
 *
 * Yahan sirf factory ki pehchaan hai: kaunsa steel, kaunse piece, kaunsi machine,
 * kaun customer. Roz ka kaam (order, job card, bill, paisa) lib/seed-forging.ts
 * sab ke liye ek hi tareeke se chalata hai, isliye har demo mein stock, khaate aur
 * profit aapas mein milte hain.
 *
 * Saare naam nakli hain. Wazan, rate aur lot size andaaze se hain, kisi asli
 * factory ke nahi. Rate lagat se milakar rakhe hain (TR jaan-boojh kar ghaate mein).
 */
export type DemoId = "farm-parts" | "hand-tools" | "cycle-forging" | "scaffolding" | "nut-bolt" | "forging" | "flanges" | "railway" | "heavy";
export const DEMO_GROUPS: [string, DemoId[]][] = [
  ["Small", ["farm-parts", "hand-tools", "cycle-forging", "scaffolding"]],
  ["Medium", ["forging", "nut-bolt", "flanges"]],
  ["Large", ["railway", "heavy"]],
];
/** Plan ki aath jagah. FY mein reject zyada aur ek lot scrap, TR ghaate mein, CR ka steel mehnga hota hai.
 *  CR, KP aur TR ka maal hamesha bahar heat treatment ko jata hai. */
export type PartKey = "CR" | "GB" | "FY" | "AX" | "FL" | "TR" | "KP" | "SP";
export interface DemoPart {
  code: string; name: string; steel: string; cut: number; piece: number; sale: number; lot: number;
  test: { unit: "HRC" | "BHN"; lo: number; hi: number }; box: "BOX-S" | "CRATE-M"; per: number; tare: number; life: number; die: number; hsn: string; opening: number;
  /** false = bahar heat treatment nahi jata, seedha quality jaanch. */
  ht: boolean;
}
export type Chem = Record<string, string>;
export interface ForgeDemo {
  label: string; firm: string; address: string; gst: number;
  /** [code, naam, rate per kg, HSN, chemistry, alloy wala supplier?] */
  steels: [string, string, number, string, Chem, boolean?][];
  parts: Record<PartKey, DemoPart>;
  /** chhe customer: [naam, pata, state code, pin, udhaar din, der, km] */
  customers: [string, string, string, string, number, number, number][];
  hammer: string; press: string; small: string; crate?: string;
  /** Bahar ka kaam: [party, kaam] FL ke liye, phir SP ke liye. */
  outside: [[string, string], [string, string]];
  /** ek kg par: bijli unit, tel litre, forging ki piece-rate mazdoori. */
  perKg: { power: number; oil: number; wage: number };
  ask: { buyer: string; name: string; drawing: string; steel: string; cut: number; piece: number; die: number; life: number; qty: number };
}

const HRC = { unit: "HRC" as const, lo: 28, hi: 34 }, HARD = { unit: "HRC" as const, lo: 42, hi: 50 }, BHN = { unit: "BHN" as const, lo: 229, hi: 277 }, SOFT = { unit: "BHN" as const, lo: 156, hi: 207 };
const C20: Chem = { C: "0.20", Mn: "0.72", Si: "0.21", S: "0.022", P: "0.020" }, EN8: Chem = { C: "0.41", Mn: "0.76", Si: "0.22", S: "0.021", P: "0.019" }, C45: Chem = { C: "0.45", Mn: "0.71", Si: "0.25", S: "0.018", P: "0.017" },
  EN9: Chem = { C: "0.54", Mn: "0.69", Si: "0.23", S: "0.020", P: "0.019" }, MNCR: Chem = { C: "0.19", Mn: "1.24", Si: "0.26", S: "0.014", P: "0.016", Cr: "1.12" }, CRMO: Chem = { C: "0.42", Mn: "0.74", Si: "0.27", S: "0.012", P: "0.014", Cr: "1.06", Mo: "0.19" },
  CRV: Chem = { C: "0.31", Mn: "0.55", Si: "0.29", S: "0.015", P: "0.016", Cr: "0.58", V: "0.10" }, CR40: Chem = { C: "0.40", Mn: "0.75", Si: "0.25", S: "0.016", P: "0.017", Cr: "0.98" }, SI7: Chem = { C: "0.55", Mn: "0.85", Si: "1.72", S: "0.017", P: "0.018" },
  A105: Chem = { C: "0.21", Mn: "0.94", Si: "0.24", S: "0.014", P: "0.016" }, LF2: Chem = { C: "0.19", Mn: "1.08", Si: "0.25", S: "0.010", P: "0.013" }, F11: Chem = { C: "0.15", Mn: "0.52", Si: "0.66", S: "0.011", P: "0.014", Cr: "1.21", Mo: "0.53" },
  EN24: Chem = { C: "0.40", Mn: "0.61", Si: "0.25", S: "0.010", P: "0.013", Cr: "1.18", Mo: "0.26", Ni: "1.48" }, NIMO: Chem = { C: "0.18", Mn: "0.72", Si: "0.24", S: "0.009", P: "0.012", Cr: "1.64", Mo: "0.29", Ni: "1.53" };
type P = [code: string, name: string, steel: string, cut: number, piece: number, sale: number, lot: number, per: number, test: DemoPart["test"], ht: boolean, die: number];
/** Opening maal lot ka paanchva hissa, die ki umar paanch lot. Bhaari maal crate mein. */
const part = (hsn: string, boxed: PartKey[], tare = 7.5) => (key: PartKey, [code, name, steel, cut, piece, sale, lot, per, test, ht, die]: P): DemoPart => ({
  code, name, steel, cut, piece, sale, lot, per, test, ht, die, hsn, life: Math.max(600, Math.round(lot * 4.6 / 100) * 100), opening: Math.round(lot * 0.2 / 10) * 10,
  ...(boxed.includes(key) ? { box: "BOX-S" as const, tare: 0.6 } : { box: "CRATE-M" as const, tare }),
});
const parts = (hsn: string, boxed: PartKey[], list: Record<PartKey, P>, tare?: number) =>
  Object.fromEntries((Object.keys(list) as PartKey[]).map((k) => [k, part(hsn, boxed, tare)(k, list[k])])) as Record<PartKey, DemoPart>;
const LDH = "Ludhiana, Punjab";

export const FORGE_DEMOS: Record<DemoId, ForgeDemo> = {
  "farm-parts": {
    label: "Farm implement parts", firm: "Demo Agro Forgings", address: "Street 9, Gill Road, Ludhiana 141003 (Demo)", gst: 5,
    steels: [["C45-36", "C45 round bar 36 mm", 61, "7214", C45], ["EN8-28", "EN8 round bar 28 mm", 63, "7214", EN8], ["EN45-F50", "EN45 spring flat 50 x 12 mm", 72, "7228", SI7, true], ["20MNCR5-36", "20MnCr5 round bar 36 mm", 82, "7228", MNCR, true]],
    parts: parts("8432", ["TR", "KP"], {
      CR: ["TLB-25", "Top link ball end 25 mm", "20MNCR5-36", 0.92, 0.7, 130, 480, 40, HRC, true, 34000], GB: ["DCL-32", "Drawbar clevis 32 mm", "EN8-28", 1.45, 1.15, 159, 340, 25, SOFT, false, 38000],
      FY: ["CSC-45", "Cultivator shank clamp 45 mm", "C45-36", 1.1, 0.86, 117, 460, 30, SOFT, false, 32000], AX: ["PSP-12", "Plough share point 12 in", "EN45-F50", 2.3, 1.9, 295, 260, 15, HRC, true, 42000],
      FL: ["DHB-90", "Disc harrow hub 90 mm", "C45-36", 1.7, 1.36, 174, 520, 20, SOFT, false, 40000], TR: ["LYP-11", "Lynch pin 11 mm", "EN8-28", 0.16, 0.12, 14.1, 1600, 100, HRC, true, 18000],
      KP: ["LKP-22", "Linkage pin 22 mm, category 2", "20MNCR5-36", 0.78, 0.65, 110, 560, 25, HRC, true, 24000], SP: ["RVS-150", "Reversible shovel 150 mm", "EN45-F50", 0.95, 0.76, 121, 900, 40, HRC, true, 30000] }),
    customers: [["Demo Cultivator Works", "Moga, Punjab", "03", "142001", 30, 4, 72], ["Demo Agro Implements", "Karnal, Haryana", "06", "132001", 45, 8, 190], ["Demo Kisan Tools", "Gill Road, " + LDH, "03", "141003", 15, 10, 4], ["Demo Rotavator India", "Rudrapur, Uttarakhand", "05", "263153", 45, 3, 420], ["Demo Tractor Spares", "Bathinda, Punjab", "03", "151001", 30, 38, 138], ["Demo Harvest Machines", "Nabha, Punjab", "03", "147201", 30, 5, 66]],
    hammer: "Hammer 0.5 ton", press: "Friction press 150 ton", small: "Hammer 0.25 ton", outside: [["Demo CNC Machining", "Boring and facing"], ["Demo Paint Shop", "Powder coating"]], perKg: { power: 0.38, oil: 0.13, wage: 3.6 },
    ask: { buyer: "Demo Seed Drill Makers", name: "Seed drill tine clamp", drawing: "SDM-118", steel: "C45-36", cut: 0.88, piece: 0.68, die: 28000, life: 4000, qty: 1200 },
  },
  "hand-tools": {
    label: "Hand tools", firm: "Demo Tool Forge", address: "Plot 44, Industrial Area B, Ludhiana 141003 (Demo)", gst: 18,
    steels: [["31CRV3-20", "Chrome vanadium bar 20 mm (31CrV3)", 97, "7228", CRV, true], ["C45-28", "C45 round bar 28 mm", 61, "7214", C45], ["EN9-45", "EN9 round bar 45 mm", 65, "7214", EN9]],
    parts: parts("8204", ["CR", "FY", "TR", "KP", "SP"], {
      CR: ["RS-2427", "Ring spanner 24 x 27 mm", "31CRV3-20", 0.46, 0.35, 69, 3200, 50, HARD, true, 62000], GB: ["BPH-800", "Ball pein hammer head 800 g", "EN9-45", 1.02, 0.82, 113, 1500, 60, HRC, true, 58000],
      FY: ["CPL-200", "Combination plier half 200 mm", "C45-28", 0.3, 0.215, 32, 4200, 100, HARD, true, 66000], AX: ["SLH-4", "Sledge hammer head 4 kg", "EN9-45", 4.8, 4.02, 521, 420, 24, HRC, true, 74000],
      FL: ["BVJ-125", "Bench vice jaw 125 mm", "C45-28", 1.9, 1.52, 183, 800, 50, SOFT, false, 56000], TR: ["OS-1011", "Open spanner 10 x 11 mm", "31CRV3-20", 0.088, 0.062, 10.5, 7800, 250, HARD, true, 38000],
      KP: ["CHL-200", "Cold chisel 200 mm", "EN9-45", 0.39, 0.325, 43, 3000, 50, HARD, true, 30000], SP: ["CS-19", "Combination spanner 19 mm", "31CRV3-20", 0.27, 0.2, 42, 6000, 100, HARD, true, 54000] }),
    customers: [["Demo Hand Tools Exports", "Industrial Estate, Jalandhar, Punjab", "03", "144004", 45, 3, 62], ["Demo Tool Kits India", "Nagaur, Rajasthan", "08", "341001", 45, 7, 440], ["Demo Garage Tools", "Focal Point, " + LDH, "03", "141010", 30, 12, 9], ["Demo Hardware Mart", "Chawri Bazar, Delhi", "07", "110006", 30, 4, 315], ["Demo Tools Agency", "Miller Ganj, " + LDH, "03", "141003", 30, 40, 5], ["Demo Spanner House", "Basti Danishmandan, Jalandhar, Punjab", "03", "144002", 30, 5, 64]],
    hammer: "Hammer 1 ton", press: "Friction press 300 ton", small: "Hammer 0.5 ton", outside: [["Demo CNC Machining", "Milling of jaw face"], ["Demo Chrome Plating", "Nickel chrome plating"]], perKg: { power: 0.46, oil: 0.12, wage: 4.2 },
    ask: { buyer: "Demo Export Tools", name: "Pipe wrench hook jaw 14 in", drawing: "PW-14-02", steel: "C45-28", cut: 0.74, piece: 0.56, die: 52000, life: 14000, qty: 5000 },
  },
  "cycle-forging": {
    label: "Cycle parts", firm: "Demo Cycle Forge", address: "Plot 7, Cycle Valley, Ludhiana 141112 (Demo)", gst: 5,
    steels: [["C20-22", "C20 round bar 22 mm", 58, "7214", C20], ["EN8-20", "EN8 round bar 20 mm", 63, "7214", EN8], ["C45-25", "C45 round bar 25 mm", 61, "7214", C45], ["20MNCR5-25", "20MnCr5 round bar 25 mm", 82, "7228", MNCR, true]],
    parts: parts("8714", ["GB", "AX", "FL", "TR", "KP", "SP"], {
      CR: ["CRK-170", "Cotterless crank 170 mm", "C45-25", 0.76, 0.58, 76, 4200, 120, SOFT, true, 72000], GB: ["FWB-18", "Freewheel body blank 18T", "20MNCR5-25", 0.41, 0.33, 52, 4500, 75, HRC, true, 48000],
      FY: ["FCR-28", "Fork crown 28 mm", "C20-22", 0.4, 0.3, 36, 4800, 200, SOFT, false, 46000], AX: ["BBA-122", "Bottom bracket axle 122 mm", "20MNCR5-25", 0.35, 0.295, 44, 5200, 75, HRC, true, 36000],
      FL: ["HBF-36", "Hub flange blank 36 hole", "C20-22", 0.26, 0.2, 22.3, 7200, 120, SOFT, false, 38000], TR: ["PSD-916", "Pedal spindle 9/16 in", "EN8-20", 0.11, 0.088, 8.8, 11000, 250, HRC, true, 26000],
      KP: ["HCN-30", "Head fitting cone 30 mm", "20MNCR5-25", 0.1, 0.08, 12.7, 12000, 250, HARD, true, 28000], SP: ["SPC-27", "Seat pillar clamp 27 mm", "C20-22", 0.15, 0.115, 13.5, 11000, 200, SOFT, false, 30000] }),
    customers: [["Demo Cycles Ltd.", "Focal Point, " + LDH, "03", "141010", 45, 3, 8], ["Demo Bicycle Industries", "Sahibabad, Uttar Pradesh", "09", "201010", 45, 7, 330], ["Demo Rider Cycles", "Gill Road, " + LDH, "03", "141003", 30, 11, 6], ["Demo E-Bike Motors", "Manesar, Haryana", "06", "122051", 45, 3, 345], ["Demo Cycle Spares", "Samrala Chowk, " + LDH, "03", "141008", 30, 42, 7], ["Demo Hub and Axle Co.", "Dhandari Kalan, " + LDH, "03", "141014", 30, 5, 5]],
    hammer: "Hammer 0.75 ton", press: "Forging press 400 ton", small: "Upsetter 2 in", outside: [["Demo Broaching Works", "Broaching and turning"], ["Demo Chrome Plating", "Chrome plating"]], perKg: { power: 0.48, oil: 0.1, wage: 3.8 },
    ask: { buyer: "Demo Kids Cycles", name: "One piece crank 140 mm", drawing: "KC-OPC-140", steel: "C45-25", cut: 0.68, piece: 0.53, die: 58000, life: 20000, qty: 6000 },
  },
  scaffolding: {
    label: "Scaffolding fittings", firm: "Demo Scaffold Forge", address: "Plot 212, Focal Point Phase 8, Ludhiana 141010 (Demo)", gst: 18,
    steels: [["C20-32", "C20 round bar 32 mm", 58, "7214", C20], ["EN8-25", "EN8 round bar 25 mm", 63, "7214", EN8], ["C45-32", "C45 round bar 32 mm", 61, "7214", C45]],
    parts: parts("7308", ["TR", "KP"], {
      CR: ["RWH-48", "Ringlock wedge head 48 mm", "C45-32", 0.98, 0.76, 95, 3600, 200, SOFT, true, 64000], GB: ["LBL-130", "Cuplock ledger blade", "C45-32", 0.72, 0.56, 65, 3400, 200, SOFT, false, 48000],
      FY: ["SWC-48", "Swivel coupler body 48 mm", "C20-32", 1.28, 1, 113, 2600, 100, SOFT, false, 72000], AX: ["BJN-38", "Base jack nut 38 mm", "C20-32", 1.15, 0.92, 97, 2200, 120, SOFT, false, 46000],
      FL: ["RST-122", "Ringlock rosette 122 mm", "C20-32", 0.78, 0.61, 65, 4200, 250, SOFT, false, 44000], TR: ["TBT-14", "Coupler T-bolt M14", "EN8-25", 0.15, 0.118, 11.8, 9000, 200, HRC, true, 24000],
      KP: ["WPN-160", "Wedge pin 160 mm", "EN8-25", 0.3, 0.255, 31, 6000, 100, HRC, true, 22000], SP: ["FCC-48", "Fixed coupler cap 48 mm", "C20-32", 0.44, 0.34, 39, 6400, 250, SOFT, false, 42000] }),
    customers: [["Demo Scaffolding Ltd.", "Derabassi, Punjab", "03", "140507", 45, 3, 105], ["Demo Formwork Systems", "Bhiwadi, Rajasthan", "08", "301019", 45, 8, 360], ["Demo Builders Supply", "Dehlon Road, " + LDH, "03", "141118", 30, 12, 16], ["Demo Scaffold Exports", "Noida, Uttar Pradesh", "09", "201301", 45, 3, 330], ["Demo Site Hire", "Zirakpur, Punjab", "03", "140603", 30, 41, 95], ["Demo Coupler House", "Mandi Gobindgarh, Punjab", "03", "147301", 30, 5, 58]],
    hammer: "Hammer 1 ton", press: "Friction press 400 ton", small: "Hammer 0.5 ton", outside: [["Demo Drilling Works", "Hole punching and deburring"], ["Demo Galvanizers", "Hot dip galvanizing"]], perKg: { power: 0.4, oil: 0.11, wage: 2.8 },
    ask: { buyer: "Demo Shuttering Co.", name: "Beam clamp 48 mm", drawing: "BC-48-A", steel: "C20-32", cut: 1.42, piece: 1.12, die: 76000, life: 12000, qty: 4000 },
  },
  "nut-bolt": {
    label: "Nuts, bolts and studs", firm: "Demo Fastener Forge", address: "Plot 61, Focal Point Phase 5, Ludhiana 141010 (Demo)", gst: 18,
    steels: [["C45-30", "C45 round bar 30 mm", 61, "7214", C45], ["EN8-24", "EN8 round bar 24 mm", 63, "7214", EN8], ["40CR-36", "40Cr round bar 36 mm", 78, "7228", CR40, true], ["42CRMO4-24", "42CrMo4 round bar 24 mm", 94, "7228", CRMO, true]],
    parts: parts("7318", ["GB", "FY", "FL", "TR", "KP", "SP"], {
      CR: ["HB-24100", "Hex bolt M24 x 100, grade 10.9", "42CRMO4-24", 0.56, 0.48, 80, 9000, 300, HRC, true, 52000], GB: ["TSB-20", "Track shoe bolt M20", "40CR-36", 0.32, 0.268, 38, 12000, 75, HRC, true, 44000],
      FY: ["EB-20", "Eye bolt M20", "C45-30", 0.42, 0.33, 39, 7000, 75, SOFT, false, 58000], AX: ["HB-36200", "Hex bolt M36 x 200, grade 8.8", "40CR-36", 2.06, 1.8, 243, 2400, 120, BHN, true, 68000],
      FL: ["HN-30", "Hex nut M30", "C45-30", 0.3, 0.232, 25.8, 16000, 100, SOFT, false, 40000], TR: ["SQN-20", "Square nut M20", "EN8-24", 0.115, 0.09, 8.8, 20000, 250, SOFT, true, 24000],
      KP: ["WS-18", "Wheel stud M18", "42CRMO4-24", 0.24, 0.206, 35, 14000, 125, HRC, true, 36000], SP: ["HN-24", "Hex nut M24", "C45-30", 0.155, 0.118, 13.9, 26000, 200, SOFT, false, 34000] }),
    customers: [["Demo Truck Fasteners", "Pithampur, Madhya Pradesh", "23", "454775", 45, 3, 1050], ["Demo Excavator Parts", "Ballabgarh, Haryana", "06", "121004", 45, 7, 335], ["Demo Bolt House", "Miller Ganj, " + LDH, "03", "141003", 30, 12, 5], ["Demo Tower Structures", "Nalagarh, Himachal Pradesh", "02", "174101", 45, 3, 98], ["Demo Nut Bolt Agency", "Gill Road, " + LDH, "03", "141003", 30, 42, 4], ["Demo Steel Structures", "Mohali, Punjab", "03", "160055", 30, 5, 98]],
    hammer: "Hammer 0.75 ton", press: "Forging press 250 ton", small: "Nut former 200 ton", outside: [["Demo Thread Works", "Tapping"], ["Demo Zinc Plating", "Zinc plating"]], perKg: { power: 0.5, oil: 0.085, wage: 2.6 },
    ask: { buyer: "Demo Wind Structures", name: "Foundation stud M30 x 500", drawing: "WS-FS-30", steel: "40CR-36", cut: 2.9, piece: 2.6, die: 46000, life: 12000, qty: 5000 },
  },
  forging: {
    label: "Auto and tractor parts", firm: "Demo Forge Industries", address: "Plot 118, Focal Point Phase 6, Ludhiana 141010 (Demo)", gst: 18,
    steels: [["EN8-40", "EN8 round bar 40 mm", 63, "7214", EN8], ["EN8-63", "EN8 round bar 63 mm", 63, "7214", { ...EN8, C: "0.42", Mn: "0.78" }], ["C45-50", "C45 round bar 50 mm", 61, "7214", C45], ["20MNCR5-55", "20MnCr5 round bar 55 mm", 82, "7228", MNCR, true], ["42CRMO4-45", "42CrMo4 round bar 45 mm", 94, "7228", CRMO, true]],
    parts: {
      CR: { code: "CR-180", name: "Connecting rod 180 mm", steel: "42CRMO4-45", cut: 1.62, piece: 1.25, sale: 238, lot: 1600, test: HRC, ht: true, box: "CRATE-M", per: 80, tare: 7.5, life: 7000, die: 148000, hsn: "8483", opening: 180 },
      GB: { code: "GB-125", name: "Gear blank 125 mm", steel: "20MNCR5-55", cut: 2.45, piece: 2.02, sale: 308, lot: 1100, test: BHN, ht: true, box: "CRATE-M", per: 50, tare: 7.5, life: 8000, die: 126000, hsn: "8483", opening: 420 },
      FY: { code: "FY-60", name: "Fork yoke 60 mm", steel: "C45-50", cut: 1.9, piece: 1.5, sale: 192, lot: 1400, test: BHN, ht: true, box: "CRATE-M", per: 60, tare: 7.5, life: 7500, die: 118000, hsn: "8708", opening: 90 },
      AX: { code: "AX-420", name: "Axle shaft 420 mm", steel: "EN8-63", cut: 4.3, piece: 3.6, sale: 442, lot: 700, test: BHN, ht: true, box: "CRATE-M", per: 28, tare: 7.5, life: 5000, die: 164000, hsn: "8708", opening: 40 },
      FL: { code: "FL-110", name: "Flange 110 mm", steel: "C45-50", cut: 1.55, piece: 1.24, sale: 142, lot: 1800, test: SOFT, ht: false, box: "CRATE-M", per: 80, tare: 7.5, life: 9000, die: 92000, hsn: "7307", opening: 260 },
      TR: { code: "TR-22", name: "Tie rod end 22 mm", steel: "EN8-40", cut: 0.72, piece: 0.55, sale: 56, lot: 2600, test: HRC, ht: true, box: "BOX-S", per: 50, tare: 0.6, life: 12000, die: 84000, hsn: "8708", opening: 300 },
      KP: { code: "KP-38", name: "King pin 38 mm", steel: "20MNCR5-55", cut: 1.15, piece: 0.96, sale: 150, lot: 1800, test: BHN, ht: true, box: "BOX-S", per: 25, tare: 0.6, life: 10000, die: 78000, hsn: "8708", opening: 150 },
      SP: { code: "SP-32", name: "Spanner blank 32 mm", steel: "C45-50", cut: 0.68, piece: 0.52, sale: 66, lot: 3200, test: SOFT, ht: false, box: "BOX-S", per: 50, tare: 0.6, life: 14000, die: 96000, hsn: "8204", opening: 500 },
    },
    customers: [["Demo Tractors Ltd.", "Industrial Area, Mohali, Punjab", "03", "160055", 30, 3, 98], ["Demo Gears Pvt. Ltd.", "Sector 24, Faridabad, Haryana", "06", "121005", 45, 6, 312], ["Demo Driveline Parts", "Focal Point Phase 7, " + LDH, "03", "141010", 30, 12, 9], ["Demo Axles India", "IMT Manesar, Gurugram, Haryana", "06", "122051", 45, 2, 345], ["Demo Auto Spares", "Transport Nagar, " + LDH, "03", "141008", 30, 40, 14], ["Demo Hand Tools Exports", "Industrial Estate, Jalandhar, Punjab", "03", "144004", 30, 5, 62]],
    hammer: "Hammer 1.5 ton", press: "Press 1000 ton", small: "Hammer 1 ton", outside: [["Demo CNC Machining", "Facing and drilling"], ["Demo Zinc Plating", "Zinc plating"]], perKg: { power: 0.44, oil: 0.098, wage: 2.4 },
    ask: { buyer: "Demo Farm Implements", name: "Drawbar eye 48 mm", drawing: "DFI-2204 rev B", steel: "C45-50", cut: 2.1, piece: 1.68, die: 124000, life: 9000, qty: 3000 },
  },
  flanges: {
    label: "Flanges and pipe fittings", firm: "Demo Flange Forge", address: "Plot 390, Industrial Area C, Ludhiana 141014 (Demo)", gst: 18,
    steels: [["A105-75", "ASTM A105 round bar 75 mm", 64, "7214", A105], ["A105-125", "ASTM A105 round bar 125 mm", 65, "7214", { ...A105, C: "0.22", Mn: "0.97" }], ["LF2-50", "ASTM A350 LF2 round bar 50 mm", 76, "7214", LF2], ["F11-100", "ASTM A182 F11 round bar 100 mm", 114, "7228", F11, true]],
    parts: parts("7307", ["TR", "KP", "SP"], {
      CR: ["WN-3300", "Weld neck flange 3 in, 300 class, F11", "F11-100", 11.2, 9.3, 1885, 420, 30, SOFT, true, 128000], GB: ["WN-4150", "Weld neck flange 4 in, 150 class", "A105-125", 10.6, 8.8, 1090, 520, 30, SOFT, true, 118000],
      FY: ["SO-4150", "Slip on flange 4 in, 150 class", "A105-125", 8.1, 6.7, 775, 620, 40, SOFT, false, 96000], AX: ["BL-6150", "Blind flange 6 in, 150 class", "A105-125", 15.6, 13.2, 1455, 380, 20, SOFT, false, 124000],
      FL: ["SW-2300", "Socket weld flange 2 in, 300 class", "A105-75", 4.6, 3.7, 419, 900, 60, SOFT, false, 82000], TR: ["EL-1", "Elbow 1 in, 3000 class, LF2", "LF2-50", 0.98, 0.72, 88, 1800, 25, SOFT, true, 64000],
      KP: ["TE-15", "Tee 1.5 in, 3000 class, LF2", "LF2-50", 2.6, 2.05, 309, 900, 10, SOFT, true, 86000], SP: ["CP-1", "Full coupling 1 in, 3000 class", "A105-75", 0.66, 0.52, 64, 3200, 40, SOFT, false, 42000] }),
    customers: [["Demo Boilers Ltd.", "Yamunanagar, Haryana", "06", "135001", 45, 3, 150], ["Demo Pipeline Projects", "Vadodara, Gujarat", "24", "390010", 60, 8, 1120], ["Demo Process Equipment", "Derabassi, Punjab", "03", "140507", 30, 12, 105], ["Demo Valves India", "Ghaziabad, Uttar Pradesh", "09", "201001", 45, 3, 325], ["Demo Pipe Traders", "Chawri Bazar, Delhi", "07", "110006", 30, 40, 315], ["Demo Sugar Plants", "Phagwara, Punjab", "03", "144401", 30, 5, 40]],
    hammer: "Hammer 2 ton", press: "Forging press 1000 ton", small: "Hammer 1 ton", outside: [["Demo CNC Machining", "Facing and drilling"], ["Demo Thread Works", "NPT threading"]], perKg: { power: 0.4, oil: 0.1, wage: 1.9 },
    ask: { buyer: "Demo Gas Projects", name: "Weld neck flange 6 in, 300 class", drawing: "GP-WN-6300", steel: "A105-125", cut: 26.5, piece: 22, die: 164000, life: 2500, qty: 400 },
  },
  railway: {
    label: "Railway and truck parts", firm: "Demo Rail Forge", address: "Chandigarh Road, Kohara, Ludhiana 141112 (Demo)", gst: 18,
    steels: [["55SI7-21", "55Si7 spring bar 20.6 mm", 71, "7228", SI7, true], ["C45-90", "C45 round bar 90 mm", 61, "7214", C45], ["EN8-110", "EN8 round cornered square 110 mm", 62, "7214", EN8], ["42CRMO4-70", "42CrMo4 round bar 70 mm", 93, "7228", CRMO, true]],
    parts: parts("8607", ["SP", "TR"], {
      CR: ["SCL-52", "Screw coupling link", "42CRMO4-70", 8.9, 7.3, 1231, 1400, 30, BHN, true, 265000], GB: ["BHB-40", "Brake hanger bracket", "C45-90", 11.6, 9.5, 1106, 1200, 24, BHN, true, 248000],
      FY: ["DHK-70", "Draw hook", "EN8-110", 31, 25.6, 3140, 420, 8, BHN, true, 420000], AX: ["FAB-16", "Truck front axle beam 16 ton", "C45-90", 88, 74, 8730, 260, 6, BHN, true, 980000],
      FL: ["EQB-60", "Equalising beam bracket", "C45-90", 14.2, 11.6, 1355, 900, 20, BHN, true, 290000], TR: ["ERC-3", "Elastic rail clip Mk III", "55SI7-21", 0.95, 0.87, 82, 26000, 50, { unit: "HRC", lo: 40, hi: 47 }, true, 92000],
      KP: ["FWK-50", "Fifth wheel king pin 50 mm", "42CRMO4-70", 4.3, 3.6, 603, 2600, 60, HRC, true, 148000], SP: ["FBT-25", "Fish bolt M25", "EN8-110", 0.9, 0.76, 90, 15000, 50, BHN, true, 76000] }, 14),
    customers: [["Demo Wagon Works", "Kharagpur, West Bengal", "19", "721301", 60, 4, 1680], ["Demo Rail Coaches", "Sonipat, Haryana", "06", "131001", 60, 8, 265], ["Demo Track Supplies", "Doraha, Punjab", "03", "141421", 45, 12, 22], ["Demo Trucks India", "Ballabgarh, Haryana", "06", "121004", 45, 3, 335], ["Demo Railway Stores", "Jalandhar Cantt, Punjab", "03", "144005", 45, 40, 60], ["Demo Trailers Ltd.", "Alwar, Rajasthan", "08", "301030", 45, 5, 470]],
    hammer: "Hammer 5 ton", press: "Forging press 2500 ton", small: "Upsetter 4 in", crate: "Steel pallet, returnable type", outside: [["Demo CNC Machining", "Boring and milling"], ["Demo Zinc Plating", "Zinc plating"]], perKg: { power: 0.42, oil: 0.085, wage: 1.3 },
    ask: { buyer: "Demo Metro Coaches", name: "Bogie anchor link", drawing: "MC-BAL-07 rev C", steel: "42CRMO4-70", cut: 12.4, piece: 10.1, die: 310000, life: 7000, qty: 1500 },
  },
  heavy: {
    label: "Heavy shafts and rings", firm: "Demo Heavy Forge", address: "GT Road, Sahnewal, Ludhiana 141120 (Demo)", gst: 18,
    steels: [["EN8-250", "EN8 bloom 250 mm", 60, "7214", EN8], ["EN19-250", "EN19 bloom 250 mm", 89, "7228", CRMO, true], ["EN24-250", "EN24 bloom 250 mm", 112, "7228", EN24, true], ["18CRNIMO-200", "18CrNiMo7-6 round 200 mm", 124, "7228", NIMO, true]],
    parts: parts("8483", ["SP"], {
      CR: ["PSH-1200", "Pinion shaft 1200 mm", "EN24-250", 118, 97, 19120, 190, 4, BHN, true, 180000], GB: ["RGB-600", "Ring gear blank 600 mm", "18CRNIMO-200", 92, 76.5, 15910, 200, 5, BHN, true, 160000],
      FY: ["CHH-40", "Crusher hammer 40 kg", "EN8-250", 48, 39.6, 4600, 420, 10, BHN, true, 150000], AX: ["CDS-2000", "Conveyor drive shaft 2000 mm", "EN19-250", 152, 128, 19460, 170, 4, BHN, true, 140000],
      FL: ["RRG-500", "Rolled ring 500 mm", "EN8-250", 58, 48.2, 4920, 360, 8, BHN, false, 120000], TR: ["CHK-10", "Crane hook 10 ton", "EN19-250", 24.5, 19, 2440, 420, 12, BHN, true, 110000],
      KP: ["WHS-90", "Wheel spindle 90 mm", "EN24-250", 31, 25.8, 5070, 400, 15, BHN, true, 130000], SP: ["TKL-203", "Excavator track link 203 mm", "EN19-250", 12.4, 10, 1670, 1100, 10, BHN, true, 190000] }, 18),
    customers: [["Demo Gearbox Ltd.", "Patiala, Punjab", "03", "147003", 45, 4, 92], ["Demo Wind Gears", "Coimbatore, Tamil Nadu", "33", "641021", 60, 7, 2600], ["Demo Crushers India", "Mandi Gobindgarh, Punjab", "03", "147301", 30, 12, 55], ["Demo Cement Machinery", "Bhilai, Chhattisgarh", "22", "490026", 60, 3, 1420], ["Demo Cranes Co.", "Derabassi, Punjab", "03", "140507", 30, 40, 105], ["Demo Earthmovers", "Faridabad, Haryana", "06", "121003", 45, 5, 325]],
    hammer: "Open die hammer 5 ton", press: "Hydraulic press 2000 ton", small: "Ring rolling mill 1000 mm", crate: "Heavy wooden pallet", outside: [["Demo Heavy Machining", "Rough turning"], ["Demo Heavy Machining", "Drilling and bushing"]], perKg: { power: 0.3, oil: 0.12, wage: 0.9 },
    ask: { buyer: "Demo Hydro Projects", name: "Gate roller shaft 1500 mm", drawing: "HP-GRS-15", steel: "EN19-250", cut: 176, piece: 148, die: 90000, life: 600, qty: 120 },
  },
};
/** Har jagah ka aam lot, jis par plan likha hai. */
export const BASE_LOT = Object.fromEntries(Object.entries(FORGE_DEMOS.forging.parts).map(([k, p]) => [k, p.lot])) as Record<PartKey, number>;
