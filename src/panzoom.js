const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export class PanZoom {
  constructor(container, target) {
    this.container = container;
    this.target = target;
    this.scale = 1;
    this.tx = 0;
    this.ty = 0;
    this.minScale = 0.0005;
    this.maxScale = 5000;
    this.onZoom = null;
    this.onFit = null;
    this.onSettle = null;
    this._settleTimer = null;
    this._dragging = false;
    this._lastX = 0;
    this._lastY = 0;
    this._bind();
  }

  _bind() {
    this.container.addEventListener('wheel', (e) => this._onWheel(e), { passive: false });
    this.container.addEventListener('pointerdown', (e) => this._onPointerDown(e));
    this.container.addEventListener('pointermove', (e) => this._onPointerMove(e));
    this.container.addEventListener('pointerup', () => this._endDrag());
    this.container.addEventListener('pointercancel', () => this._endDrag());
    this.container.addEventListener('dblclick', () => {
      if (this.onFit) this.onFit();
    });
  }

  _onWheel(e) {
    e.preventDefault();
    let delta = e.deltaY;
    if (e.deltaMode === 1) delta *= 33;
    const factor = clamp(Math.exp(-delta * 0.0015), 0.5, 2);
    const rect = this.container.getBoundingClientRect();
    this.zoomAt(e.clientX - rect.left, e.clientY - rect.top, factor);
  }

  _onPointerDown(e) {
    if (e.button !== 0) return;
    this._dragging = true;
    this._lastX = e.clientX;
    this._lastY = e.clientY;
    this.container.setPointerCapture(e.pointerId);
  }

  _onPointerMove(e) {
    if (!this._dragging) return;
    this.panBy(e.clientX - this._lastX, e.clientY - this._lastY);
    this._lastX = e.clientX;
    this._lastY = e.clientY;
  }

  _endDrag() {
    this._dragging = false;
    if (this.target.classList.contains('moving')) this._settleSoon();
  }

  // While moving, the browser slides a cached bitmap; once still, it redraws sharply.
  _settleSoon() {
    clearTimeout(this._settleTimer);
    this._settleTimer = setTimeout(() => {
      if (this._dragging) return;
      this.target.classList.remove('moving');
      if (this.onSettle) this.onSettle(this.scale);
    }, 180);
  }

  apply() {
    this.target.classList.add('moving');
    this._settleSoon();
    this.target.style.transform = `translate(${this.tx}px, ${this.ty}px) scale(${this.scale})`;
    if (this.onZoom) this.onZoom(this.scale);
  }

  zoomAt(cx, cy, factor) {
    const next = clamp(this.scale * factor, this.minScale, this.maxScale);
    const k = next / this.scale;
    this.tx = cx - (cx - this.tx) * k;
    this.ty = cy - (cy - this.ty) * k;
    this.scale = next;
    this.apply();
  }

  zoomBy(factor) {
    const rect = this.container.getBoundingClientRect();
    this.zoomAt(rect.width / 2, rect.height / 2, factor);
  }

  panBy(dx, dy) {
    this.tx += dx;
    this.ty += dy;
    this.apply();
  }

  fit(viewBox) {
    if (!viewBox || !(viewBox.w > 0) || !(viewBox.h > 0)) return false;
    const rect = this.container.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return false;
    const s = Math.min(rect.width / viewBox.w, rect.height / viewBox.h) * 0.92;
    this.scale = s;
    this.tx = (rect.width - viewBox.w * s) / 2;
    this.ty = (rect.height - viewBox.h * s) / 2;
    this.apply();
    return true;
  }

  reset() {
    this.scale = 1;
    this.tx = 0;
    this.ty = 0;
    this.apply();
  }
}
