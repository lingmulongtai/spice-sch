'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const decode = require('./decode.js');

test('color table and E-series integrity', () => {
  assert.equal(decode.COLORS.length, 12);
  assert.equal(decode.E24_SERIES.length, 24);
  assert.equal(decode.E96_SERIES.length, 96);
});

test('4-band decoding: brown-black-red-gold = 1 kΩ ±5%', () => {
  const res = decode.decodeBands(['brown', 'black', 'red', 'gold']);
  assert.equal(res.valid, true);
  assert.equal(res.ohms, 1000);
  assert.equal(res.formatted, '1 kΩ');
  assert.equal(res.tolerance, 5);
  assert.equal(res.formattedTolerance, '±5%');
  assert.equal(res.e24.formatted, '1 kΩ');
  assert.equal(res.e24.exact, true);
});

test('4-band decoding: sub-ohm gold and silver multipliers', () => {
  const r1 = decode.decodeBands(['red', 'violet', 'silver', 'gold']);
  assert.equal(r1.valid, true);
  assert.equal(r1.ohms, 0.27);
  assert.equal(r1.formatted, '0.27 Ω');
  assert.equal(r1.formattedTolerance, '±5%');

  const r2 = decode.decodeBands(['yellow', 'violet', 'gold', 'silver']);
  assert.equal(r2.valid, true);
  assert.equal(r2.ohms, 4.7);
  assert.equal(r2.formatted, '4.7 Ω');
  assert.equal(r2.formattedTolerance, '±10%');
});

test('5-band decoding: yellow-violet-black-brown-brown = 4.7 kΩ ±1%', () => {
  const res = decode.decodeBands(['yellow', 'violet', 'black', 'brown', 'brown']);
  assert.equal(res.valid, true);
  assert.equal(res.ohms, 4700);
  assert.equal(res.formatted, '4.7 kΩ');
  assert.equal(res.tolerance, 1);
  assert.equal(res.formattedTolerance, '±1%');
  assert.equal(res.e24.formatted, '4.7 kΩ');
  assert.equal(res.e24.exact, true);
});

test('5-band decoding: megaohm value with 0.5% tolerance', () => {
  const res = decode.decodeBands(['brown', 'black', 'black', 'yellow', 'green']);
  assert.equal(res.valid, true);
  assert.equal(res.ohms, 1e6);
  assert.equal(res.formatted, '1 MΩ');
  assert.equal(res.formattedTolerance, '±0.5%');
});

test('6-band decoding: includes temperature coefficient', () => {
  const res = decode.decodeBands(['brown', 'black', 'black', 'red', 'brown', 'brown']);
  assert.equal(res.valid, true);
  assert.equal(res.ohms, 10000);
  assert.equal(res.formatted, '10 kΩ');
  assert.equal(res.formattedTolerance, '±1%');
  assert.equal(res.tempco, 100);
  assert.equal(res.formattedTempco, '100 ppm/K');

  const res2 = decode.decodeBands(['orange', 'orange', 'black', 'brown', 'violet', 'blue']);
  assert.equal(res2.valid, true);
  assert.equal(res2.ohms, 3300);
  assert.equal(res2.formatted, '3.3 kΩ');
  assert.equal(res2.formattedTolerance, '±0.1%');
  assert.equal(res2.formattedTempco, '10 ppm/K');
});

test('invalid band combinations are rejected cleanly', () => {
  const badDigit = decode.decodeBands(['gold', 'black', 'red', 'gold']);
  assert.equal(badDigit.valid, false);
  assert.match(badDigit.error, /第1帯/);

  const badCount = decode.decodeBands(['brown', 'black', 'red']);
  assert.equal(badCount.valid, false);
});

