import argparse
import os
from collections import defaultdict
from statistics import median
from typing import Optional

import mido


CHORD_INTERVALS = {
    "maj": (0, 4, 7),
    "min": (0, 3, 7),
    "dim": (0, 3, 6),
    "aug": (0, 4, 8),
    "sus2": (0, 2, 7),
    "sus4": (0, 5, 7),
    "7": (0, 4, 7, 10),
    "maj7": (0, 4, 7, 11),
    "min7": (0, 3, 7, 10),
}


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

    th = 60  # Middle C: 피아노 악보 관례적 왼손/오른손 기준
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


def collect_chord_events(chord_midi: str, target_ticks_per_beat: int):
    chord_mid = mido.MidiFile(chord_midi)
    scale = 1.0
    if chord_mid.ticks_per_beat > 0:
        scale = float(target_ticks_per_beat) / float(chord_mid.ticks_per_beat)

    chord_notes = []
    for track in chord_mid.tracks:
        for n in collect_notes(track):
            m = dict(n)
            m["start"] = int(round(int(m["start"]) * scale))
            m["end"] = int(round(int(m["end"]) * scale))
            if m["end"] > m["start"]:
                chord_notes.append(m)
    if not chord_notes:
        return []

    by_start = defaultdict(list)
    for n in chord_notes:
        by_start[int(n["start"])].append(n)

    events = []
    for start in sorted(by_start):
        group = by_start[start]
        pitches = sorted({int(n["pitch"]) for n in group})
        root_pc, quality, pcs = _infer_chord(pitches)
        if root_pc is None:
            continue
        events.append(
            {
                "start": int(start),
                "end": max(int(n["end"]) for n in group),
                "root_pc": root_pc,
                "quality": quality,
                "pcs": pcs,
            }
        )

    for i, ev in enumerate(events):
        if i + 1 < len(events):
            ev["end"] = max(ev["end"], events[i + 1]["start"])
        ev["end"] = max(ev["end"], ev["start"] + target_ticks_per_beat)
    return events


