/* Pieces of the lecture page used by more than one tab: a note, the timeline and the tool row.
   A note is the Studio design's noteHtml() (50-lecture.js): an <article class="note"> with its labels, the text (.say),
   the Chinese explanation (.zh) and a foot (.nfoot) with the timestamp and, with Edit notes on, what can be done to it.
   The markup matches the design's, so that editing notes in place (the designer's 2026-11-26 round) can slot in later. */
import type { ReactNode } from "react";
import type { Detail, Point } from "../../types";
import { fmt } from "../../lib/helpers";
import { bump } from "../../lib/bus";
import { cur, state } from "../../state/app";
import { t } from "../../i18n";
import { setZhScript, zhScript, zhText } from "../../i18n/zhScript";
import { fx } from "../../ui/Fx";
import { jump, editPoint, delPoint } from "./actions";

const pack = () => !!(cur && cur.d && cur.d.kind === "slides");

/* The small labels above a note: where it came from, and whether it is the student's own. A point of a study pack made
   from the slides alone has no time: it says which slide it explains. */
function Labels({ p }: { p: Point }) { const shared = !!cur && cur.shared;
  const ls = [p.off ? <span key="o" className="labeltext said">{t(pack() ? "Worth knowing beyond the slide" : "Said in class, not on the slides")}</span> : null,
    p.mine ? <span key="m" className="labeltext mine">{t(shared ? "Added by the classmate who shared this" : "Your note")}</span> : null,
    !p.off && !p.mine && p.t == null && p.slide != null ? <span key="s" className="labeltext">{t("Slide " + p.slide)}</span> : null].filter(Boolean);
  return <div className="labels">{ls}</div>; }

/* One note. k is "topic-point", for its id. */
export function Note({ p, si, pi }: { p: Point; si: number; pi: number }) { const own = !!cur && !cur.shared, ed = own && state.edit, zh = state.zh ? zhText(p) : "";
  return <article className={"note" + (p.off ? " off" : "") + (ed ? " ed" : "") + (state.found === p ? " found flashin" : "")} id={"pt-" + si + "-" + pi} data-notr="">
    <Labels p={p} />
    <p className="say">{fx(p.text)}</p>{zh ? <p className="zh" lang={zhScript() === "hans" ? "zh-Hans" : "zh-Hant"}>{fx(zh)}</p> : null}
    <div className="nfoot"><span className="nleft">{p.t != null ? <button className="stamp" onClick={() => jump(+p.t!)} aria-label={t("Open the transcript at this time") + " " + fmt(p.t)}>{"↗　" + fmt(p.t) + "　"}<span>{t("Check the words")}</span></button> : null}</span>
      {ed ? <div className="pt-acts on noprint"><button className="ts" onClick={() => editPoint(si, pi)}>{t("Edit")}</button><button className="ts warn" onClick={() => delPoint(si, pi)}>{t("Delete")}</button></div> : null}</div></article>; }

/* The lecture as a bar, one block per topic, with orange dots where an exam or deadline was mentioned. The head is
   moved by the player without a redraw (plTick). */
export function Timeline({ d, dur, pos }: { d: Detail; dur: number | undefined; pos: number }) {
  const len = dur || 1, first = d.sections[0] ? d.sections[0].start : 0;   // the same length the player uses to move the head (plTick)
  return <><div className="tl"><div className="track"><span style={{ width: first / len * 100 + "%" }}></span>{d.sections.map((s, i) => <button key={i} className={`seg ${pos >= s.start && pos < s.end ? "on" : ""}`} style={{ width: Math.max(0, s.end - s.start) / len * 100 + "%" }} title={s.title} aria-label={s.title} data-notr="" onClick={() => jump(Number(s.points[0] && s.points[0].t != null ? s.points[0].t : s.start))}></button>)}</div>{d.alerts.map((a, i) => <button key={i} className="mk" style={{ left: a.t / len * 100 + "%" }} title={t(a.kind + " at " + fmt(a.t))} aria-label={t(a.kind + " at " + fmt(a.t))} onClick={() => jump(+a.t)}></button>)}<div className="head" style={{ left: Math.min(100, pos / len * 100) + "%" }}></div></div>
    <div className="tl-ends num"><span data-notr="">0:00</span><span>{d.sections.length ? t("One block per topic. Orange dots are exam and deadline mentions.") : ""}</span><span data-notr="">{fmt(len)}</span></div></>;
}

/* 繁 / 简, only offered when this lecture really has both forms of the explanation. */
function ZhPick({ d }: { d: Detail }) { const hans = zhScript() === "hans";
  return state.zh && d.sections.some(s => s.points.some(p => p.zhHant && p.zhHans)) ? <span className="seg2" role="group" aria-label={t("Chinese characters")}><button className={hans ? "" : "on"} aria-pressed={!hans} onClick={() => setZhScript("hant")} data-notr="">繁</button><button className={hans ? "on" : ""} aria-pressed={hans} onClick={() => setZhScript("hans")} data-notr="">简</button></span> : null; }

/* Notes on slides that can be shown alone ("Not on slides"): only when the lecture has slides. */
export const hasSlides = (d: Detail) => d.slides.length > 0;

/* 中文解釋 comes first (a core feature, on by default: retest of 2026-11-23), written in the reader's script. "Only what is
   not on the slides" only when there are slides: without them no point is "Not on slides"; never on a study pack made
   from the slides alone, where nothing is off the slides. extra: more in the same row (Collapse all topics). */
export function Tools({ d, extra }: { d: Detail; extra?: ReactNode }) { const any = d.sections.some(s => s.points.some(p => p.zhHant || p.zhHans || p.zh));
  return <div className="tools noprint">{any ? <span className={"zh-on" + (state.zh ? " on" : "")}><label><input type="checkbox" name="zh" defaultChecked={state.zh} onChange={e => { state.zh = e.currentTarget.checked; bump(); }} /><span data-notr="" lang={zhScript() === "hans" ? "zh-Hans" : "zh-Hant"}>{zhScript() === "hans" ? "中文解释" : "中文解釋"}</span></label><ZhPick d={d} /></span> : null}
    {hasSlides(d) && d.kind !== "slides" ? <label><input type="checkbox" name="onlyOff" defaultChecked={state.onlyOff} onChange={e => { state.onlyOff = e.currentTarget.checked; bump(); }} />{t(" Only what is not on the slides")}</label> : null}
    {cur!.shared ? null : <label><input type="checkbox" name="edit" data-act="edit" defaultChecked={state.edit} onChange={e => { state.edit = e.currentTarget.checked; bump(); }} />{t(" Edit notes")}</label>}{extra}</div>;
}
