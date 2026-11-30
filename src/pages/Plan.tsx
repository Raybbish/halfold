/* ---------- the plan page (#/plan), and the plan everywhere else ----------
   The designer's billing pages of 2026-11-26 (planPage(), quotaModal() and the rest of its 74-billing.js), on our server
   (API-CHANGES.md 19), drawn as the designer's 2026-11-23 file has them in this look (cards, the sidebar's page head, the
   old windows; styles.css "billing pages"). Every number is the server's, from GET /home billing (S.billing); with none,
   the page says plans are not switched on and no plan line shows elsewhere.
   Where it differs from the designer, as decided for Halfold: everyone pays first. Pay as you go draws on money added
   beforehand (POST /billing/topup); there is no card on file and nothing is charged at the end of a month, so the
   designer's "Bank card" way, "charged to the card ending ····" and "Check the card" are gone. A classmate's code gives
   recording time only: no share of what they pay (referral.sharePct and earned are always 0, so neither is shown).
   Also here: the line on Home and New lecture (UsageLine), the short version in Settings (PlanSummary), the line on the
   recording page (UsageLive), the price cards (PricingCards, also on the public #/pricing), and the windows for a
   lecture refused for lack of recording time (quotaModal, by the reason of the 402 or 429). */
import type { ReactNode } from "react";
import type { HttpError } from "../api/http";
import { api, type PayReply } from "../api/api";
import { CONFIG } from "../config";
import { store } from "../lib/store";
import { bump } from "../lib/bus";
import { R, S, dayMon, nf } from "../state/app";
import { act, closeModal, toast } from "../state/overlay";
import { loc, t } from "../i18n";
import { live } from "../features/recording/recorder";
import { courseFree, forgetPromo, hrs, money, reloadBilling, share100 } from "../features/billing";
import type { DemoState } from "../api/mockBilling";
import { Shell, Problem } from "../ui/Shell";
import { openModal } from "../ui/Overlay";
import { limitModal } from "../ui/limit";
import { Hal, type Mood } from "../ui/icons";
import { css } from "../ui/css";
import { val } from "../ui/form";

const Bar = ({ v, thin }: { v: number; thin?: boolean }) => <div className={"ubar" + (thin ? " thin" : "")}><b style={{ width: v + "%" }}></b></div>;
const day = (d: string | null | undefined) => d ? dayMon(d) : "";

/* ---------- one line saying where the student stands: Home, New lecture, Settings. It opens the plan page. ---------- */
export function usageText(): string { const b = S.billing; if (!b) return "";
  const P = b.payg, F = b.free;
  return b.plan === "term" ? loc("Semester pass: every class is covered until " + day(b.term.endsOn) + ".", "學期通：" + day(b.term.endsOn) + "前所有課堂都包括在內。")
    : b.plan === "payg" ? loc("This month: " + hrs(P.monthSeconds) + " recorded, " + money(P.monthAmount) + ". Never more than " + money(P.monthlyCap) + ". Balance: " + money(P.balance) + ".",
      "本月已錄 " + hrs(P.monthSeconds) + "，" + money(P.monthAmount) + "。一個月最多 " + money(P.monthlyCap) + "。餘額 " + money(P.balance) + "。")
    : F.leftSeconds > 0 ? loc("Free recording left this week: " + hrs(F.leftSeconds) + ".", "本週免費錄音還剩 " + hrs(F.leftSeconds) + "。")
    : loc("This week's free recording is used up. It is back on " + day(F.resetsOn) + ".", "本週的免費錄音已用完，" + day(F.resetsOn) + "補滿。");
}
export const UsageLine = () => S.billing ? <a className="usage small num" data-act="usage" href="#/plan">{usageText()}</a> : null;

/* While recording on the free plan, in a course that is not free: the free time left, and what happens past it. */
export function UsageLive() { const b = S.billing; if (!b || b.plan !== "free" || courseFree(live.courseId)) return null;
  const left = Math.max(0, b.free.leftSeconds - live.sec);
  return <p className="small muted" style={css("margin-top:10px")}>{loc("Free time left this week: " + hrs(left) + ". A class that runs longer is still finished in full; the extra minutes come out of next week.", "本週免費時間還剩 " + hrs(left) + "。課堂超出也會完整錄完，多出的分鐘從下週扣。")}</p>; }

