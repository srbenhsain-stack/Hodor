/*
 * Simulation minimale de Google Apps Script (SpreadsheetApp, LockService, …)
 * pour exécuter apps-script/Code.gs dans Node.js avec des données fictives.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function noopChain() {
  const h = { get: (t, k) => (k === 'then' ? undefined : () => p) };
  const p = new Proxy({}, h);
  return p;
}

class Sheet {
  constructor(name) { this.name = name; this.data = []; this.id = Sheet.next = (Sheet.next || 100) + 1; }
  getSheetId() { return this.id; }
  getName() { return this.name; }
  getLastRow() { return this.data.length; }
  getLastColumn() { return this.data.reduce((m, r) => Math.max(m, r.length), 0); }
  getRange(a, c, nr, nc) {
    if (typeof a === 'string') return noopChain(); // ex. 'A:C' (format seulement)
    const sheet = this;
    nr = nr || 1; nc = nc || 1;
    const range = {
      getValues() {
        const out = [];
        for (let i = 0; i < nr; i++) {
          const row = sheet.data[a - 1 + i] || [];
          const r = [];
          for (let j = 0; j < nc; j++) r.push(row[c - 1 + j] === undefined ? '' : row[c - 1 + j]);
          out.push(r);
        }
        return out;
      },
      setValues(vals) {
        for (let i = 0; i < nr; i++) {
          const idx = a - 1 + i;
          while (sheet.data.length <= idx) sheet.data.push([]);
          for (let j = 0; j < nc; j++) sheet.data[idx][c - 1 + j] = vals[i][j];
        }
        return range;
      },
      clearContent() {
        for (let i = 0; i < nr; i++) {
          const row = sheet.data[a - 1 + i];
          if (row) for (let j = 0; j < nc; j++) row[c - 1 + j] = '';
        }
        // comme Google Sheets : les lignes vides à la fin ne comptent plus
        while (sheet.data.length > 1 && sheet.data[sheet.data.length - 1].every(v => v === '' || v == null)) sheet.data.pop();
        return range;
      },
      setNumberFormat() { return range; },
      setFontWeight() { return range; },
      setBackground() { return range; },
      setFontColor() { return range; },
      setWrap() { return range; },
      setVerticalAlignment() { return range; },
      setHorizontalAlignment() { return range; },
      setBorder() { return range; }
    };
    return range;
  }
  appendRow(row) { this.data.push(row.slice()); }
  deleteRows(start, count) { this.data.splice(start - 1, count); }
  deleteRow(r) { this.data.splice(r - 1, 1); }
  setFrozenRows() {}
  autoResizeColumns() {}
  setColumnWidth() {}
  setColumnWidths() {}
}

class Spreadsheet {
  constructor() { this.sheets = []; }
  getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; }
  insertSheet(n) { const s = new Sheet(n); this.sheets.push(s); return s; }
  getSheets() { return this.sheets; }
  deleteSheet(s) { this.sheets = this.sheets.filter(x => x !== s); }
  setSpreadsheetTimeZone() {}
  getId() { return 'SS-ID-1'; }
  getUrl() { return 'https://docs.google.com/spreadsheets/d/SS-ID-1'; }
  getName() { return 'Hodor'; }
}

function formatDate(d, tz, fmt) {
  const p = {};
  new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).formatToParts(d).forEach(x => { p[x.type] = x.value; });
  return fmt.replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day)
    .replace('HH', String(Number(p.hour) % 24).padStart(2, '0')).replace('mm', p.minute).replace('ss', p.second);
}

function createGas(opts) {
  opts = opts || {};
  let ss = opts.standalone ? null : new Spreadsheet();
  let locked = false;
  const props = {};
  const ctx = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => (opts.standalone ? null : ss),
      create: () => { const n = new Spreadsheet(); n.insertSheet('Hoja 1'); if (!ss) ss = n; ctx.__created = n; return n; },
      openById: () => ss,
      getUi: () => noopChain()
    },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => (k in props ? props[k] : null),
      setProperty: (k, v) => { props[k] = v; }
    }) },
    Logger: { log() {} },
    LockService: { getScriptLock: () => ({
      waitLock() { if (locked) throw new Error('lock busy'); locked = true; },
      tryLock() { if (locked) return false; locked = true; return true; },
      releaseLock() { locked = false; }
    }) },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (s) => ({ content: s, setMimeType() { return this; }, getContent() { return this.content; } })
    },
    ScriptApp: (() => { let trg = []; const chain = h => { const c = { timeBased: () => c, onWeekDay: () => c, atHour: () => c,
        create: () => { const t = { getHandlerFunction: () => h }; trg.push(t); return t; } }; return c; };
      return { WeekDay: { SUNDAY: 'SUNDAY' }, getProjectTriggers: () => trg.slice(), deleteTrigger: t => { trg = trg.filter(x => x !== t); }, newTrigger: chain }; })(),
    CacheService: (() => { const m = {}; return { getScriptCache: () => ({ get: k => (k in m ? m[k] : null), put: (k, v) => { m[k] = String(v); }, remove: k => { delete m[k]; }, removeAll: ks => ks.forEach(k => { delete m[k]; }) }) }; })(),
    Utilities: { formatDate, sleep() {},
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, str) => Array.from(require('crypto').createHash('sha256').update(String(str), 'utf8').digest()).map(x => (x > 127 ? x - 256 : x)), getUuid: () => require('crypto').randomUUID(),
      base64Decode: (b) => Array.from(Buffer.from(String(b), 'base64')).map(x => (x > 127 ? x - 256 : x)),
      base64Encode: (bytes) => Buffer.from((bytes || []).map(x => (x < 0 ? x + 256 : x))).toString('base64'),
      newBlob: (bytes, type, name) => ({ bytes, type, name, getBytes() { return this.bytes; }, getContentType() { return this.type; },
        getName() { return this.name; }, setName(n) { this.name = n; return this; } }) },
    DriveApp: (() => {
      const files = {}, folders = {};
      const mkFolder = (name) => {
        const id = 'fold-' + Object.keys(folders).length;
        const f = { id, name, getId: () => id, setDescription() { return f; }, getUrl: () => 'https://drive.google.com/drive/folders/' + id,
          getFiles() { const l = Object.values(files).filter(x => x.parent === id && !x.trashed); let i = 0;
            return { hasNext: () => i < l.length, next: () => l[i++] }; },
          createFile(blob) {
            const fid = 'file-' + Object.keys(files).length;
            const file = { id: fid, blob, name: blob.name, getId: () => fid, getUrl: () => 'https://drive.google.com/file/d/' + fid + '/view',
              setName(n) { file.name = n; return file; }, setTrashed(t) { file.trashed = !!t; return file; }, getBlob: () => blob, getMimeType: () => blob.type, getName: () => file.name };
            files[fid] = file;
            return file;
          } };
        folders[id] = f;
        return f;
      };
      const ssFile = { getId: () => 'SS-ID-1', makeCopy(name, folder) {
        const fid = 'file-' + Object.keys(files).length;
        const file = { id: fid, name, parent: folder.getId(), getId: () => fid, getName: () => file.name, getUrl: () => 'https://docs.google.com/spreadsheets/d/' + fid,
          setTrashed(t) { file.trashed = !!t; return file; } };
        files[fid] = file;
        return file;
      } };
      return { createFolder: mkFolder, getFolderById: (id) => { if (!folders[id]) throw new Error('no folder'); return folders[id]; },
        getFileById: (id) => { if (id === 'SS-ID-1') return ssFile; if (!files[id]) throw new Error('no file'); return files[id]; }, __files: files };
    })(),
    console
  };
  vm.createContext(ctx);
  const code = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8');
  vm.runInContext(code, ctx, { filename: 'Code.gs' });
  return { ctx, get ss() { return ss; } };
}

/** Remplace les exemples de setup() par des données simulées plus complètes. */
function seed(gas) {
  gas.ctx.setup();
  const el = gas.ss.getSheetByName('Élèves');
  el.data = [el.data[0]];
  const prenoms = ['Yassine', 'Salma', 'Omar', 'Khadija', 'Ayoub', 'Imane', 'Hamza', 'Fatima Zahra',
    'Mehdi', 'Hiba', 'Anas', 'Meryem', 'Zakaria', 'Nour', 'Ilyas', 'Aya', 'Soufiane', 'Rania'];
  const noms = ['Alaoui', 'Bennani', 'Chraibi', 'El Idrissi', 'Fassi', 'Ghazali', 'Haddad', 'Jabri', 'Kettani'];
  ['2BACL-1', '2BACL-2', '2BACL-3'].forEach((c, ci) => {
    for (let n = 1; n <= 18; n++) {
      el.data.push([c, n, noms[(n + ci) % noms.length] + ' ' + prenoms[(n * 7 + ci) % prenoms.length],
        'T' + String(130000000 + ci * 1000 + n)]);
    }
  });
  const pr = gas.ss.getSheetByName('Professeurs');
  pr.data = [pr.data[0],
    ['prof1234', 'M. Test', 'Français', '2BACL-1, 2BACL-2', 'prof', ''],
    ['prof5678', 'Mme Essai', 'Arabe', '2BACL-3', 'prof', 'Oui'],
    ['admin999', 'Direction', '', '*', 'admin', 'Oui']];
}

function call(gas, body) {
  const out = gas.ctx.doPost({ postData: { contents: JSON.stringify(body) } });
  return JSON.parse(out.getContent());
}

module.exports = { createGas, seed, call };
