const sourceDemoTypes = [
  ['cpu', 'vCPU'], ['ram', 'RAM (GB)'], ['gpu', 'GPU (GB)'],
  ['blockSsd', 'Block Storage – SSD', 'Block Storage', 'SSD'],
  ['blockHdd', 'Block Storage – HDD', 'Block Storage', 'HDD'],
  ['fileSsd', 'File Storage – SSD', 'File Storage', 'SSD'],
  ['fileHdd', 'File Storage – HDD', 'File Storage', 'HDD'],
  ['object', 'Object Storage', '', 'Object Storage']
];
const sourceDemoNumber = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 6 });
const sourceDemoValue = value => value == null ? '—' : sourceDemoNumber.format(value);
function resourceSourceQuery() {
  const params = new URLSearchParams();
  if (resourceSearchV7.trim()) params.set('q', resourceSearchV7.trim().slice(0, 180));
  (resourceFilters.documents || []).forEach(id => params.append('documentId', id));
  if (resourceFilters.self) params.set('assignedToMe', 'mine');
  return params.toString();
}

const sourceError = error => `${error.scope || 'Frontend'} · ${error.code || 'CLIENT_ERROR'}: ${error.message}${error.requestId ? ` · Mã yêu cầu ${error.requestId}` : ''}`;
const sourceSettingsPath = '/resources/source/configuration';
const sourceLoading = '<p class="muted" role="status">Đang tải tài nguyên nguồn…</p>';
const sourceRetry = error => `<div role="alert">${esc(sourceError(error))} <button type="button" class="btn primary" data-source-retry>Thử lại</button></div>`;

function sourceResourcePanel() {
  return `<section class="surface source-demo-panel" id="sourceResourcePanel"><header><h2>Tài nguyên nguồn</h2>
    <button class="icon-btn" type="button" id="sourceDemoSettings" aria-label="Cập nhật tài nguyên nguồn" title="Cập nhật tài nguyên nguồn">${icon('gear')}</button></header>
    <div class="source-demo-charts">${sourceLoading}</div></section>`;
}

function sourceResourceCharts(report) {
  const types = report.totals.filter(type => type.enabled);
  return types.map(totals => {
    const { key } = totals;
    const label = sourceDemoTypes.find(type => type[0] === key)?.[1] || esc(totals.column);
    const fill = totals.limit > 0 ? Math.min(100, totals.used / totals.limit * 100) : totals.limit === 0 && totals.used > 0 ? 100 : 0;
    const legend = [
      ['registered','Đăng ký'], ['used','Đã sử dụng'],
      ['documentBalance','Còn lại theo công văn'], ['sourceBalance','Còn lại tại nguồn']
    ];
    return `<article class="source-demo-chart" data-source-demo-chart="${key}"><header><h3>${label}</h3><span class="badge-count">Tổng: ${totals.limit == null ? 'Chưa khai báo' : sourceDemoValue(totals.limit)}</span></header>
      <button class="source-demo-donut ${totals.limit == null ? 'source-demo-unconfigured' : ''}" type="button" style="--used:${fill}%" data-source-demo-detail="${key}" data-source-demo-metric="used" aria-label="Xem ${label} đã sử dụng">
      </button>
      ${totals.sourceBalance < 0 ? '<small class="source-demo-over">Vượt nguồn</small>' : ''}
      <div class="source-demo-legend">${legend.map(([metric, text]) => {
        const content = `<i class="source-demo-dot ${metric}"></i><span>${text}</span><strong>${sourceDemoValue(totals[metric])}</strong>`;
        return metric === 'sourceBalance' ? `<div>${content}</div>`
          : `<button type="button" data-source-demo-detail="${key}" data-source-demo-metric="${metric}">${content}</button>`;
      }).join('')}</div></article>`;
  }).join('') || '<span class="muted">Chưa chọn loại tài nguyên.</span>';
}

