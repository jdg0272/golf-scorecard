// Weather and club choice. Pure logic: no DOM or network here.

// ---------- Weather ----------

const SKY = { 0: 'Clear', 1: 'Mostly clear', 2: 'Some cloud', 3: 'Overcast', 45: 'Fog', 48: 'Freezing fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Light showers', 81: 'Showers',
  82: 'Heavy showers', 85: 'Snow showers', 86: 'Heavy snow showers', 95: 'Thunderstorms',
  96: 'Thunderstorms, hail', 99: 'Thunderstorms, hail' };
export const sky = code => SKY[code] || 'Unknown';

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const compass = degrees => POINTS[Math.round(degrees / 45) % 8];

export const FORECAST_DAYS = 15; // furthest day ahead the service covers
export const PAST_DAYS = 90;

export function weatherUrl([lat, lon], date) {
  const fields = 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m';
  return `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}` +
    `&hourly=${fields}&wind_speed_unit=mph&timezone=auto&start_date=${date}&end_date=${date}`;
}

const round = v => Number.isFinite(v) ? Math.round(v) : null;

export function parseWeather(data) {
  const h = data.hourly;
  return h.time.map((time, i) => ({
    hour: +time.slice(11, 13), temp: round(h.temperature_2m[i]), feels: round(h.apparent_temperature[i]),
    chance: round(h.precipitation_probability[i]), rain: h.precipitation[i], code: h.weather_code[i],
    wind: round(h.wind_speed_10m[i]), gust: round(h.wind_gusts_10m[i]), from: round(h.wind_direction_10m[i])
  })).filter(x => x.temp != null && x.wind != null && x.from != null);
}

export const atHour = (hours, hour) => hours?.find(h => h.hour === hour) || null;
export const teeHour = time => parseInt(time, 10) || 0;

// Rebuild weather from a backup file field by field.
export function cleanWeather(hours) {
  if (!Array.isArray(hours)) return null;
  const num = (v, low, high) => Number.isFinite(v) && v >= low && v <= high ? v : null;
  const out = hours.slice(0, 25).map(h => ({
    hour: num(h?.hour, 0, 23), temp: num(h?.temp, -60, 60), feels: num(h?.feels, -90, 70),
    chance: num(h?.chance, 0, 100), rain: num(h?.rain, 0, 500), code: num(h?.code, 0, 99),
    wind: num(h?.wind, 0, 250), gust: num(h?.gust, 0, 300), from: num(h?.from, 0, 360)
  })).filter(h => h.hour != null && h.temp != null && h.wind != null && h.from != null);
  return out.length ? out : null;
}

// ---------- Clubs ----------

// Starting figures: driver to 7 iron follow Shot Scope totals for a 15 handicap;
// clubs they do not list are spaced between those.
export const CLUBS = [
  ['Driver', 236], ['3 wood', 215], ['5 wood', 205], ['7 wood', 195], ['3 hybrid', 197], ['4 hybrid', 186],
  ['5 hybrid', 177], ['3 iron', 185], ['4 iron', 177], ['5 iron', 169], ['6 iron', 162], ['7 iron', 154],
  ['8 iron', 143], ['9 iron', 131], ['Pitching wedge', 118], ['Gap wedge', 102], ['Sand wedge', 87], ['Lob wedge', 70]
];
const USUAL = ['Driver', '3 wood', '5 wood', '4 hybrid', '5 iron', '6 iron', '7 iron', '8 iron', '9 iron',
  'Pitching wedge', 'Gap wedge', 'Sand wedge'];

export const defaultBag = () => Object.fromEntries(CLUBS.filter(([n]) => USUAL.includes(n)));

export const scaleBag = (names, sevenIron) => Object.fromEntries(
  CLUBS.filter(([n]) => names.includes(n)).map(([n, yds]) => [n, Math.round(yds * sevenIron / 154)]));

// ---------- Choosing one ----------

const RAD = Math.PI / 180;

