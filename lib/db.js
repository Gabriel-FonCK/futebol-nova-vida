// Adaptador de banco: Postgres real (Supabase) via DATABASE_URL, ou PGlite em memória (dev/testes).
let dbPromise = null;
let demo = false;
// Sem DATABASE_URL o app roda em MODO DEMONSTRAÇÃO: banco em memória com a base fictícia.
// Os dados não são compartilhados entre instâncias e somem quando a função reinicia.
export const isDemo = () => demo;

function wrapPostgres(sql) {
  const make = (runner) => ({
    async query(text, params = []) {
      return await runner.unsafe(text, params);
    },
  });
  const base = make(sql);
  base.tx = (fn) => sql.begin((tx) => fn(make(tx)));
  base.close = () => sql.end({ timeout: 2 });
  return base;
}

export function wrapPglite(pg) {
  const make = (runner) => ({
    async query(text, params = []) {
      return (await runner.query(text, params)).rows;
    },
  });
  const base = make(pg);
  base.tx = (fn) => pg.transaction((tx) => fn(make(tx)));
  base.exec = (sql) => pg.exec(sql);
  return base;
}

export async function createPgliteDb({ seed = true } = {}) {
  const { PGlite } = await import('@electric-sql/pglite');
  const { readFileSync } = await import('node:fs');
  const pg = new PGlite();
  const schema = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8').replace(/create extension[^;]*;/i, '');
  await pg.exec(schema);
  if (seed) await pg.exec(readFileSync(new URL('../supabase/seed.sql', import.meta.url), 'utf8'));
  return wrapPglite(pg);
}

export function setDb(db) {
  dbPromise = Promise.resolve(db);
}

export async function getDb() {
  if (process.env.DATABASE_URL && !dbPromise) {
    // Postgres real: uma conexão NOVA por requisição. Em serverless a função "congela" entre
    // chamadas e uma conexão guardada chega morta na seguinte (a consulta trava até o timeout).
    const { default: postgres } = await import('postgres');
    return wrapPostgres(
      postgres(process.env.DATABASE_URL, {
        prepare: false, // compatível com o pooler do Supabase (modo transação)
        max: 1,
        ssl: process.env.DATABASE_SSL === 'false' ? false : 'require',
        connect_timeout: 10,
        idle_timeout: 5,
      })
    );
  }
  if (!dbPromise) {
    demo = true;
    dbPromise = createPgliteDb();
  }
  return dbPromise;
}
