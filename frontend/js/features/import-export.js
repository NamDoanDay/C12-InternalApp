'use strict';
function taskImportPanel() { if (!formTask.unit.trim() || !formTask.agency.trim()) return toast('Nhập Đơn vị và Cơ quan quản lý trước khi nhập tệp.'); if (!formTask.officialIds.length) return toast('Chọn công văn trước khi nhập tài nguyên.'); $('#taskImportArea').innerHTML = `<section class="task-import-panel"><h3>Nhập phụ lục tài nguyên</h3><p class="small muted">Chỉ nhận dữ liệu khớp Đơn vị + Cơ quan của task. Công văn trong tệp phải được chọn trong phiếu. Kết quả chưa ghi vào hệ thống cho đến khi lưu task.</p><label class="field"><span>Chọn DOCX hoặc Excel mẫu</span><input id="taskImportFile" type="file" accept=".docx,.xlsx,.xls"></label><label class="field"><span>Hệ thống (cho DOCX)</span><input id="docxSystem" placeholder="Nhập hệ thống của tài nguyên"></label><button type="button" class="btn" id="readTaskImport">Trích xuất & xem trước</button><p id="taskImportMessage" role="status"></p><div id="taskImportPreview"></div></section>`; $('#taskImportFile').onchange = () => $('#taskImportFile').dataset.uploadedAt = M.now(); $('#readTaskImport').onclick = async () => { let f = $('#taskImportFile').files[0]; if (!f) return toast('Chọn tệp trước khi trích xuất.'); let uploadedAt = $('#taskImportFile').dataset.uploadedAt || M.now(); $('#readTaskImport').disabled = true; try { let parsed = []; if (/\.xlsx?$/i.test(f.name)) { if (!window.XLSX) throw Error('Chưa tải được thư viện Excel. Kiểm tra Internet rồi thử lại.'); let book = XLSX.read(await f.arrayBuffer(), { type: 'array' }); parsed = parseWorkbook(book.Sheets[book.SheetNames[0]], { level: 'Địa phương' }) } else if (/\.docx$/i.test(f.name)) { if (!window.mammoth) throw Error('Chưa tải được thư viện DOCX.'); let system = $('#docxSystem').value.trim(); if (!system) throw Error('Nhập tên hệ thống cho tệp DOCX.'); let result = await mammoth.extractRawText({ arrayBuffer: await f.arrayBuffer() }), values = {}; for (let line of result.value.split(/\r?\n/)) { let m = line.match(/^\s*([^:]{1,100})\s*:\s*(.+)$/); if (m) values[m[1].trim()] = m[2].trim() } if (!Object.keys(values).length) values['Nội dung trích xuất'] = result.value.trim(); parsed = [{ unit: formTask.unit, agency: formTask.agency, system, doc: docBy('officials', formTask.officialIds[0]).no, values }] } else throw Error('Chỉ hỗ trợ DOCX hoặc Excel mẫu.'); let norm = v => String(v).trim().toLocaleLowerCase('vi'), same = parsed.filter(r => norm(r.unit) === norm(formTask.unit) && norm(r.agency) === norm(formTask.agency)), mapped = same.map(r => ({ ...r, docId: formTask.officialIds.find(id => docBy('officials', id)?.no === r.doc) })).filter(r => r.docId), skipped = parsed.length - mapped.length; if (!mapped.length) throw Error(`Không có dòng khớp cặp Đơn vị/Cơ quan và công văn đã chọn (${parsed.length} snapshot nguồn). Dữ liệu chưa được nhập.`); $('#taskImportMessage').textContent = `Đọc ${mapped.length} snapshot phù hợp; bỏ qua ${skipped} snapshot khác đơn vị/cơ quan hoặc công văn chưa liên kết. Bạn có thể chỉnh trước khi thêm vào phụ lục.`; $('#taskImportPreview').innerHTML = `<div class="table-scroll"><table class="data-table"><thead><tr><th>Hệ thống</th><th>Công văn</th><th>Thông tin trích xuất</th></tr></thead><tbody>${mapped.map((r, i) => `<tr><td><input data-import-system="${i}" value="${esc(r.system)}"></td><td>${esc(r.doc)}</td><td>${Object.entries(r.values).map(([k, v]) => `<label class="field"><span>${esc(k)}</span><input data-import-value="${i}" data-import-key="${esc(k)}" value="${esc(v)}"></label>`).join('')}</td></tr>`).join('')}</tbody></table></div><button type="button" class="btn primary" id="applyTaskImport">Thêm kết quả vào phụ lục</button>`; $$('[data-import-system]').forEach(e => e.oninput = () => mapped[+e.dataset.importSystem].system = e.value); $$('[data-import-value]').forEach(e => e.oninput = () => mapped[+e.dataset.importValue].values[e.dataset.importKey] = e.value); $('#applyTaskImport').onclick = async () => { try { captureTaskForm(); let draft=formTask, refs = await storeFiles([f]); if(formTask!==draft)return; for (let row of mapped) { let item = formTask.resources.find(r => r.system.trim().toLowerCase() === row.system.trim().toLowerCase()); if (!item) { item = { id: M.id(), system: row.system, name: row.system, values: {}, docValues: {}, files: refs }; formTask.resources.push(item) } item.docValues ||= {}; item.docValues[row.docId] = M.clone(row.values); for (let key of Object.keys(row.values)) if (!formTask.resourceColumns.includes(key)) formTask.resourceColumns.push(key); let d = taskDocument('officials', row.docId); stageTaskDocument('officials',row.docId,{files:[...(d.files||[]),...refs],uploadedAt,confirmedAt:M.now()}) } renderTaskForm(); toast(`Đã đưa ${mapped.length} snapshot vào phiếu. Lưu task để xác nhận tài nguyên.`) } catch (err) { if($('#taskImportMessage'))$('#taskImportMessage').textContent = err.message } } } catch (err) { if($('#taskImportMessage'))$('#taskImportMessage').textContent = err.message } finally { $('#readTaskImport') && ($('#readTaskImport').disabled = false) } } }
const bindWorkspaceExtra = bindWorkspace; bindWorkspace = function () { bindWorkspaceExtra(); $$('[data-catalog-search]').forEach(e => e.oninput = () => { let kind = e.dataset.catalogSearch; $('#table-' + kind).innerHTML = catalogWorkspaceTable(kind, e.value); $$('[data-catalog-edit]').forEach(b => b.onclick = () => catalogEdit(b.dataset.kind, b.dataset.catalogEdit)) }); $('#clearResourceFilters')?.addEventListener('click', () => { resourceFilters = { official: '', document: '', self: false }; render() }); let addCol = () => { let candidates = visibleTasks().filter(t => t.type === 'document' && M.canEdit(state, me(), t)); if (!candidates.length) return toast('Tạo hoặc nhận một task theo công văn trước khi thêm cột.'); modal('Thêm cột tài nguyên', `${field('Tên cột', 'columnName', '', 'text', true)}<label class="field"><span>Task nguồn của cột</span><select name="taskId">${candidates.map(t => `<option value="${t.id}">${esc(t.code)} · ${esc(t.title)}</option>`).join('')}</select></label><p class="small muted">Cột lấy từ phụ lục của task. Các dòng của task có giá trị riêng; bảng tổng hợp hiển thị cột cùng nhóm công văn.</p>`, d => { let t = taskBy(d.taskId); if (!M.canEdit(state, me(), t)) throw Error('Không có quyền.'); if (!t.resourceColumns.includes(d.columnName)) t.resourceColumns.push(d.columnName); t.resources.forEach(r => { if (r.values[d.columnName] === undefined) r.values[d.columnName] = '' }); M.revision(t, session, 'Thêm cột tài nguyên', [{ field: 'Cột', new: d.columnName }]); done('Đã thêm cột vào task nguồn') }) }; $('#addProjectionColumn')?.addEventListener('click', addCol); let zoom = 1; $('#orgZoomIn')?.addEventListener('click', () => { zoom = Math.min(1.5, zoom + .1); $('#orgGraph').style.zoom = zoom; $('#orgZoomLabel').textContent = Math.round(zoom * 100) + '%' }); $('#orgZoomOut')?.addEventListener('click', () => { zoom = Math.max(.5, zoom - .1); $('#orgGraph').style.zoom = zoom; $('#orgZoomLabel').textContent = Math.round(zoom * 100) + '%' }); $$('[data-resource-key]').forEach(e => e.onkeydown = k => { if (k.key === 'Enter') { k.preventDefault(); resourceWorkspaceDrawer(e.dataset.resourceKey) } }) };
paths.bell = 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4';
const finalRender = render; render = function () { finalRender(); let notify = $('[data-action=notifications] svg'); if (notify) notify.innerHTML = `<path d="${paths.bell}"/>` };
render();
const workspaceBindFinal = bindWorkspace; bindWorkspace = function () { workspaceBindFinal(); $$('[data-catalog-edit]').forEach(e => e.onclick = () => catalogDrawer(e.dataset.kind, e.dataset.catalogEdit)) };
const workspaceBindAccounts = bindWorkspace;
bindWorkspace = function () {
  workspaceBindAccounts();
  if (admin() && page === 'accounts') {
    $$('[data-edit-account]').forEach(button => {
      button.onclick = () => editWorkspaceAccount(button.dataset.editAccount);
    });
  }
};
function editWorkspaceAccount(id) {
  if (!admin()) return;
  const user = state.users.find(item => item.id === id);
  if (!user) return;
  if (user.archivedAt) {
    modal('Sửa tài khoản', `<p class="account-archived-status">Đã xóa</p><p>${esc(user.username)}</p>`, async () => {
      if (!admin()) throw Error('Chỉ admin được quản lý tài khoản.');
      await finishWorkspaceMutation(C12Api.post(`/admin/users/${encodeURIComponent(id)}/restore`, {}), 'Đã khôi phục tài khoản.');
    }, false, 'Khôi phục tài khoản');
    return;
  }
  const people = state.people.filter(person => !state.users.some(item => item.id !== id && item.personId === person.id));
  modal('Sửa tài khoản', `
    ${field('Tên hiển thị', 'name', user.name, 'text', true)}${field('Email', 'email', user.email, 'email')}
    <label class="field"><span>Vai trò</span><select name="role">
      <option value="user" ${user.role === 'user' ? 'selected' : ''}>User</option>
      <option value="admin" ${user.role === 'admin' ? 'selected' : ''}>Admin</option>
    </select></label>
    <label class="field"><span>Liên kết hồ sơ nhân sự</span><select name="personId">
      <option value="">Chưa liên kết</option>
      ${user.personId && !people.some(person => person.id === user.personId) ? `<option value="${esc(user.personId)}" selected>Hồ sơ đã lưu trữ</option>` : ''}
      ${people.map(person => `<option value="${esc(person.id)}" ${person.id === user.personId ? 'selected' : ''}>${esc(person.name)} · ${esc(groupName(person.groupId))}</option>`).join('')}
    </select></label>
    <button type="button" class="btn" id="resetWorkspacePassword">Đặt lại mật khẩu</button>`, async data => {
    if (!admin()) throw Error('Chỉ admin được quản lý tài khoản.');
    if (id === session && data.role !== 'admin') throw Error('Không thể tự hạ quyền tài khoản đang dùng.');
    const payload = { displayName: data.name, email: data.email || null, role: data.role, personId: data.personId || null };
    const write = C12Api.patch(`/admin/users/${encodeURIComponent(id)}`, payload).then(result => {
      if (id === session) C12Api.updateCurrentUser(payload);
      return result;
    });
    await finishWorkspaceMutation(write, 'Đã cập nhật tài khoản và liên kết nhân sự.');
  });
  $('#resetWorkspacePassword').onclick = async event => {
    if (!admin() || !confirm('Đặt lại mật khẩu cho tài khoản này?')) return;
    const button = event.currentTarget;
    const submit = $('#saveForm');
    button.disabled = true;
    submit.disabled = true;
    try {
      const result = await C12Api.post(`/admin/users/${encodeURIComponent(id)}/reset-password`, {});
      if (button.isConnected && admin()) showTemporaryPassword(result.temporaryPassword);
    } catch (error) {
      if (button.isConnected) $('#formError').textContent = C12FormErrorMessage(error);
    } finally {
      button.disabled = false;
      submit.disabled = false;
    }
  };
}
const workspaceRenderTaskForm = renderTaskForm; renderTaskForm = function () { workspaceRenderTaskForm(); if (formTask.officialIds.length) { let section = $('.appendix-table')?.closest('.table-scroll'); section?.insertAdjacentHTML('beforebegin', `<label class="field resource-doc-selector"><span>Công văn đang chỉnh tài nguyên</span><select id="resourceEditDoc">${formTask.officialIds.map(id => `<option value="${id}" ${id === (formTask.resourceEditDocId || formTask.officialIds[0]) ? 'selected' : ''}>${esc(docBy('officials', id)?.no)}</option>`).join('')}</select></label>`); $('#resourceEditDoc')?.addEventListener('change', e => { captureTaskForm(); formTask.resourceEditDocId = e.target.value; renderTaskForm() }) } };
function catalogDrawer(kind, id) { let d = docBy(kind, id); if (!d) return; drawer((kind === 'officials' ? 'Công văn ' : 'Văn bản ') + d.no, d.summary, `<div class="drawer-body"><dl class="task-meta">${[['Số', d.no], ['Ngày phát hành', day(d.date)], ['Trích yếu', d.summary], ['Cơ quan ban hành', d.agency || '—'], ['Ghi chú', d.note || '—']].map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>${fileLinks(d.files)}<div class="detail-actions"><button class="btn primary" id="editCatalogDetail">Chỉnh sửa</button><button class="btn danger" id="archiveCatalogDetail">Lưu trữ</button></div><h3>Task liên quan</h3>${taskList(visibleTasks().filter(t => (kind === 'officials' ? t.officialIds : t.documentIds).includes(id)))}</div>`); $('#editCatalogDetail').onclick = () => catalogEdit(kind, id); $('#archiveCatalogDetail').onclick = () => { d.archived = true; done('Đã lưu trữ mục; liên kết và lịch sử được giữ') }; $$('#overlay [data-task]').forEach(e => e.onclick = () => taskDrawer(e.dataset.task)) }
