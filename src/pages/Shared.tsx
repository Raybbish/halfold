/* ---------- shared page: #/s/:id, readable without signing in ----------
   The Studio design of 2026-11-25 (sharedPage() in its 50-lecture.js): a bar that says who shared it (or that it is the
   sample lecture), the lecture as on the lecture page but read only and without the owner's marks, and a line at the end
   for classmates whose course is not here yet. */
import { S, setCur } from "../state/app";
import { t } from "../i18n";
import { PubShell } from "../ui/Shell";
import { LectureBody } from "./Lecture";

export function Shared({ id }: { id: string }) {
  const sh = S.shared[id]; setCur({ l: sh.lecture, c: sh.course, d: sh.detail, shared: true });
  const bar = <div className="shared-bar noprint"><div className="wrap">{sh.example ? t("This is a sample lecture. Notes from your own classes look like this.") : t(sh.sharedBy + " shared these notes with you. Read only.")}</div></div>;
  return <PubShell top={bar}><div className="wrap page"><LectureBody />
    <div className="section lined noprint"><p><b>{t("Is your course missing?")}</b>{t(" Record one class and the notes are ready when it ends.")}</p><p><a className="text" href="#/new">{t("Take notes on your own next class ↗")}</a></p></div></div></PubShell>;
}
