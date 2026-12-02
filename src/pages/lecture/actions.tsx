/* What the buttons on the lecture page do. The same functions as in sidenote.html, with render() written bump()
   and the dialogs written as JSX. */
import { CONFIG } from "../../config";
import { api } from "../../api/api";
import { bump } from "../../lib/bus";
import { R, S, can, course, cur, dayMon, lecture, state, type Tab } from "../../state/app";
import { commitActive } from "../../features/notes/edit";
import { act, closeModal, toast, uploadDialog, uploadProgress } from "../../state/overlay";
import { route } from "../../state/router";
import { isZh, loc, t } from "../../i18n";
import { plural } from "../../lib/helpers";
import { pl, plPlay, plSeek, segAt } from "../../features/player/player";
import { doExport } from "../../features/export";
import { holdWatch, isFiling, watchSlides } from "../../features/notes/watch";
import { forgetOrphan } from "../../features/recording/orphan";
import { forgetMarks } from "../../features/marks";
import { openModal } from "../../ui/Overlay";
import { css } from "../../ui/css";
import { val } from "../../ui/form";

const C = () => cur!, D = () => cur!.d!;

/* Every timestamp opens the transcript at that line (when there is one) and starts the recording from there (when there is one). */
export function jump(t: number) { const list = D().transcript; state.pos = t; state.tq = ""; plSeek(t);
  if (list.length) { const seg = segAt(t) || list[0]; state.hit = seg.t; state.tab = "transcript"; bump(); const el = document.getElementById("seg-" + seg.t); if (el) el.scrollIntoView({ block: "center", behavior: "smooth" }); } else bump();
  plPlay(); }
export function setTab(k: Tab) {
  state.tab = k; if (k === "transcript" && pl.a) { const s = segAt(state.pos); if (s) state.hit = s.t; }
  bump();
  const top = document.getElementById("tabtop"), y = top ? top.getBoundingClientRect().top : 0; if (y < 0) window.scrollBy(0, y);   // the tabs stick on phones: start the new tab from its top
}
export function refreshLecture() { delete S.detail[R.b]; route(); }
/* The kept notes carry what was saved, so coming back to the lecture (or Review) shows the same cards as known. */
export function progress() { if (C().shared) return; D().progress = { known: [...state.known].sort((a, b) => a - b) }; api.saveProgress(C().l.id, { known: [...state.known], quizScore: state.done ? state.score : null }).catch(() => {}); }
export function card(d: number) { const n = D().flashcards.length; state.fc = (state.fc + d + n) % n; state.flip = false; bump(); }
/* A card newly known here is one fewer waiting in Review. */
export function know() { if (!state.known.has(state.fc) && !C().shared && S.reviewCount) S.reviewCount--; state.known.add(state.fc); progress(); card(1); }

/* ---------- Ask: a question about this lecture ----------
   The answer belongs to the lecture it was asked about: one that arrives after the student has moved to another
   lecture is dropped. */
export async function askLecture(q: string) {
  q = q.trim(); if (!q || (state.ask && state.ask.busy)) return; const id = C().l.id;
  state.ask = { q, busy: true }; bump();
  let next: typeof state.ask;
  try { next = { q, res: await api.ask(id, q) }; } catch (e) { next = { q, err: (e as Error).message || "" }; }
  if (!cur || cur.l.id !== id) return;
  state.ask = next; if (R.a === "lecture" && state.tab === "ask") bump();
}

