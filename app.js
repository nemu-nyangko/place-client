const CANVAS_SIZE = 512;
const STORAGE_KEY = "noneplace:userId";
const API_BASE_KEY = "noneplace:apiBase";
const DEFAULT_PALETTE = [
  { index: 0, name: "White", hex: "#FFFFFF" },
  { index: 1, name: "Light Gray", hex: "#D4D7D9" },
  { index: 2, name: "Dark Gray", hex: "#898D90" },
  { index: 3, name: "Black", hex: "#000000" },
  { index: 4, name: "Red", hex: "#FF4500" },
  { index: 5, name: "Orange", hex: "#FFA800" },
  { index: 6, name: "Yellow", hex: "#FFD635" },
  { index: 7, name: "Light Green", hex: "#00A368" },
  { index: 8, name: "Green", hex: "#00CC78" },
  { index: 9, name: "Teal", hex: "#009EAA" },
  { index: 10, name: "Light Blue", hex: "#3690EA" },
  { index: 11, name: "Blue", hex: "#0052CC" },
  { index: 12, name: "Indigo", hex: "#493AC1" },
  { index: 13, name: "Purple", hex: "#811E9F" },
  { index: 14, name: "Pink", hex: "#FF99AA" },
  { index: 15, name: "Brown", hex: "#6D482F" },
];

const els = {
  apiBase: document.querySelector("#apiBase"),
  connectButton: document.querySelector("#connectButton"),
  canvas: document.querySelector("#placeCanvas"),
  palette: document.querySelector("#palette"),
  connectionText: document.querySelector("#connectionText"),
  cursorText: document.querySelector("#cursorText"),
  zoomText: document.querySelector("#zoomText"),
  userIdText: document.querySelector("#userIdText"),
  cooldownText: document.querySelector("#cooldownText"),
  socketText: document.querySelector("#socketText"),
  xInput: document.querySelector("#xInput"),
  yInput: document.querySelector("#yInput"),
  widthInput: document.querySelector("#widthInput"),
  heightInput: document.querySelector("#heightInput"),
  promptInput: document.querySelector("#promptInput"),
  paintButton: document.querySelector("#paintButton"),
  retouchButton: document.querySelector("#retouchButton"),
  message: document.querySelector("#message"),
};

const ctx = els.canvas.getContext("2d", { alpha: false });
ctx.imageSmoothingEnabled = false;

let apiBase = localStorage.getItem(API_BASE_KEY) || els.apiBase.value;
let userId = localStorage.getItem(STORAGE_KEY) || "";
let selectedColor = 3;
let palette = DEFAULT_PALETTE;
let pixels = new Uint8Array(CANVAS_SIZE * CANVAS_SIZE);
let imageData = ctx.createImageData(CANVAS_SIZE, CANVAS_SIZE);
let socket = null;
let cooldownUntil = 0;
let cooldownTimer = null;

els.apiBase.value = apiBase;
updateUser();
renderPalette();
renderCanvas();
bindEvents();
connect();

function bindEvents() {
  els.connectButton.addEventListener("click", connect);
  els.paintButton.addEventListener("click", paintSelectedPixel);
  els.retouchButton.addEventListener("click", retouchSelectedRegion);
  els.canvas.addEventListener("mousemove", handleCanvasPointer);
  els.canvas.addEventListener("click", (event) => {
    const point = getCanvasPoint(event);
    setSelectedPoint(point.x, point.y);
    paintSelectedPixel();
  });
}

async function connect() {
  apiBase = stripTrailingSlash(els.apiBase.value || "http://localhost:8080");
  els.apiBase.value = apiBase;
  localStorage.setItem(API_BASE_KEY, apiBase);
  setMessage("캔버스를 불러오는 중입니다.");
  setConnection("연결 중");

  try {
    await loadPalette();
    await loadCanvas();
    await loadCooldown();
    openSocket();
    setConnection("연결됨");
    setMessage("캔버스를 불러왔습니다.");
  } catch (error) {
    setConnection("연결 실패");
    setMessage(error.message || "API 연결에 실패했습니다.", true);
  }
}

async function loadPalette() {
  const response = await apiFetch("/api/canvas/palette");
  palette = await response.json();
  renderPalette();
  renderCanvas();
}

