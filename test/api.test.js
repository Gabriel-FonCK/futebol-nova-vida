import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createPgliteDb, setDb } from '../lib/db.js';
import { handle } from '../lib/actions.js';

process.env.ADMIN_KEY = 'chave-admin-teste';
process.env.PARTICIPANT_KEY = 'chave-participante';
let admin, part, db;
const call = (action, params, token) => handle({ action, params, token, ip: 'teste' });
const ok = async (action, params, token) => {
  const r = await call(action, params, token);
  assert.equal(r.status, 200, `${action}: ${JSON.stringify(r.body)}`);
  return r.body;
};
const PRIVATE = ['shelf_id', 'tier', 'private_notes', 'classification_status', 'attributes', 'traits', 'sort_order'];

before(async () => {
  db = await createPgliteDb();
  setDb(db);
});

test('acesso: chave válida e inválida', async () => {
  assert.equal((await call('login', { key: 'errada' })).status, 401);
  assert.equal((await call('login', { key: '' })).status, 401);
  admin = (await ok('login', { key: 'chave-admin-teste' })).token;
  part = (await ok('login', { key: ' chave-participante ' })).token;
  assert.equal((await call('dashboard', {}, 'token-falso')).status, 401);
  assert.equal((await call('dashboard', {})).status, 401);
});

test('participante não acessa ações de admin', async () => {
  for (const a of ['adminData', 'draw', 'publish', 'savePlayer', 'listKeys', 'saveSettings', 'learning', 'comparePlayers', 'roundState'])
    assert.equal((await call(a, {}, part)).status, 403, a);
});

test('base inicial importada sem duplicações', async () => {
  const d = await ok('adminData', {}, admin);
  assert.equal(d.players.length, 34);
  assert.equal(new Set(d.players.map((p) => p.name_key)).size, 34);
  assert.equal(d.shelves.length, 7);
  assert.equal(d.players.filter((p) => p.is_goalkeeper).length, 2);
  const bena = d.players.find((p) => p.full_name === 'Renato Gomes');
  assert.deepEqual(bena.aliases, ['Renato Gomide']);
  assert.equal(d.groups.length, 1);
  assert.equal(d.groups[0].player_ids.length, 4);
});

test('classificações privadas nunca chegam ao participante', async () => {
  const d = await ok('dashboard', {}, part);
  for (const p of d.players) for (const k of PRIVATE) assert.ok(!(k in p), `vazou ${k}`);
  const txt = JSON.stringify(d);
  assert.ok(!/superior|intermediario|inferior|Prateleira/.test(txt));
  const pub = await ok('publication', {}, part);
  assert.ok(!/superior|inferior|Prateleira|penalty/.test(JSON.stringify(pub)));
  assert.equal(pub.publication.date, '2026-12-02');
});

test('rodada atual é criada automaticamente na próxima quarta', async () => {
  const d = await ok('dashboard', {}, part);
  assert.equal(new Date(d.round.game_date + 'T12:00:00Z').getUTCDay(), 3);
  assert.ok(d.round.game_date > '2026-12-02' || d.round.game_date >= new Date().toISOString().slice(0, 10));
});

test('presença sincroniza entre sessões (dispositivos)', async () => {
  const part2 = (await ok('login', { key: 'chave-participante' })).token;
  const d = await ok('dashboard', {}, part);
  const p = d.players.find((x) => x.full_name === 'Mauro');
  await ok('setPresence', { player_id: p.id, confirmed: true }, part);
  let d2 = await ok('dashboard', {}, part2);
  assert.equal(d2.players.find((x) => x.id === p.id).confirmed, true);
  assert.equal(d2.confirmed_count, 1);
  await ok('setPresence', { player_id: p.id, confirmed: false }, part2);
  d2 = await ok('dashboard', {}, part);
  assert.equal(d2.confirmed_count, 0);
});

test('cadastro com bloqueio de duplicado e aviso de nome parecido', async () => {
  let r = await call('registerPlayer', { full_name: 'bruno  almêida' }, part);
  assert.equal(r.status, 409);
  assert.ok(r.body.duplicate.exact);
  r = await call('registerPlayer', { full_name: 'Renato Gomesroz' }, part);
  assert.equal(r.status, 409);
  assert.ok(r.body.duplicate.similar.length >= 1);
  r = await call('registerPlayer', { full_name: 'Renato Gomide' }, part);
  assert.equal(r.status, 409, 'apelido/alias conta como duplicado');
});

