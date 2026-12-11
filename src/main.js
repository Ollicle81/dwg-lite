import { LibreDwg, Dwg_File_Type } from '../vendor/dist/libredwg-web.js';
import { aciToHex, annotateLayers, buildLayerIndex, collectLayers, detectCanvasTheme, formatBytes, parseSvg } from './dwg.js';
import { angleDeg, dist, formatAngle, formatLength } from './measure.js';
import { PanZoom } from './panzoom.js';
import { toSvg } from './svg.js';

const $ = (id) => document.getElementById(id);

const els = {
  fileInput: $('file-input'),
  btnOpen: $('btn-open'),
  btnFit: $('btn-fit'),
  btnZoomIn: $('btn-zoom-in'),
  btnZoomOut: $('btn-zoom-out'),
  btnTheme: $('btn-theme'),
  btnMeasure: $('btn-measure'),
  overlay: $('measure-overlay'),
  statusHint: $('status-hint'),
  btnLayers: $('btn-layers'),
  btnExport: $('btn-export'),
  viewport: $('viewport'),
  holder: $('holder'),
  empty: $('empty'),
  samples: $('samples'),
  loading: $('loading'),
  error: $('error'),
  layerPanel: $('layer-panel'),
  layerList: $('layer-list'),
  layerShowAll: $('layer-show-all'),
  layerHideAll: $('layer-hide-all'),
  statusFile: $('status-file'),
  statusInfo: $('status-info'),
  statusCoords: $('status-coords'),
  statusZoom: $('status-zoom'),
};

const state = {
  libredwg: null,
  fileName: null,
  fileSize: 0,
  svgMarkup: null,
  viewBox: null,
  layers: [],
  visible: new Map(),
  layerElements: new Map(),
  objectCount: 0,
  parsing: false,
  themeOverride: false,
};

const measure = {
  active: false,
  chains: [],
  current: null,
  cursor: null,
  downPos: null,
};

const pz = new PanZoom(els.viewport, els.holder);
pz.onZoom = (scale) => {
  els.statusZoom.textContent = `${Math.round(scale * 100)}%`;
  renderMeasure();
};
pz.onSettle = (scale) => {
  // Keep linework about one screen pixel wide. This redraws everything, so wait until still.
  els.holder.querySelector('svg > g')?.setAttribute('stroke-width', String(1 / scale));
};
pz.onFit = () => fitView();

let libredwgPromise = null;
function ensureLibreDwg() {
  if (!libredwgPromise) {
    libredwgPromise = Promise.race([
      LibreDwg.create(),
      new Promise((_, reject) => {
        setTimeout(() => {
          const err = new Error('The drawing parser failed to start. Your browser may be outdated — try a recent Chrome, Edge, Firefox, or Safari.');
          err.infra = true;
          reject(err);
        }, 60000);
      }),
    ]);
    libredwgPromise.catch(() => {
      libredwgPromise = null;
    });
  }
  return libredwgPromise;
}

let worker = null;
let workerBroken = false;
let workerSeq = 0;
const pendingParses = new Map();

function getWorker() {
  if (workerBroken || typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const { id, result, error, infra } = e.data;
      const pending = pendingParses.get(id);
      if (!pending) return;
      pendingParses.delete(id);
      if (error != null) {
        const err = new Error(error);
        err.infra = Boolean(infra);
        pending.reject(err);
      } else {
        pending.resolve(result);
      }
    };
    worker.onerror = () => {
      workerBroken = true;
      worker = null;
      for (const pending of pendingParses.values()) {
        const err = new Error('worker failed');
        err.infra = true;
        pending.reject(err);
      }
      pendingParses.clear();
    };
  } catch {
    workerBroken = true;
    return null;
  }
  return worker;
}

function parseInWorker(buffer, fileType) {
  const w = getWorker();
  if (!w) return null;
  const id = ++workerSeq;
  return new Promise((resolve, reject) => {
    pendingParses.set(id, { resolve, reject });
    w.postMessage({ id, payload: { buffer, fileType } });
  }).finally(() => {
    pendingParses.delete(id);
  });
}

let busyTimer = null;
function setBusy(busy, label = 'Parsing drawing…') {
  els.loading.hidden = !busy;
  if (busy) {
    els.loading.dataset.label = label;
    els.loading.querySelector('span').textContent = label;
  } else if (busyTimer) {
    clearInterval(busyTimer);
    busyTimer = null;
  }
}

function startBusyTimer() {
  stopBusyTimer();
  const started = Date.now();
  busyTimer = setInterval(() => {
    const seconds = Math.round((Date.now() - started) / 1000);
    if (seconds < 3 || els.loading.hidden) return;
    const base = els.loading.dataset.label ?? 'Working…';
    const extra = seconds >= 45 ? ' — large drawings can take a minute or more' : '';
    els.loading.querySelector('span').textContent = `${base} (${seconds}s${extra})`;
  }, 1000);
}

