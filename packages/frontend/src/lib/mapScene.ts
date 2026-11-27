import type { MapScene } from '@viral-clipper/shared/rendering/scenes';

/**
 * Map scenes from Natural Earth outlines (world-atlas, public domain). The
 * shapes around the chosen country are projected, framed to the clip's shape
 * and simplified once, then stored with the scene, so the preview and the
 * export draw exactly the same thing without loading map data again.
 */

type Geo = { name: string; polys: number[][][][] }; // polygons → rings → [lon, lat]

let world: Promise<Geo[]> | null = null;
function loadWorld(): Promise<Geo[]> {
  world ??= (async () => {
    const [{ feature }, topo] = await Promise.all([import('topojson-client'), import('world-atlas/countries-110m.json')]);
    const t = ((topo as { default?: unknown }).default ?? topo) as Parameters<typeof feature>[0] & { objects: { countries: unknown } };
    const fc = feature(t, t.objects.countries as never) as unknown as { features: Array<{ properties: { name: string }; geometry: { type: string; coordinates: unknown } | null }> };
    return fc.features.filter((f) => f.geometry).map((f) => ({
      name: f.properties.name,
      polys: (f.geometry!.type === 'Polygon' ? [f.geometry!.coordinates] : f.geometry!.coordinates) as number[][][][],
    }));
  })();
  return world;
}

export async function countryNames(): Promise<string[]> {
  return (await loadWorld()).map((g) => g.name).sort((a, b) => a.localeCompare(b));
}

const merc = (lon: number, lat: number): [number, number] => {
  const l = Math.max(-85, Math.min(85, lat)) * Math.PI / 180;
  return [lon * Math.PI / 180, Math.log(Math.tan(Math.PI / 4 + l / 2))];
};

/** A map scene centred on `country`, framed for an output of width/height `aspect`. */
export async function buildMapScene(country: string, pins: Array<{ name: string; lat: number; lon: number }>, aspect: number): Promise<MapScene | null> {
  const geos = await loadWorld();
  const want = country.trim().toLowerCase();
  const target = geos.find((g) => g.name.toLowerCase() === want) ?? geos.find((g) => g.name.toLowerCase().includes(want));
  if (!target) return null;
  // Frame: the country's box, with room around it, at the output's shape.
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const poly of target.polys) for (const ring of poly) for (const [lon, lat] of ring) {
    const [x, y] = merc(lon, lat);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  let vw = (x1 - x0) * 1.9, vh = (y1 - y0) * 1.9;
  if (vw / vh > aspect) vh = vw / aspect; else vw = vh * aspect;
  const norm = (lon: number, lat: number): [number, number] => {
    const [x, y] = merc(lon, lat);
    return [(x - (cx - vw / 2)) / vw, ((cy + vh / 2) - y) / vh];
  };
  const toRings = (polys: number[][][][], keep: (r: number[][]) => boolean) => {
    const out: number[][][] = [];
    for (const poly of polys) for (const ring of poly) {
      const pts = ring.map(([lon, lat]) => norm(lon, lat));
      if (!keep(pts)) continue;
      const simple: number[][] = [];
      for (const p of pts) {
        const last = simple[simple.length - 1];
        if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.002) simple.push([+p[0].toFixed(4), +p[1].toFixed(4)]);
      }
      if (simple.length >= 3) out.push(simple);
    }
    return out;
  };
  const inView = (pts: number[][]) => pts.some(([x, y]) => x > -0.3 && x < 1.3 && y > -0.3 && y < 1.3);
  const land: number[][][] = [];
  for (const g of geos) land.push(...toRings(g.polys, inView));
  return {
    type: 'map',
    title: target.name,
    land,
    target: toRings(target.polys, () => true),
    pins: pins.map((p) => { const [x, y] = norm(p.lon, p.lat); return { name: p.name, x: +x.toFixed(4), y: +y.toFixed(4) }; }),
  };
}
