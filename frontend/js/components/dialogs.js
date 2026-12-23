function action(a) {
  if (a.startsWith('go-')) return navigate(a.slice(3));
  if (a.startsWith('login-')) return toast('Đăng nhập bằng tài khoản và mật khẩu máy chủ.');
  if (a.startsWith('approve:')) return approve(a.split(':')[1]);
  if (a.startsWith('delete-user:')) {
    if (admin() && confirm('Xóa tài khoản? Hồ sơ nhân sự vẫn được giữ.')) {
      const id = a.slice('delete-user:'.length);
      finishWorkspaceMutation(C12Api.post(`/admin/users/${encodeURIComponent(id)}/archive`, {}), 'Đã lưu trữ tài khoản.').catch(C12Api.report);
    }
    return;
  }
  switch (a) {
    case 'nav': collapsed = !collapsed; render(); break;
    case 'theme':
      document.documentElement.classList.toggle('dark');
      localStorage.setItem('c12-dark', document.documentElement.classList.contains('dark'));
      applyContrastEngine();
      render();
      break;
    case 'account': account = !account; render(); break;
    case 'switch': toast('Chuyển vai trò demo đã bị tắt; hãy đăng nhập bằng tài khoản máy chủ.'); break;
    case 'logout': C12Api.logout().finally(() => { state = emptyWorkspace(); session = ''; auth(); }); break;
    case 'reset': toast('Không hỗ trợ khôi phục dữ liệu mẫu trong chế độ máy chủ.'); break;
    case 'settings':
      modal('Cài đặt tài khoản', field('Tên hiển thị', 'name', me().name, 'text', true) + field('Email', 'email', me().email || '', 'email'), async d => {
        const updated = await C12Api.patch('/users/me', { displayName: d.name.trim(), email: d.email.trim() || null });
        C12Api.updateCurrentUser(updated);
        Object.assign(me(), { ...updated, name: updated.displayName, status: updated.status === 'active' ? 'approved' : updated.status, personId: updated.personId || '' });
        closeOverlay(); render(); toast('Đã lưu hồ sơ tài khoản.');
      });
      break;
    case 'clear-filter': filters = { month: '', doc: '', level: '' }; render(); break;
    case 'fullscreen': $('#resourcePanel')?.classList.toggle('fullscreen'); break;
    case 'add-column': columnForm(); break;
    case 'add-row': rowForm(); break;
    case 'import': importForm(); break;
    case 'add-doc': docForm(); break;
    case 'add-knowledge': knowledgeForm(); break;
    case 'add-person': if (admin()) personForm(); break;
    case 'add-user': if (admin()) userForm(); break;
    case 'close': closeOverlay(); break;
  }
}

function closeOverlay() {
  const returnToActivity = $('#drawerScrim .drawer')?.onActivityClose;
  if (typeof formTask !== 'undefined') formTask = null;
  if (typeof taskDraftFiles !== 'undefined') taskDraftFiles = {};
  if (typeof taskDraftDocuments !== 'undefined') taskDraftDocuments = {};
  $('#overlay').innerHTML = '';
  setModalScrollLock(false);
  drawerState = null;
  restoreOverlayFocus();
  flushPendingRealtimeRefresh();
  returnToActivity?.();
}

function flushPendingRealtimeRefresh() {
  if (C12Api.authenticated) window.C12FlushPendingRealtimeRefresh(refreshApiWorkspace);
}

async function refreshApiWorkspace() {
  const userId = C12Api.user?.id;
  if (!userId) return;
  try {
    const next = await C12Api.loadWorkspace(() => {
      if (C12Api.user?.id !== userId) return false;
      if ($('#overlay')?.childElementCount) {
        window.c12PendingRealtimeRefresh = true;
        return false;
      }
      return true;
    });
    if (next && C12Api.user?.id === userId) {
      state = next;
      render();
    }
  } catch (error) { C12Api.report(error); }
}

function restoreOverlayFocus() {
  const target = returnFocus;
  returnFocus = null;
  if (target?.isConnected) requestAnimationFrame(() => target.isConnected && target.focus?.());
}

async function done(message) {
  const saved = await save();
  if (!saved) return false;
  $('#overlay').innerHTML = '';
  setModalScrollLock(false);
  render();
  restoreOverlayFocus();
  flushPendingRealtimeRefresh();
  if (message) toast(message);
  return true;
}

