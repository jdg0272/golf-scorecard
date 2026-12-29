import { weatherUrl, parseWeather } from './caddie.js';
import { nearbyQuery, holesQuery, parseNearby, parseCourses } from './core.js';

// Community-run servers. The second is only tried when the first is down or busy.
const SERVERS = [
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter'
];
const PLACE_SERVERS = [
  { url: 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=',
    read: hits => hits[0] && { lat: +hits[0].lat, lon: +hits[0].lon } },
  { url: 'https://photon.komoot.io/api/?limit=1&q=',
    read: hits => hits.features[0] && { lat: hits.features[0].geometry.coordinates[1], lon: hits.features[0].geometry.coordinates[0] } }
];

async function getJson(url, options = {}, ms = 20000) {
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), ms);
  try {
    const res = await fetch(url, { ...options, signal: control.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function overpass(query) {
  for (const server of SERVERS) {
    try {
      const data = await getJson(server, { method: 'POST', body: new URLSearchParams({ data: query }) });
      // A timed-out query still returns 200, with a remark and partial results.
      if (/error/i.test(data.remark || '')) throw new Error(data.remark);
      return data;
    } catch { /* try the next server */ }
  }
  throw new Error(navigator.onLine === false
    ? 'You are offline. Courses you have opened before are listed under Your courses.'
    : 'The map servers are busy. Wait a minute, then try again.');
}

export async function coursesNear(lat, lon) {
  for (const radius of [16000, 50000]) {
    const found = parseNearby(await overpass(nearbyQuery(lat, lon, radius)), lat, lon);
    if (found.length) return found;
  }
  return [];
}

export async function loadCourses(club) {
  const b = club.bounds;
  const at = [(b.minlat + b.maxlat) / 2, (b.minlon + b.maxlon) / 2];
  return parseCourses(await overpass(holesQuery(club)), club).map(c => ({ ...c, at }));
}

export const loadWeather = async (at, date) => parseWeather(await getJson(weatherUrl(at, date), {}, 12000));

const places = new Map();
export async function findPlace(text) {
  const key = text.trim().toLowerCase();
  if (places.has(key)) return places.get(key);
  let answered = false;
  for (const { url, read } of PLACE_SERVERS) {
    try {
      const at = read(await getJson(url + encodeURIComponent(key), {}, 10000));
      answered = true;
      if (at) {
        places.set(key, at);
        return at;
      }
    } catch { /* try the next server */ }
  }
  if (answered) return null;
  throw new Error('Place search is not responding. Check your signal, then try again.');
}

export function whereAmI() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser has no location support. Search by name instead.'));
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      e => reject(new Error(e.code === 1
        ? 'Location is blocked for this site. Allow it in your browser settings, or search by name.'
        : 'Your phone could not get a location fix. Try again outside, or search by name.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  });
}
