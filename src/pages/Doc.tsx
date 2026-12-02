/* ---------- Help, Privacy and the rules (#/terms): public pages in one layout (PubPage, also the frame of the prices), the
   top bar of the public pages, and the footer the landing page shares ---------- */
import type { ReactNode } from "react";
import { S } from "../state/app";
import { t } from "../i18n";
import { Logo } from "../ui/icons";
import { LangBtn } from "../ui/Shell";
import { css } from "../ui/css";

export const Footer = () => <footer className="f"><div className="wrap" style={css("display:flex;gap:18px;flex-wrap:wrap;align-items:baseline")}>
  <span style={css("flex:1;min-width:260px")}>{t("Notes are written by AI from your recording and can contain mistakes. Check dates and requirements against your lecturer's announcements. Ask your lecturer before recording if your course requires it.")}</span>
  <a href="#/pricing">{t("Pricing")}</a><a href="#/terms">{t("Rules")}</a><a href="#/help">{t("Help")}</a><a href="#/privacy">{t("Privacy")}</a></div></footer>;

/* The top bar of the public pages, with Pricing as in the designer's 2026-11-23 page(), and Sign in for someone signed out
   (as on the landing page; signed in, the button goes to their lectures). */
const PubNav = () => <nav className="pub-nav"><Logo href="#/" /><span className="sp"></span><LangBtn /><a className="l" href="#/pricing">{t("Pricing")}</a><a className="l" href="#/help">{t("Help")}</a><a className="l" href="#/privacy">{t("Privacy")}</a>
  {S.token ? null : <a className="l" href="#/signin">{t("Sign in")}</a>}<a className="btn primary sm" href={S.token ? "#/home" : "#/new"}>{t(S.token ? "My lectures" : "Record a lecture")}</a></nav>;

/* A public page: the top bar and the title over the dots, the page, the footer. A column of text (DocPage), or wide for the
   prices (the designer's 2026-11-23 pubPage(): the cards three across). title and lead come translated. */
export function PubPage({ title, lead, wide, children }: { title: ReactNode; lead: ReactNode; wide?: boolean; children: ReactNode }) {
  const w = wide ? "max-width:1000px" : "max-width:780px";
  return <div className="pub" style={css("min-height:100vh")}><div className="dots">
    <PubNav />
    <div className="wrap" style={css(w + ";padding-top:28px;padding-bottom:" + (wide ? "36px" : "40px"))}><h1 style={css("font-size:40px;font-weight:820" + (wide ? ";max-width:16em" : ""))}>{title}</h1><p className="muted" style={css("font-size:18px;margin-top:12px;max-width:" + (wide ? "36em" : "34em"))}>{lead}</p></div></div>
    <div className={wide ? "wrap" : "wrap doc"} style={css(w + ";padding-bottom:64px")}>{children}</div>
    <Footer />
  </div>;
}

/* A line still to be decided before real students use Halfold: shown in a yellow mark so it cannot be missed. */
export const Todo = ({ s }: { s: string }) => <mark style={css("background:var(--yellow);padding:1px 6px;border-radius:6px;font-weight:600")}>{t(s)}</mark>;

/* A section is a heading and either one paragraph or a list. Every sentence goes to t() whole. */
export type Section = [string, string | ReactNode[]];

/* after: a line under the sections (the rules link to the prices). */
export function DocPage({ title, lead, sections, after }: { title: string; lead: string; sections: Section[]; after?: ReactNode }) {
  return <PubPage title={t(title)} lead={t(lead)}>{sections.map(([h, body]) => <div key={h}><h2>{t(h)}</h2>
    {typeof body === "string" ? <p>{t(body)}</p> : <ul>{body.map((x, i) => <li key={i}>{x}</li>)}</ul>}</div>)}{after}</PubPage>;
}