let lockedPageScrollY = 0;
let overlayKeyboardHandler = null;
function setModalScrollLock(open) {
  let root = document.documentElement, body = document.body;
  if (!body) return;
  let wasLocked = root.classList.contains('modal-open');
  if (open && !wasLocked) lockedPageScrollY = window.scrollY || 0;
  root.classList.toggle('modal-open', open);
  body.classList.toggle('modal-open', open);
  if (open && !overlayKeyboardHandler) {
    overlayKeyboardHandler = e => {
      if (!document.documentElement.classList.contains('modal-open')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if ($('#overlay form[aria-busy="true"]')) return;
        closeOverlay();
        return;
      }
      if (e.key !== 'Tab') return;
      const dialog = $('#overlay [role="dialog"]');
      const focusable = [...(dialog?.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])') || [])]
        .filter(el => el.getClientRects().length && !el.hasAttribute('hidden'));
      if (!focusable.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (e.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        e.preventDefault(); first.focus();
      }
    };
    document.addEventListener('keydown', overlayKeyboardHandler);
  } else if (!open && overlayKeyboardHandler) {
    document.removeEventListener('keydown', overlayKeyboardHandler);
    overlayKeyboardHandler = null;
  }
  if (!open && wasLocked) window.scrollTo(0, lockedPageScrollY);
}

const overlayNode = $('#overlay');
if (overlayNode) new MutationObserver(() => setModalScrollLock(overlayNode.childElementCount > 0))
  .observe(overlayNode, { childList: true });

// =========================================================
// YÊU CẦU 8: QUY CHUẨN MODAL & DRAWER THÀNH RIGHT SIDEBAR DRAWER
// =========================================================
function C12FormErrorMessage(error, fallback = 'Không thể lưu thay đổi.') {
  const details = Array.isArray(error?.details) ? error.details.map(item => {
    const field = Array.isArray(item.path) ? item.path.join('.') : item.field;
    return [field, item.message].filter(Boolean).join(': ');
  }).filter(Boolean).join(' · ') : '';
  const prefix = error?.scope ? `${error.scope} · ${error.code || 'ERROR'}: ` : '';
  const requestId = error?.requestId ? ` · Mã yêu cầu ${error.requestId}` : '';
  const authLost = ['AUTH_REQUIRED', 'UNAUTHENTICATED', 'HTTP_401'].includes(error?.code);
  return `${prefix}${error?.message || fallback}${details ? ` (${details})` : ''}${requestId}${authLost ? ' Bản nháp vẫn được giữ. Hãy đăng nhập lại trước khi lưu tiếp.' : ''}`;
}

function modal(title, body, onSave, wide = false, saveText = 'Lưu thay đổi') {
  returnFocus = document.activeElement;
  $('#overlay').innerHTML = `<div class="scrim" id="modalScrim">
    <section class="drawer ${wide ? 'wide-drawer' : 'small-drawer'}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <form class="drawer-inner-form" id="editForm" style="display:flex;flex-direction:column;height:100%">
        <div class="drawer-head">
          <h2>${esc(title)}</h2>
          ${ib('close', 'close', 'Đóng')}
        </div>
        <div class="drawer-body">
          ${body}
          <p class="error" id="formError" role="alert"></p>
        </div>
        <div class="modal-foot">
          ${btn('Hủy', 'close')}
          <button type="submit" class="btn primary" id="saveForm">${saveText}</button>
        </div>
      </form>
    </section>
  </div>`;
  setModalScrollLock(true);

  let scrim = $('#modalScrim');
  if (scrim) scrim.onclick = e => { if (e.target === scrim) closeOverlay() };

  let f = $('#editForm');
  const submit = $('#saveForm', f);
  const error = $('#formError', f);
  f.oninput = () => f.dataset.dirty = 'true';
  f.onsubmit = async e => {
    e.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    f.setAttribute('aria-busy', 'true');
    error.textContent = '';
    try { await onSave(Object.fromEntries(new FormData(f)), f); }
    catch (err) { if (f.isConnected) error.textContent = C12FormErrorMessage(err); }
    finally {
      submit.disabled = false;
      f.removeAttribute('aria-busy');
    }
  };
  setTimeout(() => $('#overlay input,#overlay select,#overlay textarea,#overlay button')?.focus(), 20);
}

function drawer(title, subtitle, body, large = false, focusOnOpen = true) {
  returnFocus = document.activeElement;
  $('#overlay').innerHTML = `<div class="scrim" id="drawerScrim">
    <section class="drawer ${large ? 'wide-drawer' : 'small-drawer'}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="drawer-head">
        <div>
          <span class="small muted" style="text-transform:uppercase;letter-spacing:0.5px">Thông tin chi tiết</span>
          <h2 style="margin-top:4px">${esc(title)}</h2>
        </div>
        ${ib('close', 'close', 'Đóng chi tiết')}
      </div>
      <div class="drawer-body" style="padding:0;overflow:hidden;display:flex;flex-direction:column;flex:1">
        ${body}
      </div>
    </section>
  </div>`;
  setModalScrollLock(true);

  let scrim = $('#drawerScrim');
  if (scrim) scrim.onclick = e => { if (e.target === scrim) closeOverlay() };
  if (focusOnOpen) {
    const firstButton = scrim?.querySelector('button');
    setTimeout(() => { if (firstButton?.isConnected) firstButton.focus({ preventScroll: true }); }, 20);
  }
}

