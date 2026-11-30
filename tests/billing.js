// The billing pages of 2026-11-26 on our server (pages/Plan.tsx, pages/Pricing.tsx, API-CHANGES.md 19 and 20). Real-backend mode
// (fake API by request interception), built app only. Everyone pays first: no card on file, nothing charged after a month ends,
// and a classmate's code gives time, not money.
//   - #/plan: the plan now (free time left, this month and the balance, or the semester pass), the ways on, the class-free
//     courses, the promo code field and the student's own code and link. Settings: one line and "See the plans →", no plan
//     cards (GET /plans is not asked for) and no recording minutes.
//   - paying: pay as you go turned on with money added first (POST /billing/topup {amount}) or, with money left from before,
//     POST /billing/payg {method: "balance"} (always a JSON body); off with DELETE /billing/payg; the semester pass by
//     POST /checkout {planId: "term"}. A url goes to Stripe's page; url null says paying is not switched on yet.
//   - promo codes: POST /billing/promo {code}; the server's refusal in a notice, in Chinese too.
//   - #/r/CODE: signed out, the sign-in page with the code as the invite code (sent with the first try when signing in by
//     email); signed in, the plan page with the code in the field; a code kept from the link is used once after sign-in.
//   - GET /shared/:id sends the token of a signed-in reader (the server counts readers), none when signed out.
//   - #/pricing and #/terms: public, linked from the footer; their words say "pay first", never a card charged later.
//   - Chinese: no English left on the plan, pricing and rules pages, and no Traditional character in Simplified.
const path = require('path');
const { chromium, ORIGIN, serve, setConfig } = require('./harness');
const OpenCC = require(path.join(__dirname, '..', 'node_modules', 'opencc-js'));
const toCN = OpenCC.Converter({ from: 'hk', to: 'cn' });
const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  -> ' + JSON.stringify(detail).slice(0, 900)}`); };

