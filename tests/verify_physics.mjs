/**
 * Automated physics, dimensional-scaling, and numerical sanity verification (fp-check).
 * Validates all 30 hydrogen eigenstates for n = 1..4, analytical benchmarks, and 30k particle clouds.
 */

import assert from 'node:assert/strict';
import {
  BOHR_RADIUS_ANGSTROM,
  RYDBERG_ENERGY_EV
} from '../src/physics/constants.js';
import {
  computeAngularNormalization,
  computeMostProbableRadiusA0,
  computeRadialNormalization,
  countAngularNodesNumeric,
  countRadialNodesNumeric,
  getOrbitalMetrics,
  listAllStates,
  radialWavefunctionA0,
  radialWavefunctionAngstrom
} from '../src/physics/hydrogen.js';
import {
  DEFAULT_PARTICLE_COUNT,
  sampleOrbitalCloud
} from '../src/physics/sampler.js';

const states = listAllStates();
assert.equal(states.length, 30, `Expected 30 states for n=1..4, got ${states.length}`);

let maxRadialErr = 0;
let maxAngularErr = 0;
let maxTotalErr = 0;

for (const { n, l, m } of states) {
  const iR = computeRadialNormalization(n, l);
  const iAng = computeAngularNormalization(l, m);
  const iTotal = iR * iAng;

  const errR = Math.abs(iR - 1.0);
  const errAng = Math.abs(iAng - 1.0);
  const errTot = Math.abs(iTotal - 1.0);

  maxRadialErr = Math.max(maxRadialErr, errR);
  maxAngularErr = Math.max(maxAngularErr, errAng);
  maxTotalErr = Math.max(maxTotalErr, errTot);

  assert.ok(errR < 1e-5, `Radial norm failed for (${n},${l},${m}): ${iR}`);
  assert.ok(errAng < 1e-5, `Angular norm failed for (${n},${l},${m}): ${iAng}`);
  assert.ok(errTot < 1e-5, `Total 3D norm failed for (${n},${l},${m}): ${iTotal}`);

  const radNodes = countRadialNodesNumeric(n, l);
  assert.equal(
    radNodes,
    n - l - 1,
    `Radial nodes mismatch for (${n},${l},${m}): got ${radNodes}, expected ${n - l - 1}`
  );

  const angNodes = countAngularNodesNumeric(l, m);
  assert.equal(
    angNodes.polarNodes,
    l - Math.abs(m),
    `Polar nodes mismatch for (${n},${l},${m}): got ${angNodes.polarNodes}, expected ${l - Math.abs(m)}`
  );
  assert.equal(
    angNodes.total,
    l,
    `Total angular nodes mismatch for (${n},${l},${m}): got ${angNodes.total}, expected ${l}`
  );

  // fp-check on every 30,000-particle real orbital cloud
  const cloud = sampleOrbitalCloud(n, l, m, { count: DEFAULT_PARTICLE_COUNT });
  assert.equal(cloud.count, DEFAULT_PARTICLE_COUNT);
  assert.equal(cloud.positions.length, DEFAULT_PARTICLE_COUNT * 3);
  for (let i = 0; i < cloud.positions.length; i += 1) {
    assert.ok(Number.isFinite(cloud.positions[i]), `Non-finite coordinate in (${n},${l},${m}) at ${i}`);
  }
  for (let i = 0; i < cloud.phases.length; i += 1) {
    assert.ok(cloud.phases[i] === 1 || cloud.phases[i] === -1, `Invalid phase sign in (${n},${l},${m})`);
  }
  for (let i = 0; i < cloud.weights.length; i += 1) {
    assert.ok(Number.isFinite(cloud.weights[i]) && cloud.weights[i] > 0, `Invalid weight in (${n},${l},${m})`);
  }

  if (n === 1 && l === 0 && m === 0) {
    assert.equal(cloud.positiveFraction, 1.0, '1s must have strictly positive phase everywhere');
  } else {
    assert.ok(
      cloud.positiveFraction > 0.05 && cloud.negativeFraction > 0.05,
      `Nodal orbital (${n},${l},${m}) should display both + and - phases (got +${cloud.positiveFraction.toFixed(3)}, -${cloud.negativeFraction.toFixed(3)})`
    );
  }
}

