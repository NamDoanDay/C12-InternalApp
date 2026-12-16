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
  const part = lines.findIndex(s => /^I[.)]\s*Thông tin chung/i.test(s));
  const next = lines.findIndex(s => /^II[.)]/i.test(s));
  if (part < 0 || next <= part) throw Error('Chưa nhận diện được mục I và II của Phiếu 01.');
  const field = (pattern, from = 0) => lines.slice(from, next).find(s => pattern.test(s))
    ?.replace(pattern, '').replace(/^[.…\s_]+|[.…\s_]+$/g, '');
  const info = { unit: field(/^Tên đơn vị\s*:/i), agency: field(/^Bộ\s*\/\s*ngành chủ quản\s*:/i),
    system: field(/^Tên hệ thống\s*:/i, part + 1) };
  const table = tables.find(t => t[0]?.some(c => /^DMZ$/i.test(c)));
  const cols = ['dmz','db','app'].map(key => table?.[0].findIndex(c => c.toLowerCase() === key));
  if (!table || cols.includes(-1)) throw Error('Thiếu cột DMZ, DB hoặc App.');
  const totals = [], warnings = [];
  for (const [pattern, label, column] of surveyMetrics) {
    const row = table.find(r => r.some(c => pattern.test(c)));
    if (!row) { warnings.push('Thiếu dòng ' + label); continue; }
    const values = cols.map(i => row[i]).filter(s => s && !/^[.…_]+$/.test(s));
    if (!values.length) continue;
    const sum = values.reduce((n,s) => n + Number(s.replace(',', '.')), 0);
    if (!values.every(s => /^\d+([.,]\d{1,6})?$/.test(s)) || sum > Number.MAX_SAFE_INTEGER) {
      warnings.push('Kiểm tra số liệu ' + label); continue;
    }
    totals.push({ label, column, value: String(+sum.toFixed(6)) });
  }
  return { info, totals, warnings };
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
    <div role="status" class="small muted"></div>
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
    <p class="small muted">${registration ? 'Công văn vẫn được lưu nếu hủy tạo tài nguyên.' : 'Văn bản sẽ được lưu cùng tài nguyên.'}</p>
  </div>`;
}

// Transient state survives drawer redraws without entering the resource/task payload.
const wordDrafts = new WeakMap();
function bindSurvey(form, draft, ui, capture) {
  const picker = form.querySelector('#surveyFile');
  const preview = form.querySelector('#surveyPreview');
  function apply() {
    if (!ui.survey) return;
    const { totals, warnings, info } = ui.survey;
    const ids = draft.registeredDocumentIds;
    if (ids.length === 1 && !ui.target) ui.target = ids[0];
    const target = ids.includes(ui.target) ? ui.target : '';
    const notes = [...warnings];
    if (!totals.length && !Object.values(info).some(Boolean)) notes.push('Phiếu chưa có dữ liệu.');
    if (totals.length && !target) notes.push('Chọn một công văn đăng ký để nhận số liệu.');
    const cells = [...form.querySelectorAll('[data-appendix-kind-v7="shared"][data-appendix-row-v7="0"]')]
      .filter(input => input.dataset.appendixDocV7 === target);
    for (const { label, column, value } of totals) {
      const cell = cells.find(input => column.test(input.dataset.appendixColV7));
      if (!cell && target) notes.push(label + ' cần phân bổ thủ công.');
      if (cell && !ui.applied && !cell.value.trim()) cell.value = value;
      else if (cell && cell.value !== value) notes.push('Giữ giá trị đã nhập cho ' + label + '.');
    }
    if (target) ui.applied = true;
    capture();
    preview.innerHTML = `<strong>${esc(ui.filename)}</strong>
      <div class="survey-values">${totals.map(t => `<span>${esc(t.label)} · <b>${esc(t.value)}</b></span>`).join('')}</div>
      ${totals.length && ids.length && !target ? `<label class="field">Công văn nhận số liệu<select><option value="">Chọn công văn</option>${ids.map(id => {
        const doc = state.documents.find(d => d.id === id);
        return `<option value="${esc(id)}">${esc(doc?.no || doc?.summary || id)}</option>`;
      }).join('')}</select></label>` : ''}
      <div class="small">${esc(notes.join(' '))}</div>`;
    preview.querySelector('select')?.addEventListener('change', e => {
      if (e.target.value) { ui.target = e.target.value; apply(); }
    });
  }
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file) return;
    ui.survey = null; ui.surveyFile = null; ui.surveyAttachment = null;
    preview.textContent = 'Đang đọc Phiếu 01…';
    try {
      const survey = surveyFields(await wordBlocks(file));
      if (!form.isConnected || picker.files[0] !== file) return;
      ui.applied = false; ui.survey = survey; ui.surveyFile = file; ui.filename = file.name; ui.target = '';
      fillBlank(form, survey.info);
      apply();
    } catch (error) {
      if (picker.files[0] === file) preview.textContent = 'Frontend · DOCX_READ: ' + error.message;
    }
  };
  apply();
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
