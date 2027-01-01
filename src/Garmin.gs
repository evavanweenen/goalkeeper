/**
 * Garmin's official Personal API, following https://github.com/garmin/connect-personal-api-python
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

function importGarmin_(from, to) {
  var activities = [], size = 100, page;
  do {
    page = garminList_(garminGet_('/activitylist-service/activities/search/activities', {
      start: activities.length, limit: size, startDate: from, endDate: to
    }));
    activities = activities.concat(page);
  } while (page.length === size);
  upsert_('Garmin_Activities', activities.map(garminActivityRow_));

  var days = garminList_(garminGet_('/usersummary-service/v2/dailysummaries', { startDate: from, endDate: to }));
  upsert_('Garmin_Daily', days.filter(function (d) { return d.calendarDate; }).map(function (d) {
    return { date: d.calendarDate, garmin_steps: d.movement && d.movement.steps };
  }));

  // Remember which dates are covered: only there does "no activity" mean a rest day.
  var props = PropertiesService.getUserProperties();
  var first = props.getProperty('GARMIN_FROM'), last = props.getProperty('GARMIN_THROUGH');
  if (!first || from < first) props.setProperty('GARMIN_FROM', from);
  if (!last || to > last) props.setProperty('GARMIN_THROUGH', to);
  return activities.length;
}

/** The list itself, or the list inside an object such as { data: [...] }. */
function garminList_(body) {
  if (!body) return [];
  if (Array.isArray(body)) return body;
  var lists = Object.keys(body).filter(function (k) { return Array.isArray(body[k]); });
  if (lists.length === 1) return body[lists[0]];
  throw new Error('Garmin sent an unexpected answer with: ' + Object.keys(body).join(', '));
}

/**
 * Garmin doesn't publish its field names, so a missing essential field stops the import with a
 * clear message instead of silently losing activities.
 */
function garminActivityRow_(a) {
  var start = a.startTimeLocal;
  var type = a.activityType && (a.activityType.typeKey || a.activityType.key || a.activityType);
  if (!a.activityId || !start || typeof type !== 'string') {
    throw new Error('Garmin activity without id, start or type. Fields: ' + Object.keys(a).join(', '));
  }
  function round(n, by, digits) {
    var f = Math.pow(10, digits);
    return typeof n === 'number' ? Math.round(n / by * f) / f : null;
  }
  return {
    id: String(a.activityId),
    date: start.slice(0, 10),
    start: start.slice(11, 16),
    type: type,
    name: a.activityName || '',
    minutes: round(a.duration, 60, 0),
    km: round(a.distance, 1000, 2),
    calories: round(a.calories, 1, 0),
    average_hr: round(a.averageHR, 1, 0)
  };
}
