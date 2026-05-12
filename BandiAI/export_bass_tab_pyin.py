from __future__ import annotations

import argparse
import html
from dataclasses import dataclass
from pathlib import Path

import pretty_midi


DEFAULT_INPUT = Path("bandi_poc_output\midi\그대에게2_bass_pyin_clean.mid")
DEFAULT_OUTPUT = Path("bandi_poc_output/score/그대에게2_bass_tab_v2.musicxml")
DEFAULT_TITLE = "그대에게2 Bass TAB"
DEFAULT_OUTPUT_DIR = Path("bandi_poc_output/score")
DEFAULT_BPM = 125.0
DIVISIONS = 4
DEFAULT_FILL_REST_DIVISIONS = 3

# MusicXML TAB string numbers: 1 is the highest string, 4 is the lowest.
BASS_STRINGS = [
    (1, 43),  # G2
    (2, 38),  # D2
    (3, 33),  # A1
    (4, 28),  # E1
]


@dataclass
class TabNote:
    pitch: int
    velocity: int
    start_division: int
    duration_divisions: int
    string: int
    fret: int


def ensure_exists(path: Path, desc: str) -> None:
    if not path.exists():
        raise FileNotFoundError(f"{desc} does not exist: {path}")


def ensure_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)


def score_output_path(output_dir: Path, title: str) -> Path:
    return output_dir / f"{title}_bass_tab_v2.musicxml"


def infer_score_title(midi_path: Path) -> str:
    suffix = "_bass_pyin_clean"
    if midi_path.stem.endswith(suffix):
        return midi_path.stem[: -len(suffix)]
    return midi_path.stem


def measure_divisions(beats: int, beat_type: int) -> int:
    return int(round(DIVISIONS * beats * 4 / beat_type))


def quantize_to_division(time_seconds: float, bpm: float) -> int:
    quarter_seconds = 60.0 / bpm
    return round(time_seconds / quarter_seconds * DIVISIONS)


def collect_notes(midi_path: Path, bpm: float) -> list[pretty_midi.Note]:
    pm = pretty_midi.PrettyMIDI(str(midi_path))
    notes: list[pretty_midi.Note] = []
    for instrument in pm.instruments:
        if instrument.is_drum:
            continue
        notes.extend(instrument.notes)

    return sorted(notes, key=lambda note: (note.start, note.end, -note.velocity))


def string_fret_candidates(pitch: int, max_fret: int) -> list[tuple[int, int]]:
    candidates: list[tuple[int, int]] = []
    for string, open_pitch in BASS_STRINGS:
        fret = pitch - open_pitch
        if 0 <= fret <= max_fret:
            candidates.append((string, fret))
    return candidates


def choose_string_fret(
    pitch: int,
    previous: tuple[int, int] | None,
    recent_positions: list[tuple[int, int]],
    recent_pitches: list[int],
    max_fret: int,
) -> tuple[int, int] | None:
    candidates = string_fret_candidates(pitch, max_fret=max_fret)
    if not candidates:
        return None

    def score(candidate: tuple[int, int]) -> tuple[float, int, int]:
        string, fret = candidate

        current_position = average_recent_fret(recent_positions)
        position_cost = 0.0
        if current_position is not None:
            position_cost = abs(fret - current_position) * 1.8

        fret_movement_cost = 0.0
        weak_string_movement_cost = 0.0
        if previous is not None:
            prev_string, prev_fret = previous
            fret_movement_cost = abs(fret - prev_fret) * 2.0
            weak_string_movement_cost = abs(string - prev_string) * 0.75

        high_fret_penalty = 0.0
        if fret > 12:
            high_fret_penalty = 20.0
        elif fret > 9:
            high_fret_penalty = 4.0

        same_string_penalty = 0.0
        if should_penalize_same_string(
            string=string,
            pitch=pitch,
            recent_positions=recent_positions,
            recent_pitches=recent_pitches,
        ):
            same_string_penalty = 3.0

        same_pitch_bonus = 0.0
        if previous is not None and recent_pitches and pitch == recent_pitches[-1]:
            if candidate == previous:
                same_pitch_bonus = -12.0

        total_cost = (
            position_cost
            + fret_movement_cost
            + weak_string_movement_cost
            + high_fret_penalty
            + same_string_penalty
            + same_pitch_bonus
        )
        return (total_cost, fret, string)

    return min(candidates, key=score)


def average_recent_fret(
    recent_positions: list[tuple[int, int]],
    history_size: int = 4,
) -> float | None:
    recent_frets = [fret for _string, fret in recent_positions[-history_size:]]
    if not recent_frets:
        return None
    return sum(recent_frets) / len(recent_frets)


