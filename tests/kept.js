// Features of ours that batch 1 had to leave alone ("Keep our own" in docs/superpowers/specs/2026-11-16-halfnote-batch1-design.md)
// and that no other script watched. The Studio design of 2026-11-25 removed the phone top bar and bottom navigation: the same
// top navigation (.hd .nav: Home, Courses, Review, Settings) is used at every width, so the phone checks now guard that
// layout instead: the navigation on screen and usable at 375 and 390 px with no sideways scrolling, New lecture reached from
// Home (a.btn.hot), the recording reached through the bar at the top (a.pill-rec) while recording; and #/courses, the list
// page with "＋ Add a course". Also: the "See plans" link in the recording retention notice (to #/plan since the billing pages); the share window saying the
// recording stays private; the shared page's own checks are elsewhere (real5.js:236 no recording;
// server/test/links.test.ts: no link, error or source). Real-backend mode (fake API by request interception), built app
// only, with a fake microphone (as tests/quick-record.js).
const { chromium, ORIGIN, serve, setConfig } = require('./harness');
const results = [];
const IN = '.nav a[href="#/review"]';   // a signed-in page
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  -> ' + JSON.stringify(detail)}`); };

const LEC = { id: 'l1', course: 'c1', title: 'Week 9', date: 'Tue 10 Nov', duration: 300, status: 'ready', link: 'https://www.youtube.com/watch?v=SECRETLINK', error: 'SECRETREASON needs a sign-in' };
const DETAIL = audio => ({ audio, alerts: [], sections: [{ title: 'Part one', start: 0, end: 300, points: [{ t: 95, text: 'A point', off: false, slide: null }] }], slides: [], transcript: [{ t: 0, text: 'line 0' }], flashcards: [], quiz: [] });

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--no-sandbox'] });
  const errs = [];
  async function open(opts, fn) {
    const viewport = opts.viewport || { width: 390, height: 780 };
    const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 900, hasTouch: viewport.width < 900, timezoneId: 'Asia/Hong_Kong', permissions: ['microphone'] });
    await ctx.addInitScript(() => { try { localStorage.setItem('sidenote.recTip', '1'); } catch (e) {} });   // no "Before you record" window
    await setConfig(ctx, { USE_MOCK: false, POLL_MS: 50, ...(opts.config || {}) });
    await ctx.route('**/*', route => {
      const req = route.request(), m = req.method(), u = new URL(req.url()), j = (o, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
      if (u.pathname.startsWith('/audio/')) return route.fulfill({ status: 404, body: '' });
      if (!u.pathname.startsWith('/api/')) return serve(route, { USE_MOCK: false, POLL_MS: 50, ...(opts.config || {}) });
      const p = u.pathname.slice(4);
      if (p === '/session') return j({ token: 't', user: { name: 'Jasper' } });
      if (p === '/home') return j({ user: { name: 'Jasper' }, courses: [{ id: 'c1', code: 'ECON 1001', name: 'Micro' }, { id: 'c2', code: 'MATH 2011', name: '' }], lectures: [LEC], upcoming: [], settings: { classLanguage: 'en', zhDefault: false }, usage: opts.usage });
      if (p === '/lectures/l1') return j({ lecture: LEC, detail: DETAIL(opts.audio) });
      if (p === '/shared/sh1') return j({ lecture: { ...LEC, id: 'sh1', status: 'ready', shareUrl: null }, course: { id: 'c1', code: 'ECON 1001' }, detail: DETAIL(undefined), sharedBy: 'Jasper' });
      if (p === '/lectures/l1/share') return j({ url: ORIGIN + '/#/s/sh1' });
      // a recording (Record now on Home)
      if (m === 'POST' && p === '/lectures') { const b = JSON.parse(req.postData() || '{}'); return j({ id: 'lrec', course: b.courseId, title: b.title, date: 'Today', duration: 0, status: 'recording' }); }
      if (p === '/lectures/lrec') return m === 'GET' ? j({ lecture: { id: 'lrec', course: 'c1', title: 'Rec', date: 'Today', duration: 0, status: 'recording' }, detail: null }) : route.fulfill({ status: 204 });
      if (m === 'POST' && /\/chunks$/.test(p)) return j({ segments: [], alerts: [] });
      if (/\/status$/.test(p)) return j({ status: 'recording' });
      return j({ message: 'Not found' }, 404);
    });
    const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
    await page.goto(ORIGIN + '/#/signin'); await page.fill('input[name=code]', 'abc'); await page.click('form.auth button.btn'); await page.waitForSelector(IN);
    try { await fn(page); } finally { await ctx.close(); }
  }
  const vis = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none' && e.offsetHeight > 0; }, sel);
  // On screen and tappable: inside the viewport, and the element itself (not something over it) at its centre.
  const onScreen = (page, sel) => page.evaluate(s => [...document.querySelectorAll(s)].map(e => { const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, hit = document.elementFromPoint(x, y);
    return r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && !!hit && (hit === e || e.contains(hit)); }), sel);
  const sideways = page => page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.body.scrollWidth > innerWidth);
  const navLinks = page => page.locator('.hd .nav a').evaluateAll(a => a.map(x => [x.getAttribute('href'), x.textContent.replace(/\s+/g, ' ').trim()]));
  const NAV = '[["#/home","Home"],["#/courses","Courses"],["#/review","Review"],["#/settings","Settings"]]';

  // Phone: the top navigation (no phone bars any more), New lecture from Home, the bar of a recording, the course list page
  await open({}, async page => {
    await page.goto(ORIGIN + '/#/home'); await page.waitForSelector('#main .workspacehead');
    const at = {};
    for (const w of [390, 375]) { await page.setViewportSize({ width: w, height: 780 }); await page.waitForTimeout(150);
      at[w] = { nav: await navLinks(page), shown: await vis(page, '.hd .nav'), logo: await page.locator('.hd .logo').count(), tappable: await onScreen(page, '.hd .nav a'), sideways: await sideways(page) }; }
    const old = await page.locator('.side, .mtop, .mnav').count();
    check('phone (390 and 375 px): the top bar has the logo and the navigation Home, Courses, Review, Settings, every link on screen and tappable, no sideways scrolling; no sidebar or phone bars',
      [390, 375].every(w => at[w].shown && at[w].logo === 1 && JSON.stringify(at[w].nav) === NAV && at[w].tappable.length === 4 && at[w].tappable.every(Boolean) && !at[w].sideways) && old === 0, { at, old });
    const nw = { text: (await page.locator('#main a.btn.hot[href="#/new"]').innerText().catch(() => '')).trim(), tappable: await onScreen(page, '#main a.btn.hot[href="#/new"]') };
    await page.click('#main a.btn.hot[href="#/new"]'); await page.waitForSelector('#main h1:text-is("How will you take this class?")', { timeout: 5000 }).catch(() => {});
    check('phone: New lecture is on Home ("＋ New lecture", a.btn.hot, on screen) and opens #/new', nw.text === '＋ New lecture' && nw.tappable.length === 1 && nw.tappable[0] && page.url().endsWith('#/new') && !(await sideways(page)), { nw, url: page.url() });
    await page.click('.hd .nav a[href="#/courses"]'); await page.waitForSelector('#main h1:text-is("Courses")');
    const cards = await page.locator('#main .list.courses a.item').evaluateAll(a => a.map(x => x.getAttribute('href')));
    const got = { cards, h1: await page.locator('#main h1').innerText(), add: await page.locator('#main [data-act=addcourse]').innerText().catch(() => ''), on: await page.locator('.hd .nav a[aria-current=page]').allInnerTexts(), url: page.url(), sideways: await sideways(page) };
    check('#/courses (from the navigation) lists every course, each linking to its page, with "＋ Add a course" and Courses lit in the navigation',
      got.url.endsWith('#/courses') && got.h1 === 'Courses' && JSON.stringify(cards) === '["#/course/c1","#/course/c2"]' && got.add === '＋ Add a course' && JSON.stringify(got.on) === '["Courses"]' && !got.sideways, got);
    await page.click('.hd .nav a[href="#/home"]'); await page.waitForSelector('#main button[data-act=quick]');
    await page.click('#main button[data-act=quick]'); await page.waitForFunction(() => location.hash === '#/live', null, { timeout: 8000 }).catch(() => {});
    const onLive = { url: page.url(), pill: await page.locator('a.pill-rec').count() };
    await page.click('.hd .nav a[href="#/home"]'); await page.waitForSelector('a.pill-rec', { timeout: 5000 }).catch(() => {});
    const pill = { href: await page.locator('a.pill-rec').getAttribute('href').catch(() => null), text: (await page.locator('a.pill-rec span').allTextContents()).filter(Boolean).join(' '), tappable: await onScreen(page, 'a.pill-rec'), sideways: await sideways(page) };
    if (pill.href) { await page.click('a.pill-rec'); await page.waitForFunction(() => location.hash === '#/live', null, { timeout: 5000 }).catch(() => {}); }
    check('phone: while recording, the bar at the top of Home (a.pill-rec "Recording ECON 1001 0:01 Return", on screen) leads back to the recording', onLive.url.endsWith('#/live') && onLive.pill === 0
      && pill.href === '#/live' && /^Recording ECON 1001 \d+:\d\d Return$/.test(pill.text) && pill.tappable.length === 1 && pill.tappable[0] && !pill.sideways && page.url().endsWith('#/live'), { onLive, pill, url: page.url() });
  });
  await open({ viewport: { width: 1280, height: 800 } }, async page => {
    await page.goto(ORIGIN + '/#/home'); await page.waitForSelector('#main .workspacehead');
    const nav = await navLinks(page);
    check('desktop: the same top navigation as on the phone (Home, Courses, Review, Settings, Home lit), no sidebar or phone bars', await vis(page, '.hd .nav') && JSON.stringify(nav) === NAV
      && JSON.stringify(await page.locator('.hd .nav a[aria-current=page]').allInnerTexts()) === '["Home"]' && (await page.locator('.side, .mtop, .mnav').count()) === 0, nav);
  });

  // Retention notice: "See plans" appears only once the backend reports a plan limit
  const url = ORIGIN + '/audio/a.m4a';
  const notice = async page => { await page.goto(ORIGIN + '/#/lecture/l1'); await page.waitForSelector('.tabs'); return { n: await page.locator('#main .alert').count(), href: await page.locator('#main .alert a:text-is("See plans")').count() ? await page.locator('#main .alert a:text-is("See plans")').getAttribute('href') : null }; };
  await open({ audio: { url, expired: true }, usage: { minutesToday: 0, minutesLimit: 240, audioDays: 30 } }, async page => {
    const r = await notice(page); check('expired recording on a plan with a limit: the notice has a See plans link to the plan page', r.n === 1 && r.href === '#/plan', r);
  });
  await open({ audio: { url, expired: true } }, async page => {
    const r = await notice(page); check('expired recording without a reported plan limit: the notice has no See plans link', r.n === 1 && r.href === null, r);
  });

  // Share window and shared page
  await open({ viewport: { width: 1280, height: 800 }, audio: { url } }, async page => {
    await page.goto(ORIGIN + '/#/lecture/l1'); await page.waitForSelector('.tabs'); await page.click('.readerhead [data-act=share]'); await page.waitForSelector('#overlay h3');
    const txt = (await page.locator('#overlay').innerText()).replace(/\s+/g, ' ');
    check('the share window says the recording stays private', txt.includes('Share with your class') && txt.includes('The recording stays private'), txt);
  });

  check('no page errors', errs.length === 0, errs);
  await browser.close();
  const n = results.filter(Boolean).length; console.log(`\n${n} of ${results.length} checks passed`); process.exit(n === results.length ? 0 : 1);
})().catch(e => { console.error('SCRIPT ERROR', e.message); process.exit(1); });
