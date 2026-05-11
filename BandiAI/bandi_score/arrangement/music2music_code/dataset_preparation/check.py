import argparse
import json
import os
from glob import glob


def read_json(path):
    with open(path, "r", encoding="utf8") as f:
        return json.load(f)


def collect_song_dirs(dataset_root):
    song_dirs = []
    for split in ["train", "validation", "test"]:
        split_dir = os.path.join(dataset_root, split)
        if not os.path.isdir(split_dir):
            continue
        for name in sorted(os.listdir(split_dir)):
            if name.startswith("."):
                continue
            d = os.path.join(split_dir, name)
            if os.path.isdir(d):
                song_dirs.append((split, name, d))
    return song_dirs


def check_raw_dataset(dataset_root):
    missing = []
    songs = collect_song_dirs(dataset_root)
    if not songs:
        missing.append(f"No song directories found under: {dataset_root}")
        return missing

    for split, name, song_dir in songs:
        midi_fp = os.path.join(song_dir, "all_src.mid")
        if not os.path.isfile(midi_fp):
            missing.append(f"[RAW] missing all_src.mid: {split}/{name}")
    return missing


def check_h5(dataset_root):
    missing = []
    h5_fp = os.path.join(dataset_root, "dataset.hdf5")
    if not os.path.isfile(h5_fp):
        missing.append(f"[H5] missing dataset.hdf5: {h5_fp}")
    return missing


def check_song_level_outputs(dataset_root):
    missing = []
    meta_fp = os.path.join(dataset_root, "metadata.json")
    if not os.path.isfile(meta_fp):
        missing.append(f"[SONG] missing metadata.json: {meta_fp}")
        return missing

    meta = read_json(meta_fp)
    for song_name, entry in meta.items():
        split = entry.get("split")
        if split not in {"train", "validation", "test"}:
            missing.append(f"[SONG] invalid split in metadata: {song_name} -> {split}")
            continue
        song_dir = os.path.join(dataset_root, split, song_name)
        checks = [
            "all_src.mid",
            "remi.txt",
            "pitch_shift",
            "bar_start_token_indices.json",
            "detect_chords_from_midi.txt",
            "chords_per_half_bar.txt",
        ]
        for rel in checks:
            fp = os.path.join(song_dir, rel)
            if not os.path.isfile(fp):
                missing.append(f"[SONG] missing {rel}: {split}/{song_name}")
    return missing


def check_segment_outputs(dataset_root):
    missing = []
    seg_root = os.path.join(dataset_root, "segmented", "2-bar-strict")
    seg_meta_fp = os.path.join(seg_root, "metadata.json")
    if not os.path.isfile(seg_meta_fp):
        missing.append(f"[SEG] missing segmented metadata.json: {seg_meta_fp}")
        return missing

    seg_meta = read_json(seg_meta_fp)
    for seg_name, entry in seg_meta.items():
        remi_fp = entry.get("remi")
        if not remi_fp or not os.path.isfile(remi_fp):
            missing.append(f"[SEG] missing remi for segment: {seg_name}")
    return missing


def check_two_bar_prep_outputs(dataset_root):
    missing = []
    seg_root = os.path.join(dataset_root, "segmented", "2-bar-strict")
    seg_meta_fp = os.path.join(seg_root, "metadata.json")
    if not os.path.isfile(seg_meta_fp):
        missing.append(f"[2BAR] missing metadata.json: {seg_meta_fp}")
        return missing

    seg_meta = read_json(seg_meta_fp)
    for seg_name, entry in seg_meta.items():
        remi_fp = entry.get("remi")
        if not remi_fp:
            missing.append(f"[2BAR] no remi path in metadata: {seg_name}")
            continue
        sample_dir = os.path.dirname(remi_fp)
        required = [
            "tokenized_sss_input.txt",
            "tokenized_sss_ipo_tf_hist_input.txt",
        ]
        for fn in required:
            fp = os.path.join(sample_dir, fn)
            if not os.path.isfile(fp):
                missing.append(f"[2BAR] missing {fn}: {seg_name}")
    return missing


def check_collated_outputs(dataset_root):
    missing = []
    collated_dir = os.path.join(dataset_root, "segmented", "2-bar-strict", "collated")
    required = [
        "train.txt",
        "valid.txt",
        "test.txt",
        "train_input.txt",
        "valid_input.txt",
        "test_input.txt",
    ]
    for fn in required:
        fp = os.path.join(collated_dir, fn)
        if not os.path.isfile(fp):
            missing.append(f"[COLLATED] missing {fn}: {collated_dir}")
    return missing


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--dataset-root",
        type=str,
        default="../../dataset/slakh2100_flac_redux",
        help="Path to slakh2100_flac_redux root.",
    )
    args = parser.parse_args()

    dataset_root = os.path.abspath(args.dataset_root)
    print(f"Dataset root: {dataset_root}")

    checks = [
        ("raw", check_raw_dataset),
        ("h5", check_h5),
        ("song", check_song_level_outputs),
        ("segment", check_segment_outputs),
        ("two_bar", check_two_bar_prep_outputs),
        ("collated", check_collated_outputs),
    ]

    total_missing = []
    for name, fn in checks:
        missing = fn(dataset_root)
        total_missing.extend(missing)
        if missing:
            print(f"\n[{name}] FAIL ({len(missing)} missing)")
            for m in missing[:30]:
                print(f"- {m}")
            if len(missing) > 30:
                print(f"... and {len(missing) - 30} more")
        else:
            print(f"\n[{name}] OK")

    print("\n=== SUMMARY ===")
    if total_missing:
        print(f"Missing items: {len(total_missing)}")
        raise SystemExit(1)
    print("All checks passed.")


if __name__ == "__main__":
    main()
