"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useStore } from "@/lib/store";
import { LANGS, translateText } from "@/lib/i18n-core";
import { useLang } from "@/components/LanguageProvider";
import NavIcon from "@/components/NavIcon";
import TrainingPlayer from "@/components/TrainingPlayer";
import { Say, pick } from "@/components/TrainingText";
import { GROUPS, modulesFor } from "@/lib/training";
import { lessonActs, type T } from "@/lib/training/types";
import { GUIDES, PATHS, WORKFLOW } from "@/lib/training/basics";

const U = {
  title: ["Help and Training Center", "सहायता और ट्रेनिंग सेंटर", "ਮਦਦ ਅਤੇ ਟ੍ਰੇਨਿੰਗ ਸੈਂਟਰ"],
  sub: ["See how each screen works, then do it yourself in the practice factory.", "देखें हर स्क्रीन कैसे चलती है, फिर अभ्यास फैक्ट्री में खुद करें।", "ਦੇਖੋ ਹਰ ਸਕ੍ਰੀਨ ਕਿਵੇਂ ਚੱਲਦੀ ਹੈ, ਫਿਰ ਅਭਿਆਸ ਫੈਕਟਰੀ ਵਿੱਚ ਆਪ ਕਰੋ।"],
  start: ["Start here", "यहाँ से शुरू करें", "ਇੱਥੋਂ ਸ਼ੁਰੂ ਕਰੋ"], all: ["All screens", "सभी स्क्रीन", "ਸਾਰੀਆਂ ਸਕ੍ਰੀਨਾਂ"], rules: ["Rules and starting live", "नियम और असली शुरुआत", "ਨਿਯਮ ਅਤੇ ਅਸਲੀ ਸ਼ੁਰੂਆਤ"],
  find: ["Search: stock, invoice, wages…", "खोजें: स्टॉक, इनवॉइस, मज़दूरी…", "ਲੱਭੋ: ਸਟਾਕ, ਇਨਵੌਇਸ, ਮਜ਼ਦੂਰੀ…"], none: ["Nothing found. Try another word.", "कुछ नहीं मिला। दूसरा शब्द लिखें।", "ਕੁਝ ਨਹੀਂ ਮਿਲਿਆ। ਹੋਰ ਸ਼ਬਦ ਲਿਖੋ।"],
  path: ["Your first lessons", "आपके पहले पाठ", "ਤੁਹਾਡੇ ਪਹਿਲੇ ਪਾਠ"], flow: ["How work moves in the factory", "फैक्ट्री में काम कैसे चलता है", "ਫੈਕਟਰੀ ਵਿੱਚ ਕੰਮ ਕਿਵੇਂ ਚੱਲਦਾ ਹੈ"],
  flowSub: ["Press any step to learn it.", "सीखने के लिए कोई भी कदम दबाएँ।", "ਸਿੱਖਣ ਲਈ ਕੋਈ ਵੀ ਕਦਮ ਦਬਾਓ।"],
  learnt: ["learnt", "सीखे", "ਸਿੱਖੇ"], back: ["All screens", "सभी स्क्रीन", "ਸਾਰੀਆਂ ਸਕ੍ਰੀਨਾਂ"], open: ["Open the real screen", "असली स्क्रीन खोलें", "ਅਸਲੀ ਸਕ੍ਰੀਨ ਖੋਲ੍ਹੋ"],
  what: ["What it is", "यह क्या है", "ਇਹ ਕੀ ਹੈ"], gain: ["What you gain", "आपको क्या फायदा", "ਤੁਹਾਨੂੰ ਕੀ ਫ਼ਾਇਦਾ"], eg: ["Example", "उदाहरण", "ਉਦਾਹਰਣ"],
  see: ["See it work", "चलता हुआ देखें", "ਚੱਲਦਾ ਹੋਇਆ ਦੇਖੋ"], next: ["Next lesson", "अगला पाठ", "ਅਗਲਾ ਪਾਠ"], parts: ["In this screen", "इस स्क्रीन में", "ਇਸ ਸਕ੍ਰੀਨ ਵਿੱਚ"],
} satisfies Record<string, T>;

