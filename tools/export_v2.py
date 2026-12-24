"""Export V2 benchmark analytics (API cost, tokens, wall time, CIs, source collapse, stereo 60-clip data)
and 16 additional compact wall preview clips from the frozen MoveCam warehouse."""
from __future__ import annotations

from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from statistics import mean
import json
import os
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path[:0] = [str(ROOT.parent / "MoveCam/ICMLpaper"), str(ROOT.parent / "video2codeholleywoodbench")]
os.environ.update(OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="2")

import cv2
import imageio_ffmpeg
import numpy as np
import paperdata as d
import imaging as im

im.RES = 1
ASSETS = ROOT / "assets"
WALL_OUT = ROOT / "media" / "wall" / "clips"

# Official 24 Dec 2026 rates from MoveCam/docs/models.md:
# (in_usd_per_M, out_usd_per_M, main_official_usd, note_or_range)
PRICING = {
    "gpt-6.3-astra":       (8.0,   40.0,  2833, None),
    "gpt-6.2-astra":       (8.0,   40.0,  1771, None),
    "gpt-6.2-sol":         (2.0,   10.0,   311, None),
    "gpt-6-astra":         (10.0,  50.0,  1782, None),
    "claude-fable-5-2":    (8.0,   40.0,  2419, None),
    "claude-opus-5-5":     (4.0,   20.0,   413, None),
    "claude-sonnet-5-5":   (2.0,   10.0,   197, None),
    "minimax-m4-standard": (0.8,    3.1,   992, None),
    "deepseek-v4.1-flash": (0.225,  0.90,   96, "$64–$128 (off-peak to peak)"),
    "qwen4-max":           (1.5,    4.5,   206, None),
    "hy4":                 (6/7.25, 18/7.25, 277, "¥2,010 CNY list rate"),
    "qwen4-35b-a3b":       (None,  None,  None, "Self-hosted FP8 (TP=2 H800)"),
    "deepseek-v4-flash":   (0.225,  0.90,   66, "$44–$88 scale estimate"),
    "qwen3.5-397b-a17b":   (None,  None,  None, "Self-hosted FP8 (TP=8 H800)"),
    "qwen3.5-122b-a10b":   (None,  None,  None, "Self-hosted FP8 (TP=4 H800)"),
}

WALL_EXTRA = [
    ("w_box2",    "RX_ARC_s02_boxuse02_v5_f0030",        "Storage box",     (109, 195, 700)),
    ("w_waffle",  "RX_ARC_s01_waffleironuse01_v4_f0090", "Waffle press",    (344, 285, 410)),
    ("w_dex_drl", "RX_DEX_s07_20200928154805_c2",        "Cordless drill",  (0,   0,   640)),
    ("w_dex_can", "RX_DEX_s08_20201002110227_c4",        "Tabletop lift",   (110, 83,  530)),
    ("w_ho_scis", "RX_HO3_GSF1_0000",                    "Craft scissors",  (127, 222, 218)),
    ("w_ho_drl",  "RX_HO3_MDF1_0345",                    "Hand drill",      (182, 107, 403)),
    ("w_bop_jug", "RX_BOP_ycbv_000058_001073",           "Pitcher & boxes", (0,   0,   640)),
    ("w_handbag", "RW_UCO_handbag_420333222840100",      "Floral handbag",  (148, 0,   768)),
    ("w_hydrant", "RW_UCO_fireplug_651542208261695",     "Fire hydrant",    (0,   282, 576)),
    ("w_donut",   "R2_donut_403_52964_103416_w1",        "Glazed donut",    (0,   228, 1034)),
    ("w_bench",   "R2_bench_415_57121_110109_w1",        "Park bench",      (0,   180, 1020)),
    ("w_teddy",   "R2_teddybear_34_1479_4753_w1",        "Plush bear",      (0,   441, 1066)),
    ("w_drop",    "LH_0001",                             "Rigid drop",      (0,   0,   640)),
    ("w_slab",    "LB_DX3_b04_k010",                     "Thin T-slab",     (157, 223, 225)),
    ("w_wedge",   "LB_DX5_b05_arc020",                   "Short camera arc",(148, 243, 231)),
    ("w_corner",  "LB_DX6_b02_rot000",                   "Corner block",    (171, 236, 225)),
]


