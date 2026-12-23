// Read only the main Word part. Never render embedded content or follow relationships.
async function wordBlocks(file) {
  if (!/\.docx$/i.test(file.name) || file.size > 60_000_000) throw Error('Chọn DOCX tối đa 60 MB.');
  const bytes = await file.arrayBuffer(), view = new DataView(bytes);
  const u32 = i => view.getUint32(i, true), u16 = i => view.getUint16(i, true);
  const decoder = new TextDecoder();
  let end = bytes.byteLength - 22;
  while (end >= Math.max(0, bytes.byteLength - 65557) && u32(end) !== 0x06054b50) end--;
  if (end < 0 || u32(end) !== 0x06054b50) throw Error('DOCX không hợp lệ.');
  for (let pos = u32(end + 16); pos < end && u32(pos) === 0x02014b50;) {
    const name = decoder.decode(bytes.slice(pos + 46, pos + 46 + u16(pos + 28)));
    const local = u32(pos + 42), method = u16(pos + 10), size = u32(pos + 20);
    pos += 46 + u16(pos + 28) + u16(pos + 30) + u16(pos + 32);
    if (name !== 'word/document.xml') continue;
    if (![0, 8].includes(method) || u16(local + 6) & 1) break;
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    let stream = file.slice(start, start + size).stream();
    if (method === 8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader();
    let xml = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      xml += decoder.decode(value, { stream: true });
      if (xml.length > 8000000) { await reader.cancel(); throw Error('Nội dung Word quá lớn.'); }
    }
    if (/<!DOCTYPE/i.test(xml)) break;
    const tree = new DOMParser().parseFromString(xml + decoder.decode(), 'application/xml');
    const nodes = (el, tag) => [...el.getElementsByTagNameNS('*', tag)];
    const body = nodes(tree, 'body')[0];
    if (!body || tree.querySelector('parsererror')) break;
    const text = p => nodes(p, 't').map(t => t.textContent).join('').normalize().replace(/\s+/g, ' ').trim();
    return {
      lines: nodes(body, 'p').map(text).filter(Boolean),
      tables: nodes(body, 'tbl').map(t => nodes(t, 'tr').map(row =>
        nodes(row, 'tc').map(cell => nodes(cell, 'p').map(text).join(' ').trim())))
    };
  }
  throw Error('Không đọc được nội dung DOCX.');
}

function officialFields({ lines }) {
  const head = lines.slice(0, 24);
  const stop = head.findIndex(s => /^Kính gửi/i.test(s));
  if (stop >= 0) head.splice(stop);
  const index = head.findIndex(s => /^Số\s*:/i.test(s));
  const no = index < 0 ? '' : head[index].split(':').slice(1).join('').replace(/\s+/g, '');
  const summary = head.find(s => /^V\s*\/\s*v\b/i.test(s)) ||
    (index >= 0 && !/ngày|độc lập|cộng ho[àa]/i.test(head[index + 1]) ? head[index + 1] : '');
  const agency = head.find(s => !/^(cộng h[oò][aà]|độc lập|số\b)/i.test(s) && /\p{Lu}/u.test(s) && s === s.toUpperCase());
  const match = head.join(' ').match(/,\s*ngày\s*(\d{1,2})\s*tháng\s*(\d{1,2})\s*năm\s*(\d{4})/i);
  const iso = match && [match[3], match[2].padStart(2,'0'), match[1].padStart(2,'0')].join('-');
  const date = iso && Number.isFinite(Date.parse(iso)) && new Date(iso).toISOString().startsWith(iso) ? iso : '';
  return { no: /\d/.test(no) ? no : '', summary, agency, date };
}

const surveyMetrics = [
  [/tổng số vi xử lý ảo/i, 'vCPU', /^vCPU$/i],
  [/tổng số bộ nhớ/i, 'RAM (GB)', /^RAM( \(GB\))?$/i],
  ...['Block','File','Object'].map(kind => [new RegExp('dung lượng lưu trữ dạng ' + kind, 'i'),
    kind + ' Storage (TB)', new RegExp('^(Disk / )?' + kind + '( Storage)?( \\(TB\\))?$', 'i')])
];

