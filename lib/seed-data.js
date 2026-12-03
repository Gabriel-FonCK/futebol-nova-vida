// Base inicial (item 9 e 15 da especificação).
export const SHELVES = [
  { name: 'Prateleira 1', weight: 6, players: [['Gabriel Fonseca', 'superior'], ['Renan Custódio', 'intermediario'], ['Matheus Soares', 'inferior'], ['Júlio César', null], ['Arthur Johann', null]] },
  { name: 'Prateleira 2', weight: 5, players: [['João Diniz', 'superior'], ['Arthur Dibo', 'intermediario'], ['Levi Ferreira', 'inferior']] },
  { name: 'Prateleira 3', weight: 4, players: [['Deivid Araújo', 'superior'], ['Alex Marques', 'intermediario'], ['Arthur Figueiredo', 'inferior'], ['Karlan Mesquita', null]] },
  { name: 'Prateleira 4', weight: 3, players: [['Kilson Ribeiro', 'superior'], ['Oton Oliveira', 'intermediario'], ['Júlio Monte Santo', 'inferior'], ['Gabriel Marques', null], ['Carlos Henrique', null]] },
  { name: 'Prateleira 5', weight: 2, players: [['David Pena', 'superior'], ['Arthur Samuel', 'intermediario'], ['Bernardo Araújo', 'intermediario'], ['Davi Fonseca', 'inferior'], ['Renan Keller', null], ['Gabriel Max', null], ['Gustavo Romaneli', null]] },
  { name: 'Prateleira 6', weight: 1, players: [['Isaac Oliveira', 'superior'], ['Davi Oliveira', 'intermediario'], ['Miguel Dibo', 'inferior'], ['Lorhan Rocha', null], ['Arthur Malagris', null]] },
  // Peso neutro (média) até o admin calibrar: a especificação não diz onde ela fica.
  { name: 'Prateleira adicional', weight: 3.5, players: [['Tadeu Oliveira', 'superior'], ['Alex Monteiro', null], ['Yuri', null]] },
];

export const GOALKEEPERS = [
  { name: 'Gabriel Bena', aliases: ['Gabriel Benarroz'] },
  { name: 'João Vitor', aliases: [] },
];

export const GROUP_RULES = [
  { name: 'Não concentrar (regra inicial)', players: ['Davi Fonseca', 'Isaac Oliveira', 'Júlio Monte Santo', 'Alex Marques'], max_per_team: 2, weight: 1 },
];

export const REFERENCE_DATE = '2026-12-02';
export const REFERENCE_LINEUP = [
  ['Gabriel Fonseca', 'Levi Ferreira', 'Arthur Figueiredo', 'Kilson Ribeiro', 'Bernardo Araújo', 'Isaac Oliveira', 'Arthur Dibo'],
  ['Renan Custódio', 'Tadeu Oliveira', 'Deivid Araújo', 'Júlio Monte Santo', 'Davi Fonseca', 'Miguel Dibo', 'David Pena'],
  ['Matheus Soares', 'João Diniz', 'Alex Marques', 'Oton Oliveira', 'Arthur Samuel', 'Davi Oliveira'],
];
