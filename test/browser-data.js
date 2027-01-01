/** The charts of health data, in a real Chrome. See browser.js. */
const { test, assert, run, until, has, click, text, open, q } = require('./chrome.js');

const choose = (name, value) => run(`(() => {
  const e = document.querySelector('main [name=${name}]');
  e.value = ${q(value)};
  if (e.value !== ${q(value)}) throw new Error('${name} has no choice ' + ${q(value)});
  e.dispatchEvent(new Event('change', { bubbles: true }));
})()`);
const clean = async (what) => {
  assert.equal(await run("/NaN|undefined|Infinity/.test(document.getElementById('main').innerHTML)"), false, what);
  assert.equal(await run('document.documentElement.scrollWidth > innerWidth'), false, what + ' is too wide');
};
const openData = async () => {
  await click('#tabs [data-tab=data]');
  await until(has('#data'));
};

test('any metric over any period', async () => {
  await open();
  await openData();
  for (const metric of ['sleep_score', 'bedtime', 'steps', 'sleep_hours', 'hrv']) {
    await choose('metric', metric);
    for (const span of ['week', 'month', 'quarter', 'year', 'all']) {
      await choose('span', span);
      assert.ok(await run(has('[data-chart=metric] .data')), metric + ' ' + span);
      await clean(metric + ' ' + span);
    }
  }
  await choose('metric', 'bedtime');
  assert.match(await text('.sum'), /2\d:\d\d earliest 2\d:\d\d average 0\d:\d\d latest/);
  await choose('span', 'own');
  await choose('from', '2027-03-01');
  await choose('to', '2027-03-07');
  assert.equal(await run("document.querySelectorAll('details tr').length"), 7);
  assert.match(await text('.centre'), /7 days before/);
  await choose('to', '2027-02-01');
  assert.match(await text('main'), /Choose a first and a last day/);
});

test('the days of a goal are marked, and your choice is kept', async () => {
  await open();
  await openData();
  await choose('metric', 'hrv');
  await choose('span', 'quarter');
  await choose('mark', 'Alcohol');
  assert.ok(await run("document.querySelectorAll('.marked').length") > 3);
  assert.match(await text('.legend'), /Alcohol, the night after/);
  await click('main [name=source][value=Garmin]');
  assert.equal(await run("document.querySelector('[name=metric]').value.startsWith('garmin_')"), true);
  await open('/', true);
  await openData();
  assert.equal(await run("document.querySelector('[name=span]').value"), 'quarter');
});

test('connections between habits and health are shown in a sentence', async () => {
  await open();
  await openData();
  await click('main [name=part][value=links]');
  const all = await text('main');
  assert.match(all, /After days with “Alcohol”, your night HRV is on average \d+(\.\d)? ms lower\. With: \d+ days\. Without: \d+ days\./);
  assert.match(all, /not what causes it/);
  await run("document.querySelectorAll('details').forEach((d) => { d.open = true; })");
  assert.ok(await run("document.querySelectorAll('.mean').length") >= 2);
  await clean('connections');

  // the same on the goal's own page
  await click('#tabs [data-tab=overview]');
  await run("[...document.querySelectorAll('[data-do=stats]')].find((b) => b.innerText.includes('Alcohol')).click()");
  await until(has('.link-card'));
});

test('without enough days, connections say how many are needed', async () => {
  await open();
  await run("['Oura', 'Garmin_Daily'].forEach((t) => testState.sheets[t].cells().splice(20))");
  await openData();
  await click('main [name=part][value=links]');
  assert.match(await text('main'), /at least 30 days with both/);
});

test('a new month starts with a look back at the last one', async () => {
  await open('/monday'); // 7 June
  await click('#main [data-do=month-back]');
  await until("(document.querySelector('main h1') || {}).textContent === 'Your May'");
  const all = await text('main');
  assert.match(all, /Breakfast \d+ times/);
  assert.match(all, /Run \d+ times \d+ more than in April/);
  assert.match(all, /Went to bed 2\d:\d\d (\d+ min (earlier|later) than|The same as) in April/);
  await clean('look back');
  await run('testBack()');
  assert.match(await text('main h1'), /Today/);

  await open(); // 10 June: no longer on Today, but still in Progress
  assert.equal(await run(has('#main [data-do=month-back]')), false);
  await click('#tabs [data-tab=overview]');
  await click('[data-month="2027-01"]');
  await until("(document.querySelector('main h1') || {}).textContent === 'Your January'");
  await clean('January');
});
