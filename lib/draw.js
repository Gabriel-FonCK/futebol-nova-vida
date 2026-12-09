// Motor de sorteio balanceado. Puro (sem banco), roda no backend.
// Ideia: gerar milhares de formações candidatas (guloso aleatorizado + busca local),
// calcular uma penalidade para cada uma e sortear entre as melhores.

export const DEFAULT_SETTINGS = {
  game_name: 'Futebol Nova Vida',
  game_weekday: 3, // 0=domingo ... 3=quarta
  default_team_count: 3,
  max_field_players: 21, // vagas de linha (goleiros à parte); 0 = sem limite
  team_colors: ['Amarelo', 'Preto', 'Vermelho', 'Branco', 'Azul', 'Verde'],
  weights: {
    shelf: 3, // jogadores da mesma prateleira espalhados entre os times
    tier: 2, // referências superiores/inferiores espalhadas
    strength: 4, // soma técnica estimada (com compensação de time menor)
    goalkeeper: 10, // goleiros espalhados
    groups: 8, // regras de grupos (ex.: no máximo 2 destes por time)
    repetition: 1.5, // evitar repetir quem jogou junto nas últimas rodadas
    bad_combos: 4, // evitar formações avaliadas como desequilibradas
    positions: 0.5, // posições preferenciais espalhadas
    attributes: 1, // multiplicador geral dos atributos (idade, velocidade, técnica)
    tail: 3, // os mais fracos (terço de baixo) espalhados entre os times, sem acumular num só
    rows: 3, // da 2ª "fileira" para baixo, jogadores de mesmo nível lado a lado nos times
    turnover: 4, // renovar o time: evitar repetir demais os integrantes da semana anterior
  },
  // "Cabeças de chave": um por time, na 1ª fileira. Cada vaga é uma lista de ids em ordem de preferência
  // (o primeiro presente que ainda não foi usado ocupa a vaga). Ex.: [[idA, idSubst1, idSubst2], [idB, idSubst1], [idC, idD]]
  head_slots: [],
  min_turnover: 4, // por time, quantos integrantes devem mudar em relação ao time da semana anterior
  size_compensation: 0.8, // quanto vale "um jogador a menos", em jogadores médios
  tier_offset: 0.35, // diferença de força entre referência superior/inferior e intermediário
  manual_limit: 100, // máximo que a força manual (attributes.strength) pode se afastar do peso da prateleira
  strength_exponent: 1, // >1 penaliza concentrar craques num time (força = nota^expoente)
  goalkeeper_strength: null, // null = força média de um jogador de linha
  attributes: [
    { key: 'idade', label: 'Idade', min: 14, max: 65, weight: 1 },
    { key: 'velocidade', label: 'Velocidade', min: 1, max: 5, weight: 1 },
    { key: 'tecnica', label: 'Qualidade técnica', min: 1, max: 5, weight: 1 },
  ],
  max_candidates: 5000,
  time_budget_ms: 1500,
  pool_size: 12,
  pool_tolerance: 0.15,
  repetition_rounds: 8,
  repetition_decay: 0.75,
};

export function mergeSettings(s = {}) {
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    weights: { ...DEFAULT_SETTINGS.weights, ...(s.weights || {}) },
    attributes: Array.isArray(s.attributes) ? s.attributes : DEFAULT_SETTINGS.attributes,
  };
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tamanhos dos times: diferença máxima de 1. Ex.: 20,3 -> [7,7,6] */
export function teamSizes(n, t) {
  const base = Math.floor(n / t);
  const extra = n % t;
  return Array.from({ length: t }, (_, i) => base + (i < extra ? 1 : 0));
}

export function distributionLabel(n, t) {
  if (!t || n <= 0) return '—';
  return teamSizes(n, t).join(' + ');
}

const TIER_SIGN = { superior: 1, intermediario: 0, inferior: -1 };

