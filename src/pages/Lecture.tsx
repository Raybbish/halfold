/* ---------- lecture ----------
   The lecture page and the body it shares with the shared page (pages/Shared.tsx), laid out as in the Studio design of
   2026-11-25 (lectureHead(), lectureBody(), pendingBody() in its 50-lecture.js): the head (LECTURE NOTES / course / week,
   the title in a serif, date and length), then notes that are not written yet, the retention notice, timeline, tabs.
   Ours on top of the design: the player bar at the bottom of the page, the retention notice, adding slides later, adding
   a recording to a study pack, an upload going on in the background. */
import { useLayoutEffect, type ReactNode } from "react";
import { CONFIG } from "../config";
import { fmt, pad2, plural } from "../lib/helpers";
import { store } from "../lib/store";
import { R, S, course, cur, daysLeft, dayMon, lecture, nf, setCur, state, type Tab } from "../state/app";
import type { Detail } from "../types";
import { loc, serverText, t } from "../i18n";
import { dateText, durText } from "../i18n/dates";
import { live } from "../features/recording/recorder";
import { recoverOrphan } from "../features/recording/orphan";
import { heardLive, retryNotes } from "../features/recording/finish";
import { isFiling, isWatching } from "../features/notes/watch";
import { addRecording, cancelUpload, ownReason, reupload, runUpload, up, upPct } from "../features/upload/upload";
import { hasAudio, pl, plLoad, plStop } from "../features/player/player";
import { Player } from "../features/player/PlayerBar";
import { Shell, Problem } from "../ui/Shell";
import { Timeline, edAttrs, edPlain } from "./lecture/parts";
import { inPlace } from "../features/notes/edit";
import { Notes } from "./lecture/Notes";
import { Slides } from "./lecture/Slides";
import { Transcript } from "./lecture/Transcript";
import { Cards } from "./lecture/Cards";
import { Quiz } from "./lecture/Quiz";
import { Ask } from "./lecture/Ask";
import { deleteModal, detailsModal, moreMenu, refreshLecture, saveShared, setTab, share } from "./lecture/actions";
import { limitModal } from "../ui/limit";
import { quotaBlocked } from "../features/billing";
import { quotaModal } from "./Plan";

/* A card for a lecture with no notes: p is interface text (translated here), or backend text already wrapped so that it
   is shown as it is. */
const Box = ({ h, p, btn }: { h: ReactNode; p: string | ReactNode; btn: ReactNode }) =>
  <div className="card wait"><h3>{h}</h3><p className="muted" style={{ marginBottom: 16 }}>{typeof p === "string" ? t(p) : p}</p>{btn}</div>;

/* Notes being written. The lecture is checked in the background (features/notes/watch.ts) and this page updates by
   itself; "Check again" appears only when nothing is checking any more (it gave up after a long wait). pack: a study
   pack made from the slide deck alone (source "slides"), which has its own words. */
const Writing = ({ id, pack }: { id: string; pack: boolean }) => <>
  <div className="card wait"><h3>{t(pack ? "Halfold is reading your slides" : "Halfold is writing your notes")}</h3><p className="muted">{t(pack ? "Explanations, key points, flashcards and a quiz, slide by slide. This usually takes about a minute." : "First the transcript, then notes, flashcards and a quiz. This usually takes about two minutes.")}</p>
    <div className="bar ind" role="progressbar" aria-label={t("Writing notes")}><b></b></div>
    <p className="small muted">{t("You do not have to wait here. This page updates by itself, and the lecture is on your home page when it is ready.")}</p>
    <div className="brow"><a className="btn light sm" href="#/home">{t("Go to home")}</a>{isWatching(id) ? null : <button className="btn light sm" onClick={refreshLecture}>{t("Check again")}</button>}</div></div>
  <HeardLive id={id} /></>;
/* A recording that ended in this visit: what the live transcript heard, to read while the notes are written. */
function HeardLive({ id }: { id: string }) { const segs = heardLive.get(id); if (!segs || !segs.length) return null;
  return <section className="lined" style={{ marginTop: 34 }}><h2>{t("What was said, as heard live")}</h2><p className="sub" style={{ margin: "6px 0 12px" }}>{t("The live transcript, to read while the notes are written. The notes may correct some words.")}</p>
    <div className="stream" data-notr="">{segs.map((s, i) => <div key={i} className="seg-line"><span className="ts">{fmt(s.t)}</span><div>{s.text}</div></div>)}</div></section>; }

/* The recording of this lecture is being uploaded in the background (features/upload/upload.ts). The bar and the
   percentage move without a redraw (paint() there finds #upBar and .upPct). */
