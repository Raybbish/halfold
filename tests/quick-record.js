// One tap from the home page (Task 8), in the Studio design: Home's "Record now" button records with the course used
// last (kept on the device as lastCourse, else the first course; with no course it makes "My classes" first) and a dated
// default title (with autoTitle); the course can be changed on the recording page (.live-meta select). While recording,
// Home has "Return to the recording" and the bar at the top (a.pill-rec) says "Recording CODE 0:12 Return". Also: "Pick up
// where you left off" in the study desk, and the lecture that is deleted again when the microphone is refused.
// Real-backend mode (fake API by request interception), with a fake microphone (as tests/real5.js).
const { chromium, ORIGIN, serve, setConfig } = require('./harness');
const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  -> ' + JSON.stringify(detail)}`); };

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--no-sandbox'] });
  const errs = [];
  const COURSES = [{ id: 'c1', code: 'TEST 1001', name: '' }, { id: 'c2', code: 'TEST 2002', name: '' }];
  const LECS = [{ id: 'w9', course: 'c1', title: 'Week 9 replay', date: 'Today', duration: 300, status: 'ready' }];
  // opts: courses, lectures, init (init script), store ({key: value} put in localStorage as sidenote.<key>), tip (true: the
  // recording tip has not been shown on this device yet)
  const open = async (opts = {}) => {
    const be = { log: [], posts: [], patches: [], courses: (opts.courses || COURSES).map(c => ({ ...c })), lectures: (opts.lectures || LECS).map(l => ({ ...l })) };
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone'] });
    await ctx.addInitScript(([s, tip]) => { try { if (!tip) localStorage.setItem('sidenote.recTip', '1'); for (const k in s) localStorage.setItem('sidenote.' + k, s[k]); } catch (e) {} }, [opts.store || {}, !!opts.tip]);
    if (opts.init) await ctx.addInitScript(opts.init);
    await setConfig(ctx, { USE_MOCK: false, POLL_MS: 50 });
    await ctx.route('**/*', async route => {
      const req = route.request(), u = new URL(req.url()), m = req.method(), j = (o, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
      if (!u.pathname.startsWith('/api/')) return serve(route, { USE_MOCK: false, POLL_MS: 50 });
      const p = u.pathname.slice(4); be.log.push(m + ' ' + p); const body = () => { try { return JSON.parse(req.postData() || '{}'); } catch (e) { return {}; } };
      if (p === '/session') return j({ token: 'tok', user: { name: 'T' } });
      if (p === '/home') return j({ user: { name: 'T' }, courses: be.courses, lectures: be.lectures, upcoming: [], usage: opts.usage, settings: { classLanguage: 'en', zhDefault: false } });
      if (m === 'POST' && p === '/courses') { await new Promise(r => setTimeout(r, 400)); const b = body(); be.courseBody = b; const c = { id: 'cn' + be.courses.length, code: b.code, name: b.name || '' }; be.courses.push(c); return j(c); }
      if (m === 'POST' && p === '/lectures') { const b = body(); be.posts.push(b); return j({ id: 'lnew', course: b.courseId, title: b.title, date: 'Today', duration: 0, status: 'recording' }); }
      const one = /^\/lectures\/([\w-]+)$/.exec(p);
      if (m === 'GET' && one) return j({ lecture: be.lectures.find(x => x.id === one[1]), detail: null });
      if (m === 'PATCH' && one) { be.patches.push({ id: one[1], body: body() }); return route.fulfill({ status: 204 }); }
      if (m === 'DELETE' && one) return route.fulfill({ status: 204 });
      if (m === 'POST' && /\/chunks$/.test(p)) return j({ segments: [], alerts: [] });
      if (/\/status$/.test(p)) return j({ status: 'recording' });
      return j({ message: 'Not found' }, 404);
    });
    const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
    await page.goto(ORIGIN + '/#/signin'); await page.fill('input[name=code]', 'abc'); await page.click('form.auth button'); await page.waitForSelector('.nav a[href="#/review"]');
    await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForSelector('.workspacehead', { timeout: 5000 }); await page.waitForTimeout(300);
    return { ctx, page, be };
  };
  // Home's head: Record now (or Return to the recording) and New lecture.
  const head = page => page.evaluate(() => { const h = document.querySelector('#main .workspacehead'), q = h && h.querySelector('button[data-act=quick]'), ret = h && h.querySelector('a.btn.light[href="#/live"]'), nw = h && h.querySelector('a.btn.hot[href="#/new"]');
    return h ? { quick: q ? q.textContent.trim() : null, ret: ret ? ret.textContent.trim() : null, nw: nw ? nw.textContent.trim() : null, selects: document.querySelectorAll('#main select').length } : null; });
  // The bar of a recording going on, at the top of every signed-in page but the recording page.
  const pill = page => page.evaluate(() => { const a = document.querySelector('a.pill-rec'); return a ? { href: a.getAttribute('href'), parts: [...a.querySelectorAll('span')].map(x => x.textContent).filter(Boolean) } : null; });
  const newSelected = page => page.evaluate(() => { const s = document.querySelector('#fCourse'); return s ? s.value : null; });
  const quick = async page => { await page.click('button[data-act=quick]'); await page.waitForFunction(() => location.hash === '#/live', null, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(300); };

  console.log('=== Record now ===');
  { const { ctx, page, be } = await open({ store: { lastCourse: 'c2' } });
    const hd = await head(page);
    check('home has "Record now" and "＋ New lecture" at the top, and no course list to choose from', hd && hd.quick === 'Record now' && hd.nw === '＋ New lecture' && !hd.ret && hd.selects === 0, hd);
    await quick(page);
    const body = be.posts[0] || {};
    check('Record now creates a recording lecture in the last course used, with a dated title (day and time, so two lectures of one day differ) and autoTitle', body.courseId === 'c2' && body.source === 'record' && body.autoTitle === true && /^Lecture, \w{3} \d{1,2} \w{3}, \d{2}:\d{2}$/.test(body.title), body);
    check('and goes to the recording page', page.url().endsWith('#/live'), page.url());
    await page.waitForSelector('.live-meta select', { timeout: 5000 }).catch(() => {});
    const lv = await page.evaluate(() => { const s = document.querySelector('.live-meta select'); return { meta: (document.querySelector('#main .meta') || {}).textContent, opts: s ? [...s.options].map(o => o.value) : [], selected: s ? s.value : null }; });
    check('the recording page names the course and offers every course to change it, the one used selected', /^Recording\s*\/\s*TEST 2002$/.test(lv.meta) && JSON.stringify(lv.opts) === '["c1","c2"]' && lv.selected === 'c2', lv);
    await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForSelector('#main .workspacehead'); await page.waitForTimeout(200);
    const on = { head: await head(page), pill: await pill(page) };
    check('while recording, home has "Return to the recording" in place of Record now, and the bar says "Recording <code> … Return"', on.head && on.head.ret === 'Return to the recording' && !on.head.quick && on.pill && on.pill.href === '#/live' && on.pill.parts[0] === 'Recording' && on.pill.parts[1] === 'TEST 2002' && /^\d+:\d{2}$/.test(on.pill.parts[2]) && on.pill.parts[on.pill.parts.length - 1] === 'Return', on);
    await page.click('a.pill-rec'); await page.waitForSelector('.live-meta select', { timeout: 5000 });
    await page.selectOption('.live-meta select', 'c1'); await page.waitForTimeout(500);
    const kept = await page.evaluate(() => localStorage.getItem('sidenote.lastCourse'));
    await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForSelector('a.pill-rec'); await page.waitForTimeout(200);
    const after = await pill(page);
    check('changing the course on the recording page saves it, remembers it as the last course, and the bar shows the new code', JSON.stringify(be.patches) === '[{"id":"lnew","body":{"course":"c1"}}]' && kept === 'c1' && after && after.parts[1] === 'TEST 1001', { patches: be.patches, kept, after });
    await ctx.close(); }
  { const a = await open(), b = await open({ store: { lastCourse: 'gone' } });
    await quick(a.page); await quick(b.page);
    const ca = (a.be.posts[0] || {}).courseId, cb = (b.be.posts[0] || {}).courseId, kept = await a.page.evaluate(() => localStorage.getItem('sidenote.lastCourse'));
    check('with no last course kept (or one that no longer exists), Record now uses the first course, and remembers it', ca === 'c1' && cb === 'c1' && kept === 'c1', { ca, cb, kept });
    await a.ctx.close(); await b.ctx.close(); }
  { const { ctx, page, be } = await open({ tip: true });
    await page.click('button[data-act=quick]'); await page.waitForSelector('#overlay .acts', { timeout: 5000 }).catch(() => {});
    const dlg = { h3: await page.locator('#overlay h3').innerText().catch(() => ''), acts: await page.locator('#overlay .acts .btn').allInnerTexts(), posted: be.posts.length };
    await page.click('#overlay .acts .btn:not(.plain)'); await page.waitForFunction(() => location.hash === '#/live', null, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(200);
    const tip = await page.evaluate(() => localStorage.getItem('sidenote.recTip'));
    check('the first time, Record now shows the recording tip ("Before you record": Not now / Start recording) before creating anything; Start recording records, and the tip is kept as shown', dlg.h3 === 'Before you record' && JSON.stringify(dlg.acts) === '["Not now","Start recording"]' && dlg.posted === 0 && be.posts.length === 1 && be.posts[0].courseId === 'c1' && page.url().endsWith('#/live') && tip === '1', { dlg, posts: be.posts, tip });
    await ctx.close(); }

  console.log('\n=== no course, no lectures ===');
  { const { ctx, page, be } = await open({ courses: [], lectures: [] });
    const hd = await head(page);
    check('a student with no lectures yet also gets Record now', hd && hd.quick === 'Record now', hd);
    await page.click('button[data-act=quick]'); await page.waitForFunction(() => location.hash === '#/live', null, { timeout: 8000 }).catch(() => {});
    check('with no course yet, Record now first adds a course called "My classes"', be.log.indexOf('POST /courses') >= 0 && be.log.indexOf('POST /courses') < be.log.indexOf('POST /lectures') && be.courseBody && be.courseBody.code === 'My classes', { log: be.log, c: be.courseBody });
    await ctx.close(); }

  { const { ctx, page, be } = await open({ courses: [], lectures: [] });
    await page.click('button[data-act=quick]'); await page.click('button[data-act=quick]', { timeout: 2000 }).catch(() => {}); await page.waitForFunction(() => location.hash === '#/live', null, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(500);
    const n = be.log.filter(x => x === 'POST /courses').length;
    check('with no course, two quick taps on Record now create exactly one course', n === 1, { n, log: be.log });
    await ctx.close(); }

  console.log('\n=== daily limit ===');
  { const { ctx, page, be } = await open({ usage: { minutesToday: 60, minutesLimit: 60 } });
    await page.click('button[data-act=quick]'); await page.waitForSelector('.toast', { timeout: 4000 }).catch(() => {}); await page.waitForTimeout(300);
    const cls = await page.locator('.toast').last().getAttribute('class').catch(() => ''), txt = await page.locator('.toast').last().innerText().catch(() => '');
    check('with the daily minutes used up, Record now on home shows the limit as a red notice and creates no lecture', /bad/.test(cls) && /used today's recording minutes/.test(txt) && !be.log.includes('POST /lectures') && page.url().indexOf('#/live') < 0, { cls, txt, log: be.log });
    await page.evaluate(() => { location.hash = '#/new'; }); await page.waitForSelector('form.form'); await page.waitForTimeout(300);
    const stale = await page.locator('form.form .err').count();
    check('New lecture afterwards shows no stale error', stale === 0, stale);
    await ctx.close(); }

  console.log('\n=== microphone refused ===');
  { const { ctx, page, be } = await open({ init: () => { try { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError')); } catch (e) {} } });
    await page.click('button[data-act=quick]'); await page.waitForSelector('.toast', { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(300);
    const errText = await page.locator('.toast').last().innerText().catch(() => ''), inList = await page.evaluate(() => window.__sidenote.S.lectures.some(l => l.id === 'lnew'));
    check('when the microphone is refused, the new lecture is deleted and the reason shown', be.log.includes('DELETE /lectures/lnew') && /Microphone access was blocked/.test(errText) && !inList && !page.url().endsWith('#/live'), { log: be.log, errText, inList });
    await ctx.close(); }

  console.log('\n=== New lecture page ===');
  const startOnNew = async (title, extra) => {
    const o = await open({ store: { lastCourse: 'c2' }, ...extra }); const { page } = o;
    await page.evaluate(() => { location.hash = '#/new'; }); await page.waitForSelector('form.form'); await page.waitForTimeout(200);
    o.sel = await newSelected(page);
    if (title) await page.fill('form.form input[placeholder]', title);
    await page.click('form.form [data-act=submit-new]'); await page.waitForFunction(() => location.hash === '#/live', null, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(200);
    return o; };
  { const a = await startOnNew('', {}), b = await startOnNew('Week 10', {});
    const blank = a.be.posts[0] || {}, typed = b.be.posts[0] || {};
    check('New lecture: an empty title becomes the dated title with autoTitle; a typed title is sent as typed with autoTitle false', blank.autoTitle === true && /^Lecture, /.test(blank.title) && typed.title === 'Week 10' && typed.autoTitle === false, { blank, typed });
    check('New lecture starts at the last course used', a.sel === 'c2' && blank.courseId === 'c2', { sel: a.sel, blank });
    await a.ctx.close(); await b.ctx.close(); }

  console.log('\n=== Chinese ===');
  { const a = await open({ store: { lang: 'zh-Hant' } }), b = await open({ store: { lang: 'zh-Hans' } });
    for (const o of [a, b]) { await o.page.click('button[data-act=quick]'); await o.page.waitForFunction(() => location.hash === '#/live', null, { timeout: 8000 }).catch(() => {}); }
    const zhTitle = (a.be.posts[0] || {}).title || '', hansTitle = (b.be.posts[0] || {}).title || '';
    check('in Chinese the dated title ends with the time and 課堂 (课堂 in Simplified)', / \d{2}:\d{2} 課堂$/.test(zhTitle) && / \d{2}:\d{2} 课堂$/.test(hansTitle), { zhTitle, hansTitle });
    await a.ctx.close(); await b.ctx.close(); }

  console.log('\n=== Pick up where you left off ===');
  { const { ctx, page } = await open();
    await page.evaluate(() => { location.hash = '#/lecture/w9'; }); await page.waitForSelector('#main .card, .readerhead', { timeout: 5000 }); await page.waitForTimeout(400);
    await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForSelector('button[data-act=quick]'); await page.waitForTimeout(200);
    // A line in the study desk (.sheet in the right column): "Pick up where you left off: <title>", the title linking to the lecture.
    const card = async () => page.evaluate(() => { const p = [...document.querySelectorAll('aside .sheet p')].find(x => /Pick up where you left off/.test(x.textContent)); const a = p && p.querySelector('a'); return a ? a.getAttribute('href') + ' ' + a.textContent : null; });
    const lastCard = await card();
    await page.evaluate(() => { const S = window.__sidenote.S; S.lectures = S.lectures.filter(l => l.id !== 'w9'); location.hash = '#/courses'; });
    await page.waitForTimeout(200); await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForTimeout(300);
    const lastCardAfterDelete = await card();
    check('"Pick up where you left off" shows the last lecture opened, and not after it is deleted', lastCard === '#/lecture/w9 Week 9 replay' && !lastCardAfterDelete, { lastCard, lastCardAfterDelete });
    await ctx.close(); }

  check('no page errors', errs.length === 0, errs);
  await browser.close();
  console.log(`\n${results.filter(Boolean).length} of ${results.length} checks passed`);
  process.exit(results.every(Boolean) ? 0 : 1);
})();
