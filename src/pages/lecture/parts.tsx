/* Pieces of the lecture page used by more than one tab: a note, the timeline and the tool row.
   A note is the Studio design's noteHtml() (50-lecture.js): an <article class="note"> with its labels, the text (.say),
   the Chinese explanation (.zh) and a foot (.nfoot) with the timestamp and, with Edit notes on, what can be done to it.
   With notes2 (the designer's 2026-11-26 round, features/notes/edit.ts) a note also has its star, and with Edit notes on
   its text and explanation are edited in place (data-ed, drawn as markup so that React never touches what is typed), with
   its tools below: Make a flashcard, Move up and down, Restore the original, Delete. Without notes2, Edit and Delete
   open dialogs, as before. */
import type { ReactNode } from "react";
import type { Detail, Point } from "../../types";
import { fmt } from "../../lib/helpers";
import { bump } from "../../lib/bus";
import { cur, state } from "../../state/app";
import { t } from "../../i18n";
import { setZhScript, zhScript, zhText } from "../../i18n/zhScript";
import { escHtml, fx, fxHtml } from "../../ui/Fx";
import { jump, editPoint, delPoint, cardModal } from "./actions";
import { CE, commitActive, delNote, edMark, inPlace, isNew, moveNote, pid, restoreNote, saveBad, saveText, setEdit, starNote } from "../../features/notes/edit";

/* The attributes of a piece of text edited in place (features/notes/edit.ts), and its words as markup. */
export const edAttrs = (key: string, label: string, multi = true) => ({ contentEditable: CE, suppressContentEditableWarning: true, "data-ed": key, role: "textbox", "aria-multiline": multi, spellCheck: true, "aria-label": t(label) });
export const edHtml = (s: string) => ({ dangerouslySetInnerHTML: { __html: fxHtml(s) } });
export const edPlain = (s: string) => ({ dangerouslySetInnerHTML: { __html: escHtml(s) } });

const pack = () => !!(cur && cur.d && cur.d.kind === "slides");

/* The small labels above a note: where it came from, and whether it is the student's own. A point of a study pack made
   from the slides alone has no time: it says which slide it explains. */
function Labels({ p }: { p: Point }) { const shared = !!cur && cur.shared;
  const ls = [p.off ? <span key="o" className="labeltext said">{t(pack() ? "Worth knowing beyond the slide" : "Said in class, not on the slides")}</span> : null,
    p.mine ? <span key="m" className="labeltext mine">{t(shared ? "Added by the classmate who shared this" : "Your note")}</span> : null,
    !p.off && !p.mine && p.t == null && p.slide != null ? <span key="s" className="labeltext">{t("Slide " + p.slide)}</span> : null].filter(Boolean);
  return <div className="labels">{ls}</div>; }

