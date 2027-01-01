/**
 * Clicks through the preview in a real Chrome, like someone using the app on a phone.
 * Run with: node --test test/browser*.js
 * Set CHROME to the program to use if it is not called google-chrome.
 */
const { test, assert, run, until, has, click, text, title, popup, sheet, show, open, save, drag, wait, send } = require('./chrome.js');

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

test('a goal in Progress opens its own stats', async () => {
  await open();
  await click('#tabs [data-tab=overview]');
  const names = await run("[...document.querySelectorAll('[data-do=stats]')].map((b) => b.querySelector('strong').textContent)");
  assert.equal(names.length, 8);
  for (const name of names) {
    await run(`[...document.querySelectorAll('[data-do=stats]')].find((b) => b.innerText.includes(${JSON.stringify(name)})).click()`);
    assert.equal(await text('.who h2'), name);
    assert.ok(await run("document.querySelectorAll('.chart').length") >= 2, name);
    assert.equal(await run("/NaN|undefined|Infinity/.test(document.getElementById('main').innerHTML)"), false, name);
    assert.equal(await run('document.documentElement.scrollWidth > innerWidth'), false, name);
    await run('testBack()');
    assert.equal(await title(), '2027');
  }
  await click('[data-do=stats]');
  const before = await text('[data-chart=parts] figcaption');
  await run(`(() => {
    const svg = document.querySelector('[data-chart=parts] svg'), box = svg.getBoundingClientRect();
    svg.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: box.left + box.width / 2, clientY: box.top + 50 }));
  })()`);
  assert.notEqual(await text('[data-chart=parts] figcaption'), before);
  await click('header [data-do=edit]');
  assert.equal(await title(), 'Edit goal');
  await click('main [data-do=back]');
  assert.equal(await text('.who h2'), names[0]);
});
