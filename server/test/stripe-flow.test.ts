/* The whole payment flow through the routes, with the real Stripe client (StripePayments, made from the settings as
   index.ts makes it) against a fake Stripe server that keeps state the way Stripe's test mode does: Checkout Sessions,
   payments, refunds and disputes, and webhook events signed with the endpoint's secret. Stripe's own Checkout page is
   not driven: the fake pays a Session the way the test card 4242 4242 4242 4242 does. Nothing reaches Stripe. */
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import { loadConfig } from "../src/config";
import { createPayments } from "../src/pay/stripe";
import { HomeSchema, PlansSchema } from "../src/shapes";
import { addDays, localDate } from "../src/time";
import { termUntil } from "../src/billing";
import { setup, type TestServer } from "./helpers";

const ORIGIN = "https://app.example.com";
type Obj = Record<string, any>;

/* a[b][c]=x -> {a: {b: {c: "x"}}} (what Stripe makes of a form body). */
function unform(body: string) {
  const out: Obj = {};
  for (const [k, v] of new URLSearchParams(body)) {
    const path = k.replace(/\]/g, "").split("[");
    let o = out;
    path.slice(0, -1).forEach(p => { o = o[p] ??= {}; });
    o[path[path.length - 1]] = v;
  }
  return out;
}

class FakeStripe {
  readonly key = "sk_test_fake"; readonly secret = "whsec_fake";
  sessions = new Map<string, Obj>(); charges = new Map<string, Obj>(); seen: { method: string; url: string; body: Obj }[] = [];
  url = ""; private server!: http.Server; private n = { cs: 0, pi: 0, evt: 0, re: 0 };

