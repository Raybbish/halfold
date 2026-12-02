// Editing notes in place (the designer's round of 2026-11-26, src/features/notes/edit.ts), on when GET /home lists
// "notes2" in features (API-CHANGES.md 17). Two fake servers, by request interception:
//   - "notes2": does what our server does, and checks every request: the fields allowed for each call (anything else is
//     a 400, logged), and the point each change names, by id or by place, against `expect` (the first 60 characters of
//     its text). A 409 the test did not ask for is a failure: it proves the page always works out the right place.
//   - "basic": a server without features. Only the three old note calls and their old fields: Edit notes still opens
//     the dialogs, nothing is starred or moved, and no new field is sent.
// Covered: typing into a note and leaving it, Enter for a new note below (with its place), Backspace and Escape, delete
// with Undo (held back, sent before the next change), star and "Only my key points", moving down into the next topic,
// the Chinese explanation, Restore the original, the topic title, a line of "In short", the lecture title, flashcards
// (made from a note with its time, edited, deleted), class notes typed while recording (on the recording page, and "Put
// it in my notes" on the lecture), a note being typed surviving a redraw, a change made on another device (409: the
// notes are loaded again), a failed request tried again, a phone (Edit notes starts off, the star still works), the
// shared page (no stars), the Chinese interface. The page is the lecture page before the Studio redesign (6294826^1): a
// note is a .pt row (data-note with notes2) with its text in .ptext, its star (.keystar) and its tools (.pt-acts, .ts
// buttons); none of the Studio design's classes are used under the notes (STUDIO_ONLY below).
const { chromium, ORIGIN, serve, setConfig } = require('./harness');
const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  -> ' + JSON.stringify(detail)}`); };

const DETAIL = () => ({
  summary: ['Opportunity cost is what you give up.', 'Comparative advantage decides who makes what.'],
  marks: [{ t: 95, kind: 'important' }, { t: 130, kind: 'note', text: 'Ask about the PPF slope' }],
  alerts: [], slides: [], quiz: [],
  transcript: [{ t: 10, text: 'Today we talk about cost.' }, { t: 60, text: 'Sunk costs are gone.' }, { t: 100, text: 'The PPF slope is the opportunity cost.' }, { t: 200, text: 'Trade comes from comparative advantage.' }],
  flashcards: [{ q: 'What is opportunity cost?', a: 'The next best thing given up.' }],
  sections: [
    { title: 'Opportunity cost', start: 0, end: 150, points: [
      { id: 'a1', t: 20, text: 'Opportunity cost is the value of the next best alternative.', zhHans: '机会成本是次佳选择的价值。', zhHant: '機會成本是次佳選擇的價值。' },
      { id: 'a2', t: 60, text: 'Sunk costs do not count.' },
      { t: 100, text: 'The slope of the PPF is the opportunity cost.' } ] },   // no id: written before notes2, found by its place and expect
    { title: 'Comparative advantage', start: 150, end: 300, points: [
      { id: 'b1', t: 160, text: 'Lower opportunity cost means comparative advantage.' },
      { id: 'b2', t: 220, text: 'Both sides gain from trade.' } ] }]
});
/* The classes the Studio redesign brought (classes of git show 6294826:src/styles.css that git show 6294826^1:src/styles.css
   does not have), written out because CI checks out one commit only. */
const STUDIO_ONLY = ['act', 'acts', 'addnote', 'answer', 'artframe', 'artlabel', 'audiences', 'between', 'big', 'bigtime', 'brand', 'calm', 'caption', 'cf', 'check', 'clk', 'courselinks', 'danger', 'dates', 'demo', 'ed', 'edhint', 'edmark', 'empty', 'endline', 'faq', 'findbox', 'flash', 'flashin', 'form', 'foundline', 'foundtr', 'frequent', 'ft', 'grid', 'hd', 'hide-m', 'hot', 'html', 'inputspread', 'item', 'jumpnav', 'key', 'labels', 'labeltext', 'lede', 'lessondata', 'lessonindex', 'lessonlab', 'lessonspread', 'light', 'lined', 'linkrow', 'livenotes', 'long', 'markline', 'menu', 'meta', 'mine', 'minislide', 'mode', 'modes', 'narrow', 'nav', 'nextstep', 'nfoot', 'nleft', 'note', 'notegrid', 'notice', 'now', 'optrow', 'opts', 'org', 'page', 'panel', 'pdf', 'pricecard', 'pricegrid', 'promo-bar', 'quicknote', 'quiet', 'readerhead', 'recdot', 'refline', 'row', 'rowarrow', 'sampleanswers', 'samplecontent', 'samplemodes', 'samplestamp', 'savestate', 'say', 'searchfield', 'sec-e', 'section', 'sectionhead', 'sectionline', 'sheet', 'skip', 'split', 'srclink', 'stack', 'stamp', 'star', 'sub', 'sw', 'text', 'thin', 'three', 'ticks', 'tight', 'two', 'twocol', 'usage', 'usecases', 'w3', 'warn', 'wide', 'word', 'workspacehead'];
/* Every class on the lecture title and on everything below the tabs (the notes, or the tab on screen), with the classes the
   page's own stylesheet defines; and the buttons that are not one of the old lecture page's kinds (.ts, .btn, the topic's
   .sec-t, a .chip, the flashcard's .flip, the player's .pp and .pb, 繁 / 简), and how many tool rows of notes can be seen. */
