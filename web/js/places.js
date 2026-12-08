/** Offline reverse-geocoding (lat, lon → City, State, Country). Zero network calls. */
import { COUNTRIES, CITIES_RAW } from "./cities-data.js";

let parsedCities = null;

function loadCities() {
  if (parsedCities) return parsedCities;
  const lines = CITIES_RAW.split("\n");
  const out = new Array(lines.length);
  for (let i = 0; i < lines.length; i++) {
    const [lat, lon, name, state, ci] = lines[i].split("|");
    const country = COUNTRIES[Number(ci)] || "";
    const full = state ? `${name}, ${state}, ${country}` : `${name}, ${country}`;
    out[i] = { lat: Number(lat), lon: Number(lon), name, state, country, full };
  }
  parsedCities = out;
  return out;
}

/**
 * Resolve (lat, lon) to the nearest city ("City, State, Country" or "City, Country").
 * Returns { name, state, country, full, km } or null if no city is within maxKm.
 */
export function lookupPlace(lat, lon, { maxKm = 200 } = {}) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const cities = loadCities();
  const cosLat = Math.cos((lat * Math.PI) / 180);
  let best = null;
  let bestDegSq = Infinity;
  for (let i = 0; i < cities.length; i++) {
    const c = cities[i];
    const dLat = c.lat - lat;
    let dLon = c.lon - lon;
    if (dLon > 180) dLon -= 360;
    else if (dLon < -180) dLon += 360;
    const dx = dLon * cosLat;
    const dSq = dLat * dLat + dx * dx;
    if (dSq < bestDegSq) {
      bestDegSq = dSq;
      best = c;
    }
  }
  if (!best) return null;
  const km = Math.sqrt(bestDegSq) * 111.32;
  if (km > maxKm) return null;
  return { ...best, km: Math.round(km) };
}
