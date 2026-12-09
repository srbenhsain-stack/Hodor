/*
 * Serveur de test local : sert la PWA et simule l'API Apps Script avec Code.gs.
 *   node tests/server.js [port]   puis ouvrir http://localhost:8080
 * Codes de test : prof1234 (2BACL-1, 2BACL-2), prof5678 (2BACL-3), admin999 (admin)
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createGas, seed, call } = require('./mock-gas');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

function start(port) {
  const gas = createGas();
  seed(gas);
  const state = { gas, requests: [], down: false };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api') {
      if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
      let body = '';
      req.on('data', c => { body += c; });
      req.on('end', () => {
        state.requests.push({ contentType: req.headers['content-type'] || '', body: JSON.parse(body) });
        if (state.down) { res.writeHead(503); return res.end('down'); }
        const out = call(gas, JSON.parse(body));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(out));
      });
      return;
    }
    if (url.pathname === '/config.js') {
      res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-cache' });
      return res.end("self.HODOR_CONFIG = { API_URL: '/api', YEAR: '2026-2027' };\n");
    }
    let file = path.normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
    if (!file) file = 'index.html';
    const full = path.join(ROOT, file);
    if (!full.startsWith(ROOT) || full.includes(path.join(ROOT, 'tests')) || full.includes(path.join(ROOT, '.git'))) {
      res.writeHead(404); return res.end();
    }
    fs.readFile(full, (err, data) => {
      if (err) { res.writeHead(404); return res.end('404'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(data);
    });
  });
  return new Promise(resolve => server.listen(port, () => resolve({ server, state })));
}

if (require.main === module) {
  const port = Number(process.argv[2]) || 8080;
  start(port).then(() => console.log('Hodor (test) : http://localhost:' + port));
}

module.exports = { start };