/** Penalidade de espalhamento: 0 quando os itens estão divididos o mais igual possível. */
function spread(counts, total, t) {
  if (total === 0) return 0;
  const ideal = total / t;
  let sq = 0;
  for (const c of counts) sq += (c - ideal) ** 2;
  const r = total % t;
  const lo = Math.floor(ideal);
  const min = r * (lo + 1 - ideal) ** 2 + (t - r) * (lo - ideal) ** 2;
  return Math.max(0, sq - min);
}

export function pairKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * Monta o contexto interno a partir dos dados do banco.
 * players: [{id, shelf_id, tier, is_goalkeeper, positions, attributes}]
 * shelves: [{id, weight}]
 */
export function buildContext({ players, shelves, settings, teamCount, pairCounts, groups, badTeams, prevTeams }) {
  const cfg = mergeSettings(settings);
  const shelfById = new Map(shelves.map((s) => [s.id, s]));
  const weights = shelves.map((s) => Number(s.weight)).filter((w) => Number.isFinite(w));
  const avgShelf = weights.length ? weights.reduce((a, b) => a + b, 0) / weights.length : 3;

  const P = players.map((p, idx) => {
    const shelf = p.shelf_id ? shelfById.get(p.shelf_id) : null;
    const gk = !!p.is_goalkeeper;
    let base = shelf && Number.isFinite(Number(shelf.weight)) ? Number(shelf.weight) : avgShelf;
    // força manual (attributes.strength) substitui prateleira + nível: serve para empates e ajustes finos
    const manual = p.attributes && p.attributes.strength !== '' && p.attributes.strength != null ? Number(p.attributes.strength) : NaN;
    // o ajuste manual é fino: no máximo manual_limit para cima/baixo do peso da prateleira
    const lim = Number(cfg.manual_limit) > 0 ? Number(cfg.manual_limit) : 100;
    const s = Number.isFinite(manual) ? Math.min(base + lim, Math.max(base - lim, manual)) : base + cfg.tier_offset * (TIER_SIGN[p.tier] || 0);
    return {
      idx,
      id: p.id,
      gk,
      s,
      shelf: gk ? null : shelf ? shelf.id : '__sem__',
      tier: gk ? null : p.tier || null,
      pos: !gk && Array.isArray(p.positions) && p.positions.length ? p.positions[0] : null,
      attrs: p.attributes || {},
    };
  });
  const field = P.filter((p) => !p.gk);
  const avgS = field.length ? field.reduce((a, p) => a + p.s, 0) / field.length : avgShelf;
  const gkS = cfg.goalkeeper_strength == null ? avgS : Number(cfg.goalkeeper_strength);
  for (const p of P) if (p.gk) p.s = gkS;
  const ex = Number(cfg.strength_exponent) > 0 ? Number(cfg.strength_exponent) : 1;
  for (const p of P) p.sp = Math.pow(Math.max(p.s, 0.01), ex);
  const avgSp = P.length ? P.reduce((a, p) => a + p.sp, 0) / P.length : 1;

  const idxById = new Map(P.map((p) => [p.id, p.idx]));
  const countBy = (key) => {
    const m = new Map();
    for (const p of P) if (p[key] != null) m.set(p[key], (m.get(p[key]) || 0) + 1);
    return m;
  };

  const groupsCtx = (groups || [])
    .filter((g) => g.active !== false)
    .map((g) => ({
      name: g.name,
      max: Number(g.max_per_team ?? 2),
      weight: Number(g.weight ?? 1),
      members: new Set((g.player_ids || []).map((id) => idxById.get(id)).filter((x) => x != null)),
    }))
    .filter((g) => g.members.size > g.max);

  const pc = new Map();
  if (pairCounts) {
    for (const [k, v] of pairCounts) {
      const [a, b] = k.split('|');
      const ia = idxById.get(a);
      const ib = idxById.get(b);
      if (ia != null && ib != null) pc.set(ia < ib ? ia * 10000 + ib : ib * 10000 + ia, v);
    }
  }

  const bad = (badTeams || [])
    .map((ids) => new Set(ids.map((id) => idxById.get(id)).filter((x) => x != null)))
    .filter((s) => s.size >= 3);

  const attrs = (cfg.attributes || [])
    .filter((a) => Number(a.weight) > 0)
    .map((a) => ({ ...a, range: Math.max(1e-9, Number(a.max) - Number(a.min)) }))
    .filter((a) => P.filter((p) => Number.isFinite(Number(p.attrs[a.key])) && p.attrs[a.key] !== null && p.attrs[a.key] !== '').length >= teamCount);

  const fieldSorted = P.filter((p) => !p.gk).sort((a, c) => a.s - c.s);
  const tailSet = new Set(fieldSorted.slice(0, Math.floor(fieldSorted.length / 3)).map((p) => p.idx));
  const prev = (prevTeams || []).map((tm) => new Set(tm.map((id) => idxById.get(id)).filter((x) => x != null))).filter((s) => s.size >= 3);

  return {
    cfg,
    prev,
    tailSet,
    t: teamCount,
    P,
    avgS,
    avgSp,
    shelfTotals: countBy('shelf'),
    supTotal: P.filter((p) => p.tier === 'superior').length,
    infTotal: P.filter((p) => p.tier === 'inferior').length,
    gkTotal: P.filter((p) => p.gk).length,
    posTotals: countBy('pos'),
    groups: groupsCtx,
    pc,
    bad,
    attrs,
    idxById,
  };
}

