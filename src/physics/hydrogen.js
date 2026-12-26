/**
 * Exact non-relativistic hydrogen atom wavefunctions ψ_{n,l,m}(r, θ, φ)
 * in atomic length units (r in Bohr radii a₀) and explicit Ångström conversions.
 *
 * Conventions:
 * - Generalized Laguerre polynomials L_k^(α)(x) via Abramowitz & Stegun / SciPy recurrence.
 * - Associated Legendre polynomials P_l^|m|(cos θ) with Condon-Shortley phase (-1)^m.
 * - Real spherical harmonics Y_{l,m}(θ, φ) normalized over the unit sphere (∫∫ |Y|² dΩ = 1).
 *
 * Dimensional annotations:
 * - rA0: {a₀} (dimensionless multiple of Bohr radius a₀)
 * - rAngstrom: {Å}
 * - theta, phi: {rad}
 * - R_{n,l}(rA0): {a₀^-3/2}
 * - Y_{l,m}(theta, phi): {1}
 * - ψ_{n,l,m}: {a₀^-3/2} (or {Å^-3/2} via Angstrom helper)
 */

import {
  BOHR_RADIUS_ANGSTROM,
  HBAR_SI,
  RYDBERG_ENERGY_EV
} from './constants.js';

const FACTORIALS = new Float64Array(21);
FACTORIALS[0] = 1;
for (let i = 1; i <= 20; i += 1) {
  FACTORIALS[i] = FACTORIALS[i - 1] * i;
}

const METRICS_CACHE = new Map();

/**
 * Exact factorial k! for integer 0 <= k <= 20. {1}
 */
export function factorial(k) {
  if (!Number.isInteger(k) || k < 0 || k > 20) {
    throw new RangeError(`factorial(${k}) out of supported range [0, 20]`);
  }
  return FACTORIALS[k];
}

/**
 * Validates quantum numbers (n, l, m) for 1 <= n <= 4.
 */
export function validateQuantumNumbers(n, l, m) {
  if (!Number.isInteger(n) || n < 1 || n > 4) {
    throw new RangeError(`Invalid principal quantum number n=${n}; expected integer 1..4`);
  }
  if (!Number.isInteger(l) || l < 0 || l >= n) {
    throw new RangeError(`Invalid orbital quantum number l=${l} for n=${n}; expected 0..${n - 1}`);
  }
  if (!Number.isInteger(m) || m < -l || m > l) {
    throw new RangeError(`Invalid magnetic quantum number m=${m} for l=${l}; expected ${-l}..${l}`);
  }
}

/**
 * Generalized (Associated) Laguerre polynomial L_k^(α)(x). {1}
 * Satisfies orthogonality ∫_0^∞ x^α e^(-x) [L_k^(α)(x)]² dx = (k+α)!/k!
 */
export function associatedLaguerre(k, alpha, x) {
  if (k === 0) return 1.0;
  let L0 = 1.0;
  let L1 = 1.0 + alpha - x;
  if (k === 1) return L1;
  for (let j = 1; j < k; j += 1) {
    const next = ((2 * j + 1 + alpha - x) * L1 - (j + alpha) * L0) / (j + 1);
    L0 = L1;
    L1 = next;
  }
  return L1;
}

/**
 * Associated Legendre polynomial P_l^|m|(x) for x = cos(θ) ∈ [-1, 1]
 * with Condon-Shortley phase factor (-1)^|m|. {1}
 */
export function associatedLegendre(l, absM, x) {
  const clampedX = Math.max(-1.0, Math.min(1.0, x));
  let pmm = 1.0;
  if (absM > 0) {
    const somx2 = Math.sqrt(Math.max(0.0, (1.0 - clampedX) * (1.0 + clampedX)));
    let fact = 1.0;
    for (let i = 1; i <= absM; i += 1) {
      pmm *= -fact * somx2;
      fact += 2.0;
    }
  }
  if (l === absM) return pmm;
  let pmmp1 = clampedX * (2 * absM + 1) * pmm;
  if (l === absM + 1) return pmmp1;
  let pll = 0.0;
  for (let j = absM + 2; j <= l; j += 1) {
    pll = ((2 * j - 1) * clampedX * pmmp1 - (j + absM - 1) * pmm) / (j - absM);
    pmm = pmmp1;
    pmmp1 = pll;
  }
  return pll;
}