  async start() {
    this.server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", d => raw += d);
      req.on("end", () => {
        const body = unform(raw), r = this.reply(req.method!, req.url!, req.headers.authorization, body);
        this.seen.push({ method: req.method!, url: req.url!, body });
        res.writeHead(r.status ?? 200, { "Content-Type": "application/json" }); res.end(JSON.stringify(r.body));
      });
    });
    await new Promise<void>(r => this.server.listen(0, "127.0.0.1", r));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }
  close() { return new Promise(r => this.server.close(r)); }
  private error(status: number, message: string) { return { status, body: { error: { message, type: "invalid_request_error" } } }; }

  private reply(method: string, url: string, auth: string | undefined, body: Obj): { status?: number; body: unknown } {
    if (auth !== `Bearer ${this.key}`) return this.error(401, "Invalid API Key provided");
    const u = new URL(url, "http://x"), m = /^\/v1\/checkout\/sessions(?:\/([^/]+))?(\/expire)?$/.exec(u.pathname);
    if (!m) return this.error(404, `Unrecognized request URL (${method}: ${u.pathname})`);
    const [, id, expire] = m;
    if (method === "POST" && !id) {
      const line = body.line_items?.["0"], price = line?.price_data;
      if (body.mode !== "payment") return this.error(400, "This fake takes one-time payments only");
      if (!price?.currency || !/^\d+$/.test(price.unit_amount ?? "") || !price.product_data?.name) return this.error(400, "Missing required param: line_items[0][price_data]");
      if (price.recurring) return this.error(400, "You specified `payment` mode but passed a recurring price.");
      if (!body.success_url) return this.error(400, "Missing required param: success_url");
      const cs = `cs_test_${++this.n.cs}`;
      const s = { id: cs, object: "checkout.session", url: `https://checkout.stripe.com/c/pay/${cs}`, mode: "payment", status: "open", payment_status: "unpaid",
        amount_total: Number(price.unit_amount) * Number(line.quantity ?? 1), currency: price.currency, customer_email: body.customer_email ?? null,
        client_reference_id: body.client_reference_id ?? null, metadata: body.metadata ?? {}, payment_intent: null, success_url: body.success_url,
        payment_intent_data: body.payment_intent_data ?? {} };
      this.sessions.set(cs, s);
      return { body: this.view(s) };
    }
    if (method === "GET" && !id) {
      const pi = u.searchParams.get("payment_intent");
      return { body: { object: "list", has_more: false, data: [...this.sessions.values()].filter(s => !pi || s.payment_intent === pi).slice(0, Number(u.searchParams.get("limit") || 10)).map(s => this.view(s)) } };
    }
    const s = id ? this.sessions.get(decodeURIComponent(id)) : undefined;
    if (!s) return this.error(404, `No such checkout.session: '${id}'`);
    if (method === "GET" && !expire) return { body: this.view(s) };
    if (method === "POST" && expire) {
      if (s.status !== "open") return this.error(400, `Only Checkout Sessions with a status in ["open"] can be expired.`);
      s.status = "expired"; return { body: this.view(s) };
    }
    return this.error(404, "Unrecognized request URL");
  }
  private view(s: Obj) { const { payment_intent_data: _, ...v } = s; return v; }

  /* The student pays on Stripe's page with a test card: the Session completes, with a payment and its charge. */
  pay(cs: string) {
    const s = this.sessions.get(cs)!;
    if (s.status !== "open") throw new Error(`${cs} is ${s.status}`);
    const pi = `pi_test_${++this.n.pi}`, ch = `ch_test_${this.n.pi}`;
    Object.assign(s, { status: "complete", payment_status: "paid", payment_intent: pi });
    this.charges.set(ch, { id: ch, object: "charge", amount: s.amount_total, amount_refunded: 0, refunded: false, currency: s.currency, payment_intent: pi,
      metadata: {}, description: s.payment_intent_data.description, paid: true, status: "succeeded" });
    return this.view(s);
  }
  private chargeOf(pi: string) { return [...this.charges.values()].find(c => c.payment_intent === pi)!; }
  /* A refund from the Dashboard (all that is left, or an amount in cents): the charge as charge.refunded carries it. */
  refund(pi: string, amount?: number) {
    const c = this.chargeOf(pi), left = c.amount - c.amount_refunded, n = amount ?? left;
    if (n <= 0 || n > left) throw new Error(`Refund amount (${n}) is greater than unrefunded amount on charge (${left})`);
    c.amount_refunded += n; c.refunded = c.amount_refunded === c.amount; ++this.n.re;
    return { ...c };
  }
  dispute(pi: string, status: "won" | "lost") {
    const c = this.chargeOf(pi);
    return { id: `dp_${c.id}`, object: "dispute", amount: c.amount - c.amount_refunded, charge: c.id, payment_intent: pi, status, reason: "fraudulent" };
  }
  /* An event as Stripe posts it to the webhook endpoint, signed with the endpoint's secret. */
  signed(type: string, object: unknown, secret = this.secret) {
    const payload = JSON.stringify({ id: `evt_${++this.n.evt}`, object: "event", api_version: "2025-03-31.basil", type, data: { object } });
    const t = Math.floor(Date.now() / 1000);
    return { payload, signature: `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex")}` };
  }
  async send(s: TestServer, type: string, object: unknown, secret?: string) {
    const { payload, signature } = this.signed(type, object, secret);
    return s.call("POST", "/stripe/webhook", { body: payload, headers: { "Content-Type": "application/json", "Stripe-Signature": signature } });
  }
}

/* A server with payments made from the settings, as index.ts does: a test key, the webhook secret, the fake's address. */
async function withStripe(t: { after: (fn: () => unknown) => void }) {
  const fake = await new FakeStripe().start(); t.after(() => fake.close());
  const config = loadConfig({ STRIPE_SECRET_KEY: fake.key, STRIPE_WEBHOOK_SECRET: fake.secret, STRIPE_API_BASE: fake.url });
  const { payments, problem } = createPayments(config.stripe);
  assert.equal(problem, null); assert.ok(payments);
  /* Semester ends 60 and 200 days away, so the pass is on sale whatever day the tests run. */
  const s = setup({ realPlans: true, payments, plans: p => { const d = localDate(new Date(), "Asia/Hong_Kong"); p.term.ends = [addDays(d, 60), addDays(d, 200)]; } }); t.after(() => s.close());
  const token = await s.signIn(), me = s.store.userByCode("CODE-A")!.id;
  s.store.bindEmail(me, "ann@example.edu");
  const plans = async () => PlansSchema.parse((await s.call("GET", "/plans", { token })).body);
  const choose = (planId: string) => s.call("POST", "/checkout", { token, json: { planId }, headers: { Origin: ORIGIN } });
  return { fake, s, token, me, plans, choose };
}

