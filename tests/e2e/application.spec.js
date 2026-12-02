import { test, expect } from '@playwright/test';

async function openPage(page, name) {
  const navigation = page.getByRole('button', { name: 'Đóng mở điều hướng' });
  if (await navigation.getAttribute('aria-expanded') === 'false') await navigation.click();
  const link = page.locator(`.sidebar [data-page="${name}"]`);
  if (!(await link.count())) {
    const group = ['knowledge', 'org', 'shared-links'].includes(name) ? 'team' : 'resource';
    const toggle = page.locator(`.sidebar [data-group="${group}"]`);
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  }
  await link.click({ timeout: 5_000 });
}

async function submitAgainstStaleVersion(page, form, submit, versionedPath, assertWhileSaving = async () => {}) {
  let releaseRequest;
  const requestGate = new Promise(resolve => { releaseRequest = resolve; });
  const interceptSave = async route => {
    if (route.request().method() === 'PATCH') await requestGate;
    await route.continue();
  };
  const requestPattern = `**${versionedPath}`;
  await page.route(requestPattern, interceptSave);
  try {
    const conflict = page.waitForResponse(response => response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname === versionedPath);
    await submit.click();
    await expect(submit).toBeDisabled();
    await assertWhileSaving();
    releaseRequest();
    expect((await conflict).status()).toBe(409);
    await expect(form).toBeVisible();
  } finally {
    releaseRequest();
    await page.unroute(requestPattern, interceptSave);
  }
}

function updateResourceSystem(page, id, systemName) {
  return page.evaluate(async ({ id, systemName }) => {
    const path = `/resources/${encodeURIComponent(id)}`;
    const resource = await C12Api.get(path);
    return C12Api.patch(path, {
      version: resource.version,
      unitName: resource.unitName,
      managingAgency: resource.managingAgency,
      systemName,
      levelName: resource.levelName,
      directColumns: resource.directColumns,
      directRows: resource.directRows,
      customFields: resource.customFields,
      registeredDocumentIds: resource.registeredDocuments.map(document => document.id),
      assetDocumentIds: resource.assetDocuments.map(document => document.id),
      taskIds: resource.tasks.map(task => task.id),
      fileIds: resource.files.map(file => file.id),
      appendices: Object.fromEntries(Object.entries(resource.appendices).map(([documentId, appendix]) => [documentId, {
        columns: appendix.columns,
        sharedHardwareRowCount: appendix.sharedHardwareRowCount,
        sharedRows: appendix.sharedRows,
        privateRows: appendix.privateRows
      }]))
    });
  }, { id, systemName });
}

