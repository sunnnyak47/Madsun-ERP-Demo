import type { Role } from "../types";
import type { T } from "./types";

/** Pehle din kya seekhna hai, kaam ke hisaab se. "module/lesson" */
export const PATHS: Record<Role, string[]> = {
  manager: ["dashboard/pending", "control/outside", "purchase/approve", "sales/new", "jobs/new", "dispatch/note", "dispatch/invoice", "accounts/vouchers", "profit/month", "users/add", "backup/download"],
  store_keeper: ["dashboard/pending", "items/list", "purchase/gate", "purchase/qc", "issue/material", "issue/consumable", "issue/return", "issue/scrap", "jobs/stage", "control/floor", "count/count"],
  purchase: ["dashboard/late", "reports/low", "purchase/pr", "purchase/po", "purchase/send", "masters/supplier", "control/rates", "reports/billing"],
};
/** [module, kaam, nateeja] */
export const WORKFLOW: [string, T, T][] = [
  ["quotations", ["Quotation", "कोटेशन", "ਕੋਟੇਸ਼ਨ"], ["Right rate for the customer", "ग्राहक को सही रेट", "ਗਾਹਕ ਨੂੰ ਸਹੀ ਰੇਟ"]],
  ["sales", ["Sales order", "सेल्स ऑर्डर", "ਸੇਲਜ਼ ਆਰਡਰ"], ["What to make, for whom, by when", "क्या बनाना है, किसका, कब तक", "ਕੀ ਬਣਾਉਣਾ ਹੈ, ਕਿਸ ਦਾ, ਕਦੋਂ ਤੱਕ"]],
  ["planning", ["Planning", "प्लानिंग", "ਪਲੈਨਿੰਗ"], ["Which machine, which day", "कौन सी मशीन, किस दिन", "ਕਿਹੜੀ ਮਸ਼ੀਨ, ਕਿਸ ਦਿਨ"]],
  ["purchase", ["Buy steel", "स्टील खरीदना", "ਸਟੀਲ ਖਰੀਦਣਾ"], ["Checked steel in the store", "जाँचा हुआ स्टील स्टोर में", "ਜਾਂਚਿਆ ਸਟੀਲ ਸਟੋਰ ਵਿੱਚ"]],
  ["jobs", ["Job card", "जॉब कार्ड", "ਜੌਬ ਕਾਰਡ"], ["Cutting, forging, trimming", "कटिंग, फोर्जिंग, ट्रिमिंग", "ਕਟਿੰਗ, ਫੋਰਜਿੰਗ, ਟ੍ਰਿਮਿੰਗ"]],
  ["quality", ["Quality", "क्वालिटी", "ਕੁਆਲਿਟੀ"], ["Only good pieces go ahead", "सिर्फ सही पीस आगे जाते हैं", "ਸਿਰਫ਼ ਸਹੀ ਪੀਸ ਅੱਗੇ ਜਾਂਦੇ ਹਨ"]],
  ["dispatch", ["Dispatch and invoice", "डिस्पैच और इनवॉइस", "ਡਿਸਪੈਚ ਅਤੇ ਇਨਵੌਇਸ"], ["Goods and GST bill go together", "माल और GST बिल साथ जाते हैं", "ਮਾਲ ਅਤੇ GST ਬਿੱਲ ਨਾਲ ਜਾਂਦੇ ਹਨ"]],
  ["accounts", ["Accounts", "हिसाब", "ਹਿਸਾਬ"], ["Payment, GST and ledgers", "पेमेंट, GST और लेजर", "ਪੇਮੈਂਟ, GST ਅਤੇ ਲੇਜਰ"]],
  ["profit", ["Profit", "मुनाफा", "ਮੁਨਾਫ਼ਾ"], ["What you really earned", "असल में कितना कमाया", "ਅਸਲ ਵਿੱਚ ਕਿੰਨਾ ਕਮਾਇਆ"]],
];
export const GUIDES: { title: T; points: T[]; roles?: Role[] }[] = [
  { title: ["Four golden rules", "चार पक्के नियम", "ਚਾਰ ਪੱਕੇ ਨਿਯਮ"], points: [
    ["Stock is never typed by hand. It changes only through an entry: received, issued, returned or scrapped.", "स्टॉक हाथ से नहीं लिखा जाता। वह सिर्फ एंट्री से बदलता है: आया, दिया, लौटा या स्क्रैप हुआ।", "ਸਟਾਕ ਹੱਥ ਨਾਲ ਨਹੀਂ ਲਿਖਿਆ ਜਾਂਦਾ। ਉਹ ਸਿਰਫ਼ ਐਂਟਰੀ ਨਾਲ ਬਦਲਦਾ ਹੈ: ਆਇਆ, ਦਿੱਤਾ, ਮੁੜਿਆ ਜਾਂ ਸਕ੍ਰੈਪ ਹੋਇਆ।"],
    ["A wrong entry is not erased. Make a second entry that corrects it, so the history stays true.", "गलत एंट्री मिटती नहीं। उसे सुधारने वाली दूसरी एंट्री करें, ताकि हिसाब सच्चा रहे।", "ਗਲਤ ਐਂਟਰੀ ਮਿਟਦੀ ਨਹੀਂ। ਉਸ ਨੂੰ ਸੁਧਾਰਨ ਵਾਲੀ ਦੂਜੀ ਐਂਟਰੀ ਕਰੋ, ਤਾਂ ਜੋ ਹਿਸਾਬ ਸੱਚਾ ਰਹੇ।"],
    ["Make the entry when the work happens, not at night from memory.", "काम होते ही एंट्री करें, रात को याद करके नहीं।", "ਕੰਮ ਹੁੰਦੇ ਹੀ ਐਂਟਰੀ ਕਰੋ, ਰਾਤ ਨੂੰ ਯਾਦ ਕਰਕੇ ਨਹੀਂ।"],
    ["Everyone uses their own login. Never share a password.", "हर आदमी अपना लॉगिन चलाए। पासवर्ड किसी को न दें।", "ਹਰ ਬੰਦਾ ਆਪਣਾ ਲੌਗਿਨ ਵਰਤੇ। ਪਾਸਵਰਡ ਕਿਸੇ ਨੂੰ ਨਾ ਦਿਓ।"]] },
  { title: ["Photos on a document", "एंट्री के साथ फोटो", "ਐਂਟਰੀ ਨਾਲ ਫੋਟੋ"], points: [
    ["You can add up to 5 photos to a gate entry, quality check, dispatch or challan. On a phone the camera opens.", "गेट एंट्री, क्वालिटी जाँच, डिस्पैच या चालान पर 5 फोटो तक लगा सकते हैं। फोन पर कैमरा खुलता है।", "ਗੇਟ ਐਂਟਰੀ, ਕੁਆਲਿਟੀ ਜਾਂਚ, ਡਿਸਪੈਚ ਜਾਂ ਚਲਾਨ 'ਤੇ 5 ਫੋਟੋ ਤੱਕ ਲਾ ਸਕਦੇ ਹੋ। ਫ਼ੋਨ 'ਤੇ ਕੈਮਰਾ ਖੁੱਲ੍ਹਦਾ ਹੈ।"],
    ["A photo is your proof if a supplier or customer argues later.", "बाद में सप्लायर या ग्राहक बहस करे तो फोटो आपका सबूत है।", "ਬਾਅਦ ਵਿੱਚ ਸਪਲਾਇਰ ਜਾਂ ਗਾਹਕ ਬਹਿਸ ਕਰੇ ਤਾਂ ਫੋਟੋ ਤੁਹਾਡਾ ਸਬੂਤ ਹੈ।"],
    ["A wrong photo can be removed the same day. After that only the Manager can remove it.", "गलत फोटो उसी दिन हटा सकते हैं। उसके बाद सिर्फ मैनेजर हटा सकता है।", "ਗਲਤ ਫੋਟੋ ਉਸੇ ਦਿਨ ਹਟਾ ਸਕਦੇ ਹੋ। ਉਸ ਤੋਂ ਬਾਅਦ ਸਿਰਫ਼ ਮੈਨੇਜਰ ਹਟਾ ਸਕਦਾ ਹੈ।"]] },
  { title: ["Who can see what", "कौन क्या देख सकता है", "ਕੌਣ ਕੀ ਦੇਖ ਸਕਦਾ ਹੈ"], points: [
    ["Store Keeper does not see rates, profit or customers. Work goes by job number.", "स्टोर कीपर को रेट, मुनाफा और ग्राहक नहीं दिखते। काम जॉब नंबर से चलता है।", "ਸਟੋਰ ਕੀਪਰ ਨੂੰ ਰੇਟ, ਮੁਨਾਫ਼ਾ ਅਤੇ ਗਾਹਕ ਨਹੀਂ ਦਿਖਦੇ। ਕੰਮ ਜੌਬ ਨੰਬਰ ਨਾਲ ਚੱਲਦਾ ਹੈ।"],
    ["Purchase sees buying rates but not customers, sales orders or profit.", "परचेज़ वाले को खरीद के रेट दिखते हैं, पर ग्राहक, सेल्स ऑर्डर और मुनाफा नहीं।", "ਪਰਚੇਜ਼ ਵਾਲੇ ਨੂੰ ਖਰੀਦ ਦੇ ਰੇਟ ਦਿਖਦੇ ਹਨ, ਪਰ ਗਾਹਕ, ਸੇਲਜ਼ ਆਰਡਰ ਅਤੇ ਮੁਨਾਫ਼ਾ ਨਹੀਂ।"],
    ["Only the Manager sees everything and gives approvals.", "सब कुछ सिर्फ मैनेजर देखता है और मंज़ूरी देता है।", "ਸਭ ਕੁਝ ਸਿਰਫ਼ ਮੈਨੇਜਰ ਦੇਖਦਾ ਹੈ ਅਤੇ ਮਨਜ਼ੂਰੀ ਦਿੰਦਾ ਹੈ।"]] },
  { roles: ["manager"], title: ["Starting live in the factory", "फैक्ट्री में असली शुरुआत", "ਫੈਕਟਰੀ ਵਿੱਚ ਅਸਲੀ ਸ਼ੁਰੂਆਤ"], points: [
    ["Let staff practise in this Help screen for 2 to 3 days.", "स्टाफ को 2 से 3 दिन इसी सहायता स्क्रीन में अभ्यास करने दें।", "ਸਟਾਫ ਨੂੰ 2 ਤੋਂ 3 ਦਿਨ ਇਸੇ ਮਦਦ ਸਕ੍ਰੀਨ ਵਿੱਚ ਅਭਿਆਸ ਕਰਨ ਦਿਓ।"],
    ["Make a backup, then clear the demo data in {Backup & Audit}.", "बैकअप लें, फिर {Backup & Audit} में डेमो डेटा साफ करें।", "ਬੈਕਅੱਪ ਲਓ, ਫਿਰ {Backup & Audit} ਵਿੱਚ ਡੈਮੋ ਡਾਟਾ ਸਾਫ਼ ਕਰੋ।"],
    ["Fill your name, address and GSTIN in {Company Settings (3 Firms)}. An invoice needs the GSTIN.", "{Company Settings (3 Firms)} में नाम, पता और GSTIN भरें। GSTIN के बिना इनवॉइस नहीं बनती।", "{Company Settings (3 Firms)} ਵਿੱਚ ਨਾਂ, ਪਤਾ ਅਤੇ GSTIN ਭਰੋ। GSTIN ਤੋਂ ਬਿਨਾਂ ਇਨਵੌਇਸ ਨਹੀਂ ਬਣਦੀ।"],
    ["Bring items, parties and opening stock from Excel in {Import Master Data}.", "{Import Master Data} से आइटम, पार्टी और शुरुआती स्टॉक Excel से लाएँ।", "{Import Master Data} ਤੋਂ ਆਈਟਮ, ਪਾਰਟੀ ਅਤੇ ਸ਼ੁਰੂਆਤੀ ਸਟਾਕ Excel ਤੋਂ ਲਿਆਓ।"],
    ["Count the real stock once and match it in {Stock Count}.", "असली स्टॉक एक बार गिनें और {Stock Count} में मिलाएँ।", "ਅਸਲੀ ਸਟਾਕ ਇੱਕ ਵਾਰ ਗਿਣੋ ਅਤੇ {Stock Count} ਵਿੱਚ ਮਿਲਾਓ।"],
    ["Run the register and the software together for 2 to 4 weeks. Until then give customers the invoice from the old system only, so one sale never has two bills.", "2 से 4 हफ्ते रजिस्टर और सॉफ्टवेयर साथ चलाएँ। तब तक ग्राहक को इनवॉइस सिर्फ पुराने सिस्टम से दें, ताकि एक बिक्री के दो बिल न बनें।", "2 ਤੋਂ 4 ਹਫ਼ਤੇ ਰਜਿਸਟਰ ਅਤੇ ਸਾਫਟਵੇਅਰ ਨਾਲ-ਨਾਲ ਚਲਾਓ। ਉਦੋਂ ਤੱਕ ਗਾਹਕ ਨੂੰ ਇਨਵੌਇਸ ਸਿਰਫ਼ ਪੁਰਾਣੇ ਸਿਸਟਮ ਤੋਂ ਦਿਓ, ਤਾਂ ਜੋ ਇੱਕ ਵਿਕਰੀ ਦੇ ਦੋ ਬਿੱਲ ਨਾ ਬਣਨ।"],
    ["When both match, stop the register. Keep a backup on a pen drive every week.", "दोनों मिल जाएँ तो रजिस्टर बंद करें। हर हफ्ते पेन ड्राइव में बैकअप रखें।", "ਦੋਵੇਂ ਮਿਲ ਜਾਣ ਤਾਂ ਰਜਿਸਟਰ ਬੰਦ ਕਰੋ। ਹਰ ਹਫ਼ਤੇ ਪੈੱਨ ਡਰਾਈਵ ਵਿੱਚ ਬੈਕਅੱਪ ਰੱਖੋ।"]] },
];
