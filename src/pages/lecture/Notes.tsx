/* Notes tab: the lecture in short (detail.summary, when the notes have one), the topics, exam alerts, then the points
   grouped by topic. With notes2 (features/notes/edit.ts) and Edit notes on, the topic titles and the lines of "In short"
   are edited in place too, a new note is written in place, and the class notes typed while recording can be put into
   the notes. A filter that leaves nothing says so ("Nothing to show with this filter.", as on main). */
import { useLayoutEffect } from "react";
import type { Detail } from "../../types";
import { PALETTE, fmt, plural } from "../../lib/helpers";
import { cur, state } from "../../state/app";
import { lineAt, marksOf } from "../../features/marks";
import { store } from "../../lib/store";
import { addNote, addSumLine, commitActive, inPlace, isNew, markToNote, sweepNotes } from "../../features/notes/edit";
import { loc, t } from "../../i18n";
import { css } from "../../ui/css";
import { fx } from "../../ui/Fx";
import { isFiling } from "../../features/notes/watch";
import { Point, Tools, edAttrs, edHtml, edPlain, hasSlides } from "./parts";
import { bump } from "../../lib/bus";
import { addPoint, feedbackModal, jump, pickSlides, setTab } from "./actions";

const toggleSec = (i: number) => { commitActive(); if (state.closed.has(i)) state.closed.delete(i); else state.closed.add(i); bump(); };
const collapseAll = (d: Detail) => { commitActive(); state.closed = state.closed.size ? new Set() : new Set(d.sections.map((_, i) => i)); bump(); };
/* "Your marks from class": what the student marked while recording, with the words said at that moment, and the notes
   they typed then, each with "Put it in my notes" (features/notes/edit.ts markToNote) until a note of theirs says the same.
   A time plays the recording from 15 seconds before the mark. Not on the shared page: marks are the owner's own. */
function Marks({ d }: { d: Detail }) {
  if (cur!.shared) return null;
  const ms = marksOf(d, cur!.l.id); if (!ms.length) return null;
  const mine = new Set(d.sections.flatMap(s => s.points).filter(p => p.mine).map(p => p.text));
  return <div className="card marks"><h3>{t("Your marks from class")}</h3>{ms.map((m, i) => { const s = lineAt(d.transcript, m.t), note = m.kind === "note" && m.text;
    return <div key={i} className="pt"><button className="ts" onClick={() => jump(Math.max(0, m.t - 15))} aria-label={t("Play from just before this mark")}>{fmt(m.t)}</button><div className="body"><span className={"tag " + (m.kind === "lost" ? "grey" : m.kind === "note" ? "" : "amber")}>{t(m.kind === "lost" ? "Lost me" : m.kind === "note" ? "Your note" : "Important")}</span>
      {note ? <>{" "}<b data-notr="">{m.text}</b>{d.sections.length ? mine.has(m.text!) ? <> <span className="small muted">{t("In your notes")}</span></> : <> <button className="ts noprint" data-act="marknote" onClick={() => markToNote(m.t, m.text!)}>{t("Put it in my notes")}</button></> : null}</> : s ? <>{" "}<span data-notr="">{s.text}</span></> : null}</div></div>; })}
    <p className="small muted noprint" style={css("margin-top:8px")}>{t("Tap a time to hear it again from 15 seconds before your mark.")}</p></div>;
}
const openSec = (i: number) => { commitActive(); state.closed.delete(i); bump(); const el = document.getElementById("sec-" + i); if (el) el.scrollIntoView({ block: "start", behavior: "smooth" }); };

