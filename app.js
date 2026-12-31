(() => {
  'use strict';
  const C = window.Core, KEY = 'peonada.v1', $ = id => document.getElementById(id);
  const euro = c => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(c / 100);
  const hhmm = t => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  let kind = 'week', at = Date.now(), blocked = false, toastTimer, editing = null, rendered = '';

  function el(tag, cls, ...kids) { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids); return n; }
  function toast(msg) { $('toast').textContent = msg; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 5000); }
  function problem(msg) { $('problem').textContent = msg; $('problem').hidden = !msg; }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return C.empty();
      const s = JSON.parse(raw);
      if (!Array.isArray(s.clients) || !Array.isArray(s.sessions)) throw new Error('formato');
      return { ...s, projects: s.projects || [] };
    } catch {
      // No se sobrescribe lo que haya guardado: se bloquea y se avisa.
      blocked = true;
      problem('No se pueden leer tus datos guardados. No hemos cambiado nada; recarga la página o revisa si el navegador bloquea el almacenamiento.');
      return C.empty();
    }
  }
  let state = load();

  // Relee antes de cambiar (puede haber otra pestaña) y comprueba lo escrito antes de darlo por guardado.
  function commit(change) {
    if (blocked) throw new Error('No se puede guardar: hay un problema con el almacenamiento.');
    const current = load();
    if (blocked) throw new Error('No se puede guardar: hay un problema con el almacenamiento.');
    const next = change(current), text = JSON.stringify(next);
    try { localStorage.setItem(KEY, text); if (localStorage.getItem(KEY) !== text) throw 0; }
    catch { problem('No se ha guardado el último cambio. Libera espacio o sal del modo privado y vuelve a intentarlo.'); throw new Error('No se ha podido guardar.'); }
    problem(''); state = next; render();
    const months = changedMonths(current, next);
    if (months.size && G.config().connected) { G.mark(months); syncGoogle(); }
    navigator.storage?.persist?.().catch(() => {});
  }
  function attempt(fn) { try { fn(); return true; } catch (e) { state = load(); render(); toast(e.message); return false; } }

  function strip(j, now) {
    const end = j.end ?? now, span = Math.max(1, end - j.start), bar = el('div', 'bar');
    let from = j.start;
    for (const b of [...j.breaks, { start: end, end }]) {
      const i = el('i'); i.style.left = (from - j.start) / span * 100 + '%'; i.style.width = Math.max(0, b.start - from) / span * 100 + '%';
      bar.append(i); from = b.end ?? end;
    }
    const pause = Math.round(C.pauseMs(j, now) / C.MIN);
    bar.setAttribute('aria-hidden', 'true');
    return el('div', 'strip', bar, el('div', 'ends', el('span', '', hhmm(j.start)), el('span', '', pause ? `Pausa: ${C.duration(pause)}` : ''), el('span', '', j.end ? hhmm(end) : 'ahora')));
  }

  const NEW = '+'; // opción «Nuevo proyecto» del desplegable
  const projectsOf = clientId => state.projects.filter(p => p.clientId === clientId && !p.archived);
  const chosen = () => { const c = state.clients.find(x => x.id === $('client').value); return { c, p: c && projectsOf(c.id).find(p => p.id === c.project) }; };
  function options(select, list, extra) {
    if (extra?.[0] && !list.some(o => o[0] === extra[0])) list = [...list, extra];
    select.replaceChildren(...list.map(([v, t]) => { const o = el('option', '', t); o.value = v; return o; }));
  }

  const clientList = () => state.clients.filter(c => !c.archived).map(c => [c.id, c.name]);
  const projectList = clientId => [['', 'Sin proyecto'], ...projectsOf(clientId).map(p => [p.id, p.name])];

  function tick() {
    const now = Date.now(), a = state.active;
    $('timer').textContent = C.clock(a ? C.workedMs(a, now) : 0);
    $('money').textContent = a ? `${euro(C.pay(a, now))} a ${euro(a.rate)}/h` : '';
    $('strip').replaceChildren(...(a ? [strip(a, now)] : []));
    const d = C.summary(state, 'day', now), here = a && a.start >= d.from && a.start < d.to;
    $('today').textContent = C.duration(d.minutes + (here ? C.minutes(a, now) : 0));
    document.title = a ? `${$('timer').textContent} Tempsfull` : 'Tempsfull';
    if (rendered !== new Date(now).toDateString()) renderSummary();
  }

  function render() {
    const a = state.active, clients = state.clients.filter(c => !c.archived);
    const mode = !a ? 'idle' : C.isPaused(a) ? 'paused' : 'working', sel = clients.find(c => c.id === state.selected) || clients[0];
    $('day').dataset.state = mode;
    $('state').textContent = a ? `${mode === 'paused' ? 'En pausa' : 'Trabajando'} para ${a.client}${a.project ? `, ${a.project}` : ''}` : clients.length ? 'Sin jornada en marcha' : 'Añade tu primer cliente para empezar a contar horas.';
    $('setup').hidden = !!a;
    $('client').parentElement.hidden = $('rate').parentElement.hidden = $('edit-client').hidden = !clients.length;
    options($('client'), clientList()); $('client').value = sel?.id ?? '';
    const { p } = chosen();
    options($('project'), [...projectList(sel?.id), [NEW, '+ Nuevo proyecto…']]); $('project').value = p?.id ?? '';
    $('project').parentElement.hidden = !sel; $('setup').classList.toggle('projects', !!sel);
    $('add-project').hidden = !sel; $('edit-project').hidden = !p;
    if (document.activeElement !== $('rate')) { $('rate').value = sel ? C.dec((p?.rate ?? sel.rate) / 100) : ''; $('rate-error').textContent = ''; }
    $('start').hidden = !!a || !clients.length; $('pause').hidden = $('finish').hidden = !a;
    $('add-client').className = clients.length ? 'link' : 'main';
    $('pause').textContent = mode === 'paused' ? 'Reanudar' : 'Pausa';
    renderSummary(); tick();
  }

  function periodName(from, to) {
    const d = new Date(from), f = (x, o) => x.toLocaleDateString('es-ES', o), cap = s => s[0].toUpperCase() + s.slice(1);
    if (kind === 'day') return cap(f(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
    if (kind === 'month') return cap(f(d, { month: 'long', year: 'numeric' }));
    const last = new Date(to); last.setDate(last.getDate() - 1);
    return `${f(d, { day: 'numeric', month: 'short' })} al ${f(last, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }
  // Total por cliente y proyecto del periodo; solo aporta algo si hay proyectos.
  function renderSplit(list) {
    if (!list.some(j => j.project)) return $('split').replaceChildren();
    const line = (cls, name, x) => el('div', `row ${cls}`, el('b', '', name), el('span', '', `${C.duration(x.time)}, ${euro(x.pay)}`));
    $('split').replaceChildren(el('h3', '', 'Por proyecto'), ...C.breakdown(list.map(j => [j.client, j.project, C.minutes(j), C.pay(j)]))
      .map(c => el('div', 'split', line('', c.name, c), ...c.projects.map(p => line('sub', p.name || 'Sin proyecto', p)))));
  }
  function renderSummary() {
    rendered = new Date().toDateString();
    const s = C.summary(state, kind, at);
    document.querySelectorAll('[data-kind]').forEach(b => b.setAttribute('aria-pressed', b.dataset.kind === kind));
    $('period').textContent = periodName(s.from, s.to);
    $('next').disabled = s.to > Date.now();
    $('total-time').textContent = C.duration(s.minutes); $('total-pay').textContent = euro(s.pay);
    $('csv').disabled = !s.list.length; renderSplit(s.list);
    if (!s.list.length) { $('list').replaceChildren(el('p', 'empty', 'No hay jornadas terminadas en este periodo.')); return; }
    const out = []; let day = '';
    for (const j of s.list) {
      const key = new Date(j.start).toDateString();
      if (kind !== 'day' && key !== day) {
        day = key;
        const min = s.list.filter(x => new Date(x.start).toDateString() === key).reduce((t, x) => t + C.minutes(x), 0);
        out.push(el('div', 'group', el('span', '', new Date(j.start).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' })), el('span', '', C.duration(min))));
      }
      const b = el('button', 'item', el('div', 'row', el('b', '', j.client), el('span', '', C.duration(C.minutes(j)))),
        ...(j.project ? [el('div', 'project', j.project)] : []),
        el('div', 'row meta', el('span', '', `${euro(j.rate)}/h`), el('span', '', euro(C.pay(j)))), strip(j));
      b.type = 'button'; b.title = 'Corregir jornada'; b.addEventListener('click', () => openSession(j.id)); out.push(b);
    }
    $('list').replaceChildren(...out);
  }

  // Tarifa del proyecto elegido o, si no hay, la del cliente. Devuelve false si lo escrito no vale.
  function saveRate() {
    const { c, p } = chosen(); if (!c) return true;
    const rate = C.parseRate($('rate').value);
    if (!Number.isInteger(rate)) { $('rate-error').textContent = 'Escribe una tarifa válida, por ejemplo 18,50.'; return false; }
    $('rate-error').textContent = '';
    return rate === (p?.rate ?? c.rate) || attempt(() => commit(s => p ? C.saveProject(s, { ...p, rate }) : C.saveClient(s, { id: c.id, name: c.name, rate })));
  }
  $('rate').addEventListener('change', saveRate);
  $('client').addEventListener('change', e => { const id = e.target.value; attempt(() => commit(s => ({ ...s, selected: id }))); });
  $('project').addEventListener('change', e => { const id = e.target.value, c = $('client').value;
    if (id === NEW) { e.target.value = chosen().p?.id ?? ''; return openProject(); }
    attempt(() => commit(s => C.selectProject(s, c, id))); });
  $('start').addEventListener('click', () => {
    const now = Date.now(), id = $('client').value, project = $('project').value;
    if (!saveRate()) return $('rate').focus();
    attempt(() => commit(s => C.start(s, id, now, project)));
  });
  $('pause').addEventListener('click', () => { const now = Date.now(), want = !C.isPaused(state.active); attempt(() => commit(s => {
    if (s.active && C.isPaused(s.active) === want) return s; return C.togglePause(s, now); })); });
  $('finish').addEventListener('click', () => {
    const now = Date.now();
    if (!attempt(() => commit(s => C.finish(s, now)))) return;
    const j = state.sessions.at(-1); at = j.start; renderSummary();
    toast(`Jornada guardada: ${C.duration(C.minutes(j))}, ${euro(C.pay(j))}`); $('start').focus({ preventScroll: true });
  });

  document.querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', () => { kind = b.dataset.kind; renderSummary(); }));
  $('prev').addEventListener('click', () => { at = C.shift(kind, at, -1); renderSummary(); });
  $('next').addEventListener('click', () => { at = C.shift(kind, at, 1); renderSummary(); });

  function openClient(c) {
    editing = c?.id; $('cd-title').textContent = c ? 'Editar cliente' : 'Nuevo cliente';
    $('c-name').value = c?.name ?? ''; $('c-rate').value = c ? C.dec(c.rate / 100) : ''; $('c-error').textContent = '';
    $('c-remove').hidden = !c; $('client-dialog').showModal(); $('c-name').focus();
  }
  $('add-client').addEventListener('click', () => openClient());
  $('edit-client').addEventListener('click', () => openClient(state.clients.find(c => c.id === $('client').value)));
  $('client-form').addEventListener('submit', e => {
    e.preventDefault();
    try { commit(s => C.saveClient(s, { id: editing, name: $('c-name').value, rate: C.parseRate($('c-rate').value) })); $('client-dialog').close(); }
    catch (x) { $('c-error').textContent = x.message; }
  });
  $('c-remove').addEventListener('click', () => {
    if (!confirm('¿Quitar este cliente de la lista? Sus jornadas se conservan en el resumen.')) return;
    try { commit(s => C.archiveClient(s, editing)); $('client-dialog').close(); } catch (x) { $('c-error').textContent = x.message; }
  });

  let owner = null;
  function openProject(p) {
    const { c } = chosen(); if (!c) return;
    editing = p?.id; owner = c.id; $('pd-title').textContent = p ? 'Editar proyecto' : 'Nuevo proyecto'; $('p-client').textContent = `Cliente: ${c.name}`;
    $('p-name').value = p?.name ?? ''; $('p-rate').value = p?.rate != null ? C.dec(p.rate / 100) : ''; $('p-error').textContent = '';
    $('p-hint').textContent = `Si la dejas vacía, se usa la del cliente: ${euro(c.rate)}/h.`;
    $('p-remove').hidden = !p; $('project-dialog').showModal(); $('p-name').focus();
  }
  $('add-project').addEventListener('click', () => openProject());
  $('edit-project').addEventListener('click', () => openProject(chosen().p));
  $('project-form').addEventListener('submit', e => {
    e.preventDefault();
    const text = $('p-rate').value.trim();
    try { commit(s => C.saveProject(s, { id: editing, clientId: owner, name: $('p-name').value, rate: text ? C.parseRate(text) : null })); $('project-dialog').close(); }
    catch (x) { $('p-error').textContent = x.message; }
  });
  $('p-remove').addEventListener('click', () => {
    if (!confirm('¿Quitar este proyecto de la lista? Sus jornadas se conservan en el resumen.')) return;
    try { commit(s => C.archiveProject(s, editing)); $('project-dialog').close(); } catch (x) { $('p-error').textContent = x.message; }
  });

  const local = t => { const d = new Date(t); return new Date(t - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
  function openSession(id) {
    const j = state.sessions.find(s => s.id === id); if (!j) return;
    editing = j; options($('s-client'), clientList(), [j.clientId, j.client]); $('s-client').value = j.clientId; sessionProjects();
    $('s-start').value = local(j.start); $('s-end').value = local(j.end);
    $('s-pause').value = Math.round(C.pauseMs(j) / C.MIN); $('s-rate').value = C.dec(j.rate / 100); $('s-error').textContent = '';
    $('session-dialog').showModal();
  }
  function sessionProjects() {
    const j = editing, id = $('s-client').value, mine = id === j.clientId;
    options($('s-project'), projectList(id), mine && [j.projectId, j.project]); $('s-project').value = mine ? j.projectId ?? '' : '';
    $('s-project').parentElement.hidden = $('s-project').options.length < 2;
  }
  // Al cambiar de cliente o proyecto se propone su tarifa; si se vuelve al original, la que tenía la jornada.
  function sessionRate() {
    const j = editing, c = state.clients.find(x => x.id === $('s-client').value), p = state.projects.find(x => x.id === $('s-project').value);
    const rate = c?.id === j.clientId && (p?.id ?? '') === (j.projectId ?? '') ? j.rate : p?.rate ?? c?.rate;
    if (rate != null) $('s-rate').value = C.dec(rate / 100);
  }
  $('s-client').addEventListener('change', () => { sessionProjects(); sessionRate(); });
  $('s-project').addEventListener('change', sessionRate);
  // Si no se toca la hora, se conservan los segundos originales.
  const time = (id, old) => $(id).value === local(old) ? old : new Date($(id).value).getTime();
  $('session-form').addEventListener('submit', e => {
    e.preventDefault();
    const p = $('s-pause').value.trim() || '0', j = editing;
    const values = { clientId: $('s-client').value, projectId: $('s-project').value || undefined, rate: C.parseRate($('s-rate').value), start: time('s-start', j.start), end: time('s-end', j.end), pauseMin: /^\d+$/.test(p) ? +p : NaN };
    try {
      commit(s => C.editSession(s, j.id, values, Date.now())); $('session-dialog').close();
      const n = state.sessions.find(s => s.id === j.id); toast(`Cambios guardados: ${C.duration(C.minutes(n))}, ${euro(C.pay(n))}`);
    } catch (x) { $('s-error').textContent = x.message; }
  });
  $('s-remove').addEventListener('click', () => {
    if (!confirm('¿Borrar esta jornada? No se puede deshacer.')) return;
    try { commit(s => C.removeSession(s, editing.id)); $('session-dialog').close(); toast('Jornada borrada'); } catch (x) { $('s-error').textContent = x.message; }
  });
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));

  $('csv').addEventListener('click', async () => {
    const s = C.summary(state, kind, at), name = `jornadas-${local(s.from).slice(0, 10)}-${{ day: 'dia', week: 'semana', month: 'mes' }[kind]}.csv`;
    const file = new File([C.toCsv(s.list)], name, { type: 'text/csv;charset=utf-8' });
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = el('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast(`Descarga iniciada: ${s.list.length} ${s.list.length === 1 ? 'jornada' : 'jornadas'}`);
  });

  // Google Sheets: la hoja se crea y se actualiza sola.
  const G = window.Google;
  let googleError = '';
  function renderGoogle() {
    const c = G.config(), wait = G.pending().length;
    $('g-status').textContent = googleError ? `No se ha actualizado tu hoja. ${googleError}` : G.busy ? 'Actualizando tu hoja…'
      : !G.available() ? 'La hoja de Google estará disponible cuando se active en la versión publicada.'
      : !c.connected ? 'Tu hoja se crea sola en tu Google Drive y se actualiza al finalizar cada jornada.'
      : wait ? 'Hay cambios sin enviar a tu hoja.' : `Hoja al día en ${c.email}`;
    $('g-status').classList.toggle('bad', !!googleError);
    $('g-open').hidden = !c.connected || !c.url; if (c.url) $('g-open').href = c.url;
    $('g-sync').hidden = !G.available() || (c.connected && !wait && !googleError);
    $('g-sync').disabled = G.busy; $('g-sync').textContent = c.connected ? 'Actualizar ahora' : 'Conectar con Google';
    $('g-off').hidden = !c.connected;
  }
  async function syncGoogle() {
    googleError = '';
    const job = G.sync(() => state); renderGoogle();
    try { await job; } catch (e) { googleError = e.message; }
    renderGoogle();
  }
  $('g-sync').addEventListener('click', syncGoogle);
  $('g-off').addEventListener('click', () => { if (confirm('¿Desconectar Google? Tu hoja se queda en tu Drive, pero dejará de actualizarse.')) { G.disconnect(); googleError = ''; renderGoogle(); } });
  // Meses cuyas jornadas han cambiado entre dos estados.
  function changedMonths(before, after) {
    const old = new Map(before.sessions.map(s => [s.id, s])), out = new Set();
    for (const s of after.sessions) { const o = old.get(s.id); old.delete(s.id); if (JSON.stringify(o) !== JSON.stringify(s)) { out.add(Sheets.monthKey(s.start)); if (o) out.add(Sheets.monthKey(o.start)); } }
    for (const s of old.values()) out.add(Sheets.monthKey(s.start));
    return out;
  }

  addEventListener('storage', e => { if (e.key === KEY || e.key === null) { state = load(); render(); } renderGoogle(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  // Instalación: Android y PC usan la ventana del navegador; en iPhone solo se puede desde Compartir.
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let installer = null;
  const renderInstall = () => { $('install').hidden = matchMedia('(display-mode:standalone)').matches || navigator.standalone === true || !(installer || ios); };
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer = e; renderInstall(); });
  addEventListener('appinstalled', () => { installer = null; renderInstall(); toast('Tempsfull instalada. Ábrela desde su icono.'); });
  $('install').addEventListener('click', () => {
    if (!installer) return $('install-dialog').showModal();
    installer.prompt(); installer = null; renderInstall();
  });
  renderInstall();

  render(); renderGoogle(); setInterval(tick, 1000);
  // Al volver a la app se busca una versión nueva y se carga sin perder nada: todo está guardado.
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    let fresh = false; const had = !!navigator.serviceWorker.controller;
    const reload = () => { if (fresh && !G.busy && !document.querySelector('dialog[open]')) { fresh = false; location.reload(); } };
    navigator.serviceWorker.addEventListener('controllerchange', () => { fresh = had; reload(); });
    navigator.serviceWorker.register('sw.js').then(r => document.addEventListener('visibilitychange', () => { if (!document.hidden) { r.update().catch(() => {}); reload(); } })).catch(() => {});
  }
})();
