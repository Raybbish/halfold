/* ---------- review ----------
   #/review: every flashcard not marked as known, from all the student's lectures (GET /review), one at a time.
   "I know this" marks it known on its lecture (PUT /lectures/:id/cards/known); "Again later" leaves it for next time.
   Space flips the card, the right arrow is "I know this", the down arrow "Again later". */
import { api } from "../api/api";
import { bump } from "../lib/bus";
import { R, S, rv } from "../state/app";
import { overlay, toast } from "../state/overlay";
import { route } from "../state/router";
import { loc, t } from "../i18n";
import { Shell } from "../ui/Shell";
import { fx } from "../ui/Fx";
import type { ReviewCard } from "../types";

/* Known on its lecture too: the lecture page, if it was opened in this visit, shows it as known when it is opened again. */
async function setKnown(c: ReviewCard) {
  const d = S.detail[c.lectureId]; if (d) d.progress = { known: [...new Set([...((d.progress && d.progress.known) || []), c.index])].sort((a, b) => a - b) };
  try { await api.setCardKnown(c.lectureId, c.index, true); } catch (e) { toast((e as Error).message, { error: true }); }
}
export function rvNext(know: boolean) { const c = rv.cards[rv.i]; if (!c) return;
  if (know) { rv.known++; if (S.reviewCount) S.reviewCount--; S.homeLoaded = false; setKnown(c); }   // home reloads its "flashcards you know"
  rv.i++; rv.flip = false; bump(); }
function reviewAgain() { rv.fresh = true; route(); }
export function onReviewKey(e: KeyboardEvent) {
  const tag = (e.target as Element).tagName;
  if (R.a !== "review" || !rv.cards[rv.i] || overlay.modal || /INPUT|TEXTAREA|SELECT/.test(tag) || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === " " && tag !== "BUTTON") { e.preventDefault(); rv.flip = !rv.flip; bump(); }
  else if (e.key === "ArrowRight") rvNext(true);
  else if (e.key === "ArrowDown") { e.preventDefault(); rvNext(false); }
}

/* Laid out as in the Studio design of 2026-11-25 (reviewPage() in its 65-review.js): the card on its own, no 3D flip. */
export function Review() {
  const c = rv.cards[rv.i], top = <><span className="meta" data-notr="">Spaced review</span><h1>{t("Today's review")}</h1></>;
  if (!rv.total) return <Shell active="review">{top}<div className="narrow"><div className="sheet"><h2>{t("No cards to review")}</h2><p>{t("Flashcards from your lectures collect here until you mark them as known.")}</p><div className="row"><a className="text" href="#/home">{t("Go to home →")}</a></div></div></div></Shell>;
  if (!c) { const all = rv.known === rv.total;
    return <Shell active="review">{top}<div className="narrow"><div className="sheet result"><h2>{t("This round is done.")}</h2><p className="num">{t(`${rv.known} of ${rv.total} marked as known`)}</p><p className="sub">{t(all ? "Nothing left to review. Record another lecture to get more." : "The rest come back the next time you open Review.")}</p>
      <div className="row">{all ? null : <button className="text" data-act="rvagain" onClick={reviewAgain}>{t("Go through the rest again →")}</button>}<a className="text" href="#/home">{t("Go to home →")}</a></div></div></div></Shell>; }
  const txt = rv.flip ? c.a : c.q;
  return <Shell active="review">{top}
    <div className="narrow"><div className="split"><span className="meta" data-notr="">Review desk</span><span className="sub num" data-notr="">{loc((rv.total - rv.i) + " to go", "還有 " + (rv.total - rv.i) + " 張待溫習")}</span></div>
      <button type="button" className={"flash" + (String(txt).length > 90 ? " long" : "")} data-act="rvflip" onClick={() => { rv.flip = !rv.flip; bump(); }} aria-label={t("Flip card")}><span className="meta" data-notr="">{rv.flip ? "Answer" : "Question"}</span><strong data-notr="">{fx(txt)}</strong><span className="sub"><span data-notr="">{"↻ "}</span>{t(rv.flip ? "Back to the question" : "Turn over for the answer")}</span></button>
      <div className="row"><button className="btn light" data-act="rvlater" onClick={() => rvNext(false)}>{t("Again later")}</button><button className="btn" data-act="rvknow" onClick={() => rvNext(true)}>{t("I know this ✓")}</button></div>
      <p className="sub" style={{ marginTop: 16 }}>{t("From")} <a className="text" data-notr="" href={"#/lecture/" + encodeURIComponent(c.lectureId)}>{c.lecture}</a></p>
      <p className="keys">{t("Space flips the card. Right arrow: I know this. Down arrow: again later.")}</p></div></Shell>;
}
