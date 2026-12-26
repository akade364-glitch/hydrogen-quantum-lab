/**
 * 3D WebGL2 quantum hydrogen & Bohr visualization engine built on Three.js.
 * Features:
 * - 30,000-particle additive probability cloud driven by exact Inverse-CDF data
 * - Custom GLSL shader for wave phase (+ψ cyan / -ψ amber), smooth morphing,
 *   camera-aligned cross-section slicing, and optional L_z probability current J_φ
 * - Mobile-tuned half-res UnrealBloomPass with safe direct-render fallback
 * - Exact physical Bohr model rings (r_n = n² a₀, ω_n ∝ 1/n³) for instant comparison
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import { BOHR_RADIUS_ANGSTROM } from '../physics/constants.js';
import { getOrbitalMetrics } from '../physics/hydrogen.js';
import { DEFAULT_PARTICLE_COUNT, sampleOrbitalCloud } from '../physics/sampler.js';

const COLOR_POS = new THREE.Color('#38BDF8'); // +ψ sky-cyan
const COLOR_NEG = new THREE.Color('#FB923C'); // -ψ solar-amber
const COLOR_BG = new THREE.Color('#050811'); // deep observatory void

const MORPH_DURATION_SEC = 0.65;
const CAM_DIR_OBLIQUE = new THREE.Vector3(0.52, 0.34, 0.78).normalize();

const VERTEX_SHADER = /* glsl */ `
  attribute vec3 aPosTarget;
  attribute float aPhaseStart;
  attribute float aPhaseTarget;
  attribute float aWeightStart;
  attribute float aWeightTarget;

  uniform float uMorph;
  uniform float uPointScale;
  uniform float uSliceAmount;
  uniform float uSliceBound;
  uniform vec3 uSliceNormal;
  uniform float uCurrentEnabled;
  uniform float uCurrentPhase;
  uniform float uQuantumM;
  uniform float uPixelRatio;

  varying float vPhase;
  varying float vWeight;
  varying float vSliceBoost;

  void main() {
    vec3 pos = mix(position, aPosTarget, uMorph);
    float phase = mix(aPhaseStart, aPhaseTarget, uMorph);
    float weight = mix(aWeightStart, aWeightTarget, uMorph);

    // Optional azimuthal probability current flow for complex L_z eigenstates (m != 0).
    // Preserves stationary |ψ|² distribution while advancing phase around physics +z (+Y scene).
    if (uCurrentEnabled > 0.5 && abs(uQuantumM) > 0.5) {
      float rhoPerp = length(pos.xz);
      float angularRate = sign(uQuantumM) * clamp(1.35 / (rhoPerp * rhoPerp + 0.55), 0.12, 2.2);
      float angle = uCurrentPhase * angularRate;
      float c = cos(angle);
      float s = sin(angle);
      // Right-handed rotation around +Y (physics +z)
      pos = vec3(pos.x * c + pos.z * s, pos.y, -pos.x * s + pos.z * c);
    }

    float visible = 1.0;
    float sliceBoost = 1.0;
    if (uSliceAmount > 0.005) {
      float proj = dot(pos, uSliceNormal);
      float boundMax = uSliceBound * 1.25;
      float halfMin = max(0.45, uSliceBound * 0.075);
      float frontCut = boundMax;
      float backCut = -boundMax;

      if (uSliceAmount <= 0.5) {
        // 0% -> 50%: sweep front clipping plane smoothly from outside to nucleus (exact hemisphere cutaway)
        float t = uSliceAmount * 2.0;
        frontCut = mix(boundMax, 0.0, t);
        backCut = -boundMax;
        sliceBoost = 1.0 + 0.25 * t;
      } else {
        // 50% -> 100%: smoothly narrow into a thin central slab centered on nucleus
        float t = (uSliceAmount - 0.5) * 2.0;
        frontCut = mix(0.0, halfMin, t);
        backCut = mix(-boundMax, -halfMin, t);
        sliceBoost = 1.25 + 1.05 * t;
      }

      if (proj > frontCut || proj < backCut) {
        visible = 0.0;
      }
    }

    vPhase = phase;
    vWeight = weight;
    vSliceBoost = sliceBoost;

    if (visible < 0.5) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      return;
    }

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float dist = max(1.2, -mvPosition.z);
    float rawSize = uPointScale * uPixelRatio * (0.72 + 0.58 * weight) * mix(1.0, 1.28, sliceBoost - 1.0) / dist;
    gl_PointSize = clamp(rawSize, 1.4, 16.0 * uPixelRatio);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorPos;
  uniform vec3 uColorNeg;
  uniform float uOpacity;

  varying float vPhase;
  varying float vWeight;
  varying float vSliceBoost;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float r2 = dot(uv, uv);
    if (r2 > 0.25) discard;

    float core = exp(-r2 * 30.0);
    float halo = exp(-r2 * 9.5) * 0.55;
    float intensity = core + halo;

    vec3 baseColor = mix(uColorNeg, uColorPos, smoothstep(-0.2, 0.2, vPhase));
    vec3 finalColor = mix(baseColor, vec3(1.0), core * 0.30);

    float alpha = intensity * uOpacity * vWeight * vSliceBoost;
    if (alpha < 0.004) discard;

    gl_FragColor = vec4(finalColor * alpha, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function makeAxisLabelSprite(text, colorHex) {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.font = '600 32px "JetBrains Mono", ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colorHex;
  ctx.globalAlpha = 0.48;
  ctx.fillText(text, size / 2, size / 2);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    opacity: 0.7
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.8, 0.8, 1);
  return sprite;
}

function makeAuraTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(255, 244, 246, 1.0)');
  grad.addColorStop(0.18, 'rgba(244, 63, 94, 0.78)');
  grad.addColorStop(0.5, 'rgba(244, 63, 94, 0.18)');
  grad.addColorStop(1.0, 'rgba(244, 63, 94, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createQuantumScene(canvas, callbacks = {}) {
  const prefersReducedMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isTouchDevice =
    window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: 'high-performance',
    alpha: false
  });

  const dpr = Math.min(window.devicePixelRatio || 1, isTouchDevice ? 1.75 : 2);
  renderer.setPixelRatio(dpr);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = COLOR_BG;

  const width = Math.max(1, canvas.clientWidth || window.innerWidth);
  const height = Math.max(1, canvas.clientHeight || window.innerHeight);
  renderer.setSize(width, height, false);

  const camera = new THREE.PerspectiveCamera(44, width / height, 0.05, 600);
  camera.position.copy(CAM_DIR_OBLIQUE).multiplyScalar(22);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.enablePan = false;
  controls.minDistance = 2.2;
  controls.maxDistance = 140;
  controls.rotateSpeed = 0.72;
  controls.zoomSpeed = 0.85;

  // Cancel automatic distance easing when user grabs or pinches
  let camDistanceGoal = null;
  controls.addEventListener('start', () => {
    camDistanceGoal = null;
  });

  // Mobile-tuned half-res bloom with safe direct render fallback
  let composer = null;
  let bloomPass = null;
  let useComposer = false;

  const supportsBloom =
    renderer.capabilities.isWebGL2 &&
    Boolean(renderer.extensions.get('EXT_color_buffer_half_float') || renderer.extensions.get('EXT_color_buffer_float'));

  if (supportsBloom) {
    try {
      const target = new THREE.WebGLRenderTarget(
        Math.max(1, Math.floor(width * dpr)),
        Math.max(1, Math.floor(height * dpr)),
        { type: THREE.HalfFloatType }
      );
      composer = new EffectComposer(renderer, target);
      composer.setPixelRatio(dpr);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5))),
        isTouchDevice ? 0.48 : 0.56,
        0.42,
        0.24
      );
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
      composer.setSize(width, height);
      useComposer = true;
    } catch {
      composer = null;
      bloomPass = null;
      useComposer = false;
    }
  }

  // --- Nucleus ---
  const nucleusGroup = new THREE.Group();
  const nucleusCore = new THREE.Mesh(
    new THREE.SphereGeometry(1, 20, 14),
    new THREE.MeshBasicMaterial({ color: 0xffe4e6 })
  );
  const auraTex = makeAuraTexture();
  const nucleusAura = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: auraTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.58
    })
  );
  nucleusAura.scale.set(3.2, 3.2, 1);
  nucleusGroup.add(nucleusCore, nucleusAura);
  scene.add(nucleusGroup);

  // --- Physics Coordinate Axes (+Y scene = +z physics) ---
  const axesGroup = new THREE.Group();
  const axisLen = 1.0;
  const xLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-axisLen, 0, 0),
      new THREE.Vector3(axisLen, 0, 0)
    ]),
    new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.16 })
  );
  const yLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, -axisLen),
      new THREE.Vector3(0, 0, axisLen)
    ]),
    new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.16 })
  );
  const zLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -axisLen, 0),
      new THREE.Vector3(0, axisLen, 0)
    ]),
    new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.24 })
  );
  axesGroup.add(xLine, yLine, zLine);

  const labelX = makeAxisLabelSprite('x', '#cbd5e1');
  const labelY = makeAxisLabelSprite('y', '#cbd5e1');
  const labelZ = makeAxisLabelSprite('z', '#38bdf8');
  scene.add(axesGroup, labelX, labelY, labelZ);

  // --- Cross-Section Guide Ring ---
  const sliceRingPts = [];
  for (let i = 0; i <= 96; i += 1) {
    const a = (i / 96) * Math.PI * 2;
    sliceRingPts.push(new THREE.Vector3(Math.cos(a), Math.sin(a), 0));
  }
  const sliceRingMat = new THREE.LineBasicMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.0
  });
  const sliceRing = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(sliceRingPts),
    sliceRingMat
  );
  sliceRing.visible = false;
  scene.add(sliceRing);

  // --- Quantum Probability Cloud (30,000 particles) ---
  const particleCount = DEFAULT_PARTICLE_COUNT;
  const posStartArr = new Float32Array(particleCount * 3);
  const posTargetArr = new Float32Array(particleCount * 3);
  const phaseStartArr = new Float32Array(particleCount);
  const phaseTargetArr = new Float32Array(particleCount);
  const weightStartArr = new Float32Array(particleCount);
  const weightTargetArr = new Float32Array(particleCount);

  const cloudGeo = new THREE.BufferGeometry();
  const attrPosStart = new THREE.BufferAttribute(posStartArr, 3);
  const attrPosTarget = new THREE.BufferAttribute(posTargetArr, 3);
  const attrPhaseStart = new THREE.BufferAttribute(phaseStartArr, 1);
  const attrPhaseTarget = new THREE.BufferAttribute(phaseTargetArr, 1);
  const attrWeightStart = new THREE.BufferAttribute(weightStartArr, 1);
  const attrWeightTarget = new THREE.BufferAttribute(weightTargetArr, 1);

  cloudGeo.setAttribute('position', attrPosStart);
  cloudGeo.setAttribute('aPosTarget', attrPosTarget);
  cloudGeo.setAttribute('aPhaseStart', attrPhaseStart);
  cloudGeo.setAttribute('aPhaseTarget', attrPhaseTarget);
  cloudGeo.setAttribute('aWeightStart', attrWeightStart);
  cloudGeo.setAttribute('aWeightTarget', attrWeightTarget);

  const cloudMat = new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms: {
      uMorph: { value: 1.0 },
      uPointScale: { value: 120.0 },
      uPixelRatio: { value: dpr },
      uSliceAmount: { value: 0.0 },
      uSliceBound: { value: 12.0 },
      uSliceNormal: { value: new THREE.Vector3(0, 0, 1) },
      uCurrentEnabled: { value: 0.0 },
      uCurrentPhase: { value: 0.0 },
      uQuantumM: { value: 0.0 },
      uColorPos: { value: COLOR_POS.clone() },
      uColorNeg: { value: COLOR_NEG.clone() },
      uOpacity: { value: 0.24 }
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });

  const quantumPoints = new THREE.Points(cloudGeo, cloudMat);
  quantumPoints.frustumCulled = false;
  scene.add(quantumPoints);

  // --- Simplified Bohr Model Comparison Group ---
  const bohrGroup = new THREE.Group();
  bohrGroup.visible = false;
  const bohrRings = [];
  const bohrRingMats = [];

  for (let level = 1; level <= 4; level += 1) {
    const radius = level * level; // exact Bohr r_n = n² a₀
    const pts = [];
    const segs = 128;
    for (let i = 0; i <= segs; i += 1) {
      const a = (i / segs) * Math.PI * 2;
      pts.push(new THREE.Vector3(radius * Math.cos(a), 0, -radius * Math.sin(a)));
    }
    const mat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.2
    });
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat);
    bohrGroup.add(line);
    bohrRings.push(line);
    bohrRingMats.push(mat);
  }

  const electronMesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 20, 14),
    new THREE.MeshBasicMaterial({ color: 0xe0f2fe })
  );
  const electronGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: auraTex,
      color: 0x38bdf8,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.95
    })
  );
  electronGlow.scale.set(5.2, 5.2, 1);
  electronMesh.add(electronGlow);
  bohrGroup.add(electronMesh);

  // Tapered classical orbital trail
  const trailSegs = 40;
  const trailPos = new Float32Array((trailSegs + 1) * 3);
  const trailColors = new Float32Array((trailSegs + 1) * 3);
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(trailColors, 3));
  const trailMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending
  });
  const trailLine = new THREE.Line(trailGeo, trailMat);
  bohrGroup.add(trailLine);
  scene.add(bohrGroup);

  // --- Simulation State ---
  const state = {
    n: 2,
    l: 1,
    m: 0,
    mode: 'quantum', // 'quantum' | 'bohr'
    slice: 0.0,
    currentEnabled: false,
    paused: prefersReducedMotion,
    visualRadiusA0: 10.0,
    verticalOffsetFraction: 0.0
  };

  let morphElapsed = MORPH_DURATION_SEC;
  let morphActive = false;
  let modeBlend = 0.0; // 0 = quantum, 1 = bohr
  let bohrAngle = 0.4;
  let currentPhase = 0.0;
  let baseQuantumOpacity = 0.24;
  let activeMetrics = null;
  let currentCloud = null;

  // FPS measurement
  let frameCounter = 0;
  let fpsTimer = 0;
  let lastFps = 60;
  const tempNormal = new THREE.Vector3();

  function tuneCloudVisuals(n, l, visualRadius) {
    // Keep dense 1s crisp without blowing out; brighten diffuse 3d/4f outer shells
    const pointScaleTable = { 1: 95, 2: 148, 3: 215, 4: 290 };
    const opacityTable = { 1: 0.145, 2: 0.205, 3: 0.245, 4: 0.285 };
    cloudMat.uniforms.uPointScale.value = pointScaleTable[n] ?? 180;
    baseQuantumOpacity = opacityTable[n] ?? 0.22;
    if (l === 0 && n >= 2) {
      // Slightly soften s-shell core so radial node gap reads sharply
      baseQuantumOpacity *= 0.86;
    }
    cloudMat.uniforms.uSliceBound.value = visualRadius;
    const axLen = Math.max(4.0, visualRadius * 0.96);
    axesGroup.scale.setScalar(axLen);
    labelX.position.set(axLen * 0.95, 0, 0);
    labelY.position.set(0, 0, -axLen * 0.95);
    labelZ.position.set(0, axLen * 0.95, 0);
    const labelScale = Math.max(0.55, axLen * 0.045);
    labelX.scale.set(labelScale, labelScale, 1);
    labelY.scale.set(labelScale, labelScale, 1);
    labelZ.scale.set(labelScale, labelScale, 1);
  }

  function computeRecommendedDistance() {
    const aspect = camera.aspect;
    const aspectBoost = aspect < 0.85 ? 1.0 / Math.max(0.52, aspect) : 1.0;
    if (state.mode === 'bohr') {
      const targetR = Math.max(state.n * state.n, 5.0);
      return Math.min(115, Math.max(14.0, targetR * 2.55 * aspectBoost));
    }
    return Math.min(130, Math.max(9.0, state.visualRadiusA0 * 2.35 * aspectBoost));
  }

  function getDesiredTargetY(dist) {
    return -state.verticalOffsetFraction * dist * 0.24;
  }

  function applyVerticalOffset() {
    const dist = camDistanceGoal ?? camera.position.distanceTo(controls.target);
    controls.target.set(0, getDesiredTargetY(dist), 0);
  }

  function snapshotCurrentCloudIntoStart() {
    const t = morphActive ? easeInOutCubic(Math.min(1, morphElapsed / MORPH_DURATION_SEC)) : 1.0;
    const invT = 1.0 - t;
    for (let i = 0; i < particleCount * 3; i += 1) {
      posStartArr[i] = posStartArr[i] * invT + posTargetArr[i] * t;
    }
    for (let i = 0; i < particleCount; i += 1) {
      phaseStartArr[i] = phaseStartArr[i] * invT + phaseTargetArr[i] * t;
      weightStartArr[i] = weightStartArr[i] * invT + weightTargetArr[i] * t;
    }
    attrPosStart.needsUpdate = true;
    attrPhaseStart.needsUpdate = true;
    attrWeightStart.needsUpdate = true;
  }

  function setOrbital(n, l, m, options = {}) {
    const complexMode = Boolean(state.currentEnabled && m !== 0);
    const cloud = sampleOrbitalCloud(n, l, m, { count: particleCount, complexMode });
    const prevN = state.n;

    state.n = n;
    state.l = l;
    state.m = m;
    state.visualRadiusA0 = cloud.visualRadiusA0;
    currentCloud = cloud;
    activeMetrics = getOrbitalMetrics(n, l, m, complexMode);

    if (options.instant || prefersReducedMotion) {
      posStartArr.set(cloud.positions);
      posTargetArr.set(cloud.positions);
      phaseStartArr.set(cloud.phases);
      phaseTargetArr.set(cloud.phases);
      weightStartArr.set(cloud.weights);
      weightTargetArr.set(cloud.weights);
      attrPosStart.needsUpdate = true;
      attrPosTarget.needsUpdate = true;
      attrPhaseStart.needsUpdate = true;
      attrPhaseTarget.needsUpdate = true;
      attrWeightStart.needsUpdate = true;
      attrWeightTarget.needsUpdate = true;
      cloudMat.uniforms.uMorph.value = 1.0;
      morphActive = false;
      morphElapsed = MORPH_DURATION_SEC;
    } else {
      snapshotCurrentCloudIntoStart();
      posTargetArr.set(cloud.positions);
      phaseTargetArr.set(cloud.phases);
      weightTargetArr.set(cloud.weights);
      attrPosTarget.needsUpdate = true;
      attrPhaseTarget.needsUpdate = true;
      attrWeightTarget.needsUpdate = true;
      cloudMat.uniforms.uMorph.value = 0.0;
      morphActive = true;
      morphElapsed = 0.0;
    }

    cloudMat.uniforms.uQuantumM.value = m;
    cloudMat.uniforms.uCurrentEnabled.value = complexMode ? 1.0 : 0.0;
    tuneCloudVisuals(n, l, cloud.visualRadiusA0);

    // Update Bohr ring highlighting
    for (let i = 0; i < bohrRingMats.length; i += 1) {
      const active = i + 1 === n;
      bohrRingMats[i].opacity = active ? 0.92 : 0.2;
      bohrRingMats[i].color.setHex(active ? 0x38bdf8 : 0x64748b);
    }

    if (options.instant || options.reframe || prevN !== n) {
      const targetDist = computeRecommendedDistance();
      if (options.instant) {
        applyVerticalOffset();
        camera.position.copy(controls.target).addScaledVector(CAM_DIR_OBLIQUE, targetDist);
        camDistanceGoal = null;
      } else {
        camDistanceGoal = targetDist;
      }
    }

    return activeMetrics;
  }

  function setMode(mode) {
    if (mode !== 'quantum' && mode !== 'bohr') return;
    state.mode = mode;
    camDistanceGoal = computeRecommendedDistance();
    // Adjust camera inclination subtly on Bohr to clearly show concentric rings
    if (mode === 'bohr') {
      bohrGroup.visible = true;
    }
  }

  function setSlice(sliceValue) {
    state.slice = Math.max(0, Math.min(1, sliceValue));
    cloudMat.uniforms.uSliceAmount.value = state.slice;
    sliceRing.visible = state.slice > 0.02 && state.mode === 'quantum';
    sliceRingMat.opacity = state.slice > 0.02 ? Math.min(0.32, 0.14 + state.slice * 0.18) : 0.0;
  }

  function setCurrentEnabled(enabled) {
    state.currentEnabled = Boolean(enabled);
    if (state.m === 0) {
      cloudMat.uniforms.uCurrentEnabled.value = 0.0;
    }
    return setOrbital(state.n, state.l, state.m, { reframe: false });
  }

  function setPaused(paused) {
    state.paused = Boolean(paused);
  }

  function setVerticalOffsetFraction(fraction) {
    state.verticalOffsetFraction = Math.max(-0.25, Math.min(0.35, fraction));
    applyVerticalOffset();
  }

  function resetCamera() {
    applyVerticalOffset();
    const targetDist = computeRecommendedDistance();
    camera.position.copy(controls.target).addScaledVector(CAM_DIR_OBLIQUE, targetDist);
    camDistanceGoal = null;
    controls.update();
  }

  function updateBohrTrail(radius) {
    const posAttr = trailGeo.getAttribute('position');
    const colAttr = trailGeo.getAttribute('color');
    const arcSpan = 1.05; // ~60 degrees
    for (let i = 0; i <= trailSegs; i += 1) {
      const f = i / trailSegs; // 0 = tail, 1 = electron head
      const a = bohrAngle - (1 - f) * arcSpan;
      posAttr.setXYZ(i, radius * Math.cos(a), 0, -radius * Math.sin(a));
      const c = Math.pow(f, 1.8);
      colAttr.setXYZ(i, 0.14 * c, 0.72 * c, 0.98 * c);
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    electronMesh.position.set(radius * Math.cos(bohrAngle), 0, -radius * Math.sin(bohrAngle));
    const eSize = Math.max(0.18, radius * 0.042 + 0.12);
    electronMesh.scale.setScalar(eSize);
  }

  function getWorldPerPixelAtOrigin() {
    const dist = camera.position.distanceTo(controls.target);
    const vFovRad = (camera.fov * Math.PI) / 180;
    const worldHeight = 2 * dist * Math.tan(vFovRad / 2);
    return worldHeight / Math.max(1, canvas.clientHeight || window.innerHeight);
  }

  function computeScaleBar() {
    const wpp = getWorldPerPixelAtOrigin();
    const targetWorld = wpp * 74; // ~74 CSS px bar
    const niceSteps = [1, 2, 5, 10, 20, 50];
    let bestA0 = 1;
    for (const step of niceSteps) {
      if (step <= targetWorld * 1.35) bestA0 = step;
    }
    const px = Math.min(120, Math.max(36, bestA0 / Math.max(1e-6, wpp)));
    return {
      a0: bestA0,
      angstrom: bestA0 * BOHR_RADIUS_ANGSTROM,
      widthPx: Math.round(px)
    };
  }

  // Initialize default orbital (2p_z looks iconic and shows + / - lobes immediately)
  setOrbital(2, 1, 0, { instant: true });
  updateBohrTrail(state.n * state.n);

  const timer = new THREE.Timer();
  timer.connect(document);

  let disposed = false;
  let lastScaleNotify = 0;

  function renderFrame() {
    if (disposed) return;
    timer.update();
    const rawDt = timer.getDelta();
    const dt = Math.min(rawDt, 0.05); // clamp dt per code-physics-simulator

    // Morph animation
    if (morphActive) {
      morphElapsed += dt;
      const p = Math.min(1, morphElapsed / MORPH_DURATION_SEC);
      cloudMat.uniforms.uMorph.value = easeInOutCubic(p);
      if (p >= 1) morphActive = false;
    }

    // Mode crossfade (quantum <-> bohr)
    const targetBlend = state.mode === 'bohr' ? 1.0 : 0.0;
    const blendLerp = Math.min(1, dt * 8.0);
    modeBlend += (targetBlend - modeBlend) * blendLerp;
    if (Math.abs(targetBlend - modeBlend) < 0.005) modeBlend = targetBlend;

    const qVis = 1.0 - modeBlend;
    quantumPoints.visible = qVis > 0.01;
    cloudMat.uniforms.uOpacity.value = baseQuantumOpacity * qVis;
    bohrGroup.visible = modeBlend > 0.01;
    if (bohrGroup.visible) {
      for (let i = 0; i < bohrRingMats.length; i += 1) {
        const active = i + 1 === state.n;
        bohrRingMats[i].opacity = (active ? 0.92 : 0.2) * modeBlend;
      }
      trailMat.opacity = 0.85 * modeBlend;
      electronMesh.visible = true;
      electronGlow.material.opacity = 0.92 * modeBlend;
    }

    // Advance physics time (clamped dt) when playing
    if (!state.paused) {
      if (state.currentEnabled && state.m !== 0 && state.mode === 'quantum') {
        currentPhase += dt * 1.15;
        cloudMat.uniforms.uCurrentPhase.value = currentPhase;
      }
      // Exact Bohr angular speed scaling: ω_n ∝ 1/n³
      const omegaBohr = 2.6 / Math.pow(state.n, 3);
      bohrAngle += omegaBohr * dt;
    }
    updateBohrTrail(state.n * state.n);

    // Smooth camera distance & vertical framing easing on orbital level change
    if (camDistanceGoal !== null) {
      const offset = camera.position.clone().sub(controls.target);
      const currDist = offset.length();
      const nextDist = currDist + (camDistanceGoal - currDist) * Math.min(1, dt * 6.0);
      const desiredY = getDesiredTargetY(nextDist);
      controls.target.y += (desiredY - controls.target.y) * Math.min(1, dt * 6.0);
      offset.setLength(nextDist);
      camera.position.copy(controls.target).add(offset);
      if (Math.abs(nextDist - camDistanceGoal) < 0.08 && Math.abs(controls.target.y - desiredY) < 0.05) {
        controls.target.y = desiredY;
        camDistanceGoal = null;
      }
    }

    controls.update(dt);

    // Keep slice normal camera-aligned so user looks directly into the cross-section
    tempNormal.copy(camera.position).sub(controls.target).normalize();
    cloudMat.uniforms.uSliceNormal.value.copy(tempNormal);
    sliceRing.visible = state.slice > 0.02 && qVis > 0.2;
    if (sliceRing.visible) {
      sliceRing.lookAt(camera.position);
      sliceRing.scale.setScalar(Math.max(2.0, state.visualRadiusA0 * 0.98));
    }

    // Keep proton nucleus crisp and subtle so nodal planes and inner s-shells stay clear
    const camDist = camera.position.distanceTo(controls.target);
    const nucRadius = Math.max(0.06, Math.min(0.28, camDist * 0.0055));
    nucleusCore.scale.setScalar(nucRadius);
    nucleusAura.scale.set(nucRadius * 6.0, nucRadius * 6.0, 1);

    // Render with safe fallback if EffectComposer throws
    if (useComposer && composer) {
      try {
        composer.render();
      } catch {
        useComposer = false;
        renderer.render(scene, camera);
      }
    } else {
      renderer.render(scene, camera);
    }

    // Update FPS & scale bar callback throttled
    frameCounter += 1;
    fpsTimer += rawDt;
    if (fpsTimer >= 0.5) {
      lastFps = Math.round(frameCounter / fpsTimer);
      frameCounter = 0;
      fpsTimer = 0;
    }

    const nowMs = performance.now();
    if (callbacks.onScaleUpdate && nowMs - lastScaleNotify > 150) {
      lastScaleNotify = nowMs;
      callbacks.onScaleUpdate(computeScaleBar());
    }
  }

  function handleResize() {
    const w = Math.max(1, canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, canvas.clientHeight || window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const newDpr = Math.min(window.devicePixelRatio || 1, isTouchDevice ? 1.75 : 2);
    renderer.setPixelRatio(newDpr);
    renderer.setSize(w, h, false);
    cloudMat.uniforms.uPixelRatio.value = newDpr;
    if (composer) {
      composer.setPixelRatio(newDpr);
      composer.setSize(w, h);
    }
  }

  window.addEventListener('resize', handleResize);
  renderer.setAnimationLoop(renderFrame);

  function dispose() {
    disposed = true;
    renderer.setAnimationLoop(null);
    window.removeEventListener('resize', handleResize);
    controls.dispose();
    timer.dispose();
    scene.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (obj.material.map) obj.material.map.dispose();
        obj.material.dispose();
      }
    });
    auraTex.dispose();
    if (composer) composer.dispose();
    renderer.dispose();
  }

  return {
    setOrbital,
    setMode,
    setSlice,
    setCurrentEnabled,
    setPaused,
    setVerticalOffsetFraction,
    resetCamera,
    dispose,
    getScaleBar: computeScaleBar,
    getWorldPerPixelAtOrigin,
    getTelemetry() {
      return {
        ready: true,
        state: { ...state },
        metrics: activeMetrics,
        fps: lastFps,
        particleCount,
        usingBloom: useComposer,
        meanSampledRadiusA0: currentCloud ? currentCloud.meanRadiusA0 : null,
        rendererInfo: {
          calls: renderer.info.render.calls,
          points: renderer.info.render.points,
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures
        }
      };
    }
  };
}
