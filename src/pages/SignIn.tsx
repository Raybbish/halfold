/* ---------- sign in ----------
   The Studio design of 2026-11-25 (signinPage() in its 40-ui-a.js), on our server's two ways in:
   CONFIG.SIGN_IN "invite" (the default): the invite code alone, as in sidenote.html (POST /session {inviteCode, name}).
   "email" (set by the backend): the student's email, then the 6-digit code sent to it. The invite code is not asked for
   up front any more: our server answers POST /session with 403 when the address is new to Halfold, and keeps the code
   from the email valid (server/src/login.ts). Only then does the invite code field appear, marked, with the server's
   sentence under it, and the code typed stays; sending again with the invite code finishes signing in. A 403 that comes
   with an invite code (not valid, used with another address) is an error, shown in red.
   A classmate's link (#/r/CODE, state/router.ts) fills the code in as the invite code (auth.link): our server takes a
   promo code as one for a new address. With the email, the field then shows on the second step already, filled in and
   not required, and goes with the first try; an address Halfold knows signs in as usual. */
import { api } from "../api/api";
import type { HttpError } from "../api/http";
import { CONFIG } from "../config";
import { bump } from "../lib/bus";
import { S, auth, exHref, session } from "../state/app";
import { toast } from "../state/overlay";
import { isZh, loc, t } from "../i18n";
import { hrs } from "../features/billing";
import { PubShell } from "../ui/Shell";
import { val } from "../ui/form";

const Sample = () => exHref() ? <p><a className="text" href={exHref()}>{t("Read a sample lecture first →")}</a></p> : null;
/* The code from a classmate's link, and what it gives a new account. */
const FromLink = () => auth.link ? <p className="sub">{loc("Code " + auth.link + " from a classmate's link is filled in. A new account made with it gets " + hrs(CONFIG.PRICING.promoBonusHours * 3600) + " of free recording.", "已填入同學連結裡的推廣碼 " + auth.link + "。用它開的新帳戶多送 " + hrs(CONFIG.PRICING.promoBonusHours * 3600) + "免費錄音。")}</p> : null;
const Name = () => <label className="field"><span>{t("Your name (optional)")}</span><input name="name" autoComplete="given-name" placeholder={t("What should we call you?")} defaultValue={auth.name} onInput={e => { auth.name = e.currentTarget.value; }} /></label>;

export function SignIn() {
  if (CONFIG.SIGN_IN === "email") return <EmailSignIn />;
  return <PubShell minimal><div className="wrap page"><div className="narrow tight"><span className="meta" data-notr="">Halfold account</span><h1>{t("Sign in to Halfold")}</h1>
    <p className="sub">{t("Halfold is invite only for now. Enter the code you were given.")}</p><FromLink />
    <form className="form section auth" onSubmit={e => { e.preventDefault(); doSignIn(e.currentTarget); }}>
      <label className="field"><span>{t("Invite code")}</span><input name="code" autoComplete="one-time-code" placeholder={t("For example a3f9c2")} defaultValue={auth.code} required /></label>
      <Name />
      {auth.err ? <p className="err" role="alert">{t(auth.err)}</p> : null}
      <button className="btn wide" disabled={auth.busy}>{t(auth.busy ? "Signing in" : "Sign in")}</button>
    </form>
    <p className="sub">{t("No code? Ask a classmate who uses Halfold.")}</p><Sample />
  </div></div></PubShell>;
}

