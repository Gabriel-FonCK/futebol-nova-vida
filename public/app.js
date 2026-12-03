// Futebol Nova Vida — frontend (sem framework).
// Toda regra e dado privado ficam no backend; aqui só há interface.

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v);
    } catch {}
  },
};

const S = {
  token: store.get('fnv-token'),
  role: store.get('fnv-role'),
  me: store.get('fnv-me'),
  dash: null,
  admin: null,
  draw: null,
  pollTimer: null,
};

// ---------- API ----------
async function api(action, params = {}) {
  const res = await fetch('/api/rpc', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(S.token ? { authorization: `Bearer ${S.token}` } : {}) },
    body: JSON.stringify({ action, params }),
  });
  let body = {};
  try {
    body = await res.json();
  } catch {}
  if (res.status === 401 && action !== 'login') {
    logoutLocal();
    toast(body.error || 'Sessão expirada.', true);
    throw Object.assign(new Error(body.error || 'Sessão expirada'), { status: 401, expired: true });
  }
  if (!res.ok) throw Object.assign(new Error(body.error || 'Erro'), { status: res.status, body });
  return body;
}

function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (err ? ' err' : '');
  clearTimeout(t._h);
  t._h = setTimeout(() => (t.className = ''), 2600);
}

async function run(fn, okMsg) {
  try {
    const r = await fn();
    if (okMsg) toast(okMsg);
    return r;
  } catch (e) {
    if (!e.expired) toast(e.message || 'Erro', true);
    return undefined;
  }
}

// ---------- utilidades ----------
const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
function fmtDate(d, long = false) {
  if (!d) return '';
  const [y, m, day] = d.split('-').map(Number);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, day, 12)).getUTCDay()];
  return long ? `${wd[0].toUpperCase() + wd.slice(1)}, ${String(day).padStart(2, '0')}/${String(m).padStart(2, '0')}` : `${String(day).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const colorClass = (c) => 'c-' + (['amarelo', 'preto', 'vermelho', 'branco', 'azul', 'verde'].includes(norm(c)) ? norm(c) : 'default');
const COLOR_HEX = { amarelo: '#F5C518', preto: '#16181D', vermelho: '#D62828', branco: '#F4F4F5', azul: '#1D4ED8', verde: '#15803D' };
const COLOR_EMOJI = { amarelo: '🟡', preto: '⚫', vermelho: '🔴', branco: '⚪', azul: '🔵', verde: '🟢' };
const initials = (n) => String(n || '?').split(' ').filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
const TIER_LABEL = { superior: 'Referência superior', intermediario: 'Intermediário', inferior: 'Referência inferior' };
const TIER_SHORT = { superior: '▲', intermediario: '●', inferior: '▼' };
const STATUS_LABEL = { provisoria: 'Provisória', validada: 'Validada', nao_classificado: 'Não classificado' };
const CATEGORY_LABEL = { mensalista: 'Mensalista', diarista: 'Diarista', convidado: 'Convidado', nao_definida: 'Não definida' };
const isAdmin = () => S.role === 'admin';

const ICONS = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
  shirt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3l5 4-3 3-2-1v12H8V9l-2 1-3-3 5-4c1 1.5 2.3 2 4 2s3-.5 4-2z"/></svg>',
  admin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>',
  ball: '<svg class="ball" viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" fill="#fff" stroke="#111" stroke-width="2.5"/><path d="M24 14l8 6-3 9.5h-10L16 20z" fill="#111"/><path d="M24 14V4M32 20l9-4M29 29.5l6 8M19 29.5l-6 8M16 20l-9-4" stroke="#111" stroke-width="2"/></svg>',
};

// ---------- layout ----------
function shell(content, active) {
  document.body.classList.remove('no-nav');
  const nav = [
    ['#/', 'Início', 'home'],
    ['#/presenca', 'Presença', 'check'],
    ['#/escalacao', 'Escalação', 'shirt'],
    ...(isAdmin() ? [['#/admin/sorteio', 'Admin', 'admin']] : []),
  ];
  return `
  <header class="topbar"><div class="wrap">
    <div class="logo"><img src="/icon.svg" alt="" /><span>${esc(S.dash?.game_name || 'Futebol Nova Vida')}</span></div>
    <span class="role-pill">${isAdmin() ? 'Administrador' : 'Participante'}</span>
    <span class="grow"></span>
    <button class="icon-btn" data-act="theme" aria-label="Alternar tema">${ICONS.moon}</button>
    <button class="icon-btn" data-act="logout" aria-label="Sair">${ICONS.logout}</button>
  </div></header>
  <main class="wrap stack">${content}</main>
  <nav class="nav">${nav
    .map(([href, label, icon]) => `<a href="${href}" class="${active === href || (href.startsWith('#/admin') && active?.startsWith('#/admin')) ? 'active' : ''}">${ICONS[icon]}<span>${label}</span></a>`)
    .join('')}</nav>`;
}

function render(html) {
  $('#app').innerHTML = html;
}

function modal(title, body, { wide = false } = {}) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal-bg"><div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}" ${wide ? 'style="max-width:1000px"' : ''}>
    <div class="modal-head"><h2>${esc(title)}</h2><button class="icon-btn" data-close aria-label="Fechar">✕</button></div>
    <div class="modal-body stack">${body}</div></div></div>`;
  const bg = $('.modal-bg', root);
  bg.addEventListener('click', (e) => {
    if (e.target === bg || e.target.closest('[data-close]')) closeModal();
  });
  return $('.modal-body', root);
}
const closeModal = () => ($('#modal-root').innerHTML = '');

// ---------- tema / sessão ----------
function toggleTheme() {
  const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  store.set('fnv-theme', next);
}
function logoutLocal() {
  S.token = S.role = null;
  store.set('fnv-token', null);
  store.set('fnv-role', null);
  S.dash = S.admin = S.draw = null;
  location.hash = '#/';
  route();
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  if (b.dataset.act === 'theme') toggleTheme();
  if (b.dataset.act === 'logout') {
    await api('logout').catch(() => {});
    logoutLocal();
  }
});

// ---------- login ----------
function viewLogin() {
  document.body.classList.add('no-nav');
  render(`<div class="login"><form class="card stack" id="login-form">
    <div class="brand-big"><img src="/icon.svg" alt="" /><h1>Futebol Nova Vida</h1>
    <div class="stripes"><i style="background:var(--yellow)"></i><i style="background:#16181d"></i><i style="background:var(--red)"></i></div></div>
    <label class="field"><span>Chave de acesso</span><input type="password" name="key" autocomplete="current-password" required autofocus placeholder="Digite a chave do futebol" /></label>
    <button class="btn primary block xl" type="submit">Entrar</button>
    <p class="muted small" style="text-align:center">Peça a chave para a organização do futebol.</p>
    <div id="demo-hint"></div>
  </form></div>`);
  api('info')
    .then((r) => {
      if (r.demo) $('#demo-hint').innerHTML = '<div class="alert small"><b>Modo demonstração</b>: nomes fictícios, dados temporários. Chaves: <code>novavida-demo</code> (participante) e <code>admin-demo</code> (admin).</div>';
    })
    .catch(() => {});
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const key = e.target.key.value;
    const r = await run(() => api('login', { key }));
    if (!r) return;
    S.token = r.token;
    S.role = r.role;
    store.set('fnv-token', r.token);
    store.set('fnv-role', r.role);
    route();
  });
}

// ---------- painel ----------
async function loadDash() {
  S.dash = await api('dashboard');
  if (S.dash.role !== S.role) {
    S.role = S.dash.role;
    store.set('fnv-role', S.role);
  }
  return S.dash;
}

function startPolling(fn) {
  stopPolling();
  S.pollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') fn();
  }, 15000);
}
function stopPolling() {
  clearInterval(S.pollTimer);
}