test('resistance formatting across decades', () => {
  assert.equal(decode.formatOhms(0), '0 Ω');
  assert.equal(decode.formatOhms(0.47), '0.47 Ω');
  assert.equal(decode.formatOhms(4.7), '4.7 Ω');
  assert.equal(decode.formatOhms(220), '220 Ω');
  assert.equal(decode.formatOhms(1000), '1 kΩ');
  assert.equal(decode.formatOhms(4700), '4.7 kΩ');
  assert.equal(decode.formatOhms(47500), '47.5 kΩ');
  assert.equal(decode.formatOhms(1000000), '1 MΩ');
  assert.equal(decode.formatOhms(2200000), '2.2 MΩ');
  assert.equal(decode.formatOhms(1000000000), '1 GΩ');
});

test('E24 and E96 nearest standard values including decade wraparound', () => {
  const near = decode.findNearestESeries(4800, decode.E24_SERIES);
  assert.equal(near.value, 4700);
  assert.equal(near.formatted, '4.7 kΩ');
  assert.equal(near.exact, false);

  const near96 = decode.findNearestESeries(4800, decode.E96_SERIES);
  assert.equal(near96.value, 4750);
  assert.equal(near96.formatted, '4.75 kΩ');

  // Decade wraparound: 9.9 kΩ is closest to 10 kΩ
  const wrap = decode.findNearestESeries(9900, decode.E24_SERIES);
  assert.equal(wrap.value, 10000);
  assert.equal(wrap.formatted, '10 kΩ');
});

test('classification of canonical RGB values for all 12 resistor colors', () => {
  for (const color of decode.COLORS) {
    const result = decode.classifyColor(color.rgb);
    assert.equal(
      result.color,
      color.id,
      `Expected canonical RGB [${color.rgb}] to classify as ${color.id}, got ${result.color} (d=${result.distance}, runnerUp=${result.runnerUp} ${result.runnerUpDistance})`
    );
  }
});

test('classification of realistic non-canonical RGB variants', () => {
  // Slightly shaded/warmed variants
  assert.equal(decode.classifyColor([18, 18, 22]).color, 'black');
  assert.equal(decode.classifyColor([118, 60, 26]).color, 'brown');
  assert.equal(decode.classifyColor([198, 32, 34]).color, 'red');
  assert.equal(decode.classifyColor([236, 118, 24]).color, 'orange');
  assert.equal(decode.classifyColor([235, 206, 22]).color, 'yellow');
  assert.equal(decode.classifyColor([30, 132, 58]).color, 'green');
  assert.equal(decode.classifyColor([28, 82, 184]).color, 'blue');
  assert.equal(decode.classifyColor([124, 52, 166]).color, 'violet');
  assert.equal(decode.classifyColor([118, 120, 124]).color, 'gray');
  assert.equal(decode.classifyColor([245, 246, 244]).color, 'white');
  assert.equal(decode.classifyColor([192, 158, 70]).color, 'gold');
  assert.equal(decode.classifyColor([182, 188, 195]).color, 'silver');
});

/**
 * Helper to synthesize a 1D line sample profile for a resistor.
 */
function makeSyntheticProfile({ bodyRgb, bands, length = 300, lightingGain = [1, 1, 1] }) {
  const samples = [];
  for (let i = 0; i < length; i++) {
    const t = i / (length - 1);
    let rgb = bodyRgb;
    for (const b of bands) {
      if (t >= b.start && t <= b.end) {
        rgb = decode.COLOR_MAP[b.color].rgb;
        break;
      }
    }
    samples.push({
      r: Math.min(255, Math.round(rgb[0] * lightingGain[0])),
      g: Math.min(255, Math.round(rgb[1] * lightingGain[1])),
      b: Math.min(255, Math.round(rgb[2] * lightingGain[2])),
    });
  }
  return samples;
}

