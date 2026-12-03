import { test, expect } from '@playwright/test';

async function login(page, password) {
  await page.goto('/');
  await page.locator('input[name="username"]').fill('admin');
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
}

test('Resource source acceptance across two sessions', async ({ page, browser }) => {
  test.setTimeout(100_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const initial = process.env.QA_ADMIN_PASSWORD, rotated = process.env.QA_ROTATED_PASSWORD;
  expect(initial).toBeTruthy();
  await login(page, initial);
  await page.locator('input[name="currentPassword"]').fill(initial);
  await page.locator('input[name="newPassword"]').fill(rotated);
  await page.locator('input[name="confirmPassword"]').fill(rotated);
  await page.getByRole('button', { name: 'Cập nhật mật khẩu' }).click();
  await expect(page.getByRole('heading', { name: 'Trang chính', exact: true })).toBeVisible();
  await page.locator('.sidebar [data-page="resources"]').click();

  const peer = await browser.newContext();
  try {
    const observer = await peer.newPage();
    await login(observer, rotated);
    await observer.locator('.sidebar [data-page="resources"]').click();
    const ram = page.locator('[data-source-demo-chart="ram"]');
    await expect(ram.getByText('Chưa khai báo')).toBeVisible();

    await page.locator('#sourceDemoSettings').click();
    const form = page.locator('#sourceDemoSettingsForm');
    await expect(form).toBeVisible();
    await form.locator('input[name="ram"]').fill('abc');
    await form.getByRole('button', { name: 'Xác nhận' }).click();
    await expect(form.getByRole('alert')).toContainText('Frontend · VALIDATION_ERROR');
    await form.locator('input[name="ram"]').fill('120,5');

    await observer.evaluate(async () => {
      const config = await C12Api.get('/resources/source/configuration');
      await C12Api.request('/resources/source/configuration', {
        method: 'PUT',
        body: JSON.stringify({ version: config.version, types: config.types.map(({ key, enabled, limit }) => ({
          key, enabled, limit: key === 'ram' ? 100 : limit
        })) })
      });
    });
    await expect(ram.locator('.badge-count')).toHaveText('Tổng: 100');
    await expect(form.locator('input[name="ram"]')).toHaveValue('120,5');
    await form.getByRole('button', { name: 'Xác nhận' }).click();
    await expect(form.getByRole('alert')).toContainText('Backend · STALE_VERSION');
    await expect(form.locator('input[name="ram"]')).toHaveValue('120,5');
    await form.getByRole('button', { name: 'Áp dụng bản nháp' }).click();
    await expect(form).toHaveCount(0);
    await expect(observer.locator('[data-source-demo-chart="ram"] .badge-count')).toHaveText('Tổng: 120,5');

    await page.locator('.sidebar [data-page="catalog"]').click();
    await page.getByRole('button', { name: 'Thêm văn bản', exact: true }).click();
    const catalogForm = page.getByRole('dialog', { name: 'Thêm văn bản' });
    await catalogForm.locator('select[name="documentType"]').selectOption('Công văn');
    await catalogForm.locator('input[name="no"]').fill('QA-SOURCE-P3');
    await catalogForm.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
    await expect(catalogForm).toHaveCount(0);
    await page.locator('.sidebar [data-page="resources"]').click();

    const fixture = await page.evaluate(async () => {
      const doc = (await C12Api.all('/documents')).find(item => item.documentNumber === 'QA-SOURCE-P3');
      const second = await C12Api.post('/documents', { documentType: 'Công văn', documentNumber: 'QA-SOURCE-SECOND' });
      const { columns } = await C12Api.get('/resources/appendix-defaults/' + doc.id);
      const resource = await C12Api.post('/resources', {
        unitName: 'QA Đơn vị', managingAgency: 'QA Cơ quan', systemName: 'QA Hệ thống', levelName: 'Địa phương',
        registeredDocumentIds: [doc.id],
        appendices: { [doc.id]: { columns, sharedRows: [{ 'RAM (GB)': 50 }], privateRows: [] } }
      });
      return { resource, doc, second };
    });
    await expect(page.locator('#resourceDocumentFilterV7 option', { hasText: 'QA-SOURCE-P3' })).toHaveCount(1);
    await page.locator('#resourceDocumentFilterV7').selectOption(fixture.second.id);
    await expect(ram.getByRole('button', { name: 'Đăng ký 0', exact: true })).toBeVisible();
    await expect(page.locator('.resource-v7-table thead')).toContainText('QA-SOURCE-SECOND');
    await expect(page.locator('.resource-v7-table thead')).not.toContainText('QA-SOURCE-P3');
    await page.locator('#resourceDocumentFilterV7').selectOption(fixture.doc.id);
    await expect(page.locator('.resource-v7-table thead th', { hasText: /^Block Storage$/ })).toHaveAttribute('colspan', '2');
    await expect(ram.getByRole('button', { name: 'Đăng ký 50', exact: true })).toBeVisible();
    await ram.getByRole('button', { name: 'Đăng ký 50', exact: true }).click();
    const detail = page.locator('#resourceSourceDetail');
    await expect(detail.getByText('QA Hệ thống')).toBeVisible();
    await observer.evaluate(async ({ resource, doc }) => {
      const current = await C12Api.get('/resources/' + resource.id);
      await C12Api.patch('/resources/' + resource.id + '/actual-allocations/' + doc.id, {
        version: current.version, schemaVersion: current.appendices[doc.id].schemaVersion,
        rows: [{ sourceKey: 'shared:0', actual: { 'RAM (GB)': 75 }, remaining: {} }]
      });
    }, fixture);
    await expect(detail.getByText('-25', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#resourceDocumentFilterV7')).toHaveValue(fixture.doc.id);
    await expect(ram.getByRole('button', { name: 'Đã sử dụng 75', exact: true })).toBeVisible();

    await page.locator('.resource-v7-table td[data-resource-column-edit-v7="RAM (GB)"]').click();
    await page.getByRole('dialog', { name: 'Sửa RAM (GB)' }).locator('input[name="value"]').fill('60');
    await page.getByRole('button', { name: 'Lưu giá trị', exact: true }).click();
    await expect(ram.getByRole('button', { name: 'Đăng ký 60', exact: true })).toBeVisible();

    await observer.getByRole('navigation', { name: 'Chế độ cấp phát' }).getByRole('button', { name: 'Cấp phát thực tế', exact: true }).click();
    await observer.getByRole('button', { name: 'QA Đơn vị', exact: true }).click();
    await observer.getByRole('button', { name: 'QA-SOURCE-P3', exact: true }).click();
    const original = observer.getByRole('region', { name: 'Tài nguyên cấp phát theo công văn', exact: true });
    await original.getByRole('button', { name: 'Sửa RAM (GB) hàng 1', exact: true }).click();
    await observer.getByRole('dialog', { name: 'Sửa RAM (GB)' }).locator('input[name="value"]').fill('80');
    await observer.getByRole('button', { name: 'Lưu giá trị', exact: true }).click();
    await expect(ram.getByRole('button', { name: 'Đăng ký 80', exact: true })).toBeVisible();

    const used = observer.getByRole('region', { name: 'Tài nguyên thực tế đã sử dụng', exact: true });
    await used.getByRole('button', { name: 'Sửa RAM (GB) hàng 1', exact: true }).click();
    await observer.getByRole('dialog', { name: 'Sửa RAM (GB)' }).locator('input[name="value"]').fill('90');
    await observer.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
    await expect(used.getByText('Đã dùng: 112,50%')).toBeVisible();
    await expect(ram.getByRole('button', { name: 'Đã sử dụng 90', exact: true })).toBeVisible();
    await expect(ram.getByRole('button', { name: 'Còn lại theo công văn -10', exact: true })).toBeVisible();
    await expect(ram.getByText('30,5', { exact: true })).toBeVisible();

    await page.locator('#sourceDemoSettings').click();
    await form.locator('input[name="ram"]').fill('130');
    const pattern = '**/api/v1/resources/source/configuration';
    await page.route(pattern, route => route.request().method() === 'PUT' ? route.abort() : route.continue());
    await form.getByRole('button', { name: 'Xác nhận' }).click();
    await expect(form.getByRole('alert')).toContainText('NETWORK_UNAVAILABLE');
    await expect(form.locator('input[name="ram"]')).toHaveValue('130');
    await page.unroute(pattern);
    await form.getByRole('button', { name: 'Hủy', exact: true }).click();
    const downloadReady = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Xuất Excel', exact: true }).click();
    const download = await downloadReady;
    expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
    expect(await download.failure()).toBeNull();

    const theme = page.getByRole('button', { name: 'Chuyển chế độ sáng / tối' });
    await expect(theme).toHaveAttribute('aria-pressed', 'false');
    await theme.click();
    await expect(theme).toHaveAttribute('aria-pressed', 'true');
    await page.setViewportSize({ width: 390, height: 560 });
    await expect(ram.locator('.badge-count')).toHaveText('Tổng: 120,5');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    const tableScroll = page.locator('#resourcePanel .table-scroll');
    expect(await tableScroll.evaluate(node => node.scrollWidth > node.clientWidth)).toBe(true);
    await tableScroll.evaluate(node => { node.scrollLeft = node.scrollWidth; });
    expect(await tableScroll.evaluate(node => node.scrollLeft)).toBeGreaterThan(0);

    await page.locator('#sourceDemoSettings').click();
    await expect(form).toBeVisible();
    await expect(page.locator('html')).toHaveClass(/modal-open/);
    const settings = page.locator('#resourceSourceSettings');
    expect(await settings.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true);
    await form.getByRole('button', { name: 'Hủy', exact: true }).scrollIntoViewIfNeeded();
    expect(await settings.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('html')).not.toHaveClass(/modal-open/);
    await page.setViewportSize({ width: 1280, height: 720 });
    await theme.click();
    await expect(theme).toHaveAttribute('aria-pressed', 'false');
    await page.setViewportSize({ width: 390, height: 560 });
    await expect(ram.locator('.badge-count')).toHaveText('Tổng: 120,5');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(errors).toEqual([]);
  } finally {
    await peer.close();
  }
});
