# DWG Lite

A lightweight, open source viewer for DWG (and DXF) files that runs entirely in
your browser. No install, no account, no upload — your drawings never leave
your machine.

## Features

- Opens DWG (R14 through 2018) and DXF files, entirely client-side
- Pan (drag), zoom (wheel / buttons), fit to view (double-click or `F`)
- Measure tool: click to chain measurement points with live distance and
  angle labels, totals per chain, anchored in drawing coordinates so they
  survive pan/zoom (toggle with `M`, right-click/double-click ends a chain,
  `Esc` cancels)
- Layer panel: per-layer visibility, color swatch, object count, off/frozen/locked state
- Dark and light themes
- Export the current view (with hidden layers removed) as SVG
- Drag & drop anywhere on the page, coordinate + zoom readout in the status bar

## Run it

Any static file server works; zero build step:

```bash
npm start          # serves http://127.0.0.1:8080
```

or `python3 -m http.server`, or open the folder with any web server. The first
file you open downloads nothing extra — the parser is bundled.

## How it works

The app is plain HTML/CSS/JS with no build step:

- [`vendor/`](vendor/) contains [`@mlightcad/libredwg-web`](https://github.com/mlightcad/libredwg-web)
  (GPL-3.0), a WebAssembly build of [LibreDWG](https://www.gnu.org/software/libredwg/)
  that parses DWG/DXF in the browser and converts the drawing database to SVG.
- [`src/dwg.js`](src/dwg.js) annotates each SVG element with its layer (the
  parser emits per-entity `id` attributes which are joined back to layer names)
  and extracts the layer table for the panel.
- [`src/svg.js`](src/svg.js) works around gaps in the parser's SVG output.
- [`src/scene.js`](src/scene.js) flattens that SVG into line and text lists, and
  [`src/canvas.js`](src/canvas.js) draws the visible part onto a canvas.
- [`src/panzoom.js`](src/panzoom.js) is a small pan/zoom controller.
- [`src/main.js`](src/main.js) wires file opening, the layer panel, theming,
  and SVG export.

To update the vendored parser:

```bash
npm run sync-vendor
```

## Tests

```bash
npm install
npm test
```

`test/dwg.test.mjs` covers the SVG annotation / layer-index helpers;
`test/parse.test.mjs` runs the real WASM parser against every file in
`samples/` and asserts a valid drawing database and SVG are produced.

## Limitations

- Rendering is 2D wireframe; 3D solids, hatches, and rich text may be
  simplified or missing. The WASM build disables JSON import/export for size.
- DXF support in the bundled WASM covers common cases (default build ships
  with `dxf_read_file` enabled).
- Very large drawings are parsed on the main thread and may block the UI for
  a few seconds.

## License

GPL-3.0-or-later, matching the bundled LibreDWG parser. See [LICENSE](LICENSE).