test('cadastro por comparação gera sugestão provisória, oculta ao participante', async () => {
  const a = await ok('adminData', {}, admin);
  const refSup = a.players.find((p) => p.full_name === 'Jonas Freitas'); // P3 superior
  const refMid = a.players.find((p) => p.full_name === 'Lucas Moreira'); // P3 intermediário
  const r = await ok('registerPlayer', { full_name: 'Pedro Novato', comparisons: [{ player_id: refSup.id, relation: 'abaixo' }, { player_id: refMid.id, relation: 'igual' }] }, part);
  assert.ok(!('suggestion' in r));
  const a2 = await ok('adminData', {}, admin);
  const pedro = a2.players.find((p) => p.full_name === 'Pedro Novato');
  assert.equal(pedro.approval_status, 'pendente');
  assert.equal(pedro.classification_status, 'provisoria');
  assert.equal(pedro.shelf_id, refSup.shelf_id);
  assert.equal(pedro.tier, 'intermediario');
  const s = a2.suggestions.find((x) => x.player_id === pedro.id);
  assert.equal(s.confidence, 'alta');
  // sem informação -> não classificado
  await ok('registerPlayer', { full_name: 'Zé Desconhecido', comparisons: [{ player_id: refMid.id, relation: 'desconhecido' }] }, part);
  const a3 = await ok('adminData', {}, admin);
  const ze = a3.players.find((p) => p.full_name === 'Zé Desconhecido');
  assert.equal(ze.classification_status, 'nao_classificado');
  assert.equal(ze.shelf_id, null);
  // validação pelo admin
  await ok('resolveSuggestion', { id: s.id, accept: true, validate: true }, admin);
  const a4 = await ok('adminData', {}, admin);
  const pedro2 = a4.players.find((p) => p.id === pedro.id);
  assert.equal(pedro2.classification_status, 'validada');
  assert.equal(pedro2.approval_status, 'aprovado');
});

async function confirmN(n, withGk = true) {
  const a = await ok('adminData', {}, admin);
  const d = await ok('dashboard', {}, admin);
  for (const p of a.players) await ok('setPresence', { player_id: p.id, confirmed: false }, admin);
  const field = a.players.filter((p) => !p.is_goalkeeper && p.active && p.approval_status === 'aprovado');
  const gks = a.players.filter((p) => p.is_goalkeeper);
  const chosen = [...(withGk ? gks : []), ...field].slice(0, n);
  for (const p of chosen) await ok('setPresence', { player_id: p.id, confirmed: true }, admin);
  return { round: d.round, chosen, a };
}

test('sorteios com 18, 19, 20, 21 e 23 jogadores', async () => {
  for (const [n, exp] of [[18, [6, 6, 6]], [19, [7, 6, 6]], [20, [7, 7, 6]], [21, [7, 7, 7]], [23, [8, 8, 7]]]) {
    const { round, chosen } = await confirmN(n);
    const r = await ok('draw', { round_id: round.id, team_count: 3 }, admin);
    const teams = r.result.teams;
    const flat = teams.flat();
    assert.equal(flat.length, n);
    assert.equal(new Set(flat).size, n, 'sem duplicados');
    assert.deepEqual(teams.map((t) => t.length).sort().reverse(), exp);
    for (const id of flat) assert.ok(chosen.some((p) => p.id === id), 'só presentes');
    // goleiros em times diferentes
    const gkTeams = teams.map((t, i) => (t.some((id) => chosen.find((p) => p.id === id).is_goalkeeper) ? i : -1)).filter((i) => i >= 0);
    assert.equal(gkTeams.length, 2, 'dois goleiros em times diferentes');
    assert.ok(r.alternatives.length >= 1);
    assert.ok(typeof r.result.label === 'string');
  }
});

