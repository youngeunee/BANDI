import argparse
import os
from collections import defaultdict
from statistics import median
from typing import Optional

import mido


def collect_notes(track: mido.MidiTrack):
    notes = []
    t = 0
    active = defaultdict(list)  # (ch, pitch) -> [(start, vel), ...]
    for msg in track:
        t += msg.time
        if msg.type == "note_on" and msg.velocity > 0:
            if getattr(msg, "channel", 0) == 9:
                continue
            active[(msg.channel, msg.note)].append((t, msg.velocity))
        elif msg.type in ("note_off", "note_on"):
            if msg.type == "note_on" and msg.velocity > 0:
                continue
            if getattr(msg, "channel", 0) == 9:
                continue
            key = (msg.channel, msg.note)
            if active[key]:
                st, vel = active[key].pop(0)
                if t > st:
                    notes.append({"start": st, "end": t, "pitch": msg.note, "vel": vel})
    return sorted(notes, key=lambda n: (n["start"], n["pitch"]))


def process_for_playability(mid: mido.MidiFile, notes):
    q = max(1, mid.ticks_per_beat // 2)  # 1/8 quantization for cleaner piano notation
    beat = max(1, mid.ticks_per_beat)
    min_raw_duration = max(1, q // 2)
    quantized = []
    for src in notes:
        if src["end"] - src["start"] < min_raw_duration:
            continue
        n = dict(src)
        n["start"] = round(n["start"] / q) * q
        n["end"] = max(n["start"] + q, round(n["end"] / q) * q)
        quantized.append(n)
    notes = _dedupe_notes(quantized)

    th = max(52, min(64, int(median([n["pitch"] for n in notes]))))
    hands = {"L": [], "R": []}
    for n in notes:
        hands["L" if n["pitch"] < th else "R"].append(n)

    limits = {
        "L": {"poly": 3, "span": 16, "leap": 12, "low": 28, "high": 67, "onsets_per_beat": 2},
        "R": {"poly": 4, "span": 14, "leap": 12, "low": 45, "high": 84, "onsets_per_beat": 3},
    }

    processed = []
    for h, arr in hands.items():
        arr = _thin_dense_onsets(arr, beat=beat, max_onsets=int(limits[h]["onsets_per_beat"]))
        by_onset = defaultdict(list)
        for n in arr:
            m = dict(n)
            m["pitch"] = _fit_pitch_to_range(m["pitch"], int(limits[h]["low"]), int(limits[h]["high"]))
            by_onset[m["start"]].append(m)

        prev_center = None
        for st in sorted(by_onset):
            chord = sorted(by_onset[st], key=lambda x: (x["vel"], x["pitch"]), reverse=True)
            chord = chord[: limits[h]["poly"]]
            chord = sorted(chord, key=lambda x: x["pitch"])

            while chord and chord[-1]["pitch"] - chord[0]["pitch"] > limits[h]["span"]:
                interior = chord[1:-1] if len(chord) > 2 else chord
                drop = min(
                    interior,
                    key=lambda x: (
                        x["vel"],
                        abs(x["pitch"] - (chord[0]["pitch"] + chord[-1]["pitch"]) / 2),
                    ),
                )
                chord.remove(drop)

            if not chord:
                continue

            center = sum(n["pitch"] for n in chord) / len(chord)
            if prev_center is not None:
                best = chord
                best_d = abs(center - prev_center)
                for sh in (-24, -12, 12, 24):
                    cand = []
                    ok = True
                    for n in chord:
                        p = n["pitch"] + sh
                        if p < limits[h]["low"] or p > limits[h]["high"]:
                            ok = False
                            break
                        m = dict(n)
                        m["pitch"] = p
                        cand.append(m)
                    if not ok:
                        continue
                    c = sum(n["pitch"] for n in cand) / len(cand)
                    d = abs(c - prev_center)
                    if d < best_d:
                        best, best_d = cand, d
                chord = best
                center = sum(n["pitch"] for n in chord) / len(chord)

                if abs(center - prev_center) > limits[h]["leap"] and len(chord) > 1:
                    far = max(chord, key=lambda x: abs(x["pitch"] - prev_center))
                    chord.remove(far)
                    center = sum(n["pitch"] for n in chord) / len(chord)

            prev_center = center
            processed.extend(chord)

    processed = _dedupe_notes(processed)
    processed = _limit_global_polyphony(processed, max_poly=6)
    return sorted(processed, key=lambda n: (n["start"], n["pitch"])), th, q


def _dedupe_notes(notes):
    grouped = {}
    for n in notes:
        key = (int(n["start"]), int(n["pitch"]))
        prev = grouped.get(key)
        if prev is None:
            grouped[key] = dict(n)
            continue
        prev["end"] = max(prev["end"], n["end"])
        prev["vel"] = max(prev["vel"], n["vel"])
    return sorted(grouped.values(), key=lambda n: (n["start"], n["pitch"]))


def _fit_pitch_to_range(pitch: int, low: int, high: int) -> int:
    p = int(pitch)
    while p < low and p + 12 <= high:
        p += 12
    while p > high and p - 12 >= low:
        p -= 12
    return max(low, min(high, p))


def _thin_dense_onsets(notes, *, beat: int, max_onsets: int):
    if max_onsets <= 0:
        return notes
    by_beat = defaultdict(lambda: defaultdict(list))
    for n in notes:
        by_beat[int(n["start"] // beat)][int(n["start"])].append(n)

    kept = []
    for beat_idx in sorted(by_beat):
        onset_map = by_beat[beat_idx]
        ranked = sorted(
            onset_map.items(),
            key=lambda item: (
                -sum(x["vel"] for x in item[1]),
                item[0],
            ),
        )
        allowed = {start for start, _notes in ranked[:max_onsets]}
        for start in sorted(allowed):
            kept.extend(onset_map[start])
    return sorted(kept, key=lambda n: (n["start"], n["pitch"]))


def _limit_global_polyphony(notes, *, max_poly: int):
    by_onset = defaultdict(list)
    for n in notes:
        by_onset[int(n["start"])].append(n)

    kept = []
    for start in sorted(by_onset):
        chord = sorted(by_onset[start], key=lambda n: (n["vel"], n["pitch"]), reverse=True)
        kept.extend(sorted(chord[:max_poly], key=lambda n: n["pitch"]))
    return sorted(kept, key=lambda n: (n["start"], n["pitch"]))


def is_piano_track(track: mido.MidiTrack) -> bool:
    has_notes = any(m.type in {"note_on", "note_off"} and getattr(m, "channel", 0) != 9 for m in track)
    if not has_notes:
        return False
    for m in track:
        if m.type == "program_change" and getattr(m, "channel", 0) != 9 and 0 <= m.program <= 7:
            return True
    return False


def detect_target_track_index(mid: mido.MidiFile):
    piano_candidates = [i for i, tr in enumerate(mid.tracks) if is_piano_track(tr)]
    if piano_candidates:
        return piano_candidates[0]
    note_candidates = []
    for i, tr in enumerate(mid.tracks):
        if any(m.type in {"note_on", "note_off"} and getattr(m, "channel", 0) != 9 for m in tr):
            note_candidates.append(i)
    if note_candidates:
        return note_candidates[0]
    return None


def detect_track_channel(track: mido.MidiTrack) -> int:
    for msg in track:
        if hasattr(msg, "channel") and msg.channel != 9:
            return msg.channel
    return 0


def write_midi(src: mido.MidiFile, notes, outfile: str, target_track_index: int, target_channel: int):
    out = mido.MidiFile(type=src.type, ticks_per_beat=src.ticks_per_beat)
    for src_track in src.tracks:
        out.tracks.append(mido.MidiTrack(msg.copy() for msg in src_track))

    trk = mido.MidiTrack()
    for msg in src.tracks[target_track_index]:
        if msg.is_meta and msg.type != "end_of_track":
            trk.append(msg.copy(time=0))
    trk.append(mido.Message("program_change", program=0, channel=target_channel, time=0))

    events = []
    for n in notes:
        vel = max(35, min(110, n["vel"]))
        events.append((n["start"], 0, mido.Message("note_on", note=n["pitch"], velocity=vel, channel=target_channel, time=0)))
        events.append((n["end"], 1, mido.Message("note_off", note=n["pitch"], velocity=64, channel=target_channel, time=0)))
    events.sort(key=lambda x: (x[0], x[1]))

    last = 0
    for t, _, msg in events:
        msg.time = max(0, t - last)
        trk.append(msg)
        last = t
    trk.append(mido.MetaMessage("end_of_track", time=0))
    out.tracks[target_track_index] = trk
    out.save(outfile)


def summarize(notes):
    by_onset = defaultdict(int)
    for n in notes:
        by_onset[n["start"]] += 1
    max_poly = max(by_onset.values()) if by_onset else 0
    prange = (min(n["pitch"] for n in notes), max(n["pitch"] for n in notes)) if notes else (0, 0)
    return max_poly, prange


def postprocess_piano_midi(input_midi: str, output_midi: Optional[str] = None, track_index: Optional[int] = None):
    mid = mido.MidiFile(input_midi)
    target_track_index = track_index if track_index is not None else detect_target_track_index(mid)
    if target_track_index is None or not (0 <= target_track_index < len(mid.tracks)):
        raise ValueError("Target piano track not found. Use track_index to specify a track.")
    target_track = mid.tracks[target_track_index]
    target_channel = detect_track_channel(target_track)

    notes = collect_notes(target_track)
    if not notes:
        raise ValueError("No playable notes found in input MIDI")

    output_path = output_midi or input_midi
    orig_poly, orig_range = summarize(notes)
    new_notes, threshold, q = process_for_playability(mid, notes)
    new_poly, new_range = summarize(new_notes)

    if os.path.abspath(output_path) == os.path.abspath(input_midi):
        tmp_output = output_path + ".tmp.mid"
        write_midi(mid, new_notes, tmp_output, target_track_index, target_channel)
        os.replace(tmp_output, output_path)
    else:
        write_midi(mid, new_notes, output_path, target_track_index, target_channel)

    return {
        "input": input_midi,
        "output": output_path,
        "notes_before": len(notes),
        "notes_after": len(new_notes),
        "polyphony_before": orig_poly,
        "polyphony_after": new_poly,
        "pitch_range_before": orig_range,
        "pitch_range_after": new_range,
        "split_threshold": threshold,
        "quantize_ticks": q,
        "track_index": target_track_index,
        "channel": target_channel,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", default="test_arranged.mid")
    ap.add_argument("--output", default=None)
    ap.add_argument("--track-index", type=int, default=None)
    args = ap.parse_args()

    result = postprocess_piano_midi(args.input, args.output, args.track_index)

    print(f"input={result['input']}")
    print(f"output={result['output']}")
    print(f"notes: {result['notes_before']} -> {result['notes_after']}")
    print(f"polyphony(max onset): {result['polyphony_before']} -> {result['polyphony_after']}")
    print(f"pitch range: {result['pitch_range_before']} -> {result['pitch_range_after']}")
    print(f"split threshold={result['split_threshold']}, quantize_ticks={result['quantize_ticks']}")
    print(f"replaced_track_index={result['track_index']}, channel={result['channel']}")


if __name__ == "__main__":
    main()
