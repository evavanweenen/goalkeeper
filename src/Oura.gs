/** Oura: login and data. API: https://cloud.ouraring.com/v2/docs */

function ouraService_() {
  var props = PropertiesService.getUserProperties();
  // No scope: Oura then asks for the permissions that are switched on for your application.
  return OAuth2.createService('oura')
    .setAuthorizationBaseUrl('https://developer.ouraring.com/authorize') // for apps made in Oura's new portal
    .setTokenUrl('https://api.ouraring.com/oauth/token')
    .setClientId(props.getProperty('OURA_CLIENT_ID'))
    .setClientSecret(props.getProperty('OURA_CLIENT_SECRET'))
    .setCallbackFunction('ouraCallback')
    .setPropertyStore(props)
    // Oura refresh tokens work only once, so two runs must never refresh at the same time.
    .setLock(LockService.getUserLock());
}

/** Oura sends you back here after you approve access. */
function ouraCallback(request) {
  var ok = ouraService_().handleCallback(request);
  return HtmlService.createHtmlOutput(ok
    ? '<p style="font:18px system-ui;margin:2em">Oura is connected. Close this tab and go back to the app.</p>'
    : '<p style="font:18px system-ui;margin:2em">Oura was not connected. Please try again from the app.</p>');
}

function ouraConnected_() {
  var props = PropertiesService.getUserProperties();
  return !!props.getProperty('OURA_CLIENT_ID') && ouraService_().hasAccess();
}

/** All items of one kind with a day from `from` to `to`. */
function ouraGet_(path, from, to, fields, dayField) {
  var service = ouraService_(), items = [], next = null;
  if (!service.hasAccess()) throw new Error('Oura needs you to connect again (Goals > Connections).');
  do {
    // Ask for a day extra on both sides: Oura has been reported to leave out edge days.
    var body = fetchJson_('https://api.ouraring.com/v2/usercollection/' + path + query_({
      start_date: addDays_(from, -1), end_date: addDays_(to, 1), fields: fields, next_token: next
    }), { headers: { Authorization: 'Bearer ' + service.getAccessToken() } }, 'Oura');
    items = items.concat(body.data || []);
    next = body.next_token;
  } while (next);
  return items.filter(function (x) {
    var day = x[dayField || 'day'];
    return day >= from && day <= to;
  });
}

/** The separate pieces of an Oura import. Each returns rows per tab; see runParts_. */
function ouraParts_(from, to) {
  function daily(path, fields, convert) {
    return function () {
      return { Oura: ouraGet_(path, from, to, fields).map(function (x) {
        var row = convert(x);
        row.date = x.day;
        return row;
      }) };
    };
  }
  return [
    { group: 'sleep', name: 'sleep scores', run: daily('daily_sleep', null, function (x) { return { sleep_score: x.score }; }) },
    { group: 'sleep', name: 'nights', run: function () {
      return { Oura: ouraNights_(ouraGet_('sleep', from, to, 'day,type,bedtime_start,bedtime_end,latency,time_in_bed,' +
        'total_sleep_duration,deep_sleep_duration,rem_sleep_duration,light_sleep_duration,awake_time,efficiency,' +
        'average_hrv,lowest_heart_rate,average_heart_rate,average_breath')) };
    } },
    { group: 'sleep', name: 'blood oxygen', run: daily('daily_spo2', null, function (x) {
      var average = x.spo2_percentage && x.spo2_percentage.average;
      return { spo2: average ? round_(average, 1, 1) : null, breathing_disturbance: x.breathing_disturbance_index };
    }) },
    { group: 'recovery', name: 'readiness', run: daily('daily_readiness', null, function (x) {
      return { readiness_score: x.score, temperature_deviation: round_(x.temperature_deviation, 1, 2) };
    }) },
    { group: 'recovery', name: 'stress', run: daily('daily_stress', null, function (x) {
      return { stress_min: round_(x.stress_high, 60, 0), recovery_min: round_(x.recovery_high, 60, 0), stress_summary: x.day_summary };
    }) },
    { group: 'recovery', name: 'resilience', run: daily('daily_resilience', null, function (x) { return { resilience: x.level }; }) },
    { group: 'recovery', name: 'cardiovascular age', run: daily('daily_cardiovascular_age', null, function (x) { return { vascular_age: x.vascular_age }; }) },
    { group: 'recovery', name: 'VO2 max', run: daily('vO2_max', null, function (x) { return { vo2_max: round_(x.vo2_max, 1, 1) }; }) },
    { group: 'activity', name: 'activity', run: daily('daily_activity', 'day,score,steps,active_calories,total_calories,' +
      'high_activity_time,medium_activity_time,low_activity_time,sedentary_time,equivalent_walking_distance', function (x) {
      return {
        activity_score: x.score, steps: x.steps, active_calories: x.active_calories, total_calories: x.total_calories,
        high_min: round_(x.high_activity_time, 60, 0), medium_min: round_(x.medium_activity_time, 60, 0),
        low_min: round_(x.low_activity_time, 60, 0), sitting_hours: round_(x.sedentary_time, 3600, 2),
        walking_km: round_(x.equivalent_walking_distance, 1000, 2)
      };
    }) },
    { group: 'workouts', name: 'workouts', covers: 'OURA', list: 'Oura_Workouts', run: function () {
      return { Oura_Workouts: ouraGet_('workout', from, to).map(ouraWorkoutRow_) };
    } },
    { group: 'workouts', name: 'sessions', run: function () {
      var days = {};
      ouraGet_('session', from, to, 'day,type,start_datetime,end_datetime').forEach(function (s) {
        days[s.day] = (days[s.day] || 0) + minutesBetween_(s.start_datetime, s.end_datetime);
      });
      return { Oura: Object.keys(days).map(function (d) { return { date: d, mindful_min: Math.round(days[d]) }; }) };
    } },
    { group: 'tags', name: 'tags', run: function () {
      return { Oura_Tags: ouraGet_('enhanced_tag', from, to, null, 'start_day').map(function (t) {
        var code = t.tag_type_code || '';
        return { id: t.id, date: t.start_day, end_date: t.end_day, comment: t.comment,
          tag: code === 'custom' ? t.custom_name : code.replace(/^tag_[a-z]+_/, '').replace(/_/g, ' ') };
      }) };
    } }
  ];
}