/**
 * Radial wavefunction R_{n,l}(r) in units of {a₀^-3/2} for r in {a₀}.
 */
export function radialWavefunctionA0(n, l, rA0) {
  if (rA0 < 0) return 0.0;
  const rho = (2.0 * rA0) / n; // {1}
  const k = n - l - 1;
  const alpha = 2 * l + 1;
  const norm = Math.sqrt(
    Math.pow(2.0 / n, 3) * (factorial(k) / (2.0 * n * factorial(n + l)))
  ); // {a₀^-3/2}
  const lag = associatedLaguerre(k, alpha, rho); // {1}
  const rhoPow = l === 0 ? 1.0 : Math.pow(rho, l); // avoids 0^0 edge case
  return norm * Math.exp(-0.5 * rho) * rhoPow * lag;
}

/**
 * Radial wavefunction R_{n,l}(r) in units of {Å^-3/2} for r in {Å}.
 */
export function radialWavefunctionAngstrom(n, l, rAngstrom) {
  return radialWavefunctionA0(n, l, rAngstrom / BOHR_RADIUS_ANGSTROM) /
    Math.pow(BOHR_RADIUS_ANGSTROM, 1.5);
}

/**
 * Radial probability density P_{n,l}(r) = r² |R_{n,l}(r)|² in {a₀^-1}.
 */
export function radialProbabilityDensityA0(n, l, rA0) {
  const R = radialWavefunctionA0(n, l, rA0);
  return rA0 * rA0 * R * R;
}

/**
 * Normalization constant K_l^|m| for spherical harmonics. {1}
 */
export function sphericalHarmonicNorm(l, absM) {
  return Math.sqrt(
    ((2 * l + 1) / (4.0 * Math.PI)) * (factorial(l - absM) / factorial(l + absM))
  );
}

/**
 * Real spherical harmonic Y_{l,m}^{real}(θ, φ). {1}
 * - m > 0: √2 · K · P_l^m(cos θ) · cos(m φ)
 * - m = 0: K · P_l^0(cos θ)
 * - m < 0: √2 · K · P_l^|m|(cos θ) · sin(|m| φ)
 */
export function realSphericalHarmonic(l, m, theta, phi) {
  const absM = Math.abs(m);
  const K = sphericalHarmonicNorm(l, absM);
  const P = associatedLegendre(l, absM, Math.cos(theta));
  if (m === 0) return K * P;
  if (m > 0) return Math.SQRT2 * K * P * Math.cos(m * phi);
  return Math.SQRT2 * K * P * Math.sin(absM * phi);
}

/**
 * Full real hydrogen wavefunction ψ_{n,l,m}(r, θ, φ) in {a₀^-3/2}.
 */
export function wavefunctionRealA0(n, l, m, rA0, theta, phi) {
  return radialWavefunctionA0(n, l, rA0) * realSphericalHarmonic(l, m, theta, phi);
}

/**
 * Conservative radial cutoff in {a₀} where residual tail probability < 1e-6.
 * n=1 -> 17, n=2 -> 40, n=3 -> 69, n=4 -> 104 a₀.
 */
export function getRadialCutoffA0(n) {
  return Math.max(14.0, 3.0 * n * n + 14.0 * n);
}

/**
 * Exact radial normalization ∫_0^{rCut} r² R_{n,l}(r)² dr via composite Simpson's rule. {1}
 */
export function computeRadialNormalization(n, l, steps = 2000) {
  const N = steps % 2 === 0 ? steps : steps + 1;
  const rCut = getRadialCutoffA0(n);
  const h = rCut / N;
  let sum = radialProbabilityDensityA0(n, l, 0) + radialProbabilityDensityA0(n, l, rCut);
  for (let i = 1; i < N; i += 1) {
    const r = i * h;
    sum += (i % 2 === 0 ? 2.0 : 4.0) * radialProbabilityDensityA0(n, l, r);
  }
  return (h / 3.0) * sum;
}

/**
 * Exact angular normalization ∫_0^{2π} ∫_{-1}^{1} |Y_{l,m}^{real}|² du dφ via Simpson's rule. {1}
 */
