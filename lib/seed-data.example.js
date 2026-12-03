// Base de EXEMPLO com nomes fictícios (mesma estrutura da base real).
// A base real não fica no repositório: gere o SQL com
//   node scripts/build-seed.js caminho/para/seed-data.real.js supabase/seed-real.sql
export const SHELVES = [
  { name: 'Prateleira 1', weight: 6, players: [['Bruno Almeida', 'superior'], ['Caio Ribeiro', 'intermediario'], ['Diego Santos', 'inferior'], ['Eduardo Lima', null], ['Felipe Rocha', null]] },
  { name: 'Prateleira 2', weight: 5, players: [['Gustavo Pires', 'superior'], ['Henrique Costa', 'intermediario'], ['Igor Martins', 'inferior']] },
  { name: 'Prateleira 3', weight: 4, players: [['Jonas Freitas', 'superior'], ['Lucas Moreira', 'intermediario'], ['Marcelo Dias', 'inferior'], ['Nicolas Barros', null]] },
  { name: 'Prateleira 4', weight: 3, players: [['Otávio Cardoso', 'superior'], ['Paulo Teixeira', 'intermediario'], ['Rafael Monteiro', 'inferior'], ['Samuel Nunes', null], ['Thiago Lopes', null]] },
  { name: 'Prateleira 5', weight: 2, players: [['Vitor Campos', 'superior'], ['Wagner Mendes', 'intermediario'], ['André Farias', 'intermediario'], ['Breno Castro', 'inferior'], ['César Duarte', null], ['Daniel Prado', null], ['Enzo Carvalho', null]] },
  { name: 'Prateleira 6', weight: 1, players: [['Fábio Siqueira', 'superior'], ['Gael Torres', 'intermediario'], ['Hugo Pacheco', 'inferior'], ['Ian Moura', null], ['Joel Azevedo', null]] },
  // Peso neutro (média) até o admin calibrar: a especificação não diz onde ela fica.
  { name: 'Prateleira adicional', weight: 3.5, players: [['Kauã Vieira', 'superior'], ['Leo Batista', null], ['Mauro', null]] },
];

export const GOALKEEPERS = [
  { name: 'Renato Gomes', aliases: ['Renato Gomide'] },
  { name: 'Sérgio Reis', aliases: [] },
];

export const GROUP_RULES = [
  { name: 'Não concentrar (regra inicial)', players: ['Breno Castro', 'Fábio Siqueira', 'Rafael Monteiro', 'Lucas Moreira'], max_per_team: 2, weight: 1 },
];

export const REFERENCE_DATE = '2026-12-02';
export const REFERENCE_LINEUP = [
  ['Bruno Almeida', 'Igor Martins', 'Marcelo Dias', 'Otávio Cardoso', 'André Farias', 'Fábio Siqueira', 'Henrique Costa'],
  ['Caio Ribeiro', 'Kauã Vieira', 'Jonas Freitas', 'Rafael Monteiro', 'Breno Castro', 'Hugo Pacheco', 'Vitor Campos'],
  ['Diego Santos', 'Gustavo Pires', 'Lucas Moreira', 'Paulo Teixeira', 'Wagner Mendes', 'Gael Torres'],
];
