/* Promo codes: a student's referral code and a campaign code add recording time to a new account, once; the owner of a
   referral code gets an hour when the new student's first lecture has its notes (referral.bonusHours); GET /home shows
   the code and how many used it. Signing up with a promo code is in login.test.ts. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ErrorReplySchema, HomeSchema } from "../src/shapes";
import { normPromo, referralCode } from "../src/promo";
import { fileForm, readyLecture, setup, type TestServer } from "./helpers";

const isError = (r: { body: unknown }) => ErrorReplySchema.parse(r.body);
const billing = async (s: TestServer, token: string) => HomeSchema.parse((await s.call("GET", "/home", { token })).body).billing!;
const uid = (s: TestServer, code: string) => s.store.userByCode(code)!.id;
const use = (s: TestServer, token: string, code: unknown) => s.call("POST", "/billing/promo", { token, json: { code } });
/* A student who signed up (bound an email) the given number of days ago, as a new account would be. */
function student(s: TestServer, code: string, email: string, daysAgo = 0) {
  const u = s.store.addInviteCode(code, code);
  s.store.bindEmail(u.id, email);
  s.store.db.prepare("UPDATE users SET signed_up_at = ? WHERE id = ?").run(new Date(Date.now() - daysAgo * 86400_000).toISOString(), u.id);
  return u.id;
}
const campaign = (s: TestServer, code: string, o: { hours?: number; until?: string | null; max?: number | null } = {}) =>
  s.store.db.prepare("INSERT INTO promo_codes (code, seconds, until, max_uses, uses, created_at) VALUES (?, ?, ?, ?, 0, ?)")
    .run(code, (o.hours ?? 3) * 3600, o.until ?? null, o.max ?? null, new Date().toISOString());

test("promo: a student's code adds 3 hours to a new account once; the code is found with spaces and in lower case", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const jasp = student(s, "OLD-J", "j@example.edu", 100);
  s.store.setBillingState(jasp, { referral_code: "JASP27" });
  const ann = student(s, "CODE-AA", "ann@example.edu");
  const token = await s.signIn("CODE-AA");
  assert.equal(normPromo(" jasp27 "), "JASP27");
  const r = await use(s, token, " jasp27 ");
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.billing.promo.applied, "JASP27");
  assert.equal(r.body.billing.free.bonusSeconds, 10800);
  assert.equal(s.store.bonusTotal(ann), 10800);
  assert.equal(s.store.billingState(ann).referred_by, jasp);
  assert.equal((await use(s, token, "JASP27")).status, 409);
  assert.equal(s.store.bonusTotal(ann), 10800);
});

test("promo: unknown 404, used already 409, account older than 14 days or from before sign-ups 409, own code 400", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const jasp = student(s, "OLD-J", "j@example.edu", 100);
  s.store.setBillingState(jasp, { referral_code: "JASP27" });
  const fresh = await (async () => { student(s, "CODE-AA", "a@example.edu"); return s.signIn("CODE-AA"); })();
  assert.equal(isError(await use(s, fresh, "NOPE99")).message.length > 0, true);
  assert.equal((await use(s, fresh, "NOPE99")).status, 404);
  assert.equal((await use(s, fresh, "")).status, 404);
  assert.equal((await use(s, fresh, 5)).status, 404);

  student(s, "CODE-OLD", "o@example.edu", 15);
  assert.equal((await use(s, await s.signIn("CODE-OLD"), "JASP27")).status, 409);
  student(s, "CODE-EDGE", "e@example.edu", 13);
  assert.equal((await use(s, await s.signIn("CODE-EDGE"), "JASP27")).status, 200);
  /* CODE-B has no email: an account from before sign-ups. */
  assert.equal(s.store.user(uid(s, "CODE-B"))!.signed_up_at, null);
  assert.equal((await use(s, await s.signIn("CODE-B"), "JASP27")).status, 409);

  const mine = referralCode(s.store, uid(s, "CODE-AA"));
  assert.equal((await use(s, fresh, mine)).status, 400);
  assert.equal(s.store.billingState(uid(s, "CODE-AA")).promo_used, null);
  assert.equal((await use(s, fresh, "JASP27")).status, 200);
  assert.equal((await use(s, fresh, "JASP27")).status, 409);
});

