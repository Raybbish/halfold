/* ---------- the frame around every page ----------
   The Studio design of 2026-11-25 (frame(), shell(), pubShell() in its 40-ui-a.js): a skip link, the top bar with the logo
   and the navigation, the page in <main id="main">, and the footer. Signed-in pages use Shell, public pages PubShell.
   There is no sidebar and no bottom navigation on phones any more: the top bar is the same at every width, and under
   760px it drops the links marked hide-m. Also here: the loading skeleton, the "problem" card, the language button, the
   bar of a recording or an upload going on, and the notice about an unfinished recording. */
import type { ReactNode } from "react";
import { api } from "../api/api";
import { fmt } from "../lib/helpers";
import { bump } from "../lib/bus";
import { R, S, course, exHref, nf } from "../state/app";
import { act, closeModal, toast } from "../state/overlay";
import { LANG, setLang, t } from "../i18n";
import { live } from "../features/recording/recorder";
import { recoverOrphan, dropOrphan } from "../features/recording/orphan";
import { up, upPct } from "../features/upload/upload";
import { Logo } from "./icons";
import { openModal } from "./Overlay";
import { val } from "./form";

/* The options are the languages' own names, so they stay as they are (data-notr); the label is translated. */
export const LangBtn = () => <select className="lang" data-notr="" value={LANG} onChange={e => setLang(e.currentTarget.value)} aria-label={t("Switch language")}><option value="en">EN</option><option value="zh-Hans">简体</option><option value="zh-Hant">繁體</option></select>;

/* The footer: what the notes are, Pricing, the rules (#/terms), Help and Privacy, and the language on signed-in pages (public
   pages have it in the top bar). */
export const Footer = ({ withLang }: { withLang: boolean }) => <footer className="ft"><div><p>{t("Notes are written by AI from your recording and can contain mistakes. Check dates and requirements against your lecturer's announcements.")}</p>
  <nav aria-label={t("Footer")}><a href="#/pricing">{t("Pricing")}</a><a href="#/terms">{t("Rules")}</a><a href="#/help">{t("Help")}</a><a href="#/privacy">{t("Privacy")}</a>{withLang ? <LangBtn /> : null}</nav></div></footer>;

const toMain = (e: { preventDefault(): void }) => { e.preventDefault(); const m = document.getElementById("main"); if (m) m.focus(); };
function Frame({ nav, home, pub, top, children }: { nav: ReactNode; home: string; pub: boolean; top?: ReactNode; children: ReactNode }) {
  return <>
    <a className="skip" href="#main" onClick={toMain}>{t("Skip to the content")}</a>{top}
    <header className="hd"><div><Logo href={home} label={t("Halfold home")} /><nav className="nav" aria-label={t("Main")}>{nav}</nav></div></header>
    <main id="main" tabIndex={-1}>{children}</main>
    <Footer withLang={!pub} />
  </>;
}

/* Signed-in pages. active: home, courses, review or settings, or a course id (Courses is lit on a course and its review
   pack). Nothing is lit on a lecture, as in the design. */
export function Shell({ active, children }: { active: string; children: ReactNode }) {
  const on = (k: string) => active === k || (k === "courses" && !!course(active)) ? { "aria-current": "page" as const } : {};
  const nav = <><a href="#/home" {...on("home")}>{t("Home")}</a><a href="#/courses" {...on("courses")}>{t("Courses")}</a>
    <a href="#/review" {...on("review")}>{t("Review")}{S.reviewCount ? <span className="ct num" data-notr="">{S.reviewCount}</span> : null}</a><a href="#/settings" {...on("settings")}>{t("Settings")}</a></>;
  return <Frame nav={nav} home="#/home" pub={false}><div className="wrap page">
    {live.active && R.a !== "live" ? <a className="pill-rec" href="#/live"><i></i><span>{t("Recording")}</span><span data-notr="">{live.courseCode}</span><span className="clk num" data-notr="">{fmt(live.sec)}</span><span className="grow"></span><span>{t("Return")}</span></a> : null}
    <UploadPill />
    <OrphanNotice />
    {children}</div></Frame>;
}

/* Public pages: the landing page, sign-in and the first-visit step (minimal: a way back and the language), Help, Privacy
   and a shared lecture. jump: the two in-page links of the landing page. onBack: what the way back does besides going there. */
