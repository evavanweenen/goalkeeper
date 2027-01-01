/**
 * Reads and writes the Sheet. Columns are found by their header, so you can reorder them or add
 * your own columns and notes; only rows that really changed are written.
 */
var TABLES = {
  Goals: {
    key: ['id'],
    columns: ['id', 'series', 'name', 'rule', 'metric', 'op', 'a', 'b', 'minMinutes',
      'target', 'targetOp', 'period', 'from', 'to'],
    numbers: ['minMinutes', 'target']
  },
  Checkins: {
    key: ['date', 'series'],
    columns: ['date', 'series', 'goal', 'answer'],
    numbers: ['answer']
  },
  Oura: {
    key: ['date'],
    columns: ['date', 'sleep_score', 'readiness_score', 'activity_score', 'bedtime', 'asleep_at',
      'wake_time', 'sleep_hours', 'deep_hours', 'rem_hours', 'hrv', 'lowest_hr', 'steps'],
    numbers: ['sleep_score', 'readiness_score', 'activity_score', 'sleep_hours', 'deep_hours',
      'rem_hours', 'hrv', 'lowest_hr', 'steps']
  },
  Garmin_Activities: {
    key: ['id'],
    columns: ['id', 'date', 'start', 'type', 'name', 'minutes', 'km', 'calories', 'average_hr'],
    numbers: ['minutes', 'km', 'calories', 'average_hr']
  },
  Garmin_Daily: { key: ['date'], columns: ['date', 'garmin_steps'], numbers: ['garmin_steps'] },
  Log: { key: ['time'], columns: ['time', 'source', 'status', 'message'], numbers: [] }
};

function getSheet_(table) {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = book.getSheetByName(table);
  if (sheet) return sheet;
  var spec = TABLES[table];
  sheet = book.insertSheet(table);
  sheet.getRange(1, 1, 1, spec.columns.length).setValues([spec.columns]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  return sheet;
}

/** Returns { sheet, header, rows, objects }; `objects` line up with the sheet from row 2. */
function openTable_(table) {
  var sheet = getSheet_(table), spec = TABLES[table];
  var rows = sheet.getDataRange().getValues();
  var header = rows.shift().map(String);
  spec.columns.forEach(function (c) {
    if (header.indexOf(c) < 0) {
      throw new Error('The tab "' + table + '" is missing its column "' + c + '". Please add it back.');
    }
  });
  var zone = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  var objects = rows.map(function (row) {
    var o = {};
    spec.columns.forEach(function (c) {
      o[c] = readCell_(row[header.indexOf(c)], spec.numbers.indexOf(c) >= 0, zone);
    });
    return o;
  });
  return { sheet: sheet, header: header, rows: rows, objects: objects };
}

function readCell_(value, isNumber, zone) {
  if (isNumber) return value === '' || isNaN(value) ? null : Number(value);
  // A date typed by hand becomes a real date in Sheets; times are dates in 1899.
  if (value instanceof Date) {
    return Utilities.formatDate(value, zone, value.getFullYear() < 1901 ? 'HH:mm' : 'yyyy-MM-dd');
  }
  return String(value).trim();
}

function readTable_(table) {
  var key = TABLES[table].key[0];
  return openTable_(table).objects.filter(function (o) { return o[key] !== ''; });
}

function keyOf_(table, object) {
  return TABLES[table].key.map(function (k) { return String(object[k]); }).join('|');
}

/** Text starting with "=" would run as a formula in Sheets. */
function toCell_(value) {
  if (value === null || value === undefined) return '';
  return typeof value === 'string' && /^[=+]/.test(value) ? ' ' + value : value;
}

function writeRows_(table, sheet, header, firstRow, rows) {
  var missing = firstRow + rows.length - 1 - sheet.getMaxRows();
  if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing);
  var numbers = TABLES[table].numbers, columns = TABLES[table].columns;
  var formats = header.map(function (h) {
    return columns.indexOf(h) >= 0 && numbers.indexOf(h) < 0 ? '@' : 'General';
  });
  // Format first, so '2027-01-01' and '22:45' stay text instead of becoming date cells.
  sheet.getRange(firstRow, 1, rows.length, header.length)
    .setNumberFormats(rows.map(function () { return formats; }))
    .setValues(rows);
}

/** Adds or updates rows by key. Empty new values never erase existing ones, unless `overwrite`. */
function upsert_(table, objects, overwrite) {
  if (!objects.length) return 0;
  return withLock_(function () {
    var t = openTable_(table), index = {}, added = [], changed = 0;
    t.objects.forEach(function (o, i) { index[keyOf_(table, o)] = i; });
    objects.forEach(function (o) {
      var at = index[keyOf_(table, o)];
      if (at === undefined) {
        index[keyOf_(table, o)] = t.rows.length + added.length;
        added.push(t.header.map(function (h) { return toCell_(o[h]); }));
        return;
      }
      if (at >= t.rows.length) return; // the same key twice in one import
      var current = t.objects[at], differs = false, row = t.rows[at].slice();
      TABLES[table].columns.forEach(function (c) {
        var value = o[c];
        if (value === undefined || (value === null && !overwrite)) return;
        if (String(value === null ? '' : value) === String(current[c] === null ? '' : current[c])) return;
        row[t.header.indexOf(c)] = toCell_(value);
        differs = true;
      });
      if (differs) {
        writeRows_(table, t.sheet, t.header, at + 2, [row]);
        changed++;
      }
    });
    if (added.length) writeRows_(table, t.sheet, t.header, t.rows.length + 2, added);
    SpreadsheetApp.flush();
    return changed + added.length;
  });
}

function deleteRows_(table, matches) {
  withLock_(function () {
    var t = openTable_(table);
    for (var i = t.objects.length - 1; i >= 0; i--) {
      if (!matches(t.objects[i])) continue;
      // Sheets refuses to delete the last row that is not frozen.
      if (t.sheet.getMaxRows() <= 2) t.sheet.insertRowAfter(t.sheet.getMaxRows());
      t.sheet.deleteRow(i + 2);
    }
    SpreadsheetApp.flush();
  });
}

var lockHeld_ = false; // lets a locked step call another locked step in the same run

function withLock_(work) {
  if (lockHeld_) return work();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  lockHeld_ = true;
  try { return work(); } finally {
    lockHeld_ = false;
    lock.releaseLock();
  }
}
