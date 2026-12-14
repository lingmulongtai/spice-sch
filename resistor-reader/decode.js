(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.ResistorDecode = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /**
   * 12 standard IEC 60062 resistor colors.
   * Canonical RGB values represent clean daylight-balanced resistor paint.
   */
  const COLORS = [
    {
      id: 'black',
      ja: '黒',
      hex: '#222224',
      rgb: [28, 28, 30],
      digit: 0,
      multiplier: 1,
      tolerance: null,
      tempco: 250,
    },
    {
      id: 'brown',
      ja: '茶',
      hex: '#844820',
      rgb: [132, 72, 32],
      digit: 1,
      multiplier: 10,
      tolerance: 1,
      tempco: 100,
    },
    {
      id: 'red',
      ja: '赤',
      hex: '#d62828',
      rgb: [214, 40, 40],
      digit: 2,
      multiplier: 100,
      tolerance: 2,
      tempco: 50,
    },
    {
      id: 'orange',
      ja: '橙',
      hex: '#f27d16',
      rgb: [242, 125, 22],
      digit: 3,
      multiplier: 1e3,
      tolerance: null,
      tempco: 15,
    },
    {
      id: 'yellow',
      ja: '黄',
      hex: '#f2d61b',
      rgb: [242, 214, 27],
      digit: 4,
      multiplier: 1e4,
      tolerance: null,
      tempco: 25,
    },
    {
      id: 'green',
      ja: '緑',
      hex: '#239443',
      rgb: [35, 148, 67],
      digit: 5,
      multiplier: 1e5,
      tolerance: 0.5,
      tempco: 20,
    },
    {
      id: 'blue',
      ja: '青',
      hex: '#225cc8',
      rgb: [34, 92, 200],
      digit: 6,
      multiplier: 1e6,
      tolerance: 0.25,
      tempco: 10,
    },
    {
      id: 'violet',
      ja: '紫',
      hex: '#8438b2',
      rgb: [132, 56, 178],
      digit: 7,
      multiplier: 1e7,
      tolerance: 0.1,
      tempco: 5,
    },
    {
      id: 'gray',
      ja: '灰',
      hex: '#7e8186',
      rgb: [126, 129, 134],
      digit: 8,
      multiplier: 1e8,
      tolerance: 0.05,
      tempco: 1,
    },
    {
      id: 'white',
      ja: '白',
      hex: '#f2f2ef',
      rgb: [242, 242, 239],
      digit: 9,
      multiplier: 1e9,
      tolerance: null,
      tempco: null,
    },
    {
      id: 'gold',
      ja: '金',
      hex: '#c8a44a',
      rgb: [200, 164, 74],
      digit: null,
      multiplier: 0.1,
      tolerance: 5,
      tempco: null,
      metallic: true,
    },
    {
      id: 'silver',
      ja: '銀',
      hex: '#bcc2c9',
      rgb: [188, 194, 201],
      digit: null,
      multiplier: 0.01,
      tolerance: 10,
      tempco: null,
      metallic: true,
    },
  ];

  const COLOR_MAP = Object.create(null);
  for (const c of COLORS) {
    COLOR_MAP[c.id] = c;
  }

  const E24_SERIES = [
    1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0,
    2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3,
    4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1,
  ];

  const E96_SERIES = [
    1.00, 1.02, 1.05, 1.07, 1.10, 1.13, 1.15, 1.18,
    1.21, 1.24, 1.27, 1.30, 1.33, 1.37, 1.40, 1.43,
    1.47, 1.50, 1.54, 1.58, 1.62, 1.65, 1.69, 1.74,
    1.78, 1.82, 1.87, 1.91, 1.96, 2.00, 2.05, 2.10,
    2.15, 2.21, 2.26, 2.32, 2.37, 2.43, 2.49, 2.55,
    2.61, 2.67, 2.74, 2.80, 2.87, 2.94, 3.01, 3.09,
    3.16, 3.24, 3.32, 3.40, 3.48, 3.57, 3.65, 3.74,
    3.83, 3.92, 4.02, 4.12, 4.22, 4.32, 4.42, 4.53,
    4.64, 4.75, 4.87, 4.99, 5.11, 5.23, 5.36, 5.49,
    5.62, 5.76, 5.90, 6.04, 6.19, 6.34, 6.49, 6.65,
    6.81, 6.98, 7.15, 7.32, 7.50, 7.68, 7.87, 8.06,
    8.25, 8.45, 8.66, 8.87, 9.09, 9.31, 9.53, 9.76,
  ];

  const BAND_ROLES = {
    4: ['digit1', 'digit2', 'multiplier', 'tolerance'],
    5: ['digit1', 'digit2', 'digit3', 'multiplier', 'tolerance'],
    6: ['digit1', 'digit2', 'digit3', 'multiplier', 'tolerance', 'tempco'],
  };

  const ROLE_LABELS_JA = {
    digit1: '第1帯',
    digit2: '第2帯',
    digit3: '第3帯',
    multiplier: '乗数',
    tolerance: '許容差',
    tempco: '温度係数',
  };

  // Canonical resistor body colors for body-anchored white balance
  const BODY_REFERENCES = [
    { id: 'beige', ja: 'ベージュ（炭素皮膜）', rgb: [212, 180, 132] },
    { id: 'blue', ja: '青（金属皮膜）', rgb: [90, 158, 206] },
    { id: 'green', ja: '薄緑（酸金・巻線）', rgb: [132, 178, 150] },
    { id: 'gray', ja: '灰（酸化金属皮膜）', rgb: [182, 182, 178] },
  ];

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function rgbToHsv(r, g, b) {
    const rn = clamp(r, 0, 255) / 255;
    const gn = clamp(g, 0, 255) / 255;
    const bn = clamp(b, 0, 255) / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;

    let h = 0;
    if (d !== 0) {
      if (max === rn) {
        h = 60 * (((gn - bn) / d) % 6);
      } else if (max === gn) {
        h = 60 * ((bn - rn) / d + 2);
      } else {
        h = 60 * ((rn - gn) / d + 4);
      }
      if (h < 0) h += 360;
    }
    const s = max === 0 ? 0 : d / max;
    return { h, s, v: max };
  }

  function srgbToLinear(c) {
    const v = clamp(c, 0, 255) / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }

  function rgbToLab(r, g, b) {
    const rl = srgbToLinear(r);
    const gl = srgbToLinear(g);
    const bl = srgbToLinear(b);

    // sRGB D65 -> XYZ
    const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047;
    const y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750) / 1.00000;
    const z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883;

    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const fx = f(x);
    const fy = f(y);
    const fz = f(z);

    return {
      L: 116 * fy - 16,
      a: 500 * (fx - fy),
      b: 200 * (fy - fz),
    };
  }

  function deltaE76(lab1, lab2) {
    const dL = lab1.L - lab2.L;
    const da = lab1.a - lab2.a;
    const db = lab1.b - lab2.b;
    return Math.sqrt(dL * dL + da * da + db * db);
  }

  /**
   * CIEDE2000 perceptual color distance.
   */
  function deltaE2000(lab1, lab2) {
    const deg2rad = Math.PI / 180;
    const rad2deg = 180 / Math.PI;

    const C1 = Math.hypot(lab1.a, lab1.b);
    const C2 = Math.hypot(lab2.a, lab2.b);
    const Cbar = (C1 + C2) / 2;
    const Cbar7 = Math.pow(Cbar, 7);
    const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25, 7))));

    const a1p = (1 + G) * lab1.a;
    const a2p = (1 + G) * lab2.a;
    const C1p = Math.hypot(a1p, lab1.b);
    const C2p = Math.hypot(a2p, lab2.b);

    const h1p = C1p === 0 ? 0 : (Math.atan2(lab1.b, a1p) * rad2deg + 360) % 360;
    const h2p = C2p === 0 ? 0 : (Math.atan2(lab2.b, a2p) * rad2deg + 360) % 360;

    const dLp = lab2.L - lab1.L;
    const dCp = C2p - C1p;

    let dhp = 0;
    if (C1p * C2p !== 0) {
      if (Math.abs(h2p - h1p) <= 180) {
        dhp = h2p - h1p;
      } else if (h2p - h1p > 180) {
        dhp = h2p - h1p - 360;
      } else {
        dhp = h2p - h1p + 360;
      }
    }
    const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * deg2rad);

    const Lbarp = (lab1.L + lab2.L) / 2;
    const Cbarp = (C1p + C2p) / 2;

    let Hbarp = h1p + h2p;
    if (C1p * C2p === 0) {
      Hbarp = h1p + h2p;
    } else if (Math.abs(h1p - h2p) <= 180) {
      Hbarp = (h1p + h2p) / 2;
    } else if (h1p + h2p < 360) {
      Hbarp = (h1p + h2p + 360) / 2;
    } else {
      Hbarp = (h1p + h2p - 360) / 2;
    }

    const T =
      1 -
      0.17 * Math.cos((Hbarp - 30) * deg2rad) +
      0.24 * Math.cos(2 * Hbarp * deg2rad) +
      0.32 * Math.cos((3 * Hbarp + 6) * deg2rad) -
      0.20 * Math.cos((4 * Hbarp - 63) * deg2rad);

    const dTheta = 30 * Math.exp(-Math.pow((Hbarp - 275) / 25, 2));
    const Cbarp7 = Math.pow(Cbarp, 7);
    const RC = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + Math.pow(25, 7)));

    const Lbarp50 = Lbarp - 50;
    const SL = 1 + (0.015 * Lbarp50 * Lbarp50) / Math.sqrt(20 + Lbarp50 * Lbarp50);
    const SC = 1 + 0.045 * Cbarp;
    const SH = 1 + 0.015 * Cbarp * T;
    const RT = -Math.sin(2 * dTheta * deg2rad) * RC;

    const termL = dLp / SL;
    const termC = dCp / SC;
    const termH = dHp / SH;

    return Math.sqrt(termL * termL + termC * termC + termH * termH + RT * termC * termH);
  }

  // Precompute reference Lab & HSV for each resistor color
  const COLOR_REFS = COLORS.map((c) => ({
    ...c,
    lab: rgbToLab(c.rgb[0], c.rgb[1], c.rgb[2]),
    hsv: rgbToHsv(c.rgb[0], c.rgb[1], c.rgb[2]),
  }));

  function hueDistance(h1, h2) {
    const diff = Math.abs(h1 - h2) % 360;
    return diff > 180 ? 360 - diff : diff;
  }

  /**
   * Classify an RGB triplet into one of the 12 resistor colors using CIEDE2000
   * plus domain-specific HSV heuristics (metallic gold/silver, brown vs red vs orange).
   */
  function classifyColor(rgb) {
    const r = Array.isArray(rgb) ? rgb[0] : rgb.r;
    const g = Array.isArray(rgb) ? rgb[1] : rgb.g;
    const b = Array.isArray(rgb) ? rgb[2] : rgb.b;

    const lab = rgbToLab(r, g, b);
    const hsv = rgbToHsv(r, g, b);
    const { h, s, v } = hsv;

    const scored = COLOR_REFS.map((ref) => {
      let score = deltaE2000(lab, ref.lab);

      // HSV heuristics to resolve classic resistor paint ambiguities:
      switch (ref.id) {
        case 'black':
          // Black must have low value/lightness
          if (v > 0.30) score += (v - 0.30) * 45;
          if (s > 0.40 && v > 0.18) score += 10;
          break;

        case 'brown':
          // Brown: warm hue ~10-44 deg, darker/less vivid than orange, warmer than red
          if (v > 0.68) score += (v - 0.68) * 45;
          if (v < 0.16) score += 12;
          if (s < 0.25) score += 14;
          if (hueDistance(h, 25) > 25) score += 10;
          // Distinctly warm & dark -> slight preference over red/orange
          if (h >= 14 && h <= 42 && v >= 0.22 && v <= 0.60 && s >= 0.35) {
            score -= 2.5;
          }
          break;

        case 'red':
          // Red: hue near 0/360, high saturation, brighter/purer than brown
          if (hueDistance(h, 0) > 18) score += (hueDistance(h, 0) - 18) * 0.9;
          if (s < 0.38) score += 15;
          if (v < 0.35) score += 10;
          if (hueDistance(h, 0) <= 12 && s >= 0.50 && v >= 0.45) {
            score -= 2.0;
          }
          break;

        case 'orange':
          // Orange: warm hue ~16-42 deg, bright and vivid
          if (v < 0.62) score += (0.62 - v) * 45;
          if (s < 0.50) score += (0.50 - s) * 35;
          if (h < 12 || h > 46) score += 12;
          if (h >= 17 && h <= 40 && v >= 0.72 && s >= 0.65) {
            score -= 2.5;
          }
          break;

        case 'yellow':
          // Yellow: bright, saturated, hue 45-68
          if (v < 0.72) score += (0.72 - v) * 40;
          if (s < 0.55) score += (0.55 - s) * 35;
          if (h < 42 || h > 74) score += 14;
          if (h >= 46 && h <= 66 && v >= 0.82 && s >= 0.68) {
            score -= 2.5;
          }
          break;

        case 'gold':
          // Gold: metallic ochre — warm yellow-brown hue (32-56), lower saturation/value than pure yellow
          if (h < 28 || h > 62) score += 14;
          if (s < 0.20) score += 16;
          if (s > 0.78 && v > 0.85) score += 14; // bright vivid yellow, not gold
          if (v < 0.42) score += 12; // too dark -> brown
          if (h >= 34 && h <= 54 && s >= 0.26 && s <= 0.72 && v >= 0.55 && v <= 0.85) {
            score -= 2.5;
          }
          break;

        case 'silver':
          // Silver: metallic light neutral/slightly cool gray
          if (s > 0.24) score += (s - 0.24) * 50;
          if (lab.L < 64) score += (64 - lab.L) * 0.9; // darker -> gray
          if (lab.L > 88) score += (lab.L - 88) * 1.4; // brighter -> white
          if (s <= 0.16 && lab.L >= 68 && lab.L <= 85) {
            score -= 2.0;
          }
          break;

        case 'gray':
          // Gray: neutral mid-dark
          if (s > 0.22) score += (s - 0.22) * 50;
          if (lab.L > 68) score += (lab.L - 68) * 0.9; // lighter -> silver/white
          if (lab.L < 26) score += (26 - lab.L) * 1.0; // darker -> black
          if (s <= 0.16 && lab.L >= 36 && lab.L <= 64) {
            score -= 1.8;
          }
          break;

        case 'white':
          // White: neutral very bright
          if (s > 0.20) score += (s - 0.20) * 55;
          if (lab.L < 82) score += (82 - lab.L) * 1.1;
          if (s <= 0.10 && lab.L >= 88) {
            score -= 2.0;
          }
          break;

        case 'green':
          if (s < 0.22) score += 12;
          if (h < 75 || h > 175) score += 12;
          break;

        case 'blue':
          if (s < 0.22) score += 12;
          if (h < 180 || h > 258) score += 12;
          break;

        case 'violet':
          if (s < 0.20) score += 12;
          if (h < 252 || h > 335) score += 12;
          break;
      }

      return { id: ref.id, score: Math.max(0, score) };
    });

    scored.sort((a, b) => a.score - b.score);
    const best = scored[0];
    const second = scored[1];
    const margin = second.score - best.score;

    // Confidence heuristic in [0, 1]
    const distFactor = clamp(1 - best.score / 38, 0, 1);
    const marginFactor = clamp(margin / 14, 0, 1);
    const confidence = clamp(0.55 * distFactor + 0.45 * marginFactor, 0, 1);
    const closeCall = margin < 6.5 || best.score > 20;

    return {
      color: best.id,
      runnerUp: second.id,
      distance: Number(best.score.toFixed(2)),
      runnerUpDistance: Number(second.score.toFixed(2)),
      margin: Number(margin.toFixed(2)),
      confidence: Number(confidence.toFixed(2)),
      closeCall,
      lab,
      hsv,
    };
  }

  /**
   * Format resistance in Ohms using clean engineering units (Ω / kΩ / MΩ / GΩ).
   */
  function formatOhms(ohms) {
    if (typeof ohms !== 'number' || !Number.isFinite(ohms) || ohms < 0) {
      return '—';
    }
    if (ohms === 0) return '0 Ω';

    const units = [
      { threshold: 1e9, suffix: 'GΩ', scale: 1e9 },
      { threshold: 1e6, suffix: 'MΩ', scale: 1e6 },
      { threshold: 1e3, suffix: 'kΩ', scale: 1e3 },
      { threshold: 0, suffix: 'Ω', scale: 1 },
    ];

    const u = units.find((item) => ohms >= item.threshold);
    const scaled = ohms / u.scale;

    // Avoid floating point noise like 4.700000000000001
    let rounded;
    if (scaled >= 100) {
      rounded = Number(scaled.toPrecision(4));
    } else if (scaled >= 10) {
      rounded = Number(scaled.toPrecision(3));
    } else {
      rounded = Number(scaled.toPrecision(3));
    }

    // Handle edge where rounding pushes 999.9 -> 1000
    if (rounded >= 1000 && u.scale < 1e9) {
      return formatOhms(rounded * u.scale);
    }

    const str = String(rounded);
    return `${str} ${u.suffix}`;
  }

  function formatTolerance(tol) {
    if (tol === null || tol === undefined) return null;
    return `±${tol}%`;
  }

  function formatTempco(ppm) {
    if (ppm === null || ppm === undefined) return null;
    return `${ppm} ppm/K`;
  }

  /**
   * Find nearest standard value in an E-series (E24 or E96) using logarithmic ratio distance.
   */
  function findNearestESeries(ohms, series) {
    if (typeof ohms !== 'number' || !Number.isFinite(ohms) || ohms <= 0) {
      return null;
    }
    const decade = Math.floor(Math.log10(ohms));
    let bestVal = null;
    let bestLogDiff = Infinity;

    for (let d = decade - 1; d <= decade + 1; d++) {
      const factor = Math.pow(10, d);
      for (const base of series) {
        const candidate = Number((base * factor).toPrecision(6));
        if (candidate <= 0) continue;
        const logDiff = Math.abs(Math.log(ohms / candidate));
        if (logDiff < bestLogDiff) {
          bestLogDiff = logDiff;
          bestVal = candidate;
        }
      }
    }

    const diffPercent = ((ohms - bestVal) / bestVal) * 100;
    const exact = Math.abs(diffPercent) < 0.05;

    return {
      value: bestVal,
      formatted: formatOhms(bestVal),
      diffPercent: Number(diffPercent.toFixed(2)),
      exact,
    };
  }

  /**
   * Decode a 4, 5, or 6 band color array into resistance value, tolerance, tempco, and E-series matches.
   */
  function decodeBands(bandColors) {
    if (!Array.isArray(bandColors) || ![4, 5, 6].includes(bandColors.length)) {
      return {
        valid: false,
        error: '帯の本数は4本・5本・6本のいずれかにしてください。',
      };
    }

    const count = bandColors.length;
    const roles = BAND_ROLES[count];
    const entries = bandColors.map((id) => COLOR_MAP[id] || null);
    const warnings = [];

    if (entries.some((e) => !e)) {
      return {
        valid: false,
        error: '不明な色が含まれています。',
      };
    }

    const digitCount = count === 4 ? 2 : 3;
    let digits = 0;
    for (let i = 0; i < digitCount; i++) {
      const c = entries[i];
      if (c.digit === null) {
        return {
          valid: false,
          bandCount: count,
          roles,
          error: `${ROLE_LABELS_JA[roles[i]]}に「${c.ja}」は指定できません。`,
        };
      }
      digits = digits * 10 + c.digit;
    }

    if (entries[0].digit === 0 && digits > 0) {
      warnings.push('第1帯が黒（0）になっています。向きが逆の可能性があります。');
    }

    const multEntry = entries[digitCount];
    if (multEntry.multiplier === null) {
      return {
        valid: false,
        bandCount: count,
        roles,
        error: `乗数帯に「${multEntry.ja}」は指定できません。`,
      };
    }

    const ohms = Number((digits * multEntry.multiplier).toPrecision(6));

    const tolEntry = entries[digitCount + 1];
    const tolerance = tolEntry.tolerance;
    if (tolerance === null) {
      warnings.push(`許容差帯の「${tolEntry.ja}」は標準の許容差色ではありません。`);
    }

    let tempco = null;
    if (count === 6) {
      const tcEntry = entries[5];
      tempco = tcEntry.tempco;
      if (tempco === null) {
        warnings.push(`温度係数帯の「${tcEntry.ja}」は標準の温度係数色ではありません。`);
      }
    }

    const e24 = ohms > 0 ? findNearestESeries(ohms, E24_SERIES) : null;
    const e96 = ohms > 0 ? findNearestESeries(ohms, E96_SERIES) : null;

    return {
      valid: true,
      bandCount: count,
      roles,
      bands: bandColors.slice(),
      ohms,
      formatted: formatOhms(ohms),
      tolerance,
      formattedTolerance: formatTolerance(tolerance),
      tempco,
      formattedTempco: formatTempco(tempco),
      e24,
      e96,
      warnings,
    };
  }

  /**
   * Median of a numeric array.
   */
  function median(arr) {
    if (!arr.length) return 0;
    const sorted = arr.slice().sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  /**
   * Median RGB of an array of { r, g, b } objects.
   */
  function medianRgb(samples) {
    return {
      r: Math.round(median(samples.map((s) => s.r))),
      g: Math.round(median(samples.map((s) => s.g))),
      b: Math.round(median(samples.map((s) => s.b))),
    };
  }

  /**
   * Estimate the dominant resistor body color along the 1D line profile
   * using Lab-space density clustering (mode cluster).
   */
  function estimateBodyColor(samples) {
    const labs = samples.map((s) => rgbToLab(s.r, s.g, s.b));
    const n = samples.length;
    const radius = 12;

    let bestIdx = 0;
    let bestScore = -1;

    for (let i = 0; i < n; i++) {
      let count = 0;
      for (let j = 0; j < n; j++) {
        if (deltaE76(labs[i], labs[j]) <= radius) {
          count++;
        }
      }
      // Slight tie-breaker against very dark clusters (unlikely to be resistor body)
      const bodyBonus = labs[i].L > 30 ? 1.0 : 0.75;
      const weighted = count * bodyBonus;
      if (weighted > bestScore) {
        bestScore = weighted;
        bestIdx = i;
      }
    }

    const cluster = [];
    const clusterIndices = [];
    for (let j = 0; j < n; j++) {
      if (deltaE76(labs[bestIdx], labs[j]) <= radius) {
        cluster.push(samples[j]);
        clusterIndices.push(j);
      }
    }

    const rgb = medianRgb(cluster);
    const lab = rgbToLab(rgb.r, rgb.g, rgb.b);
    const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);

    // Measure body internal spread (noise floor)
    const dists = cluster.map((s) => deltaE76(rgbToLab(s.r, s.g, s.b), lab));
    dists.sort((a, b) => a - b);
    const p90 = dists[Math.min(dists.length - 1, Math.floor(dists.length * 0.9))] || 4;

    return {
      rgb,
      lab,
      hsv,
      fraction: cluster.length / n,
      noiseFloor: p90,
      indices: clusterIndices,
    };
  }

  /**
   * Compute white-balance gains anchored to the estimated body color.
   * Matches the body against known resistor body classes (beige/blue/green/gray)
   * and falls back to gray-world normalization for neutral/unknown bodies.
   */
  function computeWhiteBalanceGains(body) {
    const { r, g, b } = body.rgb;
    const { h, s, v } = body.hsv;

    let targetRgb = null;
    let bodyType = 'neutral';

    if (s >= 0.14 && h >= 18 && h <= 62 && v >= 0.35) {
      // Beige / tan carbon-film body
      bodyType = 'beige';
      targetRgb = BODY_REFERENCES[0].rgb;
    } else if (s >= 0.20 && h >= 175 && h <= 238 && v >= 0.30) {
      // Blue metal-film body
      bodyType = 'blue';
      targetRgb = BODY_REFERENCES[1].rgb;
    } else if (s >= 0.16 && h >= 95 && h <= 174 && v >= 0.30) {
      // Pale green body
      bodyType = 'green';
      targetRgb = BODY_REFERENCES[2].rgb;
    } else {
      // Gray-world neutral reference preserving overall brightness target
      bodyType = 'gray';
      const avg = clamp((r + g + b) / 3, 130, 215);
      targetRgb = [avg, avg, avg];
    }

    // Raw gains needed to map measured body to target reference
    const rawR = targetRgb[0] / Math.max(20, r);
    const rawG = targetRgb[1] / Math.max(20, g);
    const rawB = targetRgb[2] / Math.max(20, b);

    // Blend slightly conservatively (80%) and clamp to prevent extreme channel amplification
    const blend = 0.8;
    const gains = {
      r: clamp(1 + (rawR - 1) * blend, 0.72, 1.42),
      g: clamp(1 + (rawG - 1) * blend, 0.72, 1.42),
      b: clamp(1 + (rawB - 1) * blend, 0.72, 1.42),
    };

    return { bodyType, targetRgb, gains };
  }

  function applyWhiteBalance(rgb, gains) {
    return {
      r: Math.round(clamp(rgb.r * gains.r, 0, 255)),
      g: Math.round(clamp(rgb.g * gains.g, 0, 255)),
      b: Math.round(clamp(rgb.b * gains.b, 0, 255)),
    };
  }

  /**
   * 3-point median filter along 1D RGB profile to suppress single-pixel noise
   * while keeping sharp band boundaries intact.
   */
  function medianSmoothProfile(samples) {
    const n = samples.length;
    if (n < 3) return samples.slice();
    const out = new Array(n);
    out[0] = samples[0];
    out[n - 1] = samples[n - 1];
    for (let i = 1; i < n - 1; i++) {
      out[i] = {
        r: median([samples[i - 1].r, samples[i].r, samples[i + 1].r]),
        g: median([samples[i - 1].g, samples[i].g, samples[i + 1].g]),
        b: median([samples[i - 1].b, samples[i].b, samples[i + 1].b]),
      };
    }
    return out;
  }

  /**
   * Segment band runs along the white-balanced 1D profile.
   */
  function segmentBandRuns(wbSamples, wbBodyLab, bodyNoiseFloor) {
    const n = wbSamples.length;
    const labs = wbSamples.map((s) => rgbToLab(s.r, s.g, s.b));
    const dists = labs.map((lab) => deltaE76(lab, wbBodyLab));

    // Adaptive ΔE threshold
    const threshold = clamp(Math.max(13, bodyNoiseFloor * 2.1 + 4), 13, 24);
    const mask = dists.map((d) => d >= threshold);

    // Close tiny 1-2px gaps inside a single band ONLY if both sides have similar color
    const maxGap = Math.max(1, Math.round(n * 0.008));
    let i = 0;
    while (i < n) {
      if (!mask[i]) {
        const gapStart = i;
        while (i < n && !mask[i]) i++;
        const gapEnd = i - 1;
        const gapLen = gapEnd - gapStart + 1;
        if (gapLen <= maxGap && gapStart > 0 && i < n) {
          if (deltaE76(labs[gapStart - 1], labs[i]) < 18) {
            for (let k = gapStart; k <= gapEnd; k++) mask[k] = true;
          }
        }
      } else {
        i++;
      }
    }

    // Extract raw contiguous runs
    const rawRuns = [];
    i = 0;
    while (i < n) {
      if (mask[i]) {
        const start = i;
        while (i < n && mask[i]) i++;
        rawRuns.push({ start, end: i - 1 });
      } else {
        i++;
      }
    }

    // Split abnormally wide runs that contain two touching distinct-colored bands
    const minRunLen = Math.max(2, Math.round(n * 0.014));
    const splitRuns = [];
    for (const run of rawRuns) {
      const len = run.end - run.start + 1;
      if (len >= Math.max(minRunLen * 3, Math.round(n * 0.13))) {
        let bestSplit = -1;
        let bestJump = 0;
        for (let k = run.start + minRunLen; k <= run.end - minRunLen; k++) {
          const jump = deltaE76(labs[k - 1], labs[k + 1]);
          if (jump > bestJump) {
            bestJump = jump;
            bestSplit = k;
          }
        }
        if (bestSplit !== -1 && bestJump > 26) {
          splitRuns.push({ start: run.start, end: bestSplit - 1 });
          splitRuns.push({ start: bestSplit + 1, end: run.end });
          continue;
        }
      }
      splitRuns.push(run);
    }

    // Merge adjacent runs if they were separated by <=2 samples AND share very similar color
    const mergedRuns = [];
    for (const run of splitRuns) {
      const len = run.end - run.start + 1;
      if (len < minRunLen) continue;

      if (mergedRuns.length > 0) {
        const prev = mergedRuns[mergedRuns.length - 1];
        const gap = run.start - prev.end - 1;
        if (gap <= Math.max(2, Math.round(n * 0.01))) {
          const prevMid = Math.floor((prev.start + prev.end) / 2);
          const curMid = Math.floor((run.start + run.end) / 2);
          if (deltaE76(labs[prevMid], labs[curMid]) < 14) {
            prev.end = run.end;
            continue;
          }
        }
      }
      mergedRuns.push({ ...run });
    }

    // Build run descriptors using trimmed interior core to avoid edge blending
    let runs = mergedRuns.map((run) => {
      const len = run.end - run.start + 1;
      const trim = len >= 5 ? Math.floor(len * 0.2) : 0;
      const coreStart = run.start + trim;
      const coreEnd = run.end - trim;
      const coreSamples = wbSamples.slice(coreStart, coreEnd + 1);
      const rgb = medianRgb(coreSamples);
      const lab = rgbToLab(rgb.r, rgb.g, rgb.b);
      const bodyDeltaE = deltaE76(lab, wbBodyLab);

      return {
        start: run.start,
        end: run.end,
        length: len,
        center: (run.start + run.end) / 2 / Math.max(1, n - 1),
        width: len / n,
        touchesStart: run.start === 0,
        touchesEnd: run.end === n - 1,
        rgb,
        lab,
        bodyDeltaE: Number(bodyDeltaE.toFixed(2)),
      };
    });

    // If user slightly overshot the resistor body ends onto the desk/paper background,
    // drop edge-touching runs when there are > 4 runs (or both ends touch with same background color)
    if (runs.length > 4) {
      const first = runs[0];
      const last = runs[runs.length - 1];
      if (first.touchesStart && last.touchesEnd && deltaE76(first.lab, last.lab) < 16 && runs.length >= 6) {
        runs = runs.slice(1, -1);
      } else {
        if (runs.length > 4 && runs[0].touchesStart && runs[0].width > 0.06) {
          runs = runs.slice(1);
        }
        if (runs.length > 4 && runs[runs.length - 1].touchesEnd && runs[runs.length - 1].width > 0.06) {
          runs = runs.slice(0, -1);
        }
      }
    }

    // If still > 6 runs, keep the 6 strongest contrast runs in spatial order
    if (runs.length > 6) {
      const byStrength = runs.slice().sort((a, b) => b.bodyDeltaE - a.bodyDeltaE);
      const kept = new Set(byStrength.slice(0, 6));
      runs = runs.filter((r) => kept.has(r));
    }

    return { runs, threshold: Number(threshold.toFixed(1)) };
  }

  /**
   * Score how plausible an ordered band sequence is under standard resistor rules.
   */
  function orientationRuleScore(colorIds) {
    const n = colorIds.length;
    if (n < 4 || n > 6) return 0;
    let score = 0;

    const first = COLOR_MAP[colorIds[0]];
    const tolIdx = n === 6 ? 4 : n - 1;
    const tol = COLOR_MAP[colorIds[tolIdx]];

    // First digit must be 1..9 (never black, gold, silver)
    if (first && first.digit !== null && first.digit >= 1) score += 3;
    if (first && (first.id === 'gold' || first.id === 'silver')) score -= 6;
    if (first && first.id === 'black') score -= 3;

    // Tolerance band must be a valid tolerance color
    if (tol && tol.tolerance !== null) score += 3;
    else score -= 4;

    if (tol && (tol.id === 'gold' || tol.id === 'silver')) score += 4;

    // For 4-band / 5-band, all digit bands should have valid digits
    const digitCount = n === 4 ? 2 : 3;
    for (let i = 0; i < digitCount; i++) {
      const c = COLOR_MAP[colorIds[i]];
      if (c && c.digit === null) score -= 5;
    }

    if (n === 6) {
      const tc = COLOR_MAP[colorIds[5]];
      if (tc && tc.tempco !== null) score += 2;
      else score -= 3;
    }

    return score;
  }

  /**
   * Decide whether detected bands should be reversed so the tolerance band goes last.
   */
  function orientBands(classifiedRuns) {
    const n = classifiedRuns.length;
    if (n < 2) {
      return {
        bands: classifiedRuns.slice(),
        reversed: false,
        ambiguous: true,
        reason: 'insufficient',
      };
    }

    const firstColor = classifiedRuns[0].classification.color;
    const lastColor = classifiedRuns[n - 1].classification.color;
    const firstIsMetallicTol = firstColor === 'gold' || firstColor === 'silver';
    const lastIsMetallicTol = lastColor === 'gold' || lastColor === 'silver';

    // 1. Metallic tolerance band (gold/silver) always goes last (for 4/5-band)
    if (n <= 5 && firstIsMetallicTol !== lastIsMetallicTol) {
      const reversed = firstIsMetallicTol;
      return {
        bands: reversed ? classifiedRuns.slice().reverse() : classifiedRuns.slice(),
        reversed,
        ambiguous: false,
        reason: 'tolerance-metallic',
      };
    }

    // 2. Gap asymmetry: larger gap before the tolerance (or tempco) band
    if (n >= 4) {
      const gaps = [];
      for (let i = 0; i < n - 1; i++) {
        gaps.push(classifiedRuns[i + 1].center - classifiedRuns[i].center);
      }
      const firstGap = gaps[0];
      const lastGap = gaps[gaps.length - 1];
      const ratio = Math.max(firstGap, lastGap) / Math.max(0.001, Math.min(firstGap, lastGap));

      if (ratio >= 1.28 && Math.abs(lastGap - firstGap) >= 0.03) {
        const reversed = firstGap > lastGap;
        return {
          bands: reversed ? classifiedRuns.slice().reverse() : classifiedRuns.slice(),
          reversed,
          ambiguous: false,
          reason: 'gap-asymmetry',
        };
      }
    }

    // 3. Standard color-role validity rules
    if (n >= 4 && n <= 6) {
      const forwardIds = classifiedRuns.map((r) => r.classification.color);
      const backwardIds = forwardIds.slice().reverse();
      const fwdScore = orientationRuleScore(forwardIds);
      const bwdScore = orientationRuleScore(backwardIds);

      if (Math.abs(fwdScore - bwdScore) >= 3) {
        const reversed = bwdScore > fwdScore;
        return {
          bands: reversed ? classifiedRuns.slice().reverse() : classifiedRuns.slice(),
          reversed,
          ambiguous: false,
          reason: 'color-rules',
        };
      }
    }

    return {
      bands: classifiedRuns.slice(),
      reversed: false,
      ambiguous: true,
      reason: 'ambiguous',
    };
  }

  /**
   * Full pure-JS pipeline: analyze a 1D array of sampled { r, g, b } points
   * along the resistor axis and return body info, detected bands, orientation, and decoded result.
   */
  function analyzeLineSamples(rawSamples) {
    if (!Array.isArray(rawSamples) || rawSamples.length < 20) {
      return {
        ok: false,
        error: '線が短すぎます。抵抗の端から端まで長めになぞってください。',
      };
    }

    const smoothed = medianSmoothProfile(rawSamples);
    const body = estimateBodyColor(smoothed);
    const wb = computeWhiteBalanceGains(body);

    const wbSamples = smoothed.map((s) => applyWhiteBalance(s, wb.gains));
    const wbBodyRgb = applyWhiteBalance(body.rgb, wb.gains);
    const wbBodyLab = rgbToLab(wbBodyRgb.r, wbBodyRgb.g, wbBodyRgb.b);

    // Recompute noise floor in WB space
    const wbBodyDists = body.indices.map((idx) =>
      deltaE76(rgbToLab(wbSamples[idx].r, wbSamples[idx].g, wbSamples[idx].b), wbBodyLab)
    );
    wbBodyDists.sort((a, b) => a - b);
    const wbNoiseFloor =
      wbBodyDists[Math.min(wbBodyDists.length - 1, Math.floor(wbBodyDists.length * 0.9))] || 4;

    const { runs, threshold } = segmentBandRuns(wbSamples, wbBodyLab, wbNoiseFloor);

    const classified = runs.map((run) => ({
      ...run,
      classification: classifyColor(run.rgb),
    }));

    const oriented = orientBands(classified);
    const bandIds = oriented.bands.map((b) => b.classification.color);

    const closeCallIndices = [];
    oriented.bands.forEach((b, idx) => {
      if (b.classification.closeCall) {
        closeCallIndices.push(idx);
      }
    });

    const detectedCount = bandIds.length;
    const decoded = [4, 5, 6].includes(detectedCount) ? decodeBands(bandIds) : null;

    return {
      ok: true,
      body: {
        rawRgb: body.rgb,
        wbRgb: wbBodyRgb,
        type: wb.bodyType,
        fraction: Number(body.fraction.toFixed(2)),
        gains: wb.gains,
      },
      threshold,
      detectedCount,
      bands: oriented.bands,
      bandColors: bandIds,
      orientation: {
        reversed: oriented.reversed,
        ambiguous: oriented.ambiguous,
        reason: oriented.reason,
      },
      closeCallIndices,
      decoded,
    };
  }

  const VIEWPORT_MIN_ZOOM = 1;
  const VIEWPORT_MAX_ZOOM = 8;

  /**
   * Create a viewport state that fits (contain) an image inside the display canvas.
   */
  function createFitViewport(imgW, imgH, viewW, viewH) {
    const safeImgW = Math.max(1, imgW);
    const safeImgH = Math.max(1, imgH);
    const safeViewW = Math.max(1, viewW);
    const safeViewH = Math.max(1, viewH);
    const fitScale = Math.min(safeViewW / safeImgW, safeViewH / safeImgH);
    const scaledW = safeImgW * fitScale;
    const scaledH = safeImgH * fitScale;
    return {
      imgW: safeImgW,
      imgH: safeImgH,
      viewW: safeViewW,
      viewH: safeViewH,
      fitScale,
      zoom: VIEWPORT_MIN_ZOOM,
      scale: fitScale,
      offsetX: (safeViewW - scaledW) / 2,
      offsetY: (safeViewH - scaledH) / 2,
    };
  }

  /**
   * Clamp zoom to [1, 8] and keep image within viewport bounds (centered when smaller than viewport).
   */
  function clampViewport(vp) {
    const zoom = clamp(vp.zoom, VIEWPORT_MIN_ZOOM, VIEWPORT_MAX_ZOOM);
    const scale = vp.fitScale * zoom;
    const scaledW = vp.imgW * scale;
    const scaledH = vp.imgH * scale;
    const offsetX =
      scaledW <= vp.viewW
        ? (vp.viewW - scaledW) / 2
        : clamp(vp.offsetX, vp.viewW - scaledW, 0);
    const offsetY =
      scaledH <= vp.viewH
        ? (vp.viewH - scaledH) / 2
        : clamp(vp.offsetY, vp.viewH - scaledH, 0);
    return {
      imgW: vp.imgW,
      imgH: vp.imgH,
      viewW: vp.viewW,
      viewH: vp.viewH,
      fitScale: vp.fitScale,
      zoom,
      scale,
      offsetX,
      offsetY,
    };
  }

  /**
   * Convert canvas CSS coordinates (sx, sy) to image pixel coordinates (ix, iy).
   */
  function screenToImage(sx, sy, vp) {
    return {
      ix: (sx - vp.offsetX) / vp.scale,
      iy: (sy - vp.offsetY) / vp.scale,
    };
  }

  /**
   * Convert image pixel coordinates (ix, iy) to canvas CSS coordinates (sx, sy).
   */
  function imageToScreen(ix, iy, vp) {
    return {
      sx: vp.offsetX + ix * vp.scale,
      sy: vp.offsetY + iy * vp.scale,
    };
  }

  /**
   * Convert canvas CSS coordinates to normalized [0..1] image coordinates.
   */
  function screenToNorm(sx, sy, vp, clampToImage = true) {
    const { ix, iy } = screenToImage(sx, sy, vp);
    let x = ix / vp.imgW;
    let y = iy / vp.imgH;
    if (clampToImage) {
      x = clamp(x, 0, 1);
      y = clamp(y, 0, 1);
    }
    return { x, y };
  }

  /**
   * Convert normalized [0..1] image coordinates to canvas CSS coordinates.
   */
  function normToScreen(nx, ny, vp) {
    return imageToScreen(nx * vp.imgW, ny * vp.imgH, vp);
  }

  /**
   * Zoom viewport to targetZoom while keeping the image point under (focalX, focalY) stationary.
   */
  function zoomViewportAt(vp, targetZoom, focalX, focalY) {
    const { ix, iy } = screenToImage(focalX, focalY, vp);
    const nextZoom = clamp(targetZoom, VIEWPORT_MIN_ZOOM, VIEWPORT_MAX_ZOOM);
    const nextScale = vp.fitScale * nextZoom;
    return clampViewport({
      ...vp,
      zoom: nextZoom,
      scale: nextScale,
      offsetX: focalX - ix * nextScale,
      offsetY: focalY - iy * nextScale,
    });
  }

  /**
   * Pan viewport by screen CSS pixel deltas (dx, dy).
   */
  function panViewport(vp, dx, dy) {
    return clampViewport({
      ...vp,
      offsetX: vp.offsetX + dx,
      offsetY: vp.offsetY + dy,
    });
  }

  /**
   * Apply simultaneous two-finger pinch zoom and midpoint translation.
   */
  function pinchViewport(vp, prev, next) {
    const { ix, iy } = screenToImage(prev.midX, prev.midY, vp);
    const ratio = prev.dist > 1 && next.dist > 1 ? next.dist / prev.dist : 1;
    const nextZoom = clamp(vp.zoom * ratio, VIEWPORT_MIN_ZOOM, VIEWPORT_MAX_ZOOM);
    const nextScale = vp.fitScale * nextZoom;
    return clampViewport({
      ...vp,
      zoom: nextZoom,
      scale: nextScale,
      offsetX: next.midX - ix * nextScale,
      offsetY: next.midY - iy * nextScale,
    });
  }

  /**
   * Update viewport for a resized canvas while preserving zoom and the image point at viewport center.
   */
  function resizeViewport(vp, newViewW, newViewH) {
    const centerImg = screenToImage(vp.viewW / 2, vp.viewH / 2, vp);
    const base = createFitViewport(vp.imgW, vp.imgH, newViewW, newViewH);
    const nextZoom = clamp(vp.zoom, VIEWPORT_MIN_ZOOM, VIEWPORT_MAX_ZOOM);
    const nextScale = base.fitScale * nextZoom;
    return clampViewport({
      ...base,
      zoom: nextZoom,
      scale: nextScale,
      offsetX: base.viewW / 2 - centerImg.ix * nextScale,
      offsetY: base.viewH / 2 - centerImg.iy * nextScale,
    });
  }

  /**
   * Compute zoom-independent, image-resolution sampling geometry along a normalized line.
   * Perpendicular averaging half-width scales with resistor line length in image pixels (~1.5%, clamped 2..16px),
   * roughly equivalent to ±4px on a 300px resistor while remaining invariant to display size and zoom.
   */
  function computeSamplingParams(line, imgW, imgH) {
    const x0 = line.x0 * (imgW - 1);
    const y0 = line.y0 * (imgH - 1);
    const x1 = line.x1 * (imgW - 1);
    const y1 = line.y1 * (imgH - 1);
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    const sampleCount = clamp(Math.round(len), 160, 360);
    const halfWidth = clamp(Math.round(len * 0.015), 2, 16);
    return { x0, y0, x1, y1, dx, dy, len, sampleCount, halfWidth };
  }

  return {
    COLORS,
    COLOR_MAP,
    E24_SERIES,
    E96_SERIES,
    BAND_ROLES,
    ROLE_LABELS_JA,
    VIEWPORT_MIN_ZOOM,
    VIEWPORT_MAX_ZOOM,
    rgbToHsv,
    rgbToLab,
    deltaE76,
    deltaE2000,
    classifyColor,
    formatOhms,
    formatTolerance,
    formatTempco,
    findNearestESeries,
    decodeBands,
    estimateBodyColor,
    computeWhiteBalanceGains,
    orientBands,
    analyzeLineSamples,
    createFitViewport,
    clampViewport,
    screenToImage,
    imageToScreen,
    screenToNorm,
    normToScreen,
    zoomViewportAt,
    panViewport,
    pinchViewport,
    resizeViewport,
    computeSamplingParams,
  };
});
