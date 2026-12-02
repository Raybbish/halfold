/* ---------- My key points: #/keys/<course id> ----------
   The designer's page of 2026-11-26 (keysPage() in its 66-keys.js), drawn in the look before the Studio redesign, like
   the review pack's revision sheet: the crumb, the heading with how many key points from how many lectures, "Print or
   save as PDF", then a card for each lecture with its starred notes under their topics. A note keeps its "Not on slides"
   and "You" tags and, when the explanation is shown by default, its Chinese explanation; "Open in the lecture" (not
   printed) opens the lecture at that note. Nothing starred yet: how to star a note, and the way back to the course. */
import { fmt, plural } from "../lib/helpers";
import { S, course, meta, setPendingPoint, setPendingPos } from "../state/app";
import { loc, t } from "../i18n";
import { zhScript, zhText } from "../i18n/zhScript";
import { keyGroups, type KeyPoint } from "../features/keys";
import { Shell, Problem } from "../ui/Shell";
import { Hal } from "../ui/icons";
import { css } from "../ui/css";
import { fx } from "../ui/Fx";

/* The lecture opens with this note marked and in view, and the recording at its time. */
function openAt(lecture: string, x: KeyPoint) { setPendingPos(x.p.t != null ? +x.p.t : 0); setPendingPoint({ lecture, kind: "note", text: x.p.text, t: x.p.t, section: x.si, index: x.pi, id: x.p.id }); }

export function Keys({ id }: { id: string }) {
  const c = course(id); if (!c) return <Shell active="home"><Problem title="This course does not exist" text="It may have been removed." /></Shell>;
  const groups = keyGroups(id), n = groups.reduce((a, g) => a + g.n, 0), zhOn = !!S.settings.zhDefault, lang = zhScript() === "hans" ? "zh-Hans" : "zh-Hant";
  const head = <><div className="crumb"><a href="#/home">{t("Home")}</a>{t(" / ")}<a href={"#/course/" + encodeURIComponent(id)}>{c.code}</a>{t(" / My key points")}</div>
    <div className="page-h"><div className="hello"><Hal size={52} mood="smile" /><div><h1>{t("My key points")}</h1><p className="muted" style={css("margin-top:4px")} data-notr="">{n ? loc(plural(n, "key point") + " from " + plural(groups.length, "lecture") + " in " + c.code, c.code + "：" + groups.length + " 堂課，共 " + n + " 條重點", c.code + "：" + groups.length + " 堂课，共 " + n + " 条重点") : c.code + (c.name ? ", " + c.name : "")}</p></div></div>
      {n ? <button className="btn" data-act="keysprint" onClick={() => window.print()}>{t("Print or save as PDF")}</button> : null}</div></>;
  if (!n) return <Shell active={id}>{head}<div className="card wait"><Hal size={52} /><div className="grow"><h3>{t("No key points yet")}</h3><p className="muted" style={css("max-width:36em")}>{t("Open a lecture and tap the star on the notes you want to have in front of you before the exam. They are collected here, for the whole course.")}</p>
    <div className="brow"><a className="btn primary" href={"#/course/" + encodeURIComponent(id)}>{t("Back to the course")}</a></div></div></div></Shell>;
  return <Shell active={id}>{head}
    {groups.map(g => { const href = "#/lecture/" + encodeURIComponent(g.l.id);
      return <section key={g.l.id} className="card nsec" data-keys={g.l.id}><h3 data-notr=""><a href={href}>{g.l.title}</a></h3><p className="small muted" style={css("margin:4px 0 4px")} data-notr="">{t(meta(g.l, undefined))}</p>
        {g.topics.map(tp => <div key={tp.pts[0].si}><p className="small" style={css("margin:12px 0 2px;font-weight:700;color:var(--muted)")} data-notr="">{tp.title}</p>
          {tp.pts.map(x => { const zh = zhOn ? zhText(x.p) : "";
            return <div key={x.pi} className={`pt ${x.p.off ? "off" : ""}`} style={css("grid-template-columns:1fr")}><div className="body">{x.p.off ? <><span className="tag sn">{t("Not on slides")}</span>{" "}</> : null}{x.p.mine ? <><span className="tag grey">{t("You")}</span>{" "}</> : null}<span data-notr="">{fx(x.p.text)}</span>{" "}
              <a className="ts noprint" data-act="keyopen" href={href} onClick={() => openAt(g.l.id, x)}>{x.p.t != null ? <span data-notr="">{fmt(x.p.t) + " "}</span> : null}{t("Open in the lecture")}</a>
              {zh ? <div className="zh" data-notr="" lang={lang}>{fx(zh)}</div> : null}</div></div>; })}</div>)}</section>; })}
  </Shell>;
}
