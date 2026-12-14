#!/usr/bin/env node
/**
 * Sets MYDOC_LOGINS: app logins bound to real MyDoc cards, for the public (live-only) gateway.
 * Asks for each password without echoing it, stores only a PBKDF2 hash, writes the key into gateway/.env and,
 * with --cloud, into the Supabase function secrets through a one-line env file that is deleted right after.
 * The passwords never leave this terminal and are never printed.
 *
 * A login that already has a hash keeps it: only new logins are asked for. --all asks for every password again.
 *
 *   node scripts/set-mydoc-logins.mjs                  local .env only
 *   node scripts/set-mydoc-logins.mjs --cloud          local .env and Supabase secrets
 *   node scripts/set-mydoc-logins.mjs --all --cloud    every password anew
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { hashPassword } from '../src/crypto.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENV = join(root, '.env');
const PROJECT = 'gxaucmtgdtmsrueyeqyx';

// Checked in MyDoc on 2026-12-14: the card and the staff record whose phone / username match these logins.
const LOGINS = [
  { phone: '77761889257', role: 'patient', clinicId: 'mydoc-test', id: 104031, label: 'пациент, карточка 104031 (филиал MD)' },
  { phone: '79991234561', role: 'doctor', clinicId: 'mydoc-test', id: 435, label: 'врач Аладинский Вячеслав (id 435)' },
  { phone: '79991234567', role: 'manager', clinicId: 'mydoc-test', id: 366, label: 'руководитель, «Администратор» в MyDoc (id 366)' },
];

/**
 * Reads a line with the terminal in raw mode and echoes nothing: readline redraws the whole line on some keys,
 * which once showed part of a password on screen.
 */
function askHidden(question) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    process.stdout.write(question);
    let typed = '';
    const done = (value) => {
      stdin.off('data', onData);
      if (stdin.isTTY) stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write('\n');
      resolve(value);
    };
    const onData = (chunk) => {
      for (const ch of String(chunk)) {
        if (ch === '\r' || ch === '\n') return done(typed);
        if (ch === '\u0003') {
          process.stdout.write('\n');
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') typed = typed.slice(0, -1);
        else if (ch >= ' ') typed += ch;
      }
    };
    if (stdin.isTTY) stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.on('data', onData);
    stdin.resume();
  });
}

const previous = (() => {
  const raw = readFileSync(ENV, 'utf8').split('\n').find((x) => x.startsWith('MYDOC_LOGINS='));
  try { return raw ? JSON.parse(raw.slice('MYDOC_LOGINS='.length)) : []; } catch { return []; }
})();
const askAll = process.argv.includes('--all');

const entries = [];
for (const l of LOGINS) {
  const kept = !askAll && previous.find((p) => p.phone === l.phone && p.role === l.role && p.clinicId === l.clinicId && p.id === l.id);
  if (kept?.passwordHash) {
    console.log(`Пароль для +${l.phone} (${l.label}) уже задан, оставляю.`);
    entries.push({ phone: l.phone, role: l.role, clinicId: l.clinicId, id: l.id, passwordHash: kept.passwordHash });
    continue;
  }
  const pw = await askHidden(`Пароль для входа +${l.phone} (${l.label}): `);
  if (!pw || pw.length < 6) {
    console.error('Пароль не задан или короче 6 символов. Ничего не записано.');
    process.exit(1);
  }
  entries.push({ phone: l.phone, role: l.role, clinicId: l.clinicId, id: l.id, passwordHash: await hashPassword(pw) });
}
const line = `MYDOC_LOGINS=${JSON.stringify(entries)}`;

const lines = readFileSync(ENV, 'utf8').split('\n').filter((x) => !x.startsWith('MYDOC_LOGINS='));
while (lines.length && lines.at(-1) === '') lines.pop();
writeFileSync(ENV, [...lines, line, ''].join('\n'));
console.log('Записано в gateway/.env (только хеши).');

if (process.argv.includes('--cloud')) {
  const tmp = join(tmpdir(), `mydoc-logins-${process.pid}.env`);
  writeFileSync(tmp, line + '\n', { mode: 0o600 });
  try {
    execFileSync('npx', ['-y', 'supabase@2', 'secrets', 'set', '--env-file', tmp, '--project-ref', PROJECT], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
    console.log('Записано в секреты Supabase. Выложите шлюз заново (npm run deploy), чтобы он их прочитал.');
  } finally {
    rmSync(tmp, { force: true });
  }
}
