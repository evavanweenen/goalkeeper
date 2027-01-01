const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '../src/Rules.html'), 'utf8');
const Rules = new Function(html.replace(/<\/?script>/g, '') + '\nreturn Rules;')();

const server = fs.readFileSync(path.join(__dirname, '../src/Fields.gs'), 'utf8');
Rules.setFields(new Function(server + '\nreturn FIELDS;')());

const goal = (o) => ({ id: 'g', series: 's', name: 'Goal', rule: 'manual', metric: '', op: 'min', a: '', b: '',
  minMinutes: 0, target: 1, targetOp: 'min', period: 'day', from: '2027-01-01', to: '2027-12-31', ...o });
const data = (o) => ({ today: '2027-06-30', checkins: {}, days: {}, activities: {},
  sportsFrom: null, sportsThrough: null, ...o });
const answers = (days, value = 1) => Object.fromEntries(days.map((d) => [d, { s: value }]));

test('bedtime window across midnight', () => {
  assert.equal(Rules.inWindow('00:10', '23:00', '00:30'), true);
  assert.equal(Rules.inWindow('23:00', '23:00', '00:30'), true);
  assert.equal(Rules.inWindow('00:31', '23:00', '00:30'), false);
  assert.equal(Rules.inWindow('22:59', '23:00', '00:30'), false);
  assert.equal(Rules.inWindow('07:00', '06:30', '07:30'), true);
});

test('weeks start on Monday and cross New Year', () => {
  assert.deepEqual(Rules.periodRange('week', '2027-01-01'), { start: '2026-12-28', end: '2027-01-03' });
  assert.deepEqual(Rules.periodRange('month', '2028-02-10'), { start: '2028-02-01', end: '2028-02-29' });
});

test('the partial first week asks for a share of the target', () => {
  const g = goal({ period: 'week', target: 5 });
  const p = Rules.progress(g, [g], '2027-01-02', data({ checkins: answers(['2027-01-01', '2027-01-02']) }));
  assert.equal(p.target, 2); // 3 of 7 days
  assert.equal(p.status, 'met');
});

test('a crown is a score of 85 or higher', () => {
  const g = goal({ rule: 'value', metric: 'sleep_score', a: 85, period: 'year', target: 2 });
  const d = data({ days: { '2027-02-01': { sleep_score: 85 }, '2027-02-02': { sleep_score: 84 }, '2027-02-03': { sleep_score: 91 } } });
  assert.equal(Rules.dayResult(g, '2027-02-02', d).met, false);
  assert.equal(Rules.progress(g, [g], '2027-02-03', d).count, 2);
  assert.equal(Rules.progress(g, [g], '2027-02-03', d).status, 'met');
});

test('missing data is unknown, not missed', () => {
  const g = goal({ rule: 'value', metric: 'sleep_score', a: 85 });
  assert.equal(Rules.dayResult(g, '2027-02-01', data()).met, null);
  assert.equal(Rules.progress(g, [g], '2027-02-01', data()).status, 'unknown');
  const w = goal({ period: 'week', target: 5 });
  assert.equal(Rules.progress(w, [w], '2027-02-01', data()).status, 'unknown');
  const no = data({ checkins: answers(['2027-02-01', '2027-02-02', '2027-02-03'], 0) });
  assert.equal(Rules.progress(w, [w], '2027-02-01', no).status, 'missed'); // 4 days left cannot reach 5
});

test('manual answers override automatic ones', () => {
  const g = goal({ rule: 'value', metric: 'sleep_score', a: 85 });
  const d = data({ days: { '2027-02-01': { sleep_score: 60 } }, checkins: answers(['2027-02-01']) });
  const r = Rules.dayResult(g, '2027-02-01', d);
  assert.equal(r.met, true);
  assert.equal(r.changed, true);
  assert.equal(r.value, 60);
});

