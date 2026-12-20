# PixelReplay — 16×16 Pixel Art Studio with Time-Lapse Replay

> SCRIPT_WARS.OS v2026 · Challenge #02 · Pure vanilla HTML, CSS and JavaScript. No frameworks, no libraries, no build step.

PixelReplay is a 16×16 pixel art studio built on plain DOM elements. You paint with a click or a drag, step back through a branching Undo / Redo history, fill regions with a Paint Bucket, export the artwork as a PNG, and press Replay to watch the whole piece redraw itself cell by cell from a blank grid at 1×, 2× or 4× speed. Everything is saved in `localStorage`, so a refresh brings the studio back as you left it.

![PixelReplay hero — the animated atelier preview](docs/screenshot-hero.png)

**The studio — 11 actions and a 256-cell sunset in the ledger**

![PixelReplay studio](docs/screenshot-studio.png)

**Time-lapse replay at 4× — edits locked, progress bar running**

![PixelReplay replay](docs/screenshot-replay.png)

---

## Run it

No install, no server required:

1. Open `index.html` in any modern browser (Chrome, Edge, Firefox, Safari).

Or serve the folder locally:

```bash
# any static server works
python -m http.server 8080
# then open http://127.0.0.1:8080
```

The site is fully static, so it can be deployed to GitHub Pages, Netlify or Vercel as-is (publish the repository root).

### Files

| File | Purpose |
| --- | --- |
| `index.html` | Semantic structure: nav, hero, studio (toolbar, grid, transport, replay desk, ledger, vault, shortcuts), method, ledger section, etiquette, Q&A, footer. |
| `styles.css` | Old-money theme (bottle green, parchment, heritage gold, oxblood, sage), Playfair Display / Inter / IBM Plex Mono, pixel grid, replay desk, motion layer, three breakpoints (1060 / 820 / 560 px) and `prefers-reduced-motion` support. |
| `app.js` | All logic: grid build, delegated pointer pipeline, stroke grouping, Undo / Redo stacks, flood fill, PNG export, replay timers, `localStorage`, rendering, shortcuts, plus a presentation-only motion section at the end. |
| `docs/` | Screenshots used in this README. |

---

## The page

The page is one long-form document. Every section is reachable from the top navigation.

| Section | What it shows |
| --- | --- |
| Hero | The pitch, and an animated atelier tile: a 16×16 monogram that paints itself cell by cell in a loop, with a frame counter and floating chips. |
| 01 Studio | The live tool: tools and palette, the 16×16 canvas, Undo / Redo / Export PNG / Clear Board / Replay, the replay desk (speed, progress, status), the action ledger, the vault and the shortcuts card. |
| 02 Method | One listener, 256 cells · a stroke is one action · the replay reads the ledger, plus a one-line pipeline strip. |
| 03 The ledger | A worked example of a five-cell drag, a three-stage Undo / Redo stack diagram, the speed table and what happens on speed change, Clear Board and Esc during a replay. |
| 04 Studio etiquette | Six rules the studio enforces in code. |
| 05 Brief questions | The two README questions answered in short form with code and tables. |
| Footer | Quick links back to the studio and each section. |

Typography uses three Google Fonts families: **Playfair Display** (display serif), **Inter** (interface) and **IBM Plex Mono** (data). System fallback fonts apply if the fonts cannot load.

**Motion.** The hero copy rises in, the monogram preview paints itself on a loop, the heading accent glows gently, a soft gold and emerald light drifts behind the page, and a thin progress line under the nav follows the scroll position. Each section block fades up when it enters the viewport (`[data-reveal]` in `index.html`, watched by `initMotion()` at `app.js:912`). In the studio, freshly painted cells pop (`fresh-pop`), the last ledger row slides in, the active tool, swatch and speed buttons pop, the 1× row of the speed table glows, and pipeline arrows nudge forward. With `prefers-reduced-motion: reduce`, all motion is turned off and every block is visible at once.

---

## How to use

1. **Paint.** Pick a swatch or the custom colour well, then click a cell or drag across the grid. A drag paints every cell it crosses; leaving the grid and coming back keeps the same stroke alive.
2. **Tools.**
   - **Brush** paints the active colour.
   - **Eraser** returns cells to empty.
   - **Bucket** flood-fills the connected region you click with the active colour (4-neighbour, one action). Clicking a region that already has that colour does nothing.
   - Choosing a colour while the Eraser is active puts the Brush back in hand.