/* ---------- quiz ---------- */
export function quizOrder() { return state.order || D().quiz.map((_, i) => i); }
export function pick(i: number) { if (state.picked !== null || state.done) return; const o = quizOrder(), q = D().quiz[o[state.qi]]; if (!q || i >= q.opts.length) return; state.picked = i; if (i === q.a) state.score++; else state.wrong.push(o[state.qi]); bump(); }
export function nextQ() { if (state.picked === null) return; if (state.qi + 1 < quizOrder().length) { state.qi++; state.picked = null; } else { state.done = true; progress(); } bump(); }
export function restartQuiz() { Object.assign(state, { qi: 0, picked: null, score: 0, done: false, order: null, wrong: [] }); bump(); }
export function retryMissed() { Object.assign(state, { order: state.wrong.slice(), qi: 0, picked: null, score: 0, done: false, wrong: [] }); bump(); }
/* "Turn them into flashcards" (the designer's 2026-11-26 round): each question answered wrong becomes a card of this
   lecture, so it comes back in Review. The front is the question, the back the right answer and why; with notes2 the card
   keeps the question's moment of the lecture. A question that already has a card with the same front is left out, so the
   button goes once every missed question has one. */
export const missedCards = () => { const d = D(); return [...new Set(state.wrong)].map(i => d.quiz[i]).filter(q => q && !d.flashcards.some(f => f.q === q.q)); };
export function missedToCards() { const qs = missedCards(); if (!qs.length) return;
  act(async () => { const d = D(), id = C().l.id; let n = 0;
    try { for (const q of qs) { const body = { q: q.q, a: q.opts[q.a] + (q.why ? "\n" + q.why : ""), ...(q.t != null && can("notes2") ? { t: q.t } : {}) }, c = await api.addCard(id, body);
      d.flashcards.push(c && c.q ? c : body); n++; if (S.reviewCount != null) S.reviewCount++; } }
    finally { bump(); }   // the cards made before a failure are shown, and the button stays for the rest
    toast(loc(plural(n, "card") + " added. They will come up in Review.", "已加入 " + n + " 張閃卡，之後會在「溫習」裡出現。", "已加入 " + n + " 张闪卡，之后会在「复习」里出现。")); }); }

/* Arrow keys and Space for flashcards, 1 to 9 and Enter for the quiz. Registered once in main.tsx. */
export function onLectureKey(e: KeyboardEvent) {
  const tag = (e.target as Element).tagName;
  if (!cur || !cur.d || (R.a !== "lecture" && R.a !== "s") || document.getElementById("overlay")!.firstChild || /INPUT|TEXTAREA|SELECT/.test(tag) || (e.target as HTMLElement).isContentEditable || e.metaKey || e.ctrlKey || e.altKey) return;
  if (state.tab === "cards") { if (e.key === "ArrowRight") card(1); else if (e.key === "ArrowLeft") card(-1); else if (e.key === " " && tag !== "BUTTON") { e.preventDefault(); state.flip = !state.flip; bump(); } }
  else if (state.tab === "quiz" && !state.done) { if (/^[1-9]$/.test(e.key)) pick(+e.key - 1); else if (e.key === "Enter" && tag !== "BUTTON") nextQ(); }
}

/* ---------- More menu: copy and exports, add slides, edit title and course, delete ---------- */
export function moreMenu() { const au = C().d && C().d!.audio; openModal(() => <><h3 data-notr="">{C().l.title}</h3>{au && au.keptUntil && !au.expired ? <p className="small muted" style={css("margin-top:6px")}>{t("Recording kept until " + dayMon(au.keptUntil) + ".")}</p> : null}
  <div style={css("display:grid;gap:8px;margin-top:14px")}>{C().d && C().d!.sections.some(s => s.points.length) ? <button className="btn plain" data-act="x-copy" onClick={() => doExport("copy")}>{t("Copy the notes")}</button> : null}<button className="btn plain" onClick={() => doExport("pdf")}>{t("Print or save notes as PDF")}</button><button className="btn plain" onClick={() => doExport("md")}>{t("Download notes as Markdown")}</button><button className="btn plain" onClick={() => doExport("anki")}>{t("Download flashcards for Anki")}</button><button className="btn plain" onClick={() => doExport("txt")}>{t("Download transcript as text")}</button>{C().d && C().d!.audio && C().d!.audio!.url ? <a className="btn plain" href={C().d!.audio!.url!} download="">{t("Download recording")}</a> : null}
    {C().d && !C().d!.slides.length && !isFiling(C().l.id) ? <button className="btn plain" onClick={() => { closeModal(); pickSlides(); }}>{t("Add slides")}</button> : null}<button className="btn plain" onClick={detailsModal}>{t("Edit title and course")}</button><button className="btn plain" style={css("color:var(--red)")} onClick={deleteModal}>{t("Delete lecture")}</button></div></>); }