export default function HelpPage() { return <Suspense><Help /></Suspense>; }

function Help() {
  const { user, role } = useStore(), { lang, setLang } = useLang(), q = useSearchParams(), router = useRouter();
  const u = (k: keyof typeof U) => pick(U[k], lang), name = (t: string) => translateText(t, lang);
  const mods = useMemo(() => modulesFor(role), [role]);
  const mod = mods.find((m) => m.id === q.get("m")), tab = q.get("tab") ?? "start";
  const lesson = mod && (mod.lessons.find((l) => l.id === q.get("l")) ?? mod.lessons[0]);

  const key = `madsun-learnt-${user?.id ?? ""}`;
  const [learnt, setLearnt] = useState<string[]>([]), [search, setSearch] = useState("");
  useEffect(() => { try { setLearnt(JSON.parse(localStorage.getItem(key) ?? "[]")); } catch { /* private mode */ } }, [key]);
  const learn = (id: string) => setLearnt((old) => {
    if (old.includes(id)) return old;
    const now = [...old, id]; try { localStorage.setItem(key, JSON.stringify(now)); } catch { /* private mode */ } return now; });
  const count = (m: (typeof mods)[number]) => m.lessons.filter((l) => learnt.includes(`${m.id}/${l.id}`)).length;
  const total = mods.reduce((n, m) => n + m.lessons.length, 0), got = mods.reduce((n, m) => n + count(m), 0);

  const langs = <div className="train-langs" role="group" aria-label="Language">{LANGS.map((l) =>
    <button key={l.id} type="button" className={lang === l.id ? "on" : ""} aria-pressed={lang === l.id} onClick={() => setLang(l.id)}>{l.label}</button>)}</div>;

  if (mod && lesson) {
    const at = mod.lessons.indexOf(lesson), after = mod.lessons[at + 1], nextMod = mods[mods.indexOf(mod) + 1];
    const nextHref = after ? `/help?m=${mod.id}&l=${after.id}` : nextMod ? `/help?m=${nextMod.id}` : "";
    return (
      <div className="train" data-no-translate>
        <div className="train-head"><Link href="/help?tab=all">← {u("back")}</Link>{langs}</div>
        <h1 className="train-h1"><NavIcon name={mod.icon} />{name(mod.title)}</h1>
        <p className="sub">{pick(mod.intro, lang)}</p>
        <ol className="train-flow">{mod.flow.map((f, n) => <li key={n}><span>{n + 1}</span>{pick(f, lang)}</li>)}</ol>
        <div className="train-body">
          <nav className="card train-list" aria-label={u("parts")}><h2>{u("parts")}</h2>{mod.lessons.map((l) =>
            <Link key={l.id} href={`/help?m=${mod.id}&l=${l.id}`} scroll={false} className={l === lesson ? "on" : ""} aria-current={l === lesson ? "true" : undefined}>
              <i className={learnt.includes(`${mod.id}/${l.id}`) ? "ok" : ""} aria-hidden="true" />{pick(l.title, lang)}</Link>)}</nav>
          <article className="card train-lesson">
            <h2>{pick(lesson.title, lang)}</h2>
            <p className="train-what">{pick(lesson.what, lang)}</p>
            <div className="train-why"><div><h3>{u("gain")}</h3><p>{pick(lesson.gain, lang)}</p></div><div><h3>{u("eg")}</h3><p>{pick(lesson.eg, lang)}</p></div></div>
            <h3>{u("see")}</h3>
            <TrainingPlayer key={`${mod.id}/${lesson.id}`} acts={lessonActs(mod, lesson)} lang={lang} onDone={() => learn(`${mod.id}/${lesson.id}`)} />
            <div className="flex mt"><Link className="btn btn-ghost" href={mod.href}>{u("open")}</Link>
              {nextHref && <Link className="btn" href={nextHref}>{u("next")}: {after ? pick(after.title, lang) : name(nextMod.title)}</Link>}</div>
          </article>
        </div>
      </div>);
  }

  const words = search.trim().toLowerCase();
  const hits = words ? mods.flatMap((m) => m.lessons.filter((l) => [m.title, name(m.title), ...l.title, ...l.what].join(" ").toLowerCase().includes(words)).map((l) => [m, l] as const)) : [];
  const path = PATHS[role].flatMap((id) => { const [a, b] = id.split("/"), m = mods.find((x) => x.id === a), l = m?.lessons.find((x) => x.id === b); return m && l ? [{ id, m, l }] : []; });
  return (
    <div className="train" data-no-translate>
      <div className="train-head"><h1>{u("title")}</h1>{langs}</div>
      <p className="sub">{u("sub")}</p>
      <div className="train-tools">
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={u("find")} aria-label={u("find")} />
        <div className="train-progress"><span style={{ width: `${total ? (got / total) * 100 : 0}%` }} /><b>{got}/{total} {u("learnt")}</b></div>
      </div>
      {words ? <section className="card train-hits">{hits.length ? hits.map(([m, l]) =>
        <Link key={m.id + l.id} href={`/help?m=${m.id}&l=${l.id}`}><NavIcon name={m.icon} /><span><b>{pick(l.title, lang)}</b><small>{name(m.title)}</small></span></Link>) : <p className="muted">{u("none")}</p>}</section>
      : <>
        <div className="tabs" role="group">{(["start", "all", "rules"] as const).map((t) =>
          <button key={t} type="button" className={`tab ${tab === t ? "tab-active" : ""}`} aria-pressed={tab === t} onClick={() => router.replace(t === "start" ? "/help" : `/help?tab=${t}`, { scroll: false })}>{u(t)}</button>)}</div>
        {tab === "start" && <>
          <section className="card"><h2>{u("path")}</h2>
            <ol className="train-path">{path.map(({ id, m, l }, n) => <li key={id}><Link href={`/help?m=${m.id}&l=${l.id}`} className={learnt.includes(id) ? "ok" : ""}>
              <i aria-hidden="true">{learnt.includes(id) ? "✓" : n + 1}</i><span><b>{pick(l.title, lang)}</b><small>{name(m.title)}</small></span></Link></li>)}</ol></section>
          <section className="card mt"><h2>{u("flow")}</h2><p className="muted">{u("flowSub")}</p>
            <ol className="train-work">{WORKFLOW.map(([id, t, out]) => { const m = mods.find((x) => x.id === id), body = <><NavIcon name={m?.icon ?? "doc"} /><b>{pick(t, lang)}</b><small>{pick(out, lang)}</small></>;
              return <li key={id}>{m ? <Link href={`/help?m=${id}`}>{body}</Link> : <div>{body}</div>}</li>; })}</ol></section></>}
        {tab === "all" && GROUPS.map(([g, t]) => { const list = mods.filter((m) => m.group === g); return list.length ? <section key={g} className="train-group"><h2>{pick(t, lang)}</h2>
          <div className="train-cards">{list.map((m) => <Link key={m.id} href={`/help?m=${m.id}`} className="card train-card"><NavIcon name={m.icon} /><b>{name(m.title)}</b><p>{pick(m.intro, lang)}</p>
            <div className="train-progress"><span style={{ width: `${(count(m) / m.lessons.length) * 100}%` }} /><b>{count(m)}/{m.lessons.length} {u("learnt")}</b></div></Link>)}</div></section> : null; })}
        {tab === "rules" && <div className="help-grid">{GUIDES.filter((g) => !g.roles || g.roles.includes(role)).map((g, n) => <section key={n} className="card help-card"><h2>{pick(g.title, lang)}</h2>
          <ol>{g.points.map((p, i) => <li key={i}><Say t={p} lang={lang} /></li>)}</ol></section>)}</div>}
      </>}
    </div>);
}