3. **Undo / Redo.**
   - Buttons show how many steps each stack holds. `Ctrl+Z` undoes; `Ctrl+Y` or `Ctrl+Shift+Z` redoes (`Cmd` on macOS).
   - One drag, one fill or one eraser stroke is **one** undo step.
   - A new stroke after undoing clears the redo branch.
4. **Replay.** Press **Replay**. The view clears and every recorded cell is painted again in order. Choose **1×**, **2×** or **4×** at any time, also during playback: the pending timer is reset and the next cell uses the new interval (200 / 100 / 50 ms) while progress keeps its place.
   - While a replay runs, the grid and every editing control (tools, palette, custom colour, Undo, Redo, Export, Replay) are disabled. Speed and Clear Board stay live.
   - **Esc** stops a replay and puts the artwork back untouched.
5. **Clear Board** wipes the canvas, both stacks and the ledger. During a replay it cancels the timer first.
6. **Export PNG** downloads `pixelreplay-16x16.png` — a 320×320 PNG (16 × 20 px per cell, transparent background).
7. **The vault.** Canvas, Undo stack, Redo stack, ledger, colour, tool and speed are saved under `pixelreplay.studio.v1` after every commit, undo, redo, speed or tool change and clear. Reload to restore everything.
8. **Reset.** Use **Clear Board** to start again, or clear the site data of this page in the browser. The hero chip "actions in the ledger" is static decoration, and the vault count always shows the real number.

---

## Data model and algorithm

All paint logic lives in one IIFE in `app.js`. Key constants (`app.js:26`–`app.js:30`): `GRID_SIZE = 16`, `CELL_COUNT = 256`, `STORAGE_KEY = 'pixelreplay.studio.v1'`, `BASE_STEP_MS = 200`, `SPEEDS = [1, 2, 4]`.

```js
const state = {
  cells: new Array(256).fill(null),   // colour '#rrggbb' or null, one per cell
  color: '#c9a24b',                   // active colour
  tool: 'brush',                      // 'brush' | 'eraser' | 'bucket'
  speed: 1,                           // replay speed: 1, 2 or 4
  undoStack: [],                      // committed actions, oldest first
  redoStack: [],                      // undone actions, newest first
  replayLog: [],                      // replay script: { id, tool, color, steps }
  actionSeq: 0,                       // last action id handed out
  stroke: null,                       // live drag: { pointerId, tool, color, cells, seen, lastIndex }
  replay: null,                       // live replay: { steps, index, timer, startedAt }
  savedAt: null, storageOk: true,
  cellEls: []                         // the 256 grid elements, by index
};
```

### 1. One grid, one listener set (event delegation)

`buildGrid()` (`app.js:143`) creates 256 `<div class="px-cell" role="gridcell" data-index="0..255">` elements once. No cell gets its own listener. `bindEvents()` (`app.js:857`) attaches a single listener set to the `#pixel-grid` container: `pointerdown`, `pointermove`, `pointerup`, `pointercancel`, `lostpointercapture` and `dragstart`, plus window-level `pointerup` / `pointercancel` as a fallback. Palette swatches use the same idea: one click listener on `#palette`.

`indexFromEvent(event)` (`app.js:194`) maps a pointer event to a cell index:

```js
function indexFromEvent(event) {
  let target = event.target instanceof Element ? event.target.closest('.px-cell') : null;
  if (!target) {
    const under = document.elementFromPoint(event.clientX, event.clientY);
    target = under instanceof Element ? under.closest('.px-cell') : null;
  }
  return target && els.grid.contains(target) ? Number(target.dataset.index) : -1;
}
```

On `pointerdown` the target is the cell itself. Then `onGridPointerDown()` (`app.js:207`) calls `els.grid.setPointerCapture(event.pointerId)`. From that moment the browser retargets every pointer event to the grid, so `event.target` is no longer a cell; the handler then asks `document.elementFromPoint(clientX, clientY)` which cell sits under the pointer. Off the grid the result is `-1`, which is ignored — that is why a drag survives leaving the grid and why releasing outside is safe.