def should_penalize_same_string(
    string: int,
    pitch: int,
    recent_positions: list[tuple[int, int]],
    recent_pitches: list[int],
    history_size: int = 4,
) -> bool:
    recent_positions = recent_positions[-history_size:]
    recent_pitches = recent_pitches[-history_size:]
    if len(recent_positions) < history_size or len(recent_pitches) < history_size:
        return False

    recent_strings = [position[0] for position in recent_positions]
    if any(recent_string != string for recent_string in recent_strings):
        return False

    pitch_set = set(recent_pitches + [pitch])
    if len(pitch_set) <= 1:
        return False

    return True


def midi_to_tab_notes(
    midi_path: Path,
    bpm: float,
    max_fret: int,
) -> list[TabNote]:
    ensure_exists(midi_path, "Input bass MIDI")

    previous_position: tuple[int, int] | None = None
    recent_positions: list[tuple[int, int]] = []
    recent_pitches: list[int] = []
    tab_notes: list[TabNote] = []

    for note in collect_notes(midi_path, bpm=bpm):
        start_division = quantize_to_division(note.start, bpm=bpm)
        end_division = quantize_to_division(note.end, bpm=bpm)
        duration_divisions = max(1, end_division - start_division)

        position = choose_string_fret(
            note.pitch,
            previous=previous_position,
            recent_positions=recent_positions,
            recent_pitches=recent_pitches,
            max_fret=max_fret,
        )
        if position is None:
            continue

        string, fret = position
        previous_position = position
        recent_positions.append(position)
        recent_pitches.append(note.pitch)
        tab_notes.append(
            TabNote(
                pitch=note.pitch,
                velocity=note.velocity,
                start_division=start_division,
                duration_divisions=duration_divisions,
                string=string,
                fret=fret,
            )
        )

    return tab_notes


def fill_short_rests_between_tab_notes(
    tab_notes: list[TabNote],
    max_fill_rest_divisions: int,
) -> list[TabNote]:
    if not tab_notes:
        return tab_notes

    sorted_notes = sorted(tab_notes, key=lambda item: (item.start_division, item.duration_divisions))
    normalized: list[TabNote] = []

    for note in sorted_notes:
        if normalized:
            previous = normalized[-1]
            previous_end = previous.start_division + previous.duration_divisions
            if note.start_division < previous_end:
                previous.duration_divisions = max(1, note.start_division - previous.start_division)

        normalized.append(
            TabNote(
                pitch=note.pitch,
                velocity=note.velocity,
                start_division=note.start_division,
                duration_divisions=max(1, note.duration_divisions),
                string=note.string,
                fret=note.fret,
            )
        )

    for index, note in enumerate(normalized[:-1]):
        next_note = normalized[index + 1]
        note_end = note.start_division + note.duration_divisions
        gap = next_note.start_division - note_end
        if 0 < gap <= max_fill_rest_divisions:
            note.duration_divisions += gap

    return [note for note in normalized if note.duration_divisions > 0]


def normalize_tab_rhythm_grid(tab_notes: list[TabNote]) -> list[TabNote]:
    if not tab_notes:
        return tab_notes

    sorted_notes = sorted(tab_notes, key=lambda item: (item.start_division, item.duration_divisions))
    normalized: list[TabNote] = []

    for index, note in enumerate(sorted_notes):
        previous_note = sorted_notes[index - 1] if index > 0 else None
        next_note = sorted_notes[index + 1] if index + 1 < len(sorted_notes) else None

        start = note.start_division
        if start % 2 == 1:
            same_pitch_context = (
                (previous_note is not None and previous_note.pitch == note.pitch)
                or (next_note is not None and next_note.pitch == note.pitch)
            )
            passing_tone_context = (
                previous_note is not None
                and next_note is not None
                and previous_note.pitch != note.pitch
                and next_note.pitch != note.pitch
            )
            if same_pitch_context and not passing_tone_context:
                start -= 1

        if normalized and start <= normalized[-1].start_division:
            previous = normalized[-1]
            if previous.pitch == note.pitch:
                previous.duration_divisions = max(
                    previous.duration_divisions,
                    start + note.duration_divisions - previous.start_division,
                )
                continue
            start = previous.start_division + max(1, previous.duration_divisions)

        normalized.append(
            TabNote(
                pitch=note.pitch,
                velocity=note.velocity,
                start_division=start,
                duration_divisions=note.duration_divisions,
                string=note.string,
                fret=note.fret,
            )
        )

    return normalized


def normalize_tab_durations(tab_notes: list[TabNote]) -> list[TabNote]:
    normalized: list[TabNote] = []

    for note in sorted(tab_notes, key=lambda item: (item.start_division, item.duration_divisions)):
        duration = note.duration_divisions
        if duration == 3:
            duration = 2
        elif duration == 5:
            duration = 4
        elif duration == 6:
            duration = 4
        elif duration == 7:
            duration = 8

        normalized.append(
            TabNote(
                pitch=note.pitch,
                velocity=note.velocity,
                start_division=note.start_division,
                duration_divisions=max(1, duration),
                string=note.string,
                fret=note.fret,
            )
        )

    return normalized


