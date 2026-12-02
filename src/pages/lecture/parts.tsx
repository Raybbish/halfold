/* Pieces of the lecture page used by more than one tab: a note point, the timeline and the tool row.
   With notes2 (the designer's 2026-11-26 round, features/notes/edit.ts) a point also has its star, and with Edit notes on
   its text and explanation are edited in place (data-ed, drawn as markup so that React never touches what is typed), with
   its tools below: Make a flashcard, Move up and down, Restore the original, Delete. Without notes2, Edit and Delete open
   dialogs, as before. In the look before the Studio redesign: the point's row (.pt) with the star at its end, the tools as
   the old .ts links, only the note being edited (.cur) showing them (styles.css, "editing notes and Find"). edit.ts finds a
   point by its id (pt-<topic>-<point>) and data-note, and the words "Edited by you" by data-edmark. */
import type { ReactNode } from "react";
import type { Detail, Point as P } from "../../types";
import { PALETTE, fmt } from "../../lib/helpers";
import { bump } from "../../lib/bus";
import { cur, state } from "../../state/app";
import { t } from "../../i18n";
import { setZhScript, zhScript, zhText } from "../../i18n/zhScript";
import { css } from "../../ui/css";
import { escHtml, fx, fxHtml } from "../../ui/Fx";
import { jump, editPoint, delPoint, cardModal } from "./actions";
import { CE, commitActive, delNote, edMark, inPlace, isNew, moveNote, pid, restoreNote, saveBad, saveText, setEdit, starNote } from "../../features/notes/edit";

/* The attributes of a piece of text edited in place (features/notes/edit.ts), and its words as markup. */
export const edAttrs = (key: string, label: string, multi = true) => ({ contentEditable: CE, suppressContentEditableWarning: true, "data-ed": key, role: "textbox", "aria-multiline": multi, spellCheck: true, "aria-label": t(label) });
export const edHtml = (s: string) => ({ dangerouslySetInnerHTML: { __html: fxHtml(s) } });
export const edPlain = (s: string) => ({ dangerouslySetInnerHTML: { __html: escHtml(s) } });

/* One point of the notes. Backend text keeps data-notr; "Not on slides" marks a point said in class but not on the slides.
   "You" marks a point the student added to their own lecture (mine). A point of a study pack made from the slides alone
   has no time either: it shows the slide it explains. A point someone else added, on the shared page or in a saved copy,
   has neither; an empty cell keeps its text in line. On the shared page, a point the sharer added says so ("Added by
   the classmate who shared this", the designer's 2026-11-26 wording), so a reader doesn't take it for the lecturer's. With notes2 the star is the row's last cell, a starred point
   (.starred) is set in bold, and the tools are a line of their own under the words (outside a "Not on slides" note's
   yellow paper). Without notes2, the dialogs' Edit and Delete (.pt-acts.on) are under the words, as before. */
export function Point({ p, si, pi }: { p: P; si: number; pi: number }) { const mine = !!cur && !cur.shared, n2 = mine && inPlace(), ed = n2 && state.edit, own = mine && state.edit && !n2, you = mine && p.mine;
  const k = si + "-" + pi, nu = isNew(p), zh = state.zh ? zhText(p) : "", lang = zhScript() === "hans" ? "zh-Hans" : "zh-Hant", moves = state.tab === "notes" && !state.onlyOff && !state.onlyKey;
  const star = n2 && !nu ? <button className={"ts keystar" + (p.star ? " on" : "")} id={"st-" + k} aria-pressed={!!p.star} title={t(p.star ? "Remove from key points" : "Mark as a key point")} aria-label={t("Key point")} onClick={() => starNote(si, pi)}>{p.star ? "★" : "☆"}</button> : null;
  const acts = own ? <div className="pt-acts on"><button className="ts" onClick={() => editPoint(si, pi)}>{t("Edit")}</button><button className="ts" style={css("color:var(--red)")} onClick={() => delPoint(si, pi)}>{t("Delete")}</button></div> : null;
  const tools = ed && !nu ? <div className="pt-acts"><button className="ts" id={"mk-" + k} onClick={() => cardModal(si, pi)}>{t("Make a flashcard")}</button>{moves ? <><button className="ts" id={"up-" + k} title="Alt ↑" onClick={() => moveNote(si, pi, -1)}>{t("Move up")}</button><button className="ts" id={"dn-" + k} title="Alt ↓" onClick={() => moveNote(si, pi, 1)}>{t("Move down")}</button></> : null}{p.orig != null && p.edited ? <button className="ts" onClick={() => restoreNote(si, pi)}>{t("Restore the original")}</button> : null}<button className="ts" id={"rm-" + k} style={css("color:var(--red)")} onClick={() => delNote(si, pi)}>{t("Delete")}</button></div> : null;
  return <div className={`pt ${p.off ? "off" : ""}${state.found === p ? " found" : ""}${n2 && p.star ? " starred" : ""}${ed && state.actP === p ? " cur" : ""}`} id={"pt-" + k} data-note={n2 ? "" : undefined}>
    {p.t != null ? <button className="ts" onClick={() => jump(+p.t!)} aria-label={t("Open transcript at " + fmt(p.t))}>{fmt(p.t)}</button> : you ? <span className="tag grey">{t("You")}</span> : p.slide != null && !p.mine ? <span className="tag grey">{t("Slide " + p.slide)}</span> : <span />}
    <div className="body">{p.off ? <><span className="tag sn">{t("Not on slides")}</span>{" "}</> : null}{cur?.shared && p.mine ? <><span className="tag grey">{t("Added by the classmate who shared this")}</span>{" "}</> : null}{ed ? <div className="ptext" data-notr="" {...edAttrs("p:" + pid(p), "Note. Click to edit.")} data-ph={nu ? t("Write your note. Enter saves it.") : undefined} {...edHtml(p.text)}></div> : <span className="ptext" data-notr="">{fx(p.text)}</span>}
      {zh ? ed ? <div className="zh" data-notr="" lang={lang} {...edAttrs("z:" + pid(p), "Translation. Click to edit.")} {...edHtml(zh)}></div> : <div className="zh" data-notr="" lang={lang}>{fx(zh)}</div> : null}{n2 ? <div className="small muted" data-edmark="">{edMark(p)}</div> : null}{acts}</div>{star}{tools}</div>; }