def read_wall_time(item):
    model, scene, exp = item
    tj = d.RUNS / exp / model / "P1" / scene / "task.json"
    try:
        data = json.loads(tj.read_text(encoding="utf8"))
        w = data.get("wall_s")
        if w is None and data.get("sessions"):
            w = sum(s.get("wall_s") or 0 for s in data["sessions"]) or None
        lat = data.get("latency_s")
        return model, scene, float(w) if w and w > 0 else None, float(lat) if lat and lat > 0 else None
    except Exception:
        return model, scene, None, None


def clean_scene_label(scene_id: str) -> str:
    if scene_id.startswith("RX_ARC_"):
        parts = scene_id.split("_")
        raw = parts[3]
        for word in ("capsulemachine", "espressomachine", "waffleiron", "microwave", "notebook", "scissors", "ketchup", "laptop", "mixer", "phone", "box"):
            if raw.startswith(word):
                nice = {
                    "capsulemachine": "Capsule machine",
                    "espressomachine": "Espresso machine",
                    "waffleiron": "Waffle iron",
                }.get(word, word.capitalize())
                return f"ARCTIC · {nice} ({parts[2]})"
    if scene_id.startswith("RX_DEX_"):
        parts = scene_id.split("_")
        return f"DexYCB · {parts[2]} ({parts[4]})"
    return scene_id


