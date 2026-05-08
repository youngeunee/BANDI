from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path
from typing import Any

import librosa
import numpy as np


DEFAULT_INPUT = Path("bandi_poc_output/separated/htdemucs/그대에게2/drums.wav")
DEFAULT_OUTPUT_DIR = Path("bandi_poc_output/tempo")
DEFAULT_SONG_NAME = "그대에게2"


def ensure_exists(path: Path, desc: str) -> None:
    if not path.exists():
        raise FileNotFoundError(f"{desc} does not exist: {path}")


def ensure_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)


def scalar_tempo(value: Any) -> float:
    array = np.asarray(value, dtype=float).reshape(-1)
    if array.size == 0:
        return 0.0
    return float(array[0])


def moving_median(values: np.ndarray, window: int) -> np.ndarray:
    if len(values) == 0:
        return values

    window = max(1, int(window))
    smoothed = np.zeros_like(values, dtype=float)
    half = window // 2
    for index in range(len(values)):
        start = max(0, index - half)
        end = min(len(values), index + half + 1)
        smoothed[index] = float(np.median(values[start:end]))
    return smoothed


def extract_beats(
    input_wav: Path,
    hop_length: int,
    use_dynamic_tempo: bool,
) -> tuple[float, np.ndarray, np.ndarray]:
    y, sr = librosa.load(input_wav, sr=None, mono=True)
    onset_env = librosa.onset.onset_strength(
        y=y,
        sr=sr,
        hop_length=hop_length,
    )

    if use_dynamic_tempo:
        dynamic_tempo = librosa.feature.tempo(
            onset_envelope=onset_env,
            sr=sr,
            hop_length=hop_length,
            aggregate=None,
        )
        tempo, beat_times = librosa.beat.beat_track(
            onset_envelope=onset_env,
            sr=sr,
            hop_length=hop_length,
            bpm=dynamic_tempo,
            units="time",
            trim=False,
        )
    else:
        tempo, beat_times = librosa.beat.beat_track(
            onset_envelope=onset_env,
            sr=sr,
            hop_length=hop_length,
            units="time",
            trim=False,
        )

    return scalar_tempo(tempo), np.asarray(beat_times, dtype=float), onset_env


