/* Notes tab, laid out as in the Studio design of 2026-11-25 (lectureBody() in its 50-lecture.js): exam alerts, the lecture
   in short and its topics, the student's marks from class, the tool row, then each topic as a pair: a card for the topic
   (which slides, how many notes; it stays at the top while its notes scroll by on a desktop) and its notes beside it. */
import { useLayoutEffect } from "react";
import type { Detail } from "../../types";
import { fmt, pad2, plural } from "../../lib/helpers";
import { cur, state } from "../../state/app";
import { lineAt, marksOf } from "../../features/marks";
import { loc, t } from "../../i18n";
import { fx } from "../../ui/Fx";
import { isFiling } from "../../features/notes/watch";
import { Note, Tools, hasSlides } from "./parts";
import { bump } from "../../lib/bus";
import { addPoint, feedbackModal, jump, pickSlides, setTab } from "./actions";

const toTab = (k: "quiz" | "cards") => { setTab(k); window.scrollTo(0, 0); };

const toggleSec = (i: number) => { if (state.closed.has(i)) state.closed.delete(i); else state.closed.add(i); bump(); };
const collapseAll = (d: Detail) => { state.closed = state.closed.size ? new Set() : new Set(d.sections.map((_, i) => i)); bump(); };
const openSec = (i: number) => { state.closed.delete(i); bump(); const el = document.getElementById("sec-" + i); if (el) el.scrollIntoView({ block: "start", behavior: "smooth" }); };

/* "Your marks from class": what the student marked while recording, with the words said at that moment. A time plays
   the recording from 15 seconds before the mark. Not on the shared page: marks are the owner's own. */
function Marks({ d }: { d: Detail }) {
  if (cur!.shared) return null;
  const ms = marksOf(d, cur!.l.id); if (!ms.length) return null;
  return <div className="marks"><h3>{t("Your marks from class")}</h3>{ms.map((m, i) => { const s = lineAt(d.transcript, m.t);
    return <div key={i} className="markline"><button className="ts" data-notr="" onClick={() => jump(Math.max(0, m.t - 15))} aria-label={t("Play from just before this mark")}>{fmt(m.t)}</button><div><span className={"tag " + (m.kind === "lost" ? "grey" : "amber")}>{t(m.kind === "lost" ? "Lost me" : "Important")}</span>{s ? <>{" "}<span data-notr="">{s.text}</span></> : null}</div></div>; })}
    <p className="small muted" style={{ marginTop: 8 }}>{t("Tap a time to hear it again from 15 seconds before your mark.")}</p></div>;
}

/* The lecture in a few lines (printed too: it is part of the notes), then its topics to jump to. */
function Summary({ d }: { d: Detail }) {
  const sm = d.summary || [], many = d.sections.length > 1; if (!sm.length && !many) return null;
  return <div className="sheet sum" style={{ marginTop: 22 }}>{sm.length ? <div className="brief"><h3>{t("In short")}</h3><ul data-notr="">{sm.map((x, i) => <li key={i}>{fx(x)}</li>)}</ul></div> : null}
    {many ? <><h3 className="noprint" style={sm.length ? { marginTop: 18 } : undefined}>{t("Topics")}</h3><div className="chips noprint">{d.sections.map((s, i) => <button key={i} className="chip" data-notr="" onClick={() => openSec(i)}>{s.title}{d.kind === "slides" ? null : <> <span className="num">{fmt(s.start || 0)}</span></>}</button>)}</div></> : null}</div>;
}

export function Notes({ d }: { d: Detail }) {
  /* Opened from a search result: bring the point it found into view, once. */
  useLayoutEffect(() => { if (!state.goFound) return; state.goFound = false; const el = document.querySelector(".note.found"); if (el) el.scrollIntoView({ block: "center" }); });
  const { l, c, shared } = cur!, owner = !shared, pack = d.kind === "slides", code = c ? c.code + "　/　" : "";
  const filter = state.onlyOff && hasSlides(d), pts = d.sections.flatMap(s => s.points);
  const sections = d.sections.map((s, i) => { const ps = s.points.map((p, pi) => ({ p, pi })).filter(x => !filter || x.p.off); if (!ps.length && !(owner && state.edit && !filter)) return null;
    const shut = state.closed.has(i) && !state.edit, nOff = s.points.filter(p => p.off).length;
    return <section key={i} id={"sec-" + i} className={"notegrid" + (shut ? " closed" : "")}><article className="slide"><span className="meta" data-notr="">{code + (s.slides || loc("Topic ", "主題 ") + pad2(i + 1))}</span>
      <h2><button className="sec-t" aria-expanded={!shut} onClick={() => toggleSec(i)} data-notr="">{s.title}</button></h2>
      <p className="cnt" data-notr="">{loc(plural(s.points.length, "note") + (nOff && !pack ? ", " + nOff + " not on the slides" : ""), s.points.length + " 條筆記" + (nOff && !pack ? "，其中 " + nOff + " 條簡報沒寫" : ""))}</p></article>
      <div>{shut ? null : ps.map(x => <Note key={x.pi} p={x.p} si={i} pi={x.pi} />)}{owner && state.edit && !shut && !filter ? <button className="addnote noprint" data-act="addnote" onClick={() => addPoint(i)}>{t("＋ Add a note")}</button> : null}</div></section>; }).filter(Boolean);
  const many = d.sections.length > 1;
  return <>
    {d.alerts.map((a, i) => <div key={i} className="alert"><span className="tag amber">{t(a.kind)}</span><span data-notr="">{a.text}</span><span className="acts"><button className="ts num" data-notr="" onClick={() => jump(+a.t)}>{fmt(a.t)}</button></span></div>)}
    <Summary d={d} /><Marks d={d} />
    <div style={{ marginTop: 22 }}><Tools d={d} extra={many ? <button className="ts" data-act="collapse" onClick={() => collapseAll(d)}>{t(state.closed.size ? "Expand all topics" : "Collapse all topics")}</button> : null} /></div>
    {sections.length ? sections : <p className="muted">{t(pts.length ? "Nothing to show with this filter." : "No notes in this lecture.")}</p>}
    {owner && pts.length >= 4 && (d.quiz.length || d.flashcards.length) ? <div className="sheet nextstep noprint"><div className="grow"><b>{t("Read it? Now see what stayed.")}</b><div className="small">{t("Testing yourself after reading does more for your memory than reading the notes again.")}</div></div>
      <div className="brow">{d.quiz.length ? <button className="btn sm" data-act="toquiz" onClick={() => toTab("quiz")}>{loc("Take the " + d.quiz.length + "-question quiz", "做 " + d.quiz.length + " 題小測")}</button> : null}{d.flashcards.length ? <button className="btn light sm" onClick={() => toTab("cards")}>{loc("Go through " + plural(d.flashcards.length, "flashcard"), "翻一遍 " + d.flashcards.length + " 張閃卡")}</button> : null}</div></div> : null}
    {shared || d.slides.length || isFiling(l.id) ? null : <p className="small muted noprint" style={{ marginTop: 18 }}>{t("No slides for this lecture yet. ")}<button className="ts" style={{ fontSize: "inherit" }} onClick={pickSlides}>{t("Add slides")}</button></p>}
    {shared ? null : <p className="small muted noprint" style={{ marginTop: 18 }}>{t("Something wrong in these notes? ")}<button className="ts" style={{ fontSize: "inherit" }} onClick={feedbackModal}>{t("Tell us")}</button></p>}</>;
}
