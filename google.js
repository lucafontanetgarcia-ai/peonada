/* Acceso a Google. La app solo puede ver la hoja que ella misma crea (permiso drive.file). */
(() => {
  'use strict';
  const S = window.Sheets, ID = window.PEONADA_GOOGLE_CLIENT_ID, KEY = 'peonada.google', NAME = 'Mis jornadas (Tempsfull)';
  const SCOPE = 'https://www.googleapis.com/auth/drive.file', DRIVE = 'https://www.googleapis.com/drive/v3', SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
  let token = '', expires = 0, busy = null;
  const config = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const save = change => localStorage.setItem(KEY, JSON.stringify({ ...config(), ...change }));
  const available = () => !!ID && location.protocol.startsWith('http');
  if (available()) { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; document.head.append(s); }

  // Debe llamarse dentro de un toque del usuario: Google puede abrir una ventana.
  function authorize() {
    if (token && Date.now() < expires) return Promise.resolve();
    return new Promise((ok, fail) => {
      if (!window.google?.accounts?.oauth2) return fail(new Error(navigator.onLine ? 'Google aún no ha cargado. Prueba otra vez en unos segundos.' : 'No hay conexión a internet.'));
      google.accounts.oauth2.initTokenClient({ client_id: ID, scope: SCOPE, login_hint: config().email,
        callback: r => {
          if (r.error) return fail(new Error('Google no ha dado permiso.'));
          if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return fail(new Error('Marca la casilla de Google Drive para poder crear tu hoja.'));
          token = r.access_token; expires = Date.now() + (r.expires_in - 60) * 1000; ok();
        },
        error_callback: e => fail(new Error(e.type === 'popup_closed' ? 'Has cerrado la ventana de Google.' : 'El navegador ha bloqueado la ventana de Google.')) }).requestAccessToken({ prompt: '' });
    });
  }
  async function api(url, method = 'GET', body) {
    let r;
    try { r = await fetch(url, { method, headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(45000) }); }
    catch { throw new Error('No se ha podido conectar con Google.'); }
    if (r.ok) return r.json();
    if (r.status === 401) token = '';
    const e = new Error(r.status === 401 ? 'La sesión de Google ha caducado.' : `Google ha devuelto un error (${r.status}).`); e.status = r.status; throw e;
  }

  const META = '?fields=spreadsheetUrl,sheets(properties(sheetId,title,gridProperties),charts(chartId))';
  async function openBook() {
    const me = (await api(`${DRIVE}/about?fields=user(emailAddress)`)).user.emailAddress;
    if (config().email !== me) save({ email: me, id: null });
    const q = encodeURIComponent("appProperties has { key='peonada' and value='1' } and trashed=false");
    // Buscar siempre permite que móvil y PC usen la misma hoja, y detecta si se ha borrado.
    const file = (await api(`${DRIVE}/files?q=${q}&orderBy=createdTime&pageSize=1&fields=files(id,name)`)).files[0];
    let id = file?.id;
    // Nombres anteriores de la app; si el usuario le puso otro nombre, se respeta.
    if (['Mis jornadas (Peonada)', 'Mis jornadas (Cobrahoras)'].includes(file?.name)) await api(`${DRIVE}/files/${id}?fields=id`, 'PATCH', { name: NAME });
    if (!id) {
      id = (await api(`${DRIVE}/files?fields=id`, 'POST', { name: NAME, mimeType: 'application/vnd.google-apps.spreadsheet', appProperties: { peonada: '1' } })).id;
      await api(`${SHEETS}/${id}:batchUpdate`, 'POST', { requests: [S.localeRequest(Intl.DateTimeFormat().resolvedOptions().timeZone)] });
    }
    // Si la hoja es nueva o es otra, hay que volver a enviar todos los meses.
    const changed = config().id !== id;
    return { id, changed };
  }

  function mark(keys) { const p = { ...config().pending }; for (const k of keys) p[k] = Math.random(); save({ pending: p }); }
  const pending = () => Object.keys(config().pending || {}).map(Number);

  async function readRows(id, title) {
    const a1 = encodeURIComponent(`'${title.replace(/'/g, "''")}'!A6:J`);
    return S.parseTab((await api(`${SHEETS}/${id}/values/${a1}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`)).values);
  }
  async function run(getState) {
    const { id, changed } = await openBook(), device = config().device || Math.random().toString(36).slice(2, 10);
    save({ device });
    // layout: al estrenar las columnas nuevas se reenvían los meses de este dispositivo.
    if (changed || config().layout !== 2) { mark(new Set(getState().sessions.map(s => S.monthKey(s.start)))); save({ id, layout: 2 }); }
    let meta = await api(`${SHEETS}/${id}${META}`);
    save({ url: meta.spreadsheetUrl });
    do {
      const key = pending()[0], stamp = key && config().pending[key], requests = []; let empty = true;
      const props = meta.sheets.map(s => s.properties), sheet = props.find(p => p.sheetId === key);
      if (key) {
        const own = S.ownRows(getState(), key, device);
        const old = sheet && await readRows(id, sheet.title), rows = S.mergeRows(old?.rows, own, device);
        empty = !rows.length;
        requests.push(...S.monthRequests(key, rows, sheet, props.map(p => p.title), old?.current));
      }
      for (const p of props) if (empty && p.sheetId !== key && S.isMonth(p.sheetId)) empty = !(await readRows(id, p.title)).rows.some(r => r[6] > 0);
      const added = requests[0]?.addSheet?.properties;
      requests.push(...S.homeRequests(added ? [...props, added] : props, meta.sheets.find(s => s.properties.sheetId === 0), empty));
      await api(`${SHEETS}/${id}:batchUpdate`, 'POST', { requests });
      // Si la jornada cambió durante el envío, el mes sigue pendiente.
      const p = { ...config().pending }; if (key && p[key] === stamp) delete p[key]; save({ pending: p });
      if (pending().length) meta = await api(`${SHEETS}/${id}${META}`);
    } while (pending().length);
    save({ connected: true });
  }
  function sync(getState) {
    if (busy) return busy;
    busy = authorize().then(() => run(getState)).finally(() => { busy = null; });
    return busy;
  }
  function disconnect() { if (token) google.accounts.oauth2.revoke(token); token = ''; save({ connected: false, email: null, id: null, url: null, pending: {} }); }

  window.Google = { available, config, mark, pending, sync, disconnect, get busy() { return !!busy; } };
})();
