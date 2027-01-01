/** Opens the preview in a real Chrome and offers the steps that the browser tests use. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const preview = require('./make-preview.js');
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

module.exports = { test, assert, run, until, has, click, text, title, popup, fill, pick, sheet, goalNames, show, open, save, newGoal, editLast, drag, wait, send, q };