async function loadCanvas() {
  const response = await apiFetch("/api/canvas", { accept: "application/octet-stream" });
  const buffer = await response.arrayBuffer();
  const nextPixels = new Uint8Array(buffer);
  if (nextPixels.length !== pixels.length) {
    throw new Error(`캔버스 크기가 올바르지 않습니다: ${nextPixels.length} bytes`);
  }
  pixels = nextPixels;
  renderCanvas();
}

async function loadCooldown() {
  const response = await apiFetch("/api/canvas/cooldown");
  const data = await response.json();
  updateUser(data.userId);
  setCooldown(data.active ? data.remainingSeconds : 0);
}

async function paintSelectedPixel() {
  const body = {
    x: clampNumber(els.xInput.value, 0, 511),
    y: clampNumber(els.yInput.value, 0, 511),
    color: selectedColor,
  };
  setSelectedPoint(body.x, body.y);
  setMessage("픽셀을 기록하는 중입니다.");

  try {
    const response = await apiFetch("/api/canvas/pixel", {
      method: "POST",
      body: JSON.stringify(body),
    });
    const data = await response.json();
    updateUser(data.userId);
    applyPixel(body.x, body.y, body.color);
    setCooldown(300);
    setMessage(`픽셀을 기록했습니다. offset ${data.offset}`);
  } catch (error) {
    await handleMutationError(error);
  }
}

async function retouchSelectedRegion() {
  const body = {
    x: clampNumber(els.xInput.value, 0, 511),
    y: clampNumber(els.yInput.value, 0, 511),
    width: clampNumber(els.widthInput.value, 8, 16),
    height: clampNumber(els.heightInput.value, 8, 16),
    prompt: els.promptInput.value.trim(),
  };

  if (body.x + body.width > CANVAS_SIZE || body.y + body.height > CANVAS_SIZE) {
    setMessage("선택 영역이 캔버스 경계를 벗어납니다.", true);
    return;
  }

  setMessage("AI 리터치를 요청하는 중입니다.");
  try {
    const response = await apiFetch("/api/canvas/ai-retouch", {
      method: "POST",
      body: JSON.stringify(body),
    });
    const data = await response.json();
    updateUser(data.userId);
    setCooldown(900);
    setMessage("AI 리터치 요청이 완료되었습니다.");
  } catch (error) {
    await handleMutationError(error);
  }
}

async function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set("Accept", options.accept || "application/json");
  if (options.body) headers.set("Content-Type", "application/json");
  if (userId) headers.set("X-User-Id", userId);

  const response = await fetch(`${apiBase}${path}`, { ...options, headers });
  const nextUserId = response.headers.get("X-User-Id");
  if (nextUserId) updateUser(nextUserId);

  if (!response.ok) {
    const error = new Error(`HTTP ${response.status}`);
    error.response = response;
    throw error;
  }
  return response;
}

async function handleMutationError(error) {
  const response = error.response;
  if (!response) {
    setMessage(error.message || "요청에 실패했습니다.", true);
    return;
  }

  let body = {};
  try {
    body = await response.json();
  } catch {
    body = {};
  }

  if (response.status === 429 && typeof body.remainingSeconds === "number") {
    updateUser(body.userId);
    setCooldown(body.remainingSeconds);
  }

  setMessage(body.error || `요청에 실패했습니다. HTTP ${response.status}`, true);
}

function openSocket() {
  if (socket) socket.close();

  const socketUrl = `${apiBase.replace(/^http/, "ws")}/ws-canvas`;
  socket = new WebSocket(socketUrl);
  setSocket("연결 중");

  socket.addEventListener("open", () => setSocket("연결됨"));
  socket.addEventListener("close", () => setSocket("닫힘"));
  socket.addEventListener("error", () => setSocket("오류"));
  socket.addEventListener("message", (event) => {
    try {
      const payload = JSON.parse(event.data);
      if (payload.type === "REGION_UPDATE") {
        applyRegion(payload);
      } else {
        applyPixel(payload.x, payload.y, payload.color);
      }
    } catch {
      setMessage("알 수 없는 WebSocket 메시지를 받았습니다.", true);
    }
  });
}

