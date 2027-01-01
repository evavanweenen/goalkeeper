/**
 * Everything Goalkeeper can store: which groups you can switch on, which values belong to them,
 * and the tabs they are written to. To import a new value, add it here and in Oura.gs or Garmin.gs.
 */
var GROUPS = [
  { id: 'sleep', label: 'Sleep', on: true, about: 'Oura and Garmin: scores, bedtimes, sleep stages, HRV, breathing, blood oxygen' },
  { id: 'recovery', label: 'Recovery and stress', on: true, about: 'Oura and Garmin: readiness, temperature change, stress, Body Battery, resting heart rate, fitness' },
  { id: 'activity', label: 'Daily activity', on: true, about: 'Oura and Garmin: steps, calories, active and sitting time, intensity minutes' },
  { id: 'workouts', label: 'Workouts', on: true, about: 'Oura and Garmin: sports, without GPS locations. Oura: meditation and breathing sessions' },
  { id: 'weight', label: 'Weight', on: false, about: 'Garmin: weight, body fat and muscle' },
  { id: 'food', label: 'Food and water', on: false, about: 'Garmin: calories, protein, carbohydrates, fat and water' },
  { id: 'cycle', label: 'Menstrual cycle', on: false, about: 'Garmin: day in the cycle and period days' },
  { id: 'tags', label: 'Oura tags', on: false, about: 'Oura: the tags and comments you add in its app' }
];

/**
 * One line per daily value: tab, name of the column, label, group, unit, options.
 * Options: crown (Oura crown from 85), sum (makes sense to add up), running (still changes during
 * the day), zero (nothing recorded means 0), time (a clock time), text (not usable in goals).
 */
var FIELDS = [
  ['Oura', 'sleep_score', 'Sleep score', 'sleep', '', 'crown'],
  ['Oura', 'bedtime', 'Went to bed', 'sleep', '', 'time'],
  ['Oura', 'asleep_at', 'Fell asleep', 'sleep', '', 'time'],
  ['Oura', 'wake_time', 'Got up', 'sleep', '', 'time'],
  ['Oura', 'sleep_hours', 'Hours of sleep', 'sleep', 'h', 'sum'],
  ['Oura', 'deep_hours', 'Deep sleep', 'sleep', 'h', 'sum'],
  ['Oura', 'rem_hours', 'REM sleep', 'sleep', 'h', 'sum'],
  ['Oura', 'light_hours', 'Light sleep', 'sleep', 'h', 'sum'],
  ['Oura', 'awake_hours', 'Time awake at night', 'sleep', 'h', 'sum'],
  ['Oura', 'nap_hours', 'Naps', 'sleep', 'h', 'sum zero running'],
  ['Oura', 'latency_min', 'Time to fall asleep', 'sleep', 'min', ''],
  ['Oura', 'efficiency', 'Sleep efficiency', 'sleep', '%', ''],
  ['Oura', 'hrv', 'Night HRV', 'sleep', 'ms', ''],
  ['Oura', 'lowest_hr', 'Lowest night heart rate', 'sleep', 'bpm', ''],
  ['Oura', 'average_hr', 'Average night heart rate', 'sleep', 'bpm', ''],
  ['Oura', 'breathing', 'Night breathing rate', 'sleep', 'per min', ''],
  ['Oura', 'spo2', 'Night blood oxygen', 'sleep', '%', ''],
  ['Oura', 'breathing_disturbance', 'Breathing disturbance index', 'sleep', '', ''],
  ['Oura', 'readiness_score', 'Readiness score', 'recovery', '', 'crown'],
  ['Oura', 'temperature_deviation', 'Body temperature change', 'recovery', '°C', ''],
  ['Oura', 'stress_min', 'Time in high stress', 'recovery', 'min', 'sum running'],
  ['Oura', 'recovery_min', 'Time in high recovery', 'recovery', 'min', 'sum running'],
  ['Oura', 'stress_summary', 'Stress summary', 'recovery', '', 'text'],
  ['Oura', 'resilience', 'Resilience', 'recovery', '', 'text'],
  ['Oura', 'vascular_age', 'Cardiovascular age', 'recovery', 'years', ''],
  ['Oura', 'vo2_max', 'VO2 max', 'recovery', '', ''],
  ['Oura', 'activity_score', 'Activity score', 'activity', '', 'crown running'],
  ['Oura', 'steps', 'Steps', 'activity', '', 'sum running'],
  ['Oura', 'active_calories', 'Active calories', 'activity', 'kcal', 'sum running'],
  ['Oura', 'total_calories', 'Total calories', 'activity', 'kcal', 'sum running'],
  ['Oura', 'high_min', 'High activity', 'activity', 'min', 'sum running'],
  ['Oura', 'medium_min', 'Medium activity', 'activity', 'min', 'sum running'],
  ['Oura', 'low_min', 'Low activity', 'activity', 'min', 'sum running'],
  ['Oura', 'sitting_hours', 'Sitting time', 'activity', 'h', 'sum running'],
  ['Oura', 'walking_km', 'Walking equivalent', 'activity', 'km', 'sum running'],
  ['Oura', 'mindful_min', 'Meditation and breathing', 'workouts', 'min', 'sum zero running'],

  ['Garmin_Daily', 'garmin_sleep_score', 'Sleep score', 'sleep', '', ''],
  ['Garmin_Daily', 'garmin_bedtime', 'Fell asleep', 'sleep', '', 'time'],
  ['Garmin_Daily', 'garmin_wake_time', 'Woke up', 'sleep', '', 'time'],
  ['Garmin_Daily', 'garmin_sleep_hours', 'Hours of sleep', 'sleep', 'h', 'sum'],
  ['Garmin_Daily', 'garmin_deep_hours', 'Deep sleep', 'sleep', 'h', 'sum'],
  ['Garmin_Daily', 'garmin_rem_hours', 'REM sleep', 'sleep', 'h', 'sum'],
  ['Garmin_Daily', 'garmin_light_hours', 'Light sleep', 'sleep', 'h', 'sum'],
  ['Garmin_Daily', 'garmin_awake_hours', 'Time awake at night', 'sleep', 'h', 'sum'],
  ['Garmin_Daily', 'garmin_hrv', 'Night HRV', 'sleep', 'ms', ''],
  ['Garmin_Daily', 'garmin_hrv_status', 'HRV status', 'sleep', '', 'text'],
  ['Garmin_Daily', 'garmin_resting_hr', 'Resting heart rate', 'recovery', 'bpm', ''],
  ['Garmin_Daily', 'garmin_stress', 'Average stress', 'recovery', '', 'running'],
  ['Garmin_Daily', 'garmin_battery_high', 'Highest Body Battery', 'recovery', '', 'running'],
  ['Garmin_Daily', 'garmin_battery_low', 'Lowest Body Battery', 'recovery', '', 'running'],
  ['Garmin_Daily', 'garmin_vo2_max', 'VO2 max', 'recovery', '', ''],
  ['Garmin_Daily', 'garmin_vo2_max_cycling', 'VO2 max cycling', 'recovery', '', ''],
  ['Garmin_Daily', 'garmin_fitness_age', 'Fitness age', 'recovery', 'years', ''],
  ['Garmin_Daily', 'garmin_steps', 'Steps', 'activity', '', 'sum running'],
  ['Garmin_Daily', 'garmin_floors', 'Floors climbed', 'activity', '', 'sum running'],
  ['Garmin_Daily', 'garmin_intensity_min', 'Intensity minutes', 'activity', 'min', 'sum running'],
  ['Garmin_Daily', 'garmin_active_calories', 'Active calories', 'activity', 'kcal', 'sum running'],
  ['Garmin_Daily', 'garmin_total_calories', 'Total calories', 'activity', 'kcal', 'sum running'],
  ['Garmin_Weight', 'weight_kg', 'Weight', 'weight', 'kg', ''],
  ['Garmin_Weight', 'body_fat', 'Body fat', 'weight', '%', ''],
  ['Garmin_Weight', 'muscle_kg', 'Muscle', 'weight', 'kg', ''],
  ['Garmin_Food', 'food_calories', 'Calories eaten', 'food', 'kcal', 'sum running'],
  ['Garmin_Food', 'protein_g', 'Protein', 'food', 'g', 'sum running'],
  ['Garmin_Food', 'carbs_g', 'Carbohydrates', 'food', 'g', 'sum running'],
  ['Garmin_Food', 'fat_g', 'Fat', 'food', 'g', 'sum running'],
  ['Garmin_Food', 'water_l', 'Water', 'food', 'l', 'sum running'],
  ['Garmin_Cycle', 'cycle_day', 'Day in the cycle', 'cycle', '', 'text'],
  ['Garmin_Cycle', 'period', 'Period day', 'cycle', '', 'text']
].map(function (f) {
  var field = { table: f[0], id: f[1], label: f[2], group: f[3], unit: f[4], source: f[0].split('_')[0] };
  f[5].split(' ').forEach(function (o) { if (o) field[o] = true; });
  return field;
});

