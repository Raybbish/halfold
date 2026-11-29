// Review across lectures (from the designer's halfold.html, 2026-11-24; the Studio layout of 2026-11-25): "Review" in the
// top navigation with the number of flashcards not known yet (.nav a[href="#/review"] .ct, from GET /home reviewCount),
// and the same number on the home page's study desk (aside .sheet, "Open the flashcards →"); #/review ("Today's review")
// goes through them (GET /review) one at a time on a .flash card, with "N to go": Space flips, the right arrow /
// "I know this ✓" marks it known (PUT /lectures/:id/cards/known), the down arrow / "Again later" leaves it. The end
// (.sheet.result) says how many were known and can go through the rest again. A card known on a lecture page is one
// fewer; one known in Review shows as known on its lecture. Chinese. Real-backend mode by request interception, and the
// sample build.
const { chromium, ORIGIN, serve, setConfig } = require('./harness');
const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  -> ' + JSON.stringify(detail)}`); };

const CARDS = { l1: [{ q: 'What is opportunity cost?', a: 'The next best alternative given up.' }, { q: 'What is a sunk cost?', a: 'A cost already paid.' }], l2: [{ q: 'What does the PPF show?', a: 'The most two goods can be made.' }] };
const TITLE = { l1: 'Week 9', l2: 'Week 8' };

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const errs = [];
  /* The fake server keeps what is known: be.known = {l1: [..], l2: [..]}. be.putStatus: what PUT cards/known answers. */
  async function open(be, o = {}) {
    const ctx = await browser.newContext({ viewport: { width: o.width || 1280, height: 800 } });
    if (o.lang) await ctx.addInitScript(l => { try { localStorage.setItem('sidenote.lang', l); } catch (e) {} }, o.lang);
    const cfg = { USE_MOCK: false, POLL_MS: 100 };
    await setConfig(ctx, cfg);
    const left = () => Object.keys(CARDS).flatMap(id => CARDS[id].map((c, index) => ({ lectureId: id, lecture: TITLE[id], index, ...c })).filter(c => !(be.known[id] || []).includes(c.index)));
    await ctx.route('**/*', route => {
      const req = route.request(), u = new URL(req.url()), m = req.method(), j = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
      if (!u.pathname.startsWith('/api/')) return serve(route, cfg);
      const p = u.pathname.slice(4); be.log.push(m + ' ' + p);
      if (p === '/session') return j({ token: 't', user: { name: 'Jasper' } });
      if (p === '/home') return j({ user: { name: 'Jasper' }, courses: [{ id: 'c1', code: 'ECON 1001', name: 'Micro' }], lectures: ['l1', 'l2'].map(id => ({ id, course: 'c1', title: TITLE[id], date: 'Tue 10 Nov', duration: 300, status: 'ready' })), upcoming: [], settings: { classLanguage: 'en', zhDefault: false },
        week: { lectures: 2, known: 0, quiz: 0, days: [1, 0, 0, 0, 0] }, ...(be.noCount ? {} : { reviewCount: left().length }) });
      if (m === 'GET' && p === '/review') return j({ cards: left() });
      const known = /^\/lectures\/(l\d)\/cards\/known$/.exec(p);
      if (m === 'PUT' && known) { const b = JSON.parse(req.postData()); be.puts.push([known[1], b]); if (be.putStatus) return j({ message: 'This flashcard is no longer there. Open the lecture again to see its cards.' }, be.putStatus);
        const k = new Set(be.known[known[1]] || []); if (b.known) k.add(b.index); else k.delete(b.index); be.known[known[1]] = [...k]; return route.fulfill({ status: 204, body: '' }); }
      const prog = /^\/lectures\/(l\d)\/progress$/.exec(p);
      if (m === 'PUT' && prog) { be.known[prog[1]] = JSON.parse(req.postData()).known; return route.fulfill({ status: 204, body: '' }); }
      const lec = /^\/lectures\/(l\d)$/.exec(p);
      if (m === 'GET' && lec) return j({ lecture: { id: lec[1], course: 'c1', title: TITLE[lec[1]], date: 'Tue 10 Nov', duration: 300, status: 'ready' },
        detail: { alerts: [], sections: [{ title: 'T', start: 0, end: 300, points: [{ t: 10, text: 'A point.' }] }], slides: [], transcript: [], flashcards: CARDS[lec[1]], quiz: [], progress: { known: be.known[lec[1]] || [] } } });
      return j({ message: 'Not found' }, 404);
    });
    const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
    await page.goto(ORIGIN + '/#/signin'); await page.fill('input[name=code]', 'abc'); await page.click('form.auth button'); await page.waitForSelector('.nav a[href="#/review"]');
    return { ctx, page };
  }
  /* Review in the top navigation: its label and the number after it ("Review 3"; "Review" without a number). */
  const side = page => page.evaluate(() => { const a = document.querySelector('.nav a[href="#/review"]'); return a ? [...a.childNodes].map(n => n.textContent.trim()).filter(Boolean).join(' ') : ''; }).catch(() => '');
  /* The study desk on the home page (the first sheet of the right column): its line about the cards to go over. */
  const desk = 'aside.stack > .sheet';
  const homeCard = page => page.locator(desk + ' > p:not(.sub)').first().innerText().then(x => x.replace(/\s+/g, ' ')).catch(() => '');
  const goHome = async page => { await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForSelector(desk); };
  const main = page => page.locator('#main').innerText().then(x => x.replace(/\s+/g, ' ')).catch(() => '');
  const goReview = async page => { await page.evaluate(() => { location.hash = '#/review'; }); await page.waitForSelector('#main .flash[data-act=rvflip], #main .narrow > .sheet h2'); await page.waitForTimeout(150); };
  /* How many cards are left in this round, beside the card ("3 to go"). */
  const counter = page => page.locator('#main .narrow > .split .sub').innerText().catch(() => '');
  const face = page => page.evaluate(() => { const f = document.querySelector('.flash[data-act=rvflip]'); return f ? f.querySelector('.meta').textContent + ': ' + f.querySelector('strong').textContent : ''; });

  { const be = { log: [], puts: [], known: {} }; const { ctx, page } = await open(be);
    await goHome(page);
    const card = await homeCard(page), sb = await side(page), link = await page.locator(desk + ' a[data-act=review][href="#/review"]').innerText().catch(() => '');
    check('home: the study desk says how many cards there are to go over and opens Review; the top bar has Review with the number', card === '3 cards to go over' && link === 'Open the flashcards →' && sb === 'Review 3', { card, link, sb });
    await page.click(desk + ' a[data-act=review]'); await page.waitForSelector('.flash[data-act=rvflip]');
    let t = await main(page);
    check('#/review: the first card, "3 to go", where it is from, and the keys', be.log.includes('GET /review') && t.includes("Today's review") && await counter(page) === '3 to go' && await face(page) === 'Question: What is opportunity cost?' && t.includes('From Week 9') && t.includes('Space flips the card. Right arrow: I know this. Down arrow: again later.'), t);
    check('the top bar marks Review as the page on screen', await page.locator('.nav a[href="#/review"][aria-current=page]').count() === 1 && await page.locator('.nav a[aria-current=page]').count() === 1);
    await page.keyboard.press('Space'); await page.waitForTimeout(150);
    check('Space flips the card', await face(page) === 'Answer: The next best alternative given up.', await face(page));
    await page.keyboard.press('ArrowRight'); await page.waitForTimeout(300);
    check('the right arrow: known on its lecture (PUT /lectures/:id/cards/known {index, known: true}); the next card, unflipped; the top bar counts one fewer', JSON.stringify(be.puts) === '[["l1",{"index":0,"known":true}]]' && await counter(page) === '2 to go' && await face(page) === 'Question: What is a sunk cost?' && await side(page) === 'Review 2', { puts: be.puts, face: await face(page), side: await side(page) });
    await page.keyboard.press('ArrowDown'); await page.waitForTimeout(200);
    check('the down arrow: again later, nothing sent', be.puts.length === 1 && await counter(page) === '1 to go' && (await main(page)).includes('From Week 8'));
    await page.click('[data-act=rvknow]'); await page.waitForSelector('.sheet.result');
    t = await main(page);
    check('the end: how many were known, the rest come back, go through the rest again', t.includes('This round is done.') && t.includes('2 of 3 marked as known') && t.includes('The rest come back the next time you open Review.') && await page.locator('.result [data-act=rvagain]:text-is("Go through the rest again →")').count() === 1 && be.puts.length === 2, t);
    const gets = be.log.filter(x => x === 'GET /review').length;
    await page.click('.result [data-act=rvagain]'); await page.waitForSelector('.flash[data-act=rvflip]');
    check('going through the rest again asks the server again: only the card left', be.log.filter(x => x === 'GET /review').length === gets + 1 && await counter(page) === '1 to go' && await face(page) === 'Question: What is a sunk cost?');
    await page.click('[data-act=rvknow]'); await page.waitForSelector('.sheet.result');
    t = await main(page);
    check('all known: "Nothing left to review", and home', t.includes('1 of 1 marked as known') && t.includes('Nothing left to review. Record another lecture to get more.') && await page.locator('.result button').count() === 0 && await page.locator('.result a[href="#/home"]').count() === 1, t);
    await goHome(page);
    check('home afterwards: "No cards waiting"', (await homeCard(page)) === 'No cards waiting' && await side(page) === 'Review', { card: await homeCard(page), side: await side(page) });
    await page.evaluate(() => { location.hash = '#/review'; }); await page.waitForSelector('#main .narrow > .sheet h2');
    check('nothing to review: "No cards to review"', (await main(page)).includes('No cards to review') && (await main(page)).includes('Flashcards from your lectures collect here until you mark them as known.'));
    await ctx.close(); }

  /* The lecture page and Review agree. */
  { const be = { log: [], puts: [], known: {} }; const { ctx, page } = await open(be);
    await page.evaluate(() => { location.hash = '#/lecture/l1'; }); await page.waitForSelector('.tabs');
    await page.click('.tabs [role=tab]:has-text("Flashcards")'); await page.waitForSelector('.flash[data-act=flip]');
    await page.click('[data-act=know]'); await page.waitForTimeout(200);
    check('"I know this" on a lecture page: one fewer in the top bar', await side(page) === 'Review 2', await side(page));
    await page.click('[data-act=know]'); await page.waitForTimeout(200);
    await page.click('[data-act=know]'); await page.waitForTimeout(200);   // the first card again: already known, not one fewer
    check('a card already known does not count twice', await side(page) === 'Review 1', await side(page));
    await goReview(page);
    check('Review then has only the other lecture\'s card', await counter(page) === '1 to go' && (await main(page)).includes('From Week 8'));
    await page.evaluate(() => { location.hash = '#/lecture/l2'; }); await page.waitForSelector('.tabs');
    await goReview(page); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(200);
    await page.evaluate(() => { location.hash = '#/lecture/l2'; }); await page.waitForSelector('.tabs');
    await page.click('.tabs [role=tab]:has-text("Flashcards")'); await page.waitForSelector('.flash[data-act=flip]');
    const knownLine = await page.locator('#main .narrow > .split .sub').innerText().catch(() => '');
    check('a card known in Review shows as known on its lecture (opened earlier in this visit)', knownLine === '1 of 1 known', knownLine);
    await ctx.close(); }

  { const be = { log: [], puts: [], known: {}, putStatus: 404 }; const { ctx, page } = await open(be);
    await goReview(page); await page.click('[data-act=rvknow]'); await page.waitForSelector('.toast.bad', { timeout: 3000 }).catch(() => {});
    const msg = await page.locator('.toast.bad').innerText().catch(() => '');
    check('a card the server no longer has: its message, in red; the review goes on', msg === 'This flashcard is no longer there. Open the lecture again to see its cards.' && await counter(page) === '2 to go', msg);
    await ctx.close(); }

  { const be = { log: [], puts: [], known: {}, noCount: true }; const { ctx, page } = await open(be);
    await goHome(page);
    check('a server that sends no reviewCount: "Go over your flashcards", no number in the top bar', (await homeCard(page)) === 'Go over your flashcards' && await side(page) === 'Review', { card: await homeCard(page), side: await side(page) });
    await ctx.close(); }

  { const be = { log: [], puts: [], known: {} }; const { ctx, page } = await open(be, { lang: 'zh-Hant' });
    await goHome(page);
    const card = (await page.locator(desk).innerText()).replace(/\s+/g, ' '), sb = await side(page);
    await goReview(page);
    const t1 = await main(page), n1 = await counter(page);
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowDown'); await page.waitForSelector('.sheet.result');
    const t2 = await main(page);
    check('Traditional: the study desk, the top bar, the page and the end', card.includes('課後溫習') && card.includes('3 張閃卡待溫習') && card.includes('翻開閃卡 →') && sb === '溫習 3' && t1.includes('今日溫習') && n1 === '還有 3 張待溫習' && t1.includes('來自 Week 9') && t1.includes('稍後再看') && t1.includes('記住了 ✓') && t2.includes('這一輪溫習完了。') && t2.includes('已記得 2／3 張') && t2.includes('再看一輪 →'), { card, sb, n1, t1: t1.slice(0, 300), t2: t2.slice(0, 200) });
    await page.evaluate(() => window.__sidenote.setLang('zh-Hans')); await page.waitForTimeout(200);
    const t3 = await main(page);
    /* Simplified: the design's own wording (zhNew.ts), and the older table converted (「」 as “”). */
    check('Simplified: the end', t3.includes('今日复习') && t3.includes('这一轮复习完了。') && t3.includes('已记得 2／3 张') && t3.includes('再看一轮 →') && t3.includes('剩下的，下次打开“复习”时再出现。'), t3.slice(0, 300));
    await ctx.close(); }

  /* The sample build: the sample lecture's six cards. Its home data has no reviewCount (tests/api-parity.js keeps it as
     sidenote.html gave it), so the number appears once Review has counted the cards. */
  { const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
    await page.goto(ORIGIN + '/#/signin'); await page.fill('input[name=code]', 'abc'); await page.click('form.auth button'); await page.waitForSelector('.nav a[href="#/review"]');
    await goHome(page);
    const card = await homeCard(page);
    await goReview(page); const six = await counter(page); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(200);
    await goHome(page);
    check('sample build: Review has the sample lecture\'s six cards', six === '6 to go', six);
    check('sample build: "Go over your flashcards" at first; Review finds the six cards, and one known leaves five', card === 'Go over your flashcards' && await side(page) === 'Review 5' && (await homeCard(page)) === '5 cards to go over', { card, side: await side(page), now: await homeCard(page) });
    await ctx.close(); }

  /* A phone: the same top bar (Review with its number); the study desk leads to Review, which fits. */
  { const be = { log: [], puts: [], known: {} }; const { ctx, page } = await open(be, { width: 390 });
    await goHome(page);
    const sb = await side(page);
    await page.click(desk + ' a[data-act=review]'); await page.waitForSelector('.flash[data-act=rvflip]');
    const w = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    check('on a phone the study desk opens Review, with no sideways scrolling; the top bar has Review with the number', w && sb === 'Review 3', { w, sb });
    await ctx.close(); }

  check('no page errors', errs.length === 0, errs);
  await browser.close();
  const n = results.filter(Boolean).length; console.log(`\n${n} of ${results.length} checks passed`); process.exit(n === results.length ? 0 : 1);
})().catch(e => { console.error('SCRIPT ERROR', String(e.message).slice(0, 1200)); process.exit(1); });