/* Settings: the line, a bar, and the way to the plan page (planSummary()). */
export function PlanSummary() { const b = S.billing; if (!b) return null; const F = b.free, P = b.payg, W = b.paid;
  const v = b.plan === "payg" ? share100(P.monthAmount, P.monthlyCap) : b.plan === "term" ? share100(W.usedSeconds, W.weeklySeconds) : share100(F.weeklySeconds - F.leftSeconds, F.weeklySeconds);
  return <><p><UsageLine /></p><div style={css("margin:12px 0 16px")}><Bar v={v} /></div><a className="btn plain sm" data-act="open-plan" href="#/plan">{t("See the plans →")}</a></>; }

/* ---------- the windows ---------- */
/* A window's heading with Hal beside it, as in the old limit window (ui/limit.tsx). */
const Head = ({ mood, children }: { mood: Mood; children: ReactNode }) => <div style={css("display:flex;gap:12px;align-items:center;margin-bottom:10px")}><Hal size={40} mood={mood} /><h3 style={css("margin:0")}>{children}</h3></div>;
/* The buttons at the foot of a window, on the right; between: a line on the left of them. */
const Btns = ({ between, children }: { between?: boolean; children: ReactNode }) => <div className={"btns" + (between ? " between" : "")}>{children}</div>;

/* ---------- paying ---------- */
/* After a payment was started: true when it is handled here, by going to Stripe's page or (no payments set up on the
   server: url null) by a window that says so, where nothing changed and nothing was charged. false: the sample build
   changed what the plan screens show (demo). */
function paid(r: PayReply | null): boolean {
  if (r && r.url) { closeModal(); location.href = r.url; return true; }
  if (r && r.demo) return false;
  openModal(() => <><h3>{t("Paying is not switched on yet")}</h3><p className="muted">{t("You cannot change your plan from here yet. Nothing was charged.")}</p>
    <Btns><button className="btn primary" onClick={closeModal}>{t("OK")}</button></Btns></>);
  return true; }
/* The plan changed: the numbers again from the server, and a notice. */
async function after(msg: string) { closeModal(); await reloadBilling(); toast(msg); bump(); }
const DEMO = "Sample data: nothing was charged.";

function doTopUp(a: number) { act(async () => { if (!paid(await api.topUp(a))) await after(DEMO); }); }
function buyTerm() { act(async () => { if (!paid(await api.startCheckout("term"))) await after(DEMO); }); }
function turnOn() { act(async () => { await api.startPayg(); await after("Pay as you go is on."); }); }
function turnOff() { act(async () => { await api.stopPayg(); await after("Pay as you go is off."); }); }

const Amounts = () => { const P = S.billing!.payg;
  return <div className="opts three">{P.topUpOptions.map(a => <button key={a} className="optrow" data-act="topup" onClick={() => doTopUp(a)}><b className="num">{money(a)}</b></button>)}</div>; };

/* Add money (Add money on the plan page; the balance ran out, 402 balance_empty). */
export function topUpModal(empty?: boolean) { openModal(() => <><h3>{t("Add money")}</h3>
  {empty ? <p style={css("margin-bottom:8px")}><span className="tag amber">{t("The money you added is used up")}</span></p> : null}
  <p className="muted" style={css("margin-bottom:14px")}>{t("Recording beyond your free time draws on this money, and a month never draws more than the monthly ceiling. You pay on the next page: bank card, Alipay or WeChat Pay.")}</p>
  <Amounts />
  <p className="small muted" style={css("margin-top:12px")}>{t("Money you added and did not use is returned if you ask.")}</p>
  <Btns><button className="btn plain" onClick={closeModal}>{t("Cancel")}</button></Btns></>); }