def pitch_to_step_alter_octave(pitch: int) -> tuple[str, int, int]:
    names = [
        ("C", 0),
        ("C", 1),
        ("D", 0),
        ("D", 1),
        ("E", 0),
        ("F", 0),
        ("F", 1),
        ("G", 0),
        ("G", 1),
        ("A", 0),
        ("A", 1),
        ("B", 0),
    ]
    step, alter = names[pitch % 12]
    octave = pitch // 12 - 1
    return step, alter, octave


def duration_type(duration: int) -> str:
    if duration >= 16:
        return "whole"
    if duration >= 8:
        return "half"
    if duration >= 4:
        return "quarter"
    if duration >= 2:
        return "eighth"
    return "16th"


def note_xml(note: TabNote) -> str:
    step, alter, octave = pitch_to_step_alter_octave(note.pitch)
    alter_xml = f"\n          <alter>{alter}</alter>" if alter else ""
    note_type = duration_type(note.duration_divisions)

    return f"""      <note>
        <pitch>
          <step>{step}</step>{alter_xml}
          <octave>{octave}</octave>
        </pitch>
        <duration>{note.duration_divisions}</duration>
        <voice>1</voice>
        <type>{note_type}</type>
        <notations>
          <technical>
            <string>{note.string}</string>
            <fret>{note.fret}</fret>
          </technical>
        </notations>
      </note>"""


def rest_xml(duration: int) -> str:
    return f"""      <note>
        <rest />
        <duration>{duration}</duration>
        <voice>1</voice>
        <type>{duration_type(duration)}</type>
      </note>"""


def split_event(start: int, duration: int, measure_length: int) -> list[tuple[int, int]]:
    pieces: list[tuple[int, int]] = []
    cursor = start
    remaining = duration
    while remaining > 0:
        measure_remaining = measure_length - (cursor % measure_length)
        piece_duration = min(remaining, measure_remaining)
        pieces.append((cursor, piece_duration))
        cursor += piece_duration
        remaining -= piece_duration
    return pieces


def build_measure_events(tab_notes: list[TabNote], measure_length: int) -> dict[int, list[str]]:
    measure_events: dict[int, list[str]] = {}
    cursor = 0

    for note in sorted(tab_notes, key=lambda item: item.start_division):
        if note.start_division > cursor:
            for rest_start, rest_duration in split_event(
                cursor,
                note.start_division - cursor,
                measure_length=measure_length,
            ):
                measure_number = rest_start // measure_length + 1
                measure_events.setdefault(measure_number, []).append(rest_xml(rest_duration))

        for note_start, note_duration in split_event(
            note.start_division,
            note.duration_divisions,
            measure_length=measure_length,
        ):
            measure_number = note_start // measure_length + 1
            split_note = TabNote(
                pitch=note.pitch,
                velocity=note.velocity,
                start_division=note_start,
                duration_divisions=note_duration,
                string=note.string,
                fret=note.fret,
            )
            measure_events.setdefault(measure_number, []).append(note_xml(split_note))

        cursor = max(cursor, note.start_division + note.duration_divisions)

    return measure_events