// Analytical NIST energy benchmarks {eV}
const expectedEnergies = [
  [1, -RYDBERG_ENERGY_EV],
  [2, -RYDBERG_ENERGY_EV / 4],
  [3, -RYDBERG_ENERGY_EV / 9],
  [4, -RYDBERG_ENERGY_EV / 16]
];
for (const [n, expected] of expectedEnergies) {
  const m = getOrbitalMetrics(n, 0, 0);
  assert.ok(Math.abs(m.energyEv - expected) < 1e-10, `Energy mismatch for n=${n}`);
}

// Analytical most probable radius benchmarks {a₀}
const rMaxBenchmarks = [
  [1, 0, 1.0],
  [2, 0, 3.0 + Math.sqrt(5.0)],
  [2, 1, 4.0],
  [3, 2, 9.0],
  [4, 3, 16.0]
];
for (const [n, l, expected] of rMaxBenchmarks) {
  const rMax = computeMostProbableRadiusA0(n, l);
  assert.ok(
    Math.abs(rMax - expected) < 1e-5,
    `r_max mismatch for (${n},${l}): got ${rMax}, expected ${expected}`
  );
}

// Verify dimensional conversion R(rÅ) == R(r/a₀) / a₀^(3/2)
const testRAngstrom = 1.5;
const rA0 = testRAngstrom / BOHR_RADIUS_ANGSTROM;
const direct = radialWavefunctionAngstrom(2, 1, testRAngstrom);
const scaled = radialWavefunctionA0(2, 1, rA0) / Math.pow(BOHR_RADIUS_ANGSTROM, 1.5);
assert.ok(Math.abs(direct - scaled) < 1e-12, 'Dimensional scaling mismatch between Å and a₀');

// Empirical mean radius check on sampled clouds vs exact <r> = 0.5*(3n² - l(l+1)) a₀
const sampleCheckStates = [
  [1, 0, 0],
  [2, 0, 0],
  [2, 1, 0],
  [2, 1, 1],
  [3, 0, 0],
  [3, 1, 0],
  [3, 2, 0],
  [3, 2, -2],
  [4, 3, 0],
  [4, 3, -2]
];
let maxMeanRadiusRelErr = 0;
for (const [n, l, m] of sampleCheckStates) {
  const metrics = getOrbitalMetrics(n, l, m);
  const cloud = sampleOrbitalCloud(n, l, m);
  const relErr = Math.abs(cloud.meanRadiusA0 - metrics.rMeanA0) / metrics.rMeanA0;
  maxMeanRadiusRelErr = Math.max(maxMeanRadiusRelErr, relErr);
  assert.ok(
    relErr < 0.03,
    `Empirical <r> mismatch for (${n},${l},${m}): sampled=${cloud.meanRadiusA0.toFixed(4)}, exact=${metrics.rMeanA0.toFixed(4)}, relErr=${(relErr * 100).toFixed(2)}%`
  );
}

// Also verify complex L_z mode sampling for a representative m != 0 state
const complex2p = sampleOrbitalCloud(2, 1, 1, { complexMode: true });
assert.ok(complex2p.complexMode && complex2p.count === DEFAULT_PARTICLE_COUNT);
assert.ok(complex2p.positiveFraction > 0.45 && complex2p.negativeFraction > 0.45);

console.log(
  JSON.stringify(
    {
      status: 'PASS',
      statesVerified: states.length,
      particleCountPerCloud: DEFAULT_PARTICLE_COUNT,
      maxRadialNormError: Number(maxRadialErr.toExponential(3)),
      maxAngularNormError: Number(maxAngularErr.toExponential(3)),
      maxTotalNormError: Number(maxTotalErr.toExponential(3)),
      maxEmpiricalMeanRadiusRelErrorPct: Number((maxMeanRadiusRelErr * 100).toFixed(3)),
      benchmarks: {
        E1_eV: Number(getOrbitalMetrics(1, 0, 0).energyEv.toFixed(4)),
        E2_eV: Number(getOrbitalMetrics(2, 0, 0).energyEv.toFixed(4)),
        rMax_2s_a0: Number(computeMostProbableRadiusA0(2, 0).toFixed(6)),
        rMax_2s_A: Number(getOrbitalMetrics(2, 0, 0).rMaxAngstrom.toFixed(4))
      }
    },
    null,
    2
  )
);
