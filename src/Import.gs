/** Scheduled imports, history, and the emails when something needs your attention. */

/** Run once from the script editor: asks for permission, creates the tabs and the daily schedule. */
function setup() {
  Object.keys(TABLES).filter(function (t) { return !TABLES[t].later; }).forEach(getSheet_);
  removeTriggers_('dailyImport');
  ScriptApp.newTrigger('dailyImport').timeBased().everyDays(1).atHour(11).create();
}

function dailyImport() {
  var problems = importRecent_();
  if (problems.length) {
    email_('Goalkeeper: import problem', problems.join('\n') +
      '\n\nThe next import tries again and also fetches the last 7 days. Your goals and answers are safe.');
  }
  var left = garminDaysLeft_();
  if ([14, 7, 1].indexOf(left) >= 0) {
    email_('Goalkeeper: renew your Garmin key', 'Your Garmin key expires in ' + left + ' day(s). ' +
      'Create a new one at https://connect.garmin.com/app/settings/personalApiToken ' +
      'and enter it in the settings of the app.');
  }
}

function importRecent_() {
  var to = today_();
  var problems = importRange_(addDays_(to, -7), to);
  PropertiesService.getUserProperties().setProperty('LAST_IMPORT', String(Date.now()));
  return problems;
}

/** Imports both sources separately, so a problem with one never blocks the other. */
function importRange_(from, to) {
  var problems = [];
  var sources = [
    { name: 'Oura', ready: PropertiesService.getUserProperties().getProperty('OURA_CLIENT_ID'), parts: ouraParts_ },
    { name: 'Garmin', ready: garminConnected_(), parts: garminParts_ }
  ];
  sources.forEach(function (s) {
    if (!s.ready) return;
    var props = PropertiesService.getUserProperties();
    try {
      var result = runParts_(s.parts(from, to), from, to);
      props.setProperty('DENIED_' + s.name, result.denied.join(', '));
      if (result.problems.length) throw new Error(result.problems.join(' '));
      props.deleteProperty('PROBLEM_' + s.name);
      log_(s.name, 'ok', result.count + ' rows, ' + from + ' to ' + to +
        (result.denied.length ? '; not available: ' + result.denied.join(', ') : ''));
    } catch (e) {
      props.setProperty('PROBLEM_' + s.name, String(e.message).slice(0, 500));
      problems.push(s.name + ': ' + e.message);
      log_(s.name, 'failed', e.message);
    }
  });
  return problems;
}

/**
 * Runs the pieces that belong to the groups you switched on, and saves what they return.
 * One failing piece doesn't stop the others. Access refused (401, 403) or not offered (404) for
 * some pieces is normal, for example for a permission you didn't give, so that isn't a problem.
 */
function runParts_(parts, from, to) {
  var groups = enabledGroups_(), rows = {}, covered = [], lists = [], problems = [], denied = [], refusal = null;
  parts = parts.filter(function (p) { return groups.indexOf(p.group) >= 0; });
  parts.forEach(function (part) {
    try {
      var found = part.run();
      Object.keys(found).forEach(function (t) { rows[t] = (rows[t] || []).concat(found[t]); });
      if (part.covers) covered.push(part.covers);
      if (part.list) lists.push({ table: part.list, found: found[part.list] });
    } catch (e) {
      if ([401, 403, 404].indexOf(e.code) >= 0) {
        denied.push(part.name);
        refusal = e;
      } else {
        problems.push(part.name + ': ' + e.message);
      }
    }
  });
  if (parts.length && denied.length === parts.length) throw refusal;

  var count = 0;
  Object.keys(rows).forEach(function (t) {
    var merged = mergeRows_(t, rows[t]);
    upsert_(t, merged);
    count += merged.length;
  });
  lists.forEach(function (l) { removeGone_(l.table, l.found, from, to); });
  covered.forEach(function (name) { extendCoverage_(name, from, to); });
  return { count: count, problems: problems, denied: denied };
}

/**
 * Removes activities that you deleted at Oura or Garmin. Careful on purpose: an empty or short answer
 * may also be a fault on their side, so at most 3 at a time, and rows you added by hand stay.
 */
function removeGone_(table, found, from, to) {
  if (!found.length) return;
  var ids = found.map(function (a) { return String(a.id); });
  var gone = readTable_(table).filter(function (a) {
    return a.date > from && a.date <= to && ids.indexOf(a.id) < 0 && /^(\d{6,}|[\da-f-]{30,})$/i.test(a.id);
  }).map(function (a) { return a.id; });
  if (!gone.length) return;
  if (gone.length > 3) return log_(table, 'skipped', gone.length + ' activities are no longer at the source; nothing was removed.');
  deleteRows_(table, function (a) { return gone.indexOf(a.id) >= 0; });
}

