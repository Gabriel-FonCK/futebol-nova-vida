// Todas as operações do backend. Cada ação declara o papel mínimo exigido.
// O frontend nunca recebe prateleiras, níveis, notas ou atributos se o papel não for admin.
import { getDb, isDemo } from './db.js';
import { hashKey, verifyKey, sha256, newToken } from './auth.js';
import { normalizeName, cleanName, findDuplicates } from './names.js';
import { suggestClassification } from './classify.js';
import { runDraw, evaluateTeams, balanceLabel, distributionLabel, mergeSettings, pairKey, DEFAULT_SETTINGS } from './draw.js';

export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
const bad = (msg, extra) => new HttpError(400, msg, extra);

const TZ = 'America/Sao_Paulo';
export function todayStr(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function nextWeekday(fromStr, weekday) {
  let d = fromStr;
  for (let i = 0; i < 7; i++) {
    if (new Date(d + 'T12:00:00Z').getUTCDay() === weekday) return d;
    d = addDays(d, 1);
  }
  return fromStr;
}

const isUuid = (s) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const reqUuid = (s, what = 'id') => {
  if (!isUuid(s)) throw bad(`${what} inválido.`);
  return s;
};
const J = (v) => JSON.stringify(v ?? null);
const displayName = (p) => (p.nickname ? `${p.nickname}` : p.full_name);

const POSITIONS = ['GOL', 'ZAG', 'LAT', 'VOL', 'MEI', 'ATA'];
const CATEGORIES = ['mensalista', 'diarista', 'convidado', 'nao_definida'];
const TIERS = ['superior', 'intermediario', 'inferior'];

// ---------- utilidades de banco ----------

async function getSettings(db) {
  const rows = await db.query(`select value from settings where key = 'config'`);
  return mergeSettings(rows[0]?.value || {});
}

async function audit(db, auth, action, details = {}) {
  await db.query(`insert into audit_log (role, key_id, action, details) values ($1, $2, $3, $4::jsonb)`, [auth?.role || null, auth?.key_id || null, action, J(details)]);
}

async function currentRound(db, settings) {
  const today = todayStr();
  const rows = await db.query(
    `select id, game_date::text as game_date, status, team_count, pins from rounds
     where game_date >= $1 and status <> 'encerrada' order by game_date asc limit 1`,
    [today]
  );
  if (rows[0]) return rows[0];
  const last = await db.query(`select game_date::text as game_date from rounds order by game_date desc limit 1`);
  let from = today;
  if (last[0] && last[0].game_date >= today) from = addDays(last[0].game_date, 1);
  const date = nextWeekday(from, settings.game_weekday);
  await db.query(`insert into rounds (game_date, team_count) values ($1, $2) on conflict (game_date) do nothing`, [date, settings.default_team_count]);
  const r = await db.query(`select id, game_date::text as game_date, status, team_count, pins from rounds where game_date = $1`, [date]);
  return r[0];
}

async function getRound(db, roundId) {
  const r = await db.query(`select id, game_date::text as game_date, status, team_count, pins from rounds where id = $1`, [reqUuid(roundId, 'Rodada')]);
  if (!r[0]) throw new HttpError(404, 'Rodada não encontrada.');
  return r[0];
}

async function allPlayers(db) {
  return db.query(`select * from players order by full_name`);
}

function publicPlayer(p) {
  return {
    id: p.id,
    name: displayName(p),
    full_name: p.full_name,
    nickname: p.nickname,
    active: p.active,
    is_goalkeeper: p.is_goalkeeper,
    category: p.category,
    pending: p.approval_status === 'pendente',
  };
}

function adminPlayer(p) {
  return { ...p, name: displayName(p) };
}

const PRIORITY = { mensalista: 0, convidado: 1, diarista: 2, nao_definida: 3 };
/** Ordem da fila: goleiros têm vaga própria; linha por categoria e depois por hora da confirmação. */
export function applyWaitlist(players, settings) {
  const max = Number(settings.max_field_players) || 0;
  const field = players
    .filter((p) => !p.is_goalkeeper)
    .sort((a, b) => (PRIORITY[a.category] ?? 3) - (PRIORITY[b.category] ?? 3) || new Date(a.confirmed_at) - new Date(b.confirmed_at));
  const waiting = new Set(max > 0 ? field.slice(max).map((p) => p.id) : []);
  return { inList: players.filter((p) => !waiting.has(p.id)), waiting };
}

async function presentPlayers(db, roundId, settings = null) {
  const rows = await db.query(
    `select p.*, a.updated_at as confirmed_at from attendance a join players p on p.id = a.player_id
     where a.round_id = $1 and a.confirmed order by p.full_name`,
    [roundId]
  );
  return settings ? applyWaitlist(rows.filter((p) => p.active), settings).inList : rows;
}

async function pairCounts(db, beforeDate, settings) {
  const rows = await db.query(
    `select r.game_date::text as game_date, d.teams from draws d join rounds r on r.id = d.round_id
     where d.is_approved and r.game_date < $1 order by r.game_date desc limit $2`,
    [beforeDate, settings.repetition_rounds]
  );
  const m = new Map();
  rows.forEach((row, k) => {
    const w = settings.repetition_decay ** k;
    for (const team of row.teams)
      for (let i = 0; i < team.length; i++)
        for (let j = i + 1; j < team.length; j++) {
          const key = pairKey(team[i], team[j]);
          m.set(key, (m.get(key) || 0) + w);
        }
  });
  return m;
}

// Times aprovados da rodada anterior (para renovar integrantes).
async function lastTeams(db, beforeDate) {
  const rows = await db.query(
    `select d.teams from draws d join rounds r on r.id = d.round_id
     where d.is_approved and r.game_date < $1 order by r.game_date desc limit 1`,
    [beforeDate]
  );
  return rows[0]?.teams || [];
}

async function badTeams(db) {
  const rows = await db.query(
    `select d.teams, f.stronger_team from feedback f join draws d on d.id = f.draw_id
     where f.rating = 'desequilibrado' and f.stronger_team is not null`
  );
  return rows.map((r) => r.teams[r.stronger_team]).filter(Array.isArray);
}

async function drawInput(db, round, settings, teamCount) {
  const [players, shelves, groups, pc, bt, prevTeams] = await Promise.all([
    presentPlayers(db, round.id, settings),
    db.query(`select * from shelves order by position`),
    db.query(`select * from player_groups where active`),
    pairCounts(db, round.game_date, settings),
    badTeams(db),
    lastTeams(db, round.game_date),
  ]);
  return { players: players.filter((p) => p.active), shelves, groups, settings, teamCount, pairCounts: pc, badTeams: bt, prevTeams };
}

function publicPayload(settings, round, teams, playersById) {
  return {
    game_name: settings.game_name,
    date: round.game_date,
    teams: teams.map((t, i) => ({
      color: settings.team_colors[i] || `Time ${i + 1}`,
      players: t.map((id) => displayName(playersById.get(id) || { full_name: '?' })),
      count: t.length,
    })),
  };
}

function scoreView(score) {
  const b = {};
  for (const [k, v] of Object.entries(score.breakdown)) b[k] = Math.round(v * 100) / 100;
  return { total: Math.round(score.total * 100) / 100, label: balanceLabel(score.total), breakdown: b };
}

// ---------- autenticação ----------

const SESSION_DAYS = { participant: 90, admin: 30 };

async function login(db, { key }, _auth, ctx) {
  const k = String(key || '').trim();
  const ip = ctx.ip || 'desconhecido';
  const fails = await db.query(`select count(*)::int as n from login_attempts where ip = $1 and not ok and at > now() - interval '15 minutes'`, [ip]);
  if (fails[0].n >= 10) throw new HttpError(429, 'Muitas tentativas. Aguarde 15 minutos.');
  let keys = await db.query(`select * from access_keys where active`);
  const anyKey = await db.query(`select count(*)::int as n from access_keys`);
  if (anyKey[0].n === 0) {
    // primeira execução: cria as chaves a partir das variáveis de ambiente
    const a = process.env.ADMIN_KEY || (isDemo() ? 'admin-demo' : null);
    const p = process.env.PARTICIPANT_KEY || (isDemo() ? 'novavida-demo' : null);
    if (!a || !p) throw new HttpError(500, 'Defina ADMIN_KEY e PARTICIPANT_KEY nas variáveis de ambiente.');
    await db.query(`insert into access_keys (role, label, key_hash) values ('admin', 'Chave inicial de administrador', $1), ('participant', 'Chave inicial dos participantes', $2)`, [hashKey(a), hashKey(p)]);
    keys = await db.query(`select * from access_keys where active`);
  }
  const match = k ? keys.find((row) => verifyKey(k, row.key_hash)) : null;
  await db.query(`insert into login_attempts (ip, ok) values ($1, $2)`, [ip, !!match]);
  if (!match) throw new HttpError(401, 'Chave inválida.');
  const token = newToken();
  await db.query(`insert into sessions (token_hash, key_id, role, expires_at) values ($1, $2, $3, now() + ($4 || ' days')::interval)`, [sha256(token), match.id, match.role, String(SESSION_DAYS[match.role])]);
  await db.query(`delete from login_attempts where at < now() - interval '1 day'`);
  await audit(db, { role: match.role, key_id: match.id }, 'login', { ip });
  return { token, role: match.role };
}

export async function authenticate(db, token) {
  if (!token) return null;
  const rows = await db.query(
    `select s.role, s.key_id from sessions s join access_keys k on k.id = s.key_id
     where s.token_hash = $1 and s.expires_at > now() and k.active`,
    [sha256(token)]
  );
  return rows[0] || null;
}

// ---------- ações de participante (e admin) ----------

async function dashboard(db, _p, auth) {
  const settings = await getSettings(db);
  const round = await currentRound(db, settings);
  const players = await allPlayers(db);
  const att = await db.query(`select player_id, confirmed, updated_at from attendance where round_id = $1`, [round.id]);
  const confirmed = new Set(att.filter((a) => a.confirmed).map((a) => a.player_id));
  const confAt = new Map(att.map((a) => [a.player_id, a.updated_at]));
  const { waiting } = applyWaitlist(players.filter((p) => confirmed.has(p.id) && p.active).map((p) => ({ ...p, confirmed_at: confAt.get(p.id) })), settings);
  const active = players.filter((p) => p.active);
  const pub = await db.query(`select payload, published_at from publications where round_id = $1 and active order by published_at desc limit 1`, [round.id]);
  const n = confirmed.size - waiting.size;
  const out = {
    role: auth.role,
    game_name: settings.game_name,
    round: { id: round.id, game_date: round.game_date, status: round.status, team_count: round.team_count },
    confirmed_count: n,
    registered_count: active.length,
    distribution: distributionLabel(n, round.team_count),
    players: (auth.role === 'admin' ? players.map(adminPlayer) : players.map(publicPlayer)).map((p) => ({ ...p, confirmed: confirmed.has(p.id), waiting: waiting.has(p.id), confirmed_at: confirmed.has(p.id) ? confAt.get(p.id) : null })),
    max_field_players: settings.max_field_players,
    waiting_count: waiting.size,
    publication: pub[0] ? { ...pub[0].payload, published_at: pub[0].published_at } : null,
    team_colors: settings.team_colors,
    server_time: new Date().toISOString(),
    demo: isDemo(),
  };
  if (pub[0]) {
    const published = new Set(pub[0].payload.teams.flatMap((t) => t.players));
    const now = players.filter((p) => confirmed.has(p.id) && !waiting.has(p.id)).map(displayName);
    out.publication_outdated = now.length !== published.size || now.some((x) => !published.has(x));
  }
  return out;
}

async function setPresence(db, { player_id, confirmed, round_id }, auth) {
  const settings = await getSettings(db);
  const round = round_id && auth.role === 'admin' ? await getRound(db, round_id) : await currentRound(db, settings);
  if (round.status === 'encerrada') throw bad('Rodada encerrada.');
  const p = await db.query(`select id, full_name, active from players where id = $1`, [reqUuid(player_id, 'Jogador')]);
  if (!p[0]) throw new HttpError(404, 'Jogador não encontrado.');
  if (!p[0].active) throw bad('Jogador inativo.');
  await db.query(
    `insert into attendance (round_id, player_id, confirmed, updated_at, updated_by) values ($1, $2, $3, now(), $4)
     on conflict (round_id, player_id) do update set confirmed = excluded.confirmed, updated_at = now(), updated_by = excluded.updated_by`,
    [round.id, p[0].id, !!confirmed, auth.role]
  );
  await audit(db, auth, confirmed ? 'presenca_confirmada' : 'presenca_retirada', { player: p[0].full_name, round: round.game_date });
  return { ok: true };
}

async function checkName(db, { full_name, nickname, exclude_id }) {
  const players = await allPlayers(db);
  const r = findDuplicates(full_name, players, exclude_id);
  const r2 = nickname ? findDuplicates(nickname, players, exclude_id) : { exact: null, similar: [] };
  const ex = r.exact || r2.exact;
  const sim = [...r.similar, ...r2.similar].filter((s, i, arr) => arr.findIndex((x) => x.player.id === s.player.id) === i);
  return {
    exact: ex ? { id: ex.id, name: displayName(ex) } : null,
    similar: sim.map((s) => ({ id: s.player.id, name: displayName(s.player), reason: s.reason })),
  };
}

function cleanList(list, allowed) {
  return [...new Set((Array.isArray(list) ? list : []).map((x) => String(x).trim()).filter((x) => x && (!allowed || allowed.includes(x))))].slice(0, 12);
}

async function registerPlayer(db, params, auth) {
  const full_name = cleanName(params.full_name);
  if (full_name.length < 2 || full_name.length > 80) throw bad('Informe o nome completo (2 a 80 caracteres).');
  const nickname = cleanName(params.nickname) || null;
  const dup = await checkName(db, { full_name, nickname });
  if (dup.exact) throw new HttpError(409, `Já existe um jogador com esse nome: ${dup.exact.name}.`, { duplicate: dup });
  if (dup.similar.length && !params.confirm_not_duplicate) throw new HttpError(409, 'Encontramos nomes parecidos. Confirme se é outra pessoa.', { duplicate: dup });
  const category = CATEGORIES.includes(params.category) ? params.category : 'nao_definida';
  const is_gk = !!params.is_goalkeeper;
  const positions = cleanList(params.positions, POSITIONS);
  if (is_gk && !positions.includes('GOL')) positions.unshift('GOL');
  const isAdmin = auth.role === 'admin';

  const [players, shelves] = await Promise.all([allPlayers(db), db.query(`select * from shelves`)]);
  const comparisons = (Array.isArray(params.comparisons) ? params.comparisons : [])
    .filter((c) => isUuid(c.player_id) && ['melhor', 'igual', 'abaixo', 'desconhecido'].includes(c.relation))
    .slice(0, 8);
  const sugg = is_gk ? { shelf_id: null, tier: null, confidence: 'nenhuma', status: 'nao_classificado', notes: ['Goleiro: distribuído por critério próprio.'] } : suggestClassification(comparisons, new Map(players.map((p) => [p.id, p])), shelves);

  // Admin pode definir prateleira direto; senão a sugestão fica provisória.
  let shelf_id = sugg.shelf_id;
  let tier = sugg.tier;
  let status = sugg.status;
  if (isAdmin && params.shelf_id !== undefined) {
    shelf_id = params.shelf_id ? reqUuid(params.shelf_id, 'Prateleira') : null;
    tier = TIERS.includes(params.tier) ? params.tier : null;
    status = params.classification_status || (shelf_id ? 'provisoria' : 'nao_classificado');
  }
  const ins = await db.query(
    `insert into players (full_name, nickname, name_key, category, positions, is_goalkeeper, shelf_id, tier, classification_status, approval_status, created_by)
     values ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11) returning id`,
    [full_name, nickname, normalizeName(full_name), category, J(positions), is_gk, shelf_id, tier, is_gk ? 'validada' : status, isAdmin ? 'aprovado' : 'pendente', isAdmin ? 'admin' : 'participante']
  );
  const id = ins[0].id;
  if (comparisons.length || !isAdmin) {
    await db.query(
      `insert into classification_suggestions (player_id, comparisons, suggested_shelf_id, suggested_tier, confidence, notes, source, status)
       values ($1, $2::jsonb, $3, $4, $5, $6::jsonb, $7, $8)`,
      [id, J(comparisons), sugg.shelf_id, sugg.tier, sugg.confidence, J(sugg.notes), auth.role === 'admin' ? 'admin' : 'participante', 'pendente']
    );
  }
  await audit(db, auth, 'jogador_cadastrado', { full_name, by: auth.role });
  // participante não recebe a sugestão (revelaria a classificação dos jogadores de referência)
  if (!isAdmin) return { id, message: 'Cadastro enviado. A classificação será validada pela organização.' };
  return { id, suggestion: sugg };
}

async function publication(db, { round_id }) {
  const rows = round_id
    ? await db.query(`select p.payload, p.published_at from publications p where p.round_id = $1 and p.active order by p.published_at desc limit 1`, [reqUuid(round_id, 'Rodada')])
    : await db.query(`select p.payload, p.published_at from publications p join rounds r on r.id = p.round_id where p.active order by r.game_date desc, p.published_at desc limit 1`);
  const recent = await db.query(
    `select distinct on (r.game_date) r.id as round_id, r.game_date::text as game_date from publications p join rounds r on r.id = p.round_id where p.active order by r.game_date desc limit 12`
  );
  return { publication: rows[0] ? { ...rows[0].payload, published_at: rows[0].published_at } : null, recent };
}

async function logout(db, _p, auth, ctx) {
  if (ctx.token) await db.query(`delete from sessions where token_hash = $1`, [sha256(ctx.token)]);
  return { ok: true };
}

// ---------- administração: jogadores e prateleiras ----------

async function adminData(db) {
  const [players, shelves, suggestions, groups, settings] = await Promise.all([
    allPlayers(db),
    db.query(`select * from shelves order by position, name`),
    db.query(`select s.*, p.full_name from classification_suggestions s join players p on p.id = s.player_id where s.status = 'pendente' order by s.created_at`),
    db.query(`select * from player_groups order by created_at`),
    getSettings(db),
  ]);
  return { players: players.map(adminPlayer), shelves, suggestions, groups, settings, positions: POSITIONS, categories: CATEGORIES };
}

async function savePlayer(db, params, auth) {
  const id = params.id ? reqUuid(params.id, 'Jogador') : null;
  if (!id) return registerPlayer(db, params, auth);
  const cur = (await db.query(`select * from players where id = $1`, [id]))[0];
  if (!cur) throw new HttpError(404, 'Jogador não encontrado.');
  const full_name = params.full_name !== undefined ? cleanName(params.full_name) : cur.full_name;
  if (full_name.length < 2) throw bad('Nome inválido.');
  if (normalizeName(full_name) !== cur.name_key) {
    const dup = await checkName(db, { full_name, exclude_id: id });
    if (dup.exact) throw new HttpError(409, `Já existe um jogador com esse nome: ${dup.exact.name}.`);
  }
  const v = (k, def) => (params[k] !== undefined ? params[k] : def);
  const shelf_id = v('shelf_id', cur.shelf_id) || null;
  if (shelf_id) reqUuid(shelf_id, 'Prateleira');
  const tier = TIERS.includes(v('tier', cur.tier)) ? v('tier', cur.tier) : null;
  const status = ['provisoria', 'validada', 'nao_classificado'].includes(v('classification_status', cur.classification_status)) ? v('classification_status', cur.classification_status) : cur.classification_status;
  const attrs = {};
  const settings = await getSettings(db);
  const src = v('attributes', cur.attributes) || {};
  for (const a of settings.attributes) {
    const x = src[a.key];
    if (x === null || x === '' || x === undefined) continue;
    const n = Number(x);
    if (!Number.isFinite(n) || n < a.min || n > a.max) throw bad(`${a.label}: use um valor entre ${a.min} e ${a.max}.`);
    attrs[a.key] = n;
  }
  const isGk = !!v('is_goalkeeper', cur.is_goalkeeper);
  let positions = cleanList(v('positions', cur.positions), POSITIONS);
  if (isGk && !positions.includes('GOL')) positions.unshift('GOL');
  await db.query(
    `update players set full_name=$2, nickname=$3, name_key=$4, aliases=$5::jsonb, active=$6, category=$7, positions=$8::jsonb, is_goalkeeper=$9,
       shelf_id=$10, tier=$11, classification_status=$12, approval_status=$13, private_notes=$14, traits=$15::jsonb, attributes=$16::jsonb, updated_at=now()
     where id=$1`,
    [
      id,
      full_name,
      cleanName(v('nickname', cur.nickname)) || null,
      normalizeName(full_name),
      J(cleanList(v('aliases', cur.aliases))),
      !!v('active', cur.active),
      CATEGORIES.includes(v('category', cur.category)) ? v('category', cur.category) : cur.category,
      J(positions),
      isGk,
      shelf_id,
      tier,
      status,
      v('approval_status', cur.approval_status) === 'pendente' ? 'pendente' : 'aprovado',
      String(v('private_notes', cur.private_notes) || '').slice(0, 2000),
      J(cleanList(v('traits', cur.traits))),
      J(attrs),
    ]
  );
  await audit(db, auth, 'jogador_editado', { id, full_name });
  return { ok: true };
}

async function arrangeShelves(db, { columns }, auth) {
  // columns: [{shelf_id|null, player_ids: [...]}] — ordem dentro da prateleira
  if (!Array.isArray(columns)) throw bad('Formato inválido.');
  await db.tx(async (tx) => {
    for (const col of columns) {
      const sid = col.shelf_id ? reqUuid(col.shelf_id, 'Prateleira') : null;
      let k = 0;
      for (const pid of col.player_ids || []) {
        await tx.query(
          `update players set shelf_id = $2, sort_order = $3,
             classification_status = case when $2::uuid is null then 'nao_classificado' when shelf_id is distinct from $2::uuid then 'provisoria' else classification_status end,
             updated_at = now() where id = $1`,
          [reqUuid(pid, 'Jogador'), sid, k++]
        );
      }
    }
  });
  await audit(db, auth, 'prateleiras_reorganizadas', {});
  return { ok: true };
}

async function saveShelf(db, { id, name, weight, notes, position }, auth) {
  const nm = cleanName(name);
  if (!nm) throw bad('Informe o nome da prateleira.');
  const w = Number(weight);
  if (!Number.isFinite(w) || w < 0 || w > 100) throw bad('Peso inválido.');
  if (id) {
    await db.query(`update shelves set name=$2, weight=$3, notes=$4, position=coalesce($5, position) where id=$1`, [reqUuid(id), nm, w, String(notes || ''), position ?? null]);
  } else {
    const pos = (await db.query(`select coalesce(max(position),0)+1 as p from shelves`))[0].p;
    await db.query(`insert into shelves (name, weight, notes, position) values ($1, $2, $3, $4)`, [nm, w, String(notes || ''), pos]);
  }
  await audit(db, auth, 'prateleira_salva', { name: nm, weight: w });
  return { ok: true };
}

async function reorderShelves(db, { ids }, auth) {
  let k = 1;
  for (const id of ids || []) await db.query(`update shelves set position=$2 where id=$1`, [reqUuid(id), k++]);
  await audit(db, auth, 'prateleiras_ordenadas', {});
  return { ok: true };
}

async function deleteShelf(db, { id }, auth) {
  const n = await db.query(`select count(*)::int as n from players where shelf_id = $1`, [reqUuid(id)]);
  if (n[0].n) throw bad('Mova os jogadores antes de excluir a prateleira.');
  await db.query(`delete from shelves where id = $1`, [id]);
  await audit(db, auth, 'prateleira_excluida', { id });
  return { ok: true };
}

async function resolveSuggestion(db, { id, accept, shelf_id, tier, validate }, auth) {
  const s = (await db.query(`select * from classification_suggestions where id = $1`, [reqUuid(id)]))[0];
  if (!s) throw new HttpError(404, 'Sugestão não encontrada.');
  if (accept) {
    const sid = shelf_id !== undefined ? shelf_id || null : s.suggested_shelf_id;
    const t = tier !== undefined ? (TIERS.includes(tier) ? tier : null) : s.suggested_tier;
    await db.query(`update players set shelf_id=$2, tier=$3, classification_status=$4, approval_status='aprovado', updated_at=now() where id=$1`, [
      s.player_id,
      sid,
      t,
      sid ? (validate ? 'validada' : 'provisoria') : 'nao_classificado',
    ]);
  } else {
    await db.query(`update players set approval_status='aprovado', updated_at=now() where id=$1`, [s.player_id]);
  }
  await db.query(`update classification_suggestions set status=$2, resolved_at=now() where id=$1`, [id, accept ? 'aprovada' : 'rejeitada']);
  await audit(db, auth, accept ? 'sugestao_aprovada' : 'sugestao_rejeitada', { player_id: s.player_id });
  return { ok: true };
}

async function comparePlayers(db, { ids }) {
  const list = (ids || []).slice(0, 4).map((x) => reqUuid(x, 'Jogador'));
  const players = (await allPlayers(db)).filter((p) => list.includes(p.id));
  const shelves = await db.query(`select id, name, weight from shelves`);
  const draws = await db.query(`select d.teams, f.rating, f.stronger_team, f.weaker_team from draws d left join feedback f on f.draw_id = d.id where d.is_approved`);
  const stats = players.map((p) => {
    let games = 0;
    let stronger = 0;
    let weaker = 0;
    for (const d of draws) {
      const ti = d.teams.findIndex((t) => t.includes(p.id));
      if (ti < 0) continue;
      games++;
      if (d.stronger_team === ti) stronger++;
      if (d.weaker_team === ti) weaker++;
    }
    return { ...adminPlayer(p), shelf: shelves.find((s) => s.id === p.shelf_id) || null, games, in_stronger_team: stronger, in_weaker_team: weaker };
  });
  const together = [];
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const n = draws.filter((d) => d.teams.some((t) => t.includes(list[i]) && t.includes(list[j]))).length;
      const both = draws.filter((d) => d.teams.flat().includes(list[i]) && d.teams.flat().includes(list[j])).length;
      together.push({ a: list[i], b: list[j], together: n, both_present: both });
    }
  return { players: stats, together };
}