/** teams: array de arrays de índices internos */
export function scoreTeams(teams, ctx) {
  const { cfg, t, P } = ctx;
  const w = cfg.weights;
  const b = { shelf: 0, tier: 0, strength: 0, goalkeeper: 0, groups: 0, repetition: 0, bad_combos: 0, positions: 0, attributes: 0, rows: 0, turnover: 0, tail: 0 };

  // prateleiras
  for (const [shelf, total] of ctx.shelfTotals) {
    const counts = teams.map((tm) => tm.reduce((a, i) => a + (P[i].shelf === shelf ? 1 : 0), 0));
    b.shelf += spread(counts, total, t);
  }
  // referências
  b.tier += spread(teams.map((tm) => tm.filter((i) => P[i].tier === 'superior').length), ctx.supTotal, t);
  b.tier += spread(teams.map((tm) => tm.filter((i) => P[i].tier === 'inferior').length), ctx.infTotal, t);
  // goleiros
  b.goalkeeper = spread(teams.map((tm) => tm.filter((i) => P[i].gk).length), ctx.gkTotal, t);
  // força estimada com compensação para times menores
  const maxSize = Math.max(...teams.map((tm) => tm.length));
  const adj = teams.map((tm) => tm.reduce((a, i) => a + P[i].sp, 0) + (maxSize - tm.length) * ctx.avgSp * cfg.size_compensation);
  b.strength = ((Math.max(...adj) - Math.min(...adj)) / (ctx.avgSp || 1)) ** 2;
  // posições
  for (const [pos, total] of ctx.posTotals) {
    b.positions += spread(teams.map((tm) => tm.filter((i) => P[i].pos === pos).length), total, t);
  }
  // grupos (ex.: no máximo 2 destes por time)
  for (const g of ctx.groups) {
    for (const tm of teams) {
      const c = tm.reduce((a, i) => a + (g.members.has(i) ? 1 : 0), 0);
      if (c > g.max) b.groups += (c - g.max) * g.weight;
    }
  }
  // repetição de duplas
  if (ctx.pc.size) {
    let sum = 0;
    let pairs = 0;
    for (const tm of teams) {
      for (let x = 0; x < tm.length; x++)
        for (let y = x + 1; y < tm.length; y++) {
          const a = tm[x];
          const c = tm[y];
          sum += ctx.pc.get(a < c ? a * 10000 + c : c * 10000 + a) || 0;
          pairs++;
        }
    }
    b.repetition = pairs ? (sum / pairs) * 3 : 0;
  }
  // cauda: o terço mais fraco espalhado
  if (ctx.tailSet.size) b.tail += spread(teams.map((tm) => tm.filter((i) => ctx.tailSet.has(i)).length), ctx.tailSet.size, t);
  // fileiras: da 2ª para baixo, o k-ésimo mais forte de cada time deve ter nível parecido
  {
    const cols = teams.map((tm) => tm.map((i) => P[i].s).sort((a, c) => c - a));
    const rowsN = Math.min(...cols.map((c) => c.length));
    for (let r = 1; r < rowsN; r++) {
      const v = cols.map((c) => c[r]);
      // a 2ª e a 3ª fileira são as que mais pesam na comparação; do 4º em diante o rigor é menor
      const f = r <= 2 ? 2 : 0.5;
      b.rows += f * ((Math.max(...v) - Math.min(...v)) / (ctx.avgS || 1)) ** 2;
    }
  }
  // renovação: cada time deve mudar pelo menos min_turnover integrantes em relação aos times da semana anterior
  if (ctx.prev.length) {
    const maxKeep = Math.max(0, (teams[0]?.length || 0) - cfg.min_turnover);
    for (const tm of teams) {
      for (const old of ctx.prev) {
        const shared = tm.reduce((a, i) => a + (old.has(i) ? 1 : 0), 0);
        if (shared > maxKeep) b.turnover += shared - maxKeep;
      }
    }
  }
  // formações já avaliadas como desequilibradas
  for (const badSet of ctx.bad) {
    for (const tm of teams) {
      const inter = tm.reduce((a, i) => a + (badSet.has(i) ? 1 : 0), 0);
      const ov = inter / Math.min(tm.length, badSet.size);
      if (ov > 0.6) b.bad_combos += (ov - 0.6) * 5;
    }
  }
  // atributos (média por time, normalizada pela escala)
  for (const a of ctx.attrs) {
    const means = [];
    for (const tm of teams) {
      let s = 0;
      let n = 0;
      for (const i of tm) {
        const v = P[i].attrs[a.key];
        if (v !== null && v !== '' && Number.isFinite(Number(v))) {
          s += Number(v);
          n++;
        }
      }
      if (n) means.push(s / n);
    }
    if (means.length >= 2) b.attributes += Number(a.weight) * (((Math.max(...means) - Math.min(...means)) / a.range) * 4) ** 2;
  }

  let total = 0;
  for (const k of Object.keys(b)) total += (w[k] ?? 0) * b[k];
  return { total, breakdown: b };
}

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function signature(teams, P) {
  return teams
    .map((tm) => tm.map((i) => P[i].id).sort().join(','))
    .sort()
    .join('/');
}

