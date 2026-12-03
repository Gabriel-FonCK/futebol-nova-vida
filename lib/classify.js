// Sugestão de prateleira a partir de comparações com jogadores conhecidos.
// Não usa nota numérica: cada comparação "puxa" o novo jogador para a prateleira
// do jogador de referência, subindo ou descendo um degrau dentro dela.

const TIERS = ['inferior', 'intermediario', 'superior'];
const STEP = { melhor: 1, igual: 0, abaixo: -1 };

/**
 * comparisons: [{player_id, relation: 'melhor'|'igual'|'abaixo'|'desconhecido'}]
 * playersById: Map id -> {shelf_id, tier, classification_status, is_goalkeeper, full_name}
 * shelves: [{id, name, position}]
 */
export function suggestClassification(comparisons, playersById, shelves) {
  const shelfById = new Map(shelves.map((s) => [s.id, s]));
  const notes = [];
  const votes = [];
  for (const c of comparisons || []) {
    if (!STEP.hasOwnProperty(c.relation)) continue;
    const ref = playersById.get(c.player_id);
    if (!ref) continue;
    if (!ref.shelf_id || !shelfById.has(ref.shelf_id)) {
      notes.push(`${ref.full_name} ainda não tem prateleira; comparação ignorada.`);
      continue;
    }
    const tierIdx = TIERS.indexOf(ref.tier || 'intermediario');
    let target = (tierIdx < 0 ? 1 : tierIdx) + STEP[c.relation];
    let edge = null;
    if (target > 2) {
      target = 2;
      edge = 'acima';
    }
    if (target < 0) {
      target = 0;
      edge = 'abaixo';
    }
    if (edge) notes.push(`Comparado a ${ref.full_name}, pode estar na prateleira ${edge === 'acima' ? 'acima' : 'abaixo'} de "${shelfById.get(ref.shelf_id).name}".`);
    votes.push({ shelf_id: ref.shelf_id, tier: target, validated: ref.classification_status === 'validada' });
  }
  if (!votes.length) {
    return {
      shelf_id: null,
      tier: null,
      confidence: 'nenhuma',
      status: 'nao_classificado',
      notes: [...notes, 'Sem comparações suficientes: cadastrado como não classificado.'],
    };
  }
  const byShelf = new Map();
  for (const v of votes) {
    if (!byShelf.has(v.shelf_id)) byShelf.set(v.shelf_id, []);
    byShelf.get(v.shelf_id).push(v);
  }
  const ranked = [...byShelf.entries()].sort((a, b) => b[1].length - a[1].length || (shelfById.get(a[0]).position ?? 0) - (shelfById.get(b[0]).position ?? 0));
  const [shelfId, vs] = ranked[0];
  const avgTier = vs.reduce((a, v) => a + v.tier, 0) / vs.length;
  const tier = TIERS[Math.round(avgTier)];
  let confidence = 'baixa';
  const validated = vs.filter((v) => v.validated).length;
  if (byShelf.size > 1) notes.push('As comparações apontam para prateleiras diferentes; revise.');
  else if (vs.length >= 2 && validated >= 1) confidence = 'alta';
  else if (validated >= 1) confidence = 'media';
  if (notes.some((n) => n.includes('pode estar na prateleira')) && confidence === 'alta') confidence = 'media';
  return { shelf_id: shelfId, tier, confidence, status: 'provisoria', notes };
}