const STRIPE = 'https://checkout.stripe.test/pay/cs_1';
const BILL = (o = {}) => ({ plan: o.plan || 'free', currency: 'HK$',
  free: { weeklySeconds: 5400, leftSeconds: 3000, bonusSeconds: 0, resetsOn: '2026-12-07', ...(o.free || {}) },
  paid: { weeklySeconds: 54000, usedSeconds: 7200 },
  payg: { ratePerHour: 4, monthlyCap: 118, monthSeconds: 0, monthAmount: 0, billOn: '2026-11-30', method: null, cardLast4: '', balance: 0, topUpOptions: [50, 118, 236], ...(o.payg || {}) },
  term: { price: 398, endsOn: '2026-12-23' }, classReaders: 5,
  classFree: o.classFree || [{ courseId: 'c1', code: 'ECON 1001', readers: 3, needed: 5, free: false }, { courseId: 'c2', code: 'MATH 2011', readers: 5, needed: 5, free: true }],
  promo: { applied: null, bonusSeconds: 10800, ...(o.promo || {}) }, referral: { code: 'ANN427', signups: 2, paid: 1, earned: 0, sharePct: 0, bonusSecondsPerSignup: 3600 } });

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const errs = [];
  /* o.billing: what GET /home sends (changed by the calls below as the server would); o.cfg: more configuration. */
  async function open(o, fn) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const cfg = { USE_MOCK: false, POLL_MS: 50, ...(o.cfg || {}) }, be = { log: [], bodies: {}, auth: {}, billing: o.billing || BILL() };
    await setConfig(ctx, cfg);
    if (o.init) await ctx.addInitScript(o.init);
    await ctx.route('**/*', route => {
      const req = route.request(), u = new URL(req.url()), j = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
      if (u.origin === 'https://checkout.stripe.test') { be.stripe = req.url(); return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Stripe</title>Pay here' }); }
      if (!u.pathname.startsWith('/api/')) return serve(route, cfg);
      const p = u.pathname.slice(4), m = req.method(), k = m + ' ' + p; be.log.push(k); be.bodies[k] = req.postData(); be.auth[k] = req.headers()['authorization'] || '';
      const body = req.postData() ? JSON.parse(req.postData()) : null;
      if (p === '/session/code') return route.fulfill({ status: 204 });
      if (p === '/session') { if (o.session) return o.session(body, j); return j({ token: 't', user: { name: 'Ann' } }); }
      if (p === '/home') return j({ user: { name: 'Ann' }, courses: [{ id: 'c1', code: 'ECON 1001', name: 'Micro' }, { id: 'c2', code: 'MATH 2011', name: '' }], lectures: [], upcoming: [], settings: { classLanguage: 'en', zhDefault: false },
        usage: { minutesToday: 10, minutesLimit: 1440, audioDays: 30 }, billing: be.billing });
      if (p === '/plans') return j({ plans: [{ id: 'free', name: 'Free', priceText: 'Free' }], current: 'free' });
      if (m === 'POST' && p === '/billing/topup') { be.billing.payg.method = 'balance'; be.billing.plan = be.billing.plan === 'term' ? 'term' : 'payg'; return j({ url: o.noStripe ? null : STRIPE }); }
      if (m === 'POST' && p === '/billing/payg') { if (!body || body.method !== 'balance') return j({ message: 'Pay as you go works by adding money first: choose Add money.' }, 400); be.billing.payg.method = 'balance'; if (be.billing.plan === 'free') be.billing.plan = 'payg'; return j({ url: null }); }
      if (m === 'DELETE' && p === '/billing/payg') { be.billing.payg.method = null; if (be.billing.plan === 'payg') be.billing.plan = 'free'; return route.fulfill({ status: 204 }); }
      if (m === 'POST' && p === '/checkout') return o.term409 ? j({ message: 'You already have the semester pass, until 23 Dec 2026. It does not renew; you can buy the next one after that day.' }, 409) : j({ url: o.noStripe ? null : STRIPE });
      if (m === 'POST' && p === '/billing/promo') { if (o.promo409) return j({ message: 'You have already used a promo code.' }, 409); be.billing.promo.applied = String(body.code).toUpperCase(); be.billing.free.bonusSeconds = 10800; be.billing.free.leftSeconds += 10800; return j({ billing: be.billing }); }
      if (m === 'GET' && p === '/shared/sh1') return j({ lecture: { id: 'sh1', course: 'c1', title: 'Week 9', date: 'Tue 10 Nov', duration: 600, status: 'ready' }, course: { id: 'c1', code: 'ECON 1001' }, detail: { alerts: [], sections: [{ title: 'Topic', start: 0, end: 60, points: [{ t: 5, text: 'A point' }] }], slides: [], transcript: [], flashcards: [], quiz: [] }, sharedBy: 'Ben' });
      return j({ message: 'Not found' }, 404);
    });
    const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
    const signIn = async () => { await page.goto(ORIGIN + '/#/signin'); await page.fill('input[name=code]', 'abc'); await page.click('form.auth button'); await page.waitForSelector('.nav a[href="#/review"]'); };
    try { await fn(page, be, signIn); } finally { await ctx.close(); }
  }
  /* What a reader sees, as text: textContent (the labels in .meta are written in capitals by the stylesheet only), with a
     space after each block and without the options of a select. */
  const text = async (page, sel = '#main') => (await page.locator(sel).evaluate(el => { const c = el.cloneNode(true); c.querySelectorAll('select').forEach(x => x.remove()); c.querySelectorAll('p, li, h1, h2, h3, div, span, button, a, b').forEach(x => x.append(' ')); return c.textContent; })).replace(/\s+/g, ' ').trim();
  const win = async page => { await page.waitForSelector('#overlay h3', { timeout: 5000 }).catch(() => {}); return text(page, '#overlay').catch(() => ''); };
  const plan = async page => { await page.goto(ORIGIN + '/#/plan'); await page.waitForSelector('.pcard'); };
  const toast = async (page, s) => { await page.waitForFunction(x => [...document.querySelectorAll('.toast')].some(t => t.textContent.includes(x)), s, { timeout: 5000 }).catch(() => {}); return page.locator('.toast').last().innerText().catch(() => ''); };

  // The free plan: the page, Settings, the line on Home
  await open({}, async (page, be, signIn) => {
    await signIn(); await plan(page);
    const t = await text(page);
    check('#/plan on the free plan: free time left, the week, the ways on, what is always free', t.includes('Plan and recording time') && t.includes('Free recording left this week') && t.includes('50 min') && t.includes('You get 1 h 30 min every week. It is back to full on 7 Dec.')
      && t.includes('Always free') && t.includes('Two ways to record more') && t.includes('Pay for what you record') && t.includes('At most HK$118 a month') && t.includes('Semester pass') && t.includes('HK$398 a semester')
      && t.includes('Every class until 23 Dec.') && t.includes('Recordings are kept for 30 days on your plan.'), t.slice(0, 900));
    check('the class-free courses: readers so far, and a course already free', t.includes('ECON 1001') && t.includes('3 of 5 classmates have read your notes') && t.includes('MATH 2011') && t.includes('Free for the rest of the semester')
      && t.includes('while signed in to Halfold'), t);
    const ref = await page.locator('#refUrl').inputValue();
    check('the student\'s own code and link, time only: no share of payments, no money earned', ref === ORIGIN + '/#/r/ANN427' && t.includes('Code ANN427.') && t.includes('You get 1 h for each one') && t.includes('2 classmates have signed up with it.')
      && !/%|earned|paid\b/i.test(t.slice(t.indexOf('Your code'))), { ref, t: t.slice(t.indexOf('Your code')) });
    check('the page title, Settings lit in the navigation, and nothing about a card', (await page.title()) === 'Plan and recording time · Halfold' && (await page.locator('.nav a[href="#/settings"][aria-current=page]').count()) === 1
      && !/card ending|Check the card|charged once|after the month ends, by card/i.test(t));
    await page.goto(ORIGIN + '/#/settings'); await page.waitForSelector('[data-act=open-plan]');
    const s = await text(page);
    check('Settings: the plan in one line and "See the plans →" to #/plan; no plan cards, no minutes, no GET /plans', s.includes('Plan and usage') && s.includes('Free recording left this week: 50 min.') && (await page.locator('a[data-act=open-plan][href="#/plan"]').count()) === 1
      && (await page.locator('.plans, .plan').count()) === 0 && !s.includes('recording minutes') && !be.log.includes('GET /plans'), { s: s.slice(0, 400), log: be.log });
    await page.goto(ORIGIN + '/#/home'); await page.waitForSelector('#main p.lede');
    check('Home: the plan line instead of the recording minutes', (await text(page, '#main p.lede')) === 'Free recording left this week: 50 min.');
    await page.goto(ORIGIN + '/#/new'); await page.waitForSelector('#main aside .sheet');
    check('New lecture: the same line beside the form', (await text(page, '#main aside .sheet')).includes('Free recording left this week: 50 min.'));
  });

  // Pay as you go with no money yet: the amounts, then Stripe's page
  await open({}, async (page, be, signIn) => {
    await signIn(); await plan(page);
    await page.click('[data-act=go-payg]');
    const w = await win(page);
    check('Turn it on with no money yet: what it costs, pay first, and the amounts to add', w.includes('Pay for what you record') && w.includes('each hour you record is HK$4') && w.includes('You add money first and recording draws on it. Nothing is charged later')
      && /HK\$50\s*HK\$118\s*HK\$236/.test(w) && !/card/i.test(w.replace('bank card', '')), w);
    await page.click('#overlay [data-act=topup] >> nth=1'); await page.waitForURL(STRIPE, { timeout: 5000 }).catch(() => {});
    check('an amount opens Stripe\'s page: POST /billing/topup {amount: 118}', page.url() === STRIPE && be.bodies['POST /billing/topup'] === '{"amount":118}' && !be.log.includes('POST /billing/payg'), { url: page.url(), body: be.bodies['POST /billing/topup'] });
  });

  // Pay as you go with money left from before; then off
  await open({ billing: BILL({ payg: { balance: 42 } }) }, async (page, be, signIn) => {
    await signIn(); await plan(page);
    check('the free plan with money added before says so', (await text(page, '.pcard')).includes('Money added before: HK$42. Turn pay as you go on to use it.'));
    await page.click('[data-act=go-payg]'); const w = await win(page);
    await page.click('#overlay [data-act=payg-on]'); await page.waitForSelector('text=This month so far', { timeout: 5000 }).catch(() => {});
    const t = await text(page, '.pcard'), n = await toast(page, 'Pay as you go is on.');
    check('money left from before: Turn it on sends POST /billing/payg {"method":"balance"} and the page shows this month and the balance', w.includes('You have HK$42 left from before.') && be.bodies['POST /billing/payg'] === '{"method":"balance"}'
      && t.includes('This month so far') && t.includes('HK$0') && t.includes('Balance: HK$42.') && n.includes('Pay as you go is on.'), { w, t, body: be.bodies['POST /billing/payg'] });
    await page.click('[data-act=payg-off]'); const off = await win(page);
    await page.click('#overlay [data-act=stop-payg]'); await page.waitForSelector('text=Free recording left this week', { timeout: 5000 }).catch(() => {});
    check('Turn pay as you go off: the balance stays (no month-end charge), DELETE /billing/payg, back to the free time', off.includes('Your balance stays for when you turn it on again.') && !/charged/i.test(off) && be.log.includes('DELETE /billing/payg')
      && (await text(page, '.pcard')).includes('Free recording left this week'), off);
    await page.goto(ORIGIN + '/#/home'); await page.waitForSelector('#main p.lede');
    check('after turning it off, Home shows the free time again (GET /home asked again)', (await text(page, '#main p.lede')).startsWith('Free recording left this week'));
  });

  // Pay as you go on, the balance empty; payments not set up on the server
  await open({ billing: BILL({ plan: 'payg', payg: { method: 'balance', balance: 0, monthSeconds: 9000, monthAmount: 10 } }), noStripe: true }, async (page, be, signIn) => {
    await signIn(); await plan(page);
    const t = await text(page, '.pcard');
    check('pay as you go: this month, the ceiling, the balance (empty), the free time first', t.includes('This month so far') && t.includes('HK$10') && t.includes('2 h 30 min recorded. A month never costs more than HK$118.') && t.includes('Balance: HK$0.')
      && t.includes('Your balance is empty') && t.includes('Free time is used first: 50 min left this week.'), t);
    check('pay as you go: Home says this month and the balance', (await (async () => { await page.goto(ORIGIN + '/#/home'); await page.waitForSelector('#main p.lede'); return text(page, '#main p.lede'); })()) === 'This month: 2 h 30 min recorded, HK$10. Never more than HK$118. Balance: HK$0.');
    await plan(page); await page.click('[data-act=addmoney]'); await page.click('#overlay [data-act=topup] >> nth=0'); await page.waitForSelector('#overlay h3:text-is("Paying is not switched on yet")', { timeout: 5000 }).catch(() => {});
    const w = await win(page);
    check('no payments set up (url null): "Paying is not switched on yet", nothing charged', w.includes('Paying is not switched on yet') && w.includes('Nothing was charged.') && be.bodies['POST /billing/topup'] === '{"amount":50}', w);
    await page.click('#overlay .acts .btn'); await page.click('[data-act=go-term]');
    const w2 = await win(page);
    check('the semester pass with no payments set up: POST /checkout {"planId":"term"}, the same window', be.bodies['POST /checkout'] === '{"planId":"term"}' && w2.includes('Paying is not switched on yet'), w2);
  });

  // The semester pass: Stripe's page; already bought (409) in a notice, in Chinese too
  await open({}, async (page, be, signIn) => {
    await signIn(); await plan(page);
    await page.click('[data-act=go-term]'); await page.waitForURL(STRIPE, { timeout: 5000 }).catch(() => {});
    check('Get the semester pass opens Stripe\'s page', page.url() === STRIPE && be.bodies['POST /checkout'] === '{"planId":"term"}');
  });
  await open({ term409: true }, async (page, be, signIn) => {
    await signIn(); await page.evaluate(() => window.__sidenote.setLang('zh-Hant')); await plan(page);
    await page.click('[data-act=go-term]'); const n = await toast(page, '學期通');
    check('a refusal of the server in a notice, in Chinese with the date', n.includes('你已經有學期通，有效至 2026年12月23日。'), n);
  });
  await open({ billing: BILL({ plan: 'term', payg: { method: 'balance', balance: 20 } }) }, async (page, be, signIn) => {
    await signIn(); await plan(page);
    const t = await text(page);
    check('the semester pass: until when, this week against 15 h, pay as you go underneath, no ways to pay shown', t.includes('Until 23 Dec') && t.includes('2 h of 15 h used this week') && t.includes('Pay as you go is on as well, with HK$20 in your balance.')
      && !t.includes('Two ways to record more') && (await page.locator('[data-act=go-term]').count()) === 0, t.slice(0, 600));
  });

  // Promo codes
  await open({}, async (page, be, signIn) => {
    await signIn(); await plan(page);
    await page.fill('form.copy input[name=code]', ' abc123 '); await page.click('[data-act=promo]');
    await page.waitForSelector('text=Code ABC123 is on this account.', { timeout: 5000 }).catch(() => {});
    check('a promo code: POST /billing/promo {code} (spaces out, capitals), the billing it returns is shown', be.bodies['POST /billing/promo'] === '{"code":"ABC123"}' && (await text(page)).includes('Code ABC123 is on this account.')
      && (await text(page, '.pcard')).includes('Includes 3 h of extra time from codes.') && (await toast(page, 'Promo code added.')).includes('Promo code added.'));
  });
  await open({ promo409: true }, async (page, be, signIn) => {
    await signIn(); await page.evaluate(() => window.__sidenote.setLang('zh-Hans')); await plan(page);
    await page.fill('form.copy input[name=code]', 'ABC123'); await page.click('[data-act=promo]');
    const n = await toast(page, '推广码');
    check('a code the account cannot use: the server\'s sentence in a notice, in Simplified', n.includes('你已经用过推广码了。'), n);
  });

  // #/r/CODE
  await open({}, async (page, be) => {
    await page.goto(ORIGIN + '/#/r/zx81kq'); await page.waitForSelector('form.auth');
    const f = { url: page.url(), code: await page.locator('input[name=code]').inputValue(), t: await text(page) };
    check('#/r/CODE signed out: the sign-in page with the code as the invite code, and what it gives', f.url.endsWith('#/signin') && f.code === 'ZX81KQ' && f.t.includes('Code ZX81KQ from a classmate\'s link is filled in. A new account made with it gets 3 h of free recording.'), f);
  });
  // Email sign-in: the field on the second step, sent with the first try; the account made with it has the code already
  await open({ cfg: { SIGN_IN: 'email' }, session: (b, j) => { if (b.inviteCode !== 'ZX81KQ') return j({ message: 'no' }, 403); return j({ token: 't', user: { name: 'Ann' } }); },
    billing: BILL({ promo: { applied: 'ZX81KQ' } }) }, async (page, be) => {
    await page.goto(ORIGIN + '/#/r/ZX81KQ'); await page.waitForSelector('input[name=email]');
    const first = await page.locator('input[name=code]').count();
    await page.fill('input[name=email]', 'new@example.edu'); await page.click('form.auth button.btn'); await page.waitForSelector('input[name=otp]');
    const f = { code: await page.locator('input[name=code]').inputValue(), need: await page.locator('.field.need').count(), req: await page.locator('input[name=code]').getAttribute('required') };
    await page.fill('input[name=otp]', '123456'); await page.click('form.auth button.btn'); await page.waitForSelector('.nav a[href="#/review"]'); await page.waitForTimeout(300);
    const sent = JSON.parse(be.bodies['POST /session']);
    check('email sign-in from the link: no field on the first step; on the second it is filled in, not marked, not required, and goes with the first try', first === 0 && f.code === 'ZX81KQ' && f.need === 0 && f.req === null
      && sent.inviteCode === 'ZX81KQ' && be.log.filter(x => x === 'POST /session').length === 1, { f, sent });
    check('an account made with the code: it is not sent again', !be.log.includes('POST /billing/promo') && (await page.evaluate(() => localStorage.getItem('sidenote.promo'))) === null);
  });
  // Invite sign-in with another code: the code kept from the link is used once after signing in
  await open({}, async (page, be) => {
    await page.goto(ORIGIN + '/#/r/ZX81KQ'); await page.waitForSelector('input[name=code]');
    await page.fill('input[name=code]', 'inv-1'); await page.click('form.auth button'); await page.waitForSelector('.nav a[href="#/review"]');
    const n = await toast(page, 'Promo code added.');
    check('a code kept from the link is used once the account is there: POST /billing/promo, a notice, then forgotten', be.bodies['POST /billing/promo'] === '{"code":"ZX81KQ"}' && n.includes('Promo code added.')
      && (await page.evaluate(() => localStorage.getItem('sidenote.promo'))) === null, { log: be.log, n });
  });
  await open({}, async (page, be, signIn) => {
    await signIn(); await page.goto(ORIGIN + '/#/r/QQ22WW'); await page.waitForSelector('form.copy input[name=code]');
    check('#/r/CODE signed in: the plan page with the code in the field (not sent until Use code)', page.url().endsWith('#/plan') && (await page.locator('form.copy input[name=code]').inputValue()) === 'QQ22WW' && !be.log.includes('POST /billing/promo'));
    await page.goto(ORIGIN + '/#/r/no!'); await page.waitForTimeout(300);
    check('a link with no usable code goes on without keeping anything', page.url().endsWith('#/plan') && (await page.evaluate(() => localStorage.getItem('sidenote.promo'))) === 'QQ22WW');
  });

  // Shared pages: the token of a signed-in reader
  await open({}, async (page, be, signIn) => {
    await page.goto(ORIGIN + '/#/s/sh1'); await page.waitForSelector('.shared-bar');
    const anon = be.auth['GET /shared/sh1'];
    await signIn(); await page.evaluate(() => { window.__sidenote.S.shared = {}; }); await page.goto(ORIGIN + '/#/s/sh1'); await page.waitForSelector('.shared-bar');
    check('GET /shared/:id: no token signed out, the token signed in (the server counts readers)', anon === '' && be.auth['GET /shared/sh1'] === 'Bearer t', { anon, signed: be.auth['GET /shared/sh1'] });
  });

  // Public pages
  await open({}, async page => {
    await page.goto(ORIGIN + '/#/'); await page.waitForSelector('footer.ft');
    const foot = await page.locator('footer.ft nav a').allInnerTexts(), top = await page.locator('.hd .nav a[href="#/pricing"]').count();
    await page.click('footer.ft a[href="#/pricing"]'); await page.waitForSelector('.pricegrid');
    const p = await page.evaluate(() => { document.querySelectorAll('details').forEach(d => { d.open = true; }); return document.querySelector('#main').innerText.replace(/\s+/g, ' '); });
    check('the footer has Pricing and Rules, the public top bar Pricing; #/pricing without signing in: three ways, the ceiling', JSON.stringify(foot) === '["Pricing","Rules","Help","Privacy"]' && top === 1 && page.url().endsWith('#/pricing')
      && p.includes('Free to start. Never more than HK$118 a month.') && (await page.locator('.pricecard').count()) === 3 && p.includes('1 h 30 min of recording every week.') && p.includes('Turn it on in your account when you need it.'), { foot, p: p.slice(0, 500) });
    check('#/pricing says pay first, never a card charged after the month', p.includes('Add money first, and recording draws on it. Nothing is charged later, and nothing renews.') && p.includes('You add money first, by bank card, Alipay or WeChat Pay, and recording draws on it.')
      && !/pay after the month|after each month ends|charged once/i.test(p), p);
    await page.click('#main a[href="#/terms"]'); await page.waitForURL(/#\/terms$/); await page.waitForSelector('#main h1:text-is("How free time and paying work")');
    const r = await page.evaluate(() => document.querySelector('#main').textContent.replace(/\s+/g, ' '));
    check('#/terms: the rules in full, pay first, a code gives time and no money', r.includes('How free time and paying work') && r.includes('You pay first: you add money to your balance') && r.includes('No card is kept, and nothing is charged after the month ends.')
      && r.includes('Your balance stays for when you turn it on again.') && r.includes('Nobody is paid money for it.') && !/With a bank card|still charged after the month ends|card ending|may receive a reward/i.test(r)
      && (await page.title()) === 'How free time and paying work · Halfold', r.slice(0, 400));
  });

  // Chinese: nothing left in English, nothing Traditional in Simplified
  await open({ billing: BILL({ payg: { balance: 42 }, free: { bonusSeconds: 3600 } }) }, async (page, be, signIn) => {
    await signIn();
    /* Interface text outside data-notr (the language names in the language select are data-notr): the English left over,
       and all of it as one string for the Traditional check. */
    const sweep = () => page.evaluate(() => { document.querySelectorAll('details').forEach(d => { d.open = true; }); const out = [], all = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) { const n = w.currentNode, p = n.parentElement; if (!p || p.closest('[data-notr],script,style,.offline-bar')) continue; const v = n.nodeValue.trim(); all.push(v); if (/[A-Za-z]{3,}\s+[A-Za-z]{2,}/.test(v) && !/Halfold|WeChat|Alipay/.test(v)) out.push(v); } return out.concat(all.join(' ')); });
    const left = {}, trad = {};
    for (const lang of ['zh-Hant', 'zh-Hans']) {
      await page.evaluate(l => window.__sidenote.setLang(l), lang);
      for (const h of ['#/plan', '#/settings', '#/home', '#/pricing', '#/terms']) { await page.goto(ORIGIN + '/' + h); await page.waitForSelector('#main h1'); await page.waitForTimeout(200);
        const r = await sweep(), all = r.pop(); if (r.length) left[lang + h] = r;
        if (lang === 'zh-Hans') { const bad = [...new Set([...all].filter(c => /[一-鿿]/.test(c) && toCN(c) !== c))]; if (bad.length) trad[h] = bad.join(''); } }
      await page.goto(ORIGIN + '/#/plan'); await page.waitForSelector('.pcard'); await page.click('[data-act=go-payg]'); await win(page);
      const r = await sweep(), all = r.pop(); if (r.length) left[lang + ' payg window'] = r;
      if (lang === 'zh-Hans') { const bad = [...new Set([...all].filter(c => /[一-鿿]/.test(c) && toCN(c) !== c))]; if (bad.length) trad['payg window'] = bad.join(''); }
      await page.keyboard.press('Escape');
    }
    check('in Chinese no English is left on the plan page, Settings, Home, pricing, the rules and the pay window', Object.keys(left).length === 0, left);
    check('Simplified carries no Traditional character there (judged by OpenCC)', Object.keys(trad).length === 0, trad);
    await page.evaluate(() => window.__sidenote.setLang('zh-Hans')); await plan(page);
    const t = await text(page);
    check('Simplified uses 充值, Traditional 增值', t.includes('之前充值的钱：HK$42') && (await (async () => { await page.evaluate(() => window.__sidenote.setLang('zh-Hant')); await page.waitForTimeout(200); return text(page); })()).includes('之前增值的錢：HK$42'), t.slice(0, 300));
  });

  check('no page errors', errs.length === 0, errs);
  await browser.close();
  const n = results.filter(Boolean).length; console.log(`\n${n} of ${results.length} checks passed`); process.exit(n === results.length ? 0 : 1);
})().catch(e => { console.error('SCRIPT ERROR', String(e.message).slice(0, 1200)); process.exit(1); });
