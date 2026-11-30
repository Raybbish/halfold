/* ---------- sign in ----------
   The Studio design of 2026-11-25 (signinPage() in its 40-ui-a.js), on our server's two ways in:
   CONFIG.SIGN_IN "invite" (the default): the invite code alone, as in sidenote.html (POST /session {inviteCode, name}).
   "email" (set by the backend): the student's email, then the 6-digit code sent to it. The invite code is not asked for
   up front any more: our server answers POST /session with 403 when the address is new to Halfold, and keeps the code
   from the email valid (server/src/login.ts). Only then does the invite code field appear, marked, with the server's
   sentence under it, and the code typed stays; sending again with the invite code finishes signing in. A 403 that comes
   with an invite code (not valid, used with another address) is an error, shown in red. */
import { api } from "../api/api";
import type { HttpError } from "../api/http";
import { CONFIG } from "../config";
import { bump } from "../lib/bus";
import { S, auth, exHref, session } from "../state/app";
import { toast } from "../state/overlay";
import { isZh, t } from "../i18n";
import { PubShell } from "../ui/Shell";
import { val } from "../ui/form";

const Sample = () => exHref() ? <p><a className="text" href={exHref()}>{t("Read a sample lecture first →")}</a></p> : null;
const Name = () => <label className="field"><span>{t("Your name (optional)")}</span><input name="name" autoComplete="given-name" placeholder={t("What should we call you?")} defaultValue={auth.name} onInput={e => { auth.name = e.currentTarget.value; }} /></label>;

export function SignIn() {
  if (CONFIG.SIGN_IN === "email") return <EmailSignIn />;
  return <PubShell minimal><div className="wrap page"><div className="narrow tight"><span className="meta" data-notr="">Halfold account</span><h1>{t("Sign in to Halfold")}</h1>
    <p className="sub">{t("Halfold is invite only for now. Enter the code you were given.")}</p>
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
      : <p className="sub">{t("Enter your email and we send you a 6-digit code. There is no password to remember.")}</p>}
    <form className="form section auth" onSubmit={e => { e.preventDefault(); if (second) doCodeSignIn(e.currentTarget); else doSendCode(e.currentTarget); }}>
      {second ? <label className="field"><span>{t("Code from the email")}</span><input name="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="123456" defaultValue={auth.otp} onInput={e => { auth.otp = e.currentTarget.value; }} required /></label>
        : <label className="field"><span>{t("Email")}</span><input name="email" type="email" inputMode="email" autoComplete="email" placeholder={t("you@university.edu")} defaultValue={auth.email} onInput={e => { auth.email = e.currentTarget.value; }} required /></label>}
      {second && auth.invite ? <label className="field need"><span>{t("Invite code")}</span><input name="code" autoComplete="off" placeholder={t("For example a3f9c2")} defaultValue={auth.code} onInput={e => { auth.code = e.currentTarget.value; }} required /></label> : null}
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
  Object.assign(auth, { busy: false, err: "", code: "", name: "", email: "", otp: "", step: "email", invite: false, need: "" });
  const n = S.next || "#/home"; S.next = null; location.hash = n;
}

async function doSignIn(f: HTMLFormElement) {
  const code = val(f, "code"), name = val(f, "name"); Object.assign(auth, { busy: true, err: "", code, name }); bump();
  try { const r = await api.signIn(code, name); signedIn(r.token, r.user); }
  catch (e) { auth.busy = false; auth.err = (e as Error).message; bump(); }
}

async function doSendCode(f: HTMLFormElement) {
  const email = val(f, "email").trim(); Object.assign(auth, { busy: true, err: "", email }); bump();
  try { await api.sendCode(email); Object.assign(auth, { busy: false, step: "code", invite: false, need: "", otp: "", code: "" }); bump(); document.querySelector<HTMLInputElement>("input[name=otp]")?.focus(); }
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

function otherEmail() { Object.assign(auth, { step: "email", err: "", invite: false, need: "", otp: "", code: "", name: "" }); bump(); }
async function resendCode() {
  Object.assign(auth, { busy: true, err: "" }); bump();
  try { await api.sendCode(auth.email); Object.assign(auth, { busy: false, otp: "" }); bump(); toast("A new code is on its way."); }
  catch (e) { auth.busy = false; auth.err = (e as Error).message; bump(); }
}