async function viewHome() {
  const d = S.dash || (await loadDash());
  const paint = (d) => {
    const byTime = (a, b) => new Date(a.confirmed_at) - new Date(b.confirmed_at);
    const confirmed = d.players.filter((p) => p.confirmed && !p.waiting).sort(byTime);
    const waiting = d.players.filter((p) => p.waiting).sort(byTime);
    const me = d.players.find((p) => p.id === S.me);
    render(
      shell(
        `
      ${d.demo ? '<div class="alert small"><b>Modo demonstração.</b> Nomes fictícios e dados temporários: podem sumir a qualquer momento. Configure o Supabase para usar de verdade.</div>' : ''}
      <section class="card hero">
        <div class="row between"><div><div class="muted small">Próximo futebol</div><div class="date">${esc(fmtDate(d.round.game_date, true))}</div></div>
        ${d.publication ? '<span class="badge ok">Escalação publicada</span>' : ''}</div>
        <div class="stats">
          <div class="stat"><b>${d.confirmed_count}</b><span>confirmados</span></div>
          <div class="stat"><b>${d.registered_count}</b><span>cadastrados</span></div>
          <div class="stat"><b style="font-size:1rem;white-space:nowrap">${esc(d.distribution)}</b><span>${d.round.team_count} times</span></div>
        </div>
        ${
          me
            ? `<button class="btn ${me.confirmed ? '' : 'brand'} xl block" data-me-toggle>${me.confirmed ? `Retirar minha presença (${esc(me.name)})` : `Confirmar presença: ${esc(me.name)}`}</button>`
            : `<a class="btn brand xl block" href="#/presenca">Confirmar presença</a>`
        }
        <div class="btn-grid">
          <a class="btn" href="#/cadastro">Cadastrar jogador</a>
          <a class="btn" href="#/escalacao">Ver escalação</a>
          ${isAdmin() ? `<a class="btn primary" href="#/admin/sorteio" style="grid-column:1/-1">Sortear times</a>` : ''}
        </div>
        ${isAdmin() && d.publication_outdated ? `<div class="alert">A presença mudou depois da publicação. Revise a escalação.</div>` : ''}
      </section>
      <section class="card stack">
        <div class="row between"><h2>Lista de presença</h2><span class="muted small">${confirmed.length} confirmados</span></div>
        ${confirmed.length ? `<div class="present-names">${confirmed.map((p, i) => `<span>${i + 1}. ${esc(p.name)}</span>`).join('')}</div>` : `<div class="empty">Ninguém confirmou ainda.</div>`}
        ${waiting.length ? `<h3>Lista de espera (${waiting.length})</h3><p class="muted small">Vagas de linha: ${d.max_field_players}. Prioridade: mensalista, convidado, diarista; depois ordem de confirmação. Goleiros têm vaga própria.</p><div class="present-names">${waiting.map((p, i) => `<span>${i + 1}. ${esc(p.name)}</span>`).join('')}</div>` : ''}
        <a class="btn block" href="#/presenca">Gerenciar presença</a>
      </section>`,
        '#/'
      )
    );
    $('[data-me-toggle]')?.addEventListener('click', async () => {
      await run(() => api('setPresence', { player_id: me.id, confirmed: !me.confirmed }), me.confirmed ? 'Presença retirada' : 'Presença confirmada');
      paint(await loadDash());
    });
  };
  paint(d);
  loadDash().then((nd) => location.hash.replace(/^#/, '') in { '/': 1, '': 1 } && paint(nd)).catch(() => {});
  startPolling(async () => paint(await loadDash()));
}

// ---------- presença ----------
async function viewPresence() {
  let d = S.dash || (await loadDash());
  let filter = '';
  let onlyConfirmed = false;
  const paint = () => {
    const players = d.players.filter((p) => p.active && (!filter || norm(p.name + ' ' + p.full_name).includes(norm(filter))) && (!onlyConfirmed || p.confirmed));
    const me = d.players.find((p) => p.id === S.me);
    const list = players
      .map(
        (p) => `<div class="item ${p.confirmed ? 'on' : ''}">
        <div class="avatar">${esc(initials(p.name))}</div>
        <div class="grow"><div class="name">${esc(p.name)} ${p.is_goalkeeper ? '<span class="badge">Goleiro</span>' : ''} ${p.pending ? '<span class="badge warn">novo</span>' : ''} ${p.waiting ? '<span class="badge warn">espera</span>' : ''}</div>
        ${p.nickname ? `<div class="muted small">${esc(p.full_name)}</div>` : ''}</div>
        <button class="toggle ${p.confirmed ? 'on' : ''}" data-pid="${p.id}" aria-pressed="${p.confirmed}">${p.confirmed ? 'Confirmado' : 'Confirmar'}</button>
      </div>`
      )
      .join('');
    render(
      shell(
        `<section class="card stack">
        <div class="row between"><h1>Presença</h1><span class="muted">${esc(fmtDate(d.round.game_date, true))}</span></div>
        <label class="field"><span>Quem é você? (fica salvo neste aparelho)</span>
          <select id="me-select"><option value="">Selecione seu nome</option>${d.players
            .filter((p) => p.active)
            .map((p) => `<option value="${p.id}" ${p.id === S.me ? 'selected' : ''}>${esc(p.name)}</option>`)
            .join('')}</select></label>
        ${me ? `<button class="btn ${me.confirmed ? '' : 'brand'} xl block" data-pid="${me.id}">${me.confirmed ? 'Retirar minha presença' : 'Confirmar minha presença'}</button>` : ''}
        <p class="muted small">Não achou seu nome? <a href="#/cadastro">Cadastre-se</a>.</p>
      </section>
      <section class="stack">
        <div class="row"><input type="search" id="q" placeholder="Buscar jogador" value="${esc(filter)}" class="grow" />
        <button class="chip ${onlyConfirmed ? 'on' : ''}" id="only">Só confirmados (${d.confirmed_count})</button></div>
        <div class="list">${list || '<div class="empty">Nenhum jogador encontrado.</div>'}</div>
      </section>`,
        '#/presenca'
      )
    );
    $('#me-select').addEventListener('change', (e) => {
      S.me = e.target.value || null;
      store.set('fnv-me', S.me);
      paint();
    });
    const q = $('#q');
    q.addEventListener('input', () => {
      filter = q.value;
      const pos = q.selectionStart;
      paint();
      const nq = $('#q');
      nq.focus();
      nq.setSelectionRange(pos, pos);
    });
    $('#only').addEventListener('click', () => {
      onlyConfirmed = !onlyConfirmed;
      paint();
    });
    $$('[data-pid]').forEach((b) =>
      b.addEventListener('click', async () => {
        const p = d.players.find((x) => x.id === b.dataset.pid);
        b.disabled = true;
        const r = await run(() => api('setPresence', { player_id: p.id, confirmed: !p.confirmed }), !p.confirmed ? `${p.name} confirmado` : `${p.name} retirado`);
        if (r) d = await loadDash();
        paint();
      })
    );
  };
  paint();
  startPolling(async () => {
    if (document.activeElement?.id === 'q') return;
    d = await loadDash();
    paint();
  });
}

// ---------- cadastro (com comparação) ----------
async function viewRegister() {
  const d = S.dash || (await loadDash());
  const admin = isAdmin() ? S.admin || (S.admin = await api('adminData')) : null;
  const refs = d.players.filter((p) => p.active && !p.is_goalkeeper && !p.pending);
  const form = { full_name: '', nickname: '', category: 'nao_definida', positions: [], is_goalkeeper: false, comparisons: [] };
  const RELS = [
    ['melhor', 'Joga um pouco melhor'],
    ['igual', 'Aproximadamente igual'],
    ['abaixo', 'Joga um pouco abaixo'],
    ['desconhecido', 'Ainda não conheço o suficiente'],
  ];
  let refFilter = '';
  const paint = () => {
    const chosen = form.comparisons.map((c) => ({ ...c, p: refs.find((r) => r.id === c.player_id) }));
    const options = refs.filter((r) => !form.comparisons.some((c) => c.player_id === r.id) && (!refFilter || norm(r.name).includes(norm(refFilter)))).slice(0, refFilter ? 30 : 12);
    render(
      shell(
        `<form class="card stack" id="reg">
        <h1>Cadastrar jogador</h1>
        <div class="form-grid two">
          <label class="field"><span>Nome completo *</span><input type="text" name="full_name" required maxlength="80" value="${esc(form.full_name)}" autocomplete="off" /></label>
          <label class="field"><span>Apelido (opcional)</span><input type="text" name="nickname" maxlength="40" value="${esc(form.nickname)}" autocomplete="off" /></label>
          <label class="field"><span>Categoria</span><select name="category">${Object.entries(CATEGORY_LABEL)
            .map(([k, v]) => `<option value="${k}" ${form.category === k ? 'selected' : ''}>${v}</option>`)
            .join('')}</select></label>
          <label class="check"><input type="checkbox" name="is_goalkeeper" ${form.is_goalkeeper ? 'checked' : ''} /> É goleiro</label>
        </div>
        <div><div class="muted small" style="margin-bottom:6px;font-weight:600">Posições preferenciais (opcional)</div>
          <div class="chips">${['ZAG', 'LAT', 'VOL', 'MEI', 'ATA'].map((p) => `<button type="button" class="chip ${form.positions.includes(p) ? 'on' : ''}" data-pos="${p}">${p}</button>`).join('')}</div></div>
      </form>
      ${
        form.is_goalkeeper
          ? '<div class="card muted">Goleiros são distribuídos por critério próprio. Não é preciso comparar.</div>'
          : `<section class="card stack">
        <h2>Com quem ele joga parecido?</h2>
        <p class="muted small">Escolha um ou mais jogadores conhecidos e diga como o novo jogador se compara. Não precisa dar nota.</p>
        ${chosen
          .map(
            (c) => `<div class="card flat stack" style="padding:12px">
          <div class="row between"><b>${esc(c.p?.name || '?')}</b><button type="button" class="btn sm ghost danger" data-rm="${c.player_id}">Remover</button></div>
          <div class="chips">${RELS.map(([k, v]) => `<button type="button" class="chip ${c.relation === k ? 'on' : ''}" data-rel="${c.player_id}|${k}">${v}</button>`).join('')}</div>
        </div>`
          )
          .join('')}
        <input type="search" id="refq" placeholder="Buscar jogador de referência" value="${esc(refFilter)}" />
        <div class="chips">${options.map((r) => `<button type="button" class="chip" data-add="${r.id}">+ ${esc(r.name)}</button>`).join('')}</div>
      </section>`
      }
      <div id="dup"></div>
      <button class="btn primary xl block" id="save">Enviar cadastro</button>
      ${!isAdmin() ? '<p class="muted small" style="text-align:center">A organização valida o nível antes de usar no sorteio.</p>' : ''}`,
        '#/presenca'
      )
    );
    const f = $('#reg');
    const sync = () => {
      form.full_name = f.full_name.value;
      form.nickname = f.nickname.value;
      form.category = f.category.value;
      form.is_goalkeeper = f.is_goalkeeper.checked;
    };
    f.addEventListener('input', sync);
    f.is_goalkeeper.addEventListener('change', () => {
      sync();
      paint();
    });
    f.addEventListener('submit', (e) => e.preventDefault());
    $$('[data-pos]').forEach((b) =>
      b.addEventListener('click', () => {
        sync();
        const p = b.dataset.pos;
        form.positions = form.positions.includes(p) ? form.positions.filter((x) => x !== p) : [...form.positions, p];
        paint();
      })
    );
    $$('[data-add]').forEach((b) =>
      b.addEventListener('click', () => {
        sync();
        form.comparisons.push({ player_id: b.dataset.add, relation: 'igual' });
        refFilter = '';
        paint();
      })
    );
    $$('[data-rm]').forEach((b) =>
      b.addEventListener('click', () => {
        sync();
        form.comparisons = form.comparisons.filter((c) => c.player_id !== b.dataset.rm);
        paint();
      })
    );
    $$('[data-rel]').forEach((b) =>
      b.addEventListener('click', () => {
        sync();
        const [id, rel] = b.dataset.rel.split('|');
        form.comparisons.find((c) => c.player_id === id).relation = rel;
        paint();
      })
    );
    const rq = $('#refq');
    rq?.addEventListener('input', () => {
      sync();
      refFilter = rq.value;
      paint();
      const n = $('#refq');
      n.focus();
      n.setSelectionRange(n.value.length, n.value.length);
    });
    $('#save').addEventListener('click', () => submit(false));
  };
  const submit = async (confirmNotDup) => {
    if (!form.full_name.trim()) return toast('Informe o nome completo.', true);
    try {
      const r = await api('registerPlayer', { ...form, confirm_not_duplicate: confirmNotDup });
      toast(r.message || 'Jogador cadastrado');
      S.dash = null;
      S.admin = null;
      if (r.suggestion && isAdmin()) {
        const sh = admin.shelves.find((s) => s.id === r.suggestion.shelf_id);
        modal(
          'Sugestão de classificação',
          `<div class="kv"><span class="muted">Prateleira</span><b>${esc(sh?.name || 'Não classificado')}</b><span class="muted">Nível</span><b>${esc(TIER_LABEL[r.suggestion.tier] || '—')}</b><span class="muted">Confiança</span><b>${esc(r.suggestion.confidence)}</b></div>
          ${r.suggestion.notes.map((n) => `<p class="muted small">${esc(n)}</p>`).join('')}<p class="small">Fica provisória até você validar em Admin → Prateleiras.</p>`
        );
      }
      location.hash = isAdmin() ? '#/admin/prateleiras' : '#/presenca';
    } catch (e) {
      if (e.status === 409 && e.body?.duplicate) {
        const dup = e.body.duplicate;
        $('#dup').innerHTML = `<div class="alert stack"><b>${esc(e.message)}</b>
          ${dup.similar.map((s) => `<div>• ${esc(s.name)} <span class="muted small">(${esc(s.reason)})</span></div>`).join('')}
          ${!dup.exact ? '<button class="btn block" id="force">É outra pessoa, cadastrar mesmo assim</button>' : ''}</div>`;
        $('#force')?.addEventListener('click', () => submit(true));
        $('#dup').scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else toast(e.message, true);
    }
  };
  paint();
}

// ---------- escalação pública ----------
function teamsHtml(teams, { names = (x) => x, editable = false, tags = null, pins = {} } = {}) {
  return `<div class="teams" style="--cols:${Math.min(teams.length, 3)}">${teams
    .map(
      (t, i) => `<div class="team" data-team="${i}">
      <div class="team-head ${colorClass(t.color)}" data-team-head="${i}"><span>${esc(t.color)}</span><span class="count">${t.players.length} jogadores</span></div>
      <ol data-list="${i}">${t.players
        .map(
          (p) => `<li data-id="${esc(p)}">${esc(names(p))}${pins[p] != null ? '<span class="pin">📌</span>' : tags ? `<span class="tag">${esc(tags(p) || '')}</span>` : ''}</li>`
        )
        .join('')}</ol></div>`
    )
    .join('')}</div>`;
}

function whatsappText(pub) {
  const lines = [`⚽ *${pub.game_name}* — ${fmtDate(pub.date, true)}`, ''];
  for (const t of pub.teams) {
    lines.push(`${COLOR_EMOJI[norm(t.color)] || '▪️'} *${t.color}* (${t.count})`);
    t.players.forEach((p) => lines.push(`• ${p}`));
    lines.push('');
  }
  return lines.join('\n').trim();
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copiado! Cole no WhatsApp.');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast('Copiado!');
  }
}

function lineupPng(pub) {
  const cols = Math.min(pub.teams.length, 3);
  const rows = Math.ceil(pub.teams.length / cols);
  const maxP = Math.max(...pub.teams.map((t) => t.players.length));
  const W = 1080;
  const pad = 48;
  const colW = (W - pad * 2 - (cols - 1) * 24) / cols;
  const lineH = 54;
  const blockH = 90 + maxP * lineH + 24;
  const H = 230 + rows * (blockH + 24) + 40;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#0F1115';
  g.fillRect(0, 0, W, H);
  ['#F5C518', '#E5E7EB', '#D62828'].forEach((col, i) => {
    g.fillStyle = col;
    g.fillRect(pad + i * 64, 60, 56, 10);
  });
  g.fillStyle = '#FFFFFF';
  g.font = '800 56px system-ui, sans-serif';
  g.fillText(pub.game_name, pad, 140);
  g.fillStyle = '#9AA3B2';
  g.font = '500 32px system-ui, sans-serif';
  g.fillText(fmtDate(pub.date, true), pad, 186);
  pub.teams.forEach((t, i) => {
    const x = pad + (i % cols) * (colW + 24);
    const y = 230 + Math.floor(i / cols) * (blockH + 24);
    g.fillStyle = '#171A20';
    roundRect(g, x, y, colW, blockH, 24);
    g.fill();
    g.fillStyle = COLOR_HEX[norm(t.color)] || '#444';
    roundRect(g, x, y, colW, 72, { tl: 24, tr: 24, br: 0, bl: 0 });
    g.fill();
    const dark = ['amarelo', 'branco'].includes(norm(t.color));
    g.fillStyle = dark ? '#111318' : '#FFFFFF';
    g.font = '800 32px system-ui, sans-serif';
    g.fillText(t.color, x + 24, y + 48);
    g.font = '600 24px system-ui, sans-serif';
    const ct = `${t.count}`;
    g.fillText(ct, x + colW - 24 - g.measureText(ct).width, y + 46);
    g.fillStyle = '#EEF0F4';
    g.font = '500 30px system-ui, sans-serif';
    t.players.forEach((p, k) => {
      let s = p;
      while (g.measureText(s).width > colW - 48 && s.length > 3) s = s.slice(0, -2) + '…';
      g.fillText(s, x + 24, y + 72 + 44 + k * lineH);
    });
  });
  const a = document.createElement('a');
  a.download = `escalacao-${pub.date}.png`;
  a.href = c.toDataURL('image/png');
  a.click();
}
function roundRect(g, x, y, w, h, r) {
  const rr = typeof r === 'number' ? { tl: r, tr: r, br: r, bl: r } : r;
  g.beginPath();
  g.moveTo(x + rr.tl, y);
  g.lineTo(x + w - rr.tr, y);
  g.quadraticCurveTo(x + w, y, x + w, y + rr.tr);
  g.lineTo(x + w, y + h - rr.br);
  g.quadraticCurveTo(x + w, y + h, x + w - rr.br, y + h);
  g.lineTo(x + rr.bl, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - rr.bl);
  g.lineTo(x, y + rr.tl);
  g.quadraticCurveTo(x, y, x + rr.tl, y);
  g.closePath();
}

async function viewLineup(roundId) {
  const r = await api('publication', roundId ? { round_id: roundId } : {});
  const pub = r.publication;
  render(
    shell(
      `<section class="stack">
      <div class="row between"><h1>Escalação</h1>
      ${r.recent.length > 1 ? `<select id="past" style="width:auto;min-height:40px">${r.recent.map((x) => `<option value="${x.round_id}" ${pub && x.game_date === pub.date ? 'selected' : ''}>${esc(fmtDate(x.game_date))}</option>`).join('')}</select>` : ''}</div>
      ${
        pub
          ? `<div class="card"><div class="row between"><div><b>${esc(pub.game_name)}</b><div class="muted">${esc(fmtDate(pub.date, true))}</div></div>
            <div class="stripes"><i style="background:var(--yellow)"></i><i style="background:#16181d"></i><i style="background:var(--red)"></i></div></div></div>
          ${teamsHtml(pub.teams)}
          <div class="btn-grid">
            <button class="btn brand" id="wa">Copiar para WhatsApp</button>
            <a class="btn" id="wa-share" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(whatsappText(pub))}">Enviar no WhatsApp</a>
            <button class="btn" id="png" style="grid-column:1/-1">Baixar imagem (PNG)</button>
          </div>`
          : `<div class="card empty">Nenhuma escalação publicada ainda.</div>`
      }
    </section>`,
      '#/escalacao'
    )
  );
  $('#past')?.addEventListener('change', (e) => viewLineup(e.target.value));
  $('#wa')?.addEventListener('click', () => copyText(whatsappText(pub)));
  $('#png')?.addEventListener('click', () => lineupPng(pub));
}

// ---------- admin: navegação ----------
const ADMIN_TABS = [
  ['sorteio', 'Sorteio'],
  ['jogadores', 'Jogadores'],
  ['prateleiras', 'Prateleiras'],
  ['historico', 'Histórico'],
  ['ajustes', 'Ajustes'],
];
function adminShell(tab, content) {
  return shell(`<div class="tabs">${ADMIN_TABS.map(([k, v]) => `<a href="#/admin/${k}" class="${k === tab ? 'on' : ''}">${v}</a>`).join('')}</div>${content}`, '#/admin/' + tab);
}
async function loadAdmin(force = false) {
  if (!S.admin || force) S.admin = await api('adminData');
  return S.admin;
}
const shelfName = (id) => S.admin?.shelves.find((s) => s.id === id)?.name || 'Sem prateleira';
const shortShelf = (p) => {
  if (p.is_goalkeeper) return 'GOL';
  const sh = S.admin?.shelves.find((s) => s.id === p.shelf_id);
  if (!sh) return '?';
  const m = sh.name.match(/\d+/);
  return `${m ? 'P' + m[0] : sh.name.slice(0, 4)}${p.tier ? TIER_SHORT[p.tier] : '·'}`;
};

// ---------- admin: sorteio ----------
async function viewDraw() {
  await loadAdmin();
  const st = await api('roundState');
  const byId = new Map(S.admin.players.map((p) => [p.id, p]));
  const colors = st.settings.team_colors;
  const D = (S.draw = S.draw && S.draw.round_id === st.round.id ? S.draw : { round_id: st.round.id, teamCount: st.round.team_count, pins: { ...(st.round.pins || {}) }, current: null, undo: [], alternatives: [], showTags: false, sel: null });
  // limpa fixações de quem saiu
  for (const id of Object.keys(D.pins)) if (!st.present.some((p) => p.id === id)) delete D.pins[id];
  if (!D.current) {
    const last = st.draws.find((d) => d.is_approved) || st.draws[0];
    if (last && last.teams.flat().length === st.present.length && last.teams.flat().every((id) => st.present.some((p) => p.id === id)))
      D.current = { id: last.id, teams: last.teams, label: last.label, total: last.penalty, breakdown: last.breakdown, approved: last.is_approved };
  }
  const name = (id) => byId.get(id)?.name || '?';
  const sizes = (n, t) => Array.from({ length: t }, (_, i) => Math.floor(n / t) + (i < n % t ? 1 : 0)).join(' + ');

  const paint = () => {
    const n = st.present.length;
    const cur = D.current;
    const teamObjs = cur ? cur.teams.map((t, i) => ({ color: colors[i] || `Time ${i + 1}`, players: t })) : null;
    render(
      adminShell(
        'sorteio',
        `<section class="card stack">
        <div class="row between"><div><div class="muted small">Rodada</div><h1>${esc(fmtDate(st.round.game_date, true))}</h1></div>
          <span class="badge ${st.round.status === 'publicada' ? 'ok' : ''}">${esc(st.round.status)}</span></div>
        <div class="stats">
          <div class="stat"><b>${n}</b><span>presentes</span></div>
          <div class="stat"><div class="row" style="gap:4px;flex-wrap:nowrap"><button class="btn sm" id="tc-minus" aria-label="Menos times">−</button><b style="min-width:20px;text-align:center">${D.teamCount}</b><button class="btn sm" id="tc-plus" aria-label="Mais times">+</button></div><span>times</span></div>
          <div class="stat"><b style="font-size:0.95rem;white-space:nowrap">${n >= D.teamCount ? sizes(n, D.teamCount) : '—'}</b><span>distribuição</span></div>
        </div>
        <details><summary>Fixar jogadores (${Object.keys(D.pins).length})</summary>
          <p class="muted small">Toque para alternar o time em que o jogador fica fixo no próximo sorteio.</p>
          <div class="chips pin-list">${st.present
            .map((p) => {
              const tm = D.pins[p.id];
              return `<button class="chip ${tm != null ? 'on' : ''}" data-pin="${p.id}">${tm != null ? `<span class="dot" style="background:${COLOR_HEX[norm(colors[tm])] || '#888'}"></span>` : ''}${esc(p.name)}</button>`;
            })
            .join('')}</div>
          ${Object.keys(D.pins).length ? '<button class="btn sm" id="clear-pins">Limpar fixações</button>' : ''}
        </details>
        <button class="btn brand xl block" id="spin" ${n < D.teamCount ? 'disabled' : ''}>${ICONS.ball} ${cur ? 'Sortear novamente' : 'Girar e sortear'}</button>
      </section>
      <section id="result" class="stack">
        ${
          cur
            ? `<div class="card stack">
          <div class="row between"><div class="score-line"><b>Equilíbrio estimado:</b> <span class="badge ${cur.total < 8 ? 'ok' : cur.total < 16 ? 'warn' : 'danger'}">${esc(cur.label || '—')}</span>
          ${cur.approved ? '<span class="badge ok">publicada</span>' : cur.id ? '' : '<span class="badge warn">ajustada à mão</span>'}</div>
          <label class="check small"><input type="checkbox" id="tags" ${D.showTags ? 'checked' : ''}/> Mostrar prateleiras</label></div>
          <p class="muted small">Indicador interno do modelo, não é estatística de desempenho. Arraste jogadores entre os times, ou toque em dois jogadores para trocá-los.</p>
          <details><summary>Detalhes da penalidade</summary><div class="kv small">${Object.entries(cur.breakdown || {})
            .map(([k, v]) => `<span class="muted">${esc(k)}</span><span>${Number(v).toFixed(2)}</span>`)
            .join('')}<span class="muted">total</span><b>${Number(cur.total ?? 0).toFixed(2)}</b></div></details>
        </div>
        ${teamsHtml(teamObjs, { names: name, tags: D.showTags ? (id) => shortShelf(byId.get(id) || {}) : null, pins: D.pins })}
        <div class="btn-grid">
          <button class="btn" id="undo" ${D.undo.length ? '' : 'disabled'}>Desfazer</button>
          <button class="btn" id="alts" ${D.alternatives.length ? '' : 'disabled'}>Comparar alternativas</button>
          <button class="btn" id="copy-wa">Copiar para WhatsApp</button>
          <button class="btn primary" id="publish">${cur.approved ? 'Publicada ✓' : 'Publicar escalação'}</button>
        </div>
        <button class="btn block" id="feedback">Avaliar este sorteio</button>`
            : `<div class="card empty">Confirme a presença dos jogadores e toque em “Girar e sortear”.</div>`
        }
      </section>`
      )
    );
    $('#tc-minus').addEventListener('click', () => {
      D.teamCount = Math.max(2, D.teamCount - 1);
      D.pins = {};
      paint();
    });
    $('#tc-plus').addEventListener('click', () => {
      D.teamCount = Math.min(6, D.teamCount + 1);
      paint();
    });
    $$('[data-pin]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.dataset.pin;
        const cur = D.pins[id];
        if (cur == null) D.pins[id] = 0;
        else if (cur + 1 < D.teamCount) D.pins[id] = cur + 1;
        else delete D.pins[id];
        paint();
        $('details').open = true;
      })
    );
    $('#clear-pins')?.addEventListener('click', () => {
      D.pins = {};
      paint();
    });
    $('#spin').addEventListener('click', spin);
    if (!cur) return;
    $('#tags').addEventListener('change', (e) => {
      D.showTags = e.target.checked;
      paint();
    });
    $('#undo').addEventListener('click', () => {
      D.current = D.undo.pop();
      D.sel = null;
      paint();
    });
    $('#alts').addEventListener('click', showAlternatives);
    $('#copy-wa').addEventListener('click', () => copyText(whatsappText({ game_name: st.settings.game_name, date: st.round.game_date, teams: teamObjs.map((t) => ({ color: t.color, players: t.players.map(name), count: t.players.length })) })));
    $('#publish').addEventListener('click', publish);
    $('#feedback').addEventListener('click', () => feedbackForm(st, D, name, colors));
    setupTeamEditing();
  };

  const setManual = async (teams) => {
    D.undo.push(D.current);
    D.current = { id: null, parent: D.current.id || D.current.parent, teams, label: '…', total: 0, breakdown: {} };
    paint();
    const ev = await run(() => api('evaluate', { round_id: st.round.id, teams }));
    if (ev && D.current.teams === teams) {
      Object.assign(D.current, { label: ev.label, total: ev.total, breakdown: ev.breakdown });
      paint();
    }
  };

  const setupTeamEditing = () => {
    const lists = $$('[data-list]');
    if (window.Sortable) {
      lists.forEach((ol) =>
        Sortable.create(ol, {
          group: 'teams',
          animation: 120,
          delay: 120,
          delayOnTouchOnly: true,
          onEnd: () => {
            const teams = $$('[data-list]').map((l) => $$('li', l).map((li) => li.dataset.id));
            const sz = teams.map((t) => t.length);
            if (Math.max(...sz) - Math.min(...sz) > 1) toast('Atenção: diferença maior que 1 jogador. Ajuste antes de publicar.', true);
            setManual(teams);
          },
        })
      );
    }
    $$('[data-list] li').forEach((li) => {
      if (li.dataset.id === D.sel) li.classList.add('sel');
      li.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = li.dataset.id;
        if (!D.sel) {
          D.sel = id;
          li.classList.add('sel');
          return;
        }
        const a = D.sel;
        D.sel = null;
        if (a === id) return li.classList.remove('sel');
        const teams = D.current.teams.map((t) => [...t]);
        const ta = teams.findIndex((t) => t.includes(a));
        const tb = teams.findIndex((t) => t.includes(id));
        if (ta < 0 || tb < 0 || ta === tb) return paint();
        teams[ta][teams[ta].indexOf(a)] = id;
        teams[tb][teams[tb].indexOf(id)] = a;
        setManual(teams);
      });
    });
    // com um jogador selecionado, tocar no cabeçalho de outro time move o jogador para lá
    $$('[data-team-head]').forEach((h) =>
      h.addEventListener('click', () => {
        if (!D.sel) return;
        const a = D.sel;
        D.sel = null;
        const to = Number(h.dataset.teamHead);
        const teams = D.current.teams.map((t) => [...t]);
        const from = teams.findIndex((t) => t.includes(a));
        if (from === to) return paint();
        teams[from].splice(teams[from].indexOf(a), 1);
        teams[to].push(a);
        const sz = teams.map((t) => t.length);
        if (Math.max(...sz) - Math.min(...sz) > 1) {
          toast('Mover deixaria diferença maior que 1 jogador. Use troca.', true);
          return paint();
        }
        setManual(teams);
      })
    );
  };

  const spin = async () => {
    const btn = $('#spin');
    btn.disabled = true;
    btn.innerHTML = `<span class="spinning-ball">${ICONS.ball}</span> Sorteando…`;
    const present = st.present.map((p) => p.name);
    $('#result').innerHTML = `<div class="spinning">${teamsHtml(
      Array.from({ length: D.teamCount }, (_, i) => ({ color: colors[i] || `Time ${i + 1}`, players: present.slice(0, Math.ceil(present.length / D.teamCount)) }))
    )}</div>`;
    const lis = $$('#result li');
    const shuffle = setInterval(() => lis.forEach((li) => (li.textContent = present[Math.floor(Math.random() * present.length)])), 90);
    const [r] = await Promise.all([run(() => api('draw', { round_id: st.round.id, team_count: D.teamCount, pins: D.pins })), new Promise((ok) => setTimeout(ok, 1100))]);
    clearInterval(shuffle);
    if (r) {
      if (D.current) D.undo.push(D.current);
      D.current = { id: r.result.id, teams: r.result.teams, label: r.result.label, total: r.result.total, breakdown: r.result.breakdown };
      D.alternatives = r.alternatives.map((a) => ({ id: a.id, teams: a.teams, label: a.label, total: a.total, breakdown: a.breakdown }));
      toast(`${r.evaluated} combinações avaliadas`);
    }
    paint();
  };

  const showAlternatives = () => {
    const body = modal(
      'Comparar alternativas',
      [D.current, ...D.alternatives]
        .map(
          (a, k) => `<div class="card stack"><div class="row between"><b>${k === 0 ? 'Atual' : `Alternativa ${k}`}</b><span class="badge">${esc(a.label)} · ${Number(a.total).toFixed(1)}</span></div>
        ${teamsHtml(a.teams.map((t, i) => ({ color: colors[i], players: t })), { names: name })}
        ${k ? `<button class="btn block" data-use="${k}">Usar esta</button>` : ''}</div>`
        )
        .join(''),
      { wide: true }
    );
    $$('[data-use]', body).forEach((b) =>
      b.addEventListener('click', () => {
        const k = Number(b.dataset.use) - 1;
        const chosen = D.alternatives[k];
        D.alternatives.splice(k, 1, D.current);
        D.undo.push(D.current);
        D.current = chosen;
        closeModal();
        paint();
      })
    );
  };

  const publish = async () => {
    if (D.current.approved) return toast('Esta formação já está publicada.');
    const r = await run(() => api('publish', D.current.id ? { round_id: st.round.id, draw_id: D.current.id } : { round_id: st.round.id, draw_id: D.current.parent || null, teams: D.current.teams }), 'Escalação publicada');
    if (r) {
      D.current = { ...D.current, id: r.draw_id, approved: true };
      st.round.status = 'publicada';
      S.dash = null;
      paint();
    }
  };

  paint();
}