function Uploading() { const pct = upPct();
  return <div className="card wait"><h3>{t("Uploading the recording")}</h3><p className="muted" data-notr="">{up.name}</p>
    <div className="bar" role="progressbar" aria-label={t("Upload progress")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><b id="upBar" style={{ width: pct + "%" }}></b></div>
    <p className="small muted"><b className="num upPct" data-notr="">{pct + "%"}</b>{" "}<span>{t("Keep this tab open until the upload finishes. You can use the rest of Halfold while you wait.")}</span></p>
    <div className="brow"><button className="btn light sm" data-act="cancelup" onClick={cancelUpload}>{t("Cancel upload")}</button></div></div>;
}
/* The upload failed. The file is still in memory: Send it again sends it to this same lecture. The reason is the server's
   message, shown as it is, or one of ours. A recording added to a study pack (up.keep) is only dropped: the pack stays. */
const UploadFailed = () =>
  <div className="card wait"><h3>{t("The upload did not finish")}</h3><p className="muted">{ownReason(up.err) ? t(up.err) : <span data-notr="">{up.err}</span>}</p>
    <p className="small muted">{t("The file is still selected, so you can send it again without choosing it.")}</p>
    <div className="brow"><button className="btn" data-act="retryup" onClick={() => runUpload()}>{t("Send it again")}</button><button className="btn light" onClick={cancelUpload}>{t(up.keep ? "Cancel" : "Delete this lecture")}</button></div></div>;

/* A lecture that was started but never got its notes, and is not being recorded or uploaded right now. What can be done
   depends on how it was made: the server refuses a file for a live recording, and refuses to make notes for an upload
   whose file never arrived. No source (an old lecture) is treated like a recording. */
function Unfinished() { const { l } = cur!, src = l.source;
  /* A study pack whose slide deck was sent but which was never started (the page closed in between). */
  if (src === "slides") return <div className="card wait"><h3>{t("This study pack was never made")}</h3><p className="muted">{t("It was started, but the study pack was not made. Make it from the slide deck, or delete it.")}</p>
    <div className="brow"><button className="btn" onClick={() => retryNotes(true)}>{t("Make the study pack")}</button><button className="btn light" onClick={deleteModal}>{t("Delete lecture")}</button></div></div>;
  const mine = !!S.orphan && S.orphan.id === l.id;
  const rec = !src || src === "record" || src === "tab";
  const finish = <button className="btn" data-act="finishnow" onClick={() => mine ? recoverOrphan() : retryNotes(true)}>{t("Make notes from what was recorded")}</button>;
  const send = <button className={"btn" + (src === "upload" ? "" : " light")} onClick={() => document.getElementById("fRe")!.click()}>{t("Send a recording file")}</button>;
  return <div className="card wait"><h3>{t("This lecture was never finished")}</h3><p className="muted">{t("It was started, but its notes were not made. Finish it from what was recorded, send the recording again, or delete it.")}</p>
    <input type="file" id="fRe" accept="audio/*,video/*" hidden onChange={e => { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) reupload(f); }} />
    <div className="brow">{rec ? finish : src === "link" ? (l.link ? <button className="btn" onClick={() => retryNotes(true)}>{t("Make notes from the link")}</button> : null) : send}<button className="btn light" onClick={deleteModal}>{t("Delete lecture")}</button></div></div>; }

/* A study pack made from the slides alone (detail.kind "slides"): it says what it covers and offers the other half, a
   recording of the class (features/upload/upload.ts addRecording). The notes are then written again from the recording
   with the slides; while the file goes, its upload is shown here instead. In the sample build the pack is the sample
   lecture, and says so. */
function PackNote({ d }: { d: Detail }) { const { l, shared } = cur!;
  if (d.kind !== "slides") return null;
  const sample = CONFIG.USE_MOCK ? <div className="alert calm noprint"><span className="tag">{t("Sample")}</span><span>{t("This build has no service connected, so this is a sample pack. With the service, the pack is written from your own slide deck.")}</span></div> : null;
  if (shared) return sample;
  if (up.id === l.id) return <>{sample}{up.state === "failed" ? <UploadFailed /> : <Uploading />}</>;
  if (l.source !== "slides") return sample;
  /* A recording uses recording time: when the week's free time is used up (pages/Plan.tsx), or the month's lectures on a
     server that counts them, the window says so before a file is chosen. */
  const u = S.usage, full = !!u && u.lecturesLimit != null && u.lecturesThisMonth != null && u.lecturesThisMonth >= u.lecturesLimit;
  const add = () => quotaBlocked(l.course) ? quotaModal() : full ? limitModal("This month's lectures are used up, and a recording makes this pack one of them.") : document.getElementById("fAddRec")!.click();
  return <>{sample}<input type="file" id="fAddRec" accept="audio/*,video/*" hidden onChange={e => { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) addRecording(f); }} />
    <div className="sheet addrec noprint"><div className="grow"><b>{t("This pack covers what is on the slides.")}</b><div className="small">{t("Lecturers say the rest out loud: the worked examples, the hints about the exam. Record the class, or add a recording, and that half is added here.")}</div></div>
      <div className="brow"><button className="btn sm" data-act="addrec" onClick={add}>{t("Add a recording")}</button><a className="btn light sm" href="#/new" onClick={() => { nf.mode = "record"; nf.courseId = l.course; nf.err = ""; }}>{t("Record the next class")}</a></div></div></>;
}

