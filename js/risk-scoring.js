const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const MAX_SAMPLES_PER_ROUTE = 8;
const OVERPASS_QUERY_DELAY_MS = 250;
const OVERPASS_QUERY_TIMEOUT_MS = 8000;

// Proxy risk weight per tipe jalan OSM (semakin tinggi = semakin berisiko).
const HIGHWAY_RISK_WEIGHTS = {
  trunk: 1,
  trunk_link: 1,
  primary: 1,
  primary_link: 1,
  secondary: 2,
  secondary_link: 2,
  tertiary: 3,
  tertiary_link: 3,
  residential: 4,
  unclassified: 4,
  living_street: 5,
  service: 5
};

// Dipakai kalau tag highway tidak dikenali atau query Overpass gagal.
const DEFAULT_RISK_WEIGHT = 4;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function haversineDistanceMeters([lng1, lat1], [lng2, lat2]) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function sampleRouteCoordinates(coordinates, maxSamples) {
  if (coordinates.length <= maxSamples) {
    return coordinates;
  }
  const step = Math.ceil(coordinates.length / maxSamples);
  const sampled = [];
  for (let i = 0; i < coordinates.length; i += step) {
    sampled.push(coordinates[i]);
  }
  const lastPoint = coordinates[coordinates.length - 1];
  if (sampled[sampled.length - 1] !== lastPoint) {
    sampled.push(lastPoint);
  }
  return sampled;
}

async function fetchHighwayTagNear(lat, lng) {
  const query = `[out:json][timeout:10];way(around:25,${lat},${lng})[highway];out tags 1;`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), OVERPASS_QUERY_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(OVERPASS_URL, { method: 'POST', body: query, signal: controller.signal });
  } catch (err) {
    throw new Error('Overpass API tidak merespons (timeout/koneksi gagal)');
  } finally {
    clearTimeout(timeoutId);
  }
  if (!res.ok) {
    throw new Error('Overpass API merespons status ' + res.status);
  }
  const data = await res.json();
  if (data.elements && data.elements.length > 0 && data.elements[0].tags) {
    return data.elements[0].tags.highway || null;
  }
  return null;
}

/**
 * Menghitung risk score rata-rata (weighted berdasarkan panjang segmen) untuk satu rute.
 * coordinates: array [lng, lat] dari geometry OSRM (GeoJSON LineString).
 */
async function computeRouteRiskScore(coordinates) {
  const sampled = sampleRouteCoordinates(coordinates, MAX_SAMPLES_PER_ROUTE);
  const weights = [];
  let overpassFailed = false;

  for (let i = 0; i < sampled.length; i++) {
    const [lng, lat] = sampled[i];
    try {
      const highwayTag = await fetchHighwayTagNear(lat, lng);
      const weight = highwayTag && HIGHWAY_RISK_WEIGHTS[highwayTag] !== undefined
        ? HIGHWAY_RISK_WEIGHTS[highwayTag]
        : DEFAULT_RISK_WEIGHT;
      weights.push(weight);
    } catch (err) {
      overpassFailed = true;
      weights.push(DEFAULT_RISK_WEIGHT);
    }
    if (i < sampled.length - 1) {
      await delay(OVERPASS_QUERY_DELAY_MS);
    }
  }

  let totalLength = 0;
  let weightedSum = 0;
  for (let i = 0; i < sampled.length - 1; i++) {
    const segLength = haversineDistanceMeters(sampled[i], sampled[i + 1]);
    const segWeight = (weights[i] + weights[i + 1]) / 2;
    totalLength += segLength;
    weightedSum += segLength * segWeight;
  }

  const riskScore = totalLength > 0
    ? weightedSum / totalLength
    : (weights[0] !== undefined ? weights[0] : DEFAULT_RISK_WEIGHT);

  return { riskScore, overpassFailed };
}
