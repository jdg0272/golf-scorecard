// What lies on a hole: greens, hazards and heights. Pure geometry, all in metres.

const M = 111195;

const flatten = ([lat0, lon0]) => {
  const k = Math.cos(lat0 * Math.PI / 180) * M;
  return ([lat, lon]) => [(lon - lon0) * k, (lat - lat0) * M];
};

export const lineLength = line => {
  const pts = line.map(flatten(line[0]));
  return pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
};

// Fits a hole into the 160 by 320 map, turned so you always play up the screen.
// `place` takes a position to map units and `locate` takes map units back to a position.
export function holeView(line) {
  const [lat0, lon0] = line[0], k = Math.cos(lat0 * Math.PI / 180) * M;
  const flat = flatten(line[0]), [gx, gy] = flat(line.at(-1));
  const angle = Math.atan2(gx, gy), cos = Math.cos(angle), sin = Math.sin(angle);
  const turn = p => {
    const [x, y] = flat(p);
    return [x * cos - y * sin, -(x * sin + y * cos)];
  };
  const pts = line.map(turn), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min(230 / (bottom - top || 1), 100 / (right - left || 1)), cx = (left + right) / 2;
  return {
    place: p => {
      const [x, y] = turn(p);
      return [80 + (x - cx) * scale, 290 - (bottom - y) * scale];
    },
    locate: ([px, py]) => {
      const x = (px - 80) / scale + cx, up = (290 - py) / scale - bottom;
      return [lat0 + (up * cos - x * sin) / M, lon0 + (x * cos + up * sin) / k];
    }
  };
}

// Metres to a marked point, then on to the green. `from` is null on the tee, where a card
// distance that differs from the drawn hole moves the tee back or forward to match.
export function markDistances(line, mark, from, holeLength) {
  const gap = (a, b) => lineLength([a, b]);
  const shift = !from && holeLength ? holeLength - lineLength(line) : 0;
  return { to: Math.max(0, gap(from || line[0], mark) + shift), left: gap(mark, line.at(-1)) };
}

// How far along the hole a point is, and how far to the right (+) or left (-).
export function project(line, point) {
  const flat = flatten(line[0]);
  const pts = line.map(flat), [px, py] = flat(point);
  let best = null, before = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], dx = pts[i][0] - ax, dy = pts[i][1] - ay;
    const len = Math.hypot(dx, dy) || 1;
    let t = ((px - ax) * dx + (py - ay) * dy) / len;
    if (i > 1) t = Math.max(0, t);
    if (i < pts.length - 1) t = Math.min(len, t);
    const gap = Math.hypot(px - ax - dx * t / len, py - ay - dy * t / len);
    const right = (px - ax) * dy - (py - ay) * dx >= 0;
    if (!best || gap < best.gap) best = { gap, along: before + t, side: right ? gap : -gap };
    before += len;
  }
  return best;
}

function centre(shape) {
  const flat = flatten(shape[0]);
  const pts = shape.map(flat);
  let area = 0, x = 0, y = 0;
  pts.forEach(([ax, ay], i) => {
    const [bx, by] = pts[(i + 1) % pts.length], cross = ax * by - bx * ay;
    area += cross; x += (ax + bx) * cross; y += (ay + by) * cross;
  });
  if (Math.abs(area) < 1) return shape[0];
  const k = Math.cos(shape[0][0] * Math.PI / 180) * M;
  return [shape[0][0] + y / (3 * area) / M, shape[0][1] + x / (3 * area) / k];
}

// Front, middle and back of the green on the line from where you stand.
export function greenDepth(shape, from) {
  const flat = flatten(from);
  const mid = flat(centre(shape)), d = Math.hypot(...mid);
  if (d < 1) return { front: 0, middle: 0, back: 0 };
  const ux = mid[0] / d, uy = mid[1] / d;
  const pts = shape.map(flat).map(([x, y]) => [x * ux + y * uy, x * uy - y * ux]);
  const hits = [];
  pts.forEach(([a, s], i) => {
    const [b, t] = pts[(i + 1) % pts.length];
    if ((s > 0) !== (t > 0)) hits.push(a + (b - a) * s / (s - t));
  });
  if (hits.length < 2) return { front: d, middle: d, back: d };
  return { front: Math.max(0, Math.min(...hits)), middle: d, back: Math.max(...hits) };
}