/** One row per day. The night is the longest main sleep period; other sleep counts as a nap. */
function ouraNights_(periods) {
  var nights = {}, naps = {};
  periods.forEach(function (p) {
    if (p.type === 'long_sleep') {
      if (!nights[p.day] || p.time_in_bed > nights[p.day].time_in_bed) nights[p.day] = p;
    } else if (p.type === 'sleep' || p.type === 'late_nap') {
      naps[p.day] = (naps[p.day] || 0) + (p.total_sleep_duration || 0);
    }
  });
  var rows = Object.keys(nights).map(function (d) {
    var p = nights[d];
    return {
      date: d, bedtime: clock_(p.bedtime_start, 0), asleep_at: clock_(p.bedtime_start, p.latency || 0),
      wake_time: clock_(p.bedtime_end, 0), sleep_hours: round_(p.total_sleep_duration, 3600, 2),
      deep_hours: round_(p.deep_sleep_duration, 3600, 2), rem_hours: round_(p.rem_sleep_duration, 3600, 2),
      light_hours: round_(p.light_sleep_duration, 3600, 2), awake_hours: round_(p.awake_time, 3600, 2),
      latency_min: round_(p.latency, 60, 0), efficiency: p.efficiency, hrv: p.average_hrv,
      lowest_hr: p.lowest_heart_rate, average_hr: round_(p.average_heart_rate, 1, 0), breathing: round_(p.average_breath, 1, 1)
    };
  });
  return rows.concat(Object.keys(naps).map(function (d) { return { date: d, nap_hours: round_(naps[d], 3600, 2) }; }));
}

function ouraWorkoutRow_(w) {
  return {
    id: w.id, date: w.day, start: clock_(w.start_datetime, 0), type: w.activity, name: w.label || '',
    minutes: Math.round(minutesBetween_(w.start_datetime, w.end_datetime)), km: round_(w.distance, 1000, 2),
    calories: round_(w.calories, 1, 0), intensity: w.intensity, recorded: w.source
  };
}

function minutesBetween_(start, end) { return (Date.parse(end) - Date.parse(start)) / 60000; }

/** Local time as written by Oura ('2027-01-02T23:41:10+01:00'), so travelling doesn't shift it. */
function clock_(timestamp, plusSeconds) {
  var t = /T(\d\d):(\d\d)(?::(\d\d))?/.exec(timestamp);
  var total = Math.floor((+t[1] * 3600 + +t[2] * 60 + +(t[3] || 0) + plusSeconds) / 60) % 1440;
  return ('0' + Math.floor(total / 60)).slice(-2) + ':' + ('0' + total % 60).slice(-2);
}
