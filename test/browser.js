/**
 * Clicks through the preview in a real Chrome, like someone using the app on a phone.
 * Run with: node --test test/browser.js
 * Set CHROME to the program to use if it is not called google-chrome.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

require('./make-preview.js');
const preview = fs.readFileSync(path.join(__dirname, 'preview.html'), 'utf8');
const TODAY = 'RealDate(2027, 5, 10, 12)';
assert.ok(preview.includes(TODAY), 'the preview should fix the date');
const pages = {
  '/': preview,
  '/monday': preview.replace(TODAY, 'RealDate(2027, 5, 7, 12)'),
  '/new-year': preview.replace(TODAY, 'RealDate(2027, 0, 1, 12)'),
  // Google also shows the app inside a frame.
  '/frame': '<!DOCTYPE html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;height:2400px;padding-top:300px}' +
    'iframe{border:0;width:100%;height:520px;display:block}</style><iframe id="f" src="/"></iframe>'
};

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let chrome, profile, server, socket, base, lastId = 0, problems = [];
const answers = {};

function send(method, params = {}) {
  return new Promise((done) => { answers[++lastId] = done; socket.send(JSON.stringify({ id: lastId, method, params })); });
}
async function run(code) {
  const { result } = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(code + '\n' + result.exceptionDetails.exception.description);
  return result.result.value;
}
/** Waits until the code gives something true. */
async function until(code) {
  for (let i = 0; i < 100; i++) {
    if (await run(code)) return;
    await wait(30);
  }
  assert.fail('Never happened: ' + code);
}
const q = JSON.stringify;
const has = (selector) => `!!document.querySelector(${q(selector)})`;
async function click(selector) {
  await until(has(selector));
  await run(`document.querySelector(${q(selector)}).click()`);
}
const text = (selector) => run(`document.querySelector(${q(selector)}).innerText.replace(/\\s+/g, ' ')`);
const title = () => text('main h1');
const popup = () => run("document.getElementById('dialog').open");
/** Fills in a field of the goal form. */
const fill = (name, value) => run(`(() => {
  const e = document.querySelector('#goal [name=${name}]');
  e.value = ${q(value)};
  if (e.value !== ${q(value)}) throw new Error('${name} has no choice ' + ${q(value)});
  ['input', 'change'].forEach((type) => e.dispatchEvent(new Event(type, { bubbles: true })));
})()`);
const pick = (name, value) => click(`#goal [name=${name}][value=${value}]`);
/** The rows of a tab in the made-up Sheet, without the header. */
const sheet = (name) => run(`(() => {
  if (!testState.sheets[${q(name)}]) return [];
  const [head, ...rows] = testState.sheets[${q(name)}].cells();
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
})()`);
const goalNames = async () => (await sheet('Goals')).map((g) => g.name);

async function show(page) {
  await send('Page.navigate', { url: base + page });
  await until(`location.href === ${q(base + page)} && document.readyState === 'complete'`);
}
async function open(page = '/', keep = false) {
  problems = [];
  if (!keep) {
    await show('/blank');
    await run('localStorage.clear()');
  }
  await show('/blank'); // so that only the part after # can change too
  await show(page);
  await until("!/Loading/.test(document.getElementById('main').innerText)");
}
async function save() {
  await click('#goal .primary');
  await until("!document.getElementById('goal')");
  return (await sheet('Goals')).at(-1);
}
async function newGoal(name) {
  await click('#tabs [data-tab=goals]');
  await click('[data-do=add]');
  await click('[data-do=own]');
  await fill('name', name);
}
const editLast = () => run("[...document.querySelectorAll('[data-do=edit]')].at(-1).click()");
async function drag(from, to) {
  const touch = (type, points) => send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y]) => ({ x, y })) });
  await touch('touchStart', [from]);
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', [[from[0] + (to[0] - from[0]) * i / 10, from[1] + (to[1] - from[1]) * i / 10]]);
    await wait(16);
  }
  await touch('touchEnd', []);
  await wait(450);
}

