const WORLD_SIZE = 4096;
const GRID_SIZE = 8;
const MIN_ZOOM = 0.45;
const MAX_ZOOM = 8;
const MAX_PIXELS = 20;
const PIXEL_REFILL_MS = 30_000;
const MIN_RETOUCH_CELLS = 8;
const MAX_RETOUCH_CELLS = 16;
const API_BASE = "/api/canvas";

const COLORS = [
  "#FFFFFF", "#D4D7D9", "#898D90", "#000000",
  "#FF4500", "#FFA800", "#FFD635", "#00A368",
  "#00CC78", "#009EAA", "#3690EA", "#0052CC",
  "#493AC1", "#811E9F", "#FF99AA", "#6D482F",
];

const COLOR_NAMES = [
  "White", "Light Gray", "Dark Gray", "Black",
  "Red", "Orange", "Yellow", "Light Green",
  "Green", "Teal", "Light Blue", "Blue",
  "Indigo", "Purple", "Pink", "Brown",
];

const PIXEL_ART = [
  { x: 176, y: 144, pattern: ["001111100", "011222110", "112222211", "122323221", "122222221", "011222110", "001111100"], colors: ["transparent", "#0f172a", "#ffd600", "#ffffff"] },
  { x: 528, y: 352, pattern: ["00111100", "01122110", "11222211", "12233221", "12222221", "11222211", "01111110", "00100100"], colors: ["transparent", "#111827", "#10b981", "#ffffff"] },
  { x: 928, y: 224, pattern: ["00011000", "00122100", "01222210", "12233221", "12222221", "01222210", "00111100"], colors: ["transparent", "#0f172a", "#ff4fb8", "#ffffff"] },
  { x: 1248, y: 784, pattern: ["00111100", "01222210", "12222221", "12322321", "12222221", "01222210", "00111100"], colors: ["transparent", "#101827", "#2bb9ff", "#ffffff"] },
];

const state = {
  view: { x: 0, y: 0, zoom: 1 },
  mode: "pan",
  showGrid: true,
  selectedColor: COLORS[10],
  selection: null,
  draftSelection: null,
  drag: null,
  retouchPrompt: "",
  retouchWidth: MIN_RETOUCH_CELLS,
  retouchHeight: MIN_RETOUCH_CELLS,
  availablePixels: MAX_PIXELS,
  nextRefillAt: null,
  status: `픽셀 ${MAX_PIXELS}/${MAX_PIXELS}`,
  paintedCells: new Map(),
  toastTimer: null,
  lastCooldownToastAt: 0,
  retouchLimitToastShown: false,
};

const root = document.querySelector("#root");
root.innerHTML = `
  <main class="pixel-stage" data-mode="pan" data-dragging="false">
    <canvas class="world-canvas" width="${WORLD_SIZE}" height="${WORLD_SIZE}" aria-label="거대한 픽셀 캔버스"></canvas>
    <div class="selection-box" hidden></div>

    <div class="toolbar toolbar-left" data-stop-canvas>
      <button type="button" class="float-button" data-action="zoom-in" aria-label="확대"><span>+</span></button>
      <button type="button" class="float-button" data-action="zoom-out" aria-label="축소"><span>-</span></button>
    </div>

    <div class="toolbar toolbar-right" data-stop-canvas>
      <button type="button" class="float-button" data-action="retouch" aria-label="AI 리터치" aria-pressed="false"><span>AI</span></button>
      <button type="button" class="float-button" data-action="grid" aria-label="격자" aria-pressed="true"><span>#</span></button>
    </div>

    <section class="retouch-panel" data-stop-canvas hidden>
      <div class="panel-head">
        <h2>AI 리터치</h2>
        <span class="selection-size">영역 선택</span>
      </div>
      <div class="input-grid">
        <label>
          너비
          <input class="retouch-width" type="number" min="${MIN_RETOUCH_CELLS}" max="${MAX_RETOUCH_CELLS}" value="${MIN_RETOUCH_CELLS}" />
        </label>
        <label>
          높이
          <input class="retouch-height" type="number" min="${MIN_RETOUCH_CELLS}" max="${MAX_RETOUCH_CELLS}" value="${MIN_RETOUCH_CELLS}" />
        </label>
      </div>
      <label class="prompt-field">
        프롬프트
        <textarea class="retouch-prompt" placeholder="예: 작은 네온 간판과 초록 픽셀 식물"></textarea>
      </label>
      <button type="button" class="run-retouch">리터치 실행</button>
    </section>

    <div class="paint-dock" data-stop-canvas>
      <button type="button" class="paint-button" data-action="paint" aria-pressed="false">
        <span class="selected-swatch"></span>
        <span class="paint-copy">
          <strong>Paint</strong>
          <small class="status-text">픽셀 ${MAX_PIXELS}/${MAX_PIXELS}</small>
        </span>
      </button>
    </div>

    <section class="palette-panel" data-stop-canvas hidden aria-label="Paint color palette">
      <div class="swatch-grid" role="radiogroup" aria-label="Paint colors">
        ${COLORS.map((color, index) => `
          <button
            type="button"
            class="swatch-button"
            data-action="select-color"
            data-color="${color}"
            aria-label="${index}. ${COLOR_NAMES[index]}"
            aria-checked="false"
            role="radio"
            style="background-color: ${color}"
          ></button>
        `).join("")}
      </div>
    </section>

    <div class="toast-layer" aria-live="polite" aria-atomic="true"></div>
  </main>
`;