test('analyzeLineSamples: beige 4-band resistor (1 kΩ ±5%) including reversed input', () => {
  const forward = makeSyntheticProfile({
    bodyRgb: [212, 180, 132],
    bands: [
      { color: 'brown', start: 0.14, end: 0.21 },
      { color: 'black', start: 0.30, end: 0.37 },
      { color: 'red', start: 0.46, end: 0.53 },
      { color: 'gold', start: 0.74, end: 0.81 },
    ],
  });

  const resFwd = decode.analyzeLineSamples(forward);
  assert.equal(resFwd.ok, true);
  assert.deepEqual(resFwd.bandColors, ['brown', 'black', 'red', 'gold']);
  assert.equal(resFwd.orientation.reversed, false);
  assert.equal(resFwd.decoded.formatted, '1 kΩ');
  assert.equal(resFwd.decoded.formattedTolerance, '±5%');

  // Reversed drag direction (right-to-left) must auto-orient gold last
  const resRev = decode.analyzeLineSamples(forward.slice().reverse());
  assert.equal(resRev.ok, true);
  assert.deepEqual(resRev.bandColors, ['brown', 'black', 'red', 'gold']);
  assert.equal(resRev.orientation.reversed, true);
  assert.equal(resRev.decoded.formatted, '1 kΩ');
});

test('analyzeLineSamples: blue 5-band metal-film resistor (4.7 kΩ ±1%) under warm lighting', () => {
  const samples = makeSyntheticProfile({
    bodyRgb: [90, 158, 206],
    lightingGain: [1.08, 0.98, 0.86], // warm indoor light shift
    bands: [
      { color: 'yellow', start: 0.11, end: 0.17 },
      { color: 'violet', start: 0.25, end: 0.31 },
      { color: 'black', start: 0.39, end: 0.45 },
      { color: 'brown', start: 0.53, end: 0.59 },
      { color: 'brown', start: 0.77, end: 0.83 }, // wider gap before tolerance
    ],
  });

  const res = decode.analyzeLineSamples(samples);
  assert.equal(res.ok, true);
  assert.equal(res.body.type, 'blue');
  assert.deepEqual(res.bandColors, ['yellow', 'violet', 'black', 'brown', 'brown']);
  assert.equal(res.decoded.formatted, '4.7 kΩ');
  assert.equal(res.decoded.formattedTolerance, '±1%');
});

test('analyzeLineSamples: 6-band precision resistor with slight white-background overshoot', () => {
  const base = makeSyntheticProfile({
    bodyRgb: [90, 158, 206],
    length: 320,
    bands: [
      { color: 'brown', start: 0.14, end: 0.19 },
      { color: 'black', start: 0.25, end: 0.30 },
      { color: 'black', start: 0.36, end: 0.41 },
      { color: 'red', start: 0.47, end: 0.52 },
      { color: 'brown', start: 0.66, end: 0.71 },
      { color: 'brown', start: 0.79, end: 0.84 },
    ],
  });
  // Add small white paper overshoot at both ends of the dragged line
  const whitePaper = Array.from({ length: 18 }, () => ({ r: 245, g: 245, b: 243 }));
  const samples = [...whitePaper, ...base, ...whitePaper];

  const res = decode.analyzeLineSamples(samples);
  assert.equal(res.ok, true);
  assert.equal(res.detectedCount, 6);
  assert.deepEqual(res.bandColors, ['brown', 'black', 'black', 'red', 'brown', 'brown']);
  assert.equal(res.decoded.formatted, '10 kΩ');
  assert.equal(res.decoded.formattedTolerance, '±1%');
  assert.equal(res.decoded.formattedTempco, '100 ppm/K');
});

test('viewport fit and screen<->image coordinate round-trip', () => {
  // Wide image (1600x800) inside 400x300 viewport -> letterboxed vertically
  const vp = decode.createFitViewport(1600, 800, 400, 300);
  assert.equal(vp.fitScale, 0.25);
  assert.equal(vp.zoom, 1);
  assert.equal(vp.offsetX, 0);
  assert.equal(vp.offsetY, 50);

  const s = decode.imageToScreen(800, 400, vp);
  assert.equal(s.sx, 200);
  assert.equal(s.sy, 150);

  const img = decode.screenToImage(s.sx, s.sy, vp);
  assert.equal(img.ix, 800);
  assert.equal(img.iy, 400);

  const norm = decode.screenToNorm(s.sx, s.sy, vp);
  assert.equal(norm.x, 0.5);
  assert.equal(norm.y, 0.5);
});

