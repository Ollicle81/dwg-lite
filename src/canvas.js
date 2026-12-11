// Draws a scene onto a canvas, skipping whatever is off screen or too small to read.

// Flips lightness but keeps hue, so white ink becomes black and red stays red.
export function flipLightness(color) {
  const hex = /^#([0-9a-f]{6})$/i.exec(color);
  const rgb = hex ? [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) : color.match(/\d+/g)?.slice(0, 3).map(Number);
  if (!rgb || rgb.length < 3) return color;
  const shift = 255 - Math.max(...rgb) - Math.min(...rgb);
  return `rgb(${rgb.map((v) => v + shift).join(',')})`;
}

export function drawScene(canvas, scene, view, isVisible, invert) {
  const { scale, tx, ty } = view;
  const dpr = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const pixelWidth = Math.round(width * dpr);
  const pixelHeight = Math.round(height * dpr);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!scene) return;

  const colors = new Map();
  const ink = (c) => {
    if (!invert) return c;
    if (!colors.has(c)) colors.set(c, flipLightness(c));
    return colors.get(c);
  };

  // Work in screen pixels, which keeps numbers small at any zoom.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineWidth = 1;
  const left = -tx / scale;
  const top = -ty / scale;
  const right = left + width / scale;
  const bottom = top + height / scale;
  for (const batch of scene.batches) {
    const [x0, y0, x1, y1] = batch.box;
    if (x1 < left || x0 > right || y1 < top || y0 > bottom || !batch.layers.every(isVisible)) continue;
    ctx.strokeStyle = ink(batch.color);
    ctx.beginPath();
    for (const line of batch.lines) {
      ctx.moveTo(line[0][0] * scale + tx, line[0][1] * scale + ty);
      for (let i = 1; i < line.length; i++) ctx.lineTo(line[i][0] * scale + tx, line[i][1] * scale + ty);
    }
    ctx.stroke();
  }

  ctx.font = '100px system-ui, sans-serif';
  for (const t of scene.texts) {
    const [a, b, c, d, e, f] = t.matrix;
    const pixels = t.size * Math.hypot(c, d) * scale;
    if (pixels < 3) continue;
    const x = e * scale + tx;
    const y = f * scale + ty;
    const reach = pixels * t.text.length;
    if (x + reach < 0 || x - reach > width || y + reach < 0 || y - reach > height) continue;
    if (!t.layers.every(isVisible)) continue;
    const k = (t.size * scale) / 100;
    ctx.setTransform(a * k * dpr, b * k * dpr, c * k * dpr, d * k * dpr, x * dpr, y * dpr);
    ctx.textAlign = t.anchor === 'middle' ? 'center' : t.anchor === 'end' ? 'right' : 'left';
    ctx.fillStyle = ink(t.color);
    ctx.fillText(t.text, 0, 0);
  }
}