const els = {
  stage: root.querySelector(".pixel-stage"),
  canvas: root.querySelector(".world-canvas"),
  selectionBox: root.querySelector(".selection-box"),
  retouchPanel: root.querySelector(".retouch-panel"),
  selectionSize: root.querySelector(".selection-size"),
  retouchWidth: root.querySelector(".retouch-width"),
  retouchHeight: root.querySelector(".retouch-height"),
  retouchPrompt: root.querySelector(".retouch-prompt"),
  palettePanel: root.querySelector(".palette-panel"),
  selectedSwatch: root.querySelector(".selected-swatch"),
  statusText: root.querySelector(".status-text"),
  toastLayer: root.querySelector(".toast-layer"),
};

const ctx = els.canvas.getContext("2d", { alpha: false });
drawWorld();
render();
bindEvents();
window.setInterval(refillPixels, 1000);

function bindEvents() {
  els.stage.addEventListener("pointerdown", handlePointerDown);
  els.stage.addEventListener("pointermove", handlePointerMove);
  els.stage.addEventListener("pointerup", finishPointer);
  els.stage.addEventListener("pointercancel", finishPointer);
  els.stage.addEventListener("wheel", handleWheel, { passive: false });

  root.querySelectorAll("[data-stop-canvas]").forEach((element) => {
    element.addEventListener("pointerdown", (event) => event.stopPropagation());
  });

  root.addEventListener("click", (event) => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (!action) return;

    if (action === "zoom-in") zoomBy(1.22);
    if (action === "zoom-out") zoomBy(1 / 1.22);
    if (action === "paint") {
      state.mode = state.mode === "paint" ? "pan" : "paint";
      updateStatus();
      render();
    }
    if (action === "select-color") {
      const color = event.target.closest("[data-color]")?.dataset.color;
      if (!color) return;
      state.selectedColor = color;
      state.mode = "paint";
      updateStatus();
      render();
    }
    if (action === "retouch") {
      state.mode = state.mode === "retouch" ? "pan" : "retouch";
      state.status = state.mode === "retouch" ? "AI 영역 선택" : pixelStatusText();
      state.retouchLimitToastShown = false;
      render();
    }
    if (action === "grid") {
      state.showGrid = !state.showGrid;
      drawWorld();
      render();
    }
  });

  els.retouchWidth.addEventListener("input", () => {
    state.retouchWidth = clampRetouchCellInput(els.retouchWidth.value);
    render();
  });
  els.retouchHeight.addEventListener("input", () => {
    state.retouchHeight = clampRetouchCellInput(els.retouchHeight.value);
    render();
  });
  els.retouchPrompt.addEventListener("input", () => {
    state.retouchPrompt = els.retouchPrompt.value;
  });
  root.querySelector(".run-retouch").addEventListener("click", runRetouch);
}