test('zoomViewportAt pins focal image point and clamps zoom/bounds', () => {
  const fit = decode.createFitViewport(2000, 1000, 500, 400);
  const focalX = 320;
  const focalY = 230;
  const before = decode.screenToImage(focalX, focalY, fit);

  const zoomed = decode.zoomViewportAt(fit, 4, focalX, focalY);
  assert.equal(zoomed.zoom, 4);
  const after = decode.screenToImage(focalX, focalY, zoomed);
  assert.ok(Math.abs(after.ix - before.ix) < 1e-6);
  assert.ok(Math.abs(after.iy - before.iy) < 1e-6);

  // Normalized line point maps back to identical image coordinate after zoom + pan
  const linePt = { x: 0.35, y: 0.62 };
  const panned = decode.panViewport(zoomed, -60, 45);
  const screenPt = decode.normToScreen(linePt.x, linePt.y, panned);
  const roundTrip = decode.screenToNorm(screenPt.sx, screenPt.sy, panned);
  assert.ok(Math.abs(roundTrip.x - linePt.x) < 1e-9);
  assert.ok(Math.abs(roundTrip.y - linePt.y) < 1e-9);

  // Zoom clamping to [1, 8]
  const overMax = decode.zoomViewportAt(fit, 20, 250, 200);
  assert.equal(overMax.zoom, decode.VIEWPORT_MAX_ZOOM);
  const underMin = decode.zoomViewportAt(zoomed, 0.2, 250, 200);
  assert.equal(underMin.zoom, decode.VIEWPORT_MIN_ZOOM);
  assert.equal(underMin.offsetX, fit.offsetX);
  assert.equal(underMin.offsetY, fit.offsetY);
});

test('pinchViewport zooms around pinch midpoint and translates simultaneously', () => {
  const fit = decode.createFitViewport(1200, 900, 400, 300);
  const prev = { midX: 180, midY: 140, dist: 100 };
  const next = { midX: 210, midY: 165, dist: 250 };
  const anchorImg = decode.screenToImage(prev.midX, prev.midY, fit);

  const pinched = decode.pinchViewport(fit, prev, next);
  assert.ok(Math.abs(pinched.zoom - 2.5) < 1e-9);
  const movedScreen = decode.imageToScreen(anchorImg.ix, anchorImg.iy, pinched);
  assert.ok(Math.abs(movedScreen.sx - next.midX) < 1e-6);
  assert.ok(Math.abs(movedScreen.sy - next.midY) < 1e-6);
});

test('resizeViewport preserves zoom and centered image point', () => {
  const fit = decode.createFitViewport(1600, 1200, 400, 300);
  const zoomed = decode.panViewport(decode.zoomViewportAt(fit, 3, 200, 150), -40, 25);
  const centerBefore = decode.screenToImage(zoomed.viewW / 2, zoomed.viewH / 2, zoomed);

  const resized = decode.resizeViewport(zoomed, 600, 450);
  assert.equal(resized.zoom, 3);
  const centerAfter = decode.screenToImage(resized.viewW / 2, resized.viewH / 2, resized);
  assert.ok(Math.abs(centerAfter.ix - centerBefore.ix) < 1e-6);
  assert.ok(Math.abs(centerAfter.iy - centerBefore.iy) < 1e-6);
});

test('computeSamplingParams depends only on image geometry, not display or zoom', () => {
  const line = { x0: 0.2, y0: 0.5, x1: 0.8, y1: 0.5 };
  const pSmall = decode.computeSamplingParams(line, 500, 400);
  assert.ok(Math.abs(pSmall.len - 299.4) < 0.5);
  assert.equal(pSmall.halfWidth, 4); // ~±4px on a ~300px resistor
  assert.equal(pSmall.sampleCount, 299);

  const pHiRes = decode.computeSamplingParams(line, 4000, 3000);
  assert.equal(pHiRes.sampleCount, 360);
  assert.equal(pHiRes.halfWidth, 16);
});