// ---------- rodadas e sorteio ----------

async function roundState(db, { round_id }) {
  const settings = await getSettings(db);
  const round = round_id ? await getRound(db, round_id) : await currentRound(db, settings);
  const present = await presentPlayers(db, round.id, settings);
  const draws = await db.query(`select id, kind, teams, penalty, breakdown, is_approved, created_at, parent_draw_id from draws where round_id = $1 order by created_at desc limit 30`, [round.id]);
  const fb = await db.query(`select f.* from feedback f join draws d on d.id = f.draw_id where d.round_id = $1 order by f.created_at desc`, [round.id]);
  return {
    round,
    settings,
    present: present.map(adminPlayer),
    distribution: distributionLabel(present.length, round.team_count),
    draws: draws.map((d) => ({ ...d, label: d.penalty != null ? balanceLabel(d.penalty) : null })),
    feedback: fb,
  };
}

async function updateRound(db, { round_id, team_count, game_date, status, pins }, auth) {
  const round = await getRound(db, round_id);
  const tc = team_count !== undefined ? Math.max(2, Math.min(6, Number(team_count) || 3)) : round.team_count;
  const gd = game_date !== undefined ? String(game_date) : round.game_date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(gd)) throw bad('Data inválida.');
  const st = ['aberta', 'sorteada', 'publicada', 'encerrada'].includes(status) ? status : round.status;
  const pn = pins !== undefined ? sanitizePins(pins, tc) : round.pins;
  await db.query(`update rounds set team_count=$2, game_date=$3, status=$4, pins=$5::jsonb where id=$1`, [round.id, tc, gd, st, J(pn)]);
  await audit(db, auth, 'rodada_atualizada', { round: gd, team_count: tc, status: st });
  return { ok: true };
}