/* What the lecture page shows while there are no notes: the upload, notes being written, why they failed, a recording in
   progress or never finished. */
function Waiting() { const { l, shared } = cur!;
  if (!shared && up.id === l.id) return up.state === "failed" ? <UploadFailed /> : <Uploading />;
  /* lecture.error: why it failed, from the backend (a video link that needs a sign-in, ...), shown as it is, or in
     Chinese when it is one of our server's own sentences (serverText). */
  const pack = l.source === "slides";   // a study pack made from the slides alone
  if (l.status === "failed") return <Box h={t(pack ? "This study pack could not be written" : "These notes could not be written")} p={l.error ? <span data-notr="">{serverText(l.error)}</span> : pack ? "Something went wrong while the slide deck was being read. The file is still saved." : "Something went wrong while this lecture was being processed. The recording is still saved."} btn={<div className="brow"><button className="btn" data-act="retrynotes" onClick={() => retryNotes(false)}>{t("Try again")}</button><button className="btn light" onClick={deleteModal}>{t("Delete lecture")}</button></div>} />;
  if (l.status === "recording") return live.active && live.id === l.id
    ? <Box h={t("This lecture is being recorded")} p="The notes are written when you end the recording." btn={<a className="btn" href="#/live">{t("Return to the recording")}</a>} />
    : <Unfinished />;
  if (CONFIG.USE_MOCK && l.status !== "processing") return <Box h={<span data-notr="">{l.title}</span>} p="The sample data has full notes for one lecture, ECON 1001 week 9. Every lecture uses this same page." btn={<a className="btn" href="#/lecture/econ-w9">{t("Open ECON 1001 week 9")}</a>} />;
  return <Writing id={l.id} pack={pack} />;
}

/* The head of a lecture: where it belongs (LECTURE NOTES / course / week, in English as every page label is), what can be
   done with it, the title and the date and length. pending: there are no notes yet, so there is nothing to share. */
function Head({ pending }: { pending?: boolean }) { const { l, c, shared } = cur!;
  const crumb = <span className="meta crumb">{shared ? <span data-notr="">Shared notes</span> : <a href="#/home" data-notr="">Lecture notes</a>}{c ? <><span data-notr="">{"　/　"}</span>{shared ? <span data-notr="">{c.code}</span> : <a href={"#/course/" + encodeURIComponent(c.id)} data-notr="">{c.code}</a>}</> : null}{l.week ? <span data-notr="">{"　/　Week " + pad2(l.week)}</span> : null}</span>;
  const sh = shared ? S.shared[R.b] : undefined;   // the shared page: #/s/:id
  const acts = shared ? (S.token ? (sh && sh.example ? null : <button className="text noprint" onClick={saveShared}>{t("Save to my lectures →")}</button>) : <a className="text noprint" href="#/new">{t("Start your own →")}</a>)
    : <span className="row noprint" style={{ gap: "6px 18px" }}>{pending ? null : <button className="text" data-act="share" onClick={share}>{t("Share with class ↗")}</button>}<button className="text" data-act="more" onClick={moreMenu}>{t("More")}</button></span>;
  const ed = !shared && !pending && inPlace() && state.edit && !!cur!.d;   // the title is edited in place too (notes2)
  return <div className="readerhead"><div className="split">{crumb}{acts}</div>{ed ? <h1 className={String(l.title).length > 30 ? "long" : ""} data-notr="" {...edAttrs("t", "Lecture title. Click to edit.", false)} {...edPlain(l.title)}></h1> : <h1 className={String(l.title).length > 30 ? "long" : ""} data-notr="">{l.title}</h1>}
    <p className="sub"><span data-notr="">{[dateText(l.date), durText(l.duration)].filter(Boolean).join(" · ")}</span>{shared ? null : <> <button className="ts quiet noprint" data-act="rename" style={{ marginLeft: 8 }} onClick={detailsModal}>{t("Rename")}</button></>}</p></div>;
}

