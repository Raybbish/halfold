// A lecture refused for lack of recording time (billing by weekly free time, API-CHANGES.md 19 and 20): the window picked by the
// reason of the server's 402 or 429 (pages/Plan.tsx quotaModal), instead of a notice that is gone in a few seconds.
//   - free_quota: "This week's free recording is used up", with the day it is back and the ways on: pay as you go
//     ([data-act=q-payg]), the semester pass ([data-act=q-term]), a study pack from the slides ([data-act=q-slides]), a link to
//     the plan page, and "Not now". When GET /home billing already says the free time is used up, the window opens before
//     anything is sent (no POST /lectures, no microphone).
//   - balance_empty: the Add money window with the top-up amounts.
//   - weekly_cap: the weekly ceiling, in the words of the plan (paid plans; the free plan in a course recorded for the class).
//   - a refused video link deletes the lecture just made and opens the same window.
//   - review packs are not limited; a server without billing gets the plain window of ui/limit.tsx with its own sentence.
// In Chinese the windows are written out (the server's sentences are not shown). Real-backend mode (fake API by request
// interception), built app only. The pages around the windows are the look from before the Studio design (sidebar, the
// "Class starting?" card on Home, the New lecture form), with the plan line of the designer's 2026-11-23 pages.
const { chromium, ORIGIN, serve, setConfig } = require('./harness');
const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  -> ' + JSON.stringify(detail)}`); };

