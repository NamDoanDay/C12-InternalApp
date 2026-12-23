const surveyPdfAssets = new URL('../../vendor/pdfjs/build/', document.currentScript.src);

const surveyOcrAssets = new URL('../../vendor/ocr/', document.currentScript.src);

async function readPdfSurveys(file, { signal, onProgress } = {}) {
  if (file.size > 60_000_000) throw Error('Chọn PDF tối đa 60 MB.');
  const pdfjs = await import(new URL('pdf.min.js', surveyPdfAssets).href);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.js', surveyPdfAssets).href;
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false, enableXfa: false });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 100) throw Error('PDF vượt giới hạn 100 trang.');
    const sections = [];
    let section;
    let textFound = false;
    for (let page = 1; page <= pdf.numPages; page++) {
      const content = await (await pdf.getPage(page)).getTextContent();
      for (const line of pdfSurveyLines(content.items, page)) {
        textFound = true;
        const title = line.text.match(/^PHỤ LỤC\s+([IVXLCDM]+|\d+)\s*[:.\-–]/i);
        if (title) {
          section = { title: 'Phụ lục ' + title[1], lines: [] };
          sections.push(section);
        }
        if (section) section.lines.push(line);
      }
    }
    if (!textFound) return await readScannedPdfSurveys(pdf, signal, onProgress);
    if (!sections.length) throw Error('Không nhận diện được phụ lục tài nguyên trong PDF.');
    return sections.map(parsePdfSurveySection);
  } finally {
    await task.destroy();
  }
}

function pdfSurveyLines(items, page) {
  const lines = [];
  const positioned = items.filter(item => item.str?.trim()).map(item => ({
    text: item.str.trim().normalize('NFC'), x: item.transform[4],
    confidence: item.confidence, y: item.transform[5], end: item.transform[4] + item.width, center: item.transform[4] + item.width / 2
  })).sort((a, b) => b.y - a.y || a.x - b.x);
  for (const item of positioned) {
    let line = lines.at(-1);
    if (!line || Math.abs(line.y - item.y) > 2.5) {
      line = { page, y: item.y, items: [] };
      lines.push(line);
    }
    line.items.push(item);
  }
  return lines.map(line => {
    line.items.sort((a, b) => a.x - b.x);
    return { ...line, text: joinPdfSurveyText(line.items) };
  });
}

function joinPdfSurveyText(items) {
  return items.map((item, index) => (index && item.x - items[index - 1].end > 1.6 ? ' ' : '') + item.text).join('');
}