### 2. One stroke, one action

`onGridPointerDown()` starts a stroke object on the first cell. `paintInStroke(index)` (`app.js:246`) handles each new cell:

```js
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
```

`endStroke()` (`app.js:271`) runs on `pointerup`, `pointercancel`, `lostpointercapture` and the window-level fallbacks. It closes the stroke and, if it touched at least one cell, calls `commitAction()` once.

### 3. The two stacks and the ledger

`commitAction()` (`app.js:300`) is the single place where history changes:

```js
function commitAction({ tool, color, cells }) {
  const action = { id: nextActionId(), tool, color, cells };
  state.undoStack.push(action);
  state.redoStack = [];
  state.replayLog.push(toReplayRecord(action));
  ...
}
```

- **`undoStack` entries** carry the full reversal data: `{ id, tool, color, cells: [{ index, prev, next }] }`.
- **`redoStack` entries** are the same objects after `undo()` popped them. Any new commit sets `redoStack = []`.
- **`replayLog` entries** are lean replay script records from `toReplayRecord()` (`app.js:309`): `{ id, tool, color, steps: [{ index, next }] }`. They hold only what to draw, in order.
- **The Paint Bucket** (`floodFill()`, `app.js:371`) returns a list of `{ index, prev, next }` changes; `onGridPointerDown()` applies them and commits them as one `bucket` action, so one Undo lifts the whole fill.

`undo()` (`app.js:324`) pops the newest action, writes every `prev` back from last cell to first, pushes the action on `redoStack`, pops the matching record off the end of `replayLog` and saves. `redo()` (`app.js:343`) pops from `redoStack`, writes every `next`, pushes back on `undoStack`, appends `toReplayRecord(action)` to `replayLog` and saves. Because `undoStack` and `replayLog` grow and shrink together, the ledger always describes the artwork that is actually on the canvas.

### 4. Replay engine (`app.js:433`–`app.js:540`)

```text
buildReplaySteps()   flatten replayLog -> steps = [{ index, next }, ...]
replayInterval()     BASE_STEP_MS / state.speed      (1x = 200, 2x = 100, 4x = 50 ms)
startReplay()        state.replay = { steps, index: 0, timer: null, startedAt }
                     clear the DOM view only; state.cells is NOT touched
scheduleReplayStep() one setTimeout(replayStep, replayInterval()) stored on replay.timer
replayStep()         paint steps[index] in the DOM, index += 1, schedule the next one
finishReplay()       state.replay = null; renderGrid() snaps the view to state.cells
rescheduleReplay()   clearTimeout(replay.timer); scheduleReplayStep()   (speed changed)
cancelReplay(r)      clearTimeout(replay.timer); state.replay = null; repaint if r === true
```

There is never more than one pending timeout. `startReplay()` (`app.js:445`) also adds `is-locked` to the grid, and `renderTransport()` (`app.js:701`) disables tools, palette, custom colour, Undo, Redo, Export and Replay while `isReplaying()` is true. Clear Board and the speed buttons stay enabled.

### 5. Persistence

`saveState()` (`app.js:544`) writes `{ version, cells, color, tool, speed, undoStack, redoStack, replayLog, actionSeq, savedAt }` as JSON. `loadState()` (`app.js:617`) validates everything through `cleanCellList()`, `cleanActionList()` and `cleanLogList()` (`app.js:566`–`app.js:595`): wrong lengths, bad indexes and non-hex colours are dropped, and a corrupt or missing entry starts a fresh studio. If the browser refuses the write (private mode, full storage), `state.storageOk` turns false and the vault says "Not saved" while the studio keeps working in memory. A replay never writes to storage, because it never changes `state.cells`.

### 6. PNG export

`exportPng()` (`app.js:398`) creates a 320×320 offscreen `<canvas>`, fills one 20×20 rectangle per non-empty cell with `state.cells[index]`, calls `canvas.toDataURL('image/png')` and clicks a temporary `<a download="pixelreplay-16x16.png">`. Empty cells stay transparent. Canvas is used only for this export; the studio grid itself is plain DOM.

---

## README questions

