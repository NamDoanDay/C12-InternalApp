const actualAllocation = { level: 'Địa phương', unit: '', documentId: '', search: '', system: '', unitSearch: '' };
const actualAllocationTables = [
  ['original', 'Tài nguyên cấp phát theo công văn'],
  ['actual', 'Tài nguyên thực tế đã sử dụng']
];
const actualAllocationNumber = (appendix, name) => appendix.numericColumns?.includes(name) || /^(v?cpu|v?gpu|ram|disk)(\b|\s)/i.test(name);
const actualAllocationValue = (cells, name) => Object.hasOwn(cells || {}, name) ? cells[name] : undefined;
const actualAllocationFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 6 });
const allocationNumericValue = value => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+(?:[.,]\d+)?$/.test(value.trim()))) return undefined;
  const number = typeof value === 'number' ? value : Number(value.trim().replace(',', '.'));
  return Number.isFinite(number) && number >= 0 ? number : undefined;
};

function allocationViewTabs() {
  return `<nav class="accent-tabs allocation-tabs" aria-label="Chế độ cấp phát">${[
    ['resources', 'Cấp phát theo công văn', 'file'], ['actual-allocations', 'Cấp phát thực tế', 'chart']
  ].map(([target, label, glyph]) => `<button type="button" class="accent-tab" data-page="${target}" aria-current="${page === target ? 'page' : 'false'}">${icon(glyph)}<span>${label}</span></button>`).join('')}</nav>`;
}

function allocationSourceRows(record, documentId) {
  const appendix = record.documentAppendices[documentId];
  const allocations = new Map((appendix.actualRows || []).filter(row => row.rowId).map(row => [row.rowId, row]));
  return resourceDisplayRowsV7(record, [documentId]).map(({ kind, i, data }) => {
    const sourceKey = `${kind}:${i}`;
    const rowId = appendix.rowIds?.[sourceKey];
    return {
      sourceKey, rowId, kind, index: i, agency: data?.agency || record.agency, system: data?.system || record.system,
      original: kind === 'private' ? data : appendix.rows?.[i] || {},
      actual: allocations.get(rowId)?.actual || {},
      remaining: allocations.get(rowId)?.remaining || {}
    };
  });
}

function actualAllocationBalance(original, actual) {
  if (typeof original !== 'number' || typeof actual !== 'number') return { balance: '—', ratio: '—', high: false };
  const ratio = original ? actual / original * 100 : null;
  return {
    balance: actualAllocationFormat.format(original - actual),
    ratio: ratio === null ? (actual > 0 ? '— · Vượt hạn mức' : '—') : `${ratio.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`,
    high: ratio === null ? actual > 0 : ratio >= 90
  };
}