export function bearing(a, b) {
  const y = Math.sin((b[1] - a[1]) * RAD) * Math.cos(b[0] * RAD);
  const x = Math.cos(a[0] * RAD) * Math.sin(b[0] * RAD) -
    Math.sin(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.cos((b[1] - a[1]) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

// Positive head is into the wind; positive right is wind arriving from the right.
export function windOn(direction, weather) {
  const angle = (weather.from - direction) * RAD;
  return { head: weather.wind * Math.cos(angle), right: weather.wind * Math.sin(angle) };
}

// Usual rules of thumb: +1% per mph into the wind, -0.5% per mph downwind, and
// about 1% for every 5C either side of a 15C day.
export function playsLike(yards, direction, weather) {
  if (!weather) return yards;
  const head = direction == null ? 0 : windOn(direction, weather).head;
  return yards * (1 + head * (head > 0 ? 0.01 : 0.005) + (15 - weather.temp) * 0.002);
}

const nearest = (clubs, yards) => clubs.reduce((best, c) =>
  Math.abs(c.yds - yards) < Math.abs(best.yds - yards) ? c : best);

const flat = () => 0;
const small = yards => Math.abs(yards) < 3 ? 0 : yards; // height data is too coarse for less

// rise(d) is the climb in yards to a point d yards on. hazards are distances ahead in yards.
export function chooseClub({ yards, direction, finish, weather, bag, fromTee, rise = flat, hazards = [] }) {
  if (!yards) return null;
  const all = Object.entries(bag).map(([name, yds]) => ({ name, yds }))
    .filter(c => c.yds > 0).sort((a, b) => b.yds - a.yds);
  const grounded = all.filter(c => c.name !== 'Driver');
  const clubs = fromTee || !grounded.length ? all : grounded;
  if (!clubs.length) return null;
  const level = playsLike(yards, direction, weather);
  const plays = Math.max(1, Math.round(level + small(rise(yards))));
  const shortest = clubs.at(-1), longest = clubs[0];
  if (yards < 30) return { clubs: ['Chip on'], plays, left: 0 };
  if (plays < shortest.yds * 0.85) return { clubs: [`Half ${shortest.name.toLowerCase()}`], plays, left: 0 };
  if (plays <= longest.yds + 8) return { clubs: [nearest(clubs, plays).name], plays, left: 0 };

  // Out of range. Take the longest club that does not finish in trouble, then
  // whatever the remainder calls for. Shows three shots at most.
  const lands = c => {
    const carry = c.yds * yards / level;
    return Math.min(yards - 1, carry - small(rise(carry)));
  };
  const trouble = c => hazards.find(z => z.gap < 22 && lands(c) > z.near - 10 && lands(c) < z.far + 10);
  const first = clubs.find(c => c.yds >= longest.yds * 0.7 && !trouble(c)) || longest;
  const gone = lands(first), left = Math.round(yards - gone);
  const next = chooseClub({
    yards: left, direction: finish ?? direction, weather, bag, fromTee: false,
    rise: d => rise(gone + d) - rise(gone), hazards: hazards.map(z => ({ ...z, near: z.near - gone, far: z.far - gone }))
  });
  const blocked = trouble(longest);
  return {
    clubs: [first.name, ...next.clubs].slice(0, 3), plays, left,
    risk: blocked ? { club: longest.name, hazard: blocked, avoided: first !== longest } : null
  };
}

// ---------- Learning from measured shots ----------

export const ENOUGH = 5;

const median = list => {
  const s = [...list].sort((a, b) => a - b), i = s.length >> 1;
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
};

// Typical distance per club over its last 20 shots, leaving out mishits. Only
// finished rounds count, so nothing from the round in progress feeds back into it.
export function learned(rounds) {
  const shots = {};
  for (const r of [...rounds].filter(r => r.finished).sort((a, b) => b.date.localeCompare(a.date))) {
    for (const s of r.shots || []) (shots[s.club] ||= []).push(s.calm);
  }
  return Object.fromEntries(Object.entries(shots).map(([club, list]) => {
    const recent = list.slice(0, 20), middle = median(recent);
    return [club, { count: list.length, yds: Math.round(median(recent.filter(d => d >= middle * 0.75))) }];
  }));
}

export function bagInUse(settings, rounds) {
  if (settings.learn === false) return settings.bag;
  const known = learned(rounds);
  return Object.fromEntries(Object.entries(settings.bag).map(([club, yds]) =>
    [club, known[club]?.count >= ENOUGH ? known[club].yds : yds]));
}

const isClub = name => CLUBS.some(([n]) => n === name);
const inRange = v => Number.isFinite(v) && v >= 5 && v <= 450;

export function cleanBag(bag) {
  const out = Object.fromEntries(Object.entries(bag || {}).filter(([n, v]) => isClub(n) && inRange(v)).map(([n, v]) => [n, Math.round(v)]));
  return Object.keys(out).length ? out : defaultBag();
}

export const cleanShots = shots => (Array.isArray(shots) ? shots : []).slice(0, 200)
  .filter(s => s && isClub(s.club) && inRange(s.yds) && inRange(s.calm) && Number.isInteger(s.hole) && s.hole >= 0 && s.hole < 36)
  .map(s => ({ hole: s.hole, club: s.club, yds: Math.round(s.yds), calm: Math.round(s.calm) }));

export function windText(direction, weather) {
  if (!weather || direction == null) return '';
  if (weather.wind < 4) return 'little wind';
  const { head, right } = windOn(direction, weather);
  const along = Math.abs(head) >= Math.abs(right) * 0.5 ? (head > 0 ? 'into you' : 'behind you') : '';
  const across = Math.abs(right) > Math.abs(head) * 0.5 ? `from the ${right > 0 ? 'right' : 'left'}` : '';
  return `${weather.wind} mph wind ${[along, across].filter(Boolean).join(', ')}`;
}