async function createRound(db, { game_date, team_count }, auth) {
  const settings = await getSettings(db);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(game_date))) throw bad('Data inválida.');
  const exists = await db.query(`select id from rounds where game_date = $1`, [game_date]);
  if (exists[0]) throw bad('Já existe uma rodada nessa data.');
  const r = await db.query(`insert into rounds (game_date, team_count) values ($1, $2) returning id`, [game_date, Number(team_count) || settings.default_team_count]);
  await audit(db, auth, 'rodada_criada', { game_date });
  return { id: r[0].id };
}

function sanitizePins(pins, t) {
  const out = {};
  for (const [id, team] of Object.entries(pins || {})) {
    if (!isUuid(id)) continue;
    const n = Number(team);
    if (Number.isInteger(n) && n >= 0 && n < t) out[id] = n;
  }
  return out;
}

async function draw(db, { round_id, team_count, pins, seed }, auth) {
  const settings = await getSettings(db);
  const round = await getRound(db, round_id);
  const t = Math.max(2, Math.min(6, Number(team_count) || round.team_count || 3));
  const p = sanitizePins(pins ?? round.pins, t);
  const input = await drawInput(db, round, settings, t);
  let result;
  try {
    result = runDraw({ ...input, pins: p, seed: Number.isInteger(seed) ? seed : undefined });
  } catch (e) {
    throw bad(e.message);
  }
  const all = [{ teams: result.teams, score: result.score }, ...result.alternatives];
  const saved = [];
  for (const [k, alt] of all.entries()) {
    const ins = await db.query(
      `insert into draws (round_id, kind, teams, penalty, breakdown, params, pins) values ($1, 'gerado', $2::jsonb, $3, $4::jsonb, $5::jsonb, $6::jsonb) returning id, created_at`,
      [round.id, J(alt.teams), alt.score.total, J(alt.score.breakdown), J({ team_count: t, evaluated: result.evaluated, unique: result.unique, pool: result.poolSize, ms: result.elapsedMs, alternative: k > 0, weights: settings.weights }), J(p)]
    );
    saved.push({ id: ins[0].id, teams: alt.teams, ...scoreView(alt.score) });
  }
  await db.query(`update rounds set team_count=$2, pins=$3::jsonb, status = case when status='aberta' then 'sorteada' else status end where id=$1`, [round.id, t, J(p)]);
  await audit(db, auth, 'sorteio', { round: round.game_date, evaluated: result.evaluated });
  return { result: saved[0], alternatives: saved.slice(1), evaluated: result.evaluated, unique: result.unique, elapsed_ms: result.elapsedMs };
}