function parsePdfSurveySection({ title, lines }) {
  const field = label => lines.map(line => line.text.match(label)?.[1]?.trim()).find(Boolean) || '';
  const primary = field(/^Bộ\s*\/\s*ngành chủ quản\s*:\s*(.*)$/i);
  const secondary = field(/^Bộ phận phụ trách\s*:\s*(.*)$/i);
  const info = {
    unit: field(/^Tên đơn vị\s*:\s*(.*)$/i),
    agency: primary || secondary,
    system: field(/^(?:\d+[.)]\s*)?Tên hệ thống\s*:\s*(.*)$/i)
  };
  const warnings = [];
  for (const [key, label] of Object.entries({ unit: 'Tên đơn vị', agency: 'Cơ quan quản lý', system: 'Tên hệ thống' })) {
    if (!info[key]) warnings.push('Thiếu ' + label + '.');
  }
  if (!primary && secondary) warnings.push('Thiếu Bộ/ngành chủ quản. Dùng Bộ phận phụ trách.');
  const pages = [lines[0].page, lines.at(-1).page];
  const metadata = { template: title, info, agencyLabel: !primary && secondary ? 'Bộ phận phụ trách' : 'Bộ/ngành chủ quản',
    source: { format: 'pdf', pages } };
  if (lines.some(line => /\bDMZ\s+DB\s+App\b/i.test(line.text))) {
    const rows = pdfRegionalRows(lines);
    if (rows.some(row => /^Dung lượng/i.test(row.name) && row.cells.some(cell => /^\d+(?:[.,]\d+)?$/.test(cell)))) {
      warnings.push('Ô lưu trữ không ghi đơn vị được đọc theo mặc định TB. Kiểm tra lại đơn vị trước khi lưu.');
    }
    return buildSurvey(metadata, rows, warnings);
  }

  const rows = [], extraRows = [];
  let group = '';
  for (const line of lines) {
    const heading = line.text.match(/^\d+\s+(Máy chủ\s+.+|Lưu trữ|Backup)(?:\s+[\d.,]+)?$/i);
    if (heading) group = heading[1];
    const metric = line.text.match(/^(vCPU|vRAM|RAM|VRAM|SSD|File\s*\+\s*DB Storage|Storage)\s*\((GB|TB)\)\s*([\d.,]+)$/);
    if (!metric) continue;
    const [, label, unit, value] = metric;
    const name = group + ' · ' + label + ' (' + unit + ')';
    if (label === 'vCPU' || /^(vRAM|RAM)$/.test(label)) {
      if (label === 'vCPU') warnings.push(name + ' được đọc là số vCPU. Kiểm tra nhãn đơn vị.');
      rows.push({ name, metricName: label === 'vCPU' ? 'Tổng số vi xử lý ảo' : 'Tổng số bộ nhớ',
        cells: [label === 'vCPU' ? value : value + ' ' + unit], numberStyle: 'grouped-dot', source: { page: line.page } });
    } else {
      extraRows.push({ name, value: value + ' ' + unit, page: line.page });
    }
  }
  if (!rows.length && !extraRows.length) warnings.push('Chưa nhận diện được bảng tài nguyên của phụ lục.');
  return buildSurvey({ ...metadata, regions: ['Số lượng'], extraRows, metricLabels: ['vCPU', 'RAM (GB)'] }, rows, warnings);
}

function pdfRegionalRows(lines) {
  const rows = [];
  let columns, pending;
  for (const [lineIndex, line] of lines.entries()) {
    if (/\bDMZ\s+DB\s+App\b/i.test(line.text)) {
      const centers = ['dmz', 'db', 'app'].map(label => line.items.find(item => item.text.toLowerCase() === label)?.center);
      if (centers.every(Number.isFinite)) {
        columns = [centers[0] - (centers[1] - centers[0]) / 2, (centers[0] + centers[1]) / 2, (centers[1] + centers[2]) / 2];
      }
      pending = null;
      continue;
    }
    if (!columns) continue;
    const label = joinPdfSurveyText(line.items.filter(item => item.x < columns[0]));
    const start = label.match(/Tổng số vi xử lý ảo(?! trên)\b.*?\(vCPU\)|Tổng số bộ nhớ.*?\(RAM\)|Dung lượng lưu trữ dạng.*/i);
    if (start) {
      // The next baseline may contain the remainder of the label and the centered values.
      let name = start[0];
      if (/^Dung lượng/i.test(name)) {
        const continuation = lines.slice(lineIndex + 1, lineIndex + 3)
          .filter(candidate => candidate.page === line.page)
          .map(candidate => joinPdfSurveyText(candidate.items.filter(item => item.x < columns[0])));
        const kind = name.match(/(?:dạng)\s+(Block|File|Object)\b/i)?.[1]
          || continuation.map(text => text.match(/^(Block|File|Object)\s+Storage/i)?.[1]).find(Boolean);
        if (!kind) { pending = null; continue; }
        name = 'Dung lượng lưu trữ dạng ' + kind + ' Storage';
      }
      pending = { name, cells: ['', '', ''], source: { page: line.page }, numberStyle: 'ambiguous', y: line.y };
      rows.push(pending);
    }
    if (!pending || pending.source.page !== line.page || pending.y - line.y > 17) continue;
    for (const [index, lower] of columns.entries()) {
      const upper = columns[index + 1] ?? Infinity;
      const value = line.items.filter(item => item.center >= lower && item.center < upper).map(item => item.text).join(' ');
      if (value && !pending.cells[index]) pending.cells[index] = value;
    }
    if (pending.cells.every(Boolean)) pending = null;
  }
  return rows;
}