/* The semester pass through the real client: Checkout with the test card, the webhook, a refund from the Dashboard. */
test("test mode: the semester pass is bought in Checkout, paid, and a refund from the Dashboard ends it", async t => {
  const { fake, s, me, plans, choose } = await withStripe(t);
  const last = s.config.plans.term.ends[0], tz = s.config.timezone;
  const r = await choose("term");
  assert.equal(r.status, 200); assert.equal(r.body.url, "https://checkout.stripe.com/c/pay/cs_test_1");
  const made = fake.seen[0].body;
  assert.deepEqual([made.mode, made.line_items["0"].price_data.unit_amount, made.line_items["0"].price_data.currency, made.success_url, made.cancel_url, made.customer_email],
    ["payment", "39800", "hkd", ORIGIN + "/#/settings", ORIGIN + "/#/settings", "ann@example.edu"]);
  assert.deepEqual(made.metadata, { user: me, kind: "term", until: last, amount: "39800" });
  assert.deepEqual(made.payment_intent_data.metadata, made.metadata);
  assert.equal((await plans()).current, "free");

  /* Paid on Stripe's page; the student comes back before any webhook: GET /plans asks Stripe. */
  fake.pay("cs_test_1");
  assert.equal((await plans()).current, "term");
  assert.equal(s.store.billingState(me).term_until, termUntil(last, tz));
  /* The webhook arrives after all: nothing is given twice. */
  const paid = { id: "cs_test_1", object: "checkout.session", status: "complete", payment_status: "paid", mode: "payment", payment_intent: "pi_test_1", metadata: made.metadata };
  assert.equal((await fake.send(s, "checkout.session.completed", paid)).status, 200);
  assert.equal(s.store.billingState(me).term_until, termUntil(last, tz));
  assert.equal((await choose("term")).status, 409);

  /* Part refund from the Dashboard: it stays. The rest: it ends. */
  assert.equal((await fake.send(s, "charge.refunded", fake.refund("pi_test_1", 10000))).status, 200);
  assert.equal((await plans()).current, "term");
  assert.equal((await fake.send(s, "charge.refunded", fake.refund("pi_test_1"))).status, 200);
  assert.equal((await plans()).current, "free");
  assert.ok(Date.parse(s.store.billingState(me).term_until!) <= Date.now());
  assert.equal(s.store.checkout("cs_test_1")!.returned, 1);
  /* It can be bought again now. */
  assert.equal((await choose("term")).status, 200);
});

test("test mode: a paid Checkout this database never saw is adopted from its metadata (a lost row, or another copy of the server); a lost dispute ends the pass", async t => {
  const { fake, s, me, plans } = await withStripe(t);
  const last = s.config.plans.term.ends[1];
  const meta = { user: me, kind: "term", until: last, amount: "39800" };
  const paid = { id: "cs_elsewhere", object: "checkout.session", status: "complete", payment_status: "paid", mode: "payment", payment_intent: "pi_elsewhere", metadata: meta };
  assert.equal((await fake.send(s, "checkout.session.completed", paid)).status, 200);
  const row = s.store.checkout("cs_elsewhere")!;
  assert.deepEqual([row.kind, row.amount, row.plan, row.status], ["term", 39800, last, "complete"]);
  assert.equal(s.store.billingState(me).term_until, termUntil(last, s.config.timezone));
  assert.equal((await plans()).current, "term");
  assert.equal((await fake.send(s, "checkout.session.completed", paid)).status, 200);
  await fake.send(s, "charge.dispute.closed", { id: "dp_1", object: "dispute", status: "lost", payment_intent: "pi_elsewhere" });
  assert.equal((await plans()).current, "free");
});