test('changing a goal mid-year leaves earlier days alone', () => {
  const a = goal({ id: 'a', rule: 'value', metric: 'sleep_score', a: 85, period: 'year', target: 3, to: '2027-03-31' });
  const b = goal({ id: 'b', rule: 'value', metric: 'sleep_score', a: 80, period: 'year', target: 5, from: '2027-04-01' });
  const d = data({ days: { '2027-03-01': { sleep_score: 82 }, '2027-03-02': { sleep_score: 86 }, '2027-04-02': { sleep_score: 82 } } });
  const p = Rules.progress(b, [a, b], '2027-04-02', d);
  assert.equal(p.count, 2);
  assert.equal(p.target, 5);
});

test('activities are counted by sport, including sub-types', () => {
  const g = goal({ rule: 'activity', metric: 'running', period: 'week', target: 3, minMinutes: 20 });
  const d = data({ sportsFrom: '2027-01-01', sportsThrough: '2027-06-30', activities: {
    '2027-02-01': [{ type: 'trail_running', minutes: 40 }, { type: 'running', minutes: 30 }],
    '2027-02-02': [{ type: 'running', minutes: 10 }],
    '2027-02-03': [{ type: 'road_biking', minutes: 60 }] } });
  const p = Rules.progress(g, [g], '2027-02-03', d);
  assert.equal(p.count, 2);
  assert.equal(p.status, 'missed');
  assert.equal(Rules.dayShare([g], '2027-02-03', d), null); // a rest day is not a failure
});

test('no activity is unknown before Garmin has covered the day', () => {
  const g = goal({ rule: 'activity', metric: 'any' });
  assert.equal(Rules.dayResult(g, '2027-02-01', data()).met, null);
  assert.equal(Rules.dayResult(g, '2027-06-30', data({ sportsFrom: '2027-01-01', sportsThrough: '2027-06-30' })).met, null);
});

test('steps so far today are not a failure yet', () => {
  const g = goal({ rule: 'value', metric: 'steps', a: 8000 });
  assert.equal(Rules.dayResult(g, '2027-06-30', data({ days: { '2027-06-30': { steps: 3000 } } })).met, null);
  assert.equal(Rules.dayResult(g, '2027-06-30', data({ days: { '2027-06-30': { steps: 9000 } } })).met, true);
  assert.equal(Rules.dayResult(g, '2027-06-29', data({ days: { '2027-06-29': { steps: 3000 } } })).met, false);
});

test('"at most" goals', () => {
  const g = goal({ period: 'week', target: 1, targetOp: 'max' });
  const week = ['2027-02-01', '2027-02-02', '2027-02-03', '2027-02-04', '2027-02-05', '2027-02-06', '2027-02-07'];
  assert.equal(Rules.progress(g, [g], week[0], data({ checkins: answers(week, 0) })).status, 'met');
  assert.equal(Rules.progress(g, [g], week[0], data({ checkins: answers(week.slice(0, 2)) })).status, 'missed');
});

test('year summary counts finished weeks and the running one', () => {
  const g = goal({ period: 'week', target: 1, from: '2027-06-14' });
  const s = Rules.yearSummary(g, [g], 2027, data({ checkins: answers(['2027-06-15', '2027-06-22']) }));
  assert.deepEqual([s.met, s.open, s.current.start], [2, 1, '2027-06-28']);
});

test('a total adds up daily values, and a missing day keeps it undecided', () => {
  const g = goal({ rule: 'sum', metric: 'garmin_intensity_min', period: 'week', target: 150 });
  const days = { '2027-02-01': { garmin_intensity_min: 90 }, '2027-02-03': { garmin_intensity_min: 40.25 } };
  const p = Rules.progress(g, [g], '2027-02-03', data({ days }));
  assert.deepEqual([p.count, p.status], [130.3, 'unknown']);
  for (let i = 1; i <= 7; i++) days['2027-02-0' + i] = days['2027-02-0' + i] || { garmin_intensity_min: 0 };
  assert.equal(Rules.progress(g, [g], '2027-02-03', data({ days })).status, 'missed');
  days['2027-02-07'] = { garmin_intensity_min: 20 };
  assert.equal(Rules.progress(g, [g], '2027-02-03', data({ days })).status, 'met');
  assert.equal(Rules.dayShare([g], '2027-02-03', data({ days })), null);
});

