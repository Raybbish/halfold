// Text that comes from the backend is shown as it is, never translated (added after the migration).
// sidenote.html translated every text node not marked data-notr, so a course code, a chapter title, a slide label or
// a file name that happened to equal a dictionary key (or match a ZHR pattern) came out in Chinese. Here the sample
// data is given such values on purpose, the interface is switched to Chinese, and every place that shows them is read.
// Studio design: the places are Home's course links and lecture lines, the course list, the course page's head, the
// lecture's head, topic cards, topic chips and timeline, the review pack's head and topic cards, and New lecture's course
// picker and file chip (the sidebar and the review pack's subtitle are gone).
// Also checks that the five unused dictionary keys are gone. ("Slides did not upload. You can add them later." was a sixth;
// the background upload uses it again, so it is back in the dictionary.)
const { chromium, ORIGIN } = require('./harness');
const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  -> ' + JSON.stringify(detail)}`); };

// Dictionary keys ("Quiz", "Settings", "Home", "Transcript", "Notes") and a ZHR pattern ("Slide 4" -> 第 4 頁).
// CODE2 is a course with no name, so the course picker shows the code on its own.
const CODE = 'Quiz', NAME = 'Settings', CODE2 = 'Home', CHAPTER = 'Transcript', SLIDES = 'Slide 4', FILE = 'Notes';
const REMOVED = [
  "Tap a timestamp and read the lecturer's exact words.",
  'Anyone with the link can read the notes, flashcards and quiz. They cannot see your other lectures.',
  'The notes, flashcards, quiz and any shared link will be removed. This cannot be undone.',
  'The end of your recording has not been sent yet. Keep this page open and try again when you are back online.',
  'The notes could not be written. Open the lecture to try again.'
];

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  const text = (sel, how = 'textContent') => page.locator(sel).first().evaluate((el, how) => el[how] !== undefined ? el[how] : el.getAttribute(how), how);

  await page.goto(ORIGIN + '/#/signin'); await page.waitForSelector('form.auth');
  const pre = await page.evaluate(v => {
    const { DATA, setLang, trs } = window.__sidenote;
    const c = DATA.courses.find(x => x.id === 'econ1001'); c.code = v.CODE; c.name = v.NAME;
    const c2 = DATA.courses.find(x => x.id === 'math2011'); c2.code = v.CODE2; c2.name = '';
    const s = DATA.details['econ-w9'].sections[0]; s.title = v.CHAPTER; s.slides = v.SLIDES;
    setLang('zh');
    return { would: [v.CODE, v.NAME, v.CODE2, v.CHAPTER, v.SLIDES, v.FILE].map(x => [x, trs(x)]), home: trs('Home') };
  }, { CODE, NAME, CODE2, CHAPTER, SLIDES, FILE });
  check('the test values would be changed by translation (dictionary words or a pattern)', pre.would.every(([a, b]) => a !== b), pre.would);
  await page.fill('input[name=code]', 'abc'); await page.click('form.auth button'); await page.waitForSelector('.nav a[href="#/review"]');

  // Home: the courses in the right column, the lecture list (Studio design: there is no sidebar, and the courses are
  // listed in .courselinks on Home and on #/courses)
  await page.waitForSelector('.courselinks');
  const side = await text(`.courselinks a[href="#/course/econ1001"]`);
  check('the course links on home show the course code as it is', side === CODE, side);
  const sub = await text(`#lecList a.item[href="#/lecture/econ-w9"] .lessondata span`);
  check('the lecture list on home shows the course code as it is in each lecture\'s line', sub.startsWith(CODE + ' · '), sub);
  const homeLink = await text(`.nav a[href="#/home"]`);
  check('interface text around it is still in Chinese', homeLink === pre.home && homeLink !== 'Home', homeLink);
  await page.goto(ORIGIN + '/#/courses'); await page.waitForSelector('.list.courses');
  const card = [await text(`.list.courses a.item[href="#/course/econ1001"] .lessondata b`), await text(`.list.courses a.item[href="#/course/econ1001"] .lessondata span span`), await text(`.list.courses a.item[href="#/course/math2011"] .lessondata b`)];
  check('the course list shows each course code and name as it is', card[0] === CODE && card[1] === NAME + ' · ' && card[2] === CODE2, card);

  // Course page: heading, name and the browser tab's title
  await page.goto(ORIGIN + '/#/course/econ1001'); await page.waitForSelector('.workspacehead h1');
  const ch = await text('.workspacehead h1'), cn = await text('.workspacehead .sub'), ct = await page.title();
  check('course page heading, name and tab title show the course as it is', ch === CODE && cn === NAME && ct === CODE + ' · Halfold', { ch, cn, ct });

  // Lecture page: the label in its head, the slide label on a topic card, the chapter name on the topic card, in the
  // topic chips and on the timeline
  await page.goto(ORIGIN + '/#/lecture/econ-w9'); await page.waitForSelector('section.notegrid article.slide');
  const lc = await text(`.readerhead .meta a[href="#/course/econ1001"]`);
  check('the label in the lecture\'s head shows the course code as it is', lc === CODE, lc);
  const tag = await text('#sec-0 article.slide .meta');
  check('the course code and slide label on a topic card are shown as they are', tag === CODE + '　/　' + SLIDES, tag);
  const names = { card: await text('#sec-0 article.slide h2 button.sec-t'), chip: await page.locator('.sheet.sum .chip').first().evaluate(b => b.firstChild.textContent) };
  check('chapter name on the topic card and in the topic chips is shown as it is', names.card === CHAPTER && names.chip === CHAPTER, names);
  const seg = await page.locator('.tl .seg').first().evaluate(b => [b.getAttribute('title'), b.getAttribute('aria-label')]);
  check('chapter name on the timeline (title and aria-label) is shown as it is', seg[0] === CHAPTER && seg[1] === CHAPTER, seg);

  // Review pack: the label in its head and a topic card (the subtitle with the course name is gone in the Studio design)
  await page.evaluate(() => { window.__sidenote.DATA.packs.econ1001 = 'ready'; });
  await page.goto(ORIGIN + '/#/pack/econ1001'); await page.waitForSelector('.pk section.notegrid', { timeout: 10000 });
  const pc = await text(`#main .meta a[href="#/course/econ1001"]`), pm = await text('.pk section.notegrid article.slide .meta'), pt = await text('.pk section.notegrid article.slide h2');
  check('review pack head and topic card show the course code and chapter as they are', pc === CODE && pm === CODE + '　/　Topic 01' && pt === CHAPTER, { pc, pm, pt });

  // New lecture: course picker and the chosen file
  await page.goto(ORIGIN + '/#/new'); await page.waitForSelector('.modes'); await page.click('.modes button.mode[data-act=mode-upload]');
  const opt = [await text('#fCourse option[value="econ1001"]'), await text('#fCourse option[value="math2011"]')];
  check('course picker shows each course as it is, with or without a name', opt[0] === CODE + ', ' + NAME && opt[1] === CODE2, opt);
  await page.setInputFiles('#fRec', { name: FILE, mimeType: 'audio/mpeg', buffer: Buffer.alloc(1024, 1) });
  const chip = await text('.filechip b');
  check('chosen file name is shown as it is', chip === FILE, chip);

  // Dictionary: the six keys sidenote.html no longer used are gone
  const left = await page.evaluate(keys => keys.filter(k => k in window.__sidenote.ZH), REMOVED);
  check(`the ${REMOVED.length} unused dictionary keys are removed`, left.length === 0, left);

  check('no page errors', errs.length === 0, errs);
  await browser.close();
  console.log(`\n${results.filter(Boolean).length} of ${results.length} checks passed`);
})().catch(e => { console.error('SCRIPT ERROR', String(e.message).slice(0, 1200)); process.exit(1); });