/** Gera uma formação candidata respeitando tamanhos e jogadores fixados. */
function generateCandidate(ctx, pinsIdx, rng) {
  const { t, P } = ctx;
  const n = P.length;
  const base = Math.floor(n / t);
  const extra = n % t;
  const pinnedCount = new Array(t).fill(0);
  for (const [, team] of pinsIdx) pinnedCount[team]++;
  // escolhe quais times ficam com +1, preferindo os que têm mais fixados
  const order = shuffle([...Array(t).keys()], rng).sort((a, b) => pinnedCount[b] - pinnedCount[a]);
  const sizes = new Array(t).fill(base);
  for (let k = 0; k < extra; k++) sizes[order[k]]++;
  for (let k = 0; k < t; k++) if (pinnedCount[k] > sizes[k]) return null;

  const teams = Array.from({ length: t }, () => []);
  const sums = new Array(t).fill(0);
  const gks = new Array(t).fill(0);
  const pinned = new Set();
  for (const [i, team] of pinsIdx) {
    teams[team].push(i);
    sums[team] += P[i].s;
    if (P[i].gk) gks[team]++;
    pinned.add(i);
  }
  const free = P.filter((p) => !pinned.has(p.idx));
  const jitter = ctx.cfg.tier_offset * 2.2;
  const gkFree = shuffle(free.filter((p) => p.gk), rng);
  const fieldFree = free
    .filter((p) => !p.gk)
    .map((p) => ({ p, k: p.s + (rng() - 0.5) * jitter }))
    .sort((a, b) => b.k - a.k)
    .map((x) => x.p);

  for (const p of gkFree) {
    const open = [...Array(t).keys()].filter((k) => teams[k].length < sizes[k]);
    open.sort((a, b) => gks[a] - gks[b] || rng() - 0.5);
    const k = open[0];
    teams[k].push(p.idx);
    sums[k] += p.s;
    gks[k]++;
  }
  for (const p of fieldFree) {
    const open = [...Array(t).keys()].filter((k) => teams[k].length < sizes[k]);
    // time com menor força relativa ao espaço restante
    open.sort((a, b) => sums[a] / sizes[a] - sums[b] / sizes[b]);
    const k = open.length > 1 && rng() < 0.25 ? open[1] : open[0];
    teams[k].push(p.idx);
    sums[k] += p.s;
  }
  return teams;
}