const classesUnderNotes = page => page.evaluate(studio => {
  const defined = new Set(), walk = rs => { for (const r of rs) { if (r.selectorText) (r.selectorText.match(/\.[A-Za-z_][\w-]*/g) || []).forEach(c => defined.add(c.slice(1))); if (r.cssRules) walk(r.cssRules); } };
  for (const sh of document.styleSheets) { try { walk(sh.cssRules); } catch (e) {} }
  const els = [document.querySelector('.page-h h1')]; for (let n = document.querySelector('.tabs').nextElementSibling; n; n = n.nextElementSibling) els.push(n, ...n.querySelectorAll('*'));
  const used = new Set(); els.forEach(el => el && el.classList.forEach(c => used.add(c)));
  const seen = el => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  return { undefinedHere: [...used].filter(c => !defined.has(c)), studio: [...used].filter(c => studio.includes(c)),
    otherButtons: els.filter(el => el && el.tagName === 'BUTTON' && !/(^| )(ts|btn|sec-t|chip|flip|pp|pb)( |$)/.test(el.className) && !el.closest('.seg2')).map(b => b.outerHTML.slice(0, 80)),
    toolRows: [...document.querySelectorAll('.pt[data-note] .pt-acts')].filter(seen).length, n: used.size };
}, STUDIO_ONLY);
const LEC = { id: 'l1', course: 'c1', title: 'Week 9 notes', date: 'Tue 10 Nov', duration: 300, status: 'ready', shareUrl: null };

const ALLOW = {
  basic: { 'PATCH /points': ['section', 'index', 'text'], 'POST /points': ['section', 'text'], 'DELETE /points': ['section', 'index'], 'PATCH /lecture': ['title', 'course'] },
  notes2: { 'PATCH /points': ['section', 'index', 'text', 'star', 'tr', 'expect', 'id'], 'POST /points': ['section', 'text', 'index', 't', 'slide'], 'DELETE /points': ['section', 'index', 'expect', 'id'],
    'POST /points/move': ['section', 'index', 'toSection', 'toIndex', 'expect', 'id'], 'PATCH /sections': ['section', 'title'], 'PATCH /lecture': ['title', 'course', 'summary'],
    'POST /cards': ['q', 'a', 't'], 'PATCH /cards': ['index', 'q', 'a'], 'DELETE /cards': ['index'], 'POST /marks': ['t', 'kind', 'text'] }
};

