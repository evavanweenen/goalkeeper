/** Oura: login and daily data. API: https://cloud.ouraring.com/v2/docs */

function ouraService_() {
  var props = PropertiesService.getUserProperties();
  return OAuth2.createService('oura')
    .setAuthorizationBaseUrl('https://developer.ouraring.com/authorize') // for apps made in Oura's new portal
    .setTokenUrl('https://api.ouraring.com/oauth/token')
    .setClientId(props.getProperty('OURA_CLIENT_ID'))
    .setClientSecret(props.getProperty('OURA_CLIENT_SECRET'))
    .setScope('daily')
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

function ouraGet_(path, from, to, fields) {
  var service = ouraService_(), items = [], next = null;
  if (!service.hasAccess()) throw new Error('Oura needs you to connect again (Goals > Connections).');
  do {
    var body = fetchJson_('https://api.ouraring.com/v2/usercollection/' + path + query_({
      start_date: from, end_date: to, fields: fields, next_token: next
    }), { headers: { Authorization: 'Bearer ' + service.getAccessToken() } }, 'Oura');
    items = items.concat(body.data || []);
    next = body.next_token;
  } while (next);
  return items;
}

function importOura_(from, to) {
  // Ask for a day extra on both sides: Oura has been reported to leave out edge days.
  var start = addDays_(from, -1), end = addDays_(to, 1);
  var rows = ouraRows_({
    sleep: ouraGet_('daily_sleep', start, end),
    readiness: ouraGet_('daily_readiness', start, end),
    activity: ouraGet_('daily_activity', start, end, 'day,score,steps'),
    periods: ouraGet_('sleep', start, end, 'day,type,bedtime_start,bedtime_end,latency,time_in_bed,' +
      'total_sleep_duration,deep_sleep_duration,rem_sleep_duration,average_hrv,lowest_heart_rate')
  }).filter(function (r) { return r.date >= from && r.date <= to; });
  upsert_('Oura', rows);
  return rows.length;
}

/** Combines the four Oura lists into one row per day. */
function ouraRows_(lists) {
  var days = {}, nights = {};
  function day(d) { return days[d] || (days[d] = { date: d }); }
  function hours(s) { return s === null || s === undefined ? null : Math.round(s / 36) / 100; }

  lists.sleep.forEach(function (x) { day(x.day).sleep_score = x.score; });
  lists.readiness.forEach(function (x) { day(x.day).readiness_score = x.score; });
  lists.activity.forEach(function (x) {
    day(x.day).activity_score = x.score;
    day(x.day).steps = x.steps;
  });
  // The night is the longest main sleep period; naps have other types.
  lists.periods.forEach(function (p) {
    if (p.type !== 'long_sleep') return;
    if (!nights[p.day] || p.time_in_bed > nights[p.day].time_in_bed) nights[p.day] = p;
  });
  Object.keys(nights).forEach(function (d) {
    var p = nights[d], row = day(d);
    row.bedtime = clock_(p.bedtime_start, 0);
    row.asleep_at = clock_(p.bedtime_start, p.latency || 0);
    row.wake_time = clock_(p.bedtime_end, 0);
    row.sleep_hours = hours(p.total_sleep_duration);
    row.deep_hours = hours(p.deep_sleep_duration);
    row.rem_hours = hours(p.rem_sleep_duration);
    row.hrv = p.average_hrv;
    row.lowest_hr = p.lowest_heart_rate;
  });
  return Object.keys(days).sort().map(function (d) { return days[d]; });
}

/** Local time as written by Oura ('2027-01-02T23:41:10+01:00'), so travelling doesn't shift it. */
function clock_(timestamp, plusSeconds) {
  var t = /T(\d\d):(\d\d)(?::(\d\d))?/.exec(timestamp);
  var total = Math.floor((+t[1] * 3600 + +t[2] * 60 + +(t[3] || 0) + plusSeconds) / 60) % 1440;
  return ('0' + Math.floor(total / 60)).slice(-2) + ':' + ('0' + total % 60).slice(-2);
}
