# -*- coding: utf-8 -*-
"""인터랙티브 웹용 단계별 프레임 뽑기.

영상 스크립트(픽셀 영상/고정카메라_v2/build_frames.py)의 그리기 함수를 그대로 쓰되
눈·난간 전구 반짝임은 빼고(브라우저에서 계속 움직이게) 단계마다 프레임 묶음(atlas PNG)을 만든다.

python tools/web_build.py   -> assets/stageN.png + assets/stages.json + assets/twinkle.json
"""
import os, sys, json, math
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.dirname(HERE)
VIDEO = os.path.join(SITE, "..", "..", "픽셀 영상", "고정카메라_v2")
sys.path.insert(0, os.path.abspath(VIDEO))
import build_frames as B  # noqa: E402

OUT = os.path.join(SITE, "assets")
FPS = 24
COLS = 8


def ease_out(u):
    return 1 - (1 - u) ** 2


# ---------------------------------------------------------------- 한 장면 그리기(시계 분리)
def render_web(A, T, c, Bt, man=None):
    """T=트리 시계, c=인물 시계(영상 내부 시간), Bt=별 폭발 시계(원래 타임라인), man=남자 등장 덮어쓰기."""
    lit, dark, tree, star, refl, spr = A
    img = lit.copy()
    B.draw_tree(img, lit, dark, tree, star, refl, T)

    tree_glow = float(B.smooth(*B.T_TINSEL, T))
    layers = B.characters(c, spr)
    if man is not None:                                  # 남자 등장(또는 없음)
        layers = [L for L in layers if not L[0].startswith("M")]
        if man != "none":
            layers.insert(0, man)
    if c >= 6.0 and B.tmap(c) < 16.6:
        B.skate_trail(img, c, lambda u: B.woman_x(u, spr) + 4, B.FEET_Y - 1, seed=1)
    if 15.3 < B.tmap(c) < 16.6:
        B.skate_trail(img, c, B.man_x, B.FEET_Y, tail=0.5, seed=5)

    for f, x, fy, _ in layers:
        B.reflect(img, spr[f], x, fy)
    st = B.spin_strength(c)
    cx = B.woman_x(c, spr)
    if st > 0:
        B.spin_particles(img, c, cx, B.FEET_Y - 1, front=False, strength=st)
    rim = 0.45 * tree_glow
    for f, x, fy, rd in layers:
        B.blit(img, spr[f], x, fy, rim=rim, rim_dir=rd)
    if st > 0:
        B.spin_particles(img, c, cx, B.FEET_Y - 1, front=True, strength=st)
    B.star_burst(img, Bt)
    B.vignette(img)
    return np.clip(img, 0, 1)


# 남자 등장: 왼쪽 밖에서 발 구르며 들어와 멈춤
MAN_IN = 1.8


def man_enter(s):
    u = min(1.0, s / (MAN_IN - 0.25))
    x = -22 + (B.MAN_X + 22) * ease_out(u)
    f = B.cycle(s, 0, ["M5", "M6", "M7", "M6"], 0.22) if s < MAN_IN - 0.25 else "M1"
    return (f, x, B.FEET_Y, 1)


def man_trail(img, s):
    xf = lambda q: -22 + (B.MAN_X + 22) * ease_out(min(1.0, max(0.0, q) / (MAN_IN - 0.25)))
    B.skate_trail(img, s, xf, B.FEET_Y, tail=0.5, seed=5)


# 단계: (이름, 길이(초), s -> (T, c, Bt, man))
T_LIT = 10.5          # 트리 다 켜진 뒤 시계
B_OFF = 0.0           # 별 폭발 전
STAGES = [
    ("빈 광장", 0.0, lambda s: (5.0, 5.0, B_OFF, "none")),
    ("남자 등장", MAN_IN, lambda s: (5.0, 5.0, B_OFF, man_enter(s))),
    ("트리 점등", 3.9, lambda s: (6.0 + s, 5.0, B_OFF, None)),
    ("여자 등장", 3.6, lambda s: (T_LIT, 6.0 + s, B_OFF, None)),
    ("회전", 2.9, lambda s: (T_LIT, 9.6 + s, B_OFF, None)),
    ("마주봄·별", 5.0, lambda s: (T_LIT, min(12.5 + s, 13.95), 13.9 + s, None)),
    ("손잡기", 2.6, lambda s: (T_LIT, 13.95 + s, 18.9 + s, None)),
]


def main():
    os.makedirs(OUT, exist_ok=True)
    lit, dark, tree, star, refl = B.load_bg()
    spr = B.load_anim()
    A = (lit, dark, tree, star, refl, spr)
    pal = B.build_palette(A)
    meta = {"w": B.W, "h": B.H, "fps": FPS, "cols": COLS, "stages": []}
    for i, (name, dur, fn) in enumerate(STAGES):
        n = max(1, int(round(dur * FPS)) + (0 if dur == 0 else 1))
        frames = []
        for k in range(n):
            s = k / FPS
            T, c, Bt, man = fn(s)
            img = render_web(A, T, c, Bt, man)
            if i == 1:
                pass
            if name == "남자 등장":
                man_trail(img, s)
            q = Image.fromarray((img * 255).astype(np.uint8)).quantize(palette=pal, dither=Image.Dither.NONE)
            frames.append(q)
        rows = math.ceil(n / COLS)
        cols = min(COLS, n)
        atlas = Image.new("P", (cols * B.W, rows * B.H))
        atlas.putpalette(frames[0].getpalette())
        for k, f in enumerate(frames):
            atlas.paste(f, ((k % COLS) * B.W, (k // COLS) * B.H))
        p = os.path.join(OUT, f"stage{i}.png")
        if os.path.exists(p):
            os.remove(p)
        atlas.save(p, optimize=True)
        meta["stages"].append({"name": name, "frames": n, "file": f"assets/stage{i}.png"})
        print(f"stage{i} {name}: {n} frames, {os.path.getsize(p)//1024} KB", flush=True)

    # 반짝일 점: 난간·처마 전구 + 트리 전구(트리 켜진 뒤만). 기대 색 = 다 켜진 장면의 그 칸 색(가려지면 안 그림)
    ref = np.asarray(Image.fromarray((render_web(A, T_LIT, 5.0, B_OFF, "none") * 255).astype(np.uint8))
                     .quantize(palette=pal, dither=Image.Dither.NONE).convert("RGB"))
    bulbs = B.find_bulbs(lit, tree)
    lum = lit.mean(axis=2)
    tree_pts = np.argwhere(tree & (lum > 0.78))[::3]
    rng = np.random.default_rng(3)
    tw = {"bulbs": [[int(x), int(y), round(float(f), 3), round(float(ph), 3), [int(v) for v in ref[y, x]]] for y, x, f, ph in bulbs],
          "tree": [[int(x), int(y), round(float(rng.uniform(0.6, 1.6)), 3), round(float(rng.uniform(0, 1)), 3),
                    [int(v) for v in ref[y, x]]] for y, x in tree_pts]}
    for name, obj in (("stages.json", meta), ("twinkle.json", tw)):
        with open(os.path.join(OUT, name), "w", encoding="utf-8") as fp:
            json.dump(obj, fp, ensure_ascii=False, separators=(",", ":"))
    print("bulbs", len(tw["bulbs"]), "tree", len(tw["tree"]))


if __name__ == "__main__":
    main()