/** All tabs. `numbers` are number columns; every other column is kept as plain text. */
var TABLES = {
  Goals: {
    key: ['id'],
    columns: ['id', 'series', 'name', 'rule', 'metric', 'op', 'a', 'b', 'minMinutes',
      'target', 'targetOp', 'period', 'from', 'to', 'icon'],
    numbers: ['minMinutes', 'target']
  },
  Checkins: { key: ['date', 'series'], columns: ['date', 'series', 'goal', 'answer'], numbers: ['answer'] },
  Garmin_Activities: {
    key: ['id'],
    columns: ['id', 'date', 'start', 'type', 'name', 'minutes', 'km', 'calories', 'average_hr',
      'max_hr', 'elevation_m', 'speed_kmh', 'power_w', 'aerobic_effect', 'anaerobic_effect', 'sets', 'reps'],
    numbers: ['minutes', 'km', 'calories', 'average_hr', 'max_hr', 'elevation_m', 'speed_kmh', 'power_w',
      'aerobic_effect', 'anaerobic_effect', 'sets', 'reps']
  },
  Oura_Workouts: {
    key: ['id'],
    columns: ['id', 'date', 'start', 'type', 'name', 'minutes', 'km', 'calories', 'intensity', 'recorded'],
    numbers: ['minutes', 'km', 'calories'],
    later: true // created when there is something to put in it
  },
  Oura_Tags: { key: ['id'], columns: ['id', 'date', 'end_date', 'tag', 'comment'], numbers: [], later: true },
  Breaks: { key: ['id'], columns: ['id', 'from', 'to'], numbers: [], later: true }, // no end date: still going on
  Log: { key: ['time'], columns: ['time', 'source', 'status', 'message'], numbers: [] }
};
FIELDS.forEach(function (f) {
  var t = TABLES[f.table];
  if (!t) {
    t = TABLES[f.table] = { key: ['date'], columns: ['date'], numbers: [], daily: true,
      later: f.table !== 'Oura' && f.table !== 'Garmin_Daily' };
  }
  t.columns.push(f.id);
  if (!f.time && (!f.text || f.group === 'cycle')) t.numbers.push(f.id);
});

function enabledGroups_() {
  var saved = PropertiesService.getUserProperties().getProperty('GROUPS');
  return saved ? JSON.parse(saved) : GROUPS.filter(function (g) { return g.on; }).map(function (g) { return g.id; });
}
