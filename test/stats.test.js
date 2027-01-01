const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '../src', f), 'utf8').replace(/<\/?script>/g, '');
const { Rules, Stats, Charts } = new Function(read('Rules.html') + read('Stats.html') + read('Charts.html') + '\nreturn { Rules, Stats, Charts };')();
Rules.setFields(new Function(read('Fields.gs') + '\nreturn FIELDS;')());

const goal = (o) => ({ id: 'g', series: 's', name: 'Goal', rule: 'manual', metric: '', op: 'min', a: '', b: '',
  minMinutes: 0, target: 1, targetOp: 'min', period: 'day', from: '2027-01-01', to: '2027-12-31', ...o });
const data = (o) => ({ today: '2027-03-31', checkins: {}, days: {}, activities: {}, sportsFrom: null, sportsThrough: null, ...o });

test('bedtimes before and after midnight average to a time at night', () => {
  const d = data({ days: { '2027-01-04': { bedtime: '23:30', wake_time: '07:00' }, '2027-01-05': { bedtime: '00:30' }, '2027-02-01': { bedtime: '22:00' } } });
  const points = Stats.values('bedtime', d, '2027-01-01', '2027-03-31');
  assert.deepEqual(Stats.averages(points, 'month').map((m) => [m.date, Stats.clock(m.y), m.n]), [['2027-01-01', '00:00', 2], ['2027-02-01', '22:00', 1]]);
  assert.equal(Stats.toNumber('wake_time', '07:00'), 420);
});

test('the smooth line is the average of the week around a day', () => {
  const points = [1, 2, 3, 4, 5, 6, 7, 8].map((y) => ({ date: '2027-01-0' + y, y }));
  assert.deepEqual(Stats.smooth(points).map((p) => p.y), [2.5, 3, 3.5, 4, 5, 5.5, 6, 6.5]);
});

test('stats of one goal', () => {
  const g = goal({ rule: 'amount', metric: 'hours', period: 'week', target: 3, from: '2027-03-01' });
  const s = Stats.goal(g, [g], 2027, data({ today: '2027-03-21', checkins: { '2027-02-28': { s: 9 }, '2027-03-02': { s: 1 }, '2027-03-09': { s: 2.5 }, '2027-03-10': { s: 1 } } }));
  assert.deepEqual(s.parts.map((p) => p.y), [1, 3.5, 0]);
  assert.deepEqual([s.total, s.average, s.best.start, s.done], [4.5, 1.5, '2027-03-08', 3]);
  assert.deepEqual(s.weekdays, [0, 2, 1, 0, 0, 0, 0]);
  assert.equal(s.running.at(-1).y, 4.5);
});

test('axes have round numbers that hold all values', () => {
  assert.deepEqual(Charts.axis(0, 7, false).ticks, [0, 2, 4, 6, 8]);
  assert.deepEqual(Charts.axis(41, 58, false).ticks, [40, 45, 50, 55, 60]);
  assert.deepEqual(Charts.axis(1330, 1450, true).ticks.map(Stats.clock), ['22:00', '23:00', '00:00', '01:00']);
  assert.equal(Charts.axis(5, 5, false).from, 5);
  assert.ok(Charts.axis(7.6, 7.6000000000001, false).ticks.length > 1);
});

test('something you do nearly every day shows its average per weekday', () => {
  const g = goal({ rule: 'amount', metric: 'glasses', target: 8, from: '2027-03-01' });
  const checkins = Object.fromEntries(Array.from({ length: 14 }, (_, i) => ['2027-03-' + String(i + 1).padStart(2, '0'), { s: i < 7 ? 4 : 8 }]));
  assert.deepEqual(Stats.goal(g, [g], 2027, data({ today: '2027-03-14', checkins })).weekdays, [6, 6, 6, 6, 6, 6, 6]);
});
