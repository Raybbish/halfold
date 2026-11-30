/* Billing by hand (docs/superpowers/specs/2026-11-29-billing-design.md).
     npm run plan -- list                          every student: email, invite code, plan, pass until when, balance
     npm run plan -- show <email|invite code>      one student: also this week's recording and free time left, this
                                                   month's paid recording and its cost, promo time left, and how long
                                                   since the pass was bought and how much was recorded on it (to judge
                                                   a refund: within 7 days and under 3 hours)
     npm run plan -- give <email|invite code> --hours N
                                                   N hours of promo time (used after the week's free time, never
                                                   expires): for testers, or to make up for a lecture that went wrong
     npm run plan -- give <email|invite code> --term-until YYYY-MM-DD
                                                   the semester pass until the end of that day (an earlier day ends it):
                                                   for a payment taken another way (FPS, PayMe). Does not touch Stripe;
                                                   a later refund of a Stripe pass of theirs leaves this one. */
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "../src/config";
import { Store } from "../src/db";
import { Billing, termLastDay } from "../src/billing";
import { localDate } from "../src/time";

const config = loadConfig(), tz = config.timezone;
fs.mkdirSync(config.dataDir, { recursive: true });
const store = new Store(path.join(config.dataDir, "sidenote.db"));
const billing = new Billing({ config, store, payments: null });
const [cmd, who, ...rest] = process.argv.slice(2);
const find = (w: string) => store.userByEmail(w.trim().toLowerCase()) ?? store.userByCode(w);
type User = NonNullable<ReturnType<typeof find>>;
const hours = (s: number) => `${(s / 3600).toFixed(1)} h`;
const hk = (cents: number) => `HK$${(cents / 100).toFixed(2)}`;
const line = (u: User) => {
  const plan = billing.planOf(u.id), until = store.billingState(u.id).term_until;
  const pass = until ? (plan === "term" ? "pass until " : "pass ended ") + termLastDay(until, tz) : "";
  return `${(u.email || "(no email yet)").padEnd(32)} ${u.invite_code.padEnd(12)} ${plan.padEnd(5)} ${pass.padEnd(26)} balance ${hk(store.balanceCents(u.id))}`;
};
const flag = (name: string) => { const i = rest.indexOf(name); return i < 0 ? undefined : rest[i + 1] ?? ""; };
const USAGE = "npm run plan -- list | show <email|invite code> | give <email|invite code> --hours N | give <email|invite code> --term-until YYYY-MM-DD";

if (cmd === "list") for (const u of store.listUsers()) console.log(line(u));
else if ((cmd === "show" || cmd === "give") && who) {
  const u = find(who);
  if (!u) { console.log(`No student with the email or invite code "${who}".`); process.exitCode = 1; }
  else if (cmd === "show") {
    const v = billing.view(u.id), state = store.billingState(u.id);
    console.log(line(u));
    console.log(`this week: ${hours(v.paid.usedSeconds)} recorded, ${hours(v.free.leftSeconds)} of free time left (resets ${v.free.resetsOn})`);
    console.log(`this month: ${hours(v.payg.monthSeconds)} paid from the balance, HK$${v.payg.monthAmount} of HK$${v.payg.monthlyCap}; pay as you go ${state.payg_on ? "on" : "off"}`);
    console.log(`promo time left: ${hours(v.free.bonusSeconds)}${state.promo_used ? ` (code ${state.promo_used})` : ""}`);
    if (state.term_until) {
      const bought = state.term_checkout ? store.checkout(state.term_checkout)?.done_at ?? null : null;
      const onPass = store.usageSince(u.id, bought ?? "").filter(x => x.covered === "term").reduce((n, x) => n + x.seconds, 0);
      console.log(`semester pass: until ${termLastDay(state.term_until, tz)}; ${bought ? `bought ${localDate(new Date(bought), tz)}, ${Math.floor((Date.now() - Date.parse(bought)) / 86400_000)} days ago` : "given by hand"}; ${hours(onPass)} recorded on it`);
    }
  } else {
    const h = flag("--hours"), day = flag("--term-until");
    if (h !== undefined && day === undefined && Number(h) > 0 && Number.isFinite(Number(h))) {
      store.addBonus(u.id, Math.round(Number(h) * 3600), "adjust:" + new Date().toISOString());
      console.log(`${line(u)}\npromo time left: ${hours(billing.view(u.id).free.bonusSeconds)}`);
    } else if (day !== undefined && h === undefined && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day))) {
      billing.giveTerm(u.id, day);
      console.log(line(u));
    } else { console.log(USAGE); process.exitCode = 1; }
  }
} else { console.log(USAGE); process.exitCode = 1; }
store.close();
