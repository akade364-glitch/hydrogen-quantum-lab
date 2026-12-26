/**
 * UI bindings and live physics readout formatting for Hydrogen Quantum Lab 3D.
 * Keeps sliders clamped safely (0 <= l < n, -l <= m <= l), supports mobile sheet collapse,
 * Bohr educational comparison banner, and optional probability current toggle.
 */

function formatSciSI(value) {
  if (value === 0) return '0 J·s';
  const exp = Math.floor(Math.log10(Math.abs(value)));
  const mant = value / Math.pow(10, exp);
  const supMap = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
  const expStr = String(exp).split('').map((ch) => supMap[ch] || ch).join('');
  return `${mant.toFixed(4)}×10${expStr} J·s`;
}

function describeSlice(pct) {
  if (pct <= 1) return `${pct}% · كامل 3D`;
  if (pct < 45) return `${pct}% · قص أمامي`;
  if (pct <= 55) return `${pct}% · نصف مقطع`;
  return `${pct}% · شريحة عُقَد`;
}

export function createAppUI(sceneController) {
  const dom = {
    orbitalBadge: document.getElementById('orbital-badge'),
    modeButtons: Array.from(document.querySelectorAll('.mode-btn')),
    presetChips: Array.from(document.querySelectorAll('.preset-chip')),
    sliderN: document.getElementById('slider-n'),
    sliderL: document.getElementById('slider-l'),
    sliderM: document.getElementById('slider-m'),
    sliderSlice: document.getElementById('slider-slice'),
    valN: document.getElementById('val-n'),
    valL: document.getElementById('val-l'),
    valM: document.getElementById('val-m'),
    valSlice: document.getElementById('val-slice'),
    groupL: document.getElementById('group-l'),
    groupM: document.getElementById('group-m'),
    groupSlice: document.getElementById('group-slice'),
    bohrLHint: document.getElementById('bohr-l-hint'),
    btnCurrent: document.getElementById('btn-current'),
    currentBtnText: document.getElementById('current-btn-text'),
    currentNote: document.getElementById('current-note'),
    btnPlayPause: document.getElementById('btn-play-pause'),
    btnResetCam: document.getElementById('btn-reset-cam'),
    readoutEnergy: document.getElementById('readout-energy'),
    readoutMomentum: document.getElementById('readout-momentum'),
    readoutMomentumSI: document.getElementById('readout-momentum-si'),
    readoutNodes: document.getElementById('readout-nodes'),
    readoutNodesSub: document.getElementById('readout-nodes-sub'),
    readoutRmax: document.getElementById('readout-rmax'),
    readoutRmaxSub: document.getElementById('readout-rmax-sub'),
    normBadge: document.getElementById('norm-badge'),
    phaseLegend: document.getElementById('phase-legend'),
    scaleLine: document.getElementById('scale-line'),
    scaleLabel: document.getElementById('scale-label'),
    bohrBanner: document.getElementById('bohr-banner'),
    btnBohrBannerClose: document.getElementById('btn-bohr-banner-close'),
    btnBohrDetails: document.getElementById('btn-bohr-details'),
    controlPanel: document.getElementById('control-panel'),
    btnToggleSheet: document.getElementById('btn-toggle-sheet'),
    sheetToggleLabel: document.getElementById('sheet-toggle-label'),
    btnInfo: document.getElementById('btn-info'),
    infoCard: document.getElementById('info-card'),
    infoBackdrop: document.getElementById('info-backdrop'),
    btnInfoClose: document.getElementById('btn-info-close')
  };

  let sheetCollapsed = false;
  let bohrBannerDismissed = false;
  let lastAppliedMode = 'quantum';

  const isDesktop = () => window.matchMedia('(min-width: 960px)').matches;

  function syncViewportFocus() {
    if (isDesktop()) {
      sceneController.setVerticalOffsetFraction(0.0);
    } else {
      sceneController.setVerticalOffsetFraction(sheetCollapsed ? 0.0 : 0.22);
    }
  }

  function updateReadouts(metrics) {
    if (!metrics) return;
    dom.orbitalBadge.innerHTML = metrics.nameHtml;
    dom.readoutEnergy.textContent = `${metrics.energyEv.toFixed(4)} eV`;
    dom.readoutMomentum.textContent = `${metrics.angularMomentumHbar.toFixed(4)} ħ`;
    dom.readoutMomentumSI.textContent = formatSciSI(metrics.angularMomentumSI);
    dom.readoutNodes.textContent = `${metrics.radialNodes} قطرية · ${metrics.angularNodes} زاوية`;
    dom.readoutNodesSub.textContent = `n−l−1 = ${metrics.radialNodes} | l = ${metrics.angularNodes}`;
    dom.readoutRmax.textContent = `${metrics.rMaxAngstrom.toFixed(4)} Å`;
    dom.readoutRmaxSub.textContent = `${metrics.rMaxA0.toFixed(4)} a₀`;
    dom.normBadge.textContent = `∫|ψ|²dV = ${metrics.normalizationIntegral.toFixed(6)} · 30,000 pts`;

    // Sync active preset chip
    for (const chip of dom.presetChips) {
      const cn = Number(chip.dataset.n);
      const cl = Number(chip.dataset.l);
      const cm = Number(chip.dataset.m);
      chip.classList.toggle('is-active', cn === metrics.n && cl === metrics.l && cm === metrics.m);
    }
  }

  function syncCurrentButton(state) {
    const canCurrent = state.mode === 'quantum' && state.m !== 0;
    dom.btnCurrent.disabled = !canCurrent;
    const isOn = canCurrent && state.currentEnabled;
    dom.btnCurrent.classList.toggle('is-active', isOn);
    dom.btnCurrent.setAttribute('aria-pressed', String(isOn));
    if (state.mode === 'bohr') {
      dom.currentBtnText.innerHTML = 'تيار الاحتمال (كمومي فقط)';
    } else if (state.m === 0) {
      dom.currentBtnText.innerHTML = 'تيار الاحتمال J<sub>φ</sub> (يتطلب m≠0)';
    } else {
      dom.currentBtnText.innerHTML = isOn
        ? 'إيقاف تيار الاحتمال J<sub>φ</sub>'
        : 'تشغيل تيار الاحتمال J<sub>φ</sub>';
    }
    dom.currentNote.hidden = !isOn;
  }

  function syncPlayPauseButton(paused) {
    dom.btnPlayPause.textContent = paused ? 'تشغيل' : 'إيقاف';
    dom.btnPlayPause.setAttribute('aria-pressed', String(paused));
  }

  function applyQuantumNumbers(nextN, nextL, nextM) {
    const n = Math.max(1, Math.min(4, Math.round(nextN)));
    const l = Math.max(0, Math.min(n - 1, Math.round(nextL)));
    const m = Math.max(-l, Math.min(l, Math.round(nextM)));

    dom.sliderN.value = String(n);
    dom.sliderL.max = String(n - 1);
    dom.sliderL.value = String(l);
    dom.sliderM.min = String(-l);
    dom.sliderM.max = String(l);
    dom.sliderM.value = String(m);

    dom.valN.textContent = String(n);
    dom.valL.textContent = String(l);
    dom.valM.textContent = m > 0 ? `+${m}` : String(m);

    const metrics = sceneController.setOrbital(n, l, m);
    updateReadouts(metrics);
    syncCurrentButton(sceneController.getTelemetry().state);
  }

  function applyMode(mode) {
    sceneController.setMode(mode);
    const isBohr = mode === 'bohr';
    for (const btn of dom.modeButtons) {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    }

    dom.sliderL.disabled = isBohr;
    dom.sliderM.disabled = isBohr;
    dom.sliderSlice.disabled = isBohr;
    dom.groupL.classList.toggle('is-disabled', isBohr);
    dom.groupM.classList.toggle('is-disabled', isBohr);
    dom.groupSlice.classList.toggle('is-disabled', isBohr);
    dom.bohrLHint.hidden = !isBohr;
    dom.phaseLegend.style.opacity = isBohr ? '0.35' : '1';

    if (isBohr && lastAppliedMode !== 'bohr') {
      bohrBannerDismissed = false;
    }
    dom.bohrBanner.hidden = !isBohr || bohrBannerDismissed;
    lastAppliedMode = mode;

    syncCurrentButton(sceneController.getTelemetry().state);
  }

  function setInfoOpen(open) {
    dom.infoCard.hidden = !open;
    dom.btnInfo.setAttribute('aria-expanded', String(open));
  }

  // --- Wire Event Listeners ---
  for (const btn of dom.modeButtons) {
    btn.addEventListener('click', () => applyMode(btn.dataset.mode));
  }

  for (const chip of dom.presetChips) {
    chip.addEventListener('click', () => {
      applyQuantumNumbers(Number(chip.dataset.n), Number(chip.dataset.l), Number(chip.dataset.m));
    });
  }

  dom.sliderN.addEventListener('input', () => {
    applyQuantumNumbers(Number(dom.sliderN.value), Number(dom.sliderL.value), Number(dom.sliderM.value));
  });

  dom.sliderL.addEventListener('input', () => {
    applyQuantumNumbers(Number(dom.sliderN.value), Number(dom.sliderL.value), Number(dom.sliderM.value));
  });

  dom.sliderM.addEventListener('input', () => {
    applyQuantumNumbers(Number(dom.sliderN.value), Number(dom.sliderL.value), Number(dom.sliderM.value));
  });

  dom.sliderSlice.addEventListener('input', () => {
    const pct = Number(dom.sliderSlice.value);
    dom.valSlice.textContent = describeSlice(pct);
    sceneController.setSlice(pct / 100);
  });

  dom.btnCurrent.addEventListener('click', () => {
    const st = sceneController.getTelemetry().state;
    if (st.mode !== 'quantum' || st.m === 0) return;
    const metrics = sceneController.setCurrentEnabled(!st.currentEnabled);
    updateReadouts(metrics);
    syncCurrentButton(sceneController.getTelemetry().state);
  });

  dom.btnPlayPause.addEventListener('click', () => {
    const nextPaused = !sceneController.getTelemetry().state.paused;
    sceneController.setPaused(nextPaused);
    syncPlayPauseButton(nextPaused);
  });

  dom.btnResetCam.addEventListener('click', () => {
    sceneController.resetCamera();
  });

  dom.btnToggleSheet.addEventListener('click', () => {
    sheetCollapsed = !sheetCollapsed;
    dom.controlPanel.classList.toggle('is-collapsed', sheetCollapsed);
    dom.btnToggleSheet.setAttribute('aria-expanded', String(!sheetCollapsed));
    dom.sheetToggleLabel.textContent = sheetCollapsed ? 'إظهار أدوات التحكم' : 'إخفاء لوحة التحكم';
    syncViewportFocus();
  });

  dom.btnBohrBannerClose.addEventListener('click', () => {
    bohrBannerDismissed = true;
    dom.bohrBanner.hidden = true;
  });

  dom.btnBohrDetails.addEventListener('click', () => setInfoOpen(true));
  dom.btnInfo.addEventListener('click', () => setInfoOpen(true));
  dom.btnInfoClose.addEventListener('click', () => setInfoOpen(false));
  dom.infoBackdrop.addEventListener('click', () => setInfoOpen(false));

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !dom.infoCard.hidden) setInfoOpen(false);
  });

  window.addEventListener('resize', syncViewportFocus);

  // Initial sync
  const initTelemetry = sceneController.getTelemetry();
  updateReadouts(initTelemetry.metrics);
  syncCurrentButton(initTelemetry.state);
  syncPlayPauseButton(initTelemetry.state.paused);
  syncViewportFocus();

  return {
    updateScaleBar({ a0, angstrom, widthPx }) {
      dom.scaleLine.style.width = `${widthPx}px`;
      dom.scaleLabel.textContent = `${angstrom.toFixed(2)} Å (${a0} a₀)`;
    }
  };
}
