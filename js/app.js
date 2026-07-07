let incidentLatLng = null;
let currentMode = null; // 'shortest' | 'safest' | 'mix' | 'cctv'
let alpha = 0.5;
let isGenerating = false;
let routeResults = { shortest: null, safest: null, mix: null };

const MODE_LABELS = {
  shortest: 'Shortest Path',
  safest: 'Safest Path',
  mix: 'Mix Route'
};

document.addEventListener('DOMContentLoaded', () => {
  initMap();
  wireModeButtons();
  wireAlphaSlider();
  wireResetButton();
});

function wireModeButtons() {
  document.querySelectorAll('.route-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      setActiveModeButton(btn);
      currentMode = btn.dataset.mode;

      toggleCctvView(currentMode === 'cctv');
      toggleAlphaSlider(currentMode === 'mix');
      clearError();
      setProgressText('');

      if (currentMode !== 'cctv') {
        tryGenerateRoute();
      }
    });
  });
}

function setActiveModeButton(activeBtn) {
  document.querySelectorAll('.route-mode-btn').forEach((b) => {
    b.classList.remove('btn-danger', 'active');
    b.classList.add('btn-outline-danger');
  });
  activeBtn.classList.remove('btn-outline-danger');
  activeBtn.classList.add('btn-danger', 'active');
}

function toggleCctvView(isCctv) {
  document.getElementById('map-panel').classList.toggle('d-none', isCctv);
  document.getElementById('cctv-placeholder').classList.toggle('d-none', !isCctv);
  document.getElementById('hospital-select-group').classList.toggle('d-none', isCctv);
  document.getElementById('alpha-slider-wrapper').classList.toggle('d-none', isCctv || currentMode !== 'mix');
  document.getElementById('result-panel-wrapper').classList.toggle('d-none', isCctv);
  document.getElementById('instruction-text').classList.toggle('d-none', isCctv);

  if (isCctv) {
    clearResultPanel();
  }
}

function toggleAlphaSlider(show) {
  document.getElementById('alpha-slider-wrapper').classList.toggle('d-none', !show);
}

function wireAlphaSlider() {
  const slider = document.getElementById('alpha-slider');
  slider.addEventListener('input', () => {
    alpha = parseFloat(slider.value);
    document.getElementById('alpha-value').textContent = alpha.toFixed(2);
    if (currentMode === 'mix') {
      tryGenerateRoute();
    }
  });
}

function wireResetButton() {
  document.getElementById('reset-btn').addEventListener('click', resetAnalysis);
}

function clearComparisons() {
  routeResults = { shortest: null, safest: null, mix: null };
  clearAllRouteLayers();
  renderComparisonTable();
}

function resetAnalysis() {
  if (isGenerating) {
    return;
  }

  incidentLatLng = null;
  currentMode = null;
  alpha = 0.5;

  clearIncidentMarker();
  clearComparisons();
  clearResultPanel();
  clearError();
  setProgressText('');

  document.getElementById('incident-coord').textContent = '-';
  document.getElementById('hospital-select').value = '';

  const slider = document.getElementById('alpha-slider');
  slider.value = '0.5';
  document.getElementById('alpha-value').textContent = '0.50';

  document.querySelectorAll('.route-mode-btn').forEach((b) => {
    b.classList.remove('btn-danger', 'active');
    b.classList.add('btn-outline-danger');
  });

  toggleCctvView(false);
  toggleAlphaSlider(false);
}

function onIncidentSet(lat, lng) {
  clearComparisons();
  incidentLatLng = { lat, lng };
  document.getElementById('incident-coord').textContent = lat.toFixed(5) + ', ' + lng.toFixed(5);
  if (currentMode && currentMode !== 'cctv') {
    tryGenerateRoute();
  }
}

function populateHospitalDropdown(features) {
  const select = document.getElementById('hospital-select');
  select.innerHTML = '<option value="" selected disabled>-- Pilih Rumah Sakit --</option>';
  features.forEach((feature, idx) => {
    const opt = document.createElement('option');
    opt.value = String(idx);
    opt.textContent = feature.properties.nama;
    select.appendChild(opt);
  });
  select.addEventListener('change', () => {
    clearComparisons();
    if (currentMode && currentMode !== 'cctv') {
      tryGenerateRoute();
    }
  });
}

function getSelectedHospital() {
  const select = document.getElementById('hospital-select');
  if (select.value === '') {
    return null;
  }
  return hospitalsData[parseInt(select.value, 10)];
}

