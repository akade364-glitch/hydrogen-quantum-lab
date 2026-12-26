/**
 * Application entry point for Hydrogen Quantum Lab 3D.
 * Wires the Three.js scene controller, Arabic RTL UI, and read-only inspection API.
 */

import './styles.css';
import { createQuantumScene } from './scene/quantumScene.js';
import { createAppUI } from './ui/appUi.js';

const canvas = document.getElementById('quantum-canvas');
let uiRef = null;

const sceneController = createQuantumScene(canvas, {
  onScaleUpdate(info) {
    if (uiRef) uiRef.updateScaleBar(info);
  }
});

uiRef = createAppUI(sceneController);
uiRef.updateScaleBar(sceneController.getScaleBar());

// Read-only diagnostics / automated Playwright verification hook
window.__QUANTUM_LAB__ = Object.freeze({
  get ready() {
    return true;
  },
  get state() {
    return sceneController.getTelemetry().state;
  },
  get metrics() {
    return sceneController.getTelemetry().metrics;
  },
  get fps() {
    return sceneController.getTelemetry().fps;
  },
  get particleCount() {
    return sceneController.getTelemetry().particleCount;
  },
  get usingBloom() {
    return sceneController.getTelemetry().usingBloom;
  },
  get meanSampledRadiusA0() {
    return sceneController.getTelemetry().meanSampledRadiusA0;
  },
  get rendererInfo() {
    return sceneController.getTelemetry().rendererInfo;
  },
  get scaleBarAngstrom() {
    return sceneController.getScaleBar().angstrom;
  },
  getWorldPerPixelAtOrigin() {
    return sceneController.getWorldPerPixelAtOrigin();
  }
});

window.addEventListener('beforeunload', () => {
  sceneController.dispose();
});
