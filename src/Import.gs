/** Scheduled imports, history, and the emails when something needs your attention. */

/** Run once from the script editor: asks for permission, creates the tabs and the daily schedule. */
function setup() {
  Object.keys(TABLES).forEach(getSheet_);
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
      'and enter it in the app under Goals > Connections.');
  }
}

function importRecent_() {
  var to = today_();
  return importRange_(addDays_(to, -7), to);
}

/** Imports both sources separately, so a problem with one never blocks the other. */
function importRange_(from, to) {
  var problems = [];
  var sources = [
    { name: 'Oura', ready: PropertiesService.getUserProperties().getProperty('OURA_CLIENT_ID'), run: importOura_ },
    { name: 'Garmin', ready: garminConnected_(), run: importGarmin_ }
  ];
  sources.forEach(function (s) {
    if (!s.ready) return;
    var props = PropertiesService.getUserProperties();
    try {
      var n = s.run(from, to);
      props.deleteProperty('PROBLEM_' + s.name);
      log_(s.name, 'ok', n + ' items, ' + from + ' to ' + to);
    } catch (e) {
      props.setProperty('PROBLEM_' + s.name, String(e.message).slice(0, 500));
      problems.push(s.name + ': ' + e.message);
      log_(s.name, 'failed', e.message);
    }
  });
  PropertiesService.getUserProperties().setProperty('LAST_IMPORT', String(Date.now()));
  return problems;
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
        '\n\nYou can start it again in the app under Goals > Connections.');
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
    var hint = code === 401 || code === 403 ? ' (access refused; check Goals > Connections)'
      : code === 429 ? ' (too many requests)' : '';
    throw new Error(name + ' answered with error ' + code + hint + ': ' +
      response.getContentText().slice(0, 200));
  }
}