function actualAllocationWorkspace() {
  const { level, unit, documentId, unitSearch, search, system } = actualAllocation;
  const regional = (state.resourceRecords || []).filter(record => normV7(record.level) === normV7(level) && record.unit);
  const units = [...new Set(regional.map(record => record.unit.trim()))].sort((a, b) => a.localeCompare(b, 'vi'));
  const unitRecords = regional.filter(record => record.unit.trim() === unit);
  const linkedIds = new Set(unitRecords.flatMap(record => record.registeredDocumentIds || []));
  const documents = state.documents.filter(doc => !doc.archived && (doc.documentType || doc.type) === 'Công văn' && linkedIds.has(doc.id));
  const doc = documents.find(item => item.id === documentId);
  const records = doc ? unitRecords.filter(record => record.registeredDocumentIds.includes(doc.id) && record.documentAppendices?.[doc.id]) : [];
  const displayed = records.filter(record => !system || record.id === system).flatMap(record =>
    allocationSourceRows(record, doc.id).filter(row => normV7(`${row.agency} ${row.system}`).includes(normV7(search))).map(row => ({ record, row }))
  );
  const listing = (items, field, key, selected, label, empty) => items.length
    ? items.map(item => `<button type="button" class="btn allocation-choice ${key(item) === selected ? 'active' : ''}" aria-pressed="${key(item) === selected}" data-allocation-${field}="${esc(key(item))}">${esc(label(item))}</button>`).join('')
    : `<p class="muted">${empty}</p>`;
  return head('Quản lý tài nguyên cấp phát thực tế') + `
    <div class="allocation-layout">
      <section class="surface allocation-panel allocation-selector">
        <h2>Đơn vị</h2>
        <div class="allocation-levels">${['Địa phương', 'Bộ ngành'].map(option => `<button type="button" class="btn ${option === level ? 'primary' : ''}" aria-pressed="${option === level}" data-allocation-level="${option}">${option}</button>`).join('')}</div>
        <input data-allocation-search="unitSearch" aria-label="Tìm đơn vị" placeholder="Tìm đơn vị…" value="${esc(unitSearch)}">
        <div class="allocation-list">${listing(units.filter(name => normV7(name).includes(normV7(unitSearch))), 'unit', unitKey, unit, unitKey, 'Chưa có đơn vị phù hợp.')}</div>
      </section>
      ${unit && units.includes(unit) ? `<section class="surface allocation-panel allocation-selector"><h2>Danh sách công văn</h2>
        <div class="allocation-list">${listing(documents, 'document', item => item.id, documentId, item => item.no || 'Công văn chưa có số', 'Đơn vị chưa có công văn đăng ký.')}</div></section>` : ''}
      ${doc ? `<section class="surface allocation-panel allocation-data">
        <div class="allocation-filters">
          <label class="allocation-search">${icon('search')}<input type="search" data-allocation-search="search" aria-label="Tìm cơ quan hoặc hệ thống" placeholder="Tìm cơ quan hoặc hệ thống…" value="${esc(search)}"></label>
          <select data-allocation-system aria-label="Lọc theo hệ thống"><option value="">Tất cả hệ thống</option>${records.map(record => `<option value="${esc(record.id)}" ${system === record.id ? 'selected' : ''}>${esc(record.system)}</option>`).join('')}</select>
        </div>
        <div class="allocation-actions allocation-table-actions">
          ${[['row','Thêm hàng'], ['column','Thêm cột']].map(([action,label]) => `<button type="button" class="btn" data-allocation-add="${action}" ${records.some(canEditResourceV7) ? '' : 'disabled'}>${esc(label)}</button>`).join('')}
        </div>
        ${actualAllocationTables.map(([kind, label]) => actualAllocationTable(kind, label, doc, displayed, resourceDocColumnsV7(doc.id, records))).join('')}
        ${allocationLegacyRows(records, doc.id)}
      </section>` : ''}
    </div>`;
}

const unitKey = name => name;

function actualAllocationTable(kind, label, doc, records, columns) {
  const rows = records.map(({ record, row }, index) => {
    const appendix = record.documentAppendices[doc.id];
    return `<tr><td>${index + 1}</td><td>${esc(row.agency)}</td><td>${esc(row.system)}</td>${columns.map(name => {
      const numeric = actualAllocationNumber(appendix, name);
      let usage = '';
      if (kind === 'actual' && numeric) {
        const { ratio, high } = actualAllocationBalance(allocationNumericValue(actualAllocationValue(row.original, name)), allocationNumericValue(actualAllocationValue(row.actual, name)));
        usage = `<small class="allocation-ratio ${high ? 'high' : ratio === '—' ? '' : 'low'}">Đã dùng: ${ratio}</small>`;
      }
      const value = allocationDisplayedValue(row, kind, name);
      return `<td class="${canEditResourceV7(record) ? 'allocation-editable' : ''}">${esc(typeof value === 'number' ? actualAllocationFormat.format(value) : value || '—')}${usage}${canEditResourceV7(record) ? `<button type="button" class="allocation-edit" aria-label="Sửa ${esc(name)} hàng ${index + 1}" data-allocation-cell="${kind}" data-allocation-row="${row.sourceKey}" data-allocation-column="${esc(name)}" data-allocation-record="${esc(record.id)}">${icon('edit')}</button>` : ''}</td>`;
    }).join('')}</tr>`;
  });
  const headingId = `allocation-table-${kind}`;
  return `<section class="allocation-table-panel"><h3 id="${headingId}">${label}</h3>
    <div class="allocation-scroll" tabindex="0" role="region" aria-label="${label}"><table class="data-table allocation-table" aria-labelledby="${headingId}">
      <thead><tr><th rowspan="2">STT</th><th rowspan="2">Cơ quan quản lý</th><th rowspan="2">Hệ thống</th>${columns.length ? `<th colspan="${columns.length}">Công văn ${esc(doc.no || 'chưa có số')}</th>` : ''}</tr>
      <tr>${columns.map(name => `<th>${esc(name)}</th>`).join('')}</tr></thead>
      <tbody>${rows.join('') || `<tr><td colspan="${3 + columns.length}">Chưa có hàng tài nguyên phù hợp.</td></tr>`}</tbody>
    </table></div></section>`;
}

