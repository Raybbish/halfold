/* ---------- review pack ---------- */
import { api } from "../api/api";
import { fmt, pad2 } from "../lib/helpers";
import { bump } from "../lib/bus";
import type { ReviewPack as Pack } from "../types";
import { R, S, course, nf, setPendingPos } from "../state/app";
import { act } from "../state/overlay";
import { route } from "../state/router";
import { t } from "../i18n";
import { Shell, Problem } from "../ui/Shell";
import { isLimit, limitModal } from "../ui/limit";
import { fx } from "../ui/Fx";
import { isPacking, watchPack } from "../features/packWatch";

/* Where a hint or point came from: the lecture, and the second it was said. */
const Source = ({ x }: { x: { lectureId?: string; lecture?: string; t?: number | null } }) => x.lectureId ? <a className="stamp noprint" data-notr="" href={"#/lecture/" + encodeURIComponent(x.lectureId)} onClick={() => setPendingPos(+(x.t as number) || 0)}>{"↗" + (x.t != null ? "　" + fmt(x.t) : "") + "　"}<span>{x.lecture || ""}</span></a> : null;

/* The tab on screen: the revision outline, what the lecturer flagged, or the mock exam (pk in the Studio design). */
const pk = { tab: "sheet" as "sheet" | "hints" | "exam" };

/* Laid out as in the Studio design of 2026-11-25 (packPage() in its 70-settings-pages.js): three tabs, and the outline in
   the same pairs as the notes of a lecture, a card for each topic and its points beside it. */
export function ReviewPack({ id }: { id: string }) {
  const c = course(id); if (!c) return <Shell active="courses"><Problem title="This course does not exist" text="It may have been removed." /></Shell>;
  const p: Pack = S.pack[id] || { status: "none" }, ready = p.status === "ready" && p.sheet.length > 0;
  const head = <><div className="split"><span className="meta"><a href={"#/course/" + encodeURIComponent(id)} data-notr="">{c.code}</a><span data-notr="">{"　/　Exam review"}</span></span>{ready ? <button className="text noprint" onClick={() => window.print()}>{t("Print or save as PDF ↗")}</button> : null}</div><h1>{t("Exam review pack")}</h1></>;
  /* Being made: checked in the background (features/packWatch.ts); "Check again" only once nothing is checking any more. */
  if (p.status === "processing") return <Shell active={id}>{head}<div className="card wait"><h3>{t("Halfold is building your review pack")}</h3><p className="muted">{t("It takes a few minutes for a full course.")}</p>
    <div className="bar ind" role="progressbar" aria-label={t("Building the review pack")}><b></b></div>
    <p className="small muted">{t("You do not have to wait here. This page updates by itself, and Halfold tells you when the pack is ready.")}</p>
    {isPacking(id) ? null : <div className="brow"><button className="btn light" onClick={refreshPack}>{t("Check again")}</button></div>}</div></Shell>;
  if (p.status !== "ready") return <Shell active={id}>{head}<div className="sheet" style={{ maxWidth: 660 }}><h2>{t("One sheet for the whole course")}</h2><p style={{ maxWidth: "36em" }}>{t("Halfold reads every lecture in this course and writes one revision sheet grouped by topic, a list of everything the lecturer flagged for the exam, and a mock exam.")}</p><div className="brow"><button className="btn" data-act="makepack" onClick={makePack}>{t("Make review pack")}</button></div></div></Shell>;
  if (!p.sheet.length) return <Shell active={id}>{head}<div className="card wait"><h3>{t("Nothing to revise yet")}</h3><p className="muted">{t("This course has no finished lecture notes. Add a lecture, then make the pack again.")}</p><div className="brow"><a className="btn" href="#/new" onClick={() => { nf.courseId = c.id; }}>{t("New lecture")}</a></div></div></Shell>;
  const tabs: [typeof pk.tab, string][] = [["sheet", "Revision outline"], ...(p.hints.length ? [["hints", "Flagged by the lecturer"] as [typeof pk.tab, string]] : []), ...(p.exam.length ? [["exam", "Mock exam"] as [typeof pk.tab, string]] : [])];
  if (!tabs.some(x => x[0] === pk.tab)) pk.tab = "sheet";
  const sheet = p.sheet.map((s, i) => <section key={i} className="notegrid"><article className="slide"><span className="meta" data-notr="">{c.code + "　/　Topic " + pad2(i + 1)}</span><h2 data-notr="">{s.topic}</h2></article>
    <div>{s.points.map((x, k) => <article key={k} className={"note" + (x.off ? " off" : "")}>{x.off ? <span className="labeltext said">{t("Said in class, not on the slides")}</span> : null}<p className="say" data-notr="">{fx(x.text)}</p><Source x={x} /></article>)}</div></section>);
  const hints = p.hints.map((a, i) => <div key={i} className="alert"><span className="tag amber">{t(a.kind)}</span><span data-notr="">{a.text}</span><span className="acts"><Source x={a} /></span></div>);
  const exam = <div className="narrow" style={{ marginLeft: 0 }}><p className="sub noprint" style={{ marginBottom: 8 }}>{t("Open a question to see the options and the answer.")}</p>{p.exam.map((q, i) => <details key={i}><summary data-notr="">{(i + 1) + ". "}{fx(q.q)}</summary><ol type="A" data-notr="">{q.opts.map((o, k) => <li key={k}>{fx(o)}</li>)}</ol><p><b>{t("Answer")}</b>{" "}<b data-notr="">{String.fromCharCode(65 + q.a) + "."}</b>{" "}<span data-notr="">{fx(q.why)}</span></p></details>)}</div>;
  return <Shell active={id}>{head}
    <div className="tabs noprint" role="tablist">{tabs.map(([k, n]) => <button key={k} role="tab" aria-selected={pk.tab === k} className={pk.tab === k ? "on" : ""} data-act={"pk-" + k} onClick={() => { pk.tab = k; bump(); }}>{t(n)}</button>)}</div>
    <div className="pk">{pk.tab === "hints" ? hints : pk.tab === "exam" ? exam : sheet}</div></Shell>;
}
/* The pack is made in the background: the page shows it is being made, and the student can go anywhere meanwhile. */
function makePack() { const id = R.b; act(async () => {
  try { await api.makeReviewPack(id); } catch (e) { if (isLimit(e)) return limitModal((e as Error).message); throw e; }
  S.pack[id] = { status: "processing" }; watchPack(id); bump(); }); }
function refreshPack() { delete S.pack[R.b]; route(); }
