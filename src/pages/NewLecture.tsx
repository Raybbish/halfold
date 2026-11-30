/* ---------- new lecture ----------
   Record with the microphone, record a browser tab (online class), upload a file, paste a video link, or make a study
   pack from the slide deck alone (Slides only: no recording, and it does not use the recording time). Laid out as in the
   Studio design of 2026-11-25 (newPage() in its 60-new-rec.js): a row of buttons for the five ways, the form, and a card
   that says what the way chosen does.
   What has been typed or chosen is kept in nf, as before, so it is still there after a redraw or an error. */
import type { ReactNode } from "react";
import type { Lecture, Source } from "../types";
import { CONFIG } from "../config";
import { api } from "../api/api";
import { mb } from "../lib/helpers";
import { store } from "../lib/store";
import { bump } from "../lib/bus";
import { LANGS, R, S, course, nf } from "../state/app";
import { act, busy, closeModal, toast } from "../state/overlay";
import { LANG, t, trs } from "../i18n";
import { live, beginRecording } from "../features/recording/recorder";
import { finalize } from "../features/recording/finish";
import { CAN_TAB } from "../features/recording/tabAudio";
import { startUpload, uploading } from "../features/upload/upload";
import { Shell, addCourseModal } from "../ui/Shell";
import { openModal } from "../ui/Overlay";
import { isQuota, quotaBlocked } from "../features/billing";
import { UsageNote } from "./Home";
import { quotaModal } from "./Plan";

type FileKey = "file" | "slides";
function FileBox({ k, id, accept, empty }: { k: FileKey; id: string; accept: string; empty: ReactNode }) { const f = nf[k];
  return <><input type="file" id={id} accept={accept} hidden onChange={e => pickFile(k, e.currentTarget)} />{f ? <div className="filechip"><span data-notr=""><b>{f.name}</b>{" "}<span className="muted num">{mb(f.size)}</span></span><button type="button" className="ts" onClick={() => { nf[k] = null; bump(); }}>{t("Remove")}</button></div> : <div className="drop" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); dropFile(k, e.nativeEvent); }}>{empty}</div>}</>; }
function pickFile(key: FileKey, input: HTMLInputElement) { setFile(key, input.files![0]); }
function dropFile(key: FileKey, e: DragEvent) { setFile(key, e.dataTransfer!.files[0]); }
function setFile(key: FileKey, f: File | undefined) { if (!f) return; if (f.size > CONFIG.MAX_UPLOAD_MB * 1048576) { toast("That file is larger than " + CONFIG.MAX_UPLOAD_MB + " MB."); return; }
  if (key === "slides" && !/pdf$/i.test(f.type || f.name)) { toast("Slides need to be a PDF."); return; } nf[key] = f; nf.err = ""; bump(); }

const mode = (m: Source) => () => { nf.mode = m; nf.err = ""; bump(); };

/* The course of the new lecture. The list holds only the student's courses; Add a course is a button of its own, and the
   course added there is chosen (doAddCourse sets nf.courseId). sidenote.html had Add a course as the last item of the list:
   with no course yet it was the only item and already chosen, so choosing it did nothing. With no course yet there is no
   list, only a line saying so and the button. */
function CourseField() {
  const add = <button type="button" className="ts" onClick={addCourseModal}>{t("Add a course")}</button>;
  if (!S.courses.length) return <div className="field"><span>{t("Course")}</span><div className="nocourse sub">{t("You have no courses yet. Every lecture belongs to a course, so add one first.")}{" "}{add}</div></div>;
  return <div className="field"><span className="field-h"><label htmlFor="fCourse">{t("Course")}</label>{add}</span>
    <select id="fCourse" data-notr="" defaultValue={nf.courseId || undefined} onChange={e => { nf.courseId = e.currentTarget.value; }}>{S.courses.map(c => <option key={c.id} value={c.id}>{c.code + (c.name ? ", " + c.name : "")}</option>)}</select></div>;
}

/* The course used last (kept on this device), else the first one. */
const firstCourse = () => { const lc = store.get("lastCourse"); return lc && course(lc) ? lc : S.courses[0] ? S.courses[0].id : null; };

