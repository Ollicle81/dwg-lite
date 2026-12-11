import { LibreDwg, Dwg_File_Type } from '../vendor/dist/libredwg-web.js';
import { buildLayerIndex, collectLayers } from './dwg.js';
import { toSvg } from './svg.js';

const CREATE_TIMEOUT_MS = 60000;

let libredwgPromise = null;

function ensureLibreDwg() {
  if (!libredwgPromise) {
    libredwgPromise = Promise.race([
      LibreDwg.create(),
      new Promise((_, reject) => {
        setTimeout(() => {
          const err = new Error('The drawing parser failed to start. Your browser may be outdated — try a recent Chrome, Edge, Firefox, or Safari.');
          err.infra = true;
          reject(err);
        }, CREATE_TIMEOUT_MS);
      }),
    ]);
    libredwgPromise.catch(() => {
      libredwgPromise = null;
    });
  }
  return libredwgPromise;
}

async function parseDrawing(payload) {
  const libredwg = await ensureLibreDwg();
  const dwg = libredwg.dwg_read_data(payload.buffer, payload.fileType);
  if (!dwg) {
    throw new Error('Could not read this file. It may be corrupted or an unsupported format.');
  }
  const db = libredwg.convert(dwg);
  libredwg.dwg_free(dwg);
  const svg = toSvg(libredwg, db);
  const layerByHandle = buildLayerIndex(db);
  const layers = collectLayers(db, layerByHandle);
  return {
    svg,
    layers,
    layerIndex: [...layerByHandle.entries()],
    entityCount: db.entities.length,
  };
}

self.onmessage = async (event) => {
  const { id, payload } = event.data;
  try {
    const result = await parseDrawing(payload);
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: err.message, infra: Boolean(err.infra) });
  }
};