/* Turning pay as you go on: money is added first. Money left from before (it was turned off) can be used straight away. */
export function paygModal() { const P = S.billing!.payg, left = P.balance > 0;
  openModal(() => <><h3>{t("Pay for what you record")}</h3>
    <p className="muted" style={css("margin-bottom:8px")}>{loc("Your free time each week is used first. After that each hour you record is " + money(P.ratePerHour) + ", and a month never costs more than " + money(P.monthlyCap) + ".", "每週的免費時間先用。之後每錄一小時 " + money(P.ratePerHour) + "，一個月最多 " + money(P.monthlyCap) + "。")}</p>
    <p className="muted" style={css("margin-bottom:14px")}>{t("You add money first and recording draws on it. Nothing is charged later, and nothing renews.")}</p>
    {left ? <><p className="num">{loc("You have " + money(P.balance) + " left from before.", "你之前增值的錢還剩 " + money(P.balance) + "。", "你之前充值的钱还剩 " + money(P.balance) + "。")}</p>
      <Btns><button className="btn plain" onClick={closeModal}>{t("Cancel")}</button><button className="btn" data-act="addmoney" onClick={() => topUpModal()}>{t("Add money")}</button><button className="btn primary" data-act="payg-on" onClick={turnOn}>{t("Turn it on")}</button></Btns></>
      : <><p className="small" style={css("margin-bottom:10px")}>{t("How much to add:")}</p><Amounts />
        <Btns between><span className="small muted">{t("You can turn this off at any time.")}</span><button className="btn plain" onClick={closeModal}>{t("Cancel")}</button></Btns></>}</>); }

function stopPaygModal() { openModal(() => <><h3>{t("Turn pay as you go off?")}</h3><p className="muted">{t("Your balance stays for when you turn it on again. Until then you have the free time each week.")}</p>
  <Btns><button className="btn plain" onClick={closeModal}>{t("Keep it on")}</button><button className="btn dark" data-act="stop-payg" onClick={turnOff}>{t("Turn it off")}</button></Btns></>); }

/* ---------- a lecture that records, refused for lack of recording time ----------
   By the reason the server gives (API-CHANGES.md 19): 402 balance_empty: add money; 429 weekly_cap: the weekly ceiling;
   402 free_quota (and the check made before asking, quotaBlocked()): the free time is used up, with the ways on. A server
   that sends no billing gets the plain window of ui/limit.tsx with its own sentence. Its "Not now" is 先不用, the billing
   pages' word, written out here so the old table's 暫時不要 stays in the other windows (the recording tip, ui/limit.tsx). */
