const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fakeGoogle } = require('./fake-google.js');

const src = path.join(__dirname, '../src');
const code = fs.readdirSync(src).filter((f) => f.endsWith('.gs')).map((f) => fs.readFileSync(path.join(src, f), 'utf8')).join('\n');
const NAMES = ['getYear', 'saveAnswer', 'saveGoal', 'stopGoal', 'deleteGoal', 'copyGoals', 'setup', 'dailyImport',
  'importRecent_', 'importHistory', 'continueHistory', 'connectGarmin', 'clock_', 'readTable_', 'addDays_'];

function app(date = '2027-02-10') {
  const { services, state } = fakeGoogle(() => new Date(date + 'T12:00:00'));
  const api = new Function(...Object.keys(services), code + `\nreturn { ${NAMES.join(', ')} };`)(...Object.values(services));
  api.setup();
  return { api, state };
}
const between = (url, d, a, b) => { const q = new URL(url).searchParams; return d >= q.get(a) && d <= q.get(b); };
function answers(url) {
  const pick = (list) => [200, { data: list.filter((x) => between(url, x.day, 'start_date', 'end_date')), next_token: null }];
  if (url.includes('/daily_sleep')) return pick([{ day: '2027-02-09', score: 87 }, { day: '2027-02-10', score: null }]);
  if (url.includes('/daily_readiness')) return pick([{ day: '2027-02-09', score: 80 }]);
  if (url.includes('/daily_activity')) return pick([{ day: '2027-02-09', score: 90, steps: 9500 }]);
  if (url.includes('usercollection/sleep')) return pick([
    { day: '2027-02-09', type: 'late_nap', bedtime_start: '2027-02-08T15:00:00+01:00', bedtime_end: '2027-02-08T15:30:00+01:00', time_in_bed: 1800 },
    { day: '2027-02-09', type: 'long_sleep', bedtime_start: '2027-02-08T23:50:30+01:00', bedtime_end: '2027-02-09T07:30:00+01:00',
      latency: 900, time_in_bed: 27570, total_sleep_duration: 25200, deep_sleep_duration: 5400, rem_sleep_duration: 6000, average_hrv: 60, lowest_heart_rate: 48 }]);
  if (url.endsWith('/token')) return [200, 'jwt\n'];
  if (url.includes('/activities')) return [200, between(url, '2027-02-08', 'startDate', 'endDate') ? [
    { activityId: 123, activityName: '=Morning Run', startTimeLocal: '2027-02-08 07:10:00', activityType: { typeKey: 'trail_running' }, duration: 1830.4, distance: 5012 }] : []];
  if (url.includes('/dailysummaries')) return [200, { data: [{ calendarDate: '2027-02-09', movement: { steps: 9100 } }] }];
  throw new Error('Unexpected ' + url);
}
const goal = (o) => ({ name: 'Breakfast', rule: 'manual', metric: '', op: 'min', a: '', b: '', minMinutes: null,
  target: 5, targetOp: 'min', period: 'week', from: '2027-01-01', to: '2027-12-31', ...o });

test('importing twice gives the same rows', () => {
  const { api, state } = app();
  Object.assign(state.props, { OURA_CLIENT_ID: 'x', GARMIN_KEY: 'k' });
  state.respond = answers;
  assert.deepEqual(api.importRecent_(), []);
  const first = JSON.stringify([api.readTable_('Oura'), api.readTable_('Garmin_Activities'), api.readTable_('Garmin_Daily')]);
  assert.deepEqual(api.importRecent_(), []);
  assert.equal(JSON.stringify([api.readTable_('Oura'), api.readTable_('Garmin_Activities'), api.readTable_('Garmin_Daily')]), first);

  const y = api.getYear(2027), night = y.oura['2027-02-09'];
  assert.equal(night.sleep_score, 87);
  assert.deepEqual([night.bedtime, night.asleep_at, night.wake_time, night.sleep_hours], ['23:50', '00:05', '07:30', 7]);
  assert.deepEqual([y.activities['2027-02-08'][0].type, y.activities['2027-02-08'][0].minutes], ['trail_running', 31]);
  assert.equal(y.activities['2027-02-08'][0].name, '=Morning Run');
  assert.equal(state.sheets.Garmin_Activities.cells()[1][4], ' =Morning Run'); // not a formula
  assert.equal(y.garmin['2027-02-09'].garmin_steps, 9100);
});

test('a late score is filled in, and a missing one never erases it', () => {
  const { api, state } = app();
  state.props.OURA_CLIENT_ID = 'x';
  state.respond = answers;
  api.importRecent_();
  state.respond = (url) => url.includes('/daily_sleep')
    ? [200, { data: [{ day: '2027-02-09', score: null }, { day: '2027-02-10', score: 91 }] }] : [200, { data: [] }];
  api.importRecent_();
  const y = api.getYear(2027);
  assert.deepEqual([y.oura['2027-02-09'].sleep_score, y.oura['2027-02-10'].sleep_score], [87, 91]);
});

