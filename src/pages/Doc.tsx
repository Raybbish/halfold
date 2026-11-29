/* ---------- Help and Privacy: public pages in one layout ----------
   The Studio design of 2026-11-25 (page() in its 70-settings-pages.js): a label, the title, a lead, then each section as a
   question that opens (the first one open). The words are ours, written from what this app and our server do. */
import type { ReactNode } from "react";
import { S } from "../state/app";
import { t } from "../i18n";
import { PubShell } from "../ui/Shell";

/* A line still to be decided before real students use Halfold: marked so that it cannot be missed. */
export const Todo = ({ s }: { s: string }) => <mark>{t(s)}</mark>;

/* A section is a heading and either one paragraph or a list. Every sentence goes to t() whole. */
export type Section = [string, string | ReactNode[]];

export function DocPage({ title, lead, sections }: { title: string; lead: string; sections: Section[] }) {
  return <PubShell><div className="wrap page"><div className="narrow doc-page"><span className="meta" data-notr="">Halfold guide</span><h1>{t(title)}</h1><p className="lede">{t(lead)}</p>
    <div className="faq">{sections.map(([h, body], n) => <details key={h} open={n === 0}><summary>{t(h)}</summary>
      {typeof body === "string" ? <p>{t(body)}</p> : <ul>{body.map((x, i) => <li key={i}>{x}</li>)}</ul>}</details>)}</div>
    <div className="section"><a className="text" href={S.token ? "#/home" : "#/new"}>{t(S.token ? "Back to my lectures →" : "Start a class ↗")}</a></div></div></div></PubShell>;
}
