/** The web page and everything it can ask for. Only you can open it (see appsscript.json). */

function doGet() {
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle('Goalkeeper')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .addMetaTag('mobile-web-app-capable', 'yes')
    .addMetaTag('apple-mobile-web-app-capable', 'yes');
}

function include(file) {
  return HtmlService.createHtmlOutputFromFile(file).getContent();
}

/** Everything for one year, plus the weeks around New Year. */
function getYear(year) {
  year = Number(year);
  var from = addDays_(year + '-01-01', -7), to = addDays_(year + '-12-31', 7);
  function inYear(r) { return r.date >= from && r.date <= to; }
  function byDate(table) {
    var out = {};
    readTable_(table).filter(inYear).forEach(function (r) { out[r.date] = r; });
    return out;
  }
  var checkins = {}, activities = {};
  readTable_('Checkins').filter(inYear).forEach(function (c) {
    if (c.answer !== null) (checkins[c.date] = checkins[c.date] || {})[c.series] = c.answer;
  });
  readTable_('Garmin_Activities').filter(inYear).forEach(function (a) {
    (activities[a.date] = activities[a.date] || []).push(a);
  });
  return {
    year: year, goals: readTable_('Goals'), checkins: checkins, activities: activities,
    oura: byDate('Oura'), garmin: byDate('Garmin_Daily'), status: getStatus()
  };
}

function getStatus() {
  var props = PropertiesService.getUserProperties(), p = props.getProperties();
  return {
    oura: ouraConnected_(),
    ouraRedirect: 'https://script.google.com/macros/d/' + ScriptApp.getScriptId() + '/usercallback',
    garmin: garminConnected_(),
    garminFrom: p.GARMIN_FROM || null,
    garminThrough: p.GARMIN_THROUGH || null,
    garminDaysLeft: garminDaysLeft_(),
    problems: ['Oura', 'Garmin'].filter(function (s) { return p['PROBLEM_' + s]; })
      .map(function (s) { return s + ': ' + p['PROBLEM_' + s]; }),
    minutesSinceImport: p.LAST_IMPORT ? Math.round((Date.now() - Number(p.LAST_IMPORT)) / 60000) : null,
    historyNext: p.HISTORY_NEXT || null,
    sheetUrl: SpreadsheetApp.getActiveSpreadsheet().getUrl()
  };
}

/** answer: 1 yes, 0 no, null to clear it (automatic goals then use the measured value again). */
function saveAnswer(date, series, goalName, answer) {
  checkDate_(date);
  if (answer === null) {
    deleteRows_('Checkins', function (c) { return c.date === date && c.series === series; });
  } else {
    upsert_('Checkins', [{ date: date, series: String(series), goal: String(goalName), answer: answer ? 1 : 0 }]);
  }
  return true;
}

/**
 * when = 'year': the change applies to the whole life of the goal.
 * when = 'today': earlier days keep the old version, and a new version starts on `today`.
 */
function saveGoal(goal, when, today) {
  checkGoal_(goal);
  return withLock_(function () {
    if (!goal.id) {
      goal.id = goal.series = Utilities.getUuid();
      upsert_('Goals', [goal]);
    } else {
      var versions = readTable_('Goals').filter(function (g) { return g.series === goal.series; });
      var old = versions.filter(function (g) { return g.id === goal.id; })[0];
      if (!old) throw new Error('This goal no longer exists. Please reload the page.');
      if (when === 'today' && old.from < today && today <= old.to) {
        old.to = addDays_(today, -1);
        goal.id = Utilities.getUuid();
        goal.from = today;
        upsert_('Goals', [old, goal], true);
      } else if (when === 'today') {
        upsert_('Goals', [goal], true); // this version starts today or later, so just update it
      } else {
        // Write the merged goal before removing older versions, so nothing is lost if this stops halfway.
        if (goal.from === old.from) {
          versions.forEach(function (g) { if (g.from < goal.from) goal.from = g.from; });
        }
        upsert_('Goals', [goal], true);
        deleteRows_('Goals', function (g) { return g.series === goal.series && g.id !== goal.id; });
      }
    }
    return readTable_('Goals');
  });
}