export function quotaModal(e?: unknown) { const b = S.billing, why = (e as HttpError | undefined)?.reason || "";
  if (!b) return limitModal((e as Error | undefined)?.message || "", { slides: true });   // a recording was refused, so a study pack from the slides (no recording time) is offered
  if (why === "balance_empty") return topUpModal(true);
  if (why === "weekly_cap" || (!why && e && b.plan !== "free")) return openModal(() => <><Head mood="sad">{t("You have reached this week's recording limit")}</Head>
    <p className="muted">{b.plan === "free" ? loc("Halfold records up to " + hrs(b.paid.weeklySeconds) + " a week, courses you record for your class included. Recording is back on Monday. Slide packs and everything already recorded are not affected.", "Halfold 每週最多錄 " + hrs(b.paid.weeklySeconds) + "，替全班錄的課程也計算在內。下週一可以再錄。簡報學習包和已錄好的內容不受影響。")
      : loc("Paid plans cover up to " + hrs(b.paid.weeklySeconds) + " a week, which is a full timetable. Recording is back on Monday. Slide packs and everything already recorded are not affected.", "付費方案每週最多錄 " + hrs(b.paid.weeklySeconds) + "，足夠錄完整個課表。下週一可以再錄。簡報學習包和已錄好的內容不受影響。")}</p>
    <Btns><button className="btn primary" onClick={closeModal}>{t("OK")}</button></Btns></>);
  const P = b.payg, T = b.term;
  openModal(() => <><Head mood="wow">{t("This week's free recording is used up")}</Head>
    <p className="muted" style={css("margin-bottom:14px")}>{loc("It is back on " + day(b.free.resetsOn) + ". Slide packs, your notes and everything classmates share stay free.", day(b.free.resetsOn) + "補滿。簡報學習包、你的筆記和同學分享的內容照樣免費。")}</p>
    <div className="opts">
      <button className="optrow" data-act="q-payg" onClick={paygModal}><b>{t("Keep recording and pay for what you use")}</b><span className="small muted">{loc("Add money first. At most " + money(P.monthlyCap) + " is used in a month, and a month with no recording costs nothing.", "先增值。一個月最多用 " + money(P.monthlyCap) + "，沒有錄音的月份不用付錢。", "先充值。一个月最多用 " + money(P.monthlyCap) + "，没有录音的月份不用付钱。")}</span></button>
      {T.endsOn ? <button className="optrow" data-act="q-term" onClick={buyTerm}><b>{loc("Semester pass, " + money(T.price), "學期通 " + money(T.price))}</b><span className="small muted">{loc("Every class until " + day(T.endsOn) + ". One payment, and nothing renews.", day(T.endsOn) + "前所有課堂都能錄。一次付清，不會自動續期。")}</span></button> : null}
      <a className="optrow" data-act="q-slides" href="#/new" onClick={() => { closeModal(); nf.mode = "slides"; nf.err = ""; if (R.a === "new") bump(); }}><b>{t("Make a study pack from the slides instead")}</b><span className="small muted">{t("Free, and it needs no recording.")}</span></a>
    </div>
    <Btns between><a className="small" href="#/plan" onClick={closeModal}>{t("Recording for your class? That course can be free")}</a><button className="btn plain" data-act="q-later" onClick={closeModal}>{loc("Not now", "先不用")}</button></Btns></>);
}

/* ---------- the ways to pay, as cards: "pub" on the public pricing page (prices from CONFIG.PRICING), "app" here ---------- */
export function PricingCards({ where }: { where: "pub" | "app" }) {
  const b = where === "app" ? S.billing : null, P = CONFIG.PRICING, m = (n: number) => (b ? b.currency : P.currency) + n;
  const cap = b ? b.payg.monthlyCap : P.monthlyCap, rate = b ? b.payg.ratePerHour : P.ratePerHour, term = b ? b.term.price : P.termPrice, wk = b ? b.paid.weeklySeconds : P.paidWeeklyHours * 3600, on = b ? b.plan : "";
  const yours = <span className="tag grey">{t("Your plan")}</span>, later = <span className="small muted">{t("Turn it on in your account when you need it.")}</span>;
  const ends = b && b.term.endsOn;
  return <div className={"pricegrid" + (b ? " two" : "")}>
    {b ? null : <div className="pricecard"><b>{t("Free")}</b><div className="price num">{m(0)}</div><ul>
      <li>{t("Study packs from your slide decks: explanations, key points, flashcards and a quiz.")}</li>
      <li>{t("Every set of notes your classmates share.")}</li>
      <li>{loc(hrs(P.freeWeeklyHours * 3600) + " of recording every week.", "每週可錄 " + hrs(P.freeWeeklyHours * 3600) + "。")}</li>
      <li>{t("Record a course for your class and that course is free.")}</li></ul>
      <a className="btn primary sm" href="#/new">{t("Start free")}</a></div>}
    <div className={"pricecard hot" + (on === "payg" ? " cur" : "")}><b>{t("Pay for what you record")}</b><div className="price num">{loc("At most " + m(cap) + " a month", "每月最多 " + m(cap))}</div><ul>
      <li>{loc("Use the free time first. After that " + m(rate) + " an hour, and it stops counting at " + m(cap) + ".", "先用免費時長，之後每小時 " + m(rate) + "，到 " + m(cap) + " 就封頂。")}</li>
      <li>{t("A month with no classes costs nothing.")}</li>
      <li>{t("Add money first, and recording draws on it. Nothing is charged later, and nothing renews.")}</li>
      <li>{loc("Up to " + hrs(wk) + " a week: a full timetable.", "每週最多 " + hrs(wk) + "，夠錄完整個課表。")}</li></ul>
      {b ? (on === "payg" ? yours : on === "term" ? null : <button className="btn primary sm" data-act="go-payg" onClick={paygModal}>{t("Turn it on")}</button>) : later}</div>
    <div className={"pricecard" + (on === "term" ? " cur" : "")}><b>{t("Semester pass")}</b><div className="price num">{loc(m(term) + " a semester", "一學期 " + m(term))}</div><ul>
      <li>{ends ? loc("Every class until " + day(ends) + ".", day(ends) + "前的每一堂課。") : t("Every class, for the whole semester.")}</li>
      <li>{t("One payment. It ends by itself when the semester ends.")}</li>
      <li>{t("Bank card, Alipay or WeChat Pay.")}</li></ul>
      {b ? (on === "term" ? yours : ends ? <button className="btn primary sm" data-act="go-term" onClick={buyTerm}>{t("Get the semester pass")}</button> : <span className="small muted">{t("Not on sale just now.")}</span>) : later}</div></div>;
}

