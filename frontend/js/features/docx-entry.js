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
  const governingBody = ['Bộ/ngành chủ quản', /^Bộ\s*\/\s*ngành chủ quản\s*:/i, header];
  const responsibleTeam = ['Bộ phận phụ trách', /^Bộ phận phụ trách\s*:/i, [...header, ...systemSection]];
  const [primary, fallback] = isSecondTemplate ? [responsibleTeam, governingBody] : [governingBody, responsibleTeam];
  const primaryAgency = field(primary[2], primary[1]);
  const agency = primaryAgency || field(fallback[2], fallback[1]);
  const agencyLabel = !primaryAgency && agency ? fallback[0] : primary[0];
  const info = {
    unit: field(header, /^Tên đơn vị\s*:/i),
    agency,
    system: field(systemSection, /^(?:\d+[.)]\s*)?Tên hệ thống\s*:/i)
  };
  const warnings = [];
  if (!info.unit) warnings.push('Thiếu Tên đơn vị.');
  if (!info.agency) warnings.push('Thiếu ' + primary[0] + '. Nhập Cơ quan quản lý thủ công.');
  else if (!primaryAgency) warnings.push('Thiếu ' + primary[0] + '. Dùng ' + fallback[0] + '.');
  if (!info.system) warnings.push('Thiếu Tên hệ thống.');

  const labelColumn = table[0].findIndex(cell => /^Nội dung cần khảo sát$/i.test(cell));
  const labelIndex = labelColumn >= 0 ? labelColumn : 1;
  const rows = table.slice(1).map((row, index) => ({
    name: row[labelIndex]?.trim() || '',
    cells: cols.map(column => row[column]?.trim() || ''),
    source: { row: index + 2 }
  }));
  return buildSurvey({ template, agencyLabel, info, source: { format: 'docx', table: tables.indexOf(table) + 1 } }, rows, warnings);
}

function buildSurvey(metadata, resourceRows, warnings) {
  const groups = [];
  for (const [pattern, label, column] of surveyMetrics) {
    if (metadata.metricLabels && !metadata.metricLabels.includes(label)) continue;
    const rows = resourceRows.filter(row => pattern.test(row.metricName || row.name));
    if (!rows.length) { warnings.push('Thiếu dòng ' + label + '.'); continue; }
    const categorized = label === 'vCPU' || label === 'RAM (GB)';
    const isDetail = row => categorized && /APP\s*\/\s*WEB\s*\/\s*MGMT|\bDB\b/i.test(row.name);
    const details = rows.filter(isDetail);
    const summary = rows.filter(row => !isDetail(row));
    const complete = details.some(row => /APP\s*\//i.test(row.name)) && details.some(row => /\bDB\b/i.test(row.name));
    const selected = details.length && (complete || !summary.length) ? details : summary;
    groups.push({ label, column, rows, selected, details, summary, complete });
  }
  const survey = { ...metadata, groups, initialWarnings: warnings,
    detailRows: groups.flatMap(group => group.rows.map(row => ({ row, group, used: group.selected.includes(row) }))) };
  recalculateSurvey(survey);
  return survey;
}

function parseSurveyQuantity(cell, targetUnit, numberStyle = 'decimal') {
  const text = cell.trim();
  if (!text || /^[.…_]+$/.test(text)) return { blank: true };
  if (/^không$/i.test(text)) return { value: 0 };
  const match = text.match(/^([\d.,]+)\s*(GB|TB)?$/i);
  if (!match || (match[2] && !targetUnit)) return null;
  const unit = match[2]?.toUpperCase() || targetUnit;
  const raw = match[1];
  let normalized = raw.replace(',', '.');
  if (/^\d{1,3}(?:\.\d{3})+,\d{1,6}$/.test(raw)) normalized = raw.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(?:,\d{3})+\.\d{1,6}$/.test(raw)) normalized = raw.replace(/,/g, '');
  else if (numberStyle === 'grouped-dot' && /^\d{1,3}(?:\.\d{3})+$/.test(raw)) normalized = raw.replace(/\./g, '');
  else if (numberStyle === 'grouped-comma' && /^\d{1,3}(?:,\d{3})+$/.test(raw)) normalized = raw.replace(/,/g, '');
  else if (numberStyle === 'ambiguous' && /^\d{1,3}[.,]\d{3}$/.test(raw)) return null;
  if (!/^\d+(?:\.\d{1,6})?$/.test(normalized)) return null;
  const quantity = Number(normalized);
  const value = unit === targetUnit ? quantity : unit === 'TB' ? quantity * 1000 : quantity / 1000;
  return Number.isFinite(value) ? { value, unit } : null;
}