test('admin onboarding, linked workspaces, history, and UI states', async ({ page, browser }) => {
  test.setTimeout(240_000);
  page.setDefaultTimeout(15_000);
  const runtimeErrors = [];
  page.on('pageerror', error => runtimeErrors.push(error.message));
  const workspaceEvents = [];
  page.on('websocket', socket => {
    if (!new URL(socket.url()).pathname.startsWith('/socket.io/')) return;
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string' || !payload.startsWith('42[')) return;
      const [type, event] = JSON.parse(payload.slice(2));
      if (event?.entity) workspaceEvents.push({ type, entity: event.entity });
    });
  });
  const initialPassword = process.env.QA_ADMIN_PASSWORD;
  const rotatedPassword = process.env.QA_ROTATED_PASSWORD;
  const runId = process.env.QA_RUN_ID;
  let formResourceId = '';
  let notificationContext;
  expect(initialPassword, 'QA runner must provide the temporary bootstrap secret').toBeTruthy();
  expect(rotatedPassword, 'QA runner must provide a replacement password').toBeTruthy();
  expect(runId, 'QA runner must provide a unique run id').toBeTruthy();

  await page.goto('/');
  await page.locator('input[name="username"]').fill('admin');
  await page.locator('input[name="password"]').fill(initialPassword);
  await page.getByRole('button', { name: 'Đăng nhập' }).click();

  await expect(page.getByRole('heading', { name: 'Đổi mật khẩu lần đầu' })).toBeVisible();
  await page.locator('input[name="currentPassword"]').fill(initialPassword);
  await page.locator('input[name="newPassword"]').fill(rotatedPassword);
  await page.locator('input[name="confirmPassword"]').fill(rotatedPassword);
  await page.getByRole('button', { name: 'Cập nhật mật khẩu' }).click();
  await expect(page.locator('.sidebar')).toBeVisible();
  await expect(page.locator('.sidebar')).toContainText('Trang chính');

  const organization = await test.step('Create a group and member through the organization forms', async () => {
    const groupName = `Nhóm E2E ${runId}`;
    const personName = `Nhân sự E2E ${runId}`;
    await openPage(page, 'org');
    await page.getByRole('button', { name: 'Thêm nhóm', exact: true }).click();
    const groupForm = page.getByRole('dialog', { name: 'Thêm nhóm nghiệp vụ' });
    await groupForm.locator('input[name="name"]').fill(groupName);
    await groupForm.locator('input[name="code"]').fill(`E2E${runId.slice(0, 8)}`);
    const createdGroup = page.waitForResponse(response => response.url().endsWith('/api/v1/organization/groups') && response.request().method() === 'POST');
    await groupForm.locator('#saveForm').click();
    const groupResult = await createdGroup;
    expect(groupResult.ok()).toBe(true);
    const { data: group } = await groupResult.json();
    await expect(groupForm).toHaveCount(0);
    await expect(page.locator('#main')).toContainText(groupName);

    await page.getByRole('button', { name: 'Thêm nhân sự', exact: true }).click();
    const personForm = page.getByRole('dialog', { name: 'Thêm nhân sự' });
    await personForm.locator('input[name="name"]').fill(personName);
    await personForm.locator('input[name="position"]').fill('Kiểm thử');
    await personForm.locator('select[name="rank"]').selectOption('3');
    await personForm.locator('select[name="groupId"]').selectOption(group.id);
    const createdPerson = page.waitForResponse(response => response.url().endsWith('/api/v1/organization/people') && response.request().method() === 'POST');
    await personForm.locator('#saveForm').click();
    const personResult = await createdPerson;
    expect(personResult.ok()).toBe(true);
    const { data: person } = await personResult.json();
    await expect(personForm).toHaveCount(0);
    await expect(page.locator('#main')).toContainText(personName);
    const savedPeople = await page.evaluate(() => C12Api.get('/organization/people'));
    expect(savedPeople.find(item => item.id === person.id)?.groupId).toBe(group.id);
    return { group, person };
  });

  const created = await page.evaluate(async ({ id, group, person }) => {
    const document = await C12Api.post('/documents', {
      documentType: 'Công văn', documentNumber: `E2E-${id}`, issueDate: '2026-11-28',
      summary: `Văn bản E2E ${id}`, fileIds: []
    });
    const resource = await C12Api.post('/resources', {
      unitName: `Đơn vị E2E ${id}`, managingAgency: 'Cơ quan kiểm thử', systemName: `Hệ thống E2E ${id}`,
      registeredDocumentIds: [document.id], assetDocumentIds: [], directColumns: [], directRows: [],
      customFields: [], fileIds: [], taskIds: [], appendices: {}, createTask: true,
      task: {
        title: `Task tài nguyên E2E ${id}`, workflowStatus: 'processing', managementGroupId: group.id,
        assigneeIds: [C12Api.user.id], startAt: '2026-11-28T08:00:00+07:00', dueAt: '2026-12-20T17:00:00+07:00',
        customTable: { columns: [], rows: [] }, customFields: [], fileIds: []
      }
    });
    const loaded = await C12Api.get(`/resources/${resource.id}`);
    const defaults = await C12Api.get(`/resources/appendix-defaults/${document.id}`);
    const column = `E2E-${id.slice(0, 6)}`;
    const schema = await C12Api.patch(`/resources/${resource.id}/appendices/${document.id}/schema`, {
      version: loaded.version, schemaVersion: 1, columns: [...defaults.columns, column]
    });
    await C12Api.patch(`/resources/${resource.id}/appendices/${document.id}`, {
      version: schema.version, columns: schema.columns, sharedHardwareRowCount: 1,
      sharedRows: [{ [column]: 'E2E-value' }], privateRows: []
    });
    const history = await C12Api.get(`/resources/${resource.id}/history`);
    const taskList = await C12Api.get('/tasks');
    const savedResource = await C12Api.get(`/resources/${resource.id}`);
    return {
      groupId: group.id, personId: person.id, documentId: document.id, documentNumber: document.documentNumber,
      resourceId: resource.id, resourceName: resource.systemName, taskId: resource.taskId,
      adminId: C12Api.user.id, taskTitle: `Task tài nguyên E2E ${id}`, historyCount: history.length,
      historyHasTask: history.some(item => item.entityType === 'task' && item.entityId === resource.taskId),
      taskVisible: taskList.some(item => item.id === resource.taskId),
      appendixValue: savedResource.appendices[document.id].sharedRows[0][column]
    };
  }, { id: runId, ...organization });

  expect(created.taskId).toBeTruthy();
  expect(created.historyCount).toBeGreaterThan(0);
  expect(created.historyHasTask).toBe(true);
  expect(created.taskVisible).toBe(true);
  expect(created.appendixValue).toBe('E2E-value');

  await test.step('Reload keeps the authenticated session', async () => {
    const refreshResponse = page.waitForResponse(response => response.url().endsWith('/api/v1/auth/refresh'));
    await page.reload();
    expect((await refreshResponse).status()).toBe(200);
    await expect(page.locator('.sidebar')).toBeVisible();
  });
  await test.step('Catalog and task records survive reload', async () => {
    await openPage(page, 'catalog');
    await expect(page.locator('#main')).toContainText(created.documentNumber);
    await openPage(page, 'tasks');
    await expect(page.locator('#main')).toContainText(created.taskTitle);
  });
  await test.step('Create a catalog document through the form and validate duplicate numbers', async () => {
    await openPage(page, 'catalog');
    await page.getByRole('button', { name: 'Thêm văn bản' }).click();
    let form = page.getByRole('dialog', { name: 'Thêm văn bản' });
    const number = `FORM-DOC-${runId}`;
    await form.locator('select[name="documentType"]').selectOption({ label: 'Văn bản cấp tài nguyên' });
    await form.locator('input[name="no"]').fill(number);
    await form.locator('textarea[name="summary"]').fill('Văn bản được tạo qua giao diện');
    const saved = page.waitForResponse(response => response.url().endsWith('/api/v1/documents') && response.request().method() === 'POST');
    await form.locator('#saveForm').click();
    expect((await saved).ok()).toBe(true);
    await expect(form).toHaveCount(0);
    await expect(page.locator('#main')).toContainText(number);

    await page.getByRole('button', { name: 'Thêm văn bản' }).click();
    form = page.getByRole('dialog', { name: 'Thêm văn bản' });
    await form.locator('select[name="documentType"]').selectOption({ label: 'Công văn' });
    await form.locator('input[name="no"]').fill(created.documentNumber);
    await form.locator('#saveForm').click();
    await expect(form.locator('#formError')).toContainText('Đã có văn bản cùng loại và cùng số');
    await expect(form.locator('input[name="no"]')).toHaveValue(created.documentNumber);
    await form.getByRole('button', { name: 'Hủy' }).click();

    await page.getByRole('button', { name: 'Thêm văn bản' }).click();
    const databaseForm = page.getByRole('dialog', { name: 'Thêm văn bản' });
    await databaseForm.locator('input[name="no"]').fill(`DB-ERROR-${runId}`);
    await page.route('**/api/v1/documents', route => route.request().method() === 'POST'
      ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { scope: 'Database', code: 'DATABASE_UNAVAILABLE', message: 'MySQL test fault' }, requestId: 'qa-db-e2e' }) })
      : route.continue());
    await databaseForm.locator('#saveForm').click();
    await expect(databaseForm.locator('#formError')).toContainText('Database · DATABASE_UNAVAILABLE');
    await expect(databaseForm.locator('#formError')).toContainText('qa-db-e2e');
    await expect(databaseForm.locator('input[name="no"]')).toHaveValue(`DB-ERROR-${runId}`);
    await page.unroute('**/api/v1/documents');
    await databaseForm.getByRole('button', { name: 'Hủy' }).click();
  });
  await test.step('Create a regular task through the task form', async () => {
    const recipient = await page.evaluate(async ({ runId, personId }) => C12Api.post('/admin/users', {
      username: `notify_${runId.slice(0, 12)}`, displayName: 'QA notification recipient', email: '', role: 'user', personId
    }), { runId, personId: created.personId });
    notificationContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const recipientPage = await notificationContext.newPage();
    recipientPage.on('pageerror', error => runtimeErrors.push(error.message));
    await recipientPage.goto('/');
    await recipientPage.locator('input[name="username"]').fill(`notify_${runId.slice(0, 12)}`);
    await recipientPage.locator('input[name="password"]').fill(recipient.temporaryPassword);
    await recipientPage.getByRole('button', { name: 'Đăng nhập' }).click();
    await expect(recipientPage.getByRole('heading', { name: 'Đổi mật khẩu lần đầu' })).toBeVisible();
    const recipientPassword = `QaNotify-${runId.slice(0, 12)}!`;
    await recipientPage.locator('input[name="currentPassword"]').fill(recipient.temporaryPassword);
    await recipientPage.locator('input[name="newPassword"]').fill(recipientPassword);
    await recipientPage.locator('input[name="confirmPassword"]').fill(recipientPassword);
    await recipientPage.getByRole('button', { name: 'Cập nhật mật khẩu' }).click();
    await expect(recipientPage.locator('.sidebar')).toBeVisible();

    await openPage(page, 'tasks');
    await page.getByRole('button', { name: /Tạo công việc mới/ }).click();
    const taskForm = page.getByRole('dialog', { name: 'Tạo công việc mới' });
    await expect(taskForm).toBeVisible();
    const title = `Task form E2E ${runId}`;
    await taskForm.locator('input[name="title"]').fill(title);
    await taskForm.locator('select[name="type"]').selectOption('daily');
    await taskForm.locator('select[name="managementGroupId"]').selectOption(created.groupId);
    await taskForm.locator('input[name="start"]').fill('2026-11-29T09:00');
    await taskForm.locator('input[name="due"]').fill('2026-12-02T17:00');
    await taskForm.locator(`[data-assignee="${recipient.id}"]`).check();
    const saved = page.waitForResponse(response => response.url().endsWith('/api/v1/tasks') && response.request().method() === 'POST');
    await taskForm.getByRole('button', { name: 'Tạo công việc' }).click();
    expect((await saved).ok()).toBe(true);
    await expect(taskForm).toHaveCount(0);
    await expect(page.locator('#main')).toContainText(title);
    await page.locator('[data-task]').filter({ hasText: title }).first().click();
    await page.locator('#editTaskDetail').click();
    const editForm = page.getByRole('dialog', { name: 'Chỉnh sửa công việc' });
    const updatedTitle = `${title} · đã sửa`;
    await editForm.locator('input[name="title"]').fill(updatedTitle);
    const updated = page.waitForResponse(response => /\/api\/v1\/tasks\/[^/]+$/.test(response.url()) && response.request().method() === 'PATCH');
    await editForm.getByRole('button', { name: 'Lưu thay đổi' }).click();
    expect((await updated).ok()).toBe(true);
    await expect(editForm).toHaveCount(0);
    await expect(page.locator('#main')).toContainText(updatedTitle);

    await recipientPage.getByRole('button', { name: 'Thông báo' }).click();
    const notifications = recipientPage.getByRole('dialog', { name: 'Thông báo hệ thống' });
    await expect(notifications).toContainText(title);
    await notifications.getByRole('button', { name: 'Đã đọc' }).first().click();
    await expect(notifications.locator('[data-notification-read]')).toHaveCount(0);
    await notifications.getByRole('button', { name: 'Đóng chi tiết' }).click();

    await page.locator('[data-task]').filter({ hasText: updatedTitle }).first().click();
    await page.locator('#editTaskDetail').click();
    const staleForm = page.getByRole('dialog', { name: 'Chỉnh sửa công việc' });
    const taskId = await page.evaluate(() => (typeof formTask !== 'undefined' ? formTask.id : ''));
    const externalTitle = `${updatedTitle} · cập nhật đồng thời`;
    const changedTask = await page.evaluate(async ({ id, title }) => {
      const task = await C12Api.get(`/tasks/${encodeURIComponent(id)}`);
      return C12Api.patch(`/tasks/${encodeURIComponent(id)}`, { version: task.version, title });
    }, { id: taskId, title: externalTitle });
    await expect.poll(() => workspaceEvents.some(event => event.type === 'task.updated' &&
      event.entity.id === taskId && event.entity.version === changedTask.version)).toBe(true);
    await expect.poll(() => page.evaluate(() => window.c12PendingRealtimeRefresh)).toBe(true);
    await expect(staleForm.locator('input[name="title"]')).toHaveValue(updatedTitle);
    const staleDraft = `${updatedTitle} · bản nháp cũ`;
    const titleField = staleForm.locator('input[name="title"]');
    const submit = staleForm.getByRole('button', { name: 'Lưu thay đổi' });
    await titleField.fill(staleDraft);
    await submitAgainstStaleVersion(page, staleForm, submit, `/api/v1/tasks/${taskId}`, async () => {
      await expect(staleForm.locator('form')).toHaveAttribute('aria-busy', 'true');
      await expect(titleField).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(staleForm).toBeVisible();
    });
    await expect(staleForm.locator('#taskError')).toContainText('STALE_VERSION');
    await expect(titleField).toHaveValue(staleDraft);
    await expect(titleField).toBeEnabled();
    await expect(submit).toBeEnabled();
    await staleForm.getByRole('button', { name: 'Hủy' }).click();
    await expect(page.locator('#main')).toContainText(externalTitle);
  });
  await test.step('Create a resource with a linked task through the resource form', async () => {
    await openPage(page, 'resources');
    const temporaryDocument = await page.evaluate(number => C12Api.post('/documents', {
      documentType: 'Công văn', documentNumber: number, fileIds: []
    }), `TEMP-REG-${runId}`);
    // Refetch from the normal page bootstrap so the form presents the new registration option.
    await page.reload();
    await openPage(page, 'resources');
    await page.getByRole('button', { name: 'Tạo tài nguyên' }).click();
    let form = page.getByRole('dialog', { name: 'Tạo tài nguyên' });
    await expect(form).toBeVisible();
    const systemName = `Hệ thống form ${runId}`;
    const taskTitle = `Task resource form ${runId}`;
    await form.locator('input[name="unit"]').fill(`Đơn vị form ${runId}`);
    await form.locator('input[name="agency"]').fill('Cơ quan form E2E');
    await form.locator('input[name="system"]').fill(systemName);
    await form.locator(`[data-resource-doc="registeredDocumentIds"][value="${created.documentId}"]`).check();
    const temporaryRegistration = form.locator(`[data-resource-doc="registeredDocumentIds"][value="${temporaryDocument.id}"]`);
    await temporaryRegistration.check();
    const assetNumber = `ASSET-${runId}`;
    await form.locator('#resourceQuickDocumentToggleV7').click();
    await form.locator('input[name="quickDocNoV7"]').fill(assetNumber);
    await form.locator('textarea[name="quickDocSummaryV7"]').fill('Văn bản tạo cùng tài nguyên');
    await form.locator('#resourceQuickDocumentSaveV7').click();
    const readAtomicState = () => page.evaluate(async ({ assetNumber, systemName, taskTitle }) => ({
      documents: (await C12Api.all('/documents')).filter(doc => doc.documentNumber === assetNumber),
      resources: (await C12Api.all('/resources')).filter(resource => resource.systemName === systemName),
      tasks: (await C12Api.all('/tasks')).filter(task => task.title === taskTitle)
    }), { assetNumber, systemName, taskTitle });
    expect(await readAtomicState()).toEqual({ documents: [], resources: [], tasks: [] });
    await form.locator('input[name="createTaskV7"]').check();
    form = page.getByRole('dialog', { name: 'Tạo tài nguyên' });
    await form.locator('input[name="resourceTaskTitleV7"]').fill(taskTitle);
    await form.locator('select[name="resourceTaskGroupV7"]').selectOption(created.groupId);
    await form.locator('input[name="resourceTaskStartV7"]').fill('2026-11-29T09:00');
    await form.locator('input[name="resourceTaskDueV7"]').fill('2026-12-05T17:00');
    await form.locator(`[data-assignee="${created.adminId}"]`).check();
    // Invalidate a selected registration after the draft opened. Asset creation runs before that link validation.
    await page.evaluate(id => C12Api.post(`/documents/${encodeURIComponent(id)}/archive`, {}), temporaryDocument.id);
    const rejected = page.waitForResponse(response => response.url().endsWith('/api/v1/resources') && response.request().method() === 'POST');
    await form.getByRole('button', { name: 'Lưu tài nguyên' }).click();
    expect((await rejected).status()).toBe(422);
    await expect(form.locator('#resourceErrorV7')).toContainText('VALIDATION_ERROR');
    await expect(form.locator('input[name="system"]')).toHaveValue(systemName);
    await expect(form.locator('input[name="resourceTaskTitleV7"]')).toHaveValue(taskTitle);
    expect(await readAtomicState()).toEqual({ documents: [], resources: [], tasks: [] });
    await temporaryRegistration.uncheck();
    const saved = page.waitForResponse(response => response.url().endsWith('/api/v1/resources') && response.request().method() === 'POST');
    await form.getByRole('button', { name: 'Lưu tài nguyên' }).click();
    const response = await saved;
    expect(response.ok()).toBe(true);
    formResourceId = (await response.json()).data.id;
    await expect(form).toHaveCount(0);
    const committed = await readAtomicState();
    expect(committed.documents).toHaveLength(1);
    expect(committed.resources).toHaveLength(1);
    expect(committed.tasks).toHaveLength(1);
    expect(committed.resources[0].assetDocuments.map(document => document.id)).toContain(committed.documents[0].id);
    expect(committed.resources[0].tasks.map(task => task.id)).toContain(committed.tasks[0].id);
    await expect(page.locator('#main')).toContainText(systemName);
    await openPage(page, 'tasks');
    await expect(page.locator('#main')).toContainText(taskTitle);
    await openPage(page, 'resources');
    await page.locator('#addProjectionColumnBottom').click();
    let choice = page.getByRole('dialog', { name: 'Thêm cột' });
    await choice.getByRole('button', { name: 'Thêm cột chung' }).click();
    let columnForm = page.getByRole('dialog', { name: 'Thêm cột chung' });
    const columnName = `Cột E2E ${runId.slice(0, 8)}`;
    await columnForm.locator('select[name="docId"]').selectOption(created.documentId);
    await columnForm.locator('input[name="name"]').fill(columnName);
    const columnSaved = page.waitForResponse(response => /\/api\/v1\/resources\/[^/]+$/.test(response.url()) && response.request().method() === 'PATCH');
    await columnForm.getByRole('button', { name: 'Thêm cột' }).click();
    expect((await columnSaved).ok()).toBe(true);
    await expect(page.locator('#main .resource-v7-table')).toContainText(columnName);

    await page.locator('#addResourceRowsV7').click();
    choice = page.getByRole('dialog', { name: 'Thêm hàng' });
    await choice.getByRole('button', { name: 'Thêm hàng chung' }).click();
    const commonRowForm = page.getByRole('dialog', { name: 'Thêm hàng chung' });
    await commonRowForm.locator('#resourceCommonUnitV7').selectOption({ label: `Đơn vị form ${runId}` });
    await commonRowForm.locator('#resourceCommonAgencyV7').selectOption({ label: 'Cơ quan form E2E' });
    await commonRowForm.locator('#resourceCommonSystemV7').selectOption({ label: systemName });
    const commonRowSaved = page.waitForResponse(response => response.url().endsWith(`/api/v1/resources/${formResourceId}`) && response.request().method() === 'PATCH');
    await commonRowForm.getByRole('button', { name: 'Thêm hàng' }).click();
    expect((await commonRowSaved).ok()).toBe(true);
    let resourceData = await page.evaluate(async id => C12Api.get(`/resources/${encodeURIComponent(id)}`), formResourceId);
    expect(resourceData.appendices[created.documentId].sharedRows).toHaveLength(2);

    await page.locator('#addResourceRowsV7').click();
    choice = page.getByRole('dialog', { name: 'Thêm hàng' });
    await choice.getByRole('button', { name: 'Thêm hàng riêng' }).click();
    const privateRowForm = page.getByRole('dialog', { name: 'Thêm hàng riêng' });
    await privateRowForm.locator('#resourcePrivateParentV7').selectOption(formResourceId);
    await privateRowForm.locator('#resourcePrivateDocV7').selectOption(created.documentId);
    await privateRowForm.locator('input[name="unit"]').fill(`Đơn vị riêng ${runId}`);
    await privateRowForm.locator('input[name="agency"]').fill(`Cơ quan riêng ${runId}`);
    await privateRowForm.locator('input[name="system"]').fill(`Hệ thống riêng ${runId}`);
    const privateRowSaved = page.waitForResponse(response => response.url().endsWith(`/api/v1/resources/${formResourceId}`) && response.request().method() === 'PATCH');
    await privateRowForm.getByRole('button', { name: 'Thêm hàng' }).click();
    expect((await privateRowSaved).ok()).toBe(true);
    await page.reload();
    resourceData = await page.evaluate(async id => C12Api.get(`/resources/${encodeURIComponent(id)}`), formResourceId);
    expect(resourceData.appendices[created.documentId].privateRows[0]).toMatchObject({
      unit: `Đơn vị riêng ${runId}`, agency: `Cơ quan riêng ${runId}`, system: `Hệ thống riêng ${runId}`
    });
    await openPage(page, 'resources');
    await expect(page.locator('#main')).toContainText(`Hệ thống riêng ${runId}`);

    const columnHeader = page.locator('#main .resource-v7-table th').filter({ hasText: columnName }).first();
    await expect(columnHeader).toBeVisible();
    await columnHeader.locator('[data-resource-delete-col-v7]').click();
    const deleteColumnForm = page.getByRole('dialog', { name: 'Xóa cột trong nhóm công văn' });
    // Shared schema deletion may persist through any editable resource linked to the same document.
    const schemaDelete = page.waitForResponse(response => response.url().includes(`/appendices/${created.documentId}/schema`) && response.request().method() === 'PATCH');
    await deleteColumnForm.getByRole('button', { name: 'Xóa cột' }).click();
    expect((await schemaDelete).ok()).toBe(true);
    await expect(deleteColumnForm).toHaveCount(0);
    resourceData = await page.evaluate(async id => C12Api.get(`/resources/${encodeURIComponent(id)}`), formResourceId);
    expect(resourceData.appendices[created.documentId].columns).not.toContain(columnName);
    await expect(page.locator('#main .resource-v7-table')).not.toContainText(columnName);

    const linkedTaskIds = (resourceData.tasks || []).map(task => task.id);
    expect(linkedTaskIds.length).toBeGreaterThan(0);
    await page.locator(`[data-resource-v7-detail="${formResourceId}"]`).click();
    await page.locator('#editResourceV7').click();
    let editResource = page.getByRole('dialog', { name: 'Chỉnh sửa tài nguyên' });
    const registrationLink = editResource.locator(`[data-resource-doc="registeredDocumentIds"][value="${created.documentId}"]`);
    await expect(registrationLink).toBeChecked();
    await registrationLink.uncheck();
    editResource = page.getByRole('dialog', { name: 'Chỉnh sửa tài nguyên' });
    const editSaved = page.waitForResponse(response => response.url().endsWith(`/api/v1/resources/${formResourceId}`) && response.request().method() === 'PATCH');
    await editResource.getByRole('button', { name: 'Lưu tài nguyên' }).click();
    expect((await editSaved).ok()).toBe(true);
    resourceData = await page.evaluate(async id => C12Api.get(`/resources/${encodeURIComponent(id)}`), formResourceId);
    expect((resourceData.tasks || []).map(task => task.id)).toEqual(linkedTaskIds);
    expect((resourceData.registeredDocuments || []).map(document => document.id)).not.toContain(created.documentId);
    await expect(editResource).toHaveCount(0);
  });
  await test.step('Resource realtime update defers and version conflict preserves the editor', async () => {
    await openPage(page, 'resources');
    await page.locator(`[data-resource-v7-detail="${formResourceId}"]`).click();
    await page.locator('#editResourceV7').click();
    const form = page.getByRole('dialog', { name: 'Chỉnh sửa tài nguyên' });
    const system = form.locator('input[name="system"]');
    const submit = form.getByRole('button', { name: 'Lưu tài nguyên' });
    const versionedPath = `/api/v1/resources/${formResourceId}`;
    const draftSystem = `Hệ thống nháp ${runId}`;
    const externalSystem = `Hệ thống cập nhật đồng thời ${runId}`;

    let browserSaves = 0;
    const countSaves = request => {
      if (request.method() === 'PATCH' && new URL(request.url()).pathname === versionedPath) browserSaves += 1;
    };
    page.on('request', countSaves);
    try {
      await system.fill('');
      await submit.click();
      await expect(form).toBeVisible();
      expect(await system.evaluate(input => input.validity.valueMissing)).toBe(true);
      expect(browserSaves).toBe(0);
      await system.fill(draftSystem);
      const change = await updateResourceSystem(page, formResourceId, externalSystem);
      await expect.poll(() => workspaceEvents.some(event => event.type === 'resource.updated' &&
        event.entity.id === formResourceId && event.entity.version === change.version)).toBe(true);
      await expect.poll(() => page.evaluate(() => window.c12PendingRealtimeRefresh)).toBe(true);
      await expect(system).toHaveValue(draftSystem);

      await submitAgainstStaleVersion(page, form, submit, versionedPath);
      await expect(form.locator('#resourceErrorV7')).toContainText('STALE_VERSION');
      await expect(system).toHaveValue(draftSystem);
      await expect(submit).toBeEnabled();
      expect(browserSaves).toBe(2);
      await form.getByRole('button', { name: 'Hủy' }).click();
      await expect(page.locator('#main')).toContainText(externalSystem);
      await expect(page.locator('#main')).not.toContainText(draftSystem);
    } finally {
      page.off('request', countSaves);
    }
  });
  await test.step('Private-column batch rejects a stale resource without partially adding a column', async () => {
    const openPrivateColumn = async () => {
      await page.locator('#addProjectionColumnBottom').click();
      await page.getByRole('dialog', { name: 'Thêm cột' }).getByRole('button', { name: 'Thêm cột riêng' }).click();
      return page.getByRole('dialog', { name: 'Thêm cột riêng' });
    };
    const column = `Cột riêng ${runId.slice(0, 8)}`;
    let form = await openPrivateColumn();
    await form.locator('input[name="name"]').fill(column);
    const batchRoute = '**/api/v1/resources/private-columns';
    const waitBatch = () => page.waitForResponse(response =>
      response.url().endsWith('/api/v1/resources/private-columns') && response.request().method() === 'POST');
    let releaseRequest, submitted;
    const requestGate = new Promise(resolve => { releaseRequest = resolve; });
    const holdBatch = async route => {
      submitted = route.request().postDataJSON();
      await requestGate;
      await route.continue();
    };
    await page.route(batchRoute, holdBatch);
    const changedSystem = `Hệ thống sau thay đổi phiên bản ${runId}`;
    try {
      const rejected = waitBatch();
      await form.getByRole('button', { name: 'Thêm cột' }).click();
      await expect.poll(() => submitted?.resources?.length || 0).toBeGreaterThanOrEqual(2);
      // Make the last resource in the server's deterministic lock order stale.
      const lastResourceId = submitted.resources.map(resource => resource.id).sort().at(-1);
      await updateResourceSystem(page, lastResourceId, changedSystem);
      if (lastResourceId === created.resourceId) created.resourceName = changedSystem;
      releaseRequest();
      expect((await rejected).status()).toBe(409);
    } finally {
      releaseRequest();
      await page.unroute(batchRoute, holdBatch);
    }
    await expect(form.locator('#formError')).toContainText('STALE_VERSION');
    await expect(form.locator('input[name="name"]')).toHaveValue(column);
    const countPersisted = () => page.evaluate(async name =>
      (await C12Api.all('/resources')).filter(resource => resource.directColumns.includes(name)).length, column);
    expect(await countPersisted()).toBe(0);
    await form.getByRole('button', { name: 'Hủy' }).click();
    await expect(page.locator('#main')).toContainText(changedSystem);

    form = await openPrivateColumn();
    await form.locator('input[name="name"]').fill(column);
    const saved = waitBatch();
    await form.getByRole('button', { name: 'Thêm cột' }).click();
    const response = await saved;
    expect(response.ok()).toBe(true);
    expect((await response.json()).data.updatedCount).toBe(submitted.resources.length);
    await expect(form).toHaveCount(0);
    expect(await countPersisted()).toBe(submitted.resources.length);
  });
  await test.step('Create a standalone resource without creating a task', async () => {
    const beforeCount = await page.evaluate(async () => (await C12Api.all('/tasks')).length);
    await openPage(page, 'resources');
    await page.getByRole('button', { name: 'Tạo tài nguyên' }).click();
    const form = page.getByRole('dialog', { name: 'Tạo tài nguyên' });
    const systemName = `Hệ thống độc lập ${runId}`;
    await form.locator('input[name="unit"]').fill(`Đơn vị độc lập ${runId}`);
    await form.locator('input[name="agency"]').fill('Cơ quan độc lập E2E');
    await form.locator('input[name="system"]').fill(systemName);
    const saved = page.waitForResponse(response => response.url().endsWith('/api/v1/resources') && response.request().method() === 'POST');
    await form.getByRole('button', { name: 'Lưu tài nguyên' }).click();
    expect((await saved).ok()).toBe(true);
    await expect(form).toHaveCount(0);
    await expect(page.locator('#main')).toContainText(systemName);
    const after = await page.evaluate(async () => ({ count: (await C12Api.all('/tasks')).length, resources: await C12Api.all('/resources') }));
    expect(after.count).toBe(beforeCount);
    const resource = after.resources.find(item => item.systemName === systemName);
    expect(resource).toBeTruthy();
    expect(resource.taskIds || []).toHaveLength(0);
  });
  await test.step('Realtime refresh defers while a task draft is open, then flushes on close', async () => {
    await openPage(page, 'tasks');
    await page.getByRole('button', { name: /Tạo công việc mới/ }).click();
    const taskForm = page.getByRole('dialog', { name: 'Tạo công việc mới' });
    const draftTitle = `Draft during realtime ${runId}`;
    await taskForm.locator('input[name="title"]').fill(draftTitle);
    const documentNumber = `SOCKET-${runId}`;
    await page.evaluate(async ({ number, id }) => C12Api.post('/documents', {
      documentType: 'Báo cáo', documentNumber: number, issueDate: '2026-11-29',
      summary: `Realtime refresh ${id}`, fileIds: []
    }), { number: documentNumber, id: runId });
    await expect.poll(() => page.evaluate(() => window.c12PendingRealtimeRefresh)).toBe(true);
    await expect(taskForm.locator('input[name="title"]')).toHaveValue(draftTitle);
    await taskForm.getByRole('button', { name: 'Đóng phiếu' }).click();
    await expect.poll(() => page.evaluate(() => window.c12PendingRealtimeRefresh)).toBe(false);
    await openPage(page, 'catalog');
    await expect(page.locator('#main')).toContainText(documentNumber);
  });
  await test.step('Resource detail shows linked task history and locks background scroll', async () => {
    await openPage(page, 'resources');
    await expect(page.locator('#main')).toContainText(created.resourceName);
    await page.locator(`[data-resource-v7-detail="${created.resourceId}"]`).click();
    const detail = page.getByRole('dialog');
    await expect(detail).toBeVisible();
    await expect(detail).toContainText('Lịch sử cập nhật');
    await expect(detail).toContainText(created.taskTitle);
    await expect(page.locator('body')).toHaveCSS('overflow', 'hidden');
    await page.getByRole('button', { name: 'Đóng chi tiết' }).click();
  });

  await test.step('Actual allocations update another session and preserve registration values', async () => {
    const unitName = `Đơn vị cấp phát ${runId}`;
    const resource = await page.evaluate(({ unitName, documentId }) => C12Api.post('/resources', {
      unitName, managingAgency: 'Cơ quan cấp phát QA', systemName: 'Hệ thống cấp phát QA',
      levelName: 'Địa phương', registeredDocumentIds: [documentId]
    }), { unitName, documentId: created.documentId });
    await page.reload();
    const observer = notificationContext.pages()[0];
    await observer.reload();
    for (const client of [page, observer]) {
      await openPage(client, 'resources');
      await client.getByRole('navigation', { name: 'Chế độ cấp phát' }).getByRole('button', { name: 'Cấp phát thực tế', exact: true }).click();
      await client.getByRole('button', { name: unitName, exact: true }).click();
      await client.getByRole('button', { name: created.documentNumber, exact: true }).click();
    }
    const readResource = () => page.evaluate(id => C12Api.get(`/resources/${id}`), resource.id);
    const original = page.getByRole('region', { name: 'Tài nguyên hệ thống cấp phát theo công văn', exact: true });
    await original.getByRole('button', { name: 'Sửa RAM (GB) hàng 1', exact: true }).click();
    await page.getByRole('dialog').locator('input[name="value"]').fill('100');
    await page.getByRole('dialog').locator('#saveForm').click();
    await expect(observer.getByRole('region', { name: 'Tài nguyên hệ thống cấp phát theo công văn', exact: true }).getByRole('cell', { name: '100', exact: true })).toBeVisible();
    const before = (await readResource()).appendices[created.documentId];
    expect(before.sharedRows[0]['RAM (GB)']).toBe('100');
    const actual = page.getByRole('region', { name: 'Tài nguyên cấp phát thực tế', exact: true });
    await actual.getByRole('button', { name: 'Sửa RAM (GB) hàng 1', exact: true }).click();
    await page.getByRole('dialog').getByLabel('RAM (GB)', { exact: true }).fill('110');
    await page.getByRole('dialog').locator('#saveForm').click();
    const observed = observer.getByRole('region', { name: 'Tài nguyên còn lại', exact: true });
    await expect(observed.locator('.allocation-ratio.high')).toContainText('110%');
    await expect(observed.locator('td').filter({ hasText: '-10' })).toContainText('110%');
    const after = (await readResource()).appendices[created.documentId];
    expect(after.sharedRows).toEqual(before.sharedRows);
    expect(after.actualRows[0].actual['RAM (GB)']).toBe(110);
    const remaining = page.getByRole('region', { name: 'Tài nguyên còn lại', exact: true });
    await expect(remaining.getByRole('button', { name: 'Sửa RAM (GB) hàng 1', exact: true })).toHaveCount(0);
    await original.getByRole('button', { name: 'Sửa License hàng 1', exact: true }).click();
    await page.getByRole('dialog').locator('input[name="value"]').fill('License theo công văn');
    await page.getByRole('dialog').locator('#saveForm').click();
    await expect(remaining.getByText('License theo công văn', { exact: true })).toBeVisible();
    await remaining.getByRole('button', { name: 'Sửa License hàng 1', exact: true }).click();
    const note = page.getByRole('dialog', { name: 'Sửa License' });
    await note.locator('input[name="value"]').fill('License đối chiếu');
    await page.evaluate(async ({ resourceId, documentId }) => {
      const latest = await C12Api.get(`/resources/${resourceId}`);
      const appendix = latest.appendices[documentId];
      const row = appendix.actualRows.find(item => item.sourceKey === 'shared:0');
      await C12Api.patch(`/resources/${resourceId}/actual-allocations/${documentId}`, {
        version: latest.version, schemaVersion: appendix.schemaVersion,
        rows: [{ ...row, remaining: { License: 'Bản sửa từ phiên khác' } }]
      });
    }, { resourceId: resource.id, documentId: created.documentId });
    await note.locator('#saveForm').click();
    await expect(note.locator('#formError')).toContainText('STALE_VERSION');
    await expect(note.locator('input[name="value"]')).toHaveValue('License đối chiếu');
    await expect(note.locator('[data-allocation-conflict]')).toContainText('Bản sửa từ phiên khác');
    await note.locator('#saveForm').click();
    await expect(observed.getByText('License đối chiếu', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Thêm hàng', exact: true }).click();
    await page.getByRole('button', { name: 'Thêm hàng chung', exact: true }).click();
    await page.getByRole('dialog').locator('#saveForm').click();
    await expect(observed.locator('tbody tr')).toHaveCount(2);
    await page.getByRole('button', { name: 'Thêm hàng', exact: true }).click();
    await page.getByRole('button', { name: 'Thêm hàng riêng', exact: true }).click();
    const privateRow = page.getByRole('dialog', { name: 'Thêm hàng riêng' });
    await privateRow.locator('input[name="unit"]').fill(unitName);
    await privateRow.locator('input[name="agency"]').fill('Cơ quan riêng QA');
    await privateRow.locator('input[name="system"]').fill('Hệ thống riêng QA');
    await privateRow.locator('#saveForm').click();
    await expect(observed.locator('tbody tr')).toHaveCount(3);

    const columnName = `Dung lượng QA ${runId} (GB)`;
    await page.getByRole('button', { name: 'Thêm cột', exact: true }).click();
    const columnForm = page.getByRole('dialog', { name: 'Thêm cột chung' });
    await columnForm.locator('input[name="column"]').fill(columnName);
    await columnForm.locator('select[name="kind"]').selectOption('number');
    await columnForm.locator('#saveForm').click();
    await expect(observed.getByRole('columnheader', { name: columnName, exact: true })).toBeVisible();
    await openPage(page, 'resources');
    await expect(page.locator('.resource-v7-table th').filter({ hasText: columnName })).toHaveCount(1);
    const shared = (await readResource()).appendices[created.documentId];
    expect(shared.numericColumns).toContain(columnName);
    expect(shared.sharedRows[0]['RAM (GB)']).toBe(before.sharedRows[0]['RAM (GB)']);
    expect(shared.sharedHardwareRowCount).toBe(2);
  });

  await test.step('Shared link form integrates with API and realtime', async () => {
    const observer = notificationContext.pages()[0];
    await openPage(page, 'shared-links');
    await openPage(observer, 'shared-links');
    const title = `Link E2E ${runId}`;
    await page.getByRole('button', { name: 'Thêm mới link' }).click();
    const form = page.getByRole('dialog', { name: 'Thêm mới link' });
    await form.locator('input[name="title"]').fill(title);
    await form.locator('input[name="url"]').fill('example.test/path');
    await form.locator('textarea[name="description"]').fill('Ghi chú QA');
    await form.locator('#saveForm').click();
    const remote = observer.getByRole('row').filter({ hasText: title });
    await expect(remote).toBeVisible();
    await expect(remote.getByRole('link')).toHaveAttribute('href', 'https://example.test/path');
    await expect(remote.getByRole('link')).toHaveAttribute('target', '_blank');
    await expect(remote.getByRole('button', { name: /Sửa link/ })).toHaveCount(0);
    await observer.getByRole('searchbox').fill('no-result-test');
    await expect(remote).toHaveCount(0);
    await observer.getByRole('searchbox').fill('Ghi chú QA');
    await expect(remote).toBeVisible();

    await page.getByRole('button', { name: `Sửa link ${title}` }).click();
    const edit = page.getByRole('dialog', { name: 'Sửa link' });
    await edit.locator('input[name="title"]').fill('Draft kept');
    await page.evaluate(async title => {
      const item = (await C12Api.all('/shared-links')).find(link => link.title === title);
      await C12Api.patch(`/shared-links/${item.id}`, { title: 'Bản ngoài form', url: item.url, description: item.description, version: item.version });
    }, title);
    await edit.locator('#saveForm').click();
    await expect(edit.locator('#formError')).toContainText('STALE_VERSION');
    await expect(edit.locator('input[name="title"]')).toHaveValue('Draft kept');
    await expect(edit.locator('[data-shared-link-conflict]')).toContainText('Bản ngoài form');
    await edit.locator('#saveForm').click();
    await expect(observer.getByRole('row').filter({ hasText: 'Draft kept' })).toBeVisible();
    await page.getByRole('button', { name: 'Xóa link Draft kept' }).click();
    await page.getByRole('dialog', { name: 'Xóa link' }).locator('#saveForm').click();
    await expect(observer.getByRole('row').filter({ hasText: 'Draft kept' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Thêm mới link' }).click();
    const unavailable = page.getByRole('dialog', { name: 'Thêm mới link' });
    await unavailable.locator('input[name="title"]').fill('Draft DB error');
    await unavailable.locator('input[name="url"]').fill('https://example.test/db');
    await page.route('**/api/v1/shared-links', route => route.request().method() === 'POST' ? route.fulfill({
      status: 503, json: { error: { scope: 'Database', code: 'DATABASE_UNAVAILABLE', message: 'QA unavailable', requestId: 'qa-shared-links-db' } }
    }) : route.continue());
    await unavailable.locator('#saveForm').click();
    await expect(unavailable.locator('#formError')).toContainText('Database · DATABASE_UNAVAILABLE');
    await expect(unavailable.locator('#formError')).toContainText('qa-shared-links-db');
    await expect(unavailable.locator('input[name="title"]')).toHaveValue('Draft DB error');
    await page.unroute('**/api/v1/shared-links');
    await unavailable.getByRole('button', { name: 'Hủy' }).click();
  });

  await test.step('Core views fit the viewport in LIGHT and DARK', async () => {
    const themeToggle = page.getByRole('button', { name: 'Chuyển chế độ sáng / tối' });
    const coreViews = ['home', 'stats', 'tasks', 'resources', 'actual-allocations', 'catalog', 'knowledge', 'org', 'personnel', 'shared-links'];
    for (const dark of [true, false]) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await themeToggle.click();
      await expect.poll(() => page.locator('html').evaluate(el => el.classList.contains('dark'))).toBe(dark);
      for (const width of [1280, 768, 390]) {
        await page.setViewportSize({ width, height: 900 });
        for (const view of coreViews) {
          await openPage(page, view === 'actual-allocations' ? 'resources' : view);
          if (view === 'actual-allocations') await page.getByRole('navigation', { name: 'Chế độ cấp phát' }).getByRole('button', { name: 'Cấp phát thực tế' }).click();
          await expect(page.locator('#main')).toBeVisible();
          const widths = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
          expect(widths.document, `${view} • ${dark ? 'DARK' : 'LIGHT'} • ${width}px`).toBeLessThanOrEqual(widths.viewport + 1);
        }
      }
    }
  });

  await test.step('Network failures preserve unsaved document, task, and resource drafts', async () => {
    // Mobile width is already covered above; restore desktop navigation before opening the form.
    await page.setViewportSize({ width: 1280, height: 900 });
    await openPage(page, 'catalog');
    await page.getByRole('button', { name: 'Thêm văn bản' }).click();
    const form = page.getByRole('dialog', { name: 'Thêm văn bản' });
    await expect(form).toBeVisible();
    await page.route('**/api/v1/documents', route => route.request().method() === 'POST' ? route.abort() : route.continue());
    await form.locator('input[name="no"]').fill(`NETWORK-${runId}`);
    await form.locator('textarea[name="summary"]').fill('Nội dung nháp phải được giữ lại');
    await form.locator('#saveForm').click();
    await expect(form.locator('#formError')).toContainText('Không kết nối được API');
    await expect(form.locator('input[name="no"]')).toHaveValue(`NETWORK-${runId}`);
    await expect(form.locator('textarea[name="summary"]')).toHaveValue('Nội dung nháp phải được giữ lại');
    await page.unroute('**/api/v1/documents');
    await form.getByRole('button', { name: 'Hủy' }).click();
    await expect(page.locator('#modalScrim')).toHaveCount(0);

    await openPage(page, 'tasks');
    await page.getByRole('button', { name: /Tạo công việc mới/ }).click();
    const taskForm = page.getByRole('dialog', { name: 'Tạo công việc mới' });
    await expect(taskForm).toBeVisible();
    await taskForm.locator('input[name="title"]').fill(`Task draft ${runId}`);
    await taskForm.locator('select[name="type"]').selectOption('daily');
    await taskForm.locator('select[name="managementGroupId"]').selectOption(created.groupId);
    await taskForm.locator('input[name="start"]').fill('2026-11-29T09:00');
    await taskForm.locator('input[name="due"]').fill('2026-11-30T17:00');
    const adminAssignee = taskForm.locator(`[data-assignee="${created.adminId}"]`);
    await expect(adminAssignee).toHaveCount(1);
    await adminAssignee.check();
    await page.route('**/api/v1/tasks', route => route.request().method() === 'POST' ? route.abort() : route.continue());
    await taskForm.getByRole('button', { name: 'Tạo công việc' }).click();
    await expect(taskForm.locator('#taskError')).toContainText('Không kết nối được API');
    await expect(taskForm.locator('#taskError')).toContainText('Kết quả lưu chưa xác định');
    await expect(taskForm.locator('[type="submit"]')).toBeDisabled();
    await expect(taskForm.locator('input[name="title"]')).toHaveValue(`Task draft ${runId}`);
    await page.unroute('**/api/v1/tasks');
    await page.getByRole('button', { name: 'Đóng phiếu' }).click();

    await openPage(page, 'resources');
    await page.getByRole('button', { name: 'Tạo tài nguyên' }).click();
    const resourceForm = page.getByRole('dialog', { name: 'Tạo tài nguyên' });
    await expect(resourceForm).toBeVisible();
    await resourceForm.locator('input[name="unit"]').fill(`Đơn vị draft ${runId}`);
    await resourceForm.locator('input[name="agency"]').fill('Cơ quan draft');
    await resourceForm.locator('input[name="system"]').fill(`Hệ thống draft ${runId}`);
    await page.route('**/api/v1/resources', route => route.request().method() === 'POST' ? route.abort() : route.continue());
    await resourceForm.getByRole('button', { name: 'Lưu tài nguyên' }).click();
    await expect(resourceForm.locator('#resourceErrorV7')).toContainText('Không kết nối được API');
    await expect(resourceForm.locator('#resourceErrorV7')).toContainText('Kết quả lưu chưa xác định');
    await expect(resourceForm.locator('[type="submit"]')).toBeDisabled();
    await expect(resourceForm.locator('input[name="unit"]')).toHaveValue(`Đơn vị draft ${runId}`);
    await expect(resourceForm.locator('input[name="system"]')).toHaveValue(`Hệ thống draft ${runId}`);
    await page.unroute('**/api/v1/resources');
    await resourceForm.locator('#resourceCancelV7').click();
    // Uncertain writes lock retries until the workspace is reconciled from the server.
    await page.reload();
    await expect(page.locator('.sidebar')).toBeVisible();
  });

  await test.step('Successful mutation with failed workspace reload retains IDs and blocks duplicate submit', async () => {
    await openPage(page, 'tasks');
    await page.getByRole('button', { name: /Tạo công việc mới/ }).click();
    const taskForm = page.getByRole('dialog', { name: 'Tạo công việc mới' });
    const taskTitle = `Committed before refresh failure ${runId}`;
    await taskForm.locator('input[name="title"]').fill(taskTitle);
    await taskForm.locator('select[name="type"]').selectOption('daily');
    await taskForm.locator('select[name="managementGroupId"]').selectOption(created.groupId);
    await taskForm.locator('input[name="start"]').fill('2026-11-29T09:00');
    await taskForm.locator('input[name="due"]').fill('2026-12-08T17:00');
    await taskForm.locator(`[data-assignee="${created.adminId}"]`).check();
    const failTaskReload = route => route.request().method() === 'GET' ? route.abort() : route.continue();
    const taskListRoute = '**/api/v1/tasks?limit=*';
    await page.route(taskListRoute, failTaskReload);
    const taskPost = page.waitForResponse(response => response.url().endsWith('/api/v1/tasks') && response.request().method() === 'POST');
    await taskForm.getByRole('button', { name: 'Tạo công việc' }).click();
    const taskPostResponse = await taskPost;
    expect(taskPostResponse.ok()).toBe(true);
    const committedTaskId = (await taskPostResponse.json()).data.id;
    await expect(taskForm.locator('#taskError')).toContainText('đã được lưu trên máy chủ');
    await expect(taskForm.locator('[type="submit"]')).toBeDisabled();
    await expect(taskForm.locator('input[name="title"]')).toHaveValue(taskTitle);
    await page.unroute(taskListRoute, failTaskReload);
    const persistedTask = await page.evaluate(async id => C12Api.get(`/tasks/${encodeURIComponent(id)}`), committedTaskId);
    expect(persistedTask.title).toBe(taskTitle);
    await taskForm.getByRole('button', { name: 'Hủy' }).click();
    await page.reload();
    await openPage(page, 'tasks');
    await expect(page.locator('#main')).toContainText(taskTitle);

    await openPage(page, 'resources');
    await page.getByRole('button', { name: 'Tạo tài nguyên' }).click();
    const resourceForm = page.getByRole('dialog', { name: 'Tạo tài nguyên' });
    const systemName = `Committed resource ${runId}`;
    await resourceForm.locator('input[name="unit"]').fill(`Đơn vị committed ${runId}`);
    await resourceForm.locator('input[name="agency"]').fill('Cơ quan committed E2E');
    await resourceForm.locator('input[name="system"]').fill(systemName);
    const failResourceReload = route => route.request().method() === 'GET' ? route.abort() : route.continue();
    const resourceListRoute = '**/api/v1/resources?limit=*';
    await page.route(resourceListRoute, failResourceReload);
    const resourcePost = page.waitForResponse(response => response.url().endsWith('/api/v1/resources') && response.request().method() === 'POST');
    await resourceForm.getByRole('button', { name: 'Lưu tài nguyên' }).click();
    const resourcePostResponse = await resourcePost;
    expect(resourcePostResponse.ok()).toBe(true);
    const committedResourceId = (await resourcePostResponse.json()).data.id;
    await expect(resourceForm.locator('#resourceErrorV7')).toContainText('đã được lưu trên máy chủ');
    await expect(resourceForm.locator('[type="submit"]')).toBeDisabled();
    await expect(resourceForm.locator('input[name="system"]')).toHaveValue(systemName);
    await page.unroute(resourceListRoute, failResourceReload);
    const persistedResource = await page.evaluate(async id => C12Api.get(`/resources/${encodeURIComponent(id)}`), committedResourceId);
    expect(persistedResource.systemName).toBe(systemName);
    await resourceForm.locator('#resourceCancelV7').click();
    await page.reload();
    await openPage(page, 'resources');
    await expect(page.locator('#main')).toContainText(systemName);
  });

  await test.step('Revoked session clears its draft and returns to login', async () => {
    const username = `qa_${runId.slice(0, 12)}`;
    const account = await page.evaluate(async username => {
      const person = await C12Api.post('/organization/people', { name: 'QA session expiry' });
      return C12Api.post('/admin/users', { username, displayName: 'QA session expiry', email: '', role: 'user', personId: person.id });
    }, username);
    const userContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
      const userPage = await userContext.newPage();
      userPage.on('pageerror', error => runtimeErrors.push(error.message));
      await userPage.goto('/');
      await userPage.locator('input[name="username"]').fill(username);
      await userPage.locator('input[name="password"]').fill(account.temporaryPassword);
      await userPage.getByRole('button', { name: 'Đăng nhập' }).click();
      await expect(userPage.getByRole('heading', { name: 'Đổi mật khẩu lần đầu' })).toBeVisible();
      const userPassword = `QaUserRotated-${runId.slice(0, 12)}!`;
      await userPage.locator('input[name="currentPassword"]').fill(account.temporaryPassword);
      await userPage.locator('input[name="newPassword"]').fill(userPassword);
      await userPage.locator('input[name="confirmPassword"]').fill(userPassword);
      await userPage.getByRole('button', { name: 'Cập nhật mật khẩu' }).click();
      await expect(userPage.locator('.sidebar')).toBeVisible();
      await expect(userPage.locator('.sidebar [data-page="personnel"]')).toHaveCount(0);
      const adminOnlyStatus = await userPage.evaluate(async () => {
        try { await C12Api.get('/admin/users'); return 'ALLOWED'; }
        catch (error) { return error.code; }
      });
      expect(adminOnlyStatus).toBe('FORBIDDEN');

      await openPage(userPage, 'catalog');
      await userPage.getByRole('button', { name: 'Thêm văn bản' }).click();
      const form = userPage.getByRole('dialog', { name: 'Thêm văn bản' });
      const draftNumber = `EXPIRED-${runId}`;
      await form.locator('input[name="no"]').fill(draftNumber);
      await form.locator('textarea[name="summary"]').fill('Bản nháp cần giữ lại sau khi phiên bị thu hồi');

      await page.evaluate(async id => C12Api.post(`/admin/users/${encodeURIComponent(id)}/archive`, {}), account.id);
      await form.locator('#saveForm').click();
      await expect(userPage.locator('#authForm')).toBeVisible();
      await expect(form).toHaveCount(0);
      await expect.poll(() => userPage.evaluate(() => C12Api.authenticated)).toBe(false);
    } finally {
      await userContext.close();
    }
  });

  await test.step('Session deadline warns and clears C12 session data across tabs, retaining theme', async () => {
    const second = await page.context().newPage();
    try {
      await second.goto('/');
      await expect(second.locator('.sidebar')).toBeVisible();
      const deadline = await page.evaluate(() => {
        localStorage.setItem('c12-shared-links-v1', '[]');
        localStorage.setItem('c12-text-palette', 'auto');
        localStorage.setItem('qa-unrelated', 'keep');
        sessionStorage.setItem('c12-test-draft', 'clear');
        return JSON.parse(localStorage.getItem('c12-login-session')).deadline;
      });
      await second.evaluate(() => sessionStorage.setItem('c12-test-draft', 'clear'));
      await page.clock.install({ time: new Date(deadline - 301000) });
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.clock.runFor(2000);
      await expect(page.locator('#toast')).toContainText('còn tối đa 5 phút');
      await page.clock.fastForward(300000);
      for (const tab of [page, second]) {
        await expect(tab.locator('#authForm')).toBeVisible();
        expect(await tab.evaluate(() => ({
          draft: sessionStorage.getItem('c12-test-draft'), links: localStorage.getItem('c12-shared-links-v1'),
          theme: localStorage.getItem('c12-text-palette'), unrelated: localStorage.getItem('qa-unrelated'),
          hasCsrf: document.cookie.includes('csrf_token=')
        }))).toEqual({ draft: null, links: null, theme: 'auto', unrelated: 'keep', hasCsrf: false });
      }
    } finally { await second.close(); }
  });

  expect(runtimeErrors, 'browser runtime should remain free of uncaught errors').toEqual([]);
  await notificationContext?.close();
});