def write_tab_musicxml(
    tab_notes: list[TabNote],
    output_xml: Path,
    title: str,
    bpm: float,
    beats: int,
    beat_type: int,
    fill_rest_divisions: int,
) -> None:
    ensure_dir(output_xml.parent)
    tab_notes = normalize_tab_rhythm_grid(tab_notes)
    tab_notes = normalize_tab_durations(tab_notes)
    tab_notes = fill_short_rests_between_tab_notes(
        tab_notes,
        max_fill_rest_divisions=fill_rest_divisions,
    )
    measure_length = measure_divisions(beats=beats, beat_type=beat_type)
    measure_events = build_measure_events(tab_notes, measure_length=measure_length)
    last_measure = max(measure_events.keys(), default=1)
    escaped_title = html.escape(title)

    measures: list[str] = []
    for measure_number in range(1, last_measure + 1):
        attributes = ""
        direction = ""
        if measure_number == 1:
            attributes = f"""      <attributes>
        <divisions>{DIVISIONS}</divisions>
        <key>
          <fifths>0</fifths>
        </key>
        <time>
          <beats>{beats}</beats>
          <beat-type>{beat_type}</beat-type>
        </time>
        <clef>
          <sign>TAB</sign>
          <line>4</line>
        </clef>
        <staff-details>
          <staff-lines>4</staff-lines>
          <staff-tuning line=\"1\">
            <tuning-step>E</tuning-step>
            <tuning-octave>1</tuning-octave>
          </staff-tuning>
          <staff-tuning line=\"2\">
            <tuning-step>A</tuning-step>
            <tuning-octave>1</tuning-octave>
          </staff-tuning>
          <staff-tuning line=\"3\">
            <tuning-step>D</tuning-step>
            <tuning-octave>2</tuning-octave>
          </staff-tuning>
          <staff-tuning line=\"4\">
            <tuning-step>G</tuning-step>
            <tuning-octave>2</tuning-octave>
          </staff-tuning>
        </staff-details>
      </attributes>"""
            direction = f"""      <direction placement=\"above\">
        <direction-type>
          <metronome parentheses=\"no\">
            <beat-unit>quarter</beat-unit>
            <per-minute>{bpm:g}</per-minute>
          </metronome>
        </direction-type>
        <sound tempo=\"{bpm:g}\" />
      </direction>"""

        body = "\n".join(measure_events.get(measure_number, []))
        measures.append(
            f"""    <measure number=\"{measure_number}\">
{attributes}
{direction}
{body}
    </measure>"""
        )

    xml = f"""<?xml version=\"1.0\" encoding=\"UTF-8\"?>
<!DOCTYPE score-partwise PUBLIC \"-//Recordare//DTD MusicXML 3.1 Partwise//EN\" \"http://www.musicxml.org/dtds/partwise.dtd\">
<score-partwise version=\"3.1\">
  <work>
    <work-title>{escaped_title}</work-title>
  </work>
  <movement-title>{escaped_title}</movement-title>
  <part-list>
    <score-part id=\"P1\">
      <part-name>Bass TAB</part-name>
      <score-instrument id=\"P1-I1\">
        <instrument-name>Electric Bass</instrument-name>
      </score-instrument>
      <midi-instrument id=\"P1-I1\">
        <midi-channel>1</midi-channel>
        <midi-program>34</midi-program>
      </midi-instrument>
    </score-part>
  </part-list>
  <part id=\"P1\">
{chr(10).join(measures)}
  </part>
</score-partwise>
"""
    output_xml.write_text(xml, encoding="utf-8")
    print(f"[OK] Bass TAB MusicXML: {output_xml}")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="BANDI PoC: bass MIDI -> bass TAB MusicXML")
    parser.add_argument(
        "input_midi",
        type=Path,
        nargs="?",
        help="Input bass MIDI path, for example bandi_poc_output/midi/happy_bass_pyin_clean.mid.",
    )
    parser.add_argument(
        "--input",
        dest="input_option",
        type=Path,
        default=DEFAULT_INPUT,
        help=f"Input bass MIDI path. Used when positional input_midi is omitted. Default: {DEFAULT_INPUT}",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help=f"Output TAB MusicXML path. Default: {DEFAULT_OUTPUT_DIR}/{{title}}_bass_tab_v2.musicxml",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=DEFAULT_OUTPUT_DIR,
        help=f"Directory for generated MusicXML files. Default: {DEFAULT_OUTPUT_DIR}",
    )
    parser.add_argument(
        "--title",
        type=str,
        default=None,
        help=f"Score title. Default: {DEFAULT_TITLE}.",
    )
    parser.add_argument(
        "--bpm",
        type=float,
        default=None,
        help=f"BPM used to quantize TAB. Default: {DEFAULT_BPM}.",
    )
    parser.add_argument("--beats", type=int, choices=[3, 4], default=4)
    parser.add_argument("--beat-type", type=int, default=4)
    parser.add_argument(
        "--max-fret",
        type=int,
        default=12,
        help="Highest fret allowed for beginner-friendly TAB. Default: 12.",
    )
    parser.add_argument(
        "--fill-rest-divisions",
        type=int,
        default=DEFAULT_FILL_REST_DIVISIONS,
        help="Fill TAB rests up to this many MusicXML divisions. 1=16th, 2=8th. Default: 2.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    input_midi = args.input_midi or args.input_option
    title = args.title or infer_score_title(input_midi)
    bpm = args.bpm or DEFAULT_BPM
    output_xml = args.output or (
        DEFAULT_OUTPUT if title == DEFAULT_TITLE else score_output_path(args.output_dir, title)
    )

    tab_notes = midi_to_tab_notes(
        midi_path=input_midi,
        bpm=bpm,
        max_fret=args.max_fret,
    )
    write_tab_musicxml(
        tab_notes=tab_notes,
        output_xml=output_xml,
        title=title,
        bpm=bpm,
        beats=args.beats,
        beat_type=args.beat_type,
        fill_rest_divisions=args.fill_rest_divisions,
    )


if __name__ == "__main__":
    main()
