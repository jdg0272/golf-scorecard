// Draws a whole scorecard as one SVG, used both on screen and for the picture you share.
// No DOM or network here: the page passes in how to measure text.
import { totals, counts, tally, signed, scoreName, hasStrokeIndex } from './core.js';

const INK = '#10231C', QUIET = '#52655D', RULE = '#C9D6CF', WASH = '#E9F1EC', GREEN = '#0F4C3A';
export const FONT = `'Avenir Next', Avenir, 'Segoe UI', Roboto, system-ui, sans-serif`;
const EDGE = 14, MIN_WIDTH = 360, MIN_SCALE = .7;
const ROW = { min: 20, soloMin: 25, max: 36 };

// Names can hold anything, and one character XML forbids would stop the picture loading.
const esc = v => String(v ?? '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]|\p{Cs}/gu, '')
  .replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COUNTED = {
  one: 'Hole in one', albatross: 'Alba- tross+', eagle: 'Eagle', birdie: 'Birdie', par: 'Par',
  bogey: 'Bogey', double: 'Double bogey', worse: 'Triple +'
};
const at = n => Math.round(n * 100) / 100;

function shorten(text, fits) {
  if (fits(text)) return text;
  const chars = Array.from(text);
  while (chars.length > 1 && !fits(chars.join('') + '…')) chars.pop();
  return chars.join('') + '…';
}

export function wrap(text, fits) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (fits(line ? `${line} ${word}` : word)) { line = line ? `${line} ${word}` : word; continue; }
    if (line) lines.push(line);
    line = '';
    for (const c of word) {
      if (line && !fits(line + c)) { lines.push(line); line = ''; }
      line += c;
    }
  }
  return line ? [...lines, line] : lines;
}