/* One dialog for the title and the course. Only what changed is sent. A new course drops the review packs of both courses
   from the store, so they load again with the lecture in its new place, and the exam dates of the lecture follow it. With
   one course there is no list to choose from. */
export function detailsModal() { const l = C().l;
  openModal(() => <><h3>{t("Edit title and course")}</h3><form onSubmit={e => { e.preventDefault(); doDetails(e.currentTarget); }}><label className="field"><span>{t("Title")}</span><input name="t" defaultValue={l.title} required maxLength={120} data-notr="" /></label>
    {S.courses.length > 1 ? <label className="field"><span>{t("Course")}</span><select name="c" defaultValue={l.course} data-notr="">{S.courses.map(c => <option key={c.id} value={c.id}>{c.code + (c.name ? ", " + c.name : "")}</option>)}</select></label> : null}
    <div style={css("display:flex;gap:10px;justify-content:flex-end")}><button type="button" className="btn plain" onClick={closeModal}>{t("Cancel")}</button><button className="btn primary">{t("Save changes")}</button></div></form></>); }
function doDetails(f: HTMLFormElement) { const l = C().l, title = val(f, "t").trim(), sel = f.elements.namedItem("c"), courseId = sel ? val(f, "c") : l.course;
  if (!title) return;
  const p: { title?: string; course?: string } = {}; if (title !== l.title) p.title = title; if (courseId !== l.course) p.course = courseId;
  if (!p.title && !p.course) { closeModal(); return; }
  act(async () => { const from = l.course, to = course(courseId); await api.updateLecture(l.id, p);
    if (p.title) l.title = title;
    if (p.course) { l.course = courseId; if (to) S.upcoming.forEach(u => { if (u.lecture === l.id) u.course = to.code; }); delete S.pack[from]; delete S.pack[courseId]; }
    closeModal(); toast(p.course && to ? "Moved to " + to.code : "Changes saved"); bump(); }); }
/* ---------- adding slides after the lecture (added after the migration) ----------
   For a lecture whose notes were made without slides. The PDF is sent with the same upload as on New lecture (progress
   bar, Cancel); the backend then files the existing points under the slides, keeping the student's own notes and edits,
   and reports "processing" until that is done. Only the upload waits in a dialog (it can be cancelled); the filing is
   checked in the background (watchSlides in features/notes/watch.ts) while the notes stay readable, with a notice on the
   lecture page, and a notice at the end says whether the notes are now under the slides. */
export function pickSlides() {
  const old = document.getElementById("slidesPick"); if (old) old.remove();   // left over when the last picker was closed without a file
  const i = document.createElement("input"); i.type = "file"; i.accept = "application/pdf,.pdf"; i.id = "slidesPick"; i.hidden = true;
  i.onchange = () => { const f = i.files && i.files[0]; i.remove(); if (f) addSlides(f); };
  document.body.appendChild(i); i.click();
}
function addSlides(f: File) {
  if (!/pdf$/i.test(f.type || f.name)) { toast("Slides need to be a PDF."); return; }
  if (f.size > CONFIG.MAX_UPLOAD_MB * 1048576) { toast("That file is larger than " + CONFIG.MAX_UPLOAD_MB + " MB."); return; }
  const id = C().l.id, stop = new AbortController();
  act(async () => { holdWatch(id, true); try {
    uploadDialog(f.size, () => stop.abort());
    try { await api.uploadSlides(id, f, { signal: stop.signal, onProgress: (sent, of) => uploadProgress(f.size * sent / of, f.size) }); }
    catch (e) { if ((e as Error).name !== "AbortError") throw e; closeModal(); toast("Upload cancelled."); return; }
  } finally { holdWatch(id, false); }
  /* Sent: the server now files the notes under the slides. That is checked in the background; the notes stay readable. */
  closeModal(); const l = lecture(id); if (l) l.status = "processing"; S.homeLoaded = false;
  watchSlides(id); toast("Slides added. Hal is putting your notes under them."); bump(); });
}

