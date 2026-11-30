// Find in your notes (the designer's round of 2026-11-26: #/find and #/find/<course id>, src/pages/Find.tsx), searching
// on the server with GET /search?find=1 (API-CHANGES.md 18); the sample build searches the sample notes the same way
// (src/lib/find.ts).
// Sample data: the way in from the home page (a link under the box, and Enter) and from a course page; the count line,
// results grouped by lecture with the words marked, at most 6 places a lecture and "more in this lecture"; a note, a
// topic and a line of the transcript each open the lecture at that place; Traditional characters finding Simplified
// ones; nothing found; an unknown course; coming back keeps the results; Simplified Chinese; phone width.
// Real-backend mode (fake API by request interception): what is sent (find=1, q, course, the token); the order of
// `lectures` and the sum of their n; a lecture the page does not know is left out; a server error; an older server that
// sends no `lectures`; a late reply for an older query.
// The page is drawn in the look before the Studio redesign (6294826^1): the sidebar, a crumb over the heading, the search
// box (input.search#findq), and a card a lecture with its places as lines (a.seg-line, the time in .ts, the explanation in .zh).
const { chromium, ORIGIN, serve, setConfig } = require('./harness');
const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  -> ' + JSON.stringify(detail)}`); };

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const errs = [];
  const open = async (cfg, route, o = {}) => {
    const ctx = await browser.newContext({ viewport: o.phone ? { width: 375, height: 760 } : { width: 1280, height: 860 } });
    if (cfg) await setConfig(ctx, cfg);
    if (o.lang) await ctx.addInitScript(l => { try { localStorage.setItem('sidenote.lang', l); } catch (e) {} }, o.lang);
    if (route) await ctx.route('**/*', route);
    const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
    await page.goto(ORIGIN + '/#/signin'); await page.fill('input[name=code]', 'abc'); await page.click('form.auth button'); await page.waitForSelector('.side a[href="#/review"]', { state: 'attached' });
    if (!page.url().endsWith('#/home')) await page.goto(ORIGIN + '/#/home');
    await page.waitForSelector('.main input.search');
    return { ctx, page };
  };
  const settle = page => page.waitForTimeout(700);   // the pause before searching (180 ms), the sample reply (200 ms) and some room
  const spy = page => page.evaluate(() => { const api = window.__sidenote.api, f = api.findInNotes; window.__f = []; api.findInNotes = (q, c) => { window.__f.push([q, c || '']); return f.call(api, q, c); }; });
  const res = page => page.evaluate(() => ({ count: (document.querySelector('#findRes > p.num') || {}).textContent || '', groups: [...document.querySelectorAll('#findRes section.card')].map(s => ({ title: s.querySelector('h3').innerText, lines: [...s.querySelectorAll('a.seg-line')].map(a => a.innerText.replace(/\s+/g, ' ').trim()), more: (s.querySelector('[data-act=findmore]') || {}).textContent || '' })),
    marks: [...document.querySelectorAll('#findRes mark')].map(m => m.textContent), text: document.getElementById('findRes').innerText }));

  console.log('=== sample data ===');
  { const { ctx, page } = await open();
    await page.fill('.main input.search', 'opportunity cost');
    const link = await page.locator('[data-act=deepfind]').innerText().catch(() => '');
    check('with text in the home search box, a link leads into the notes and transcripts', link === 'Look inside the notes and transcripts →', link);
    await spy(page); await page.press('.main input.search', 'Enter'); await page.waitForSelector('#findq'); await settle(page);
    const r1 = await res(page), box = { v: await page.inputValue('#findq'), focus: await page.evaluate(() => document.activeElement.id), url: page.url().split('#')[1], h1: await page.innerText('.main h1'), title: await page.title() };
    check('Enter in the home search box opens Find in your notes with the text, the box focused', box.url === '/find' && box.v === 'opportunity cost' && box.focus === 'findq' && box.h1 === 'Find in your notes' && box.title === 'Find in your notes · Halfold', box);
    const g = r1.groups[0] || { lines: [] };
    check('one count line ("11 places in 1 lecture"), one group per lecture with its title marked', r1.count === '11 places in 1 lecture' && r1.groups.length === 1 && g.title === 'Opportunity cost and comparative advantage', r1);
    check('at most 6 places a lecture, the topic first, then the notes, each with its time and kind; "＋ 5 more in this lecture"', g.lines.length === 6 && g.lines[0] === '3:20 Topic Opportunity cost' && g.lines[1].startsWith('4:12 Note The opportunity cost of a choice') && g.more === '＋ 5 more in this lecture', g);
    check('every word found is marked, in any case', r1.marks.length >= 12 && r1.marks.every(m => /^(opportunity|cost)$/i.test(m)), r1.marks);

    // A note: the lecture opens at it, marked
    await page.click('#findRes a.seg-line >> nth=1'); await page.waitForSelector('.pt.found');
    const n1 = await page.evaluate(() => ({ url: location.hash, text: document.querySelector('.pt.found .ptext').innerText, pos: window.__sidenote.state.pos }));
    check('a note opens its lecture at that note, marked, with the recording at its time', n1.url === '#/lecture/econ-w9' && n1.text.startsWith('The opportunity cost of a choice') && n1.pos === 252, n1);
    // Back: the same results, without asking again
    await page.goBack(); await page.waitForSelector('#findRes section.card'); await page.waitForTimeout(300);
    const back = { v: await page.inputValue('#findq'), n: (await res(page)).groups.length, calls: await page.evaluate(() => window.__f.length) };
    check('coming back shows the same results without searching again', back.v === 'opportunity cost' && back.n === 1 && back.calls === 1, back);
    // A topic
    await page.click('#findRes a.seg-line >> nth=0'); await page.waitForSelector('#sec-0');
    await page.waitForTimeout(200);
    const tp = await page.evaluate(() => { const s = document.getElementById('sec-0'), r = s.getBoundingClientRect(); return { open: !s.classList.contains('closed'), top: Math.round(r.top), lit: s.classList.contains('lit') }; });
    check('a topic opens its lecture at that topic, open and brought into view', tp.open && tp.top >= -2 && tp.top < 200 && tp.lit, tp);
    // More in this lecture: the transcript, searched for the same words
    await page.goBack(); await page.waitForSelector('[data-act=findmore]'); await page.click('[data-act=findmore]'); await page.waitForSelector('#trList');
    const mo = await page.evaluate(() => ({ tab: document.querySelector('.tabs button.on').textContent, q: document.querySelector('.main input.search[type=search]').value, lines: document.querySelectorAll('#trList .seg-line').length }));
    check('"more in this lecture" opens its transcript searched for the same words', mo.tab === 'Transcript' && mo.q === 'opportunity cost' && mo.lines === 4, mo);

    // A line of the transcript
    await page.goto(ORIGIN + '/#/find'); await page.waitForSelector('#findq'); await page.fill('#findq', 'LT-A'); await settle(page);
    const r2 = await res(page);
    await page.click('#findRes a.seg-line'); await page.waitForSelector('#trList');
    const sd = await page.evaluate(() => { const h = document.querySelector('#trList .seg-line.hit'), r = h && h.getBoundingClientRect(); return { tab: document.querySelector('.tabs button.on').textContent, id: h && h.id, inView: !!r && r.top >= 0 && r.bottom <= innerHeight }; });
    check('what was said is found too ("Said")', r2.groups.length === 1 && r2.groups[0].lines.length === 1 && r2.groups[0].lines[0].startsWith('0:18 Said Before we start'), r2);
    check('a line of the transcript opens the transcript at that line', sd.tab === 'Transcript' && sd.id === 'seg-18' && sd.inView, sd);

    // Traditional finds Simplified; nothing found
    await page.goto(ORIGIN + '/#/find'); await page.waitForSelector('#findq'); await page.fill('#findq', '機會成本'); await settle(page);
    const r3 = await res(page), tr = await page.locator('#findRes a.seg-line .zh').first().innerText().catch(() => '');
    check('Traditional characters find the Simplified ones; the explanation is shown under the note, with the words marked', r3.count === '5 places in 1 lecture' && r3.groups[0].lines.every(l => / Note /.test(' ' + l)) && tr.includes('機會成本') && r3.marks.includes('機會成本'), { r3, tr });
    await page.fill('#findq', 'zzzz qqqq'); await settle(page);
    check('nothing found: says so and what to try', (await page.innerText('#findRes')).replace(/\s+/g, ' ') === 'Nothing found Try a shorter word, or one the lecturer would have said out loud.');
    await page.fill('#findq', ''); await settle(page);
    check('an empty box says what to type', (await page.innerText('#findRes')) === 'Type a word or two: a concept, a name, something the lecturer said.');

    // From a course page
    await page.goto(ORIGIN + '/#/course/econ1001'); await page.waitForSelector('form:has([data-act=coursefind])');
    await page.fill('form:has([data-act=coursefind]) input[name=q]', 'sunk'); await page.click('[data-act=coursefind]'); await page.waitForSelector('#findRes section.card'); await settle(page);
    const cf = { url: page.url().split('#')[1], meta: (await page.innerText('.main .crumb')).replace(/\s+/g, ' '), sub: await page.innerText('.main h1 + p'), calls: await page.evaluate(() => window.__f.slice(-1)[0]), n: (await res(page)).count, nav: await page.evaluate(() => [...document.querySelectorAll('.side a.n.on')].map(a => a.getAttribute('href')).join()) };
    /* The crumb is the old look's (Home / course / page, as on the review pack); the sidebar lights the course, as the
       course page does. */
    check('a course page has "Find in this course": it opens Find for that course, which says how many lectures it looks through', cf.url === '/find/econ1001' && /^Home \/ ECON 1001 \/ Find in your notes$/.test(cf.meta) && cf.sub === 'Looks through the notes and the transcript of 3 lectures in ECON 1001.' && JSON.stringify(cf.calls) === '["sunk","econ1001"]' && cf.n === '3 places in 1 lecture' && cf.nav === '#/course/econ1001', cf);
    await page.goto(ORIGIN + '/#/find/nope'); await page.waitForSelector('.main .card h3');
    check('an unknown course: "This course does not exist"', (await page.innerText('.main .card h3')) === 'This course does not exist');
    await ctx.close(); }

  { const { ctx, page } = await open(null, null, { lang: 'zh-Hans' });
    await page.goto(ORIGIN + '/#/find'); await page.waitForSelector('#findq'); await page.fill('#findq', 'opportunity cost'); await settle(page);
    const z = { h1: await page.innerText('.main h1'), count: (await res(page)).count, tag: await page.locator('#findRes a.seg-line .tag').first().innerText(), more: (await res(page)).groups[0].more, ph: await page.getAttribute('#findq', 'placeholder') };
    check('Simplified Chinese: the heading, the count, the kinds and "more"', z.h1 === '在笔记里找' && z.count === '1 堂课，共 11 处' && z.tag === '主题' && z.more === '这堂课还有 5 处' && z.ph === '例如：elasticity、midterm、比较优势', z);
    /* The page's own words around the results: the crumb, the sidebar entry (not a bare 找), the heading and the line under
       it, the box's placeholder (its examples are English and Chinese words on purpose), and the "no results" card. */
    await page.fill('#findq', 'zzzz qqqq'); await settle(page);
    const latin = s => /[A-Za-z]/.test(s);
    const zn = { crumb: (await page.innerText('.main .crumb')).replace(/\s+/g, ' '), nav: await page.evaluate(() => (document.querySelector('.side a.n.on') || {}).textContent), h1: await page.innerText('.main h1'), sub: await page.innerText('.main h1 + p'), ph: await page.getAttribute('#findq', 'placeholder'), none: (await page.innerText('#findRes')).replace(/\s+/g, ' ') };
    check('find in zh-Hans: page heading, search box placeholder and "no results" text are Chinese', zn.crumb === '主页 / 在笔记里找' && zn.nav === '在笔记里找' && zn.h1 === '在笔记里找' && /^在全部 \d+ 堂课的笔记和原文里找。$/.test(zn.sub) && zn.ph === '例如：elasticity、midterm、比较优势' && zn.none === '没有找到 换一个短一点的词，或者老师课上会说出口的词。' && ![zn.crumb, zn.nav, zn.h1, zn.sub, zn.none].some(latin), zn);
    await ctx.close(); }

  { const { ctx, page } = await open(null, null, { phone: true });
    await page.goto(ORIGIN + '/#/find'); await page.waitForSelector('#findq'); await page.fill('#findq', 'opportunity cost'); await settle(page);
    const ph = await page.evaluate(() => ({ n: document.querySelectorAll('#findRes a.seg-line').length, wide: document.documentElement.scrollWidth > innerWidth, focus: document.activeElement && document.activeElement.id }));
    check('phone width: the results fit without sideways scrolling', ph.n === 6 && !ph.wide, ph);
    await ctx.close(); }

  console.log('\n=== real backend (fake API) ===');
  const L = (id, title, course = 'c1') => ({ id, course, title, date: 'Tue 10 Nov', duration: 600, status: 'ready' });
  const lectures = [L('l2', 'Week 2 supply'), L('l1', 'Week 1 demand'), L('m1', 'Matrices', 'c2')];
  const detail = { alerts: [], slides: [], quiz: [], flashcards: [], transcript: [{ t: 40, text: 'Supply rises when costs fall.' }, { t: 90, text: 'Ok.' }], sections: [{ title: 'Supply', start: 0, end: 600, points: [{ t: 30, text: 'Supply shifts right when costs fall.', id: 'p1' }] }] };
  const backend = be => async route => {
    const req = route.request(), u = new URL(req.url()), m = req.method(), j = (o, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
    if (!u.pathname.startsWith('/api/')) return serve(route, { USE_MOCK: false });
    const p = u.pathname.slice(4); be.log.push(m + ' ' + p + u.search);
    if (p === '/session') return j({ token: 'tok', user: { name: 'T' } });
    if (p === '/home') return j({ user: { name: 'T' }, courses: [{ id: 'c1', code: 'ECON 1001' }, { id: 'c2', code: 'MATH 2011' }], lectures, upcoming: [], settings: { classLanguage: 'en', zhDefault: false }, features: ['notes2'] });
    if (p === '/search') { be.auth = req.headers()['authorization'] || ''; const q = u.searchParams.get('q');
      if (be.status) return j({ message: 'Search is down for maintenance.' }, be.status);
      if (be.slow && q === be.slow) await new Promise(r => setTimeout(r, 1200));
      return j(be.reply ? be.reply(q, u.searchParams.get('course')) : { results: [], lectures: [] }); }
    if (m === 'GET' && /^\/lectures\/l[12]$/.test(p)) return j({ lecture: lectures.find(x => x.id === p.split('/')[2]), detail });
    return j({ message: 'Not found' }, 404);
  };
  const finds = be => be.log.filter(x => x.startsWith('GET /search'));
  const REPLY = () => ({ results: [
      { lecture: 'l2', kind: 'topic', text: 'Supply', t: 0, section: 0 },
      { lecture: 'l2', kind: 'note', text: 'Supply shifts right when costs fall.', t: 30, section: 0, index: 0, id: 'p1', off: false, mine: false, star: true },
      { lecture: 'l2', kind: 'said', text: 'Supply rises when costs fall.', t: 40 },
      { lecture: 'gone', kind: 'note', text: 'In a lecture the page does not know', t: 5, section: 0, index: 0, off: false, mine: false, star: false },
      { lecture: 'l1', kind: 'note', text: 'Supply and demand meet at the price.', t: null, section: 0, index: 0, off: false, mine: true, star: false }],
    lectures: [{ lecture: 'l2', n: 9 }, { lecture: 'gone', n: 1 }, { lecture: 'l1', n: 1 }] });

  { const be = { log: [], reply: REPLY }; const { ctx, page } = await open({ USE_MOCK: false }, backend(be));
    await page.goto(ORIGIN + '/#/find'); await page.waitForSelector('#findq');
    const sub = await page.innerText('.main h1 + p');
    await page.fill('#findq', 'Supply  costs'); await settle(page);
    const r = await res(page);
    check('sends GET /search?find=1&q= with the token, once typing pauses', JSON.stringify(finds(be)) === '["GET /search?find=1&q=Supply%20costs"]' && be.auth === 'Bearer tok', finds(be));
    check('the page says how many lectures it looks through', sub === 'Looks through the notes and the transcript of all 3 lectures.', sub);
    check('groups in the order of `lectures`, the count adds up their n; a lecture the page does not know is left out', r.count === '10 places in 2 lectures' && r.groups.map(x => x.title).join('|') === 'Week 2 supply|Week 1 demand' && r.groups[0].lines.length === 3 && r.groups[0].more === '＋ 6 more in this lecture' && r.groups[1].lines[0] === 'Your note Supply and demand meet at the price.', r);
    await page.click('#findRes a.seg-line >> nth=2'); await page.waitForSelector('#trList .seg-line.hit');
    check('a line said opens that lecture at that line of its transcript', (await page.getAttribute('#trList .seg-line.hit', 'id')) === 'seg-40' && be.log.includes('GET /lectures/l2'));
    await page.goBack(); await page.waitForSelector('#findRes section.card'); await page.click('#findRes a.seg-line >> nth=1'); await page.waitForSelector('.pt.found');
    check('a note opens at that note (found by its id)', (await page.innerText('.pt.found .ptext')) === 'Supply shifts right when costs fall.');
    await page.goto(ORIGIN + '/#/course/c1'); await page.waitForSelector('form:has([data-act=coursefind])'); await page.fill('form:has([data-act=coursefind]) input[name=q]', 'supply'); await page.press('form:has([data-act=coursefind]) input[name=q]', 'Enter'); await page.waitForSelector('#findRes section.card'); await settle(page);
    check('for one course: &course= is sent', finds(be).slice(-1)[0] === 'GET /search?find=1&q=supply&course=c1', finds(be));
    await ctx.close(); }

  { const be = { log: [], status: 500 }; const { ctx, page } = await open({ USE_MOCK: false }, backend(be));
    await page.goto(ORIGIN + '/#/find'); await page.waitForSelector('#findq'); await page.fill('#findq', 'supply'); await settle(page);
    check('a server error: says the notes could not be searched, with the server\'s words', (await page.innerText('#findRes')).replace(/\s+/g, ' ') === 'The notes could not be searched just now Search is down for maintenance.');
    await ctx.close(); }

  { const be = { log: [], reply: () => ({ results: [{ lecture: 'l1', text: 'Supply and demand meet at the price.', t: 30 }, { lecture: 'l2', text: 'Supply shifts right when costs fall.', t: 30 }, { lecture: 'l1', text: 'Demand slopes down.', t: 60 }] }) };
    const { ctx, page } = await open({ USE_MOCK: false }, backend(be));
    await page.goto(ORIGIN + '/#/find'); await page.waitForSelector('#findq'); await page.fill('#findq', 'supply'); await settle(page);
    const r = await res(page);
    check('an older server (no `lectures`, plain note matches): grouped by lecture in the order of the results', r.count === '3 places in 2 lectures' && r.groups.map(x => x.title).join('|') === 'Week 1 demand|Week 2 supply' && r.groups[0].lines.length === 2, r);
    await ctx.close(); }

  { const be = { log: [], slow: 'old', reply: q => ({ results: [{ lecture: 'l1', kind: 'note', text: q === 'old' ? 'Old answer' : 'New answer', t: 1, section: 0, index: 0, off: false, mine: false, star: false }], lectures: [{ lecture: 'l1', n: 1 }] }) };
    const { ctx, page } = await open({ USE_MOCK: false }, backend(be));
    await page.goto(ORIGIN + '/#/find'); await page.waitForSelector('#findq'); await page.fill('#findq', 'old'); await page.waitForTimeout(400); await page.fill('#findq', 'new'); await page.waitForTimeout(1600);
    const r = await res(page);
    check('a late reply for an older query does not replace the newer one', r.groups[0] && r.groups[0].lines[0] === '0:01 Note New answer' && finds(be).length === 2, { r, f: finds(be) });
    await ctx.close(); }

  check('no page errors', errs.length === 0, errs);
  await browser.close();
  console.log(`\n${results.filter(Boolean).length} of ${results.length} checks passed`);
})().catch(e => { console.error('SCRIPT ERROR', String(e.message).slice(0, 1200)); process.exit(1); });
