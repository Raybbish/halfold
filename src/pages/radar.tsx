/* ---------- exam radar dates added by hand (POST /upcoming, DELETE /upcoming/:id) ----------
   The radar used to hold only what lecturers said in class (retest of 2026-11-23: a date the lecturer only posted on the
   course page could not be added). "Add a date" on Home opens this window: the course, what the date is for (the same
   words as the lecturer's dates, so they are translated and coloured alike), the day and a short note; laid out as in the
   Studio design's dateModal(). A date added by hand can be removed; the lecturer's dates link to the moment they were said. */
import type { Upcoming } from "../types";
import { api } from "../api/api";
import { bump } from "../lib/bus";
import { R, S, course, today } from "../state/app";
import { act, closeModal, toast } from "../state/overlay";
import { t } from "../i18n";
import { openModal } from "../ui/Overlay";
import { val } from "../ui/form";

export const RADAR_KINDS = ["Midterm", "Final", "Quiz", "Deadline", "Exam hint"] as const;

export function addDateModal() {
  if (!S.courses.length) { toast("Add a course first."); return; }
  const here = R.a === "course" && course(R.b) ? R.b : S.courses[0].id;   // on a course page, that course
  openModal(() => <><h3>{t("Add a date")}</h3><form onSubmit={e => { e.preventDefault(); addDate(e.currentTarget); }}>
    <div className="two"><label className="field"><span>{t("What")}</span><select name="kind" defaultValue="Midterm">{RADAR_KINDS.map(k => <option key={k} value={k}>{t(k)}</option>)}</select></label>
      <label className="field"><span>{t("Date")}</span><input name="date" type="date" min={today()} required /></label></div>
    <label className="field"><span>{t("Course")}</span><select name="course" defaultValue={here}>{S.courses.map(c => <option key={c.id} value={c.id} data-notr="">{c.code}</option>)}</select></label>
    <label className="field"><span>{t("Details (optional)")}</span><input name="text" maxLength={200} placeholder={t("Chapters 1 to 4, closed book")} /></label>
    <div className="acts"><button type="button" className="btn plain" onClick={closeModal}>{t("Cancel")}</button><button className="btn">{t("Add to exam radar")}</button></div></form></>);
}

function addDate(f: HTMLFormElement) {
  const p = { course: val(f, "course"), kind: val(f, "kind"), date: val(f, "date"), text: val(f, "text").trim() };
  if (!p.date) { toast("Choose the date.", { error: true }); return; }
  act(async () => { const u = await api.addUpcoming(p); S.upcoming = [...S.upcoming, u]; closeModal(); toast("Added to the exam radar"); bump(); });
}

export function removeDate(u: Upcoming) {
  if (!u.id) return;
  act(async () => { await api.deleteUpcoming(u.id!); S.upcoming = S.upcoming.filter(x => x.id !== u.id); toast("Removed from the exam radar"); bump(); });
}
