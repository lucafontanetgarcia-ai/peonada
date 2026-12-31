/* Lógica sin interfaz. Tiempos en milisegundos, dinero en céntimos. */
(function (root) {
  'use strict';
  const MIN = 60000;
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const empty = () => ({ v: 1, clients: [], projects: [], sessions: [], active: null, selected: null });

  function pauseMs(j, now) {
    const end = j.end ?? now;
    return j.breaks.reduce((t, b) => t + Math.max(0, Math.min(b.end ?? end, end) - b.start), 0);
  }
  const workedMs = (j, now) => Math.max(0, (j.end ?? now) - j.start - pauseMs(j, now));
  // El importe sale de los mismos minutos que se enseñan: las cuentas siempre cuadran.
  const minutes = (j, now) => Math.round(workedMs(j, now) / MIN);
  const pay = (j, now) => Math.round(minutes(j, now) * j.rate / 60);
  const isPaused = j => !!j && j.breaks.some(b => b.end == null);

  function start(state, clientId, now, projectId) {
    if (state.active) throw new Error('Ya hay una jornada en marcha.');
    const c = state.clients.find(x => x.id === clientId && !x.archived);
    if (!c) throw new Error('Elige un cliente para empezar.');
    const p = state.projects.find(x => x.id === projectId && x.clientId === c.id && !x.archived);
    return { ...state, active: { id: newId(), clientId: c.id, client: c.name, ...(p && { projectId: p.id, project: p.name }), rate: p?.rate ?? c.rate, start: now, end: null, breaks: [] } };
  }
  function togglePause(state, now) {
    const a = state.active;
    if (!a) throw new Error('No hay ninguna jornada en marcha.');
    const breaks = isPaused(a)
      ? a.breaks.map(b => b.end == null ? { ...b, end: Math.max(b.start, now) } : b)
      : [...a.breaks, { start: Math.max(a.start, now), end: null }];
    return { ...state, active: { ...a, breaks } };
  }
  function finish(state, now) {
    const a = state.active;
    if (!a) throw new Error('No hay ninguna jornada en marcha.');
    const end = Math.max(now, a.start, ...a.breaks.map(b => b.end ?? b.start));
    const done = { ...a, end, breaks: a.breaks.map(b => ({ ...b, end: b.end ?? end })) };
    return { ...state, active: null, sessions: [...state.sessions, done] };
  }

  function saveClient(state, { id, name, rate }) {
    name = name.trim().replace(/\s+/g, ' ');
    if (!name) throw new Error('Escribe el nombre del cliente.');
    if (!Number.isInteger(rate)) throw new Error('Escribe una tarifa válida, por ejemplo 18,50.');
    if (state.clients.some(c => c.id !== id && !c.archived && c.name.toLowerCase() === name.toLowerCase()))
      throw new Error('Ya tienes un cliente con ese nombre.');
    if (id) return { ...state, clients: state.clients.map(c => c.id === id ? { ...c, name, rate } : c) };
    const c = { id: newId(), name, rate, archived: false };
    return { ...state, clients: [...state.clients, c], selected: c.id };
  }
  function archiveClient(state, id) {
    if (state.active?.clientId === id) throw new Error('Finaliza antes la jornada de este cliente.');
    const clients = state.clients.map(c => c.id === id ? { ...c, archived: true } : c);
    return { ...state, clients, selected: clients.find(c => !c.archived)?.id ?? null };
  }

  // Un proyecto pertenece a un cliente. Con rate null usa la tarifa del cliente.
  function saveProject(state, { id, clientId, name, rate = null }) {
    name = name.trim().replace(/\s+/g, ' ');
    if (!name) throw new Error('Escribe el nombre del proyecto.');
    if (rate !== null && !Number.isInteger(rate)) throw new Error('Escribe una tarifa válida, por ejemplo 18,50, o déjala vacía.');
    if (!state.clients.some(c => c.id === clientId)) throw new Error('Ese cliente ya no existe.');
    if (state.projects.some(p => p.id !== id && p.clientId === clientId && !p.archived && p.name.toLowerCase() === name.toLowerCase()))
      throw new Error('Este cliente ya tiene un proyecto con ese nombre.');
    if (id) return { ...state, projects: state.projects.map(p => p.id === id ? { ...p, name, rate } : p) };
    const p = { id: newId(), clientId, name, rate, archived: false };
    return selectProject({ ...state, projects: [...state.projects, p] }, clientId, p.id);
  }
  const selectProject = (state, clientId, projectId) => ({ ...state, clients: state.clients.map(c => c.id === clientId ? { ...c, project: projectId || null } : c) });
  function archiveProject(state, id) {
    if (state.active?.projectId === id) throw new Error('Finaliza antes la jornada de este proyecto.');
    const p = state.projects.find(x => x.id === id);
    return p ? selectProject({ ...state, projects: state.projects.map(x => x.id === id ? { ...x, archived: true } : x) }, p.clientId, null) : state;
  }

  function editSession(state, id, { clientId, projectId, rate, start, end, pauseMin }, now) {
    const old = state.sessions.find(s => s.id === id);
    if (!old) throw new Error('Esa jornada ya no existe.');
    if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error('Completa la entrada y la salida.');
    if (end <= start) throw new Error('La salida debe ser posterior a la entrada. Si acabaste de madrugada, pon la fecha del día siguiente.');
    if (end > now) throw new Error('La salida no puede estar en el futuro.');
    if (!Number.isInteger(rate)) throw new Error('Escribe una tarifa válida, por ejemplo 18,50.');
    if (!Number.isInteger(pauseMin) || pauseMin < 0) throw new Error('Escribe la pausa en minutos enteros.');
    if (pauseMin && pauseMin * MIN >= end - start) throw new Error('La pausa no puede durar tanto como la jornada.');
    let breaks = old.breaks;
    const samePause = pauseMin === Math.round(pauseMs(old) / MIN);
    if (!samePause || breaks.some(b => b.start < start || b.end > end)) {
      const mid = start + (end - start - pauseMin * MIN) / 2;
      breaks = pauseMin ? [{ start: mid, end: mid + pauseMin * MIN }] : [];
    }
    const c = state.clients.find(x => x.id === clientId);
    const { projectId: oldProject, project: oldName, ...rest } = old, same = clientId === old.clientId && projectId === oldProject;
    const project = !projectId ? null : same ? oldName : state.projects.find(p => p.id === projectId && p.clientId === clientId)?.name;
    const next = { ...rest, clientId, client: c && clientId !== old.clientId ? c.name : old.client, ...(project && { projectId, project }), rate, start, end, breaks };
    return { ...state, sessions: state.sessions.map(s => s.id === id ? next : s) };
  }
  const removeSession = (state, id) => ({ ...state, sessions: state.sessions.filter(s => s.id !== id) });

  // Fechas locales, semana de lunes a domingo. Sumar con Date respeta los cambios de hora.
  function range(kind, at) {
    const d = new Date(at), y = d.getFullYear(), m = d.getMonth(), n = d.getDate();
    if (kind === 'month') return [new Date(y, m, 1).getTime(), new Date(y, m + 1, 1).getTime()];
    const first = kind === 'week' ? n - (d.getDay() + 6) % 7 : n;
    return [new Date(y, m, first).getTime(), new Date(y, m, first + (kind === 'week' ? 7 : 1)).getTime()];
  }
  function shift(kind, at, step) {
    const [from] = range(kind, at), d = new Date(from);
    if (kind === 'month') d.setMonth(d.getMonth() + step); else d.setDate(d.getDate() + step * (kind === 'week' ? 7 : 1));
    return d.getTime();
  }
  function summary(state, kind, at) {
    const [from, to] = range(kind, at);
    const list = state.sessions.filter(s => s.start >= from && s.start < to).sort((a, b) => b.start - a.start);
    return { from, to, list, minutes: list.reduce((t, s) => t + minutes(s), 0), pay: list.reduce((t, s) => t + pay(s), 0) };
  }

  // Agrupa [cliente, proyecto, tiempo, importe] por cliente y, dentro, por proyecto. Lo más cobrado, primero.
  function breakdown(items) {
    const clients = new Map(), add = (map, name, t, e) => { const x = map.get(name) || { name, time: 0, pay: 0, projects: new Map() }; x.time += t; x.pay += e; map.set(name, x); return x; };
    for (const [client, project, t, e] of items) add(add(clients, client, t, e).projects, project || '', t, e);
    const sorted = map => [...map.values()].sort((a, b) => b.pay - a.pay || b.time - a.time);
    return sorted(clients).map(c => ({ ...c, projects: c.projects.size === 1 && c.projects.has('') ? [] : sorted(c.projects) }));
  }

  function parseRate(text) {
    let t = String(text).trim().replace(/[€\s]/g, '');
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    if (!/^\d{1,5}(\.\d{1,2})?$/.test(t)) return NaN;
    return Math.round(parseFloat(t) * 100);
  }
  const pad = n => String(n).padStart(2, '0');
  const duration = min => `${Math.floor(min / 60)} h ${pad(min % 60)} min`;
  const clock = ms => { const s = Math.floor(ms / 1000); return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };
  const dec = n => n.toFixed(2).replace('.', ',');

  // CSV para Excel en español: punto y coma, coma decimal, BOM y horas como número.
  function toCsv(list) {
    const cell = v => { v = String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[";\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const day = t => { const d = new Date(t); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
    const hour = t => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
    const rows = [['Fecha', 'Cliente', 'Proyecto', 'Entrada', 'Salida', 'Fecha de salida', 'Pausa (min)', 'Horas', 'Tarifa (€/h)', 'Importe (€)']];
    for (const s of [...list].sort((a, b) => a.start - b.start))
      rows.push([day(s.start), cell(s.client), cell(s.project || ''), hour(s.start), hour(s.end), day(s.end), Math.round(pauseMs(s) / MIN), dec(minutes(s) / 60), dec(s.rate / 100), dec(pay(s) / 100)]);
    return '\ufeff' + rows.map(r => r.join(';')).join('\r\n') + '\r\n';
  }

  root.Core = { MIN, empty, pauseMs, workedMs, minutes, pay, isPaused, start, togglePause, finish, saveClient, archiveClient, saveProject, selectProject, archiveProject, breakdown,
    editSession, removeSession, range, shift, summary, parseRate, duration, clock, dec, toCsv };
  if (typeof module !== 'undefined') module.exports = root.Core;
})(typeof globalThis !== 'undefined' ? globalThis : this);