def refine_generated_piano_with_chords(mid: mido.MidiFile, notes, chord_events):
    if not chord_events:
        return []

    beat = max(1, mid.ticks_per_beat)
    half = max(1, beat // 2)
    source_velocity = _median_velocity(notes)

    arranged = []
    prev_voicing = None
    prev_left = None
    for ev in chord_events:
        start = _snap_tick(int(ev["start"]), half)
        end = _snap_tick(int(ev["end"]), half)
        if end <= start:
            end = start + beat

        duration = end - start
        right = _voice_right_hand(ev, prev_voicing)
        if not right:
            continue
        prev_voicing = right

        for hit_start, vel_delta in _comping_hits(start, end, beat):
            chord_len = max(half, min(end - hit_start, beat))
            if chord_len <= 0:
                continue
            for pitch in right:
                arranged.append(
                    {
                        "start": hit_start,
                        "end": min(end, hit_start + chord_len),
                        "pitch": pitch,
                        "vel": max(40, min(105, source_velocity + vel_delta)),
                    }
                )

        # In a band chart the bass owns the low register. Add only a sparse
        # root on long chord spans so the keyboard part does not fight it.
        if duration >= beat * 2:
            left = _voice_left_root(int(ev["root_pc"]), prev_left)
            prev_left = left
            arranged.append(
                {
                    "start": start,
                    "end": min(end, start + beat),
                    "pitch": left,
                    "vel": max(45, source_velocity - 14),
                }
            )

        arranged.extend(
            _topline_accents_from_contour(
                source_notes=notes,
                chord_event=ev,
                voicing=right,
                start=start,
                end=end,
                beat=beat,
                half=half,
                velocity=source_velocity,
            )
        )

    arranged = _dedupe_notes(arranged)
    arranged = _remove_overlaps_by_pitch(arranged)
    arranged = _limit_global_polyphony(arranged, max_poly=4)
    return sorted(arranged, key=lambda n: (n["start"], n["pitch"]))


def _infer_chord(pitches):
    if not pitches:
        return None, "maj", set()
    pcs = {int(p) % 12 for p in pitches}
    root_pc = min(int(p) for p in pitches) % 12
    best_quality = "maj"
    best_score = -999
    best_pcs = {(root_pc + i) % 12 for i in CHORD_INTERVALS["maj"]}

    for quality, intervals in CHORD_INTERVALS.items():
        cand = {(root_pc + i) % 12 for i in intervals}
        score = len(pcs & cand) * 3 - len(cand - pcs) - len(pcs - cand)
        if score > best_score:
            best_quality = quality
            best_score = score
            best_pcs = cand
    return root_pc, best_quality, best_pcs


def _snap_tick(tick: int, grid: int) -> int:
    if grid <= 0:
        return int(tick)
    return int(round(int(tick) / grid) * grid)


def _comping_hits(start: int, end: int, beat: int):
    duration = max(0, int(end) - int(start))
    if duration <= beat:
        return [(int(start), 0)]
    if duration <= beat * 2:
        return [(int(start), 0), (int(start) + beat, -10)]

    hits = [(int(start), 0), (int(start) + beat * 2, -8)]
    if duration >= beat * 4:
        hits.append((int(start) + beat * 3, -14))
    return [(t, v) for t, v in hits if t < end]


def _topline_accents_from_contour(source_notes, chord_event, voicing, start: int, end: int, beat: int, half: int, velocity: int):
    duration = int(end) - int(start)
    if duration < beat * 2 or not source_notes:
        return []

    high = [
        n for n in source_notes
        if start <= int(n["start"]) < end and int(n["pitch"]) >= max(62, max(voicing) + 3)
    ]
    if len(high) < 2:
        return []

    high.sort(key=lambda n: (int(n["start"]), int(n["pitch"])))
    first = high[0]
    last = high[-1]
    direction = 1 if int(last["pitch"]) > int(first["pitch"]) else -1 if int(last["pitch"]) < int(first["pitch"]) else 0

    slots = _topline_slots(start, end, beat)
    if not slots:
        return []

    root = int(chord_event["root_pc"])
    allowed_pcs = set(chord_event["pcs"]) | {(root + 2) % 12, (root + 9) % 12}
    base_target = max(max(voicing) + 3, 64)
    current = _pitch_for_pc_near_any(allowed_pcs, 62, 84, base_target)

    accents = []
    max_count = 1 if duration < beat * 4 else 2
    for i, slot in enumerate(slots[:max_count]):
        if direction > 0:
            target = current + (2 if i else 0)
        elif direction < 0:
            target = current - (2 if i else 0)
        else:
            target = current
        pitch = _pitch_for_pc_near_any(allowed_pcs, 62, 84, target)
        if pitch <= max(voicing):
            pitch = _pitch_for_pc_near_any(allowed_pcs, max(voicing) + 1, 84, max(voicing) + 4)
        accents.append(
            {
                "start": slot,
                "end": min(end, slot + half),
                "pitch": pitch,
                "vel": max(42, min(96, velocity - 6)),
            }
        )
        current = pitch
    return accents


def _topline_slots(start: int, end: int, beat: int):
    duration = int(end) - int(start)
    slots = []
    if duration >= beat * 2:
        slots.append(int(start) + beat)
    if duration >= beat * 4:
        slots.append(int(start) + beat * 3)
    return [s for s in slots if int(start) < s < int(end)]


def _pitch_for_pc_near_any(pcs, low: int, high: int, target: int) -> int:
    candidates = [p for p in range(low, high + 1) if p % 12 in pcs]
    if not candidates:
        return max(low, min(high, target))
    return min(candidates, key=lambda p: abs(p - target))


def _median_velocity(notes) -> int:
    velocities = sorted(int(n["vel"]) for n in notes if int(n.get("vel", 0)) > 0)
    if not velocities:
        return 72
    return max(45, min(95, velocities[len(velocities) // 2]))


def _pitch_for_pc(pc: int, low: int, high: int, target: int) -> int:
    candidates = [p for p in range(low, high + 1) if p % 12 == pc]
    if not candidates:
        return max(low, min(high, target))
    return min(candidates, key=lambda p: abs(p - target))


def _voice_left_root(root_pc: int, previous: Optional[int]) -> int:
    target = previous if previous is not None else 43
    return _pitch_for_pc(root_pc, 36, 52, target)


def _voice_right_hand(chord_event, previous):
    root_pc = int(chord_event["root_pc"])
    pcs = set(chord_event["pcs"])
    third_pcs = {(root_pc + 3) % 12, (root_pc + 4) % 12}
    seventh_pcs = {(root_pc + 10) % 12, (root_pc + 11) % 12}

    priority = []
    for pc in sorted(pcs):
        if pc in third_pcs:
            priority.append(pc)
    for pc in sorted(pcs):
        if pc in seventh_pcs and pc not in priority:
            priority.append(pc)
    for pc in sorted(pcs):
        if pc != root_pc and pc not in priority:
            priority.append(pc)
    if len(priority) < 2 and root_pc in pcs:
        priority.append(root_pc)

    priority = priority[:3]
    target_center = int(sum(previous) / len(previous)) if previous else 64
    voiced = sorted({_pitch_for_pc(pc, 55, 76, target_center) for pc in priority})

    while voiced and voiced[-1] - voiced[0] > 14:
        if len(voiced) <= 2:
            break
        voiced.pop(0)
    return voiced


def _remove_overlaps_by_pitch(notes):
    by_pitch = defaultdict(list)
    for n in notes:
        by_pitch[int(n["pitch"])].append(dict(n))

    cleaned = []
    for pitch, arr in by_pitch.items():
        arr.sort(key=lambda n: (int(n["start"]), int(n["end"])))
        for i, n in enumerate(arr):
            if i + 1 < len(arr):
                n["end"] = min(int(n["end"]), max(int(n["start"]) + 1, int(arr[i + 1]["start"])))
            if int(n["end"]) > int(n["start"]):
                cleaned.append(n)
    return sorted(cleaned, key=lambda n: (n["start"], n["pitch"]))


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


def _make_note_track(notes, channel: int, name: str, ticks_per_beat: int) -> mido.MidiTrack:
    trk = mido.MidiTrack()
    trk.append(mido.MetaMessage("track_name", name=name, time=0))
    trk.append(mido.Message("program_change", program=0, channel=channel, time=0))
    events = []
    for n in notes:
        vel = max(35, min(110, n["vel"]))
        events.append((n["start"], 0, mido.Message("note_on", note=n["pitch"], velocity=vel, channel=channel, time=0)))
        events.append((n["end"], 1, mido.Message("note_off", note=n["pitch"], velocity=64, channel=channel, time=0)))
    events.sort(key=lambda x: (x[0], x[1]))
    last = 0
    for t, _, msg in events:
        msg.time = max(0, t - last)
        trk.append(msg)
        last = t
    trk.append(mido.MetaMessage("end_of_track", time=0))
    return trk


def write_midi_two_hands(src: mido.MidiFile, right_notes, left_notes, outfile: str):
    out = mido.MidiFile(type=1, ticks_per_beat=src.ticks_per_beat)
    meta_track = mido.MidiTrack()
    for msg in (src.tracks[0] if src.tracks else []):
        if msg.is_meta:
            meta_track.append(msg.copy())
    if not any(getattr(m, "type", None) == "end_of_track" for m in meta_track):
        meta_track.append(mido.MetaMessage("end_of_track", time=0))
    out.tracks.append(meta_track)
    out.tracks.append(_make_note_track(right_notes, 0, "Piano Right", src.ticks_per_beat))
    out.tracks.append(_make_note_track(left_notes, 1, "Piano Left", src.ticks_per_beat))
    out.save(outfile)


def summarize(notes):
    by_onset = defaultdict(int)
    for n in notes:
        by_onset[n["start"]] += 1
    max_poly = max(by_onset.values()) if by_onset else 0
    prange = (min(n["pitch"] for n in notes), max(n["pitch"] for n in notes)) if notes else (0, 0)
    return max_poly, prange


def postprocess_piano_midi(
    input_midi: str,
    output_midi: Optional[str] = None,
    track_index: Optional[int] = None,
    chord_midi: Optional[str] = None,
):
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
    q = max(1, mid.ticks_per_beat // 2)
    chord_events = collect_chord_events(chord_midi, mid.ticks_per_beat) if chord_midi else []
    if chord_events:
        new_notes = refine_generated_piano_with_chords(mid, notes, chord_events)
        if not new_notes:
            new_notes, _, q = process_for_playability(mid, notes)
    else:
        new_notes, _, q = process_for_playability(mid, notes)
    new_poly, new_range = summarize(new_notes)

    MIDDLE_C = 60
    right_notes = [n for n in new_notes if n["pitch"] >= MIDDLE_C]
    left_notes = [n for n in new_notes if n["pitch"] < MIDDLE_C]

    if os.path.abspath(output_path) == os.path.abspath(input_midi):
        tmp_output = output_path + ".tmp.mid"
        write_midi_two_hands(mid, right_notes, left_notes, tmp_output)
        os.replace(tmp_output, output_path)
    else:
        write_midi_two_hands(mid, right_notes, left_notes, output_path)

    return {
        "input": input_midi,
        "output": output_path,
        "notes_before": len(notes),
        "notes_after": len(new_notes),
        "polyphony_before": orig_poly,
        "polyphony_after": new_poly,
        "pitch_range_before": orig_range,
        "pitch_range_after": new_range,
        "split_threshold": 60,
        "quantize_ticks": q,
        "track_index": target_track_index,
        "channel": target_channel,
        "chord_reference": chord_midi,
        "chord_events": len(chord_events),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", default="test_arranged.mid")
    ap.add_argument("--output", default=None)
    ap.add_argument("--track-index", type=int, default=None)
    ap.add_argument("--chord-midi", default=None)
    args = ap.parse_args()

    result = postprocess_piano_midi(args.input, args.output, args.track_index, args.chord_midi)

    print(f"input={result['input']}")
    print(f"output={result['output']}")
    print(f"notes: {result['notes_before']} -> {result['notes_after']}")
    print(f"polyphony(max onset): {result['polyphony_before']} -> {result['polyphony_after']}")
    print(f"pitch range: {result['pitch_range_before']} -> {result['pitch_range_after']}")
    print(f"split threshold={result['split_threshold']}, quantize_ticks={result['quantize_ticks']}")
    print(f"replaced_track_index={result['track_index']}, channel={result['channel']}")
    if result["chord_reference"]:
        print(f"chord reference={result['chord_reference']}, events={result['chord_events']}")


if __name__ == "__main__":
    main()