/* The lecture as a coloured bar, one colour per topic, with ! where an exam or deadline was mentioned. The head is
   moved by the player without a redraw (plTick). */
export function Timeline({ d, dur, pos }: { d: Detail; dur: number | undefined; pos: number }) {
  const len = dur || 1, first = d.sections[0] ? d.sections[0].start : 0;
  return <><div className="tl"><div className="track"><span style={css(`width:${first / len * 100}%`)}></span>{d.sections.map((s, i) => <button key={i} className={`seg ${pos >= s.start && pos < s.end ? "on" : ""}`} style={css(`width:${(s.end - s.start) / len * 100}%;background:${PALETTE[(i + 3) % 5]}`)} title={s.title} aria-label={s.title} onClick={() => jump(Number(s.points[0] ? s.points[0].t : s.start))}></button>)}</div>{d.alerts.map((a, i) => <button key={i} className="mk" style={css(`left:${a.t / len * 100}%`)} title={t(a.kind + " at " + fmt(a.t))} aria-label={t(a.kind + " at " + fmt(a.t))} onClick={() => jump(+a.t)}></button>)}<div className="head" style={css(`left:${Math.min(100, pos / len * 100)}%`)}></div></div>
    <div className="tl-ends num"><span>0:00</span><span>{t("One colour per topic. Exam and deadline mentions are marked with !")}</span><span>{fmt(len)}</span></div></>;
}

/* 繁 / 简, only offered when this lecture really has both forms of the explanation. */
function ZhPick({ d }: { d: Detail }) { const hans = zhScript() === "hans";
  return state.zh && d.sections.some(s => s.points.some(p => p.zhHant && p.zhHans)) ? <span className="seg2" role="group" aria-label={t("Chinese characters")}><button className={hans ? "" : "on"} aria-pressed={!hans} onClick={() => setZhScript("hant")} data-notr="">繁</button><button className={hans ? "on" : ""} aria-pressed={hans} onClick={() => setZhScript("hans")} data-notr="">简</button></span> : null; }

/* Notes on slides that can be shown alone ("Not on slides"): only when the lecture has slides. */
export const hasSlides = (d: Detail) => d.slides.length > 0;

/* 中文解釋 comes first and stands out (a core feature, on by default: retest of 2026-11-23), written in the reader's
   script. "Only what is not on the slides" only when there are slides: without them no point is "Not on slides"; never on a study pack
   made from the slides alone, where nothing is off the slides. "Only my key points" when the student starred some (notes2).
   save: how the changes made in place are getting on (#saveState, written by features/notes/edit.ts without a redraw).
   Every switch first saves the note being typed in. */
export function Tools({ d, save }: { d: Detail; save?: boolean }) { const any = d.sections.some(s => s.points.some(p => p.zhHant || p.zhHans || p.zh)), n2 = inPlace();
  const hasKey = n2 && d.sections.some(s => s.points.some(p => p.star)); if (!hasKey) state.onlyKey = false;
  const flip = (k: "zh" | "onlyOff" | "onlyKey") => (e: { currentTarget: HTMLInputElement }) => { commitActive(); state[k] = e.currentTarget.checked; bump(); };
  const saving: ReactNode = save && n2 ? <span className={"small muted" + (saveBad() ? " bad" : "")} id="saveState" role="status" data-notr="">{t(saveText())}</span> : null;
  return <div className="tools">{any ? <span className={"zh-on" + (state.zh ? " on" : "")}><label><input type="checkbox" name="zh" defaultChecked={state.zh} onChange={flip("zh")} /><span data-notr="" lang={zhScript() === "hans" ? "zh-Hans" : "zh-Hant"}>{zhScript() === "hans" ? "中文解释" : "中文解釋"}</span></label><ZhPick d={d} /></span> : null}
    {hasSlides(d) && d.kind !== "slides" ? <label><input type="checkbox" name="onlyOff" defaultChecked={state.onlyOff} onChange={flip("onlyOff")} />{t(" Only what is not on the slides")}</label> : null}
    {hasKey ? <label><input type="checkbox" name="onlyKey" data-act="onlykey" defaultChecked={state.onlyKey} onChange={flip("onlyKey")} />{t(" Only my key points")}</label> : null}
    {cur!.shared ? null : <label><input type="checkbox" name="edit" defaultChecked={state.edit} onChange={e => { if (n2) setEdit(e.currentTarget.checked); else { state.edit = e.currentTarget.checked; bump(); } }} />{t(" Edit notes")}</label>}{saving}</div>;
}
