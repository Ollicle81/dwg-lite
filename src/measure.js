export function dist(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function angleDeg(a, b) {
  return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
}

function trim(n) {
  return String(Math.round(n * 100) / 100);
}

export function formatLength(value) {
  return trim(value);
}

export function formatAngle(deg) {
  return `${trim(deg)}°`;
}
