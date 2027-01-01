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
  var out = collect_(function (r) { return r.date >= from && r.date <= to; });
  out.year = year;
  return out;
}

/** The same for all years together, for the charts. */
function getHistory() {
  var out = collect_(function () { return true; }), tags = out.tags = {};
  readTable_('Oura_Tags').forEach(function (t) { // only the names; what you wrote with them isn't needed
    if (!t.tag || !t.date) return;
    var last = t.end_date && t.end_date <= addDays_(t.date, 60) ? t.end_date : t.date;
    for (var d = t.date; d <= last; d = addDays_(d, 1)) (tags[t.tag] = tags[t.tag] || []).push(d);
  });
  return out;
}

function collect_(wanted) {
  var checkins = {}, activities = {};
  readTable_('Checkins').filter(wanted).forEach(function (c) {
    if (c.answer !== null) (checkins[c.date] = checkins[c.date] || {})[c.series] = c.answer;
  });
  // Oura can contain the same workouts as Garmin, so count only one of them.
  readTable_(garminConnected_() ? 'Garmin_Activities' : 'Oura_Workouts').filter(wanted).forEach(function (a) {
    (activities[a.date] = activities[a.date] || []).push({
      type: a.type, name: a.name, start: a.start, minutes: a.minutes, km: a.km, calories: a.calories, elevation_m: a.elevation_m
    });
  });
  return {
    goals: readTable_('Goals'), checkins: checkins, activities: activities,
    breaks: readTable_('Breaks'), days: getDays_(wanted), fields: FIELDS, status: getStatus()
  };
}

/** All daily values as { fields: [names], rows: { date: [values] } }, which keeps the page fast. */
function getDays_(wanted) {
  var fields = [], rows = {};
  Object.keys(TABLES).filter(function (t) { return TABLES[t].daily; }).forEach(function (t) {
    var start = fields.length, names = TABLES[t].columns.slice(1);
    fields = fields.concat(names);
    readTable_(t).filter(wanted).forEach(function (r) {
      var row = rows[r.date] || (rows[r.date] = []);
      names.forEach(function (n, i) {
        if (r[n] !== null && r[n] !== '') row[start + i] = r[n];
      });
    });
  });
  Object.keys(rows).forEach(function (d) {
    for (var i = 0; i < rows[d].length; i++) if (rows[d][i] === undefined) rows[d][i] = null;
  });
  return { fields: fields, rows: rows };
}

function getStatus() {
  var props = PropertiesService.getUserProperties(), p = props.getProperties();
  var groups = enabledGroups_(), sports = garminConnected_() ? 'GARMIN' : 'OURA';
  return {
    oura: ouraConnected_(),
    ouraRedirect: 'https://script.google.com/macros/d/' + ScriptApp.getScriptId() + '/usercallback',
    garmin: garminConnected_(),
    sportsFrom: p[sports + '_FROM'] || null,
    sportsThrough: p[sports + '_THROUGH'] || null,
    groups: GROUPS.map(function (g) {
      return { id: g.id, label: g.label, about: g.about, on: groups.indexOf(g.id) >= 0 };
    }),
    denied: { oura: p.DENIED_Oura || '', garmin: p.DENIED_Garmin || '' },
    garminExpires: p.GARMIN_KEY_EXPIRES || null,
    garminDaysLeft: garminDaysLeft_(),
    problems: ['Oura', 'Garmin'].filter(function (s) { return p['PROBLEM_' + s]; })
      .map(function (s) { return s + ': ' + p['PROBLEM_' + s]; }),
    minutesSinceImport: p.LAST_IMPORT ? Math.round((Date.now() - Number(p.LAST_IMPORT)) / 60000) : null,
    historyNext: p.HISTORY_NEXT || null,
    sheetUrl: SpreadsheetApp.getActiveSpreadsheet().getUrl()
  };
}