async function evaluate(db, { round_id, teams }) {
  const settings = await getSettings(db);
  const round = await getRound(db, round_id);
  const input = await drawInput(db, round, settings, teams.length);
  try {
    const ev = evaluateTeams(input, teams);
    return { ...scoreView(ev.score), size_ok: ev.sizeOk, all_placed: ev.allPlaced };
  } catch (e) {
    throw bad(e.message);
  }
}

function validateTeams(teams, presentIds) {
  if (!Array.isArray(teams) || teams.length < 2 || teams.length > 6) throw bad('Formação inválida.');
  const flat = teams.flat();
  if (flat.some((x) => !isUuid(x))) throw bad('Formação inválida.');
  if (new Set(flat).size !== flat.length) throw bad('Jogador repetido em mais de um time.');
  const missing = [...presentIds].filter((id) => !flat.includes(id));
  if (missing.length) throw bad('Há jogadores presentes fora dos times.');
  const extra = flat.filter((id) => !presentIds.has(id));
  if (extra.length) throw bad('Há jogadores ausentes na formação.');
  const sizes = teams.map((t) => t.length);
  if (Math.max(...sizes) - Math.min(...sizes) > 1) throw bad('A diferença entre os times não pode passar de 1 jogador.');
}

async function saveManual(db, { round_id, teams, parent_draw_id }, auth) {
  const settings = await getSettings(db);
  const round = await getRound(db, round_id);
  const input = await drawInput(db, round, settings, teams?.length || 3);
  validateTeams(teams, new Set(input.players.map((p) => p.id)));
  const ev = evaluateTeams(input, teams);
  const ins = await db.query(
    `insert into draws (round_id, kind, teams, penalty, breakdown, parent_draw_id, params) values ($1, 'manual', $2::jsonb, $3, $4::jsonb, $5, $6::jsonb) returning id`,
    [round.id, J(teams), ev.score.total, J(ev.score.breakdown), parent_draw_id && isUuid(parent_draw_id) ? parent_draw_id : null, J({ team_count: teams.length })]
  );
  await audit(db, auth, 'formacao_manual', { round: round.game_date });
  return { id: ins[0].id, ...scoreView(ev.score) };
}

