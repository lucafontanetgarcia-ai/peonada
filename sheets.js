/* Construye la hoja de Google: datos y diseño, sin red. */
(function (root) {
  'use strict';
  const C = root.Core || require('./core.js');
  const rgb = h => ({ red: parseInt(h.slice(1, 3), 16) / 255, green: parseInt(h.slice(3, 5), 16) / 255, blue: parseInt(h.slice(5, 7), 16) / 255 });
  const INK = rgb('#14213d'), VIS = rgb('#ffd21f'), PALE = rgb('#f3f5f9'), WHITE = rgb('#ffffff'), MUTED = rgb('#50607c'), LINE = rgb('#d3dae5');
  const HOURS = { type: 'TIME', pattern: '[h]" h "mm" min"' }, EURO = { type: 'NUMBER', pattern: '#,##0.00" €"' }, INT = { type: 'NUMBER', pattern: '0' };
  const TIME = { type: 'TIME', pattern: 'hh:mm' }, DAY = { type: 'DATE', pattern: 'ddd d mmm' };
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
    return [Math.floor(a), j.client, a, serial(j.end), Math.round(C.pauseMs(j) / C.MIN) / 1440, C.minutes(j) / 1440, j.rate / 100, C.pay(j) / 100, device];
  });
  // Conserva lo que enviaron otros dispositivos y sustituye lo de este.
  const mergeRows = (existing, own, device) => (existing || []).filter(r => r[8] && String(r[8]) !== device && typeof r[2] === 'number')
    .map(r => r.map((v, i) => i === 1 || i === 8 ? String(v) : Number(v) || 0)) // por si alguien tocó una celda
    .concat(own).sort((a, b) => a[2] - b[2]);

  function band(id, title, cols) {
    return [...merge(range(id, 0, 1, 0, cols)), height(id, 0, 64), height(id, 1, 6), height(id, 2, 30), height(id, 3, 44), height(id, 4, 14), height(id, 5, 34),
      put(range(id, 0, 2, 0, cols), [Array.from({ length: cols }, (_, i) => cell(i ? '' : title, INK, { color: WHITE, size: 22, bold: true })), Array.from({ length: cols }, () => cell('', VIS))])];
  }
  const kpis = (id, items) => [put(range(id, 2, 4, 0, items.length * 2), [
    items.flatMap(k => [cell(k[0], PALE, { color: MUTED, size: 10 }), cell('', PALE)]),
    items.flatMap(k => [cell(k[1], PALE, { size: 18, bold: true, align: 'LEFT', num: k[2] }), cell('', PALE)])]),
    ...items.flatMap((_, i) => [...merge(range(id, 2, 3, i * 2, i * 2 + 2)), ...merge(range(id, 3, 4, i * 2, i * 2 + 2))])];

  // sheet: propiedades actuales de la pestaña, o nada si hay que crearla.
  function monthRequests(key, rows, sheet, titles = []) {
    const id = key, need = Math.max(sheet?.gridProperties?.rowCount || 60, rows.length + FIRST + 10), out = [];
    const title = titles.includes(monthTitle(key)) ? `${monthTitle(key)} (jornadas)` : monthTitle(key);
    if (!sheet) out.push({ addSheet: { properties: { sheetId: id, title, gridProperties: { rowCount: need, columnCount: 13, frozenRowCount: 6, hideGridlines: true }, tabColorStyle: { rgbColor: VIS } } } },
      ...band(id, monthTitle(key), 13), ...[110, 210, 80, 80, 110, 120, 100, 110, 80, 24, 210, 120, 110].map((w, i) => width(id, i, w)),
      { updateDimensionProperties: { range: { sheetId: id, dimension: 'COLUMNS', startIndex: 8, endIndex: 9 }, properties: { hiddenByUser: true }, fields: 'hiddenByUser' } },
      put(range(id, 5, 6, 0, 9), [head(['Día', 'Cliente', 'Entrada', 'Salida', 'Pausa', 'Horas', 'Tarifa/h', 'Importe', 'Dispositivo'], 2)]),
      put(range(id, 5, 6, 10, 13), [head(['Por cliente', 'Horas', 'Importe'], 1)]));
    else if (need > sheet.gridProperties.rowCount) out.push({ updateSheetProperties: { properties: { sheetId: id, gridProperties: { rowCount: need } }, fields: 'gridProperties.rowCount' } });
    const by = new Map();
    for (const r of rows) { const x = by.get(r[1]) || [0, 0]; by.set(r[1], [x[0] + r[5], x[1] + r[7]]); }
    const nums = [DAY, null, TIME, TIME, HOURS, HOURS, EURO, EURO, null];
    out.push(...kpis(id, [['Horas trabajadas', { formula: '=SUM(F7:F)' }, HOURS], ['Importe', { formula: '=SUM(H7:H)' }, EURO], ['Jornadas', { formula: '=COUNT(F7:F)' }, INT], ['Clientes', by.size, INT]]),
      put(range(id, FIRST, need, 0, 9), rows.map((r, n) => r.map((v, i) => cell(v, n % 2 ? PALE : WHITE, { num: nums[i], align: i < 2 ? 'LEFT' : 'RIGHT', bold: i === 5, line: true })))),
      put(range(id, FIRST, need, 10, 13), [...by].sort((a, b) => b[1][1] - a[1][1]).map(([n, [h, e]]) => [cell(n, WHITE, { line: true }), cell(h, WHITE, { num: HOURS, align: 'RIGHT', line: true }), cell(e, WHITE, { num: EURO, align: 'RIGHT', line: true })])));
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

  root.Sheets = { ownRows, mergeRows, monthRequests, homeRequests, localeRequest, monthKey, monthTitle, isMonth, serial };
  if (typeof module !== 'undefined') module.exports = root.Sheets;
})(typeof globalThis !== 'undefined' ? globalThis : this);
