/* ---------- who you are: asked once after the first sign-in, and kept in Settings ----------
   The designers' draft of 2026-11-24 (halfold(1).html: YEARS, ORIGINS, profileFields, readProfile, needsWelcome,
   welcomePage, saveProfile, skipProfile, profileNudge, profileCard), for the handoff of 2026-11-23, item 4. API-CHANGES.md 14.
   - #/welcome is shown on the way to the home page while GET /home says user.profile is null, unless the student chose
     "Skip for now" (kept in this browser as in the draft, and on the server as user.profileSkipped, so another device does
     not ask again), or an unfinished recording is waiting (state/router.ts).
   - Every field is optional. Both consent boxes start empty, each on its own, tied to nothing else. Their wording is the
     draft's; the server keeps which wording each answer was given to (server/src/profile.ts CONSENT_WORDING).
   - Someone who skipped sees one quiet line on the home page (ProfileNudge); Settings has the same form (AboutCard).
   The draft's promo code field on this page is left out: billing is not built. */
import type { Origin, Profile, ProfileUpdate, YearOfStudy } from "../types";
import { api } from "../api/api";
import { bump } from "../lib/bus";
import { store } from "../lib/store";
import { CONFIG } from "../config";
import { S, session } from "../state/app";
import { act, toast } from "../state/overlay";
import { LANG, t } from "../i18n";
import { live } from "../features/recording/recorder";
import { PubShell } from "../ui/Shell";

export const YEARS: [YearOfStudy, string][] = [["y1", "Year 1"], ["y2", "Year 2"], ["y3", "Year 3"], ["y4", "Year 4 or above"], ["tpg", "Taught master's"], ["rpg", "Research postgraduate"], ["other", "Other"]];
export const ORIGINS: ["" | Origin, string][] = [["", "Prefer not to say"], ["hk", "Hong Kong"], ["cn", "Mainland China"], ["tw", "Taiwan"], ["mo", "Macau"], ["other", "Somewhere else"]];
export const CONSENT_MARKETING = "Send me messages about jobs, further study and student offers that fit my course and year. Halfold sends them itself and does not pass my details to anyone.";
export const CONSENT_SURVEY = "Invite me to paid student surveys.";

/* Ask on the way to the home page: only when the server says there is no profile yet (a server that does not know about
   profiles sends nothing), and not over an unfinished recording. */
export const needsWelcome = () => !!(S.user && S.user.profile === null && !store.get("welcomed") && !S.user.profileSkipped && !S.orphan && !live.active);
const skipped = () => !!(S.user && S.user.profile === null && (store.get("welcomed") || S.user.profileSkipped));

/* What is typed, kept across redraws (every bump() draws the page anew, and a change of language too). It starts again
   from the saved profile whenever that changes. school: null until the student types in it, so the school guessed from
   the email address follows the interface language. */
type Draft = { from: Profile | null | undefined; school: string | null; major: string; year: string; grad: string; origin: string; mk: boolean; sv: boolean };
const draft: Draft = { from: undefined, school: null, major: "", year: "", grad: "", origin: "", mk: false, sv: false };
function fresh() {
  const p = S.user ? S.user.profile : undefined;
  if (draft.from === p) return;
  Object.assign(draft, { from: p, school: p ? p.school : null, major: p ? p.major : "", year: p ? p.yearOfStudy : "", grad: p && p.gradYear ? String(p.gradYear) : "",
    origin: p ? p.origin : "", mk: !!(p && p.consentMarketing), sv: !!(p && p.consentSurvey) });
}
const guess = () => { const g = S.schoolGuess; return !g ? "" : LANG === "zh-Hant" ? g.zhHant : LANG === "zh-Hans" ? g.zhHans : g.en; };
const school = () => draft.school ?? guess();
/* The draft's readProfile: every field, as typed. */
const readProfile = (): ProfileUpdate => ({ school: school().trim(), major: draft.major.trim(), yearOfStudy: draft.year as YearOfStudy | "", gradYear: draft.grad, origin: draft.origin as Origin | "", consentMarketing: draft.mk, consentSurvey: draft.sv });

