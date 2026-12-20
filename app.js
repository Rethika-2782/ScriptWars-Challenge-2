/* ==========================================================================
   PixelReplay — app.js
   A 16×16 pixel art studio with a branching Undo / Redo history, a Paint
   Bucket, PNG export and a time-lapse Replay that reads its own action log.

   Read the file top to bottom:
     1. Constants
     2. State
     3. DOM references
     4. Grid build and cell painting
     5. Pointer pipeline (one delegated listener set on the grid)
     6. Stroke commit, Undo / Redo
     7. Paint Bucket (flood fill) and PNG export
     8. Time-lapse replay (separate log, timers, speeds)
     9. Persistence (localStorage)
    10. Rendering (palette, tools, transport, ledger, vault, replay desk)
    11. Events and init
    12. Motion (scroll progress, reveal, hero preview) — presentation only
   ========================================================================== */

(() => {
  'use strict';

  /* ───────────────────────── 1. Constants ───────────────────────── */

  const GRID_SIZE = 16;
  const CELL_COUNT = GRID_SIZE * GRID_SIZE;          // 256
  const STORAGE_KEY = 'pixelreplay.studio.v1';
  const BASE_STEP_MS = 200;                          // one replay cell at 1×
  const SPEEDS = [1, 2, 4];
  const TOOLS = ['brush', 'eraser', 'bucket'];
  const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
  const EXPORT_SCALE = 20;                           // 16 × 20 = 320 px PNG

  const PALETTE = [
    { name: 'Racing green', value: '#2e6b4c' },
    { name: 'Bottle green', value: '#1c3a2a' },
    { name: 'Sage', value: '#8fae8b' },
    { name: 'Heritage gold', value: '#c9a24b' },
    { name: 'Champagne', value: '#f0d894' },
    { name: 'Ivory', value: '#f3ecdc' },
    { name: 'Oxblood', value: '#7a2e2e' },
    { name: 'Terracotta', value: '#c06a45' },
    { name: 'Blush', value: '#e0a98f' },
    { name: 'Slate', value: '#3f4d5c' },
    { name: 'Pewter', value: '#8b93a1' },
    { name: 'Ink', value: '#10151a' }
  ];

  const TOOL_LABEL = { brush: 'Brush', eraser: 'Eraser', bucket: 'Bucket' };
  const TOOL_VERB = { brush: 'Brush stroke', eraser: 'Eraser stroke', bucket: 'Fill' };

  /* ───────────────────────── 2. State ───────────────────────── */

  const state = {
    cells: new Array(CELL_COUNT).fill(null),   // colour string or null (empty)
    color: '#c9a24b',                          // active paint colour
    tool: 'brush',                             // 'brush' | 'eraser' | 'bucket'
    speed: 1,                                  // replay speed: 1, 2 or 4
    undoStack: [],                             // committed actions, oldest first
    redoStack: [],                             // undone actions, newest first
    replayLog: [],                             // replay script: { id, tool, color, steps }
    actionSeq: 0,                              // last action id handed out
    stroke: null,                              // live drag: { pointerId, tool, color, cells, seen, lastIndex }
    replay: null,                              // live replay: { steps, index, timer, startedAt }
    savedAt: null,                             // timestamp of the last localStorage write
    storageOk: true,                           // false if localStorage refuses writes
    cellEls: []                                // the 256 grid elements, by index
  };

  /* ───────────────────────── 3. DOM references ───────────────────────── */

  const $ = (id) => document.getElementById(id);

  const els = {
    grid: $('pixel-grid'),
    toolBrush: $('tool-brush'),
    toolEraser: $('tool-eraser'),
    toolBucket: $('tool-bucket'),
    palette: $('palette'),
    customColor: $('custom-color'),
    activeChip: $('active-chip'),
    activeHex: $('active-hex'),
    undoBtn: $('undo-btn'),
    redoBtn: $('redo-btn'),
    undoCount: $('undo-count'),
    redoCount: $('redo-count'),
    clearBtn: $('clear-btn'),
    exportBtn: $('export-btn'),
    replayBtn: $('replay-btn'),
    replayLabel: $('replay-label'),
    speedBtns: { 1: $('speed-1'), 2: $('speed-2'), 4: $('speed-4') },
    replayProgress: $('replay-progress'),
    replayFill: $('replay-fill'),
    replaySteps: $('replay-steps'),
    status: $('studio-status'),
    ledgerList: $('ledger-list'),
    ledgerEmpty: $('ledger-empty'),
    ledgerCount: $('ledger-count'),
    vaultSaved: $('vault-saved'),
    vaultPixels: $('vault-pixels'),
    vaultUndo: $('vault-undo'),
    vaultRedo: $('vault-redo'),
    vaultLog: $('vault-log'),
    vaultDot: $('vault-dot'),
    atelierGrid: $('atelier-grid'),
    atelierCount: $('atelier-count')
  };

  /* ───────────────────────── helpers ───────────────────────── */

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function isReplaying() {
    return state.replay !== null;
  }

  function normalizeColor(value) {
    return typeof value === 'string' && COLOR_PATTERN.test(value) ? value.toLowerCase() : null;
  }

  function rowOf(index) {
    return Math.floor(index / GRID_SIZE) + 1;
  }

  function colOf(index) {
    return (index % GRID_SIZE) + 1;
  }

  function coord(index) {
    return `r${rowOf(index)} c${colOf(index)}`;
  }

  function nextActionId() {
    state.actionSeq += 1;
    return state.actionSeq;
  }

  /* ───────────────────────── 4. Grid build and cell painting ───────────────────────── */

  function buildGrid() {
    const fragment = document.createDocumentFragment();
    state.cellEls = [];
    for (let index = 0; index < CELL_COUNT; index++) {
      const cell = document.createElement('div');
      cell.className = 'px-cell';
      cell.dataset.index = String(index);
      cell.setAttribute('role', 'gridcell');
      state.cellEls.push(cell);
      fragment.appendChild(cell);
    }
    els.grid.textContent = '';
    els.grid.appendChild(fragment);
  }

  // Write one cell to the DOM. `flash` adds a short pop for painted cells.
  function setCellDom(index, color, flash = false) {
    const el = state.cellEls[index];
    if (!el) return;
    el.style.backgroundColor = color || '';
    el.dataset.color = color || '';
    el.classList.toggle('is-filled', Boolean(color));
    el.setAttribute('aria-label', `Row ${rowOf(index)}, column ${colOf(index)}, ${color ? 'colour ' + color : 'empty'}`);
    if (flash && color) {
      el.classList.remove('is-fresh');
      void el.offsetWidth; // restart the CSS animation
      el.classList.add('is-fresh');
    }
  }

  // Repaint all 256 cells from state.cells.
  function renderGrid() {
    for (let index = 0; index < CELL_COUNT; index++) {
      setCellDom(index, state.cells[index]);
    }
  }

  function filledCount() {
    let count = 0;
    for (let index = 0; index < CELL_COUNT; index++) {
      if (state.cells[index]) count += 1;
    }
    return count;
  }

  /* ───────────────────────── 5. Pointer pipeline ───────────────────────── */

  // Map a pointer event to a cell index, or -1 when it is not over a cell.
  // During a drag the grid holds the pointer capture, so the browser retargets
  // pointermove to the grid itself. When event.target is not a cell we ask the
  // document which cell sits under the pointer coordinates (clientX, clientY).
  function indexFromEvent(event) {
    let target = event.target instanceof Element ? event.target.closest('.px-cell') : null;
    if (!target) {
      const under = document.elementFromPoint(event.clientX, event.clientY);
      target = under instanceof Element ? under.closest('.px-cell') : null;
    }
    return target && els.grid.contains(target) ? Number(target.dataset.index) : -1;
  }

  function activePaint() {
    return state.tool === 'eraser' ? null : state.color;
  }

  function onGridPointerDown(event) {
    if (isReplaying()) return;                       // edits locked during playback
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const index = indexFromEvent(event);
    if (index < 0) return;
    event.preventDefault();

    try { els.grid.setPointerCapture(event.pointerId); } catch (error) { /* capture is optional */ }

    if (state.tool === 'bucket') {
      const fillColor = state.color;
      const changes = floodFill(index, fillColor);
      releasePointer(event.pointerId);
      if (changes.length) {
        for (const change of changes) {
          state.cells[change.index] = change.next;
          setCellDom(change.index, change.next, true);
        }
        commitAction({ tool: 'bucket', color: fillColor, cells: changes });
      } else {
        setStatus('Nothing to fill — that region already has the active colour.', 'info');
      }
      return;
    }

    // Brush or Eraser: start one stroke. Every cell touched during this drag
    // is recorded once, with the colour it had before the stroke arrived.
    state.stroke = {
      pointerId: event.pointerId,
      tool: state.tool,
      color: activePaint(),
      cells: [],
      seen: new Set(),
      lastIndex: -1                                   // no cell painted yet in this stroke
    };
    paintInStroke(index);
  }

  // Paint one cell inside the live stroke. Returns true when the cell changed.
  function paintInStroke(index) {
    const stroke = state.stroke;
    if (!stroke || index < 0) return false;
    if (index === stroke.lastIndex) return false;    // same cell as the last event
    stroke.lastIndex = index;
    if (stroke.seen.has(index)) return false;        // already touched in this drag: keep original prev
    const prev = state.cells[index];
    const next = stroke.color;
    if (prev === next) return false;                 // no visible change, no record
    stroke.seen.add(index);
    stroke.cells.push({ index, prev, next });
    state.cells[index] = next;
    setCellDom(index, next, true);
    return true;
  }

  function onGridPointerMove(event) {
    const stroke = state.stroke;
    if (!stroke || event.pointerId !== stroke.pointerId) return;
    event.preventDefault();
    paintInStroke(indexFromEvent(event));
  }

  // pointerup, pointercancel and lostpointercapture all end the stroke.
  // Window-level pointerup is a fallback for browsers that drop capture.
  function endStroke(event) {
    const stroke = state.stroke;
    if (!stroke) return;
    if (event && event.pointerId !== undefined && event.pointerId !== stroke.pointerId) return;
    state.stroke = null;
    releasePointer(stroke.pointerId);
    if (stroke.cells.length > 0) {
      commitAction({ tool: stroke.tool, color: stroke.color, cells: stroke.cells });
    }
  }

  function cancelStroke() {
    if (!state.stroke) return;
    releasePointer(state.stroke.pointerId);
    state.stroke = null;
  }

  function releasePointer(pointerId) {
    try {
      if (els.grid.hasPointerCapture(pointerId)) els.grid.releasePointerCapture(pointerId);
    } catch (error) { /* already released */ }
  }

  /* ───────────────────────── 6. Stroke commit, Undo / Redo ───────────────────────── */

  // Turn one finished stroke or fill into:
  //   undoStack  — full action with prev + next for every cell
  //   replayLog  — a lean replay record with only { index, next }
  // A new action always throws away the redo branch.
  function commitAction({ tool, color, cells }) {
    const action = { id: nextActionId(), tool, color, cells };
    state.undoStack.push(action);
    state.redoStack = [];
    state.replayLog.push(toReplayRecord(action));
    setStatus(`✓ ${describeAction(action)} recorded. Undo ${state.undoStack.length} · Redo 0.`, 'ok');
    afterHistoryChange();
  }

  function toReplayRecord(action) {
    return {
      id: action.id,
      tool: action.tool,
      color: action.color,
      steps: action.cells.map((cell) => ({ index: cell.index, next: cell.next }))
    };
  }

  function describeAction(action) {
    const count = action.cells.length;
    if (action.tool === 'bucket') return `Fill of ${count} ${count === 1 ? 'cell' : 'cells'}`;
    return `${TOOL_VERB[action.tool]} of ${count} ${count === 1 ? 'cell' : 'cells'}`;
  }

  function undo() {
    if (isReplaying() || state.undoStack.length === 0) return false;
    cancelStroke();
    const action = state.undoStack.pop();
    for (let i = action.cells.length - 1; i >= 0; i--) {
      const { index, prev } = action.cells[i];
      state.cells[index] = prev;
      setCellDom(index, prev);
    }
    state.redoStack.push(action);
    // The ledger only holds actions that are part of the artwork right now.
    if (state.replayLog.length && state.replayLog[state.replayLog.length - 1].id === action.id) {
      state.replayLog.pop();
    }
    setStatus(`↶ Undid ${describeAction(action)}. Undo ${state.undoStack.length} · Redo ${state.redoStack.length}.`, 'info');
    afterHistoryChange();
    return true;
  }

  function redo() {
    if (isReplaying() || state.redoStack.length === 0) return false;
    cancelStroke();
    const action = state.redoStack.pop();
    for (const { index, next } of action.cells) {
      state.cells[index] = next;
      setCellDom(index, next, true);
    }
    state.undoStack.push(action);
    state.replayLog.push(toReplayRecord(action));
    setStatus(`↷ Redid ${describeAction(action)}. Undo ${state.undoStack.length} · Redo ${state.redoStack.length}.`, 'info');
    afterHistoryChange();
    return true;
  }

  function afterHistoryChange() {
    saveState();
    renderTools();
    renderTransport();
    renderReplayDesk();
    renderLedger();
    renderVault();
  }

  /* ───────────────────────── 7. Paint Bucket and PNG export ───────────────────────── */

  // 4-neighbour flood fill from startIndex. Returns the list of cell changes
  // without touching the grid, so the caller can apply and commit them once.
  function floodFill(startIndex, fillColor) {
    const target = state.cells[startIndex];
    if (target === fillColor) return [];
    const changes = [];
    const seen = new Uint8Array(CELL_COUNT);
    const queue = [startIndex];
    seen[startIndex] = 1;
    const visit = (neighbour) => {
      if (!seen[neighbour] && state.cells[neighbour] === target) {
        seen[neighbour] = 1;
        queue.push(neighbour);
      }
    };
    while (queue.length > 0) {
      const index = queue.pop();
      changes.push({ index, prev: target, next: fillColor });
      const row = Math.floor(index / GRID_SIZE);
      const col = index % GRID_SIZE;
      if (row > 0) visit(index - GRID_SIZE);
      if (row < GRID_SIZE - 1) visit(index + GRID_SIZE);
      if (col > 0) visit(index - 1);
      if (col < GRID_SIZE - 1) visit(index + 1);
    }
    return changes;
  }

  // Draw state.cells on an offscreen canvas and download it as a 320×320 PNG.
  function exportPng() {
    if (isReplaying()) return false;
    const canvas = document.createElement('canvas');
    canvas.width = GRID_SIZE * EXPORT_SCALE;
    canvas.height = GRID_SIZE * EXPORT_SCALE;
    const context = canvas.getContext ? canvas.getContext('2d') : null;
    if (!context) {
      setStatus('Export failed: this browser has no 2D canvas.', 'warn');
      return false;
    }
    for (let index = 0; index < CELL_COUNT; index++) {
      const color = state.cells[index];
      if (!color) continue;
      context.fillStyle = color;
      context.fillRect((index % GRID_SIZE) * EXPORT_SCALE, Math.floor(index / GRID_SIZE) * EXPORT_SCALE, EXPORT_SCALE, EXPORT_SCALE);
    }
    let url = '';
    try { url = canvas.toDataURL('image/png'); } catch (error) { url = ''; }
    if (!url) {
      setStatus('Export failed: the browser blocked the PNG data.', 'warn');
      return false;
    }
    const link = document.createElement('a');
    link.href = url;
    link.download = 'pixelreplay-16x16.png';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setStatus('✓ Exported pixelreplay-16x16.png — 320 × 320 px, transparent background.', 'ok');
    return true;
  }

  /* ───────────────────────── 8. Time-lapse replay ───────────────────────── */

  // Flatten the ledger into one ordered list of cell steps.
  function buildReplaySteps() {
    const steps = [];
    for (const record of state.replayLog) {
      for (const step of record.steps) steps.push(step);
    }
    return steps;
  }

  function replayInterval() {
    return BASE_STEP_MS / state.speed;
  }

  function startReplay() {
    if (isReplaying()) return;
    const steps = buildReplaySteps();
    if (steps.length === 0) {
      setStatus('Nothing to replay yet. Paint a few cells first.', 'warn');
      return;
    }
    cancelStroke();
    state.replay = { steps, index: 0, timer: null, startedAt: performance.now() };
    els.grid.classList.add('is-locked');
    els.grid.classList.remove('is-rewinding');
    // Clear the DOM view only. state.cells keeps the real artwork untouched.
    for (let index = 0; index < CELL_COUNT; index++) setCellDom(index, null);
    setStatus(`▶ Replay started — ${steps.length} cells from ${state.replayLog.length} ${state.replayLog.length === 1 ? 'action' : 'actions'} at ${state.speed}× (${replayInterval()} ms per cell).`, 'info');
    renderTransport();
    renderReplayDesk();
    scheduleReplayStep();
  }

  function scheduleReplayStep() {
    const replay = state.replay;
    if (!replay) return;
    if (replay.index >= replay.steps.length) {
      finishReplay();
      return;
    }
    replay.timer = window.setTimeout(replayStep, replayInterval());
  }

  function replayStep() {
    const replay = state.replay;
    if (!replay) return;
    replay.timer = null;
    const step = replay.steps[replay.index];
    replay.index += 1;
    setCellDom(step.index, step.next, true);         // DOM only, state.cells is not touched
    renderReplayDesk();
    scheduleReplayStep();
  }

  // Speed changed while a replay is running: drop the pending timeout and
  // queue the next step at the new interval. The index and progress stay put.
  function rescheduleReplay() {
    const replay = state.replay;
    if (!replay) return;
    if (replay.timer !== null) {
      window.clearTimeout(replay.timer);
      replay.timer = null;
    }
    scheduleReplayStep();
  }

  function finishReplay() {
    const replay = state.replay;
    if (!replay) return;
    const elapsed = ((performance.now() - replay.startedAt) / 1000).toFixed(1);
    state.replay = null;
    renderGrid();                                    // snap the view to the real artwork
    setStatus(`✓ Replay complete — ${replay.steps.length} cells in ${elapsed} s at ${state.speed}×. Your artwork and history are unchanged.`, 'ok');
    renderTransport();
    renderReplayDesk();
  }

  // Stop the timer and leave replay mode. With restore = true the grid is
  // painted again from state.cells (used by Esc); Clear Board passes false
  // because it wipes the artwork right after.
  function cancelReplay(restore) {
    if (!isReplaying()) return false;
    const replay = state.replay;
    if (replay.timer !== null) window.clearTimeout(replay.timer);
    state.replay = null;
    if (restore) renderGrid();
    renderTransport();
    renderReplayDesk();
    return true;
  }

  function stopReplay() {
    if (!cancelReplay(true)) return;
    setStatus('■ Replay stopped with Esc — your artwork is back, untouched.', 'info');
  }

  function setSpeed(speed) {
    const next = Number(speed);
    if (!SPEEDS.includes(next)) return;
    state.speed = next;
    renderReplayDesk();
    if (isReplaying()) {
      rescheduleReplay();
      setStatus(`Speed set to ${next}× — pending timer reset, the next cell lands after ${replayInterval()} ms. Progress keeps its place.`, 'info');
    } else {
      setStatus(`Replay speed set to ${next}× — ${replayInterval()} ms per cell.`, 'info');
    }
    saveState();
    renderVault();
  }

  /* ───────────────────────── 9. Persistence ───────────────────────── */

  function saveState() {
    const payload = {
      version: 1,
      cells: state.cells,
      color: state.color,
      tool: state.tool,
      speed: state.speed,
      undoStack: state.undoStack,
      redoStack: state.redoStack,
      replayLog: state.replayLog,
      actionSeq: state.actionSeq,
      savedAt: Date.now()
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      state.storageOk = true;
      state.savedAt = payload.savedAt;
    } catch (error) {
      state.storageOk = false;                       // private mode or full storage: keep working in memory
    }
  }

  function cleanCellList(cells) {
    if (!Array.isArray(cells)) return [];
    const cleaned = [];
    for (const cell of cells) {
      if (!cell || !Number.isInteger(cell.index) || cell.index < 0 || cell.index >= CELL_COUNT) continue;
      const prev = cell.prev == null ? null : normalizeColor(cell.prev);
      const next = cell.next == null ? null : normalizeColor(cell.next);
      cleaned.push({ index: cell.index, prev, next });
    }
    return cleaned;
  }

  function cleanActionList(list) {
    if (!Array.isArray(list)) return [];
    const cleaned = [];
    for (const action of list) {
      if (!action || typeof action !== 'object') continue;
      const cells = cleanCellList(action.cells);
      if (cells.length === 0) continue;
      cleaned.push({
        id: Number.isFinite(action.id) ? action.id : 0,
        tool: TOOLS.includes(action.tool) ? action.tool : 'brush',
        color: action.color == null ? null : normalizeColor(action.color),
        cells
      });
    }
    return cleaned;
  }

  function cleanLogList(list) {
    if (!Array.isArray(list)) return [];
    const cleaned = [];
    for (const record of list) {
      if (!record || !Array.isArray(record.steps)) continue;
      const steps = [];
      for (const step of record.steps) {
        if (step && Number.isInteger(step.index) && step.index >= 0 && step.index < CELL_COUNT) {
          steps.push({ index: step.index, next: step.next == null ? null : normalizeColor(step.next) });
        }
      }
      if (steps.length === 0) continue;
      cleaned.push({
        id: Number.isFinite(record.id) ? record.id : 0,
        tool: TOOLS.includes(record.tool) ? record.tool : 'brush',
        color: record.color == null ? null : normalizeColor(record.color),
        steps
      });
    }
    return cleaned;
  }

  function loadState() {
    let raw = null;
    try { raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null'); } catch (error) { raw = null; }
    if (!raw || typeof raw !== 'object') return false;
    if (Array.isArray(raw.cells) && raw.cells.length === CELL_COUNT) {
      state.cells = raw.cells.map((value) => normalizeColor(value));
    }
    state.color = normalizeColor(raw.color) || state.color;
    if (!PALETTE.some((swatch) => swatch.value === state.color)) {
      // keep a custom colour if it is valid; the palette simply shows no active swatch
    }
    state.tool = TOOLS.includes(raw.tool) ? raw.tool : 'brush';
    state.speed = SPEEDS.includes(Number(raw.speed)) ? Number(raw.speed) : 1;
    state.undoStack = cleanActionList(raw.undoStack);
    state.redoStack = cleanActionList(raw.redoStack);
    state.replayLog = cleanLogList(raw.replayLog);
    let maxId = Number.isFinite(raw.actionSeq) ? raw.actionSeq : 0;
    for (const action of [...state.undoStack, ...state.redoStack]) maxId = Math.max(maxId, action.id || 0);
    for (const record of state.replayLog) maxId = Math.max(maxId, record.id || 0);
    state.actionSeq = maxId;
    state.savedAt = Number.isFinite(raw.savedAt) ? raw.savedAt : null;
    return state.undoStack.length > 0 || filledCount() > 0 || state.replayLog.length > 0;
  }

  function clearBoard() {
    const wasReplaying = cancelReplay(false);       // timer first, view is repainted below
    cancelStroke();
    state.cells.fill(null);
    state.undoStack = [];
    state.redoStack = [];
    state.replayLog = [];
    for (let index = 0; index < CELL_COUNT; index++) setCellDom(index, null);
    setStatus(wasReplaying
      ? '■ Replay cancelled and board cleared. Canvas, stacks and ledger are empty.'
      : 'Board cleared. Canvas, stacks and ledger are empty.', 'ok');
    afterHistoryChange();
  }

  /* ───────────────────────── 10. Rendering ───────────────────────── */

  function setStatus(message, tone) {
    els.status.textContent = message;
    els.status.dataset.tone = tone || 'info';
  }

  function buildPalette() {
    const fragment = document.createDocumentFragment();
    for (const swatch of PALETTE) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'swatch-btn';
      button.dataset.color = swatch.value;
      button.style.setProperty('--c', swatch.value);
      button.setAttribute('aria-label', swatch.name);
      button.title = swatch.name;
      const dot = document.createElement('span');
      dot.className = 'swatch-dot';
      dot.setAttribute('aria-hidden', 'true');
      button.appendChild(dot);
      fragment.appendChild(button);
    }
    els.palette.textContent = '';
    els.palette.appendChild(fragment);
  }

  function renderTools() {
    const selected = state.tool;
    els.toolBrush.setAttribute('aria-pressed', String(selected === 'brush'));
    els.toolEraser.setAttribute('aria-pressed', String(selected === 'eraser'));
    els.toolBucket.setAttribute('aria-pressed', String(selected === 'bucket'));
    els.activeChip.style.setProperty('--c', state.color);
    els.activeHex.textContent = state.color;
    els.customColor.value = state.color;
    for (const button of els.palette.querySelectorAll('.swatch-btn')) {
      button.setAttribute('aria-pressed', String(button.dataset.color === state.color));
    }
    els.grid.dataset.tool = selected;
  }

  function setControlsLocked(locked) {
    const lockedControls = [els.toolBrush, els.toolEraser, els.toolBucket, els.customColor, ...els.palette.querySelectorAll('.swatch-btn')];
    for (const control of lockedControls) control.disabled = locked;
  }

  function renderTransport() {
    const locked = isReplaying();
    setControlsLocked(locked);
    els.undoBtn.disabled = locked || state.undoStack.length === 0;
    els.redoBtn.disabled = locked || state.redoStack.length === 0;
    els.undoCount.textContent = String(state.undoStack.length);
    els.redoCount.textContent = String(state.redoStack.length);
    els.exportBtn.disabled = locked;
    els.replayBtn.disabled = locked || state.replayLog.length === 0;
    els.replayLabel.textContent = locked ? 'Replaying…' : 'Replay';
    els.replayBtn.classList.toggle('is-active', locked);
    els.clearBtn.disabled = false;                  // Clear Board stays live: it also stops a replay
    els.grid.classList.toggle('is-locked', locked);
    els.grid.setAttribute('aria-busy', locked ? 'true' : 'false');
  }

  function renderReplayDesk() {
    const total = isReplaying() ? state.replay.steps.length : buildReplaySteps().length;
    const index = isReplaying() ? state.replay.index : 0;
    const percent = total ? Math.round((index / total) * 100) : 0;
    els.replayFill.style.width = `${percent}%`;
    els.replayProgress.setAttribute('aria-valuenow', String(percent));
    els.replayProgress.setAttribute('aria-valuetext', `${index} of ${total} cells replayed`);
    els.speedBtns[1].setAttribute('aria-pressed', String(state.speed === 1));
    els.speedBtns[2].setAttribute('aria-pressed', String(state.speed === 2));
    els.speedBtns[4].setAttribute('aria-pressed', String(state.speed === 4));
    if (isReplaying()) {
      els.replaySteps.textContent = `Step ${index} of ${total} · ${state.speed}× · ${replayInterval()} ms per cell`;
    } else if (total > 0) {
      const seconds = ((total * BASE_STEP_MS) / state.speed / 1000).toFixed(1);
      els.replaySteps.textContent = `${state.replayLog.length} ${state.replayLog.length === 1 ? 'action' : 'actions'} · ${total} cells · ${seconds} s at ${state.speed}×`;
    } else {
      els.replaySteps.textContent = 'No actions recorded yet.';
    }
  }

  function ledgerText(record) {
    const count = record.steps.length;
    const first = record.steps[0].index;
    const last = record.steps[count - 1].index;
    if (record.tool === 'bucket') return `Fill of ${count} ${count === 1 ? 'cell' : 'cells'} · from ${coord(first)}`;
    if (count === 1) return `1 cell · ${coord(first)}`;
    return `${count} cells · ${coord(first)} → ${coord(last)}`;
  }

  function renderLedger() {
    const list = state.replayLog;
    els.ledgerCount.textContent = `${list.length} ${list.length === 1 ? 'action' : 'actions'}`;
    els.ledgerEmpty.hidden = list.length > 0;
    els.ledgerList.hidden = list.length === 0;
    els.ledgerList.textContent = '';
    if (list.length === 0) return;
    const fragment = document.createDocumentFragment();
    list.forEach((record, position) => {
      const item = document.createElement('li');
      item.className = 'ledger-item';
      item.dataset.tool = record.tool;

      const num = document.createElement('span');
      num.className = 'ledger-num';
      num.textContent = String(position + 1).padStart(2, '0');

      const tool = document.createElement('span');
      tool.className = 'ledger-tool';
      tool.textContent = TOOL_LABEL[record.tool];

      const swatch = document.createElement('span');
      swatch.className = 'ledger-swatch';
      swatch.setAttribute('aria-hidden', 'true');
      if (record.color) swatch.style.setProperty('--c', record.color); else swatch.classList.add('is-empty');

      const text = document.createElement('span');
      text.className = 'ledger-text';
      text.textContent = ledgerText(record);

      item.append(num, tool, swatch, text);
      fragment.appendChild(item);
    });
    els.ledgerList.appendChild(fragment);
    els.ledgerList.scrollTop = els.ledgerList.scrollHeight;
  }

  function renderVault() {
    const pixels = filledCount();
    els.vaultPixels.textContent = `${pixels} / ${CELL_COUNT}`;
    els.vaultUndo.textContent = String(state.undoStack.length);
    els.vaultRedo.textContent = String(state.redoStack.length);
    els.vaultLog.textContent = `${state.replayLog.length} ${state.replayLog.length === 1 ? 'action' : 'actions'}`;
    if (!state.storageOk) {
      els.vaultSaved.textContent = 'Not saved';
    } else if (state.savedAt) {
      els.vaultSaved.textContent = new Date(state.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } else {
      els.vaultSaved.textContent = 'Waiting';
    }
    els.vaultDot.dataset.on = String(state.storageOk && Boolean(state.savedAt));
  }

  function renderAll() {
    renderTools();
    renderTransport();
    renderReplayDesk();
    renderLedger();
    renderVault();
  }

  /* ───────────────────────── 11. Events and init ───────────────────────── */

  function selectColor(value) {
    const color = normalizeColor(value);
    if (!color || isReplaying()) return;
    state.color = color;
    if (state.tool === 'eraser') state.tool = 'brush';   // picking a colour puts the brush back in hand
    renderTools();
    renderTransport();
    saveState();
    renderVault();
  }

  function selectTool(tool) {
    if (!TOOLS.includes(tool) || isReplaying()) return;
    state.tool = tool;
    renderTools();
    renderTransport();
    saveState();
    renderVault();
    if (tool === 'brush') setStatus('Brush selected — click a cell or drag across the grid to paint.', 'info');
    if (tool === 'eraser') setStatus('Eraser selected — click or drag to return cells to empty.', 'info');
    if (tool === 'bucket') setStatus('Paint Bucket selected — click a region to flood-fill it with the active colour.', 'info');
  }

  function onKeydown(event) {
    const key = (event.key || '').toLowerCase();
    if (key === 'escape' && isReplaying()) {
      event.preventDefault();
      stopReplay();
      return;
    }
    const modifier = event.ctrlKey || event.metaKey;
    if (!modifier || event.altKey) return;
    if (key === 'z' && event.shiftKey) {
      event.preventDefault();
      redo();
      return;
    }
    if (key === 'z') {
      event.preventDefault();
      undo();
      return;
    }
    if (key === 'y') {
      event.preventDefault();
      redo();
    }
  }

  function bindEvents() {
    // One listener set for all 256 cells, attached to the grid container.
    els.grid.addEventListener('pointerdown', onGridPointerDown);
    els.grid.addEventListener('pointermove', onGridPointerMove);
    els.grid.addEventListener('pointerup', endStroke);
    els.grid.addEventListener('pointercancel', endStroke);
    els.grid.addEventListener('lostpointercapture', endStroke);
    window.addEventListener('pointerup', endStroke);
    window.addEventListener('pointercancel', endStroke);
    els.grid.addEventListener('dragstart', (event) => event.preventDefault());

    els.toolBrush.addEventListener('click', () => selectTool('brush'));
    els.toolEraser.addEventListener('click', () => selectTool('eraser'));
    els.toolBucket.addEventListener('click', () => selectTool('bucket'));

    // Palette swatches: one delegated click listener on the palette container.
    els.palette.addEventListener('click', (event) => {
      const button = event.target instanceof Element ? event.target.closest('.swatch-btn') : null;
      if (button) selectColor(button.dataset.color);
    });
    els.customColor.addEventListener('input', () => selectColor(els.customColor.value));

    els.undoBtn.addEventListener('click', undo);
    els.redoBtn.addEventListener('click', redo);
    els.clearBtn.addEventListener('click', clearBoard);
    els.exportBtn.addEventListener('click', exportPng);
    els.replayBtn.addEventListener('click', startReplay);
    els.speedBtns[1].addEventListener('click', () => setSpeed(1));
    els.speedBtns[2].addEventListener('click', () => setSpeed(2));
    els.speedBtns[4].addEventListener('click', () => setSpeed(4));

    document.addEventListener('keydown', onKeydown);
  }

  function init() {
    buildGrid();
    buildPalette();
    const restored = loadState();
    renderGrid();
    renderAll();
    bindEvents();
    if (restored) {
      const actions = state.replayLog.length;
      setStatus(`Studio restored — ${actions} ${actions === 1 ? 'action' : 'actions'} and ${filledCount()} filled cells loaded from this browser.`, 'ok');
    } else {
      setStatus('Studio ready. Pick a colour, then click or drag across the grid to paint.', 'info');
    }
  }

  init();

  /* ───────────────────────── 12. Motion (presentation only) ─────────────────────────
     Scroll progress line, scroll-reveal blocks and the hero preview tile.
     None of this touches the artwork, the stacks or the ledger. */

  function initMotion() {
    const root = document.documentElement;
    const nav = document.querySelector('.nav');
    let ticking = false;

    const paintScroll = () => {
      ticking = false;
      const max = root.scrollHeight - window.innerHeight;
      const progress = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      root.style.setProperty('--scroll', progress.toFixed(4));
      if (nav) nav.classList.toggle('is-scrolled', window.scrollY > 8);
    };
    const requestPaint = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(paintScroll);
    };
    window.addEventListener('scroll', requestPaint, { passive: true });
    window.addEventListener('resize', requestPaint, { passive: true });
    paintScroll();

    const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    // Hero preview: a framed 16×16 monogram that paints itself on a loop.
    const HERO_PANEL = [
      'CGGGGGGGGGGGGGGC',
      'GW.....SS.....WG',
      'G.SSSSSSSSSSSS.G',
      'G.S..CCCCCC..S.G',
      'G.S.CCCCCCCC.S.G',
      'G.S.CC....CC.S.G',
      'G.S.CC....CC.S.G',
      'G.S.CC....CC.S.G',
      'G.S.CCCCCCCC.S.G',
      'G.S.CCCCCCC..S.G',
      'G.S.CC.......S.G',
      'G.S.CC.......S.G',
      'G.S.CC.......S.G',
      'G.SSSSSSSSSSSS.G',
      'GW.....SS.....WG',
      'CGGGGGGGGGGGGGGC'
    ];
    const HERO_PAINT = { G: '#c9a24b', C: '#f0d894', W: '#7a2e2e', S: '#2e6b4c' };

    const preview = { cells: [], timer: null, run: 0 };

    function buildHeroPreview() {
      if (!els.atelierGrid) return;
      els.atelierGrid.textContent = '';
      const fragment = document.createDocumentFragment();
      const pending = [];
      for (let row = 0; row < GRID_SIZE; row++) {
        for (let col = 0; col < GRID_SIZE; col++) {
          const cell = document.createElement('span');
          cell.className = 'a-cell';
          const key = HERO_PANEL[row][col];
          if (HERO_PAINT[key]) {
            const layer = Math.min(row, col, GRID_SIZE - 1 - row, GRID_SIZE - 1 - col);
            pending.push({ cell, color: HERO_PAINT[key], layer, order: row * GRID_SIZE + col });
          }
          preview.cells.push(cell);
          fragment.appendChild(cell);
        }
      }
      pending.sort((a, b) => a.layer - b.layer || a.order - b.order);
      preview.pending = pending;
      preview.total = pending.length;
      els.atelierGrid.appendChild(fragment);
    }

    function heroReset() {
      for (const cell of preview.cells) {
        cell.style.backgroundColor = '';
        cell.classList.remove('is-on');
      }
      if (els.atelierCount) els.atelierCount.textContent = `0 / ${preview.total} cells`;
    }

    function heroPlay(runId) {
      if (runId !== preview.run) return;
      let cursor = 0;
      const paintNext = () => {
        if (runId !== preview.run) return;
        if (cursor >= preview.pending.length) {
          if (els.atelierCount) els.atelierCount.textContent = `${preview.total} / ${preview.total} cells`;
          preview.timer = window.setTimeout(() => {
            if (runId !== preview.run) return;
            els.atelierGrid.classList.add('is-rewinding');
            heroReset();
            preview.timer = window.setTimeout(() => {
              if (runId !== preview.run) return;
              els.atelierGrid.classList.remove('is-rewinding');
              heroPlay(runId);
            }, 900);
          }, 3000);
          return;
        }
        const item = preview.pending[cursor];
        cursor += 1;
        item.cell.style.backgroundColor = item.color;
        item.cell.classList.add('is-on');
        if (els.atelierCount) els.atelierCount.textContent = `${cursor} / ${preview.total} cells`;
        preview.timer = window.setTimeout(paintNext, 44);
      };
      paintNext();
    }

    function startHeroPreview() {
      if (!els.atelierGrid) return;
      buildHeroPreview();
      preview.run += 1;
      if (preview.timer !== null) window.clearTimeout(preview.timer);
      if (reduceQuery.matches) {
        for (const item of preview.pending) {
          item.cell.style.backgroundColor = item.color;
          item.cell.classList.add('is-on');
        }
        if (els.atelierCount) els.atelierCount.textContent = `${preview.total} / ${preview.total} cells`;
        return;
      }
      heroReset();
      els.atelierGrid.classList.remove('is-rewinding');
      const runId = preview.run;
      preview.timer = window.setTimeout(() => heroPlay(runId), 700);
    }

    startHeroPreview();
    if (typeof reduceQuery.addEventListener === 'function') {
      reduceQuery.addEventListener('change', startHeroPreview);
    }

    // Scroll reveal for [data-reveal] blocks.
    const targets = Array.from(document.querySelectorAll('[data-reveal]'));
    if (targets.length === 0 || !('IntersectionObserver' in window) || reduceQuery.matches) return;

    root.classList.add('reveal-ready');
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-in');
        observer.unobserve(entry.target);
      }
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    targets.forEach((el) => observer.observe(el));
  }

  initMotion();
})();