function surveyFields({ lines, tables }) {
  const firstSection = lines.findIndex(line =>
    /^I[.)]\s*Thông tin (?:chung|cấp phát tài nguyên máy chủ)/i.test(line));
  const secondSection = lines.findIndex((line, index) => index > firstSection && /^II[.)]/i.test(line));
  const table = tables.find(rows => rows[0]?.some(cell => /^DMZ$/i.test(cell)));
  const cols = ['dmz', 'db', 'app'].map(key => table?.[0].findIndex(cell => cell.toLowerCase() === key));
  if (firstSection < 0 || !table || cols.includes(-1)) {
    throw Error('Chưa nhận diện được mẫu Phiếu 01 hoặc thiếu cột DMZ, DB, App.');
  }

  const isSecondTemplate = /^I[.)]\s*Thông tin cấp phát/i.test(lines[firstSection]);
  const template = isSecondTemplate ? 'Mẫu 2' : 'Mẫu 1';
  const header = lines.slice(0, firstSection);
  const systemSection = lines.slice(firstSection + 1, secondSection < 0 ? undefined : secondSection);
  const field = (section, label) => {
    for (const line of section) {
      if (!label.test(line)) continue;
      const value = line.replace(label, '').replace(/^[.…_\s]+|[.…_\s]+$/g, '');
      if (value) return value;
    }
    return '';
  };
  const agencyLabel = isSecondTemplate ? 'Bộ phận phụ trách' : 'Bộ/ngành chủ quản';
  const info = {
    unit: field(header, /^Tên đơn vị\s*:/i),
    agency: isSecondTemplate
      ? field(header, /^Bộ phận phụ trách\s*:/i)
      : field(header, /^Bộ\s*\/\s*ngành chủ quản\s*:/i),
    system: field(systemSection, /^(?:\d+[.)]\s*)?Tên hệ thống\s*:/i)
  };
  const totals = [], warnings = [];
  if (!info.unit) warnings.push('Thiếu Tên đơn vị.');
  if (!info.agency) warnings.push('Thiếu ' + agencyLabel + '. Nhập Cơ quan quản lý thủ công.');
  if (!info.system) warnings.push('Thiếu Tên hệ thống.');

  const groups = [];
  for (const [pattern, label, column] of surveyMetrics) {
    const labelIndex = table[0].findIndex(cell => /^Nội dung cần khảo sát$/i.test(cell));
    const rows = table.slice(1).map(row => ({
      name: row[labelIndex >= 0 ? labelIndex : 1]?.trim() || '',
      cells: cols.map(index => row[index]?.trim() || '')
    })).filter(row => pattern.test(row.name));
    if (!rows.length) { warnings.push('Thiếu dòng ' + label + '.'); continue; }
    const categorized = label === 'vCPU' || label === 'RAM (GB)';
    const isDetail = row => categorized && /APP\s*\/\s*WEB\s*\/\s*MGMT|\bDB\b/i.test(row.name);
    const details = rows.filter(isDetail);
    const summary = rows.filter(row => !isDetail(row));
    const complete = details.some(row => /APP\s*\//i.test(row.name)) && details.some(row => /\bDB\b/i.test(row.name));
    const selected = details.length && (complete || !summary.length) ? details : summary;
    groups.push({ label, column, rows, selected, details, summary, complete });
  }
  const survey = { template, agencyLabel, info, groups, initialWarnings: warnings,
    detailRows: groups.flatMap(group => group.rows.map(row => ({ row, group, used: group.selected.includes(row) }))) };
  recalculateSurvey(survey);
  return survey;
}

