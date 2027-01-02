"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { PRACTICE, type PracticeFrame } from "@/lib/practice";
import { findTarget, typeInto } from "@/lib/training/find";
import type { Act, T } from "@/lib/training/types";
import type { Lang } from "@/lib/i18n-core";
import { Say, pick } from "@/components/TrainingText";

const U = {
  watch: ["Show me", "चला कर दिखाओ", "ਚਲਾ ਕੇ ਦਿਖਾਓ"], self: ["Let me do it", "मैं खुद करूँगा", "ਮੈਂ ਆਪ ਕਰਾਂਗਾ"],
  safe: ["This is a practice factory. Press anything, your real data does not change.", "यह अभ्यास वाली फैक्ट्री है। कुछ भी दबाएँ, आपका असली डेटा नहीं बदलेगा।", "ਇਹ ਅਭਿਆਸ ਵਾਲੀ ਫੈਕਟਰੀ ਹੈ। ਕੁਝ ਵੀ ਦਬਾਓ, ਤੁਹਾਡਾ ਅਸਲੀ ਡਾਟਾ ਨਹੀਂ ਬਦਲੇਗਾ।"],
  opening: ["Opening the practice factory…", "अभ्यास फैक्ट्री खुल रही है…", "ਅਭਿਆਸ ਫੈਕਟਰੀ ਖੁੱਲ੍ਹ ਰਹੀ ਹੈ…"],
  pause: ["Pause", "रोकें", "ਰੋਕੋ"], play: ["Continue", "आगे चलाएँ", "ਅੱਗੇ ਚਲਾਓ"], next: ["Next", "आगे", "ਅੱਗੇ"], again: ["Start again", "फिर से शुरू", "ਮੁੜ ਸ਼ੁਰੂ"],
  yours: ["Now you do it in the picture above.", "अब ऊपर की स्क्रीन में आप करें।", "ਹੁਣ ਉੱਪਰ ਵਾਲੀ ਸਕ੍ਰੀਨ ਵਿੱਚ ਤੁਸੀਂ ਕਰੋ।"],
  forme: ["Do this step for me", "यह काम आप कर दो", "ਇਹ ਕੰਮ ਤੁਸੀਂ ਕਰ ਦਿਓ"], done: ["Done. This is the result.", "हो गया। यही नतीजा है।", "ਹੋ ਗਿਆ। ਇਹੀ ਨਤੀਜਾ ਹੈ।"],
  missing: ["This is not on the screen right now. Press Next or start again.", "यह अभी स्क्रीन पर नहीं है। आगे दबाएँ या फिर से शुरू करें।", "ਇਹ ਹੁਣੇ ਸਕ੍ਰੀਨ 'ਤੇ ਨਹੀਂ ਹੈ। ਅੱਗੇ ਦਬਾਓ ਜਾਂ ਮੁੜ ਸ਼ੁਰੂ ਕਰੋ।"],
  eg: ["Example", "उदाहरण", "ਉਦਾਹਰਣ"],
} satisfies Record<string, T>;

