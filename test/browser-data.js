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
