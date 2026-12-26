/**
 * Exact Separable Inverse-CDF Monte Carlo sampler for hydrogen |ψ_{n,l,m}(r, θ, φ)|².
 *
 * Uses deterministic Common Random Numbers (uR, uTheta, uPhi) so:
 * 1) Every orbital independently reproduces the exact analytical probability distribution
 *    without rejection-sampling lag on mobile CPUs.
 * 2) Particle morphing between orbitals maps quantile-to-quantile smoothly.
 *
 * Coordinate frame mapping (right-handed physics -> right-handed Three.js Y-up):
 *   physics (x, y, z) -> Three.js (x, z, -y) so physics +z aligns with Three.js +Y.
 */

import {
  associatedLegendre,
  getRadialCutoffA0,
  radialProbabilityDensityA0,
  radialWavefunctionA0,
  realSphericalHarmonic,
  validateQuantumNumbers
} from './hydrogen.js';

export const DEFAULT_PARTICLE_COUNT = 30000;

const RADIAL_BINS = 2048;
const POLAR_BINS = 1024;
const AZIMUTH_BINS = 1024;

const CRN_CACHE = new Map();
const CLOUD_CACHE = new Map();

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296.0;
  };
}

function getCommonRandoms(count) {
  if (CRN_CACHE.has(count)) return CRN_CACHE.get(count);
  const rng = mulberry32(0x51a7091f);
  const uR = new Float64Array(count);
  const uTheta = new Float64Array(count);
  const uPhi = new Float64Array(count);
  for (let i = 0; i < count; i += 1) {
    // Keep strictly inside (0, 1) to avoid degenerate boundary zeros
    uR[i] = 1e-7 + (1.0 - 2e-7) * rng();
    uTheta[i] = 1e-7 + (1.0 - 2e-7) * rng();
    uPhi[i] = rng();
  }
  const bundle = { uR, uTheta, uPhi };
  CRN_CACHE.set(count, bundle);
  return bundle;
}

function buildNormalizedCdf(bins, xMin, xMax, pdfFn) {
  const dx = (xMax - xMin) / bins;
  const cdf = new Float64Array(bins + 1);
  let prev = Math.max(0.0, pdfFn(xMin));
  cdf[0] = 0.0;
  for (let i = 1; i <= bins; i += 1) {
    const x = xMin + i * dx;
    const curr = Math.max(0.0, pdfFn(x));
    cdf[i] = cdf[i - 1] + 0.5 * (prev + curr) * dx;
    prev = curr;
  }
  const total = cdf[bins];
  if (!(total > 0) || !Number.isFinite(total)) {
    throw new Error(`Invalid CDF integral: ${total}`);
  }
  const invTotal = 1.0 / total;
  for (let i = 1; i < bins; i += 1) {
    cdf[i] *= invTotal;
  }
  cdf[bins] = 1.0;
  return { cdf, xMin, dx };
}

function invertCdf(table, u) {
  const { cdf, xMin, dx } = table;
  let lo = 0;
  let hi = cdf.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (cdf[mid] < u) lo = mid;
    else hi = mid;
  }
  const c0 = cdf[lo];
  const c1 = cdf[hi];
  const frac = c1 > c0 ? (u - c0) / (c1 - c0) : 0.0;
  return xMin + (lo + frac) * dx;
}

/**
 * Samples `count` 3D positions strictly proportional to |ψ_{n,l,m}|².
 * Returns packed Float32Arrays ready for direct GPU upload.
 */