const FREE = { message: "You have used this week's free recording time. It is back on Monday 7 Dec. Until then you can still make a study pack from the slides alone, or see the plans in Settings.", reason: 'free_quota' };
const BALANCE = { message: "Your balance and this week's free recording time are used up. Add money to your balance to record now, or wait until Monday 7 Dec, when the free time is back.", reason: 'balance_empty' };
const CAP = { message: 'You have recorded the 15 hours a week that paid plans allow. Recording is back on Monday 7 Dec.', reason: 'weekly_cap' };
/* GET /home billing as server/src/billing.ts view() writes it: the free plan with time left, unless changed. */
const BILL = (o = {}) => ({ plan: 'free', currency: 'HK$',
  free: { weeklySeconds: 5400, leftSeconds: 3000, bonusSeconds: 0, resetsOn: '2026-12-07', ...(o.free || {}) },
  paid: { weeklySeconds: 54000, usedSeconds: 2400 },
  payg: { ratePerHour: 4, monthlyCap: 118, monthSeconds: 0, monthAmount: 0, billOn: '2026-11-30', method: null, cardLast4: '', balance: 0, topUpOptions: [50, 118, 236], ...(o.payg || {}) },
  term: { price: 398, endsOn: '2026-12-23' }, classReaders: 5, classFree: o.classFree || [],
  promo: { applied: null, bonusSeconds: 10800 }, referral: { code: 'ANN427', signups: 0, paid: 0, earned: 0, sharePct: 0, bonusSecondsPerSignup: 3600 }, ...(o.plan ? { plan: o.plan } : {}) });

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const errs = [];
  async function open(fn, o = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const cfg = { USE_MOCK: false, POLL_MS: 50 }, be = { posts: [], log: [] };
    await setConfig(ctx, cfg);
    await ctx.addInitScript(() => { try { localStorage.setItem('sidenote.recTip', '1'); } catch (e) {} });
    await ctx.route('**/*', route => {
      const req = route.request(), u = new URL(req.url()), j = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
      if (!u.pathname.startsWith('/api/')) return serve(route, cfg);
      const p = u.pathname.slice(4), m = req.method(); be.log.push(m + ' ' + p);
      if (p === '/session') return j({ token: 't', user: { name: 'Jasper' } });
      if (p === '/home') return j({ user: { name: 'Jasper' }, courses: [{ id: 'c1', code: 'ECON 1001', name: 'Micro' }], lectures: [], upcoming: [], settings: { classLanguage: 'en', zhDefault: false }, usage: { minutesToday: 10, minutesLimit: 1440, audioDays: 30 }, ...(o.billing === null ? {} : { billing: o.billing || BILL() }) });
      if (m === 'POST' && p === '/lectures') { be.posts.push(JSON.parse(req.postData())); return o.link ? j({ id: 'l9', course: 'c1', title: 'x', date: 'Today', status: 'recording' }) : j(o.refused || FREE, (o.refused || FREE).reason === 'weekly_cap' ? 429 : 402); }
      if (m === 'POST' && p === '/lectures/l9/link') return j(o.refused || FREE, 402);
      if (m === 'DELETE' && p === '/lectures/l9') { be.deleted = true; return route.fulfill({ status: 204 }); }
      if (m === 'GET' && p === '/courses/c1/review-pack') return j({ status: be.pack || 'none' });
      if (m === 'POST' && p === '/courses/c1/review-pack') { be.pack = 'processing'; return j({ status: 'processing' }); }
      return j({ message: 'Not found' }, 404);
    });
    const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
    await page.goto(ORIGIN + '/#/signin'); await page.fill('input[name=code]', 'abc'); await page.click('form.auth button'); await page.waitForSelector('.shell');
    try { await fn(page, be); } finally { await ctx.close(); }
  }
  const win = async page => { await page.waitForSelector('#overlay h3', { timeout: 5000 }).catch(() => {}); return (await page.locator('#overlay').innerText().catch(() => '')).replace(/\s+/g, ' ').trim(); };
  const link = async page => { await page.goto(ORIGIN + '/#/new'); await page.waitForSelector('.choice'); await page.click('.choice button:nth-child(3)'); await page.fill('input[type=url]', 'https://example.com/lecture.mp4'); await page.click('form.card button.btn.blue'); };

  // The server refuses (402 free_quota) while GET /home still showed time left.
  await open(async (page, be) => {
    await link(page);
    const w = await win(page);
    check('402 free_quota: the window says the free time is used up, the day it is back, and the ways on', w.includes("This week's free recording is used up") && w.includes('It is back on 7 Dec.')
      && w.includes('Keep recording and pay for what you use') && w.includes('Semester pass, HK$398') && w.includes('Every class until 23 Dec.') && w.includes('Make a study pack from the slides instead')
      && w.includes('Recording for your class? That course can be free') && !w.includes(FREE.message) && be.posts.length === 1, w);
    check('no red notice under the form, and the button works again', (await page.locator('form.card .err').count()) === 0 && !(await page.locator('form.card button.btn.blue').isDisabled()));
    await page.click('#overlay [data-act=q-slides]'); await page.waitForTimeout(200);
    check('the study pack option closes the window and chooses Slides only on New lecture', (await page.locator('#overlay h3').count()) === 0 && (await page.locator('.choice button.on').getAttribute('data-act')) === 'mode-slides');
    await link(page); await win(page);
    await page.click('#overlay a:text-is("Recording for your class? That course can be free")'); await page.waitForSelector('.main h1:text-is("Plan and recording time")');
    check('the class link opens the plan page', page.url().endsWith('#/plan') && (await page.locator('#overlay h3').count()) === 0);
  });

  // GET /home says the free time is used up: the window opens before anything is sent.
  await open(async (page, be) => {
    await page.goto(ORIGIN + '/#/home'); await page.waitForSelector('.main .rec-hero');
    const lede = (await page.locator('.main .rec-hero').innerText()).replace(/\s+/g, ' ');
    check('Home says the free time is used up and when it is back, as a link to the plan page', lede.includes("This week's free recording is used up. It is back on 7 Dec.") && (await page.locator('.main .rec-hero a[data-act=usage][href="#/plan"]').count()) === 1, lede);
    await page.click('.rec-btn');
    const w = await win(page);
    check('Record now with the free time used up: the window, and nothing sent (no lecture made, no microphone)', w.includes("This week's free recording is used up") && be.posts.length === 0 && page.url().endsWith('#/home'), { w, posts: be.posts });
    await page.click('#overlay [data-act=q-later]'); await page.waitForTimeout(200);
    check('Not now closes it', (await page.locator('#overlay h3').count()) === 0);
    await page.goto(ORIGIN + '/#/new'); await page.waitForSelector('.choice'); await page.click('.choice button[data-act=mode-slides]');
    const aside = (await page.locator('.main').innerText()).replace(/\s+/g, ' ');
    check('a study pack from the slides is still offered, without the plan line', aside.includes('does not use your recording time') && !aside.includes('free recording'), aside);
    await page.goto(ORIGIN + '/#/pack/c1'); await page.waitForSelector('.main .card button.btn.primary'); await page.click('.main .card button.btn.primary');
    await page.waitForSelector('text=Hal is building your review pack', { timeout: 5000 }).catch(() => {});
    check('a review pack is not limited: it is being made, no window', (await page.locator('.main').innerText()).includes('Hal is building your review pack') && (await page.locator('#overlay h3').count()) === 0);
  }, { billing: BILL({ free: { leftSeconds: 0 } }) });

  // A course recorded for the class is free: no window before sending.
  await open(async (page, be) => {
    await page.goto(ORIGIN + '/#/home'); await page.waitForSelector('.main .rec-hero'); await page.click('.rec-btn');
    await page.waitForTimeout(800);
    check('free time used up in a course the class made free: the lecture is asked for (the server decides)', be.posts.length === 1, be.posts);
  }, { billing: BILL({ free: { leftSeconds: 0 }, classFree: [{ courseId: 'c1', code: 'ECON 1001', readers: 5, needed: 5, free: true }] }), refused: { message: 'x', reason: 'weekly_cap' } });

  await open(async page => {
    await page.goto(ORIGIN + '/#/home'); await page.waitForSelector('.main .rec-hero'); await page.click('.rec-btn');
    const w = await win(page);
    check('402 balance_empty: the Add money window, its amounts, and that the money is used up', w.includes('Add money') && w.includes('The money you added is used up') && /HK\$50\s*HK\$118\s*HK\$236/.test(w) && w.includes('bank card, Alipay or WeChat Pay'), w);
  }, { refused: BALANCE, billing: BILL({ plan: 'payg', free: { leftSeconds: 0 }, payg: { method: 'balance', balance: 0 } }) });

  await open(async page => {
    await page.goto(ORIGIN + '/#/home'); await page.waitForSelector('.main .rec-hero'); await page.click('.rec-btn');
    const w = await win(page);
    check('429 weekly_cap on a paid plan: the weekly limit of paid plans, back on Monday', w.includes("You have reached this week's recording limit") && w.includes('Paid plans cover up to 15 h a week') && w.includes('Recording is back on Monday'), w);
  }, { refused: CAP, billing: BILL({ plan: 'term' }) });

  await open(async page => {
    await page.goto(ORIGIN + '/#/home'); await page.waitForSelector('.main .rec-hero'); await page.click('.rec-btn');
    const w = await win(page);
    check('429 weekly_cap on the free plan (a course recorded for the class): what Halfold allows, not "paid plans"', w.includes('Halfold records up to 15 h a week, courses you record for your class included.') && !w.includes('Paid plans'), w);
  }, { refused: CAP });

  // A video link refused when it is attached (the server checks again there).
  await open(async (page, be) => {
    await link(page);
    const w = await win(page);
    await page.waitForTimeout(300);
    check('a refused video link: the lecture just made is deleted and the window opens', w.includes("This week's free recording is used up") && be.deleted === true && (await page.locator('.toast').count()) === 0, { w, log: be.log });
  }, { link: true });

  // A server without billing: the plain window with its own sentence.
  await open(async page => {
    await link(page);
    const w = await win(page);
    check('a server without billing: the plain window with the server\'s sentence and a link to the plans', w.includes('You have reached the limit of your plan') && w.includes(FREE.message) && (await page.locator('#overlay a[data-act=seeplans][href="#/plan"]').count()) === 1, w);
    await page.goto(ORIGIN + '/#/settings'); await page.waitForSelector('button:text-is("Sign out")');
    const s = (await page.locator('.main').innerText()).replace(/\s+/g, ' ');
    check('Settings without billing: no plan section, no recording minutes, no plan cards', !s.includes('Plan and usage') && !s.includes('recording minutes') && (await page.locator('.plans').count()) === 0, s.slice(0, 300));
  }, { billing: null });

  await open(async page => {
    await page.evaluate(() => window.__sidenote.setLang('zh-Hant'));
    await link(page);
    const w = await win(page);
    check('in Traditional: the window written out, the server\'s sentence not shown', w.includes('本週的免費錄音用完了') && w.includes('12月7日補滿') && w.includes('繼續錄，用多少付多少') && w.includes('學期通 HK$398') && w.includes('先不用') && !w.includes('free recording'), w);
    await page.click('#overlay [data-act=q-later]');
    await page.evaluate(() => window.__sidenote.setLang('zh-Hans'));
    await link(page);
    const p = await win(page);
    check('in Simplified', p.includes('本周的免费录音用完了') && p.includes('先充值') && p.includes('学期通 HK$398'), p);
  });

  check('no page errors', errs.length === 0, errs);
  await browser.close();
  const n = results.filter(Boolean).length; console.log(`\n${n} of ${results.length} checks passed`); process.exit(n === results.length ? 0 : 1);
})().catch(e => { console.error('SCRIPT ERROR', String(e.message).slice(0, 1200)); process.exit(1); });
