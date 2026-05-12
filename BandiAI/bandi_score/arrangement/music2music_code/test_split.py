from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

from collections import defaultdict

import pretty_midi
from basic_pitch import ICASSP_2022_MODEL_PATH
from basic_pitch.inference import predict_and_save

def run_command(command: list[str]) -> None:
    print(f"\n[RUN] {' '.join(command)}")
    try:
        subprocess.run(command, check=True)
    except subprocess.CalledProcessError as exc:
        raise RuntimeError(f"명령 실행 실패: {' '.join(command)}") from exc


def ensure_exists(path: Path, desc: str) -> None:
    if not path.exists():
        raise FileNotFoundError(f"{desc} 파일/경로가 없습니다: {path}")


def ensure_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)


def separate_with_demucs(
    input_audio: Path,
    output_root: Path,
    model_name: str = "htdemucs",
    device: str = "cpu",
) -> Path:
    ensure_exists(input_audio, "입력 오디오")
    ensure_dir(output_root)

    cmd = [
        sys.executable,
        "-m",
        "demucs.separate",
        "-n",
        model_name,
        "-o",
        str(output_root),
        "--device",
        device,
        str(input_audio),
    ]
    run_command(cmd)

    stem_dir = output_root / model_name / input_audio.stem
    ensure_exists(stem_dir, "Demucs 출력 stem 디렉토리")
    return stem_dir


def convert_audio_to_midi(input_wav: Path, output_dir: Path) -> Path:
    ensure_exists(input_wav, "MIDI 변환 입력 wav")
    ensure_dir(output_dir)

    predict_and_save(
        [str(input_wav)],
        str(output_dir),
        save_midi=True,
        sonify_midi=False,
        save_model_outputs=False,
        save_notes=False,
        model_or_model_path=ICASSP_2022_MODEL_PATH,
    )

    midi_files = list(output_dir.glob("*.mid"))
    if not midi_files:
        raise FileNotFoundError(f"Basic Pitch MIDI 결과가 없습니다: {output_dir}")

    return midi_files[0]

def clean_vocal_melody_midi(
    input_mid: Path,
    output_mid: Path,
    min_pitch: int = 48,   # C3
    max_pitch: int = 84,   # C6
    min_duration: float = 0.08,
) -> Path:
    ensure_exists(input_mid, "보컬 MIDI")

    midi = pretty_midi.PrettyMIDI(str(input_mid))

    notes = []
    for inst in midi.instruments:
        if inst.is_drum:
            continue

        for note in inst.notes:
            duration = note.end - note.start

            if duration < min_duration:
                continue

            if not (min_pitch <= note.pitch <= max_pitch):
                continue

            notes.append(note)

    if not notes:
        raise ValueError("정리할 보컬 note가 없습니다.")

    # 시작 시간 기준 정렬
    notes.sort(key=lambda n: (n.start, -n.velocity, -n.pitch))

    # 같은 시간대에 여러 음이 있으면 하나만 선택
    grouped = defaultdict(list)
    for note in notes:
        onset = round(note.start, 2)
        grouped[onset].append(note)

    selected = []

    for onset, ns in grouped.items():
        # 보컬은 보통 단선율이므로 velocity 높은 음 우선
        # 동률이면 pitch가 너무 낮은 음보다 높은 음을 선택
        best = sorted(ns, key=lambda n: (n.velocity, n.pitch), reverse=True)[0]
        selected.append(best)

    selected.sort(key=lambda n: n.start)

    # 겹치는 음 정리
    cleaned = []
    for note in selected:
        if not cleaned:
            cleaned.append(note)
            continue

        prev = cleaned[-1]

        if note.start < prev.end:
            # 이전 음을 다음 음 시작 직전까지 자름
            prev.end = max(prev.start + min_duration, note.start)

        if note.end > note.start:
            cleaned.append(note)

    # 저장
    out_pm = pretty_midi.PrettyMIDI(initial_tempo=120)
    vocal_inst = pretty_midi.Instrument(program=0, name="Vocal Melody")

    for note in cleaned:
        vocal_inst.notes.append(
            pretty_midi.Note(
                velocity=min(max(note.velocity, 40), 100),
                pitch=note.pitch,
                start=note.start,
                end=note.end,
            )
        )

    out_pm.instruments.append(vocal_inst)
    out_pm.write(str(output_mid))

    return output_mid