async function tryGenerateRoute() {
  if (isGenerating) {
    return;
  }
  if (!incidentLatLng) {
    showError('Klik peta untuk menandai lokasi kejadian terlebih dahulu.');
    return;
  }
  const hospital = getSelectedHospital();
  if (!hospital) {
    showError('Pilih rumah sakit tujuan terlebih dahulu.');
    return;
  }

  const [hLng, hLat] = hospital.geometry.coordinates;
  const end = { lat: hLat, lng: hLng };

  clearError();
  isGenerating = true;
  setModeButtonsDisabled(true);

  try {
    let result;
    if (currentMode === 'shortest') {
      setProgressText('Menghitung rute tercepat dari OSRM...');
      result = await generateShortestRoute(incidentLatLng, end);
    } else if (currentMode === 'safest') {
      result = await generateSafestRoute(incidentLatLng, end, (current, total) => {
        setProgressText(`Menghitung skor risiko rute kandidat ${current}/${total}...`);
      });
    } else if (currentMode === 'mix') {
      result = await generateMixRoute(incidentLatLng, end, alpha, (current, total) => {
        setProgressText(`Menghitung skor gabungan rute kandidat ${current}/${total}...`);
      });
    } else {
      return;
    }

    routeResults[currentMode] = result;
    drawRoute(currentMode, result.geometry);
    renderResultPanel(currentMode, result);
    renderComparisonTable();
    setProgressText('');
  } catch (err) {
    showError('Gagal menghitung rute: ' + err.message);
    clearResultPanel();
    setProgressText('');
  } finally {
    isGenerating = false;
    setModeButtonsDisabled(false);
  }
}

function setModeButtonsDisabled(disabled) {
  document.querySelectorAll('.route-mode-btn').forEach((b) => {
    b.disabled = disabled;
  });
}

function renderResultPanel(mode, result) {
  document.getElementById('result-distance').textContent = result.distanceKm.toFixed(2) + ' km';
  document.getElementById('result-duration').textContent = result.durationMin.toFixed(1) + ' menit';

  const riskRow = document.getElementById('result-risk-row');
  const mixRow = document.getElementById('result-mix-row');
  const noteRow = document.getElementById('result-note');

  if (mode === 'safest' || mode === 'mix') {
    riskRow.classList.remove('d-none');
    document.getElementById('result-risk').textContent = result.riskScore.toFixed(2);
  } else {
    riskRow.classList.add('d-none');
  }

  if (mode === 'mix') {
    mixRow.classList.remove('d-none');
    document.getElementById('result-weight-time').textContent = (result.alpha * 100).toFixed(0) + '% cepat';
    document.getElementById('result-weight-risk').textContent = ((1 - result.alpha) * 100).toFixed(0) + '% aman';
  } else {
    mixRow.classList.add('d-none');
  }

  if (result.onlyOneAvailable) {
    noteRow.textContent = 'Hanya 1 alternatif rute tersedia dari OSRM untuk area ini.';
    noteRow.classList.remove('d-none');
  } else if (result.overpassFailed) {
    noteRow.textContent = 'Sebagian data risiko jalan gagal diambil dari Overpass API; skor risiko sebagian memakai nilai default.';
    noteRow.classList.remove('d-none');
  } else {
    noteRow.classList.add('d-none');
  }
}

function renderComparisonTable() {
  const wrapper = document.getElementById('comparison-panel-wrapper');
  const tbody = document.getElementById('comparison-table-body');
  const activeModes = ['shortest', 'safest', 'mix'].filter((mode) => routeResults[mode]);

  if (activeModes.length === 0) {
    wrapper.classList.add('d-none');
    tbody.innerHTML = '';
    return;
  }

  tbody.innerHTML = activeModes.map((mode) => {
    const result = routeResults[mode];
    const label = mode === 'mix' ? `Mix Route (α=${result.alpha.toFixed(2)})` : MODE_LABELS[mode];
    const risk = (mode === 'safest' || mode === 'mix') ? result.riskScore.toFixed(2) : '-';
    return '<tr>' +
      '<td><span class="comparison-color-swatch" style="background-color:' + ROUTE_COLORS[mode] + '"></span></td>' +
      '<td>' + label + '</td>' +
      '<td>' + result.distanceKm.toFixed(2) + ' km</td>' +
      '<td>' + result.durationMin.toFixed(1) + ' menit</td>' +
      '<td>' + risk + '</td>' +
      '</tr>';
  }).join('');

  wrapper.classList.remove('d-none');
}

function clearResultPanel() {
  document.getElementById('result-distance').textContent = '-';
  document.getElementById('result-duration').textContent = '-';
  document.getElementById('result-risk').textContent = '-';
  document.getElementById('result-weight-time').textContent = '-';
  document.getElementById('result-weight-risk').textContent = '-';
  document.getElementById('result-risk-row').classList.add('d-none');
  document.getElementById('result-mix-row').classList.add('d-none');
  document.getElementById('result-note').classList.add('d-none');
}

function showError(message) {
  const alertBox = document.getElementById('error-alert');
  alertBox.textContent = message;
  alertBox.classList.remove('d-none');
}

function clearError() {
  const alertBox = document.getElementById('error-alert');
  alertBox.textContent = '';
  alertBox.classList.add('d-none');
}

function setProgressText(text) {
  document.getElementById('progress-text').textContent = text;
}
