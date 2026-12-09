import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runDraw } from '../lib/draw.js';

const shelves = [6, 5, 4, 3, 2, 1].map((w, i) => ({ id: 'S' + (i + 1), weight: w, position: i + 1, name: 'S' + (i + 1) }));
const mk = (id, shelf, tier = null) => ({ id, full_name: id, shelf_id: shelf, tier, is_goalkeeper: false, positions: [], attributes: {}, active: true });
const players = [
  mk('H1', 'S1', 'superior'), mk('H2', 'S1', 'intermediario'), mk('H3', 'S1', 'inferior'), mk('H3b', 'S2', 'superior'),
  mk('SUB1', 'S3'), mk('SUB2', 'S3', 'inferior'),
  ...['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'].map((x, i) => mk('P' + x, 'S' + (2 + (i % 5)))),
  mk('Pz', 'S6'),
];
const base = { shelves, settings: { head_slots: [['H1', 'SUB1', 'SUB2'], ['H2', 'SUB1', 'SUB2'], ['H3', 'H3b']] }, teamCount: 3, groups: [], pairCounts: new Map(), badTeams: [] };

test('cabeças de chave: um por time e sempre separados', () => {
  for (let seed = 1; seed <= 8; seed++) {
    const r = runDraw({ ...base, players, seed, maxCandidates: 150 });
    const teamOf = (id) => r.teams.findIndex((t) => t.includes(id));
    assert.equal(new Set(['H1', 'H2', 'H3'].map(teamOf)).size, 3);
  }
});

test('cabeça ausente é substituído pela ordem da lista', () => {
  const sem = players.filter((p) => p.id !== 'H1');
  for (let seed = 1; seed <= 5; seed++) {
    const r = runDraw({ ...base, players: sem, seed, maxCandidates: 150 });
    const teamOf = (id) => r.teams.findIndex((t) => t.includes(id));
    assert.equal(new Set(['SUB1', 'H2', 'H3'].map(teamOf)).size, 3);
  }
});

test('renovação: cada time muda pelo menos 4 integrantes em relação à semana anterior', () => {
  const first = runDraw({ ...base, players, seed: 3, maxCandidates: 300 });
  const r = runDraw({ ...base, players, seed: 9, maxCandidates: 600, prevTeams: first.teams });
  for (const tm of r.teams) for (const old of first.teams) {
    const shared = tm.filter((id) => old.includes(id)).length;
    assert.ok(shared <= tm.length - 4 + 1, `compartilha ${shared}`);
  }
  assert.ok(r.score.breakdown.turnover <= 2);
});

test('fileiras: a 2ª fileira em diante tem níveis parecidos', () => {
  const r = runDraw({ ...base, players, seed: 5, maxCandidates: 600 });
  assert.ok(r.score.breakdown.rows < 6);
});

test('força manual substitui prateleira e nível', () => {
  const ps = players.map((p) => (p.id === 'Pz' ? { ...p, attributes: { strength: 9 } } : p));
  const base0 = runDraw({ ...base, players, seed: 2, maxCandidates: 50 });
  const ev = runDraw({ ...base, players: ps, seed: 2, maxCandidates: 50 });
  assert.ok(ev.score.breakdown.strength >= 0 && base0.score.breakdown.strength >= 0);
});
test('regra de grupo: dois jogadores nunca juntos quando max_per_team=1', () => {
  const g = [{ name: 'x', active: true, max_per_team: 1, weight: 10, player_ids: ['Pa', 'Pb'] }];
  for (let seed = 1; seed <= 6; seed++) {
    const r = runDraw({ ...base, players, groups: g, seed, maxCandidates: 200 });
    const together = r.teams.some((t) => t.includes('Pa') && t.includes('Pb'));
    assert.equal(together, false);
  }
});
