/**
 * Garmin's official Personal API.
 * Fields and limits: https://developer.garmin.com/gc-developer-program/personal/swagger-docs/
 * The key is exchanged for a token that lasts a day; we simply get a new one on each run.
 */
var GARMIN_URL = 'https://personal.connectapi.garmin.com';
var garminToken_ = null; // for this run only

function garminConnected_() {
  return !!PropertiesService.getUserProperties().getProperty('GARMIN_KEY');
}

function garminGet_(path, params) {
  if (!garminToken_) {
    garminToken_ = fetchText_(GARMIN_URL + '/personalapitoken-service/personal-api/personal-api-key/token', {
      method: 'post',
      headers: { Authorization: 'ApiKey ' + PropertiesService.getUserProperties().getProperty('GARMIN_KEY') }
    }, 'Garmin').trim();
  }
  return fetchJson_(GARMIN_URL + path + query_(params || {}), {
    headers: { Authorization: 'Bearer ' + garminToken_, Accept: 'application/json' }
  }, 'Garmin');
}

/** The separate pieces of a Garmin import. Ranges stay within Garmin's limit of 28 days. */
function garminParts_(from, to) {
  var range = { startDate: from, endDate: to }, path = '/' + from + '/' + to, summaries = null;
  function dailySummaries() {
    if (!summaries) summaries = garminList_(garminGet_('/usersummary-service/v2/dailysummaries', range));
    return summaries;
  }
  /** For data that Garmin only gives per day. */
  function eachDay(convert) {
    var rows = [];
    for (var d = from; d <= to; d = addDays_(d, 1)) {
      var row = convert(d);
      if (row) { row.date = d; rows.push(row); }
    }
    return rows;
  }
  return [
    { group: 'workouts', name: 'activities', covers: 'GARMIN', list: 'Garmin_Activities', run: function () {
      var activities = [], size = 50, page;
      do {
        page = garminList_(garminGet_('/activitylist-service/activities/search/activities', {
          start: activities.length, limit: size, startDate: from, endDate: to
        }));
        activities = activities.concat(page);
      } while (page.length === size);
      return { Garmin_Activities: activities.map(garminActivityRow_) };
    } },
    { group: 'activity', name: 'daily activity', run: function () {
      return { Garmin_Daily: dailySummaries().map(function (d) {
        var move = d.movement || {}, calories = d.calories || {}, intensity = d.intensityMinutes;
        return {
          date: d.calendarDate, garmin_steps: value_(move.steps), garmin_floors: value_(move.floorsAscended),
          // As in Garmin Connect, vigorous minutes count double.
          garmin_intensity_min: intensity ? (intensity.moderate || 0) + 2 * (intensity.vigorous || 0) : null,
          garmin_active_calories: calories.burnedActive, garmin_total_calories: calories.burnedTotal
        };
      }) };
    } },
    { group: 'recovery', name: 'stress and Body Battery', run: function () {
      return { Garmin_Daily: dailySummaries().map(function (d) {
        var stress = d.stress || {}, battery = d.bodyBattery || {};
        return {
          date: d.calendarDate, garmin_resting_hr: (d.heartRate || {}).restingValue,
          garmin_stress: stress.avgLevel >= 0 ? stress.avgLevel : null, // negative: not enough data
          garmin_battery_high: battery.maxValue, garmin_battery_low: battery.minValue
        };
      }) };
    } },
    { group: 'sleep', name: 'sleep', run: function () {
      return { Garmin_Daily: garminList_(garminGet_('/sleep-service/sleep/dailySleepSummariesByDate', range))
        .filter(function (s) { return s.sleepTimeSeconds; }).map(function (s) {
          return {
            date: s.calendarDate, garmin_sleep_score: value_((s.sleepScores || {}).overall),
            garmin_bedtime: garminClock_(s.sleepStartTimestampLocal), garmin_wake_time: garminClock_(s.sleepEndTimestampLocal),
            garmin_sleep_hours: round_(s.sleepTimeSeconds, 3600, 2), garmin_deep_hours: round_(s.deepSleepSeconds, 3600, 2),
            garmin_rem_hours: round_(s.remSleepSeconds, 3600, 2), garmin_light_hours: round_(s.lightSleepSeconds, 3600, 2),
            garmin_awake_hours: round_(s.awakeSleepSeconds, 3600, 2)
          };
        }) };
    } },
    { group: 'sleep', name: 'HRV', run: function () {
      var body = garminGet_('/hrv-service/hrv/daily' + path) || {};
      return { Garmin_Daily: (body.hrvSummaries || []).map(function (h) {
        return { date: h.calendarDate, garmin_hrv: h.lastNightAvg, garmin_hrv_status: (h.status || '').toLowerCase() };
      }) };
    } },
    { group: 'recovery', name: 'VO2 max', run: function () {
      var rows = [];
      garminList_(garminGet_('/metrics-service/metrics/maxmet/daily' + path)).forEach(function (m) {
        if (m.generic) rows.push({ date: m.generic.calendarDate, garmin_vo2_max: m.generic.vo2MaxPreciseValue || m.generic.vo2MaxValue });
        if (m.cycling) rows.push({ date: m.cycling.calendarDate, garmin_vo2_max_cycling: m.cycling.vo2MaxPreciseValue || m.cycling.vo2MaxValue });
      });
      return { Garmin_Daily: rows };
    } },
    { group: 'recovery', name: 'fitness age', run: function () {
      // Changes slowly and needs one call per day, so the last day of each import is enough.
      var body = garminGet_('/fitnessage-service/fitnessage/v2/' + to), age = Array.isArray(body) ? body[0] : body;
      return { Garmin_Daily: age && age.fitnessAge ? [{ date: to, garmin_fitness_age: round_(age.fitnessAge, 1, 1) }] : [] };
    } },
    { group: 'weight', name: 'weight', run: function () {
      var body = garminGet_('/weight-service/weight/range' + path, { includeAll: 'false' }) || {};
      // Documented in kilograms; Garmin also uses grams elsewhere, so recognise those.
      function kilos(n) { return n ? round_(n, n > 500 ? 1000 : 1, 1) : null; }
      return { Garmin_Weight: (body.dailyWeightSummaries || []).filter(function (d) { return d.latestWeight; }).map(function (d) {
        var w = d.latestWeight;
        return { date: d.summaryDate, weight_kg: kilos(w.weight), body_fat: round_(w.bodyFat, 1, 1), muscle_kg: kilos(w.muscleMass) };
      }) };
    } },
    { group: 'food', name: 'food', run: function () {
      return { Garmin_Food: eachDay(function (d) {
        var eaten = (garminGet_('/nutrition-service/food/logs/' + d) || {}).dailyNutritionContent;
        return eaten && eaten.calories ? { food_calories: eaten.calories, protein_g: round_(eaten.protein, 1, 0),
          carbs_g: round_(eaten.carbs, 1, 0), fat_g: round_(eaten.fat, 1, 0) } : null;
      }) };
    } },
    { group: 'food', name: 'water', run: function () {
      return { Garmin_Food: dailySummaries().filter(function (d) { return d.hydration && d.hydration.consumedInFractionalMl; })
        .map(function (d) { return { date: d.calendarDate, water_l: round_(d.hydration.consumedInFractionalMl, 1000, 2) }; }) };
    } },
    { group: 'cycle', name: 'menstrual cycle', run: function () {
      return { Garmin_Cycle: eachDay(function (d) {
        var c = garminGet_('/periodichealth-service/menstrualcycle/summary/' + d);
        if (!c || !c.dayInCycle || c.pregnancyCycle) return null;
        return { cycle_day: c.dayInCycle, period: c.periodLength ? (c.dayInCycle <= c.periodLength ? 1 : 0) : null };
      }) };
    } }
  ];
}