async function loadResourceSource(target, path, template, { loading = true } = {}) {
  const request = (target.sourceRequest || 0) + 1;
  target.sourceRequest = request;
  if (loading) target.innerHTML = sourceLoading;
  target.setAttribute('aria-busy', 'true');
  try {
    const data = await C12Api.get(path);
    if (target.isConnected && target.sourceRequest === request) {
      const markup = template(data);
      if (target.sourceMarkup !== markup || loading || target.querySelector('[data-source-retry]')) {
        const scroll = target.querySelector('.table-scroll');
        const offset = [scroll?.scrollLeft || 0, scroll?.scrollTop || 0];
        target.innerHTML = markup;
        target.querySelector('.table-scroll')?.scrollTo(...offset);
        target.sourceMarkup = markup;
      }
    }
  } catch (error) {
    if (target.isConnected && target.sourceRequest === request) {
      target.innerHTML = sourceRetry(error);
      target.querySelector('[data-source-retry]').onclick = () => loadResourceSource(target, path, template);
    }
  } finally {
    if (target.sourceRequest === request) target.removeAttribute('aria-busy');
  }
}

function refreshResourceSource() {
  const chart = $('#sourceResourcePanel .source-demo-charts');
  if (chart) void loadResourceSource(chart, `/resources/source/summary?${resourceSourceQuery()}`, sourceResourceCharts, { loading: false });
  const detail = $('#resourceSourceDetail');
  if (detail) void loadResourceSource(detail, detail.sourcePath, sourceDetailTable, { loading: false });
}

function openResourceSourceSettings() {
  drawer('Cập nhật tài nguyên nguồn', '', '<div class="source-demo-drawer" id="resourceSourceSettings"></div>');
  const panel = $('#resourceSourceSettings');
  void loadResourceSource(panel, sourceSettingsPath, configuration => {
    const types = new Map(configuration.types.map(type => [type.key, type]));
    return `<form id="sourceDemoSettingsForm" class="source-settings-form" data-version="${configuration.version}">
      ${['Thông số', 'Block Storage', 'File Storage', 'Object Storage'].map(group => `<fieldset><legend>${group}${group !== 'Thông số' ? ' (TB)' : ''}</legend>
        ${sourceDemoTypes.filter(([, label, parent]) => (parent || (label === 'Object Storage' ? label : 'Thông số')) === group)
          .map(([key, label, , leaf]) => {
            const { enabled, limit } = types.get(key);
            return `<div class="source-demo-setting">
              <label><input type="checkbox" name="enable-${key}" ${enabled ? 'checked' : ''}> ${leaf || label}</label>
              <input name="${key}" inputmode="decimal" aria-label="Số lượng ${label}" value="${limit ?? ''}" ${enabled ? '' : 'disabled'}>
            </div>`;
          }).join('')}</fieldset>`).join('')}
      <div role="alert" id="sourceDemoError"></div>
      <div class="detail-actions"><button type="button" class="btn" data-source-cancel>Hủy</button><button class="btn primary">Xác nhận</button></div>
    </form>`;
  });
  panel.onchange = event => {
    if (event.target.type === 'checkbox') event.target.form.elements[event.target.name.slice(7)].disabled = !event.target.checked;
  };
  panel.onclick = event => {
    if (event.target.closest('[data-source-cancel]')) closeOverlay();
  };
  panel.onsubmit = async event => {
    event.preventDefault();
    const form = event.target;
    if (form.getAttribute('aria-busy') === 'true') return;
    const status = form.querySelector('#sourceDemoError');
    const submit = form.querySelector('button.primary');
    const types = [];
    for (const [key, label] of sourceDemoTypes) {
      const enabled = form.elements['enable-' + key].checked;
      const value = form.elements[key].value.trim(), limit = allocationNumericValue(value);
      form.elements[key].removeAttribute('aria-invalid');
      if (enabled && value && (limit == null || limit > Number.MAX_SAFE_INTEGER)) {
        status.textContent = `Frontend · VALIDATION_ERROR: ${label} cần số không âm hợp lệ. Dùng dấu phẩy hoặc dấu chấm cho phần thập phân.`;
        form.elements[key].setAttribute('aria-invalid', 'true');
        form.elements[key].focus();
        return;
      }
      types.push({ key, enabled, ...(enabled ? { limit: limit ?? null } : {}) });
    }
    form.setAttribute('aria-busy', 'true');
    const fields = Array.from(form.elements).filter(element => !element.disabled);
    fields.forEach(element => { element.disabled = true; });
    submit.textContent = 'Đang lưu…';
    status.textContent = '';
    try {
      await C12Api.request(sourceSettingsPath, { method: 'PUT', body: JSON.stringify({ version: Number(form.dataset.version), types }) });
      if (form.isConnected) closeOverlay();
      refreshResourceSource();
      toast('Đã lưu tài nguyên nguồn.');
    } catch (error) {
      status.textContent = sourceError(error);
      if (error.code === 'STALE_VERSION') {
        try {
          const latest = await C12Api.get(sourceSettingsPath);
          const differences = latest.types.filter(type => {
            const draft = types.find(item => item.key === type.key);
            return type.enabled !== draft.enabled || (draft.enabled && type.limit !== draft.limit);
          });
          status.textContent += ' Bản nháp đã được giữ. Cấu hình mới nhất' + (differences.length
            ? ': ' + differences.map(type => `${type.column} ${type.enabled ? sourceDemoValue(type.limit) : '(tắt)'}`).join(', ')
            : ' khớp với bản nháp của bạn') + '. Bấm Áp dụng bản nháp nếu muốn ghi thay đổi.';
          form.dataset.version = latest.version;
        } catch (refreshError) {
          status.textContent += ' ' + sourceError(refreshError);
        }
      }
    } finally {
      form.removeAttribute('aria-busy');
      fields.forEach(element => { element.disabled = false; });
      submit.textContent = status.textContent.includes('Bấm Áp dụng bản nháp') ? 'Áp dụng bản nháp' : 'Xác nhận';
    }
  };
}

