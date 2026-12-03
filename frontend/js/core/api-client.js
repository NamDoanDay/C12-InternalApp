'use strict';

// The API is the source of truth for business data. Tokens live in memory;
// only the server-managed refresh cookie survives a page reload.
window.C12Api = (() => {
  const base = '/api/v1';
  let accessToken = '', currentUser = null, csrfToken = '', socket = null, baseline = null, saveInFlight = null, workspaceSaveProgress = null;
  let refreshInFlight = null;
  const sessionKey = 'c12-login-session';
  const themeKeys = new Set(['c12-dark', 'c12-style', 'c12-text-palette', 'c12-personal-themes']);
  let deadline = 0, loginSessionId = '', warningShown = false, sessionTimer, endingSession = false;
  const apiError = (message, scope = 'Frontend', code = 'CLIENT_ERROR', details = null) => Object.assign(new Error(message), { scope, code, details });
  const readCookie = name => document.cookie.split(';').map(x => x.trim()).find(x => x.startsWith(`${name}=`))?.slice(name.length + 1) || '';

  function storedSession() {
    try { return JSON.parse(localStorage.getItem(sessionKey) || 'null'); } catch { return null; }
  }

  function endBrowserSession(reload) {
    if (endingSession) return;
    endingSession = true;
    clearSession();
    document.cookie = 'csrf_token=; Path=/; SameSite=Strict; Max-Age=0';
    for (const storage of [localStorage, sessionStorage]) {
      try {
        for (let i = storage.length - 1; i >= 0; i--) {
          const key = storage.key(i);
          if (key?.startsWith('c12-') && !(storage === localStorage && themeKeys.has(key))) storage.removeItem(key);
        }
      } catch {}
    }
    if (reload) window.location.replace(window.location.pathname + window.location.search);
    else endingSession = false;
  }

  function checkSessionTime() {
    clearTimeout(sessionTimer);
    if (!deadline) return;
    const remaining = deadline - Date.now();
    if (remaining <= 0) return endBrowserSession(true);
    if (remaining <= 300000 && !warningShown) {
      warningShown = true;
      if (typeof toast === 'function') toast('Phiên đăng nhập còn tối đa 5 phút. Hãy lưu công việc đang làm.');
    }
    sessionTimer = setTimeout(checkSessionTime, warningShown ? remaining : Math.max(1, remaining - 300000));
  }

  window.addEventListener('focus', checkSessionTime);
  document.addEventListener('visibilitychange', checkSessionTime);
  window.addEventListener('storage', event => {
    if (event.key !== sessionKey || !currentUser) return;
    const active = storedSession();
    if (!active) return endBrowserSession(true);
    if (active.id !== loginSessionId) window.location.reload();
  });

  function report(error) {
    const scope = error?.scope || 'Frontend', code = error?.code || 'CLIENT_ERROR';
    const message = error?.message || 'Đã xảy ra lỗi không xác định.';
    const requestId = error?.requestId ? ` · Mã yêu cầu ${error.requestId}` : '';
      if (typeof toast === 'function') toast(`${scope} · ${code}: ${message}${requestId}`);
  }

  window.addEventListener('error', event => report(apiError(event.message || 'Lỗi JavaScript trong giao diện.', 'Frontend', 'RUNTIME_ERROR')));
  window.addEventListener('unhandledrejection', event => {
    const reason = event.reason;
    report(reason?.scope ? reason : apiError(reason?.message || 'Lỗi JavaScript chưa được xử lý.', 'Frontend', 'UNHANDLED_REJECTION'));
  });
  document.addEventListener('click', event => {
    const link = event.target.closest('[data-api-file]');
    if (!link) return;
    event.preventDefault(); event.stopPropagation();
    downloadFile(link.dataset.apiFile, link.dataset.apiFileName).catch(report);
  });

  async function request(path, options = {}, retry = true) {
    if (deadline && deadline <= Date.now() && !path.startsWith('/auth/')) {
      endBrowserSession(true);
      throw apiError('Phiên đăng nhập đã hết hạn.', 'Backend', 'AUTH_REQUIRED');
    }
    const headers = new Headers(options.headers || {});
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    if (options.body && !(options.body instanceof Blob) && !(options.body instanceof ArrayBuffer)) headers.set('Content-Type', 'application/json');
    const method = (options.method || 'GET').toUpperCase();
    const trackedWorkspaceWrite = workspaceSaveProgress && !['GET', 'HEAD', 'OPTIONS'].includes(method) && !path.startsWith('/auth/');
    if (trackedWorkspaceWrite) workspaceSaveProgress.attempted++;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && path.startsWith('/auth/')) {
      csrfToken = decodeURIComponent(readCookie('csrf_token'));
      if (csrfToken) headers.set('X-CSRF-Token', csrfToken);
    }
    let response;
    try { response = await fetch(base + path, { ...options, method, headers, credentials: 'same-origin' }); }
    catch (cause) { throw apiError('Không kết nối được API. Kiểm tra dịch vụ backend và tải lại trang.', 'Backend', 'NETWORK_UNAVAILABLE', cause?.message); }
    if (response.status === 401 && retry && path !== '/auth/login' && path !== '/auth/refresh') {
      if (await refresh()) return request(path, options, false);
    }
    if (!response.ok) {
      const body = await response.json().catch(() => null), error = body?.error || {};
      throw Object.assign(apiError(error.message || `Yêu cầu thất bại (${response.status}).`, error.scope || 'Backend', error.code || `HTTP_${response.status}`, error.details || null), { requestId: body?.requestId || error.requestId || '' });
    }
    if (trackedWorkspaceWrite) workspaceSaveProgress.succeeded++;
    if (response.status === 204) return null;
    if (/application\/json/i.test(response.headers.get('content-type') || '')) return response.json();
    return response;
  }

  async function refresh() {
    if (refreshInFlight) return refreshInFlight;
    const previous = storedSession();
    if (loginSessionId && previous?.id && previous.id !== loginSessionId) {
      window.location.reload();
      return false;
    }
    if (previous?.deadline <= Date.now()) {
      endBrowserSession(!!currentUser);
      return false;
    }
    const rotate = async () => {
      if (endingSession) return false;
      csrfToken = decodeURIComponent(readCookie('csrf_token'));
      if (!csrfToken) {
        if (currentUser) endBrowserSession(true);
        return false;
      }
      try {
        const result = await request('/auth/refresh', { method: 'POST', headers: { 'X-CSRF-Token': csrfToken } }, false);
        if (endingSession) return false;
        if (loginSessionId && result.data.sessionId !== loginSessionId) {
          window.location.reload();
          return false;
        }
        acceptSession(result.data);
        return true;
      } catch (error) {
        if (error.code === 'AUTH_REQUIRED') endBrowserSession(!!currentUser);
        return false;
      }
    };
    refreshInFlight = (navigator.locks ? navigator.locks.request('c12-login-refresh', rotate) : rotate())
      .finally(() => { refreshInFlight = null; });
    return refreshInFlight;
  }

  function clearSession() {
    accessToken = ''; currentUser = null; csrfToken = ''; baseline = null;
    deadline = 0; loginSessionId = ''; warningShown = false;
    clearTimeout(sessionTimer);
    socket?.disconnect(); socket = null;
  }

  function acceptSession(data) {
    accessToken = data.accessToken;
    csrfToken = data.csrfToken || decodeURIComponent(readCookie('csrf_token'));
    currentUser = data.user;
    if (loginSessionId !== data.sessionId) warningShown = false;
    loginSessionId = data.sessionId || '';
    deadline = Date.parse(data.sessionExpiresAt) || 0;
    if (deadline && loginSessionId) {
      const marker = JSON.stringify({ id: loginSessionId, deadline });
      try { if (localStorage.getItem(sessionKey) !== marker) localStorage.setItem(sessionKey, marker); } catch {}
      checkSessionTime();
    }
    if (socket) socket.auth = { token: accessToken };
    return currentUser;
  }

  async function login(identifier, password) {
    const result = await request('/auth/login', { method: 'POST', body: JSON.stringify({ identifier, password }) }, false);
    acceptSession(result.data); return currentUser;
  }
  async function logout() {
    const revoke = () => request('/auth/logout', { method: 'POST', body: '{}' }, false);
    try { await (navigator.locks ? navigator.locks.request('c12-login-refresh', revoke) : revoke()); }
    finally { endBrowserSession(true); }
  }
  async function changePassword(currentPassword, newPassword) {
    await request('/auth/password', { method: 'PUT', body: JSON.stringify({ currentPassword, newPassword }) }, false);
    clearSession();
  }
  async function uploadFile(file) {
    if (file.size > 60_000_000) throw apiError('Mỗi tệp tối đa 60 MB.', 'Frontend', 'FILE_TOO_LARGE');
    const result = await request('/files', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name), 'X-File-Media-Type': file.type || 'application/octet-stream' }, body: file });
    return result.data;
  }
  async function downloadFile(id, name) {
    const path = String(id).startsWith('/') ? id : `/files/${encodeURIComponent(id)}/content`;
    const response = await request(path);
    const url = URL.createObjectURL(await response.blob()), link = document.createElement('a');
    link.href = url; link.download = name || 'tai-lieu'; document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url);
  }
  const toIsoDateTime = value => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toISOString();
  };
  function taskPayload(task) {
    const documentId = task.documentId || (task.type === 'document' ? task.officialIds?.[0] || task.documentIds?.[0] : undefined);
    const payload = { type: task.type, title: task.title, description: task.description || null, workflowStatus: task.status || 'init', managementGroupId: task.managementGroupId, assigneeIds: task.assigneeIds || [], startAt: toIsoDateTime(task.start), dueAt: toIsoDateTime(task.due), customTable: task.customTable || { columns: [], rows: [] }, customFields: (task.customFields || []).map(field => ({ id: field.id, label: field.label || field.name, value: field.value })), fileIds: (task.attachments || []).map(file => file.id).filter(Boolean) };
    if (documentId) payload.documentId = documentId;
    else if (task.type === 'document') payload.document = { documentType: task.documentType || 'Công văn', documentNumber: task.documentNumber || null, issueDate: task.documentDate || null, summary: task.documentSummary || null };
    if (task.type === 'resource') {
      const resource = task.resourceData || {};
      payload.resource = { resourceId: task.resourceId || undefined, unitName: resource.unit || task.unit || undefined, managingAgency: resource.agency || task.agency || undefined, systemName: resource.system || undefined, levelName: resource.level || task.level || null, directColumns: resource.directColumns || [], directRows: resource.directRows || [], customFields: payload.customFields, registeredDocumentIds: resource.registeredDocumentIds || [], assetDocumentIds: resource.assetDocumentIds || resource.exchangeDocumentIds || [] };
    }
    return payload;
  }
  const get = async path => (await request(path)).data;
  const post = async (path, data) => (await request(path, { method: 'POST', body: JSON.stringify(data) })).data;
  const patch = async (path, data) => (await request(path, { method: 'PATCH', body: JSON.stringify(data) })).data;
  async function all(path) {
    const pageSize = 200, result = [];
    let offset = 0, total = Infinity;
    while (offset < total) {
      const separator = path.includes('?') ? '&' : '?', response = await request(`${path}${separator}limit=${pageSize}&offset=${offset}`);
      result.push(...(response.data || [])); total = Number(response.page?.total ?? result.length); offset += pageSize;
      if (!response.page) break;
    }
    return result;
  }

  function mapDocument(item) {
    return { ...item, no: item.documentNumber || '', date: item.issueDate || '', agency: item.issuingAgency || '', summary: item.summary || '', type: item.documentType, files: item.files || [] };
  }
  function mapResource(item) {
    const appendices = Object.fromEntries(Object.entries(item.appendices || {}).map(([id, appendix]) => [id, { ...appendix, rows: appendix.sharedRows || [], privateRows: appendix.privateRows || [] }]));
    const files = item.files || [];
    return { ...item, unit: item.unitName, agency: item.managingAgency, system: item.systemName, level: item.levelName || '',
      registeredDocumentIds: (item.registeredDocuments || []).map(doc => doc.id), assetDocumentIds: (item.assetDocuments || []).map(doc => doc.id), exchangeDocumentIds: (item.assetDocuments || []).map(doc => doc.id),
      taskIds: (item.tasks || []).map(task => task.id), attachments: files, documentAppendices: appendices, sharedHardwareRowCount: Math.max(1, ...Object.values(appendices).map(appendix => appendix.sharedHardwareRowCount || 0)),
      customFields: (item.customFields || []).map(field => ({ ...field, name: field.label })),
      hardwareColumns: ['STT', ...new Set(item.directColumns || [])],
      hardwareRows: (item.directRows || []).map((row, index) => ({ STT: String(index + 1), ...row })) };
  }
  function mapTask(item) {
    const status = ({ initialized: 'init', processing: 'processing', getting_number: 'number', signing: 'signing', completed: 'done' })[item.workflowStatus] || item.workflowStatus;
    return { ...item, code: item.code, status, start: item.startAt, due: item.dueAt, creatorId: item.createdBy,
      assigneeIds: (item.assignees || []).map(person => person.id), documentType: '', documentNumber: '', documentSummary: '', documentIds: [], officialIds: [],
      attachments: item.files || [], comments: [], revisions: [], aliases: [], resourceData: null };
  }

  async function loadWorkspace(shouldApply = () => true) {
    if (!currentUser) throw apiError('Đăng nhập để tải dữ liệu.', 'Backend', 'AUTH_REQUIRED');
    const userId = currentUser.id;
    const [documents, tasks, resources, groups, organization, knowledge, notifications, sharedLinks] = await Promise.all([
      all('/documents'), all('/tasks'), all('/resources'), get('/organization/groups'), request('/organization/people'), all('/knowledge'), all('/notifications'),
      all('/shared-links').catch(error => {
        if (error.code === 'NOT_FOUND') return null;
        throw error;
      })
    ]);
    const people = organization.data;
    if (currentUser?.id !== userId) throw apiError('Phiên đăng nhập đã thay đổi. Hãy đăng nhập lại.', 'Backend', 'AUTH_REQUIRED');
    let users = [{ ...currentUser, name: currentUser.displayName, status: 'approved', personId: currentUser.personId || '' }];
    let registrations = [];
    if (currentUser.role === 'admin') {
      const [accountResponse, pendingResponse] = await Promise.all([request('/admin/users'), request('/admin/registrations')]);
      if (currentUser?.id !== userId) throw apiError('Phiên đăng nhập đã thay đổi. Hãy đăng nhập lại.', 'Backend', 'AUTH_REQUIRED');
      users = accountResponse.data.map(user => ({ ...user, name: user.displayName, status: user.status === 'active' ? 'approved' : user.status === 'pending' ? 'pending' : user.status, personId: user.personId || '' }));
      registrations = pendingResponse.data || [];
    }
    const mappedDocs = documents.map(mapDocument), mappedResources = resources.map(mapResource), mappedTasks = tasks.map(mapTask);
    for (const task of mappedTasks) {
      const doc = mappedDocs.find(item => item.id === task.documentId);
      if (doc) { task.documentType = doc.documentType; task.documentNumber = doc.no; task.documentSummary = doc.summary; task.officialIds = doc.documentType === 'Công văn' ? [doc.id] : []; task.documentIds = [doc.id]; }
      if (task.resourceId) { const resource = mappedResources.find(item => item.id === task.resourceId); if (resource) task.resourceData = resource; }
    }
    const currentUserPerson = people.find(person => person.email && currentUser.email && person.email.toLowerCase() === currentUser.email.toLowerCase());
    if (currentUserPerson && !users.find(user => user.id === currentUser.id)?.personId) users.find(user => user.id === currentUser.id).personId = currentUserPerson.id;
    const resourceAppendixSchemas = Object.fromEntries(documents.filter(doc => Array.isArray(doc.appendixColumns)).map(doc => [doc.id, doc.appendixColumns]));
    for (const resource of mappedResources) for (const [documentId, appendix] of Object.entries(resource.documentAppendices)) resourceAppendixSchemas[documentId] = [...new Set([...(resourceAppendixSchemas[documentId] || []), ...(appendix.columns || [])])];
    const workspace = {
      version: 7, users, people: people.map(person => ({ ...person, position: person.positionTitle || '', rank: /^[0-3]$/.test(person.graphLevel ?? '') ? Number(person.graphLevel) : 3, type: person.personnelType || 'Cán bộ' })),
      taskGroups: groups.map(group => ({ ...group, archived: false })), tasks: mappedTasks,
      documents: mappedDocs, docs: mappedDocs, officials: mappedDocs, resourceRecords: mappedResources, sharedLinks,
      resourceAppendixSchemas, resourcePrivateColumns: [...new Set(mappedResources.flatMap(resource => resource.hardwareColumns.slice(1)))], tableColumns: [], rows: [], schemas: {}, knowledge: knowledge.map(item => ({ ...item, no: item.documentNumber || '', type: item.documentType || '', level: item.issuingLevel || '', agency: item.issuingAgency || '', date: item.issueDate || '', content: item.body || '', relatedDocumentIds: item.relatedDocumentIds || [], related: item.relatedDocumentIds || [], files: item.files || [] })),
      notifications: notifications.map(item => ({ ...item, recipientId: currentUser.id, read: Boolean(item.readAt), title: item.type || 'Thông báo', body: item.message || '', at: item.createdAt, taskId: item.entityType === 'task' ? item.entityId : null })), files: {}, counters: {}, orgAudit: (organization.history || []).slice().reverse(), accountRegistrations: registrations
    };
    if (!shouldApply()) return null;
    baseline = structuredClone(workspace);
    return workspace;
  }

  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const resourcePayload = (item, idMap = new Map()) => ({
    unitName: item.unit, managingAgency: item.agency, systemName: item.system, levelName: item.level || null,
    directColumns: (item.hardwareColumns || []).filter(column => column !== 'STT'),
    directRows: (item.hardwareRows || []).map(row => Object.fromEntries((item.hardwareColumns || []).filter(column => column !== 'STT').map(column => [column, row[column] ?? '']))),
    customFields: (item.customFields || []).map(field => ({ id: field.id, label: field.label || field.name, value: field.value })),
    registeredDocumentIds: (item.registeredDocumentIds || []).map(id => idMap.get(id) || id),
    assetDocumentIds: (item.assetDocumentIds || item.exchangeDocumentIds || []).map(id => idMap.get(id) || id),
    taskIds: item.taskIds || [], fileIds: (item.attachments || []).map(file => file.id).filter(Boolean),
    appendices: Object.fromEntries(Object.entries(item.documentAppendices || {}).filter(([documentId]) => (item.registeredDocumentIds || []).includes(documentId)).map(([documentId, app]) => [idMap.get(documentId) || documentId, {
      columns: app.columns || [], sharedHardwareRowCount: item.sharedHardwareRowCount || app.rows?.length || 0,
      sharedRows: app.rows || [], privateRows: app.privateRows || []
    }]))
  });
  async function persistWorkspace(next) {
    if (!accessToken || !currentUser) throw apiError('Phiên đăng nhập đã hết hạn.', 'Backend', 'AUTH_REQUIRED');
    if (saveInFlight) await saveInFlight;
    const progress = { attempted: 0, succeeded: 0 };
    workspaceSaveProgress = progress;
    saveInFlight = (async () => {
      if (!baseline) baseline = structuredClone(await loadWorkspace());
      const before = baseline, ids = new Map();
      const pendingGroupLeads = [];
      const byId = (list, id) => (list || []).find(item => String(item.id) === String(id));
      const changed = (a, b) => !equal(a, b);
      // Reference catalogs first so newly created links receive server IDs.
      for (const item of next.documents || []) {
        const old = byId(before.documents, item.id);
        if (old && !changed(old, item)) continue;
        const payload = { documentType: item.documentType || item.type, documentNumber: item.no || null, issueDate: item.date || null, issuingAgency: item.agency || null, summary: item.summary || null, note: item.note || null, fileIds: (item.files || []).map(file => file.id).filter(Boolean) };
        if (!old) { const result = await post('/documents', payload); ids.set(item.id, result.id); }
        else if (item.archived && !old.archived) await post(`/documents/${encodeURIComponent(item.id)}/archive`, {});
        else await patch(`/documents/${encodeURIComponent(item.id)}`, { ...payload, version: old.version });
      }
      for (const item of next.taskGroups || []) {
        const old = byId(before.taskGroups, item.id), isNewLead = item.leadPersonId && !ids.has(item.leadPersonId) && !byId(before.people, item.leadPersonId);
        const payload = { name: item.name, code: item.code, groupType: item.groupType || 'specialty', leadPersonId: ids.get(item.leadPersonId) || (byId(before.people, item.leadPersonId) ? item.leadPersonId : null) };
        if (isNewLead && old) delete payload.leadPersonId;
        if (old && !changed(old, item)) continue;
        let savedId = ids.get(item.id) || item.id, savedVersion = old?.version || 1;
        if (!old) { const result = await post('/organization/groups', payload); ids.set(item.id, result.id); savedId = result.id; savedVersion = result.version || 1; }
        else if (item.archived && !old.archived) await post(`/organization/groups/${encodeURIComponent(item.id)}/archive`, {});
        else { await patch(`/organization/groups/${encodeURIComponent(item.id)}`, { ...payload, version: old.version }); savedVersion = Number(old.version) + 1; }
        if (isNewLead && !item.archived) pendingGroupLeads.push({ id: savedId, leadPersonId: item.leadPersonId, version: savedVersion });
      }
      for (const item of next.people || []) {
        const old = byId(before.people, item.id), payload = { name: item.name, positionTitle: item.positionTitle || item.position || '', graphLevel: String(item.graphLevel || item.rank || ''), personnelType: item.personnelType || item.type || '', email: item.email || '', phone: item.phone || '', note: item.note || '' };
        if (old && !changed(old, item)) continue;
        if (!old || (item.groupId || null) !== (old.groupId || null)) payload.groupId = ids.get(item.groupId) || item.groupId || null;
        if (!old) {
          const created = await post('/organization/people', payload); ids.set(item.id, created.id);
        }
        else if (item.archived && !old.archived) await post(`/organization/people/${encodeURIComponent(item.id)}/archive`, {});
        else await patch(`/organization/people/${encodeURIComponent(item.id)}`, { ...payload, version: old.version });
      }
      for (const group of pendingGroupLeads) {
        await patch(`/organization/groups/${encodeURIComponent(group.id)}`, { leadPersonId: ids.get(group.leadPersonId) || group.leadPersonId, version: group.version });
      }
      for (const item of next.knowledge || []) {
        const old = byId(before.knowledge, item.id), payload = { title: item.title, documentNumber: item.no || null, documentType: item.type || null, issuingLevel: item.level || null, issuingAgency: item.agency || null, issueDate: item.date || null, effectiveDate: item.effectiveDate || null, summary: item.summary || null, body: item.content || null, relatedDocumentIds: (item.relatedDocumentIds || []).map(id => ids.get(id) || id), customFields: item.customFields || [], fileIds: (item.files || []).map(file => file.id).filter(Boolean) };
        if (old && !changed(old, item)) continue;
        if (!old) { const result = await post('/knowledge', payload); ids.set(item.id, result.id); }
        else if (item.archived && !old.archived) await post(`/knowledge/${encodeURIComponent(item.id)}/archive`, {});
        else await patch(`/knowledge/${encodeURIComponent(item.id)}`, { ...payload, version: old.version });
      }
      for (const item of next.resourceRecords || []) {
        const old = byId(before.resourceRecords, item.id); if (old && !changed(old, item)) continue;
        const payload = resourcePayload(item, ids);
        if (!old) { const result = await post('/resources', payload); ids.set(item.id, result.id); }
        else if (item.archived && !old.archived) await post(`/resources/${encodeURIComponent(item.id)}/archive`, {});
        else await patch(`/resources/${encodeURIComponent(item.id)}`, { ...payload, version: old.version });
      }
      for (const item of next.tasks || []) {
        const old = byId(before.tasks, item.id); if (old && !changed(old, item)) continue;
        const payload = taskPayload({ ...item, managementGroupId: ids.get(item.managementGroupId) || item.managementGroupId, assigneeIds: (item.assigneeIds || []).map(id => ids.get(id) || id), resourceId: ids.get(item.resourceId) || item.resourceId, documentId: ids.get(item.documentId) || item.documentId });
        if (!old) { const result = await post('/tasks', payload); ids.set(item.id, result.id); }
        else if (item.archived && !old.archived) await post(`/tasks/${encodeURIComponent(item.id)}/archive`, {});
        else {
          delete payload.type; delete payload.resource; delete payload.document;
          await patch(`/tasks/${encodeURIComponent(item.id)}`, { ...payload, version: old.version });
          const oldComments = new Set(old.comments || []);
          for (const comment of (item.comments || []).filter(row => !oldComments.has(row) && !oldComments.has(row.id))) {
            const body = typeof comment === 'string' ? comment : comment.text || comment.body;
            if (body) await post(`/tasks/${encodeURIComponent(item.id)}/comments`, { body });
          }
        }
      }
      // Legacy delete controls become soft-archive API operations; relationships stay intact.
      for (const [key, route] of [['tasks', '/tasks'], ['resourceRecords', '/resources'], ['documents', '/documents'], ['people', '/organization/people'], ['taskGroups', '/organization/groups'], ['knowledge', '/knowledge'], ['users', '/admin/users']]) {
        for (const old of before[key] || []) if (!byId(next[key], old.id) && !old.archived) await post(`${route}/${encodeURIComponent(old.id)}/archive`, {});
      }
      for (const item of next.users || []) {
        const old = byId(before.users, item.id); if (old && !changed(old, item)) continue;
        if (item.archived && old) await post(`/admin/users/${encodeURIComponent(item.id)}/archive`, {});
        else if (old) await patch(`/admin/users/${encodeURIComponent(item.id)}`, { displayName: item.name || item.displayName, email: item.email || null, personId: item.personId || null, role: item.role });
      }
      const readIds = (next.notifications || []).filter(item => item.read && !byId(before.notifications, item.id)?.read).map(item => item.id);
      if (readIds.length) await post('/notifications/read', { notificationIds: readIds });
      return await loadWorkspace();
    })();
    try { return await saveInFlight; }
    catch (error) {
      const uncertainNetworkWrite = error.code === 'NETWORK_UNAVAILABLE' && progress.attempted > progress.succeeded;
      if (progress.succeeded || uncertainNetworkWrite) {
        error.partialSave = { succeeded: progress.succeeded, outcomeUncertain: uncertainNetworkWrite };
        error.message = `Lưu workspace dừng giữa chừng sau ${progress.succeeded} thao tác thành công${uncertainNetworkWrite ? '; kết quả thao tác cuối chưa xác định do mất kết nối' : ''}. Bản nháp vẫn được giữ. Hãy tải lại để đồng bộ trước khi thử tiếp.`;
      }
      throw error;
    } finally { workspaceSaveProgress = null; saveInFlight = null; }
  }

  function connectSocket(onEvent) {
    if (!accessToken || typeof window.io !== 'function') return;
    socket?.disconnect();
    socket = window.io({ auth: { token: accessToken }, transports: ['websocket', 'polling'] });
    const acceptsSocketEvent = window.C12EventGate?.(512) || (() => true);
    const events = ['task.created','task.updated','task.archived','task.restored','task.comment.created','resource.created','resource.updated','resource.archived','resource.restored','document.created','document.updated','document.archived','document.restored','group.created','group.updated','group.archived','group.restored','person.created','person.updated','person.archived','person.restored','knowledge.created','knowledge.updated','knowledge.archived','knowledge.restored','user.created','user.updated','user.approved','user.rejected','user.archived','user.restored','user.password.reset','user.password.changed','user.registered','notification.created','notification.read','file.uploaded','file.archived','file.restored'];
    events.push('resource.source.updated');
    events.push('shared-link.created', 'shared-link.updated', 'shared-link.archived');
    events.forEach(name => socket.on(name, payload => {
      if (acceptsSocketEvent(payload?.eventId)) onEvent?.(name, payload);
    }));
    // Re-fetch after initial connect and reconnect so transient/disconnected events cannot leave stale state.
    socket.on('connect', () => onEvent?.('socket.reconnected', null));
    const connection = socket;
    connection.on('connect_error', async error => {
      if (error.message === 'AUTH_REQUIRED' && await refresh() && socket === connection) connection.connect();
    });
  }

  return { request, get, post, patch, all, login, logout, changePassword, uploadFile, downloadFile, taskPayload, mapTask, mapResource, refresh, loadWorkspace, persistWorkspace, connectSocket,
    get user() { return currentUser; }, get authenticated() { return Boolean(accessToken && currentUser); }, report,
    setSession(data) { acceptSession(data); },
    updateCurrentUser(data) {
      currentUser = { ...currentUser, ...data };
      const savedProfile = baseline?.users?.find(user => String(user.id) === String(currentUser.id));
      if (savedProfile) Object.assign(savedProfile, {
        displayName: currentUser.displayName, name: currentUser.displayName, email: currentUser.email,
        personId: currentUser.personId || ''
      });
      return currentUser;
    } };
})();
