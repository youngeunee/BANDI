"""
Build minimal Slakh HDF5 expected by dataset_preparation scripts.

Expected structure:
  /{song_name}
    attrs:
      split: "train" | "validation" | "test"
    datasets:
      pos_in_sec: float array of 16th-note positions in seconds
"""

import argparse
import os

import h5py
import numpy as np
import pretty_midi as pyd
from tqdm import tqdm


def compute_pos_16th_from_midi(midi_fp: str, pos_per_beat: int = 4) -> np.ndarray:
    midi = pyd.PrettyMIDI(midi_fp)
    beats = midi.get_beats(start_time=0.0)

    # Need at least 2 beats to extrapolate one extra beat and build a grid.
    if len(beats) < 2:
        raise ValueError(f"Not enough beat points: {midi_fp}")

    beats = np.asarray(beats, dtype=np.float64)
    extra_beat = beats[-1] + (beats[-1] - beats[-2])
    beats_ext = np.append(beats, extra_beat)

    x_src = np.arange(0, len(beats_ext) * pos_per_beat, pos_per_beat, dtype=np.float64)
    x_tgt = np.arange(0, (len(beats_ext) - 1) * pos_per_beat, dtype=np.float64)
    pos_16th = np.interp(x_tgt, x_src, beats_ext).astype(np.float32)
    return pos_16th


def iter_songs(dataset_root: str):
    for split in ["train", "validation", "test"]:
        split_dir = os.path.join(dataset_root, split)
        if not os.path.isdir(split_dir):
            continue
        for song_name in sorted(os.listdir(split_dir)):
            if song_name.startswith("."):
                continue
            song_dir = os.path.join(split_dir, song_name)
            if not os.path.isdir(song_dir):
                continue
            midi_fp = os.path.join(song_dir, "all_src.mid")
            if not os.path.isfile(midi_fp):
                continue
            yield split, song_name, midi_fp


def build_h5(dataset_root: str, out_fp: str, overwrite: bool):
    if os.path.exists(out_fp):
        if overwrite:
            os.remove(out_fp)
        else:
            raise FileExistsError(f"Output exists: {out_fp} (use --overwrite)")

    songs = list(iter_songs(dataset_root))
    if not songs:
        raise RuntimeError(f"No songs found under {dataset_root}")

    failed = []
    seen_song_names = set()

    with h5py.File(out_fp, "w") as h5f:
        for split, song_name, midi_fp in tqdm(songs, desc="Building HDF5"):
            if song_name in seen_song_names:
                raise ValueError(
                    f"Duplicate song name across splits: {song_name}. "
                    "Group naming in this repo assumes global unique song names."
                )
            seen_song_names.add(song_name)

            try:
                pos_16th = compute_pos_16th_from_midi(midi_fp, pos_per_beat=4)
            except Exception as exc:
                failed.append((split, song_name, str(exc)))
                continue

            grp = h5f.create_group(song_name)
            grp.attrs["split"] = split
            grp.create_dataset("pos_in_sec", data=pos_16th, compression="gzip")

    return failed, len(songs)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--dataset-root",
        type=str,
        required=True,
        help="Path to slakh2100_flac_redux root (contains train/validation/test).",
    )
    parser.add_argument(
        "--out",
        type=str,
        default=None,
        help="Output HDF5 path. Default: <dataset-root>/dataset.hdf5",
    )
    parser.add_argument(
        "--overwrite",
        action="store_true",
        help="Overwrite output file if it already exists.",
    )
    args = parser.parse_args()

    dataset_root = os.path.abspath(args.dataset_root)
    out_fp = args.out or os.path.join(dataset_root, "dataset.hdf5")
    out_fp = os.path.abspath(out_fp)

    failed, total = build_h5(dataset_root, out_fp, overwrite=args.overwrite)

    print(f"Output: {out_fp}")
    print(f"Total songs scanned: {total}")
    print(f"Failed songs: {len(failed)}")
    if failed:
        print("Failed list:")
        for split, song_name, msg in failed:
            print(f"- {split}/{song_name}: {msg}")


if __name__ == "__main__":
    main()
