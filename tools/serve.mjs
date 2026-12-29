#!/usr/bin/env node
// Tiny static server for the production build (dist/).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const args = process.argv.slice(2);
const auto = args.includes('--auto');
const portArg = args.find(a => /^\d+$/.test(a));
const wanted = portArg ? Number(portArg) : auto ? 8092 : 4173;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.wasm': 'application/wasm',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('No production build found. Run "npm run build" first.');
  process.exit(1);
}

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    let file = path.normalize(path.join(DIST, rel));
    if (!file.startsWith(DIST)) { res.writeHead(403); res.end('Forbidden'); return; }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      if (!path.extname(file)) file = path.join(DIST, 'index.html');
      else { res.writeHead(404); res.end('Not found'); return; }
    }
    const data = fs.readFileSync(file);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'Cross-Origin-Opener-Policy': 'same-origin',
    });
    res.end(data);
  } catch (e) {
    res.writeHead(500); res.end('Server error');
  }
});

function listen(port, triesLeft) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && auto && triesLeft > 0) listen(port + 1, triesLeft - 1);
    else { console.error(`Could not listen on port ${port}: ${err.message}`); process.exit(1); }
  });
  server.listen(port, '0.0.0.0', () => {
    console.log(`RALLYE static server → http://localhost:${port}/  (0.0.0.0:${port}, serving dist/)`);
  });
}
listen(wanted, 12);
