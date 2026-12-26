# PROJECT_STATE — مختبر ذرة الهيدروجين الكمومية 3D

- **الهدف:** بناء تطبيق ويب تفاعلي احترافي ثلاثي الأبعاد يحاكي ذرة الهيدروجين الكمومية الحقيقية $|\psi_{n,l,m}(r,\theta,\phi)|^2$ بثوابت NIST CODATA 2022، مع مقارنة بصرية حية مع نموذج بور المدرسي، وواجهة عربية (`RTL`) تعمل بسلاسة على Android بـ 60fps، ونشره على GitHub Pages بعد اختباره بـ Playwright.
- **المستودع:** `https://github.com/akade364-glitch/hydrogen-quantum-lab`
- **الرابط الحي المتوقع:** `https://akade364-glitch.github.io/hydrogen-quantum-lab/`
- **مجلد العمل المستقل:** `/home/antigravity/hydrogen-quantum-lab/` (خارج `Skills_Library` تماماً).

## المراحل

- [x] **المرحلة 1:** التأسيس + المحرك الفيزيائي الكمومي (`constants.js`, `hydrogen.js`, `sampler.js`) + `DIMENSIONAL_UNITS.md` + `tests/verify_physics.mjs`
  - نتيجة التحقق: `PASS` لـ 30/30 حالة (`30,000` نقطة)، أقصى خطأ تطبيع قطري `3.038e-8`، زاوي وكلي `2.216e-7`، وأقصى خطأ نسبي لمتوسط نصف القطر `<r>` يساوي `0.09%`.
- [x] **المرحلة 2:** محرك Three.js WebGL2 (سحابة 30,000 نقطة، GLSL shader بألوان الطور + / -، Bloom نصفي الدقة، Particle Morphing، المقطع العرضي المستمر، تيار الاحتمال الاختياري، وضع بور)
- [x] **المرحلة 3:** الواجهة العربية RTL المتوافقة مع اللمس والهاتف ولوحة القراءات الحية وبطاقة المقارنة العلمية والمراجع
  - البناء: `vite build` نجح خلال 1.86s بلا أخطاء (`index.js`: 147.17 kB gzip، `index.css`: 2.98 kB gzip).
- [/] **المرحلة 4:** اختبار Playwright آلي (هاتف + سطح مكتب) + مراجعة بصرية + النشر على `gh-pages` + التحقق من HTTP 200

## القرارات المعمارية

- تقنية خفيفة: Vanilla ES Modules + `three` + `vite` (بلا React/Tailwind التزاماً بـ `ponytail` وسرعة 60fps على Android).
- أخذ العينات: Separable Inverse-CDF بـ Common Random Numbers ثابتة البذرة (`30,000` نقطة) لضمان دقة التوزيع وانتقال Morphing ناعم دون قفز عشوائي.
- الإحداثيات: ربط محور الفيزياء `+z` بمحور Three.js `+Y` (نظام يميني متوافق).
- نقطة التوقف الحالية: جارٍ إنشاء ملفات المرحلة 1 وتثبيت الحزم.
