// Sharing with a real backend (added after the migration, from what backend phase 3 found). Fake API by request interception.
// 1. Stopping sharing forgets the shared page this visit had loaded. The backend's link has its own share id, not the
//    lecture's id, so the old link must be asked for again (and is then gone), not drawn from what was loaded before.
// 2. The label "Your note" (.labeltext.mine above the note) marks only the points the student added to their own lecture.
//    A point the sharer added, seen on the shared page, says it was added by the classmate who shared it, and the same
//    point in a reader's saved copy has no label; neither has a time, but the reader did not write them.
// Share with class ([data-act=share] in the lecture head) first says what a link does and makes it on "Make the link".
const { chromium, ORIGIN, serve, setConfig } = require('./harness');
const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  -> ' + JSON.stringify(detail)}`); };

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const errs = [];
  const course = { id: 'c1', code: 'TEST 1001', name: 'Testing' };
  const lec = { id: 'l1', course: 'c1', title: 'Week 1', date: 'Today', duration: 300, status: 'ready', shareUrl: null };
  const copy = { id: 'l2', course: 'c1', title: 'Week 1 from a classmate', date: 'Today', duration: 300, status: 'ready', shareUrl: null };
  const OWN = 'My own summary of week one';
  // mine: true is how the backend marks a point the student added. The saved copy has the same point without it.
  const detail = own => ({ alerts: [], transcript: [{ t: 0, text: 'line' }], flashcards: [], quiz: [], slides: [],
    sections: [{ title: 'Part one', start: 0, end: 300, points: [{ t: 30, text: 'Supply shifts right when costs fall', off: false }, own ? { t: null, text: OWN, mine: true, off: false } : { t: null, text: OWN, off: false }] }] });
  const backend = be => async route => {
    const req = route.request(), u = new URL(req.url()), m = req.method(), j = (o, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
    if (!u.pathname.startsWith('/api/')) return serve(route, { USE_MOCK: false });
    const p = u.pathname.slice(4); be.log.push(m + ' ' + p);
    if (p === '/session') return j({ token: 'tok', user: { name: 'T' } });
    if (p === '/home') return j({ user: { name: 'T' }, courses: [course], lectures: [lec, copy], upcoming: [], settings: { classLanguage: 'en', zhDefault: false } });
    if (m === 'GET' && p === '/lectures/l1') return j({ lecture: lec, detail: detail(true) });
    if (m === 'GET' && p === '/lectures/l2') return j({ lecture: copy, detail: detail(false) });
    if (m === 'POST' && p === '/lectures/l1/share') { be.shared = true; return j({ url: ORIGIN + '/#/s/sh-abc' }); }
    if (m === 'DELETE' && p === '/lectures/l1/share') { be.shared = false; return route.fulfill({ status: 204, body: '' }); }
    // The shared page as the backend sends it: the share id as lecture.id, and the sharer's own point still marked mine.
    if (m === 'GET' && p === '/shared/sh-abc') return be.shared ? j({ lecture: { ...lec, id: 'sh-abc' }, course, detail: detail(true), sharedBy: 'T' }) : j({ message: 'This link is no longer shared.' }, 404);
    return j({ message: 'Not found' }, 404);
  };
  const open = async (be, hash) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await setConfig(ctx, { USE_MOCK: false }); await ctx.route('**/*', backend(be));
    const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
    await page.goto(ORIGIN + '/#/signin'); await page.fill('input[name=code]', 'abc'); await page.click('form.auth button'); await page.waitForSelector('.nav a[href="#/review"]');
    await go(page, hash);
    return { ctx, page };
  };
  const go = async (page, hash) => { await page.evaluate(h => { location.hash = h; }, hash); await page.waitForFunction(h => location.hash === h && !document.querySelector('.sk'), hash).catch(() => {}); await page.waitForTimeout(400); };
  // The labels above the point the student added (mine: the "own note" label, .labeltext.mine), and whether its text lines
  // up with the others.
  const ownPoint = page => page.evaluate(own => {
    const pts = [...document.querySelectorAll('article.note')], p = pts.find(x => x.querySelector('p.say').textContent.includes(own)), q = pts.find(x => x !== p);
    if (!p || !q) return null;
    const m = p.querySelector('.labels .labeltext.mine');
    return { mine: m ? m.textContent : '', labels: p.querySelector('.labels').textContent, aligned: p.querySelector('p.say').getBoundingClientRect().left === q.querySelector('p.say').getBoundingClientRect().left };
  }, OWN);

  console.log('=== "Your note" marks only the student\'s own points ===');
  { const be = { log: [], shared: true }; const { ctx, page } = await open(be, '#/lecture/l1'); await page.waitForSelector('article.note');
    const mine = await ownPoint(page);
    check('in the student\'s own lecture, a point they added says Your note', mine && mine.mine === 'Your note' && mine.labels === 'Your note' && mine.aligned, mine);
    await go(page, '#/s/sh-abc'); await page.waitForSelector('.shared-bar');
    const sh = await ownPoint(page);
    check('on the shared page, the point the sharer added does not say Your note (it says the classmate added it), and its text lines up with the others', sh && !sh.labels.includes('Your note') && sh.mine === 'Added by the classmate who shared this' && sh.aligned, sh);
    await ctx.close(); }
  { const be = { log: [] }; const { ctx, page } = await open(be, '#/lecture/l2'); await page.waitForSelector('article.note');
    const cp = await ownPoint(page);
    check('in a saved copy of someone else\'s lecture, their added point does not say Your note', cp && cp.mine === '' && !cp.labels.includes('Your note') && cp.aligned, cp);
    await ctx.close(); }

  console.log('\n=== stopping sharing ===');
  { const be = { log: [] }; const { ctx, page } = await open(be, '#/lecture/l1'); await page.waitForSelector('article.note');
    await page.click('.readerhead button[data-act=share]'); await page.waitForSelector('#overlay button:text-is("Make the link")');
    const first = { text: (await page.locator('#overlay').innerText()).replace(/\s+/g, ' '), asked: be.log.filter(x => x === 'POST /lectures/l1/share').length };
    check('Share with class first says what a link does and makes none until Make the link (test of 2026-11-18)', first.asked === 0 && first.text.includes('This makes a link. Nothing is public until you make it.') && first.text.includes('The recording stays private'), first);
    await page.click('#overlay button:text-is("Make the link")'); await page.waitForSelector('#shareUrl');
    const url = await page.inputValue('#shareUrl');
    await page.click('#overlay a.btn.plain'); await page.waitForSelector('.shared-bar');
    const previewed = await page.locator('.readerhead h1').innerText();
    // The link is made already: Share shows it straight away.
    await go(page, '#/lecture/l1'); await page.click('.readerhead button[data-act=share]'); await page.waitForSelector('#shareUrl');
    await page.click('#overlay button:has-text("Stop sharing")'); await page.waitForSelector('#overlay', { state: 'detached' }).catch(() => {});
    const before = be.log.filter(x => x === 'GET /shared/sh-abc').length;
    await go(page, '#/s/sh-abc');
    const after = { asked: be.log.filter(x => x === 'GET /shared/sh-abc').length - before, bar: await page.locator('.shared-bar').count(), text: await page.locator('#main').innerText() };
    check('the share link is the backend\'s, with its own id, and the preview opens it', url === ORIGIN + '/#/s/sh-abc' && previewed === 'Week 1' && be.log.includes('DELETE /lectures/l1/share'), { url, previewed });
    check('after stopping sharing, the old link is asked for again and says it is no longer shared', after.asked === 1 && after.bar === 0 && after.text.includes('This link is no longer shared.'), after);
    await ctx.close(); }

  check('no page errors', errs.length === 0, errs);
  await browser.close();
  const passed = results.filter(Boolean).length;
  console.log(`\n${passed} of ${results.length} checks passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error('SCRIPT ERROR', e.message); process.exit(1); });