/* ---------- the page ---------- */
function usePromo(f: HTMLFormElement) { const code = val(f, "code").replace(/\s+/g, "").toUpperCase(); if (!code) return;
  act(async () => { const r = await api.applyPromo(code); S.billing = r.billing; forgetPromo(); toast("Promo code added."); bump(); }); }
function copyRef() { const i = document.getElementById("refUrl") as HTMLInputElement | null; if (!i) return; i.select(); const fb = () => { try { document.execCommand("copy"); } catch (_) {} };
  try { navigator.clipboard.writeText(i.value).catch(fb); } catch (e) { fb(); } toast("Link copied"); }
function demo(x: DemoState) { act(async () => { const r = await api.demoPlan(x); S.billing = r.billing; bump(); }); }

/* A small grey line under the big figure of the card at the top. */
const Note = ({ children, gap = 6 }: { children: ReactNode; gap?: number }) => <p className="small muted num" style={{ marginTop: gap }}>{children}</p>;
/* Where the student stands now, in the card at the top. */
function Now() { const b = S.billing!, P = b.payg, T = b.term, F = b.free, W = b.paid, u = S.usage;
  const kept = u && u.audioDays ? <Note>{t("Recordings are kept for " + u.audioDays + (u.audioDays === 1 ? " day" : " days") + " on your plan.")}</Note> : null;
  const off = <button className="btn plain sm" data-act="payg-off" onClick={stopPaygModal}>{t("Turn pay as you go off")}</button>;
  if (b.plan === "term") return <><span className="lab">{t("Semester pass")}</span><div className="big num">{loc("Until " + day(T.endsOn), "有效至 " + day(T.endsOn))}</div><p className="muted">{t("Every class is covered. Nothing renews when it ends.")}</p>
    <Bar v={share100(W.usedSeconds, W.weeklySeconds)} /><Note>{loc(hrs(W.usedSeconds) + " of " + hrs(W.weeklySeconds) + " used this week", "本週已錄 " + hrs(W.usedSeconds) + "，每週上限 " + hrs(W.weeklySeconds))}</Note>
    {P.method === "balance" ? <><Note gap={10}>{loc("Pay as you go is on as well, with " + money(P.balance) + " in your balance. It takes over when the pass ends.", "「用多少付多少」也開著，餘額 " + money(P.balance) + "。學期通結束後接著用。")}</Note>
      <div className="brow">{off}</div></> : null}</>;
  if (b.plan === "payg") return <><span className="lab">{t("This month so far")}</span><div className="big num">{money(P.monthAmount)}</div>
    <p className="muted num">{loc(hrs(P.monthSeconds) + " recorded. A month never costs more than " + money(P.monthlyCap) + ".", "已錄 " + hrs(P.monthSeconds) + "。一個月最多 " + money(P.monthlyCap) + "。")}</p>
    <Bar v={share100(P.monthAmount, P.monthlyCap)} />{P.monthAmount >= P.monthlyCap ? <p style={css("margin-top:8px")}><span className="tag">{t("Nothing more to pay this month")}</span></p> : null}
    <Note gap={10}>{loc("Balance: " + money(P.balance) + ". Recording beyond your free time draws on it.", "餘額：" + money(P.balance) + "。超出免費時間的錄音從這裡扣。")}</Note>
    {P.balance <= 0 ? <p style={css("margin-top:8px")}><span className="tag amber">{t("Your balance is empty")}</span></p> : null}
    <Note>{loc("Free time is used first: " + hrs(F.leftSeconds) + " left this week.", "先用免費時間：本週還剩 " + hrs(F.leftSeconds) + "。")}</Note>{kept}
    <div className="brow"><button className="btn primary sm" data-act="addmoney" onClick={() => topUpModal()}>{t("Add money")}</button>{off}</div></>;
  return <><span className="lab">{t("Free recording left this week")}</span><div className="big num">{hrs(F.leftSeconds)}</div>
    <p className="muted num">{loc("You get " + hrs(F.weeklySeconds) + " every week. It is back to full on " + day(F.resetsOn) + ".", "每週 " + hrs(F.weeklySeconds) + "，" + day(F.resetsOn) + "補滿。")}</p>
    <Bar v={share100(F.weeklySeconds - Math.min(F.weeklySeconds, F.leftSeconds), F.weeklySeconds)} />
    {F.bonusSeconds ? <Note>{loc("Includes " + hrs(F.bonusSeconds) + " of extra time from codes. It is not reset on Monday.", "包括推廣碼送的 " + hrs(F.bonusSeconds) + "，週一不會清零。")}</Note> : null}
    {F.leftSeconds <= 0 ? <p className="small" style={css("margin-top:8px")}>{t("Slide packs and shared notes are still free. To keep recording this week, choose one of the two ways below.")}</p> : null}
    {P.balance > 0 ? <Note>{loc("Money added before: " + money(P.balance) + ". Turn pay as you go on to use it.", "之前增值的錢：" + money(P.balance) + "。開啟「用多少付多少」就能用。", "之前充值的钱：" + money(P.balance) + "。开启“用多少付多少”就能用。")}</Note> : null}{kept}</>;
}