// o: { dist, unit, date, weather, measure(text, size, weight), links }
function draw(r, o, W, rowH) {
  const out = [], inner = W - EDGE * 2, n = r.holes.length, solo = r.players.length === 1;
  const stableford = hasStrokeIndex(r.holes) && r.players.some(p => p.handicap);
  let y = 0;

  const text = (s, x, base, size, { weight = 400, fill = INK, anchor = 'start', extra = '' } = {}) =>
    `<text x="${at(x)}" y="${at(base)}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${extra}>${esc(s)}</text>`;
  const fitsIn = (width, size, weight = 400) => s => o.measure(s, size, weight) <= width;
  const para = (s, size, { weight = 400, fill = QUIET, width = inner, gap = 1.3 } = {}) => {
    for (const line of wrap(s, fitsIn(width, size, weight))) {
      out.push(text(line, EDGE, y + size, size, { weight, fill }));
      y += size * gap;
    }
  };
  const sumYds = holes => holes.every(h => h.yds) ? o.dist(holes.reduce((a, h) => a + h.yds, 0)) : null;
  const sumPar = holes => holes.reduce((a, h) => a + h.par, 0);

  // Course, date and course totals
  y = 4;
  para(r.courseName, 20, { weight: 700, fill: '#fff', gap: 1.15 });
  y += 3;
  const yds = sumYds(r.holes);
  para(`${o.date}. Par ${sumPar(r.holes)}${yds ? `, ${yds.toLocaleString('en-GB')} ${o.unit === 'm' ? 'metres' : 'yards'}` : ''}`, 13, { fill: '#C5DDD0' });
  y += 6;
  out.unshift(`<rect width="${W}" height="${at(y)}" fill="${GREEN}"/>`);
  y += 7;
  if (o.weather) { para(o.weather, 12); y += 4; }

  if (solo) {
    const p = r.players[0], t = totals(r, p), strokes = String(t.strokes || '–'), par = t.played ? signed(t.toPar) : '';
    const room = inner - o.measure(strokes, 22, 700) - o.measure(par, 14, 600) - 18;
    const facts = [p.handicap ? `Handicap ${p.handicap}` : '', stableford ? `${t.points} points` : '',
      t.played < n ? `${t.played} of ${n} holes` : ''].filter(Boolean).join(', ');
    const nameRoom = Math.max(60, room - (facts ? o.measure(facts, 12, 400) + 8 : 0));
    const name = shorten(p.name, fitsIn(nameRoom, 16, 700));
    out.push(text(name, EDGE, y + 17, 16, { weight: 700 }),
      text(facts, EDGE + o.measure(name, 16, 700) + 8, y + 17, 12, { fill: QUIET }),
      text(strokes, W - EDGE - (par ? o.measure(par, 14, 600) + 7 : 0), y + 18, 22, { weight: 700, anchor: 'end' }),
      text(par, W - EDGE, y + 18, 14, { weight: 600, fill: QUIET, anchor: 'end' }));
    y += 22;
    para(tally(r, p), 12);
    y += 4;
  }

  // A score in its golf marking: circles under par, squares over
  const mark = (score, par, cx, cy, room, rowH) => {
    const size = Math.min(rowH - 3, room - 2, 27), d = score - par, wide = score > 9 ? size + 4 : size;
    const shape = inset => d < 0
      ? `<circle cx="${at(cx)}" cy="${at(cy)}" r="${at(size / 2 - inset)}" fill="none" stroke="${INK}" stroke-width="1.3"/>`
      : `<rect x="${at(cx - wide / 2 + inset)}" y="${at(cy - size / 2 + inset)}" width="${at(wide - inset * 2)}" height="${at(size - inset * 2)}" fill="none" stroke="${INK}" stroke-width="1.3"/>`;
    return (d ? shape(.7) : '') + (Math.abs(d) > 1 ? shape(3.2) : '');
  };
  const cell = (c, x, width, top, head, rowH) => {
    const cx = x + width / 2, cy = top + rowH / 2;
    if (c.score) return `<g role="cell">${mark(c.score, c.par, cx, cy, width, rowH)}${text(c.score, cx, cy + 4.8, 13.5, { weight: 700, anchor: 'middle' })}</g>`;
    const size = c.size || 13, weight = c.bold ? 700 : 400, fill = c.quiet ? QUIET : INK;
    const lines = c.left || c.wrap ? wrap(String(c.v ?? ''), fitsIn(width - 2, size, weight)).slice(0, c.wrap ? 3 : 2) : [String(c.v ?? '')];
    const first = cy + size * .35 - (lines.length - 1) * size * .5;
    return `<g role="${head ? 'columnheader' : 'cell'}">${lines.map((l, i) =>
      text(l, c.left ? x + 2 : cx, first + i * size, size, { weight, fill, anchor: c.left ? 'start' : 'middle', extra: c.line ? ' text-decoration="underline"' : '' })).join('')}</g>`;
  };
  const grid = (rows, widths, x0, top, label, rowH) => {
    const width = widths.reduce((a, b) => a + b, 0);
    return `<g role="table" aria-label="${esc(label)}">${rows.map((row, j) => {
      const t = top + j * rowH;
      let x = x0;
      return `<g role="row">${row.wash ? `<rect x="${at(x0)}" y="${at(t)}" width="${at(width)}" height="${at(rowH)}" fill="${WASH}"/>` : ''}` +
        row.map((c, i) => { const s = cell(c, x, widths[i], t, j === 0, rowH); x += widths[i]; return s; }).join('') +
        `<path d="M${at(x0)} ${at(t + rowH)}h${at(width)}" stroke="${RULE}"/></g>`;
    }).join('')}</g>`;
  };
  // Tapping anywhere on a hole's figures opens it.
  const link = (i, x, top, w, h) => o.links
    ? `<a href="#/round/${esc(r.id)}/${i + 1}" aria-label="Open hole ${r.holes[i].n}"><rect x="${at(x)}" y="${at(top)}" width="${at(w)}" height="${at(h)}" fill="transparent"/></a>` : '';

  const unitName = o.unit === 'm' ? 'Metres' : 'Yards';
  const first = p => p.name.trim().split(/\s+/)[0];
  const starts = Array.from({ length: Math.ceil(n / 9) }, (_, b) => b * 9);
  const sumName = from => n === 18 ? (from ? 'In' : 'Out') : n <= 9 ? 'Total' : 'Sum';
  const score = (p, i) => p.scores[i] ? { score: p.scores[i], par: r.holes[i].par } : { v: '–', quiet: true };

  if (solo) {
    // One player: holes run down the page, leaving room to name each score.
    const gap = 12, across = starts.length > 1 ? 2 : 1, w = (inner - gap * (across - 1)) / across, me = r.players[0];
    const unit = w / 166, widths = [24, 22, 33, 28, 59].map(c => c * unit);
    starts.forEach((from, b) => {
      const holes = r.holes.slice(from, from + 9), x = EDGE + (b % across) * (w + gap);
      const head = ['Hole', 'Par', unitName === 'Metres' ? 'm' : 'Yds'].map(v => ({ v, size: 10, quiet: true, bold: true }));
      const rows = [[...head, { v: 'Score', size: 10, quiet: true, bold: true }, { v: 'Result', size: 10, left: true, quiet: true, bold: true }],
        ...holes.map((h, j) => [{ v: h.n, line: o.links }, { v: h.par }, { v: o.dist(h.yds) ?? '' }, score(me, from + j), { v: scoreName(me.scores[from + j], h.par), left: true, size: 11.5 }])];
      const sum = [{ v: sumName(from), bold: true, size: 11 }, { v: sumPar(holes), bold: true }, { v: sumYds(holes) ?? '', bold: true, size: 11.5 }, { v: totals(r, me, from, from + holes.length).strokes || '–', bold: true }, { v: '' }];
      sum.wash = true;
      rows.push(sum);
      out.push(grid(rows, widths, x, y, `Holes ${holes[0].n} to ${holes.at(-1).n}`, rowH), ...holes.map((_, j) => link(from + j, x, y + rowH * (j + 1), w, rowH)));
      if (b % across === across - 1 || b === starts.length - 1) y += rowH * 11 + 8;
    });
  } else {
    // A group: everyone's totals together, then a paper card with a line for each player.
    const all = r.players.map(p => ({ p, t: totals(r, p), c: counts(r, p) }));
    const used = Object.keys(COUNTED).filter(k => all.some(a => a.c[k]));
    const columns = [
      ...(r.players.some(p => p.handicap) ? [['Hcp', 26, a => a.p.handicap || '–']] : []),
      ...(stableford ? [['Pts', 24, a => a.p.handicap ? a.t.points : '–']] : []),
      ...(all.some(a => a.t.played < n) ? [[`Holes of ${n}`, 32, a => a.t.played]] : [])
    ];
    const fixed = columns.reduce((sum, c) => sum + c[1], 66), each = Math.min(35, (inner - 64 - fixed) / (used.length || 1));
    columns.push(...used.map(k => [COUNTED[k], each, a => a.c[k] || '–']));
    const nameWidth = inner - fixed - each * used.length, high = 23;
    // Long names go onto two lines before they are cut short.
    const fullName = v => {
      if (fitsIn(nameWidth - 4, 13, 700)(v)) return { v, left: true, bold: true };
      const two = s => wrap(s, fitsIn(nameWidth - 2, 10.5, 700)).length <= 2;
      return { v: shorten(v, two), left: true, bold: true, size: 10.5 };
    };
    // Long headings shrink to their column rather than run into the next one.
    const headSize = Math.min(10, ...columns.flatMap(([name, w]) => name.split(' ').map(word => (w - 2) * 10 / o.measure(word, 10, 400))));
    const heading = v => ({ v, wrap: true, quiet: true, size: at(headSize * .98) });
    out.push(grid([
      [{ v: 'Player', left: true, quiet: true, size: 10 }, ...columns.map(c => heading(c[0])), { v: 'Total', quiet: true, size: 10 }, { v: '± par', quiet: true, size: 10 }],
      ...all.map(a => [fullName(a.p.name),
        ...columns.map(c => ({ v: c[2](a) })), { v: a.t.strokes || '–', bold: true, size: 17 }, { v: a.t.played ? signed(a.t.toPar) : '', bold: true }])
    ], [nameWidth, ...columns.map(c => c[1]), 34, 32], EDGE, y, 'Player totals', high));
    y += high * (all.length + 1) + 8;
    const side = 60, end = 36, w = (inner - side - end) / 9, widths = [side, ...Array(9).fill(w), end];
    for (const from of starts) {
      const holes = r.holes.slice(from, from + 9), pad = Array(9 - holes.length).fill({ v: '' });
      const line = (label, cells, sum, style) => [{ v: label, left: true, size: 12, bold: true, ...style }, ...cells, ...pad, { v: sum, bold: true, size: 12.5 }];
      const rows = [
        line('Hole', holes.map(h => ({ v: h.n, bold: true, line: o.links })), sumName(from)),
        line('Par', holes.map(h => ({ v: h.par })), sumPar(holes), { bold: false }),
        line(unitName, holes.map(h => ({ v: o.dist(h.yds) ?? '', size: 12 })), sumYds(holes) ?? '', { bold: false }),
        ...r.players.map(p => line(shorten(first(p), fitsIn(side - 3, 12, 700)), holes.map((_, j) => score(p, from + j)),
          totals(r, p, from, from + holes.length).strokes || '–'))
      ];
      rows[0].wash = true;
      out.push(grid(rows, widths, EDGE, y, `Holes ${holes[0].n} to ${holes.at(-1).n}`, rowH), ...holes.map((_, j) => link(from + j, EDGE + side + j * w, y, w, rowH * 3)));
      y += rowH * rows.length + 8;
    }
  }

  const putts = totals(r, r.players[0]).putts;
  para(`${putts ? `Putts${solo ? '' : ` (${first(r.players[0])})`}: ${putts}. ` : ''}Circle: birdie. Double circle: eagle or better. Square: bogey. Double square: double bogey or worse.`, 11);
  const shots = r.holes.map((h, i) => {
    const list = (r.shots || []).filter(s => s.hole === i);
    return list.length ? `hole ${h.n}, ${list.map(s => `${s.club.toLowerCase()} ${o.dist(s.yds)}`).join(', ')}` : '';
  }).filter(Boolean);
  if (shots.length) { y += 3; para(`Measured shots (${o.unit}): ${shots.join('; ')}.`, 11); }
  return { body: out.join(''), height: y + 8 };
}

// Fills the space it is given. If that is too small it shrinks a little, and below
// MIN_SCALE it stops, because nobody could read it, and runs longer instead.
export function cardSvg(r, { width, height = 0, ...o }) {
  const low = r.players.length === 1 ? ROW.soloMin : ROW.min;
  const widest = Math.min(1, width / MIN_WIDTH);
  let scale = widest, rowH = low + 4;
  if (height) {
    for (let s = widest; s >= widest * MIN_SCALE; s -= .02) {
      const least = draw(r, o, width / s, low).height;
      if (least > height / s) continue;
      const perRow = draw(r, o, width / s, low + 1).height - least;
      scale = s;
      rowH = Math.min(ROW.max, low + (height / s - least) / perRow);
      break;
    }
  }
  const W = width / scale, card = draw(r, o, W, rowH);
  const tall = at(card.height * scale);
  return {
    width, height: tall,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${tall}" viewBox="0 0 ${at(W)} ${at(card.height)}" font-family="${FONT}"><rect width="100%" height="100%" fill="#fff"/>${card.body}</svg>`
  };
}
