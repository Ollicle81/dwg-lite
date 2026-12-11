import test from 'node:test';
import assert from 'node:assert/strict';
import { arcPoints, multiply, parseTransform, pathPolylines } from '../src/scene.js';
import { flipLightness } from '../src/canvas.js';

const near = (actual, expected) => actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-6, `${actual} != ${expected}`));

test('transforms compose left to right', () => {
  near(multiply(parseTransform('translate(10,20) scale(2)'), [1, 0, 0, 1, 1, 1]), [2, 0, 0, 2, 12, 22]);
  near(parseTransform('rotate(90 1 1)'), [0, 1, -1, 0, 2, 0]);
});

test('paths become polylines, including arcs and closing', () => {
  assert.deepEqual(pathPolylines('M0,0L1,0L1,1Z'), [[[0, 0], [1, 0], [1, 1], [0, 0]]]);
  const points = arcPoints([1, 0], 1, 1, 0, 0, 1, [0, 1]);
  near(points[0], [1, 0]);
  near(points.at(-1), [0, 1]);
  for (const [x, y] of points) assert.ok(Math.abs(Math.hypot(x, y) - 1) < 1e-6);
});

test('flipping lightness swaps black and white but keeps hue', () => {
  assert.equal(flipLightness('rgb(255,255,255)'), 'rgb(0,0,0)');
  assert.equal(flipLightness('#000000'), 'rgb(255,255,255)');
  assert.equal(flipLightness('rgb(255,0,0)'), 'rgb(255,0,0)');
});