function localSearch(teams, ctx, pinnedSet, rng, iters) {
  let cur = scoreTeams(teams, ctx);
  const t = teams.length;
  for (let it = 0; it < iters; it++) {
    const a = Math.floor(rng() * t);
    let c = Math.floor(rng() * (t - 1));
    if (c >= a) c++;
    const ta = teams[a];
    const tc = teams[c];
    const ia = Math.floor(rng() * ta.length);
    const ic = Math.floor(rng() * tc.length);
    const pa = ta[ia];
    const pcI = tc[ic];
    if (pinnedSet.has(pa) || pinnedSet.has(pcI)) continue;
    ta[ia] = pcI;
    tc[ic] = pa;
    const next = scoreTeams(teams, ctx);
    if (next.total < cur.total - 1e-12) cur = next;
    else {
      ta[ia] = pa;
      tc[ic] = pcI;
    }
  }
  return cur;
}

/**
 * Executa o sorteio.
 * pins: { playerId: teamIndex }
 * Retorna { teams: [[ids]], score, alternatives: [{teams, score}], evaluated, poolSize }
 */
export function runDraw(input) {
  const { players, teamCount } = input;
  const t = Math.max(2, Math.min(6, Number(teamCount) || 3));
  if (players.length < t) throw new Error(`São necessários pelo menos ${t} jogadores presentes.`);
  const ids = new Set();
  for (const p of players) {
    if (ids.has(p.id)) throw new Error('Jogador duplicado na lista de presentes.');
    ids.add(p.id);
  }
  const ctx = buildContext({ ...input, teamCount: t });
  const rng = input.rng || mulberry32(input.seed ?? Math.floor(Math.random() * 2 ** 31));
  const pinsIdx = new Map();
  for (const [id, team] of Object.entries(input.pins || {})) {
    const i = ctx.idxById.get(id);
    const tm = Number(team);
    if (i == null) continue; // fixado mas ausente: ignora
    if (!(tm >= 0 && tm < t)) throw new Error('Time inválido para jogador fixado.');
    pinsIdx.set(i, tm);
  }
  // cabeças de chave: um por time, em times distintos (sorteados a cada rodada)
  const heads = resolveHeads(ctx.cfg.head_slots, ctx.idxById, t);
  if (heads.length) {
    const taken = new Set(heads.filter((i) => pinsIdx.has(i)).map((i) => pinsIdx.get(i)));
    const free = shuffle([...Array(t).keys()].filter((k) => !taken.has(k)), rng);
    for (const i of heads) if (!pinsIdx.has(i) && free.length) pinsIdx.set(i, free.pop());
  }
  const sizes = teamSizes(players.length, t);
  const perTeam = new Array(t).fill(0);
  for (const [, tm] of pinsIdx) perTeam[tm]++;
  const fits = [...perTeam].sort((a, b) => b - a).every((c, k) => c <= [...sizes].sort((a, b) => b - a)[k]);
  if (!fits) throw new Error('Jogadores fixados demais em um mesmo time para respeitar a diferença máxima de 1 jogador.');

  const cfg = ctx.cfg;
  const maxC = Math.max(1, Math.min(5000, Number(input.maxCandidates ?? cfg.max_candidates)));
  const budget = Number(input.timeBudgetMs ?? cfg.time_budget_ms);
  const iters = Math.max(10, players.length * 2);
  const pinnedSet = new Set(pinsIdx.keys());
  const start = Date.now();
  const seen = new Map();
  let evaluated = 0;
  for (let c = 0; c < maxC; c++) {
    if (c > 50 && Date.now() - start > budget) break;
    const teams = generateCandidate(ctx, pinsIdx, rng);
    if (!teams) continue;
    const score = localSearch(teams, ctx, pinnedSet, rng, iters);
    evaluated++;
    const sig = signature(teams, ctx.P);
    if (!seen.has(sig)) seen.set(sig, { teams: teams.map((tm) => [...tm]), score });
  }
  const all = [...seen.values()].sort((a, b) => a.score.total - b.score.total);
  if (!all.length) throw new Error('Não foi possível gerar formações válidas.');
  const best = all[0].score.total;
  const limit = best + Math.max(0.5, best * cfg.pool_tolerance);
  const pool = all.filter((x) => x.score.total <= limit).slice(0, cfg.pool_size);
  const chosenIdx = Math.floor(rng() * pool.length);
  const chosen = pool[chosenIdx];
  const toIds = (teams) => teams.map((tm) => tm.map((i) => ctx.P[i].id));
  const alternatives = [...pool.filter((_, k) => k !== chosenIdx), ...all.slice(pool.length)].slice(0, 4).map((x) => ({ teams: toIds(x.teams), score: x.score }));
  return {
    teams: toIds(chosen.teams),
    score: chosen.score,
    alternatives,
    evaluated,
    unique: all.length,
    poolSize: pool.length,
    elapsedMs: Date.now() - start,
  };
}

