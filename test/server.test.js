const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fakeGoogle } = require('./fake-google.js');

const src = path.join(__dirname, '../src');
const code = fs.readdirSync(src).filter((f) => f.endsWith('.gs')).map((f) => fs.readFileSync(path.join(src, f), 'utf8')).join('\n');
const NAMES = ['getYear', 'getHistory', 'saveAnswer', 'saveGoal', 'stopGoal', 'deleteGoal', 'copyGoals', 'setup', 'dailyImport',
  'importRecent_', 'importHistory', 'continueHistory', 'connectGarmin', 'clock_', 'readTable_', 'addDays_',
  'saveGroups', 'saveBreak', 'endBreak', 'deleteBreak', 'extendCoverage_', 'upsert_', 'FIELDS'];

function app(date = '2027-02-10') {
  const { services, state } = fakeGoogle(() => new Date(date + 'T12:00:00'));
  const api = new Function(...Object.keys(services), code + `\nreturn { ${NAMES.join(', ')} };`)(...Object.values(services));
  api.setup();
  return { api, state };
}
/** The values of one day by name. */
function dayOf(year, date) {
  const row = year.days.rows[date] || [];
  return Object.fromEntries(year.days.fields.map((f, i) => [f, row[i]]));
}
const between = (url, d, a, b) => { const q = new URL(url).searchParams; return d >= q.get(a) && d <= q.get(b); };
function answers(url) {
  const pick = (list, key = 'day') => [200, { data: list.filter((x) => between(url, x[key], 'start_date', 'end_date')), next_token: null }];
  const is = (path) => new URL(url).pathname.endsWith(path);
  const day = '2027-02-09';
  if (is('/daily_sleep')) return pick([{ day, score: 87 }, { day: '2027-02-10', score: null }]);
  if (is('/daily_readiness')) return pick([{ day, score: 80, temperature_deviation: -0.123 }]);
  if (is('/daily_activity')) return pick([{ day, score: 90, steps: 9500, active_calories: 400, sedentary_time: 27000, high_activity_time: 1200, equivalent_walking_distance: 8123 }]);
  if (is('/daily_spo2')) return pick([{ day, spo2_percentage: { average: 97.26 }, breathing_disturbance_index: 3 }]);
  if (is('/daily_stress')) return pick([{ day, stress_high: 5400, recovery_high: 3600, day_summary: 'normal' }]);
  if (is('/daily_resilience')) return pick([{ day, level: 'solid' }]);
  if (is('/daily_cardiovascular_age')) return pick([{ day, vascular_age: 30 }]);
  if (is('/vO2_max')) return pick([{ day, vo2_max: 44.44 }]);
  if (is('/workout')) return pick([{ id: 'w1', day, activity: 'cycling', label: null, start_datetime: '2027-02-09T18:00:00+01:00', end_datetime: '2027-02-09T18:45:00+01:00', distance: 15000, calories: 300.4, intensity: 'moderate', source: 'confirmed' }]);
  if (is('/session')) return pick([{ day, type: 'meditation', start_datetime: '2027-02-09T20:00:00+01:00', end_datetime: '2027-02-09T20:10:00+01:00' }]);
  if (is('/enhanced_tag')) return pick([{ id: 't1', start_day: day, end_day: null, tag_type_code: 'tag_generic_late_meal', comment: 'pizza' }], 'start_day');
  if (is('usercollection/sleep')) return pick([
    { day, type: 'late_nap', bedtime_start: '2027-02-08T15:00:00+01:00', bedtime_end: '2027-02-08T15:30:00+01:00', time_in_bed: 1800, total_sleep_duration: 1440 },
    { day, type: 'long_sleep', bedtime_start: '2027-02-08T23:50:30+01:00', bedtime_end: '2027-02-09T07:30:00+01:00', efficiency: 91,
      latency: 900, time_in_bed: 27570, total_sleep_duration: 25200, deep_sleep_duration: 5400, rem_sleep_duration: 6000, average_hrv: 60, lowest_heart_rate: 48, average_breath: 14.25 }]);
  if (is('/token')) return [200, 'jwt\n'];
  if (is('/search/activities')) return [200, between(url, '2027-02-08', 'startDate', 'endDate') ? [
    { activityId: 123, activityName: '=Morning Run', startTimeLocal: '2027-02-08 07:10:00', activityType: { typeId: 6, typeKey: 'trail_running', parentTypeId: 1 },
      duration: 1830.4, distance: 5012, averageSpeed: 2.74, maxHR: 171, elevationGain: 88.4, summarizedExerciseSets: [] }] : []];
  if (is('/dailysummaries')) return [200, { data: [{ calendarDate: day, movement: { steps: { value: 9100, goal: 8000 }, floorsAscended: { value: 5 } },
    intensityMinutes: { goal: 150, moderate: 10, vigorous: 15 }, calories: { burnedActive: 500, burnedTotal: 2100 }, heartRate: { restingValue: 52 },
    stress: { avgLevel: -1 }, bodyBattery: { minValue: 20, maxValue: 88 }, hydration: { consumedInFractionalMl: 1500 } }] }];
  if (is('/dailySleepSummariesByDate')) return [200, [{ calendarDate: day, sleepTimeSeconds: 25200, sleepStartTimestampLocal: Date.UTC(2027, 1, 8, 23, 55), sleepEndTimestampLocal: '2027-02-09T07:20:00.0', sleepScores: { overall: { value: 82 } } }]];
  if (url.includes('/hrv/daily/')) return [200, { hrvSummaries: [{ calendarDate: day, lastNightAvg: 58, status: 'BALANCED' }] }];
  if (url.includes('/maxmet/daily/')) return [200, [{ generic: { calendarDate: day, vo2MaxPreciseValue: 45.6 }, cycling: null }]];
  if (url.includes('/fitnessage/')) return [200, { fitnessAge: 27.34 }];
  if (url.includes('/weight/range/')) return [200, { dailyWeightSummaries: [{ summaryDate: day, latestWeight: { weight: 70123, bodyFat: 22.33, muscleMass: 30500 } }] }];
  if (url.includes('/food/logs/')) return [200, { dailyNutritionContent: url.includes(day) ? { calories: 2000, protein: 80.5, carbs: 200, fat: 70 } : null }];
  if (url.includes('/menstrualcycle/summary/')) return [200, url.includes(day) ? { dayInCycle: 3, periodLength: 5 } : {}];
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

  const y = api.getYear(2027), night = dayOf(y, '2027-02-09');
  assert.equal(night.sleep_score, 87);
  assert.deepEqual([night.bedtime, night.asleep_at, night.wake_time, night.sleep_hours], ['23:50', '00:05', '07:30', 7]);
  assert.deepEqual([y.activities['2027-02-08'][0].type, y.activities['2027-02-08'][0].minutes], ['trail_running', 31]);
  assert.equal(y.activities['2027-02-08'][0].name, '=Morning Run');
  assert.equal(state.sheets.Garmin_Activities.cells()[1][4], ' =Morning Run'); // not a formula
  assert.equal(night.garmin_steps, 9100);
});

