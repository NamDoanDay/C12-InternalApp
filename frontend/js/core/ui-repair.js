'use strict';
const repairBaseBind = bindWorkspace;
bindWorkspace = function () {
  repairBaseBind();
  if (page === 'personnel' || page === 'accounts') {
    let nav = document.querySelector('.sidebar [data-page=personnel]');
    if (nav) { nav.classList.add('active'); nav.setAttribute('aria-current', 'page') }
  }
};


const knowledgeLevels = ['Trung ương', 'Địa phương'];
const knowledgeAgencies = ['Bộ Công an', 'Chính phủ', 'Quốc hội', 'Thủ tướng Chính phủ', 'Chủ tịch nước', 'Các cơ quan bộ ngành khác'];
const knowledgeTypes = M.DOCUMENT_TYPES;
knowledgeFilters = { level: '', agency: '', type: '', q: '' };
function knowledgeSelect(label, name, value, options, filter = false) { return `<label class="field"><span>${label}</span><select ${filter ? `data-knowledge-filter="${name}"` : `name="${name}" required`}><option value="">${filter ? 'Tất cả' : 'Chọn ' + label.toLowerCase()}</option>${[...new Set([...options, ...(value ? [value] : [])])].map(v => `<option ${value === v ? 'selected' : ''} value="${esc(v)}">${esc(v)}</option>`).join('')}</select></label>` }
knowledgeView = function () { let list = state.knowledge.filter(k => Object.entries(knowledgeFilters).every(([key, v]) => !v || k[key] === v)); return head('Kiến thức tổ', '', btn('Thêm kiến thức', 'add-knowledge', 'plus', 'primary')) + `<div class="knowledge-filters surface">${knowledgeSelect('Cấp ban hành', 'level', knowledgeFilters.level, knowledgeLevels, true)}${knowledgeSelect('Cơ quan ban hành', 'agency', knowledgeFilters.agency, [...knowledgeAgencies, ...state.knowledge.map(k => k.agency).filter(Boolean)], true)}${knowledgeSelect('Loại văn bản', 'type', knowledgeFilters.type, [...knowledgeTypes, ...state.knowledge.map(k => k.type)], true)}<button class="btn" id="clearKnowledgeFilters">Xóa bộ lọc</button></div><div class="knowledge-grid">${list.map(k => `<article class="surface knowledge-card"><span class="chip active">${esc(k.type)}</span><strong class="knowledge-number">Số: ${esc(k.no || 'Chưa cập nhật')}</strong><h3>${esc(k.title)}</h3><p class="muted">${esc(k.summary)}</p><div class="knowledge-meta"><span>Cấp ban hành: <strong>${esc(k.level || 'Chưa cập nhật')}</strong></span><span>Cơ quan ban hành: <strong>${esc(k.agency || 'Chưa cập nhật')}</strong></span><span>Ngày ban hành: ${k.date ? day(k.date) : '—'} · Ngày hiệu lực: ${k.effectiveDate ? day(k.effectiveDate) : '—'}</span></div><div class="knowledge-links">${[['Xem toàn văn', 'file'], ['Thuộc tính', 'settings'], ['Văn bản liên quan', 'book'], ['File đính kèm', 'folder']].map(([label, i]) => `<button class="btn primary knowledge-action" data-knowledge="${k.id}" data-knowledge-section="${label}">${icon(i)}${label}</button>`).join('')}</div></article>`).join('') || '<div class="empty surface">Không có kiến thức phù hợp.</div>'}</div>` };
knowledgeView = function () {
  let list = state.knowledge.filter(k => Object.entries(knowledgeFilters).every(([key, v]) => !v || k[key] === v));
  return head('Kiến thức tổ', '', admin() ? btn('Thêm kiến thức', 'add-knowledge', 'plus', 'primary') : '') + `
    <section class="surface knowledge-content-surface">
      <div class="knowledge-filter-bar">
        ${knowledgeSelect('Cấp ban hành', 'level', knowledgeFilters.level, knowledgeLevels, true)}
        ${knowledgeSelect('Cơ quan ban hành', 'agency', knowledgeFilters.agency, [...knowledgeAgencies, ...state.knowledge.map(k => k.agency).filter(Boolean)], true)}
        ${knowledgeSelect('Loại văn bản', 'type', knowledgeFilters.type, [...knowledgeTypes, ...state.knowledge.map(k => k.type).filter(Boolean)], true)}
        <button class="btn" id="clearKnowledgeFilters">Xóa bộ lọc</button>
      </div>
      <div class="knowledge-grid">
        ${list.map(k => `<article class="surface knowledge-card knowledge-card-document">
          <div class="knowledge-document-header"><span>${icon('file')}${esc(k.type || 'Chưa phân loại')}</span></div>
          <strong class="knowledge-number">${icon('checkCircle')} Số: ${esc(k.no || 'Chưa cập nhật')}</strong>
          <div class="knowledge-document-title"><span>${icon('book')}</span><h3>${esc(k.title)}</h3></div>
          ${k.summary ? `<p class="knowledge-document-summary">${icon('file')}<span>${esc(k.summary)}</span></p>` : ''}
          <dl class="knowledge-document-meta">
            <div><dt>${icon('users')} Cấp ban hành</dt><dd>${esc(k.level || 'Chưa cập nhật')}</dd></div>
            <div><dt>${icon('home')} Cơ quan ban hành</dt><dd>${esc(k.agency || 'Chưa cập nhật')}</dd></div>
            <div><dt>${icon('clock')} Ngày ban hành</dt><dd>${k.date ? day(k.date) : '—'}</dd></div>
            <div><dt>${icon('clock')} Ngày hiệu lực</dt><dd>${k.effectiveDate ? day(k.effectiveDate) : '—'}</dd></div>
          </dl>
          <div class="knowledge-links">${[['Xem toàn văn', 'file'], ['Thuộc tính', 'settings'], ['Văn bản liên quan', 'book'], ['File đính kèm', 'folder']].map(([label, i]) => `<button class="btn primary knowledge-action-link" data-knowledge="${k.id}" data-knowledge-section="${label}">${icon(i)}${label}</button>`).join('')}</div>
        </article>`).join('') || '<div class="empty surface">Không có kiến thức phù hợp.</div>'}
      </div>
    </section>`;
};
knowledgeForm = function (id) {
  if (!admin()) return toast('Chỉ admin được cập nhật kiến thức.');
  const item = state.knowledge.find(entry => entry.id === id) || {};
  const documents = state.documents.filter(document => !document.archived);
  let selectedFiles = [], uploadedFiles = [];
  modal(id ? 'Sửa kiến thức' : 'Thêm kiến thức', `<div class="form-grid">
    ${field('Tiêu đề', 'title', item.title, 'text', true)}
    ${field('Số văn bản', 'no', item.no, 'text', true)}
    ${knowledgeSelect('Cấp ban hành', 'level', item.level, knowledgeLevels)}
    <label class="field"><span>Cơ quan ban hành</span><input name="agency" required list="knowledgeAgencyOptions" value="${esc(item.agency || '')}">
      <datalist id="knowledgeAgencyOptions">${knowledgeAgencies.map(agency => `<option value="${esc(agency)}">`).join('')}</datalist>
    </label>
    ${knowledgeSelect('Loại văn bản', 'type', item.type, knowledgeTypes)}
    ${field('Ngày ban hành', 'date', item.date, 'date', true)}
    ${field('Ngày hiệu lực', 'effectiveDate', item.effectiveDate, 'date')}
    <label class="field span2"><span>Trích yếu</span><textarea name="summary" required>${esc(item.summary || '')}</textarea></label>
    <label class="field span2"><span>Nội dung toàn văn</span><textarea name="content">${esc(item.content || '')}</textarea></label>
    <label class="field span2"><span>Văn bản liên quan</span><select name="related" multiple>
      ${documents.map(document => `<option value="${esc(document.id)}" ${item.relatedDocumentIds?.includes(document.id) ? 'selected' : ''}>${esc(document.no || document.type)} · ${esc(document.summary || '')}</option>`).join('')}
    </select></label>
    <label class="field span2"><span>Tệp đính kèm</span><input name="knowledgeFiles" type="file" multiple></label>
  </div>`, async (data, form) => {
    if (!C12Api.authenticated) throw Error('Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại.');
    const selection = [...form.elements.knowledgeFiles.files];
    if (selection.length !== selectedFiles.length || selection.some((file, index) => file !== selectedFiles[index])) {
      uploadedFiles = await storeFiles(selection);
      selectedFiles = selection;
    }
    if (!form.isConnected) return;
    const relatedDocumentIds = [...form.elements.related.selectedOptions].map(option => option.value);
    const previousVisibleIds = documents.filter(document => item.relatedDocumentIds?.includes(document.id)).map(document => document.id);
    const payload = {
      title: data.title, documentNumber: data.no || null, documentType: data.type,
      issuingLevel: data.level, issuingAgency: data.agency, issueDate: data.date || null, effectiveDate: data.effectiveDate || null,
      summary: data.summary, body: data.content || null
    };
    if (!id || relatedDocumentIds.join() !== previousVisibleIds.join()) payload.relatedDocumentIds = relatedDocumentIds;
    if (!id || uploadedFiles.length) payload.fileIds = [...(item.files || []), ...uploadedFiles].map(file => file.id);
    const write = id ? C12Api.patch(`/knowledge/${encodeURIComponent(id)}`, { ...payload, version: item.version }) : C12Api.post('/knowledge', payload);
    await finishWorkspaceMutation(write, 'Đã lưu kiến thức.');
  });
};
const knowledgeDetailsBase = knowledgeDrawer;
knowledgeDrawer = function (id) {
  knowledgeDetailsBase(id);
  const item = state.knowledge.find(entry => entry.id === id);
  if (!item) return;
  const related = state.documents.filter(document => item.relatedDocumentIds?.includes(document.id));
  document.querySelector('#overlay .drawer-body .chip')?.insertAdjacentHTML('afterend', `
    <div class="detail-list knowledge-properties">${[['Số văn bản', item.no], ['Cấp ban hành', item.level], ['Cơ quan ban hành', item.agency], ['Ngày ban hành', item.date ? day(item.date) : ''], ['Ngày hiệu lực', item.effectiveDate ? day(item.effectiveDate) : '']].map(([label, value]) => `<div class="detail-pair"><span>${label}</span><span>${esc(value || 'Chưa cập nhật')}</span></div>`).join('')}</div>
    <section class="knowledge-fulltext"><h3>Toàn văn</h3><p>${esc(item.content || 'Chưa có nội dung toàn văn. Xem tệp đính kèm nếu có.')}</p></section>
    <section class="knowledge-related"><h3>Văn bản liên quan</h3>${related.length ? `<ul>${related.map(document => `<li>${esc(document.no || document.type)} · ${esc(document.summary || 'Chưa có trích yếu')}</li>`).join('')}</ul>` : '<p>Chưa bổ sung văn bản liên quan.</p>'}</section>`);
};
function catalogDetail(kind, id) { let d = docBy(kind, id); if (!d) return; drawer((kind === 'officials' ? 'Công văn ' : 'Văn bản ') + d.no, '', `<div class="document-detail"><span class="chip active">${kind === 'officials' ? 'Công văn' : 'Văn bản'}</span><div class="detail-list">${[['Số', d.no], ['Ngày phát hành', day(d.date)], ['Cơ quan ban hành', d.agency || '—'], ['Trích yếu', d.summary], ['Ghi chú', d.note || '—']].map(([k, v]) => `<div class="detail-pair"><span>${k}</span><span>${esc(v)}</span></div>`).join('')}</div><h3>Tệp đính kèm</h3>${(d.files || []).map(f => `<a class="document-file" href="${esc(f.data || state.files?.[f.id]?.url || '#')}" download="${esc(f.name)}">${icon('file')}${esc(f.name)}</a>`).join('') || '<p class="muted">Chưa có tệp đính kèm.</p>'}<div class="document-actions"><button class="btn" id="editCatalogDetail">${icon('edit')}Chỉnh sửa</button></div></div>`); $('#editCatalogDetail').onclick = () => catalogEdit(kind, id) }
const finalUIBind = bindWorkspace;
bindWorkspace = function () { finalUIBind(); $('#taskSearch')?.addEventListener('input', e => { taskSearch = e.target.value; let pos = e.target.selectionStart; render(); $('#taskSearch')?.focus(); $('#taskSearch')?.setSelectionRange(pos, pos) }); $$('[data-task]').forEach(e => e.onkeydown = k => { if (k.key === 'Enter') { k.preventDefault(); taskDrawer(e.dataset.task) } }); $$('[data-knowledge-filter]').forEach(e => e.onchange = () => { knowledgeFilters[e.dataset.knowledgeFilter] = e.value; render() }); $('#clearKnowledgeFilters')?.addEventListener('click', () => { knowledgeFilters = { level: '', agency: '', type: '' }; render() }); $$('[data-knowledge-section]').forEach(e => e.onclick = event => { event.stopPropagation(); knowledgeDrawer(e.dataset.knowledge); let target = { 'Thuộc tính': '.knowledge-properties', 'Xem toàn văn': '.knowledge-fulltext', 'Văn bản liên quan': '.knowledge-related', 'File đính kèm': '#attachKnowledge' }[e.dataset.knowledgeSection]; $(target)?.scrollIntoView({ block: 'center' }) }); const bindCatalogRows = () => $$('[data-catalog-edit]').forEach(e => { e.onclick = () => catalogDetail(e.dataset.kind, e.dataset.catalogEdit); e.onkeydown = k => { if (k.key === 'Enter') e.click() } }); bindCatalogRows(); $$('[data-catalog-search]').forEach(e => e.addEventListener('input', bindCatalogRows)) };
render();
