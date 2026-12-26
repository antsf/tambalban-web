#!/usr/bin/env node
/**
 * Fills city, district and province that are empty, from each workshop's pin. It reads the database and
 * writes SQL to a file; it never writes to the database. Nominatim's policy for a one-time batch
 * (operations.osmfoundation.org/policies/nominatim): one thread, at most 1 request a second, an own
 * User-Agent, and no point asked twice.
 *
 * Usage, from worker/ with Node 22.18 or newer (it imports lib/area.ts, the server's own parser):
 *   node scripts/backfill-area.mjs out.sql                        # reads production
 *   node scripts/backfill-area.mjs out.sql --local                # reads the local database
 *   npx wrangler d1 execute tambalban-db --remote --file=out.sql  # applies it, after reading it
 *
 * It runs outside the app's queue (ADR 0004), so run it while the site is quiet, with
 * NOMINATIM_USER_AGENT set to what production sends.
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { areaFrom } from '../src/lib/area.ts';

const SELECT = "SELECT id, lat, lon, city, district, province FROM tambal_ban WHERE IFNULL(city,'')='' OR IFNULL(province,'')=''";
const GAP_MS = 1100;
const quote = value => "'" + String(value).replaceAll("'", "''") + "'";

/** Only empty columns are filled, and only if still empty when applied: an admin's edit wins. */
export function updateFor(row, area) {
  const set = ['city', 'district', 'province'].filter(column => !row[column] && area?.[column])
    .map(column => `${column} = COALESCE(NULLIF(${column}, ''), ${quote(area[column])})`);
  return set.length ? `UPDATE tambal_ban SET ${set.join(', ')} WHERE id = ${quote(row.id)};` : null;
}

export async function collect(rows, { agent, ask = fetch, pause = () => new Promise(done => setTimeout(done, GAP_MS)), log = () => {} }) {
  const areas = new Map();
  const statements = [];
  let failed = 0;
  let refused = false;
  for (const [index, row] of rows.entries()) {
    // About 100 m, as the server rounds it: neighbours share one question.
    const [lat, lon] = [row.lat.toFixed(3), row.lon.toFixed(3)];
    const key = lat + ',' + lon;
    if (!areas.has(key)) {
      if (refused) continue;
      await pause();
      const url = 'https://nominatim.openstreetmap.org/reverse?' + new URLSearchParams({ format: 'jsonv2', zoom: '18', addressdetails: '1', 'accept-language': 'id', lat, lon });
      try {
        const response = await ask(url, { headers: { 'User-Agent': agent, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
        if (response.status === 403 || response.status === 429) { refused = true; continue; } // stop, try another day
        if (!response.ok) throw new Error('HTTP ' + response.status);
        areas.set(key, areaFrom((await response.json()).address));
      } catch (error) {
        failed++; log(`row ${row.id}: ${error.message}`); continue;
      }
    }
    const statement = updateFor(row, areas.get(key));
    if (statement) statements.push(statement);
    if ((index + 1) % 50 === 0) log(`${index + 1}/${rows.length}`);
  }
  return { statements, asked: areas.size, failed, refused };
}

function readRows(flags) {
  const wrangler = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
  const output = execFileSync(process.execPath, [wrangler, 'd1', 'execute', 'tambalban-db', ...flags, '--json', '--command', SELECT],
    { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(output.slice(output.indexOf('[')))[0].results;
}

async function main() {
  const [out, ...rest] = process.argv.slice(2);
  if (!out || out.startsWith('--')) throw new Error('Usage: node scripts/backfill-area.mjs out.sql [--local ...]');
  const rows = readRows(rest.includes('--local') ? rest : ['--remote', ...rest]);
  console.log(`${rows.length} rows without a city or province`);
  const result = await collect(rows, { agent: process.env.NOMINATIM_USER_AGENT || 'tambalban-web-backfill/1.0', log: console.log });
  writeFileSync(out, result.statements.join('\n') + '\n');
  console.log(`${result.statements.length} updates written to ${out}; ${result.asked} points asked, ${result.failed} failed${result.refused ? '; Nominatim refused, stopped early' : ''}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
