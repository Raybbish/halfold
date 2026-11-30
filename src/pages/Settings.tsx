/* ---------- settings, with the plans filled in by the backend ---------- */
import type { ZhScript } from "../types";
import { api } from "../api/api";
import { plural } from "../lib/helpers";
import { store } from "../lib/store";
import { bump } from "../lib/bus";
import { LANGS, S, nf, session } from "../state/app";
import { act, closeModal, toast } from "../state/overlay";
import { LANG, setLang, t, trs } from "../i18n";
import { zhScript } from "../i18n/zhScript";
import { live } from "../features/recording/recorder";
import { plStop } from "../features/player/player";
import { unwatchAll } from "../features/notes/watch";
import { forgetUpload, uploading } from "../features/upload/upload";
import { Shell } from "../ui/Shell";
import { openModal } from "../ui/Overlay";
import { lecturesLine } from "../ui/limit";
import { checked, val } from "../ui/form";
import { AboutCard } from "./Profile";

/* Laid out as in the Studio design of 2026-11-25 (settingsPage() in its 70-settings-pages.js): how you study on the left;
   the plan and usage and who you are on the right; signing out at the end. The settings themselves are ours (中文解釋 on
   by default, in which script), as are the plans (GET /plans, paid once through POST /checkout). */
export function Settings() {
  const u = S.usage, s = S.settings;
  return <Shell active="settings">
    <span className="meta" data-notr="">Preferences</span><h1>{t("Settings")}</h1>
    <div className="grid">
      <section className="lined"><h2>{t("How you study")}</h2>
        <form className="form" style={{ marginTop: 16 }} onSubmit={e => { e.preventDefault(); saveSettings(e.currentTarget); }}>
          <label className="field"><span>{t("Name")}</span><input name="name" defaultValue={S.user!.name} maxLength={40} required /></label>
          <label className="field"><span>{t("Language usually spoken in class")}</span><select name="lang" defaultValue={s.classLanguage}>{LANGS.map(([v, n]) => <option key={v} value={v}>{t(n)}</option>)}</select></label>
          <label className="check"><input type="checkbox" name="zh" defaultChecked={s.zhDefault} /><span>{t("Show 中文解釋 under each point by default")}</span></label>
          <label className="field"><span>{t("Show 中文解釋 in")}</span><select name="zs" data-notr="" defaultValue={zhScript() === "hans" ? "hans" : "hant"}><option value="hant">繁體中文</option><option value="hans">简体中文</option></select></label>
          <label className="field"><span>{t("Interface language")}</span><select onChange={e => setLang(e.currentTarget.value)} data-notr="" value={LANG}><option value="en">English</option><option value="zh-Hans">简体中文</option><option value="zh-Hant">繁體中文</option></select></label>
          <div><button className="btn" data-act="save-settings">{t("Save settings")}</button></div></form></section>
      <div className="stack" style={{ gap: 34 }}>
        <section className="lined"><h2>{t("Plan and usage")}</h2>
          {u ? <><p className="num" style={{ marginTop: 14 }}>{t(u.minutesToday + " of " + u.minutesLimit + " recording minutes used today")}</p><div className="ubar"><b style={{ width: Math.min(100, u.minutesToday / u.minutesLimit * 100) + "%" }}></b></div>{lecturesLine(u) ? <p className="sub num">{t(lecturesLine(u)!)}</p> : null}</> : null}
          {u && u.audioDays ? <p className="sub">{t("Recordings are kept for " + plural(+u.audioDays, "day") + " on your plan.")}</p> : null}
          <Plans /></section>
        <AboutCard />
      </div>
    </div>
    <div className="section lined"><p className="sub">{t("This device will no longer remember you.")}</p><button className="text" data-act="signout" onClick={signOut}>{t("Sign out")}</button></div>
  </Shell>;
}
function saveSettings(f: HTMLFormElement) { act(async () => { const p = { name: val(f, "name").trim(), classLanguage: val(f, "lang"), zhDefault: checked(f, "zh"), zhScript: val(f, "zs") as ZhScript }; await api.updateSettings(p); S.user!.name = p.name; S.settings = { classLanguage: p.classLanguage, zhDefault: p.zhDefault, zhScript: p.zhScript }; store.set("zhScript", p.zhScript); nf.lang = p.classLanguage; session.save(); toast("Settings saved"); bump(); }); }
export function signOut() { if (live.active) { toast("End or discard the recording before signing out."); return; }
  if (uploading()) { toast("Wait for the upload to finish or cancel it before signing out."); return; }   // the file lives only in this page
  live.id = null; plStop(); unwatchAll(); forgetUpload(); session.clear(); location.hash = "#/"; }

/* Names, prices and features come from the backend. Ours writes them from plans.json in a fixed set of English sentences
   (server/src/billing.ts plans()), so they go through t() like the interface: the known ones (src/i18n/zh.ts, the
   "plans" rules) come out in Chinese, anything else stays as sent. */
function Plans() { const p = S.plans;
  if (!p || !p.plans || !p.plans.length) return <p className="sub" style={{ marginTop: 12 }}>{t("Plans and prices are not decided yet. This space is reserved for them.")}</p>;
  return <div className="stack plans" style={{ gap: 12, marginTop: 16 }}>{p.plans.map(x => <div key={x.id} className={"sheet pricecard plan" + (x.id === p.current ? " cur" : "")}><b>{t(x.name)}</b><div className="price">{t(x.priceText)}</div><ul>{(x.features || []).map((f, i) => <li key={i}>{t(f)}</li>)}</ul>{x.id === p.current ? <span className="tag grey">{trs("Your plan")}</span> : <button className="btn sm" onClick={() => choosePlan(x.id)}>{trs("Choose this plan")}</button>}</div>)}</div>; }
/* No checkout address (the server has no Stripe key yet): a window that says so, not a notice that flashes by, and that
   nothing was charged (test of 2026-11-18: choosing a plan seemed to do nothing). */
function choosePlan(id: string) { act(async () => { const r = await api.startCheckout(id); if (r && r.url) { location.href = r.url; return; }
  openModal(() => <><h3>{t("Paying is not switched on yet")}</h3><p className="muted">{t("You cannot change your plan from here yet. Nothing was charged.")}</p>
    <div className="acts"><button className="btn" onClick={closeModal}>{t("OK")}</button></div></>); }); }
