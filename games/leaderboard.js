/* Global leaderboards shared by Stack Tower, AR Survival and Grave Mistake (server: workers/ask-log/src/leaderboard.js).
   One player per browser for every game: a random username is assigned the first time it's needed, and the player
   can change it. Scores that can't be sent (offline, server busy) wait in localStorage and go with the next try. */
(() => {
  'use strict';
  const API = '/api/leaderboard';
  const KEY = 'arcade.player', PENDING = 'arcade.pending';
  const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;

  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  let me = load(KEY, null);
  if (!me || !me.id || !me.token) me = null;
  const listeners = new Set();
  const changed = () => listeners.forEach((f) => { try { f(me); } catch {} });

  async function call(path, body) {
    const res = await fetch(API + path, body === undefined ? { cache: 'no-store' } : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    let data = null;
    try { data = await res.json(); } catch {}
    if (!res.ok) { const e = new Error((data && data.message) || `HTTP ${res.status}`); e.status = res.status; e.code = data && data.error; throw e; }
    return data;
  }

  // Several callers (a score and an open board) can ask at once: they share one registration.
  let registering = null;
  function player() {
    if (me) return Promise.resolve(me);
    registering ??= call('/register', {}).then((p) => { me = p; store(KEY, me); changed(); return me; })
      .finally(() => { registering = null; });
    return registering;
  }
  // The server no longer knows this player (e.g. its database was reset): start again with a new one.
  function forget() { me = null; try { localStorage.removeItem(KEY); } catch {} }

  async function rename(name) {
    name = String(name || '').trim();
    if (!NAME_RE.test(name)) throw Object.assign(new Error('Use 3–16 letters, numbers or underscores.'), { code: 'invalid' });
    const p = await player();
    try {
      const r = await call('/name', { id: p.id, token: p.token, name });
      me = { ...me, name: r.name }; store(KEY, me); changed();
      return r.name;
    } catch (e) {
      if (e.status === 401) { forget(); return rename(name); }
      throw e;
    }
  }

  const better = (a, b) => !b || a.score > b.score || (a.score === b.score && a.extra < b.extra);
  async function send(game, entry, retried) {
    const p = await player();
    try {
      return await call('/score', { id: p.id, token: p.token, game, score: entry.score, extra: entry.extra });
    } catch (e) {
      if (e.status === 401 && !retried) { forget(); return send(game, entry, true); }
      throw e;
    }
  }
  /** Records a finished run. Resolves to { rank, improved, best } or null when it couldn't be sent (it's kept for later). */
  async function submit(game, score, extra = 0) {
    score = Math.floor(score); extra = Math.floor(extra);
    if (!(score > 0)) return null;
    const pending = load(PENDING, {});
    const entry = { score, extra };
    if (better(entry, pending[game])) pending[game] = entry;
    store(PENDING, pending);
    try {
      const r = await send(game, pending[game]);
      const now = load(PENDING, {});
      if (now[game] && !better(now[game], pending[game])) { delete now[game]; store(PENDING, now); }
      return r;
    } catch { return null; }
  }
  async function flush() {
    const pending = load(PENDING, {});
    for (const game of Object.keys(pending)) {
      try { await send(game, pending[game]); const now = load(PENDING, {}); if (now[game] && !better(now[game], pending[game])) delete now[game]; store(PENDING, now); } catch { return; }
    }
  }
  if (Object.keys(load(PENDING, {})).length) setTimeout(flush, 1500);
  addEventListener('online', flush);

  async function board(game, limit = 50) {
    return call(`?game=${encodeURIComponent(game)}&limit=${limit}${me ? `&id=${encodeURIComponent(me.id)}` : ''}`);
  }

  /* ---------- the leaderboard view ---------- */
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  // Keys pressed in the board (typing a name, Space on a button) mustn't also steer, jump, mute or restart the game
  // behind it. Escape outside the name box still reaches the game, which uses it to close the card.
  const keepKeys = (el) => ['keydown', 'keyup', 'keypress'].forEach((t) => el.addEventListener(t, (e) => {
    if (e.key !== 'Escape' || e.target.tagName === 'INPUT') e.stopPropagation();
  }));

  /**
   * Fills `host` with the board for `game`.
   * opts.format(row) → the score text, opts.unit → column heading, opts.limit → rows (default 50)
   * Returns { refresh }.
   */
  function mount(host, opts) {
    const { game, format = (r) => r.score.toLocaleString(), unit = 'Score', limit = 50 } = opts;
    host.classList.add('lb');
    if (!host.dataset.lbKeys) { keepKeys(host); host.dataset.lbKeys = '1'; }
    host.replaceChildren();

    const who = h('div', 'lb-me');
    const whoText = h('span', 'lb-who');
    const edit = h('button', 'lb-link', 'Change name');
    edit.type = 'button';
    who.append(whoText, edit);

    const form = h('form', 'lb-edit');
    form.hidden = true;
    const input = h('input');
    Object.assign(input, { type: 'text', maxLength: 16, autocomplete: 'off', spellcheck: false, placeholder: 'New username' });
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('aria-label', 'New username');
    const save = h('button', 'lb-btn primary', 'Save'); save.type = 'submit';
    const cancel = h('button', 'lb-btn', 'Cancel'); cancel.type = 'button';
    const msg = h('p', 'lb-msg');
    msg.setAttribute('role', 'status');
    const row = h('div', 'lb-edit-row');
    row.append(input, save, cancel);
    form.append(row, msg);

    const head = h('div', 'lb-head');
    head.append(h('span', null, 'Rank'), h('span', null, 'Player'), h('span', null, unit));
    const list = h('ol', 'lb-list');
    const foot = h('p', 'lb-foot');
    host.append(who, form, head, list, foot);

    const showWho = () => {
      whoText.replaceChildren();
      if (me) whoText.append('Playing as ', h('b', null, me.name));
      else whoText.textContent = 'Getting your username…';
    };
    const close = () => { form.hidden = true; who.hidden = false; msg.textContent = ''; };
    edit.onclick = () => {
      input.value = me ? me.name : '';
      form.hidden = false; who.hidden = true; msg.textContent = 'Letters, numbers and underscores, 3–16 long.';
      msg.classList.remove('err');
      input.focus(); input.select();
    };
    cancel.onclick = close;
    form.onsubmit = async (e) => {
      e.preventDefault();
      save.disabled = true; msg.classList.remove('err'); msg.textContent = 'Saving…';
      try {
        await rename(input.value);
        close();
        refresh();
      } catch (err) {
        msg.classList.add('err');
        msg.textContent = err.code === 'taken' ? 'That name is taken. Try another.'
          : err.code === 'invalid' ? err.message
          : err.status === 429 ? 'Too many tries. Wait a minute.' : 'Couldn’t save right now. Check your connection.';
        input.focus();
      } finally { save.disabled = false; }
    };

    function line(r, mine) {
      const li = h('li', mine ? 'me' : '');
      if (r.rank <= 3) li.classList.add('top' + r.rank);
      li.append(h('span', 'lb-rank', r.rank ? `#${r.rank}` : '–'), h('span', 'lb-name', r.name), h('span', 'lb-score', format(r)));
      if (mine) li.querySelector('.lb-name').append(h('small', null, ' (you)'));
      return li;
    }

    let seq = 0;
    async function refresh() {
      const n = ++seq;
      showWho();
      if (!list.children.length) list.replaceChildren(h('li', 'lb-empty', 'Loading…'));
      try {
        await player().catch(() => {}); // the board still loads if registration fails
        showWho();
        const data = await board(game, limit);
        if (n !== seq) return;
        list.replaceChildren();
        if (!data.top.length) list.append(h('li', 'lb-empty', 'No scores yet. Be the first!'));
        for (const r of data.top) list.append(line(r, r.me));
        if (data.me && data.me.rank && !data.top.some((r) => r.me)) {
          list.append(h('li', 'lb-gap', '⋯'), line(data.me, true));
        }
        foot.textContent = data.me && !data.me.rank
          ? `${data.total.toLocaleString()} ${data.total === 1 ? 'player' : 'players'} · finish a game to get on the board`
          : `${data.total.toLocaleString()} ${data.total === 1 ? 'player' : 'players'}`;
      } catch {
        if (n !== seq) return;
        list.replaceChildren(h('li', 'lb-empty', 'The leaderboard can’t be reached right now.'));
        foot.textContent = '';
      }
    }
    const onChange = () => { if (host.isConnected) showWho(); else listeners.delete(onChange); };
    listeners.add(onChange);
    refresh();
    return { refresh };
  }

  window.Leaderboard = { player, rename, submit, board, mount, get name() { return me && me.name; } };
})();
