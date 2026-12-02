/* Flashcards tab. Tapping the card flips it with a CSS class only, without a redraw, as before. With notes2 (the
   designer's 2026-11-26 round) the student's own lecture also has Add a card, Edit this card and Delete this card, and a
   card made from a note links back to the moment it was taught. These are the old .ts links under the card, centred and
   wrapping on a phone (styles.css, "editing notes and Find"). */
import type { Detail } from "../../types";
import { fmt } from "../../lib/helpers";
import { state } from "../../state/app";
import { t } from "../../i18n";
import { css } from "../../ui/css";
import { fx } from "../../ui/Fx";
import { inPlace } from "../../features/notes/edit";
import { card, cardModal, delCard, editCardModal, jump, know } from "./actions";

export function Cards({ d }: { d: Detail }) {
  const f = d.flashcards[state.fc], own = inPlace();
  return f ? <div className="fc"><div className="pips">{d.flashcards.map((_, i) => <i key={i} className={i === state.fc ? "c" : state.known.has(i) ? "k" : ""}></i>)}</div>
    <button className={`flip ${state.flip ? "on" : ""}`} onClick={e => { state.flip = !state.flip; e.currentTarget.classList.toggle("on"); }} aria-label={t("Flip card")}><span className="f" data-notr="">{fx(f.q)}</span><span className="f b" data-notr="">{fx(f.a)}</span></button>
    <p className="small muted" style={css("margin-top:16px")}>{t(`Tap the card to flip it. ${state.known.size} of ${d.flashcards.length} marked as known.`)}</p>
    <div className="ctl"><button className="btn plain" onClick={() => card(-1)}>{t("Previous")}</button><button className="btn" onClick={know}>{t("I know this")}</button><button className="btn primary" onClick={() => card(1)}>{t("Next")}</button></div>
    {f.t != null && d.transcript.length ? <p className="small" style={css("margin-top:12px")}><button className="ts" data-act="cardsrc" onClick={() => jump(+f.t!)}><span data-notr="">{"↗　" + fmt(f.t) + "　"}</span>{t("Where this was taught")}</button></p> : null}
    {own ? <div className="pt-acts"><button className="ts" data-act="addcard" onClick={() => cardModal()}>{t("Add a card")}</button><button className="ts" data-act="editcard" onClick={editCardModal}>{t("Edit this card")}</button><button className="ts" style={css("color:var(--red)")} data-act="delcard" onClick={delCard}>{t("Delete this card")}</button></div> : null}
    <p className="keys">{t("Arrow keys move between cards. Space flips.")}</p></div>
    : <><p className="muted">{t(own ? "Write your own cards for this lecture, or turn any note into one with Edit notes on." : "No flashcards for this lecture.")}</p>
      {own ? <div className="pt-acts" style={css("margin-top:12px")}><button className="btn plain sm" data-act="addcard" onClick={() => cardModal()}>{t("Add a card")}</button></div> : null}</>;
}