function stopBusyTimer() {
  if (busyTimer) {
    clearInterval(busyTimer);
    busyTimer = null;
  }
}

function showError(message) {
  els.error.textContent = message;
  els.error.hidden = false;
  setTimeout(() => {
    els.error.hidden = true;
  }, 6000);
}

async function openFile(file) {
  if (!file) return;
  if (state.parsing) {
    showError('Still parsing the previous file — please wait a moment.');
    return;
  }
  state.parsing = true;
  els.error.hidden = true;
  setBusy(true, 'Loading parser…');
  startBusyTimer();
  try {
    const buffer = await file.arrayBuffer();
    const fileType = /\.dxf$/i.test(file.name) ? Dwg_File_Type.DXF : Dwg_File_Type.DWG;
    let result = null;
    let parseError = null;
    try {
      setBusy(true, 'Parsing drawing…');
      result = await parseInWorker(buffer, fileType);
    } catch (err) {
      if (err.infra) {
        console.warn('Worker parse unavailable, falling back to main thread:', err);
      } else {
        parseError = err;
      }
    }
    if (!result && !parseError) {
      setBusy(true, 'Parsing drawing…');
      result = await parseOnMainThread(buffer, fileType);
    }
    if (parseError) throw parseError;
    render(file, result);
  } catch (err) {
    console.error(err);
    showError(`Failed to open “${file.name}”: ${err.message}`);
  } finally {
    state.parsing = false;
    stopBusyTimer();
    setBusy(false);
  }
}

async function parseOnMainThread(buffer, fileType) {
  const libredwg = await ensureLibreDwg();
  await new Promise((r) => setTimeout(r, 30));
  const dwg = libredwg.dwg_read_data(buffer, fileType);
  if (!dwg) throw new Error('Could not read this file. It may be corrupted or an unsupported format.');
  const db = libredwg.convert(dwg);
  libredwg.dwg_free(dwg);
  const svg = toSvg(libredwg, db);
  const layerByHandle = buildLayerIndex(db);
  return {
    svg,
    layers: collectLayers(db, layerByHandle),
    layerIndex: [...layerByHandle.entries()],
    entityCount: db.entities.length,
  };
}

function render(file, result) {
  const layerByHandle = new Map(result.layerIndex);
  state.layers = result.layers;
  state.visible = new Map(state.layers.map((l) => [l.name, !l.off && !l.frozen]));
  const { markup, viewBox } = parseSvg(annotateLayers(result.svg, layerByHandle));
  if (!viewBox) {
    showError(`“${file.name}” contains no visible model-space geometry.`);
    return;
  }
  state.fileName = file.name;
  state.fileSize = file.size;
  state.svgMarkup = markup;
  state.viewBox = viewBox;
  state.objectCount = result.entityCount;
  state.layerElements = new Map();

  els.holder.innerHTML = markup;
  els.holder.style.width = `${viewBox.w}px`;
  els.holder.style.height = `${viewBox.h}px`;
  for (const g of els.holder.querySelectorAll('g[data-layer]')) {
    const name = g.getAttribute('data-layer');
    if (!state.layerElements.has(name)) state.layerElements.set(name, []);
    state.layerElements.get(name).push(g);
  }
  applyVisibility();

  measure.chains = [];
  measure.current = null;
  measure.cursor = null;
  renderMeasure();

  els.empty.hidden = true;
  els.holder.hidden = false;
  setBusy(false);
  const detected = detectCanvasTheme(markup);
  els.holder.classList.toggle('light-ink', detected === 'dark');
  if (!state.themeOverride && detected) {
    document.body.classList.toggle('dark', detected === 'dark');
  }
  fitView();
  buildLayerPanel();
  els.layerPanel.hidden = false;
  updateFileStatus();
}

function applyVisibility() {
  for (const layer of state.layers) {
    const visible = state.visible.get(layer.name) ?? true;
    for (const el of state.layerElements.get(layer.name) ?? []) {
      el.style.display = visible ? '' : 'none';
    }
  }
}

function fitView() {
  if (!pz.fit(state.viewBox)) {
    showError('Nothing to fit — the drawing has no extents.');
  }
}

function updateFileStatus() {
  els.statusFile.textContent = state.fileName ?? 'No file';
  const layerCount = state.layers.length;
  els.statusInfo.textContent = state.fileName
    ? `${formatBytes(state.fileSize)} · ${state.objectCount} objects · ${layerCount} layer${layerCount === 1 ? '' : 's'}`
    : '';
}