export function LectureBody() {
  /* The audio object lives in player.ts. After each draw it is loaded for this lecture, or stopped when there is none. */
  useLayoutEffect(() => { if (!cur || !cur.d) return; if (hasAudio()) plLoad(); else plStop(); });
  /* A topic or a line of the transcript opened from Find in your notes: brought into view once, and lit for a moment. */
  useLayoutEffect(() => { const id = state.goto; if (!id) return; state.goto = null; const el = document.getElementById(id); if (!el) return;
    el.scrollIntoView({ block: id.startsWith("sec-") ? "start" : "center" }); el.classList.add("flashin"); setTimeout(() => el.classList.remove("flashin"), 2600); });
  const { l, d, shared } = cur!;
  if (!d) {
    /* The sample build's other lectures (the sample data has no notes for them) are named in their own box already. */
    const sample = CONFIG.USE_MOCK && up.id !== l.id && (!l.status || l.status === "ready");
    return sample ? <Waiting /> : <><Head pending /><div style={{ marginTop: 26 }}><Waiting /></div></>;
  }
  const audio = hasAudio();
  /* How long a recording is kept depends on the student's plan. The backend may send audio.keptUntil (a date) or
     audio.expired. Both notices link to the plan page once the backend reports a plan-based limit (usage.audioDays). */
  const au = !shared && d.audio, left = au && au.keptUntil && !au.expired ? daysLeft(au.keptUntil) : null;
  const plans = S.usage && S.usage.audioDays ? <span className="acts"><a className="ts" href="#/plan">{t("See plans")}</a></span> : null;
  const keep = au && au.expired ? <div className="alert calm noprint"><span className="tag grey">{loc("Recording", "錄音")}</span><span>{t("The recording of this lecture is no longer kept. The notes, transcript, flashcards and quiz are still here.")}</span>{plans}</div>
    : au && left != null && left >= 0 && left <= 7 ? <div className="alert noprint"><span className="tag amber">{loc("Recording", "錄音")}</span><span>{t("The recording of this lecture is kept until " + dayMon(au.keptUntil!) + (left ? ", " + plural(left, "more day") : ", which is today") + ". The notes stay after that.")}</span>{plans}</div> : null;
  const hasSlides = d.slides && d.slides.length;
  /* A tab appears only when it has something in it; if the one on screen is gone, the notes come back. Ask: on the
     student's own lectures that have something to ask about. */
  const askable = !shared && (d.transcript.length > 0 || d.sections.some(s => s.points.some(p => p.t != null)));
  const tabs: [Tab, string][] = [["notes", "Notes"], ...(hasSlides ? [["slides", "Slides"] as [Tab, string]] : []), ...(d.transcript.length ? [["transcript", "Transcript"] as [Tab, string]] : []), ["cards", `Flashcards (${d.flashcards.length})`], ...(d.quiz.length ? [["quiz", `Quiz (${d.quiz.length})`] as [Tab, string]] : []), ...(askable ? [["ask", "Ask"] as [Tab, string]] : [])];
  if (!tabs.some(x => x[0] === state.tab)) state.tab = "notes";
  const Body = state.tab === "notes" ? Notes : state.tab === "slides" ? Slides : state.tab === "transcript" ? Transcript : state.tab === "cards" ? Cards : state.tab === "ask" ? Ask : Quiz;
  const bar = audio && ((state.tab !== "cards" && state.tab !== "quiz") || (pl.a && !pl.a.paused));
  return <>
    <Head />
    {l.link && !shared ? <p className="srclink noprint"><a className="text" href={l.link} target="_blank" rel="noopener">{t("Open the original video ↗")}</a></p> : null}
    {keep}{!shared && isFiling(l.id) ? <div className="alert calm noprint" role="status"><span className="tag">{t("Slides")}</span><span>{t("Halfold is putting your notes under the slides. This takes a minute or two, and you can keep reading.")}</span></div> : null}
    <PackNote d={d} />
    {d.kind === "slides" ? null : <Timeline d={d} dur={l.duration} pos={state.pos} />}
    <div id="tabtop"></div>
    <div className="tabs" role="tablist" style={{ marginTop: 22 }}>{tabs.map(([k, n]) => <button key={k} role="tab" aria-selected={state.tab === k} className={state.tab === k ? "on" : ""} onClick={() => setTab(k)}>{t(n)}</button>)}</div>
    <Body d={d} />{bar ? <Player /> : null}
  </>;
}

export function LecturePage({ id }: { id: string }) {
  const l = lecture(id); if (!l) return <Shell active="home"><Problem title="This lecture does not exist" text="It may have been deleted." /></Shell>;
  const c = course(l.course); store.set("lastLec", id);
  setCur({ l, c, d: S.detail[id], shared: false });
  return <Shell active=""><LectureBody /></Shell>;
}