test('quantidade de times alterável e jogadores fixados respeitados', async () => {
  const { round, chosen } = await confirmN(20);
  const r4 = await ok('draw', { round_id: round.id, team_count: 4 }, admin);
  assert.deepEqual(r4.result.teams.map((t) => t.length), [5, 5, 5, 5]);
  const pins = { [chosen[5].id]: 0, [chosen[6].id]: 0, [chosen[7].id]: 2 };
  for (let k = 0; k < 3; k++) {
    const r = await ok('draw', { round_id: round.id, team_count: 3, pins }, admin);
    assert.ok(r.result.teams[0].includes(chosen[5].id) && r.result.teams[0].includes(chosen[6].id));
    assert.ok(r.result.teams[2].includes(chosen[7].id));
  }
  const tooMany = Object.fromEntries(chosen.slice(0, 9).map((p) => [p.id, 1]));
  assert.equal((await call('draw', { round_id: round.id, team_count: 3, pins: tooMany }, admin)).status, 400);
});

test('regra de grupo: no máximo 2 do grupo inicial por time', async () => {
  const a = await ok('adminData', {}, admin);
  const g = a.groups[0];
  const d = await ok('dashboard', {}, admin);
  for (const p of a.players) await ok('setPresence', { player_id: p.id, confirmed: false }, admin);
  const others = a.players.filter((p) => !g.player_ids.includes(p.id) && !p.is_goalkeeper && p.approval_status === 'aprovado').slice(0, 17);
  for (const id of [...g.player_ids, ...others.map((p) => p.id)]) await ok('setPresence', { player_id: id, confirmed: true }, admin);
  for (let k = 0; k < 5; k++) {
    const r = await ok('draw', { round_id: d.round.id }, admin);
    for (const t of r.result.teams) assert.ok(t.filter((id) => g.player_ids.includes(id)).length <= 2);
  }
});

test('trocas manuais, validação e publicação pública', async () => {
  const { round } = await confirmN(19);
  const r = await ok('draw', { round_id: round.id }, admin);
  const teams = r.result.teams.map((t) => [...t]);
  [teams[0][0], teams[1][0]] = [teams[1][0], teams[0][0]];
  const ev = await ok('evaluate', { round_id: round.id, teams }, admin);
  assert.ok(ev.size_ok && ev.all_placed);
  // repetição bloqueada
  const dupTeams = teams.map((t) => [...t]);
  dupTeams[1][0] = dupTeams[0][0];
  assert.equal((await call('publish', { round_id: round.id, teams: dupTeams }, admin)).status, 400);
  // diferença > 1 bloqueada
  const uneven = teams.map((t) => [...t]);
  uneven[0].push(...uneven[2].splice(0, 2));
  assert.equal((await call('publish', { round_id: round.id, teams: uneven }, admin)).status, 400);
  const pub = await ok('publish', { round_id: round.id, draw_id: r.result.id, teams }, admin);
  assert.equal(pub.payload.teams[0].color, 'Amarelo');
  const seen = await ok('publication', { round_id: round.id }, part);
  assert.equal(seen.publication.teams.length, 3);
  assert.deepEqual(Object.keys(seen.publication.teams[0]).sort(), ['color', 'count', 'players']);
  const dash = await ok('dashboard', {}, part);
  assert.ok(dash.publication);
  assert.equal(dash.publication_outdated, false);
});

test('feedback e aprendizado supervisionado (sem alterar classificação)', async () => {
  const st = await ok('roundState', {}, admin);
  const d = st.draws.find((x) => x.is_approved);
  const before = (await ok('adminData', {}, admin)).players;
  await ok('saveFeedback', { draw_id: d.id, rating: 'desequilibrado', stronger_team: 0, weaker_team: 2, misclassified: [d.teams[0][0]], bad_combinations: [[d.teams[0][0], d.teams[0][1]]], shelf_suggestions: [{ player_id: d.teams[0][0], shelf_id: null, tier: null }] }, admin);
  const after = (await ok('adminData', {}, admin)).players;
  assert.deepEqual(before.map((p) => [p.id, p.shelf_id, p.tier]), after.map((p) => [p.id, p.shelf_id, p.tier]));
  const l = await ok('learning', {}, admin);
  assert.equal(l.misclassified[0].reports, 1);
  assert.equal(l.misclassified[0].ready, false);
  assert.ok(l.calibration.some((c) => c.game_date === '2026-12-02' && c.rating === 'equilibrado'));
  assert.equal(l.bad_pairs.length, 1);
});

