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

/** Made-up days: trends, weekends and days that resemble the day before, as in real data. */
function simulate(seed, days, effect) {
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const noise = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
  const walk = (keep) => { let v = 0; return () => (v = keep * v + Math.sqrt(1 - keep * keep) * noise()); };
  const ids = ['sleep_score', 'hrv', 'lowest_hr', 'deep_hours', 'readiness_score', 'stress_min', 'garmin_battery_high'];
  const health = ids.map(() => ({ next: walk(0.4), slow: walk(0.98), weekend: noise() * 0.5 }));
  const own = Array.from({ length: 12 }, (_, i) => ({ next: walk(0.3), slow: walk(0.98), weekend: noise() * 0.5, often: i % 3 ? 0.3 : -0.3 }));
  const goals = own.map((_, i) => goal({ id: 'g' + i, series: 's' + i, name: 'Habit ' + i, from: '2026-01-01' }));
  const d = { ...data(), today: Rules.addDays('2026-01-01', days), breaks: [] };
  let before = 0;
  for (let i = 0; i < days; i++) {
    const date = Rules.addDays('2026-01-01', i), weekend = Rules.weekday(date) > 4;
    d.days[date] = Object.fromEntries(ids.map((id, k) => [id, 50 + 8 * (health[k].next() + health[k].slow() + (weekend ? health[k].weekend : 0) - (k === 1 ? effect * before : 0))]));
    d.checkins[date] = Object.fromEntries(own.map((h, k) => ['s' + k, h.next() + h.slow() + (weekend ? h.weekend : 0) > h.often + 0.3 ? 1 : 0]));
    before = d.checkins[date].s0;
  }
  return { goals, d };
}

test('unrelated habits and health give fewer than one false connection', () => {
  for (const days of [60, 180, 365]) {
    let found = 0;
    const runs = 30;
    for (let i = 1; i <= runs; i++) {
      const { goals, d } = simulate(i * 7919, days, 0);
      found += Stats.connections(goals, d).clear.length;
    }
    assert.ok(found / runs < 1, days + ' days: ' + found / runs);
    if (process.env.SHOW) console.log(days, 'days, false connections on average', found / runs);
  }
});

test('a real connection is found, with the right day and direction', () => {
  let right = 0;
  for (let i = 1; i <= 10; i++) {
    const { goals, d } = simulate(i * 104729, 300, 1.2);
    const hit = Stats.connections(goals, d).clear.find((c) => c.habit.name === 'Habit 0' && c.health === 'hrv');
    if (hit && hit.diff < -4 && hit.diff > -16) right++;
  }
  assert.ok(right >= 9, right + ' of 10');
});

test('bedtime goes with the same night, and a break is left out', () => {
  const { d } = simulate(5, 200, 0);
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  Object.values(d.days).forEach((row) => {
    const late = Math.floor(rnd() * 120);
    row.bedtime = Stats.clock(1380 + late);
    row.deep_hours = 2 - late / 120 + rnd() * 0.3;
  });
  const [first] = Stats.connections([], d).clear;
  assert.deepEqual([first.habit.id, first.health, first.diff < 0], ['bedtime', 'deep_hours', true]);
  d.breaks = [{ id: 'b', from: '2026-01-01', to: '2026-12-31' }];
  assert.deepEqual(Stats.connections([], d).clear, []);
});

test('with little data it says how many days there are', () => {
  const { goals, d } = simulate(9, 20, 1);
  const c = Stats.connections(goals, d);
  assert.deepEqual([c.clear.length, c.maybe.length, c.needed], [0, 0, 30]);
  assert.ok(c.days > 10 && c.days < 20);
});

test('stats of something to avoid', () => {
  const g = goal({ target: 0, targetOp: 'max', from: '2027-03-01' });
  const s = Stats.goal(g, [g], 2027, data({ today: '2027-03-21', checkins: { '2027-03-02': { s: 0 }, '2027-03-03': { s: 1 }, '2027-03-04': { s: 0 } } }));
  assert.deepEqual([s.total, s.without], [1, ['2027-03-02', '2027-03-04']]);
  // the same name, first as something to do: those answers mean the opposite and are left out
  const old = goal({ series: 'old', from: '2027-02-01', to: '2027-02-28' });
  const habit = Stats.habits([old, g], data({ checkins: { '2027-02-02': { old: 1 }, '2027-03-02': { s: 0 }, '2027-03-03': { s: 1 } } }))[0];
  assert.deepEqual(['2027-02-02', '2027-03-02', '2027-03-03', '2027-03-05'].map(habit.at), [null, 0, 1, null]);
});
