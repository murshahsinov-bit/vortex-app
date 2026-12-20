#!/usr/bin/env node
/**
 * Fails the build/deploy if source files contain broken encoding markers.
 * Checks: UTF-8 BOM, invalid UTF-8, U+FFFD, "??"+ inside strings/JSON, and '?' between letters.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '..');
const SCAN_DIRS = ['worker/src', 'miniapp/src'].map((p) => path.join(ROOT, p));
const exts = new Set(['.ts', '.tsx', '.js', '.jsx', '.json', '.sql', '.html', '.mjs', '.cjs']);

const errors = [];

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', 'dist', '.wrangler', '.git'].includes(entry.name)) continue;
      out.push(...walk(full));
    } else if (exts.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

function decodeUtf8Strict(buf) {
  // Node's TextDecoder with fatal throws on invalid UTF-8 sequences.
  const dec = new TextDecoder('utf-8', { fatal: true });
  return dec.decode(buf);
}

function isCodeFile(file) {
  return /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(file);
}

function isJsonFile(file) {
  return file.endsWith('.json');
}

function maskStrings(line) {
  // Rough mask: replace string literal contents with spaces so we can detect '??' inside strings only.
  // Handles single, double, and template quotes (no full JS parser, but good enough for guard).
  let out = '';
  let i = 0;
  let quote = null;
  let escaped = false;
  while (i < line.length) {
    const ch = line[i];
    if (quote) {
      if (escaped) {
        out += ' ';
        escaped = false;
      } else if (ch === '\\') {
        out += ' ';
        escaped = true;
      } else if (ch === quote) {
        out += ch;
        quote = null;
      } else {
        out += ' '; // inside string
      }
    } else {
      if (ch === "'" || ch === '"' || ch === '`') {
        quote = ch;
        out += ch;
      } else {
        out += ch;
      }
    }
    i++;
  }
  return out;
}

function checkFile(file) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch (e) {
    errors.push(`${rel}: cannot read file (${e.message})`);
    return;
  }

  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    errors.push(`${rel}: contains UTF-8 BOM`);
  }

  let text;
  try {
    text = decodeUtf8Strict(buf);
  } catch (e) {
    errors.push(`${rel}: invalid UTF-8 sequence (${e.message})`);
    return;
  }

  if (text.includes('\uFFFD')) {
    errors.push(`${rel}: contains Unicode replacement character U+FFFD`);
  }

  const lines = text.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const lineNo = idx + 1;

    // Question mark between letters (Latin or Cyrillic), e.g. Espa?ol / Русс?ий.
    // Ignore URL query params like "price?ids=" or "/user?q=".
    const qBetween = /[A-Za-z\u00C0-\u024F\u0400-\u04FF]\?([A-Za-z\u00C0-\u024F\u0400-\u04FF]+)/g;
    let qm;
    while ((qm = qBetween.exec(line)) !== null) {
      const after = qm[1];
      const rest = line.slice(qm.index + 1 + 1 + after.length);
      if (rest.startsWith('=')) continue; // URL query parameter, not broken text
      errors.push(`${rel}:${lineNo}: question mark between letters -> ${line.trim().slice(0, 200)}`);
      break;
    }

    // Two or more question marks in a row inside string literals / JSON values
    const hasQQ = /\?\?+/.test(line);
    if (!hasQQ) continue;

    if (isJsonFile(file)) {
      errors.push(`${rel}:${lineNo}: "??" sequence inside JSON value/text -> ${line.trim().slice(0, 200)}`);
      continue;
    }

    if (isCodeFile(file)) {
      // Flag only if ?? appears inside a string literal (masked line keeps ?? outside strings).
      const masked = maskStrings(line);
      // Any ?? that disappeared in masked? Compare positions: find ?? in original and see if masked has spaces there.
      let m;
      const re = /\?\?+/g;
      while ((m = re.exec(line)) !== null) {
        const inString = masked.slice(m.index, m.index + m[0].length).trim() === '';
        if (inString) {
          errors.push(`${rel}:${lineNo}: "??" sequence inside string literal -> ${line.trim().slice(0, 200)}`);
          break;
        }
      }
    } else {
      // sql/html/etc: any ?? is suspicious
      errors.push(`${rel}:${lineNo}: suspicious "??" sequence -> ${line.trim().slice(0, 200)}`);
    }
  }
}

for (const dir of SCAN_DIRS) {
  for (const file of walk(dir)) checkFile(file);
}

if (errors.length > 0) {
  console.error('Encoding check failed. Fix these issues (UTF-8 without BOM, no broken text):');
  for (const e of errors) console.error(' - ' + e);
  process.exit(1);
}

console.log(`Encoding check passed (${SCAN_DIRS.map((d) => path.relative(ROOT, d)).join(', ')}).`);