test('histórico e frequência de duplas', async () => {
  const h = await ok('history', {}, admin);
  assert.ok(h.rounds.some((r) => r.game_date === '2026-12-02'));
  const a = await ok('adminData', {}, admin);
  const gf = a.players.find((p) => p.full_name === 'Bruno Almeida').id;
  const levi = a.players.find((p) => p.full_name === 'Igor Martins').id;
  const ps = await ok('pairStats', { a: gf, b: levi }, admin);
  assert.ok(ps.pair.together >= 1);
  const det = await ok('roundDetail', { round_id: h.rounds.find((r) => r.game_date === '2026-12-02').id }, admin);
  assert.equal(det.present.length, 20);
});

test('chaves: criar, revogar, sessões derrubadas, última admin protegida', async () => {
  await ok('createKey', { role: 'participant', label: 'Nova', key: 'nova-chave-2027' }, admin);
  const t = (await ok('login', { key: 'nova-chave-2027' })).token;
  const ks = await ok('listKeys', {}, admin);
  assert.ok(!JSON.stringify(ks).includes('scrypt'));
  const nova = ks.keys.find((k) => k.label === 'Nova');
  await ok('revokeKey', { id: nova.id }, admin);
  assert.equal((await call('dashboard', {}, t)).status, 401);
  assert.equal((await call('login', { key: 'nova-chave-2027' })).status, 401);
  const adminKey = ks.keys.find((k) => k.role === 'admin');
  assert.equal((await call('revokeKey', { id: adminKey.id }, admin)).status, 400);
});

test('limite de tentativas de login por IP', async () => {
  for (let i = 0; i < 10; i++) await handle({ action: 'login', params: { key: 'x' + i }, ip: 'atacante' });
  const r = await handle({ action: 'login', params: { key: 'chave-admin-teste' }, ip: 'atacante' });
  assert.equal(r.status, 429);
});

test('configurações: pesos e atributos editáveis e usados no sorteio', async () => {
  const s = await ok('saveSettings', { settings: { weights: { attributes: 2 }, size_compensation: 1 } }, admin);
  assert.equal(s.settings.weights.attributes, 2);
  assert.equal(s.settings.attributes.length, 3);
  const a = await ok('adminData', {}, admin);
  const p = a.players[0];
  await ok('savePlayer', { id: p.id, attributes: { idade: 30, velocidade: 4, tecnica: 5 } }, admin);
  assert.equal((await call('savePlayer', { id: p.id, attributes: { velocidade: 9 } }, admin)).status, 400);
  const part3 = await ok('dashboard', {}, part);
  assert.ok(!JSON.stringify(part3).includes('velocidade'));
});

test('vagas: 21 de linha, goleiros à parte, prioridade mensalista > convidado > diarista', async () => {
  const a = await ok('adminData', {}, admin);
  for (const p of a.players) await ok('setPresence', { player_id: p.id, confirmed: false }, admin);
  const field = a.players.filter((p) => !p.is_goalkeeper && p.active && p.approval_status === 'aprovado').slice(0, 24);
  const gks = a.players.filter((p) => p.is_goalkeeper);
  // os 3 primeiros a confirmar são diaristas; o último é mensalista
  for (const [i, p] of field.entries()) await ok('savePlayer', { id: p.id, category: i < 3 ? 'diarista' : i === 23 ? 'mensalista' : 'convidado' }, admin);
  for (const p of [...field, ...gks]) await ok('setPresence', { player_id: p.id, confirmed: true }, admin);
  const d = await ok('dashboard', {}, part);
  assert.equal(d.waiting_count, 3);
  const waiting = d.players.filter((p) => p.waiting).map((p) => p.id).sort();
  assert.deepEqual(waiting, field.slice(0, 3).map((p) => p.id).sort(), 'diaristas vão para a espera');
  assert.ok(!d.players.find((p) => p.id === field[23].id).waiting, 'mensalista entra mesmo confirmando por último');
  const r = await ok('draw', { round_id: d.round.id }, admin);
  assert.equal(r.result.teams.flat().length, 23);
  for (const id of waiting) assert.ok(!r.result.teams.flat().includes(id));
});
