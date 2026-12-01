'use strict';

const sharedLinksKey = 'c12-shared-links-v1';
let sharedLinksSearch = '';

function readSharedLinks() {
  const links = JSON.parse(localStorage.getItem(sharedLinksKey) ?? '[]');
  if (!Array.isArray(links)) throw Error('Dữ liệu link cục bộ không hợp lệ.');
  return links;
}

function normalizeSharedLinkUrl(raw) {
  const value = raw.trim();
  if (!value || /\s/.test(value)) throw Error('Nhập một URL hợp lệ.');
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(value) && !/^[\w.-]+:\d+(?:[/?#]|$)/.test(value);
  let url;
  try { url = new URL(hasScheme ? value : `https://${value}`); }
  catch { throw Error('Nhập một URL hợp lệ.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw Error('URL phải dùng HTTP hoặc HTTPS và không chứa thông tin đăng nhập.');
  }
  return url.href;
}

const canEditSharedLink = link => !!me() && (admin() || link.createdBy === session);

function sharedLinksRows() {
  try {
    const query = sharedLinksSearch.trim().toLocaleLowerCase('vi');
    const links = readSharedLinks().filter(link => !link.archivedAt &&
      [link.title, link.url, link.description].some(value => String(value ?? '').toLocaleLowerCase('vi').includes(query))
    ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (!links.length) return '<tr><td colspan="5" class="shared-links-empty">Chưa có link phù hợp.</td></tr>';
    return links.map((link, index) => {
      let url = '';
      try { url = normalizeSharedLinkUrl(link.url); } catch {}
      return `<tr>
        <td>${index + 1}</td>
        <td><strong>${esc(link.title)}</strong></td>
        <td>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>` : '—'}</td>
        <td>${esc(link.description || '—')}</td>
        <td>${canEditSharedLink(link) ? `<div class="shared-links-actions">
          <button type="button" class="icon-btn-sm" data-shared-link-edit="${esc(link.id)}" aria-label="Sửa link ${esc(link.title)}">${icon('edit')}</button>
          <button type="button" class="icon-btn-sm" data-shared-link-remove="${esc(link.id)}" aria-label="Xóa link ${esc(link.title)}">${icon('trash')}</button>
        </div>` : '—'}</td>
      </tr>`;
    }).join('');
  } catch {
    return '<tr><td colspan="5" class="shared-links-empty" role="status">Không đọc được dữ liệu link trong trình duyệt.</td></tr>';
  }
}

function sharedLinksView() {
  return `<section class="surface shared-links-panel" aria-labelledby="shared-links-title">
    <div class="shared-links-header">
      <h1 id="shared-links-title">Danh sách link ứng dụng</h1>
      <div class="shared-links-actions">
        <label class="shared-links-search">${icon('search')}<input type="search" data-shared-links-search aria-label="Tìm link ứng dụng" placeholder="Tìm tiêu đề, URL, mô tả…" value="${esc(sharedLinksSearch)}"></label>
        <button type="button" class="btn primary" data-shared-link-add>${icon('plus')} Thêm mới link</button>
      </div>
    </div>
    <div class="table-scroll" tabindex="0" role="region" aria-label="Bảng link ứng dụng"><table class="data-table shared-links-table">
      <thead><tr><th scope="col">STT</th><th scope="col">Tiêu đề</th><th scope="col">URL</th><th scope="col">Mô tả</th><th scope="col">Thao tác</th></tr></thead>
      <tbody data-shared-links-rows>${sharedLinksRows()}</tbody>
    </table></div>
  </section>`;
}

function refreshSharedLinks() {
  const rows = $('[data-shared-links-rows]');
  if (rows) rows.innerHTML = sharedLinksRows();
}

function bindSharedLinks() {
  const panel = $('.shared-links-panel');
  if (!panel) return;
  $('[data-shared-links-search]', panel).oninput = event => {
    sharedLinksSearch = event.target.value;
    refreshSharedLinks();
  };
  panel.onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    try {
      if (button.matches('[data-shared-link-add]')) return openSharedLinkForm();
      const id = button.dataset.sharedLinkEdit ?? button.dataset.sharedLinkRemove;
      if (!id) return;
      const link = readSharedLinks().find(item => item.id === id && !item.archivedAt);
      if (!link || !canEditSharedLink(link)) return toast('Link không còn khả dụng hoặc bạn không có quyền sửa.');
      if (button.dataset.sharedLinkEdit) return openSharedLinkForm(link);
      modal('Xóa link', `<p>Ẩn link <strong>${esc(link.title)}</strong> khỏi danh sách?</p>`, () => {
        saveSharedLink(link, { archivedAt: new Date().toISOString() });
      }, false, 'Xóa link');
    } catch (error) { toast(error.message); }
  };
}

function openSharedLinkForm(link) {
  if (!me() || (link && !canEditSharedLink(link))) return;
  modal(link ? 'Sửa link' : 'Thêm mới link', `
    <div class="shared-links-form">
      <label class="field"><span>Tiêu đề *</span><input name="title" maxlength="160" required value="${esc(link?.title)}"></label>
      <label class="field"><span>URL *</span><input name="url" inputmode="url" maxlength="2048" required value="${esc(link?.url)}"></label>
      <label class="field"><span>Mô tả</span><textarea name="description" rows="4" maxlength="1000">${esc(link?.description)}</textarea></label>
    </div>`, data => {
    const title = data.title.trim();
    if (!title) throw Error('Nhập tiêu đề.');
    saveSharedLink(link, { title, url: normalizeSharedLinkUrl(data.url), description: data.description.trim() });
  }, false, link ? 'Lưu thay đổi' : 'Thêm mới');
}

function saveSharedLink(snapshot, fields) {
  if (!me()) throw Error('Bạn cần đăng nhập để lưu link.');
  const links = readSharedLinks();
  const index = snapshot ? links.findIndex(link => link.id === snapshot.id) : -1;
  const current = links[index];
  if (snapshot && (!current || current.archivedAt || !canEditSharedLink(current) || current.version !== snapshot.version)) {
    throw Error('Link đã thay đổi hoặc bạn không còn quyền sửa. Nội dung đang nhập vẫn ở trong form.');
  }
  if (fields.url && links.some(link => !link.archivedAt && link.id !== snapshot?.id && link.url === fields.url)) throw Error('URL này đã có trong danh sách.');
  if (current) links[index] = { ...current, ...fields, version: current.version + 1 };
  else links.push({ ...fields, id: uid(), createdBy: session, createdAt: new Date().toISOString(), version: 1 });
  try { localStorage.setItem(sharedLinksKey, JSON.stringify(links)); }
  catch { throw Error('Không thể ghi dữ liệu vào bộ nhớ trình duyệt.'); }
  closeOverlay();
  refreshSharedLinks();
  toast(fields.archivedAt ? 'Đã xóa link khỏi danh sách.' : 'Đã lưu link.');
}

window.addEventListener('storage', event => {
  if (event.key === sharedLinksKey || event.key === null) refreshSharedLinks();
});
