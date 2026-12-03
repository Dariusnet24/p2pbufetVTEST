#!/usr/bin/env node
// backend/scripts/check-syntax.js
// Verifica la sintaxis de todos los archivos JS del backend (sin node_modules).

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const skipDirs = new Set(['node_modules', 'storage', 'logs', '.git', 'test']);

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name)) continue;
      walk(path.join(dir, entry.name), files);
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      files.push(path.join(dir, entry.name));
    }
  }
  return files;
}

const files = walk(root);
let failed = 0;

for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], {
    encoding: 'utf8'
  });
  if (result.status !== 0) {
    failed += 1;
    // eslint-disable-next-line no-console
    console.error(`❌ ${path.relative(root, file)}\n${result.stderr}`);
  }
}

if (failed) {
  // eslint-disable-next-line no-console
  console.error(`\n${failed} archivo(s) con errores de sintaxis de ${files.length}.`);
  process.exit(1);
}

// eslint-disable-next-line no-console
console.log(`✅ Sintaxis OK en ${files.length} archivos.`);