export function sampleOrbitalCloud(n, l, m, options = {}) {
  validateQuantumNumbers(n, l, m);
  const count = options.count ?? DEFAULT_PARTICLE_COUNT;
  const complexMode = Boolean(options.complexMode && m !== 0);
  const cacheKey = `${n}_${l}_${m}_${complexMode ? 'c' : 'r'}_${count}`;
  if (CLOUD_CACHE.has(cacheKey)) return CLOUD_CACHE.get(cacheKey);

  const { uR, uTheta, uPhi } = getCommonRandoms(count);
  const rCut = getRadialCutoffA0(n);
  const absM = Math.abs(m);

  const radialTable = buildNormalizedCdf(
    RADIAL_BINS,
    0.0,
    rCut,
    (r) => radialProbabilityDensityA0(n, l, r)
  );

  const polarTable = buildNormalizedCdf(
    POLAR_BINS,
    -1.0,
    1.0,
    (u) => {
      const p = associatedLegendre(l, absM, u);
      return p * p;
    }
  );

  const azimuthTable =
    complexMode || m === 0
      ? null
      : buildNormalizedCdf(
          AZIMUTH_BINS,
          0.0,
          2.0 * Math.PI,
          (phi) => {
            const val = m > 0 ? Math.cos(m * phi) : Math.sin(absM * phi);
            return val * val;
          }
        );

  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const weights = new Float32Array(count);
  const radii = new Float32Array(count);
  const ampScratch = new Float32Array(count);

  let rSum = 0.0;
  let posCount = 0;
  let negCount = 0;

  for (let i = 0; i < count; i += 1) {
    const r = invertCdf(radialTable, uR[i]); // {a₀}
    const cosT = Math.max(-1.0, Math.min(1.0, invertCdf(polarTable, uTheta[i]))); // {1}
    const sinT = Math.sqrt(Math.max(0.0, 1.0 - cosT * cosT)); // {1}
    const theta = Math.acos(cosT); // {rad}
    const phi = azimuthTable ? invertCdf(azimuthTable, uPhi[i]) : 2.0 * Math.PI * uPhi[i]; // {rad}

    const cosP = Math.cos(phi);
    const sinP = Math.sin(phi);

    // Right-handed mapping: physics +z -> Three.js +Y, physics +y -> Three.js -Z
    const i3 = i * 3;
    positions[i3] = r * sinT * cosP;
    positions[i3 + 1] = r * cosT;
    positions[i3 + 2] = -r * sinT * sinP;
    radii[i] = r;
    rSum += r;

    let psi;
    if (complexMode) {
      // Complex L_z eigenstate: |ψ|² is axisymmetric; phase reflects Re(ψ) ∝ R·P·cos(|m|φ)
      psi =
        radialWavefunctionA0(n, l, r) *
        associatedLegendre(l, absM, cosT) *
        Math.cos(absM * phi);
    } else {
      psi = radialWavefunctionA0(n, l, r) * realSphericalHarmonic(l, m, theta, phi);
    }

    const sign = psi >= 0 ? 1.0 : -1.0;
    phases[i] = sign;
    if (sign > 0) posCount += 1;
    else negCount += 1;
    ampScratch[i] = Math.abs(psi);
  }

  // Estimate 95th percentile amplitude & 98th percentile radius using a lightweight copy/sort
  // Subsample stride for speed on mobile (still statistically exact across 30k points)
  const sampleSize = Math.min(count, 3000);
  const stride = Math.max(1, Math.floor(count / sampleSize));
  const subAmps = new Float32Array(Math.ceil(count / stride));
  const subRadii = new Float32Array(Math.ceil(count / stride));
  let s = 0;
  for (let i = 0; i < count; i += stride) {
    subAmps[s] = ampScratch[i];
    subRadii[s] = radii[i];
    s += 1;
  }
  const ampSorted = subAmps.subarray(0, s).sort();
  const radSorted = subRadii.subarray(0, s).sort();
  const psi95 = Math.max(1e-12, ampSorted[Math.floor(s * 0.95)]);
  const visualRadiusA0 = Math.max(2.6, radSorted[Math.floor(s * 0.985)]);

  for (let i = 0; i < count; i += 1) {
    // Power-compressed amplitude keeps outer radial shells (2s/3s/4s) clearly legible
    const ratio = Math.min(1.8, ampScratch[i] / psi95);
    weights[i] = Math.min(1.0, Math.max(0.42, 0.42 + 0.58 * Math.pow(ratio, 0.35)));
  }

  const result = {
    count,
    n,
    l,
    m,
    complexMode,
    positions,
    phases,
    weights,
    meanRadiusA0: rSum / count,
    visualRadiusA0,
    positiveFraction: posCount / count,
    negativeFraction: negCount / count
  };

  CLOUD_CACHE.set(cacheKey, result);
  return result;
}
