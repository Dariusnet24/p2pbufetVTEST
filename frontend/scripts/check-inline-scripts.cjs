#!/usr/bin/env node
// frontend/scripts/check-inline-scripts.js
// Comprueba la sintaxis de los <script> inline de las páginas estáticas.

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const files = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (['node_modules', 'dist'].includes(entry.name)) continue;
      walk(path.join(dir, entry.name));
    } else if (entry.isFile() && entry.name.endsWith('.html')) {
      files.push(path.join(dir, entry.name));
    }
  }
}

walk(root);

let failed = 0;
let scripts = 0;

for (const file of files) {
  const html = fs.readFileSync(file, 'utf8');
  const regex = /<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  let index = 0;

  while ((match = regex.exec(html))) {
    index += 1;
    scripts += 1;
    const code = match[1];
    try {
      // Compila sin ejecutar (detecta errores de sintaxis).
      // eslint-disable-next-line no-new-func
      new Function(code);
    } catch (err) {
      failed += 1;
      console.error(`❌ ${path.relative(root, file)} (script #${index}): ${err.message}`);
    }
  }
}

console.log(
  failed
    ? `\n${failed} script(s) con errores de ${scripts}.`
    : `✅ Sintaxis OK en ${scripts} scripts inline de ${files.length} páginas.`
);

process.exit(failed ? 1 : 0);
