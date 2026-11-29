/* Transcript tab. Typing in the search box redraws the list in place (refresh()), so the box keeps focus.
   The highlighted line (.hit) is moved by the player without a redraw (plTick), so lines are keyed by position
   in the full transcript. */
import type { Detail } from "../../types";
import { fmt } from "../../lib/helpers";
import { refresh } from "../../lib/bus";
import { cur, state } from "../../state/app";
import { t } from "../../i18n";
import { jump } from "./actions";

function Lines({ d }: { d: Detail }) {
  const q = state.tq.trim().toLowerCase(), list = d.transcript.map((s, i) => ({ s, i })).filter(x => !q || x.s.text.toLowerCase().includes(q));
  return list.length ? <>{list.map(({ s, i }) => <div key={i} className={`seg-line ${state.hit === s.t ? "hit" : ""}`} id={"seg-" + (+s.t)}><button className="ts" onClick={() => jump(+s.t)}>{fmt(s.t)}</button><div data-notr="">{s.text}</div></div>)}</> : <p className="empty">{t("Nothing in the transcript matches that.")}</p>;
}

export function Transcript({ d }: { d: Detail }) {
  return <section className="lined"><div className="split"><h2>{t("What was said")}</h2>{cur && cur.shared ? <span className="sub">{t("The shared page shows the words only, not the recording.")}</span> : null}</div>
    <label className="field searchfield" style={{ margin: "16px 0 12px", maxWidth: 380 }}><input type="search" aria-label={t("Search the transcript")} placeholder={t("Search the transcript")} defaultValue={state.tq} onChange={e => { state.tq = e.currentTarget.value; refresh(); }} /></label>
    <div id="trList"><Lines d={d} /></div></section>;
}