test('no meditation on a day with other data counts as 0', () => {
  const g = goal({ rule: 'sum', metric: 'mindful_min', period: 'week', target: 10 });
  assert.equal(Rules.dayResult(g, '2027-02-01', data({ days: { '2027-02-01': { sleep_score: 80 } } })).value, 0);
  assert.equal(Rules.dayResult(g, '2027-02-01', data()).value, null);
});

test('a break lowers the week target, and a whole week off is paused', () => {
  const g = goal({ period: 'week', target: 5 });
  const days = ['2027-02-01', '2027-02-02', '2027-02-03'];
  const d = data({ checkins: answers(days), breaks: [{ from: '2027-02-04', to: '2027-02-14' }] });
  const p = Rules.progress(g, [g], '2027-02-01', d);
  assert.deepEqual([p.target, p.count, p.status], [2, 3, 'met']); // 3 of 7 days
  assert.equal(Rules.progress(g, [g], '2027-02-08', d).status, 'paused');
  assert.equal(Rules.dayShare([g], '2027-02-05', d), null);
  const two = goal({ period: 'week', target: 5, from: '2027-02-01', to: '2027-02-14' });
  const s = Rules.yearSummary(two, [two], 2027, d);
  assert.deepEqual([s.met, s.missed, s.paused, s.count], [1, 0, 1, 3]);
});

test('a break without an end runs on, and "at most" goals ignore it', () => {
  const g = goal({ period: 'week', target: 2, targetOp: 'max' });
  const d = data({ breaks: [{ from: '2027-02-03', to: '' }], checkins: answers(['2027-02-01', '2027-02-04', '2027-02-05', '2027-02-06']) });
  assert.equal(Rules.progress(g, [g], '2027-02-01', d).count, 1);
  assert.equal(Rules.progress(goal(), [goal()], '2027-05-01', d).status, 'paused');
});

test('sport totals add up kilometres of one sport', () => {
  const g = goal({ rule: 'sum', metric: 'cycling', a: 'km', period: 'year', target: 1500 });
  const d = data({ sportsFrom: '2027-01-01', sportsThrough: '2027-06-30', activities: {
    '2027-03-01': [{ type: 'road_biking', km: 40.25, minutes: 90 }, { type: 'running', km: 10, minutes: 60 }],
    '2027-03-02': [{ type: 'indoor_cycling', km: null, minutes: 30 }],
    '2027-04-05': [{ type: 'cycling', km: 20, minutes: 60 }]
  } });
  assert.equal(Rules.progress(g, [g], '2027-06-30', d).count, 60.3);
  assert.equal(Rules.dayResult(g, '2027-03-03', d).value, 0); // a rest day
  assert.equal(Rules.dayResult(g, '2027-06-30', d).value, null); // today is not complete yet
  const hours = { ...g, a: 'hours' };
  assert.equal(Rules.progress(hours, [hours], '2027-06-30', d).count, 3);
});

test('changing a goal from times to km does not mix the two', () => {
  const old = goal({ id: 'a', rule: 'activity', metric: 'cycling', period: 'year', target: 50, to: '2027-03-31' });
  const now = goal({ id: 'b', rule: 'sum', metric: 'cycling', a: 'km', period: 'year', target: 1500, from: '2027-04-01' });
  const d = data({ activities: { '2027-03-01': [{ type: 'cycling', km: 40, minutes: 90 }], '2027-04-05': [{ type: 'cycling', km: 20, minutes: 60 }] } });
  assert.equal(Rules.progress(now, [old, now], '2027-06-30', d).count, 20);
});

