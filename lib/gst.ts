/** GST ka bunyaadi hisaab — accounting, billing aur e-way teeno yahi use karte hain. */

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface GstSplit { taxable: number; cgst: number; sgst: number; igst: number; total: number; }
/** GST split paise-exact: intra-state CGST+SGST aadha-aadha, inter-state IGST. */
export function gstSplit(taxable: number, ratePct: number, interState: boolean): GstSplit {
  const t = r2(taxable);
  const tax = r2(t * ratePct / 100);
  if (interState) return { taxable: t, cgst: 0, sgst: 0, igst: tax, total: r2(t + tax) };
  const cgst = r2(tax / 2);
  const sgst = r2(tax - cgst); // odd paisa SGST mein — kul tax exact rehta hai
  return { taxable: t, cgst, sgst, igst: 0, total: r2(t + tax) };
}
/** Bill total ko nearest rupee — farak round-off line mein. */
export function roundOffTo(total: number) {
  const rounded = Math.round(total);
  return { rounded, roundOff: r2(rounded - total) };
}
export const isInterState = (partyGstin?: string, firmStateCode = "03") =>
  !!partyGstin && partyGstin.length >= 2 && partyGstin.slice(0, 2) !== firmStateCode;

export const STATE_NAMES: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh",
  "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan",
  "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh",
  "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura",
  "17": "Meghalaya", "18": "Assam", "19": "West Bengal", "20": "Jharkhand",
  "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat",
  "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra",
  "29": "Karnataka", "30": "Goa", "31": "Lakshadweep", "32": "Kerala",
  "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman and Nicobar Islands",
  "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh", "97": "Other Territory",
};
/** GSTIN ke pehle 2 ank se state; GSTIN na ho to haath se bhara state code. */
export const stateCodeOf = (gstin?: string, explicit?: string) => {
  const prefix = (gstin ?? "").trim().slice(0, 2);
  if (STATE_NAMES[prefix]) return prefix;
  const code = (explicit ?? "").trim();
  return code ? code.padStart(2, "0") : "";
};
export const looksLikeGstin = (g?: string) => /^\d{2}[A-Z0-9]{13}$/.test((g ?? "").trim().toUpperCase());