def split_other_midi_to_roles(other_mid: Path, output_dir: Path) -> tuple[Path, Path]:
    ensure_exists(other_mid, "other MIDI")
    ensure_dir(output_dir)

    midi = pretty_midi.PrettyMIDI(str(other_mid))

    notes = []
    for inst in midi.instruments:
        if inst.is_drum:
            continue
        notes.extend(inst.notes)

    groups = defaultdict(list)

    for note in notes:
        onset = round(note.start, 2)
        groups[onset].append(note)

    chord_notes = []
    lead_notes = []

    for onset, ns in groups.items():
        if len(ns) >= 2:
            chord_notes.extend(ns)
        else:
            note = ns[0]
            duration = note.end - note.start

            if note.pitch < 55 and duration >= 0.25:
                chord_notes.append(note)
            else:
                lead_notes.append(note)

    def save_role_midi(role_notes, program: int, name: str) -> Path:
        pm = pretty_midi.PrettyMIDI(initial_tempo=120)
        inst = pretty_midi.Instrument(program=program, name=name)

        for n in role_notes:
            inst.notes.append(
                pretty_midi.Note(
                    velocity=n.velocity,
                    pitch=n.pitch,
                    start=n.start,
                    end=n.end,
                )
            )

        pm.instruments.append(inst)

        out_path = output_dir / f"{name}.mid"
        pm.write(str(out_path))
        return out_path

    chord_mid = save_role_midi(
        chord_notes,
        program=26,
        name="chord_role_guitar1",
    )

    lead_mid = save_role_midi(
        lead_notes,
        program=29,
        name="lead_role_guitar2",
    )

    return chord_mid, lead_mid

def run_pipeline(
    input_audio: Path,
    work_dir: Path,
    demucs_model: str,
    device: str,
) -> None:
    ensure_exists(input_audio, "입력 오디오")
    ensure_dir(work_dir)

    separated_root = work_dir / "separated"

    print("\n=== 1) Demucs 분리 ===")
    stem_dir = separate_with_demucs(
        input_audio=input_audio,
        output_root=separated_root,
        model_name=demucs_model,
        device=device,
    )
    print(f"[OK] stem 폴더: {stem_dir}")

    vocals_wav = stem_dir / "vocals.wav"
    drums_wav = stem_dir / "drums.wav"
    bass_wav = stem_dir / "bass.wav"
    other_wav = stem_dir / "other.wav"

    ensure_exists(vocals_wav, "vocals.wav")
    ensure_exists(drums_wav, "drums.wav")
    ensure_exists(bass_wav, "bass.wav")
    ensure_exists(other_wav, "other.wav")

    print("\n=== 완료 ===")
    print(f"- Stem 폴더: {stem_dir}")
    print(f"- vocals: {vocals_wav}")
    print(f"- drums : {drums_wav}")
    print(f"- bass  : {bass_wav}")
    print(f"- other : {other_wav}")

    # print("\n=== 2) other.wav -> MIDI 변환 ===")
    # midi_dir = work_dir / "midi"
    # other_mid = convert_audio_to_midi(
    #     input_wav=other_wav,
    #     output_dir=midi_dir,
    # )
    # print(f"[OK] other MIDI: {other_mid}")

    # print("\n=== 3) other MIDI -> chord / lead role 분리 ===")
    # role_dir = work_dir / "roles"
    # chord_mid, lead_mid = split_other_midi_to_roles(
    #     other_mid=other_mid,
    #     output_dir=role_dir,
    # )
    # print(f"[OK] chord role: {chord_mid}")
    # print(f"[OK] lead role : {lead_mid}")
    # =========================
    # vocal MIDI
    # =========================
    print("\n=== 2) vocals.wav -> vocal_melody.mid 변환 ===")

    # 먼저 경로 선언
    vocal_midi_dir = work_dir / "midi" / "vocal"

    # raw MIDI 생성
    vocal_raw_mid = convert_audio_to_midi(
        input_wav=vocals_wav,
        output_dir=vocal_midi_dir,
    )

    print(f"[OK] vocal raw MIDI: {vocal_raw_mid}")

    # melody 정리
    vocal_clean_mid = clean_vocal_melody_midi(
        input_mid=vocal_raw_mid,
        output_mid=vocal_midi_dir / "vocal_melody_clean.mid",
    )

    print(f"[OK] vocal clean MIDI: {vocal_clean_mid}")
    
    print("\n=== 3) bass.wav -> bass.mid 변환 ===")
    bass_midi_dir = work_dir / "midi" / "bass"
    bass_mid = convert_audio_to_midi(
        input_wav=bass_wav,
        output_dir=bass_midi_dir,
    )
    print(f"[OK] bass MIDI: {bass_mid}")


    print("\n=== 4) other.wav는 MIDI 변환하지 않고 코드 추출 대상으로 보류 ===")
    print(f"[INFO] other wav: {other_wav}")


    print("\n=== 5) drums.wav는 MIDI 변환하지 않고 패턴 추출 대상으로 보류 ===")
    print(f"[INFO] drums wav: {drums_wav}")

def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="BANDI PoC: audio -> stems")
    parser.add_argument("input_audio", type=Path, help="입력 오디오 파일 경로 (예: ./song.mp3)")
    parser.add_argument(
        "--work-dir",
        type=Path,
        default=Path("./bandi_poc_output"),
        help="출력 작업 폴더",
    )
    parser.add_argument(
        "--demucs-model",
        type=str,
        default="htdemucs",
        help="Demucs 모델명 (기본값: htdemucs)",
    )
    parser.add_argument(
        "--device",
        type=str,
        default="cpu",
        choices=["cpu", "cuda"],
        help="Demucs 실행 디바이스",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    run_pipeline(
        input_audio=args.input_audio,
        work_dir=args.work_dir,
        demucs_model=args.demucs_model,
        device=args.device,
    )