export function computeAngularNormalization(l, m, uSteps = 200, phiSteps = 200) {
  const Nu = uSteps % 2 === 0 ? uSteps : uSteps + 1;
  const Np = phiSteps % 2 === 0 ? phiSteps : phiSteps + 1;
  const absM = Math.abs(m);
  const K = sphericalHarmonicNorm(l, absM);

  const hu = 2.0 / Nu;
  let uSum = 0.0;
  for (let i = 0; i <= Nu; i += 1) {
    const u = -1.0 + i * hu;
    const p = associatedLegendre(l, absM, u);
    const w = i === 0 || i === Nu ? 1.0 : i % 2 === 0 ? 2.0 : 4.0;
    uSum += w * p * p;
  }
  const intU = (hu / 3.0) * uSum;

  const hp = (2.0 * Math.PI) / Np;
  let pSum = 0.0;
  for (let j = 0; j <= Np; j += 1) {
    const phi = j * hp;
    let az;
    if (m === 0) az = 1.0;
    else if (m > 0) az = 2.0 * Math.cos(m * phi) * Math.cos(m * phi);
    else az = 2.0 * Math.sin(absM * phi) * Math.sin(absM * phi);
    const w = j === 0 || j === Np ? 1.0 : j % 2 === 0 ? 2.0 : 4.0;
    pSum += w * az;
  }
  const intPhi = (hp / 3.0) * pSum;

  return K * K * intU * intPhi;
}

/**
 * Numerically finds the global maximum (most probable radius) r_max of r² R_{n,l}(r)²
 * via coarse scan + golden-section refinement (precision < 1e-8 a₀). {a₀}
 */
export function computeMostProbableRadiusA0(n, l) {
  if (l === n - 1) {
    // Exact analytical identity for nodeless circular-like states: r_max = n² a₀
    return n * n;
  }
  const rCut = getRadialCutoffA0(n);
  const scanSteps = 4000;
  const dr = rCut / scanSteps;
  let bestIdx = 0;
  let bestVal = -1.0;
  for (let i = 1; i < scanSteps; i += 1) {
    const r = i * dr;
    const val = radialProbabilityDensityA0(n, l, r);
    if (val > bestVal) {
      bestVal = val;
      bestIdx = i;
    }
  }

  let a = Math.max(0.0, (bestIdx - 1) * dr);
  let b = Math.min(rCut, (bestIdx + 1) * dr);
  const invPhi = (Math.sqrt(5.0) - 1.0) / 2.0;
  let c = b - invPhi * (b - a);
  let d = a + invPhi * (b - a);
  let fc = radialProbabilityDensityA0(n, l, c);
  let fd = radialProbabilityDensityA0(n, l, d);

  for (let iter = 0; iter < 60; iter += 1) {
    if (fc < fd) {
      a = c;
      c = d;
      fc = fd;
      d = a + invPhi * (b - a);
      fd = radialProbabilityDensityA0(n, l, d);
    } else {
      b = d;
      d = c;
      fd = fc;
      c = b - invPhi * (b - a);
      fc = radialProbabilityDensityA0(n, l, c);
    }
  }
  return 0.5 * (a + b);
}

/**
 * Counts radial sign changes (nodes) of R_{n,l}(r) for r > 0. {1}
 */
export function countRadialNodesNumeric(n, l) {
  const rCut = Math.max(25.0, 2.2 * n * n + 8.0 * n);
  const steps = 4000;
  const dr = rCut / steps;
  let prev = radialWavefunctionA0(n, l, dr);
  let count = 0;
  for (let i = 2; i <= steps; i += 1) {
    const curr = radialWavefunctionA0(n, l, i * dr);
    if (prev === 0) {
      prev = curr;
      continue;
    }
    if ((prev > 0 && curr < 0) || (prev < 0 && curr > 0)) {
      count += 1;
    }
    if (curr !== 0) prev = curr;
  }
  return count;
}

/**
 * Counts polar nodal cones of P_l^|m|(u) on u ∈ (-1, 1) and azimuthal nodal planes. {1}
 */