function EmailSignIn() {
  const second = auth.step === "code";
  return <PubShell minimal><div className="wrap page"><div className="narrow tight"><span className="meta" data-notr="">Halfold account</span><h1>{t("Sign in to Halfold")}</h1>
    {second ? <><p className="sub">{t("We sent a 6-digit code to")}</p><p style={{ marginTop: 2 }}><b data-notr="">{auth.email}</b>{"　"}<button type="button" className="ts" data-act="chgmail" onClick={otherEmail} disabled={auth.busy}>{t("Change the address")}</button></p></>
      : <p className="sub">{t("Enter your email and we send you a 6-digit code. There is no password to remember.")}</p>}<FromLink />
    <form className="form section auth" onSubmit={e => { e.preventDefault(); if (second) doCodeSignIn(e.currentTarget); else doSendCode(e.currentTarget); }}>
      {second ? <label className="field"><span>{t("Code from the email")}</span><input name="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="123456" defaultValue={auth.otp} onInput={e => { auth.otp = e.currentTarget.value; }} required /></label>
        : <label className="field"><span>{t("Email")}</span><input name="email" type="email" inputMode="email" autoComplete="email" placeholder={t("you@university.edu")} defaultValue={auth.email} onInput={e => { auth.email = e.currentTarget.value; }} required /></label>}
      {second && (auth.invite || auth.link) ? <label className={"field" + (auth.invite ? " need" : "")}><span>{t("Invite code")}</span><input name="code" autoComplete="off" placeholder={t("For example a3f9c2")} defaultValue={auth.code} onInput={e => { auth.code = e.currentTarget.value; }} required={auth.invite} /></label> : null}
      {auth.need ? <p className="sub need-note" role="alert">{t(auth.need)}{isZh() ? "" : " "}{t("Your code from the email is still good.")}</p> : null}
      {second ? <Name /> : null}
      {auth.err ? <p className="err" role="alert">{t(auth.err)}</p> : null}
      <button className="btn wide" disabled={auth.busy}>{t(second ? (auth.busy ? "Signing in" : "Sign in") : (auth.busy ? "Sending" : "Send me the code"))}</button>
    </form>
    {second ? <p className="sub">{t("Nothing after a minute? Look in spam, or")} <button type="button" className="ts" data-act="resend" onClick={resendCode} disabled={auth.busy}>{t("send a new code")}</button></p> : <Sample />}
  </div></div></PubShell>;
}

function signedIn(token: string, user: { name: string }) {
  S.token = token; S.user = user; session.save();
  Object.assign(auth, { busy: false, err: "", code: "", name: "", email: "", otp: "", step: "email", invite: false, need: "", link: "" });
  const n = S.next || "#/home"; S.next = null; location.hash = n;
}

async function doSignIn(f: HTMLFormElement) {
  const code = val(f, "code"), name = val(f, "name"); Object.assign(auth, { busy: true, err: "", code, name }); bump();
  try { const r = await api.signIn(code, name); signedIn(r.token, r.user); }
  catch (e) { auth.busy = false; auth.err = (e as Error).message; bump(); }
}

async function doSendCode(f: HTMLFormElement) {
  const email = val(f, "email").trim(); Object.assign(auth, { busy: true, err: "", email }); bump();
  try { await api.sendCode(email); Object.assign(auth, { busy: false, step: "code", invite: false, need: "", otp: "", code: auth.link }); bump(); document.querySelector<HTMLInputElement>("input[name=otp]")?.focus(); }
  catch (e) { auth.busy = false; auth.err = (e as Error).message; bump(); }
}

/* A 403 without an invite code is the server asking for one (an address new to Halfold): the field appears with a note,
   not an error. A 403 with one (not valid, used with another address) is an error, and the field stays. */
async function doCodeSignIn(f: HTMLFormElement) {
  const otp = val(f, "otp"), code = f.querySelector("input[name=code]") ? val(f, "code").trim() : "", name = val(f, "name");
  Object.assign(auth, { busy: true, err: "", need: "", otp, code, name }); bump();
  try { const r = await api.signInWithCode(auth.email, otp, name, code); signedIn(r.token, r.user); }
  catch (e) { const msg = (e as Error).message; auth.busy = false;
    if ((e as HttpError).status === 403) { auth.invite = true; if (code) auth.err = msg; else auth.need = msg; } else auth.err = msg;
    bump(); document.querySelector<HTMLInputElement>(auth.invite ? "input[name=code]" : "input[name=otp]")?.focus(); }
}

function otherEmail() { Object.assign(auth, { step: "email", err: "", invite: false, need: "", otp: "", code: auth.link, name: "" }); bump(); }
async function resendCode() {
  Object.assign(auth, { busy: true, err: "" }); bump();
  try { await api.sendCode(auth.email); Object.assign(auth, { busy: false, otp: "" }); bump(); toast("A new code is on its way."); }
  catch (e) { auth.busy = false; auth.err = (e as Error).message; bump(); }
}
