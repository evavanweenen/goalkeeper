/** Adding, changing and filling in goals, in a real Chrome. See browser.js. */
const { test, assert, run, until, has, click, text, title, fill, pick, sheet, goalNames, open, save, newGoal, editLast, wait, send } = require('./chrome.js');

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

test('50 books a year and 3 hours of piano a week, filled in by hand', async () => {
  await open();
  const card = (name) => `[...document.querySelectorAll('.goal')].find((e) => e.innerText.includes(${JSON.stringify(name)}))`;
  const tap = (name, selector) => run(`${card(name)}.querySelector(${JSON.stringify(selector)}).click()`);
  const says = (name) => run(card(name) + ".innerText.replace(/\\s+/g, ' ')");
  await newGoal('Finish a novel');
  await pick('note', 'number');
  await fill('target', '50');
  await fill('unit', 'books');
  await fill('period', 'year');
  const books = await save();
  assert.deepEqual([books.rule, books.metric, books.target, books.period], ['amount', 'books', 50, 'year']);
  assert.match(await says('Finish a novel'), /50 books a year/);
  await newGoal('Piano');
  await pick('note', 'number');
  await fill('target', '3');
  await fill('unit', 'Hrs');
  assert.equal((await save()).metric, 'hours');

  await click('#tabs [data-tab=day]');
  await tap('Finish a novel', '[data-do=more]');
  await tap('Finish a novel', '[data-do=more]');
  assert.match(await says('Finish a novel'), /2 books today 2 books this year, aiming for 50 books/);
  await tap('Piano', '[data-by="0.5"]');
  await tap('Piano', '[data-do=amount]');
  assert.equal(await run("document.querySelector('#amount [name=minutes]').value"), '30');
  await run("document.querySelector('#amount [name=n]').value = 1");
  await click('#amount .primary');
  assert.match(await says('Piano'), /1 h 30 min today 1 h 30 min this week, aiming for \d/);
  await wait(300);
  assert.deepEqual((await sheet('Checkins')).slice(-2).map((c) => c.answer), [2, 1.5]);
  await click('#tabs [data-tab=overview]');
  assert.match(await says('Finish a novel'), /2 books Aiming for 50 books/);
  // opening the goal again changes nothing
  await click('#tabs [data-tab=goals]');
  await editLast();
  await click('main [data-do=back]');
  assert.equal(await title(), '2027');
});

test('something to avoid', async () => {
  await open();
  await newGoal('Phone in bed');
  await pick('aim', 'avoid');
  assert.match(await text('#name-label'), /avoid/);
  assert.equal(await run("document.getElementById('often').hidden"), true);
  const g = await save();
  assert.deepEqual([g.rule, g.targetOp, g.target, g.period], ['manual', 'max', 0, 'day']);
  await editLast();
  await click('main [data-do=back]'); // nothing changed, so no question
  assert.equal(await title(), '2027');
  await editLast();
  await pick('okay', 'some');
  await fill('target', '2');
  const some = await save();
  assert.deepEqual([some.targetOp, some.target, some.period, some.series], ['max', 2, 'week', g.series]);
  await editLast();
  await pick('track', 'auto'); // nothing of "avoid" is left behind
  assert.deepEqual(await run("[...document.querySelectorAll('#goal :checked')].map((e) => e.value).includes('avoid')"), false);
  await fill('a', '85');
  const auto = await save();
  assert.deepEqual([auto.rule, auto.targetOp, auto.target, auto.period], ['value', 'min', 1, 'day']);
});

test('from doing to avoiding says that it becomes a new goal', async () => {
  await open();
  await click('#tabs [data-tab=goals]');
  await click('[data-do=edit]');
  const before = await sheet('Goals');
  assert.equal(await run("document.getElementById('turned').hidden"), true);
  await pick('aim', 'avoid');
  assert.deepEqual(await run("['turned', 'when'].map((id) => document.getElementById(id).hidden)"), [false, true]);
  await pick('aim', 'do');
  assert.deepEqual(await run("['turned', 'when'].map((id) => document.getElementById(id).hidden)"), [true, false]);
  assert.equal(await run("document.querySelector('#goal [name=target]').value"), '5'); // as it was
  await pick('aim', 'avoid');
  await save();
  const after = await sheet('Goals');
  assert.equal(after.length, before.length + 1);
  const made = after.find((g) => !before.some((b) => b.id === g.id));
  assert.equal(made.from, '2027-06-10');
  assert.ok(!before.some((b) => b.series === made.series));
});

test('a day without it gets the check mark', async () => {
  await open();
  await newGoal('Phone in bed');
  await pick('aim', 'avoid');
  const { series } = await save();
  await click('#tabs [data-tab=day]');
  const card = "[...document.querySelectorAll('.goal')].find((e) => /Phone/.test(e.innerText))";
  assert.match(await run(card + ".innerText.replace(/\\s+/g, ' ')"), /Did it happen\? No Yes$/);
  await run(card + ".querySelector('.pill.go').click()");
  assert.equal(await run(card + ".querySelector('.state.y').getAttribute('aria-label')"), 'Phone in bed: No. Change');
  await wait(200);
  assert.equal((await sheet('Checkins')).find((c) => c.series === series).answer, 0);
});

test('progress shows the days without it first', async () => {
  await open();
  await newGoal('Phone in bed');
  await pick('aim', 'avoid');
  await save();
  const card = (name) => `[...document.querySelectorAll('main .goal')].find((e) => e.innerText.includes('${name}'))`;
  await click('#tabs [data-tab=day]');
  await run(card('Phone') + ".querySelector('.pill.go').click()");
  await click('#tabs [data-tab=overview]');
  assert.match(await run(card('Phone') + '.innerText'), /1 day without\s+It didn’t happen/);
  assert.match(await run(card('Alcohol') + '.innerText'), /\d+ days without\s+It happened \d+ times, up to 2 a week is okay/);
  await run(card('Phone') + '.click()'); // never happened, and still something to show
  assert.match(await text('main'), /1\s*day without/);
  assert.equal(await run("document.querySelectorAll('main .grid .l3').length"), 1);
  await click('main [data-do=back]');
  await run(card('Alcohol') + '.click()');
  assert.match(await text('main'), /How often it happened per week[^]*The days without it/);
});
