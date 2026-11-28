// 웹캠 손 인식 → 검지로 동그라미를 한 바퀴 그리면 다음 장면(window.__rink.next)
// 위쪽 #cam 칸에 거울 영상 + 손 뼈대 + 검지 궤적. 영상은 브라우저 밖으로 나가지 않음.
const VISION = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.0";
const MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

// ── 조절값 ───────────────────────────────────────────────
const CIRCLE_MS = 2000;   // 검지 끝 궤적을 이 시간만큼 보고 원인지 판단
const CIRCLE_TURN = 0.75; // 한 바퀴(360°)의 이 비율 이상 돌면 원
const CIRCLE_COOL = 1200; // 원 인식 후 다음 원까지 최소 간격
const LOST_MS = 400;      // 손이 이 시간 넘게 안 보이면 궤적 초기화
// ────────────────────────────────────────────────────────

const ASPECT = 4 / 3;     // 정규화 좌표 x 를 실제 비율로(카메라 4:3)
const hands = new Map();
let nextId = 1, lastIds = [];
const ringV = document.getElementById("ringv");

// 궤적이 얼마나 돌았나(0~1 = 원 인식까지 진행도). 왕복선·작은 떨림은 0.
function turnProgress(trail, palm) {
  if (trail.length < 8) return 0;
  let cx = 0, cy = 0;
  for (const p of trail) { cx += p.x; cy += p.y; }
  cx /= trail.length; cy /= trail.length;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of trail) { const dx = p.x - cx, dy = p.y - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  const tr = sxx + syy, det = sxx * syy - sxy * sxy;
  const disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
  const l1 = tr / 2 + disc, l2 = tr / 2 - disc;
  if (l1 <= 0 || Math.sqrt(Math.max(0, l2) / l1) < 0.25) return 0;      // 선 모양은 원 아님
  const rs = trail.map((p) => Math.hypot(p.x - cx, p.y - cy));
  const mr = rs.reduce((a, b) => a + b, 0) / rs.length;
  if (mr < 0.18 * palm) return 0;                                       // 너무 작은 원
  const sd = Math.sqrt(rs.reduce((a, r) => a + (r - mr) ** 2, 0) / rs.length);
  if (sd / mr > 0.8) return 0;
  let sum = 0, prev = null;
  for (let i = 0; i < trail.length; i++) {
    if (rs[i] < 0.35 * mr) continue;
    const a = Math.atan2(trail[i].y - cy, trail[i].x - cx);
    if (prev != null) { let d = a - prev; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; if (Math.abs(d) < 2.2) sum += d; }
    prev = a;
  }
  return Math.min(1, Math.abs(sum) / (CIRCLE_TURN * 2 * Math.PI));
}

function process(list, now) {
  const seen = new Set(), ids = [];
  let best = 0;
  for (const { lm } of list) {
    const tip = { x: (1 - lm[8].x) * ASPECT, y: lm[8].y, t: now, raw: lm[8] };
    let h = null, bd = 0.25;
    for (const [id, c] of hands) {
      if (seen.has(id) || !c.trail.length) continue;
      const q = c.trail[c.trail.length - 1];
      const d = Math.hypot(q.x - tip.x, q.y - tip.y);
      if (d < bd) { bd = d; h = c; }
    }
    if (!h) { h = { id: nextId++, trail: [], last: 0 }; hands.set(h.id, h); }
    seen.add(h.id); ids.push(h.id); h.seen = now;
    h.trail.push(tip);
    while (h.trail.length && now - h.trail[0].t > CIRCLE_MS) h.trail.shift();
    const palm = Math.hypot((lm[0].x - lm[9].x) * ASPECT, lm[0].y - lm[9].y);
    const prog = now - h.last > CIRCLE_COOL ? turnProgress(h.trail, palm) : 0;
    best = Math.max(best, prog);
    if (prog >= 1) {
      const rk = window.__rink;
      if (rk && !rk.playing) { rk.next(); h.done = now; }
      h.last = now; h.trail = [];
    }
  }
  for (const [k, h] of hands) if (!seen.has(k) && now - h.seen > LOST_MS) hands.delete(k);
  lastIds = ids;
  if (ringV) ringV.setAttribute("stroke-dasharray", `${(best * 100.5).toFixed(1)} 101`);
}
window.__hand = { process, turnProgress, hands };