/* One note. Its id is "pt-<topic>-<point>". */
export function Note({ p, si, pi }: { p: Point; si: number; pi: number }) { const own = !!cur && !cur.shared, n2 = own && inPlace(), ed = n2 && state.edit, old = own && state.edit && !n2, zh = state.zh ? zhText(p) : "";
  const k = si + "-" + pi, nu = isNew(p), lang = zhScript() === "hans" ? "zh-Hans" : "zh-Hant";
  const star = nu ? null : n2 ? <button className={"star" + (p.star ? " on" : "")} id={"st-" + k} aria-pressed={!!p.star} title={t(p.star ? "Remove from key points" : "Mark as a key point")} aria-label={t("Key point")} onClick={() => starNote(si, pi)}>{p.star ? "★" : "☆"}</button> : null;
  const moves = state.tab === "notes" && !state.onlyOff && !state.onlyKey;
  const acts = old ? <div className="pt-acts on noprint"><button className="ts" onClick={() => editPoint(si, pi)}>{t("Edit")}</button><button className="ts warn" onClick={() => delPoint(si, pi)}>{t("Delete")}</button></div>
    : ed && !nu ? <div className="pt-acts noprint"><button className="ts" id={"mk-" + k} onClick={() => cardModal(si, pi)}>{t("Make a flashcard")}</button>{moves ? <><button className="ts" id={"up-" + k} title="Alt ↑" onClick={() => moveNote(si, pi, -1)}>{t("Move up")}</button><button className="ts" id={"dn-" + k} title="Alt ↓" onClick={() => moveNote(si, pi, 1)}>{t("Move down")}</button></> : null}{p.orig != null && p.edited ? <button className="ts" onClick={() => restoreNote(si, pi)}>{t("Restore the original")}</button> : null}<button className="ts warn" id={"rm-" + k} onClick={() => delNote(si, pi)}>{t("Delete")}</button></div> : null;
  return <article className={"note" + (p.off ? " off" : "") + (p.star && own ? " key" : "") + (ed || old ? " ed" : "") + (ed && state.actP === p ? " cur" : "") + (state.found === p ? " found flashin" : "")} id={"pt-" + k} data-notr="">
    {star}<Labels p={p} />
    {ed ? <p className="say" {...edAttrs("p:" + pid(p), "Note. Click to edit.")} data-ph={nu ? t("Write your note. Enter saves it.") : undefined} {...edHtml(p.text)}></p> : <p className="say">{fx(p.text)}</p>}
    {zh ? ed ? <p className="zh" lang={lang} {...edAttrs("z:" + pid(p), "Translation. Click to edit.")} {...edHtml(zh)}></p> : <p className="zh" lang={lang}>{fx(zh)}</p> : null}
    <div className="nfoot"><span className="nleft">{p.t != null ? <button className="stamp" onClick={() => jump(+p.t!)} aria-label={t("Open the transcript at this time") + " " + fmt(p.t)}>{"↗　" + fmt(p.t) + "　"}<span>{t("Check the words")}</span></button> : null}{n2 ? <span className="edmark">{edMark(p)}</span> : null}</span>
      {acts}</div></article>; }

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
   from the slides alone, where nothing is off the slides. "Only my key points" when the student starred some (notes2).
   extra: more in the same row (Collapse all topics). save: how the changes made in place are getting on (#saveState,
   written by features/notes/edit.ts without a redraw). Every switch first saves the note being typed in. */
export function Tools({ d, extra, save }: { d: Detail; extra?: ReactNode; save?: boolean }) { const any = d.sections.some(s => s.points.some(p => p.zhHant || p.zhHans || p.zh)), n2 = inPlace();
  const hasKey = n2 && d.sections.some(s => s.points.some(p => p.star)); if (!hasKey) state.onlyKey = false;
  const flip = (k: "zh" | "onlyOff" | "onlyKey") => (e: { currentTarget: HTMLInputElement }) => { commitActive(); state[k] = e.currentTarget.checked; bump(); };
  return <div className="tools noprint">{any ? <span className={"zh-on" + (state.zh ? " on" : "")}><label><input type="checkbox" name="zh" defaultChecked={state.zh} onChange={flip("zh")} /><span data-notr="" lang={zhScript() === "hans" ? "zh-Hans" : "zh-Hant"}>{zhScript() === "hans" ? "中文解释" : "中文解釋"}</span></label><ZhPick d={d} /></span> : null}
    {hasSlides(d) && d.kind !== "slides" ? <label><input type="checkbox" name="onlyOff" defaultChecked={state.onlyOff} onChange={flip("onlyOff")} />{t(" Only what is not on the slides")}</label> : null}
    {hasKey ? <label><input type="checkbox" name="onlyKey" data-act="onlykey" defaultChecked={state.onlyKey} onChange={flip("onlyKey")} />{t(" Only my key points")}</label> : null}
    {cur!.shared ? null : <label><input type="checkbox" name="edit" data-act="edit" defaultChecked={state.edit} onChange={e => { if (n2) setEdit(e.currentTarget.checked); else { state.edit = e.currentTarget.checked; bump(); } }} />{t(" Edit notes")}</label>}{extra}
    {save && n2 ? <span className={"savestate" + (saveBad() ? " bad" : "")} id="saveState" role="status" data-notr="">{t(saveText())}</span> : null}</div>;
}
