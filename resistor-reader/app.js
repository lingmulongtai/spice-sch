(function () {
  'use strict';

  const D = window.ResistorDecode;

  // DOM elements
  const tipsToggleBtn = document.getElementById('tipsToggleBtn');
  const tipsPopover = document.getElementById('tipsPopover');
  const cameraInput = document.getElementById('cameraInput');
  const fileInput = document.getElementById('fileInput');
  const cameraBtn = document.getElementById('cameraBtn');
  const fileBtn = document.getElementById('fileBtn');
  const replacePhotoBtn = document.getElementById('replacePhotoBtn');
  const clearLineBtn = document.getElementById('clearLineBtn');
  const photoToolbar = document.getElementById('photoToolbar');
  const canvasStatus = document.getElementById('canvasStatus');
  const dropZone = document.getElementById('dropZone');
  const canvasStage = document.getElementById('canvasStage');
  const photoCanvas = document.getElementById('photoCanvas');
  const canvasGuide = document.getElementById('canvasGuide');
  const analysisMeta = document.getElementById('analysisMeta');

  const segButtons = Array.from(document.querySelectorAll('.seg-btn'));
  const reverseBtn = document.getElementById('reverseBtn');
  const resistanceValueEl = document.getElementById('resistanceValue');
  const toleranceValueEl = document.getElementById('toleranceValue');
  const tempcoValueEl = document.getElementById('tempcoValue');
  const decodeErrorEl = document.getElementById('decodeError');
  const eSeriesRow = document.getElementById('eSeriesRow');
  const e24Info = document.getElementById('e24Info');
  const e96Info = document.getElementById('e96Info');
  const resistorSvg = document.getElementById('resistorSvg');
  const bandChipsEl = document.getElementById('bandChips');
  const modeBadgeEl = document.getElementById('modeBadge');
  const hintBoxEl = document.getElementById('hintBox');

  const ctx = photoCanvas.getContext('2d');

  // Default band presets when switching counts manually
  const DEFAULT_BANDS = {
    4: ['brown', 'black', 'red', 'gold'],
    5: ['yellow', 'violet', 'black', 'brown', 'brown'],
    6: ['brown', 'black', 'black', 'red', 'brown', 'brown'],
  };

  // App state
  const state = {
    bandCount: 4,
    bands: DEFAULT_BANDS[4].slice(),
    sourceMode: 'manual', // 'manual' | 'photo'
    bodyType: 'beige',
    image: null,
    offscreen: null, // full/capped source image canvas for pixel sampling
    displayWidth: 0,
    displayHeight: 0,
    line: null, // { x0, y0, x1, y1 } in normalized [0..1] image coordinates
    dragMode: null, // 'new' | 'start' | 'end'
    pendingTapStart: null, // { x, y } in normalized coords for tap-then-tap
    lastAnalysis: null,
    openDropdownIndex: -1,
    focusedOptionIndex: -1,
  };

  // --- Utilities ---

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function formatMultiplierShort(mult) {
    if (mult === null || mult === undefined) return '非標準';
    if (mult >= 1e9) return '×1G';
    if (mult >= 1e6) return `×${mult / 1e6}M`;
    if (mult >= 1e3) return `×${mult / 1e3}k`;
    if (mult >= 1) return `×${mult}`;
    return `×${mult}`;
  }

  function roleMeaningForColor(colorId, role) {
    const c = D.COLOR_MAP[colorId];
    if (!c) return '—';
    if (role === 'digit1' || role === 'digit2' || role === 'digit3') {
      return c.digit !== null ? `${c.digit}` : '非標準';
    }
    if (role === 'multiplier') {
      return formatMultiplierShort(c.multiplier);
    }
    if (role === 'tolerance') {
      return c.tolerance !== null ? `±${c.tolerance}%` : '非標準';
    }
    if (role === 'tempco') {
      return c.tempco !== null ? `${c.tempco} ppm` : '非標準';
    }
    return '—';
  }

  function isColorStandardForRole(colorId, role) {
    const c = D.COLOR_MAP[colorId];
    if (!c) return false;
    if (role === 'digit1' || role === 'digit2' || role === 'digit3') return c.digit !== null;
    if (role === 'multiplier') return c.multiplier !== null;
    if (role === 'tolerance') return c.tolerance !== null;
    if (role === 'tempco') return c.tempco !== null;
    return true;
  }

  function swatchClassAndStyle(colorId) {
    const c = D.COLOR_MAP[colorId];
    if (colorId === 'gold') return { cls: 'color-swatch metallic-gold', bg: '' };
    if (colorId === 'silver') return { cls: 'color-swatch metallic-silver', bg: '' };
    return { cls: 'color-swatch', bg: c ? c.hex : '#cccccc' };
  }

  // --- Image Loading & Canvas Scaling ---

  function loadImageFile(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      setupLoadedImage(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      canvasStatus.textContent = '画像を読み込めませんでした。別のファイルをお試しください。';
    };
    img.src = url;
  }

  function setupLoadedImage(img) {
    state.image = img;
    state.line = null;
    state.pendingTapStart = null;
    state.lastAnalysis = null;

    // Prepare offscreen canvas capped at 1600px on longest side for fast, sharp pixel reads
    const maxDim = 1600;
    let ow = img.naturalWidth || img.width;
    let oh = img.naturalHeight || img.height;
    if (Math.max(ow, oh) > maxDim) {
      const ratio = maxDim / Math.max(ow, oh);
      ow = Math.round(ow * ratio);
      oh = Math.round(oh * ratio);
    }
    const off = document.createElement('canvas');
    off.width = ow;
    off.height = oh;
    const octx = off.getContext('2d', { willReadFrequently: true });
    octx.drawImage(img, 0, 0, ow, oh);
    state.offscreen = off;

    dropZone.hidden = true;
    canvasStage.hidden = false;
    photoToolbar.hidden = false;
    clearLineBtn.hidden = true;
    canvasGuide.hidden = false;
    analysisMeta.hidden = true;
    canvasStatus.textContent = '抵抗本体の端から端へなぞってください';

    resizeDisplayCanvas();
    drawCanvas();
  }

  function resizeDisplayCanvas() {
    if (!state.offscreen) return;
    const stageWidth = Math.max(260, Math.floor(canvasStage.clientWidth || 340));
    const maxHeight = Math.min(460, Math.floor(window.innerHeight * 0.52));
    const aspect = state.offscreen.width / state.offscreen.height;

    let dw = stageWidth;
    let dh = Math.round(dw / aspect);
    if (dh > maxHeight) {
      dh = maxHeight;
      dw = Math.round(dh * aspect);
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.displayWidth = dw;
    state.displayHeight = dh;

    photoCanvas.width = Math.round(dw * dpr);
    photoCanvas.height = Math.round(dh * dpr);
    photoCanvas.style.width = `${dw}px`;
    photoCanvas.style.height = `${dh}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawCanvas() {
    if (!state.offscreen) return;
    const dw = state.displayWidth;
    const dh = state.displayHeight;
    ctx.clearRect(0, 0, dw, dh);
    ctx.drawImage(state.offscreen, 0, 0, dw, dh);

    if (state.pendingTapStart && !state.line) {
      const px = state.pendingTapStart.x * dw;
      const py = state.pendingTapStart.y * dh;
      drawHandle(px, py, '始点');
    }

    if (!state.line) return;

    const x0 = state.line.x0 * dw;
    const y0 = state.line.y0 * dh;
    const x1 = state.line.x1 * dw;
    const y1 = state.line.y1 * dh;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);

    if (len >= 4) {
      const nx = (-dy / len) * 5;
      const ny = (dx / len) * 5;

      // Subtle translucent sampling strip corridor
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x0 + nx, y0 + ny);
      ctx.lineTo(x1 + nx, y1 + ny);
      ctx.lineTo(x1 - nx, y1 - ny);
      ctx.lineTo(x0 - nx, y0 - ny);
      ctx.closePath();
      ctx.fillStyle = 'rgba(37, 99, 235, 0.16)';
      ctx.fill();

      // White outer line for contrast on dark or bright resistors
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Accent inner line
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.strokeStyle = '#1d4ed8';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Draw detected band tick marks along the line
      if (state.lastAnalysis && state.lastAnalysis.ok && state.lastAnalysis.bands.length > 0) {
        const rev = state.lastAnalysis.orientation.reversed;
        for (const band of state.lastAnalysis.bands) {
          // band.center is in original drag direction (0..1)
          const t = band.center;
          const bx = x0 + dx * t;
          const by = y0 + dy * t;
          const c = D.COLOR_MAP[band.classification.color];
          ctx.beginPath();
          ctx.arc(bx, by, 5.5, 0, Math.PI * 2);
          ctx.fillStyle = c ? c.hex : '#fff';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = band.classification.closeCall ? '#f59e0b' : '#ffffff';
          ctx.stroke();
        }
        // Small directional arrow tip on the reading-order end
        const endX = rev ? x0 : x1;
        const endY = rev ? y0 : y1;
        ctx.beginPath();
        ctx.arc(endX, endY, 10, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(29, 78, 216, 0.35)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }

    drawHandle(x0, y0);
    drawHandle(x1, y1);
  }

  function drawHandle(x, y) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#1d4ed8';
    ctx.stroke();
    ctx.restore();
  }

  // --- Pointer Line Drawing ---

  function getCanvasNormPoint(ev) {
    const rect = photoCanvas.getBoundingClientRect();
    const x = clamp((ev.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const y = clamp((ev.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    return { x, y, px: x * state.displayWidth, py: y * state.displayHeight };
  }

  photoCanvas.addEventListener('pointerdown', (ev) => {
    if (!state.offscreen) return;
    ev.preventDefault();
    photoCanvas.setPointerCapture(ev.pointerId);

    const pt = getCanvasNormPoint(ev);
    const handleHitRadius = 22;

    if (state.line) {
      const sx = state.line.x0 * state.displayWidth;
      const sy = state.line.y0 * state.displayHeight;
      const ex = state.line.x1 * state.displayWidth;
      const ey = state.line.y1 * state.displayHeight;

      if (Math.hypot(pt.px - sx, pt.py - sy) <= handleHitRadius) {
        state.dragMode = 'start';
        return;
      }
      if (Math.hypot(pt.px - ex, pt.py - ey) <= handleHitRadius) {
        state.dragMode = 'end';
        return;
      }
    }

    // If user previously tapped a start point, complete the line with this tap
    if (state.pendingTapStart) {
      const distPx = Math.hypot(
        (pt.x - state.pendingTapStart.x) * state.displayWidth,
        (pt.y - state.pendingTapStart.y) * state.displayHeight
      );
      if (distPx >= 18) {
        state.line = {
          x0: state.pendingTapStart.x,
          y0: state.pendingTapStart.y,
          x1: pt.x,
          y1: pt.y,
        };
        state.pendingTapStart = null;
        state.dragMode = 'end';
        drawCanvas();
        return;
      }
    }

    state.dragMode = 'new';
    state.lastAnalysis = null;
    state.line = { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y };
    drawCanvas();
  });

  photoCanvas.addEventListener('pointermove', (ev) => {
    if (!state.dragMode || !state.line) return;
    ev.preventDefault();
    const pt = getCanvasNormPoint(ev);

    if (state.dragMode === 'start') {
      state.line.x0 = pt.x;
      state.line.y0 = pt.y;
    } else {
      state.line.x1 = pt.x;
      state.line.y1 = pt.y;
    }
    drawCanvas();
  });

  function finishLineGesture() {
    if (!state.dragMode || !state.line) return;
    const mode = state.dragMode;
    state.dragMode = null;

    const dx = (state.line.x1 - state.line.x0) * state.displayWidth;
    const dy = (state.line.y1 - state.line.y0) * state.displayHeight;
    const dist = Math.hypot(dx, dy);

    if (dist < 18) {
      // Short tap: keep as start anchor for tap-then-tap workflow
      if (mode === 'new') {
        state.pendingTapStart = { x: state.line.x0, y: state.line.y0 };
        state.line = null;
        canvasStatus.textContent = '反対側の端をタップしてください';
        drawCanvas();
      }
      return;
    }

    state.pendingTapStart = null;
    canvasGuide.hidden = true;
    clearLineBtn.hidden = false;
    runLineAnalysis();
  }

  photoCanvas.addEventListener('pointerup', finishLineGesture);
  photoCanvas.addEventListener('pointercancel', () => {
    state.dragMode = null;
  });

  // --- Pixel Sampling Along Line (±4px Perpendicular Strip) ---

  function sampleLinePixels() {
    const off = state.offscreen;
    const octx = off.getContext('2d', { willReadFrequently: true });
    const ow = off.width;
    const oh = off.height;
    const imgData = octx.getImageData(0, 0, ow, oh).data;

    const x0 = state.line.x0 * (ow - 1);
    const y0 = state.line.y0 * (oh - 1);
    const x1 = state.line.x1 * (ow - 1);
    const y1 = state.line.y1 * (oh - 1);

    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 12) return [];

    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty;
    const ny = tx;

    // Sample count scaled cleanly between 160 and 360 points
    const sampleCount = clamp(Math.round(len), 160, 360);
    // Perpendicular strip half-width (~±4 display px, scaled gently to offscreen resolution)
    const imgPerDisplay = ow / Math.max(1, state.displayWidth);
    const halfWidth = clamp(Math.round(4 * imgPerDisplay), 3, 9);

    const samples = new Array(sampleCount);

    for (let i = 0; i < sampleCount; i++) {
      const t = i / (sampleCount - 1);
      const cx = x0 + dx * t;
      const cy = y0 + dy * t;

      const stripPixels = [];
      for (let d = -halfWidth; d <= halfWidth; d++) {
        const px = Math.round(cx + nx * d);
        const py = Math.round(cy + ny * d);
        if (px < 0 || px >= ow || py < 0 || py >= oh) continue;
        const idx = (py * ow + px) * 4;
        const r = imgData[idx];
        const g = imgData[idx + 1];
        const b = imgData[idx + 2];
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        stripPixels.push({ r, g, b, luma });
      }

      if (stripPixels.length === 0) {
        samples[i] = { r: 128, g: 128, b: 128 };
        continue;
      }

      // Trimmed mean: discard brightest 20% in the perpendicular strip to suppress specular glare
      stripPixels.sort((a, b) => a.luma - b.luma);
      const keepCount = Math.max(1, Math.ceil(stripPixels.length * 0.8));
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let k = 0; k < keepCount; k++) {
        sr += stripPixels[k].r;
        sg += stripPixels[k].g;
        sb += stripPixels[k].b;
      }
      samples[i] = {
        r: Math.round(sr / keepCount),
        g: Math.round(sg / keepCount),
        b: Math.round(sb / keepCount),
      };
    }

    return samples;
  }

  function runLineAnalysis() {
    const samples = sampleLinePixels();
    const result = D.analyzeLineSamples(samples);
    state.lastAnalysis = result;

    if (!result.ok) {
      canvasStatus.textContent = result.error;
      drawCanvas();
      return;
    }

    state.sourceMode = 'photo';
    state.bodyType = result.body.type === 'blue' ? 'blue' : 'beige';

    if ([4, 5, 6].includes(result.detectedCount)) {
      state.bandCount = result.detectedCount;
      state.bands = result.bandColors.slice();
    } else if (result.detectedCount > 0) {
      // Partial detection: fit into 4-band (or current count) so user can tweak the rest
      const target = result.detectedCount <= 4 ? 4 : result.detectedCount === 5 ? 5 : 6;
      state.bandCount = target;
      const fallback = DEFAULT_BANDS[target];
      const merged = [];
      for (let i = 0; i < target; i++) {
        merged.push(result.bandColors[i] || fallback[i]);
      }
      state.bands = merged;
    }

    canvasStatus.textContent = `${result.detectedCount}本の帯を検出（端点ドラッグで微調整可）`;
    renderAnalysisMeta(result);
    drawCanvas();
    renderAll();
  }

  function renderAnalysisMeta(result) {
    const raw = result.body.rawRgb;
    const bodyLabelMap = {
      beige: 'ベージュ系',
      blue: '青系（金属皮膜）',
      green: '薄緑系',
      gray: '灰・無彩色系',
    };
    const bodyText = bodyLabelMap[result.body.type] || '標準';
    const oriText =
      result.orientation.reason === 'tolerance-metallic'
        ? '金/銀帯から向き自動判定'
        : result.orientation.reason === 'gap-asymmetry'
          ? '帯間隔から向き自動判定'
          : result.orientation.reason === 'color-rules'
            ? '色規則から向き推定'
            : '向き曖昧（反転で切替可）';

    analysisMeta.innerHTML = `
      <span><span class="meta-swatch" style="background:rgb(${raw.r},${raw.g},${raw.b})"></span>本体色: ${bodyText}</span>
      <span>検出帯数: ${result.detectedCount}本</span>
      <span>${oriText}</span>
    `;
    analysisMeta.hidden = false;
  }

  // --- Rendering Result, SVG Preview, Custom Dropdown Chips, Hints ---

  function renderAll() {
    renderSegmentedControl();
    renderReadout();
    renderResistorSvg();
    renderBandChips();
    renderHints();
  }

  function renderSegmentedControl() {
    for (const btn of segButtons) {
      const c = Number(btn.dataset.count);
      const active = c === state.bandCount;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', String(active));
    }
    modeBadgeEl.textContent = state.sourceMode === 'photo' ? '写真から検出' : '手動';
    modeBadgeEl.classList.toggle('detected', state.sourceMode === 'photo');

    const highlightReverse =
      state.sourceMode === 'photo' &&
      state.lastAnalysis &&
      state.lastAnalysis.ok &&
      state.lastAnalysis.orientation.ambiguous;
    reverseBtn.classList.toggle('highlight', Boolean(highlightReverse));
  }

  function renderReadout() {
    const decoded = D.decodeBands(state.bands);
    if (!decoded.valid) {
      resistanceValueEl.textContent = '—';
      toleranceValueEl.hidden = true;
      tempcoValueEl.hidden = true;
      decodeErrorEl.textContent = decoded.error;
      decodeErrorEl.hidden = false;
      eSeriesRow.hidden = true;
      return;
    }

    decodeErrorEl.hidden = true;
    resistanceValueEl.textContent = decoded.formatted;

    if (decoded.formattedTolerance) {
      toleranceValueEl.textContent = decoded.formattedTolerance;
      toleranceValueEl.hidden = false;
    } else {
      toleranceValueEl.hidden = true;
    }

    if (state.bandCount === 6 && decoded.formattedTempco) {
      tempcoValueEl.textContent = decoded.formattedTempco;
      tempcoValueEl.hidden = false;
    } else {
      tempcoValueEl.hidden = true;
    }

    if (decoded.e24 && decoded.e96) {
      eSeriesRow.hidden = false;
      e24Info.innerHTML = formatESeriesHtml('E24', decoded.e24);
      e96Info.innerHTML = formatESeriesHtml('E96', decoded.e96);
    } else {
      eSeriesRow.hidden = true;
    }
  }

  function formatESeriesHtml(label, match) {
    if (match.exact) {
      return `${label}: <strong>${match.formatted}</strong><span class="eseries-exact">一致</span>`;
    }
    const sign = match.diffPercent > 0 ? '+' : '';
    return `${label}最寄り: ${match.formatted} (${sign}${match.diffPercent}%)`;
  }

  function renderResistorSvg() {
    const isBlue = state.bodyType === 'blue';
    const bodyFill = isBlue ? '#6baed6' : '#e0c496';
    const bodyStroke = isBlue ? '#4888b0' : '#b89660';
    const bodyHighlight = isBlue ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.34)';

    // Band x positions inside body [68..252]
    const positionsMap = {
      4: [96, 128, 160, 214],
      5: [88, 114, 140, 166, 218],
      6: [84, 108, 132, 156, 196, 224],
    };
    const xs = positionsMap[state.bandCount] || positionsMap[4];
    const bandW = state.bandCount === 4 ? 14 : 12;

    const bandRects = state.bands
      .map((colorId, idx) => {
        const c = D.COLOR_MAP[colorId];
        const fill = c ? c.hex : '#ccc';
        const stroke = colorId === 'white' ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.08)';
        return `<rect x="${xs[idx]}" y="12" width="${bandW}" height="40" rx="1.5" fill="${fill}" stroke="${stroke}" stroke-width="0.7" />`;
      })
      .join('');

    resistorSvg.innerHTML = `
      <line x1="12" y1="32" x2="64" y2="32" stroke="#9ca3af" stroke-width="4" stroke-linecap="round" />
      <line x1="256" y1="32" x2="308" y2="32" stroke="#9ca3af" stroke-width="4" stroke-linecap="round" />
      <rect x="64" y="12" width="192" height="40" rx="14" fill="${bodyFill}" stroke="${bodyStroke}" stroke-width="1.5" />
      ${bandRects}
      <rect x="70" y="15" width="180" height="8" rx="4" fill="${bodyHighlight}" />
    `;
  }

  function renderBandChips() {
    const roles = D.BAND_ROLES[state.bandCount];
    const closeSet = new Set(
      state.sourceMode === 'photo' && state.lastAnalysis && state.lastAnalysis.ok
        ? state.lastAnalysis.closeCallIndices
        : []
    );

    bandChipsEl.innerHTML = '';

    state.bands.forEach((colorId, idx) => {
      const role = roles[idx];
      const color = D.COLOR_MAP[colorId];
      const isClose = closeSet.has(idx);
      const isOpen = state.openDropdownIndex === idx;
      const swatch = swatchClassAndStyle(colorId);

      const wrap = document.createElement('div');
      wrap.className = 'band-chip-wrap';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `band-chip-btn${isClose ? ' close-call' : ''}`;
      btn.setAttribute('aria-haspopup', 'listbox');
      btn.setAttribute('aria-expanded', String(isOpen));
      btn.setAttribute(
        'aria-label',
        `${D.ROLE_LABELS_JA[role]}: ${color ? color.ja : colorId}（${roleMeaningForColor(colorId, role)}）`
      );
      btn.dataset.bandIndex = String(idx);

      btn.innerHTML = `
        <span class="chip-role-row">
          <span class="chip-role">${D.ROLE_LABELS_JA[role]}</span>
          ${isClose ? '<span class="chip-warn-dot" title="色の判定が僅差です"></span>' : ''}
        </span>
        <span class="chip-color-row">
          <span class="${swatch.cls}"${swatch.bg ? ` style="background:${swatch.bg}"` : ''}></span>
          <span class="chip-name">${color ? color.ja : colorId}</span>
          <svg class="chip-chevron" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </span>
        <span class="chip-meaning">${roleMeaningForColor(colorId, role)}</span>
      `;

      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        toggleDropdown(idx);
      });

      btn.addEventListener('keydown', (ev) => handleChipKeyDown(ev, idx));

      wrap.appendChild(btn);

      if (isOpen) {
        const menu = buildDropdownMenu(idx, role, colorId);
        wrap.appendChild(menu);
      }

      bandChipsEl.appendChild(wrap);
    });
  }

  function getOrderedOptionsForRole(role) {
    const standard = [];
    const nonstandard = [];
    for (const c of D.COLORS) {
      if (isColorStandardForRole(c.id, role)) {
        standard.push({ color: c, standard: true });
      } else {
        nonstandard.push({ color: c, standard: false });
      }
    }
    return { standard, nonstandard, all: standard.concat(nonstandard) };
  }

  function buildDropdownMenu(bandIdx, role, selectedColorId) {
    const { standard, nonstandard, all } = getOrderedOptionsForRole(role);
    const menu = document.createElement('div');
    menu.className = 'dropdown-menu';
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', `${D.ROLE_LABELS_JA[role]}の色を選択`);
    menu.tabIndex = -1;

    let optCounter = 0;
    const appendItem = (item) => {
      const idxInMenu = optCounter++;
      const c = item.color;
      const swatch = swatchClassAndStyle(c.id);
      const opt = document.createElement('button');
      opt.type = 'button';
      opt.className = `dropdown-option${item.standard ? '' : ' nonstandard'}${
        idxInMenu === state.focusedOptionIndex ? ' focused' : ''
      }`;
      opt.setAttribute('role', 'option');
      opt.setAttribute('aria-selected', String(c.id === selectedColorId));
      opt.dataset.colorId = c.id;
      opt.dataset.optIndex = String(idxInMenu);

      opt.innerHTML = `
        <span class="${swatch.cls}"${swatch.bg ? ` style="background:${swatch.bg}"` : ''}></span>
        <span class="opt-name">${c.ja}</span>
        <span class="opt-val">${roleMeaningForColor(c.id, role)}</span>
      `;

      opt.addEventListener('click', (ev) => {
        ev.stopPropagation();
        selectBandColor(bandIdx, c.id);
      });
      menu.appendChild(opt);
    };

    standard.forEach(appendItem);
    if (nonstandard.length > 0) {
      const div = document.createElement('div');
      div.className = 'dropdown-divider';
      div.setAttribute('role', 'separator');
      menu.appendChild(div);
      nonstandard.forEach(appendItem);
    }

    // Keep keyboard support inside the open listbox
    menu.addEventListener('keydown', (ev) => handleMenuKeyDown(ev, bandIdx, all));
    return menu;
  }

  function toggleDropdown(bandIdx) {
    if (state.openDropdownIndex === bandIdx) {
      closeDropdown();
      return;
    }
    const role = D.BAND_ROLES[state.bandCount][bandIdx];
    const { all } = getOrderedOptionsForRole(role);
    const currentIdx = all.findIndex((o) => o.color.id === state.bands[bandIdx]);
    state.openDropdownIndex = bandIdx;
    state.focusedOptionIndex = currentIdx >= 0 ? currentIdx : 0;
    renderBandChips();

    const menu = bandChipsEl.querySelector('.dropdown-menu');
    if (menu) {
      // Keep popover strictly within viewport horizontally at all widths
      const rect = menu.getBoundingClientRect();
      const pad = 10;
      if (rect.right > window.innerWidth - pad) {
        menu.classList.add('align-right');
        const rect2 = menu.getBoundingClientRect();
        if (rect2.left < pad) {
          menu.style.right = `${Math.round(rect2.left - pad)}px`;
        }
      }
      menu.focus({ preventScroll: true });
      const activeOpt = menu.querySelector('.dropdown-option.focused');
      if (activeOpt) activeOpt.scrollIntoView({ block: 'nearest' });
    }
  }

  function closeDropdown(restoreFocusIndex = -1) {
    if (state.openDropdownIndex === -1) return;
    state.openDropdownIndex = -1;
    state.focusedOptionIndex = -1;
    renderBandChips();
    if (restoreFocusIndex >= 0) {
      const btn = bandChipsEl.querySelector(
        `.band-chip-btn[data-band-index="${restoreFocusIndex}"]`
      );
      if (btn) btn.focus();
    }
  }

  function handleChipKeyDown(ev, bandIdx) {
    if (ev.key === 'ArrowDown' || ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      toggleDropdown(bandIdx);
    }
  }

  function handleMenuKeyDown(ev, bandIdx, allOptions) {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closeDropdown(bandIdx);
      return;
    }
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      state.focusedOptionIndex = (state.focusedOptionIndex + 1) % allOptions.length;
      updateFocusedOption();
      return;
    }
    if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      state.focusedOptionIndex =
        (state.focusedOptionIndex - 1 + allOptions.length) % allOptions.length;
      updateFocusedOption();
      return;
    }
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      const chosen = allOptions[state.focusedOptionIndex];
      if (chosen) selectBandColor(bandIdx, chosen.color.id);
    }
  }

  function updateFocusedOption() {
    const opts = bandChipsEl.querySelectorAll('.dropdown-option');
    opts.forEach((el, i) => {
      const isFocused = i === state.focusedOptionIndex;
      el.classList.toggle('focused', isFocused);
      if (isFocused) el.scrollIntoView({ block: 'nearest' });
    });
  }

  function selectBandColor(bandIdx, colorId) {
    state.bands[bandIdx] = colorId;
    // Clear close-call warning on manually corrected band
    if (state.lastAnalysis && state.lastAnalysis.ok) {
      state.lastAnalysis.closeCallIndices = state.lastAnalysis.closeCallIndices.filter(
        (i) => i !== bandIdx
      );
    }
    state.openDropdownIndex = -1;
    state.focusedOptionIndex = -1;
    renderAll();

    const btn = bandChipsEl.querySelector(`.band-chip-btn[data-band-index="${bandIdx}"]`);
    if (btn) btn.focus();
  }

  function renderHints() {
    const lines = [];
    const decoded = D.decodeBands(state.bands);

    if (state.sourceMode === 'photo' && state.lastAnalysis && state.lastAnalysis.ok) {
      const res = state.lastAnalysis;
      const roles = D.BAND_ROLES[state.bandCount];

      if (![4, 5, 6].includes(res.detectedCount)) {
        lines.push(
          `検出された帯は ${res.detectedCount} 本でした。線を抵抗の端から端まで引き直すか、色チップを手動修正してください。`
        );
      }

      if (res.closeCallIndices.length > 0) {
        const items = res.closeCallIndices
          .filter((i) => i < roles.length && res.bands[i])
          .map((i) => {
            const b = res.bands[i];
            const c1 = D.COLOR_MAP[b.classification.color]?.ja || b.classification.color;
            const c2 = D.COLOR_MAP[b.classification.runnerUp]?.ja || b.classification.runnerUp;
            return `${D.ROLE_LABELS_JA[roles[i]]}（${c1} / ${c2}）`;
          });
        if (items.length > 0) {
          lines.push(`判定が僅差の帯があります：${items.join('、')}。必要に応じてタップして修正してください。`);
        }
      }

      if (res.orientation.ambiguous) {
        lines.push('帯の向きが曖昧です。値が不自然な場合は「反転」ボタンを押してください。');
      }
    }

    if (decoded.valid && decoded.warnings.length > 0) {
      for (const w of decoded.warnings) {
        lines.push(w);
      }
    }

    if (lines.length === 0) {
      hintBoxEl.hidden = true;
      hintBoxEl.innerHTML = '';
      return;
    }

    hintBoxEl.hidden = false;
    hintBoxEl.innerHTML = lines.map((line) => `<p>${line}</p>`).join('');
  }

  // --- Controls Event Handlers ---

  tipsToggleBtn.addEventListener('click', () => {
    const expanded = tipsToggleBtn.getAttribute('aria-expanded') === 'true';
    tipsToggleBtn.setAttribute('aria-expanded', String(!expanded));
    tipsPopover.hidden = expanded;
  });

  cameraBtn.addEventListener('click', () => cameraInput.click());
  fileBtn.addEventListener('click', () => fileInput.click());
  replacePhotoBtn.addEventListener('click', () => fileInput.click());

  cameraInput.addEventListener('change', (ev) => {
    if (ev.target.files && ev.target.files[0]) {
      loadImageFile(ev.target.files[0]);
      ev.target.value = '';
    }
  });

  fileInput.addEventListener('change', (ev) => {
    if (ev.target.files && ev.target.files[0]) {
      loadImageFile(ev.target.files[0]);
      ev.target.value = '';
    }
  });

  // Drag & drop on dropZone and canvasStage
  for (const target of [dropZone, canvasStage]) {
    target.addEventListener('dragover', (ev) => {
      ev.preventDefault();
      dropZone.classList.add('drag-over');
    });
    target.addEventListener('dragleave', () => {
      dropZone.classList.remove('drag-over');
    });
    target.addEventListener('drop', (ev) => {
      ev.preventDefault();
      dropZone.classList.remove('drag-over');
      const file = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
      if (file) loadImageFile(file);
    });
  }

  clearLineBtn.addEventListener('click', () => {
    state.line = null;
    state.pendingTapStart = null;
    state.lastAnalysis = null;
    clearLineBtn.hidden = true;
    canvasGuide.hidden = false;
    analysisMeta.hidden = true;
    canvasStatus.textContent = '抵抗本体の端から端へなぞってください';
    drawCanvas();
    renderHints();
  });

  segButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextCount = Number(btn.dataset.count);
      if (nextCount === state.bandCount) return;

      const prev = state.bands.slice();
      state.bandCount = nextCount;
      state.openDropdownIndex = -1;

      if (nextCount === 4) {
        // Drop 3rd digit (or tempco) cleanly
        if (prev.length >= 5) {
          state.bands = [prev[0], prev[1], prev[3], prev[4]];
        } else {
          state.bands = DEFAULT_BANDS[4].slice();
        }
      } else if (nextCount === 5) {
        if (prev.length === 4) {
          state.bands = [prev[0], prev[1], 'black', prev[2], prev[3]];
        } else if (prev.length === 6) {
          state.bands = prev.slice(0, 5);
        }
      } else if (nextCount === 6) {
        if (prev.length === 5) {
          state.bands = prev.concat(['brown']);
        } else if (prev.length === 4) {
          state.bands = [prev[0], prev[1], 'black', prev[2], prev[3], 'brown'];
        }
      }

      renderAll();
    });
  });

  reverseBtn.addEventListener('click', () => {
    state.bands.reverse();
    if (state.lastAnalysis && state.lastAnalysis.ok) {
      state.lastAnalysis.orientation.reversed = !state.lastAnalysis.orientation.reversed;
      state.lastAnalysis.orientation.ambiguous = false;
      state.lastAnalysis.bands = state.lastAnalysis.bands.slice().reverse();
      state.lastAnalysis.closeCallIndices = state.lastAnalysis.closeCallIndices.map(
        (idx) => state.bandCount - 1 - idx
      );
      drawCanvas();
    }
    state.openDropdownIndex = -1;
    renderAll();
  });

  // Close open dropdown on outside click
  document.addEventListener('click', () => {
    if (state.openDropdownIndex !== -1) {
      closeDropdown();
    }
  });

  window.addEventListener('resize', () => {
    if (state.offscreen) {
      resizeDisplayCanvas();
      drawCanvas();
    }
  });

  // Initial render (manual mode ready immediately)
  renderAll();
})();
