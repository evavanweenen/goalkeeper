/** Writes test/preview.html: the real page and server code with made-up data, for any browser. */
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
const src = path.join(__dirname, '../src');
const server = fs.readdirSync(src).filter((f) => f.endsWith('.gs')).map((f) => fs.readFileSync(path.join(src, f), 'utf8')).join('\n');

const fake = `<script>
${read('fake-google.js')}
(function () {
  // Always show 10 June 2027, so there is half a year of data.
  const RealDate = Date, shift = new RealDate(2027, 5, 10, 12).getTime() - RealDate.now();
  window.Date = class extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + shift); }
    static now() { return RealDate.now() + shift; }
  };
  const { services, state } = fakeGoogle();
  const api = new Function(...Object.keys(services), ${JSON.stringify(server).replace(/<\//g, '<\\/')} +
    '\\nreturn { getYear, getHistory, getStatus, saveAnswer, saveGoal, stopGoal, deleteGoal, copyGoals, importNow, importHistory, connectOura, connectGarmin, saveGroups, approveOura, saveBreak, endBreak, deleteBreak, setup, upsert_, addDays_ };')(...Object.values(services));
  api.setup();
  state.respond = () => [200, { data: [] }];
  Object.assign(state.props, { OURA_CLIENT_ID: 'x', GARMIN_KEY: 'k', GARMIN_FROM: '2027-01-01', GARMIN_THROUGH: '2027-06-10', DENIED_Oura: 'blood oxygen, workouts', GARMIN_KEY_EXPIRES: "2028-01-01", LAST_IMPORT: String(Date.now() - 12 * 60000) });
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const G = (id, name, o) => ({ id, series: id, name, rule: 'manual', metric: '', op: 'min', a: '', b: '', minMinutes: null, target: 1, targetOp: 'min', period: 'day', from: '2027-01-01', to: '2027-12-31', ...o });
  if (!location.hash.includes('empty')) api.upsert_('Goals', [
    G('g1', 'Breakfast', { period: 'week', target: 5 }),
    G('g2', 'In bed on time', { rule: 'time', metric: 'bedtime', a: '21:45', b: '23:15', period: 'week', target: 5 }),
    G('g3', 'Sleep crowns', { rule: 'value', metric: 'sleep_score', a: '85', period: 'year', target: 150 }),
    G('g4', 'Run', { rule: 'activity', metric: 'running', period: 'week', target: 2, minMinutes: 20 }),
    G('g5', '8,000 steps', { rule: 'value', metric: 'steps', a: '8000' }),
    G('g7', 'Intensity minutes', { rule: 'sum', metric: 'garmin_intensity_min', period: 'week', target: 150 }),
    G('g8', 'Cycle', { rule: 'sum', metric: 'cycling', a: 'km', period: 'year', target: 1500 }),
    G('g6', 'Alcohol', { period: 'week', target: 2, targetOp: 'max' })
  ]);
  const oura = [], garmin = [], act = [], ans = [];
  for (let d = '2027-01-01'; d <= '2027-06-10'; d = api.addDays_(d, 1)) {
    const today = d === '2027-06-10', bed = 22 * 60 + 5 + Math.floor(rnd() * 95);
    const hm = (m) => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
    oura.push({ date: d, sleep_score: 72 + Math.floor(rnd() * 24), readiness_score: 80, activity_score: 85, bedtime: hm(bed), asleep_at: hm(bed + 12), wake_time: '07:05', sleep_hours: 7.6, steps: today ? 3120 : 5500 + Math.floor(rnd() * 8000) });
    garmin.push({ date: d, garmin_steps: 9000, garmin_intensity_min: Math.floor(rnd() * 45), garmin_resting_hr: 52 });
    if (rnd() < 0.3) {
      const run = rnd() < 0.7;
      act.push({ id: 'a' + d, date: d, start: '07:30', type: run ? 'running' : 'road_biking', name: run ? 'Morning run' : 'Ride', minutes: 25 + Math.floor(rnd() * 30), km: run ? 6 : 42.5, elevation_m: 120, calories: 400 });
    }
    if (!today) ans.push({ date: d, series: 'g1', goal: 'Breakfast', answer: rnd() < 0.8 ? 1 : 0 }, { date: d, series: 'g6', goal: 'Alcohol', answer: rnd() < 0.2 ? 1 : 0 });
  }
  oura[oura.length - 1].sleep_score = 88;
  // The year before, and a few values that depend on alcohol the evening before.
  let seed2 = 11;
  const rnd2 = () => (seed2 = (seed2 * 16807) % 2147483647) / 2147483647;
  for (let d = '2026-01-01'; d <= '2026-12-31'; d = api.addDays_(d, 1)) {
    const bed = 22 * 60 + 20 + Math.floor(rnd2() * 130);
    oura.push({ date: d, sleep_score: 70 + Math.floor(rnd2() * 24), bedtime: String(Math.floor(bed / 60) % 24).padStart(2, '0') + ':' + String(bed % 60).padStart(2, '0'), sleep_hours: 6.5 + Math.floor(rnd2() * 20) / 10, steps: 5000 + Math.floor(rnd2() * 8000) });
  }
  oura.forEach((o) => {
    const drank = ans.some((a) => a.series === 'g6' && a.answer && api.addDays_(a.date, 1) === o.date);
    Object.assign(o, { hrv: Math.round(52 + 8 * Math.sin(+o.date.slice(5, 7)) + rnd2() * 12 - (drank ? 9 : 0)), lowest_hr: Math.round(50 + rnd2() * 6), deep_hours: Math.round(100 + rnd2() * 80) / 100 });
  });
  api.upsert_('Oura', oura); api.upsert_('Garmin_Daily', garmin); api.upsert_('Garmin_Activities', act); api.upsert_('Checkins', ans);
  window.testState = state;
  const runner = (ok, fail) => new Proxy({}, { get: (_, k) =>
    k === 'withSuccessHandler' ? (f) => runner(f, fail) : k === 'withFailureHandler' ? (f) => runner(ok, f) :
    (...a) => setTimeout(() => {
      let r;
      try { if (window.failNext) { window.failNext = false; throw new Error('test failure'); } r = JSON.parse(JSON.stringify(api[k](...a))); }
      catch (e) { return fail(e); }
      ok(r);
    }, 60) });
  let onBack;
  window.testBack = () => onBack({ state: null }); // what the phone's back button does
  window.google = { script: { run: runner(), history: { push() { window.testPushed = (window.testPushed || 0) + 1; }, setChangeHandler(f) { onBack = f; } } } };
})();
</script>`;
const page = fs.readFileSync(path.join(src, 'Index.html'), 'utf8')
  .replace('<base target="_top">', () => '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Preview</title>')
  .replace(/<\?!= include\('(\w+)'\) \?>/g, (_, f) => (f === 'Rules' ? fake : '') + fs.readFileSync(path.join(src, f + '.html'), 'utf8'));
if (require.main === module) fs.writeFileSync(path.join(__dirname, 'preview.html'), page);
module.exports = page;