// ---------- Map features ----------

const KIND = { bunker: 'bunker', water_hazard: 'water', lateral_water_hazard: 'water' };

// Five decimals is about a metre; big ponds are thinned to 40 points.
const tidy = geometry => {
  const every = Math.ceil(geometry.length / 40);
  return geometry.filter((p, i) => p && i % every === 0).map(p => [+p.lat.toFixed(5), +p.lon.toFixed(5)]);
};

export function featuresQuery(course) {
  const pts = course.holes.flatMap(h => h.line || []);
  const lats = pts.map(p => p[0]), lons = pts.map(p => p[1]);
  const box = [Math.min(...lats) - 0.001, Math.min(...lons) - 0.001, Math.max(...lats) + 0.001, Math.max(...lons) + 0.001]
    .map(n => n.toFixed(5)).join(',');
  return `[out:json][timeout:25];(way["golf"~"^(green|bunker|water_hazard|lateral_water_hazard)$"](${box});` +
    `way["natural"="water"](${box}););out tags geom;`;
}

export function addFeatures(course, data) {
  const greens = [], hazards = [];
  for (const e of data.elements) {
    if (e.type !== 'way' || (e.geometry || []).length < 4) continue;
    const kind = KIND[e.tags?.golf] || (e.tags?.natural === 'water' ? 'water' : null);
    if (e.tags?.golf === 'green') greens.push(tidy(e.geometry));
    else if (kind) hazards.push({ kind, shape: tidy(e.geometry) });
  }
  for (const h of course.holes) {
    if (!h.line) continue;
    const flat = flatten(h.line.at(-1));
    const away = shape => Math.hypot(...flat(centre(shape)));
    const near = greens.map(shape => ({ shape, d: away(shape) })).sort((a, b) => a.d - b.d)[0];
    h.green = near && near.d < 35 ? near.shape : null;
    h.hazards = hazards.filter(z => z.shape.some(p => project(h.line, p).gap < 40));
  }
}

// Hazards still ahead, as distances from where you are.
export function hazardsAhead(hole, from = 0) {
  if (!hole.line) return [];
  const end = lineLength(hole.line);
  return (hole.hazards || []).map(z => {
    const at = z.shape.map(p => project(hole.line, p)).filter(p => p.gap < 60);
    if (!at.length) return null;
    const sides = at.map(p => p.side), low = Math.min(...sides), high = Math.max(...sides);
    const gap = low <= 0 && high >= 0 ? 0 : Math.min(Math.abs(low), Math.abs(high));
    return {
      kind: z.kind, gap, near: Math.min(...at.map(p => p.along)) - from, far: Math.max(...at.map(p => p.along)) - from,
      where: gap === 0 ? 'in line' : low > 0 ? 'right' : 'left'
    };
  }).filter(z => z && z.gap < 30 && z.near > 5 && z.near + from < end + 5).sort((a, b) => a.near - b.near);
}

// ---------- Heights ----------

const STEPS = 4; // five readings per hole, tee to green

export function heightPoints(course) {
  return course.holes.flatMap(h => {
    if (!h.line) return [];
    const total = lineLength(h.line);
    return Array.from({ length: STEPS + 1 }, (_, i) => pointAt(h.line, total * i / STEPS));
  });
}

function pointAt(line, along) {
  for (let i = 1; i < line.length; i++) {
    const len = lineLength([line[i - 1], line[i]]);
    if (along <= len || i === line.length - 1) {
      const t = Math.min(1, along / (len || 1));
      return [0, 1].map(k => line[i - 1][k] + (line[i][k] - line[i - 1][k]) * t);
    }
    along -= len;
  }
}

export function addHeights(course, readings) {
  let i = 0;
  for (const h of course.holes) if (h.line) h.heights = readings.slice(i, i += STEPS + 1).map(Math.round);
}

// Climb (+) or drop (-) between here and a point further on.
export function riseFrom(hole, from = 0) {
  const e = hole.heights;
  if (!e || e.length !== STEPS + 1 || !e.every(Number.isFinite)) return () => 0;
  const total = lineLength(hole.line);
  const at = d => {
    const x = Math.min(STEPS, Math.max(0, d / total * STEPS)), i = Math.min(STEPS - 1, Math.floor(x));
    return e[i] + (e[i + 1] - e[i]) * (x - i);
  };
  return d => at(from + d) - at(from);
}