/* The title when none was typed: the date and the time, in the interface language ("Lecture, Mon 16 Nov, 14:05",
   "11月16日週一 14:05 課堂"). The time keeps two lectures of one day apart. */
export function defaultTitle(): string {
  const now = new Date(), d = now.toLocaleDateString(LANG === "en" ? "en-GB" : LANG === "zh-Hans" ? "zh-CN" : "zh-HK", { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
  const hm = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return LANG === "en" ? "Lecture, " + d + ", " + hm : d + " " + hm + (LANG === "zh-Hans" ? " 课堂" : " 課堂");
}

/* One tap from the home page: record with the last course used and a dated title. With no course yet, a course called
   "My classes" is made first. Goes through submitNew(), so the recording tip and the daily limit work as on New lecture. */
let starting = false;   // the first course is being made: a second tap must not make another
export async function quickRecord(): Promise<void> {
  if (live.active) { location.hash = "#/live"; return; }
  if (nf.busy || starting) return;
  let cid = firstCourse();
  if (!cid) { starting = true; try { const c = await api.addCourse(trs("My classes"), ""); if (!S.courses.some(x => x.id === c.id)) S.courses.push(c); cid = c.id; } catch (e) { toast((e as Error).message || "Something went wrong. Try again.", { error: true }); return; } finally { starting = false; } }
  Object.assign(nf, { mode: "record", courseId: cid, title: "", err: "", slides: null, lang: S.settings.classLanguage || "en" });
  submitNew();
}

/* The ways in (the Studio design's MODES): a short name for its button and a line that says when to use it. Recording a
   tab is offered only where the browser can do it. */
const MODES: [Source, string, string][] = [["record", "Record in the room", "Open the microphone before class starts. After class, check the notes against the timestamps."],
  ["tab", "Record an online class", "Share the browser tab that is playing the class, with tab audio turned on. Only the sound is recorded. Desktop Chrome or Edge."],
  ["upload", "Upload a recording", "Start from an audio or video file you already have."],
  ["link", "Video link", "For classes with a replay that anyone with the link can open."],
  ["slides", "Slides only", "The lecturer's PDF is enough to start: explanations, key points, flashcards and a quiz. Add a recording to it later."]];

export function NewLecture() {
  const m = nf.mode; if (!nf.courseId || !course(nf.courseId)) nf.courseId = firstCourse(); if (!nf.lang) nf.lang = S.settings.classLanguage || "en";
  const modes = MODES.filter(x => x[0] !== "tab" || CAN_TAB), cur = modes.find(x => x[0] === m) || modes[0], recMode = m === "record" || m === "tab";
  const pick = (id: string, label: string) => <button type="button" className="ts" onClick={() => document.getElementById(id)!.click()}>{t(label)}</button>;
  return <Shell active="new">
    <span className="meta" data-notr="">New lecture</span><h1>{t("How will you take this class?")}</h1>
    {live.active ? <div className="alert"><span className="tag amber">{t("Recording")}</span><span>{t("A recording is already running. End it before starting another.")}</span><span className="acts"><a className="ts" href="#/live">{t("Return")}</a></span></div> : null}
    <div className="modes" role="radiogroup" aria-label={t("How to add the lecture")}>{modes.map(([k, n]) => <button key={k} type="button" role="radio" aria-checked={m === k} data-act={"mode-" + k} className={"mode" + (m === k ? " on" : "")} onClick={mode(k)}>{t(n)}</button>)}</div>
    <div className="twocol">
      <form className="form lined" onSubmit={e => { e.preventDefault(); submitNew(); }}>
        <CourseField />
        <label className="field"><span>{t("Lecture title (optional)")}</span><input placeholder={t("Week 10 · Market structure")} maxLength={120} defaultValue={nf.title} onChange={e => { nf.title = e.currentTarget.value; }} /></label>
        {m === "upload" ? <div className="field"><span>{t("Audio or video file")}</span><FileBox k="file" id="fRec" accept="audio/*,video/*" empty={<>{t("Drop an audio or video file here, or")} {pick("fRec", "choose a file")}<div className="small">{t("MP3, M4A, WAV, MP4. Up to " + CONFIG.MAX_UPLOAD_MB + " MB.")}</div></>} /></div> : null}
        {m === "link" ? <label className="field"><span>{t("Video link")}</span><input type="url" placeholder="https://" defaultValue={nf.link} onChange={e => { nf.link = e.currentTarget.value; }} /></label> : null}
        {m === "slides" ? null : <label className="field"><span>{t("Language spoken in class")}</span><select name="lang" defaultValue={nf.lang} onChange={e => { nf.lang = e.currentTarget.value; }}>{LANGS.map(([v, n]) => <option key={v} value={v}>{t(n)}</option>)}</select></label>}
        <div className="field"><span>{t(m === "slides" ? "Slide deck (PDF)" : "Slides for this class (optional)")}</span><FileBox k="slides" id="fSl" accept="application/pdf,.pdf" empty={m === "slides" ? <>{t("Drop the lecturer's slide deck here as a PDF, or")} {pick("fSl", "choose a PDF")}</> : <>{t("Add the slide deck as a PDF and each note is filed under its slide.")} {pick("fSl", "Choose a PDF")}</>} /></div>
        {nf.err ? <p className="err" role="alert">{t(nf.err)}</p> : null}
        <button className="btn wide" data-act="submit-new" disabled={nf.busy || (recMode && live.active)}>{t(recMode ? "Start recording" : m === "link" ? "Save lecture" : m === "slides" ? "Make the study pack" : "Make notes")}</button>
      </form>
      <aside className="stack"><div className="sheet"><h3>{t(cur[1])}</h3><p>{t(cur[2])}</p>
        {m === "slides" ? <p className="sub">{t("No recording is needed, and this does not use your recording time.")}</p> : null}
        {m === "record" ? <p className="sub">{t("Your browser will ask to use the microphone. On a laptop, recording continues while you use other tabs. On a phone, keep this page open and the screen on.")}</p> : null}
        {m === "tab" ? <p className="sub">{t("Your browser will ask what to share. Choose the tab that is playing the class and turn on the option to share tab audio.")}</p> : null}
        {(S.billing || S.usage) && m !== "slides" ? <p><UsageNote /></p> : null}</div></aside>
    </div>
  </Shell>;
}

/* The reason a lecture could not start: on New lecture under the form, elsewhere (home) as a red notice. */
function startFailed(msg: string) { if (R.a === "new") { nf.err = msg; bump(); } else { nf.err = ""; toast(msg, { error: true }); } }

function submitNew() {
  if (nf.busy) return;   // already sending: a second click or Enter must not create a second lecture
  if (!nf.courseId) return startFailed("Add a course first.");
  if (nf.mode === "upload" && !nf.file) return startFailed("Choose the recording to upload.");
  if (nf.mode === "upload" && uploading()) return startFailed("Another upload is still running. Wait for it to finish first.");
  if (nf.mode === "link" && !/^https?:\/\/\S+\.\S+/.test(nf.link.trim())) return startFailed("Paste the full link, starting with https://");
  if (nf.mode === "slides" && !nf.slides) return startFailed("Choose the slide deck to read.");
  /* The week's free time used up (GET /home billing): the window that explains it and offers the ways on, before the
     microphone is asked for or a file sent. A study pack from the slides alone uses no recording time. */
  if (nf.mode !== "slides" && quotaBlocked(nf.courseId)) { nf.err = ""; quotaModal(); return; }
  const recMode = nf.mode === "record" || nf.mode === "tab";
  if (recMode && S.usage && S.usage.minutesToday >= S.usage.minutesLimit) return startFailed("You have used today's recording minutes. Upload a recording instead, or come back tomorrow.");
  if (recMode && !store.get("recTip")) return recTipModal();
  nf.err = ""; nf.busy = true; bump();   // grey out the button while the lecture is being created
  const done = () => { Object.assign(nf, { title: "", file: null, slides: null, link: "", busy: false }); };
  act(async () => {
    try {
      const typed = nf.title.trim(); let lec: Lecture;
      /* No recording time left (402 or 429, with the reason): a window that explains it and offers the next step
         (pages/Plan.tsx quotaModal), on Home as on New lecture. */
      try { lec = await api.createLecture({ courseId: nf.courseId!, title: typed || defaultTitle(), autoTitle: !typed, language: nf.lang!, source: nf.mode }); }
      catch (e) { if (isQuota(e)) { nf.err = ""; quotaModal(e); return; } throw e; }
      if (recMode) { const code = course(nf.courseId)!.code; store.set("lastCourse", nf.courseId!);
        if (!S.lectures.some(x => x.id === lec.id)) S.lectures.unshift(lec);
        /* The microphone (or the tab) was refused: the lecture just made is deleted again, and the reason shown. */
        try { await beginRecording(lec, code, nf.mode); }
        catch (e) { api.deleteLecture(lec.id).catch(() => {}); S.lectures = S.lectures.filter(x => x.id !== lec.id); startFailed((e as Error).message); return; }
        if (nf.slides) api.uploadSlides(lec.id, nf.slides).catch(() => toast("Slides did not upload. The notes will be made without them."));
        done(); location.hash = "#/live"; return; }
      /* A study pack from the slides alone: the PDF is sent, then the pack is started and the lecture page shows it being
         written. A PDF the server refuses deletes the lecture just made, so nothing empty is left; the form keeps the file. */
      if (nf.mode === "slides") { if (!S.lectures.some(x => x.id === lec.id)) S.lectures.unshift(lec); store.set("lastCourse", nf.courseId!);
        busy("Uploading the slides", "A few seconds.");
        try { await api.uploadSlides(lec.id, nf.slides!); }
        catch (e) { api.deleteLecture(lec.id).catch(() => {}); S.lectures = S.lectures.filter(x => x.id !== lec.id); closeModal(); startFailed((e as Error).message || "The upload failed."); return; }
        done(); await finalize(lec.id, 0); return; }
      /* An upload goes on in the background (features/upload/upload.ts): straight to the lecture page, which shows it. */
      if (nf.mode === "upload") { if (!S.lectures.some(x => x.id === lec.id)) S.lectures.unshift(lec); S.detail[lec.id] = null;
        startUpload(lec.id, nf.file!, nf.slides); done(); location.hash = "#/lecture/" + encodeURIComponent(lec.id); return; }
      busy("Uploading", "Keep this page open until the upload finishes.");
      /* A link the backend refuses (not public, mistyped): the lecture just made for it is deleted, so no empty lecture
         is left counting toward the month's lectures; the form keeps the link to correct. */
      try { await api.attachLink(lec.id, nf.link.trim()); }
      catch (e) { api.deleteLecture(lec.id).catch(() => {}); S.lectures = S.lectures.filter(x => x.id !== lec.id);
        if (isQuota(e)) { closeModal(); nf.err = ""; quotaModal(e); return; } throw e; }   // the recording time ran out meanwhile (the server checks again here)
      if (nf.slides) await api.uploadSlides(lec.id, nf.slides);
      done(); await finalize(lec.id, 0);
    } finally { nf.busy = false; if (R.a === "new") bump(); }   // enable the button again if the page is still showing (after an error)
  });
}

/* Shown once, before the first recording on this device. */
function recTipModal() { openModal(() => <><h3>{t("Before you record")}</h3>
  <ul style={{ margin: "14px 0", display: "grid", gap: 6 }}><li>{t("Check that recording is allowed in this class. Ask the lecturer if you are not sure.")}</li><li>{t("Sit where you can hear the lecturer clearly.")}</li><li>{t("On a phone, keep this page open and the screen on.")}</li></ul>
  <div className="acts"><button className="btn plain" onClick={closeModal}>{t("Not now")}</button><button className="btn" onClick={() => { store.set("recTip", "1"); closeModal(); submitNew(); }}>{t("Start recording")}</button></div></>); }
