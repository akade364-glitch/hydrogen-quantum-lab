# DIMENSIONAL_UNITS — قاموس الوحدات والتحليل البُعدي

يُوثّق هذا الملف أبعاد كل ثابت ومتغير حسابي في ملفات المحرك الفيزيائي (`src/physics/*.js`) وفق معيار `dimensional-analysis`:

| الرمز / الثابت | الوصف | البُعد / الوحدة | المصدر |
| :--- | :--- | :--- | :--- |
| `BOHR_RADIUS_ANGSTROM` | نصف قطر بور $a_0$ | `{Å}` = `0.529177210544` | NIST CODATA 2022 |
| `BOHR_RADIUS_M` | نصف قطر بور $a_0$ بالنظام الدولي | `{m}` = `5.29177210544e-11` | NIST CODATA 2022 |
| `ANGSTROM_TO_M` | معامل التحويل `1 Å -> m` | `{m/Å}` = `1e-10` | تعريف SI |
| `RYDBERG_ENERGY_EV` | طاقة ريدبرغ $R_\infty h c$ | `{eV}` = `13.605693122990` | NIST CODATA 2022 |
| `HBAR_SI` | ثابت بلانك المختزل $\hbar$ | `{J·s}` = `1.054571817e-34` | NIST CODATA 2022 |
| `HBAR_EV_S` | ثابت بلانك المختزل | `{eV·s}` = `6.582119569e-16` | NIST CODATA 2022 |
| `ELECTRON_MASS_KG` | كتلة سكون الإلكترون $m_e$ | `{kg}` = `9.1093837139e-31` | NIST CODATA 2022 |
| `FINE_STRUCTURE_ALPHA` | ثابت البنية الدقيقة $\alpha$ | `{1}` (لا بُعدي) | NIST CODATA 2022 |
| `PROTON_RADIUS_ANGSTROM` | نصف قطر شحنة البروتون $r_p$ | `{Å}` = `8.4075e-5` | NIST CODATA 2022 |
| `rA0` | المسافة القطرية مقاسةً بوحدة $a_0$ | `{a₀}` | داخلي (محرك الكم) |
| `rho = 2 * rA0 / n` | المتغير المختزل لمتعددة لاغير | `{1}` | معادلة شرودنغر |
| `theta`, `phi` | الزاويتان القطبيّة والسمتيّة | `{rad}` | إحداثيات كروية |
| `R_{n,l}(rA0)` | الدالة الموجية القطرية | `{a₀^-3/2}` | `radialWavefunctionA0` |
| `R_{n,l}(rÅ)` | الدالة الموجية القطرية بالأنغستروم | `{Å^-3/2}` = `R(r/a₀) · a₀^(-3/2)` | `radialWavefunctionAngstrom` |
| `Y_{l,m}(θ, φ)` | التوافقي الكروي الحقيقي | `{1}` | `realSphericalHarmonic` |
| `ψ_{n,l,m}` | الدالة الموجية الكاملة | `{a₀^-3/2}` | `wavefunctionRealA0` |
| `r² |R_{n,l}|²` | كثافة الاحتمال القطرية $P_{n,l}(r)$ | `{a₀^-1}` | `radialProbabilityDensityA0` |
| `∫ P_{n,l}(r) dr` | تكامل التطبيع القطري | `{1}` (= `1.000000`) | `computeRadialNormalization` |
| `energyEv` | طاقة المستوى $E_n = -13.6057 / n^2$ | `{eV}` | `getOrbitalMetrics` |
| `angularMomentumHbar` | مقدار الزخم الزاوي $\sqrt{l(l+1)}$ | `{ħ}` | `getOrbitalMetrics` |
| `angularMomentumSI` | مقدار الزخم الزاوي بالنظام الدولي | `{J·s}` | `getOrbitalMetrics` |
| `positions[i]` | إحداثيات الجسيمات (يمينية، `+Y` = محور `+z`) | `{a₀}` | `sampler.js` |

## نطاق التدقيق (Phase 1–4)
- `src/physics/constants.js`: مُدقّق بالكامل (`0` تضارب وحدات).
- `src/physics/hydrogen.js`: مُدقّق بالكامل (`R(rÅ)` يقسم على $a_0^{3/2}$ بدقة بُعدية صحيحة).
- `src/physics/sampler.js`: مُدقّق بالكامل (`r` بـ `{a₀}`، الزوايا بـ `{rad}`، الكثافة في `CDF` متجانسة ولا تتأثر بعامل قياس ثابت).
