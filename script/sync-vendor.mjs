import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pkg = `${root}node_modules/@mlightcad/libredwg-web`;

await mkdir(`${root}vendor/wasm`, { recursive: true });
await mkdir(`${root}vendor/dist`, { recursive: true });
await copyFile(`${pkg}/dist/libredwg-web.js`, `${root}vendor/dist/libredwg-web.js`);
await copyFile(`${pkg}/wasm/libredwg-web.js`, `${root}vendor/wasm/libredwg-web.js`);
await copyFile(`${pkg}/wasm/libredwg-web.wasm`, `${root}vendor/wasm/libredwg-web.wasm`);
console.log('vendor/ updated from node_modules/@mlightcad/libredwg-web');
