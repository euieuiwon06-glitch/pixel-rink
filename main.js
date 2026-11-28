// 픽셀 아이스링크 — 손으로 원을 그릴 때마다 한 장면씩 진행
// 장면 프레임은 assets/stageN.png(8열 묶음), 눈·전구 반짝임은 여기서 계속 그림.
(() => {
  const cv = document.getElementById("c");
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  const W = 256, H = 320;

  // ── 조절값 ───────────────────────────────────────────────
  const CFG = {
    snow: [ // 개수, 낙하속도(칸/초), 크기, 색, 불투명도
      { n: 260, spd: 7, size: 1, col: [170, 186, 220], a: 0.6 },
      { n: 150, spd: 13, size: 1, col: [240, 244, 255], a: 0.95 },
      { n: 40, spd: 24, size: 2, col: [240, 244, 255], a: 1.0 },
    ],
    wind: 2.5,          // 눈이 왼쪽으로 흐르는 속도
    bulbPeak: 0.82,     // 전구가 이 값 위면 밝게
    bulbDim: 0.3,       // 이 값 아래면 어둡게
  };
  // ────────────────────────────────────────────────────────

  let meta = null, tw = null;
  const atlases = [];
  let stage = 0, frame = 0, playing = false, playStart = 0;
  const stepsEl = document.getElementById("steps");

  // 눈송이(결정적 난수)
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const flakes = CFG.snow.map((L) => Array.from({ length: L.n }, () => ({
    x: rnd() * W, y: rnd() * H, spd: L.spd * (0.8 + rnd() * 0.4), amp: 1 + rnd() * 3, ph: rnd() * 6.283,
  })));

  function drawFrame() {
    const st = meta.stages[stage];
    const k = Math.min(frame, st.frames - 1);
    ctx.drawImage(atlases[stage], (k % meta.cols) * W, Math.floor(k / meta.cols) * H, W, H, 0, 0, W, H);
  }

  // 전구: 가려지지 않은(배경색 그대로인) 칸만 반짝
  function twinkle(t) {
    const img = ctx.getImageData(0, 0, W, H), d = img.data;
    const treeOn = stage > 2 || (stage === 2 && !playing);
    const list = treeOn ? tw.bulbs.concat(tw.tree) : tw.bulbs;
    const put = (x, y, r, g, b, a) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const i = (y * W + x) * 4;
      d[i] = d[i] * (1 - a) + r * a; d[i + 1] = d[i + 1] * (1 - a) + g * a; d[i + 2] = d[i + 2] * (1 - a) + b * a;
    };
    for (const [x, y, f, ph, c] of list) {
      const i = (y * W + x) * 4;
      if (Math.abs(d[i] - c[0]) + Math.abs(d[i + 1] - c[1]) + Math.abs(d[i + 2] - c[2]) > 30) continue;
      const v = 0.5 + 0.5 * Math.sin(2 * Math.PI * (f * t + ph));
      if (v > CFG.bulbPeak) {
        put(x, y, 255, 246, 190, 1);
        if (v > 0.95) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put(x + dx, y + dy, 255, 214, 96, 0.55);
      } else if (v < CFG.bulbDim) {
        put(x, y, 0, 0, 0, 0.55);
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  function snow(t) {
    CFG.snow.forEach((L, li) => {
      ctx.fillStyle = `rgba(${L.col[0]},${L.col[1]},${L.col[2]},${L.a})`;
      for (const p of flakes[li]) {
        const y = Math.round(((p.y + p.spd * t) % (H + 6) + H + 6) % (H + 6) - 3);
        const x = Math.round((((p.x - CFG.wind * t + p.amp * Math.sin(t * 1.3 + p.ph)) % W) + W) % W);
        ctx.fillRect(x, y, L.size, L.size);
      }
      if (L.size > 1) {               // 큰 눈송이 가장자리
        ctx.fillStyle = `rgba(${L.col[0]},${L.col[1]},${L.col[2]},0.35)`;
        for (const p of flakes[li]) {
          const y = Math.round(((p.y + p.spd * t) % (H + 6) + H + 6) % (H + 6) - 3);
          const x = Math.round((((p.x - CFG.wind * t + p.amp * Math.sin(t * 1.3 + p.ph)) % W) + W) % W);
          ctx.fillRect(x - 1, y, 1, 2); ctx.fillRect(x + 2, y, 1, 2); ctx.fillRect(x, y - 1, 2, 1); ctx.fillRect(x, y + 2, 2, 1);
        }
      }
    });
  }

  function renderSteps() {
    const n = meta.stages.length - 1;
    stepsEl.innerHTML = "";
    for (let i = 1; i <= n; i++) {
      const el = document.createElement("i");
      if (i <= stage) el.className = "on";
      stepsEl.appendChild(el);
    }
  }

  // 다음 장면 (원 한 바퀴 / 클릭 / 스페이스)
  function next() {
    if (!meta || playing) return false;
    stage = stage + 1 >= meta.stages.length ? 0 : stage + 1;
    frame = 0;
    playing = meta.stages[stage].frames > 1;
    playStart = performance.now();
    renderSteps();
    return true;
  }

  function loop(now) {
    const t = now / 1000;
    if (playing) {
      frame = Math.floor((now - playStart) / 1000 * meta.fps);
      if (frame >= meta.stages[stage].frames - 1) { frame = meta.stages[stage].frames - 1; playing = false; }
    }
    drawFrame();
    twinkle(t);
    snow(t);
    requestAnimationFrame(loop);
  }

  async function init() {
    meta = await (await fetch("assets/stages.json?v=20261128a")).json();
    tw = await (await fetch("assets/twinkle.json?v=20261128a")).json();
    await Promise.all(meta.stages.map((s, i) => new Promise((res, rej) => {
      const im = new Image(); im.onload = () => { atlases[i] = im; res(); }; im.onerror = rej; im.src = s.file + "?v=20261128a";
    })));
    document.getElementById("load").remove();
    renderSteps();
    requestAnimationFrame(loop);
  }

  document.getElementById("art").addEventListener("click", () => next());
  window.addEventListener("keydown", (e) => {
    if (e.code === "Space" || e.code === "ArrowRight" || e.code === "Enter") { e.preventDefault(); next(); }
  });
  window.__rink = { next, get stage() { return stage; }, get playing() { return playing; } };
  init();
})();
