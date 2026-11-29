/* Flashcards tab (the Studio design: no 3D flip; a tap shows the other side). */
import type { Detail } from "../../types";
import { pad2 } from "../../lib/helpers";
import { bump } from "../../lib/bus";
import { state } from "../../state/app";
import { loc, t } from "../../i18n";
import { fx } from "../../ui/Fx";
import { card, know } from "./actions";

export function Cards({ d }: { d: Detail }) {
  const n = d.flashcards.length, f = d.flashcards[state.fc];
  if (!f) return <div className="card wait"><h3>{t("No flashcards yet")}</h3><p className="muted">{t("No flashcards for this lecture.")}</p></div>;
  const txt = state.flip ? f.a : f.q;
  return <div className="narrow"><div className="split"><span className="meta" data-notr="">{"Flashcard　/　" + pad2(state.fc + 1) + " of " + pad2(n)}</span><span className="sub num" data-notr="">{loc(state.known.size + " of " + n + " known", "已記住 " + state.known.size + "／" + n + " 張")}</span></div>
    <button type="button" className={"flash" + (String(txt).length > 90 ? " long" : "")} data-act="flip" onClick={() => { state.flip = !state.flip; bump(); }} aria-label={t("Flip card")}><span className="meta" data-notr="">{state.flip ? "Answer" : "Question"}</span><strong data-notr="">{fx(txt)}</strong><span className="sub"><span data-notr="">{"↻ "}</span>{t(state.flip ? "Back to the question" : "Turn over for the answer")}</span></button>
    <div className="row"><button className="btn light" onClick={() => card(-1)}>{t("Previous")}</button><button className="btn" data-act="know" onClick={know}>{t("I know this ✓")}</button><button className="btn light" onClick={() => card(1)}>{t("Next")}</button></div>
    <p className="keys">{t("Arrow keys move between cards. Space flips.")}</p></div>;
}