/* The page: the sidebar's page head (Home / Plan), then cards as in the designer's 2026-11-23 planPage(). The card at the
   top is .now (where the student stands); the others say what is free, the ways on, the class-free courses and the codes. */
export function PlanPage() { const b = S.billing;
  const head = <><div className="crumb"><a href="#/home">{t("Home")}</a>{t(" / Plan")}</div><div className="page-h"><h1>{t("Plan and recording time")}</h1></div></>;
  if (!b) return <Shell active="settings">{head}<Problem title="Plans are not switched on yet" text="There is nothing to choose or pay for at the moment." /></Shell>;
  const on = b.plan, F = b.free, need = b.classReaders, cf = b.classFree, ref = b.referral, pr = b.promo;
  return <Shell active="plan">{head}
    <div className="plan-grid">
      <div className="card pcard now"><Now /></div>
      <div className="card pcard"><h2>{t("Always free")}</h2><ul className="ticks">
        <li>{t("A study pack from any slide deck: explanations, key points, flashcards and a quiz.")} <a href="#/new" onClick={() => { nf.mode = "slides"; nf.err = ""; }}>{t("Make one →")}</a></li>
        <li>{t("Every set of notes a classmate shares with you.")}</li>
        <li>{loc("Recording: " + hrs(F.weeklySeconds) + " every week.", "錄音：每週 " + hrs(F.weeklySeconds) + "。")}</li>
        <li>{t("Notes you already have stay readable, whatever plan you are on.")}</li></ul></div>
    </div>
    {on === "term" ? null : <><h2 className="plan-h">{t(on === "payg" ? "Or pay once for the whole semester" : "Two ways to record more")}</h2><PricingCards where="app" /></>}
    <div className="card pcard" style={css("margin-top:20px")}><h2>{t("Record for your class and that course is free")}</h2>
      <p className="muted" style={css("max-width:44em")}>{loc("Share your notes for a course. Once " + need + " classmates have read them while signed in to Halfold, recording that course stops using your free time for the rest of the semester.", "把一門課的筆記分享給同學。有 " + need + " 位同學登入 Halfold 看過之後，這門課在本學期餘下的時間錄音都不佔你的免費時間。")}</p>
      {cf.length ? <ul className="list cf">{cf.map(x => { const n = x.needed || need;
        return <li key={x.courseId}><b data-notr="">{x.code}</b><div className="grow">{x.free ? <span className="tag">{t("Free for the rest of the semester")}</span>
          : <><Bar v={share100(x.readers, n)} thin /><span className="small muted num">{loc(x.readers + " of " + n + " classmates have read your notes", "已有 " + x.readers + "／" + n + " 位同學看過你的筆記")}</span></>}</div></li>; })}</ul>
        : <p className="small muted" style={css("margin-top:10px")}>{t("Nothing shared yet. Open a lecture and choose Share with class to start.")}</p>}</div>
    <div className="plan-grid" style={css("margin-top:20px")}>
      <div className="card pcard"><h2>{t("Promo code")}</h2>
        {pr.applied ? <p className="muted">{loc("Code " + pr.applied + " is on this account.", "這個帳戶已使用推廣碼 " + pr.applied + "。")}</p>
          : <><form className="copy" onSubmit={e => { e.preventDefault(); usePromo(e.currentTarget); }}><input name="code" maxLength={12} autoComplete="off" aria-label={t("Promo code")} placeholder={t("For example JASP27")} defaultValue={store.get("promo") || ""} style={css("text-transform:uppercase")} /><button className="btn primary sm" data-act="promo">{t("Use code")}</button></form>
            <p className="small muted">{loc("A classmate's code adds " + hrs(pr.bonusSeconds) + " of recording to your account, once.", "用同學的推廣碼，一次過多送 " + hrs(pr.bonusSeconds) + "的錄音時間。")}</p></>}</div>
      {ref ? <div className="card pcard"><h2>{t("Your code")}</h2>
        <div className="copy"><input id="refUrl" readOnly data-notr="" aria-label={t("Your link")} defaultValue={location.href.split("#")[0] + "#/r/" + ref.code} /><button className="btn primary sm" data-act="copyref" onClick={copyRef}>{t("Copy link")}</button></div>
        <p className="small muted">{loc("Code " + ref.code + ". A classmate who signs up with it gets " + hrs(pr.bonusSeconds) + " of recording." + (ref.bonusSecondsPerSignup ? " You get " + hrs(ref.bonusSecondsPerSignup) + " for each one, once their first recorded lecture has its notes." : ""),
          "推廣碼 " + ref.code + "。同學用它註冊，可多得 " + hrs(pr.bonusSeconds) + "的錄音時間。" + (ref.bonusSecondsPerSignup ? "每有一位同學的第一堂錄音課寫好筆記，你多得 " + hrs(ref.bonusSecondsPerSignup) + "。" : ""))}</p>
        <p className="small num" style={css("margin-top:6px")}>{loc(ref.signups === 1 ? "1 classmate has signed up with it." : ref.signups + " classmates have signed up with it.", "已有 " + ref.signups + " 位同學用它註冊。")}</p></div> : null}
    </div>
    <p className="small muted" style={css("margin-top:18px")}><a href="#/terms">{t("How free time and paying work, in full →")}</a></p>
    {CONFIG.USE_MOCK ? <div className="card demo noprint"><b>{t("Sample data")}</b><span className="small muted">{t("Nothing is charged here. Switch what this page shows:")}</span><span className="brow" style={css("margin-top:0")}>
      {([["free", "Free"], ["used", "Free time used up"], ["payg", "Pay as you go"], ["term", "Semester pass"], ["class", "Class recorder"]] as [DemoState, string][]).map(([k, n]) => <button key={k} className="btn plain sm" data-act={"demo-" + k} onClick={() => demo(k)}>{t(n)}</button>)}</span></div> : null}
  </Shell>;
}
