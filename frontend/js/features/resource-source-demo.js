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
const sourceDemoEnabled = new Set(sourceDemoTypes.map(([key]) => key));
const sourceDemoLimits = {};
let sourceDemoRows = [];

function sourceDemoPanel(records, groups) {
  sourceDemoRows = groups.flatMap(({ doc, columns }) => {
    const types = columns.map(name => {
      const normalized = name.toLowerCase().replace(/[^a-z0-9]/g, '');
      const keys = {
        vcpu: 'cpu', ramgb: 'ram', ram: 'ram', gpugb: 'gpu',
        diskblockssdtb: 'blockSsd', blockstoragessd: 'blockSsd',
        diskblockhddtb: 'blockHdd', blockstoragehdd: 'blockHdd',
        diskfilestoragessdtb: 'fileSsd', filestoragessd: 'fileSsd',
        diskfilestoragehddtb: 'fileHdd', filestoragehdd: 'fileHdd',
        diskobjecttb: 'object', objectstorage: 'object'
      };
      return [name, Object.hasOwn(keys, normalized) ? keys[normalized] : undefined];
    }).filter(([, key]) => key);
    return records.filter(record => record.registeredDocumentIds?.includes(doc.id) && record.documentAppendices?.[doc.id])
      .flatMap(record => allocationSourceRows(record, doc.id).map(row => {
        const project = cells => Object.fromEntries(types.map(([name, key]) => [key, allocationNumericValue(actualAllocationValue(cells, name))])
          .filter(([, value]) => value != null));
        return {
          no: doc.no || '—', unit: row.kind === 'private' ? row.original.unit || record.unit : record.unit,
          agency: row.agency, system: row.system, registered: project(row.original), actual: project(row.actual)
        };
      }));
  });
  return `<section class="surface source-demo-panel" id="sourceResourcePanel"><header><h2>Tài nguyên nguồn</h2>
    <button class="icon-btn" type="button" id="sourceDemoSettings" aria-label="Cập nhật tài nguyên nguồn" title="Cập nhật tài nguyên nguồn">${icon('gear')}</button></header>
    <div class="source-demo-charts">${sourceDemoCharts(sourceDemoRows)}</div></section>`;
}

function sourceDemoTotals(key, rows) {
  const sum = field => rows.reduce((total, row) => total + (row[field][key] ?? 0), 0);
  const registered = sum('registered'), used = sum('actual'), limit = sourceDemoLimits[key];
  return { registered, used, documentBalance: registered - used, sourceBalance: limit == null ? null : limit - used, limit };
}

function sourceDemoCharts(rows, resourceKey) {
  return sourceDemoTypes.filter(([key]) => sourceDemoEnabled.has(key) && (!resourceKey || key === resourceKey)).map(([key, label]) => {
    const totals = sourceDemoTotals(key, rows);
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

function sourceDemoSettings() {
  drawer('Cập nhật tài nguyên nguồn', '', `<form class="source-demo-drawer" id="sourceDemoSettingsForm">
    ${['Thông số', 'Block Storage','File Storage','Object Storage'].map(group => `<fieldset><legend>${group}${group !== 'Thông số' ? ' (TB)' : ''}</legend>
      ${sourceDemoTypes.filter(([,label,parent]) => (parent || (label === 'Object Storage' ? label : 'Thông số')) === group)
        .map(([key,label,,leaf]) => `<div class="source-demo-setting">
          <label><input type="checkbox" name="enable-${key}" ${sourceDemoEnabled.has(key) ? 'checked' : ''}> ${leaf || label}</label>
          <input name="${key}" inputmode="decimal" aria-label="Số lượng ${label}" value="${sourceDemoLimits[key] ?? ''}" ${sourceDemoEnabled.has(key) ? '' : 'disabled'}>
        </div>`).join('')}</fieldset>`).join('')}
    <div role="alert" id="sourceDemoError"></div><div class="detail-actions"><button class="btn primary">Xác nhận</button></div>
  </form>`);
  const form = $('#sourceDemoSettingsForm');
  form.onchange = event => {
    if (event.target.type === 'checkbox') form.elements[event.target.name.slice(7)].disabled = !event.target.checked;
  };
  form.onsubmit = event => {
    event.preventDefault();
    const selected = sourceDemoTypes.filter(([key]) => form.elements['enable-' + key].checked);
    const values = selected.map(([key]) => [key, form.elements[key].value.trim()]);
    if (values.some(([,value]) => value && allocationNumericValue(value) == null)) {
      $('#sourceDemoError').textContent = 'Nhập số không âm, dùng dấu phẩy hoặc dấu chấm cho phần thập phân.';
      return;
    }
    sourceDemoEnabled.clear();
    for (const [key,value] of values) {
      sourceDemoEnabled.add(key);
      sourceDemoLimits[key] = allocationNumericValue(value);
    }
    closeOverlay();
    render();
  };
}

function sourceDemoDetail(key, metric) {
  const label = sourceDemoTypes.find(type => type[0] === key)[1];
  const title = { registered:'Đăng ký', used:'Đã sử dụng', documentBalance:'Còn lại theo công văn' }[metric];
  const rows = sourceDemoRows.filter(row => row.registered[key] != null || row.actual[key] != null);
  drawer(`${label} · ${title}`, '', `<div class="source-demo-drawer"><div class="table-scroll"><table class="data-table source-demo-table">
    <thead><tr>${['STT','Tên đơn vị','Cơ quan quản lý','Hệ thống','Số công văn','Tài nguyên đăng ký','Tài nguyên đã sử dụng','Còn lại theo công văn'].map(text => `<th>${text}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((row,index) => {
      const registered = row.registered[key], used = row.actual[key];
      return `<tr><td>${index+1}</td><td>${esc(row.unit)}</td><td>${esc(row.agency)}</td><td>${esc(row.system)}</td><td>${esc(row.no)}</td>
        <td>${sourceDemoValue(registered)}</td><td>${sourceDemoValue(used)}</td><td>${sourceDemoValue((registered ?? 0)-(used ?? 0))}</td></tr>`;
    }).join('') || '<tr><td colspan="8">Chưa có dữ liệu.</td></tr>'}</tbody></table></div></div>`, true);
}

function bindSourceDemo() {
  $('#sourceResourcePanel')?.addEventListener('click', event => {
    if (event.target.closest('#sourceDemoSettings')) return sourceDemoSettings();
    const detail = event.target.closest('[data-source-demo-detail]');
    if (detail) sourceDemoDetail(detail.dataset.sourceDemoDetail, detail.dataset.sourceDemoMetric);
  });
}
