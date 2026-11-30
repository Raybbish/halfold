/* Quiz tab, with the result (the score large, as in the Studio design) and "retry the ones you missed". */
import type { Detail } from "../../types";
import { fmt, pad2 } from "../../lib/helpers";
import { state } from "../../state/app";
import { t } from "../../i18n";
import { fx } from "../../ui/Fx";
import { jump, nextQ, pick, restartQuiz, retryMissed } from "./actions";

export function Quiz({ d }: { d: Detail }) {
  const order = state.order || d.quiz.map((_, i) => i), total = order.length;
  if (!d.quiz.length) return <p className="muted">{t("No quiz for this lecture.")}</p>;
  if (state.done) { const all = state.score === total, miss = state.wrong.length;
    return <div className="narrow lined result"><span className="meta" data-notr="">Result</span><div className="bigtime" data-notr="">{state.score + " / " + total}</div><p className="num">{t(`${state.score} of ${total} correct`)}</p><p className="muted" style={{ marginBottom: 20 }}>{t(all ? "Clean sheet. The exam should be worried." : "Each wrong answer links back to the moment it was taught.")}</p>
      <div className="row">{miss ? <button className="btn" onClick={retryMissed}>{t(`Retry the ${miss} you missed`)}</button> : null}<button className={"btn" + (miss ? " light" : "")} onClick={restartQuiz}>{t("Take the whole quiz again")}</button></div></div>; }
  const q = d.quiz[order[state.qi]];
  return <div className="narrow lined"><p className="meta" data-notr="">{"Practice　/　" + pad2(state.qi + 1) + " of " + pad2(total)}</p><h2 style={{ margin: "16px 0 18px", lineHeight: 1.3 }} data-notr="">{fx(q.q)}</h2>
    <div className="stack" style={{ gap: 10 }}>{q.opts.map((o, i) => <button key={i} className={`opt ${state.picked !== null ? (i === q.a ? "ok" : i === state.picked ? "no" : "") : ""}`} disabled={state.picked !== null} onClick={() => pick(i)} data-notr="">{fx(o)}</button>)}</div>
    {state.picked !== null ? <><div className={"notice why" + (state.picked === q.a ? " calm" : "")} role="status"><b>{t(state.picked === q.a ? "Correct." : "Not quite.")}</b><span data-notr="">{fx(q.why)}</span>{q.t != null ? <button className="ts" onClick={() => jump(+q.t!)}>{t("Said at " + fmt(q.t))}</button> : null}</div>
      <div className="brow" style={{ justifyContent: "flex-end" }}><button className="btn" onClick={nextQ}>{t(state.qi + 1 < total ? "Next question" : "See result")}</button></div></> : <p className="keys">{t(`Keys 1 to ${q.opts.length} answer. Enter continues.`)}</p>}</div>;
}