export function deleteModal() { openModal(() => <><h3>{t("Delete this lecture?")}</h3><p className="muted">{t("The recording, notes, flashcards, quiz and any shared link will be removed. This cannot be undone.")}</p>
  <div style={css("display:flex;gap:10px;justify-content:flex-end;margin-top:16px")}><button className="btn plain" onClick={closeModal}>{t("Keep lecture")}</button><button className="btn dark" onClick={doDelete}>{t("Delete lecture")}</button></div></>); }
/* An interrupted recording on this device (the never-finished card offers Delete for it too) is forgotten with its lecture,
   as Discard it would. */
function doDelete() { act(async () => { const id = C().l.id, c = C().c; await api.deleteLecture(id); forgetMarks(id); S.lectures = S.lectures.filter(x => x.id !== id); delete S.detail[id];
  if (S.orphan && S.orphan.id === id) await forgetOrphan();
  closeModal(); toast("Lecture deleted"); location.hash = c ? "#/course/" + encodeURIComponent(c.id) : "#/home"; }); }

/* ---------- sharing ---------- */
/* Share with class: the first time, the window says what a link does and makes it only on "Make the link" (opening the
   window used to make a public link at once). With a link already made it shows the link. */
const shareWhat = () => t("Anyone with the link can read the notes, transcript, flashcards and quiz" + (CONFIG.SHARE_AUDIO ? ", and play the recording" : ". The recording stays private") + ". They cannot see your other lectures.");
export function share() { const l = C().l; if (l.shareUrl) return shareModal();
  openModal(() => <><h3>{t("Share with your class")}</h3><p className="muted">{t("This makes a link. Nothing is public until you make it.")}{isZh() ? "" : " "}{shareWhat()}</p>
    <div style={css("display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap")}><button className="btn plain" onClick={closeModal}>{t("Cancel")}</button><button className="btn primary" data-act="mklink" onClick={makeShareLink}>{t("Make the link")}</button></div></>); }
function makeShareLink() { act(async () => { const l = C().l; if (!l.shareUrl) { const r = await api.createShareLink(l.id); l.shareUrl = r.url; } shareModal(); }); }
function shareModal() { const l = C().l;
  openModal(() => <><h3>{t("Share with your class")}</h3><p className="muted">{shareWhat()}</p>
    <div className="copy"><input id="shareUrl" readOnly defaultValue={l.shareUrl || ""} aria-label={t("Share link")} /><button className="btn primary sm" onClick={copyLink}>{t("Copy link")}</button></div>
    <div style={css("display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap")}><span style={css("display:flex;gap:10px;flex-wrap:wrap")}><a className="btn plain" href={l.shareUrl || ""}>{t("Preview shared page")}</a>{typeof navigator.share === "function" ? <button className="btn plain" onClick={nativeShare}>{t("Send to an app")}</button> : null}</span><button className="btn plain" style={css("color:var(--red)")} onClick={stopSharing}>{t("Stop sharing")}</button></div></>); }