async function publish(db, { round_id, draw_id, teams }, auth) {
  const settings = await getSettings(db);
  const round = await getRound(db, round_id);
  let did = draw_id;
  if (teams) did = (await saveManual(db, { round_id, teams, parent_draw_id: draw_id }, auth)).id;
  const d = (await db.query(`select * from draws where id = $1 and round_id = $2`, [reqUuid(did, 'Formação'), round.id]))[0];
  if (!d) throw new HttpError(404, 'Formação não encontrada.');
  const present = await presentPlayers(db, round.id, settings);
  validateTeams(d.teams, new Set(present.map((p) => p.id)));
  const players = await allPlayers(db);
  const payload = publicPayload(settings, round, d.teams, new Map(players.map((p) => [p.id, p])));
  await db.tx(async (tx) => {
    await tx.query(`update draws set is_approved = (id = $2) where round_id = $1`, [round.id, d.id]);
    await tx.query(`update publications set active = false where round_id = $1`, [round.id]);
    await tx.query(`insert into publications (round_id, draw_id, payload) values ($1, $2, $3::jsonb)`, [round.id, d.id, J(payload)]);
    await tx.query(`update rounds set status = 'publicada' where id = $1`, [round.id]);
  });
  await audit(db, auth, 'escalacao_publicada', { round: round.game_date, draw_id: d.id });
  return { ok: true, payload, draw_id: d.id };
}

