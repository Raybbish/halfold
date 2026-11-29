/* Slides tab: each slide that something was said about, with its notes beside it (the same pairing as the notes tab, the
   slide in place of the topic card, its picture when the server has one). In a study pack made from the slides alone:
   each slide that has something to learn, with its explanations. */
import type { Detail, Point as P } from "../../types";
import { pad2 } from "../../lib/helpers";
import { cur, state } from "../../state/app";
import { t } from "../../i18n";
import { Note, Tools } from "./parts";

export function Slides({ d }: { d: Detail }) {
  const code = cur && cur.c ? cur.c.code + "　/　" : "";
  const by: Record<number, { p: P; si: number; pi: number }[]> = {}; d.sections.forEach((s, si) => s.points.forEach((p, pi) => { if (p.slide != null && (!state.onlyOff || p.off)) (by[p.slide] = by[p.slide] || []).push({ p, si, pi }); }));
  const rows = d.slides.filter(sl => by[sl.n]);
  return <><Tools d={d} />{rows.length ? rows.map(sl => <section key={sl.n} className="notegrid srow"><article className="slide"><span className="meta" data-notr="">{code + "Slide " + pad2(sl.n)}</span>{sl.image ? <img src={sl.image} alt={sl.title || t("Slide " + sl.n)} /> : <h2 data-notr="">{sl.title}</h2>}</article>
      <div>{by[sl.n].map(x => <Note key={x.si + ":" + x.pi} p={x.p} si={x.si} pi={x.pi} />)}</div></section>) : <p className="muted">{t("Nothing to show with this filter.")}</p>}
    <p className="note-demo">{t(d.kind === "slides" ? "Pages with nothing to learn, such as the title page, are left out." : "Slides without anything said about them are hidden.")}</p></>;
}