// ── 위쪽 카메라 칸: 거울 영상 + 손 뼈대 + 검지 궤적 ──────────────
const camCanvas = document.getElementById("camc");
const cc = camCanvas.getContext("2d");
let hintEl = document.querySelector("#cam .hint");
function drawCam(video, res, connections, now) {
  if (hintEl) { hintEl.remove(); hintEl = null; }
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(camCanvas.clientWidth * dpr), h = Math.round(camCanvas.clientHeight * dpr);
  if (camCanvas.width !== w || camCanvas.height !== h) { camCanvas.width = w; camCanvas.height = h; }
  const vw = video.videoWidth, vh = video.videoHeight;
  const s = Math.max(w / vw, h / vh);
  const dw = vw * s, dh = vh * s, ox = (w - dw) / 2, oy = (h - dh) / 2;
  cc.save(); cc.translate(w, 0); cc.scale(-1, 1); cc.drawImage(video, ox, oy, dw, dh); cc.restore();

  const P = (p) => [w - (ox + p.x * dw), oy + p.y * dh];
  const u = w / 400;
  (res.landmarks || []).forEach((lm, i) => {
    const hs = hands.get(lastIds[i]) || {};
    const flash = now - (hs.done || -1e9) < 500;
    const tr = hs.trail || [];
    tr.forEach((p, k) => {
      const [x, y] = P(p.raw);
      cc.globalAlpha = 0.15 + 0.85 * (k + 1) / tr.length;
      cc.fillStyle = "#ffd660";
      cc.beginPath(); cc.arc(x, y, 2.4 * u, 0, Math.PI * 2); cc.fill();
    });
    cc.globalAlpha = 1;
    cc.lineCap = "round";
    cc.strokeStyle = flash ? "#ffd660" : "rgba(255,255,255,.9)"; cc.lineWidth = (flash ? 3 : 1.5) * u;
    for (const { start, end } of connections) {
      const [x0, y0] = P(lm[start]), [x1, y1] = P(lm[end]);
      cc.beginPath(); cc.moveTo(x0, y0); cc.lineTo(x1, y1); cc.stroke();
    }
    for (const p of lm) {
      const [x, y] = P(p);
      cc.beginPath(); cc.arc(x, y, 2.6 * u, 0, Math.PI * 2);
      cc.fillStyle = "#ffb3c1"; cc.fill();
    }
    const [tx, ty] = P(lm[8]);                         // 검지 끝 강조
    cc.beginPath(); cc.arc(tx, ty, 5 * u, 0, Math.PI * 2); cc.fillStyle = "#ffd660"; cc.fill();
  });
}

async function start() {
  if (!navigator.mediaDevices?.getUserMedia) return;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" }, audio: false,
    });
  } catch (e) {
    if (hintEl) hintEl.textContent = "카메라를 쓸 수 없어요 — 그림을 클릭하거나 스페이스바로 넘길 수 있어요";
    return;
  }
  const video = document.createElement("video");
  video.muted = true; video.playsInline = true; video.srcObject = stream;
  await video.play();
  if (hintEl) hintEl.textContent = "손 인식 준비 중…";

  const { FilesetResolver, HandLandmarker } = await import(`${VISION}/vision_bundle.mjs`);
  const fileset = await FilesetResolver.forVisionTasks(`${VISION}/wasm`);
  const make = (delegate) => HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode: "VIDEO", numHands: 2,
    minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  });
  let lm;
  try { lm = await make("GPU"); } catch { lm = await make("CPU"); }
  window.__hand.ready = true;

  let lastT = -1;
  const loop = () => {
    if (video.readyState >= 2 && video.currentTime !== lastT) {
      lastT = video.currentTime;
      const now = performance.now();
      const res = lm.detectForVideo(video, now);
      process((res.landmarks || []).map((l) => ({ lm: l })), now);
      drawCam(video, res, HandLandmarker.HAND_CONNECTIONS, now);
    }
    requestAnimationFrame(loop);
  };
  loop();
}
start();
