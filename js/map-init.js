// Isi dengan Google Maps JavaScript API Key untuk mengaktifkan basemap GoogleMutant (roadmap).
// Jika dikosongkan, peta jatuh kembali (fallback) ke basemap OpenStreetMap standar.
const GOOGLE_MAPS_API_KEY = '';

const SURABAYA_CENTER = [-7.2575, 112.7521];
const SURABAYA_ZOOM = 12;

let map = null;
let incidentMarker = null;
let routeLayers = { shortest: null, safest: null, mix: null };
let hospitalMarkers = [];
let hospitalsData = [];

// Warna solid per mode supaya beberapa rute bisa dibandingkan sekaligus di peta.
const ROUTE_COLORS = {
  shortest: '#C62828',
  safest: '#2E7D32',
  mix: '#6A1B9A'
};

const incidentIcon = L.divIcon({
  className: '',
  html: '<div class="incident-marker-icon"><i class="bi bi-exclamation-triangle-fill"></i></div>',
  iconSize: [26, 26],
  iconAnchor: [13, 13]
});

const hospitalIcon = L.divIcon({
  className: '',
  html: '<div class="hospital-marker-icon"><i class="bi bi-hospital"></i></div>',
  iconSize: [26, 26],
  iconAnchor: [13, 13]
});

function loadGoogleMapsScript() {
  return new Promise((resolve, reject) => {
    if (window.google && window.google.maps) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://maps.googleapis.com/maps/api/js?key=' + GOOGLE_MAPS_API_KEY;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Gagal memuat Google Maps JavaScript API'));
    document.head.appendChild(script);
  });
}

function addOsmFallbackLayer() {
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19
  }).addTo(map);
}

async function initMap() {
  map = L.map('map').setView(SURABAYA_CENTER, SURABAYA_ZOOM);

  if (GOOGLE_MAPS_API_KEY) {
    try {
      await loadGoogleMapsScript();
      L.gridLayer.googleMutant({ type: 'roadmap' }).addTo(map);
    } catch (err) {
      addOsmFallbackLayer();
    }
  } else {
    addOsmFallbackLayer();
  }

  map.on('click', (e) => onMapClick(e.latlng.lat, e.latlng.lng));

  await loadHospitalData();
}

function onMapClick(lat, lng) {
  if (typeof currentMode !== 'undefined' && currentMode === 'cctv') return;
  setIncidentMarker(lat, lng);
}

function setIncidentMarker(lat, lng) {
  if (incidentMarker) {
    map.removeLayer(incidentMarker);
  }
  incidentMarker = L.marker([lat, lng], { icon: incidentIcon }).addTo(map);
  incidentMarker.bindPopup('Lokasi Kejadian').openPopup();

  if (typeof onIncidentSet === 'function') {
    onIncidentSet(lat, lng);
  }
}

async function loadHospitalData() {
  const res = await fetch('data/rumah_sakit_surabaya.geojson');
  const geojson = await res.json();
  hospitalsData = geojson.features;

  hospitalsData.forEach((feature) => {
    const [lng, lat] = feature.geometry.coordinates;
    const marker = L.marker([lat, lng], { icon: hospitalIcon }).addTo(map);
    marker.bindPopup(feature.properties.nama);
    hospitalMarkers.push(marker);
  });

  if (typeof populateHospitalDropdown === 'function') {
    populateHospitalDropdown(hospitalsData);
  }
}

function clearIncidentMarker() {
  if (incidentMarker) {
    map.removeLayer(incidentMarker);
    incidentMarker = null;
  }
}

function clearRouteLayer(mode) {
  if (routeLayers[mode]) {
    map.removeLayer(routeLayers[mode]);
    routeLayers[mode] = null;
  }
}

function clearAllRouteLayers() {
  Object.keys(routeLayers).forEach(clearRouteLayer);
}

const ROUTE_BASE_WEIGHT = 5;
const ROUTE_BASE_OPACITY = 0.85;
const ROUTE_FLASH_DURATION_MS = 500;

function drawRoute(mode, geometry) {
  clearRouteLayer(mode);
  const layer = L.geoJSON(geometry, {
    style: { color: ROUTE_COLORS[mode], weight: ROUTE_BASE_WEIGHT, opacity: ROUTE_BASE_OPACITY }
  }).addTo(map);
  routeLayers[mode] = layer;

  flashRouteLayer(mode, layer);

  const activeLayers = Object.values(routeLayers).filter(Boolean);
  const boundsGroup = L.featureGroup(activeLayers);
  map.fitBounds(boundsGroup.getBounds(), { padding: [30, 30] });
}

// Memberi efek flash (garis menebal sesaat) supaya user tetap dapat konfirmasi
// visual bahwa rute baru saja digambar ulang, walau bentuknya sama persis
// dengan rute mode lain (mis. Safest Path yang kebetulan identik dengan Shortest Path).
function flashRouteLayer(mode, layer) {
  layer.setStyle({ weight: ROUTE_BASE_WEIGHT * 2.4, opacity: 1 });
  setTimeout(() => {
    if (routeLayers[mode] === layer) {
      layer.setStyle({ weight: ROUTE_BASE_WEIGHT, opacity: ROUTE_BASE_OPACITY });
    }
  }, ROUTE_FLASH_DURATION_MS);
}
