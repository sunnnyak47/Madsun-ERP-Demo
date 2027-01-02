import assert from "node:assert";
import { DICT, LANGS, translateText } from "../lib/i18n-core.ts";
import { LABEL_ENTRIES } from "../lib/i18n-labels.ts";

let pass = 0;
const check = (name, fn) => { fn(); pass++; console.log("ok -", name); };

check("three languages offered", () => assert.deepEqual(LANGS.map((l) => l.id), ["en", "hi", "pa"]));
check("english is unchanged", () => assert.equal(translateText("Owner Control", "en"), "Owner Control"));
check("hindi menu", () => assert.equal(translateText("Owner Control", "hi"), "मालिक नियंत्रण"));
check("punjabi menu", () => assert.equal(translateText("Owner Control", "pa"), "ਮਾਲਕ ਕੰਟਰੋਲ"));
check("hindi button", () => assert.equal(translateText("Save", "hi"), "सेव करें"));
check("phrase inside sentence", () =>
  assert.equal(translateText("Open Sales Orders", "hi"), "खोलें बिक्री ऑर्डर"));
check("business data untouched", () =>
  assert.equal(translateText("Sharma Auto Components 500 kg", "hi"), "Sharma Auto Components 500 kg"));
check("item names untouched", () =>
  assert.equal(translateText("Axle Shaft (Machined)", "hi"), "Axle Shaft (Machined)"));
check("numbers untouched", () => assert.equal(translateText("₹9,999", "hi"), "₹9,999"));
check("every entry has hindi", () => {
  for (const [k, v] of Object.entries(DICT)) assert.ok(v.hi, `missing hindi for ${k}`);
});
check("every screen label has hindi and punjabi", () => {
  for (const [k, v] of Object.entries(LABEL_ENTRIES)) assert.ok(v.hi && v.pa, `missing for ${k}`);
});
check("no emoji in dictionary", () => {
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  for (const [k, v] of Object.entries(DICT)) {
    assert.ok(!emoji.test(k) && !emoji.test(v.hi) && !emoji.test(v.pa || ""), `emoji in ${k}`);
  }
});

console.log(`i18n: ${pass} pass`);
