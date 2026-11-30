/* ---------- editing notes in place ----------
   The designer's round of 2026-11-26 ("the notes are the student's own", 55-edit.js in its source), on when GET /home
   lists "notes2" in features (API-CHANGES.md 17). Without it, Edit notes opens the dialogs it always did
   (pages/lecture/actions.tsx). With Edit notes on, the text of a note is the editor: click, type, and the change is saved
   when you leave the note. Enter starts a new note below, Backspace in an empty one removes it, Escape takes the typing
   back, Alt with an arrow key moves the note. Topic titles, the lines of "In short", the lecture title and the Chinese
   explanation are edited the same way. Nothing opens on top of the page. Three things keep this safe:
   1. Notes are addressed by position, so changes are sent one at a time and in the order they were made (the queue below).
      Each one also says which note it means (expect, id), so the server refuses rather than change the wrong one; a
      refusal loads the notes again.
   2. A deleted note is held back for 7 seconds so it can be undone. Any other change sends it first.
   3. Every action first finds the note itself, then works out where it is. A position read from the page is never trusted
      twice: the editable text carries a number given to each note while the page is open (data-ed="p:<n>"), because the
      browser can report "left this note" while the page is being drawn again, when the position already means another note.
   Every bump() draws the page anew (lib/bus.ts), as render() did in the design, so holdFocus() and giveFocus() run around
   it: a note being typed in keeps its words and its caret. */
import type { Detail, Point, PointSure, Section } from "../../types";
import { api } from "../../api/api";
import { net, type HttpError } from "../../api/http";
import { bump, setDrawHooks } from "../../lib/bus";
import { store } from "../../lib/store";
import { wait } from "../../lib/helpers";
import { R, S, can, cur, state } from "../../state/app";
import { toast } from "../../state/overlay";
import { route } from "../../state/router";
import { trs } from "../../i18n";
import { zhScript, zhText } from "../../i18n/zhScript";
import { fxHtml } from "../../ui/Fx";
import { pl } from "../player/player";

/* Editing in place: the student's own lecture, on a server that takes the notes2 calls. */
export const inPlace = () => can("notes2") && !!cur && !cur.shared;
/* contenteditable="plaintext-only" where the browser has it, so a paste brings no formatting. */
export const CE: "plaintext-only" | "true" = (() => { try { const d = document.createElement("div"); d.contentEditable = "plaintext-only"; return d.contentEditable === "plaintext-only" ? "plaintext-only" : "true"; } catch (e) { return "true"; } })();
export const NOTE_MAX = 2000;
/* Edit notes starts on with a mouse and off on a phone (no keyboard popping up while scrolling); the choice is kept on this device. */
export const editPref = () => { const v = store.get("editNotes"); if (v != null) return v === "1"; try { return matchMedia("(hover:hover) and (pointer:fine)").matches; } catch (e) { return false; } };
export function setEdit(on: boolean) { commitActive(); state.edit = on; store.set("editNotes", on ? "1" : "0"); if (!on) state.actP = null; bump(); }

/* ---------- sending changes, one at a time ---------- */
type Op = { id: string; fn: () => Promise<unknown> };
const nq = { ops: [] as Op[], busy: false, err: null as unknown, timer: 0, done: false };
interface PendingDel { id: string; si: number; ix: number; li: number; p: Point; g: PointSure; d: Detail; timer: number; toast: HTMLElement | null }
let pendingDel: PendingDel | null = null;
/* What the tool row says (#saveState); paintSave() writes it without a redraw. */
export const saveText = () => nq.err ? "Not saved yet. Halfold keeps trying." : nq.ops.length || nq.busy ? "Saving" : nq.done ? "All changes saved" : "";
export const saveBad = () => !!nq.err;
function paintSave() { const el = document.getElementById("saveState"); if (!el) return; el.textContent = trs(saveText()); el.classList.toggle("bad", !!nq.err); }
export function enq(id: string, fn: () => Promise<unknown>) { flushDel(); nq.ops.push({ id, fn }); paintSave(); pump(); }
/* A failure of the network is tried again every 5 seconds. A 4xx other than 408 and 429 means the server will not take
   this change (a 409: the notes were changed somewhere else), so what is waiting is dropped and the notes are loaded again. */
