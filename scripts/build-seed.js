// Gera supabase/seed.sql a partir de lib/seed-data.js (ids determinísticos, idempotente).
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { normalizeName } from '../lib/names.js';
import { DEFAULT_SETTINGS } from '../lib/draw.js';

export function uid(s) {
  const h = createHash('sha1').update('fnv:' + s).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
const q = (v) => (v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
const j = (v) => `${q(JSON.stringify(v))}::jsonb`;

export function buildSeedSql({ SHELVES, GOALKEEPERS, GROUP_RULES, REFERENCE_DATE, REFERENCE_LINEUP }) {
  const out = ['-- Gerado por scripts/build-seed.js. Pode ser executado mais de uma vez.', 'begin;'];
  const ids = new Map();
  const seen = new Set();
  SHELVES.forEach((s, i) => {
    out.push(`insert into shelves (id, name, position, weight) values (${q(uid('shelf:' + s.name))}, ${q(s.name)}, ${i + 1}, ${s.weight}) on conflict (id) do nothing;`);
    s.players.forEach(([name, tier], k) => {
      const key = normalizeName(name);
      if (seen.has(key)) return;
      seen.add(key);
      const id = uid('player:' + key);
      ids.set(name, id);
      out.push(
        `insert into players (id, full_name, name_key, shelf_id, tier, sort_order, classification_status, created_by) values (${q(id)}, ${q(name)}, ${q(key)}, ${q(uid('shelf:' + s.name))}, ${q(tier)}, ${k}, ${q(tier ? 'validada' : 'provisoria')}, 'seed') on conflict do nothing;`
      );
    });
  });
  for (const g of GOALKEEPERS) {
    const key = normalizeName(g.name);
    const id = uid('player:' + key);
    ids.set(g.name, id);
    out.push(`insert into players (id, full_name, name_key, aliases, is_goalkeeper, positions, classification_status, created_by) values (${q(id)}, ${q(g.name)}, ${q(key)}, ${j(g.aliases)}, true, ${j(['GOL'])}, 'validada', 'seed') on conflict do nothing;`);
  }
  for (const g of GROUP_RULES) {
    out.push(`insert into player_groups (id, name, player_ids, max_per_team, weight) values (${q(uid('group:' + g.name))}, ${q(g.name)}, ${j(g.players.map((n) => ids.get(n)))}, ${g.max_per_team}, ${g.weight}) on conflict (id) do nothing;`);
  }
  out.push(`insert into settings (key, value) values ('config', ${j(DEFAULT_SETTINGS)}) on conflict (key) do nothing;`);
  // escalação de referência
  const rid = uid('round:' + REFERENCE_DATE);
  const did = uid('draw:' + REFERENCE_DATE);
  const teams = REFERENCE_LINEUP.map((t) => t.map((n) => ids.get(n)));
  out.push(`insert into rounds (id, game_date, status, team_count) values (${q(rid)}, ${q(REFERENCE_DATE)}, 'encerrada', 3) on conflict do nothing;`);
  for (const id of teams.flat()) out.push(`insert into attendance (round_id, player_id, confirmed, updated_by) values (${q(rid)}, ${q(id)}, true, 'seed') on conflict do nothing;`);
  out.push(`insert into draws (id, round_id, kind, teams, is_approved, params) values (${q(did)}, ${q(rid)}, 'referencia', ${j(teams)}, true, ${j({ origem: 'Escalação de referência importada' })}) on conflict (id) do nothing;`);
  const colors = DEFAULT_SETTINGS.team_colors;
  const payload = {
    game_name: DEFAULT_SETTINGS.game_name,
    date: REFERENCE_DATE,
    teams: REFERENCE_LINEUP.map((t, i) => ({ color: colors[i], players: t, count: t.length })),
  };
  out.push(`insert into publications (id, round_id, draw_id, payload) values (${q(uid('pub:' + REFERENCE_DATE))}, ${q(rid)}, ${q(did)}, ${j(payload)}) on conflict (id) do nothing;`);
  out.push(`insert into feedback (id, draw_id, rating, notes) values (${q(uid('fb:' + REFERENCE_DATE))}, ${q(did)}, 'equilibrado', 'Formação de referência (feedback positivo). Não é regra fixa.') on conflict (id) do nothing;`);
  out.push('commit;');
  return out.join('\n') + '\n';
}

// Uso: node scripts/build-seed.js [arquivo-de-dados.js] [saida.sql]
// Padrão: dados de exemplo (nomes fictícios) -> supabase/seed.sql
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dataFile = resolve(process.argv[2] || new URL('../lib/seed-data.example.js', import.meta.url).pathname);
  const out = resolve(process.argv[3] || new URL('../supabase/seed.sql', import.meta.url).pathname);
  const data = await import(pathToFileURL(dataFile).href);
  writeFileSync(out, buildSeedSql(data));
  console.log(`${out} gerado a partir de ${dataFile}`);
}