test('a late score is filled in, and a missing one never erases it', () => {
  const { api, state } = app();
  state.props.OURA_CLIENT_ID = 'x';
  state.respond = answers;
  api.importRecent_();
  state.respond = (url) => new URL(url).pathname.endsWith('/daily_sleep')
    ? [200, { data: [{ day: '2027-02-09', score: null }, { day: '2027-02-10', score: 91 }] }] : [200, { data: [] }];
  api.importRecent_();
  const y = api.getYear(2027);
  assert.deepEqual([dayOf(y, '2027-02-09').sleep_score, dayOf(y, '2027-02-10').sleep_score], [87, 91]);
});

test('a Garmin problem does not block Oura, and is emailed', () => {
  const { api, state } = app();
  Object.assign(state.props, { OURA_CLIENT_ID: 'x', GARMIN_KEY: 'k' });
  state.respond = (url) => url.includes('garmin') ? [401, 'no'] : answers(url);
  api.dailyImport();
  assert.equal(dayOf(api.getYear(2027), '2027-02-09').sleep_score, 87);
  assert.equal(state.mails.length, 1);
  assert.match(state.mails[0].body, /Garmin refused access.*error 401/);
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

test('more activities than fit on one page are all imported', () => {
  const { api, state } = app();
  api.saveGroups(['workouts']);
  const all = Array.from({ length: 120 }, (_, i) => ({ activityId: i + 1, startTimeLocal: '2027-02-08 07:10:00', activityType: { typeKey: 'running' }, duration: 1800 }));
  state.respond = (url) => {
    if (url.endsWith('/token')) return [200, 'jwt'];
    if (url.includes('/dailysummaries')) return [200, { data: [] }];
    const q = new URL(url).searchParams;
    return [200, all.slice(+q.get('start'), +q.get('start') + +q.get('limit'))];
  };
  api.connectGarmin('key', '2028-01-01');
  assert.equal(api.readTable_('Garmin_Activities').length, 120);
});

test('every group fills its fields, and sensitive groups are off until you choose them', () => {
  const { api, state } = app();
  Object.assign(state.props, { OURA_CLIENT_ID: 'x', GARMIN_KEY: 'k' });
  state.respond = answers;
  assert.deepEqual(api.importRecent_(), []);
  assert.ok(!state.requests.some((u) => /weight|nutrition|menstrual|enhanced_tag/.test(u)));
  assert.equal(state.sheets.Garmin_Cycle, undefined);

  api.saveGroups(['sleep', 'recovery', 'activity', 'workouts', 'weight', 'food', 'cycle', 'tags']);
  assert.deepEqual(api.importRecent_(), []);
  const d = dayOf(api.getYear(2027), '2027-02-09');
  const expected = {
    nap_hours: 0.4, efficiency: 91, breathing: 14.3, spo2: 97.3, temperature_deviation: -0.12, stress_min: 90, recovery_min: 60,
    resilience: 'solid', vascular_age: 30, vo2_max: 44.4, high_min: 20, sitting_hours: 7.5, walking_km: 8.12, mindful_min: 10,
    garmin_sleep_score: 82, garmin_bedtime: '23:55', garmin_wake_time: '07:20', garmin_sleep_hours: 7, garmin_hrv: 58, garmin_hrv_status: 'balanced',
    garmin_resting_hr: 52, garmin_stress: null, garmin_battery_high: 88, garmin_vo2_max: 45.6, garmin_floors: 5, garmin_intensity_min: 40,
    weight_kg: 70.1, body_fat: 22.3, muscle_kg: 30.5, food_calories: 2000, water_l: 1.5, cycle_day: 3, period: 1
  };
  Object.keys(expected).forEach((k) => assert.equal(d[k] === undefined ? null : d[k], expected[k], k));
  assert.equal(api.readTable_('Oura_Workouts')[0].minutes, 45);
  assert.deepEqual([api.readTable_('Oura_Tags')[0].tag, api.readTable_('Oura_Tags')[0].comment], ['late meal', 'pizza']);
  assert.ok(!('comment' in d)); // tags stay in the Sheet
});

test('a refused permission is reported but does not fail the import', () => {
  const { api, state } = app();
  state.props.OURA_CLIENT_ID = 'x';
  state.respond = (url) => /workout|session|spo2/.test(url) ? [403, 'no'] : answers(url);
  assert.deepEqual(api.importRecent_(), []);
  const s = api.getYear(2027).status;
  assert.equal(s.denied.oura, 'blood oxygen, workouts, sessions');
  assert.equal(s.sportsFrom, null); // so missing workouts are not taken for rest days
  state.respond = () => [403, 'no'];
  assert.match(api.importRecent_()[0], /Oura refused access.*error 403/);
});

test('one broken piece does not stop the others', () => {
  const { api, state } = app();
  state.props.GARMIN_KEY = 'k';
  state.respond = (url) => url.includes('/hrv/') ? [500, 'oops'] : answers(url);
  assert.match(api.importRecent_()[0], /HRV: Garmin has a problem.*error 500/);
  assert.equal(dayOf(api.getYear(2027), '2027-02-09').garmin_steps, 9100);
});

test('an older Sheet gets the new columns and keeps its content', () => {
  const { api, state } = app();
  state.props.GARMIN_KEY = 'k';
  state.sheets.Garmin_Daily.cells().splice(0, 9, ['date', 'my note', 'garmin_steps'], ['2027-02-09', 'hello', '{value=9100.0, goal=8000.0}']);
  state.respond = answers;
  api.importRecent_();
  const [header, row] = state.sheets.Garmin_Daily.cells();
  assert.deepEqual(row.slice(0, 3), ['2027-02-09', 'hello', 9100]);
  assert.equal(row[header.indexOf('garmin_resting_hr')], 52);
});

test('sports coverage never bridges a gap', () => {
  const { api, state } = app();
  const range = () => [state.props.OURA_FROM, state.props.OURA_THROUGH];
  api.extendCoverage_('OURA', '2027-02-03', '2027-02-10');
  api.extendCoverage_('OURA', '2027-01-06', '2027-02-02');
  assert.deepEqual(range(), ['2027-01-06', '2027-02-10']);
  api.extendCoverage_('OURA', '2026-01-01', '2026-01-28');
  assert.deepEqual(range(), ['2027-01-06', '2027-02-10']);
  api.extendCoverage_('OURA', '2027-03-01', '2027-03-08');
  assert.deepEqual(range(), ['2027-03-01', '2027-03-08']);
});

test('field names are unique', () => {
  const ids = app().api.FIELDS.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('breaks are saved, ended and removed', () => {
  const { api } = app();
  assert.deepEqual(api.getYear(2027).breaks, []);
  const [b] = api.saveBreak('2027-02-01', '');
  assert.deepEqual([b.from, b.to], ['2027-02-01', '']);
  assert.equal(api.endBreak(b.id, '2027-02-10')[0].to, '2027-02-09');
  const list = api.saveBreak('2027-02-10', '2027-02-20');
  assert.equal(api.endBreak(list[1].id, '2027-02-10').length, 1); // ended before it began
  assert.throws(() => api.saveBreak('2027-02-10', '2027-02-01'), /before/);
  assert.deepEqual(api.deleteBreak(b.id), []);
});

test('a goal keeps its icon', () => {
  const { api } = app();
  assert.equal(api.saveGoal(goal({ icon: 'coffee' }), 'year', '2027-02-10')[0].icon, 'coffee');
  assert.throws(() => api.saveGoal(goal({ icon: '"><script>' }), 'year', '2027-02-10'), /icon/);
});

test('an activity deleted at Garmin is removed, but never many at once', () => {
  const { api, state } = app();
  Object.assign(state.props, { GARMIN_KEY: 'k', GROUPS: '["workouts"]' });
  const ride = (n) => ({ activityId: 1000000 + n, startTimeLocal: '2027-02-08 10:00:00', activityType: { typeKey: 'cycling' }, distance: 1000, duration: 600 });
  let list = [1, 2, 3, 4, 5, 6].map(ride);
  state.respond = (url) => (/token/.test(url) ? [200, 'jwt'] : [200, list]);
  const stored = () => { api.importRecent_(); return api.readTable_('Garmin_Activities').length; };
  assert.equal(stored(), 6);
  list = list.slice(1);
  assert.equal(stored(), 5);
  list = [];
  assert.equal(stored(), 5);
  list = [ride(2)];
  assert.equal(stored(), 5);
  assert.ok(api.readTable_('Log').some((l) => l.status === 'skipped'));
});

test('importing history does not count as the last import', () => {
  const { api, state } = app();
  Object.assign(state.props, { OURA_CLIENT_ID: 'x' });
  state.respond = answers;
  api.importHistory(2027);
  api.continueHistory();
  assert.equal(state.props.LAST_IMPORT, undefined);
  api.importRecent_();
  assert.ok(state.props.LAST_IMPORT);
});

test('a goal cannot ask for more days than there are', () => {
  const { api } = app();
  assert.throws(() => api.saveGoal(goal({ target: 10 }), 'year', '2027-02-10'), /7 days/);
  assert.equal(api.saveGoal(goal({ target: 10, rule: 'activity', metric: 'any' }), 'year', '2027-02-10').length, 1);
});

test('answers can be a number', () => {
  const { api } = app();
  const [g] = api.saveGoal(goal({ name: 'Read', rule: 'amount', metric: 'books', target: 50, period: 'year' }), 'year', '2027-02-10');
  api.saveAnswer('2027-02-10', g.series, g.name, 2.5);
  assert.equal(api.getYear(2027).checkins['2027-02-10'][g.series], 2.5);
  assert.throws(() => api.saveAnswer('2027-02-10', g.series, g.name, -1), /number/);
  assert.throws(() => api.saveGoal(goal({ rule: 'amount', metric: '' }), 'year', '2027-02-10'), /what you count/);
});

test('all years come in one call for the charts', () => {
  const { api } = app();
  const g = api.saveGoal(goal({ name: 'Read' }), 'year', '2027-02-10')[0];
  api.saveAnswer('2025-02-10', g.series, 'Read', 1);
  api.saveAnswer('2027-02-10', g.series, 'Read', 0);
  assert.deepEqual(Object.keys(api.getHistory().checkins).sort(), ['2025-02-10', '2027-02-10']);
  assert.deepEqual(Object.keys(api.getYear(2027).checkins), ['2027-02-10']);
  api.upsert_('Oura_Tags', [{ id: 't', date: '2027-02-01', end_date: '2027-02-02', tag: 'late meal', comment: 'private' }]);
  const all = api.getHistory();
  assert.deepEqual(all.tags, { 'late meal': ['2027-02-01', '2027-02-02'] });
  assert.ok(!JSON.stringify(all).includes('private'));
});

test('from doing to avoiding starts again, because yes means the opposite', () => {
  const { api } = app();
  const [g] = api.saveGoal(goal({ name: 'No phone in bed', target: 1, period: 'day' }), 'year', '2027-02-10');
  api.saveAnswer('2027-02-09', g.series, g.name, 1);
  const avoid = { name: 'Phone in bed', target: 0, targetOp: 'max' };
  const [old, now] = api.saveGoal({ ...g, ...avoid }, 'year', '2027-02-10');
  assert.deepEqual([old.name, old.to, old.targetOp], ['No phone in bed', '2027-02-09', 'min']);
  assert.deepEqual([now.name, now.from, now.target], ['Phone in bed', '2027-02-10', 0]);
  assert.notEqual(now.series, old.series);
  assert.equal(api.readTable_('Checkins').length, 1);
  // started today: no old days to keep
  const list = api.saveGoal({ ...now, target: 1, targetOp: 'min' }, 'year', '2027-02-10');
  assert.equal(list.length, 2);
  assert.notEqual(list[1].series, now.series);
  // other changes stay the same goal
  assert.equal(api.saveGoal({ ...list[1], name: 'Read in bed' }, 'year', '2027-02-10')[1].series, list[1].series);
  assert.throws(() => api.saveGoal({ ...old, ...avoid }, 'year', '2027-02-10'), /has ended/);
});