function render() {
  els.stage.dataset.mode = state.mode;
  els.stage.dataset.dragging = String(Boolean(state.drag));
  els.canvas.style.width = `${WORLD_SIZE}px`;
  els.canvas.style.height = `${WORLD_SIZE}px`;
  els.canvas.style.transform = `translate(${state.view.x}px, ${state.view.y}px) scale(${state.view.zoom})`;

  const visibleSelection = state.draftSelection || (state.mode === "retouch" ? state.selection : null);
  if (visibleSelection) {
    els.selectionBox.hidden = false;
    els.selectionBox.style.left = `${state.view.x + visibleSelection.x * state.view.zoom}px`;
    els.selectionBox.style.top = `${state.view.y + visibleSelection.y * state.view.zoom}px`;
    els.selectionBox.style.width = `${visibleSelection.width * state.view.zoom}px`;
    els.selectionBox.style.height = `${visibleSelection.height * state.view.zoom}px`;
  } else {
    els.selectionBox.hidden = true;
  }

  els.retouchPanel.hidden = state.mode !== "retouch";
  els.palettePanel.hidden = state.mode !== "paint";
  els.selectedSwatch.style.backgroundColor = state.selectedColor;
  els.statusText.textContent = state.status;
  els.selectionSize.textContent = state.selection ? `${toCells(state.selection.width)}x${toCells(state.selection.height)}칸` : "영역 선택";
  els.retouchWidth.value = state.retouchWidth;
  els.retouchHeight.value = state.retouchHeight;
  els.retouchPrompt.value = state.retouchPrompt;

  root.querySelector('[data-action="paint"]').setAttribute("aria-pressed", String(state.mode === "paint"));
  root.querySelector('[data-action="retouch"]').setAttribute("aria-pressed", String(state.mode === "retouch"));
  root.querySelector('[data-action="grid"]').setAttribute("aria-pressed", String(state.showGrid));
  root.querySelectorAll(".swatch-button").forEach((button) => {
    button.setAttribute("aria-checked", String(button.dataset.color === state.selectedColor));
  });
}

function handlePointerDown(event) {
  if (event.target.closest("[data-stop-canvas]")) return;

  els.stage.setPointerCapture(event.pointerId);
  const point = screenToWorld(event);
  state.drag = {
    id: event.pointerId,
    mode: state.mode,
    startPoint: point,
    lastClient: { x: event.clientX, y: event.clientY },
    startView: { ...state.view },
    moved: false,
  };

  if (state.mode === "paint") {
    paintAtPoint(point);
  }

  render();
}

function handlePointerMove(event) {
  const drag = state.drag;
  if (!drag || drag.id !== event.pointerId) return;

  const movedEnough = Math.abs(event.clientX - drag.lastClient.x) > 3 || Math.abs(event.clientY - drag.lastClient.y) > 3;
  drag.moved = drag.moved || movedEnough;

  if (drag.mode === "retouch") {
    const next = selectionFromPoints(drag.startPoint, screenToWorld(event));
    state.draftSelection = next.selection;
    state.retouchWidth = toCells(next.selection.width);
    state.retouchHeight = toCells(next.selection.height);
    if (next.wasLimited && !state.retouchLimitToastShown) {
      state.retouchLimitToastShown = true;
      showToast("AI 리터치 범위는 8x8~16x16칸입니다.");
    }
    render();
    return;
  }

  if (drag.mode === "paint") {
    paintAtPoint(screenToWorld(event));
    return;
  }

  state.view = {
    ...drag.startView,
    x: drag.startView.x + event.clientX - drag.lastClient.x,
    y: drag.startView.y + event.clientY - drag.lastClient.y,
  };
  render();
}

function finishPointer(event) {
  const drag = state.drag;
  if (!drag || drag.id !== event.pointerId) return;

  if (drag.mode === "retouch") {
    if (drag.moved && state.draftSelection) {
      state.selection = state.draftSelection;
      state.retouchWidth = toCells(state.selection.width);
      state.retouchHeight = toCells(state.selection.height);
      state.status = `AI 영역 ${state.retouchWidth}x${state.retouchHeight}칸`;
    } else {
      closeRetouch();
    }
  }

  state.draftSelection = null;
  state.drag = null;
  render();
}

function handleWheel(event) {
  event.preventDefault();
  zoomBy(event.deltaY < 0 ? 1.16 : 1 / 1.16, { x: event.clientX, y: event.clientY });
}

