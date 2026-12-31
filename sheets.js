/* Construye la hoja de Google: datos y diseño, sin red. */
(function (root) {
  'use strict';
  const C = root.Core || require('./core.js');
  const rgb = h => ({ red: parseInt(h.slice(1, 3), 16) / 255, green: parseInt(h.slice(3, 5), 16) / 255, blue: parseInt(h.slice(5, 7), 16) / 255 });
  const INK = rgb('#14213d'), VIS = rgb('#ffd21f'), PALE = rgb('#f3f5f9'), WHITE = rgb('#ffffff'), MUTED = rgb('#50607c'), LINE = rgb('#d3dae5');
  const HOURS = { type: 'TIME', pattern: '[h]" h "mm" min"' }, EURO = { type: 'NUMBER', pattern: '#,##0.00" €"' }, INT = { type: 'NUMBER', pattern: '0' };
  const TIME = { type: 'TIME', pattern: 'hh:mm' }, DAY = { type: 'DATE', pattern: 'ddd d mmm' };
  const DEV = 9, COLS = 15; // columna oculta del dispositivo y ancho de cada mes
  const FIELDS = 'userEnteredValue,userEnteredFormat', FIRST = 6; // las jornadas empiezan en la fila 7

  const range = (sheetId, r1, r2, c1, c2) => ({ sheetId, startRowIndex: r1, endRowIndex: r2, startColumnIndex: c1, endColumnIndex: c2 });
  const cell = (v, bg, { color = INK, size = 11, bold = false, align, num, line } = {}) => ({
    userEnteredValue: v === '' || v == null ? {} : typeof v === 'number' ? { numberValue: v } : v.formula ? { formulaValue: v.formula } : { stringValue: String(v) },
    userEnteredFormat: { backgroundColorStyle: { rgbColor: bg }, verticalAlignment: 'MIDDLE', ...(align && { horizontalAlignment: align }), ...(num && { numberFormat: num }),
      ...(line && { borders: { bottom: { style: 'SOLID', colorStyle: { rgbColor: LINE } } } }),
      textFormat: { fontFamily: 'Roboto', fontSize: size, bold, foregroundColorStyle: { rgbColor: color } } } });
  const put = (rng, rows) => ({ updateCells: { range: rng, fields: FIELDS, rows: rows.map(values => ({ values })) } });
  const width = (sheetId, i, px) => ({ updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: i, endIndex: i + 1 }, properties: { pixelSize: px }, fields: 'pixelSize' } });
  const height = (sheetId, i, px) => ({ updateDimensionProperties: { range: { sheetId, dimension: 'ROWS', startIndex: i, endIndex: i + 1 }, properties: { pixelSize: px }, fields: 'pixelSize' } });
  const merge = rng => [{ unmergeCells: { range: rng } }, { mergeCells: { range: rng, mergeType: 'MERGE_ALL' } }];
  const head = (names, right) => names.map((n, i) => cell(n, INK, { color: WHITE, bold: true, align: i >= right ? 'RIGHT' : 'LEFT' }));

  // Fecha local como número de serie de hoja de cálculo.
  const serial = t => { const d = new Date(t); return (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()) - Date.UTC(1899, 11, 30)) / 864e5; };
  const monthKey = t => { const d = new Date(t); return d.getFullYear() * 100 + d.getMonth() + 1; };
  const monthStart = key => new Date(Math.floor(key / 100), key % 100 - 1, 1).getTime();
  const monthTitle = key => { const s = new Date(monthStart(key)).toLocaleDateString('es-ES', { month: 'long' }); return `${s[0].toUpperCase()}${s.slice(1)} ${Math.floor(key / 100)}`; };
  const isMonth = id => id >= 190001 && id <= 299912 && id % 100 >= 1 && id % 100 <= 12;

  const ownRows = (state, key, device) => C.summary(state, 'month', monthStart(key)).list.map(j => {
    const a = serial(j.start);
    return [Math.floor(a), j.client, j.project || '', a, serial(j.end), Math.round(C.pauseMs(j) / C.MIN) / 1440, C.minutes(j) / 1440, j.rate / 100, C.pay(j) / 100, device];
  });
  // Conserva lo que enviaron otros dispositivos y sustituye lo de este.
  const mergeRows = (existing, own, device) => (existing || []).filter(r => r[DEV] && String(r[DEV]) !== device && typeof r[3] === 'number')
    .map(r => r.map((v, i) => i === 1 || i === 2 || i === DEV ? String(v) : Number(v) || 0)) // por si alguien tocó una celda
    .concat(own).sort((a, b) => a[3] - b[3]);
  // values empieza en la fila 6 (cabecera). Las hojas antiguas no tenían la columna Proyecto: se añade vacía.
  const parseTab = values => ({ current: values?.[0]?.[2] === 'Proyecto', rows: (values || []).slice(1).map(r => typeof r[2] === 'number' && Math.floor(r[2]) === r[0] ? [r[0], r[1], '', ...r.slice(2, 9)] : r) });

  function band(id, title, cols) {
    return [...merge(range(id, 0, 1, 0, cols)), height(id, 0, 64), height(id, 1, 6), height(id, 2, 30), height(id, 3, 44), height(id, 4, 14), height(id, 5, 34),
      put(range(id, 0, 2, 0, cols), [Array.from({ length: cols }, (_, i) => cell(i ? '' : title, INK, { color: WHITE, size: 22, bold: true })), Array.from({ length: cols }, () => cell('', VIS))])];
  }
  const kpis = (id, items) => [put(range(id, 2, 4, 0, items.length * 2), [
    items.flatMap(k => [cell(k[0], PALE, { color: MUTED, size: 10 }), cell('', PALE)]),
    items.flatMap(k => [cell(k[1], PALE, { size: 18, bold: true, align: 'LEFT', num: k[2] }), cell('', PALE)])]),
    ...items.flatMap((_, i) => [...merge(range(id, 2, 3, i * 2, i * 2 + 2)), ...merge(range(id, 3, 4, i * 2, i * 2 + 2))])];

  // sheet: propiedades actuales de la pestaña, o nada si hay que crearla.
  // current: la pestaña ya tiene las columnas de esta versión.
  function monthRequests(key, rows, sheet, titles = [], current = !!sheet) {
    const table = C.breakdown(rows.map(r => [r[1], r[2], r[6], r[8]])).flatMap(c => [[c.name, '', c.time, c.pay, true], ...c.projects.map(p => ['', p.name || 'Sin proyecto', p.time, p.pay, false])]);
    const id = key, need = Math.max(sheet?.gridProperties?.rowCount || 60, Math.max(rows.length, table.length) + FIRST + 10), out = [];
    const title = titles.includes(monthTitle(key)) ? `${monthTitle(key)} (jornadas)` : monthTitle(key);
    if (!sheet) out.push({ addSheet: { properties: { sheetId: id, title, gridProperties: { rowCount: need, columnCount: COLS, frozenRowCount: 6, hideGridlines: true }, tabColorStyle: { rgbColor: VIS } } } });
    else { const columnCount = Math.max(COLS, sheet.gridProperties.columnCount || 0);
      if (need > sheet.gridProperties.rowCount || columnCount > sheet.gridProperties.columnCount) out.push({ updateSheetProperties: { properties: { sheetId: id, gridProperties: { rowCount: need, columnCount } }, fields: 'gridProperties.rowCount,gridProperties.columnCount' } }); }
    const hide = (i, hiddenByUser) => ({ updateDimensionProperties: { range: { sheetId: id, dimension: 'COLUMNS', startIndex: i, endIndex: i + 1 }, properties: { hiddenByUser }, fields: 'hiddenByUser' } });
    if (!sheet || !current) out.push(...band(id, monthTitle(key), COLS), hide(8, false), ...[110, 180, 180, 80, 80, 110, 120, 100, 110, 80, 24, 180, 180, 120, 110].map((w, i) => width(id, i, w)), hide(DEV, true),
      put(range(id, 2, 4, 8, 9), [[cell('', PALE)], [cell('', PALE)]]), put(range(id, 5, need, 10, 11), []),
      put(range(id, 5, 6, 0, 10), [head(['Día', 'Cliente', 'Proyecto', 'Entrada', 'Salida', 'Pausa', 'Horas', 'Tarifa/h', 'Importe', 'Dispositivo'], 3)]),
      put(range(id, 5, 6, 11, COLS), [head(['Total por cliente', 'Proyecto', 'Horas', 'Importe'], 2)]));
    const nums = [DAY, null, null, TIME, TIME, HOURS, HOURS, EURO, EURO, null];
    out.push(...kpis(id, [['Horas trabajadas', { formula: '=SUM(G7:G)' }, HOURS], ['Importe', { formula: '=SUM(I7:I)' }, EURO], ['Jornadas', { formula: '=COUNT(G7:G)' }, INT], ['Clientes', table.filter(t => t[4]).length, INT]]),
      put(range(id, FIRST, need, 0, 10), rows.map((r, n) => r.map((v, i) => cell(v, n % 2 ? PALE : WHITE, { num: nums[i], align: i < 3 ? 'LEFT' : 'RIGHT', bold: i === 6, line: true })))),
      put(range(id, FIRST, need, 11, COLS), table.map(([c, p, h, e, bold]) => { const bg = bold ? PALE : WHITE, o = { line: true, bold }; return [cell(c, bg, o), cell(p, bg, o), cell(h, bg, { ...o, num: HOURS, align: 'RIGHT' }), cell(e, bg, { ...o, num: EURO, align: 'RIGHT' })]; })));
    return out;
  }

  // empty: aún no hay horas; se quita el gráfico porque Google mostraría una escala negativa.
  // months: [{ sheetId, title }]. La portada enlaza con cada mes mediante fórmulas.
  function homeRequests(months, home, empty) {
    const id = 0, out = [], list = months.filter(m => isMonth(m.sheetId)).sort((a, b) => a.sheetId - b.sheetId), end = FIRST + Math.max(1, list.length);
    const need = Math.max(home?.properties?.gridProperties?.rowCount || 0, 60, end + 10), chart = home?.charts?.some(c => c.chartId === 1), ready = chart || home?.properties?.gridProperties?.hideGridlines;
    const src = c => ({ sourceRange: { sources: [range(id, 5, end, c, c + 1)] } });
    const spec = { title: 'Horas por mes', fontName: 'Roboto', titleTextFormat: { bold: true, fontSize: 14, foregroundColorStyle: { rgbColor: INK } }, basicChart: { chartType: 'COLUMN', legendPosition: 'NO_LEGEND', headerCount: 1, axis: [{ position: 'LEFT_AXIS', viewWindowOptions: { viewWindowMode: 'EXPLICIT', viewWindowMin: 0 } }],
      domains: [{ domain: src(0) }], series: [{ series: src(2), targetAxis: 'LEFT_AXIS', colorStyle: { rgbColor: INK } }] } };
    if (!home) out.push({ addSheet: { properties: { sheetId: id, title: 'Resumen', index: 0 } } });
    if (!ready) out.push({ updateSheetProperties: { properties: { sheetId: id, title: 'Resumen', gridProperties: { rowCount: need, columnCount: 12, frozenRowCount: 2, hideGridlines: true }, tabColorStyle: { rgbColor: INK } },
      fields: 'title,gridProperties.rowCount,gridProperties.columnCount,gridProperties.frozenRowCount,gridProperties.hideGridlines,tabColorStyle' } },
      ...band(id, 'Mis jornadas', 12), ...[170, 100, 140, 130, 90, 90, 90, 90, 90, 90, 90, 90].map((w, i) => width(id, i, w)),
      put(range(id, 5, 6, 0, 4), [head(['Mes', 'Jornadas', 'Horas', 'Importe'], 1)]));
    else if (need > home.properties.gridProperties.rowCount) out.push({ updateSheetProperties: { properties: { sheetId: id, gridProperties: { rowCount: need } }, fields: 'gridProperties.rowCount' } });
    if (empty) { if (chart) out.push({ deleteEmbeddedObject: { objectId: 1 } }); }
    else if (!chart) out.push({ addChart: { chart: { chartId: 1, spec, position: { overlayPosition: { anchorCell: { sheetId: id, rowIndex: 5, columnIndex: 5 }, widthPixels: 600, heightPixels: 320 } } } } });
    else out.push({ updateChartSpec: { chartId: 1, spec } });
    const ref = (m, a1) => ({ formula: `='${m.title.replace(/'/g, "''")}'!${a1}` });
    out.push(...kpis(id, [['Horas en total', { formula: '=SUM(C7:C)' }, HOURS], ['Importe en total', { formula: '=SUM(D7:D)' }, EURO]]),
      put(range(id, FIRST, need, 0, 4), list.map((m, n) => { const bg = n % 2 ? PALE : WHITE, o = { line: true, align: 'RIGHT' };
        return [cell(m.title, bg, { line: true, bold: true }), cell(ref(m, 'E4'), bg, { ...o, num: INT }), cell(ref(m, 'A4'), bg, { ...o, num: HOURS }), cell(ref(m, 'C4'), bg, { ...o, num: EURO })]; })));
    return out;
  }
  const localeRequest = tz => ({ updateSpreadsheetProperties: { properties: { locale: 'es_ES', timeZone: tz }, fields: 'locale,timeZone' } });

  root.Sheets = { ownRows, mergeRows, parseTab, monthRequests, homeRequests, localeRequest, monthKey, monthTitle, isMonth, serial };
  if (typeof module !== 'undefined') module.exports = root.Sheets;
})(typeof globalThis !== 'undefined' ? globalThis : this);
