// Flattens the converter's SVG into lists a canvas can draw quickly.
// Coordinates are worked out in double precision and stored relative to the
// viewBox corner, so large grid coordinates do not lose accuracy.

export const IDENTITY = [1, 0, 0, 1, 0, 0];

export function multiply(m, n) {
  return [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function parseTransform(value) {
  let m = IDENTITY;
  for (const [, name, args] of (value ?? '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const a = args.split(/[\s,]+/).filter(Boolean).map(Number);
    if (name === 'matrix') m = multiply(m, a);
    else if (name === 'translate') m = multiply(m, [1, 0, 0, 1, a[0], a[1] ?? 0]);
    else if (name === 'scale') m = multiply(m, [a[0], 0, 0, a[1] ?? a[0], 0, 0]);
    else if (name === 'rotate') {
      const r = (a[0] * Math.PI) / 180;
      const [cx = 0, cy = 0] = a.slice(1);
      m = multiply(m, [1, 0, 0, 1, cx, cy]);
      m = multiply(m, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]);
      m = multiply(m, [1, 0, 0, 1, -cx, -cy]);
    }
  }
  return m;
}

function ellipsePoints(cx, cy, rx, ry, phi, start, sweep) {
  const steps = Math.max(8, Math.ceil((Math.abs(sweep) / (Math.PI * 2)) * 180));
  const points = [];
  for (let i = 0; i <= steps; i++) {
    const t = start + (sweep * i) / steps;
    const x = rx * Math.cos(t);
    const y = ry * Math.sin(t);
    points.push([cx + x * Math.cos(phi) - y * Math.sin(phi), cy + x * Math.sin(phi) + y * Math.cos(phi)]);
  }
  return points;
}

// SVG arc command (end points) to a list of points, per the SVG specification.
export function arcPoints([x1, y1], rx, ry, degrees, large, sweepFlag, [x2, y2]) {
  const phi = (degrees * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const px = cos * dx + sin * dy;
  const py = -sin * dx + cos * dy;
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (!rx || !ry || (!px && !py)) return [[x1, y1], [x2, y2]];
  const grow = Math.sqrt(Math.max(1, (px * px) / (rx * rx) + (py * py) / (ry * ry)));
  rx *= grow;
  ry *= grow;
  const den = rx * rx * py * py + ry * ry * px * px;
  const k = (large === sweepFlag ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - den) / den));
  const qx = (k * rx * py) / ry;
  const qy = (-k * ry * px) / rx;
  const cx = cos * qx - sin * qy + (x1 + x2) / 2;
  const cy = sin * qx + cos * qy + (y1 + y2) / 2;
  const start = Math.atan2((py - qy) / ry, (px - qx) / rx);
  let sweep = Math.atan2((-py - qy) / ry, (-px - qx) / rx) - start;
  if (sweepFlag && sweep < 0) sweep += Math.PI * 2;
  if (!sweepFlag && sweep > 0) sweep -= Math.PI * 2;
  return ellipsePoints(cx, cy, rx, ry, phi, start, sweep);
}

// Handles the commands the converter writes: M, L, A and Z.
export function pathPolylines(d) {
  const lines = [];
  let line = null;
  for (const [, command, args] of d.matchAll(/([MLAZ])([^MLAZ]*)/g)) {
    const a = args.split(/[\s,]+/).filter(Boolean).map(Number);
    if (command === 'M') {
      line = [[a[0], a[1]]];
      lines.push(line);
    } else if (!line) {
      continue;
    } else if (command === 'L') {
      line.push([a[0], a[1]]);
    } else if (command === 'A') {
      for (const p of arcPoints(line[line.length - 1], a[0], a[1], a[2], a[3], a[4], [a[5], a[6]]).slice(1)) line.push(p);
    } else {
      line.push(line[0]);
    }
  }
  return lines;
}

const num = (el, name) => Number(el.getAttribute(name) ?? 0);

function polylinesOf(el) {
  switch (el.localName) {
    case 'line':
      return [[[num(el, 'x1'), num(el, 'y1')], [num(el, 'x2'), num(el, 'y2')]]];
    case 'path':
      return pathPolylines(el.getAttribute('d') ?? '');
    case 'circle':
      return [ellipsePoints(num(el, 'cx'), num(el, 'cy'), num(el, 'r'), num(el, 'r'), 0, 0, Math.PI * 2)];
    case 'ellipse':
      return [ellipsePoints(num(el, 'cx'), num(el, 'cy'), num(el, 'rx'), num(el, 'ry'), 0, 0, Math.PI * 2)];
    default:
      return [];
  }
}

export function buildScene(svg, viewBox) {
  const blocks = new Map();
  for (const g of svg.querySelectorAll('defs > g[id]')) blocks.set(g.getAttribute('id'), g);
  // Lines are grouped by layer, colour and grid cell so off-screen groups can be skipped.
  const cell = Math.max(viewBox.w, viewBox.h) / 12;
  const batches = new Map();
  const texts = [];

  const addLine = (points, matrix, style) => {
    const out = points.map(([x, y]) => [
      matrix[0] * x + matrix[2] * y + matrix[4] - viewBox.x,
      matrix[1] * x + matrix[3] * y + matrix[5] - viewBox.y,
    ]);
    if (out.length < 2 || out.some(([x, y]) => !Number.isFinite(x + y))) return;
    const key = `${style.layers.join('\u0000')}\u0001${style.stroke}\u0001${Math.floor(out[0][0] / cell)},${Math.floor(out[0][1] / cell)}`;
    let batch = batches.get(key);
    if (!batch) {
      batch = { layers: style.layers, color: style.stroke, lines: [], box: [Infinity, Infinity, -Infinity, -Infinity] };
      batches.set(key, batch);
    }
    batch.lines.push(out);
    const box = batch.box;
    for (const [x, y] of out) {
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x);
      box[3] = Math.max(box[3], y);
    }
  };

  const walk = (el, matrix, style, depth) => {
    if (el.localName === 'defs' || el.localName === 'style' || depth > 40) return;
    const layer = el.getAttribute('data-layer');
    style = {
      stroke: el.getAttribute('stroke') ?? style.stroke,
      fill: el.getAttribute('fill') ?? style.fill,
      layers: layer == null || style.layers.includes(layer) ? style.layers : [...style.layers, layer],
    };
    const transform = el.getAttribute('transform');
    if (transform) matrix = multiply(matrix, parseTransform(transform));

    if (el.localName === 'use') {
      const block = blocks.get((el.getAttribute('href') ?? '').slice(1));
      if (block) walk(block, matrix, style, depth + 1);
    } else if (el.localName === 'text') {
      const x = num(el, 'x');
      const y = num(el, 'y');
      const [a, b, c, d, e, f] = multiply(matrix, [1, 0, 0, 1, x, y]);
      const size = num(el, 'font-size');
      const text = el.textContent;
      if (size > 0 && text) {
        texts.push({
          layers: style.layers,
          color: style.fill && style.fill !== 'none' ? style.fill : style.stroke,
          matrix: [a, b, c, d, e - viewBox.x, f - viewBox.y],
          size,
          text,
          anchor: el.getAttribute('text-anchor') ?? 'start',
        });
      }
    } else {
      for (const line of polylinesOf(el)) addLine(line, matrix, style);
      for (const child of el.children) walk(child, matrix, style, depth + 1);
    }
  };

  walk(svg, IDENTITY, { stroke: '#000000', fill: 'none', layers: [] }, 0);
  return { batches: [...batches.values()], texts };
}