/* A top up of the balance through the real client: Checkout with the test card, the webhook, refunds from the Dashboard. */
test("test mode: a top up is paid in Checkout and added once; refunds from the Dashboard take it back, also of a payment the server never heard of", async t => {
  const { fake, s, token, me } = await withStripe(t);
  const balance = async () => HomeSchema.parse((await s.call("GET", "/home", { token })).body).billing!.payg.balance;
  const top = (amount: number) => s.call("POST", "/billing/topup", { token, json: { amount }, headers: { Origin: ORIGIN } });
  const ledger = () => s.store.db.prepare("SELECT kind, cents, ref FROM money WHERE user_id = ? ORDER BY id").all(me).map(r => [r.kind, r.cents, r.ref]);
  const r = await top(118);
  assert.equal(r.status, 200); assert.equal(r.body.url, "https://checkout.stripe.com/c/pay/cs_test_1");
  const made = fake.seen[0].body, price = made.line_items["0"].price_data;
  assert.deepEqual([made.mode, price.unit_amount, price.currency, price.product_data.name, made.success_url, made.cancel_url, made.customer_email],
    ["payment", "11800", "hkd", "Halfold balance, HK$118", ORIGIN + "/#/settings", ORIGIN + "/#/settings", "ann@example.edu"]);
  assert.deepEqual(made.metadata, { user: me, kind: "topup", amount: "11800" });
  assert.deepEqual(made.payment_intent_data.metadata, made.metadata);
  assert.equal(await balance(), 0);

  /* Paid on Stripe's page; the student comes back before any webhook: GET /home asks Stripe. The webhook after it adds nothing. */
  fake.pay("cs_test_1");
  assert.equal(await balance(), 118);
  const paid = { id: "cs_test_1", object: "checkout.session", status: "complete", payment_status: "paid", mode: "payment", payment_intent: "pi_test_1", metadata: made.metadata };
  assert.equal((await fake.send(s, "checkout.session.completed", paid)).status, 200);
  assert.equal(await balance(), 118);
  /* Part of it given back from the Dashboard, then the rest. */
  assert.equal((await fake.send(s, "charge.refunded", fake.refund("pi_test_1", 3000))).status, 200);
  assert.equal(await balance(), 88);
  assert.equal((await fake.send(s, "charge.refunded", fake.refund("pi_test_1"))).status, 200);
  assert.equal(await balance(), 0);
  assert.equal(s.store.checkout("cs_test_1")!.returned, 1);

  /* Paid, but neither the webhook nor the student came back: the refund is the first news. The top up is added, then
     taken back; the webhook that comes late adds nothing. */
  assert.equal((await top(50)).status, 200);
  fake.pay("cs_test_2");
  assert.equal((await fake.send(s, "charge.refunded", fake.refund("pi_test_2"))).status, 200);
  assert.equal(s.store.checkout("cs_test_2")!.status, "complete");
  await fake.send(s, "checkout.session.completed", { ...paid, id: "cs_test_2", payment_intent: "pi_test_2" });
  assert.equal(await balance(), 0);
  assert.deepEqual(ledger(), [["topup", 11800, "cs_test_1"], ["refund", -3000, "pi_test_1"], ["refund", -8800, "pi_test_1"], ["topup", 5000, "cs_test_2"], ["refund", -5000, "pi_test_2"]]);

  /* A top up paid through another copy of the server: adopted from its metadata, added once. */
  const elsewhere = { ...paid, id: "cs_elsewhere", payment_intent: "pi_elsewhere", metadata: { user: me, kind: "topup", amount: "2000" } };
  await fake.send(s, "checkout.session.completed", elsewhere); await fake.send(s, "checkout.session.completed", elsewhere);
  assert.deepEqual([s.store.checkout("cs_elsewhere")!.kind, s.store.checkout("cs_elsewhere")!.amount], ["topup", 2000]);
  assert.equal(await balance(), 20);
});

test("test mode: the webhook takes events signed with the endpoint's secret and refuses others", async t => {
  const { fake, s, plans, choose } = await withStripe(t);
  assert.equal((await plans()).current, "free");
  const unknown = { id: "cs_elsewhere", object: "checkout.session", status: "complete", payment_status: "paid", mode: "payment", payment_intent: "pi_elsewhere", metadata: {} };
  assert.equal((await fake.send(s, "checkout.session.completed", unknown, "whsec_other")).status, 400);
  assert.equal((await fake.send(s, "checkout.session.completed", unknown)).status, 200);
  assert.equal(s.store.checkout("cs_elsewhere"), undefined, "a Checkout this server did not make, for nobody it knows, is left alone");
  assert.deepEqual(fake.seen, []);
  void choose;
});
