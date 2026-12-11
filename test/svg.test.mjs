import test from 'node:test';
import assert from 'node:assert/strict';
import { toSvg } from '../src/svg.js';

test('toSvg works around converter gaps without changing the database', () => {
  const polyline = { type: 'POLYLINE3D', flag: 1, vertices: [{ x: 0, y: 0 }, { x: 1, y: 1 }] };
  const text = { type: 'TEXT', handle: 'A', halign: 0, text: '<A1>', rotation: Math.PI / 2, startPoint: { x: 5, y: 5 } };
  const db = { tables: { BLOCK_RECORD: { entries: [{ name: '*Model_Space', entities: [polyline, text] }] } } };
  let seen;
  const fake = {
    dwg_to_svg(data) {
      seen = data.tables.BLOCK_RECORD.entries[0].entities;
      return '<g id="A" stroke="red"><text x="5" y="5" transform="scale(1,-1)">t</text></g>';
    },
  };
  const svg = toSvg(fake, db);
  assert.equal(seen[0].type, 'LWPOLYLINE');
  assert.equal(seen[0].flag, 512);
  assert.equal(seen[1].text, '&lt;A1&gt;');
  assert.notEqual(seen[1].halign, 0);
  assert.match(svg, /transform="rotate\(90 5 5\) scale/);
  assert.match(svg, /<text stroke="none" /);
  assert.equal(polyline.type, 'POLYLINE3D');
});
