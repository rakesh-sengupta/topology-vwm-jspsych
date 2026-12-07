/* CIELAB colour circle -> sRGB (D65). Exposes window.TopoColour. */
(function () {
  "use strict";

  function lab2srgb(L, a, b) {
    const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
    const e = 6 / 29;
    const f = (t) => (t > e ? t * t * t : 3 * e * e * (t - 4 / 29));
    const X = 0.95047 * f(fx), Y = 1.0 * f(fy), Z = 1.08883 * f(fz);
    const lin = [
      3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z,
      -0.969266 * X + 1.8760108 * Y + 0.041556 * Z,
      0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z,
    ];
    let clipped = false;
    const rgb = lin.map((c) => {
      if (c < -1e-9 || c > 1 + 1e-9) clipped = true;
      c = Math.min(1, Math.max(0, c));
      const g = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
      return Math.round(255 * g);
    });
    return { rgb, clipped };
  }

  /** Build the 360-hue wheel for a colour-space spec {L, a, b, radius}. */
  function buildWheel(spec) {
    const css = [], rgbs = [];
    let nClipped = 0;
    for (let h = 0; h < 360; h++) {
      const t = (h * Math.PI) / 180;
      const { rgb, clipped } = lab2srgb(spec.L, spec.a + spec.radius * Math.cos(t), spec.b + spec.radius * Math.sin(t));
      if (clipped) nClipped++;
      rgbs.push(rgb);
      css.push(`rgb(${rgb[0]},${rgb[1]},${rgb[2]})`);
    }
    const grey = lab2srgb(spec.L, 0, 0).rgb;
    return { css, rgbs, nClipped, greyCss: `rgb(${grey[0]},${grey[1]},${grey[2]})`, greyRgb: grey };
  }

  window.TopoColour = { lab2srgb, buildWheel };
})();