function allocationDisplayedValue(row, kind, name) {
  return actualAllocationValue(row[kind], name) ?? (kind === 'remaining' ? actualAllocationValue(row.original, name) : undefined);
}

function allocationLegacyRows(records, documentId) {
  const legacy = records.flatMap(record => {
    const appendix = record.documentAppendices[documentId];
    const current = new Set(Object.values(appendix.rowIds || {}));
    return (appendix.actualRows || []).filter(row => !row.rowId || !current.has(row.rowId)).map(row => ({ record, row }));
  });
  if (!legacy.length) return '';
  const labels = ['Số gốc demo', 'Đã cấp thực tế', 'Còn lại'];
  return `<details class="allocation-legacy"><summary>Dữ liệu demo chưa ghép hàng (${legacy.length})</summary>
    ${legacy.map(({ record, row }) => `<div><strong>${esc(record.agency)} · ${esc(record.system)}</strong>
    ${actualAllocationTables.map(([kind], i) => `<p>${labels[i]}: ${esc(Object.entries(row[kind] || {}).map(([key, value]) => `${key}: ${value}`).join(' · ') || '—')}</p>`).join('')}</div>`).join('')}
  </details>`;
}

function bindActualAllocationWorkspace() {
  const root = document.querySelector('.allocation-layout');
  if (!root) return;
  root.onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    const { allocationLevel, allocationUnit, allocationDocument, allocationAdd, allocationCell, allocationRecord } = button.dataset;
    if (allocationLevel) Object.assign(actualAllocation, { level: allocationLevel, unit: '', documentId: '', unitSearch: '', search: '', system: '' });
    else if (allocationUnit) Object.assign(actualAllocation, { unit: allocationUnit, documentId: '', search: '', system: '' });
    else if (allocationDocument) Object.assign(actualAllocation, { documentId: allocationDocument, search: '', system: '' });
    else if (allocationAdd) return openAllocationAdd(allocationAdd);
    else if (allocationCell) return openAllocationCell(allocationRecord, allocationCell, button.dataset.allocationRow, button.dataset.allocationColumn);
    else return;
    render();
  };
  root.onchange = event => {
    if (event.target.matches('[data-allocation-system]')) {
      actualAllocation.system = event.target.value;
      render();
    }
  };
  root.oninput = event => {
    const field = event.target.dataset.allocationSearch;
    if (!field) return;
    const { value, selectionStart, selectionEnd } = event.target;
    actualAllocation[field] = value;
    render();
    const replacement = document.querySelector(`[data-allocation-search="${field}"]`);
    replacement?.focus();
    replacement?.setSelectionRange(selectionStart, selectionEnd);
  };
}

function allocationEditableRecords(documentId) {
  return state.resourceRecords.filter(record => record.unit.trim() === actualAllocation.unit &&
    normV7(record.level) === normV7(actualAllocation.level) && record.documentAppendices?.[documentId] && canEditResourceV7(record));
}

async function saveActualAllocation(record, documentId, rows) {
  const appendix = record.documentAppendices[documentId];
  const allowed = new Set(appendix.columns);
  const payload = rows.map(row => ({
    sourceKey: row.sourceKey,
    rowId: row.rowId,
    actual: Object.fromEntries(Object.entries(row.actual).filter(([name]) => allowed.has(name))),
    remaining: Object.fromEntries(Object.entries(row.remaining).filter(([name]) => allowed.has(name)))
  }));
  await C12Api.patch(`/resources/${record.id}/actual-allocations/${documentId}`, {
    version: record.version, schemaVersion: appendix.schemaVersion, rows: payload
  });
  closeOverlay();
  await refreshApiWorkspace();
}