async function unpublish(db, { round_id }, auth) {
  const round = await getRound(db, round_id);
  await db.query(`update publications set active = false where round_id = $1`, [round.id]);
  await db.query(`update rounds set status = 'sorteada' where id = $1`, [round.id]);
  await audit(db, auth, 'publicacao_retirada', { round: round.game_date });
  return { ok: true };
}

// ---------- histórico, feedback e aprendizado ----------

async function history(db) {
  const rounds = await db.query(`select id, game_date::text as game_date, status, team_count from rounds order by game_date desc limit 60`);
  const counts = await db.query(`select round_id, count(*) filter (where confirmed)::int as present from attendance group by round_id`);
  const dcount = await db.query(`select round_id, count(*)::int as n, count(*) filter (where kind='manual')::int as manual from draws group by round_id`);
  const fb = await db.query(`select d.round_id, f.rating from feedback f join draws d on d.id = f.draw_id`);
  return {
    rounds: rounds.map((r) => ({
      ...r,
      present: counts.find((c) => c.round_id === r.id)?.present || 0,
      draws: dcount.find((c) => c.round_id === r.id)?.n || 0,
      manual: dcount.find((c) => c.round_id === r.id)?.manual || 0,
      ratings: fb.filter((f) => f.round_id === r.id).map((f) => f.rating),
    })),
  };
}

async function roundDetail(db, { round_id }) {
  const round = await getRound(db, round_id);
  const present = await presentPlayers(db, round.id);
  const draws = await db.query(`select * from draws where round_id = $1 order by created_at`, [round.id]);
  const fb = await db.query(`select f.* from feedback f join draws d on d.id = f.draw_id where d.round_id = $1 order by f.created_at`, [round.id]);
  const players = await allPlayers(db);
  return {
    round,
    present: present.map((p) => ({ id: p.id, name: displayName(p) })),
    names: Object.fromEntries(players.map((p) => [p.id, displayName(p)])),
    draws: draws.map((d) => ({ ...d, label: d.penalty != null ? balanceLabel(d.penalty) : null })),
    feedback: fb,
  };
}

async function pairStats(db, { a, b }) {
  const draws = await db.query(`select r.game_date::text as game_date, d.teams from draws d join rounds r on r.id = d.round_id where d.is_approved order by r.game_date desc`);
  const m = new Map();
  for (const d of draws)
    for (const t of d.teams)
      for (let i = 0; i < t.length; i++)
        for (let j = i + 1; j < t.length; j++) {
          const k = pairKey(t[i], t[j]);
          m.set(k, (m.get(k) || 0) + 1);
        }
  const top = [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 15).map(([k, n]) => ({ a: k.split('|')[0], b: k.split('|')[1], together: n }));
  let pair = null;
  if (a && b) {
    reqUuid(a);
    reqUuid(b);
    const both = draws.filter((d) => d.teams.flat().includes(a) && d.teams.flat().includes(b));
    pair = { together: m.get(pairKey(a, b)) || 0, both_present: both.length, rounds: draws.length };
  }
  return { pair, top, total_rounds: draws.length };
}

async function saveFeedback(db, params, auth) {
  const d = (await db.query(`select * from draws where id = $1`, [reqUuid(params.draw_id, 'Formação')]))[0];
  if (!d) throw new HttpError(404, 'Formação não encontrada.');
  if (!['equilibrado', 'parcial', 'desequilibrado'].includes(params.rating)) throw bad('Avaliação inválida.');
  const team = (x) => (Number.isInteger(x) && x >= 0 && x < d.teams.length ? x : null);
  const ids = (arr) => (Array.isArray(arr) ? arr : []).filter(isUuid);
  const pairs = (arr) => (Array.isArray(arr) ? arr : []).map((p) => ids(p)).filter((p) => p.length >= 2).slice(0, 20);
  const shelfSug = (Array.isArray(params.shelf_suggestions) ? params.shelf_suggestions : [])
    .filter((s) => isUuid(s.player_id) && (s.shelf_id === null || isUuid(s.shelf_id)))
    .map((s) => ({ player_id: s.player_id, shelf_id: s.shelf_id, tier: TIERS.includes(s.tier) ? s.tier : null }))
    .slice(0, 20);
  await db.query(
    `insert into feedback (draw_id, rating, stronger_team, weaker_team, swap_pairs, bad_combinations, misclassified, shelf_suggestions, notes)
     values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8::jsonb, $9)`,
    [d.id, params.rating, team(params.stronger_team), team(params.weaker_team), J(pairs(params.swap_pairs)), J(pairs(params.bad_combinations)), J(ids(params.misclassified)), J(shelfSug), String(params.notes || '').slice(0, 2000)]
  );
  await audit(db, auth, 'feedback', { draw_id: d.id, rating: params.rating });
  return { ok: true };
}