### Question 01 — When I drag across 5 cells in one go, what exact data are you pushing to undoStack? And if my mouse moves over the same cell twice during that drag, how do you make sure you don't overwrite its original color?

**Short answer:** one drag pushes **one** action object when the pointer lifts: `{ id, tool: 'brush', color, cells: [{ index, prev, next }, ...] }` with one record for each of the 5 cells. Each record stores the colour the cell had **before** the stroke (`prev`) and the colour it got (`next`). A cell that the drag visits a second time is rejected by `stroke.seen` before `prev` is ever read, so its original colour is kept and it appears in `cells` only once.

**1. The object on `undoStack` for a five-cell drag** (row 3, columns 7–11 with Heritage gold, starting from empty cells except r3 c9 ivory and r3 c11 bottle green):

```js
state.undoStack[state.undoStack.length - 1] = {
  id: 7,
  tool: 'brush',
  color: '#c9a24b',
  cells: [
    { index: 38, prev: null,      next: '#c9a24b' },   // r3 c7
    { index: 39, prev: null,      next: '#c9a24b' },   // r3 c8
    { index: 40, prev: '#f3ecdc', next: '#c9a24b' },   // r3 c9
    { index: 41, prev: null,      next: '#c9a24b' },   // r3 c10
    { index: 42, prev: '#1c3a2a', next: '#c9a24b' }    // r3 c11
  ]
}
```

`index = row × 16 + column`, zero-based. Nothing is pushed on `pointerdown` or `pointermove`; `paintInStroke()` (`app.js:246`) fills `stroke.cells`, and `endStroke()` (`app.js:271`) calls `commitAction()` once:

```js
// endStroke() — pointerup, pointercancel, lostpointercapture or window fallback
state.stroke = null;
releasePointer(stroke.pointerId);
if (stroke.cells.length > 0) {
  commitAction({ tool: stroke.tool, color: stroke.color, cells: stroke.cells });
}

// commitAction() — app.js:300
const action = { id: nextActionId(), tool, color, cells };
state.undoStack.push(action);
state.redoStack = [];                                      // new edit clears the redo branch
state.replayLog.push(toReplayRecord(action));
```

**2. Moving over the same cell twice.** Three guards in `paintInStroke()` (`app.js:246`):

```js
if (index === stroke.lastIndex) return false;   // 1. pointermove stayed on the same cell
stroke.lastIndex = index;
if (stroke.seen.has(index)) return false;       // 2. cell already touched in THIS drag
const prev = state.cells[index];
const next = stroke.color;
if (prev === next) return false;                // 3. colour would not change
stroke.seen.add(index);
stroke.cells.push({ index, prev, next });
state.cells[index] = next;
```

- `lastIndex` (`app.js:240`, starts at `-1`) drops repeated `pointermove` events that fire while the pointer is still inside one cell.
- `seen` is a `Set` of cell indexes created with the stroke. The first visit records `prev` and adds the index; any later visit in the same drag returns early — the DOM is not changed again, `prev` is not read again, and no second record is added. So the original colour survives, and `undo()` still restores the colour from before the stroke.
- If the cell already has the chosen colour, nothing is recorded at all.

The automated run proved this with real mouse events: cell 41 was painted bottle green, then an ivory drag followed `40 → 41 → 42 → 41 → 40 → 40 → 43`. The committed action held exactly `[40, 41, 42, 43]`, and the record for 41 was `{ index: 41, prev: '#1c3a2a', next: '#f3ecdc' }` — the original bottle green, not the ivory it had in the middle of the drag.

**3. Undo and Redo of that action.** `undo()` (`app.js:324`) walks `cells` from last to first and writes each `prev` back; `redo()` (`app.js:343`) writes each `next` again. The action is never split, so one stroke is always one undo step.

---

### Question 02 — For the replay feature, are you reading from undoStack or a separate log? Show me what happens in your code if I change the speed or hit Clear Board while a replay is running.

**Short answer:** a **separate log**, `state.replayLog`. Undo and Redo are control structures that move full actions between two stacks; the log is the replay script, a list of `{ id, tool, color, steps: [{ index, next }] }` records kept in step with them (`commitAction()` `app.js:300`, `undo()` `app.js:324`, `redo()` `app.js:343`). A speed change mid-replay clears the one pending timeout and queues the next step at the new interval with the same index. Clear Board mid-replay calls `cancelReplay(false)` first — which clears the timeout and leaves replay mode — and only then wipes the canvas, both stacks and the log.