function openAllocationCell(recordId, kind, sourceKey, name) {
  const documentId = actualAllocation.documentId;
  let record = allocationEditableRecords(documentId).find(item => item.id === recordId);
  if (!record) return;
  const appendix = record.documentAppendices[documentId];
  const initial = allocationSourceRows(record, documentId).find(row => row.sourceKey === sourceKey);
  if (!initial || !appendix.columns.includes(name)) return;
  if (kind === 'original') return resourceCellEditV7(recordId, initial.index, initial.kind, documentId, name);
  const numeric = actualAllocationNumber(appendix, name);
  if (kind === 'remaining' && numeric) return;
  modal(`Sửa ${name}`, allocationField(name, 'value', numeric, allocationDisplayedValue(initial, kind, name)) + '<p class="muted" data-allocation-conflict role="status" hidden></p>', async (data, form) => {
    const rows = allocationSourceRows(record, documentId);
    const row = rows.find(item => item.sourceKey === sourceKey);
    if (!row) throw Error('Hàng nguồn không còn tồn tại.');
    const value = data.value.trim();
    const cells = Object.entries(row[kind]).filter(([key]) => key !== name);
    if (value || kind === 'remaining') cells.push([name, numeric ? Number(value) : value]);
    row[kind] = Object.fromEntries(cells);
    try {
      await saveActualAllocation(record, documentId, rows.filter(item => Object.keys(item.actual).length || Object.keys(item.remaining).length));
    } catch (error) {
      if (error.code === 'STALE_VERSION' || error.code === 'STALE_SCHEMA_VERSION') {
        const latest = await C12Api.get(`/resources/${recordId}`).catch(() => null);
        const updated = latest?.appendices?.[documentId];
        if (updated?.columns.includes(name) && actualAllocationNumber(updated, name) === numeric) {
          const fresh = {
            ...record, version: latest.version, hardwareRows: latest.directRows || [],
            sharedHardwareRowCount: Math.max(1, ...Object.values(latest.appendices).map(app => app.sharedHardwareRowCount || 0)),
            registeredDocumentIds: (latest.registeredDocuments || []).map(doc => doc.id),
            documentAppendices: Object.fromEntries(Object.entries(latest.appendices).map(([id, app]) => [id, { ...app, rows: app.sharedRows }]))
          };
          const latestRow = allocationSourceRows(fresh, documentId).find(item => !initial.rowId ? item.sourceKey === sourceKey : item.sourceKey === sourceKey && item.rowId === initial.rowId);
          if (!latestRow) throw error;
          const notice = form.querySelector('[data-allocation-conflict]');
          const serverValue = allocationDisplayedValue(latestRow, kind, name);
          notice.textContent = `Giá trị mới nhất: ${serverValue ?? '—'}. Bấm Lưu thay đổi lần nữa nếu muốn áp dụng giá trị đang nhập.`;
          notice.hidden = false;
          record = fresh;
        }
      }
      throw error;
    }
  });
}

function allocationField(label, name, numeric, value = '') {
  return `<label class="field"><span>${esc(label)}</span><input name="${name}" value="${esc(value)}" ${numeric ? 'type="number" min="0" step="any"' : 'type="text" maxlength="2000"'}></label>`;
}

function openAllocationAdd(action) {
  const documentId = actualAllocation.documentId;
  const records = allocationEditableRecords(documentId);
  if (!records.length) return;
  if (action === 'row') return chooseResourceTableActionV7('row', { records, documentId });
  const choose = `<label>Hệ thống<select name="record" required>${records.map(record => `<option value="${esc(record.id)}" ${record.id === actualAllocation.system ? 'selected' : ''}>${esc(record.agency)} · ${esc(record.system)}</option>`).join('')}</select></label>`;
  const schema = records[0].documentAppendices[documentId];
  if (action === 'column') {
    modal('Thêm cột chung', `${choose}<label>Tên cột (kèm đơn vị nếu có)<input name="column" required maxlength="120"></label><label>Kiểu dữ liệu<select name="kind"><option value="text">Chữ</option><option value="number">Số</option></select></label>`, async data => {
      const record = records.find(item => item.id === data.record);
      const name = data.column.trim();
      if (!name || schema.columns.some(column => normV7(column) === normV7(name))) throw Error('Tên cột trống hoặc đã tồn tại.');
      await C12Api.patch(`/resources/${record.id}/appendices/${documentId}/schema`, {
        version: record.version, schemaVersion: schema.schemaVersion, columns: [...schema.columns, name],
        numericColumns: [...(schema.numericColumns || []), ...(data.kind === 'number' ? [name] : [])]
      });
      closeOverlay();
      await refreshApiWorkspace();
    });
    return;
  }
}
