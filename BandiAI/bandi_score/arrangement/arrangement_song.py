from __future__ import annotations

import argparse
import sys
from pathlib import Path

THIS_DIR = Path(__file__).resolve().parent
CODE_ROOT = str((THIS_DIR / "music2music_code").resolve())
M2M_ROOT = str((THIS_DIR / "music2music_code" / "m2m").resolve())
REMI_Z_ROOT = str((THIS_DIR / "REMI-z").resolve())
if REMI_Z_ROOT not in sys.path:
    sys.path.insert(0, REMI_Z_ROOT)
if M2M_ROOT not in sys.path:
    sys.path.insert(0, M2M_ROOT)
if CODE_ROOT not in sys.path:
    sys.path.insert(0, CODE_ROOT)
sys.path.append(".")
sys.path.append("..")

from api.arranger import BandArranger, DrumArranger, PianoArranger
from remi_z import MultiTrack


def _resolve_path(p: str | Path, base: Path) -> Path:
    path = Path(p)
    if not path.is_absolute():
        path = (base / path).resolve()
    return path


def _get_latest_checkpoint(out_dir: Path) -> Path:
    logs_dir = out_dir / "lightning_logs"
    if not logs_dir.exists():
        raise FileNotFoundError(f"lightning_logs not found: {logs_dir}")

    version_dirs = [p for p in logs_dir.glob("version_*") if p.is_dir()]
    if not version_dirs:
        raise FileNotFoundError(f"No version_* directories found under: {logs_dir}")

    def _version_num(p: Path) -> int:
        try:
            return int(p.name.split("_")[-1])
        except Exception:
            return -1

    version_dirs.sort(key=lambda p: (_version_num(p), p.stat().st_mtime), reverse=True)

    for vdir in version_dirs:
        ckpt_dir = vdir / "checkpoints"
        if not ckpt_dir.exists():
            continue
        ckpts = [p for p in ckpt_dir.glob("*.ckpt") if p.is_file()]
        if ckpts:
            ckpts.sort(key=lambda p: p.stat().st_mtime, reverse=True)
            return ckpts[0]

    raise FileNotFoundError(f"No .ckpt found under: {logs_dir}")


def _align_bars_for_merge(base_mt: MultiTrack, add_mt: MultiTrack) -> tuple[MultiTrack, MultiTrack]:
    n_base = len(base_mt.bars)
    n_add = len(add_mt.bars)
    if n_base == n_add:
        return base_mt, add_mt

    if n_base == 0 or n_add == 0:
        raise ValueError("Arrangement produced zero bars.")

    if n_base < n_add:
        padded = list(base_mt.bars)
        last_bar = base_mt.bars[-1]
        for _ in range(n_add - n_base):
            padded.append(last_bar)
        base_mt = MultiTrack.from_bars(padded)
    else:
        padded = list(add_mt.bars)
        last_bar = add_mt.bars[-1]
        for _ in range(n_base - n_add):
            padded.append(last_bar)
        add_mt = MultiTrack.from_bars(padded)
    return base_mt, add_mt


def _apply_reference_timing(target_mt: MultiTrack, ref_mt: MultiTrack) -> MultiTrack:
    target_mt, ref_mt = _align_bars_for_merge(target_mt, ref_mt)
    for i in range(len(target_mt.bars)):
        target_mt.bars[i].tempo = ref_mt.bars[i].tempo
        target_mt.bars[i].time_signature = ref_mt.bars[i].time_signature
    target_mt.update_ts_and_tempo()
    return target_mt


def _keep_basic_drum_kit(mt: MultiTrack) -> MultiTrack:
    # GM drum notes: kick/snare/hihat/tom/crash/ride only.
    allowed = {
        35, 36,          # Acoustic/Bass Drum
        38, 40,          # Snare
        42, 44, 46,      # Hi-hat (closed/pedal/open)
        41, 43, 45, 47, 48, 50,  # Toms
        49, 57,          # Crash cymbals
        51, 53, 59,      # Ride cymbals
    }
    for bar in mt.bars:
        for _, track in bar.tracks.items():
            track.notes = [n for n in track.notes if getattr(n, "pitch", -1) in allowed]
    return mt


def generate_piano_only(
    input_midi: Path,
    output_midi: Path,
    *,
    piano_model: str = "LongshenOu/m2m_pianist_dur",
    device: str = "cuda",
) -> Path:
    """Generate only a new piano arrangement track.

    The source MIDI is used as conditioning input only. No original tracks are
    merged into the output, so existing vocal/guitar/drum/bass parts remain
    owned by their own pipeline stages.
    """
    input_midi = Path(input_midi)
    output_midi = Path(output_midi)
    output_midi.parent.mkdir(parents=True, exist_ok=True)

    piano_model_obj = PianoArranger(piano_model, hf_ckpt=True, device=device)
    piano_mt = piano_model_obj.arrange(str(input_midi), use_preset="piano")

    ref_mt = MultiTrack.from_midi(str(input_midi))
    piano_mt = _apply_reference_timing(piano_mt, ref_mt)
    piano_mt.to_midi(str(output_midi))
    return output_midi