test('a sport goal can ask for a time of day', () => {
  const g = goal({ rule: 'activity', metric: 'walking', a: '15:00', b: '16:00' });
  const d = data({ sportsFrom: '2027-01-01', sportsThrough: '2027-06-30', activities: {
    '2027-03-01': [{ type: 'walking', start: '15:20', minutes: 30 }],
    '2027-03-02': [{ type: 'walking', start: '18:00', minutes: 30 }]
  } });
  assert.equal(Rules.dayResult(g, '2027-03-01', d).met, true);
  assert.equal(Rules.dayResult(g, '2027-03-02', d).met, false);
});

test('a free day does not count against a weekly goal', () => {
  const run = goal({ series: 'run', period: 'week', target: 2 }), daily = goal({ series: 'daily' });
  const d = data({ checkins: { '2027-03-02': { run: 0, daily: 1 }, '2027-03-03': { run: 1, daily: 0 }, '2027-03-04': { run: 0 } } });
  assert.equal(Rules.dayShare([run, daily], '2027-03-02', d), 1);
  assert.equal(Rules.dayShare([run, daily], '2027-03-03', d), 0.5);
  assert.equal(Rules.dayShare([run], '2027-03-04', d), null);
});

test('the week around New Year is not counted in both years', () => {
  const g = goal({ from: '2026-01-01', period: 'week', target: 3 });
  const d = data({ checkins: answers(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']) });
  assert.equal(Rules.yearSummary(g, [g], 2026, d).count, 4);
  assert.equal(Rules.yearSummary(g, [g], 2027, d).count, 2);
  assert.equal(Rules.progress(g, [g], '2027-01-02', d).count, 6); // the week itself stays whole
});

test('number goals add up what you fill in', () => {
  const books = goal({ rule: 'amount', metric: 'books', period: 'year', target: 50 });
  const piano = goal({ rule: 'amount', metric: 'hours', period: 'week', target: 3 });
  const water = goal({ rule: 'amount', metric: 'glasses', period: 'day', target: 8 });
  const d = data({ checkins: { '2027-03-01': { s: 2 }, '2027-03-02': { s: 0.25 }, '2027-03-09': { s: 9 }, '2027-06-30': { s: 3 } } });
  assert.equal(Rules.progress(books, [books], '2027-06-30', d).count, 14.25);
  const week = Rules.progress(piano, [piano], '2027-03-03', d);
  assert.deepEqual([week.count, week.status], [2.25, 'missed']); // nothing noted is zero, not unknown
  assert.deepEqual(['2027-03-01', '2027-03-08', '2027-03-09', '2027-06-30'].map((x) => Rules.dayResult(water, x, d).met), [false, null, true, null]);
  assert.equal(Rules.dayShare([books, piano], '2027-03-01', d), null);
});

test('something to avoid: a day without it is a good day', () => {
  const never = goal({ target: 0, targetOp: 'max' }), some = goal({ target: 1, targetOp: 'max', period: 'week' });
  const d = data({ checkins: { ...answers(['2027-02-01'], 0), ...answers(['2027-02-02'], 1), ...answers(['2027-02-05'], 0) }, breaks: [{ from: '2027-02-05', to: '2027-02-05' }] });
  const shares = (g) => ['2027-02-01', '2027-02-02', '2027-02-03', '2027-02-05'].map((x) => Rules.dayShare([g], x, d));
  assert.deepEqual(shares(never), [1, 0, null, null]); // without, with, no answer, a break
  assert.deepEqual(shares(some), [1, null, null, null]);
  assert.equal(Rules.progress(never, [never], '2027-02-01', d).status, 'met');
  assert.equal(Rules.progress(never, [never], '2027-02-02', d).status, 'missed');
  assert.equal(Rules.progress(never, [never], '2027-02-03', d).status, 'unknown');
  assert.deepEqual(Rules.daysWithout(never, [never], '2027-02-01', '2027-02-07', d), ['2027-02-01']);
  assert.equal(Rules.dayShare([goal({ rule: 'activity', metric: 'any', targetOp: 'max' })], '2027-02-01', d), null);
});