/** Joins rows with the same key, such as the sleep and activity values of one day. */
function mergeRows_(table, list) {
  var byKey = {};
  list.forEach(function (row) {
    var key = keyOf_(table, row), target = byKey[key] || (byKey[key] = {});
    Object.keys(row).forEach(function (c) {
      if (row[c] !== null && row[c] !== undefined) target[c] = row[c];
    });
  });
  return Object.keys(byKey).sort().map(function (k) { return byKey[k]; });
}

/** Remembers which dates have sports data without gaps: only there does "no activity" mean a rest day. */
function extendCoverage_(name, from, to) {
  var props = PropertiesService.getUserProperties();
  var first = props.getProperty(name + '_FROM'), last = props.getProperty(name + '_THROUGH');
  if (first && last) {
    if (to < addDays_(first, -1)) return; // older days that don't connect yet
    if (from <= addDays_(last, 1)) {
      if (first < from) from = first;
      if (last > to) to = last;
    }
  }
  props.setProperty(name + '_FROM', from);
  props.setProperty(name + '_THROUGH', to);
}

/** History is read backwards in 4-week steps. Google stops a run after 6 minutes, so it continues itself. */
function startHistory_(year) {
  PropertiesService.getUserProperties().setProperties({
    HISTORY_FROM: year + '-01-01', HISTORY_NEXT: addDays_(today_(), -8), HISTORY_TRIES: '0'
  });
  removeTriggers_('continueHistory');
  ScriptApp.newTrigger('continueHistory').timeBased().after(1000).create();
}

function continueHistory() {
  var started = Date.now(), props = PropertiesService.getUserProperties();
  removeTriggers_('continueHistory');
  var first = props.getProperty('HISTORY_FROM');
  while (true) {
    var to = props.getProperty('HISTORY_NEXT');
    if (!to) return;
    if (to < first) return props.deleteProperty('HISTORY_NEXT');
    if (Date.now() - started > 3.5 * 60000) break;
    var from = addDays_(to, -27);
    if (from < first) from = first;
    var problems = importRange_(from, to);
    if (problems.length) {
      var tries = Number(props.getProperty('HISTORY_TRIES')) + 1;
      props.setProperty('HISTORY_TRIES', String(tries));
      if (tries < 3) break; // try the same weeks again in a moment
      props.deleteProperty('HISTORY_NEXT');
      return email_('Goalkeeper: history import stopped',
        'Stopped at ' + from + ' to ' + to + '.\n' + problems.join('\n') +
        '\n\nYou can start it again in the settings of the app.');
    }
    props.setProperties({ HISTORY_NEXT: addDays_(from, -1), HISTORY_TRIES: '0' });
  }
  ScriptApp.newTrigger('continueHistory').timeBased().after(60000).create();
}

function removeTriggers_(name) {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === name) ScriptApp.deleteTrigger(t);
  });
}

function garminDaysLeft_() {
  var expires = PropertiesService.getUserProperties().getProperty('GARMIN_KEY_EXPIRES');
  if (!expires || !garminConnected_()) return null;
  return Math.round((Date.parse(expires + 'T00:00:00Z') - Date.parse(today_() + 'T00:00:00Z')) / 86400000);
}

function log_(source, status, message) {
  withLock_(function () {
    var sheet = getSheet_('Log');
    sheet.appendRow([Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss'),
      source, status, message]);
    if (sheet.getLastRow() > 600) sheet.deleteRows(2, 200);
  });
}

function email_(subject, text) {
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), subject, text);
}

function today_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

function addDays_(date, n) {
  return new Date(Date.parse(date + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
}

function query_(params) {
  var parts = Object.keys(params).filter(function (k) {
    return params[k] !== null && params[k] !== undefined;
  }).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); });
  return parts.length ? '?' + parts.join('&') : '';
}

function fetchJson_(url, options, name) {
  var text = fetchText_(url, options, name);
  return text ? JSON.parse(text) : null;
}

function fetchText_(url, options, name) {
  options.muteHttpExceptions = true;
  for (var attempt = 1; ; attempt++) {
    var response = UrlFetchApp.fetch(url, options), code = response.getResponseCode();
    if (code >= 200 && code < 300) return response.getContentText();
    if ((code === 429 || code >= 500) && attempt < 3) {
      Utilities.sleep(attempt * 5000);
      continue;
    }
    // Oura uses 403 when your membership has ended.
    var error = new Error(name + (code === 401 || code === 403 ? ' refused access. Check the connection in the settings.'
      : code === 429 ? ' got too many requests. The next import tries again.'
      : code >= 500 ? ' has a problem at the moment. The next import tries again.'
      : ' didn\'t understand the request.') + ' (error ' + code + ')');
    error.code = code;
    console.warn(name + ' ' + code + ': ' + response.getContentText().slice(0, 500)); // for the log in Apps Script
    throw error;
  }
}

/** round_(5400, 3600, 1) gives 1.5. Missing numbers stay empty. */
function round_(n, by, digits) {
  var f = Math.pow(10, digits);
  return typeof n === 'number' ? Math.round(n / by * f) / f : null;
}
