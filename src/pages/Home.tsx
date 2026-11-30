/* ---------- home: the student's workspace ----------
   The Studio design of 2026-11-25 (home(), lecRow(), datesBlock(), coursesPage() in its 40-ui-a.js): recent lectures on
   the left, with the search box; on the right what to go over after class, the exam dates and the courses. Record now
   (one tap, the course used last) and New lecture at the top. Ours on top of the design: the search also looks through
   the notes on the server ("Found in the notes", GET /search), dates added by hand (POST /upcoming), the lectures being
   uploaded or recorded right now, and the profile nudge. */
import { useEffect, type ReactNode } from "react";
import type { Course, Lecture, NoteHit, Upcoming } from "../types";
import { fmt, plural } from "../lib/helpers";
import { refresh, bump } from "../lib/bus";
import { S, course, daysLeft, dayMon, lecture, nf, setPendingPoint, setPendingPos, state } from "../state/app";
import { loc, t } from "../i18n";
import { dateText, durText, weekText } from "../i18n/dates";
import { store } from "../lib/store";
import { quickRecord } from "./NewLecture";
import { live } from "../features/recording/recorder";
import { up, uploading } from "../features/upload/upload";
import { isWatching } from "../features/notes/watch";
import { addToCalendar } from "../features/export";
import { MIN_QUERY, found, norm, searchNotes } from "../features/search";
import { Shell, addCourseModal } from "../ui/Shell";
import { lecturesLine } from "../ui/limit";
import { addDateModal, removeDate } from "./radar";
import { ProfileNudge } from "./Profile";
import { fd } from "../features/find";
import { UsageLine } from "./Plan";

/* The tag at the end of a lecture's row, for a lecture that is not simply ready. A study pack made from the slides alone
   has no length to show: "Slides" instead. */
export const statusTag = (l: Lecture) => uploading() && up.id === l.id ? <span className="tag amber">{t("Uploading")}</span>
  : l.status === "processing" || isWatching(l.id) ? <span className="tag grey">{t("Writing notes")}</span> : l.status === "failed" ? <span className="tag amber">{t("Needs another try")}</span>
  : l.status === "recording" ? (live.active && live.id === l.id ? <span className="tag amber">{t("Recording")}</span> : <span className="tag grey">{t("Not finished")}</span>)
  : l.source === "slides" && !l.duration ? <span className="tag">{t("Slides")}</span> : null;
/* The New lecture page with Slides only chosen (links on Home and on the landing page). */
export const slidesMode = () => { nf.mode = "slides"; nf.err = ""; };

/* One line under a lecture's title: course, week, date, length, in the reader's language (it holds backend text, so it is
   not translated as a whole). */
export const subline = (l: Lecture, c: Course | undefined | null) => [c && c.code, l.week && weekText(l.week), dateText(l.date), durText(l.duration)].filter(Boolean).join(" · ");
/* The small tile at the start of a row: the week number, or the day of the month when there is no week. */
function tileText(l: Lecture) { if (l.week) return String(l.week).padStart(2, "0"); const d = String(l.date || "");
  if (/^today$/i.test(d)) return String(new Date().getDate()).padStart(2, "0"); if (/^yesterday$/i.test(d)) return String(new Date(Date.now() - 864e5).getDate()).padStart(2, "0");
  const iso = d.match(/^\d{4}-\d{2}-(\d{2})/); if (iso) return iso[1];
  const m = d.match(/(?:^|\D)(\d{1,2})(?:\D|$)/); return m ? m[1].padStart(2, "0") : "–"; }
/* Three tints, one after the other by course. */
export const tint = (c: Course | undefined) => ["", "b", "c"][Math.max(0, c ? S.courses.indexOf(c) : 0) % 3];

/* noCode: on a course page the course code is the heading already. */
export function LecRow({ l, noCode }: { l: Lecture; noCode?: boolean }) { const c = course(l.course);
  return <a className="item" href={"#/lecture/" + encodeURIComponent(l.id)}><span className={"lessonindex " + tint(c)} aria-hidden="true" data-notr="">{tileText(l)}</span><div className="lessondata"><b data-notr="">{l.title}</b><span data-notr="">{subline(l, noCode ? null : c)}</span></div>{statusTag(l)}<span className="rowarrow" aria-hidden="true">↗</span></a>;
}

/* The note matches from the server for the text in the box (features/search.ts). While a new search is on its way
   the last matches stay, so the list does not flicker with each letter typed. */
const noteHits = (): NoteHit[] => { const q = norm(state.q); return !found.off && q.length >= MIN_QUERY && !found.failed && (found.q === q || found.busy) ? found.hits.filter(h => lecture(h.lecture)) : []; };

/* The lecture list under the search box. Typing redraws it without dropping focus from the search box (refresh()).
   A lecture whose notes matched on the server is listed too, under the lectures matched here. */