test('a Garmin problem does not block Oura, and is emailed', () => {
  const { api, state } = app();
  Object.assign(state.props, { OURA_CLIENT_ID: 'x', GARMIN_KEY: 'k' });
  state.respond = (url) => url.includes('garmin') ? [401, 'no'] : answers(url);
  api.dailyImport();
  assert.equal(api.getYear(2027).oura['2027-02-09'].sleep_score, 87);
  assert.equal(state.mails.length, 1);
  assert.match(state.mails[0].body, /Garmin answered with error 401/);
  assert.equal(api.getYear(2027).status.problems.length, 1);
});

test('unknown Garmin fields give a clear message', () => {
  const { api, state } = app();
  state.respond = (url) => url.endsWith('/token') ? [200, 'jwt'] : [200, [{ activityId: 1, begin: 'x' }]];
  assert.throws(() => api.connectGarmin('key', '2028-01-01'), /Fields: activityId, begin/);
  assert.equal(state.props.GARMIN_KEY, undefined);
});

test('history continues until the chosen year without gaps', () => {
  const { api, state } = app();
  state.props.OURA_CLIENT_ID = 'x';
  const seen = [];
  state.respond = (url) => {
    if (url.includes('/daily_sleep')) { const q = new URL(url).searchParams; seen.push([q.get('start_date'), q.get('end_date')]); }
    return [200, { data: [] }];
  };
  api.importHistory(2026);
  api.continueHistory();
  assert.equal(state.props.HISTORY_NEXT, undefined);
  assert.equal(seen.at(-1)[0], '2025-12-31'); // 1 January with one extra day
  for (let i = 1; i < seen.length; i++) assert.equal(api.addDays_(seen[i][1], -1), seen[i - 1][0]);
  assert.deepEqual(state.triggers.map((t) => t.getHandlerFunction()), ['dailyImport']);
});

test('answers are saved, changed and cleared', () => {
  const { api, state } = app();
  api.saveAnswer('2027-02-10', 's1', 'Breakfast', 1);
  api.saveAnswer('2027-02-10', 's1', 'Breakfast', 0);
  assert.equal(state.sheets.Checkins.cells().length, 2);
  assert.equal(api.getYear(2027).checkins['2027-02-10'].s1, 0);
  api.saveAnswer('2027-02-10', 's1', 'Breakfast', null);
  assert.deepEqual(api.getYear(2027).checkins, {});
});

test('editing from today keeps the old version, also when edited twice', () => {
  const { api } = app();
  const [g] = api.saveGoal(goal(), 'year', '2027-02-10');
  let list = api.saveGoal({ ...g, target: 6 }, 'today', '2027-02-10');
  assert.deepEqual(list.map((x) => [x.target, x.from, x.to]), [[5, '2027-01-01', '2027-02-09'], [6, '2027-02-10', '2027-12-31']]);
  list = api.saveGoal({ ...list[1], target: 7 }, 'today', '2027-02-10');
  assert.deepEqual(list.map((x) => x.target), [5, 7]);
  list = api.saveGoal({ ...list[1], target: 4 }, 'year', '2027-02-10');
  assert.deepEqual(list.map((x) => [x.target, x.from, x.to]), [[4, '2027-01-01', '2027-12-31']]);
});

test('an emptied field is really emptied', () => {
  const { api } = app();
  const [g] = api.saveGoal(goal({ rule: 'activity', metric: 'running', minMinutes: 20 }), 'year', '2027-02-10');
  assert.equal(api.saveGoal({ ...g, minMinutes: null }, 'year', '2027-02-10')[0].minMinutes, null);
});

test('stopping keeps history; copying skips stopped goals', () => {
  const { api } = app();
  const [a] = api.saveGoal(goal({ name: 'A' }), 'year', '2027-02-10');
  api.saveGoal(goal({ name: 'B' }), 'year', '2027-02-10');
  assert.equal(api.stopGoal(a.series, '2027-02-10')[0].to, '2027-02-09');
  const next = api.copyGoals(2028).filter((g) => g.from === '2028-01-01');
  assert.deepEqual(next.map((g) => [g.name, g.to]), [['B', '2028-12-31']]);
  assert.throws(() => api.copyGoals(2028), /already has goals/);
});

test('nonsense goals are refused', () => {
  const { api } = app();
  assert.throws(() => api.saveGoal(goal({ name: ' ' }), 'year', '2027-02-10'), /name/);
  assert.throws(() => api.saveGoal(goal({ rule: 'time', a: '22:00' }), 'year', '2027-02-10'), /both times/);
  assert.throws(() => api.saveGoal(goal({ to: '2026-01-01' }), 'year', '2027-02-10'), /before/);
});