export function PubShell({ children, jump, minimal, back, backLabel, onBack, top, cta }: { children: ReactNode; jump?: boolean; minimal?: boolean; back?: string; backLabel?: string; onBack?: () => void; top?: ReactNode; cta?: ReactNode }) {
  const ex = exHref(), here = R.a === "s" && "#/s/" + encodeURIComponent(R.b) === ex;
  const nav = minimal ? <><a href={back || "#/"} onClick={onBack}>{t(backLabel || "Back to the home page")}</a><LangBtn /></>
    : <>{jump ? <><button className="jumpnav" type="button" onClick={() => jumpTo("class-inputs")}>{t("How it works")}</button><button className="jumpnav" type="button" onClick={() => jumpTo("faq-heading")}>{t("Questions")}</button></> : null}
      {ex ? <a className={LANG === "en" ? "hide-m" : ""} href={ex} {...(here ? { "aria-current": "page" as const } : {})}>{t("Example notes")}</a> : null}
      <a className="hide-m" href="#/pricing" {...(R.a === "pricing" ? { "aria-current": "page" as const } : {})}>{t("Pricing")}</a>
      <a href="#/help" {...(R.a === "help" ? { "aria-current": "page" as const } : {})}>{t("Help")}</a><LangBtn />
      {cta || (S.token ? <a className="btn light" href="#/home">{t("My lectures")}</a> : <a className="btn light" href="#/signin">{t("Sign in")}</a>)}</>;
  return <div className="pub"><Frame nav={nav} home="#/" pub top={top}>{children}</Frame></div>;
}
/* A heading on the landing page: scroll to it and give it the focus (for screen readers and the keyboard). */
function jumpTo(id: string) { const el = document.getElementById(id); if (!el) return; el.setAttribute("tabindex", "-1"); el.focus({ preventScroll: true }); el.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }

export const Skeleton = () => <><div className="sk" style={{ width: "22%", height: 12 }}></div><div className="sk" style={{ width: "46%", height: 44 }}></div><div className="sk" style={{ width: "100%", height: 1, margin: "26px 0" }}></div><div className="sk"></div><div className="sk" style={{ width: "80%" }}></div><div className="sk" style={{ width: "55%" }}></div></>;

export function Problem({ title, text, btn }: { title: string; text: string; btn?: ReactNode }) {
  return <div className="card wait"><h3>{t(title)}</h3><p className="muted" style={{ marginBottom: 16 }}>{t(text)}</p>{btn || <a className="btn" href="#/home">{t("Go to home")}</a>}</div>;
}

/* An upload going on in the background (features/upload/upload.ts), on every page but its lecture's:
   "Uploading 45%" (the percentage moves without a redraw), or red when it failed. Both open the lecture. */
function UploadPill() {
  if (!up.id || !up.state || (R.a === "lecture" && R.b === up.id)) return null;
  const href = "#/lecture/" + encodeURIComponent(up.id);
  return up.state === "failed" ? <a className="pill-rec bad" href={href}>{t("The upload did not finish. Open")}</a>
    : <a className="pill-rec up" href={href}><i></i>{t("Uploading") + " "}<span className="num upPct" data-notr="">{upPct() + "%"}</span></a>;
}

/* A recording cut off by a closed tab (see features/recording/orphan.ts). */
function OrphanNotice() {
  const o = S.orphan; if (!o || live.active) return null;
  return <div className="alert"><span className="tag amber">{t("Unfinished")}</span><span>{t("A recording" + (o.code ? " of " + o.code : "") + " was interrupted at " + fmt(o.sec) + ", before its notes were made.")}</span><span className="acts"><button className="ts" onClick={recoverOrphan}>{t("Make notes from it")}</button><button className="ts warn" onClick={dropOrphan}>{t("Discard it")}</button></span></div>;
}

export function addCourseModal() {
  openModal(() => <><h3>{t("Add a course")}</h3><form onSubmit={e => { e.preventDefault(); doAddCourse(e.currentTarget); }}>
    <label className="field"><span>{t("Course code")}</span><input name="code" placeholder={t("FINA 2303")} required maxLength={20} /></label>
    <label className="field"><span>{t("Course name")}</span><input name="name" placeholder={t("Financial Management")} maxLength={80} /></label>
    <div className="acts"><button type="button" className="btn plain" onClick={closeModal}>{t("Cancel")}</button><button className="btn">{t("Add course")}</button></div></form></>);
}
function doAddCourse(f: HTMLFormElement) { act(async () => { const c = await api.addCourse(val(f, "code").trim(), val(f, "name").trim()); if (!S.courses.find(x => x.id === c.id)) S.courses.push(c); nf.courseId = c.id; closeModal(); toast("Course added"); bump(); }); }