/** Stops a goal but keeps its results so far. */
function stopGoal(series, today) {
  checkDate_(today);
  return withLock_(function () {
    var last = addDays_(today, -1);
    var mine = readTable_('Goals').filter(function (g) { return g.series === series; });
    upsert_('Goals', mine.filter(function (g) { return g.from <= last && g.to > last; })
      .map(function (g) { g.to = last; return g; }), true);
    deleteRows_('Goals', function (g) { return g.series === series && g.from > last; });
    return readTable_('Goals');
  });
}

function deleteGoal(series) {
  deleteRows_('Goals', function (g) { return g.series === series; });
  deleteRows_('Checkins', function (c) { return c.series === series; });
  return readTable_('Goals');
}

/** Copies goals that ran until the end of the previous year. */
function copyGoals(toYear) {
  return withLock_(function () {
    toYear = Number(toYear);
    var goals = readTable_('Goals');
    if (goals.some(function (g) { return g.from.slice(0, 4) === String(toYear); })) {
      throw new Error(toYear + ' already has goals.');
    }
    upsert_('Goals', goals.filter(function (g) { return g.to === (toYear - 1) + '-12-31'; }).map(function (g) {
      g.id = g.series = Utilities.getUuid();
      g.from = toYear + '-01-01';
      g.to = toYear + '-12-31';
      return g;
    }));
    return readTable_('Goals');
  });
}

function importNow() {
  return { problems: importRecent_() };
}

function importHistory(year) {
  year = Number(year);
  if (!(year >= 2013 && year <= Number(today_().slice(0, 4)))) throw new Error('Please enter a valid year.');
  startHistory_(year);
  return getStatus();
}

/** Returns the address where you approve access at Oura. */
function connectOura(clientId, clientSecret) {
  if (!clientId || !clientSecret) throw new Error('Please enter both the client ID and the client secret.');
  PropertiesService.getUserProperties().setProperties({
    OURA_CLIENT_ID: clientId.trim(), OURA_CLIENT_SECRET: clientSecret.trim()
  });
  var service = ouraService_();
  service.reset();
  return service.getAuthorizationUrl();
}

/** Tries the key before keeping it. */
function connectGarmin(key, expires) {
  checkDate_(expires);
  if (!key || !key.trim()) throw new Error('Please enter the key.');
  var props = PropertiesService.getUserProperties(), old = props.getProperty('GARMIN_KEY');
  props.setProperty('GARMIN_KEY', key.trim());
  garminToken_ = null;
  try {
    importGarmin_(addDays_(today_(), -7), today_());
  } catch (e) {
    if (old) props.setProperty('GARMIN_KEY', old); else props.deleteProperty('GARMIN_KEY');
    throw e;
  }
  props.setProperty('GARMIN_KEY_EXPIRES', expires);
  props.deleteProperty('PROBLEM_Garmin');
  return getStatus();
}

function checkDate_(date) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) throw new Error('Please enter a valid date.');
}

function checkGoal_(g) {
  checkDate_(g.from);
  checkDate_(g.to);
  if (!String(g.name || '').trim()) throw new Error('Please give the goal a name.');
  if (g.from > g.to) throw new Error('The end date is before the start date.');
  if (['manual', 'value', 'time', 'activity'].indexOf(g.rule) < 0) throw new Error('Unknown kind of goal.');
  if (['day', 'week', 'month', 'year'].indexOf(g.period) < 0) throw new Error('Unknown period.');
  if (!(Number(g.target) >= (g.targetOp === 'max' ? 0 : 1))) throw new Error('Please enter how often.');
  if (g.rule === 'value' && (g.a === '' || isNaN(g.a))) throw new Error('Please enter the limit.');
  if (g.rule === 'time' && !(/^\d\d:\d\d$/.test(g.a) && /^\d\d:\d\d$/.test(g.b))) {
    throw new Error('Please enter both times.');
  }
}
