/* ---------- settings ---------- */
import type { ZhScript } from "../types";
import { api } from "../api/api";
import { store } from "../lib/store";
import { bump } from "../lib/bus";
import { LANGS, S, nf, session } from "../state/app";
import { act, toast } from "../state/overlay";
import { LANG, setLang, t } from "../i18n";
import { zhScript } from "../i18n/zhScript";
import { live } from "../features/recording/recorder";
import { plStop } from "../features/player/player";
import { unwatchAll } from "../features/notes/watch";
import { forgetUpload, uploading } from "../features/upload/upload";
import { Shell } from "../ui/Shell";
import { checked, val } from "../ui/form";
import { AboutCard } from "./Profile";
import { PlanSummary } from "./Plan";

/* Laid out as in the Studio design of 2026-11-25 (settingsPage() in its 70-settings-pages.js): how you study on the left;
   the plan and who you are on the right; signing out at the end. The settings themselves are ours (中文解釋 on by default,
   in which script). The plan is a line and a bar here (planSummary() of the billing pages of 2026-11-26), and the plan
   page (#/plan, pages/Plan.tsx) has the rest; with no billing from the server there is no plan section. */
export function Settings() {
  const s = S.settings;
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
        {S.billing ? <section className="lined"><h2>{t("Plan and usage")}</h2><PlanSummary /></section> : null}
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