async function readScannedPdfSurveys(pdf, signal, onProgress) {
  if (pdf.numPages > 20) throw Error('PDF scan vượt giới hạn OCR 20 trang.');
  const local = path => new URL(path, surveyOcrAssets).href;
  const { default: { createWorker } } = await import(local('tesseract/dist/tesseract.esm.min.js'));
  signal?.throwIfAborted();
  const worker = await createWorker('vie', 1, {
    workerPath: local('tesseract/dist/worker.min.js'),
    corePath: local('core/tesseract-core-lstm.wasm.js'),
    langPath: local('lang/'),
    workerBlobURL: false
  });
  let rejectAbort;
  const aborted = new Promise((_, reject) => { rejectAbort = reject; });
  aborted.catch(() => {});
  const cancel = () => rejectAbort(signal.reason);
  signal?.addEventListener('abort', cancel, { once: true });
  const canvas = document.createElement('canvas');
  try {
    signal?.throwIfAborted();
    const lines = [];
    await worker.setParameters({ tessedit_pageseg_mode: '11' });
    for (let number = 1; number <= pdf.numPages; number++) {
      signal?.throwIfAborted();
      onProgress?.(number, pdf.numPages);
      const page = await pdf.getPage(number);
      const viewport = page.getViewport({ scale: 2.5 });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      signal?.throwIfAborted();
      const { data } = await Promise.race([worker.recognize(canvas, {}, { blocks: true }), aborted]);
      const items = (data.blocks || []).flatMap(block => block.paragraphs)
        .flatMap(paragraph => paragraph.lines).flatMap(line => line.words)
        .filter(word => word.text.trim()).map(word => ({
          str: word.text, width: (word.bbox.x1 - word.bbox.x0) / 2.5,
          transform: [1, 0, 0, 1, word.bbox.x0 / 2.5, -word.bbox.y1 / 2.5],
          confidence: word.confidence
        }));
      lines.push(...ocrSurveyLines(items, number));
    }
    return [parseOcrSurvey(lines)];
  } finally {
    signal?.removeEventListener('abort', cancel);
    await worker.terminate();
    canvas.width = canvas.height = 0;
  }
}

function ocrSurveyLines(items, page) {
  const header = ['DMZ', 'DB', 'APP'].map(label => items.find(item =>
    item.transform[4] > 400 && item.transform[5] > -235 && item.str.toUpperCase().replace(/^4/, '') === label));
  const [first, , last] = header;
  const slope = first && last ? (last.transform[5] - first.transform[5]) / (last.transform[4] - first.transform[4]) : 0;
  const corrected = items.map(item => ({
    ...item, transform: [...item.transform.slice(0, 5), item.transform[5] - slope * item.transform[4]]
  }));
  return pdfSurveyLines(corrected, page).map(line => ({
    ...line, text: line.items.map(item => item.text).join(' '), header
  }));
}

