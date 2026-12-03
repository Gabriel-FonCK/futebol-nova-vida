# Futebol Nova Vida — Sorteador Inteligente

Aplicação web (mobile-first, pt-BR) para organizar o futebol da Nova Vida Tijuca: presença, cadastro de jogadores, prateleiras de equivalência técnica e sorteio de times equilibrados.

- **Frontend:** HTML, CSS e JavaScript puro (`public/`). Não contém nenhuma regra privada.
- **Backend:** uma função serverless da Vercel (`api/rpc.js`) com toda a lógica (`lib/`): chaves, permissões, presença, algoritmo de sorteio, publicação, histórico e aprendizado.
- **Banco:** Postgres do Supabase (`supabase/schema.sql` + `supabase/seed.sql`). RLS ativado sem nenhuma política: a API pública do Supabase não lê nada. Só o backend acessa, com a `DATABASE_URL`.
- **Custo:** cabe nos planos gratuitos da Vercel e do Supabase. Nenhuma dependência paga ou API de IA.

## Como funciona o acesso

| | Participante | Administrador |
|---|---|---|
| Entrar | chave compartilhada do futebol | chave exclusiva |
| Confirmar/retirar presença | ✓ | ✓ |
| Ver confirmados e escalação publicada | ✓ | ✓ |
| Cadastrar jogador e sugerir comparação | ✓ (fica pendente) | ✓ |
| Ver prateleiras, níveis, notas, atributos | ✗ | ✓ |
| Sortear, ajustar, publicar, histórico, pesos, chaves | ✗ | ✓ |

As permissões são verificadas no backend em toda chamada (`lib/actions.js`, tabela `ACTIONS`). O participante recebe apenas nome, apelido, categoria e se é goleiro. Nem a sugestão de prateleira gerada pelo cadastro dele é devolvida, porque ela revelaria a classificação dos jogadores de referência.

As chaves ficam no banco com hash (scrypt). O login cria uma sessão (token aleatório, guardado como hash). Revogar uma chave derruba todas as sessões dela. Há limite de 10 tentativas erradas por IP a cada 15 minutos.

## Instalação

### 1. Supabase (banco)

1. Crie um projeto gratuito em [supabase.com](https://supabase.com).
2. Abra **SQL Editor**, cole o conteúdo de `supabase/schema.sql` e execute.
3. Em seguida cole o **`seed-real.sql`** (entregue fora do repositório, com os nomes reais) e execute. Ele importa as 7 prateleiras, os 34 jogadores (incluindo os 2 goleiros), a regra inicial de não concentração e a escalação de referência de 02/12/2026. Pode rodar de novo sem duplicar nada.
   - O `supabase/seed.sql` do repositório tem a mesma estrutura com **nomes fictícios**, para testes e desenvolvimento. Não rode os dois no mesmo banco.
   - Os nomes reais ficam fora do git de propósito (dados pessoais). Para regenerar o SQL real: `node scripts/build-seed.js private/seed-data.real.js supabase/seed-real.sql` (a pasta `private/` e o arquivo gerado são ignorados pelo git).
4. Pegue a string de conexão: botão **Connect** no topo do projeto → **Transaction pooler** (porta 6543). Troque `[YOUR-PASSWORD]` pela senha do banco.

### 2. Vercel (hospedagem)

1. Em [vercel.com](https://vercel.com) → **Add New → Project** → importe o repositório do GitHub.
2. Framework preset: **Other**. Não precisa de comando de build.
3. Em **Environment Variables** adicione:

| Variável | Valor |
|---|---|
| `DATABASE_URL` | string do *Transaction pooler* do Supabase |
| `ADMIN_KEY` | chave inicial do administrador (escolha uma forte) |
| `PARTICIPANT_KEY` | chave inicial dos participantes |

4. **Deploy**.

No primeiro login, o backend grava essas duas chaves no banco (com hash). Depois disso, as chaves são gerenciadas em **Admin → Ajustes → Chaves de acesso** e as variáveis `ADMIN_KEY`/`PARTICIPANT_KEY` deixam de ser usadas (podem até ser apagadas da Vercel).

### Trocar ou revogar chaves

Admin → Ajustes → Chaves de acesso: crie a chave nova e depois revogue a antiga. Não é possível revogar a última chave de administrador.

## Rodar localmente

```bash
npm install
npm run dev          # http://localhost:3000 com banco em memória (PGlite) e a base fictícia
                     # chaves locais: admin "admin-local", participante "novavida"
npm test             # 17 testes de backend (permissões, privacidade, sorteio, publicação, chaves…)
PORT=3100 npm run dev & npm run e2e   # teste de ponta a ponta no navegador, viewport de celular
```

Com `DATABASE_URL` definida, `npm run dev` usa o banco real.

## Algoritmo de sorteio (`lib/draw.js`)

1. Gera até 5.000 formações candidatas (limite de 1,5 s), cada uma por um sorteio guloso aleatorizado seguido de busca local por trocas.
2. Restrições rígidas: cada presente em exatamente um time, só presentes, diferença máxima de 1 jogador, jogadores fixados respeitados.
3. Cada formação recebe uma penalidade (pesos editáveis em Admin → Ajustes):
   - jogadores da mesma prateleira espalhados;
   - referências superiores e inferiores espalhadas;
   - força estimada equilibrada, com compensação para o time com um a menos;
   - goleiros espalhados (critério próprio, não entram nas prateleiras);
   - regras de grupo (ex.: no máximo 2 de um grupo de 4 jogadores por time);
   - repetição de duplas das últimas rodadas (com decaimento);
   - semelhança com formações já avaliadas como desequilibradas;
   - posições preferenciais;
   - atributos (idade, velocidade, qualidade técnica), comparando a média de cada time.
4. Sorteia uma das melhores formações (dentro de uma tolerância), para haver diversidade, e guarda até 4 alternativas para comparar.

A "força" de um jogador vem do **peso da prateleira**, que é um número calibrável pelo admin, mais um ajuste por referência superior/inferior. O número da prateleira em si não é usado. O resultado é mostrado como rótulo qualitativo (Muito equilibrado / Equilibrado / Aceitável / Revisar), nunca como porcentagem.

## Aprendizado supervisionado

Depois de cada sorteio o admin avalia (equilibrado, parcial, desequilibrado) e pode indicar o time mais forte e o mais fraco, trocas, combinações ruins, jogadores mal classificados e mudanças de prateleira. Em **Ajustes → Aprendizado** aparecem:

- calibração: como o modelo atual pontua cada formação já avaliada (coerente ou divergente);
- sinais por jogador (aparece repetidamente no time mais forte ou mais fraco);
- relatos de classificação e mudanças de prateleira, marcados para revisão a partir de 2 relatos;
- combinações ruins, com botão para virar regra de grupo.

Nada muda automaticamente: o admin decide e aplica.

## Estrutura

```
api/rpc.js              função da Vercel (POST /api/rpc {action, params})
lib/actions.js          todas as ações e permissões
lib/draw.js             motor de sorteio (puro, testável)
lib/classify.js         sugestão de prateleira por comparação
lib/names.js            normalização e detecção de duplicados
lib/db.js               conexão Postgres / PGlite
lib/seed-data.example.js base fictícia (fonte do seed.sql)
supabase/schema.sql     tabelas + RLS
supabase/seed.sql       dados iniciais (gerado por `npm run seed`)
public/                 interface
scripts/dev-server.js   servidor local
test/                   testes
```
