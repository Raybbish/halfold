/* ---------- recording screen ----------
   The Studio design of 2026-11-25 (livePage() in its 60-new-rec.js): one narrow column, with the large clock, then marks,
   Catch me up, the title and course, and the live transcript.
   The clock (.clk, written 00:00 on this page) and the level meter (#lvl) are written by the recorder's timers directly,
   without a redraw. New transcript lines and alerts arrive through applyChunk(), which redraws in place and scrolls
   #stream to the end. */
import { CONFIG } from "../config";
import { clock2, fmt, plural } from "../lib/helpers";
import { bump } from "../lib/bus";
import { closeModal } from "../state/overlay";
import { t } from "../i18n";
import { S } from "../state/app";
import { live, togglePause, saveLiveMeta } from "../features/recording/recorder";
import { doDiscard, endLive, recap } from "../features/recording/finish";
import { addLiveNote, addMark } from "../features/marks";
import { Shell } from "../ui/Shell";
import { UsageLive } from "./Plan";
import { openModal } from "../ui/Overlay";

const Stream = () => live.segs.length ? <>{live.segs.map((s, i) => <div key={i} className="seg-line"><span className="ts">{fmt(s.t)}</span><div data-notr="">{s.text}</div></div>)}</> : <p className="muted" style={{ padding: 14 }}>{t("Text appears about half a minute after the lecturer starts speaking.")}</p>;
const LiveAlert = () => live.alert ? <div className="alert" role="alert"><span className="tag amber">{t(live.alert.kind)}</span><span data-notr="">{live.alert.text}</span><span className="acts"><button className="ts" onClick={() => { live.alert = null; bump(); }}>{t("Dismiss")}</button></span></div> : null;

/* The notes typed in class so far, with their times. */
function LiveNotes() { const ns = live.marks.filter(m => m.kind === "note"); if (!ns.length) return null;
  return <><div className="livenotes" data-notr="">{ns.map((m, i) => <div key={i} className="markline"><span className="ts">{fmt(m.t)}</span><div>{m.text}</div></div>)}</div><p className="small muted" style={{ marginTop: 8 }}>{t("Your notes will be waiting at the top of the notes after class.")}</p></>; }

function discardModal() { openModal(() => <><h3>{t("Discard this recording?")}</h3><p className="muted">{t("Nothing recorded so far will be kept.")}</p><div className="acts"><button className="btn plain" onClick={closeModal}>{t("Keep recording")}</button><button className="btn danger" onClick={doDiscard}>{t("Discard recording")}</button></div></>); }

export function Live() {
  const n = live.marks.length;
  return <Shell active="new"><div className="narrow">
    <span className="meta" data-notr="">{"Recording　/　" + live.courseCode}</span><h1>{t(live.source === "tab" ? "Online class" : "Class recording")}</h1>
    <div className={"lined panel live-top" + (live.paused ? " paused" : "")}><p className="sub">{t(live.paused ? "Paused" : "Recording")}</p>
      <div className="bigtime clk" aria-label={t("Recording time")} data-notr="">{clock2(live.sec)}</div>{live.mic === "on" ? <div className="lvl" title={t("Microphone level")}><b id="lvl"></b></div> : null}
      <div className="row"><button className="btn light" data-act="pause" onClick={togglePause}>{t(live.paused ? "Resume" : "Pause")}</button><button className="btn" data-act="end" onClick={endLive}>{t("End and make notes")}</button><button className="ts quiet" data-act="discard" onClick={discardModal}>{t("Discard")}</button></div><UsageLive /></div>
    {live.micNote ? <div className="alert"><span className="tag amber">{t("Microphone")}</span><span>{t(live.micNote + (live.mic === "none" && CONFIG.USE_MOCK ? " The sample transcript below still plays so you can see the screen." : ""))}</span></div> : null}
    {live.netNote ? <div className="alert"><span className="tag amber">{t("Connection")}</span><span>{t(live.netNote)}</span></div> : null}
    <div id="liveAlert"><LiveAlert /></div>
    <div className="lined markrow" style={{ paddingBottom: 20 }}><h3>{t("Mark this moment")}</h3><p className="sub" id="markCount" style={{ margin: "4px 0 12px" }}>{t(n ? plural(n, "mark") + " so far. They are waiting at the top of your notes." : "One tap. Your marks are waiting at the top of the notes after class.")}</p>
      <div className="row"><button className="btn light sm" data-act="mark-important" onClick={() => addMark("important")}>{t("Important")}</button><button className="btn light sm" data-act="mark-lost" onClick={() => addMark("lost")}>{t("Lost me")}</button></div>
      <form className="quicknote" onSubmit={e => { e.preventDefault(); addLiveNote(e.currentTarget.elements.namedItem("n") as HTMLInputElement); }}><input name="n" id="liveNote" maxLength={280} autoComplete="off" enterKeyHint="done" placeholder={t("Or write a few words of your own")} aria-label={t("Write a note for this moment")} defaultValue={live.noteDraft}
        onChange={e => { const v = e.currentTarget.value; live.noteDraft = v; if (live.noteT == null && v) live.noteT = live.sec; if (!v) live.noteT = null; }} /><button className="btn light sm" data-act="livenote">{t("Add note")}</button></form>
      <LiveNotes /></div>
    <div className="lined catch" style={{ paddingBottom: 20 }}><h3>{t("Lost the thread?")}</h3><p className="sub" style={{ margin: "4px 0 12px" }}>{t("Halfold sums up the last five minutes so you can rejoin the class.")}</p>
      <button className="btn light sm" data-act="recap" onClick={recap} disabled={live.recapBusy}>{t(live.recapBusy ? "Reading back" : "Catch me up")}</button>
      {live.recap ? <div className="sheet recap" style={{ marginTop: 14 }}><b>{t("The last five minutes")}</b><ul style={{ marginTop: 8 }}>{live.recap.map((r, i) => <li key={i} style={{ marginBottom: 6 }} data-notr="">{r}</li>)}</ul></div> : null}</div>
    <div className="lined form live-meta" style={{ paddingBottom: 20, gap: 14 }}><label className="field"><span>{t("Lecture title")}</span><input id="liveTitle" maxLength={120} placeholder={t("Name this lecture (optional, you can do it later)")} defaultValue={live.title} onChange={e => { live.title = e.currentTarget.value; }} onBlur={saveLiveMeta} /></label>
      {S.courses.length > 1 ? <label className="field"><span>{t("Course")}</span><select data-notr="" value={live.courseId} onChange={e => { live.courseId = e.currentTarget.value; saveLiveMeta(); }}>{S.courses.map(c => <option key={c.id} value={c.id}>{c.code}</option>)}</select></label> : null}</div>
    <div className="lined"><h3 style={{ marginBottom: 10 }}>{t("Live transcript")}</h3>
      <div className="stream" id="stream"><Stream /></div>
      {CONFIG.USE_MOCK ? <p className="note-demo">{t("Sample build: this transcript is sample text. The microphone is " + (live.mic === "on" ? "really recording, and audio is handed to the upload function every " + CONFIG.CHUNK_SECONDS + " seconds" : "not recording") + ".")}</p> : null}</div>
  </div></Shell>;
}