function parseOcrSurvey(lines) {
  const warnings = [];
  const normalize = value => value.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
  const field = pattern => {
    const candidates = lines.filter(line => line.page === lines[0]?.page);
    for (const [index, line] of candidates.entries()) {
      const text = candidates.slice(index, index + 5)
        .filter(next => line.y - next.y < 17)
        .flatMap(next => next.items)
        .sort((a, b) => a.x - b.x)
        .map(item => item.text).join(' ');
      if (!pattern.test(normalize(text)) || !text.includes(':')) continue;
      return text.slice(text.indexOf(':') + 1).replace(/[.…\s]+$/, '').trim();
    }
    return '';
  };
  const primary = field(/^bo\s*\/\s*nganh chu quan\s*:/);
  const info = {
    unit: field(/^ten don vi\s*:/),
    agency: primary || field(/^bo phan phu trach\s*:/),
    system: field(/^ten he thong\s*:/)
  };
  if (!info.unit) warnings.push('Thiếu Tên đơn vị.');
  if (!info.system) warnings.push('Thiếu Tên hệ thống.');
  if (!info.agency) warnings.push('Thiếu Cơ quan quản lý.');
  else if (!primary) warnings.push('Thiếu Bộ/ngành chủ quản. Dùng Bộ phận phụ trách.');

  const pages = [...new Set(lines.map(line => line.page))];
  const rows = [];
  for (const page of pages) {
    const pageLines = lines.filter(line => line.page === page);
    const header = pageLines[0]?.header;
    if (!header?.every(Boolean)) {
      warnings.push('Trang ' + page + ' chưa nhận diện đủ cột DMZ, DB, App.');
      continue;
    }
    const xs = header.map(item => item.transform[4] + item.width / 2);
    const boundaries = [xs[0] - (xs[1] - xs[0]) / 2, (xs[0] + xs[1]) / 2, (xs[1] + xs[2]) / 2, xs[2] + 53];
    const label = line => line.items.filter(item => item.center > xs[0] * 0.19 && item.center < xs[0] * 0.52)
      .map(item => item.text).join(' ');
    const storageKinds = new Set();
    for (const [index, line] of pageLines.entries()) {
      const left = normalize(label(line));
      const cpu = /vi xu|vcpu/.test(left) && /vi xu/.test(left);
      const ram = /bo nho/.test(left);
      const storage = /\bdung\b.*(?:luu|block|file|object)|\bluu tru\b/.test(left);
      if (!cpu && !ram && !storage) continue;
      const window = pageLines.slice(index, index + 9).filter((next, offset) => {
        const nextLabel = normalize(label(next));
        return line.y - next.y < 23 && (offset === 0 || !/vi xu|bo nho|dung luong luu tru/.test(nextLabel));
      });
      const text = window.map(label).join(' ');
      const kind = text.match(/\b(Block|File|Object)\b/i)?.[1] || (storage ? window.map(next => next.text).join(' ').match(/\b(Block|File|Object)\b/i)?.[1] : '');
      const group = /APP\s*\/\s*WEB/i.test(text) ? 'APP/WEB/MGMT' : /\bDB\b/i.test(text) ? 'DB' : '';
      if (storage && (!kind || storageKinds.has(kind.toLowerCase()))) continue;
      if (storage) storageKinds.add(kind.toLowerCase());
      const name = cpu ? 'Tổng số vi xử lý ảo ' + group + ' (vCPU)' :
        ram ? 'Tổng số bộ nhớ ' + group + ' (RAM)' : 'Dung lượng lưu trữ dạng ' + kind + ' Storage';
      const rawCells = boundaries.slice(0, 3).map((lower, column) => window.flatMap(next => next.items)
        .filter(item => item.center >= lower && item.center < boundaries[column + 1] && /\d|^không$/i.test(item.text)));
      rows.push({
        name, source: { page }, numberStyle: 'ambiguous',
        cells: rawCells.map(items => items.map(item => item.text).join(' ')),
        uncertain: rawCells.map(items => items.some(item => item.confidence < 90) || (storage && items.length > 0))
      });
    }
  }
  if (!rows.length) throw Error('OCR chưa nhận diện được bảng tài nguyên. Kiểm tra chất lượng bản scan.');
  return buildSurvey({
    template: 'Phiếu tài nguyên scan', agencyLabel: primary ? 'Bộ/ngành chủ quản' : 'Bộ phận phụ trách',
    info, source: { format: 'pdf-ocr', pages: [pages[0], pages.at(-1)] }, needsReview: true
  }, rows, warnings);
}