function nativeShare() { const l = C().l; try { Promise.resolve(navigator.share({ title: l.title, text: (C().c ? C().c!.code + ": " : "") + l.title, url: l.shareUrl || "" })).catch(() => {}); } catch (e) {} }
function copyLink() { const i = document.getElementById("shareUrl") as HTMLInputElement; i.select(); const fb = () => { try { document.execCommand("copy"); } catch (_) {} }; try { navigator.clipboard.writeText(i.value).catch(fb); } catch (e) { fb(); } toast("Link copied"); }
/* The shared page this visit loaded is kept under the id in the link (#/s/:id). A backend gives the link an id of its
   own, so that is the one forgotten here; in sample mode it is the lecture's id. */
function stopSharing() { act(async () => { const l = C().l, sid = (l.shareUrl || "").split("#/s/")[1]; await api.revokeShareLink(l.id); l.shareUrl = null; delete S.shared[sid ? decodeURIComponent(sid) : l.id]; closeModal(); toast("Sharing stopped. The old link no longer works."); }); }
export function saveShared() { act(async () => { const l = await api.saveShared(R.b); S.homeLoaded = false; toast("Saved to your lectures"); location.hash = "#/lecture/" + encodeURIComponent(l.id); }); }

/* ---------- editing notes ---------- */
let editing: { si: number; pi?: number } | null = null;
function pointModal(title: string, text: string, fn: (text: string) => void) { openModal(() => <><h3>{t(title)}</h3><form onSubmit={e => { e.preventDefault(); fn(val(e.currentTarget, "t")); }}><label className="field"><span>{t("Note")}</span><textarea name="t" rows={4} required maxLength={600} data-notr="" defaultValue={text}></textarea></label>
  <div style={css("display:flex;gap:10px;justify-content:flex-end")}><button type="button" className="btn plain" onClick={closeModal}>{t("Cancel")}</button><button className="btn primary">{t("Save note")}</button></div></form></>); }
export function editPoint(si: number, pi: number) { editing = { si, pi }; pointModal("Edit note", D().sections[si].points[pi].text, saveEdit); }
function saveEdit(text: string) { text = text.trim(); if (!text) return; const { si, pi } = editing as { si: number; pi: number }; act(async () => { await api.updatePoint(C().l.id, si, pi, { text }); D().sections[si].points[pi].text = text; closeModal(); toast("Note saved"); bump(); }); }
export function addPoint(si: number) { editing = { si }; pointModal("Add a note", "", saveAdd); }
function saveAdd(text: string) { text = text.trim(); if (!text) return; const { si } = editing!; act(async () => { const p = await api.addPoint(C().l.id, si, text); D().sections[si].points.push(p || { t: null, text, mine: true, off: false, slide: null }); closeModal(); toast("Note added"); bump(); }); }
export function delPoint(si: number, pi: number) { editing = { si, pi }; openModal(() => <><h3>{t("Delete this note?")}</h3><p className="muted" data-notr="">{D().sections[si].points[pi].text}</p><div style={css("display:flex;gap:10px;justify-content:flex-end;margin-top:16px")}><button className="btn plain" onClick={closeModal}>{t("Keep note")}</button><button className="btn dark" onClick={doDelPoint}>{t("Delete note")}</button></div></>); }
function doDelPoint() { const { si, pi } = editing as { si: number; pi: number }; act(async () => { await api.deletePoint(C().l.id, si, pi); D().sections[si].points.splice(pi, 1); closeModal(); toast("Note deleted"); bump(); }); }
/* ---------- flashcards written by the student (notes2) ----------
   Add a card, Edit this card and Delete this card on the Flashcards tab, and Make a flashcard under a note being edited,
   which starts the card from that note and keeps its time: the back of the card then links to that moment. Its dialogs are
   the old note dialogs: Cancel, then the yellow Save on the right. */
let cardFrom: { t: number | null } | null = null;
const CardFields = ({ q, a }: { q: string; a: string }) => <><label className="field"><span>{t("Front (the question)")}</span><textarea name="q" rows={2} required maxLength={2000} data-notr="" defaultValue={q}></textarea></label>
  <label className="field"><span>{t("Back (the answer)")}</span><textarea name="a" rows={3} required maxLength={2000} data-notr="" defaultValue={a}></textarea></label></>;