/** Relatório de aprendizado supervisionado: só sugere, nunca aplica sozinho. */
async function learning(db) {
  const settings = await getSettings(db);
  const fbs = await db.query(
    `select f.*, d.teams, d.round_id, r.game_date::text as game_date from feedback f join draws d on d.id = f.draw_id join rounds r on r.id = d.round_id order by f.created_at`
  );
  const players = await allPlayers(db);
  const byId = new Map(players.map((p) => [p.id, p]));
  const shelves = await db.query(`select * from shelves`);
  const name = (id) => (byId.get(id) ? displayName(byId.get(id)) : '?');
  const out = { player_signals: [], misclassified: [], shelf_moves: [], bad_pairs: [], swaps: [], calibration: [] };

  const sig = new Map();
  for (const f of fbs.filter((f) => f.rating === 'desequilibrado')) {
    f.teams.forEach((t, i) => {
      for (const id of t) {
        const s = sig.get(id) || { stronger: 0, weaker: 0 };
        if (f.stronger_team === i) s.stronger++;
        if (f.weaker_team === i) s.weaker++;
        sig.set(id, s);
      }
    });
  }
  for (const [id, s] of sig) {
    const diff = s.stronger - s.weaker;
    if (Math.abs(diff) >= 2)
      out.player_signals.push({ player_id: id, name: name(id), ...s, hint: diff > 0 ? 'Aparece com frequência no time mais forte: pode estar subestimado.' : 'Aparece com frequência no time mais fraco: pode estar superestimado.' });
  }
  const count = (list, keyFn) => {
    const m = new Map();
    for (const x of list) {
      const k = keyFn(x);
      m.set(k, (m.get(k) || 0) + 1);
    }
    return m;
  };
  for (const [id, n] of count(fbs.flatMap((f) => f.misclassified), (x) => x)) out.misclassified.push({ player_id: id, name: name(id), reports: n, ready: n >= 2 });
  for (const [k, n] of count(fbs.flatMap((f) => f.shelf_suggestions), (s) => `${s.player_id}|${s.shelf_id}|${s.tier || ''}`)) {
    const [pid, sid, tier] = k.split('|');
    out.shelf_moves.push({ player_id: pid, name: name(pid), shelf_id: sid === 'null' ? null : sid, shelf: shelves.find((s) => s.id === sid)?.name || 'Sem prateleira', tier: tier || null, reports: n, ready: n >= 2 });
  }
  for (const [k, n] of count(fbs.flatMap((f) => f.bad_combinations), (p) => [...p].sort().join('|'))) out.bad_pairs.push({ player_ids: k.split('|'), names: k.split('|').map(name), reports: n });
  for (const [k, n] of count(fbs.flatMap((f) => f.swap_pairs), (p) => [...p].sort().join('|'))) out.swaps.push({ player_ids: k.split('|'), names: k.split('|').map(name), reports: n });

  // Calibração: como o modelo atual pontua formações já avaliadas
  for (const f of fbs) {
    const present = f.teams.flat().map((id) => byId.get(id)).filter(Boolean);
    try {
      const ev = evaluateTeams({ players: present, shelves, groups: await db.query(`select * from player_groups where active`), settings, teamCount: f.teams.length }, f.teams);
      const label = balanceLabel(ev.score.total);
      const consistent = f.rating === 'equilibrado' ? ev.score.total < 8 : f.rating === 'desequilibrado' ? ev.score.total >= 8 : true;
      out.calibration.push({ draw_id: f.draw_id, game_date: f.game_date, rating: f.rating, model: scoreView(ev.score), label, consistent });
    } catch {
      /* jogador removido */
    }
  }
  out.notes = [
    'Nada é aplicado automaticamente. Sinais de jogador exigem pelo menos 2 avaliações na mesma direção.',
    'Quando uma formação avaliada como equilibrada recebe rótulo ruim no modelo, revise os pesos ou as prateleiras dos jogadores envolvidos.',
  ];
  return out;
}

// ---------- configurações, grupos, chaves ----------

async function saveSettings(db, { settings }, auth) {
  const cur = await getSettings(db);
  const s = settings || {};
  const num = (v, d, lo, hi) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
  };
  const weights = {};
  for (const k of Object.keys(DEFAULT_SETTINGS.weights)) weights[k] = num(s.weights?.[k], cur.weights[k], 0, 100);
  const attributes = Array.isArray(s.attributes)
    ? s.attributes
        .filter((a) => a && /^[a-z_]{2,20}$/.test(a.key))
        .slice(0, 8)
        .map((a) => ({ key: a.key, label: cleanName(a.label).slice(0, 30) || a.key, min: num(a.min, 1, -1000, 1000), max: num(a.max, 5, -1000, 1000), weight: num(a.weight, 1, 0, 20) }))
        .filter((a) => a.max > a.min)
    : cur.attributes;
  const next = {
    ...cur,
    game_name: cleanName(s.game_name ?? cur.game_name).slice(0, 60) || cur.game_name,
    game_weekday: num(s.game_weekday, cur.game_weekday, 0, 6),
    default_team_count: num(s.default_team_count, cur.default_team_count, 2, 6),
    max_field_players: num(s.max_field_players, cur.max_field_players, 0, 200),
    team_colors: Array.isArray(s.team_colors) ? s.team_colors.map((c) => cleanName(c).slice(0, 20)).filter(Boolean).slice(0, 6) : cur.team_colors,
    weights,
    size_compensation: num(s.size_compensation, cur.size_compensation, 0, 3),
    tier_offset: num(s.tier_offset, cur.tier_offset, 0, 3),
    goalkeeper_strength: s.goalkeeper_strength === '' || s.goalkeeper_strength === null ? null : num(s.goalkeeper_strength ?? cur.goalkeeper_strength, null, 0, 100),
    attributes,
    max_candidates: num(s.max_candidates, cur.max_candidates, 100, 5000),
    time_budget_ms: num(s.time_budget_ms, cur.time_budget_ms, 200, 5000),
    pool_size: num(s.pool_size, cur.pool_size, 1, 50),
    pool_tolerance: num(s.pool_tolerance, cur.pool_tolerance, 0, 2),
    repetition_rounds: num(s.repetition_rounds, cur.repetition_rounds, 0, 52),
    repetition_decay: num(s.repetition_decay, cur.repetition_decay, 0, 1),
    min_turnover: num(s.min_turnover, cur.min_turnover, 0, 20),
    strength_exponent: num(s.strength_exponent, cur.strength_exponent, 0.5, 3),
    manual_limit: num(s.manual_limit, cur.manual_limit, 0, 100),
    head_slots: Array.isArray(s.head_slots)
      ? s.head_slots.slice(0, 6).map((slot) => (Array.isArray(slot) ? slot.filter(isUuid).slice(0, 8) : [])).filter((slot) => slot.length)
      : cur.head_slots,
  };
  if (next.team_colors.length < 2) next.team_colors = cur.team_colors;
  await db.query(`insert into settings (key, value, updated_at) values ('config', $1::jsonb, now()) on conflict (key) do update set value = excluded.value, updated_at = now()`, [J(next)]);
  await audit(db, auth, 'configuracoes_salvas', { weights });
  return { settings: next };
}