type Mode = "watch" | "self";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Asli software practice frame mein; guide khud chalata hai ya user se karwata hai. */
export default function TrainingPlayer({ acts, lang, onDone }: { acts: Act[]; lang: Lang; onDone: () => void }) {
  const [mode, setMode] = useState<Mode | null>(null), [run, setRun] = useState(0);
  const [i, setI] = useState(0), [paused, setPaused] = useState(false), [missing, setMissing] = useState(false), [finished, setFinished] = useState(false), [opened, setOpened] = useState(false);
  const [spot, setSpot] = useState<{ x: number; y: number; w: number; h: number } | null>(null), [press, setPress] = useState(false);
  const box = useRef<HTMLDivElement>(null), frame = useRef<HTMLIFrameElement>(null), pausedRef = useRef(false), skip = useRef(false), help = useRef(false);
  const [width, setWidth] = useState(0);
  pausedRef.current = paused;
  const quick = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("fast"); // sirf jaanch ke liye

  useEffect(() => {
    if (!box.current) return;
    const o = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    o.observe(box.current); return () => o.disconnect();
  }, []);
  const phone = width > 0 && width < 620, fw = phone ? width : 1180, fh = phone ? 540 : 730, scale = phone ? 1 : width / fw;

  const start = useCallback((m: Mode) => { setMode(m); setRun((r) => r + 1); setI(0); setFinished(false); setMissing(false); setPaused(false); setOpened(false); setSpot(null); }, []);
  useEffect(() => { if (finished) onDone(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [finished]);

  useEffect(() => {
    if (!mode) return;
    let alive = true, find = "", timer = 0;
    const win = () => frame.current?.contentWindow as PracticeFrame | null;
    const target = () => { try { const w = win(); return w && find ? findTarget(w, find) : null; } catch { return null; } };
    const place = () => {
      const el = target(), w = win(); if (!el || !w) return setSpot(null);
      const r = el.getBoundingClientRect(), y = Math.max(4, r.top - 5), x = Math.max(4, r.left - 5);
      setSpot({ x, y, w: Math.min(w.innerWidth - x - 4, r.right + 5 - x), h: Math.max(0, Math.min(w.innerHeight - y - 4, r.bottom + 5 - y)) });
    };
    const until = async (ok: () => unknown, ms: number) => { for (let t = 0; alive && t < ms; t += 80) { const v = ok(); if (v) return v; await sleep(80); } return null; };
    const rest = async (ms: number) => { for (let t = 0; alive && !skip.current && (t < ms || pausedRef.current); t += 60) await sleep(60); };
    const perform = async (a: Act) => {
      const el = target(), w = win(); if (!el || !w) return;
      if (a.act === "fill") { if (!typeInto(w, el, a.value ?? "") && quick) window.dispatchEvent(new CustomEvent("training-missing", { detail: `${a.find}=${a.value}` })); }
      else if (a.act === "click") {
        setPress(true); await sleep(quick ? 0 : 260); setPress(false);
        const burger = el.classList.contains("hamburger"); el.click();
        if (burger) { await until(() => { const l = target(); return l && !l.classList.contains("hamburger"); }, 2000); await sleep(quick ? 50 : 700); target()?.click(); }
      }
    };
    /** User ka apna kaam: dabana ho to dabte hi, bharna ho to box badalte hi aage ka button. */
    const byUser = (a: Act, next?: Act) => new Promise<boolean>((done) => {
      const doc = win()?.document; if (!doc) return done(false);
      const check = window.setInterval(() => { if (!alive || skip.current || help.current) end(false); }, 80);
      const clicked = (e: Event) => {
        const el = target(), at = e.target as Node;
        if (a.act === "click") { if (el && !el.classList.contains("hamburger") && el.contains(at)) window.setTimeout(() => end(false), 50); return; }
        // Box bharkar seedha agla button daba diya: dono kadam ho gaye.
        const w = win(), then = w && next?.act === "click" ? findTarget(w, next.find) : null;
        if (then?.contains(at)) window.setTimeout(() => end(true), 50);
      };
      const end = (both: boolean) => { window.clearInterval(check); doc.removeEventListener("click", clicked, true); done(both); };
      doc.addEventListener("click", clicked, true);
    });
    (async () => {
      if (!await until(() => win()?.madsunReady && win()?.document.querySelector("main h1"), 30000)) return;
      setOpened(true); timer = window.setInterval(place, 120);
      for (let n = 0; alive && n < acts.length; n++) {
        const a = acts[n]; find = a.find; skip.current = help.current = false; setI(n); setMissing(false);
        const el = await until(target, 15000) as HTMLElement | null;
        if (!alive) return;
        if (!el) { setMissing(true); find = ""; setSpot(null); if (quick) { window.dispatchEvent(new CustomEvent("training-missing", { detail: a.find })); continue; } await rest(1e9); continue; }
        el.scrollIntoView(); place();
        if (mode === "self") { if (await byUser(a, acts[n + 1])) n++; if (help.current) await perform(a); }
        else { await rest(quick ? 30 : 1100 + pick(a.say, lang).length * 42); if (alive) await perform(a); }
        // Menu dabane ke baad naya page sach mein khulne tak ruko, warna agla kadam purane page par chal jaata hai.
        if (a.act === "click" && a.find.startsWith("nav:")) await until(() => win()?.location.pathname === a.find.slice(4), 15000);
        await sleep(quick ? 120 : a.act ? 550 : 150);
      }
      if (alive) setFinished(true);
    })();
    return () => { alive = false; window.clearInterval(timer); };
    // Bhasha beech mein badle to guide wahin se chalta rahe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, mode]);

  const a = acts[i], u = (k: keyof typeof U) => pick(U[k], lang);
  return (
    <div className="train-player" data-no-translate data-state={finished ? "finished" : missing ? "missing" : mode ? "running" : "idle"} data-step={i}>
      <div className="train-screen" ref={box} style={{ height: mode ? fh * scale || undefined : undefined }}>
        {!mode ? <div className="train-poster">
          <ol>{acts.map((x, n) => <li key={n}><Say t={x.say} lang={lang} /></li>)}</ol>
          <div className="flex"><button className="btn" onClick={() => start("watch")}>{u("watch")}</button>
            <button className="btn btn-ghost" onClick={() => start("self")}>{u("self")}</button></div>
          <p className="muted">{u("safe")}</p></div>
        : <>
          <iframe key={run} ref={frame} name={PRACTICE} src="/" title="Practice" style={{ width: fw, height: fh, transform: `scale(${scale})` }} />
          <div className={`train-cover${mode === "watch" && !finished ? " train-lock" : ""}`}>
            {!opened && <div className="train-opening">{u("opening")}</div>}
            {opened && spot && !finished && <>
              <div className="train-spot" style={{ left: spot.x * scale, top: spot.y * scale, width: spot.w * scale, height: spot.h * scale }} />
              {mode === "watch" && <svg className={`train-hand${press ? " train-press" : ""}`} viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"
                style={{ left: (spot.x + Math.min(spot.w / 2, 260)) * scale, top: (spot.y + Math.min(spot.h / 2, 60)) * scale }}>
                <path d="M5 2l14 11-6.5 1L16 21l-3 1.3-3.3-7L5 19z" fill="#fff" stroke="#0a2e4f" strokeWidth="1.6" strokeLinejoin="round" /></svg>}</>}
          </div></>}
      </div>
      {mode && <div className="train-bar">
        <div className="train-dots" aria-hidden="true">{acts.map((_, n) => <i key={n} className={finished || n < i ? "on" : n === i ? "now" : ""} />)}</div>
        <p className="train-say" aria-live="polite">{finished ? u("done") : missing ? u("missing") : <><b>{i + 1}/{acts.length}</b> <Say t={a.say} lang={lang} /></>}</p>
        {mode === "self" && !finished && a.act && <p className="muted">{u("yours")}{a.act === "fill" && !/^[#+]/.test(a.value ?? "") ? ` ${u("eg")}: ${a.value}` : ""}</p>}
        <div className="flex">
          {!finished && mode === "watch" && !missing && <button className="btn btn-sm btn-ghost" onClick={() => setPaused((p) => !p)}>{u(paused ? "play" : "pause")}</button>}
          {!finished && (mode === "watch" || missing || a.act !== "click") && <button className="btn btn-sm" onClick={() => { setPaused(false); skip.current = true; }}>{u("next")}</button>}
          {!finished && mode === "self" && a.act && !missing && <button className="btn btn-sm btn-ghost" onClick={() => { help.current = true; }}>{u("forme")}</button>}
          <button className="btn btn-sm btn-ghost" onClick={() => start(mode)}>{u("again")}</button>
          {(finished || mode === "watch") && <button className={`btn btn-sm ${finished && mode === "watch" ? "" : "btn-ghost"}`} onClick={() => start(mode === "watch" ? "self" : "watch")}>{u(mode === "watch" ? "self" : "watch")}</button>}
        </div>
        <p className="muted train-safe">{u("safe")}</p>
      </div>}
    </div>);
}