function sourceDetailTable({ rows }) {
  return `<div class="table-scroll"><table class="data-table source-demo-table">
    <thead><tr>${['STT','Tên đơn vị','Cơ quan quản lý','Hệ thống','Số công văn','Tài nguyên đăng ký','Tài nguyên đã sử dụng','Còn lại theo công văn'].map(text => `<th>${text}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((row, index) => `<tr><td>${index + 1}</td><td>${esc(row.unit)}</td><td>${esc(row.agency)}</td><td>${esc(row.system)}</td><td>${esc(row.documentNumber || '—')}</td>
      <td>${sourceDemoValue(row.registered)}</td><td>${sourceDemoValue(row.used)}</td><td>${sourceDemoValue(row.documentBalance)}</td></tr>`).join('') || '<tr><td colspan="8">Chưa có dữ liệu trong phạm vi lọc.</td></tr>'}</tbody>
    </table></div>`;
}

function bindResourceSource() {
  const panel = $('#sourceResourcePanel');
  if (!panel) return;
  panel.addEventListener('click', event => {
    if (event.target.closest('#sourceDemoSettings')) return openResourceSourceSettings();
    const detail = event.target.closest('[data-source-demo-detail]');
    if (!detail) return;
    const { sourceDemoDetail: key, sourceDemoMetric: metric } = detail.dataset;
    const label = sourceDemoTypes.find(type => type[0] === key)[1];
    const title = { registered: 'Đăng ký', used: 'Đã sử dụng', documentBalance: 'Còn lại theo công văn' }[metric];
    drawer(`${label} · ${title}`, '', '<div class="source-demo-drawer" id="resourceSourceDetail"></div>', true);
    const target = $('#resourceSourceDetail');
    target.sourcePath = `/resources/source/details/${encodeURIComponent(key)}?${resourceSourceQuery()}`;
    void loadResourceSource(target, target.sourcePath, sourceDetailTable);
  });
  clearTimeout(bindResourceSource.timer);
  bindResourceSource.timer = setTimeout(() => {
    if (panel.isConnected) refreshResourceSource();
  }, 160);
}