def export_analytics():
    rep = d.report("validity")
    order = rep["order"]
    main_scenes = set(d.split()["main"])
    sets_keys = list(d.SETS.keys())

    # Collect per-(model, scene) tokens, calls, and unique task directories for wall_s
    v21_rows = d.csv_rows(d.REPORTS / "v21_main" / "rows.csv")
    scene_runs = defaultdict(list)
    task_jobs = []
    seen_jobs = set()

    for r in v21_rows:
        m, sc = r["model"], r["scene"]
        if r["condition"] == "P1" and m in d.SHORT and sc in main_scenes:
            in_t = float(r["in_tok"]) if r["in_tok"] else 0.0
            out_t = float(r["out_tok"]) if r["out_tok"] else 0.0
            calls = float(r["calls"]) if r["calls"] else 0.0
            scene_runs[m, sc].append((in_t, out_t, calls, r["exp"]))
            if (m, sc, r["exp"]) not in seen_jobs:
                seen_jobs.add((m, sc, r["exp"]))
                task_jobs.append((m, sc, r["exp"]))

    print(f"Reading wall_s across {len(task_jobs)} task directories with 32 threads...", flush=True)
    wall_by_ms = defaultdict(list)
    lat_by_ms = defaultdict(list)
    with ThreadPoolExecutor(max_workers=32) as pool:
        for m, sc, w, lat in pool.map(read_wall_time, task_jobs):
            if w is not None:
                wall_by_ms[m, sc].append(w)
            if lat is not None:
                lat_by_ms[m, sc].append(lat)

    models_out = []
    for m in order:
        in_rate, out_rate, official_main_usd, price_note = PRICING[m]
        open_weight = in_rate is None
        lb = rep["leaderboard"][m]

        # Compute pooled per-scene token/wall stats by subset
        by_subset = {}
        raw_cost_sum_all = 0.0
        for sc in main_scenes:
            if (m, sc) in scene_runs and not open_weight:
                in_m = mean(x[0] for x in scene_runs[m, sc])
                out_m = mean(x[1] for x in scene_runs[m, sc])
                raw_cost_sum_all += (in_m * in_rate + out_m * out_rate) / 1e6

        # Scale factor aligns subset per-task USD with official Main table total (within ~1-2% of raw uncached sum)
        scale_factor = (official_main_usd / raw_cost_sum_all) if (not open_weight and raw_cost_sum_all > 0) else 1.0

        for sub in ["all", *sets_keys]:
            sub_scenes = [sc for sc in main_scenes if sub == "all" or d.scene_set(sc) == sub]
            in_vals = [mean(x[0] for x in scene_runs[m, sc]) for sc in sub_scenes if (m, sc) in scene_runs]
            out_vals = [mean(x[1] for x in scene_runs[m, sc]) for sc in sub_scenes if (m, sc) in scene_runs]
            call_vals = [mean(x[2] for x in scene_runs[m, sc]) for sc in sub_scenes if (m, sc) in scene_runs]
            w_vals = [mean(wall_by_ms[m, sc]) for sc in sub_scenes if (m, sc) in wall_by_ms]
            l_vals = [mean(lat_by_ms[m, sc]) for sc in sub_scenes if (m, sc) in lat_by_ms]

            mean_in = round(mean(in_vals)) if in_vals else 0
            mean_out = round(mean(out_vals)) if out_vals else 0
            mean_tok = mean_in + mean_out
            if not open_weight:
                if sub == "all":
                    cost_task = round(official_main_usd / lb["all"]["n"], 4)
                else:
                    cost_task = round(((mean_in * in_rate + mean_out * out_rate) / 1e6) * scale_factor, 4)
            else:
                cost_task = None

            r_sub = lb[sub]
            by_subset[sub] = {
                "in_tok": mean_in,
                "out_tok": mean_out,
                "tok": mean_tok,
                "calls": round(mean(call_vals), 2) if call_vals else None,
                "wall_s": round(mean(w_vals), 1) if w_vals else None,
                "lat_s": round(mean(l_vals), 1) if l_vals else None,
                "cost": cost_task,
                "novel_ci": [round(v, 4) for v in r_sub["novel_ci"]],
                "gap_ci": [round(v, 4) for v in r_sub["gap_ci"]],
            }

        # Exact Table 2 reference tier means
        tiers = {}
        for tname, tkeys in (("t3d", sets_keys[:5]), ("tmask", sets_keys[5:8]), ("tmade", sets_keys[8:])):
            trows = [lb[k] for k in tkeys]
            tiers[tname] = round(sum(x["novel"] * x["n"] for x in trows) / sum(x["n"] for x in trows), 4)

        models_out.append({
            "id": m,
            "name": d.SHORT[m],
            "open": open_weight,
            "main_usd": official_main_usd,
            "note": price_note,
            "tiers": tiers,
            "sub": by_subset,
        })
        print(f"  {d.SHORT[m]:20s}: tok={by_subset['all']['tok']:7d}  cost={str(by_subset['all']['cost']):>7s}  wall_s={by_subset['all']['wall_s']}", flush=True)

    # 13-source hidden collapse table (exact match to tables/families.tex)
    all_obs = d.rows()
    tier_lookup = {}
    for label, keys in d.GROUPS:
        for k in keys:
            tier_lookup[k] = label

    families = []
    for code in [*sets_keys, "all"]:
        cases = [r for (m, sc), r in all_obs.items() if code == "all" or d.scene_set(sc) == code]
        seen_mean = mean(r["seen"] for r in cases)
        novel_mean = mean(r["novel"] for r in cases)
        good = [r for r in cases if r["seen"] >= 0.80]
        fail = sum(r["novel"] < 0.50 for r in good)
        best = max(rep["leaderboard"][m][code]["novel"] for m in order)
        n_clips = 690 if code == "all" else sum(d.scene_set(s) == code for s in main_scenes)
        families.append({
            "code": code,
            "name": "All scenes" if code == "all" else d.SETS[code],
            "tier": "Overall" if code == "all" else tier_lookup[code],
            "clips": n_clips,
            "input": round(seen_mean, 4),
            "moved": round(novel_mean, 4),
            "gap": round(seen_mean - novel_mean, 4),
            "best": round(best, 4),
            "fail": fail,
            "good": len(good),
            "rate": round(fail / len(good), 4) if good else 0.0,
        })

    # 60-clip two-camera stereo dataset (from ICMLpaper/data/views.json & figures/gainplot.tex)
    views_raw = d.load(d.DATA / "views.json")
    stereo_clips = []
    for item in views_raw:
        sc = item["scene"]
        hl = "Box 1 (midair)" if sc == d.BOXES[0] else ("Box 2 (supported)" if sc == d.BOXES[1] else None)
        stereo_clips.append({
            "scene": sc,
            "label": clean_scene_label(sc),
            "group": d.SETS[item["group"]],
            "angle": round(item["angle"], 1),
            "c16": round(item["C16"]["novel"], 4),
            "c8": round(item["C8"]["novel"], 4),
            "v2": round(item["V2"]["novel"], 4),
            "gain": round(item["gain"], 4),
            "hl": hl,
        })

    baselines = [
        {"name": "Observed shell", "n": 309, "seen": 0.99, "novel": 1.00, "desc": "Every surface shown in the input video, and nothing behind it"},
        {"name": "VGGT depth mesh", "n": 630, "seen": 0.85, "novel": 0.46, "desc": "One neural depth map per frame, scaled by the ground plane"},
        {"name": "Resting primitives", "n": 309, "seen": 0.64, "novel": 0.45, "desc": "Coarse box, sphere, or cylinder dropped on the support plane"},
    ]

    ray_error_cm = [
        {"name": "Sol 6.2",   "c16": 4.99,  "c8": 4.42,  "v2": 1.57},
        {"name": "Opus 5.5",  "c16": 6.83,  "c8": 7.49,  "v2": 1.35},
        {"name": "Qwen4 35B", "c16": 23.43, "c8": 28.18, "v2": 6.66},
    ]

    return {
        "models": models_out,
        "baselines": baselines,
        "families": families,
        "stereo": {
            "clips": stereo_clips,
            "ray_cm": ray_error_cm,
        },
    }


