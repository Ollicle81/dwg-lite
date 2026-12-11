const ACI_COLORS = {
  1: '#FF0000', 2: '#FFFF00', 3: '#00FF00', 4: '#00FFFF', 5: '#0000FF',
  6: '#FF00FF', 7: '#000000', 8: '#808080', 9: '#C0C0C0',
  250: '#333333', 251: '#5B5B5B', 252: '#848484', 253: '#ADADAD', 254: '#D6D6D6', 255: '#FFFFFF',
};

export function aciToHex(index) {
  if (index != null && ACI_COLORS[index]) return ACI_COLORS[index];
  if (index == null || index < 10 || index > 249) return '#4169A0';
  const hue = ((index - 10) * 47) % 360;
  const sat = 45 + ((index * 37) % 40);
  const light = 38 + ((index * 17) % 22);
  return `hsl(${hue} ${sat}% ${light}%)`;
}

export function buildLayerIndex(db) {
  const map = new Map();
  const add = (entities) => {
    if (!Array.isArray(entities)) return;
    for (const e of entities) {
      if (e && e.handle != null) map.set(String(e.handle), e.layer ?? '0');
    }
  };
  add(db.entities);
  for (const block of db.tables.BLOCK_RECORD?.entries ?? []) add(block.entities);
  return map;
}

export function collectLayers(db, layerByHandle) {
  const counts = new Map();
  const bump = (entities) => {
    if (!Array.isArray(entities)) return;
    for (const e of entities) {
      if (!e) continue;
      const name = e.layer ?? '0';
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  };
  bump(db.entities);
  for (const block of db.tables.BLOCK_RECORD?.entries ?? []) bump(block.entities);

  const layers = new Map();
  for (const entry of db.tables.LAYER?.entries ?? []) {
    layers.set(entry.name, {
      name: entry.name,
      colorIndex: entry.colorIndex,
      off: Boolean(entry.off),
      frozen: Boolean(entry.frozen),
      locked: Boolean(entry.locked),
      count: counts.get(entry.name) ?? 0,
    });
  }
  for (const [name, count] of counts) {
    if (!layers.has(name)) {
      layers.set(name, { name, colorIndex: undefined, off: false, frozen: false, locked: false, count });
    }
  }
  return [...layers.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function escapeAttr(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function annotateLayers(svg, layerByHandle) {
  return svg.replace(/<g id="([^"]*)"/g, (match, id) => {
    const layer = layerByHandle.get(id);
    return layer == null ? match : `<g data-layer="${escapeAttr(layer)}" id="${id}"`;
  });
}

export function parseSvg(svg) {
  const markup = svg.replace(/<\?xml[^>]*\?>\s*/, '');
  const match = markup.match(/viewBox="([-\d.eE+]+)\s+([-\d.eE+]+)\s+([\d.eE+]+)\s+([\d.eE+]+)"/);
  if (!match) return { markup, viewBox: null };
  const viewBox = { x: Number(match[1]), y: Number(match[2]), w: Number(match[3]), h: Number(match[4]) };
  return { markup, viewBox: viewBox.w > 0 && viewBox.h > 0 ? viewBox : null };
}

export function detectCanvasTheme(svgMarkup) {
  const luminances = [];
  const re = /(?:stroke|fill)="rgb\((\d+),\s*(\d+),\s*(\d+)\)"/g;
  let match;
  while ((match = re.exec(svgMarkup)) !== null) {
    const [r, g, b] = [Number(match[1]), Number(match[2]), Number(match[3])];
    luminances.push((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255);
  }
  if (luminances.length === 0) return null;
  const avg = luminances.reduce((a, b) => a + b, 0) / luminances.length;
  return avg > 0.55 ? 'dark' : 'light';
}

export function formatBytes(size) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
