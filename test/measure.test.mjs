import { test } from 'node:test';
import assert from 'node:assert/strict';
import { angleDeg, dist, formatAngle, formatLength } from '../src/measure.js';

test('dist computes planar distances', () => {
  assert.equal(dist({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);
  assert.equal(dist({ x: 1, y: 1 }, { x: 1, y: 1 }), 0);
});

test('angleDeg measures counterclockwise from +X', () => {
  assert.equal(angleDeg({ x: 0, y: 0 }, { x: 1, y: 0 }), 0);
  assert.equal(angleDeg({ x: 0, y: 0 }, { x: 1, y: 1 }), 45);
  assert.equal(angleDeg({ x: 0, y: 0 }, { x: 0, y: 1 }), 90);
  assert.equal(angleDeg({ x: 0, y: 0 }, { x: -1, y: 0 }), 180);
});

test('formatLength trims trailing zeros', () => {
  assert.equal(formatLength(12), '12');
  assert.equal(formatLength(12.5), '12.5');
  assert.equal(formatLength(1 / 3), '0.33');
});

test('formatAngle appends degree sign', () => {
  assert.equal(formatAngle(45), '45°');
  assert.equal(formatAngle(33.333333), '33.33°');
});