async function pump() { if (nq.busy) return; nq.busy = true; window.clearTimeout(nq.timer);
  while (nq.ops.length) { const op = nq.ops[0];
    try { await op.fn(); nq.ops.shift(); nq.err = null; nq.done = true; if (!store.get("edited1")) store.set("edited1", "1"); }
    catch (e) { const st = (e as HttpError).status;
      if (!S.token) { nq.ops = []; nq.err = null; break; }   // signed out: there is nobody to save for
      if (st && st >= 400 && st < 500 && st !== 408 && st !== 429) { nq.ops = []; nq.err = null; resync(op.id); break; }
      nq.err = e; nq.timer = window.setTimeout(pump, 5000); break; } }
  nq.busy = false; paintSave(); }
function resync(id: string) { toast("That change could not be saved, so the notes were loaded again.", { error: true }); delete S.detail[id]; if (R.a === "lecture" && R.b === id) route(); }
/* Before the notes are fetched again, the changes on their way arrive first; otherwise the page would show the notes as they were. */
export async function drained() { flushDel(); const t0 = Date.now(); while ((nq.ops.length || nq.busy) && !nq.err && Date.now() - t0 < 4000) await wait(50); }
const unsaved = () => nq.ops.length > 0 || !!pendingDel || !!(document.activeElement && (document.activeElement as HTMLElement).dataset && (document.activeElement as HTMLElement).dataset.dirty);

/* ---------- finding a note ---------- */
let pidSeq = 0;
const pids = new WeakMap<Point, number>();
/* fresh: a note being written, not sent yet. gone: a note taken away (its delete may still be waiting for Undo). */
const fresh = new WeakSet<Point>(), gone = new WeakSet<Point>();
/* An explanation typed by the student and not saved yet: the reply to an earlier change of the text must not replace it. */
const zhWaiting = new WeakMap<Point, number>();
export const pid = (p: Point) => { let n = pids.get(p); if (!n) { n = ++pidSeq; pids.set(p, n); } return n; };
export const isNew = (p: Point) => fresh.has(p);
export const isGone = (p: Point) => gone.has(p);
function byPid(n: number) { const d = cur && cur.d; if (!d) return null; for (let si = 0; si < d.sections.length; si++) { const ps = d.sections[si].points; for (let pi = 0; pi < ps.length; pi++) if (pids.get(ps[pi]) === n) return { si, pi, p: ps[pi] }; } return null; }
const pt = (si: number, pi: number): Point | null => cur && cur.d && cur.d.sections[si] ? cur.d.sections[si].points[pi] || null : null;
export function where(p: Point) { const d = cur && cur.d; if (!d) return null; for (let si = 0; si < d.sections.length; si++) { const pi = d.sections[si].points.indexOf(p); if (pi >= 0) return { si, pi }; } return null; }
/* Where the server has this note: notes not sent yet, and notes already taken away, are not counted. */
const sIdx = (si: number, p: Point) => { let n = 0; for (const x of cur!.d!.sections[si].points) { if (x === p) break; if (!fresh.has(x) && !gone.has(x)) n++; } return n; };
/* notes2: which note a change means, besides its place: its id, and the start of the text the server should have there. */
const sure = (p: Point, was?: string): PointSure => can("notes2") ? { ...(p.id != null ? { id: p.id } : {}), expect: String(was != null ? was : p.text).slice(0, 60) } : {};
/* Before each draw: notes taken away leave the list, and so do emptied lines of "In short". */
export function sweepNotes(d: Detail) { d.sections.forEach(s => { for (let i = s.points.length - 1; i >= 0; i--) if (gone.has(s.points[i])) s.points.splice(i, 1); }); if (Array.isArray(d.summary)) d.summary = d.summary.filter(x => x !== ""); }
const sumLines = (d: Detail) => Array.isArray(d.summary) ? d.summary : (d.summary = []);
export const edMark = (p: Point) => p.edited && !p.mine ? trs("Edited by you") : "";