def beat_statistics(
    beat_times: np.ndarray,
    smooth_window: int,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    intervals = np.diff(beat_times)
    valid = intervals > 0.0
    intervals = intervals[valid]
    interval_times = beat_times[:-1][valid]
    local_bpm = 60.0 / intervals
    smoothed_bpm = moving_median(local_bpm, window=smooth_window)
    return interval_times, intervals, local_bpm, smoothed_bpm


def detect_tempo_changes(
    interval_times: np.ndarray,
    smoothed_bpm: np.ndarray,
    window: int,
    min_change_percent: float,
    cooldown_beats: int,
) -> list[dict[str, float]]:
    changes: list[dict[str, float]] = []
    if len(smoothed_bpm) < window * 2 + 1:
        return changes

    index = window
    while index < len(smoothed_bpm) - window:
        before = float(np.median(smoothed_bpm[index - window : index]))
        after = float(np.median(smoothed_bpm[index : index + window]))
        if before <= 0.0:
            index += 1
            continue

        change_percent = abs(after - before) / before * 100.0
        if change_percent >= min_change_percent:
            changes.append(
                {
                    "time": round(float(interval_times[index]), 3),
                    "from_bpm": round(before, 2),
                    "to_bpm": round(after, 2),
                    "change_percent": round(change_percent, 2),
                }
            )
            index += max(1, cooldown_beats)
        else:
            index += 1

    return changes


def detect_tempo_ramps(
    interval_times: np.ndarray,
    smoothed_bpm: np.ndarray,
    window: int,
    min_total_bpm_change: float,
    min_direction_ratio: float,
) -> list[dict[str, float | str]]:
    ramps: list[dict[str, float | str]] = []
    if len(smoothed_bpm) < window:
        return ramps

    index = 0
    while index <= len(smoothed_bpm) - window:
        segment = smoothed_bpm[index : index + window]
        diffs = np.diff(segment)
        total_change = float(segment[-1] - segment[0])
        if abs(total_change) < min_total_bpm_change:
            index += 1
            continue

        if total_change > 0:
            direction_ratio = float(np.count_nonzero(diffs >= 0.0) / len(diffs))
            direction = "up"
        else:
            direction_ratio = float(np.count_nonzero(diffs <= 0.0) / len(diffs))
            direction = "down"

        if direction_ratio >= min_direction_ratio:
            ramps.append(
                {
                    "start_time": round(float(interval_times[index]), 3),
                    "end_time": round(float(interval_times[index + window - 1]), 3),
                    "from_bpm": round(float(segment[0]), 2),
                    "to_bpm": round(float(segment[-1]), 2),
                    "direction": direction,
                    "direction_ratio": round(direction_ratio, 2),
                }
            )
            index += window
        else:
            index += 1

    return ramps


def write_csv(
    output_csv: Path,
    beat_times: np.ndarray,
    interval_times: np.ndarray,
    intervals: np.ndarray,
    local_bpm: np.ndarray,
    smoothed_bpm: np.ndarray,
) -> None:
    with output_csv.open("w", encoding="utf-8", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(
            [
                "beat_index",
                "beat_time",
                "next_beat_time",
                "interval_seconds",
                "local_bpm",
                "smoothed_bpm",
            ]
        )
        for index, (time, interval, bpm, smooth) in enumerate(
            zip(interval_times, intervals, local_bpm, smoothed_bpm)
        ):
            writer.writerow(
                [
                    index,
                    round(float(time), 6),
                    round(float(beat_times[index + 1]), 6),
                    round(float(interval), 6),
                    round(float(bpm), 3),
                    round(float(smooth), 3),
                ]
            )


def write_plot(
    output_png: Path,
    interval_times: np.ndarray,
    local_bpm: np.ndarray,
    smoothed_bpm: np.ndarray,
    changes: list[dict[str, float]],
    ramps: list[dict[str, float | str]],
) -> bool:
    try:
        import matplotlib.pyplot as plt
    except ImportError:
        return False

    plt.figure(figsize=(14, 6))
    plt.plot(interval_times, local_bpm, color="#9ca3af", linewidth=1.0, label="local BPM")
    plt.plot(interval_times, smoothed_bpm, color="#2563eb", linewidth=2.0, label="smoothed BPM")

    for change in changes:
        plt.axvline(float(change["time"]), color="#dc2626", linestyle="--", alpha=0.7)

    for ramp in ramps:
        plt.axvspan(
            float(ramp["start_time"]),
            float(ramp["end_time"]),
            color="#f59e0b",
            alpha=0.18,
        )

    plt.xlabel("Time (seconds)")
    plt.ylabel("BPM")
    plt.title("Local BPM over time")
    plt.legend()
    plt.tight_layout()
    plt.savefig(output_png, dpi=160)
    plt.close()
    return True


def analyze_tempo_map(
    input_wav: Path,
    output_dir: Path,
    song_name: str,
    hop_length: int,
    smooth_window: int,
    change_window: int,
    min_change_percent: float,
    ramp_window: int,
    min_ramp_bpm_change: float,
    use_dynamic_tempo: bool,
) -> None:
    ensure_exists(input_wav, "Input drums wav")
    ensure_dir(output_dir)

    output_csv = output_dir / f"{song_name}_tempo_beats.csv"
    output_json = output_dir / f"{song_name}_tempo_summary.json"
    output_png = output_dir / f"{song_name}_tempo_plot.png"

    global_bpm, beat_times, _onset_env = extract_beats(
        input_wav=input_wav,
        hop_length=hop_length,
        use_dynamic_tempo=use_dynamic_tempo,
    )
    interval_times, intervals, local_bpm, smoothed_bpm = beat_statistics(
        beat_times=beat_times,
        smooth_window=smooth_window,
    )
    changes = detect_tempo_changes(
        interval_times=interval_times,
        smoothed_bpm=smoothed_bpm,
        window=change_window,
        min_change_percent=min_change_percent,
        cooldown_beats=change_window,
    )
    ramps = detect_tempo_ramps(
        interval_times=interval_times,
        smoothed_bpm=smoothed_bpm,
        window=ramp_window,
        min_total_bpm_change=min_ramp_bpm_change,
        min_direction_ratio=0.75,
    )

    write_csv(
        output_csv=output_csv,
        beat_times=beat_times,
        interval_times=interval_times,
        intervals=intervals,
        local_bpm=local_bpm,
        smoothed_bpm=smoothed_bpm,
    )

    plot_written = write_plot(
        output_png=output_png,
        interval_times=interval_times,
        local_bpm=local_bpm,
        smoothed_bpm=smoothed_bpm,
        changes=changes,
        ramps=ramps,
    )

    summary = {
        "input": str(input_wav),
        "global_bpm": round(global_bpm, 2),
        "beat_count": int(len(beat_times)),
        "settings": {
            "hop_length": hop_length,
            "smooth_window_beats": smooth_window,
            "change_window_beats": change_window,
            "min_change_percent": min_change_percent,
            "ramp_window_beats": ramp_window,
            "min_ramp_bpm_change": min_ramp_bpm_change,
            "use_dynamic_tempo": use_dynamic_tempo,
        },
        "tempo_changes": changes,
        "tempo_ramps": ramps,
        "outputs": {
            "csv": str(output_csv),
            "json": str(output_json),
            "plot": str(output_png) if plot_written else None,
        },
    }
    output_json.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"[OK] beat CSV: {output_csv}")
    print(f"[OK] summary JSON: {output_json}")
    if plot_written:
        print(f"[OK] tempo plot: {output_png}")
    else:
        print("[WARN] matplotlib is not installed; skipped PNG plot.")
    print(f"[INFO] global BPM: {global_bpm:.2f}")
    print(f"[INFO] beat count: {len(beat_times)}")
    print(f"[INFO] tempo changes: {len(changes)}")
    print(f"[INFO] tempo ramps: {len(ramps)}")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Analyze local BPM changes from a drums wav.")
    parser.add_argument("--input", type=Path, default=DEFAULT_INPUT)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR)
    parser.add_argument("--song-name", type=str, default=DEFAULT_SONG_NAME)
    parser.add_argument("--hop-length", type=int, default=512)
    parser.add_argument("--smooth-window", type=int, default=4)
    parser.add_argument("--change-window", type=int, default=4)
    parser.add_argument("--min-change-percent", type=float, default=8.0)
    parser.add_argument("--ramp-window", type=int, default=8)
    parser.add_argument("--min-ramp-bpm-change", type=float, default=10.0)
    parser.add_argument(
        "--no-dynamic-tempo",
        action="store_true",
        help="Use librosa beat tracking without frame-wise dynamic tempo.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    analyze_tempo_map(
        input_wav=args.input,
        output_dir=args.output_dir,
        song_name=args.song_name,
        hop_length=args.hop_length,
        smooth_window=args.smooth_window,
        change_window=args.change_window,
        min_change_percent=args.min_change_percent,
        ramp_window=args.ramp_window,
        min_ramp_bpm_change=args.min_ramp_bpm_change,
        use_dynamic_tempo=not args.no_dynamic_tempo,
    )


if __name__ == "__main__":
    main()
