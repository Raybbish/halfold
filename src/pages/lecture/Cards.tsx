/* Flashcards tab (the Studio design: no 3D flip; a tap shows the other side). With notes2 (the designer's 2026-11-26
   round) the student's own lecture also has Add a card, Edit this card and Delete this card, and a card made from a note
   links back to the moment it was taught. */
import type { Detail } from "../../types";
import { fmt, pad2 } from "../../lib/helpers";
import { bump } from "../../lib/bus";
import { state } from "../../state/app";
import { loc, t } from "../../i18n";
import { fx } from "../../ui/Fx";
import { inPlace } from "../../features/notes/edit";
import { card, cardModal, delCard, editCardModal, jump, know } from "./actions";

export function Cards({ d }: { d: Detail }) {
  const n = d.flashcards.length, f = d.flashcards[state.fc], own = inPlace();
  if (!f) return <div className="card wait"><h3>{t("No flashcards yet")}</h3><p className="muted">{t(own ? "Write your own cards for this lecture, or turn any note into one with Edit notes on." : "No flashcards for this lecture.")}</p>
    {own ? <div className="brow"><button className="btn" data-act="addcard" onClick={() => cardModal()}>{t("Add a card")}</button></div> : null}</div>;
  const txt = state.flip ? f.a : f.q;
  return <div className="narrow"><div className="split"><span className="meta" data-notr="">{"Flashcard　/　" + pad2(state.fc + 1) + " of " + pad2(n)}</span><span className="sub num" data-notr="">{loc(state.known.size + " of " + n + " known", "已記住 " + state.known.size + "／" + n + " 張")}</span></div>
    <button type="button" className={"flash" + (String(txt).length > 90 ? " long" : "")} data-act="flip" onClick={() => { state.flip = !state.flip; bump(); }} aria-label={t("Flip card")}><span className="meta" data-notr="">{state.flip ? "Answer" : "Question"}</span><strong data-notr="">{fx(txt)}</strong><span className="sub"><span data-notr="">{"↻ "}</span>{t(state.flip ? "Back to the question" : "Turn over for the answer")}</span></button>
    <div className="row"><button className="btn light" onClick={() => card(-1)}>{t("Previous")}</button><button className="btn" data-act="know" onClick={know}>{t("I know this ✓")}</button><button className="btn light" onClick={() => card(1)}>{t("Next")}</button></div>
    {f.t != null && d.transcript.length ? <p style={{ marginTop: 12 }}><button className="stamp" data-act="cardsrc" onClick={() => jump(+f.t!)}><span data-notr="">{"↗　" + fmt(f.t) + "　"}</span><span>{t("Where this was taught")}</span></button></p> : null}
    {own ? <div className="pt-acts on noprint" style={{ marginTop: 16 }}><button className="ts" data-act="addcard" onClick={() => cardModal()}>{t("Add a card")}</button><button className="ts" data-act="editcard" onClick={editCardModal}>{t("Edit this card")}</button><button className="ts warn" data-act="delcard" onClick={delCard}>{t("Delete this card")}</button></div> : null}
    <p className="keys">{t("Arrow keys move between cards. Space flips.")}</p></div>;
}
