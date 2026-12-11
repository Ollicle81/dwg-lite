import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aciToHex, annotateLayers, buildLayerIndex, collectLayers, detectCanvasTheme, formatBytes, parseSvg } from '../src/dwg.js';

const db = {
  entities: [
    { type: 'LINE', handle: 'a1', layer: 'Walls' },
    { type: 'CIRCLE', handle: 'a2', layer: 'Furniture' },
  ],
  tables: {
    BLOCK_RECORD: {
      entries: [
        { name: '*Model_Space', entities: [] },
        { name: 'chair', entities: [{ type: 'LINE', handle: 'b1', layer: 'Furniture' }] },
      ],
    },
    LAYER: {
      entries: [
        { name: '0', colorIndex: 7, off: false, frozen: false, locked: false },
        { name: 'Walls', colorIndex: 1, off: false, frozen: true, locked: false },
        { name: 'Furniture', colorIndex: 5, off: true, frozen: false, locked: true },
      ],
    },
  },
};

test('buildLayerIndex maps handles from model space and blocks', () => {
  const index = buildLayerIndex(db);
  assert.equal(index.get('a1'), 'Walls');
  assert.equal(index.get('a2'), 'Furniture');
  assert.equal(index.get('b1'), 'Furniture');
  assert.equal(index.size, 3);
});

test('collectLayers merges layer table with entity counts', () => {
  const layers = collectLayers(db, buildLayerIndex(db));
  assert.deepEqual(layers.map((l) => l.name), ['0', 'Furniture', 'Walls']);
  const walls = layers.find((l) => l.name === 'Walls');
  assert.equal(walls.count, 1);
  assert.equal(walls.frozen, true);
  const furniture = layers.find((l) => l.name === 'Furniture');
  assert.equal(furniture.count, 2);
  assert.equal(furniture.locked, true);
});

test('collectLayers adds layers referenced only by entities', () => {
  const db2 = {
    entities: [{ type: 'LINE', handle: 'x', layer: 'Ghost' }],
    tables: { BLOCK_RECORD: { entries: [] }, LAYER: { entries: [] } },
  };
  const layers = collectLayers(db2, buildLayerIndex(db2));
  assert.equal(layers.length, 1);
  assert.equal(layers[0].name, 'Ghost');
  assert.equal(layers[0].count, 1);
});

test('annotateLayers tags entity groups and skips unknown ids', () => {
  const svg = '<g id="*Model_Space"><g id="a1" stroke="#000"><line /></g></g>';
  const out = annotateLayers(svg, buildLayerIndex(db));
  assert.equal(out, '<g id="*Model_Space"><g data-layer="Walls" id="a1" stroke="#000"><line /></g></g>');
});

test('annotateLayers escapes special characters in layer names', () => {
  const index = new Map([['a1', 'A<&>"B']]);
  const out = annotateLayers('<g id="a1"', index);
  assert.equal(out, '<g data-layer="A&lt;&amp;&gt;&quot;B" id="a1"');
});

test('parseSvg strips xml declaration and reads viewBox', () => {
  const { markup, viewBox } = parseSvg('<?xml version="1.0"?>\n<svg viewBox="10 -20 30 40"><g /></svg>');
  assert.equal(markup.startsWith('<?xml'), false);
  assert.deepEqual(viewBox, { x: 10, y: -20, w: 30, h: 40 });
});

test('parseSvg rejects degenerate viewBox', () => {
  const { viewBox } = parseSvg('<svg viewBox="0 0 0 0"><g /></svg>');
  assert.equal(viewBox, null);
});

test('aciToHex maps standard and off-palette indices', () => {
  assert.equal(aciToHex(1), '#FF0000');
  assert.equal(aciToHex(255), '#FFFFFF');
  assert.match(aciToHex(42), /^hsl\(/);
});

test('detectCanvasTheme picks dark for white-dominant drawings', () => {
  const svg = '<g stroke="#000000"><g stroke="rgb(255,255,255)"><line /></g></g>';
  assert.equal(detectCanvasTheme(svg), 'dark');
});

test('detectCanvasTheme picks light for dark-dominant drawings', () => {
  const svg = '<g stroke="rgb(30,30,30)"><line /></g><g fill="rgb(0,0,0)"><text /></g>';
  assert.equal(detectCanvasTheme(svg), 'light');
});

test('detectCanvasTheme returns null without rgb colors', () => {
  assert.equal(detectCanvasTheme('<g stroke="#000000"><line /></g>'), null);
});

test('formatBytes uses human units', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(5 * 1024 * 1024), '5.0 MB');
});
