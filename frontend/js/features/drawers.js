function auth(register = false) {
  $('#app').className = '';
  if (C12Api.user?.mustChangePassword) {
    $('#app').innerHTML = `<div class="auth-page"><div class="auth-card-wrap"><section class="auth-card"><form id="changePasswordForm"><h2>Đổi mật khẩu lần đầu</h2><p class="auth-subtitle">Đặt mật khẩu mới để tiếp tục sử dụng hệ thống.</p><label class="auth-input-wrap"><span class="sr-only">Mật khẩu hiện tại</span><input name="currentPassword" type="password" autocomplete="current-password" placeholder="Mật khẩu hiện tại" required></label><label class="auth-input-wrap"><span class="sr-only">Mật khẩu mới</span><input name="newPassword" type="password" autocomplete="new-password" minlength="12" placeholder="Mật khẩu mới (tối thiểu 12 ký tự)" required></label><label class="auth-input-wrap"><span class="sr-only">Xác nhận mật khẩu mới</span><input name="confirmPassword" type="password" autocomplete="new-password" minlength="12" placeholder="Nhập lại mật khẩu mới" required></label><p class="error" id="authError" role="alert"></p><button type="submit" class="btn primary auth-submit">Cập nhật mật khẩu</button><button type="button" class="btn primary" id="changePasswordLogout">Đăng xuất</button></form></section></div></div>`;
    $('#changePasswordForm').onsubmit = async event => {
      event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget));
      if (data.newPassword !== data.confirmPassword) return $('#authError').textContent = 'Mật khẩu xác nhận chưa khớp.';
      try { const identifier = C12Api.user.username; await C12Api.changePassword(data.currentPassword, data.newPassword); const user = await C12Api.login(identifier, data.newPassword); await enterApiWorkspace(user); }
      catch (error) { $('#authError').textContent = `${error.scope || 'Frontend'} · ${error.code || 'CLIENT_ERROR'}: ${error.message}`; }
    };
    $('#changePasswordLogout').onclick = async () => { await C12Api.logout(); session = ''; auth(); };
    return;
  }
  $('#app').innerHTML = `<div class="auth-page">
    <div class="auth-card-wrap">
      <section class="auth-card">
        <form id="authForm">
          <div>
            <h2>${register ? 'Đăng ký' : 'Đăng nhập'}</h2>
            <p class="auth-subtitle">${register ? 'Gửi yêu cầu để quản trị viên phê duyệt.' : 'Chào mừng bạn trở lại không gian làm việc.'}</p>
          </div>
          <label class="auth-input-wrap"><span class="sr-only">${register ? 'Tên đăng nhập' : 'Tên đăng nhập'}</span>${icon('users')}<input name="username" type="text" autocomplete="username" placeholder="${register ? 'Tên đăng nhập' : 'User Name'}" aria-label="Tên đăng nhập" required></label>
          ${register ? `<label class="auth-input-wrap"><span class="sr-only">Họ và tên</span><input name="displayName" type="text" autocomplete="name" placeholder="Họ và tên" aria-label="Họ và tên" required></label><label class="auth-input-wrap"><span class="sr-only">Email</span><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20 4H4a2 2 0 0 0-2 2v.4l10 6.25L22 6.4V6a2 2 0 0 0-2-2ZM2 8.75V18a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8.75l-9.47 5.92a1 1 0 0 1-1.06 0L2 8.75Z"/></svg><input name="email" type="email" autocomplete="email" placeholder="Email" aria-label="Email"></label>` : ''}
          <label class="auth-input-wrap"><span class="sr-only">Mật khẩu</span><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17 9V7a5 5 0 0 0-10 0v2a3 3 0 0 0-3 3v7a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-7a3 3 0 0 0-3-3ZM9 7a3 3 0 0 1 6 0v2H9V7Z"/></svg><input id="authPassword" name="password" type="password" autocomplete="${register ? 'new-password' : 'current-password'}" placeholder="Mật khẩu" aria-label="Mật khẩu" required><button class="auth-password-toggle" id="toggleAuthPassword" type="button" aria-label="Hiện mật khẩu">${icon('eye')}</button></label>
          ${!register ? `<label class="auth-remember"><input type="checkbox" checked><span>Ghi nhớ đăng nhập</span></label>` : ''}
          <p class="error" id="authError" role="alert"></p>
          <button type="submit" class="btn primary auth-submit">${register ? 'Gửi yêu cầu đăng ký' : 'Đăng nhập'}</button>
        </form>
        <p class="auth-footer"><span>${register ? 'Already have an account?' : "Don't have an account?"}</span><button type="button" data-action="${register ? 'auth-login' : 'auth-register'}">${register ? 'Login' : 'Signup'}</button></p>
      </section>
    </div>
  </div>`;

  document.onclick = e => {
    let a = e.target.closest('[data-action]')?.dataset.action;
    if (a === 'auth-register') auth(true);
    else if (a === 'auth-login') auth();
    else if (a) action(a);
  };

  $('#toggleAuthPassword').onclick = () => {
    let input = $('#authPassword'), visible = input.type === 'password';
    input.type = visible ? 'text' : 'password';
    let toggle = $('#toggleAuthPassword');
    toggle.setAttribute('aria-label', visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
    toggle.setAttribute('aria-pressed', String(visible));
    toggle.innerHTML = visible
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A10.8 10.8 0 0 1 12 5c5 0 8.5 4 10 7-0.5 1.1-1.2 2.1-2 3M6.2 6.2C3.8 7.5 2.5 9.7 2 12c.7 1.6 1.8 3 3.3 4.1A10.5 10.5 0 0 0 12 19c.8 0 1.6-.1 2.3-.3"/></svg>'
      : icon('eye');
  };

  $('#authForm').onsubmit = async e => {
    e.preventDefault();
    let d = Object.fromEntries(new FormData(e.target));
    const submit = e.submitter; if (submit) submit.disabled = true;
    try {
      if (register) { await C12Api.post('/registrations', d); auth(); toast('Đã gửi đăng ký. Chờ quản trị viên phê duyệt.'); }
      else { const user = await C12Api.login(d.username.trim(), d.password); await enterApiWorkspace(user); }
    } catch (error) { $('#authError').textContent = `${error.scope || 'Frontend'} · ${error.code || 'CLIENT_ERROR'}: ${error.message}`; }
    finally { if (submit?.isConnected) submit.disabled = false; }
  };
}

async function enterApiWorkspace(user) {
  session = user.id;
  state = emptyWorkspace();
  state.users = [{ ...user, name: user.displayName || user.username, status: 'approved', personId: user.personId || '' }];
  if (user.mustChangePassword) { auth(); return; }
  try {
    state = await C12Api.loadWorkspace();
    session = user.id; page = 'home'; location.hash = page;
    const refreshWorkspace = window.C12RealtimeRefreshHandler(refreshApiWorkspace);
    C12Api.connectSocket((name, payload) => {
      if (name === 'socket.reconnected' || /^(task|resource|document)\./.test(name)) refreshResourceSource();
      if (name === 'resource.source.updated') return;
      if (name === 'socket.reconnected' || /^(task|resource)\./.test(name)) {
        void refreshActivityWidget();
        void loadActivityBrowser({ refresh: true });
      }
      return refreshWorkspace(name, payload);
    });
    render();
  } catch (error) { C12Api.report(error); auth(); }
}

function login(id) {
  setLocalSession(id);
  page = 'home';
  render();
}

function resourceDrawer(id, snapshotId) {
  let r = state.rows.find(x => x.id === id);
  if (!r) return;
  let same = state.rows.filter(x => x.unit === r.unit && x.agency === r.agency),
    snaps = [...r.snapshots].sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt)),
    s = snaps.find(x => x.id === snapshotId) || snaps[0];
  drawerState = { rowId: id, snapshotId: s?.id };
  drawer(`${r.unit} / ${r.agency}`, 'Chi tiết tài nguyên', `<div class="drawer-triple">
    <div class="drawer-col">
      <h3>Hệ thống <span class="badge-count">${same.length}</span></h3>
      ${same.map(x => `<button class="system-btn ${x.id === id ? 'active' : ''}" data-system-select="${x.id}" aria-pressed="${x.id === id}">
        <strong>${esc(x.system)}</strong>
        <p>${x.snapshots.length} mốc cập nhật</p>
      </button>`).join('')}
    </div>
    <div class="drawer-col">
      <h3>Lịch sử cập nhật</h3>
      ${snaps.map(x => `<button class="timeline-btn ${x.id === s?.id ? 'active' : ''}" data-snapshot="${x.id}" aria-pressed="${x.id === s?.id}">
        <strong>Công văn ${esc(x.doc)}</strong>
        <p>${fmt(x.uploadedAt)}</p>
        <span class="small">${latest(r, x.doc)?.id === x.id ? 'Bản mới nhất' : 'Bản lịch sử'}</span>
      </button>`).join('')}
    </div>
    <div class="drawer-col">
      <h3>${esc(r.system)}</h3>
      ${s ? `<span class="chip active">Công văn ${esc(s.doc)}</span>
      <div class="detail-list">
        ${[['Thời điểm tải lên', fmt(s.uploadedAt)], ['Xác nhận nhập', fmt(s.confirmedAt)], ['Ngày ban hành', day(s.documentDate)], ['Tệp nguồn', s.filename || 'Nhập thủ công'], ...Object.entries(s.values)].map(([k, v]) => `<div class="detail-pair"><span>${esc(k)}</span><span>${esc(v ?? '—')}</span></div>`).join('')}
      </div>
      <div class="section-title"><h3>Thông tin bổ sung</h3></div>
      ${s.fields.map(f => `<div class="detail-pair"><span>${esc(f.name)}</span><span>${esc(f.value)} <button data-edit-field="${f.id}" aria-label="Sửa trường">${icon('edit')}</button><button data-delete-field="${f.id}" aria-label="Xóa trường">${icon('trash')}</button></span></div>`).join('')}
      <button class="btn primary" id="addSnapshotField">${icon('plus')}Thêm trường thông tin</button>
      <div class="divider"></div>
      <button class="btn primary" id="editResource">${icon('edit')}Sửa dòng / cột tùy biến</button>
      <button class="btn danger" id="deleteResource">${icon('trash')}Xóa hệ thống</button>` : '<p>Chưa có mốc cập nhật.</p>'}
    </div>
  </div>`, true);

  $$('[data-system-select]').forEach(e => e.onclick = () => resourceDrawer(e.dataset.systemSelect));
  $$('[data-snapshot]').forEach(e => e.onclick = () => resourceDrawer(id, e.dataset.snapshot));
  $('#addSnapshotField')?.addEventListener('click', () => snapshotFieldForm(id, s.id));
  $('#editResource')?.addEventListener('click', () => rowForm(id));
  $('#deleteResource')?.addEventListener('click', () => {
    if (confirm('Xóa hệ thống và toàn bộ lịch sử khỏi prototype?')) {
      state.rows = state.rows.filter(x => x.id !== id); done('Đã xóa hệ thống');
    }
  });
  $$('[data-edit-field]').forEach(e => e.onclick = () => snapshotFieldForm(id, s.id, e.dataset.editField));
  $$('[data-delete-field]').forEach(e => e.onclick = () => {
    if (confirm('Xóa trường tại mốc này?')) {
      s.fields = s.fields.filter(f => f.id !== e.dataset.deleteField); save(); resourceDrawer(id, s.id);
    }
  });
}

function snapshotFieldForm(rid, sid, fid) {
  let s = state.rows.find(x => x.id === rid).snapshots.find(x => x.id === sid), f = s.fields.find(x => x.id === fid) || {};
  modal(fid ? 'Sửa trường bổ sung' : 'Thêm trường bổ sung', `<div class="notice">Chỉ thuộc mốc công văn ${esc(s.doc)} lúc ${fmt(s.uploadedAt)}.</div>${field('Tên trường', 'name', f.name, 'text', true)}${field('Giá trị', 'value', f.value)}`, d => {
    if (fid) Object.assign(f, d); else s.fields.push({ id: uid(), ...d });
    save(); resourceDrawer(rid, sid); toast('Đã lưu trường bổ sung');
  });
}

function columnForm(id) {
  let c = state.columns.find(x => x.id === id) || {};
  modal(id ? 'Quản lý cột tùy biến' : 'Thêm cột bảng', `<div class="notice">Schema dùng chung mọi dòng và người dùng.</div>${field('Tên cột', 'name', c.name, 'text', true)}<label class="field"><span>Phạm vi cột</span><select name="doc"><option value="">Cột chung</option>${Object.keys(state.schemas).map(d => `<option value="${esc(d)}" ${c.doc === d ? 'selected' : ''}>Nhóm công văn ${esc(d)}</option>`).join('')}</select></label><label class="field"><span>Kiểu dữ liệu</span><select name="type">${['text', 'number', 'date'].map(t => `<option value="${t}" ${c.type === t ? 'selected' : ''}>${{ text: 'Văn bản', number: 'Số', date: 'Ngày' }[t]}</option>`).join('')}</select></label>${id ? '<button class="btn danger" type="button" id="deleteColumn">Xóa cột và dữ liệu của cột</button>' : ''}`, d => {
    if (state.columns.some(x => x.id !== id && x.name === d.name && x.doc === d.doc)) throw Error('Tên cột đã tồn tại trong phạm vi này.');
    if (id) Object.assign(c, d); else state.columns.push({ id: uid(), ...d });
    done('Đã lưu cột bảng');
  });
  $('#deleteColumn')?.addEventListener('click', () => {
    if (confirm('Xóa cột và toàn bộ giá trị của cột?')) {
      state.columns = state.columns.filter(c => c.id !== id);
      state.rows.forEach(r => delete r.custom[id]);
      done('Đã xóa cột');
    }
  });
}

function rowForm(id) {
  let r = state.rows.find(x => x.id === id) || {};
  modal(id ? 'Sửa thông tin dòng' : 'Thêm hệ thống', `<div class="form-grid">
    ${field('Tên đơn vị', 'unit', r.unit, 'text', true)}
    ${field('Cơ quan quản lý', 'agency', r.agency, 'text', true)}
    <div class="span2">${field('Hệ thống', 'system', r.system, 'text', true)}</div>
    <label class="field"><span>Cấp quản lý</span><select name="level"><option ${r.level === 'Địa phương' ? 'selected' : ''}>Địa phương</option><option ${r.level === 'Bộ ngành' ? 'selected' : ''}>Bộ ngành</option></select></label>
    ${!id ? field('Công văn đăng ký', 'doc', '', 'text', true) : ''}
    ${state.columns.map(c => field(`${c.name}${c.doc ? ' · CV ' + c.doc : ''}`, 'c_' + c.id, r.custom?.[c.id] || '', c.type)).join('')}
  </div>`, d => {
    if (state.rows.some(x => x.id !== id && key(x) === key(d))) throw Error('Hệ thống đã có trong đơn vị và cơ quan này.');
    let custom = Object.fromEntries(state.columns.map(c => [c.id, d['c_' + c.id] || '']));
    if (id) Object.assign(r, { unit: d.unit, agency: d.agency, system: d.system, level: d.level, custom });
    else {
      let ts = new Date().toISOString();
      state.schemas[d.doc] ??= ['vCPU', 'RAM (GB)'];
      state.rows.push({ id: uid(), unit: d.unit, agency: d.agency, system: d.system, level: d.level, custom, snapshots: [{ id: uid(), doc: d.doc, documentDate: '', uploadedAt: ts, confirmedAt: ts, filename: 'Nhập thủ công', values: {}, fields: [] }] });
    }
    done('Đã lưu hệ thống');
  });
}

function docDrawer(id) {
  let d = state.docs?.find(x => x.id === id) || state.officials?.find(x => x.id === id) || state.documents?.find(x => x.id === id);
  if (!d) return;
  drawer('Thông tin chi tiết', d.no ? ('Công văn ' + d.no) : 'Chi tiết văn bản', `
    <div class="doc-detail-view">
      <div class="doc-detail-badge">${icon('fileText')} ${esc(d.no || 'Văn bản')}</div>
      <div class="doc-meta-card">
        <div class="doc-meta-row"><span>Số công văn / văn bản</span><strong>${esc(d.no || '—')}</strong></div>
        <div class="doc-meta-row"><span>Ngày ban hành</span><strong>${day(d.date) || '—'}</strong></div>
        <div class="doc-meta-row"><span>Cơ quan ban hành</span><strong>${esc(d.agency || '—')}</strong></div>
        <div class="doc-meta-row"><span>Trích yếu nội dung</span><strong>${esc(d.summary || '—')}</strong></div>
        <div class="doc-meta-row"><span>Ghi chú</span><p style="margin:0;color:var(--muted)">${esc(d.note || '—')}</p></div>
      </div>
      ${(d.files && d.files.length) ? `
      <div class="doc-meta-card">
        <span style="font-size:12px;font-weight:600;color:var(--muted);text-transform:uppercase">Tệp đính kèm (${d.files.length})</span>
        <div style="display:flex;flex-direction:column;gap:8px;margin-top:6px">
          ${d.files.map(f => `<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:var(--app);border-radius:8px">
            <span style="font-size:13px;font-weight:500">${icon('paperclip')} ${esc(f.name || 'Tệp đính kèm')}</span>
            <a href="${esc(f.url || f.data || '#')}" download="${esc(f.name || 'file')}" class="btn text" style="padding:4px 8px">${icon('download')} Tải về</a>
          </div>`).join('')}
        </div>
      </div>` : ''}
      <div class="flex gap" style="margin-top:8px">
        <button class="btn" id="editDoc">${icon('edit')} Chỉnh sửa</button>
        <button class="btn danger" id="deleteDoc">${icon('trash')} Xóa</button>
      </div>
    </div>`);
  $('#editDoc')?.addEventListener('click', () => {
    let kind = state.officials?.some(x => x.id === id) ? 'officials' : 'documents';
    if (typeof catalogEdit !== 'undefined') catalogEdit(kind, id);
    else docForm(id);
  });
  $('#deleteDoc')?.addEventListener('click', () => {
    if (typeof catalogEdit !== 'undefined') {
      let kind = state.officials?.some(x => x.id === id) ? 'officials' : 'documents';
      let item = state[kind]?.find(x => x.id === id);
      if (item) { item.archived = true; done('Đã lưu trữ mục'); }
    } else {
      state.docs = state.docs.filter(x => x.id !== id);
      done('Đã xóa công văn');
    }
  });
}

function docForm(id) {
  let d = state.docs.find(x => x.id === id) || {};
  modal(id ? 'Sửa công văn' : 'Thêm công văn', `<div class="form-grid">
    ${field('Số công văn', 'no', d.no, 'text', true)}
    ${field('Ngày ban hành', 'date', d.date, 'date', true)}
    <div class="span2">${field('Cơ quan ban hành', 'agency', d.agency)}</div>
    <label class="field span2"><span>Trích yếu</span><textarea name="summary" required>${esc(d.summary)}</textarea></label>
    <label class="field span2"><span>Ghi chú</span><textarea name="note">${esc(d.note)}</textarea></label>
  </div>`, v => {
    if (id) Object.assign(d, v); else state.docs.push({ id: uid(), ...v });
    done('Đã lưu công văn');
  });
}

function knowledgeDrawer(id) {
  let k = state.knowledge.find(x => x.id === id);
  if (!k) return;
  const canWrite = admin();
  drawer(k.title, 'Chi tiết tài liệu', `<div class="drawer-body stack" style="padding:20px">
    <span class="chip active">${esc(k.type)}</span>
    <h3 style="color:var(--text-contrast-primary)">Trích yếu</h3>
    <p style="line-height:1.75;color:var(--text-contrast-primary)">${esc(k.summary)}</p>
    <div class="notice">${esc(k.note || 'Tài liệu chuyên môn nội bộ')}</div>
    <h3 style="color:var(--text-contrast-primary)">Tệp đính kèm</h3>
    ${k.files.map((f, i) => `<div class="flex between">${fileLinks([f])}${canWrite ? `<button class="icon-btn" data-remove-file="${i}" aria-label="Xóa tệp">${icon('trash')}</button>` : ''}</div>`).join('') || '<p class="muted">Chưa có tệp đính kèm.</p>'}
    ${canWrite ? `<label class="field"><span>Thêm tệp đính kèm (tối đa 60 MB / tệp)</span><input id="attachKnowledge" type="file" multiple></label>
    <div class="flex gap">
      <button class="btn" id="editKnowledge">${icon('edit')}Chỉnh sửa</button>
      <button class="btn danger" id="deleteKnowledge">${icon('trash')}Lưu trữ bài</button>
    </div>` : ''}
  </div>`);
  if (!canWrite) return;
  $('#editKnowledge').onclick = () => knowledgeForm(id);
  const path = `/knowledge/${encodeURIComponent(id)}`;
  $('#deleteKnowledge').onclick = async event => {
    if (!confirm('Lưu trữ bài kiến thức và giữ liên kết tệp?')) return;
    const button = event.currentTarget;
    button.disabled = true;
    try { await finishWorkspaceMutation(C12Api.post(`${path}/archive`, {}), 'Đã lưu trữ kiến thức.'); }
    catch (error) { C12Api.report(error); }
    finally { button.disabled = false; }
  };
  $$('[data-remove-file]').forEach(button => button.onclick = async () => {
    button.disabled = true;
    try {
      const fileIds = k.files.filter((_, index) => index !== Number(button.dataset.removeFile)).map(file => file.id);
      await finishWorkspaceMutation(C12Api.patch(path, { version: k.version, fileIds }), 'Đã gỡ liên kết tệp.', () => knowledgeDrawer(id));
    } catch (error) { C12Api.report(error); }
    finally { button.disabled = false; }
  });
  $('#attachKnowledge').onchange = async e => {
    const input = e.currentTarget;
    input.disabled = true;
    try {
      if (!C12Api.authenticated) throw Error('Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại.');
      const files = await storeFiles(input.files);
      if (!input.isConnected || !files.length) return;
      const fileIds = [...k.files, ...files].map(file => file.id);
      await finishWorkspaceMutation(C12Api.patch(path, { version: k.version, fileIds }), 'Đã thêm tệp đính kèm.', () => knowledgeDrawer(id));
    } catch (error) { C12Api.report(error); }
    finally { input.disabled = false; input.value = ''; }
  };
}

function knowledgeForm(id) {
  let k = state.knowledge.find(x => x.id === id) || {};
  modal(id ? 'Sửa kiến thức' : 'Thêm kiến thức', `
    <div class="form-grid">
      <div class="span2">${field('Tiêu đề văn bản / tài liệu', 'title', k.title, 'text', true)}</div>
      ${field('Số ký hiệu', 'no', k.no || '183/2026/TT-BCA', 'text', true)}
      <label class="field"><span>Loại văn bản *</span>
        <select name="docType">
          ${['Thông tư', 'Nghị định', 'Quyết định', 'Luật', 'Nghị quyết', 'Hướng dẫn', 'Quy định'].map(t => `<option value="${t}" ${(k.docType || k.type) === t ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
      </label>
      <label class="field"><span>Cấp ban hành *</span>
        <select name="level">
          ${['Trung ương', 'Địa phương'].map(l => `<option value="${l}" ${k.level === l ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </label>
      <label class="field"><span>Cơ quan ban hành *</span>
        <select name="agency">
          ${['Bộ Công an', 'Chính phủ', 'Quốc hội', 'Thủ tướng Chính phủ', 'Chủ tịch nước', 'Bộ Thông tin và Truyền thông', 'Bộ Khoa học và Công nghệ', 'Cơ quan khác'].map(a => `<option value="${a}" ${k.agency === a ? 'selected' : ''}>${a}</option>`).join('')}
        </select>
      </label>
      ${field('Ngày ban hành', 'issueDate', k.issueDate || k.date || '2026-10-30', 'date')}
      ${field('Ngày hiệu lực', 'effectiveDate', k.effectiveDate || '2027-04-30', 'date')}
      <div class="span2"><label class="field"><span>Trích yếu nội dung *</span><textarea name="summary" required rows="3">${esc(k.summary || '')}</textarea></label></div>
      <div class="span2"><label class="field"><span>Ghi chú / nguồn</span><textarea name="note" rows="2">${esc(k.note || '')}</textarea></label></div>
    </div>`, d => {
    d.type = d.docType;
    if (id) Object.assign(k, d); else state.knowledge.push({ id: uid(), ...d, files: [] });
    done('Đã lưu kiến thức');
  });
}

async function finishWorkspaceMutation(write, message, onRefreshed) {
  const overlay = $('#overlay')?.firstElementChild;
  const result = await write;
  try {
    state = await C12Api.loadWorkspace();
    const sameOverlay = $('#overlay')?.firstElementChild === overlay;
    if (sameOverlay && overlay) closeOverlay();
    render();
    if (sameOverlay) onRefreshed?.();
    if (message) toast(message);
  } catch (error) {
    if ($('#overlay')?.firstElementChild === overlay && overlay) closeOverlay();
    C12Api.report({ ...error, message: `${message || 'Thay đổi đã được lưu.'} Hãy tải lại trang để đồng bộ. ${error.message}` });
  }
  return result;
}

function personDrawer(id) {
  let p = state.people.find(x => x.id === id);
  if (!p) return;
  let grpName = (typeof groupName === 'function') ? groupName(p.groupId) : (state.taskGroups?.find(g => g.id === p.groupId)?.name || 'Chưa phân nhóm');
  drawer(p.name, 'Hồ sơ cán bộ', `<div class="drawer-body stack person-profile" style="padding:20px">
    <div class="avatar" style="width:64px;height:64px;font-size:24px">${esc(p.name[0])}</div>
    <div class="detail-list">
      ${[['Chức vụ', p.position], ['Nhóm chuyên môn', grpName], ['Loại nhân sự', p.type], ['Email', p.email || '—'], ['Điện thoại', p.phone || '—'], ['Ghi chú', p.note || '—']].map(([k, v]) => `<div class="detail-pair"><span>${k}</span><span>${esc(v)}</span></div>`).join('')}
    </div>
    ${admin() ? '<div class="flex gap"><button class="btn" id="editPerson">Chỉnh sửa hồ sơ</button><button class="btn danger" id="deletePerson">Xóa nhân sự</button></div>' : '<div class="notice">Chỉ admin được cập nhật nhân sự và cây tổ.</div>'}
  </div>`);
  $('#editPerson')?.addEventListener('click', () => personForm(id));
  $('#deletePerson')?.addEventListener('click', async event => {
    if (!admin()) return;
    if (confirm('Lưu trữ hồ sơ và gỡ liên kết với tài khoản? Tài khoản và lịch sử công việc vẫn được giữ.')) {
      const button = event.currentTarget;
      button.disabled = true;
      try { await finishWorkspaceMutation(C12Api.post(`/organization/people/${encodeURIComponent(id)}/archive`, { unlinkAccount: true }), 'Đã lưu trữ hồ sơ và gỡ liên kết tài khoản.'); }
      catch (error) { C12Api.report(error); }
      finally { button.disabled = false; }
    }
  });
}

function personForm(id) {
  if (!admin()) return;
  let p = state.people.find(x => x.id === id) || {};
  modal(id ? 'Sửa hồ sơ nhân sự' : 'Thêm nhân sự', `<div class="form-grid">
    ${field('Họ và tên', 'name', p.name, 'text', true)}
    ${field('Chức vụ', 'position', p.position, 'text', true)}
    <label class="field"><span>Cấp trong cây tổ</span><select name="rank">${['Lãnh đạo quản lý / phụ trách', 'Chỉ huy tổ', 'Phó chỉ huy', 'Cán bộ / tạm tuyển / hợp đồng'].map((x, i) => `<option value="${i}" ${Number(p.rank) === i ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    <label class="field"><span>Loại nhân sự</span><select name="type">${['Cán bộ', 'Tạm tuyển', 'Hợp đồng'].map(x => `<option ${p.type === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    <label class="field"><span>Nhóm chuyên môn</span><select name="groupId">
      <option value="">Chưa phân nhóm</option>
      ${state.taskGroups.filter(g => !g.archived).map(g => `<option value="${esc(g.id)}" ${p.groupId === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
    </select></label>
    ${field('Email', 'email', p.email, 'email')}
    ${field('Điện thoại', 'phone', p.phone, 'tel')}
    <label class="field span2"><span>Ghi chú</span><textarea name="note">${esc(p.note)}</textarea></label>
  </div>`, async d => {
    if (!admin()) throw Error('Chỉ admin được cập nhật nhân sự.');
    const payload = { name: d.name, positionTitle: d.position, graphLevel: d.rank, personnelType: d.type, email: d.email, phone: d.phone, note: d.note, groupId: d.groupId || null };
    const write = id
      ? C12Api.patch(`/organization/people/${encodeURIComponent(id)}`, { ...payload, version: p.version })
      : C12Api.post('/organization/people', payload);
    await finishWorkspaceMutation(write, 'Đã lưu hồ sơ.');
  });
}

function showTemporaryPassword(password) {
  drawer('Mật khẩu tạm', '', `<div class="drawer-body">
    <label class="field"><span>Mật khẩu tạm</span><input id="temporaryPasswordResult" type="text" readonly autocomplete="off"></label>
    <button type="button" class="btn primary" id="copyTemporaryPassword">Sao chép</button>
    <span id="temporaryPasswordStatus" role="status"></span>
  </div>`);
  const output = $('#temporaryPasswordResult');
  output.value = password;
  $('#copyTemporaryPassword').onclick = async () => {
    try {
      await navigator.clipboard.writeText(output.value);
      if (output.isConnected) $('#temporaryPasswordStatus').textContent = 'Đã sao chép.';
    } catch {
      if (output.isConnected) {
        output.select();
        $('#temporaryPasswordStatus').textContent = 'Nhấn Ctrl+C để sao chép.';
      }
    }
  };
  const currentSession = session;
  C12Api.loadWorkspace(() => session === currentSession && admin()).then(next => {
    if (!next || session !== currentSession || !admin()) return;
    state = next;
    render();
  }).catch(C12Api.report);
}

function userForm() {
  if (!admin()) return;
  const password = Array.from(crypto.getRandomValues(new Uint8Array(18)), byte => byte.toString(16).padStart(2, '0')).join('');
  modal('Tạo tài khoản', `${field('Tên đăng nhập', 'username', '', 'text', true)}<label class="field"><span>Mật khẩu tạm</span><input name="temporaryPassword" type="text" autocomplete="off" spellcheck="false" required minlength="12" maxlength="256" value="${esc(password)}"></label>${field('Họ và tên', 'name', '', 'text', true)}${field('Email', 'email', '', 'email')}<label class="field"><span>Vai trò</span><select name="role"><option value="user">User</option><option value="admin">Admin</option></select></label><label class="field"><span>Liên kết hồ sơ</span><select name="personId"><option value="">Chưa liên kết</option>${state.people.filter(p => !state.users.some(u => u.personId === p.id)).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>`, async (d, form) => {
    const result = await C12Api.post('/admin/users', {
      username: d.username.trim(), displayName: d.name.trim(), email: d.email || '',
      role: d.role, personId: d.personId || null, temporaryPassword: d.temporaryPassword
    });
    if (!form.isConnected || !admin()) return;
    showTemporaryPassword(result.temporaryPassword);
  }, false, 'Tạo tài khoản');
}

function approve(id) {
  if (!admin()) return;
  let u = state.users.find(x => x.id === id);
  modal('Duyệt đăng ký', `<h3 style="color:var(--text-contrast-primary)">${esc(u.name)}</h3><p class="muted">${esc(u.email)}</p><label class="field"><span>Liên kết hồ sơ nhân sự</span><select name="personId"><option value="">Chưa liên kết</option><option value="new">Tạo hồ sơ mới theo thông tin đăng ký</option>${state.people.filter(p => !state.users.some(u => u.personId === p.id)).map(p => `<option value="${p.id}">${esc(p.name)} — ${esc(p.position)}</option>`).join('')}</select></label><button class="btn danger" type="button" id="rejectUser">Từ chối yêu cầu</button>`, async d => {
    try {
      if (!d.personId) throw new Error('Chọn hồ sơ nhân sự hoặc tạo hồ sơ mới khi duyệt.');
      const payload = d.personId === 'new' ? { person: { name: u.name, positionTitle: 'Cán bộ' } } : { ...(d.personId ? { personId: d.personId } : {}) };
      await C12Api.post(`/admin/registrations/${encodeURIComponent(id)}/approve`, payload);
      state = await C12Api.loadWorkspace(); closeOverlay(); render(); toast('Đã duyệt tài khoản.');
    } catch (error) { C12Api.report(error); }
  }, false, 'Duyệt tài khoản');
  $('#rejectUser').onclick = async () => {
    try { await C12Api.post(`/admin/registrations/${encodeURIComponent(id)}/reject`, {}); state = await C12Api.loadWorkspace(); closeOverlay(); render(); toast('Đã từ chối yêu cầu đăng ký.'); }
    catch (error) { C12Api.report(error); }
  };
}