/** Escolhe os cabeças de chave presentes: para cada vaga, o primeiro id da lista que está presente e não foi usado. */
export function resolveHeads(slots, idxById, t) {
  const used = new Set();
  const out = [];
  for (const slot of (slots || []).slice(0, t)) {
    const id = (slot || []).find((x) => idxById.has(x) && !used.has(x));
    if (id != null) {
      used.add(id);
      out.push(idxById.get(id));
    }
  }
  return out;
}

/** Avalia uma formação feita/ajustada manualmente. teams: [[ids]] */
export function evaluateTeams(input, teams) {
  const players = input.players;
  const ctx = buildContext({ ...input, teamCount: teams.length });
  const idx = teams.map((tm) => tm.map((id) => ctx.idxById.get(id)));
  for (const tm of idx) if (tm.some((x) => x == null)) throw new Error('Formação contém jogador que não está presente.');
  const flat = idx.flat();
  if (new Set(flat).size !== flat.length) throw new Error('Jogador repetido em mais de um time.');
  const sizes = teams.map((tm) => tm.length);
  return {
    score: scoreTeams(idx, ctx),
    sizeOk: Math.max(...sizes) - Math.min(...sizes) <= 1,
    allPlaced: flat.length === players.length,
  };
}

/** Rótulo qualitativo — não é estatística de desempenho. */
export function balanceLabel(total) {
  if (total < 3) return 'Muito equilibrado';
  if (total < 8) return 'Equilibrado';
  if (total < 16) return 'Aceitável';
  return 'Revisar';
}
