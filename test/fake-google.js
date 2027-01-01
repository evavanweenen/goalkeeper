/** Small stand-ins for the Google services the app uses. Works in Node and in the browser. */
function fakeGoogle(clock) {
  const sheets = {}, props = {}, state = { props, sheets, mails: [], triggers: [], requests: [], respond: null };
  const text = (n) => String(n).padStart(2, '0');
  function sheet(name) {
    let cells = [], max = 1000;
    const api = {
      cells: () => cells,
      getMaxRows: () => max,
      insertRowsAfter: (_, n) => { max += n; },
      insertRowAfter: () => { max++; },
      getLastRow: () => cells.length,
      setFrozenRows() {},
      deleteRow(r) { cells.splice(r - 1, 1); max--; },
      deleteRows(r, n) { cells.splice(r - 1, n); max -= n; },
      appendRow(row) { cells.push(row); },
      getDataRange: () => ({ getValues: () => cells.map((r) => r.slice()) }),
      getRange(r, c, h, w) {
        let formats = null;
        const range = {
          setNumberFormats(f) { formats = f; return range; },
          setFontWeight: () => range,
          setValues(v) {
            if (r + h - 1 > max || v.length !== h || v.some((x) => x.length !== w)) throw new Error('Bad range');
            v.forEach((row, i) => {
              cells[r - 1 + i] = row.map((x, j) => {
                if (x === undefined) throw new Error('undefined cell');
                const plain = formats && formats[i][j] === '@';
                // As in Sheets: date-like text turns into a real date unless the cell is plain text.
                if (!plain && typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x)) return new Date(x + 'T00:00:00');
                return plain && typeof x === 'number' ? String(x) : x;
              });
            });
            return range;
          }
        };
        return range;
      }
    };
    return api;
  }
  const now = () => clock ? clock() : new Date();
  const g = {
    SpreadsheetApp: {
      flush() {},
      getActiveSpreadsheet: () => ({
        getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = sheet(n)),
        getSpreadsheetTimeZone: () => 'Europe/Berlin', getUrl: () => 'https://docs.google.com/spreadsheets/'
      })
    },
    PropertiesService: { getUserProperties: () => ({
      getProperty: (k) => (k in props ? props[k] : null), getProperties: () => ({ ...props }),
      setProperty: (k, v) => { props[k] = String(v); }, setProperties: (o) => { Object.assign(props, o); },
      deleteProperty: (k) => { delete props[k]; }
    }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }), getUserLock: () => ({}) },
    Session: { getScriptTimeZone: () => 'Europe/Berlin', getEffectiveUser: () => ({ getEmail: () => 'me@example.com' }) },
    Utilities: {
      getUuid: () => 'id-' + Math.random().toString(36).slice(2), sleep() {},
      formatDate(d, _, f) {
        const x = Math.abs(Date.now() - d.getTime()) < 5000 ? now() : d;
        return f.replace('yyyy', x.getFullYear()).replace('MM', text(x.getMonth() + 1)).replace('dd', text(x.getDate()))
          .replace('HH', text(x.getHours())).replace('mm', text(x.getMinutes())).replace('ss', text(x.getSeconds()));
      }
    },
    ScriptApp: {
      getScriptId: () => 'SCRIPT_ID', getProjectTriggers: () => state.triggers.slice(),
      deleteTrigger: (t) => { state.triggers.splice(state.triggers.indexOf(t), 1); },
      newTrigger: (name) => {
        const b = { timeBased: () => b, everyDays: () => b, atHour: () => b, after: () => b,
          create: () => state.triggers.push({ getHandlerFunction: () => name }) };
        return b;
      }
    },
    MailApp: { sendEmail: (to, subject, body) => state.mails.push({ to, subject, body }) },
    OAuth2: { createService: () => {
      const s = new Proxy({ hasAccess: () => true, getAccessToken: () => 'token', reset() {},
        getAuthorizationUrl: () => 'https://cloud.ouraring.com/oauth/authorize' },
      { get: (o, k) => o[k] || (() => s) });
      return s;
    } },
    UrlFetchApp: { fetch(url, options) {
      state.requests.push(url);
      const [code, body] = state.respond(url, options);
      return { getResponseCode: () => code, getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body)) };
    } }
  };
  return { services: g, state };
}
if (typeof module !== 'undefined') module.exports = { fakeGoogle };