function recalculateSurvey(survey) {
  const totals = [], warnings = [...survey.initialWarnings];
  let pendingReview = false;
  const sumRows = (rows, label) => {
    let sum = 0, hasValue = false, invalid = false;
    const targetUnit = label === 'vCPU' ? '' : label === 'RAM (GB)' ? 'GB' : 'TB';
    for (const row of rows) {
      for (const [index, cell] of row.cells.entries()) {
        const quantity = parseSurveyQuantity(cell, targetUnit, row.numberStyle);
        if (quantity?.blank) continue;
        hasValue = true;
        const location = `${row.name} · ${(survey.regions || ['DMZ', 'DB', 'App'])[index]}`;
        if (!quantity) {
          warnings.push(`${location} · “${cell}” cần kiểm tra.`);
          invalid = true;
          continue;
        }
        if (quantity.unit && quantity.unit !== targetUnit) {
          warnings.push(`${location} · Đã quy đổi ${quantity.unit} sang ${targetUnit}.`);
        }
        sum += quantity.value;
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
    const needsReview = selected.some(row => row.uncertain?.some(Boolean));
    if (needsReview) warnings.push(label + ' chưa được điền vì còn ô cần đối chiếu.');
    pendingReview ||= needsReview || result.invalid;
    if (details.length && summary.length) {
      warnings.push(label + (selected === details ? ' dùng các dòng chi tiết.' : ' dùng dòng tổng vì thiếu dòng chi tiết.'));
      if (complete) {
        const comparison = sumRows(summary, label);
        if (result.value !== null && comparison.value !== null && result.value !== comparison.value) {
          warnings.push(label + ' có chênh lệch giữa dòng tổng và các dòng chi tiết.');
        }
      }
    }
    if (!needsReview && result.value !== null) totals.push({ label, column, value: result.value });
  }
  survey.totals = totals;
  survey.warnings = warnings;
  survey.pendingReview = pendingReview;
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
function bindSurvey(form, draft, draftUi, ui, capture, panel, documentId) {
  const picker = panel.querySelector('[data-survey-file]');
  const preview = panel.querySelector('[data-survey-preview]');
  panel.querySelector('[data-pick-survey]').onclick = () => picker.click();
  const metadataLabels = [['unit', 'Tên đơn vị'], ['agency', 'Cơ quan quản lý'], ['system', 'Hệ thống']];
  const sharedCells = () => [...panel.querySelectorAll('[data-appendix-kind-v7="shared"][data-appendix-row-v7="0"]')];
  function syncImportedValues(totals) {
    const cells = sharedCells();
    const next = new Map();
    for (const { column, value } of totals) {
      const input = cells.find(cell => column.test(cell.dataset.appendixColV7));
      if (input) next.set(input.dataset.appendixColV7, value);
    }
    for (const input of cells) {
      const column = input.dataset.appendixColV7;
      const previous = ui.importedCells?.get(column);
      if (next.has(column)) {
        if (next.get(column) !== previous) input.value = next.get(column);
      } else if (previous !== undefined && input.value === previous) {
        input.value = '';
      }
    }
    ui.importedCells = next;
  }

  function resetSurveyFile() {
    syncImportedValues([]);
    ui.candidateFile = null;
    ui.surveyFile = null;
  }

  function updateReview() {
    const { totals, warnings, info } = ui.survey;
    const notes = [...warnings];
    if (!totals.length && !Object.values(info).some(Boolean)) notes.push('Phiếu chưa có dữ liệu.');
    for (const [key, label] of metadataLabels) {
      const existing = form.elements[key].value.trim().normalize('NFC');
      const imported = info[key]?.trim().normalize('NFC');
      if (existing && imported && existing !== imported) {
        notes.push(`${label} khác với phiếu. Giữ “${existing}”, phiếu ghi “${imported}”.`);
      }
    }
    const cells = sharedCells();
    for (const { label, column } of totals) {
      if (!cells.some(input => column.test(input.dataset.appendixColV7))) notes.push(label + ' cần phân bổ thủ công.');
    }
    preview.querySelector('.survey-values').innerHTML = totals.map(t =>
      `<span>${esc(t.label)} · <b>${esc(t.value)}</b></span>`).join('');
    preview.querySelector('[data-survey-notes-text]').textContent = notes.join(' ');
    preview.querySelector('[data-survey-confirmed]').hidden = !ui.importedCells?.size;
  }

  function syncSurvey() {
    if (!draft.registeredDocumentIds.includes(documentId) || !ui.candidateFile) return;
    const { totals, info, detailRows, extraRows, pendingReview } = ui.survey;
    const hasData = Object.values(info).some(Boolean) || detailRows.some(({ used, row }) =>
      used && row.cells.some(Boolean)) || Boolean(extraRows?.length);
    syncImportedValues(totals);
    if (hasData && !draftUi.systemMetadataImported) {
      draftUi.systemMetadataImported = true;
      fillBlank(form, info);
    }
    ui.pending = pendingReview;
    ui.surveyFile = hasData && !ui.pending ? ui.candidateFile : null;
    capture();
    form.dispatchEvent(new Event('survey:metadata'));
  }

  function apply() {
    if (!ui.survey) return;
    const { detailRows, extraRows, regions = ['DMZ', 'DB', 'App'] } = ui.survey;
    preview.innerHTML = `<div class="survey-file-line"><span>Tên file: </span><strong>${esc(ui.filename)}</strong></div>${appendixPicker()}
      <div class="survey-values"></div>
      ${detailRows.length ? `<div class="table-scroll survey-detail-scroll" tabindex="0" aria-label="Chi tiết tài nguyên theo vùng">
        <table class="dynamic-data-table survey-detail-table">
          <thead><tr><th>Tên dòng trong phiếu</th>${regions.map(region => `<th>${esc(region)}</th>`).join('')}<th>Trang</th><th>Tính vào tổng</th></tr></thead>
          <tbody>${detailRows.map(({ row, used }, rowIndex) => `<tr><th scope="row">${esc(row.name)}</th>
            ${row.cells.map((cell, index) => `<td><div class="survey-cell-editor"><input type="text" data-survey-row="${rowIndex}" data-survey-cell="${index}" aria-label="${esc(row.name + ' · ' + regions[index])}" value="${esc(cell)}">${row.uncertain?.[index] ? `<button type="button" class="survey-review-badge" data-verify-survey-cell aria-label="${esc('Cần đối chiếu · ' + row.name + ' · ' + regions[index])}">Cần đối chiếu</button>` : ''}</div></td>`).join('')}<td>${row.source?.page || '—'}</td><td>${used ? 'Có' : 'Không'}</td></tr>`).join('')}</tbody>
        </table>
      </div>` : ''}
      <span data-survey-confirmed role="status" hidden>Đã điền vào công văn này.</span>
      ${extraRows?.length ? `<ul>${extraRows.map(row => `<li>${esc(row.name)} · ${esc(row.value)} · Trang ${row.page} · Phân bổ thủ công</li>`).join('')}</ul>` : ''}
      <div class="small survey-notes" data-survey-notes><span class="survey-notes-icon" aria-hidden="true">${icon('alertTriangle')}</span><span data-survey-notes-text></span></div>`;
    preview.querySelector('.survey-detail-table')?.addEventListener('input', event => {
      const input = event.target.closest('[data-survey-row]');
      if (!input) return;
      const { row } = detailRows[Number(input.dataset.surveyRow)];
      row.cells[Number(input.dataset.surveyCell)] = input.value.trim();
      recalculateSurvey(ui.survey);
      syncSurvey();
    });
    preview.querySelector('.survey-detail-table')?.addEventListener('click', event => {
      const button = event.target.closest('[data-verify-survey-cell]');
      if (!button) return;
      const input = button.previousElementSibling;
      const { row, group } = detailRows[Number(input.dataset.surveyRow)];
      const unit = group.label === 'vCPU' ? '' : group.label === 'RAM (GB)' ? 'GB' : 'TB';
      if (!parseSurveyQuantity(input.value, unit, row.numberStyle)) { input.focus(); return; }
      row.uncertain[Number(input.dataset.surveyCell)] = false;
      input.focus();
      button.remove();
      recalculateSurvey(ui.survey);
      syncSurvey();
    });
    bindAppendixPicker();
    updateReview();
  }
  panel.refreshSurveyMetadata = () => { if (ui.survey && preview.querySelector('[data-survey-notes-text]')) updateReview(); };
  function appendixPicker() {
    if (!ui.pdfSections?.length) return '';
    return `<label class="field survey-appendix-picker"><span>Phụ lục PDF</span><select data-survey-appendix><option value="">Chọn phụ lục để điền</option>${ui.pdfSections.map((section, index) =>
      `<option value="${index}" ${ui.pdfIndex === index ? 'selected' : ''}>${esc(section.template + ' · ' + (section.info.system || 'Chưa có tên hệ thống') + ' · Trang ' + section.source.pages.join('–'))}</option>`).join('')}</select></label>`;
  }
  function renderAppendixChoice() {
    preview.innerHTML = `<div class="survey-file-line"><span>Tên file: </span><strong>${esc(ui.filename)}</strong></div>${appendixPicker()}`;
    bindAppendixPicker();
  }
  function bindAppendixPicker() {
    preview.querySelector('[data-survey-appendix]')?.addEventListener('change', event => {
      resetSurveyFile();
      capture();
      const index = event.target.value;
      if (index === '') {
        ui.pdfIndex = null;
        ui.survey = null;
        ui.pending = true;
        renderAppendixChoice();
        return;
      }
      ui.pdfIndex = Number(index);
      ui.finishSurvey(ui.pdfFile, ui.pdfSections[ui.pdfIndex]);
    });
  }
  // Rebind completion to the live form when a document selection redraws the drawer.
  ui.finishSurvey = (file, survey, error) => {
    if (!form.isConnected) return;
    ui.reading = false;
    if (error) {
      ui.readError = 'Frontend · ' + (/\.pdf$/i.test(file.name) ? 'PDF_READ' : 'DOCX_READ') + ': ' + error.message;
      preview.textContent = ui.readError;
      return;
    }

    ui.pending = true;
    ui.survey = survey;
    ui.candidateFile = file;
    ui.filename = file.name;
    apply();
    syncSurvey();
  };
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file) return;
    picker.value = '';
    ui.readController?.abort();
    const controller = new AbortController();
    ui.readController = controller;
    const request = Symbol('survey');
    ui.request = request;
    ui.reading = true;
    ui.readError = '';
    ui.pdfSections = null;
    ui.pdfIndex = null;
    ui.pdfFile = null;
    ui.survey = null;
    resetSurveyFile();
    ui.surveyAttachment = null;
    capture();
    ui.pending = false;
    ui.progress = 'Đang đọc phiếu…';
    ui.refreshSurveyPreview();
    let survey, error;
    try { survey = /\.pdf$/i.test(file.name) ? await readPdfSurveys(file, {
      signal: controller.signal,
      onProgress: (page, total) => {
        if (ui.request !== request) return;
        ui.progress = `Đang OCR tiếng Việt · Trang ${page}/${total}`;
        ui.refreshSurveyPreview();
      }
    }) : surveyFields(await wordBlocks(file)); }
    catch (failure) { error = failure; }
    if (ui.request !== request) return;
    if (Array.isArray(survey)) {
      ui.pdfSections = survey;
      ui.pdfFile = file;
      ui.pending = true;
      ui.filename = file.name;
      ui.reading = false;
      if (survey.length === 1) {
        ui.pdfIndex = 0;
        ui.finishSurvey(file, survey[0]);
      } else ui.refreshSurveyPreview();
    } else ui.finishSurvey(file, survey, error);
  };
  ui.refreshSurveyPreview = () => {
    if (!form.isConnected) return;
    if (ui.reading) {
      preview.innerHTML = `<span>${esc(ui.progress)}</span> <button type="button" class="btn" data-cancel-survey>Hủy đọc</button>`;
      preview.querySelector('[data-cancel-survey]').onclick = () => {
        ui.request = null;
        ui.readController.abort();
        ui.reading = false;
        ui.readError = 'Đã hủy đọc phiếu.';
        ui.refreshSurveyPreview();
      };
    }
    else if (ui.readError) preview.textContent = ui.readError;
    else if (ui.pdfSections && !ui.survey) renderAppendixChoice();
    else apply();
  };
  ui.refreshSurveyPreview();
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
  const surveys = wordDrafts.get(draft)?.surveys;
  for (const id of draft.registeredDocumentIds || []) {
    const survey = surveys?.get(id);
    if (!survey?.surveyFile || survey.reading || survey.pending) continue;
    if (!survey.surveyAttachment) {
      const [uploaded] = await storeFiles([survey.surveyFile]);
      if (!form.isConnected || !uploaded?.id) return null;
      survey.surveyAttachment = uploaded;
    }
    if (!attachments.some(file => file.id === survey.surveyAttachment.id)) {
      attachments.push(survey.surveyAttachment);
    }
  }
  return attachments;
}