function LecList() {
  const q = state.q.trim().toLowerCase(), inNotes = new Set(noteHits().map(h => h.lecture));
  const hay = (l: Lecture) => { const c = course(l.course), d = S.detail[l.id]; return [l.title, c && c.code, c && c.name, d ? d.sections.map(s => s.title + " " + s.points.map(p => p.text).join(" ")).join(" ") : ""].join(" ").toLowerCase(); };
  const all = q ? S.lectures.filter(l => hay(l).includes(q) || inNotes.has(l.id)) : S.lectures, ls = all.slice(0, q ? 30 : state.allLec ? 200 : 8);
  if (!ls.length) return q ? <p className="empty">{t(found.busy ? "Searching the notes" : "No lecture matches that search.")}</p>
    : <div className="empty"><p>{t("No lectures yet. Record your next class, upload a recording you already have, or start from the slide deck.")}</p><div className="brow"><a className="btn" href="#/new">{t("New lecture")}</a><a className="btn light" data-act="from-slides" href="#/new" onClick={slidesMode}>{t("Start from the slides")}</a></div></div>;
  return <>{ls.map(l => <LecRow key={l.id} l={l} />)}{!q && all.length > ls.length ? <p style={{ marginTop: 14 }}><button className="ts" data-act="alllec" onClick={() => { state.allLec = true; bump(); }}>{t("Show all lectures")}</button></p> : null}</>;
}

/* The way to Find in your notes (#/find) with the text in the box, under the list and the notes found; Enter in the box goes there too. */
const DeepFind = () => !state.q.trim() ? null : <p style={{ marginTop: 14 }}><a className="text" data-act="deepfind" href="#/find" onClick={() => { fd.q = state.q; }}>{t("Look inside the notes and transcripts →")}</a></p>;
const toFind = (e: { key: string; currentTarget: HTMLInputElement }) => { if (e.key === "Enter" && e.currentTarget.value.trim()) { fd.q = e.currentTarget.value; location.hash = "#/find"; } };

/* The query's words marked in a point's text. */
function Marked({ text, q }: { text: string; q: string }) {
  const words = q.split(" ").filter(Boolean).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return <>{text}</>;
  const re = new RegExp("(" + words.join("|") + ")", "gi"), out: ReactNode[] = [];
  text.split(re).forEach((part, i) => { if (part) out.push(i % 2 ? <mark key={i}>{part}</mark> : part); });
  return <>{out}</>;
}

/* "Found in the notes": the points that matched on the server. Each one opens its lecture at that point. */
function NoteHits() {
  const q = norm(state.q), hits = noteHits();
  if (found.off || q.length < MIN_QUERY) return null;
  if (found.failed && found.q === q && !found.busy) return <p className="sub hits-note">{t("The notes could not be searched just now. Try again in a moment.")}</p>;
  if (!hits.length) return null;
  return <div className="hits"><h3>{t("Found in the notes")}</h3>{hits.map((h, i) => { const l = lecture(h.lecture)!, c = course(l.course);
    return <a key={i} className="foundline" href={"#/lecture/" + encodeURIComponent(h.lecture)} onClick={() => { setPendingPoint(h); setPendingPos(h.t != null ? +h.t : 0); }}><span className="ts num" data-notr="">{h.t != null ? fmt(h.t) : ""}</span>
      <span><span className="snip" data-notr=""><Marked text={h.text} q={found.q} /></span><span className="foundtr" data-notr="">{(c ? c.code + " · " : "") + l.title}</span></span></a>; })}</div>;
}

/* An exam date: days to go, what it is, the course and day, the note, and what can be done with it. The lecturer's dates
   link to the moment they were said; a date added by hand can be removed. */
function DateRow({ u }: { u: Upcoming }) { const n = daysLeft(u.date);
  return <li><div className="count"><b className="num" data-notr="">{n}</b><span>{t(n === 1 ? "day" : "days")}</span></div><div className="grow"><div><span className="tag amber">{t(u.kind)}</span> <span className="sub" data-notr="">{[u.course, dayMon(u.date)].filter(Boolean).join(" · ")}</span></div>{u.text ? <div className="small" data-notr="">{u.text}</div> : null}
    <div className="linkrow">{u.lecture != null && u.t != null ? <a className="ts" href={"#/lecture/" + encodeURIComponent(u.lecture)} onClick={() => setPendingPos(+u.t!)}>{t("Said at " + fmt(u.t))}</a> : null}<button className="ts" data-act="cal" onClick={() => addToCalendar(u)}>{t("Add to calendar")}</button>{u.lecture == null ? <button className="ts quiet" data-act="rmdate" onClick={() => removeDate(u)}>{t("Remove")}</button> : null}</div></div></li>;
}
export const upcomingSorted = () => S.upcoming.filter(u => daysLeft(u.date) >= 0).sort((a, b) => +new Date(a.date) - +new Date(b.date));
export const DatesBlock = ({ list }: { list: Upcoming[] }) => <div className="lined"><h3>{t("Exams and deadlines")}</h3>{list.length ? <ul className="dates">{list.map((u, i) => <DateRow key={u.id || i} u={u} />)}</ul> : <p className="sub">{t("No dates yet. They appear here when a lecturer mentions an exam or a deadline, or when you add one.")}</p>}<button className="text" data-act="adddate" onClick={addDateModal}>{t("＋ Add a date")}</button></div>;