function renderPalette() {
  els.palette.innerHTML = "";
  for (const color of palette) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "swatch";
    button.style.setProperty("--swatch", color.hex);
    button.title = `${color.index}. ${color.name} ${color.hex}`;
    button.setAttribute("role", "radio");
    button.setAttribute("aria-label", `${color.name} ${color.hex}`);
    button.setAttribute("aria-checked", String(color.index === selectedColor));
    button.addEventListener("click", () => {
      selectedColor = color.index;
      renderPalette();
    });
    els.palette.append(button);
  }
}

function renderCanvas() {
  const data = imageData.data;
  for (let i = 0; i < pixels.length; i += 1) {
    const color = palette[pixels[i]] || palette[0];
    const offset = i * 4;
    data[offset] = parseInt(color.hex.slice(1, 3), 16);
    data[offset + 1] = parseInt(color.hex.slice(3, 5), 16);
    data[offset + 2] = parseInt(color.hex.slice(5, 7), 16);
    data[offset + 3] = 255;
  }
  ctx.putImageData(imageData, 0, 0);
}

function applyPixel(x, y, color) {
  if (!isInCanvas(x, y)) return;
  pixels[y * CANVAS_SIZE + x] = color;
  renderCanvas();
}

function applyRegion(payload) {
  const { x, y, width, height, pixels: regionPixels } = payload;
  if (!isInCanvas(x, y) || !Array.isArray(regionPixels)) return;

  for (let row = 0; row < height; row += 1) {
    for (let col = 0; col < width; col += 1) {
      const sourceIndex = row * width + col;
      const targetX = x + col;
      const targetY = y + row;
      if (isInCanvas(targetX, targetY)) {
        pixels[targetY * CANVAS_SIZE + targetX] = regionPixels[sourceIndex] || 0;
      }
    }
  }
  renderCanvas();
}

function handleCanvasPointer(event) {
  const point = getCanvasPoint(event);
  els.cursorText.textContent = `x: ${point.x}, y: ${point.y}`;
  const rect = els.canvas.getBoundingClientRect();
  els.zoomText.textContent = `확대 ${(rect.width / CANVAS_SIZE).toFixed(2)}x`;
}

function getCanvasPoint(event) {
  const rect = els.canvas.getBoundingClientRect();
  return {
    x: clampNumber(((event.clientX - rect.left) / rect.width) * CANVAS_SIZE, 0, 511),
    y: clampNumber(((event.clientY - rect.top) / rect.height) * CANVAS_SIZE, 0, 511),
  };
}

function setSelectedPoint(x, y) {
  els.xInput.value = x;
  els.yInput.value = y;
  els.cursorText.textContent = `x: ${x}, y: ${y}`;
}

function setCooldown(seconds) {
  cooldownUntil = Date.now() + seconds * 1000;
  tickCooldown();
  clearInterval(cooldownTimer);
  cooldownTimer = setInterval(tickCooldown, 1000);
}

function tickCooldown() {
  const remaining = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
  els.cooldownText.textContent = remaining > 0 ? `${remaining}초` : "없음";
  els.paintButton.disabled = remaining > 0;
  els.retouchButton.disabled = remaining > 0;
  if (remaining === 0 && cooldownTimer) {
    clearInterval(cooldownTimer);
    cooldownTimer = null;
  }
}

function updateUser(nextUserId) {
  if (nextUserId) {
    userId = nextUserId;
    localStorage.setItem(STORAGE_KEY, userId);
  }
  els.userIdText.textContent = userId || "자동 발급";
}

function setConnection(text) {
  els.connectionText.textContent = `API ${text}`;
}

function setSocket(text) {
  els.socketText.textContent = text;
}

function setMessage(text, isError = false) {
  els.message.textContent = text;
  els.message.classList.toggle("error", isError);
}

function stripTrailingSlash(value) {
  return value.trim().replace(/\/+$/, "");
}

function clampNumber(value, min, max) {
  const next = Math.floor(Number(value));
  if (Number.isNaN(next)) return min;
  return Math.min(max, Math.max(min, next));
}

function isInCanvas(x, y) {
  return x >= 0 && y >= 0 && x < CANVAS_SIZE && y < CANVAS_SIZE;
}