async function ensureSavedDraw(st, D) {
  if (D.current.id) return D.current.id;
  const r = await api('saveManual', { round_id: st.round.id, teams: D.current.teams, parent_draw_id: D.current.parent || null });
  D.current.id = r.id;
  return r.id;
}

function feedbackForm(st, D, name, colors) {
  const teams = D.current.teams;
  const all = teams.flat();
  const fb = { rating: null, stronger_team: null, weaker_team: null, swap: [], bad: [], misclassified: [], shelf: [], notes: '' };
  const body = modal('Avaliar sorteio', '');
  const pick = (key, label, max) => `<div><div class="muted small" style="font-weight:600;margin-bottom:4px">${label}</div><div class="chips">${all
    .map((id) => `<button class="chip ${fb[key].includes(id) ? 'on' : ''}" data-pick="${key}|${id}|${max}">${esc(name(id))}</button>`)
    .join('')}</div></div>`;
  const paint = () => {
    body.innerHTML = `
      <div class="seg">${[
        ['equilibrado', 'Equilibrado'],
        ['parcial', 'Parcialmente'],
        ['desequilibrado', 'Desequilibrado'],
      ]
        .map(([k, v]) => `<button class="${fb.rating === k ? 'on' : ''}" data-rating="${k}">${v}</button>`)
        .join('')}</div>
      ${
        fb.rating === 'desequilibrado' || fb.rating === 'parcial'
          ? `<div class="form-grid two">
          <label class="field"><span>Time mais forte</span><select id="strong"><option value="">—</option>${teams.map((_, i) => `<option value="${i}" ${fb.stronger_team === i ? 'selected' : ''}>${esc(colors[i])}</option>`).join('')}</select></label>
          <label class="field"><span>Time mais fraco</span><select id="weak"><option value="">—</option>${teams.map((_, i) => `<option value="${i}" ${fb.weaker_team === i ? 'selected' : ''}>${esc(colors[i])}</option>`).join('')}</select></label>
        </div>
        ${pick('swap', 'Dois jogadores que deveriam ser trocados', 2)}
        ${pick('bad', 'Combinação inadequada (jogadores que não deveriam jogar juntos)', 4)}
        ${pick('misclassified', 'Jogadores classificados incorretamente', 10)}
        <div class="stack"><div class="muted small" style="font-weight:600">Sugestão de mudança de prateleira</div>
          ${fb.shelf.map((s, k) => `<div class="row small">• ${esc(name(s.player_id))} → ${esc(shelfName(s.shelf_id))} ${s.tier ? `(${esc(TIER_LABEL[s.tier])})` : ''} <button class="btn sm ghost danger" data-rmshelf="${k}">remover</button></div>`).join('')}
          <div class="row"><select id="sp" class="grow"><option value="">Jogador</option>${all.map((id) => `<option value="${id}">${esc(name(id))}</option>`).join('')}</select>
          <select id="ss" class="grow">${S.admin.shelves.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
          <select id="st" class="grow"><option value="">Nível</option>${Object.entries(TIER_LABEL).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
          <button class="btn sm" id="addshelf">Adicionar</button></div></div>`
          : ''
      }
      <label class="field"><span>Observações</span><textarea id="notes">${esc(fb.notes)}</textarea></label>
      <p class="muted small">As correções ficam registradas e geram sugestões em Ajustes → Aprendizado. Nenhuma classificação muda sozinha.</p>
      <button class="btn primary block" id="send" ${fb.rating ? '' : 'disabled'}>Salvar avaliação</button>`;
    $$('[data-rating]', body).forEach((b) =>
      b.addEventListener('click', () => {
        fb.rating = b.dataset.rating;
        paint();
      })
    );
    $('#strong', body)?.addEventListener('change', (e) => (fb.stronger_team = e.target.value === '' ? null : Number(e.target.value)));
    $('#weak', body)?.addEventListener('change', (e) => (fb.weaker_team = e.target.value === '' ? null : Number(e.target.value)));
    $('#notes', body).addEventListener('input', (e) => (fb.notes = e.target.value));
    $$('[data-pick]', body).forEach((b) =>
      b.addEventListener('click', () => {
        const [key, id, max] = b.dataset.pick.split('|');
        if (fb[key].includes(id)) fb[key] = fb[key].filter((x) => x !== id);
        else if (fb[key].length < Number(max)) fb[key].push(id);
        paint();
      })
    );
    $$('[data-rmshelf]', body).forEach((b) =>
      b.addEventListener('click', () => {
        fb.shelf.splice(Number(b.dataset.rmshelf), 1);
        paint();
      })
    );
    $('#addshelf', body)?.addEventListener('click', () => {
      const pid = $('#sp', body).value;
      if (!pid) return;
      fb.shelf.push({ player_id: pid, shelf_id: $('#ss', body).value, tier: $('#st', body).value || null });
      paint();
    });
    $('#send', body).addEventListener('click', async () => {
      const ok = await run(async () => {
        const draw_id = await ensureSavedDraw(st, D);
        return api('saveFeedback', {
          draw_id,
          rating: fb.rating,
          stronger_team: fb.stronger_team,
          weaker_team: fb.weaker_team,
          swap_pairs: fb.swap.length === 2 ? [fb.swap] : [],
          bad_combinations: fb.bad.length >= 2 ? [fb.bad] : [],
          misclassified: fb.misclassified,
          shelf_suggestions: fb.shelf,
          notes: fb.notes,
        });
      }, 'Avaliação registrada');
      if (ok) closeModal();
    });
  };
  paint();
}

// ---------- admin: jogadores ----------
async function viewPlayers() {
  await loadAdmin(true);
  let q = '';
  let f = 'todos';
  const FILTERS = [
    ['todos', 'Todos'],
    ['pendentes', 'Pendentes'],
    ['provisorios', 'Provisórios'],
    ['nao', 'Não classificados'],
    ['goleiros', 'Goleiros'],
    ['inativos', 'Inativos'],
  ];
  const match = (p) =>
    ({
      todos: p.active,
      pendentes: p.approval_status === 'pendente',
      provisorios: p.active && p.classification_status === 'provisoria',
      nao: p.active && p.classification_status === 'nao_classificado',
      goleiros: p.is_goalkeeper,
      inativos: !p.active,
    })[f];
  const paint = () => {
    const list = S.admin.players.filter((p) => match(p) && (!q || norm(p.full_name + ' ' + (p.nickname || '') + ' ' + (p.aliases || []).join(' ')).includes(norm(q))));
    render(
      adminShell(
        'jogadores',
        `<div class="row"><input type="search" id="q" class="grow" placeholder="Buscar" value="${esc(q)}" /><a class="btn primary" href="#/cadastro">+ Novo</a></div>
      <div class="chips">${FILTERS.map(([k, v]) => `<button class="chip ${f === k ? 'on' : ''}" data-f="${k}">${v}</button>`).join('')}</div>
      <div class="list">${list
        .map(
          (p) => `<button class="item" style="text-align:left;cursor:pointer" data-edit="${p.id}">
          <div class="avatar">${esc(initials(p.name))}</div>
          <div class="grow"><div class="name">${esc(p.name)} ${p.nickname ? `<span class="muted small">${esc(p.full_name)}</span>` : ''}</div>
          <div class="muted small">${p.is_goalkeeper ? 'Goleiro' : esc(shelfName(p.shelf_id))}${p.tier ? ' · ' + esc(TIER_LABEL[p.tier]) : ''}</div></div>
          ${p.approval_status === 'pendente' ? '<span class="badge warn">pendente</span>' : ''}
          ${p.classification_status !== 'validada' ? `<span class="badge ${p.classification_status === 'nao_classificado' ? 'danger' : ''}">${esc(STATUS_LABEL[p.classification_status])}</span>` : ''}
          ${!p.active ? '<span class="badge">inativo</span>' : ''}
        </button>`
        )
        .join('') || '<div class="empty">Nada aqui.</div>'}</div>`
      )
    );
    const qi = $('#q');
    qi.addEventListener('input', () => {
      q = qi.value;
      paint();
      const n = $('#q');
      n.focus();
      n.setSelectionRange(n.value.length, n.value.length);
    });
    $$('[data-f]').forEach((b) =>
      b.addEventListener('click', () => {
        f = b.dataset.f;
        paint();
      })
    );
    $$('[data-edit]').forEach((b) => b.addEventListener('click', () => editPlayer(b.dataset.edit, paint)));
  };
  paint();
}

function editPlayer(id, after) {
  const p = structuredClone(S.admin.players.find((x) => x.id === id));
  const attrs = S.admin.settings.attributes || [];
  const body = modal(p.full_name, '');
  body.innerHTML = `
    <div class="form-grid two">
      <label class="field"><span>Nome completo</span><input type="text" id="e-name" value="${esc(p.full_name)}" /></label>
      <label class="field"><span>Apelido</span><input type="text" id="e-nick" value="${esc(p.nickname || '')}" /></label>
      <label class="field"><span>Também conhecido como (separe por vírgula)</span><input type="text" id="e-alias" value="${esc((p.aliases || []).join(', '))}" /></label>
      <label class="field"><span>Categoria</span><select id="e-cat">${Object.entries(CATEGORY_LABEL).map(([k, v]) => `<option value="${k}" ${p.category === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="field"><span>Prateleira</span><select id="e-shelf"><option value="">Sem prateleira</option>${S.admin.shelves.map((s) => `<option value="${s.id}" ${p.shelf_id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Qualidade relativa na prateleira</span><select id="e-tier"><option value="">Não definida</option>${Object.entries(TIER_LABEL).map(([k, v]) => `<option value="${k}" ${p.tier === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="field"><span>Status da classificação</span><select id="e-status">${Object.entries(STATUS_LABEL).map(([k, v]) => `<option value="${k}" ${p.classification_status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="field"><span>Posições (separe por vírgula: GOL, ZAG, LAT, VOL, MEI, ATA)</span><input type="text" id="e-pos" value="${esc((p.positions || []).join(', '))}" /></label>
    </div>
    <div class="row"><label class="check"><input type="checkbox" id="e-gk" ${p.is_goalkeeper ? 'checked' : ''}/> Goleiro</label>
    <label class="check"><input type="checkbox" id="e-active" ${p.active ? 'checked' : ''}/> Ativo</label>
    <label class="check"><input type="checkbox" id="e-approved" ${p.approval_status === 'aprovado' ? 'checked' : ''}/> Cadastro aprovado</label></div>
    ${
      attrs.length
        ? `<div class="card flat stack"><h3>Atributos (privados)</h3><div class="form-grid two">${attrs
            .map(
              (a) => `<label class="field"><span>${esc(a.label)} (${a.min}–${a.max})</span><input type="number" data-attr="${esc(a.key)}" min="${a.min}" max="${a.max}" step="1" value="${esc(p.attributes?.[a.key] ?? '')}" /></label>`
            )
            .join('')}</div></div>`
        : ''
    }
    <label class="field"><span>Características complementares (separe por vírgula)</span><input type="text" id="e-traits" value="${esc((p.traits || []).join(', '))}" placeholder="ex.: finalizador, marcador, organiza o jogo" /></label>
    <label class="field"><span>Observações técnicas privadas</span><textarea id="e-notes">${esc(p.private_notes || '')}</textarea></label>
    <div class="btn-grid"><button class="btn" id="e-compare">Comparar com…</button><button class="btn primary" id="e-save">Salvar</button></div>`;
  const list = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
  $('#e-save', body).addEventListener('click', async () => {
    const attributes = {};
    $$('[data-attr]', body).forEach((i) => (attributes[i.dataset.attr] = i.value === '' ? null : Number(i.value)));
    const ok = await run(
      () =>
        api('savePlayer', {
          id,
          full_name: $('#e-name', body).value,
          nickname: $('#e-nick', body).value,
          aliases: list($('#e-alias', body).value),
          category: $('#e-cat', body).value,
          shelf_id: $('#e-shelf', body).value || null,
          tier: $('#e-tier', body).value || null,
          classification_status: $('#e-status', body).value,
          positions: list($('#e-pos', body).value.toUpperCase()),
          is_goalkeeper: $('#e-gk', body).checked,
          active: $('#e-active', body).checked,
          approval_status: $('#e-approved', body).checked ? 'aprovado' : 'pendente',
          traits: list($('#e-traits', body).value),
          private_notes: $('#e-notes', body).value,
          attributes,
        }),
      'Jogador salvo'
    );
    if (ok) {
      closeModal();
      await loadAdmin(true);
      S.dash = null;
      after?.();
    }
  });
  $('#e-compare', body).addEventListener('click', () => pickCompare([id]));
}

function pickCompare(initial = []) {
  const sel = new Set(initial);
  const body = modal('Comparar jogadores', '');
  let q = '';
  const paint = () => {
    const opts = S.admin.players.filter((p) => p.active && (!q || norm(p.name).includes(norm(q))));
    body.innerHTML = `<p class="muted small">Escolha de 2 a 4 jogadores.</p><input type="search" id="cq" placeholder="Buscar" value="${esc(q)}" />
      <div class="chips">${opts.map((p) => `<button class="chip ${sel.has(p.id) ? 'on' : ''}" data-c="${p.id}">${esc(p.name)}</button>`).join('')}</div>
      <button class="btn primary block" id="go" ${sel.size >= 2 ? '' : 'disabled'}>Comparar (${sel.size})</button>`;
    const cq = $('#cq', body);
    cq.addEventListener('input', () => {
      q = cq.value;
      paint();
      const n = $('#cq', body);
      n.focus();
      n.setSelectionRange(n.value.length, n.value.length);
    });
    $$('[data-c]', body).forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.dataset.c;
        sel.has(id) ? sel.delete(id) : sel.size < 4 && sel.add(id);
        paint();
      })
    );
    $('#go', body).addEventListener('click', async () => {
      const r = await run(() => api('comparePlayers', { ids: [...sel] }));
      if (!r) return;
      const nm = (id) => r.players.find((p) => p.id === id)?.name;
      const attrs = S.admin.settings.attributes || [];
      body.innerHTML = `<div class="compare">${r.players
        .map(
          (p) => `<div class="card stack"><h3>${esc(p.name)}</h3><div class="kv small">
          <span class="muted">Prateleira</span><span>${esc(p.is_goalkeeper ? 'Goleiro' : p.shelf?.name || 'Sem prateleira')}</span>
          <span class="muted">Nível</span><span>${esc(TIER_LABEL[p.tier] || '—')}</span>
          <span class="muted">Status</span><span>${esc(STATUS_LABEL[p.classification_status])}</span>
          <span class="muted">Posições</span><span>${esc((p.positions || []).join(', ') || '—')}</span>
          ${attrs.map((a) => `<span class="muted">${esc(a.label)}</span><span>${esc(p.attributes?.[a.key] ?? '—')}</span>`).join('')}
          <span class="muted">Características</span><span>${esc((p.traits || []).join(', ') || '—')}</span>
          <span class="muted">Jogos aprovados</span><span>${p.games}</span>
          <span class="muted">No time + forte</span><span>${p.in_stronger_team}</span>
          <span class="muted">No time + fraco</span><span>${p.in_weaker_team}</span>
        </div>${p.private_notes ? `<p class="small muted">${esc(p.private_notes)}</p>` : ''}</div>`
        )
        .join('')}</div>
        <div class="card stack"><h3>Jogaram juntos</h3>${r.together.map((t) => `<div class="small">${esc(nm(t.a))} + ${esc(nm(t.b))}: <b>${t.together}</b> de ${t.both_present} jogos com os dois presentes</div>`).join('')}</div>`;
    });
  };
  paint();
}

// ---------- admin: prateleiras ----------
async function viewShelves() {
  await loadAdmin(true);
  const A = S.admin;
  const playersIn = (sid) => A.players.filter((p) => p.active && !p.is_goalkeeper && (p.shelf_id || null) === sid).sort((a, b) => a.sort_order - b.sort_order || a.full_name.localeCompare(b.full_name));
  const chip = (p) =>
    `<li data-id="${p.id}"><span class="t t-${p.tier || 'none'}" title="${esc(TIER_LABEL[p.tier] || 'Sem nível')}">${p.tier ? TIER_SHORT[p.tier] : '?'}</span><span class="grow">${esc(p.name)}</span>${
      p.classification_status === 'provisoria' ? '<span class="badge warn">prov.</span>' : ''
    }${p.approval_status === 'pendente' ? '<span class="badge warn">novo</span>' : ''}</li>`;
  const sugg = A.suggestions;
  render(
    adminShell(
      'prateleiras',
      `${
        sugg.length
          ? `<section class="card stack"><h2>Cadastros e sugestões pendentes (${sugg.length})</h2>${sugg
              .map((s) => {
                const p = A.players.find((x) => x.id === s.player_id);
                return `<div class="card flat stack" style="padding:12px"><div class="row between"><b>${esc(s.full_name)}</b><span class="badge ${s.confidence === 'alta' ? 'ok' : s.confidence === 'nenhuma' ? 'danger' : 'warn'}">confiança ${esc(s.confidence)}</span></div>
              <div class="small">Sugestão: <b>${esc(s.suggested_shelf_id ? shelfName(s.suggested_shelf_id) : 'Não classificado')}</b>${s.suggested_tier ? ' · ' + esc(TIER_LABEL[s.suggested_tier]) : ''} <span class="muted">(${esc(s.source)})</span></div>
              ${s.comparisons.length ? `<div class="small muted">${s.comparisons.map((c) => `${esc(A.players.find((x) => x.id === c.player_id)?.name || '?')}: ${esc(c.relation)}`).join(' · ')}</div>` : ''}
              ${(s.notes || []).map((n) => `<div class="small muted">• ${esc(n)}</div>`).join('')}
              <div class="row"><button class="btn sm primary" data-acc="${s.id}|1">Aceitar e validar</button><button class="btn sm" data-acc="${s.id}|0">Aceitar provisória</button>
              <button class="btn sm" data-adj="${p?.id}">Ajustar</button><button class="btn sm ghost danger" data-rej="${s.id}">Rejeitar sugestão</button></div></div>`;
              })
              .join('')}</section>`
          : ''
      }
      <div class="row between"><h2>Prateleiras</h2><div class="row"><button class="btn sm" id="cmp">Comparar</button><button class="btn sm primary" id="new-shelf">+ Prateleira</button></div></div>
      <p class="muted small">Arraste para mover jogadores (segure um instante no celular). Toque no jogador para definir nível, notas e atributos. ▲ ref. superior · ● intermediário · ▼ ref. inferior · ? sem nível. Prateleiras agrupam equivalentes; o peso de cada uma é calibrável.</p>
      <div class="shelves">${A.shelves
        .map(
          (s, i) => `<div class="shelf" data-shelf="${s.id}"><div class="shelf-head"><b class="grow">${esc(s.name)}</b><span class="badge" title="Peso técnico usado no equilíbrio">peso ${esc(s.weight)}</span>
        <button class="icon-btn" data-up="${i}" aria-label="Subir" ${i ? '' : 'disabled'}>↑</button><button class="icon-btn" data-editshelf="${s.id}" aria-label="Editar">✎</button></div>
        <ul data-col="${s.id}">${playersIn(s.id).map(chip).join('')}</ul></div>`
        )
        .join('')}
        <div class="shelf"><div class="shelf-head"><b class="grow">Sem prateleira</b><span class="badge danger">não classificados</span></div><ul data-col="">${playersIn(null).map(chip).join('')}</ul></div>
        <div class="shelf"><div class="shelf-head"><b class="grow">Goleiros</b><span class="badge">critério próprio</span></div><ul>${A.players
          .filter((p) => p.active && p.is_goalkeeper)
          .map((p) => `<li data-id="${p.id}" data-gk><span class="t t-intermediario">G</span>${esc(p.name)}</li>`)
          .join('')}</ul></div>
      </div>`
    )
  );
  const save = async () => {
    const columns = $$('[data-col]').map((ul) => ({ shelf_id: ul.dataset.col || null, player_ids: $$('li', ul).map((li) => li.dataset.id) }));
    await run(() => api('arrangeShelves', { columns }), 'Prateleiras salvas');
    await loadAdmin(true);
  };
  if (window.Sortable) $$('[data-col]').forEach((ul) => Sortable.create(ul, { group: 'shelves', animation: 120, delay: 150, delayOnTouchOnly: true, onEnd: save }));
  $$('.shelf li').forEach((li) => li.addEventListener('click', () => editPlayer(li.dataset.id, viewShelves)));
  $$('[data-acc]').forEach((b) =>
    b.addEventListener('click', async () => {
      const [id, v] = b.dataset.acc.split('|');
      if (await run(() => api('resolveSuggestion', { id, accept: true, validate: v === '1' }), 'Classificação aplicada')) viewShelves();
    })
  );
  $$('[data-rej]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (await run(() => api('resolveSuggestion', { id: b.dataset.rej, accept: false }), 'Sugestão rejeitada')) viewShelves();
    })
  );
  $$('[data-adj]').forEach((b) => b.addEventListener('click', () => editPlayer(b.dataset.adj, viewShelves)));
  $('#cmp').addEventListener('click', () => pickCompare());
  $$('[data-up]').forEach((b) =>
    b.addEventListener('click', async () => {
      const i = Number(b.dataset.up);
      const ids = A.shelves.map((s) => s.id);
      [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
      if (await run(() => api('reorderShelves', { ids }))) viewShelves();
    })
  );
  const shelfModal = (s) => {
    const body = modal(s ? 'Editar prateleira' : 'Nova prateleira', `
      <label class="field"><span>Nome</span><input type="text" id="s-name" value="${esc(s?.name || '')}" /></label>
      <label class="field"><span>Peso técnico (calibração)</span><input type="number" step="0.1" id="s-w" value="${esc(s?.weight ?? 3)}" /></label>
      <p class="muted small">O peso só é usado para estimar o equilíbrio de força entre os times. Ajuste quando os sorteios indicarem que uma prateleira vale mais ou menos do que parece.</p>
      <label class="field"><span>Notas</span><textarea id="s-notes">${esc(s?.notes || '')}</textarea></label>
      <div class="btn-grid">${s ? '<button class="btn danger" id="s-del">Excluir</button>' : '<span></span>'}<button class="btn primary" id="s-save">Salvar</button></div>`);
    $('#s-save', body).addEventListener('click', async () => {
      if (await run(() => api('saveShelf', { id: s?.id, name: $('#s-name', body).value, weight: $('#s-w', body).value, notes: $('#s-notes', body).value }), 'Prateleira salva')) {
        closeModal();
        viewShelves();
      }
    });
    $('#s-del', body)?.addEventListener('click', async () => {
      if (await run(() => api('deleteShelf', { id: s.id }), 'Prateleira excluída')) {
        closeModal();
        viewShelves();
      }
    });
  };
  $('#new-shelf').addEventListener('click', () => shelfModal(null));
  $$('[data-editshelf]').forEach((b) => b.addEventListener('click', () => shelfModal(A.shelves.find((s) => s.id === b.dataset.editshelf))));
}

// ---------- admin: histórico ----------
async function viewHistory() {
  await loadAdmin();
  const [h, ps] = await Promise.all([api('history'), api('pairStats', {})]);
  const nm = (id) => S.admin.players.find((p) => p.id === id)?.name || '?';
  const opts = S.admin.players.filter((p) => p.active).map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  render(
    adminShell(
      'historico',
      `<section class="card stack"><div class="row between"><h2>Rodadas</h2><button class="btn sm" id="new-round">+ Rodada</button></div>
      <table class="simple"><thead><tr><th>Data</th><th>Presentes</th><th>Sorteios</th><th>Avaliação</th></tr></thead><tbody>
      ${h.rounds
        .map(
          (r) => `<tr data-round="${r.id}" style="cursor:pointer"><td><b>${esc(fmtDate(r.game_date))}</b><div class="muted small">${esc(r.status)}</div></td><td>${r.present}</td><td>${r.draws}${r.manual ? ` <span class="muted small">(${r.manual} manuais)</span>` : ''}</td><td>${esc(r.ratings.join(', ') || '—')}</td></tr>`
        )
        .join('')}</tbody></table></section>
      <section class="card stack"><h2>Quantas vezes jogaram juntos</h2>
        <div class="row"><select id="pa" class="grow">${opts}</select><select id="pb" class="grow">${opts}</select><button class="btn" id="pgo">Ver</button></div>
        <div id="pres"></div>
        <details><summary>Duplas mais frequentes (${ps.total_rounds} rodadas aprovadas)</summary>
        ${ps.top.map((t) => `<div class="small">${esc(nm(t.a))} + ${esc(nm(t.b))}: <b>${t.together}</b></div>`).join('')}</details>
      </section>`
    )
  );
  $('#pgo').addEventListener('click', async () => {
    const a = $('#pa').value;
    const b = $('#pb').value;
    if (a === b) return toast('Escolha dois jogadores diferentes.', true);
    const r = await run(() => api('pairStats', { a, b }));
    if (r) $('#pres').innerHTML = `<div class="alert">${esc(nm(a))} e ${esc(nm(b))} jogaram no mesmo time <b>${r.pair.together}</b> vezes, em ${r.pair.both_present} rodadas em que os dois estavam.</div>`;
  });
  $('#new-round').addEventListener('click', () => {
    const body = modal('Nova rodada', `<label class="field"><span>Data</span><input type="date" id="rd" /></label><label class="field"><span>Times</span><input type="number" id="rt" min="2" max="6" value="3" /></label><button class="btn primary block" id="rs">Criar</button>`);
    $('#rs', body).addEventListener('click', async () => {
      if (await run(() => api('createRound', { game_date: $('#rd', body).value, team_count: Number($('#rt', body).value) }), 'Rodada criada')) {
        closeModal();
        viewHistory();
      }
    });
  });
  $$('[data-round]').forEach((tr) =>
    tr.addEventListener('click', async () => {
      const d = await run(() => api('roundDetail', { round_id: tr.dataset.round }));
      if (!d) return;
      const n = (id) => d.names[id] || '?';
      const approved = d.draws.find((x) => x.is_approved);
      const colors = S.admin.settings.team_colors;
      const body = modal(
        `Rodada ${fmtDate(d.round.game_date)}`,
        `<div class="card stack"><h3>Presentes (${d.present.length})</h3><div class="present-names">${d.present.map((p) => `<span>${esc(p.name)}</span>`).join('')}</div></div>
        ${approved ? `<div class="stack"><h3>Formação aprovada</h3>${teamsHtml(approved.teams.map((t, i) => ({ color: colors[i], players: t })), { names: n })}</div>` : '<div class="card muted">Nenhuma formação aprovada.</div>'}
        <div class="card stack"><h3>Formações geradas e alterações (${d.draws.length})</h3>${d.draws
          .map((x) => `<div class="small">${esc(new Date(x.created_at).toLocaleString('pt-BR'))} · <b>${esc(x.kind)}</b>${x.label ? ' · ' + esc(x.label) : ''}${x.is_approved ? ' · <span class="badge ok">aprovada</span>' : ''}</div>`)
          .join('')}</div>
        <div class="card stack"><h3>Feedback</h3>${
          d.feedback
            .map(
              (f) => `<div class="small"><b>${esc(f.rating)}</b>${f.stronger_team != null ? ` · mais forte: ${esc(colors[f.stronger_team])}` : ''}${f.weaker_team != null ? ` · mais fraco: ${esc(colors[f.weaker_team])}` : ''}
          ${f.misclassified.length ? `<div>Classificação a revisar: ${f.misclassified.map((id) => esc(n(id))).join(', ')}</div>` : ''}
          ${f.notes ? `<div class="muted">${esc(f.notes)}</div>` : ''}</div>`
            )
            .join('') || '<span class="muted small">Sem avaliações.</span>'
        }</div>`,
        { wide: true }
      );
      void body;
    })
  );
}

// ---------- admin: ajustes ----------
const WEIGHT_HELP = {
  shelf: 'Espalhar jogadores da mesma prateleira',
  tier: 'Espalhar referências superiores e inferiores',
  strength: 'Equilíbrio de força estimada (pesos das prateleiras)',
  goalkeeper: 'Espalhar goleiros',
  groups: 'Respeitar regras de grupos',
  repetition: 'Evitar repetir duplas das últimas rodadas',
  bad_combos: 'Evitar formações já avaliadas como desequilibradas',
  positions: 'Espalhar posições preferenciais',
  attributes: 'Equilibrar atributos (idade, velocidade, técnica)',
};
async function viewSettings() {
  await loadAdmin(true);
  const [keys, learn, st] = await Promise.all([api('listKeys'), api('learning'), api('roundState')]);
  const s = S.admin.settings;
  const nm = (id) => S.admin.players.find((p) => p.id === id)?.name || '?';
  render(
    adminShell(
      'ajustes',
      `<section class="card stack"><h2>Rodada atual</h2>
        <div class="form-grid two"><label class="field"><span>Data</span><input type="date" id="r-date" value="${esc(st.round.game_date)}" /></label>
        <label class="field"><span>Status</span><select id="r-status">${['aberta', 'sorteada', 'publicada', 'encerrada'].map((x) => `<option ${st.round.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label></div>
        <p class="muted small">Encerrar a rodada faz o app abrir automaticamente a do próximo ${esc(WEEKDAYS[s.game_weekday])}. O cadastro dos jogadores é mantido.</p>
        <button class="btn" id="r-save">Salvar rodada</button></section>

      <section class="card stack"><h2>Pesos do sorteio</h2>
        <p class="muted small">Quanto maior o peso, mais o critério influencia. 0 desliga.</p>
        <div class="form-grid two">${Object.entries(s.weights)
          .map(([k, v]) => `<label class="field"><span>${esc(WEIGHT_HELP[k] || k)}</span><input type="number" step="0.1" min="0" data-w="${k}" value="${esc(v)}" /></label>`)
          .join('')}
          <label class="field"><span>Compensação do time com 1 a menos (em jogadores médios)</span><input type="number" step="0.1" id="s-comp" value="${esc(s.size_compensation)}" /></label>
          <label class="field"><span>Diferença entre referência superior/inferior e intermediário</span><input type="number" step="0.05" id="s-tier" value="${esc(s.tier_offset)}" /></label>
          <label class="field"><span>Força do goleiro (vazio = média)</span><input type="number" step="0.1" id="s-gk" value="${esc(s.goalkeeper_strength ?? '')}" /></label>
          <label class="field"><span>Combinações por sorteio (máx. 5000)</span><input type="number" id="s-max" value="${esc(s.max_candidates)}" /></label>
          <label class="field"><span>Rodadas consideradas para diversificar</span><input type="number" id="s-rep" value="${esc(s.repetition_rounds)}" /></label>
          <label class="field"><span>Dia do futebol</span><select id="s-wd">${WEEKDAYS.map((w, i) => `<option value="${i}" ${s.game_weekday === i ? 'selected' : ''}>${w}</option>`).join('')}</select></label>
          <label class="field"><span>Vagas de linha (goleiros à parte; 0 = sem limite)</span><input type="number" min="0" id="s-maxf" value="${esc(s.max_field_players ?? 21)}" /></label>
          <label class="field"><span>Times por padrão</span><input type="number" min="2" max="6" id="s-tc" value="${esc(s.default_team_count)}" /></label>
          <label class="field"><span>Cores dos coletes (em ordem, separe por vírgula)</span><input type="text" id="s-colors" value="${esc(s.team_colors.join(', '))}" /></label>
        </div>
        <h3>Atributos para equilibrar</h3>
        <div id="attrs" class="stack">${s.attributes
          .map(
            (a, i) => `<div class="row" data-attr-row="${i}"><input type="text" class="grow" data-a="label" value="${esc(a.label)}" placeholder="Nome" style="min-width:120px" />
          <input type="number" data-a="min" value="${esc(a.min)}" style="width:80px" title="mínimo" /><input type="number" data-a="max" value="${esc(a.max)}" style="width:80px" title="máximo" />
          <input type="number" step="0.1" data-a="weight" value="${esc(a.weight)}" style="width:80px" title="peso" /><input type="hidden" data-a="key" value="${esc(a.key)}" /></div>`
          )
          .join('')}</div>
        <p class="muted small">Cada linha: nome, valor mínimo, máximo e peso. O sorteio aproxima a média de cada atributo entre os times. Preencha os valores na ficha de cada jogador.</p>
        <button class="btn primary" id="w-save">Salvar pesos</button></section>

      <section class="card stack"><div class="row between"><h2>Regras de grupos</h2><button class="btn sm" id="g-new">+ Regra</button></div>
        ${S.admin.groups
          .map(
            (g) => `<div class="card flat stack" style="padding:12px"><div class="row between"><b>${esc(g.name)}</b><span class="badge ${g.active ? 'ok' : ''}">${g.active ? 'ativa' : 'inativa'}</span></div>
          <div class="small">No máximo <b>${g.max_per_team}</b> por time: ${g.player_ids.map((id) => esc(nm(id))).join(', ')}</div>
          <div class="row"><button class="btn sm" data-g="${g.id}">Editar</button><button class="btn sm ghost danger" data-gdel="${g.id}">Excluir</button></div></div>`
          )
          .join('') || '<div class="muted small">Nenhuma regra.</div>'}
      </section>

      <section class="card stack"><h2>Aprendizado (sugestões supervisionadas)</h2>
        ${learn.notes.map((n) => `<p class="muted small">${esc(n)}</p>`).join('')}
        <h3>Calibração do modelo</h3>
        ${learn.calibration.map((c) => `<div class="small">${esc(fmtDate(c.game_date))}: avaliado <b>${esc(c.rating)}</b>; modelo diz <b>${esc(c.label)}</b> (${c.model.total}) ${c.consistent ? '<span class="badge ok">coerente</span>' : '<span class="badge warn">divergente</span>'}
          <details><summary class="small">detalhes</summary><div class="kv small">${Object.entries(c.model.breakdown).map(([k, v]) => `<span class="muted">${esc(k)}</span><span>${v}</span>`).join('')}</div></details></div>`).join('') || '<div class="muted small">Sem avaliações.</div>'}
        ${learn.player_signals.length ? `<h3>Sinais por jogador</h3>${learn.player_signals.map((x) => `<div class="small"><b>${esc(x.name)}</b>: ${esc(x.hint)} (forte ${x.stronger}, fraco ${x.weaker})</div>`).join('')}` : ''}
        ${learn.misclassified.length ? `<h3>Classificação questionada</h3>${learn.misclassified.map((x) => `<div class="small">${esc(x.name)}: ${x.reports} relato(s) ${x.ready ? '<span class="badge warn">revisar</span>' : ''}</div>`).join('')}` : ''}
        ${learn.shelf_moves.length ? `<h3>Mudanças de prateleira sugeridas</h3>${learn.shelf_moves.map((x) => `<div class="row small">${esc(x.name)} → ${esc(x.shelf)}${x.tier ? ' (' + esc(TIER_LABEL[x.tier]) + ')' : ''}: ${x.reports} relato(s) <button class="btn sm" data-apply-move="${x.player_id}|${x.shelf_id || ''}|${x.tier || ''}">Aplicar</button></div>`).join('')}` : ''}
        ${learn.bad_pairs.length ? `<h3>Combinações inadequadas</h3>${learn.bad_pairs.map((x, i) => `<div class="row small">${x.names.map(esc).join(' + ')}: ${x.reports} relato(s) <button class="btn sm" data-mkgroup="${i}">Criar regra</button></div>`).join('')}` : ''}
        ${learn.swaps.length ? `<h3>Trocas sugeridas</h3>${learn.swaps.map((x) => `<div class="small">${x.names.map(esc).join(' ↔ ')}: ${x.reports}</div>`).join('')}` : ''}
      </section>

      <section class="card stack"><h2>Chaves de acesso</h2>
        ${keys.keys
          .map(
            (k) => `<div class="row between small"><div><b>${esc(k.label || '(sem nome)')}</b> <span class="badge">${k.role === 'admin' ? 'admin' : 'participante'}</span> ${k.active ? `<span class="muted">${k.sessions} sessões</span>` : '<span class="badge danger">revogada</span>'}</div>
          ${k.active ? `<button class="btn sm ghost danger" data-revoke="${k.id}">Revogar</button>` : ''}</div>`
          )
          .join('')}
        <div class="form-grid two"><label class="field"><span>Nova chave</span><input type="text" id="k-key" autocomplete="off" placeholder="mín. 6 caracteres" /></label>
        <label class="field"><span>Nome</span><input type="text" id="k-label" placeholder="ex.: Chave 2027" /></label>
        <label class="field"><span>Permissão</span><select id="k-role"><option value="participant">Participante</option><option value="admin">Administrador</option></select></label></div>
        <p class="muted small">Para trocar a chave: crie a nova e depois revogue a antiga. Revogar derruba todas as sessões abertas com ela.</p>
        <button class="btn" id="k-add">Criar chave</button></section>

      <section class="card"><details><summary>Registro de auditoria</summary><div id="audit" class="small muted">Carregando…</div></details></section>`
    )
  );
  $('#r-save').addEventListener('click', () => run(() => api('updateRound', { round_id: st.round.id, game_date: $('#r-date').value, status: $('#r-status').value }), 'Rodada salva').then(() => (S.dash = null)));
  $('#w-save').addEventListener('click', async () => {
    const weights = {};
    $$('[data-w]').forEach((i) => (weights[i.dataset.w] = Number(i.value)));
    const attributes = $$('[data-attr-row]').map((row) => {
      const g = (k) => $(`[data-a="${k}"]`, row).value;
      return { key: g('key'), label: g('label'), min: Number(g('min')), max: Number(g('max')), weight: Number(g('weight')) };
    });
    await run(
      () =>
        api('saveSettings', {
          settings: {
            weights,
            attributes,
            size_compensation: $('#s-comp').value,
            tier_offset: $('#s-tier').value,
            goalkeeper_strength: $('#s-gk').value,
            max_candidates: $('#s-max').value,
            repetition_rounds: $('#s-rep').value,
            game_weekday: $('#s-wd').value,
            default_team_count: $('#s-tc').value,
            max_field_players: $('#s-maxf').value,
            team_colors: $('#s-colors').value.split(',').map((x) => x.trim()).filter(Boolean),
          },
        }),
      'Pesos salvos'
    );
    viewSettings();
  });
  const groupModal = (g) => {
    const sel = new Set(g?.player_ids || []);
    const body = modal(g ? 'Editar regra' : 'Nova regra', '');
    const paint = () => {
      body.innerHTML = `<label class="field"><span>Nome</span><input type="text" id="g-name" value="${esc(g?.name || '')}" /></label>
        <div class="form-grid two"><label class="field"><span>Máximo por time</span><input type="number" id="g-max" min="0" value="${esc(g?.max_per_team ?? 1)}" /></label>
        <label class="field"><span>Peso</span><input type="number" step="0.1" id="g-w" value="${esc(g?.weight ?? 1)}" /></label></div>
        <label class="check"><input type="checkbox" id="g-active" ${g?.active === false ? '' : 'checked'} /> Ativa</label>
        <div class="chips">${S.admin.players.filter((p) => p.active).map((p) => `<button class="chip ${sel.has(p.id) ? 'on' : ''}" data-gp="${p.id}">${esc(p.name)}</button>`).join('')}</div>
        <button class="btn primary block" id="g-save">Salvar (${sel.size} jogadores)</button>`;
      $$('[data-gp]', body).forEach((b) =>
        b.addEventListener('click', () => {
          g = { ...(g || {}), name: $('#g-name', body).value, max_per_team: $('#g-max', body).value, weight: $('#g-w', body).value, active: $('#g-active', body).checked };
          sel.has(b.dataset.gp) ? sel.delete(b.dataset.gp) : sel.add(b.dataset.gp);
          paint();
        })
      );
      $('#g-save', body).addEventListener('click', async () => {
        if (await run(() => api('saveGroup', { id: g?.id, name: $('#g-name', body).value, max_per_team: $('#g-max', body).value, weight: $('#g-w', body).value, active: $('#g-active', body).checked, player_ids: [...sel] }), 'Regra salva')) {
          closeModal();
          viewSettings();
        }
      });
    };
    paint();
  };
  $('#g-new').addEventListener('click', () => groupModal(null));
  $$('[data-g]').forEach((b) => b.addEventListener('click', () => groupModal(S.admin.groups.find((g) => g.id === b.dataset.g))));
  $$('[data-gdel]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (await run(() => api('deleteGroup', { id: b.dataset.gdel }), 'Regra excluída')) viewSettings();
    })
  );
  $$('[data-mkgroup]').forEach((b) =>
    b.addEventListener('click', () => {
      const x = learn.bad_pairs[Number(b.dataset.mkgroup)];
      groupModal({ name: `Evitar juntos: ${x.names.join(' + ')}`, player_ids: x.player_ids, max_per_team: Math.max(1, x.player_ids.length - 1), weight: 1 });
    })
  );
  $$('[data-apply-move]').forEach((b) =>
    b.addEventListener('click', async () => {
      const [id, shelf, tier] = b.dataset.applyMove.split('|');
      if (await run(() => api('savePlayer', { id, shelf_id: shelf || null, tier: tier || null, classification_status: 'provisoria' }), 'Jogador movido (provisório)')) viewSettings();
    })
  );
  $$('[data-revoke]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (await run(() => api('revokeKey', { id: b.dataset.revoke }), 'Chave revogada')) viewSettings();
    })
  );
  $('#k-add').addEventListener('click', async () => {
    if (await run(() => api('createKey', { key: $('#k-key').value, label: $('#k-label').value, role: $('#k-role').value }), 'Chave criada')) viewSettings();
  });
  $('details:last-of-type summary', $('#audit').closest('details'))?.addEventListener(
    'click',
    async () => {
      const r = await run(() => api('auditLog'));
      if (r) $('#audit').innerHTML = r.entries.map((e) => `<div>${esc(new Date(e.at).toLocaleString('pt-BR'))} · ${esc(e.role || '-')} · <b>${esc(e.action)}</b> ${esc(Object.values(e.details || {}).join(' · '))}</div>`).join('');
    },
    { once: true }
  );
}

// ---------- roteador ----------
async function route() {
  stopPolling();
  closeModal();
  if (!S.token) return viewLogin();
  const h = location.hash.replace(/^#/, '') || '/';
  try {
    if (h.startsWith('/admin') && !isAdmin()) {
      location.hash = '#/';
      return;
    }
    if (h === '/') await viewHome();
    else if (h === '/presenca') await viewPresence();
    else if (h === '/cadastro') await viewRegister();
    else if (h === '/escalacao') await viewLineup();
    else if (h === '/admin/sorteio' || h === '/admin') await viewDraw();
    else if (h === '/admin/jogadores') await viewPlayers();
    else if (h === '/admin/prateleiras') await viewShelves();
    else if (h === '/admin/historico') await viewHistory();
    else if (h === '/admin/ajustes') await viewSettings();
    else location.hash = '#/';
  } catch (e) {
    if (!e.expired) {
      render(shell(`<div class="card empty">Não foi possível carregar. ${esc(e.message)}<br/><br/><button class="btn" onclick="location.reload()">Tentar de novo</button></div>`, ''));
    }
  }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
route();
