// A limit of the plan (test of halfold.app, 2026-11-18; billing by weekly free time since 2026-11-29): a new lecture with
// the week's free recording time used up (the server answers 402 with a reason; 429 weekly_cap on paid plans) opens a
// window that explains it and offers the plans (.acts: "Not now", a.btn[data-act=seeplans] "See the plans"), instead of
// a notice that is gone in a few seconds. The server sends no count of lectures this month any more, and review packs are
// not limited: Home (p.lede), New lecture (the card beside the form, aside .sheet) and Settings show only the recording
// minutes. In Chinese the window's title is translated and the server's new sentences stay as sent (the plan page of the
// next front-end change translates them). The plan cards (GET /plans: Free and Semester pass, server/src/billing.ts
// plans(); .plans .plan in Settings) in the reader's language where the app knows the words. The answers are the server's
// (server/test/billing.test.ts). Real-backend mode (fake API by request interception), built app only.
const { chromium, ORIGIN, serve, setConfig } = require('./harness');
const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  -> ' + JSON.stringify(detail)}`); };

const FREE = { message: "You have used this week's free recording time. It is back on Monday 7 Dec. Until then you can still make a study pack from the slides alone, or see the plans in Settings.", reason: 'free_quota' };
const BALANCE = { message: "Your balance and this week's free recording time are used up. Add money to your balance to record now, or wait until Monday 7 Dec, when the free time is back.", reason: 'balance_empty' };
const NOT_ON_SALE = 'Semester passes are not on sale yet.';
const USAGE = { minutesToday: 10, minutesLimit: 1440, audioDays: 30 };
/* GET /plans as server/src/billing.ts writes it for a student on the free plan. */
const PLANS = { current: 'free', plans: [
  { id: 'free', name: 'Free', priceText: 'Free', features: ['1.5 hours of recording a week, back to full every Monday', 'Then pay as you go: HK$4 an hour, at most HK$118 a month', 'Recordings kept for 30 days'] },
  { id: 'term', name: 'Semester pass', priceText: 'HK$398 until 28 May 2027', features: ['Every class until 28 May 2027, without using free time', 'Up to 15 hours of recording a week', 'Recordings kept for good while it runs', 'Pay once by card, Alipay or WeChat Pay. Does not renew.'] }] };

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const errs = [];
  async function open(fn, o = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const cfg = { USE_MOCK: false, POLL_MS: 50 }, be = { posts: [] };
    await setConfig(ctx, cfg);
    await ctx.addInitScript(() => { try { localStorage.setItem('sidenote.recTip', '1'); } catch (e) {} });
    await ctx.route('**/*', route => {
      const req = route.request(), u = new URL(req.url()), j = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
      if (!u.pathname.startsWith('/api/')) return serve(route, cfg);
      const p = u.pathname.slice(4), m = req.method();
      if (p === '/session') return j({ token: 't', user: { name: 'Jasper' } });
      if (p === '/home') return j({ user: { name: 'Jasper' }, courses: [{ id: 'c1', code: 'ECON 1001', name: 'Micro' }], lectures: [], upcoming: [], settings: { classLanguage: 'en', zhDefault: false }, usage: o.usage === undefined ? USAGE : o.usage });
      if (p === '/plans') return j(o.plans || { plans: [], current: 'free' });
      if (m === 'POST' && p === '/checkout') return j({ message: NOT_ON_SALE }, 501);
      if (m === 'POST' && p === '/lectures') { be.posts.push(JSON.parse(req.postData())); return j(o.refused || FREE, 402); }
      if (m === 'GET' && p === '/courses/c1/review-pack') return j({ status: be.pack || 'none' });
      if (m === 'POST' && p === '/courses/c1/review-pack') { be.pack = 'processing'; return j({ status: 'processing' }); }
      return j({ message: 'Not found' }, 404);
    });
    const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
    await page.goto(ORIGIN + '/#/signin'); await page.fill('input[name=code]', 'abc'); await page.click('form.auth button'); await page.waitForSelector('.nav a[href="#/review"]');
    try { await fn(page, be); } finally { await ctx.close(); }
  }
  // The card beside the New lecture form: what the chosen way does, and the usage.
  const aside = async page => { await page.waitForSelector('#main aside .sheet'); return (await page.locator('#main aside .sheet').innerText()).replace(/\s+/g, ' '); };
  /* The limit window: its title in English or Chinese. */
  const win = async page => { await page.waitForFunction(() => /limit of your plan|上限/.test((document.querySelector('#overlay h3') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
    return (await page.locator('#overlay').innerText().catch(() => '')).replace(/\s+/g, ' ').trim(); };

  await open(async (page, be) => {
    await page.goto(ORIGIN + '/#/new');
    const head = await aside(page);
    check('New lecture shows the recording minutes and no count of lectures this month', head.includes('10 of 1440 recording minutes used today') && !head.includes('lectures used this month'), head);
    await page.click('.modes button.mode[data-act=mode-link]'); await page.fill('input[type=url]', 'https://example.com/lecture.mp4'); await page.click('form.form [data-act=submit-new]');
    const w = await win(page);
    check('a new lecture with the week\'s free time used up opens a window: the plan limit, the server\'s sentence, a study pack instead, and what stays', w.includes('You have reached the limit of your plan') && w.includes(FREE.message)
      && w.includes('Make a study pack from the slides instead') && w.includes('Everything you already have stays') && !w.includes('lectures used this month') && be.posts.length === 1, w);
    check('no red notice under the form, and the button works again', (await page.locator('form.form .err').count()) === 0 && !(await page.locator('form.form [data-act=submit-new]').isDisabled()));
    const acts = await page.locator('#overlay .acts').innerText().catch(() => '');
    await page.click('#overlay .acts a.btn[data-act=seeplans]'); await page.waitForSelector('.nav a[href="#/settings"][aria-current=page]');
    check('See the plans closes the window and opens Settings', /Not now\s+See the plans/.test(acts) && page.url().endsWith('#/settings') && (await page.locator('#overlay h3').count()) === 0, { url: page.url(), acts });
    const settings = (await page.locator('#main').innerText()).replace(/\s+/g, ' ');
    check('Settings shows the recording minutes and no count of lectures this month', settings.includes('10 of 1440 recording minutes used today') && !settings.includes('lectures used this month'), settings.slice(0, 300));
  });

  await open(async page => {
    await page.goto(ORIGIN + '/#/home'); await page.waitForSelector('#main .workspacehead');
    const lede = (await page.locator('#main p.lede').innerText().catch(() => '')).replace(/\s+/g, ' ');
    check('Home shows the recording minutes under its head and no count of lectures this month', lede.includes('10 of 1440 recording minutes used today') && !lede.includes('lectures used this month'), lede);
    await page.click('button[data-act=quick]');
    const w = await win(page);
    check('Record now on Home over the limit opens the same window, offering a study pack from the slides instead', w.includes('You have reached the limit of your plan') && w.includes(FREE.message) && (await page.locator('#overlay [data-act=q-slides]').count()) === 1 && page.url().endsWith('#/home'), w);
    await page.click('#overlay button:text-is("Not now")'); await page.waitForTimeout(200);
    check('Not now closes it', (await page.locator('#overlay h3').count()) === 0);
    await page.goto(ORIGIN + '/#/pack/c1'); await page.waitForSelector('[data-act=makepack]'); await page.click('[data-act=makepack]');
    await page.waitForSelector('text=Halfold is building your review pack', { timeout: 5000 }).catch(() => {});
    const p = (await page.locator('#main').innerText()).replace(/\s+/g, ' ');
    check('a review pack is not limited: it is being made, no window', p.includes('Halfold is building your review pack') && (await page.locator('#overlay h3').count()) === 0, p.slice(0, 300));
  });

  await open(async page => {
    await page.goto(ORIGIN + '/#/home'); await page.waitForSelector('#main .workspacehead'); await page.click('button[data-act=quick]');
    const w = await win(page);
    check('pay as you go with the balance and the free time used up (402 balance_empty): the same window with the server\'s sentence', w.includes('You have reached the limit of your plan') && w.includes(BALANCE.message), w);
  }, { refused: BALANCE });

  await open(async page => {
    await page.evaluate(() => window.__sidenote.setLang('zh-Hant'));
    await page.goto(ORIGIN + '/#/new');
    const head = await aside(page);
    await page.click('.modes button.mode[data-act=mode-link]'); await page.fill('input[type=url]', 'https://example.com/lecture.mp4'); await page.click('form.form [data-act=submit-new]');
    const w = await win(page);
    check('in Chinese: the minutes and the title translated, the server\'s new sentence as sent', head.includes('今天已用 10／1440 分鐘錄音時間') && !head.includes('堂課') && w.includes('已達到方案上限')
      && w.includes(FREE.message) && w.includes('查看方案') && w.includes('先不用'), { head, w });
    await page.click('#overlay .acts button:text-is("先不用")');
    await page.evaluate(() => window.__sidenote.setLang('zh-Hans'));
    await page.goto(ORIGIN + '/#/home'); await page.waitForSelector('#main .workspacehead'); await page.click('button[data-act=quick]');
    const p = await win(page);
    check('in Simplified: the same window from Record now on Home', p.includes('已达到套餐上限') && p.includes(FREE.message), p);
  });

  const cards = page => page.locator('.plans .plan').evaluateAll(xs => xs.map(x => x.innerText.replace(/\s+/g, ' ').trim()));
  await open(async page => {
    await page.goto(ORIGIN + '/#/settings'); await page.waitForSelector('.plans .plan');
    const en = await cards(page);
    await page.click('.plans .plan:nth-child(2) button:text-is("Choose this plan")');
    await page.waitForFunction(t => [...document.querySelectorAll('.toast')].some(x => x.textContent.includes(t)), NOT_ON_SALE, { timeout: 5000 }).catch(() => {});
    const notice = await page.locator('.toast').last().innerText().catch(() => '');
    check('choosing the semester pass before it is on sale: the server\'s sentence in a notice, no window', notice.includes(NOT_ON_SALE) && (await page.locator('#overlay h3').count()) === 0, notice);
    await page.evaluate(() => window.__sidenote.setLang('zh-Hant')); await page.waitForTimeout(200);
    const hant = await cards(page);
    await page.evaluate(() => window.__sidenote.setLang('zh-Hans')); await page.waitForTimeout(200);
    const hans = await cards(page);
    check('plan cards in English are as the server wrote them: two, Free and Semester pass', en.length === 2 && en[0].includes('1.5 hours of recording a week, back to full every Monday') && en[0].includes('Your plan')
      && en[1].includes('Semester pass') && en[1].includes('HK$398 until 28 May 2027') && en[1].includes('Up to 15 hours of recording a week'), en);
    check('plan cards in Traditional: the words the app knows in Chinese, the new sentences as sent',
      ['免費', '錄音保留 30 天', '1.5 hours of recording a week, back to full every Monday', 'Then pay as you go: HK$4 an hour, at most HK$118 a month'].every(x => hant[0].includes(x))
      && ['Semester pass', 'HK$398 until 28 May 2027', 'Every class until 28 May 2027, without using free time', '一次付清，可用信用卡、支付寶或微信支付，不會自動續費。'].every(x => hant[1].includes(x)), hant);
    check('plan cards in Simplified', ['免费', '录音保留 30 天'].every(x => hans[0].includes(x)) && ['Semester pass', '银行卡', '支付宝'].every(x => hans[1].includes(x)), hans);
  }, { plans: PLANS });

  check('no page errors', errs.length === 0, errs);
  await browser.close();
  const n = results.filter(Boolean).length; console.log(`\n${n} of ${results.length} checks passed`); process.exit(n === results.length ? 0 : 1);
})().catch(e => { console.error('SCRIPT ERROR', String(e.message).slice(0, 1200)); process.exit(1); });