**1. Replay reads `replayLog`, not `undoStack`:**

```js
// buildReplaySteps() — app.js:433
const steps = [];
for (const record of state.replayLog) {
  for (const step of record.steps) steps.push(step);
}
return steps;

// startReplay() — app.js:445
state.replay = { steps, index: 0, timer: null, startedAt: performance.now() };
// clear the DOM view only; state.cells keeps the real artwork untouched

// scheduleReplayStep() / replayStep() — app.js:464, app.js:474
replay.timer = window.setTimeout(replayStep, replayInterval());   // 200 / state.speed
...
const step = replay.steps[replay.index];
replay.index += 1;
setCellDom(step.index, step.next, true);        // DOM only, state.cells is not touched
renderReplayDesk();
scheduleReplayStep();
```

**2. Change the speed while a replay is running** (`setSpeed()` `app.js:527` → `rescheduleReplay()` `app.js:487`):

```js
function rescheduleReplay() {
  const replay = state.replay;
  if (!replay) return;
  if (replay.timer !== null) {
    window.clearTimeout(replay.timer);
    replay.timer = null;
  }
  scheduleReplayStep();     // same index, new interval = 200 / state.speed
}
```

The pending timeout is cancelled and exactly one new timeout is queued with `BASE_STEP_MS / state.speed` (50 ms for 4×). `replay.index` and the progress bar are untouched, so playback does not restart. In the test, the replay was at step 3 of 13 at 2×; after pressing 4× the meta line read `Step 3 of 13 · 4× · 50 ms per cell` and the replay finished at the new pace.

**3. Hit Clear Board while a replay is running** (`clearBoard()` `app.js:641` → `cancelReplay(false)` `app.js:511`):

```js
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
```

`cancelReplay(false)` clears the timeout, sets `state.replay = null`, re-enables the controls and skips the repaint because the board is wiped on the next lines. No further `replayStep()` can run, so no stale cell can appear after the clear.

**4. Summary of the three events during playback:**

| Event | Pending timer | Progress index | `state.cells` | Result |
| --- | --- | --- | --- | --- |
| Speed 1× → 4× | cleared, re-armed at 50 ms | kept | untouched | replay continues faster, no restart |
| Clear Board | cleared, replay cancelled | discarded | all 256 set to `null` | blank board, empty stacks and ledger, speed kept |
| Esc | cleared, replay cancelled | discarded | untouched | grid repainted from `state.cells` |

(For completeness: when the last step is painted, `finishReplay()` (`app.js:497`) sets `state.replay = null`, repaints the grid from `state.cells` and reports the elapsed time.)

---

## User stories checklist

- [x] Render a 16×16 interactive pixel grid using CSS Grid and vanilla JS event delegation (`buildGrid`, one listener set in `bindEvents`).
- [x] Support click and click-and-drag painting, stopping cleanly if the pointer is released outside the grid (pointer capture + window `pointerup` / `pointercancel` fallback; verified).
- [x] Colour palette, custom `<input type="color">` picker and an Eraser tool.
- [x] Working Undo and Redo buttons plus `Ctrl+Z` / `Ctrl+Y` shortcuts (`Ctrl+Shift+Z` and `Cmd` also work).
- [x] Redo stack cleared automatically when a new pixel is painted after undoing.
- [x] Every paint action recorded in order and a Replay button that animates the artwork from a blank grid.
- [x] Three replay speeds (1×, 2×, 4×), changeable mid-replay, with editing locked while replay is active.
- [x] Artwork and history persisted in `localStorage`, plus a Clear Board button.
- [x] Optional extras: Paint Bucket flood fill and Export to PNG.
- [x] Validated with zero console errors in an automated headless Chrome run (43 checks).
- [x] README documents the Undo / Redo and Replay data structures, includes screenshots and answers both questions. (Deploying: the folder is static and ready for GitHub Pages — serve the repository root.)

---

## Verification