function recalculateSurvey(survey) {
  const totals = [], warnings = [...survey.initialWarnings];
  const sumRows = (rows, label) => {
    let sum = 0, hasValue = false, invalid = false;
    const targetUnit = label === 'vCPU' ? '' : label === 'RAM (GB)' ? 'GB' : 'TB';
    for (const row of rows) {
      for (const [index, cell] of row.cells.entries()) {
        if (!cell || /^[.…_]+$/.test(cell)) continue;
        hasValue = true;
        if (/^không$/i.test(cell)) continue;
        const match = cell.match(/^(\d+(?:[.,]\d{1,6})?)\s*(GB|TB)?$/i);
        if (!match || (match[2] && !targetUnit)) {
          warnings.push(`${row.name} · ${['DMZ', 'DB', 'App'][index]} · “${cell}” cần kiểm tra.`);
          invalid = true;
          continue;
        }
        const unit = match[2]?.toUpperCase() || targetUnit;
        const value = Number(match[1].replace(',', '.'));
        if (unit !== targetUnit) warnings.push(`${row.name} · ${['DMZ', 'DB', 'App'][index]} · Đã quy đổi ${unit} sang ${targetUnit}.`);
        sum += unit === targetUnit ? value : unit === 'TB' ? value * 1000 : value / 1000;
      }
    }
    if (sum > Number.MAX_SAFE_INTEGER) {
      warnings.push(label + ' vượt phạm vi số có thể xử lý.');
      invalid = true;
    }
    return { invalid, value: hasValue && !invalid ? String(+sum.toFixed(6)) : null };
  };
  for (const { label, column, selected, details, summary, complete } of survey.groups) {
    const result = sumRows(selected, label);
    if (details.length && summary.length) {
      warnings.push(label + (selected === details ? ' dùng các dòng chi tiết.' : ' dùng dòng tổng vì thiếu dòng chi tiết.'));
      if (complete) {
        const comparison = sumRows(summary, label);
        if (result.value !== null && comparison.value !== null && result.value !== comparison.value) {
          warnings.push(label + ' có chênh lệch giữa dòng tổng và các dòng chi tiết.');
        }
      }
    }
    if (result.value !== null) totals.push({ label, column, value: result.value });
  }
  survey.totals = totals;
  survey.warnings = warnings;
}

function fillBlank(root, fields) {
  let count = 0;
  for (const [key, value] of Object.entries(fields)) {
    const input = root.querySelector('[data-word="' + key + '"], [name="' + key + '"]');
    if (value && input && !input.value.trim()) { input.value = value; count++; }
  }
  return count;
}

function bindOfficial(root) {
  const picker = root.querySelector('[type=file]'), status = root.querySelector('[role=status]');
  picker.onchange = async () => {
    const file = [...picker.files].find(f => /\.docx$/i.test(f.name));
    const selection = picker.files;
    status.textContent = file ? 'Đang đọc văn bản…' : '';
    if (!file) return;
    try {
      const fields = officialFields(await wordBlocks(file));
      if (picker.files !== selection) return;
      status.textContent = 'Đã điền ' + fillBlank(root, fields) + '/4 trường. Kiểm tra lại trước khi lưu.';
    } catch {
      if (picker.files === selection) status.textContent = 'Frontend · DOCX_READ: Không đọc được văn bản. Vui lòng nhập tay.';
    }
  };
}