function ProfileFields() {
  const y = new Date().getFullYear(), years = [0, 1, 2, 3, 4, 5, 6].map(i => String(y + i)), g = guess();
  if (draft.grad && !years.includes(draft.grad)) years.unshift(draft.grad);   // a year saved before, no longer in the list: kept
  const schools = [g, ...CONFIG.SCHOOLS.filter(s => s !== g)].filter(Boolean);
  return <>
    <label className="field"><span>{t("University")}</span><input name="school" list="schools" maxLength={80} autoComplete="organization" placeholder="HKUST" data-notr="" defaultValue={school()} onInput={e => { draft.school = e.currentTarget.value; }} />
      <datalist id="schools">{schools.map(s => <option key={s} value={s} />)}</datalist></label>
    <label className="field"><span>{t("What you study")}</span><input name="major" maxLength={80} placeholder={t("Economics and Finance")} defaultValue={draft.major} onInput={e => { draft.major = e.currentTarget.value; }} /></label>
    <div className="two">
      <label className="field"><span>{t("Year")}</span><select name="year" defaultValue={draft.year} onChange={e => { draft.year = e.currentTarget.value; }}>
        <option value="" data-notr=""></option>{YEARS.map(([v, n]) => <option key={v} value={v}>{t(n)}</option>)}</select></label>
      <label className="field"><span>{t("Graduating in")}</span><select name="grad" data-notr="" defaultValue={draft.grad} onChange={e => { draft.grad = e.currentTarget.value; }}>
        <option value=""></option>{years.map(v => <option key={v} value={v}>{v}</option>)}</select></label>
    </div>
    <label className="field"><span>{t("Where you studied before university (optional)")}</span><select name="origin" defaultValue={draft.origin} onChange={e => { draft.origin = e.currentTarget.value; }}>
      {ORIGINS.map(([v, n]) => <option key={v} value={v}>{t(n)}</option>)}</select></label>
    <div className="consent">
      <label className="check"><input type="checkbox" name="mk" defaultChecked={draft.mk} onChange={e => { draft.mk = e.currentTarget.checked; }} /><span>{t(CONSENT_MARKETING)}</span></label>
      <label className="check"><input type="checkbox" name="sv" defaultChecked={draft.sv} onChange={e => { draft.sv = e.currentTarget.checked; }} /><span>{t(CONSENT_SURVEY)}</span></label>
      <p className="sub">{t("Both are off unless you tick them, and you can change them in Settings at any time.")}</p>
    </div>
  </>;
}

/* Laid out as in the Studio design of 2026-11-25 (welcomePage() in its 74-billing.js), without its promo code field.
   "Skip to my lectures" in the top bar skips the step too, or the home page would bring the student straight back here. */
export function Welcome() {
  fresh();
  return <PubShell minimal back="#/home" backLabel="Skip to my lectures" onBack={skipProfile}><div className="wrap page"><div className="narrow tight"><span className="meta" data-notr="">Your profile</span><h1>{t("Where do you study?")}</h1>
    <p className="sub">{t("This puts you with classmates on the same courses, so the notes they share are easy to find. You can skip it and fill it in later in Settings.")}</p>
    <form className="form section welcome" onSubmit={e => { e.preventDefault(); saveProfile(true); }}>
      <ProfileFields />
      <div className="row"><button className="btn" data-act="save-profile">{t("Save and continue")}</button><button type="button" className="ts quiet skip-profile" data-act="skip-profile" onClick={skipProfile}>{t("Skip for now")}</button></div>
    </form></div></div></PubShell>;
}

function saveProfile(first: boolean) { act(async () => {
  const r = await api.updateProfile(readProfile());
  S.user!.profile = r.profile; S.user!.profileSkipped = false; S.schoolGuess = r.profile.school ? null : S.schoolGuess; session.save(); store.set("welcomed", "1");
  if (!first) { toast("Saved"); bump(); return; }
  location.hash = "#/home"; }); }
/* Kept in this browser at once (as in the draft), and on the server for other devices; a failed request does not stop the student. */
function skipProfile() { store.set("welcomed", "1"); api.profileLater().catch(() => {}); location.hash = "#/home"; }

/* On the home page, for someone who skipped the step: one quiet block, not a wall. */
export function ProfileNudge() {
  if (!skipped()) return null;
  return <div className="lined nudge"><h3>{t("Your university and year")}</h3><p className="sub">{t("It puts you with classmates on the same courses.")}</p><a className="text" data-act="nudge" href="#/welcome">{t("Fill it in →")}</a></div>;
}

/* Settings: the same form. A server that does not know about profiles sends none, and the card is not shown. */
export function AboutCard() {
  if (!S.user || S.user.profile === undefined) return null;
  fresh();
  return <section className="lined about-card"><h2>{t("About you")}</h2><form className="form" style={{ marginTop: 16 }} onSubmit={e => { e.preventDefault(); saveProfile(false); }}>
    <ProfileFields />
    <div><button className="btn" data-act="save-about">{t("Save")}</button></div></form></section>;
}