def main() -> int:
    parser = argparse.ArgumentParser(description="Arrange a song with band+drum models.")
    parser.add_argument("input_midi_path", help="Input MIDI path")
    parser.add_argument(
        "--instruments",
        type=str,
        default="26,29,0,33,128",
        help="Band program numbers (comma-separated), e.g. 26,29,0,33,128",
    )
    parser.add_argument("--band-ckpt", type=str, default=None, help="Local band model .ckpt path")
    parser.add_argument(
        "--band-out-dir",
        type=str,
        default="../arrangement/results_from_s3/slakh_2bar_quant_44/arrange_1bar/elaboration/direct/ep3_lr1e-4_linear",
        help="Experiment directory containing lightning_logs/version_*/checkpoints/*.ckpt (used when --band-ckpt is omitted)",
    )
    parser.add_argument("--tokenizer-fp", type=str, default="LongshenOu/m2m_ft")
    parser.add_argument("--pt-ckpt", type=str, default="LongshenOu/m2m_pt")
    parser.add_argument("--lit-model-class", type=str, default="LitM2mLM")
    parser.add_argument("--device", type=str, default="cuda", choices=["cuda", "cpu"])
    parser.add_argument(
        "--piano-only",
        action="store_true",
        help="Generate only a piano MIDI. Do not alter or merge source parts.",
    )
    parser.add_argument(
        "--piano-model",
        type=str,
        default="LongshenOu/m2m_pianist_dur",
        help="HuggingFace piano arranger checkpoint used with --piano-only.",
    )
    parser.add_argument("--piano-out", type=str, default=None, help="Output MIDI path for --piano-only")
    parser.add_argument("--no-input-melody", action="store_true", help="Do not merge input melody into final MIDI")
    parser.add_argument("--melody-prog", type=int, default=0, help="Program id used when merging input melody (default: 0 = piano)")
    parser.add_argument("--band-out", type=str, default=None, help="Output MIDI filename/path for band arrangement")
    parser.add_argument("--drum-out", type=str, default=None, help="Output MIDI filename/path for drum arrangement")
    parser.add_argument("--final-out", type=str, default=None, help="Output MIDI filename/path for merged arrangement")
    args = parser.parse_args()

    script_dir = Path(__file__).resolve().parent
    input_midi = _resolve_path(args.input_midi_path, Path.cwd())
    if not input_midi.exists():
        print(f"[ERROR] Input MIDI file not found: {input_midi}")
        return 1

    device = args.device
    out_base = input_midi.with_suffix("")

    if args.piano_only:
        piano_out = (
            _resolve_path(args.piano_out, Path.cwd())
            if args.piano_out
            else out_base.with_name(out_base.name + "_piano.mid")
        )
        generate_piano_only(
            input_midi=input_midi,
            output_midi=piano_out,
            piano_model=args.piano_model,
            device=device,
        )
        print(f"[OK] piano: {piano_out}")
        return 0

    try:
        instrument_and_voice = [int(x.strip()) for x in args.instruments.split(",") if x.strip()]
    except ValueError:
        print(f"[ERROR] Invalid --instruments value: {args.instruments}")
        return 1
    if not instrument_and_voice:
        print("[ERROR] --instruments must contain at least one program number")
        return 1
    include_drum = 128 in instrument_and_voice
    instrument_and_voice = [i for i in instrument_and_voice if i != 128]
    if not instrument_and_voice:
        print("[ERROR] Band instruments are empty. Add at least one non-drum program number.")
        return 1

    if args.band_ckpt:
        band_ckpt_fp = _resolve_path(args.band_ckpt, Path.cwd())
        if not band_ckpt_fp.exists():
            print(f"[ERROR] Band checkpoint not found: {band_ckpt_fp}")
            return 1
    else:
        out_dir = _resolve_path(args.band_out_dir, script_dir)
        band_ckpt_fp = _get_latest_checkpoint(out_dir)

    band_model = BandArranger(
        str(band_ckpt_fp),
        hf_ckpt=False,
        device=device,
        tokenizer_fp=args.tokenizer_fp,
        pt_ckpt=args.pt_ckpt,
        lit_model_class=args.lit_model_class,
    )
    band_mt = band_model.arrange(
        str(input_midi),
        use_preset=None,
        instrument_and_voice=instrument_and_voice,
    )

    final_mt = band_mt
    drum_mt = None
    if include_drum:
        drum_model = DrumArranger("LongshenOu/m2m_drummer", hf_ckpt=True, device=device)
        drum_mt = drum_model.arrange(str(input_midi), use_preset="drum", merge_with_input=False)
        drum_mt = _keep_basic_drum_kit(drum_mt)
        band_mt, drum_mt = _align_bars_for_merge(band_mt, drum_mt)
        final_mt = band_mt.merge_with(drum_mt, 128)

    # Keep original melody by default.
    if not args.no_input_melody:
        input_mt = MultiTrack.from_midi(str(input_midi))
        input_mt.remove_tracks([128])  # keep non-drum source melody/content
        final_mt, input_mt = _align_bars_for_merge(final_mt, input_mt)
        final_mt = final_mt.merge_with(input_mt, args.melody_prog)
        final_mt = _apply_reference_timing(final_mt, input_mt)

    band_out = _resolve_path(args.band_out, Path.cwd()) if args.band_out else out_base.with_name(out_base.name + "_band.mid")
    drum_out = _resolve_path(args.drum_out, Path.cwd()) if args.drum_out else out_base.with_name(out_base.name + "_drum.mid")
    final_out = _resolve_path(args.final_out, Path.cwd()) if args.final_out else out_base.with_name(out_base.name + "_arranged.mid")

    band_mt.to_midi(str(band_out))
    if drum_mt is not None:
        drum_mt.to_midi(str(drum_out))
    final_mt.to_midi(str(final_out))

    print(f"[OK] band: {band_out}")
    if drum_mt is not None:
        print(f"[OK] drum: {drum_out}")
    else:
        print("[OK] drum: skipped")
    print(f"[OK] final: {final_out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
