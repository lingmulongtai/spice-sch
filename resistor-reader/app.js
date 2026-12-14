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
  const zoomInBtn = document.getElementById('zoomInBtn');
  const zoomOutBtn = document.getElementById('zoomOutBtn');
  const zoomResetBtn = document.getElementById('zoomResetBtn');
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

  // High-res sampling cap and interaction constants
  const MAX_OFFSCREEN_DIM = 4000;
  const ZOOM_STEP = 1.5;
  const LOUPE_SIZE = 112;
  const HANDLE_VISUAL_RADIUS = 7.5;
  const HANDLE_HIT_RADIUS_MOUSE = 22; // 44px diameter
  const HANDLE_HIT_RADIUS_TOUCH = 26; // 52px diameter (>= 44px)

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
    offscreen: null, // full-res (capped at 4000px long side) source canvas for pixel sampling
    displayWidth: 0,
    displayHeight: 0,
    viewport: null, // { imgW, imgH, viewW, viewH, fitScale, zoom, scale, offsetX, offsetY }
    line: null, // { x0, y0, x1, y1 } in normalized [0..1] image coordinates
    dragMode: null, // 'new' | 'start' | 'end'
    gestureMode: 'none', // 'none' | 'draw' | 'pan' | 'pinch' | 'pinch-cooldown'
    activePointers: new Map(), // pointerId -> { x, y, pointerType }
    activeDrawPointerId: null,
    activeDrawPointerType: 'mouse',
    drawStartScreen: null,
    drawSnapshot: null,
    pinchPrev: null,
    panPrev: null,
    spacePressed: false,
    pointerOverCanvas: false,
    loupeVisible: false,
    loupeNormPoint: null,
    loupeScreenPoint: null,
    pendingTapStart: null, // { x, y } in normalized image coords for tap-then-tap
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
    state.dragMode = null;
    state.gestureMode = 'none';
    state.activePointers.clear();
    state.activeDrawPointerId = null;
    state.drawSnapshot = null;
    state.viewport = null;
    hideLoupe();

    // Keep full native resolution up to 4000px on longest side for zoom-independent pixel sampling
    let ow = img.naturalWidth || img.width;
    let oh = img.naturalHeight || img.height;
    if (Math.max(ow, oh) > MAX_OFFSCREEN_DIM) {
      const ratio = MAX_OFFSCREEN_DIM / Math.max(ow, oh);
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

    resizeDisplayCanvas(true);
    drawCanvas();
  }

  function resizeDisplayCanvas(resetToFit = false) {
    if (!state.offscreen) return;
    const stageWidth = Math.max(260, Math.floor(canvasStage.clientWidth || 340));
    const aspect = state.offscreen.width / state.offscreen.height;
    const isCompact = window.innerWidth < 880;
    const maxHeight = isCompact
      ? Math.min(540, Math.floor(window.innerHeight * 0.6))
      : Math.min(560, Math.floor(window.innerHeight * 0.62));
    const minHeight = Math.min(
      maxHeight,
      isCompact ? Math.max(240, Math.floor(window.innerHeight * 0.42)) : 340
    );

    const viewW = stageWidth;
    const viewH = clamp(Math.round(stageWidth / aspect), minHeight, maxHeight);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.displayWidth = viewW;
    state.displayHeight = viewH;

    photoCanvas.width = Math.round(viewW * dpr);
    photoCanvas.height = Math.round(viewH * dpr);
    photoCanvas.style.width = `${viewW}px`;
    photoCanvas.style.height = `${viewH}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (resetToFit || !state.viewport) {
      state.viewport = D.createFitViewport(
        state.offscreen.width,
        state.offscreen.height,
        viewW,
        viewH
      );
    } else {
      state.viewport = D.resizeViewport(state.viewport, viewW, viewH);
    }
    updateZoomControls();
  }

  function updateZoomControls() {
    const vp = state.viewport;
    if (!vp) return;
    const atFit = vp.zoom <= D.VIEWPORT_MIN_ZOOM + 0.001;
    const atMax = vp.zoom >= D.VIEWPORT_MAX_ZOOM - 0.001;
    zoomInBtn.disabled = atMax;
    zoomOutBtn.disabled = atFit;
    zoomResetBtn.disabled = atFit;
    canvasStage.dataset.zoom = vp.zoom.toFixed(2);
  }

  function updateCanvasCursor(hoverScreenPt = null) {
    photoCanvas.classList.remove('cursor-grab', 'cursor-grabbing');
    if (state.gestureMode === 'pan' || (state.gestureMode === 'draw' && state.dragMode !== 'new')) {
      photoCanvas.classList.add('cursor-grabbing');
      return;
    }
    if (state.spacePressed) {
      photoCanvas.classList.add('cursor-grab');
      return;
    }
    if (hoverScreenPt && state.line && state.viewport) {
      const hit = hitTestLineHandle(hoverScreenPt.x, hoverScreenPt.y, HANDLE_HIT_RADIUS_MOUSE);
      if (hit) {
        photoCanvas.classList.add('cursor-grab');
      }
    }
  }

  function drawCanvas() {
    if (!state.offscreen || !state.viewport) return;
    const vp = state.viewport;
    ctx.clearRect(0, 0, vp.viewW, vp.viewH);

    // Draw zoomed/panned image from full-res offscreen source
    ctx.save();
    ctx.imageSmoothingEnabled = vp.scale < 2.5;
    ctx.drawImage(
      state.offscreen,
      vp.offsetX,
      vp.offsetY,
      vp.imgW * vp.scale,
      vp.imgH * vp.scale
    );
    ctx.restore();

    if (state.pendingTapStart && !state.line) {
      const pt = D.normToScreen(state.pendingTapStart.x, state.pendingTapStart.y, vp);
      drawHandle(pt.sx, pt.sy);
    }

    if (!state.line) return;

    const p0 = D.normToScreen(state.line.x0, state.line.y0, vp);
    const p1 = D.normToScreen(state.line.x1, state.line.y1, vp);
    const x0 = p0.sx;
    const y0 = p0.sy;
    const x1 = p1.sx;
    const y1 = p1.sy;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);

    if (len >= 4) {
      const samp = D.computeSamplingParams(state.line, vp.imgW, vp.imgH);
      const corridorHalfPx = clamp(samp.halfWidth * vp.scale, 4, 28);
      const nx = (-dy / len) * corridorHalfPx;
      const ny = (dx / len) * corridorHalfPx;

      // Subtle translucent sampling strip corridor (tracks true image-space strip width)
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x0 + nx, y0 + ny);
      ctx.lineTo(x1 + nx, y1 + ny);
      ctx.lineTo(x1 - nx, y1 - ny);
      ctx.lineTo(x0 - nx, y0 - ny);
      ctx.closePath();
      ctx.fillStyle = 'rgba(37, 99, 235, 0.16)';
      ctx.fill();

      // White outer line for contrast on dark or bright resistors (constant on-screen thickness)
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

      // Draw detected band tick marks along the line (constant on-screen size)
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
        // Small directional halo on the reading-order end
        const endX = rev ? x0 : x1;
        const endY = rev ? y0 : y1;
        ctx.beginPath();
        ctx.arc(endX, endY, 11, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(29, 78, 216, 0.35)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }

    drawHandle(x0, y0);
    drawHandle(x1, y1);
    drawLoupeOverlay();
  }

  function drawHandle(x, y) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, HANDLE_VISUAL_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#1d4ed8';
    ctx.stroke();
    ctx.restore();
  }

  // --- Precision Loupe Magnifier (drawn directly on #photoCanvas for crisp, flicker-free mobile rendering) ---

  function showLoupeAt(normPt, screenPt) {
    state.loupeVisible = true;
    state.loupeNormPoint = { x: normPt.x, y: normPt.y };
    state.loupeScreenPoint = { x: screenPt.x, y: screenPt.y };
  }

  function hideLoupe() {
    state.loupeVisible = false;
    state.loupeNormPoint = null;
    state.loupeScreenPoint = null;
    delete canvasStage.dataset.loupe;
    delete canvasStage.dataset.loupeCx;
    delete canvasStage.dataset.loupeCy;
  }

  function drawLoupeOverlay() {
    if (
      !state.loupeVisible ||
      !state.offscreen ||
      !state.viewport ||
      !state.loupeNormPoint ||
      !state.loupeScreenPoint
    ) {
      delete canvasStage.dataset.loupe;
      delete canvasStage.dataset.loupeCx;
      delete canvasStage.dataset.loupeCy;
      return;
    }

    const vp = state.viewport;
    const radius = LOUPE_SIZE / 2;
    const margin = 10;
    const gap = state.activeDrawPointerType === 'touch' ? 44 : 26;
    const sx = state.loupeScreenPoint.x;
    const sy = state.loupeScreenPoint.y;

    // Position offset above the finger/cursor so it isn't occluded; fall back to side/below near top edge
    let cx = clamp(sx, radius + margin, Math.max(radius + margin, vp.viewW - radius - margin));
    let cy = sy - radius - gap;
    if (cy < radius + margin) {
      const sideRight = sx + radius + gap;
      const sideLeft = sx - radius - gap;
      if (sideRight <= vp.viewW - radius - margin) {
        cx = sideRight;
        cy = clamp(sy, radius + margin, Math.max(radius + margin, vp.viewH - radius - margin));
      } else if (sideLeft >= radius + margin) {
        cx = sideLeft;
        cy = clamp(sy, radius + margin, Math.max(radius + margin, vp.viewH - radius - margin));
      } else {
        cy = Math.min(vp.viewH - radius - margin, sy + radius + gap);
      }
    }

    canvasStage.dataset.loupe = 'active';
    canvasStage.dataset.loupeCx = String(Math.round(cx));
    canvasStage.dataset.loupeCy = String(Math.round(cy));

    // 4x relative to fit (or at least 2.5x relative to current zoomed view)
    const loupeScale = Math.min(
      Math.max(vp.fitScale * 4, vp.scale * 2.5),
      Math.max(vp.fitScale * 16, 12)
    );
    const ix = state.loupeNormPoint.x * vp.imgW;
    const iy = state.loupeNormPoint.y * vp.imgH;

    // Drop shadow backdrop circle
    ctx.save();
    ctx.shadowColor = 'rgba(24, 24, 27, 0.28)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#eceae4';
    ctx.fill();
    ctx.restore();

    // Clipped magnified image + line + crosshair
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = '#eceae4';
    ctx.fillRect(cx - radius, cy - radius, LOUPE_SIZE, LOUPE_SIZE);

    ctx.imageSmoothingEnabled = loupeScale < 2;
    ctx.drawImage(
      state.offscreen,
      cx - ix * loupeScale,
      cy - iy * loupeScale,
      vp.imgW * loupeScale,
      vp.imgH * loupeScale
    );

    if (state.line) {
      const lx0 = cx + (state.line.x0 * vp.imgW - ix) * loupeScale;
      const ly0 = cy + (state.line.y0 * vp.imgH - iy) * loupeScale;
      const lx1 = cx + (state.line.x1 * vp.imgW - ix) * loupeScale;
      const ly1 = cy + (state.line.y1 * vp.imgH - iy) * loupeScale;
      if (Math.hypot(lx1 - lx0, ly1 - ly0) >= 2) {
        ctx.beginPath();
        ctx.moveTo(lx0, ly0);
        ctx.lineTo(lx1, ly1);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(lx0, ly0);
        ctx.lineTo(lx1, ly1);
        ctx.strokeStyle = '#1d4ed8';
        ctx.lineWidth = 1.6;
        ctx.lineCap = 'round';
        ctx.stroke();
      }
    }

    // Dual-contrast crosshair with open center so the target pixel remains unobstructed
    const gapR = 6;
    const drawCross = (strokeStyle, lineWidth) => {
      ctx.beginPath();
      ctx.moveTo(cx - radius + 6, cy);
      ctx.lineTo(cx - gapR, cy);
      ctx.moveTo(cx + gapR, cy);
      ctx.lineTo(cx + radius - 6, cy);
      ctx.moveTo(cx, cy - radius + 6);
      ctx.lineTo(cx, cy - gapR);
      ctx.moveTo(cx, cy + gapR);
      ctx.lineTo(cx, cy + radius - 6);
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    };
    drawCross('rgba(255, 255, 255, 0.9)', 3);
    drawCross('rgba(24, 24, 27, 0.85)', 1.2);

    // Subtle target ring around the exact center pixel
    ctx.beginPath();
    ctx.arc(cx, cy, gapR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, gapR, 0, Math.PI * 2);
    ctx.strokeStyle = '#1d4ed8';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.restore();

    // Crisp outer rim (white ring + subtle dark hairline)
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 1.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(24, 24, 27, 0.26)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  // --- Pointer, Touch Pinch/Pan, Mouse Wheel & Line Drawing ---

  function getCanvasScreenPoint(ev) {
    const rect = photoCanvas.getBoundingClientRect();
    const scaleX = state.displayWidth / Math.max(1, rect.width);
    const scaleY = state.displayHeight / Math.max(1, rect.height);
    return {
      x: (ev.clientX - rect.left) * scaleX,
      y: (ev.clientY - rect.top) * scaleY,
    };
  }

  function hitTestLineHandle(sx, sy, hitRadius) {
    if (!state.line || !state.viewport) return null;
    const p0 = D.normToScreen(state.line.x0, state.line.y0, state.viewport);
    const p1 = D.normToScreen(state.line.x1, state.line.y1, state.viewport);
    const d0 = Math.hypot(sx - p0.sx, sy - p0.sy);
    const d1 = Math.hypot(sx - p1.sx, sy - p1.sy);
    const minDist = Math.min(d0, d1);
    if (minDist > hitRadius) return null;
    return d0 <= d1 ? 'start' : 'end';
  }

  function getTwoPointerPinchState() {
    const pts = Array.from(state.activePointers.values());
    if (pts.length < 2) return null;
    const a = pts[0];
    const b = pts[1];
    return {
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2,
      dist: Math.hypot(b.x - a.x, b.y - a.y),
    };
  }

  function saveDrawSnapshot() {
    state.drawSnapshot = {
      line: state.line ? { ...state.line } : null,
      lastAnalysis: state.lastAnalysis,
      pendingTapStart: state.pendingTapStart ? { ...state.pendingTapStart } : null,
    };
  }

  function restoreDrawSnapshot() {
    if (!state.drawSnapshot) return;
    state.line = state.drawSnapshot.line ? { ...state.drawSnapshot.line } : null;
    state.lastAnalysis = state.drawSnapshot.lastAnalysis;
    state.pendingTapStart = state.drawSnapshot.pendingTapStart
      ? { ...state.drawSnapshot.pendingTapStart }
      : null;
    state.drawSnapshot = null;
  }

  photoCanvas.addEventListener('pointerenter', () => {
    state.pointerOverCanvas = true;
    updateCanvasCursor();
  });

  photoCanvas.addEventListener('pointerleave', () => {
    state.pointerOverCanvas = false;
    if (state.gestureMode === 'none') {
      photoCanvas.classList.remove('cursor-grab', 'cursor-grabbing');
    }
  });

  photoCanvas.addEventListener('contextmenu', (ev) => {
    if (state.offscreen) ev.preventDefault();
  });

  // Prevent Safari legacy gesture zoom over the canvas
  photoCanvas.addEventListener('gesturestart', (ev) => ev.preventDefault());
  photoCanvas.addEventListener('gesturechange', (ev) => ev.preventDefault());

  photoCanvas.addEventListener('pointerdown', (ev) => {
    if (!state.offscreen || !state.viewport) return;
    ev.preventDefault();
    try {
      photoCanvas.setPointerCapture(ev.pointerId);
    } catch {
      // Synthetic pointer events may not support capture
    }

    const screenPt = getCanvasScreenPoint(ev);
    state.activePointers.set(ev.pointerId, {
      x: screenPt.x,
      y: screenPt.y,
      pointerType: ev.pointerType,
    });

    // Two or more pointers -> two-finger pinch zoom & drag pan
    if (state.activePointers.size >= 2) {
      if (state.gestureMode === 'draw') {
        restoreDrawSnapshot();
        state.dragMode = null;
        state.activeDrawPointerId = null;
        hideLoupe();
      }
      state.gestureMode = 'pinch';
      state.pinchPrev = getTwoPointerPinchState();
      updateCanvasCursor();
      drawCanvas();
      return;
    }

    // Mouse pan: middle button (1), right button (2), or Space + left button (0)
    const isMousePan =
      ev.pointerType !== 'touch' &&
      (ev.button === 1 || ev.button === 2 || (state.spacePressed && ev.button === 0));
    if (isMousePan) {
      state.gestureMode = 'pan';
      state.panPrev = { x: screenPt.x, y: screenPt.y };
      updateCanvasCursor();
      return;
    }

    // Ignore non-primary mouse buttons
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;

    const normPt = D.screenToNorm(screenPt.x, screenPt.y, state.viewport, true);
    const hitRadius =
      ev.pointerType === 'touch' ? HANDLE_HIT_RADIUS_TOUCH : HANDLE_HIT_RADIUS_MOUSE;

    saveDrawSnapshot();
    state.activeDrawPointerId = ev.pointerId;
    state.activeDrawPointerType = ev.pointerType || 'mouse';
    state.drawStartScreen = { x: screenPt.x, y: screenPt.y };

    // 1. Check endpoint handle drag (constant screen hit-area >= 44px)
    const hitHandle = hitTestLineHandle(screenPt.x, screenPt.y, hitRadius);
    if (hitHandle) {
      state.gestureMode = 'draw';
      state.dragMode = hitHandle;
      const anchorNorm =
        hitHandle === 'start'
          ? { x: state.line.x0, y: state.line.y0 }
          : { x: state.line.x1, y: state.line.y1 };
      const anchorScreen = D.normToScreen(anchorNorm.x, anchorNorm.y, state.viewport);
      showLoupeAt(anchorNorm, { x: anchorScreen.sx, y: anchorScreen.sy });
      updateCanvasCursor();
      drawCanvas();
      return;
    }

    // 2. If user previously tapped a start point, complete the line (2-tap mode)
    if (state.pendingTapStart) {
      const startScreen = D.normToScreen(
        state.pendingTapStart.x,
        state.pendingTapStart.y,
        state.viewport
      );
      const distScreen = Math.hypot(screenPt.x - startScreen.sx, screenPt.y - startScreen.sy);
      if (distScreen >= 14) {
        state.line = {
          x0: state.pendingTapStart.x,
          y0: state.pendingTapStart.y,
          x1: normPt.x,
          y1: normPt.y,
        };
        state.pendingTapStart = null;
        state.gestureMode = 'draw';
        state.dragMode = 'end';
        showLoupeAt(normPt, screenPt);
        updateCanvasCursor();
        drawCanvas();
        return;
      }
    }

    // 3. Start drawing a new line
    state.gestureMode = 'draw';
    state.dragMode = 'new';
    state.lastAnalysis = null;
    state.line = { x0: normPt.x, y0: normPt.y, x1: normPt.x, y1: normPt.y };
    updateCanvasCursor();
    drawCanvas();
  });

  photoCanvas.addEventListener('pointermove', (ev) => {
    if (!state.offscreen || !state.viewport) return;
    const screenPt = getCanvasScreenPoint(ev);

    if (state.gestureMode === 'none') {
      if (ev.pointerType === 'mouse') {
        updateCanvasCursor(screenPt);
      }
      return;
    }

    if (!state.activePointers.has(ev.pointerId)) return;
    ev.preventDefault();
    state.activePointers.set(ev.pointerId, {
      x: screenPt.x,
      y: screenPt.y,
      pointerType: ev.pointerType,
    });

    if (state.gestureMode === 'pinch') {
      const nextPinch = getTwoPointerPinchState();
      if (nextPinch && state.pinchPrev) {
        state.viewport = D.pinchViewport(state.viewport, state.pinchPrev, nextPinch);
        state.pinchPrev = nextPinch;
        updateZoomControls();
        drawCanvas();
      }
      return;
    }

    if (state.gestureMode === 'pan' && state.panPrev) {
      const dx = screenPt.x - state.panPrev.x;
      const dy = screenPt.y - state.panPrev.y;
      state.viewport = D.panViewport(state.viewport, dx, dy);
      state.panPrev = { x: screenPt.x, y: screenPt.y };
      updateZoomControls();
      drawCanvas();
      return;
    }

    if (
      state.gestureMode === 'draw' &&
      ev.pointerId === state.activeDrawPointerId &&
      state.dragMode &&
      state.line
    ) {
      const normPt = D.screenToNorm(screenPt.x, screenPt.y, state.viewport, true);
      if (state.dragMode === 'start') {
        state.line.x0 = normPt.x;
        state.line.y0 = normPt.y;
      } else {
        state.line.x1 = normPt.x;
        state.line.y1 = normPt.y;
      }

      if (state.dragMode === 'new') {
        const moved = state.drawStartScreen
          ? Math.hypot(
              screenPt.x - state.drawStartScreen.x,
              screenPt.y - state.drawStartScreen.y
            )
          : 0;
        if (moved >= 4) {
          showLoupeAt(normPt, screenPt);
        }
      } else {
        showLoupeAt(normPt, screenPt);
      }

      drawCanvas();
    }
  });

  function finishLineGesture() {
    if (!state.dragMode || !state.line || !state.viewport) return;
    const mode = state.dragMode;
    state.dragMode = null;
    state.drawSnapshot = null;

    const p0 = D.normToScreen(state.line.x0, state.line.y0, state.viewport);
    const p1 = D.normToScreen(state.line.x1, state.line.y1, state.viewport);
    const screenDist = Math.hypot(p1.sx - p0.sx, p1.sy - p0.sy);
    const imgDist = Math.hypot(
      (state.line.x1 - state.line.x0) * (state.viewport.imgW - 1),
      (state.line.y1 - state.line.y0) * (state.viewport.imgH - 1)
    );

    if (mode === 'new' && screenDist < 14 && imgDist < 16) {
      // Short tap: keep as start anchor for tap-then-tap workflow
      state.pendingTapStart = { x: state.line.x0, y: state.line.y0 };
      state.line = null;
      canvasStatus.textContent = '反対側の端をタップしてください';
      drawCanvas();
      return;
    }

    state.pendingTapStart = null;
    canvasGuide.hidden = true;
    clearLineBtn.hidden = false;
    runLineAnalysis();
  }

  function handlePointerEnd(ev) {
    state.activePointers.delete(ev.pointerId);
    try {
      if (photoCanvas.hasPointerCapture(ev.pointerId)) {
        photoCanvas.releasePointerCapture(ev.pointerId);
      }
    } catch {
      // Ignore release errors on synthetic events
    }

    if (state.gestureMode === 'pinch') {
      state.pinchPrev = null;
      state.gestureMode = state.activePointers.size === 0 ? 'none' : 'pinch-cooldown';
      updateCanvasCursor();
      return;
    }

    if (state.gestureMode === 'pinch-cooldown') {
      if (state.activePointers.size === 0) {
        state.gestureMode = 'none';
        updateCanvasCursor();
      }
      return;
    }

    if (state.gestureMode === 'pan') {
      state.panPrev = null;
      state.gestureMode = 'none';
      updateCanvasCursor();
      return;
    }

    if (state.gestureMode === 'draw' && ev.pointerId === state.activeDrawPointerId) {
      hideLoupe();
      state.gestureMode = 'none';
      state.activeDrawPointerId = null;
      updateCanvasCursor();
      if (ev.type === 'pointercancel') {
        restoreDrawSnapshot();
        state.dragMode = null;
        drawCanvas();
        return;
      }
      finishLineGesture();
    }
  }

  photoCanvas.addEventListener('pointerup', handlePointerEnd);
  photoCanvas.addEventListener('pointercancel', handlePointerEnd);

  // Wheel / Trackpad pinch (ctrl+wheel) & two-finger trackpad scroll pan over the canvas
  photoCanvas.addEventListener(
    'wheel',
    (ev) => {
      if (!state.offscreen || !state.viewport) return;
      // Prevent page scroll/browser zoom only while the pointer is over the canvas
      ev.preventDefault();

      const vp = state.viewport;
      const screenPt = getCanvasScreenPoint(ev);
      const unitScale =
        ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? vp.viewH : 1;
      const dx = ev.deltaX * unitScale;
      const dy = ev.deltaY * unitScale;

      if (ev.ctrlKey || ev.metaKey) {
        // Trackpad pinch or Ctrl+wheel -> zoom around cursor
        const factor = Math.exp(-clamp(dy, -160, 160) * 0.012);
        state.viewport = D.zoomViewportAt(vp, vp.zoom * factor, screenPt.x, screenPt.y);
      } else {
        const hasHorizontal = Math.abs(ev.deltaX) > 0;
        const absY = Math.abs(ev.deltaY);
        const isDiscreteMouseWheel =
          ev.deltaMode !== 0 ||
          (absY >= 40 &&
            (absY % 10 === 0 ||
              (typeof ev.wheelDeltaY === 'number' &&
                ev.wheelDeltaY !== 0 &&
                ev.wheelDeltaY % 120 === 0)));

        if (hasHorizontal || (vp.zoom > 1.001 && !isDiscreteMouseWheel)) {
          // Plain two-finger trackpad scroll -> pan
          state.viewport = D.panViewport(vp, -dx, -dy);
        } else {
          // Regular mouse wheel -> zoom around cursor
          const factor = Math.exp(-clamp(dy, -240, 240) * 0.0022);
          state.viewport = D.zoomViewportAt(vp, vp.zoom * factor, screenPt.x, screenPt.y);
        }
      }

      updateZoomControls();
      drawCanvas();
    },
    { passive: false }
  );

  // Spacebar hold for mouse drag pan
  function isTextOrMenuTarget(el) {
    if (!el || el === document.body || el === photoCanvas) return false;
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      return true;
    }
    return Boolean(el.closest && el.closest('.dropdown-menu'));
  }

  window.addEventListener('keydown', (ev) => {
    if (ev.code !== 'Space') return;
    if (!state.offscreen || !state.pointerOverCanvas) return;
    if (isTextOrMenuTarget(ev.target) || isTextOrMenuTarget(document.activeElement)) {
      return;
    }
    ev.preventDefault();
    if (!state.spacePressed) {
      state.spacePressed = true;
      updateCanvasCursor();
    }
  });

  window.addEventListener('keyup', (ev) => {
    if (ev.code !== 'Space') return;
    if (state.spacePressed) {
      state.spacePressed = false;
      updateCanvasCursor();
    }
  });

  window.addEventListener('blur', () => {
    if (state.spacePressed) {
      state.spacePressed = false;
      updateCanvasCursor();
    }
  });

  // Zoom overlay buttons (+, -, フィット)
  function zoomByCenter(multiplier) {
    if (!state.offscreen || !state.viewport) return;
    const vp = state.viewport;
    state.viewport = D.zoomViewportAt(vp, vp.zoom * multiplier, vp.viewW / 2, vp.viewH / 2);
    updateZoomControls();
    drawCanvas();
  }

  zoomInBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (ev.detail > 0) ev.currentTarget.blur();
    zoomByCenter(ZOOM_STEP);
  });

  zoomOutBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (ev.detail > 0) ev.currentTarget.blur();
    zoomByCenter(1 / ZOOM_STEP);
  });

  zoomResetBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (ev.detail > 0) ev.currentTarget.blur();
    if (!state.offscreen || !state.viewport) return;
    state.viewport = D.createFitViewport(
      state.viewport.imgW,
      state.viewport.imgH,
      state.viewport.viewW,
      state.viewport.viewH
    );
    updateZoomControls();
    drawCanvas();
  });

  // --- Pixel Sampling Along Line (Full-Resolution Image Space, Zoom-Independent) ---

  function sampleLinePixels() {
    const off = state.offscreen;
    const octx = off.getContext('2d', { willReadFrequently: true });
    const ow = off.width;
    const oh = off.height;

    const { x0, y0, x1, y1, dx, dy, len, sampleCount, halfWidth } = D.computeSamplingParams(
      state.line,
      ow,
      oh
    );
    if (len < 12) return [];

    // Read only the padded bounding box around the line from the full-res offscreen canvas
    const pad = halfWidth + 2;
    const minX = clamp(Math.floor(Math.min(x0, x1) - pad), 0, ow - 1);
    const minY = clamp(Math.floor(Math.min(y0, y1) - pad), 0, oh - 1);
    const maxX = clamp(Math.ceil(Math.max(x0, x1) + pad), 0, ow - 1);
    const maxY = clamp(Math.ceil(Math.max(y0, y1) + pad), 0, oh - 1);
    const boxW = Math.max(1, maxX - minX + 1);
    const boxH = Math.max(1, maxY - minY + 1);
    const imgData = octx.getImageData(minX, minY, boxW, boxH).data;

    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty;
    const ny = tx;

    const samples = new Array(sampleCount);

    for (let i = 0; i < sampleCount; i++) {
      const t = i / (sampleCount - 1);
      const cx = x0 + dx * t;
      const cy = y0 + dy * t;

      const stripPixels = [];
      for (let d = -halfWidth; d <= halfWidth; d++) {
        const px = Math.round(cx + nx * d);
        const py = Math.round(cy + ny * d);
        if (px < minX || px > maxX || py < minY || py > maxY) continue;
        const idx = ((py - minY) * boxW + (px - minX)) * 4;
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
    state.dragMode = null;
    state.gestureMode = 'none';
    hideLoupe();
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