function backend(kind) {
  const be = { kind, log: [], bodies: [], bad: [], conflicts: 0, d: DETAIL(), lec: { ...LEC }, seq: 0, fail: 0, getLecture: 0 };
  const where = b => { const d = be.d;
    if (b.id != null) { for (let si = 0; si < d.sections.length; si++) { const pi = d.sections[si].points.findIndex(p => p.id === b.id); if (pi >= 0) return { si, pi }; } return null; }
    return d.sections[b.section] && d.sections[b.section].points[b.index] ? { si: b.section, pi: b.index } : null; };
  const findP = b => { const at = where(b); if (!at) return null; const p = be.d.sections[at.si].points[at.pi];
    if (b.expect !== undefined && p.text.slice(0, 60) !== String(b.expect).slice(0, 60)) return null; return { ...at, p }; };
  be.handle = async route => {
    const req = route.request(), u = new URL(req.url()), m = req.method(), j = (o, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
    const none = () => route.fulfill({ status: 204, body: '' });
    if (!u.pathname.startsWith('/api/')) return serve(route, { USE_MOCK: false });
    const p = u.pathname.slice(4), b = req.postData() ? JSON.parse(req.postData()) : {};
    const call = m + ' ' + p.replace(/^\/lectures\/l1$/, '/lecture').replace(/^\/lectures\/l1/, '');
    be.log.push(call); if (m !== 'GET') be.bodies.push({ call, b });
    const allowed = ALLOW[kind][call];
    if (allowed) { const extra = Object.keys(b).filter(k => !allowed.includes(k)); if (extra.length) { be.bad.push(call + ' sent ' + extra.join()); return j({ message: 'Unknown field' }, 400); } }
    if (be.fail && m !== 'GET') { be.fail--; return route.abort('failed'); }
    if (p === '/session') return j({ token: 'tok', user: { name: 'Ann' } });
    if (p === '/home') return j({ user: { name: 'Ann' }, courses: [{ id: 'c1', code: 'ECON 1001', name: 'Micro' }], lectures: [be.lec], upcoming: [], settings: { classLanguage: 'en', zhDefault: true }, reviewCount: 1, ...(kind === 'notes2' ? { features: ['notes2'] } : {}) });
    if (m === 'GET' && p === '/lectures/l1') { be.getLecture++; return j({ lecture: be.lec, detail: be.d }); }
    if (m === 'GET' && p === '/shared/s1') { const d = JSON.parse(JSON.stringify(be.d)); d.sections.forEach(s => s.points.forEach(x => { delete x.star; delete x.edited; delete x.orig; })); delete d.marks; return j({ lecture: { ...be.lec, id: 's1' }, course: { id: 'c1', code: 'ECON 1001' }, detail: d, sharedBy: 'Ann' }); }
    if (call === 'PUT /progress' || call === 'PUT /settings') return none();
    if (call === 'POST /marks') return none();
    if (!allowed) return j({ message: 'Not found' }, 404);
    if (kind === 'notes2' && /^(PATCH|DELETE) \/points$|^POST \/points\/move$/.test(call) && b.expect === undefined) be.bad.push(call + ' without expect');
    const conflict = () => { be.conflicts++; return j({ message: 'These notes were changed somewhere else, so this change was not saved. Open the lecture again to see the latest notes.' }, 409); };
    if (call === 'PATCH /points') { const f = findP(b); if (!f) return conflict(); const x = f.p;
      const given = ['text', 'star', 'tr'].filter(k => b[k] !== undefined); if (given.length !== 1) { be.bad.push('PATCH /points with ' + given.join()); return j({ message: 'Change one thing at a time.' }, 400); }
      if (b.text !== undefined && b.text !== x.text) { if (!x.mine) { if (x.orig == null) x.orig = x.text; if (b.text === x.orig) { delete x.orig; delete x.edited; } else x.edited = true; } x.text = b.text; if (x.zhHans) { x.zhHans = '（新解释）' + b.text; x.zhHant = '（新解釋）' + b.text; } }
      if (b.star !== undefined) { if (b.star) x.star = true; else delete x.star; }
      if (b.tr !== undefined) { delete x.zh; x.zhHant = b.tr; x.zhHans = b.tr; }
      return j(x); }
    if (call === 'POST /points') { const s = be.d.sections[b.section]; if (!s) return conflict(); const at = b.index == null ? s.points.length : b.index; if (at > s.points.length) return conflict();
      const x = { t: b.t == null ? null : b.t, text: b.text, mine: true, off: false, slide: b.slide == null ? null : b.slide, id: 'n' + (++be.seq) }; s.points.splice(at, 0, x); return j(x); }
    if (call === 'DELETE /points') { const f = findP(b); if (!f) return conflict(); be.d.sections[f.si].points.splice(f.pi, 1); return none(); }
    if (call === 'POST /points/move') { const f = findP(b); if (!f) return conflict(); const to = be.d.sections[b.toSection]; be.d.sections[f.si].points.splice(f.pi, 1); if (!to || b.toIndex > to.points.length) return conflict(); to.points.splice(b.toIndex, 0, f.p); return none(); }
    if (call === 'PATCH /sections') { be.d.sections[b.section].title = b.title; return none(); }
    if (call === 'PATCH /lecture') { if (b.title) be.lec.title = b.title; if (b.summary) be.d.summary = b.summary; return none(); }
    if (call === 'POST /cards') { const c = { q: b.q, a: b.a, ...(b.t != null ? { t: b.t } : {}) }; be.d.flashcards.push(c); return j(c); }
    if (call === 'PATCH /cards') { const c = be.d.flashcards[b.index]; if (!c) return j({ message: 'No card' }, 404); Object.assign(c, { q: b.q, a: b.a }); return j(c); }
    if (call === 'DELETE /cards') { be.d.flashcards.splice(b.index, 1); return none(); }
    return j({ message: 'Not found' }, 404);
  };
  return be;
}

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--no-sandbox'] });
  const errs = [];
  async function open(be, o = {}) {
    const ctx = await browser.newContext({ viewport: o.phone ? { width: 390, height: 800 } : { width: 1280, height: 900 }, permissions: ['microphone'], ...(o.phone ? { isMobile: true, hasTouch: true } : {}) });
    await setConfig(ctx, { USE_MOCK: false });
    if (o.lang) await ctx.addInitScript(l => { try { localStorage.setItem('sidenote.lang', l); } catch (e) {} }, o.lang);
    await ctx.route('**/*', be.handle);
    const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
    await page.goto(ORIGIN + '/#/signin'); await page.fill('input[name=code]', 'abc'); await page.click('form.auth button'); await page.waitForSelector('.side a[href="#/review"]', { state: 'attached' });
    await page.evaluate(h => { location.hash = h; }, o.at || '#/lecture/l1'); await page.waitForSelector(o.wait || 'section.nsec');
    return { ctx, page };
  }
  const say = (page, k) => page.locator('#pt-' + k + ' .ptext');
  /* The caret at the end of a piece of text edited in place, as a click there would leave it. */
  const focusEnd = (page, sel) => page.evaluate(s => { const el = document.querySelector(s); el.focus(); const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const g = getSelection(); g.removeAllRanges(); g.addRange(r); }, sel);
  const leave = page => page.evaluate(() => document.activeElement && document.activeElement.blur());
  const saved = page => page.waitForFunction(() => { const s = document.getElementById('saveState'); return s && s.textContent === 'All changes saved'; }, null, { timeout: 8000 }).then(() => true, () => false);
  const bodies = (be, call) => be.bodies.filter(x => x.call === call).map(x => x.b);
  const last = (be, call) => bodies(be, call).slice(-1)[0];
  const texts = page => page.locator('section.nsec').evaluateAll(ss => ss.map(s => [...s.querySelectorAll('.pt .ptext')].map(p => p.innerText)));
  const toasts = page => page.locator('.toast').allInnerTexts().catch(() => []);

  /* ---------- notes2: the student's own lecture ---------- */
  { const be = backend('notes2'); const { ctx, page } = await open(be);
    const first = await page.evaluate(() => ({ edit: document.querySelector('.tools input[name=edit]').checked, stars: document.querySelectorAll('.pt button.keystar').length, editable: document.querySelectorAll('.pt .ptext[contenteditable]').length,
      dialogs: document.querySelectorAll('.pt-acts.on').length, hint: (document.querySelector('.hint') || {}).textContent || '', title: !!document.querySelector('.page-h h1[data-ed=t]'), topic: document.querySelectorAll('.nsec h3 [data-ed]').length, sum: document.querySelectorAll('.sum li [data-ed]').length }));
    check('with notes2 and a mouse, Edit notes starts on: every note is editable in place, with a star, and no dialog buttons', first.edit && first.stars === 5 && first.editable === 5 && first.dialogs === 0 && first.title && first.topic === 2 && first.sum === 2, first);
    check('the hint says how editing in place works until the first change is saved', first.hint === 'Click any note to change it. Enter adds a note below it. The star marks a key point. Changes save by themselves.', first.hint);

    // Type into a note and leave it
    await focusEnd(page, '#pt-0-1 .ptext'); await page.keyboard.type(' Ever.');
    const tools = await page.evaluate(() => { const a = document.querySelector('#pt-0-1'); return { cur: a.classList.contains('cur'), acts: [...a.querySelectorAll('.pt-acts button')].map(b => b.textContent) }; });
    await page.mouse.move(0, 0); const look = await classesUnderNotes(page);   // the pointer away from the notes: hovering a note also shows its tools
    await leave(page); const ok1 = await saved(page);
    const e1 = last(be, 'PATCH /points');
    check('the note being edited shows its tools: Make a flashcard, Move up, Move down, Delete', tools.cur && tools.acts.join('|') === 'Make a flashcard|Move up|Move down|Delete', tools);
    check('leaving the note saves it: PATCH /points with the text, its place, expect (the text it had) and its id', ok1 && JSON.stringify(e1) === JSON.stringify({ section: 0, index: 1, text: 'Sunk costs do not count. Ever.', id: 'a2', expect: 'Sunk costs do not count.' }), e1);
    /* The note's buttons are not replaced the moment it is left (the reader may be clicking one): Restore the original
       comes with the next draw. */
    const mk0 = await page.evaluate(() => document.querySelector('#pt-0-1 [data-edmark]').textContent);
    await page.evaluate(() => window.__sidenote.bump());
    const mk = await page.evaluate(() => ({ mark: document.querySelector('#pt-0-1 [data-edmark]').textContent, restore: [...document.querySelectorAll('#pt-0-1 .pt-acts button')].some(b => b.textContent === 'Restore the original') }));
    check('an edited note says "Edited by you" at once, and offers Restore the original', mk0 === 'Edited by you' && mk.mark === 'Edited by you' && mk.restore, { mk0, mk });

    // A note without an id is found by its place and expect; a long text sends its first 60 characters
    await focusEnd(page, '#pt-0-2 .ptext'); await page.keyboard.type(' It is how much of one good you give up to make one more of the other.'); await leave(page); await saved(page);
    const e2 = last(be, 'PATCH /points');
    check('a note written before notes2 (no id) is sent by place with expect only; expect is at most 60 characters', e2 && e2.id === undefined && e2.expect === 'The slope of the PPF is the opportunity cost.' && be.d.sections[0].points[2].text.length > 60, e2);
    await focusEnd(page, '#pt-0-2 .ptext'); await page.keyboard.type('!'); await leave(page); await saved(page);
    const e3 = last(be, 'PATCH /points');
    check('the next change of that note sends the first 60 characters of what it has now', e3 && e3.expect === be.d.sections[0].points[2].text.slice(0, -1).slice(0, 60) && e3.expect.length === 60, e3);

    // Enter: a new note below this one; typing and Enter again saves it with its place
    await focusEnd(page, '#pt-1-0 .ptext'); await page.keyboard.press('Enter');
    const fresh = await page.evaluate(() => { const a = document.activeElement; return { ph: a.getAttribute('data-ph'), id: a.closest('.pt').id, empty: a.textContent === '' }; });
    await page.keyboard.type('My own example: Ann bakes, Ben paints.'); await page.keyboard.press('Enter');
    const after = await page.evaluate(() => document.activeElement && document.activeElement.closest('.pt') && document.activeElement.closest('.pt').id);
    await page.keyboard.press('Escape'); await saved(page);
    const add = last(be, 'POST /points');
    check('Enter at the end of a note opens an empty note right below it, with a prompt', fresh.id === 'pt-1-1' && fresh.empty && fresh.ph === 'Write your note. Enter saves it.', fresh);
    check('Enter in the new note saves it: POST /points with the text and its index (no time while nothing plays)', JSON.stringify(add) === JSON.stringify({ section: 1, text: 'My own example: Ann bakes, Ben paints.', index: 1 }) && be.d.sections[1].points[1].text === 'My own example: Ann bakes, Ben paints.', add);
    check('…and starts the next one below it; Escape there takes the empty note away', after === 'pt-1-2' && (await texts(page))[1].length === 3 && (await page.locator('#pt-1-1 > .tag').innerText()) === 'You', { after, t: await texts(page) });

    // Escape takes back what was typed; Backspace in an empty note removes it
    await focusEnd(page, '#pt-1-0 .ptext'); await page.keyboard.type(' Typo here'); await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    const n0 = be.bodies.length;
    check('Escape takes back what was typed: nothing is sent', (await say(page, '1-0').innerText()) === 'Lower opportunity cost means comparative advantage.' && be.bodies.length === n0);
    await focusEnd(page, '#pt-1-1 .ptext'); await page.keyboard.press('Enter'); await page.keyboard.press('Backspace'); await page.waitForTimeout(200);
    const bs = await page.evaluate(() => ({ n: document.querySelectorAll('#sec-1 .pt').length, at: document.activeElement && document.activeElement.closest('.pt') ? document.activeElement.closest('.pt').id : '' }));
    check('Backspace in an empty new note takes it away and goes back to the note above', bs.n === 3 && bs.at === 'pt-1-1' && be.bodies.length === n0, bs);
    await leave(page);

    // Delete, Undo, delete again and the delete is sent before the next change
    await page.hover('#pt-1-2'); await page.click('#rm-1-2');
    const t1 = await toasts(page), held = bodies(be, 'DELETE /points').length;
    await page.click('.toast button'); await page.waitForTimeout(200);
    const back = { n: (await texts(page))[1].length, t: await say(page, '1-2').innerText(), sent: bodies(be, 'DELETE /points').length };
    check('Delete takes the note away at once and offers Undo for 7 seconds; nothing is sent yet', t1.some(x => /^Note deleted\s*Undo$/.test(x)) && held === 0, t1);
    check('Undo puts it back where it was, and nothing was ever sent', back.n === 3 && back.t === 'Both sides gain from trade.' && back.sent === 0, back);
    await page.hover('#pt-1-2'); await page.click('#rm-1-2'); await page.waitForTimeout(100);
    await page.click('#st-0-0'); await saved(page);
    const order = be.bodies.slice(-2).map(x => x.call), del = last(be, 'DELETE /points');
    check('another change sends the waiting delete first, by id and expect', order.join() === 'DELETE /points,PATCH /points' && JSON.stringify(del) === JSON.stringify({ section: 1, index: 2, id: 'b2', expect: 'Both sides gain from trade.' }) && be.d.sections[1].points.length === 2, { order, del });

    // Star and Only my key points
    const st = last(be, 'PATCH /points');
    const keyed = await page.evaluate(() => ({ key: document.querySelector('#pt-0-0').classList.contains('starred'), on: document.querySelector('#st-0-0').getAttribute('aria-pressed'), filter: !!document.querySelector('.tools input[name=onlyKey]') }));
    check('the star: PATCH /points {star: true} with expect and id; the note is marked and "Only my key points" appears', JSON.stringify(st) === JSON.stringify({ section: 0, index: 0, star: true, id: 'a1', expect: 'Opportunity cost is the value of the next best alternative.' }) && keyed.key && keyed.on === 'true' && keyed.filter, { st, keyed });
    await page.check('.tools input[name=onlyKey]');
    const only = await texts(page); await page.uncheck('.tools input[name=onlyKey]');
    check('"Only my key points" shows the starred notes alone', JSON.stringify(only) === JSON.stringify([['Opportunity cost is the value of the next best alternative.']]), only);

    // Move down past the end of a topic: into the next one
    await page.hover('#pt-0-2'); await page.click('#dn-0-2'); await saved(page);
    const mv = last(be, 'POST /points/move'), moved = await texts(page);
    check('Move down on the last note of a topic puts it first in the next topic: POST /points/move with toSection and toIndex', mv && mv.section === 0 && mv.index === 2 && mv.toSection === 1 && mv.toIndex === 0 && mv.expect && moved[1][0].startsWith('The slope of the PPF') && be.d.sections[1].points[0].text.startsWith('The slope of the PPF'), { mv, moved });
    await focusEnd(page, '#pt-1-0 .ptext'); await page.keyboard.press('Alt+ArrowUp'); await saved(page);
    const mv2 = last(be, 'POST /points/move');
    check('Alt+Up moves it back to the end of the topic above', mv2 && mv2.section === 1 && mv2.index === 0 && mv2.toSection === 0 && mv2.toIndex === 2 && be.d.sections[0].points[2].text.startsWith('The slope of the PPF'), mv2);
    await leave(page);

    // The Chinese explanation
    const zhSel = '#pt-0-0 .zh';
    await focusEnd(page, zhSel); await page.keyboard.type('例如');
    await leave(page); await saved(page);
    const tr = last(be, 'PATCH /points');
    check('the Chinese explanation is edited in place: PATCH /points {tr} in the script being read', tr && tr.tr === '機會成本是次佳選擇的價值。例如' && tr.id === 'a1' && be.d.sections[0].points[0].zhHant === '機會成本是次佳選擇的價值。例如', tr);
    // A change of the text brings a new explanation back, shown without loading the notes again
    await focusEnd(page, '#pt-0-0 .ptext'); await page.keyboard.type(' Always.'); await leave(page); await saved(page); await page.waitForTimeout(200);
    const zhNew = await page.locator(zhSel).innerText();
    check('the explanation the server writes again for a changed text replaces the old one on the page', zhNew === '（新解釋）Opportunity cost is the value of the next best alternative. Always.', zhNew);

    // Restore the original
    await page.hover('#pt-0-1'); await page.click('#pt-0-1 .pt-acts button:text-is("Restore the original")'); await saved(page);
    const rs = last(be, 'PATCH /points'), rsPage = { text: await say(page, '0-1').innerText(), mark: await page.locator('#pt-0-1 [data-edmark]').innerText() };
    check('Restore the original sends the text Halfold wrote and the note no longer says "Edited by you"', rs.text === 'Sunk costs do not count.' && rs.expect === 'Sunk costs do not count. Ever.' && rsPage.text === 'Sunk costs do not count.' && rsPage.mark === '' && !be.d.sections[0].points[1].edited && (await toasts(page)).includes('Back to what Halfold wrote'), { rs, rsPage });

    // Topic title, a line of In short, the lecture title
    await focusEnd(page, '#sec-1 h3 [data-ed]'); await page.keyboard.type(' and trade'); await page.keyboard.press('Enter'); await saved(page);
    await focusEnd(page, '.sum li:nth-child(2) [data-ed]'); await page.keyboard.type(' Then trade.'); await page.keyboard.press('Enter');
    const newLine = await page.evaluate(() => document.activeElement && document.activeElement.dataset.ed);
    await page.keyboard.type('Both gain.'); await leave(page); await saved(page);
    await focusEnd(page, '.page-h h1[data-ed=t]'); await page.keyboard.type(' (edited)'); await page.keyboard.press('Enter'); await saved(page);
    const sec = last(be, 'PATCH /sections'), sums = bodies(be, 'PATCH /lecture').filter(b => b.summary), ttl = bodies(be, 'PATCH /lecture').filter(b => b.title);
    check('a topic title: PATCH /sections {section, title}', JSON.stringify(sec) === JSON.stringify({ section: 1, title: 'Comparative advantage and trade' }) && be.d.sections[1].title === 'Comparative advantage and trade', sec);
    check('a line of In short: PATCH /lectures/:id {summary}; Enter starts a new line below', newLine === 'm:2' && JSON.stringify(sums.slice(-1)[0]) === JSON.stringify({ summary: ['Opportunity cost is what you give up.', 'Comparative advantage decides who makes what. Then trade.', 'Both gain.'] }), { newLine, sums });
    check('the lecture title: PATCH /lectures/:id {title} only, and the tab title follows', JSON.stringify(ttl.slice(-1)[0]) === JSON.stringify({ title: 'Week 9 notes (edited)' }) && (await page.title()) === 'Week 9 notes (edited) · Halfold', { ttl, title: await page.title() });

    // A note being typed in survives a redraw: words and caret
    await focusEnd(page, '#pt-1-1 .ptext'); await page.keyboard.type(' Mid-typing');
    const nBefore = be.bodies.length;
    await page.evaluate(() => window.__sidenote.bump());
    const kept = await page.evaluate(() => { const a = document.activeElement; return { text: a && a.innerText, inNote: !!(a && a.closest && a.closest('#pt-1-1')) }; });
    await page.keyboard.type(' still'); await leave(page); await saved(page);
    check('a redraw while typing keeps the words, the focus and the caret; what was typed so far is saved first', kept.inNote && kept.text.endsWith(' Mid-typing') && be.bodies.length > nBefore && last(be, 'PATCH /points').text.endsWith('Mid-typing still'), { kept, last: last(be, 'PATCH /points') });

    // Class notes: "Put it in my notes"
    const marks = (await page.locator('.marks').innerText()).replace(/\s+/g, ' ');
    await page.click('[data-act=marknote]'); await saved(page);
    const mn = last(be, 'POST /points'), mnPage = { marks: (await page.locator('.marks').innerText()).replace(/\s+/g, ' '), at: (await texts(page))[0] };
    check('a note typed in class is listed with "Put it in my notes"', marks.includes('Your note Ask about the PPF slope Put it in my notes'), marks);
    check('"Put it in my notes": POST /points with its time and its place among the notes by time; then "In your notes"', JSON.stringify(mn) === JSON.stringify({ section: 0, text: 'Ask about the PPF slope', index: 3, t: 130 }) && mnPage.at[3] === 'Ask about the PPF slope' && mnPage.marks.includes('Ask about the PPF slope In your notes'), { mn, mnPage });

    // Flashcards: from a note (with its time), edited, deleted
    await page.hover('#pt-0-1'); await page.click('#mk-0-1');
    await page.fill('#overlay textarea[name=q]', 'Do sunk costs count?'); await page.click('#overlay button:text-is("Save card")'); await page.waitForTimeout(300);
    const c1 = last(be, 'POST /cards');
    check('Make a flashcard under a note: the answer starts as the note, and the card keeps its time (POST /cards {q, a, t})', JSON.stringify(c1) === JSON.stringify({ q: 'Do sunk costs count?', a: 'Sunk costs do not count.', t: 60 }) && (await toasts(page)).includes("Card added to this lecture's flashcards"), c1);
    await page.click('.tabs button:has-text("Flashcards")'); await page.click('.fc .ctl .btn:text-is("Next")');
    const back1 = await page.locator('[data-act=cardsrc]').innerText().catch(() => '');
    const lookCards = await classesUnderNotes(page);
    await page.click('[data-act=editcard]'); await page.fill('#overlay textarea[name=a]', 'No: they are gone whatever you do.'); await page.click('#overlay button:text-is("Save card")'); await page.waitForTimeout(300);
    const c2 = last(be, 'PATCH /cards');
    check('a card made from a note links to "Where this was taught"', back1.replace(/\s+/g, ' ').trim() === '↗ 1:00 Where this was taught', back1);
    check('Edit this card: PATCH /cards {index, q, a}, the card stays in its place', JSON.stringify(c2) === JSON.stringify({ index: 1, q: 'Do sunk costs count?', a: 'No: they are gone whatever you do.' }) && be.d.flashcards[1].a === 'No: they are gone whatever you do.', c2);
    await page.click('[data-act=delcard]'); await page.waitForTimeout(300);
    const c3 = last(be, 'DELETE /cards'), tab = await page.locator('.tabs button.on').innerText();
    check('Delete this card: DELETE /cards {index}; the tab counts one fewer', JSON.stringify(c3) === JSON.stringify({ index: 1 }) && be.d.flashcards.length === 1 && tab === 'Flashcards (1)', { c3, tab });
    await page.click('.tabs button:has-text("Notes")');
    /* Every class under the notes (with a note being edited, and on the own flashcards) is defined in the page's stylesheet
       and none is the Studio design's; every button is one of the old lecture page's; only the note being edited shows its tools. */
    check('edit controls use the old lecture page\'s buttons, no Studio class',
      !look.undefinedHere.length && !look.studio.length && !look.otherButtons.length && look.toolRows === 1 && look.n > 20 && !lookCards.undefinedHere.length && !lookCards.studio.length && !lookCards.otherButtons.length && lookCards.n > 8, { look, lookCards });

    check('the notes2 server never refused a change it was sent (every place and expect was right) and no unknown field was sent', be.conflicts === 0 && !be.bad.length, { conflicts: be.conflicts, bad: be.bad });

    // A change made on another device: 409, then the notes are loaded again
    be.d.sections[1].points[1].text = 'Changed on the phone.';
    const gets = be.getLecture;
    await focusEnd(page, '#pt-1-1 .ptext'); await page.keyboard.type(' More.'); await leave(page);
    await page.waitForFunction(n => window.__sidenote && document.querySelectorAll('.toast.bad').length > 0, gets, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(800);
    const re = { toast: await toasts(page), gets: be.getLecture - gets, text: await say(page, '1-1').innerText().catch(() => '') };
    check('a note changed on another device: the server says 409, the page says so and loads the notes again', be.conflicts === 1 && re.toast.includes('That change could not be saved, so the notes were loaded again.') && re.gets === 1 && re.text === 'Changed on the phone.', re);

    // A failed request is tried again
    be.fail = 1;
    await focusEnd(page, '#pt-1-1 .ptext'); await page.keyboard.type(' Again.'); await leave(page);
    await page.waitForFunction(() => document.getElementById('saveState').textContent === 'Not saved yet. Halfold keeps trying.', null, { timeout: 4000 }).catch(() => {});
    const st1 = await page.evaluate(() => ({ text: document.getElementById('saveState').textContent, bad: document.getElementById('saveState').classList.contains('bad') }));
    const ok2 = await saved(page);
    check('a request that fails says "Not saved yet. Halfold keeps trying." and is sent again 5 seconds later', st1.text === 'Not saved yet. Halfold keeps trying.' && st1.bad && ok2 && be.d.sections[1].points[1].text === 'Changed on the phone. Again.', st1);

    // Turning Edit notes off: plain text, the star stays, the choice is kept on this device
    await page.uncheck('.tools input[name=edit]');
    const off = await page.evaluate(() => ({ editable: document.querySelectorAll('[contenteditable]').length, stars: document.querySelectorAll('.pt button.keystar').length, kept: localStorage.getItem('sidenote.editNotes') }));
    check('Edit notes off: nothing is editable, the stars stay, and the choice is kept on this device', off.editable === 0 && off.stars === 6 && off.kept === '0', off);
    await ctx.close(); }

  /* ---------- the Chinese interface ---------- */
  { const be = backend('notes2'); const { ctx, page } = await open(be, { lang: 'zh-Hans' });
    const z = await page.evaluate(() => ({ hint: document.querySelector('.hint').textContent, star: document.querySelector('.pt button.keystar').title, edit: document.querySelector('.tools input[name=edit]').parentNode.textContent.trim() }));
    await page.hover('#pt-0-1'); await page.click('#rm-0-1'); const zt = await toasts(page);
    check('Simplified Chinese: the hint, the star and Undo are in Chinese', z.hint === '点任何一条笔记就能直接改，按 Enter 在下面加一条，点星号标为重点。改完自动保存。' && z.star === '标为重点' && zt.some(x => x.includes('撤销')), { z, zt });
    await page.click('.toast button');
    await page.evaluate(() => window.__sidenote.setLang('zh-Hant'));
    const zh2 = await page.evaluate(() => [...document.querySelectorAll('#pt-0-1 .pt-acts button')].map(b => b.textContent).join('|'));
    check('Traditional Chinese: the tools of a note', zh2 === '做成閃卡|上移|下移|刪除', zh2);
    await ctx.close(); }

  /* ---------- a phone ---------- */
  { const be = backend('notes2'); const { ctx, page } = await open(be, { phone: true });
    const ph = await page.evaluate(() => ({ edit: document.querySelector('.tools input[name=edit]').checked, editable: document.querySelectorAll('[contenteditable]').length, wide: document.documentElement.scrollWidth > innerWidth }));
    await page.tap('#st-1-1'); await page.waitForTimeout(400);
    check('on a phone Edit notes starts off (no keyboard while scrolling), the page fits, and the star still works', !ph.edit && ph.editable === 0 && !ph.wide && JSON.stringify(last(be, 'PATCH /points')) === JSON.stringify({ section: 1, index: 1, star: true, id: 'b2', expect: 'Both sides gain from trade.' }), ph);
    await ctx.close(); }

  /* ---------- the shared page ---------- */
  { const be = backend('notes2'); be.d.sections[0].points[0].star = true; be.d.sections[0].points.push({ id: 'm1', t: null, text: 'Ann added this line.', mine: true });
    const { ctx, page } = await open(be, { at: '#/s/s1' });
    const sh = await page.evaluate(() => ({ stars: document.querySelectorAll('.keystar').length, editable: document.querySelectorAll('[contenteditable]').length, edit: !!document.querySelector('.tools input[name=edit]'), save: !!document.getElementById('saveState') }));
    check('the shared page has no stars, nothing to edit and no save state', sh.stars === 0 && sh.editable === 0 && !sh.edit && !sh.save, sh);
    /* The designer's 2026-11-26 round: a reader must not take the sharer's own line for the lecturer's, or for theirs. */
    const by = await page.evaluate(() => ({ labels: [...document.querySelectorAll('.pt')].filter(p => /Added by the classmate who shared this/.test(p.innerText)).map(p => p.querySelector('.ptext').innerText), you: [...document.querySelectorAll('.pt .tag')].filter(x => /^(You|Your note)$/.test(x.textContent)).length, next: !!document.getElementById('nextstep') }));
    check('on the shared page a line the sharer added says "Added by the classmate who shared this" (only that line, never "You"), and there is no nudge to the quiz', JSON.stringify(by.labels) === '["Ann added this line."]' && by.you === 0 && !by.next, by);
    await ctx.close(); }

  /* ---------- the end of the student's own notes ---------- */
  { const be = backend('notes2'); const { ctx, page } = await open(be);
    const nx = await page.evaluate(() => { const n = document.getElementById('nextstep'); return n && { head: n.querySelector('b').textContent, line: n.querySelector('p').textContent, btns: [...n.querySelectorAll('button')].map(b => b.textContent), print: n.classList.contains('noprint') }; });
    await page.click('#nextstep [data-act=tocards]'); await page.waitForTimeout(300);
    const tab = await page.locator('.tabs button.on').innerText();
    check('after the own notes, "Read it? Now see what stayed." offers the flashcards (no quiz to take here), is left out of print, and its button opens the Flashcards tab',
      !!nx && nx.head === 'Read it? Now see what stayed.' && nx.line === 'Testing yourself after reading does more for your memory than reading the notes again.' && JSON.stringify(nx.btns) === '["Go through 1 flashcard"]' && nx.print && /^Flashcards/.test(tab), { nx, tab });
    await ctx.close(); }

  /* ---------- a server without notes2 ---------- */
  { const be = backend('basic'); const { ctx, page } = await open(be);
    const b0 = await page.evaluate(() => ({ edit: document.querySelector('.tools input[name=edit]').checked, stars: document.querySelectorAll('.keystar').length, save: !!document.getElementById('saveState') }));
    check('a server without notes2: Edit notes starts off, no stars, no save state', !b0.edit && b0.stars === 0 && !b0.save, b0);
    await page.check('.tools input[name=edit]');
    const b1 = await page.evaluate(() => ({ editable: document.querySelectorAll('[contenteditable]').length, acts: [...document.querySelectorAll('#pt-0-0 .pt-acts button')].map(b => b.textContent).join('|') }));
    await page.hover('#pt-0-0'); await page.click('#pt-0-0 .pt-acts button:text-is("Edit")'); await page.fill('#overlay textarea[name=t]', 'Opportunity cost is what you give up.'); await page.click('#overlay button:text-is("Save note")'); await page.waitForTimeout(400);
    await page.click('#sec-0 [data-act=addnote]'); await page.fill('#overlay textarea[name=t]', 'Mine.'); await page.click('#overlay button:text-is("Save note")'); await page.waitForTimeout(400);
    await page.click('[data-act=marknote]'); await page.waitForTimeout(400);
    check('…Edit notes opens the dialogs as before: nothing is edited in place', b1.editable === 0 && b1.acts === 'Edit|Delete', b1);
    check('…and only the old fields are sent: {section, index, text} and {section, text}, also for "Put it in my notes"', !be.bad.length && JSON.stringify(be.bodies.filter(x => x.call !== 'POST /session').map(x => x.b)) === JSON.stringify([{ section: 0, index: 0, text: 'Opportunity cost is what you give up.' }, { section: 0, text: 'Mine.' }, { section: 0, text: 'Ask about the PPF slope' }]), { bad: be.bad, bodies: be.bodies });
    await ctx.close(); }

  /* ---------- typing a note in class ---------- */
  { const be = backend('notes2'); const { ctx, page } = await open(be, { at: '#/home', wait: 'button.rec-btn' });
    await ctx.grantPermissions(['microphone']).catch(() => {});
    await page.evaluate(() => { try { localStorage.setItem('sidenote.recTip', '1'); } catch (e) {} });
    const posted = [];
    await ctx.route('**/api/lectures', r => r.request().method() === 'POST' ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'lnew', course: 'c1', title: 'Today', date: 'Today', duration: 0, status: 'recording' }) }) : r.fallback());
    await ctx.route('**/api/lectures/lnew/**', r => { if (/\/marks$/.test(r.request().url())) posted.push(JSON.parse(r.request().postData())); return /\/chunks$/.test(r.request().url()) ? r.fulfill({ status: 200, contentType: 'application/json', body: '{"segments":[],"alerts":[]}' }) : r.fulfill({ status: 204, body: '' }); });
    await page.click('button.rec-btn'); await page.waitForSelector('#liveNote', { timeout: 8000 }).catch(() => {});
    const has = await page.locator('#liveNote').count();
    if (has) { await page.waitForTimeout(1200); await page.fill('#liveNote', 'Check the slope sign'); await page.press('#liveNote', 'Enter'); await page.waitForTimeout(300); }
    const live = has ? { list: (await page.locator('#liveNotes').innerText().catch(() => '')).replace(/\s+/g, ' '), box: await page.inputValue('#liveNote'), kept: await page.evaluate(() => JSON.parse(localStorage.getItem('sidenote.marks.lnew') || '[]')) } : null;
    check('the recording page takes a few words for the moment: POST /marks {t, kind: "note", text}, listed with its time, kept on this device', !!live && posted.length === 1 && posted[0].kind === 'note' && posted[0].text === 'Check the slope sign' && typeof posted[0].t === 'number' && live.list.includes('Check the slope sign') && live.box === '' && live.kept.some(m => m.kind === 'note'), { live, posted });
    await ctx.close(); }

  check('no page errors', errs.length === 0, errs);
  await browser.close();
  console.log(`\n${results.filter(Boolean).length} of ${results.length} checks passed`);
})().catch(e => { console.error('SCRIPT ERROR', String(e.message).slice(0, 1200)); process.exit(1); });