function wordForm(doc, quick = '') {
  const types = quick ? [quick] : catalogTypesV7;
  const attr = key => quick ? 'data-word="' + key + '"' : 'name="' + key + '"';
  return `<div class="word-entry">
    <div class="word-pair">
      <label class="field"><span>Loại văn bản <b class="required">*</b></span>
        <select ${quick ? 'disabled' : 'name="documentType" required'}>${types.map(t => `<option ${t === (doc.documentType || doc.type) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
      </label>
      <label class="field"><span>Tệp đính kèm</span><input type="file" ${quick ? '' : 'name="catalogFile"'} multiple></label>
    </div>
    <div role="status"${quick ? '' : ' class="small muted"'}></div>
    <div class="word-pair">
      <label class="field"><span>Số văn bản (không bắt buộc)</span><input type="text" ${attr('no')} value="${esc(doc.no || '')}"></label>
      <label class="field"><span>Ngày phát hành</span><input type="date" ${attr('date')} value="${esc(doc.date || '')}"></label>
    </div>
    <label class="field"><span>Trích yếu</span><textarea ${attr('summary')}>${esc(doc.summary || '')}</textarea></label>
    <label class="field"><span>Cơ quan ban hành</span><input type="text" ${attr('agency')} value="${esc(doc.agency || '')}"></label>
    <label class="field"><span>Ghi chú</span><textarea ${attr('note')}>${esc(doc.note || '')}</textarea></label>
  </div>`;
}

function quickWordPanel(type) {
  const registration = type === 'Công văn';
  return `<div class="resource-quick-document-v7" data-quick="${type}" hidden>
    ${wordForm({}, type)}
    <button class="btn primary" type="button">${registration ? 'Lưu vào danh mục và chọn' : 'Thêm vào bản nháp'}</button>
    <p>${registration ? 'Công văn vẫn được lưu nếu hủy tạo tài nguyên.' : 'Văn bản sẽ được lưu cùng tài nguyên.'}</p>
  </div>`;
}

// Transient state survives drawer redraws without entering the resource/task payload.
const wordDrafts = new WeakMap();
function bindSurvey(form, draft, ui, capture) {
  const picker = form.querySelector('#surveyFile');
  const preview = form.querySelector('#surveyPreview');
  function clearImportedValues() {
    for (const key of ui.importedInfo || []) form.elements[key].value = '';
    for (const { documentId, column } of ui.importedCells || []) {
      const row = draft.documentAppendices?.[documentId]?.rows?.[0];
      if (row) row[column] = '';
      for (const input of form.querySelectorAll('[data-appendix-kind-v7="shared"][data-appendix-row-v7="0"]')) {
        if (input.dataset.appendixDocV7 === documentId && input.dataset.appendixColV7 === column) input.value = '';
      }
    }
    ui.importedInfo = [];
    ui.importedCells = [];
    capture();
  }
  function apply(editedGroup, syncTotal = true) {
    if (!ui.survey) return;
    const { totals, warnings, info, template, agencyLabel, detailRows } = ui.survey;
    const ids = draft.registeredDocumentIds;
    if (ids.length === 1 && !ui.target) ui.target = ids[0];
    const target = ids.includes(ui.target) ? ui.target : '';
    const notes = [...warnings];
    if (!totals.length && !Object.values(info).some(Boolean)) notes.push('Phiếu chưa có dữ liệu.');
    if (detailRows.length && !target) notes.push('Chọn một công văn đăng ký để nhận số liệu.');
    const cells = [...form.querySelectorAll('[data-appendix-kind-v7="shared"][data-appendix-row-v7="0"]')]
      .filter(input => input.dataset.appendixDocV7 === target);
    const updates = !syncTotal ? [] : editedGroup
      ? [totals.find(total => total.label === editedGroup.label) || { ...editedGroup, value: '' }]
      : totals;
    for (const { label, column, value } of updates) {
      const cell = cells.find(input => column.test(input.dataset.appendixColV7));
      if (!cell && target) notes.push(label + ' cần phân bổ thủ công.');
      if (cell && (!ui.applied || editedGroup)) {
        cell.value = value;
        const columnName = cell.dataset.appendixColV7;
        if (!ui.importedCells.some(entry => entry.documentId === target && entry.column === columnName)) {
          ui.importedCells.push({ documentId: target, column: columnName });
        }
      }
    }
    if (target) ui.applied = true;
    capture();
    const totalMarkup = totals.map(t => `<span>${esc(t.label)} · <b>${esc(t.value)}</b></span>`).join('');
    if (editedGroup) {
      preview.querySelector('.survey-values').innerHTML = totalMarkup;
      preview.querySelector('[data-survey-notes]').textContent = notes.join(' ');
      return;
    }
    preview.innerHTML = `<strong>${esc(ui.filename)}</strong>
      <div>${esc(template)} · Nguồn Cơ quan quản lý: ${esc(agencyLabel)}</div>
      <div class="survey-values">${totalMarkup}</div>
      ${detailRows.length ? `<div class="table-scroll survey-detail-scroll" tabindex="0" aria-label="Chi tiết tài nguyên theo vùng">
        <table class="dynamic-data-table survey-detail-table">
          <thead><tr><th>Tên dòng trong phiếu</th><th>DMZ</th><th>DB</th><th>App</th><th>Tính vào tổng</th></tr></thead>
          <tbody>${detailRows.map(({ row, used }, rowIndex) => `<tr><th scope="row">${esc(row.name)}</th>
            ${row.cells.map((cell, index) => `<td><input type="text" data-survey-row="${rowIndex}" data-survey-cell="${index}" aria-label="${esc(row.name + ' · ' + ['DMZ', 'DB', 'App'][index])}" value="${esc(cell)}"></td>`).join('')}<td>${used ? 'Có' : 'Không'}</td></tr>`).join('')}</tbody>
        </table>
      </div>` : ''}
      ${detailRows.length && ids.length && !target ? `<label class="field">Công văn nhận số liệu<select><option value="">Chọn công văn</option>${ids.map(id => {
        const doc = state.documents.find(d => d.id === id);
        return `<option value="${esc(id)}">${esc(doc?.no || doc?.summary || id)}</option>`;
      }).join('')}</select></label>` : ''}
      <div class="small" data-survey-notes>${esc(notes.join(' '))}</div>`;
    preview.querySelector('.survey-detail-table')?.addEventListener('input', event => {
      const input = event.target.closest('[data-survey-row]');
      if (!input) return;
      const { row, group, used } = detailRows[Number(input.dataset.surveyRow)];
      row.cells[Number(input.dataset.surveyCell)] = input.value.trim();
      recalculateSurvey(ui.survey);
      apply(group, used);
    });
    preview.querySelector('select')?.addEventListener('change', e => {
      if (e.target.value) { ui.target = e.target.value; apply(); }
    });
  }
  // Rebind completion to the live form when a document selection redraws the drawer.
  ui.finishSurvey = (file, survey, error) => {
    if (!form.isConnected) return;
    ui.reading = false;
    if (error) {
      ui.readError = 'Frontend · DOCX_READ: ' + error.message;
      preview.textContent = ui.readError;
      return;
    }

    ui.applied = false;
    ui.survey = survey;
    ui.surveyFile = file;
    ui.filename = file.name;
    for (const [key, value] of Object.entries(survey.info)) {
      form.elements[key].value = value || '';
      if (value) ui.importedInfo.push(key);
    }
    apply();
  };
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file) return;
    const request = Symbol('survey');
    ui.request = request;
    ui.reading = true;
    ui.readError = '';
    ui.survey = null;
    ui.surveyFile = null;
    ui.surveyAttachment = null;
    if (!draft.registeredDocumentIds.includes(ui.target)) ui.target = '';
    clearImportedValues();
    preview.textContent = 'Đang đọc phiếu…';
    let survey, error;
    try { survey = surveyFields(await wordBlocks(file)); }
    catch (failure) { error = failure; }
    if (ui.request === request) ui.finishSurvey(file, survey, error);
  };
  if (ui.reading) preview.textContent = 'Đang đọc phiếu…';
  else if (ui.readError) preview.textContent = ui.readError;
  else apply();
}

async function stageWord(panel, draft, type) {
  const data = Object.fromEntries([...panel.querySelectorAll('[data-word]')].map(el => [el.dataset.word, el.value.trim()]));
  const registration = type === 'Công văn';
  if (registration && data.no && state.documents.some(d => !d.archived &&
    (d.documentType || d.type) === type && normV7(d.no) === normV7(data.no))) {
    throw Error('Công văn đã tồn tại. Hãy chọn trong danh sách.');
  }
  const files = panel.dataset.savedId ? [] : await storeFiles(panel.querySelector('[type=file]').files);
  if (!panel.isConnected) return;
  if (!registration) return quickResourceDocumentV7(data, files);
  let id = panel.dataset.savedId;
  if (window.C12Api) {
    if (!id) {
      const saved = await C12Api.post('/documents', {
        documentType: type, documentNumber: data.no || null, issueDate: data.date || null,
        issuingAgency: data.agency || null, summary: data.summary || null, note: data.note || null,
        fileIds: files.map(file => file.id)
      });
      id = panel.dataset.savedId = saved.id;
    }
    const refreshed = await C12Api.loadWorkspace();
    if (!panel.isConnected) return;
    state = refreshed;
  } else {
    id = V7.id();
    state.documents.push({ ...data, id, type, documentType: type, files });
  }
  draft.registeredDocumentIds.push(id);
  draft.documentAppendices[id] = { columns: [], rows: [{}], privateRows: [] };
}

async function resourceAttachmentsWithSurvey(draft, form) {
  const attachments = [...(draft.attachments || [])];
  const ui = wordDrafts.get(draft);
  if (!ui?.surveyFile) return attachments;

  if (!ui.surveyAttachment) {
    const [uploaded] = await storeFiles([ui.surveyFile]);
    if (!form.isConnected || !uploaded?.id) return null;
    ui.surveyAttachment = uploaded;
  }

  if (!attachments.some(file => file.id === ui.surveyAttachment.id)) {
    attachments.push(ui.surveyAttachment);
  }
  return attachments;
}
