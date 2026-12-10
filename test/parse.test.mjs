import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LibreDwg, Dwg_File_Type } from '@mlightcad/libredwg-web';

const root = fileURLToPath(new URL('..', import.meta.url));
const samplesDir = join(root, 'samples');

test('wasm parser converts every bundled sample to svg', async () => {
  const libredwg = await LibreDwg.create(join(root, 'node_modules/@mlightcad/libredwg-web/wasm/'));
  const files = (await readdir(samplesDir)).filter((f) => f.endsWith('.dwg')).sort();
  assert.ok(files.length >= 6, `expected bundled samples, found: ${files.join(', ')}`);

  for (const name of files) {
    const buffer = await readFile(join(samplesDir, name));
    const dwg = libredwg.dwg_read_data(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength), Dwg_File_Type.DWG);
    assert.ok(dwg, `${name}: dwg_read_data returned no handle`);
    const db = libredwg.convert(dwg);
    libredwg.dwg_free(dwg);

    assert.ok(Array.isArray(db.entities), `${name}: no entities array`);
    assert.ok(db.entities.length > 0, `${name}: model space is empty`);
    assert.ok(db.tables.LAYER.entries.length > 0, `${name}: no layers`);

    const svg = libredwg.dwg_to_svg(db);
    assert.match(svg, /<svg[\s\S]*viewBox="[^"]+"/, `${name}: svg has no viewBox`);
  }
});