/** Garmin wraps many numbers in a group such as { value: 9100, goal: 8000 }. */
function value_(group) {
  return group && typeof group.value === 'number' ? group.value : null;
}

/** Local time, given either as text or as milliseconds shifted to local time. */
function garminClock_(t) {
  if (t === null || t === undefined || t === '') return null;
  if (/^\d+$/.test(String(t))) return new Date(Number(t)).toISOString().slice(11, 16);
  var m = /[T ](\d\d:\d\d)/.exec(t);
  return m ? m[1] : null;
}

/** The list itself, or the list inside an object such as { data: [...] }. */
function garminList_(body) {
  if (!body) return [];
  if (Array.isArray(body)) return body;
  var lists = Object.keys(body).filter(function (k) { return Array.isArray(body[k]); });
  if (lists.length === 1) return body[lists[0]];
  throw new Error('Garmin sent an unexpected answer with: ' + Object.keys(body).join(', '));
}

/** A missing essential field stops this part with a clear message instead of silently losing activities. */
function garminActivityRow_(a) {
  var start = a.startTimeLocal, type = a.activityType && a.activityType.typeKey;
  if (!a.activityId || !start || !type) {
    throw new Error('Garmin activity without id, start or type. Fields: ' + Object.keys(a).join(', '));
  }
  var sets = a.summarizedExerciseSets || [];
  function total(key) { return sets.reduce(function (n, s) { return n + (s[key] || 0); }, 0) || null; }
  return {
    id: String(a.activityId), date: start.slice(0, 10), start: start.slice(11, 16), type: type, name: a.activityName || '',
    minutes: round_(a.duration, 60, 0), km: round_(a.distance, 1000, 2), calories: round_(a.calories, 1, 0),
    average_hr: round_(a.averageHR, 1, 0), max_hr: round_(a.maxHR, 1, 0), elevation_m: round_(a.elevationGain, 1, 0),
    speed_kmh: a.averageSpeed ? round_(a.averageSpeed * 3.6, 1, 1) : null, power_w: round_(a.avgPower, 1, 0),
    aerobic_effect: round_(a.aerobicTrainingEffect, 1, 1), anaerobic_effect: round_(a.anaerobicTrainingEffect, 1, 1),
    sets: total('sets'), reps: total('reps')
  };
}
