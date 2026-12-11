// Works around gaps in the vendored LibreDWG SVG converter, without editing vendor/.

const escapeText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function prepare(e) {
  // The converter only draws LWPOLYLINE, so present 2D/3D polylines as one.
  if (e.type === 'POLYLINE2D' || e.type === 'POLYLINE3D') {
    // Vertex flag 16 marks spline frame control points, which are not on the line.
    const vertices = (e.vertices ?? []).filter((v) => !(v.flag & 16));
    if (vertices.length < 2) return e;
    return { ...e, type: 'LWPOLYLINE', vertices, flag: e.flag & 1 ? 512 : 0 };
  }
  if (e.type === 'TEXT') {
    // The converter adds x twice to the extents of left-aligned text (halign 0),
    // so pass a value it treats as left-aligned without that sum.
    const aligned = (e.halign === 1 || e.halign === 2) && e.endPoint;
    return {
      ...e,
      text: escapeText(e.text),
      startPoint: aligned ? e.endPoint : e.startPoint,
      halign: e.halign === 0 ? -1 : e.halign,
    };
  }
  if (e.type === 'MTEXT') return { ...e, text: escapeText(e.text) };
  return e;
}

export function toSvg(libredwg, db) {
  const rotations = new Map();
  const entries = db.tables.BLOCK_RECORD.entries.map((block) => {
    for (const e of block.entities) {
      if (e.type === 'TEXT' && e.rotation) rotations.set(String(e.handle), (e.rotation * 180) / Math.PI);
    }
    return { ...block, entities: block.entities.map(prepare) };
  });
  const svg = libredwg.dwg_to_svg({
    ...db,
    tables: { ...db.tables, BLOCK_RECORD: { ...db.tables.BLOCK_RECORD, entries } },
  });
  return svg
    .replace(
      /(<g id="([^"]*)"[^>]*><text x="([^"]*)" y="([^"]*)"[^>]*? transform=")/g,
      (match, head, id, x, y) => (rotations.has(id) ? `${head}rotate(${rotations.get(id)} ${x} ${y}) ` : match),
    )
    // Lettering is filled only; an outline as thick as a line would clog it.
    .replace(/<text /g, '<text stroke="none" ');
}