export function Notes({ d }: { d: Detail }) {
  /* Opened from a search result: bring the point it found into view, once. */
  useLayoutEffect(() => { if (!state.goFound) return; state.goFound = false; const el = document.querySelector(".pt.found"); if (el) el.scrollIntoView({ block: "center" }); });
  const shared = cur!.shared, n2 = !shared && inPlace(), ed = !shared && state.edit;
  sweepNotes(d);
  const many = d.sections.length > 1, filter = state.onlyOff && hasSlides(d), only = filter || state.onlyKey;
  const shown = (x: { p: Detail["sections"][number]["points"][number] }) => isNew(x.p) || ((!filter || x.p.off) && (!state.onlyKey || !!x.p.star));
  const sections = d.sections.map((s, i) => { const pts = s.points.map((p, pi) => ({ p, pi })).filter(shown); if (!pts.length && !(ed && !only)) return null;
    const shut = state.closed.has(i) && (n2 || !state.edit), edt = n2 && ed;
    return <section key={i} id={"sec-" + i} className={"card nsec" + (shut ? " closed" : "")} style={css(`border-left:6px solid ${PALETTE[(i + 3) % 5]}`)}><h3>{edt ? <span data-notr="" {...edAttrs("s:" + i, "Topic title. Click to edit.", false)} {...edPlain(s.title)}></span> : <button className="sec-t" aria-expanded={!shut} onClick={() => toggleSec(i)}><span data-notr="">{s.title}</span></button>}{s.slides ? <span className="tag grey" data-notr="">{s.slides}</span> : null}{shut ? <span className="small muted num cnt">{t(plural(pts.length, "note"))}</span> : null}{edt ? <button className="ts noprint" aria-expanded={!shut} onClick={() => toggleSec(i)}>{t(shut ? "Show these notes" : "Hide these notes")}</button> : null}</h3>{shut ? null : pts.map(x => <Point key={x.pi} p={x.p} si={i} pi={x.pi} />)}{ed && !shut && !only ? <div className="pt-acts" style={css("margin-top:12px")}><button className="btn plain sm" data-act="addnote" onClick={() => n2 ? addNote(i) : addPoint(i)}>{t("Add a note")}</button></div> : null}</section>; }).filter(Boolean);
  const toc = many ? <div className="card sum"><h3>{t("Topics")}</h3><div className="chips">{d.sections.map((s, i) => <button key={i} className="chip" data-notr="" onClick={() => openSec(i)}><i style={css(`background:${PALETTE[(i + 3) % 5]}`)}></i>{s.title}{d.kind === "slides" ? null : <> <span className="num">{fmt(s.start || 0)}</span></>}</button>)}</div></div> : null;
  /* Printed too, unlike the topic chips: it is part of the notes. With notes2 and Edit notes on, each line is edited in
     place and lines can be added. */
  const sm = d.summary || [], edSum = n2 && ed;
  const brief = sm.length ? <div className="card sum brief"><h3>{t("In short")}</h3><ul data-notr="">{sm.map((x, i) => <li key={i}>{edSum ? <span {...edAttrs("m:" + i, "Summary line. Click to edit.", false)} {...edHtml(x.trim())}></span> : fx(x)}</li>)}</ul>
    {edSum ? <p className="noprint" style={css("margin-top:6px")}><button className="ts" onClick={addSumLine}>{t("＋ Add a line")}</button></p> : null}</div> : null;
  const hint = n2 && ed && !store.get("edited1") ? <p className="small muted noprint hint">{t("Click any note to change it. Enter adds a note below it. The star marks a key point. Changes save by themselves.")}</p> : null;
  return <>{brief}{toc}<Marks d={d} /><Tools d={d} save />{hint}{many ? <div className="tools" style={css("margin-top:-6px")}><button className="ts" data-act="collapse" onClick={() => collapseAll(d)}>{t(state.closed.size ? "Expand all topics" : "Collapse all topics")}</button></div> : null}{d.alerts.map((a, i) => <div key={i} className="alert"><span className="tag amber">{t(a.kind)}</span><span data-notr="">{a.text}</span><button className="ts" onClick={() => jump(+a.t)}>{fmt(a.t)}</button></div>)}<div style={css("height:10px")}></div>
    {sections.length ? sections : <p className="muted">{t(d.sections.some(s => s.points.length) ? "Nothing to show with this filter." : "No notes in this lecture.")}</p>}{shared ? null : <NextStep d={d} />}{shared || d.slides.length || isFiling(cur!.l.id) ? null : <p className="small muted noprint" style={css("margin-top:18px")}>{t("No slides for this lecture yet. ")}<button className="ts" style={css("font-size:inherit")} onClick={pickSlides}>{t("Add slides")}</button></p>}{shared ? null : <p className="small muted noprint" style={css("margin-top:18px")}>{t("Something wrong in these notes? ")}<button className="ts" style={css("font-size:inherit")} onClick={feedbackModal}>{t("Tell us")}</button></p>}</>;
}

/* At the end of the student's own notes (4 notes or more), a nudge to the quiz and the flashcards: testing yourself
   does more for memory than reading again. From the designer's 2026-11-26 round; not on the shared page or in print. */
function NextStep({ d }: { d: Detail }) {
  const q = d.quiz.length, c = d.flashcards.length;
  if (d.sections.reduce((n, s) => n + s.points.length, 0) < 4 || !(q || c)) return null;
  return <div className="card noprint" id="nextstep" style={css("margin-top:18px")}><b>{t("Read it? Now see what stayed.")}</b>
    <p className="small muted" style={css("margin:4px 0 12px")}>{t("Testing yourself after reading does more for your memory than reading the notes again.")}</p>
    <div style={css("display:flex;gap:10px;flex-wrap:wrap")}>{q ? <button className="btn sm" data-act="toquiz" onClick={() => setTab("quiz")}>{loc("Take the " + q + "-question quiz", "做 " + q + " 題小測", "做 " + q + " 题小测")}</button> : null}
      {c ? <button className="btn plain sm" data-act="tocards" onClick={() => setTab("cards")}>{loc("Go through " + plural(c, "flashcard"), "翻一遍 " + c + " 張閃卡", "翻一遍 " + c + " 张闪卡")}</button> : null}</div></div>;
}