function buildLayerPanel() {
  els.layerList.innerHTML = '';
  for (const layer of state.layers) {
    const row = document.createElement('div');
    row.className = 'layer-row';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = state.visible.get(layer.name) ?? true;
    checkbox.addEventListener('change', () => {
      state.visible.set(layer.name, checkbox.checked);
      applyVisibility();
    });

    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.background = aciToHex(layer.colorIndex);

    const name = document.createElement('span');
    name.className = 'layer-name';
    name.textContent = layer.name;
    name.title = layer.name;

    const count = document.createElement('span');
    count.className = 'layer-count';
    count.textContent = String(layer.count);

    row.append(checkbox, swatch, name, count);
    if (layer.locked) {
      const lock = document.createElement('span');
      lock.className = 'layer-lock';
      lock.textContent = '🔒';
      lock.title = 'Locked';
      row.append(lock);
    }
    if (layer.frozen || layer.off) {
      row.classList.add('layer-muted');
    }
    els.layerList.append(row);
  }
}

function setAllLayers(visible) {
  for (const layer of state.layers) state.visible.set(layer.name, visible);
  for (const checkbox of els.layerList.querySelectorAll('input[type="checkbox"]')) {
    checkbox.checked = visible;
  }
  applyVisibility();
}

async function exportSvg() {
  if (!state.svgMarkup) return;
  const clone = els.holder.querySelector('svg').cloneNode(true);
  for (const layer of state.layers) {
    if (state.visible.get(layer.name) ?? true) continue;
    for (const g of clone.querySelectorAll(`g[data-layer="${CSS.escape(layer.name)}"]`)) {
      g.remove();
    }
  }
  // The saved file does not get style.css, so carry the hairline rule with it.
  clone.querySelector(':scope > g').setAttribute('stroke-width', '1');
  const hairlines = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  hairlines.textContent = 'line, path, circle, ellipse { vector-effect: non-scaling-stroke; }';
  clone.prepend(hairlines);
  const blob = new Blob(['<?xml version="1.0"?>\n', new XMLSerializer().serializeToString(clone)], {
    type: 'image/svg+xml',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(state.fileName ?? 'drawing').replace(/\.(dwg|dxf)$/i, '')}.svg`;
  a.click();
  URL.revokeObjectURL(url);
}

async function openSample(name) {
  const response = await fetch(`samples/${name}`);
  const blob = await response.blob();
  openFile(new File([blob], name));
}

function renderMeasure() {
  if (!measure.active && measure.chains.length === 0 && !measure.current) {
    els.overlay.hidden = true;
    return;
  }
  els.overlay.hidden = false;
  const parts = [];
  const chains = [...measure.chains];
  if (measure.current && measure.current.length > 0) chains.push(measure.current);

  for (const chain of chains) {
    const pts = chain.map(screenFromDrawing);
    if (pts.some((p) => p == null)) continue;
    for (const p of pts) parts.push(`<circle cx="${p.x}" cy="${p.y}" r="3" />`);
    if (pts.length > 1) {
      parts.push(`<polyline points="${pts.map((p) => `${p.x},${p.y}`).join(' ')}" />`);
      for (let i = 1; i < pts.length; i++) {
        const mid = { x: (pts[i - 1].x + pts[i].x) / 2, y: (pts[i - 1].y + pts[i].y) / 2 };
        parts.push(`<text x="${mid.x}" y="${mid.y - 7}">${formatLength(dist(chain[i - 1], chain[i]))}</text>`);
      }
      const last = pts[pts.length - 1];
      const total = chain.reduce((sum, _, i) => (i > 0 ? sum + dist(chain[i - 1], chain[i]) : 0), 0);
      parts.push(`<text class="total" x="${last.x}" y="${last.y + 16}">Σ ${formatLength(total)}</text>`);
    }
  }

  if (measure.active && measure.current && measure.current.length > 0 && measure.cursor) {
    const from = measure.current[measure.current.length - 1];
    const a = screenFromDrawing(from);
    const b = screenFromDrawing(measure.cursor);
    if (a && b) {
      parts.push(`<polyline class="live" points="${a.x},${a.y} ${b.x},${b.y}" />`);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      parts.push(`<text x="${mid.x}" y="${mid.y - 7}">${formatLength(dist(from, measure.cursor))} · ${formatAngle(angleDeg(from, measure.cursor))}</text>`);
    }
  }
  els.overlay.innerHTML = parts.join('\n');
}

function setMeasureMode(active) {
  measure.active = active;
  els.btnMeasure.classList.toggle('active', active);
  els.viewport.classList.toggle('measuring', active);
  els.statusHint.textContent = active
    ? 'Measure: click to add points · drag to pan · right-click or double-click ends a chain · Esc cancels'
    : '';
  if (!active) {
    if (measure.current && measure.current.length > 1) measure.chains.push(measure.current);
    measure.current = null;
    measure.cursor = null;
  }
  renderMeasure();
}

function toggleMeasure() {
  if (!state.viewBox) return;
  setMeasureMode(!measure.active);
}

function finishMeasureChain() {
  if (measure.current && measure.current.length > 1) measure.chains.push(measure.current);
  measure.current = null;
  renderMeasure();
}

function cancelMeasure() {
  if (measure.current) {
    measure.current = null;
  } else {
    measure.chains = [];
  }
  renderMeasure();
}

function updateCoords(e) {
  const p = drawingFromEvent(e);
  els.statusCoords.textContent = p ? `${p.x.toFixed(2)}, ${p.y.toFixed(2)}` : '';
}

function drawingFromEvent(e) {
  if (!state.viewBox) return null;
  const svg = els.holder.querySelector('svg');
  if (!svg) return null;
  const r = svg.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return null;
  const vb = state.viewBox;
  return {
    x: vb.x + ((e.clientX - r.left) / r.width) * vb.w,
    y: -(vb.y + ((e.clientY - r.top) / r.height) * vb.h),
  };
}

function screenFromDrawing(p) {
  if (!state.viewBox) return null;
  const svg = els.holder.querySelector('svg');
  if (!svg) return null;
  const r = svg.getBoundingClientRect();
  const vp = els.viewport.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return null;
  const vb = state.viewBox;
  return {
    x: ((p.x - vb.x) / vb.w) * r.width + (r.left - vp.left),
    y: ((-p.y - vb.y) / vb.h) * r.height + (r.top - vp.top),
  };
}

els.btnOpen.addEventListener('click', () => els.fileInput.click());
els.fileInput.addEventListener('change', () => {
  openFile(els.fileInput.files[0]);
  els.fileInput.value = '';
});
els.btnFit.addEventListener('click', fitView);
els.btnZoomIn.addEventListener('click', () => pz.zoomBy(1.25));
els.btnZoomOut.addEventListener('click', () => pz.zoomBy(0.8));
els.btnExport.addEventListener('click', exportSvg);
els.btnLayers.addEventListener('click', () => {
  els.layerPanel.hidden = !els.layerPanel.hidden;
});
els.btnTheme.addEventListener('click', () => {
  const dark = !document.body.classList.contains('dark');
  document.body.classList.toggle('dark', dark);
  state.themeOverride = true;
});
els.layerShowAll.addEventListener('click', () => setAllLayers(true));
els.layerHideAll.addEventListener('click', () => setAllLayers(false));
els.samples.addEventListener('click', (e) => {
  const sample = e.target.closest('[data-sample]');
  if (sample) openSample(sample.dataset.sample);
});
els.viewport.addEventListener('pointermove', updateCoords);
els.viewport.addEventListener('pointerleave', () => {
  els.statusCoords.textContent = '';
  measure.cursor = null;
  renderMeasure();
});

els.btnMeasure.addEventListener('click', toggleMeasure);
els.viewport.addEventListener('pointerdown', (e) => {
  if (measure.active && e.button === 0) measure.downPos = { x: e.clientX, y: e.clientY };
});
els.viewport.addEventListener('pointerup', (e) => {
  if (!measure.active || e.button !== 0 || !measure.downPos) return;
  const moved = Math.hypot(e.clientX - measure.downPos.x, e.clientY - measure.downPos.y);
  measure.downPos = null;
  if (moved > 5) return;
  const p = drawingFromEvent(e);
  if (!p) return;
  if (!measure.current) measure.current = [];
  measure.current.push(p);
  renderMeasure();
});
els.viewport.addEventListener('contextmenu', (e) => {
  if (measure.active) {
    e.preventDefault();
    finishMeasureChain();
  }
});
els.viewport.addEventListener('dblclick', (e) => {
  if (measure.active) {
    e.preventDefault();
    e.stopPropagation();
    finishMeasureChain();
  }
}, true);
els.viewport.addEventListener('pointermove', (e) => {
  if (!measure.active) return;
  measure.cursor = drawingFromEvent(e);
  renderMeasure();
});

document.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (e.key === 'f' || e.key === 'F') fitView();
  if (e.key === '+' || e.key === '=') pz.zoomBy(1.25);
  if (e.key === '-') pz.zoomBy(0.8);
  if (e.key === 'm' || e.key === 'M') toggleMeasure();
  if (e.key === 'Escape' && measure.active) cancelMeasure();
});

const dropTarget = document.body;
dropTarget.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropTarget.classList.add('dragging');
});
dropTarget.addEventListener('dragleave', (e) => {
  if (e.target === dropTarget || e.relatedTarget == null) dropTarget.classList.remove('dragging');
});
dropTarget.addEventListener('drop', (e) => {
  e.preventDefault();
  dropTarget.classList.remove('dragging');
  const file = e.dataTransfer?.files?.[0];
  if (file && /\.(dwg|dxf)$/i.test(file.name)) openFile(file);
  else if (file) showError('Only .dwg and .dxf files are supported.');
});