The studio was driven end-to-end in headless Chrome at 1280 px with real mouse events (DevTools protocol `Input.dispatchMouseEvent`) and real key events. All 43 checks passed with **zero console errors, warnings or exceptions**:

- fresh load: 256 cells, 12 swatches, 3 web fonts, 5 sections, all anchors resolve, no horizontal overflow; the atelier preview paints its 159-cell monogram and shows `159 / 159 cells`;
- a single click records one action; a drag across row 3 columns 1–5 records **one** action with `cells` `[32, 33, 34, 35, 36]` and the ledger shows `5 cells · r3 c1 → r3 c5`;
- the revisit drag records `[40, 41, 42, 43]` with `prev` of cell 41 still `#1c3a2a`; repainting a cell with its current colour adds nothing;
- Undo button reverts all 4 cells of the stroke at once, Redo re-applies it; `Ctrl+Z`, `Ctrl+Y` and `Ctrl+Shift+Z` work; a new edit after two undos empties `redoStack` and keeps `replayLog` in step with `undoStack`;
- a drag that leaves the grid and comes back records `[60, 61, 62]`; releasing outside the grid commits `[70, 71]` and later hovering paints nothing;
- the Eraser records `{ index: 33, prev: '#c9a24b', next: null }`; Undo restores it, Redo erases it again;
- the Paint Bucket fills the 244-cell empty region as one `bucket` action; a second click on the same colour is a no-op; one Undo lifts the whole fill;
- the custom colour picker sets `#8a5a2b` and the Brush paints with it;
- Replay of 6 actions / 13 cells at 2×: view cleared, all edit controls disabled, Clear Board and speed live, progress climbs (`Step 3 of 13 · 2× · 100 ms per cell`), the stored artwork is untouched; pressing 4× reschedules at 50 ms without restarting; the replay finishes (`13 cells in 1.0 s at 4×`) and the view matches the artwork; Esc stops a replay and restores all cells; Clear Board mid-replay cancels the timer, then empties canvas, stacks and ledger (nothing appears afterwards);
- Export PNG builds a `data:image/png;base64,...` URL and downloads `pixelreplay-16x16.png`;
- artwork, stacks and ledger survive a reload, Undo still works after it, and a corrupt `localStorage` entry falls back to a fresh studio;
- showcase artwork: 11 actions, 256 filled cells, ledger row 11 = `Fill of 150 cells · from r1 c1`; a 256-step replay at 4× was captured mid-flight and stopped with Esc;
- responsive: no horizontal overflow at 390 px (grid 286 px wide), 768 px and 1280 px, with stacked columns on small screens;
- reduced motion: no reveal hiding, hero preview fully lit at once, no animations;
- zero console errors for the whole run.

Two bugs were found by this run and fixed before the push:

1. `state.stroke.lastIndex` was initialised to the first cell, so the `index === stroke.lastIndex` guard rejected the first cell of every stroke. It now starts at `-1`.
2. With pointer capture the browser retargets `pointermove` to the grid container, so `event.target.closest('.px-cell')` returned nothing during a drag. `indexFromEvent()` now falls back to `document.elementFromPoint(event.clientX, event.clientY)` when the target is not a cell.

The screenshots in `docs/` were captured in the same headless Chrome session. A second pass opened every section (including both Q&A answers), the footer and the 390 px layout, and all were inspected visually.

---

## Notes and limitations

- Everything runs in the browser. The studio state lives in this browser's `localStorage` under `pixelreplay.studio.v1`; nothing is uploaded. Clearing site data or pressing **Clear Board** resets it.
- The ledger keeps every committed action. Very long sessions grow the saved JSON, which is still small (a full 256-cell fill is one action with 256 cell records).
- Replay paints one cell per timer tick; a full-board fill is 256 ticks, so at 1× it takes about 51 seconds. Use 2× or 4× for large fills, or Esc to stop early.
- Undo history is stored with the artwork, so undoing after a reload still works. Redo entries are kept too, until a new edit clears them.
- Clear Board is intentionally not undoable: it is the "new document" button and also cancels a running replay.
- The page links three Google Fonts families by URL. Offline, or if the fonts are blocked, it falls back to Georgia, system sans-serif and monospace and keeps working.
