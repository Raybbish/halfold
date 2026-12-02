/* ---------- course ---------- */
import { mins, plural } from "../lib/helpers";
import { S, can, colorOf, course, nf } from "../state/app";
import { t } from "../i18n";
import { Hal } from "../ui/icons";
import { Shell, Problem } from "../ui/Shell";
import { css } from "../ui/css";
import { statusTag } from "./Home";
import { editCourseModal } from "./courseActions";
import { fd } from "../features/find";

/* "Find in this course": Find in your notes (#/find/:courseId) with the words typed here. */
const FindHere = ({ id }: { id: string }) => <form className="card" style={css("padding:14px 18px;margin-bottom:20px;display:flex;gap:10px;align-items:center;flex-wrap:wrap")} onSubmit={e => { e.preventDefault(); fd.q = (e.currentTarget.elements.namedItem("q") as HTMLInputElement).value; location.hash = "#/find/" + encodeURIComponent(id); }}>
  <h2 className="grow" style={css("font-size:17px;min-width:180px")}>{t("Find in this course")}</h2><input className="search" name="q" type="search" autoComplete="off" aria-label={t("Find in this course")} placeholder={t("A concept, a name, a phrase")} /><button className="btn sm" data-act="coursefind">{t("Find")}</button></form>;

/* "My key points" (#/keys/:courseId, the designer's 2026-11-26 round): only when the server has stars (notes2). */
const KeysCard = ({ id }: { id: string }) => <div className="card" style={css("padding:14px 18px;margin-bottom:20px;display:flex;gap:10px 16px;align-items:center;flex-wrap:wrap")}>
  <div className="grow" style={css("min-width:220px")}><h2 style={css("font-size:17px")}>{t("My key points")}</h2><div className="small muted">{t("Every note you starred in this course, on one sheet you can print.")}</div></div><a className="btn sm" data-act="keys" href={"#/keys/" + encodeURIComponent(id)}>{t("Open my key points")}</a></div>;

export function Course({ id }: { id: string }) {
  const c = course(id); if (!c) return <Shell active="home"><Problem title="This course does not exist" text="It may have been removed." /></Shell>;
  const ls = S.lectures.filter(l => l.course === id);
  return <Shell active={id}>
    <div className="crumb"><a href="#/home">{t("Home")}</a>{t(" / ") + c.code}</div>
    <div className="page-h"><div className="hello"><i className="cdot" style={css(`background:${colorOf(c)};width:44px;height:44px;border-radius:12px`)}></i><div><h1>{c.code}</h1><p className="muted" style={css("margin-top:4px")} data-notr="">{c.name}</p></div></div><div style={css("display:flex;gap:10px;flex-wrap:wrap")}><button className="btn plain" onClick={() => editCourseModal(c.id)}>{t("Edit course")}</button><a className="btn primary" href="#/new" onClick={() => { nf.courseId = c.id; }}>{t("New lecture")}</a></div></div>
    {ls.length ? <><div style={css("padding:18px 20px;margin-bottom:20px;display:flex;gap:16px;align-items:center;flex-wrap:wrap;background:var(--yellow-soft);border:2px solid var(--ink);border-radius:var(--r-lg)")}>
      <Hal size={44} mood="wow" /><div className="grow" style={css("min-width:220px")}><b style={css("color:var(--ink);font-size:18px")}>{t("Exam review pack")}</b><div className="small">{t("All " + plural(ls.length, "lecture") + " in one revision sheet and a mock exam, weighted towards what the lecturer flagged.")}</div></div>
      <a className="btn dark" href={"#/pack/" + encodeURIComponent(c.id)}>{t("Open review pack")}</a></div>
      <FindHere id={c.id} />
      {can("notes2") ? <KeysCard id={c.id} /> : null}
      <div className="card"><ul className="list">
        {ls.map(l => <li key={l.id}><span className="tag grey num">{t(l.week ? "Week " + l.week : l.date)}</span><div className="grow"><a className="t" data-notr="" href={"#/lecture/" + encodeURIComponent(l.id)}>{l.title}</a><div className="small muted">{t(l.date)}</div></div>{statusTag(l) || <span className="small muted num">{l.duration ? t(mins(l.duration)) : ""}</span>}</li>)}
      </ul></div></> : <div className="card" style={css("padding:28px;text-align:center")}><Hal size={52} /><h3 style={css("margin:12px 0 8px")}>{t("No lectures in " + c.code + " yet")}</h3><a className="btn primary" href="#/new" onClick={() => { nf.courseId = c.id; }}>{t("Add the first one")}</a></div>}
  </Shell>;
}
