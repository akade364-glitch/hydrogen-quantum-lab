/**
 * NIST CODATA 2022 fundamental physical constants for the hydrogen atom.
 * Dimensional annotations follow [PRECISION]{UNIT}: {Å}, {m}, {eV}, {J·s}, {eV·s}, {kg}, {1}.
 */

/** Bohr radius a₀ in Ångströms — NIST CODATA 2022 {Å} */
export const BOHR_RADIUS_ANGSTROM = 0.529177210544;

/** Bohr radius a₀ in SI meters — NIST CODATA 2022 {m} */
export const BOHR_RADIUS_M = 5.29177210544e-11;

/** Conversion factor: 1 Å = 1e-10 m {m/Å} */
export const ANGSTROM_TO_M = 1e-10;

/** Rydberg energy (R_∞·h·c) in electron-volts — NIST CODATA 2022 {eV} */
export const RYDBERG_ENERGY_EV = 13.605693122990;

/** Reduced Planck constant ħ in SI — NIST CODATA 2022 {J·s} */
export const HBAR_SI = 1.054571817e-34;

/** Reduced Planck constant ħ in eV·s — NIST CODATA 2022 {eV·s} */
export const HBAR_EV_S = 6.582119569e-16;

/** Electron rest mass m_e — NIST CODATA 2022 {kg} */
export const ELECTRON_MASS_KG = 9.1093837139e-31;

/** Fine-structure constant α — NIST CODATA 2022 {1} */
export const FINE_STRUCTURE_ALPHA = 7.2973525643e-3;

/** Proton charge radius r_p (for visualization scale disclosure) — NIST CODATA 2022 {Å} */
export const PROTON_RADIUS_ANGSTROM = 8.4075e-5;

/** Reference metadata displayed inside the app disclosure card. */
export const PHYSICS_REFERENCES = Object.freeze({
  constantsSource: 'NIST CODATA 2022',
  textbooks: [
    'David J. Griffiths, Introduction to Quantum Mechanics (Ch. 4)',
    'OpenStax University Physics Vol. 3 (Ch. 8: Atomic Structure)',
    'PhET Interactive Simulations: Models of the Hydrogen Atom'
  ],
  assumptions:
    'معادلة شرودنغر غير النسبية لنواة نقطية ثابتة (بدون تصحيح الكتلة المختزلة ≈ 0.054%، أو البنية الدقيقة المغزلية، أو إزاحة لامب).'
});