export function cardModal(si?: number, pi?: number) { commitActive(); const p = si != null && pi != null ? D().sections[si].points[pi] : null; cardFrom = p ? { t: p.t } : null;
  openModal(() => <><h3>{t("Add a card")}</h3><form onSubmit={e => { e.preventDefault(); doAddCard(e.currentTarget); }}><CardFields q="" a={p ? p.text : ""} />
    <div style={css("display:flex;gap:10px;justify-content:flex-end")}><button type="button" className="btn plain" onClick={closeModal}>{t("Cancel")}</button><button className="btn primary">{t("Save card")}</button></div></form></>); }
function doAddCard(f: HTMLFormElement) { const q = val(f, "q").trim(), a = val(f, "a").trim(); if (!q || !a) return; const from = cardFrom, tt = from && from.t != null ? from.t : null;
  act(async () => { const body = tt != null && can("notes2") ? { q, a, t: tt } : { q, a }, c = await api.addCard(C().l.id, body); D().flashcards.push(c && c.q ? c : body); if (S.reviewCount != null) S.reviewCount++; closeModal();
    if (from) toast("Card added to this lecture's flashcards"); else { toast("Card added"); state.tab = "cards"; state.fc = D().flashcards.length - 1; state.flip = false; } bump(); }); }
export function editCardModal() { const f = D().flashcards[state.fc]; if (!f) return;
  openModal(() => <><h3>{t("Edit this card")}</h3><form onSubmit={e => { e.preventDefault(); doEditCard(e.currentTarget); }}><CardFields q={f.q} a={f.a} />
    <div style={css("display:flex;gap:10px;justify-content:flex-end")}><button type="button" className="btn plain" onClick={closeModal}>{t("Cancel")}</button><button className="btn primary">{t("Save card")}</button></div></form></>); }
function doEditCard(form: HTMLFormElement) { const q = val(form, "q").trim(), a = val(form, "a").trim(), i = state.fc, f = D().flashcards[i]; if (!q || !a || !f) return; if (q === f.q && a === f.a) { closeModal(); return; }
  act(async () => { const r = await api.updateCard(C().l.id, i, { q, a }); Object.assign(f, r && r.q ? r : {}, { q, a }); state.flip = false; closeModal(); toast("Card saved"); bump(); }); }
/* The cards after it move up one place, and so do the ones marked as known (the server does the same with progress.known). */
export function delCard() { const i = state.fc, d = D(); if (!d.flashcards[i]) return;
  act(async () => { await api.deleteCard(C().l.id, i); const known = state.known.has(i); d.flashcards.splice(i, 1);
    state.known = new Set([...state.known].filter(x => x !== i).map(x => x > i ? x - 1 : x)); d.progress = { known: [...state.known].sort((a, b) => a - b) };
    if (!known && S.reviewCount) S.reviewCount--; state.fc = Math.max(0, Math.min(i, d.flashcards.length - 1)); state.flip = false; toast("Card deleted"); bump(); }); }

export function feedbackModal() { openModal(() => <><h3>{t("What is wrong in these notes?")}</h3><form onSubmit={e => { e.preventDefault(); sendFeedback(val(e.currentTarget, "t")); }}><label className="field"><span>{t("Tell us what the lecturer actually said, or what is missing")}</span><textarea name="t" rows={4} required maxLength={1000} data-notr=""></textarea></label>
  <div style={css("display:flex;gap:10px;justify-content:flex-end")}><button type="button" className="btn plain" onClick={closeModal}>{t("Cancel")}</button><button className="btn primary">{t("Send")}</button></div></form></>); }
function sendFeedback(text: string) { act(async () => { await api.sendFeedback(C().l.id, text.trim()); closeModal(); toast("Thank you. This helps Hal write better notes."); }); }
