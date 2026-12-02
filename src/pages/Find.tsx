/* ---------- Find in your notes ----------
   The designer's page of 2026-11-26 (findPage() in its 67-find.js), at #/find (every lecture) and #/find/<course id>:
   the notes, their explanations, the topic titles and what was said, for one course or all of them, on the server
   (features/find.ts, GET /search?find=1). Results are grouped by lecture, newest first, at most 6 places each; the
   words found are marked, Simplified and Traditional alike (lib/find.ts). A result opens the lecture at that place: the
   note marked, the topic open, or the transcript at that line; "more in this lecture" opens its transcript search. */
import type { NoteHit } from "../types";
import { fmt, plural } from "../lib/helpers";
import { S, course, lecture, meta, setPendingPlace, setPendingPoint, setPendingPos } from "../state/app";
import { loc, t } from "../i18n";
import { zhScript } from "../i18n/zhScript";
import { fd, findInput } from "../features/find";
import { findMarks, findNorm, findWords, PER_LECTURE } from "../lib/find";
import { Shell, Problem } from "../ui/Shell";
import { Hal } from "../ui/icons";
import { css } from "../ui/css";

/* The lectures a search looks through: those with notes. */
export const findable = (scope: string) => S.lectures.filter(l => (!scope || l.course === scope) && l.status !== "processing" && l.status !== "recording" && l.status !== "failed");

const Mk = ({ text, words }: { text: string; words: string[] }) => <>{findMarks(text, words).map(([s, on], i) => on ? <mark key={i}>{s}</mark> : s)}</>;

/* Where a result opens: the note (marked and in view), the topic, or the transcript at that line. */
function open(h: NoteHit) { setPendingPos(h.t != null ? +h.t : 0);
  if (h.kind === "topic") setPendingPlace({ sec: h.section }); else if (h.kind === "said") setPendingPlace({ said: h.t ?? 0 }); else setPendingPoint(h); }

/* Not found, or the server could not search: a card like the other pages' notices, with Hal. */
const Notice = ({ h, p, notr, mood }: { h: string; p: string; notr?: boolean; mood: "plain" | "sad" }) => <div className="card" style={css("padding:22px 24px;display:flex;gap:16px;align-items:center")}><Hal size={44} mood={mood} /><div className="grow"><h3>{t(h)}</h3><p className="muted" style={css("margin-top:6px")} data-notr={notr ? "" : undefined}>{notr ? p : t(p)}</p></div></div>;

function Results() {
  const q = fd.q.trim(); if (!q) return <p className="muted">{t("Type a word or two: a concept, a name, something the lecturer said.")}</p>;
  const r = fd.res && fd.resScope === fd.scope ? fd.res : null;
  if (!r) return fd.err && !fd.busy ? <Notice h="The notes could not be searched just now" p={fd.err} notr mood="sad" /> : <p className="muted">{t("Looking through your notes")}</p>;
  const words = findWords(fd.resQ);
  /* A server that sent no lectures list (an older one): the lectures in the order of their results. */
  const ls = r.lectures || [...new Set(r.results.map(h => h.lecture))].map(id => ({ lecture: id, n: r.results.filter(h => h.lecture === id).length }));
  const groups = ls.map(x => ({ l: lecture(x.lecture), n: x.n, hits: r.results.filter(h => h.lecture === x.lecture) })).filter(g => g.l);
  if (!groups.length) return <Notice h="Nothing found" p="Try a shorter word, or one the lecturer would have said out loud." mood="plain" />;
  const n = groups.reduce((a, g) => a + g.n, 0), hans = zhScript() === "hans";
  return <><p className="small muted num" style={css("margin-bottom:12px")} data-notr="">{loc(plural(n, "place") + " in " + plural(groups.length, "lecture"), groups.length + " 堂課，共 " + n + " 處")}</p>
    {groups.map(g => { const l = g.l!, c = course(l.course), href = "#/lecture/" + encodeURIComponent(l.id), more = g.n - Math.min(g.hits.length, PER_LECTURE);
      return <section key={l.id} className="card findlec"><h3 data-notr=""><a href={href}><Mk text={l.title} words={words} /></a></h3><p className="small muted" style={css("margin:4px 0 8px")} data-notr="">{t(meta(l, fd.scope ? undefined : c))}</p>
        {g.hits.slice(0, PER_LECTURE).map((h, i) => { const tr = h.kind === "note" ? (hans ? h.zhHans || h.zhHant : h.zhHant || h.zhHans) || "" : "", showTr = !!tr && findNorm(tr) !== findNorm(h.text) && words.some(w => findNorm(tr).includes(w));
          return <a key={i} className="seg-line" data-notr="" href={href} onClick={() => open(h)}><span className="ts">{h.t != null ? fmt(h.t) : ""}</span>
            <span><span className={"tag " + (h.kind === "said" ? "grey" : h.kind === "topic" ? "amber" : "")}>{t(h.kind === "said" ? "Said" : h.kind === "topic" ? "Topic" : h.mine ? "Your note" : "Note")}</span> <Mk text={h.text} words={words} />{showTr ? <span className="zh" lang={hans ? "zh-Hans" : "zh-Hant"}><Mk text={tr} words={words} /></span> : null}</span></a>; })}
        {more > 0 ? <p className="small" style={css("margin-top:8px")}><a className="ts" data-act="findmore" href={href} onClick={() => setPendingPlace({ tq: fd.resQ })} data-notr="">{loc("＋ " + more + " more in this lecture", "這堂課還有 " + more + " 處")}</a></p> : null}</section>; })}
    {r.more ? <p className="small muted" style={css("margin-top:14px")}>{t("Only the newest 80 lectures with a match are shown. Add a word to narrow it down.")}</p> : null}</>;
}

/* The page in the look before the Studio redesign: the crumb (Home, the course when there is one, then the page as the
   sidebar names it), the heading with what it looks through under it, the box, then a card for each lecture. */
export function Find({ scope }: { scope: string }) {
  const c = scope ? course(scope) : null; if (scope && !c) return <Shell active="courses"><Problem title="This course does not exist" text="It may have been removed." /></Shell>;
  const n = findable(scope).length;
  return <Shell active={c ? c.id : "find"}>
    <div className="crumb"><a href="#/home">{t("Home")}</a>{c ? <>{t(" / ")}<a href={"#/course/" + encodeURIComponent(c.id)}>{c.code}</a></> : null}{t(" / Find in your notes")}</div>
    <div className="page-h"><div><h1>{t("Find in your notes")}</h1><p className="muted" style={css("margin-top:6px")} data-notr="">{c ? loc("Looks through the notes and the transcript of " + plural(n, "lecture") + " in " + c.code + ".", "在 " + c.code + " 的 " + n + " 堂課的筆記和原文裡找。") : loc("Looks through the notes and the transcript of all " + plural(n, "lecture") + ".", "在全部 " + n + " 堂課的筆記和原文裡找。")}</p></div></div>
    <input id="findq" className="search" style={css("width:100%;max-width:520px;margin-bottom:20px")} type="search" autoComplete="off" aria-label={t("Find in your notes")} placeholder={t("For example: elasticity, midterm, 比较优势")} defaultValue={fd.q} onChange={e => findInput(e.currentTarget.value)} />
    <div id="findRes" aria-live="polite"><Results /></div>
  </Shell>;
}
