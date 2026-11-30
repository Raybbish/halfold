/* ---------- recording screen ----------
   The clock (.clk) and the level meter (#lvl) are written by the recorder's timers directly, without a redraw.
   New transcript lines and alerts arrive through applyChunk(), which redraws in place and scrolls #stream to the end. */
import { CONFIG } from "../config";
import { fmt, plural } from "../lib/helpers";
import { bump } from "../lib/bus";
import { closeModal } from "../state/overlay";
import { t } from "../i18n";
import { S } from "../state/app";
import { live, togglePause, saveLiveMeta } from "../features/recording/recorder";
import { doDiscard, endLive, recap } from "../features/recording/finish";
import { addLiveNote, addMark } from "../features/marks";
import { Hal } from "../ui/icons";
import { Shell } from "../ui/Shell";
import { UsageLive } from "./Plan";
import { openModal } from "../ui/Overlay";
import { css } from "../ui/css";

const Stream = () => live.segs.length ? <>{live.segs.map((s, i) => <div key={i} className="seg-line"><span className="ts">{fmt(s.t)}</span><div data-notr="">{s.text}</div></div>)}</> : <p className="muted" style={css("padding:14px")}>{t("Text appears about half a minute after the lecturer starts speaking.")}</p>;
const LiveAlert = () => live.alert ? <div className="alert" style={css("margin-top:16px")} role="alert"><span className="tag amber">{t(live.alert.kind)}</span><span data-notr="">{live.alert.text}</span><button className="ts" onClick={() => { live.alert = null; bump(); }}>{t("Dismiss")}</button></div> : null;

/* The notes typed in class so far, with their times (features/marks.ts addLiveNote). */
function LiveNotes() { const ns = live.marks.filter(m => m.kind === "note"); if (!ns.length) return null;
  return <div style={css("flex-basis:100%")}><div id="liveNotes" data-notr="">{ns.map((m, i) => <div key={i} className="seg-line"><span className="ts">{fmt(m.t)}</span><div>{m.text}</div></div>)}</div><p className="small muted" style={css("margin-top:4px")}>{t("Your notes will be waiting at the top of the notes after class.")}</p></div>; }

function discardModal() { openModal(() => <><h3>{t("Discard this recording?")}</h3><p className="muted">{t("Nothing recorded so far will be kept.")}</p><div style={css("display:flex;gap:10px;justify-content:flex-end;margin-top:16px")}><button className="btn plain" onClick={closeModal}>{t("Keep recording")}</button><button className="btn dark" onClick={doDiscard}>{t("Discard recording")}</button></div></>); }

export function Live() {
  return <Shell active="new">
    <div className="crumb"><a href="#/home">{t("Home")}</a>{t(" / Recording")}</div>
    <div className={`live-top ${live.paused ? "paused" : ""}`}><span className="dot" aria-hidden="true"></span><span className="clock clk num" aria-label={t("Recording time")}>{fmt(live.sec)}</span>
      <div><div className="muted">{t((live.paused ? "Paused" : "Recording") + " " + live.courseCode)}</div>{live.mic === "on" ? <div className="lvl" title={t("Microphone level")}><b id="lvl"></b></div> : null}</div><button className="ts discard-m" onClick={discardModal}>{t("Discard")}</button><span style={css("flex:1")}></span>
      <div className="live-actions"><button className="btn plain discard" onClick={discardModal}>{t("Discard")}</button><button className="btn plain" onClick={togglePause}>{t(live.paused ? "Resume" : "Pause")}</button>
        <button className="btn dark" onClick={endLive}>{t("End and make notes")}</button></div></div>
    <div className="live-meta"><input maxLength={120} aria-label={t("Lecture title")} placeholder={t("Name this lecture (optional, you can do it later)")} defaultValue={live.title} onChange={e => { live.title = e.currentTarget.value; }} onBlur={saveLiveMeta} />
      {S.courses.length > 1 ? <select data-notr="" aria-label={t("Course")} value={live.courseId} onChange={e => { live.courseId = e.currentTarget.value; saveLiveMeta(); }}>{S.courses.map(c => <option key={c.id} value={c.id}>{c.code}</option>)}</select> : null}</div>
    <UsageLive />
    {live.micNote ? <div className="alert" style={css("margin-top:14px")}><span className="tag amber">{t("Microphone")}</span><span>{t(live.micNote + (live.mic === "none" && CONFIG.USE_MOCK ? " The sample transcript below still plays so you can see the screen." : ""))}</span></div> : null}
    {live.netNote ? <div className="alert" style={css("margin-top:14px")}><span className="tag amber">{t("Connection")}</span><span>{t(live.netNote)}</span></div> : null}
    <div id="liveAlert"><LiveAlert /></div>
    <div className="markrow"><b>{t("Mark this moment")}</b><button className="btn sm" data-act="mark-important" onClick={() => addMark("important")}>{t("Important")}</button><button className="btn sm plain" data-act="mark-lost" onClick={() => addMark("lost")}>{t("Lost me")}</button>
      <span className="small muted" id="markCount">{t(live.marks.length ? plural(live.marks.length, "mark") + " so far. They are waiting at the top of your notes." : "One tap. Your marks are waiting at the top of the notes after class.")}</span>
      <form className="askbox" style={css("flex-basis:100%")} onSubmit={e => { e.preventDefault(); addLiveNote(e.currentTarget.elements.namedItem("n") as HTMLInputElement); }}><input name="n" id="liveNote" className="search" style={css("flex:1;min-width:200px")} maxLength={280} autoComplete="off" enterKeyHint="done" placeholder={t("Or write a few words of your own")} aria-label={t("Write a note for this moment")} defaultValue={live.noteDraft}
        onChange={e => { const v = e.currentTarget.value; live.noteDraft = v; if (live.noteT == null && v) live.noteT = live.sec; if (!v) live.noteT = null; }} /><button className="btn sm plain" data-act="livenote">{t("Add note")}</button></form>
      <LiveNotes /></div>
    <div className="live-grid">
      <div><h2 style={css("font-size:17px;margin-bottom:8px")}>{t("Live transcript")}</h2>
        <div className="card stream" id="stream"><Stream /></div>
        {CONFIG.USE_MOCK ? <p className="note-demo">{t("Sample build: this transcript is sample text. The microphone is " + (live.mic === "on" ? "really recording, and audio is handed to the upload function every " + CONFIG.CHUNK_SECONDS + " seconds" : "not recording") + ".")}</p> : null}</div>
      <div className="catch"><div style={css("display:flex;gap:12px;align-items:center")}><Hal size={40} mood="wow" /><h2 style={css("font-size:19px")}>{t("Lost the thread?")}</h2></div><p className="small" style={css("margin:8px 0 16px")}>{t("Hal sums up the last five minutes so you can rejoin the class.")}</p>
        <button className="btn blue" onClick={recap} disabled={live.recapBusy}>{t(live.recapBusy ? "Reading back" : "Catch me up")}</button>
        {live.recap ? <div className="recap" style={css("margin-top:16px;padding-top:14px;border-top:2px solid var(--ink)")}><b style={css("color:var(--ink)")}>{t("The last five minutes")}</b><ul style={css("padding-left:18px;margin:8px 0 0")}>{live.recap.map((r, i) => <li key={i} style={css("margin-bottom:6px")} data-notr="">{r}</li>)}</ul></div> : null}</div>
    </div>
  </Shell>;
}
