const OSRM_BASE_URL = 'https://router.project-osrm.org';

async function fetchOSRMRoutes(start, end, alternatives) {
  const url = `${OSRM_BASE_URL}/route/v1/driving/${start.lng},${start.lat};${end.lng},${end.lat}` +
    `?overview=full&geometries=geojson${alternatives ? '&alternatives=true' : ''}`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error('OSRM merespons status ' + res.status);
  }
  const data = await res.json();
  if (data.code !== 'Ok' || !data.routes || data.routes.length === 0) {
    throw new Error('OSRM tidak menemukan rute (' + data.code + ')');
  }
  return data.routes;
}

async function generateShortestRoute(start, end) {
  const routes = await fetchOSRMRoutes(start, end, false);
  const route = routes[0];
  return {
    geometry: route.geometry,
    distanceKm: route.distance / 1000,
    durationMin: route.duration / 60
  };
}

async function scoreRouteCandidates(routes, onProgress) {
  const scored = [];
  for (let i = 0; i < routes.length; i++) {
    if (onProgress) {
      onProgress(i + 1, routes.length);
    }
    const { riskScore, overpassFailed } = await computeRouteRiskScore(routes[i].geometry.coordinates);
    scored.push({ route: routes[i], riskScore, overpassFailed });
  }
  return scored;
}

async function generateSafestRoute(start, end, onProgress) {
  const routes = await fetchOSRMRoutes(start, end, true);
  const onlyOneAvailable = routes.length === 1;
  const scored = await scoreRouteCandidates(routes, onProgress);

  scored.sort((a, b) => a.riskScore - b.riskScore);
  const best = scored[0];

  return {
    geometry: best.route.geometry,
    distanceKm: best.route.distance / 1000,
    durationMin: best.route.duration / 60,
    riskScore: best.riskScore,
    onlyOneAvailable,
    overpassFailed: scored.some((s) => s.overpassFailed)
  };
}

async function generateMixRoute(start, end, alpha, onProgress) {
  const routes = await fetchOSRMRoutes(start, end, true);
  const onlyOneAvailable = routes.length === 1;
  const scored = await scoreRouteCandidates(routes, onProgress);

  const timeCosts = scored.map((s) => s.route.duration);
  const riskScores = scored.map((s) => s.riskScore);
  const minTime = Math.min(...timeCosts);
  const maxTime = Math.max(...timeCosts);
  const minRisk = Math.min(...riskScores);
  const maxRisk = Math.max(...riskScores);

  scored.forEach((s) => {
    s.timeNorm = maxTime > minTime ? (s.route.duration - minTime) / (maxTime - minTime) : 0;
    s.riskNorm = maxRisk > minRisk ? (s.riskScore - minRisk) / (maxRisk - minRisk) : 0;
    s.totalScore = alpha * s.timeNorm + (1 - alpha) * s.riskNorm;
  });

  scored.sort((a, b) => a.totalScore - b.totalScore);
  const best = scored[0];

  return {
    geometry: best.route.geometry,
    distanceKm: best.route.distance / 1000,
    durationMin: best.route.duration / 60,
    riskScore: best.riskScore,
    timeNorm: best.timeNorm,
    riskNorm: best.riskNorm,
    alpha,
    onlyOneAvailable,
    overpassFailed: scored.some((s) => s.overpassFailed)
  };
}