/** answer: 1 yes, 0 no, or the number for an 'amount' goal. null clears it, and automatic goals then use the measured value again. */
function saveAnswer(date, series, goalName, answer) {
  checkDate_(date);
  if (answer === null) {
    deleteRows_('Checkins', function (c) { return c.date === date && c.series === series; });
  } else {
    answer = Number(answer);
    if (!(answer >= 0 && answer < 1000000)) throw new Error('Please enter a number.');
    upsert_('Checkins', [{ date: date, series: String(series), goal: String(goalName), answer: answer }]);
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
      if (old.rule === 'manual' && goal.rule === 'manual' && (old.targetOp === 'max') !== (goal.targetOp === 'max')) {
        // From "do" to "avoid" or back, "yes" means the opposite. So this becomes a goal of its own, without the old answers.
        if (old.to < today) throw new Error('This goal has ended. Please make a new goal instead.');
        goal.series = Utilities.getUuid();
        if (old.from < today) {
          old.to = addDays_(today, -1);
          goal.id = Utilities.getUuid();
          goal.from = today;
          upsert_('Goals', [old, goal], true);
        } else {
          upsert_('Goals', [goal], true);
        }
      } else if (when === 'today' && old.from < today && today <= old.to) {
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

/** Days in a break don't count against any goal. `to` may be empty: then it lasts until you end it. */
function saveBreak(from, to) {
  checkDate_(from);
  if (to) checkDate_(to);
  if (to && to < from) throw new Error('The end date is before the start date.');
  upsert_('Breaks', [{ id: Utilities.getUuid(), from: from, to: to || '' }]);
  return readTable_('Breaks');
}

/** Ends a break, so that today counts again. */
function endBreak(id, today) {
  checkDate_(today);
  var found = readTable_('Breaks').filter(function (b) { return b.id === id; })[0];
  if (!found) return readTable_('Breaks');
  if (found.from >= today) return deleteBreak(id);
  found.to = addDays_(today, -1);
  upsert_('Breaks', [found]);
  return readTable_('Breaks');
}

function deleteBreak(id) {
  deleteRows_('Breaks', function (b) { return b.id === id; });
  return readTable_('Breaks');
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

/** Switching a group off stops importing it; what is already in the Sheet stays there. */
function saveGroups(ids) {
  var known = GROUPS.map(function (g) { return g.id; });
  PropertiesService.getUserProperties().setProperty('GROUPS',
    JSON.stringify(known.filter(function (id) { return ids.indexOf(id) >= 0; })));
  return getStatus();
}

/** Asks Oura for access again, for example after allowing more in Oura's portal. */
function approveOura() {
  return ouraService_().getAuthorizationUrl();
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
    var from = addDays_(today_(), -7), result = runParts_(garminParts_(from, today_()), from, today_());
    if (result.problems.length) throw new Error(result.problems.join(' '));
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
  if (['manual', 'amount', 'value', 'sum', 'time', 'activity'].indexOf(g.rule) < 0) throw new Error('Unknown kind of goal.');
  if (!/^[a-z-]*$/.test(g.icon || '')) throw new Error('Unknown icon.');
  if (['day', 'week', 'month', 'year'].indexOf(g.period) < 0) throw new Error('Unknown period.');
  if (g.rule === 'amount') {
    if (!g.metric || String(g.metric).length > 30) throw new Error('Please say what you count, such as books or hours.');
    if (!(Number(g.target) > 0 || (g.targetOp === 'max' && Number(g.target) === 0))) throw new Error('Please enter how much.');
    return;
  }
  if (!(Number(g.target) >= (g.targetOp === 'max' ? 0 : 1))) throw new Error('Please enter how often.');
  var days = { day: 1, week: 7, month: 31, year: 366 }[g.period]; // only sports can happen more than once a day
  if (g.rule !== 'sum' && g.rule !== 'activity' && g.targetOp !== 'max' && Number(g.target) > days) {
    throw new Error('A ' + g.period + ' has ' + days + ' days, so ' + g.target + ' times is not possible.');
  }
  if (g.rule === 'value' && (g.a === '' || isNaN(g.a))) throw new Error('Please enter the limit.');
  if (g.rule === 'sum' && g.period === 'day') throw new Error('A total needs a week, month or year.');
  if (g.rule === 'sum' && ['', 'km', 'hours', 'elevation_m', 'calories'].indexOf(g.a || '') < 0) throw new Error('Unknown kind of total.');
  if ((g.rule === 'time' || (g.rule === 'activity' && (g.a || g.b))) && !(/^\d\d:\d\d$/.test(g.a) && /^\d\d:\d\d$/.test(g.b))) {
    throw new Error('Please enter both times.');
  }
  if (g.rule !== 'manual' && !g.metric) throw new Error('Please choose what to track.');
}