/* ---------- what an editable piece of the page stands for ----------
   p:<n> a note's text, z:<n> its explanation, s:<i> a topic's title, m:<i> a line of "In short", t the lecture's title. */
type OnNote = { si: number; pi: number; p: Point; get: () => string };
type Model = (OnNote & { k: "p" }) | (OnNote & { k: "z" }) | { k: "s"; si: number; s: Section; get: () => string } | { k: "m"; i: number; get: () => string } | { k: "t"; get: () => string };
const edKey = (el: Element | null | undefined) => el && (el as HTMLElement).dataset ? (el as HTMLElement).dataset.ed || null : null;
const edText = (el: HTMLElement) => (el.innerText || "").replace(/ /g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
function edModel(key: string | null): Model | null { const d = cur && !cur.shared && cur.d; if (!d || !key) return null; const [k, a] = key.split(":"), si = +a;
  if (k === "p" || k === "z") { const f = byPid(+a); if (!f) return null; const p = f.p; return k === "p" ? { k, si: f.si, pi: f.pi, p, get: () => p.text } : { k, si: f.si, pi: f.pi, p, get: () => zhText(p) }; }
  if (k === "s") { const s = d.sections[si]; return s ? { k, si, s, get: () => s.title } : null; }
  if (k === "m") { const sm = sumLines(d); return si < sm.length ? { k, i: si, get: () => sm[si] } : null; }
  if (k === "t") return { k, get: () => cur!.l.title };
  return null; }
function keyOf(m: Model): string | null { if (m.k === "p" || m.k === "z") return where(m.p) ? m.k + ":" + pid(m.p) : null; if (m.k === "s") { const i = cur!.d!.sections.indexOf(m.s); return i >= 0 ? "s:" + i : null; } return m.k === "t" ? "t" : "m:" + m.i; }
const edEl = (key: string | null) => key ? document.querySelector<HTMLElement>('[data-ed="' + key + '"]') : null;
function caretEnd(el: HTMLElement) { try { el.focus({ preventScroll: true }); const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection()!; s.removeAllRanges(); s.addRange(r); } catch (e) {} }
function caretOffset(el: HTMLElement) { try { const s = getSelection()!; if (!s.rangeCount || !el.contains(s.anchorNode)) return null; const r = s.getRangeAt(0).cloneRange(); r.selectNodeContents(el); r.setEnd(s.focusNode!, s.focusOffset); return r.toString().length; } catch (e) { return null; } }
function caretAt(el: HTMLElement, n: number | null) { if (n == null) return caretEnd(el); try { el.focus({ preventScroll: true }); const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let node: Node | null, left = n;
  while ((node = w.nextNode())) { const len = (node as Text).length; if (left <= len) { const r = document.createRange(); r.setStart(node, left); r.collapse(true); const s = getSelection()!; s.removeAllRanges(); s.addRange(r); return; } left -= len; } caretEnd(el); } catch (e) {} }

/* ---------- around every draw ---------- */
let drawing = false;
type Held = { m: Model; text: string | null; pos: number | null } | null;
function holdFocus(): Held { drawing = true; const el = document.activeElement as HTMLElement | null, key = edKey(el); if (!el || !key) return null; const m = edModel(key); if (!m) return null;
  if (el.dataset.dirty && edText(el)) commitEd(el);   // on a phone, tapping a button does not take the focus away from the note, so nothing has saved it yet; if this draw removes the note from the page, the words must already be safe
  return { m, text: el.dataset.dirty ? el.innerText : null, pos: caretOffset(el) }; }
function giveFocus(held: unknown) { drawing = false; const h = held as Held, f = state.focusP; state.focusP = null;
  if (f) { const el = where(f) ? edEl("p:" + pid(f)) : null; if (el) { caretEnd(el); markCur(el); try { el.scrollIntoView({ block: "nearest" }); } catch (e) {} } return; }
  if (state.focusKey) { const el = edEl(state.focusKey); state.focusKey = null; if (el) caretEnd(el); return; }
  if (!h) return; const el = edEl(keyOf(h.m)); if (!el) return;
  if (h.text != null) { el.textContent = h.text.replace(/\n$/, ""); el.dataset.dirty = "1"; } caretAt(el, h.pos); }
/* The tools belong to the note being edited. On a phone they take up room, so when they move from one note to another the
   page is scrolled by the difference and the note under the finger stays where it is. */
function markCur(el: HTMLElement) { const art = el.closest("[data-note]"), y0 = art ? art.getBoundingClientRect().top : 0;
  document.querySelectorAll("[data-note].cur").forEach(n => { if (n !== art) n.classList.remove("cur"); }); if (art) art.classList.add("cur");
  if (art) { const dy = art.getBoundingClientRect().top - y0; if (Math.abs(dy) > 1) window.scrollBy(0, dy); }
  const m = edModel(edKey(el)); state.actP = m && (m.k === "p" || m.k === "z") ? m.p : null; }

/* ---------- saving what was typed ---------- */
function commitEd(el: HTMLElement): boolean { const m = edModel(edKey(el)); if (!m || !cur || !cur.d) return false; let text = edText(el); if (text.length > NOTE_MAX) text = text.slice(0, NOTE_MAX); const id = cur.l.id;
  if (m.k === "p") { const p = m.p, si = m.si;
    if (gone.has(p)) return false;
    if (fresh.has(p)) { if (!text) { gone.add(p); fadeNote(el, p); return false; }
      fresh.delete(p); p.text = text; const at = sIdx(si, p), o = can("notes2") ? { index: at, ...(p.t != null ? { t: p.t } : {}), ...(p.slide != null ? { slide: p.slide } : {}) } : undefined;
      enq(id, async () => { const r = await api.addPoint(id, si, text, o); mergePoint(p, r); }); return true; }
    if (!text) { delNote(si, m.pi, { quiet: true }); fadeNote(el, p); return true; }   // emptied: the same as deleting it, and it can be undone
    if (text === p.text) return false;
    if (!p.mine) { if (p.orig == null) p.orig = p.text; p.edited = text !== p.orig; if (!p.edited) { delete p.orig; delete p.edited; } }
    const was = p.text; p.text = text; const ix = sIdx(si, p), g = sure(p, was);
    enq(id, async () => { const r = await api.updatePoint(id, si, ix, { text, ...g }); mergePoint(p, r); }); return true; }
  if (m.k === "z") { const p = m.p; if (!text || text === zhText(p)) return false;
    if (zhScript() === "hans") { p.zhHans = text; delete p.zhHant; } else { p.zhHant = text; delete p.zhHans; } delete p.zh;
    const ix = sIdx(m.si, p), si = m.si, g = sure(p); zhWaiting.set(p, (zhWaiting.get(p) || 0) + 1);
    enq(id, async () => { try { const r = await api.updatePoint(id, si, ix, { tr: text, ...g }); if (r && zhText(p) === text) { if (r.zhHans) p.zhHans = r.zhHans; if (r.zhHant) p.zhHant = r.zhHant; } } finally { zhWaiting.set(p, (zhWaiting.get(p) || 1) - 1); } }); return true; }
  if (m.k === "s") { const s = m.s, si = m.si; text = text.replace(/\s+/g, " ").slice(0, 160); if (!text || text === s.title) return false; s.title = text; enq(id, () => api.updateSection(id, si, text)); return true; }
  if (m.k === "m") { const sm = sumLines(cur.d); text = text.replace(/\s+/g, " ").slice(0, 600); const was = sm[m.i]; if (text === was) return false; sm[m.i] = text;
    if (!text) { const li = el.closest("li"); if (li) (li as HTMLElement).hidden = true; if (!was.trim()) return false; }   // a line added and left empty was never sent
    const lines = sm.filter(x => x.trim()); enq(id, () => api.updateSummary(id, lines)); return true; }
  if (m.k === "t") { const l = cur.l; text = text.replace(/\s+/g, " ").slice(0, 120); if (!text || text === l.title) return false; l.title = text; document.title = text + " · Halfold";
    enq(id, () => api.updateLecture(id, { title: text })); return true; }
  return false; }
/* What the server sends back for a note. Only taken when it is about the text we have now, so a newer edit is never
   overwritten. Only the words are refreshed on the page: the note's buttons are never replaced here, because this runs a
   moment after the reader left the note, often while they are clicking one of them. */
function mergePoint(p: Point, r: Point | null | undefined) { if (!r || typeof r !== "object") return; if (r.text != null && r.text !== p.text) return;
  const zh = !zhWaiting.get(p);
  if (r.id) p.id = r.id; if (r.t !== undefined) p.t = r.t; if (r.slide !== undefined) p.slide = r.slide;
  if (zh) (["zhHans", "zhHant", "zh"] as const).forEach(k => { if (r[k] !== undefined) p[k] = r[k]; });
  if (r.text != null && !p.mine) { if (r.edited) { p.edited = true; p.orig = r.orig; } else { delete p.edited; delete p.orig; } }
  const w = cur && where(p), art = w && document.getElementById("pt-" + w.si + "-" + w.pi); if (!art) return;
  calm(() => { const mk = art.querySelector("[data-edmark]"); if (mk) mk.textContent = edMark(p); const z = art.querySelector<HTMLElement>(".zh"); if (zh && z && z !== document.activeElement && !z.dataset.dirty && zhText(p)) z.innerHTML = fxHtml(zhText(p)); }); }
/* Nothing on the page may move while a finger or the mouse button is down: the reader is in the middle of clicking
   something, and it has to still be there when they let go. */
let ptrDown = false; const ptrQ: (() => void)[] = [];
const ptrUp = () => { if (!ptrDown) return; ptrDown = false; setTimeout(() => { ptrQ.splice(0).forEach(f => { try { f(); } catch (e) {} }); }, 60); };
const calm = (fn: () => void) => { if (ptrDown) ptrQ.push(fn); else fn(); };
function blurEd(el: HTMLElement) { const m = edModel(edKey(el)); if (!m) return; commitEd(el); delete el.dataset.dirty;
  calm(() => { if (!el.isConnected || document.activeElement === el) return;
    if (m.k === "p" || m.k === "z") { if (!gone.has(m.p)) { el.innerHTML = fxHtml(m.get()); const mk = el.closest("[data-note]")?.querySelector("[data-edmark]"); if (mk) mk.textContent = edMark(m.p); } }
    else if (m.k === "m") el.innerHTML = fxHtml(m.get()); else el.textContent = m.get(); }); }
/* A note that has just gone keeps its place on the page for a moment: whatever the reader was about to click must not
   jump away under the pointer. */
function fadeNote(el: HTMLElement, p: Point) { const art = el.closest<HTMLElement>("[data-note]"); if (art) art.style.visibility = "hidden"; setTimeout(() => { if (gone.has(p) && cur && where(p)) bump(); }, 450); }
/* Saves the note being typed in, before anything else is done to the notes. */
export function commitActive() { const el = document.activeElement as HTMLElement | null; if (el && edKey(el) && el.isConnected) blurEd(el); }
function cancelEd(el: HTMLElement) { const m = edModel(edKey(el)); if (!m) return; delete el.dataset.dirty; if (m.k === "p" && fresh.has(m.p)) { gone.add(m.p); bump(); return; } el.textContent = m.get(); el.blur(); }   // the words as they were (leaving the note then saves nothing); blurEd() draws a formula formatted again

/* ---------- things done to a note ---------- */
/* A new note below `after` (or last in the topic). Written while the recording plays, it remembers that moment. */
function newNote(si: number, after: Point | null) { const ps = cur!.d!.sections[si].points, np: Point = { t: null, text: "", mine: true, off: false, slide: after && after.slide != null ? after.slide : null }; fresh.add(np);
  if (can("notes2") && pl.id === cur!.l.id && pl.a && !pl.a.paused) np.t = Math.floor(pl.a.currentTime);
  const at = after && can("notes2") ? ps.indexOf(after) + 1 : ps.length; ps.splice(at, 0, np); state.closed.delete(si); state.focusP = np; state.actP = np; bump(); }
export function addNote(si: number) { commitActive(); newNote(si, null); }
export function delNote(si: number, pi: number, o?: { quiet?: boolean }) { const p = pt(si, pi); if (!p || gone.has(p) || !cur || !cur.d) return; const quiet = !!(o && o.quiet);
  if (!quiet) { const ae = document.activeElement as HTMLElement | null; if (ae && edKey(ae) && ae.isConnected) ae.blur(); }   // puts the phone keyboard away, which would otherwise sit on top of "Undo"
  if (fresh.has(p)) { gone.add(p); if (!quiet) bump(); return; }
  flushDel(); const id = cur.l.id, ix = sIdx(si, p), li = cur.d.sections[si].points.indexOf(p); gone.add(p);
  const pd: PendingDel = pendingDel = { id, si, ix, li, p, g: sure(p), d: cur.d, timer: window.setTimeout(flushDel, 7000), toast: null };
  pd.toast = toast("Note deleted", { action: "Undo", onAction: undoDel, ms: 7000 }); paintSave(); if (!quiet) bump(); }
export function flushDel() { const pd = pendingDel; if (!pd) return; pendingDel = null; window.clearTimeout(pd.timer); if (pd.toast) pd.toast.remove();
  nq.ops.push({ id: pd.id, fn: () => api.deletePoint(pd.id, pd.si, pd.ix, can("notes2") ? pd.g : undefined) }); paintSave(); pump(); }
function undoDel() { const pd = pendingDel; if (!pd) return; pendingDel = null; window.clearTimeout(pd.timer); gone.delete(pd.p); const ps = pd.d.sections[pd.si].points; if (!ps.includes(pd.p)) ps.splice(Math.min(pd.li, ps.length), 0, pd.p);
  paintSave(); if (cur && cur.d === pd.d) { state.focusP = state.edit && inPlace() ? pd.p : null; bump(); } }
export function starNote(si: number, pi: number) { const p = pt(si, pi); if (!p || fresh.has(p) || gone.has(p) || !cur || !cur.d) return; commitActive();
  if (p.star) delete p.star; else p.star = true; const id = cur.l.id, ix = sIdx(si, p), v = !!p.star, g = sure(p);
  enq(id, () => api.updatePoint(id, si, ix, { star: v, ...g }));
  if (state.onlyKey && !cur.d.sections.some(s => s.points.some(x => x.star && !gone.has(x)))) state.onlyKey = false; bump(); }
/* Up or down one note; past the first or last note of a topic it goes to the end of the topic before or the start of the next. */
export function moveNote(si: number, pi: number, dir: number) { const p = pt(si, pi), ss = cur && cur.d && cur.d.sections; if (!p || !ss || fresh.has(p) || gone.has(p) || !can("notes2")) return; commitActive();
  const from = sIdx(si, p), list = ss[si].points, li = list.indexOf(p), g = sure(p); let tsi = si;
  if (dir < 0) { let j = li - 1; while (j >= 0 && gone.has(list[j])) j--; if (j >= 0) { list.splice(li, 1); list.splice(j, 0, p); } else { if (si === 0) return; tsi = si - 1; list.splice(li, 1); ss[tsi].points.push(p); state.closed.delete(tsi); } }
  else { let j = li + 1; while (j < list.length && gone.has(list[j])) j++; if (j < list.length) { list.splice(li, 1); list.splice(j, 0, p); } else { if (si === ss.length - 1) return; tsi = si + 1; list.splice(li, 1); ss[tsi].points.unshift(p); state.closed.delete(tsi); } }
  const to = sIdx(tsi, p), id = cur!.l.id; enq(id, () => api.movePoint(id, si, from, tsi, to, g)); state.focusP = p; state.actP = p; bump(); }
/* Back to what Halfold wrote: an ordinary change of the text, to the text it had first. */
export function restoreNote(si: number, pi: number) { const p = pt(si, pi); if (!p || p.orig == null || !cur) return; commitActive(); const text = p.orig, g = sure(p); p.text = text; delete p.edited; delete p.orig; const id = cur.l.id, ix = sIdx(si, p);
  enq(id, async () => { const r = await api.updatePoint(id, si, ix, { text, ...g }); mergePoint(p, r); }); toast("Back to what Halfold wrote"); bump(); }
export function addSumLine() { commitActive(); const sm = sumLines(cur!.d!); sm.push(" "); state.focusKey = "m:" + (sm.length - 1); bump(); }
/* A note typed in class (a mark of kind "note") put into the notes, in the topic of its time; with notes2 among the notes
   by time, with its time. It is then the student's own note. */
export function markToNote(t: number, text: string) { const d = cur && cur.d; if (!d || !d.sections.length) return; commitActive(); flushDel();
  let si = 0; d.sections.forEach((s, i) => { if ((s.start || 0) <= t) si = i; }); const ps = d.sections[si].points, n2 = can("notes2");
  let at = ps.length; if (n2) { at = ps.findIndex(p => p.t != null && p.t > t); if (at < 0) at = ps.length; }
  const p: Point = { t: n2 ? t : null, text, mine: true, off: false, slide: null }; ps.splice(at, 0, p); const id = cur!.l.id, ix = sIdx(si, p);
  enq(id, async () => { const r = await api.addPoint(id, si, text, n2 ? { index: ix, t } : undefined); mergePoint(p, r); });
  state.closed.delete(si); toast("Added to your notes"); bump(); const el = document.getElementById("pt-" + si + "-" + ps.indexOf(p)); if (el) el.scrollIntoView({ block: "center", behavior: "smooth" }); }

/* ---------- keys, typing and pasting inside a note ---------- */
function enterOn(el: HTMLElement, m: Model) {
  if (m.k === "p") { const p = m.p, si = m.si; if (!edText(el)) { if (fresh.has(p)) cancelEd(el); else el.blur(); return; } blurEd(el); const w = where(p); if (w && !gone.has(p)) newNote(w.si, p); else addNote(si); }
  else if (m.k === "m" && edText(el)) { blurEd(el); const sm = sumLines(cur!.d!); sm.splice(m.i + 1, 0, " "); state.focusKey = "m:" + (m.i + 1); bump(); }
  else el.blur(); }
function prevNote(p: Point) { const w = where(p); if (!w) return null; const ps = cur!.d!.sections[w.si].points; for (let j = w.pi - 1; j >= 0; j--) if (!gone.has(ps[j])) return ps[j]; return null; }
let shiftHeld = false;

/* Registered once, from main.tsx. */
export function installEditing() {
  setDrawHooks(holdFocus, giveFocus);
  document.addEventListener("pointerdown", () => { ptrDown = true; }, true);
  document.addEventListener("pointerup", ptrUp, true); document.addEventListener("pointercancel", ptrUp, true);
  window.addEventListener("online", () => { if (nq.ops.length) pump(); });
  document.addEventListener("focusin", e => { const el = e.target as HTMLElement, key = edKey(el); if (!key) return; const m = edModel(key); if (!m) return;
    if (!el.dataset.dirty && !(m.k === "p" && fresh.has(m.p))) { const raw = m.get(); if (el.textContent !== raw) { el.textContent = raw; caretEnd(el); } }   // a formula is shown formatted; while editing you see what was typed
    if (m.k === "p" || m.k === "z") markCur(el); });
  document.addEventListener("focusout", e => { const el = e.target as HTMLElement; if (drawing || !edKey(el) || !el.isConnected) return; blurEd(el); paintSave(); });
  document.addEventListener("input", e => { const el = e.target as HTMLElement; if (!edKey(el)) return; el.dataset.dirty = "1";
    if ((el.innerText || "").length > NOTE_MAX + 20) { el.textContent = el.innerText.slice(0, NOTE_MAX); caretEnd(el); toast("A note can be up to 2,000 characters."); } });
  document.addEventListener("paste", e => { const el = e.target && (e.target as Element).closest ? (e.target as Element).closest("[data-ed]") : null; if (!el || CE === "plaintext-only") return;
    e.preventDefault(); const text = e.clipboardData ? e.clipboardData.getData("text/plain") : ""; try { document.execCommand("insertText", false, text); } catch (err) {} });
  document.addEventListener("keydown", e => { const el = e.target as HTMLElement, key = edKey(el); if (!key || e.isComposing || e.keyCode === 229) return; const m = edModel(key); if (!m) return;   // a Chinese input method choosing characters is not a key press for the note
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancelEd(el); return; }
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enterOn(el, m); return; }
    if (e.key === "Backspace" && !edText(el) && (m.k === "p" || m.k === "m")) { e.preventDefault();
      if (m.k === "p") { const prev = prevNote(m.p); delete el.dataset.dirty; delNote(m.si, m.pi, { quiet: true }); state.focusP = prev; bump(); }
      else { const sm = sumLines(cur!.d!), was = sm[m.i]; delete el.dataset.dirty; sm[m.i] = ""; const lines = sm.filter(x => x.trim()), id = cur!.l.id; if (was.trim()) enq(id, () => api.updateSummary(id, lines)); state.focusKey = m.i > 0 ? "m:" + (m.i - 1) : null; bump(); }
      return; }
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown") && m.k === "p" && state.tab === "notes") { e.preventDefault(); const p = m.p; blurEd(el); const w = where(p); if (w) moveNote(w.si, w.pi, e.key === "ArrowUp" ? -1 : 1); } }, true);
  /* Phone keyboards often do not say which key was pressed, so Enter is also caught as "a new paragraph is about to be
     inserted". With a real keyboard the handler above gets there first. */
  document.addEventListener("keydown", e => { shiftHeld = e.shiftKey; }, true); document.addEventListener("keyup", e => { shiftHeld = e.shiftKey; }, true);
  document.addEventListener("beforeinput", e => { const el = e.target as HTMLElement, key = edKey(el); if (!key || e.isComposing || shiftHeld || (e.inputType !== "insertParagraph" && e.inputType !== "insertLineBreak")) return; const m = edModel(key); if (!m) return; e.preventDefault(); enterOn(el, m); });
  /* Leaving the page: send what is waiting. keepalive lets the last request finish after the tab has gone. */
  window.addEventListener("pagehide", () => { net.closing = true; commitActive(); flushDel(); });
  window.addEventListener("pageshow", () => { net.closing = false; });
  document.addEventListener("visibilitychange", () => { if (document.hidden) { commitActive(); flushDel(); } });
  window.addEventListener("beforeunload", e => { if (unsaved() && nq.err) { e.preventDefault(); e.returnValue = ""; } });
}