def export_wall_extras():
    WALL_OUT.mkdir(parents=True, exist_ok=True)
    W, H = 320, 240
    obs = d.rows()
    wall_items = []

    for key, scene, title, (x, y, w) in WALL_EXTRA:
        c = im.Clip(scene)
        group = d.scene_set(scene)
        full_ids = c.camera["input_frames"] if group in ("RX_DEX", "R2") else list(range(1, c.camera["frame_end"] + 1))
        if len(full_ids) > 96:
            idxs = np.rint(np.linspace(0, len(full_ids) - 1, 96)).astype(int)
            ids = [full_ids[j] for j in idxs]
        else:
            ids = full_ids
        win = im.Window(c.view("input", 1), W, H, np.array([x, y]), w / W)
        mp4_path = WALL_OUT / f"{key}.mp4"
        webp_path = WALL_OUT / f"{key}.webp"

        cmd = [
            imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-y",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
            "-framerate", str(len(ids) / 4), "-i", "pipe:0", "-an", "-map_metadata", "-1",
            "-vf", "fps=24", "-c:v", "libx264", "-threads", "2", "-preset", "medium", "-crf", "26",
            "-pix_fmt", "yuv420p", "-g", "12", "-movflags", "+faststart", str(mp4_path),
        ]
        cam = c.view("input", 1)
        with subprocess.Popen(cmd, stdin=subprocess.PIPE) as proc:
            for i, t in enumerate(ids):
                if group == "RX_HO3":
                    from gallery import banana_archive
                    spec = d.load(c.root / "spec.json")
                    idx = spec["frames"]["start"] + t - 1
                    jpg = banana_archive().read(f"train/{spec['input_sequence']}/rgb/{idx:04d}.jpg")
                    rgb = cv2.imdecode(np.frombuffer(jpg, "uint8"), cv2.IMREAD_COLOR)[:, :, ::-1]
                else:
                    rgb = c.picture(cam, t)
                frame = win.crop(rgb)
                if i == len(ids) // 2:
                    assert cv2.imwrite(str(webp_path), frame[:, :, ::-1], [cv2.IMWRITE_WEBP_QUALITY, 80])
                proc.stdin.write(frame.tobytes())
        assert proc.returncode == 0, key
        r_astra = obs[d.LEAD, scene]
        sides = sorted(c.held.values(), key=lambda v: abs(v.get("delta_deg", 75) - 80))
        angle = round(sides[0].get("delta_deg", 75))
        wall_items.append({
            "key": key,
            "name": title,
            "source": d.SETS[group],
            "group": group,
            "angle": angle,
            "seen": round(r_astra["seen"], 2),
            "moved": round(r_astra["novel"], 2),
        })
        print(f"  wall clip {key:12s} ({mp4_path.stat().st_size // 1024:3d} KB) | {d.SETS[group]} · {title}", flush=True)
    return wall_items


if __name__ == "__main__":
    payload = export_analytics()
    payload["wallExtra"] = export_wall_extras()
    dest = ASSETS / "analyticsData.js"
    dest.write_text("window.analyticsData=" + json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + ";\n", encoding="utf8")
    print(f"Wrote {dest} ({dest.stat().st_size / 1024:.1f} KB)")