/* Where the student stands with their plan (pages/Plan.tsx UsageLine, a link to #/plan). A server without billing: the
   recording minutes used today and lectures this month, when it says. */
export function UsageNote() { if (S.billing) return <UsageLine />; const u = S.usage; if (!u) return null; const l = lecturesLine(u);
  return <><span className="sub num">{t(u.minutesToday + " of " + u.minutesLimit + " recording minutes used today")}</span>{l ? <> <span className="sub num" style={{ marginLeft: 10 }}>{t(l)}</span></> : null}</>; }

export function Home() {
  /* Text left in the box from earlier in this visit: search the notes again, they may have changed since. */
  useEffect(() => { if (S.lectures.length && norm(state.q).length >= MIN_QUERY) { searchNotes(state.q, true); refresh(); } }, []);
  const w = S.week, id = store.get("lastLec"), last = id ? lecture(id) : undefined, rc = S.reviewCount;
  const packCourse = (last && course(last.course)) || S.courses.find(c => S.lectures.some(l => l.course === c.id));
  return <Shell active="home">
    <div className="workspacehead"><div><span className="meta" data-notr="">Student workspace</span><h1>{t("My lectures")}</h1></div>
      <div className="row">{live.active ? <a className="btn light" href="#/live"><i className="recdot"></i>{t("Return to the recording")}</a> : <button className="btn light" data-act="quick" onClick={() => { quickRecord(); }}><i className="recdot"></i>{t("Record now")}</button>}<a className="btn hot" href="#/new">{t("＋ New lecture")}</a></div></div>
    {S.billing || S.usage ? <p className="lede"><UsageNote /></p> : null}
    <div className="twocol">
      <section className="sectionline"><h2>{t("Recent lectures")}</h2>
        <label className="field section searchfield" style={{ marginTop: 14 }}><input id="search" type="search" aria-label={t("Search lectures")} placeholder={t("Search lectures, courses or notes")} defaultValue={state.q} onChange={e => { state.q = e.currentTarget.value; searchNotes(state.q); refresh(); }} onKeyDown={toFind} /></label>
        <div className="list" id="lecList"><LecList /></div><NoteHits /><DeepFind /></section>
      <aside className="stack">
        <div className="sheet"><span className="meta" data-notr="">Study desk</span><h2 style={{ margin: "12px 0 0" }}>{t("After class")}</h2>
          <p>{t(rc ? plural(rc, "card") + " to go over" : rc === 0 ? "No cards waiting" : "Go over your flashcards")}</p>
          {last ? <p className="sub">{t("Pick up where you left off:")} <a href={"#/lecture/" + encodeURIComponent(last.id)} data-notr=""><b>{last.title}</b></a></p> : null}
          <div className="row"><a className="text" data-act="review" href="#/review">{t("Open the flashcards →")}</a>{packCourse ? <a className="text" href={"#/pack/" + encodeURIComponent(packCourse.id)}>{t("Exam review pack →")}</a> : null}</div>
          {w ? <p className="sub num">{loc(plural(w.lectures, "lecture") + " this week · " + plural(w.known, "card") + " known" + (w.quiz == null ? "" : " · quiz average " + w.quiz + "%"), "本週 " + w.lectures + " 堂課 · 已記住 " + w.known + " 張卡" + (w.quiz == null ? "" : " · 測驗平均 " + w.quiz + "%"))}</p> : null}</div>
        <DatesBlock list={upcomingSorted()} />
        <div className="lined"><h3>{t("Courses")}</h3>{S.courses.length ? <ul className="courselinks">{S.courses.map(c => <li key={c.id}><a href={"#/course/" + encodeURIComponent(c.id)} data-notr="">{c.code}</a><span className="num">{t(plural(S.lectures.filter(l => l.course === c.id).length, "lecture"))}</span></li>)}</ul> : <p className="sub">{t("No courses yet.")}</p>}<a className="text" href="#/courses">{t("Manage courses")}</a></div>
        <ProfileNudge />
      </aside>
    </div>
  </Shell>;
}

export const Courses = () => <Shell active="courses">
  <div className="workspacehead"><div><span className="meta" data-notr="">Course list</span><h1>{t("Courses")}</h1></div><button className="btn hot" data-act="addcourse" onClick={addCourseModal}>{t("＋ Add a course")}</button></div>
  <section className="sectionline"><div className="list courses">{S.courses.length ? S.courses.map(c => { const n = S.lectures.filter(l => l.course === c.id).length;
    return <a key={c.id} className="item" href={"#/course/" + encodeURIComponent(c.id)}><span className={"lessonindex " + tint(c)} aria-hidden="true" data-notr="">{String(n).padStart(2, "0")}</span><div className="lessondata"><b data-notr="">{c.code}</b><span>{c.name ? <span data-notr="">{c.name + " · "}</span> : null}{t(plural(n, "lecture"))}</span></div><span className="rowarrow" aria-hidden="true">↗</span></a>; })
    : <div className="empty"><p>{t("No courses yet. Add the first one, then record or upload a lecture into it.")}</p></div>}</div></section>
</Shell>;
