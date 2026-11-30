/* ---------- course ----------
   The Studio design of 2026-11-25 (coursePage() in its 40-ui-a.js): the course's lectures on the left; on the right the
   exam review pack and this course's dates. Edit course (code, name, delete) is ours. */
import { plural } from "../lib/helpers";
import { S, course, nf } from "../state/app";
import { loc, t } from "../i18n";
import { Shell, Problem } from "../ui/Shell";
import { DatesBlock, LecRow, upcomingSorted } from "./Home";
import { editCourseModal } from "./courseActions";
import { fd } from "../features/find";

export function Course({ id }: { id: string }) {
  const c = course(id); if (!c) return <Shell active="courses"><Problem title="This course does not exist" text="It may have been removed." /></Shell>;
  const ls = S.lectures.filter(l => l.course === id), dates = upcomingSorted().filter(u => u.course === c.code), here = () => { nf.courseId = c.id; };
  return <Shell active={id}>
    <div className="workspacehead"><div><span className="meta" data-notr=""><a href="#/courses">Courses</a>{"　/　Course notebook"}</span><h1 data-notr="">{c.code}</h1>{c.name ? <p className="sub" data-notr="">{c.name}</p> : null}</div>
      <div className="row"><button className="btn light" data-act="editcourse" onClick={() => editCourseModal(c.id)}>{t("Edit course")}</button><a className="btn hot" href="#/new" onClick={here}>{t("＋ New lecture")}</a></div></div>
    <div className="twocol">
      <section className="sectionline"><h2>{t("Lectures")}</h2><div className="list">{ls.length ? ls.map(l => <LecRow key={l.id} l={l} noCode />)
        : <div className="empty"><p>{t("No lectures in " + c.code + " yet")}</p><div className="brow"><a className="btn" href="#/new" onClick={here}>{t("Add the first one")}</a></div></div>}</div></section>
      <aside className="stack">
        {ls.length ? <div className="sheet"><span className="meta" data-notr="">Exam review</span><h2 style={{ margin: "12px 0 0" }}>{t("Exam review pack")}</h2><p>{loc("All " + plural(ls.length, "lecture") + " in one revision sheet and a mock exam, weighted towards what the lecturer flagged.", "把全部 " + ls.length + " 堂課整合成一份溫習提綱和一份模擬測驗，側重老師強調過的內容。")}</p><div className="row"><a className="text" href={"#/pack/" + encodeURIComponent(c.id)}>{t("Open the review pack →")}</a></div></div> : null}
        {ls.length ? <form className="lined findbox" onSubmit={e => { e.preventDefault(); fd.q = (e.currentTarget.elements.namedItem("q") as HTMLInputElement).value; location.hash = "#/find/" + encodeURIComponent(c.id); }}><h3>{t("Find in this course")}</h3>
          <div className="quicknote" style={{ marginTop: 10 }}><input name="q" type="search" autoComplete="off" aria-label={t("Find in this course")} placeholder={t("A concept, a name, a phrase")} /><button className="btn light sm" data-act="coursefind">{t("Find")}</button></div></form> : null}
        <DatesBlock list={dates} />
      </aside>
    </div>
  </Shell>;
}
