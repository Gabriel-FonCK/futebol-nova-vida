// Normalização de nomes e detecção de possíveis duplicados.

export function normalizeName(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanName(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

function similarity(a, b) {
  const d = levenshtein(a, b);
  return 1 - d / Math.max(a.length, b.length, 1);
}

/**
 * Procura jogadores parecidos com o nome informado.
 * players: [{id, full_name, nickname, aliases}]
 * Retorna { exact: player|null, similar: [{player, reason}] }
 */
export function findDuplicates(name, players, excludeId = null) {
  const key = normalizeName(name);
  const result = { exact: null, similar: [] };
  if (!key) return result;
  const tokens = key.split(' ');
  for (const p of players) {
    if (p.id === excludeId) continue;
    const names = [p.full_name, p.nickname, ...(p.aliases || [])].filter(Boolean).map(normalizeName);
    if (names.includes(key)) {
      result.exact = p;
      continue;
    }
    let reason = null;
    for (const n of names) {
      const sim = similarity(key, n);
      const nt = n.split(' ');
      if (sim >= 0.8) reason = 'grafia parecida';
      else if (tokens.length >= 2 && nt.length >= 2 && tokens[0] === nt[0] && similarity(tokens[tokens.length - 1], nt[nt.length - 1]) >= 0.75)
        reason = 'mesmo primeiro nome e sobrenome parecido';
      else if ((tokens.length === 1 || nt.length === 1) && tokens[0] === nt[0]) reason = 'mesmo primeiro nome (um dos cadastros sem sobrenome)';
      else if (n.startsWith(key + ' ') || key.startsWith(n + ' ')) reason = 'um nome contém o outro';
      if (reason) break;
    }
    if (reason) result.similar.push({ player: p, reason });
  }
  return result;
}