test("promo: campaign codes count their uses, stop at max and after until", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  campaign(s, "WELCOME", { hours: 2, max: 2 });
  campaign(s, "OLDONE", { until: "2020-01-01" });
  campaign(s, "FUTURE", { until: new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10) });
  const tokens: string[] = [];
  for (const n of [1, 2, 3, 4]) { student(s, `NEW-${n}`, `n${n}@example.edu`); tokens.push(await s.signIn(`NEW-${n}`)); }
  const first = await use(s, tokens[0], "welcome");
  assert.equal(first.status, 200, first.text);
  assert.equal(s.store.bonusTotal(uid(s, "NEW-1")), 7200);
  assert.equal(s.store.billingState(uid(s, "NEW-1")).referred_by, null);
  assert.equal((await use(s, tokens[1], "WELCOME")).status, 200);
  assert.equal((await use(s, tokens[2], "WELCOME")).status, 404);
  assert.equal(s.store.db.prepare("SELECT uses FROM promo_codes WHERE code = 'WELCOME'").get()!.uses, 2);
  assert.equal((await use(s, tokens[2], "OLDONE")).status, 404);
  assert.equal((await use(s, tokens[2], "FUTURE")).status, 200);
});

test("referral: the owner gets 1 hour when the new student's first lecture has its notes, once, and not for a slides-only pack", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const lines: string[] = [];
  t.mock.method(console, "log", (...a: unknown[]) => { lines.push(a.join(" ")); });
  const said = () => lines.filter(l => l.startsWith("[billing]"));
  const jasp = student(s, "OLD-J", "j@example.edu", 100);
  const code = referralCode(s.store, jasp);
  const newId = student(s, "NEW-1", "n1@example.edu"); const token = await s.signIn("NEW-1");
  assert.equal((await use(s, token, code)).status, 200);
  assert.equal(s.store.bonusTotal(jasp), 0);
  assert.deepEqual(said(), [`[billing] promo code ${code} used by student ${newId} (referral of ${jasp}): 3 hours added`]);
  lines.length = 0;

  /* A slides-only pack records nothing. */
  const courseId = (await s.call("POST", "/courses", { token, json: { code: "ECON 1001", name: "" } })).body.id;
  const pack = (await s.call("POST", "/lectures", { token, json: { courseId, title: "Pack", language: "en", source: "slides" } })).body.id as string;
  await s.call("POST", `/lectures/${pack}/slides`, { token, body: fileForm("%PDF-1.4 fake", "slides.pdf") });
  await s.call("POST", `/lectures/${pack}/finish`, { token, json: {} }); await s.pipeline.idle();
  assert.equal(s.store.lecture(pack)!.status, "ready");
  assert.equal(s.store.bonusTotal(jasp), 0);
  assert.equal(s.store.billingState(uid(s, "NEW-1")).referral_rewarded, 0);

  assert.deepEqual(said(), []);
  const first = await readyLecture(s, token, { courseId });
  assert.equal(s.store.bonusTotal(jasp), 3600);
  assert.equal(s.store.billingState(uid(s, "NEW-1")).referral_rewarded, 1);
  assert.deepEqual(said(), [`[billing] referral: student ${jasp} got 1 hour for the first lecture with notes (${first}) of student ${newId}`]);
  await readyLecture(s, token, { courseId });
  assert.equal(s.store.bonusTotal(jasp), 3600);
  assert.equal(said().length, 1, "once");
  assert.equal((await billing(s, await s.signIn("OLD-J"))).free.bonusSeconds, 3600);
});

test("GET /home billing.referral: the code, signups and paid, earned 0, sharePct 0, bonusSecondsPerSignup 3600", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const jasp = student(s, "OLD-J", "j@example.edu", 100), token = await s.signIn("OLD-J");
  const first = (await billing(s, token)).referral!;
  assert.match(first.code, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.deepEqual({ ...first, code: "" }, { code: "", signups: 0, paid: 0, earned: 0, sharePct: 0, bonusSecondsPerSignup: 3600 });
  /* The code stays the same, and is not one anybody else has. */
  assert.equal((await billing(s, token)).referral!.code, first.code);
  assert.equal(s.store.billingState(jasp).referral_code, first.code);

  const ids = [1, 2, 3].map(n => student(s, `NEW-${n}`, `n${n}@example.edu`));
  for (const n of [1, 2, 3]) assert.equal((await use(s, await s.signIn(`NEW-${n}`), first.code.toLowerCase())).status, 200);
  const pay = (userId: string, id: string, kind: string, status: "complete" | "expired") => {
    s.store.addCheckout({ id, user_id: userId, card: "", kind }); s.store.closeCheckout(id, status);
  };
  pay(ids[0], "cs_1", "topup", "complete"); pay(ids[0], "cs_2", "term", "complete");
  pay(ids[1], "cs_3", "topup", "expired");
  const r = (await billing(s, token)).referral!;
  assert.deepEqual([r.signups, r.paid], [3, 1]);
});