async function saveGroup(db, { id, name, player_ids, max_per_team, weight, active, notes }, auth) {
  const nm = cleanName(name);
  if (!nm) throw bad('Informe um nome para a regra.');
  const ids = (player_ids || []).filter(isUuid);
  if (ids.length < 2) throw bad('Selecione pelo menos 2 jogadores.');
  const max = Math.max(0, Math.min(10, Number(max_per_team) || 1));
  const w = Math.max(0, Math.min(20, Number(weight) || 1));
  if (id) await db.query(`update player_groups set name=$2, player_ids=$3::jsonb, max_per_team=$4, weight=$5, active=$6, notes=$7 where id=$1`, [reqUuid(id), nm, J(ids), max, w, active !== false, String(notes || '')]);
  else await db.query(`insert into player_groups (name, player_ids, max_per_team, weight, active, notes) values ($1, $2::jsonb, $3, $4, $5, $6)`, [nm, J(ids), max, w, active !== false, String(notes || '')]);
  await audit(db, auth, 'regra_salva', { name: nm });
  return { ok: true };
}

async function deleteGroup(db, { id }, auth) {
  await db.query(`delete from player_groups where id = $1`, [reqUuid(id)]);
  await audit(db, auth, 'regra_excluida', { id });
  return { ok: true };
}

async function listKeys(db) {
  const keys = await db.query(`select id, role, label, active, created_at, revoked_at from access_keys order by created_at`);
  const sess = await db.query(`select key_id, count(*)::int as n from sessions where expires_at > now() group by key_id`);
  return { keys: keys.map((k) => ({ ...k, sessions: sess.find((s) => s.key_id === k.id)?.n || 0 })) };
}

async function createKey(db, { role, label, key }, auth) {
  if (!['participant', 'admin'].includes(role)) throw bad('Papel inválido.');
  const k = String(key || '').trim();
  if (k.length < 6) throw bad('A chave precisa ter pelo menos 6 caracteres.');
  const keys = await db.query(`select key_hash from access_keys where active`);
  if (keys.some((row) => verifyKey(k, row.key_hash))) throw bad('Essa chave já está em uso.');
  await db.query(`insert into access_keys (role, label, key_hash) values ($1, $2, $3)`, [role, cleanName(label).slice(0, 60), hashKey(k)]);
  await audit(db, auth, 'chave_criada', { role, label });
  return { ok: true };
}

async function revokeKey(db, { id }, auth) {
  const k = (await db.query(`select * from access_keys where id = $1`, [reqUuid(id)]))[0];
  if (!k) throw new HttpError(404, 'Chave não encontrada.');
  if (k.role === 'admin') {
    const n = await db.query(`select count(*)::int as n from access_keys where role = 'admin' and active and id <> $1`, [id]);
    if (!n[0].n) throw bad('Crie outra chave de administrador antes de revogar a última.');
  }
  await db.query(`update access_keys set active = false, revoked_at = now() where id = $1`, [id]);
  await db.query(`delete from sessions where key_id = $1`, [id]);
  await audit(db, auth, 'chave_revogada', { role: k.role, label: k.label });
  return { ok: true };
}

async function auditLog(db) {
  return { entries: await db.query(`select at, role, action, details from audit_log order by id desc limit 200`) };
}

// ---------- tabela de ações ----------

export const ACTIONS = {
  info: { role: 'public', fn: async () => ({ demo: isDemo() }) },
  login: { role: 'public', fn: login },
  logout: { role: 'participant', fn: logout },
  dashboard: { role: 'participant', fn: dashboard },
  setPresence: { role: 'participant', fn: setPresence },
  checkName: { role: 'participant', fn: checkName },
  registerPlayer: { role: 'participant', fn: registerPlayer },
  publication: { role: 'participant', fn: publication },

  adminData: { role: 'admin', fn: adminData },
  savePlayer: { role: 'admin', fn: savePlayer },
  arrangeShelves: { role: 'admin', fn: arrangeShelves },
  saveShelf: { role: 'admin', fn: saveShelf },
  reorderShelves: { role: 'admin', fn: reorderShelves },
  deleteShelf: { role: 'admin', fn: deleteShelf },
  resolveSuggestion: { role: 'admin', fn: resolveSuggestion },
  comparePlayers: { role: 'admin', fn: comparePlayers },
  roundState: { role: 'admin', fn: roundState },
  updateRound: { role: 'admin', fn: updateRound },
  createRound: { role: 'admin', fn: createRound },
  draw: { role: 'admin', fn: draw },
  evaluate: { role: 'admin', fn: evaluate },
  saveManual: { role: 'admin', fn: saveManual },
  publish: { role: 'admin', fn: publish },
  unpublish: { role: 'admin', fn: unpublish },
  history: { role: 'admin', fn: history },
  roundDetail: { role: 'admin', fn: roundDetail },
  pairStats: { role: 'admin', fn: pairStats },
  saveFeedback: { role: 'admin', fn: saveFeedback },
  learning: { role: 'admin', fn: learning },
  saveSettings: { role: 'admin', fn: saveSettings },
  saveGroup: { role: 'admin', fn: saveGroup },
  deleteGroup: { role: 'admin', fn: deleteGroup },
  listKeys: { role: 'admin', fn: listKeys },
  createKey: { role: 'admin', fn: createKey },
  revokeKey: { role: 'admin', fn: revokeKey },
  auditLog: { role: 'admin', fn: auditLog },
};

/** Ponto único de entrada. Retorna { status, body }. */
export async function handle({ action, params = {}, token, ip }) {
  let db = null;
  try {
    const def = ACTIONS[action];
    if (!def) throw new HttpError(404, 'Ação desconhecida.');
    db = await getDb();
    let auth = null;
    if (def.role !== 'public') {
      auth = await authenticate(db, token);
      if (!auth) throw new HttpError(401, 'Sessão expirada. Entre novamente com a chave.');
      if (def.role === 'admin' && auth.role !== 'admin') throw new HttpError(403, 'Permissão de administrador necessária.');
    }
    const body = await def.fn(db, params || {}, auth, { ip, token });
    return { status: 200, body };
  } catch (e) {
    if (e instanceof HttpError) return { status: e.status, body: { error: e.message, ...(e.extra || {}) } };
    console.error(e);
    return { status: 500, body: { error: 'Erro interno. Tente novamente.' } };
  } finally {
    if (db?.close) await db.close().catch(() => {});
  }
}