function zoomBy(factor, anchor = { x: window.innerWidth / 2, y: window.innerHeight / 2 }) {
  const nextZoom = clamp(state.view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
  const worldX = (anchor.x - state.view.x) / state.view.zoom;
  const worldY = (anchor.y - state.view.y) / state.view.zoom;
  state.view = {
    zoom: nextZoom,
    x: anchor.x - worldX * nextZoom,
    y: anchor.y - worldY * nextZoom,
  };
  render();
}

async function runRetouch() {
  if (!state.selection) {
    showToast("먼저 리터치할 영역을 선택해 주세요.");
    return;
  }

  if (!isRetouchSizeValid(state.retouchWidth, state.retouchHeight)) {
    showToast("AI 리터치 범위는 8x8~16x16칸입니다.");
    return;
  }

  const payload = {
    x: state.selection.x,
    y: state.selection.y,
    width: Number(state.retouchWidth) * GRID_SIZE,
    height: Number(state.retouchHeight) * GRID_SIZE,
    prompt: state.retouchPrompt.trim(),
  };

  state.status = "AI 리터치 요청 중";
  render();

  try {
    const response = await fetch(`${API_BASE}/ai-retouch`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      throw new Error(await getResponseError(response));
    }

    state.status = "AI 리터치 완료";
    showToast("AI 리터치 요청이 완료됐습니다.", "success");
  } catch (error) {
    state.status = "AI 리터치 실패";
    showToast(`API 오류: ${error.message || "연결에 실패했습니다."}`);
  } finally {
    render();
  }
}

function closeRetouch() {
  state.mode = "pan";
  state.draftSelection = null;
  updateStatus();
}

function screenToWorld(event) {
  return {
    x: snapToGrid(Math.floor((event.clientX - state.view.x) / state.view.zoom)),
    y: snapToGrid(Math.floor((event.clientY - state.view.y) / state.view.zoom)),
  };
}

function selectionFromPoints(start, end) {
  const x = clamp(snapToGrid(Math.min(start.x, end.x)), 0, WORLD_SIZE - GRID_SIZE);
  const y = clamp(snapToGrid(Math.min(start.y, end.y)), 0, WORLD_SIZE - GRID_SIZE);
  const requestedWidth = snapToGrid(Math.abs(end.x - start.x)) + GRID_SIZE;
  const requestedHeight = snapToGrid(Math.abs(end.y - start.y)) + GRID_SIZE;
  const minSize = MIN_RETOUCH_CELLS * GRID_SIZE;
  const maxSize = MAX_RETOUCH_CELLS * GRID_SIZE;
  const width = clamp(requestedWidth, minSize, Math.min(maxSize, WORLD_SIZE - x));
  const height = clamp(requestedHeight, minSize, Math.min(maxSize, WORLD_SIZE - y));
  return {
    selection: { x, y, width, height },
    wasLimited: requestedWidth > maxSize || requestedHeight > maxSize,
  };
}

function paintAtPoint(point) {
  const x = clamp(snapToGrid(point.x), 0, WORLD_SIZE - GRID_SIZE);
  const y = clamp(snapToGrid(point.y), 0, WORLD_SIZE - GRID_SIZE);
  const key = `${x}:${y}`;
  if (state.paintedCells.get(key) === state.selectedColor) return;

  if (state.availablePixels <= 0) {
    showCooldownToast();
    updateStatus();
    render();
    return;
  }

  state.paintedCells.set(key, state.selectedColor);
  state.availablePixels -= 1;
  if (state.availablePixels < MAX_PIXELS && state.nextRefillAt === null) {
    state.nextRefillAt = Date.now() + PIXEL_REFILL_MS;
  }
  updateStatus();
  drawWorld();
  render();
}

function refillPixels() {
  if (state.availablePixels >= MAX_PIXELS || state.nextRefillAt === null) return;
  if (Date.now() < state.nextRefillAt) {
    updateStatus();
    render();
    return;
  }

  state.availablePixels = Math.min(MAX_PIXELS, state.availablePixels + 1);
  state.nextRefillAt = state.availablePixels < MAX_PIXELS ? Date.now() + PIXEL_REFILL_MS : null;
  updateStatus();
  render();
}

function updateStatus() {
  state.status = pixelStatusText();
}

function pixelStatusText() {
  if (state.availablePixels >= MAX_PIXELS || state.nextRefillAt === null) {
    return `픽셀 ${state.availablePixels}/${MAX_PIXELS}`;
  }

  const seconds = Math.max(0, Math.ceil((state.nextRefillAt - Date.now()) / 1000));
  return `픽셀 ${state.availablePixels}/${MAX_PIXELS} · ${seconds}초`;
}

function drawWorld() {
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, WORLD_SIZE, WORLD_SIZE);
  ctx.fillStyle = "#fdfefe";
  ctx.fillRect(0, 0, WORLD_SIZE, WORLD_SIZE);

  ctx.fillStyle = "#eefbff";
  for (let y = 0; y < WORLD_SIZE; y += GRID_SIZE) {
    for (let x = 0; x < WORLD_SIZE; x += GRID_SIZE) {
      if ((x / GRID_SIZE + y / GRID_SIZE) % 2 === 0) {
        ctx.fillRect(x, y, GRID_SIZE, GRID_SIZE);
      }
    }
  }

  for (let i = 0; i < 2400; i += 1) {
    const x = snapToGrid((i * 73 + 41) % WORLD_SIZE);
    const y = snapToGrid((i * 137 + 19) % WORLD_SIZE);
    ctx.fillStyle = COLORS[(i * 7 + y) % COLORS.length];
    ctx.fillRect(x, y, GRID_SIZE, GRID_SIZE);
  }

  ctx.fillStyle = "#111827";
  ctx.fillRect(304, 624, 256, 32);
  ctx.fillRect(304, 656, 32, 128);
  ctx.fillRect(528, 656, 32, 128);
  ctx.fillStyle = "#29cc7a";
  ctx.fillRect(320, 640, 224, 128);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(352, 672, 48, 48);
  ctx.fillRect(464, 672, 48, 48);
  ctx.fillStyle = "#111827";
  ctx.fillRect(368, 688, 16, 16);
  ctx.fillRect(480, 688, 16, 16);

  PIXEL_ART.forEach((art) => drawPixelArt(art));
  drawPixelArt({
    x: 624,
    y: 528,
    pattern: [
      "10101110111011101110",
      "11101010101010101010",
      "10101110111011101110",
      "10101000100010001000",
      "10101110111011101110",
    ],
    colors: ["transparent", "#0f172a"],
  });

  ctx.fillStyle = "#1e88ff";
  ctx.fillRect(624, 624, 512, 16);
  ctx.fillStyle = "#10b981";
  ctx.fillRect(624, 656, 384, 16);

  state.paintedCells.forEach((color, key) => {
    const [x, y] = key.split(":").map(Number);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, GRID_SIZE, GRID_SIZE);
  });

  if (state.showGrid) {
    ctx.strokeStyle = "rgba(15, 23, 42, 0.13)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= WORLD_SIZE; x += GRID_SIZE) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, WORLD_SIZE);
      ctx.stroke();
    }
    for (let y = 0; y <= WORLD_SIZE; y += GRID_SIZE) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(WORLD_SIZE, y + 0.5);
      ctx.stroke();
    }
  }
}

