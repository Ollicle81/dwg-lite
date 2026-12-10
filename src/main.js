import { LibreDwg, Dwg_File_Type } from '../vendor/dist/libredwg-web.js';
import { aciToHex, annotateLayers, buildLayerIndex, collectLayers, formatBytes, parseSvg } from './dwg.js';
import { PanZoom } from './panzoom.js';

const $ = (id) => document.getElementById(id);

const els = {
  fileInput: $('file-input'),
  btnOpen: $('btn-open'),
  btnFit: $('btn-fit'),
  btnZoomIn: $('btn-zoom-in'),
  btnZoomOut: $('btn-zoom-out'),
  btnTheme: $('btn-theme'),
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
};

const pz = new PanZoom(els.viewport, els.holder);
pz.onZoom = (scale) => {
  els.statusZoom.textContent = `${Math.round(scale * 100)}%`;
};
pz.onFit = () => fitView();

let libredwgPromise = null;
function ensureLibreDwg() {
  if (!libredwgPromise) {
    libredwgPromise = LibreDwg.create();
  }
  return libredwgPromise;
}

function setBusy(busy, label = 'Parsing drawing…') {
  els.loading.hidden = !busy;
  if (busy) {
    els.loading.querySelector('span').textContent = label;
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
  els.error.hidden = true;
  setBusy(true, 'Loading parser…');
  await new Promise((r) => setTimeout(r, 30));
  try {
    const libredwg = await ensureLibreDwg();
    setBusy(true, 'Parsing drawing…');
    await new Promise((r) => setTimeout(r, 30));
    const buffer = await file.arrayBuffer();
    const isDxf = /\.dxf$/i.test(file.name);
    const dwg = libredwg.dwg_read_data(buffer, isDxf ? Dwg_File_Type.DXF : Dwg_File_Type.DWG);
    if (!dwg) throw new Error('Could not read this file. It may be corrupted or an unsupported format.');
    const db = libredwg.convert(dwg);
    libredwg.dwg_free(dwg);
    const raw = libredwg.dwg_to_svg(db);
    render(file, db, raw);
  } catch (err) {
    console.error(err);
    showError(`Failed to open “${file.name}”: ${err.message}`);
    setBusy(false);
  }
}

function render(file, db, raw) {
  const layerByHandle = buildLayerIndex(db);
  state.layers = collectLayers(db, layerByHandle);
  state.visible = new Map(state.layers.map((l) => [l.name, !l.off && !l.frozen]));
  const { markup, viewBox } = parseSvg(annotateLayers(raw, layerByHandle));
  if (!viewBox) {
    setBusy(false);
    showError(`“${file.name}” contains no visible model-space geometry.`);
    return;
  }
  state.fileName = file.name;
  state.fileSize = file.size;
  state.svgMarkup = markup;
  state.viewBox = viewBox;
  state.objectCount = db.entities.length;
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

  els.empty.hidden = true;
  els.holder.hidden = false;
  setBusy(false);
  fitView();
  buildLayerPanel();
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

function updateCoords(e) {
  if (!state.viewBox) {
    els.statusCoords.textContent = '';
    return;
  }
  const svg = els.holder.querySelector('svg');
  if (!svg) return;
  const r = svg.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return;
  const vb = state.viewBox;
  const x = vb.x + ((e.clientX - r.left) / r.width) * vb.w;
  const y = -(vb.y + ((e.clientY - r.top) / r.height) * vb.h);
  els.statusCoords.textContent = `${x.toFixed(2)}, ${y.toFixed(2)}`;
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
  document.body.classList.toggle('dark');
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
});

document.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (e.key === 'f' || e.key === 'F') fitView();
  if (e.key === '+' || e.key === '=') pz.zoomBy(1.25);
  if (e.key === '-') pz.zoomBy(0.8);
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
