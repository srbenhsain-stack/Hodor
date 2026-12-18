/* Hodor · حضور — petit générateur de fichiers Excel (.xlsx), sans bibliothèque.
 * HodorXLSX.build(sheets) → Uint8Array
 * sheets = [{ name, rows: [[cell, …], …], widths: [n, …], merges: ['A1:F1'], freeze: { row, col } }]
 * cell = valeur (texte / nombre) ou { v: valeur, s: style }
 * Styles : 0 normal · 1 titre · 2 en-tête · 3 cellule · 4 Absent · 5 Retard · 6 centré · 7 matière · 8 sous-titre · 9 non fait
 */
(function (root) {
  'use strict';

  var CRC = (function () {
    var t = [];
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function utf8(s) { return new TextEncoder().encode(s); }

  /* Archive ZIP sans compression (« stored ») */
  function zip(files) {
    var parts = [], central = [], offset = 0;
    function u16(v) { return [v & 255, (v >>> 8) & 255]; }
    function u32(v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; }
    files.forEach(function (f) {
      var name = utf8(f.name), data = utf8(f.data), crc = crc32(data);
      var common = [].concat(u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0));
      var local = new Uint8Array([].concat(u32(0x04034b50), common));
      parts.push(local, name, data);
      central.push(new Uint8Array([].concat(u32(0x02014b50), u16(20), common, u16(0), u16(0), u16(0), u32(0), u32(offset))), name);
      offset += local.length + name.length + data.length;
    });
    var csize = central.reduce(function (s, p) { return s + p.length; }, 0);
    var end = new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(csize), u32(offset), u16(0)));
    var all = parts.concat(central, [end]);
    var out = new Uint8Array(all.reduce(function (s, p) { return s + p.length; }, 0)), pos = 0;
    all.forEach(function (p) { out.set(p, pos); pos += p.length; });
    return out;
  }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; })
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  }

  function colName(i) {
    var s = '';
    for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s;
    return s;
  }

  function sheetXml(sh) {
    var x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>';
    if (sh.freeze) {
      var tl = colName(sh.freeze.col || 0) + ((sh.freeze.row || 0) + 1);
      x += '<sheetViews><sheetView workbookViewId="0"' + (sh.rtl ? ' rightToLeft="1"' : '') + '><pane' +
        (sh.freeze.col ? ' xSplit="' + sh.freeze.col + '"' : '') + (sh.freeze.row ? ' ySplit="' + sh.freeze.row + '"' : '') +
        ' topLeftCell="' + tl + '" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>';
    }
    if (sh.widths && sh.widths.length) {
      x += '<cols>' + sh.widths.map(function (w, i) {
        return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>';
      }).join('') + '</cols>';
    }
    x += '<sheetData>';
    sh.rows.forEach(function (row, r) {
      x += '<row r="' + (r + 1) + '">';
      (row || []).forEach(function (cell, c) {
        if (cell == null) return;
        var v = cell, s = 0;
        if (typeof cell === 'object') { v = cell.v; s = cell.s || 0; }
        var ref = colName(c) + (r + 1);
        if (v == null || v === '') x += s ? '<c r="' + ref + '" s="' + s + '"/>' : '';
        else if (typeof v === 'number') x += '<c r="' + ref + '" s="' + s + '"><v>' + v + '</v></c>';
        else x += '<c r="' + ref + '" s="' + s + '" t="inlineStr"><is><t xml:space="preserve">' + esc(v) + '</t></is></c>';
      });
      x += '</row>';
    });
    x += '</sheetData>';
    if (sh.merges && sh.merges.length) {
      x += '<mergeCells count="' + sh.merges.length + '">' +
        sh.merges.map(function (m) { return '<mergeCell ref="' + m + '"/>'; }).join('') + '</mergeCells>';
    }
    x += '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>' +
      '<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>';
    return x;
  }

  var STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="8">' +
    '<font><sz val="11"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="14"/><color rgb="FF1F4E79"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFC62828"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFB45309"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FF1F4E79"/><name val="Calibri"/></font>' +
    '<font><i/><sz val="10"/><color rgb="FF6B7280"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FF2E7D32"/><name val="Calibri"/></font>' +
    '</fonts>' +
    '<fills count="7">' +
    '<fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF1F4E79"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFDECEA"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFFF3E0"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFE8F0F8"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFE8F5E9"/></patternFill></fill>' +
    '</fills>' +
    '<borders count="2"><border/><border>' +
    '<left style="thin"><color rgb="FFB0BCCB"/></left><right style="thin"><color rgb="FFB0BCCB"/></right>' +
    '<top style="thin"><color rgb="FFB0BCCB"/></top><bottom style="thin"><color rgb="FFB0BCCB"/></bottom>' +
    '</border></borders>' +
    '<cellStyleXfs count="1"><xf/></cellStyleXfs>' +
    '<cellXfs count="11">' +
    '<xf/>' +                                                                                   // 0 normal
    '<xf fontId="1" applyFont="1"/>' +                                                           // 1 titre
    '<xf fontId="2" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' + // 2 en-tête
    '<xf borderId="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>' + // 3 cellule
    '<xf fontId="3" fillId="3" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' + // 4 A
    '<xf fontId="4" fillId="4" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' + // 5 R
    '<xf borderId="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' + // 6 centré
    '<xf fontId="5" fillId="5" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' + // 7 matière
    '<xf fontId="6" applyFont="1"/>' +                                                           // 8 sous-titre
    '<xf fontId="6" fillId="5" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' + // 9 prof / non fait
    '<xf fontId="7" fillId="6" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' + // 10 justifiée
    '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

  function sheetName(name, used) {
    var base = String(name || 'Feuille').replace(/[\[\]:*?\/\\]/g, '-').slice(0, 31) || 'Feuille';
    var n = base, i = 2;
    while (used[n.toLowerCase()]) { var suf = ' (' + i++ + ')'; n = base.slice(0, 31 - suf.length) + suf; }
    used[n.toLowerCase()] = true;
    return n;
  }

  function build(sheets) {
    var used = {};
    var names = sheets.map(function (s) { return sheetName(s.name, used); });
    var files = [
      { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        sheets.map(function (s, i) {
          return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
        }).join('') + '</Types>' },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>' },
      { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheets>' + names.map(function (n, i) {
          return '<sheet name="' + esc(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>';
        }).join('') + '</sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets.map(function (s, i) {
          return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>';
        }).join('') +
        '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '</Relationships>' },
      { name: 'xl/styles.xml', data: STYLES }
    ];
    sheets.forEach(function (s, i) { files.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: sheetXml(s) }); });
    return zip(files);
  }

  /* ---------- Lecture d'un fichier .xlsx (import) ---------- */

  function inflate(bytes) {
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('Navigateur trop ancien pour lire ce fichier : copiez-collez les cellules.'));
    var ds = new DecompressionStream('deflate-raw');
    var out = new Blob([bytes]).stream().pipeThrough(ds);
    return new Response(out).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }

  /** Fichiers d'une archive ZIP : { nom: Promise<Uint8Array> } (lecture du répertoire central). */
  function unzip(buf) {
    var u8 = new Uint8Array(buf), dv = new DataView(buf), files = {};
    var eocd = -1;
    for (var i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Fichier non reconnu : enregistrez-le au format .xlsx (Excel) ou copiez-collez les cellules.');
    var n = dv.getUint16(eocd + 10, true), p = dv.getUint32(eocd + 16, true);
    var dec = new TextDecoder();
    for (var k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      var method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      var nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      var off = dv.getUint32(p + 42, true);
      var name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
      var start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
      var data = u8.subarray(start, start + csize);
      files[name] = method === 0 ? Promise.resolve(data) : inflate(data);
      p += 46 + nlen + xlen + clen;
    }
    return files;
  }

  function colIndex(ref) {
    var m = /^([A-Z]+)/.exec(ref || ''), c = 0;
    if (!m) return -1;
    for (var i = 0; i < m[1].length; i++) c = c * 26 + m[1].charCodeAt(i) - 64;
    return c - 1;
  }

  function serialDate(v) {
    var d = new Date(Math.round((v - 25569) * 86400000));
    return d.toISOString().slice(0, 10);
  }

  /** read(ArrayBuffer) → Promise<[{ name, rows: [[texte, …], …] }]> */
  function read(buf) {
    var files;
    try { files = unzip(buf); } catch (e) { return Promise.reject(e); }
    var dec = new TextDecoder();
    function xml(name) {
      return files[name] ? files[name].then(function (b) {
        return new DOMParser().parseFromString(dec.decode(b), 'application/xml');
      }) : Promise.resolve(null);
    }
    function tags(doc, t) { return doc ? Array.prototype.slice.call(doc.getElementsByTagNameNS('*', t)) : []; }
    function text(el) { return tags(el, 't').map(function (t) { return t.textContent; }).join(''); }
    return Promise.all([xml('xl/workbook.xml'), xml('xl/_rels/workbook.xml.rels'), xml('xl/sharedStrings.xml'), xml('xl/styles.xml')])
      .then(function (r) {
        if (!r[0]) throw new Error('Ce fichier n\'est pas un classeur Excel (.xlsx).');
        var rels = {};
        tags(r[1], 'Relationship').forEach(function (x) { rels[x.getAttribute('Id')] = x.getAttribute('Target'); });
        var shared = tags(r[2], 'si').map(text);
        var dateFmt = tags(r[3], 'cellXfs').length ? tags(tags(r[3], 'cellXfs')[0], 'xf').map(function (x) {
          var id = Number(x.getAttribute('numFmtId'));
          return (id >= 14 && id <= 22) || (id >= 45 && id <= 47);
        }) : [];
        var sheets = tags(r[0], 'sheet').map(function (s) {
          var rid = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
          var t = rels[rid] || '';
          t = t.charAt(0) === '/' ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '');
          return { name: s.getAttribute('name'), path: t };
        });
        return Promise.all(sheets.map(function (s) {
          return xml(s.path).then(function (doc) {
            var rows = [];
            tags(doc, 'row').forEach(function (row) {
              var ri = Number(row.getAttribute('r')) - 1;
              if (!(ri >= 0)) ri = rows.length;
              var out = [];
              Array.prototype.slice.call(row.childNodes).forEach(function (c) {
                if (c.localName !== 'c') return;
                var ci = colIndex(c.getAttribute('r'));
                if (ci < 0) ci = out.length;
                var t = c.getAttribute('t'), v = tags(c, 'v')[0], val = '';
                if (t === 's') val = shared[Number(v && v.textContent)] || '';
                else if (t === 'inlineStr') val = text(c);
                else if (v) {
                  val = v.textContent;
                  if (t !== 'str' && t !== 'b' && t !== 'e' && dateFmt[Number(c.getAttribute('s'))] && !isNaN(Number(val))) val = serialDate(Number(val));
                }
                out[ci] = String(val).trim();
              });
              for (var i = 0; i < out.length; i++) if (out[i] == null) out[i] = '';
              rows[ri] = out;
            });
            for (var j = 0; j < rows.length; j++) if (!rows[j]) rows[j] = [];
            return { name: s.name, rows: rows };
          });
        }));
      });
  }

  root.HodorXLSX = { build: build, colName: colName, read: read };
})(typeof self !== 'undefined' ? self : this);