function drawPixelArt(art) {
  art.pattern.forEach((row, rowIndex) => {
    [...row].forEach((token, colIndex) => {
      const color = art.colors[Number(token)];
      if (!color || color === "transparent") return;
      ctx.fillStyle = color;
      ctx.fillRect(art.x + colIndex * GRID_SIZE, art.y + rowIndex * GRID_SIZE, GRID_SIZE, GRID_SIZE);
    });
  });
}

async function getResponseError(response) {
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const body = await response.json().catch(() => ({}));
    return body.error || body.message || `HTTP ${response.status}`;
  }

  const text = await response.text().catch(() => "");
  return text.trim() || `HTTP ${response.status}`;
}

function showToast(message, variant = "error") {
  window.clearTimeout(state.toastTimer);
  els.toastLayer.innerHTML = "";

  const toast = document.createElement("div");
  toast.className = `toast toast-${variant}`;
  toast.textContent = message;
  els.toastLayer.append(toast);

  state.toastTimer = window.setTimeout(() => {
    toast.classList.add("toast-exit");
    window.setTimeout(() => toast.remove(), 180);
  }, 3600);
}

function showCooldownToast() {
  const now = Date.now();
  if (now - state.lastCooldownToastAt < 1200) return;
  state.lastCooldownToastAt = now;
  showToast("픽셀 쿨타임 중입니다. 30초마다 1개씩 충전됩니다.");
}

function clampRetouchCellInput(value) {
  const next = Math.floor(Number(value));
  if (Number.isNaN(next)) return MIN_RETOUCH_CELLS;
  if (next < MIN_RETOUCH_CELLS || next > MAX_RETOUCH_CELLS) {
    showToast("AI 리터치 범위는 8x8~16x16칸입니다.");
  }
  return clamp(next, MIN_RETOUCH_CELLS, MAX_RETOUCH_CELLS);
}

function toCells(value) {
  return Math.max(MIN_RETOUCH_CELLS, Math.ceil(value / GRID_SIZE));
}

function isRetouchSizeValid(width, height) {
  return width >= MIN_RETOUCH_CELLS
    && height >= MIN_RETOUCH_CELLS
    && width <= MAX_RETOUCH_CELLS
    && height <= MAX_RETOUCH_CELLS;
}

function snapToGrid(value) {
  return Math.floor(value / GRID_SIZE) * GRID_SIZE;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