export function countAngularNodesNumeric(l, m) {
  const absM = Math.abs(m);
  const steps = 2000;
  let prev = associatedLegendre(l, absM, -0.9999);
  let polarNodes = 0;
  for (let i = 1; i < steps; i += 1) {
    const u = -0.9999 + (1.9998 * i) / steps;
    const curr = associatedLegendre(l, absM, u);
    if ((prev > 0 && curr < 0) || (prev < 0 && curr > 0)) {
      polarNodes += 1;
    }
    if (Math.abs(curr) > 1e-14) prev = curr;
  }
  // In real spherical harmonics, cos(mφ) or sin(|m|φ) introduces |m| planar nodes over [0, π)
  const azimuthalNodes = absM;
  return { polarNodes, azimuthalNodes, total: polarNodes + azimuthalNodes };
}

const SUBSHELL_LABELS = ['s', 'p', 'd', 'f'];

const REAL_ORBITAL_SUFFIX = {
  '0,0': '',
  '1,0': 'z',
  '1,1': 'x',
  '1,-1': 'y',
  '2,0': 'z²',
  '2,1': 'xz',
  '2,-1': 'yz',
  '2,2': 'x²−y²',
  '2,-2': 'xy',
  '3,0': 'z³',
  '3,1': 'xz²',
  '3,-1': 'yz²',
  '3,2': 'z(x²−y²)',
  '3,-2': 'xyz',
  '3,3': 'x(x²−3y²)',
  '3,-3': 'y(3x²−y²)'
};

/**
 * Returns spectroscopic/real orbital name in plain text and safe HTML.
 */
export function getOrbitalName(n, l, m, complexMode = false) {
  const letter = SUBSHELL_LABELS[l] || '?';
  if (complexMode) {
    const signM = m > 0 ? `+${m}` : `${m}`;
    return {
      text: `${n}${letter} (m=${signM})`,
      html: `${n}${letter}<sub>m=${signM}</sub>`
    };
  }
  const suffix = REAL_ORBITAL_SUFFIX[`${l},${m}`] ?? '';
  if (!suffix) {
    return { text: `${n}${letter}`, html: `${n}${letter}` };
  }
  return {
    text: `${n}${letter}_${suffix}`,
    html: `${n}${letter}<sub>${suffix}</sub>`
  };
}

/**
 * Returns exact physical telemetry and numerical normalization check for (n, l, m).
 */
export function getOrbitalMetrics(n, l, m, complexMode = false) {
  validateQuantumNumbers(n, l, m);
  const key = `${n}_${l}_${m}_${complexMode ? 'c' : 'r'}`;
  if (METRICS_CACHE.has(key)) return METRICS_CACHE.get(key);

  const energyEv = -RYDBERG_ENERGY_EV / (n * n); // {eV}
  const angularMomentumHbar = Math.sqrt(l * (l + 1)); // {ħ}
  const angularMomentumSI = angularMomentumHbar * HBAR_SI; // {J·s}
  const rMaxA0 = computeMostProbableRadiusA0(n, l); // {a₀}
  const rMeanA0 = 0.5 * (3 * n * n - l * (l + 1)); // exact ⟨r⟩ {a₀}
  const radialNorm = computeRadialNormalization(n, l); // {1}
  const angularNorm = computeAngularNormalization(l, complexMode ? 0 : m); // {1}
  const nameInfo = getOrbitalName(n, l, m, complexMode);

  const metrics = Object.freeze({
    n,
    l,
    m,
    name: nameInfo.text,
    nameHtml: nameInfo.html,
    energyEv,
    angularMomentumHbar,
    angularMomentumSI,
    lzHbar: m,
    radialNodes: n - l - 1,
    angularNodes: l,
    totalNodes: n - 1,
    rMaxA0,
    rMaxAngstrom: rMaxA0 * BOHR_RADIUS_ANGSTROM,
    rMeanA0,
    rMeanAngstrom: rMeanA0 * BOHR_RADIUS_ANGSTROM,
    bohrRadiusA0: n * n,
    bohrRadiusAngstrom: n * n * BOHR_RADIUS_ANGSTROM,
    radialNorm,
    angularNorm,
    normalizationIntegral: radialNorm * angularNorm
  });

  METRICS_CACHE.set(key, metrics);
  return metrics;
}

/**
 * Generates all 30 valid (n, l, m) states for n = 1..4.
 */
export function listAllStates() {
  const states = [];
  for (let n = 1; n <= 4; n += 1) {
    for (let l = 0; l < n; l += 1) {
      for (let m = -l; m <= l; m += 1) {
        states.push({ n, l, m });
      }
    }
  }
  return states;
}