test.before(async () => {
  server = http.createServer((request, response) => {
    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.end(pages[request.url.split('#')[0]] || '<!DOCTYPE html>');
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  base = 'http://127.0.0.1:' + server.address().port;

  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'goalkeeper-'));
  chrome = spawn(process.env.CHROME || 'google-chrome', ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  let failed = null;
  chrome.on('error', (e) => { failed = e; });
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 200 && !failed && !fs.existsSync(portFile); i++) await wait(50);
  if (failed) throw failed;
  await wait(100);
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
  const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((done) => { socket.onopen = done; });
  socket.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) { answers[d.id](d); delete answers[d.id]; }
    else if (d.method === 'Runtime.exceptionThrown') problems.push(JSON.stringify(d.params.exceptionDetails).slice(0, 500));
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
});
test.after(async () => {
  if (socket) socket.close();
  server.close();
  server.closeAllConnections();
  if (chrome && chrome.pid) {
    await new Promise((done) => { chrome.on('exit', done); chrome.kill(); });
  }
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
test.afterEach(() => assert.deepEqual(problems, [], 'no errors on the page'));

test('answering a goal saves it, and a failed save is undone', async () => {
  await open();
  const before = (await sheet('Checkins')).length;
  await click('.ask .go');
  await until(`testState.sheets.Checkins.cells().length === ${before + 2}`);
  assert.deepEqual((await sheet('Checkins')).at(-1), { date: '2027-06-10', series: 'g1', goal: 'Breakfast', answer: 1 });
  await click('.state.y');
  await run('failNext = true');
  await click('.ask .pill'); // Not today
  await until("/Not saved/.test(document.getElementById('toast').innerText)");
  assert.match(await run("document.querySelector('.goal .state').className"), /\by\b/);
});

test('swiping changes the day, but not into the future', async () => {
  await open();
  await drag([80, 400], [320, 402]);
  assert.equal(await text('.title'), 'Yesterday 9 June');
  await drag([320, 400], [80, 402]);
  await drag([320, 400], [80, 402]);
  assert.equal(await text('.title'), 'Today 10 June');
});

test('the calendar opens another day', async () => {
  await open();
  await click('[data-do=calendar]');
  await click('dialog [data-do=month]');
  await click('dialog [data-date="2027-05-20"]');
  assert.equal(await text('.title'), 'Thursday 20 May');
  assert.equal(await popup(), false);
});

test('no screen is wider than the phone', async () => {
  for (const scheme of ['light', 'dark']) {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await open();
    for (const go of ['#tabs [data-tab=overview]', '#tabs [data-tab=goals]', '[data-do=edit]', 'main [data-do=back]', '[data-do=add]', 'main [data-do=back]', 'main [data-tab=settings]']) {
      await click(go);
      assert.ok(await run('document.documentElement.scrollWidth <= innerWidth'), go);
    }
  }
  await send('Emulation.setEmulatedMedia', { features: [] });
});

test('leaving the goal form never saves by itself', async () => {
  await open();
  const before = await sheet('Goals');
  await click('#tabs [data-tab=goals]');
  for (let i = 0; i < before.length; i++) { // nothing changed, so no question
    await run(`document.querySelectorAll('[data-do=edit]')[${i}].click()`);
    await click('main [data-do=back]');
    assert.equal(await title(), '2027');
  }
  await click('[data-do=edit]');
  await fill('name', 'Changed');
  await click('main [data-do=back]');
  assert.match(await text('dialog'), /Save your goal\?/);
  await click('dialog [data-do=close]');
  assert.equal(await run("document.getElementById('name').value"), 'Changed');
  await run('testBack()'); // the phone's own back button
  await click('[data-do=drop-goal]');
  await click('[data-do=add]');
  await click('[data-do=idea]');
  await click('main [data-do=back]');
  await click('[data-do=drop-goal]');
  await wait(200);
  assert.deepEqual(await sheet('Goals'), before);
});

test('an unsaved goal survives closing the app', async () => {
  await open();
  await newGoal('Floss');
  await pick('often', 'times');
  await fill('target', '4');
  await fill('period', 'month');
  await open('/', true);
  assert.equal(await title(), 'New goal');
  await click('main [data-do=back]');
  await click('[data-do=save-goal]');
  await until("!document.getElementById('goal')");
  const g = (await sheet('Goals')).at(-1);
  assert.deepEqual([g.name, g.target, g.period], ['Floss', 4, 'month']);
  await open('/', true);
  assert.match(await text('.title'), /Today/);
});

test('Enter saves the goal, and a failed save keeps the form', async () => {
  await open();
  await newGoal('Stretch');
  await run("failNext = true; document.getElementById('name').focus()");
  const enter = () => send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await enter();
  await until("/test failure/.test(document.getElementById('toast').innerText)");
  assert.equal(await run("document.getElementById('name').value"), 'Stretch');
  await until("!document.querySelector('#goal .primary').disabled");
  await enter();
  await until("!document.getElementById('goal')");
  assert.equal((await goalNames()).at(-1), 'Stretch');
});

test('the goal form fits every kind of goal', async () => {
  await open();
  const kind = (g) => [g.rule, g.metric, g.a, g.b, g.target, g.period];
  await newGoal('Test');
  await pick('track', 'auto');
  await fill('a', '85');
  assert.deepEqual(kind(await save()), ['value', 'sleep_score', '85', '', 1, 'day']);
  await editLast();
  await fill('metric', 'bedtime');
  await fill('a', '21:30');
  await fill('b', '23:00');
  assert.deepEqual(kind(await save()), ['time', 'bedtime', '21:30', '23:00', 1, 'day']);
  await editLast();
  await fill('metric', 'steps');
  await fill('a', '8000');
  await pick('source', 'Garmin'); // the same metric of the other wearable keeps the limit
  assert.deepEqual(kind(await save()), ['value', 'garmin_steps', '8000', '', 1, 'day']);
  await editLast();
  await pick('count', 'total');
  await fill('target', '50000');
  assert.deepEqual(kind(await save()), ['sum', 'garmin_steps', '', '', 50000, 'week']);
  await editLast();
  await pick('data', 'sport');
  await fill('metric', 'walking');
  await fill('clock', 'window');
  await pick('often', 'day');
  assert.deepEqual(kind(await save()), ['activity', 'walking', '15:00', '16:00', 1, 'day']);
  await editLast();
  await fill('metric', 'cycling');
  await fill('measure', 'km');
  await fill('target', '3000');
  assert.deepEqual(kind(await save()), ['sum', 'cycling', 'km', '', 3000, 'year']);
  await editLast();
  await pick('track', 'manual');
  assert.deepEqual(kind(await save()), ['manual', '', '', '', 1, 'day']);
});

test('a goal for now and then has no daily question', async () => {
  await open();
  await newGoal('Visit a museum');
  await pick('often', 'times');
  await fill('period', 'year');
  await fill('target', '12');
  const { series } = await save();
  await click('#tabs [data-tab=day]');
  const card = `[...document.querySelectorAll('.goal')].find((e) => /museum/.test(e.innerText))`;
  assert.match(await run(card + '.innerText'), /Not yet this year, aiming for 12\s+Done today$/);
  await run(card + ".querySelector('.pill').click()");
  assert.match(await run(card + '.innerText'), /Once this year/);
  await run(card + ".querySelector('.state.y').click()");
  await run(card + ".querySelector('.pill').click()"); // tapping again takes it back
  await wait(200);
  assert.equal((await sheet('Checkins')).filter((c) => c.series === series).length, 0);
});

test('the icon follows the name until you choose one', async () => {
  await open();
  await newGoal('Read a book');
  assert.equal(await run("document.querySelector('#goal-icon use').getAttribute('href')"), '#i-book-open');
  await click('#goal-icon');
  await click('[data-name=plant]');
  assert.equal((await save()).icon, 'plant');
});

test('a goal is only deleted after a second tap', async () => {
  await open();
  const before = await goalNames();
  await click('#tabs [data-tab=goals]');
  await click('[data-do=edit]');
  await click('[data-do=delete]');
  assert.deepEqual(await goalNames(), before);
  await click('[data-do=delete]');
  await until("!document.getElementById('goal')");
  assert.equal((await goalNames()).length, before.length - 1);
});

test('taking a break, and closing the pop-up without starting one', async () => {
  await open();
  await click('.quiet[data-do=break]');
  await click('dialog [data-do=close]');
  await wait(200);
  assert.deepEqual(await sheet('Breaks'), []);
  await click('.quiet[data-do=break]');
  await click('#break .primary');
  await until(has('main [data-do=end-break]'));
  assert.equal((await sheet('Breaks')).length, 1);
  await click('main [data-do=end-break]');
  await until('!' + has('main [data-do=end-break]'));
});

test('dragging in a pop-up does not move the page behind it', async () => {
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 520, deviceScaleFactor: 1, mobile: true });
  try {
    await show('/frame');
    const app = "document.getElementById('f').contentWindow";
    await until(`${app}.document.querySelector('.quiet[data-do=break]')`);
    await run(`scrollTo(0, 300); ${app}.document.querySelector('[data-tab=settings]').click()`);
    await run(`${app}.document.querySelector('[data-do=groups]').click(); ${app}.scrollTo(0, 40)`);
    const behind = () => run(`[scrollY, ${app}.scrollY]`), inside = () => run(`${app}.document.getElementById('dialog').scrollTop`);
    await wait(200);
    assert.deepEqual(await behind(), [300, 40]);
    await drag([200, 200], [200, 480]); // pulling down at the top would reload the app on a phone
    assert.deepEqual(await behind(), [300, 40]);
    for (let i = 0; i < 4; i++) await drag([200, 480], [200, 80]);
    assert.ok(await inside() > 0, 'the pop-up itself scrolls');
    assert.deepEqual(await behind(), [300, 40]);
  } finally {
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  }
});

test('the first visit explains the app and leads to the first goal', async () => {
  await open('/#empty');
  await until("document.getElementById('dialog').open");
  assert.match(await text('dialog'), /Make an agreement with yourself/);
  await click('dialog [data-do=add]');
  assert.equal(await popup(), false);
  assert.equal(await title(), 'New goal');
});

test('Monday looks back kindly, and New Year starts without zeros', async () => {
  await open('/monday');
  assert.match(await text('.note'), /A new week, a fresh start Last week: Breakfast 7 times/);
  await open('/new-year');
  await click('#tabs [data-tab=overview]');
  assert.doesNotMatch(await text('main'), /\b0 weeks|would be 0/);
});
