from __future__ import annotations

from pathlib import Path

import librosa
import numpy as np
from music21 import clef, instrument, meter, note as m21note, stream, tempo as m21tempo

from bandi_score.drums import gm_map as G
from bandi_score.drums.export_utils import write_drum_midi, write_drum_musicxml
from bandi_score.drums.onset_engines import drum_unified_onset_frames
from bandi_score.drums.percussion_notes import gm_pitches_to_percussion_chord
from bandi_score.drums.reference_kit import (
    overwrite_touched_measures_with_reference_slots,
    prune_events_to_reference_slots,
    snap_events_to_reference_onsets,
)


def _ensure_dir(p: Path) -> None:
    p.mkdir(parents=True, exist_ok=True)


_HOP = 512


def _quantize_frame_to_quarter(
    frame: int,
    *,
    sr: int,
    quarter_sec: float,
    grid_step: float,
    phase_q: float = 0.0,
) -> float:
    sec = float(librosa.frames_to_time(int(frame), sr=sr, hop_length=_HOP))
    q = sec / quarter_sec
    return (round((q - phase_q) / grid_step) * grid_step) + phase_q


def _kick_bar_phase_vote(
    kick_frames: np.ndarray,
    low_env: np.ndarray,
    *,
    sr: int,
    quarter_sec: float,
) -> tuple[float, float]:
    """킥 온셋이 4박 격자의 어디에 가장 잘 맞는지 1/4박 단위로 고르고, 1·2위 점수 차 비율을 반환."""
    if kick_frames.size == 0:
        return 0.0, 0.0
    sigma = 0.24
    phases = np.arange(0.0, 4.0, 0.25)
    scores: list[float] = []
    for p in phases:
        s = 0.0
        for f in kick_frames:
            fi = int(np.clip(int(f), 0, len(low_env) - 1))
            q = float(librosa.frames_to_time(fi, sr=sr, hop_length=_HOP)) / float(quarter_sec)
            t = (q - float(p)) % 4.0
            d0 = min(t, 4.0 - t)
            d2 = min(abs(t - 2.0), 4.0 - abs(t - 2.0))
            dmin = min(d0, d2)
            w = float(np.exp(-(dmin * dmin) / (2.0 * sigma * sigma)))
            s += float(low_env[fi]) * w
        scores.append(s)
    arr = np.asarray(scores, dtype=float)
    i = int(np.argmax(arr))
    s_sorted = np.sort(arr)
    sep = float((s_sorted[-1] - s_sorted[-2]) / (max(s_sorted[-1], 1e-9)))
    return float(phases[i]), sep


def _apply_reference_kit_constraints(
    events: dict[float, list[int]],
    *,
    allowed: frozenset[int] | None,
    remap: dict[int, int] | None,
) -> None:
    """정답 악보에 정의된 GM만 남기고, 필요 시 GM 번호 리맵(슬롯 맞춤)."""
    if allowed is None and not remap:
        return
    r = dict(remap or {})
    for q in list(events.keys()):
        new_ps: list[int] = []
        for p in events[q]:
            p2 = r.get(p, p)
            if allowed is not None and p2 not in allowed:
                continue
            if p2 not in new_ps:
                new_ps.append(p2)
        if new_ps:
            events[q] = new_ps
        else:
            events.pop(q, None)


def extract_drum_midi_and_xml(
    drums_wav: Path,
    out_midi: Path | None,
    out_xml: Path,
    *,
    tempo_bpm: float,
    beat_division: int = 4,
    max_voices_per_slot: int = 3,
    tuning: dict[str, float | int] | None = None,
    reference_allowed_gm: frozenset[int] | None = None,
    reference_gm_remap: dict[int, int] | None = None,
    reference_gm_display_positions: dict[int, tuple[str, int]] | None = None,
    reference_measure_slots: dict[int, list[tuple[float, frozenset[int]]]] | None = None,
    reference_slot_tolerance_ql: float | None = None,
    onset_backend: str = "librosa_split",
) -> tuple[Path | None, Path]:
    y, sr = librosa.load(str(drums_wav), sr=22050, mono=True)
    _, y_p = librosa.effects.hpss(y)
    perc = y_p if y_p is not None else y

    onset_multi = librosa.onset.onset_strength_multi(
        y=perc, sr=sr, channels=[0, 24, 48, 72, 96, 120]
    )
    if onset_multi.shape[0] < 6:
        rep = [onset_multi for _ in range((6 + onset_multi.shape[0] - 1) // onset_multi.shape[0])]
        onset_multi = np.vstack(rep)[:6]
    low_env = onset_multi[0] + onset_multi[1] * 0.6
    mid_env = onset_multi[2] + onset_multi[3] * 0.8
    high_env = onset_multi[4] + onset_multi[5] * 0.9
    # 탐 전용 서브밴드 특징
    tom_low_env = onset_multi[0] + onset_multi[1] * 0.5
    tom_mid_env = onset_multi[2] + onset_multi[3] * 0.7
    tom_high_env = onset_multi[4] + onset_multi[5] * 0.8

    cfg = tuning or {}
    kick_delta = float(cfg.get("kick_delta", 0.07))
    snare_delta = float(cfg.get("snare_delta", 0.06))
    hh_delta = float(cfg.get("hh_delta", 0.06))
    crash_delta = float(cfg.get("crash_delta", 0.22))
    tom_delta = float(cfg.get("tom_delta", 0.12))
    tom_low_mul = float(cfg.get("tom_low_mul", 0.72))
    tom_high_mul = float(cfg.get("tom_high_mul", 0.76))
    low_pct = float(cfg.get("low_pct", 52.0))
    mid_pct = float(cfg.get("mid_pct", 65.0))
    high_pct = float(cfg.get("high_pct", 72.0))
    beat_tol = float(cfg.get("beat_tol", 0.20))
    kick_down_mul = float(cfg.get("kick_down_mul", 0.62))
    kick_else_mul = float(cfg.get("kick_else_mul", 0.88))
    snare_mid_mul = float(cfg.get("snare_mid_mul", 0.88))
    tom_mid_mul = float(cfg.get("tom_mid_mul", 0.88))
    crash_high_mul = float(cfg.get("crash_high_mul", 0.88))
    hh_high_mul = float(cfg.get("hh_high_mul", 0.48))
    ride_high_mul = float(cfg.get("ride_high_mul", 0.58))
    side_mid_mul = float(cfg.get("side_mid_mul", 0.68))
    cym_tol = float(cfg.get("cym_tol", 0.14))
    # 스네어 조건 미충족 시 탐으로 보내면 위치가 어색한 탐 오검출이 늘어 기본은 비활성화.
    tom_from_snare_else = bool(int(cfg.get("tom_from_snare_else", 0)))
    force_basic_groove = bool(int(cfg.get("force_basic_groove", 0)))
    basic_rest_guard_pct = float(cfg.get("basic_rest_guard_pct", 20.0))
    ensure_core_groove = bool(int(cfg.get("ensure_core_groove", 1)))
    core_hh_min = int(cfg.get("core_hh_min", 4))
    simplify_to_eighth = bool(int(cfg.get("simplify_to_eighth", 1)))
    disallow_tuplets = bool(int(cfg.get("disallow_tuplets", 1)))
    reference_overwrite_touched_measures = bool(int(cfg.get("reference_overwrite_touched_measures", 1)))
    side_to_snare_cap_ratio = float(cfg.get("side_to_snare_cap_ratio", -1.0))
    ride_to_hh_cap_ratio = float(cfg.get("ride_to_hh_cap_ratio", -1.0))
    tom_to_snare_cap_ratio = float(cfg.get("tom_to_snare_cap_ratio", -1.0))
    phase_conf_min = float(cfg.get("phase_conf_min", 0.55))
    repair_empty_bar = bool(int(cfg.get("repair_empty_bar", 1)))
    repair_min_raw_hits = int(cfg.get("repair_min_raw_hits", 8))
    repair_bar_energy_pct = float(cfg.get("repair_bar_energy_pct", 30.0))
    kick_phase_min_onsets = int(cfg.get("kick_phase_min_onsets", 8))
    kick_phase_sep_min = float(cfg.get("kick_phase_sep_min", 0.06))
    os_superflux_delta = float(cfg.get("os_superflux_delta", 0.045))
    os_madmom_threshold = float(cfg.get("os_madmom_threshold", 0.35))

    quarter_sec = 60.0 / float(tempo_bpm)

    if onset_backend == "librosa_split":
        kick_f = librosa.onset.onset_detect(
            onset_envelope=low_env, sr=sr, units="frames", backtrack=True, delta=kick_delta
        )
    elif onset_backend in ("superflux_unified", "madmom_unified"):
        uf = drum_unified_onset_frames(
            perc,
            sr=sr,
            hop_length=_HOP,
            backend="madmom" if onset_backend == "madmom_unified" else "superflux",
            superflux_delta=os_superflux_delta,
            madmom_threshold=os_madmom_threshold,
        )
        if uf.size == 0:
            raise RuntimeError(
                f"통합 온셋 백엔드({onset_backend})에서 피크를 찾지 못했습니다. "
                "os_superflux_delta 를 낮추거나 librosa_split 으로 시도하세요."
            )
        kick_f = snare_f = hh_f = crash_f = tom_f = uf  # type: ignore[misc]
    else:
        raise ValueError(
            "onset_backend 는 librosa_split | superflux_unified | madmom_unified 중 하나여야 합니다: "
            + repr(onset_backend)
        )

    # 다운비트 위상: beat_track 투표 + 저역 킥 온셋 투표(1·3박 등 킥도 가중) 결합
    phase_beat = 0.0
    dom = 0.0
    try:
        total_env = low_env + mid_env + high_env
        _t, beat_frames = librosa.beat.beat_track(
            onset_envelope=total_env,
            sr=sr,
            hop_length=_HOP,
            start_bpm=float(tempo_bpm),
            tightness=120,
        )
        if beat_frames is not None and len(beat_frames) >= 4:
            beat_q = librosa.frames_to_time(beat_frames, sr=sr, hop_length=_HOP) / quarter_sec
            phases = np.mod(beat_q, 4.0)
            bins = np.round(phases * 4.0) / 4.0
            vals, cnts = np.unique(bins, return_counts=True)
            dom = float(np.max(cnts) / max(1, len(bins)))
            phase_beat = float(vals[int(np.argmax(cnts))]) if dom >= phase_conf_min else 0.0
    except Exception:
        phase_beat = 0.0
        dom = 0.0

    phase_kick, kick_sep = _kick_bar_phase_vote(kick_f, low_env, sr=sr, quarter_sec=quarter_sec)
    prefer_kick = len(kick_f) >= kick_phase_min_onsets and kick_sep >= kick_phase_sep_min
    if prefer_kick and (kick_sep >= 0.1 or dom < phase_conf_min):
        phase_q = phase_kick
    else:
        phase_q = phase_beat if dom >= phase_conf_min else phase_kick

    if onset_backend == "librosa_split":
        snare_f = librosa.onset.onset_detect(
            onset_envelope=mid_env, sr=sr, units="frames", backtrack=True, delta=snare_delta
        )
        hh_f = librosa.onset.onset_detect(
            onset_envelope=high_env, sr=sr, units="frames", backtrack=True, delta=hh_delta
        )
        crash_f = librosa.onset.onset_detect(
            onset_envelope=high_env, sr=sr, units="frames", backtrack=True, delta=crash_delta
        )
        tom_mix_env = (tom_low_env * 0.42) + (tom_mid_env * 0.95) + (tom_high_env * 0.35)
        tom_f = librosa.onset.onset_detect(
            onset_envelope=tom_mix_env, sr=sr, units="frames", backtrack=True, delta=tom_delta
        )

    if len(kick_f) + len(snare_f) + len(hh_f) + len(crash_f) == 0:
        raise RuntimeError("드럼 스템에서 온셋을 찾지 못했습니다.")

    step_q = 1.0 / beat_division
    grid_step = step_q

    # 퍼센타일을 낮춰 에너지 통과 비율 완화
    low_th = float(np.percentile(low_env, low_pct))
    mid_th = float(np.percentile(mid_env, mid_pct))
    high_th = float(np.percentile(high_env, high_pct))

    scores: dict[float, dict[int, float]] = {}

    def add_hit(q: float, pitch: int, weight: float) -> None:
        slot = round(q / grid_step) * grid_step
        row = scores.setdefault(slot, {})
        row[pitch] = row.get(pitch, 0.0) + float(weight)

    for f in kick_f:
        q = _quantize_frame_to_quarter(int(f), sr=sr, quarter_sec=quarter_sec, grid_step=grid_step, phase_q=phase_q)
        idx = min(int(f), len(low_env) - 1)
        beat = q % 4.0
        on_down = abs(beat - 0.0) <= beat_tol or abs(beat - 2.0) <= beat_tol
        th = low_th * kick_down_mul if on_down else low_th * kick_else_mul
        if low_env[idx] >= th:
            add_hit(q, G.KICK, float(low_env[idx]))

    snare_centers = (1.0, 3.0, 1.5, 3.5, 0.5, 2.5)
    for f in snare_f:
        q = _quantize_frame_to_quarter(int(f), sr=sr, quarter_sec=quarter_sec, grid_step=grid_step, phase_q=phase_q)
        idx = min(int(f), len(mid_env) - 1)
        if mid_env[idx] < mid_th * snare_mid_mul:
            if mid_env[idx] >= mid_th * side_mid_mul:
                add_hit(q, G.SIDE_STICK, float(mid_env[idx]) * 0.85)
            continue
        beat = q % 4.0
        if any(abs(beat - c) <= beat_tol for c in snare_centers):
            add_hit(q, G.SNARE, float(mid_env[idx]))
        elif tom_from_snare_else:
            add_hit(q, G.MID_TOM, float(mid_env[idx]) * 0.9)
        elif mid_env[idx] >= mid_th * side_mid_mul:
            add_hit(q, G.SIDE_STICK, float(mid_env[idx]) * 0.85)

    for f in tom_f:
        q = _quantize_frame_to_quarter(int(f), sr=sr, quarter_sec=quarter_sec, grid_step=grid_step, phase_q=phase_q)
        idx = min(int(f), len(mid_env) - 1)
        if mid_env[idx] < mid_th * tom_mid_mul:
            continue
        # 박자 위치 대신 저/중/고 대역 상대 에너지로 탐 타입 분기
        lo = float(tom_low_env[idx]) if idx < len(tom_low_env) else 0.0
        md = float(tom_mid_env[idx]) if idx < len(tom_mid_env) else float(mid_env[idx])
        hi = float(tom_high_env[idx]) if idx < len(tom_high_env) else 0.0
        if lo >= md * tom_low_mul and lo >= hi * 0.92:
            add_hit(q, G.LOW_TOM, max(lo, md) * 0.85)
        elif hi >= md * tom_high_mul and hi >= lo * 0.92:
            add_hit(q, G.HIGH_TOM, max(hi, md) * 0.85)
        else:
            add_hit(q, G.MID_TOM, md * 0.92)

    last_crash_q = -999.0
    for f in sorted(crash_f, key=int):
        q = _quantize_frame_to_quarter(int(f), sr=sr, quarter_sec=quarter_sec, grid_step=grid_step, phase_q=phase_q)
        idx = int(min(len(high_env) - 1, max(0, round((q * quarter_sec) * sr / 512))))
        if high_env[idx] < high_th * crash_high_mul:
            continue
        b = q % 4.0
        if abs(b - 0.0) <= cym_tol and (q - last_crash_q) >= 4.0:
            add_hit(q, G.CRASH, float(high_env[idx]))
            last_crash_q = q
        elif abs(b - 3.5) <= cym_tol:
            add_hit(q, G.OPEN_HH, float(high_env[idx]) * 0.9)

    for f in hh_f:
        q = _quantize_frame_to_quarter(int(f), sr=sr, quarter_sec=quarter_sec, grid_step=grid_step, phase_q=phase_q)
        idx = min(int(f), len(high_env) - 1)
        if high_env[idx] < high_th * hh_high_mul:
            continue
        beat = q % 4.0
        if high_env[idx] >= high_th * ride_high_mul and any(abs(beat - b) <= 0.12 for b in (0.0, 1.0, 2.0, 3.0)):
            add_hit(q, G.RIDE_BELL, float(high_env[idx]) * 0.85)
        else:
            add_hit(q, G.CLOSED_HH, float(high_env[idx]) * 0.8)

    final_events: dict[float, list[int]] = {}
    for q, pitch_weights in sorted(scores.items(), key=lambda x: x[0]):
        ranked = sorted(pitch_weights.items(), key=lambda kv: kv[1], reverse=True)
        chosen: list[int] = []
        for pitch, _w in ranked[:max_voices_per_slot]:
            if pitch == G.CLOSED_HH and G.OPEN_HH in chosen:
                continue
            if pitch == G.OPEN_HH and G.CLOSED_HH in chosen:
                chosen = [p for p in chosen if p != G.CLOSED_HH]
            chosen.append(pitch)
        if chosen:
            final_events[q] = chosen

    def _make_playable_slot(pitches: list[int], *, preserve_fill: bool = False) -> list[int]:
        """사람이 치기 어려운 동시 타격 조합을 후처리로 정리한다."""
        if not pitches:
            return pitches
        out = list(dict.fromkeys(pitches))
        # RIDE(51)은 RIDE_BELL 환원 후에만 들어오므로 심벌 그룹에 포함해야 CRASH+라이드 동시 등이 걸러진다.
        cym_group = {G.CLOSED_HH, G.OPEN_HH, G.CRASH, G.RIDE_BELL, G.RIDE}
        drum_group = {G.SNARE, G.SIDE_STICK, G.KICK, G.HIGH_TOM, G.MID_TOM, G.LOW_TOM, G.FLOOR_TOM}
        tom_group = {G.HIGH_TOM, G.MID_TOM, G.LOW_TOM, G.FLOOR_TOM}
        sn_group = {G.SNARE, G.SIDE_STICK}
        cym_priority = (G.CRASH, G.RIDE, G.RIDE_BELL, G.OPEN_HH, G.CLOSED_HH)

        # 심벌/하이햇/라이드는 한 손·한 발 조합으로 한 슬롯에 하나만
        cym_present = [p for p in out if p in cym_group]
        if len(cym_present) > 1:
            keep = next(c for c in cym_priority if c in cym_present)
            out = [p for p in out if p not in cym_group or p == keep]

        # 스네어+탐 동시는 일반 구간만 완화하고, 필인 구간은 보존
        if (not preserve_fill) and G.SNARE in out and any(p in tom_group for p in out):
            out = [p for p in out if p not in tom_group]

        # 스네어와 림(사이드스틱)은 동시 타격 불가: 스네어 우선
        if G.SNARE in out and G.SIDE_STICK in out:
            out = [p for p in out if p != G.SIDE_STICK]

        # 림(사이드스틱)과 탐 동시 타격 불가: 림 우선
        if G.SIDE_STICK in out and any(p in tom_group for p in out):
            out = [p for p in out if p not in tom_group]

        # 손 수 제약: [탐 + 스네어/사이드 + 하이햇/심벌]이 3개 이상이면
        # 하이햇/심벌 + 스네어(혹은 사이드스틱) 우선으로 남기고 탐 제거
        tom_cnt = sum(1 for p in out if p in tom_group)
        sn_cnt = sum(1 for p in out if p in sn_group)
        cym_cnt = sum(1 for p in out if p in cym_group)
        if (tom_cnt + sn_cnt + cym_cnt) >= 3 and tom_cnt > 0 and sn_cnt > 0 and cym_cnt > 0:
            out = [p for p in out if p not in tom_group]

        if not preserve_fill:
            # 일반 구간에서는 문맥 없는 탐 단독 타격(고아 탐) 제거
            tom_only = any(p in tom_group for p in out) and not any(
                p in {G.KICK, G.SNARE, G.SIDE_STICK, *cym_group}
                for p in out
            )
            if tom_only:
                return []

            # 일반 구간에서 탐은 킥/스네어/사이드와 동반될 때만 유지
            if any(p in tom_group for p in out) and not any(p in {G.KICK, G.SNARE, G.SIDE_STICK} for p in out):
                out = [p for p in out if p not in tom_group]

            # 동시에 탐 2개 이상은 비필인에서 거의 불가: 높은 탐 우선 1개만
            toms_here = [p for p in out if p in tom_group]
            if len(toms_here) > 1:
                tom_pref = (G.HIGH_TOM, G.MID_TOM, G.FLOOR_TOM, G.LOW_TOM)
                keep_t = next((t for t in tom_pref if t in toms_here), toms_here[0])
                out = [p for p in out if p not in tom_group or p == keep_t]

        # 최종적으로 동시 발음은 일반 3개, 필인 4개까지 허용
        max_voices = 4 if preserve_fill else 3
        if len(out) > max_voices:
            if G.KICK in out:
                upper = [p for p in out if p != G.KICK]
                pref = [
                    G.SNARE,
                    G.SIDE_STICK,
                    G.CRASH,
                    G.RIDE,
                    G.RIDE_BELL,
                    G.OPEN_HH,
                    G.CLOSED_HH,
                    G.HIGH_TOM,
                    G.MID_TOM,
                    G.FLOOR_TOM,
                    G.LOW_TOM,
                ]
                keep_upper: list[int] = []
                for p in pref:
                    if p in upper and p not in keep_upper:
                        keep_upper.append(p)
                    if len(keep_upper) == (max_voices - 1):
                        break
                out = [G.KICK] + keep_upper
            else:
                pref = [
                    G.SNARE,
                    G.SIDE_STICK,
                    G.CRASH,
                    G.RIDE,
                    G.RIDE_BELL,
                    G.OPEN_HH,
                    G.CLOSED_HH,
                    G.HIGH_TOM,
                    G.MID_TOM,
                    G.FLOOR_TOM,
                    G.LOW_TOM,
                ]
                keep = []
                for p in pref:
                    if p in out:
                        keep.append(p)
                    if len(keep) == max_voices:
                        break
                out = keep if keep else out[:max_voices]

        # 혹시 드럼 외가 섞이면 방어적으로 제거
        out = [p for p in out if p in drum_group or p in cym_group]
        return out

    if force_basic_groove:
        # 기본박 보강: 오디오 에너지가 낮은(실제 쉼 가능성 높은) 마디는 제외하고
        # HH 8비트 + 스네어(2,4박) + 킥(1,3박)을 최소 삽입한다.
        bar_count = int(np.ceil((len(y) / sr) / quarter_sec / 4.0))
        if bar_count > 0:
            total_env = low_env + mid_env + high_env
            bar_energy: list[float] = []
            for bar in range(bar_count):
                q0 = bar * 4.0
                q1 = q0 + 4.0
                i0 = int(np.clip(round((q0 * quarter_sec) * sr / 512), 0, len(total_env) - 1))
                i1 = int(np.clip(round((q1 * quarter_sec) * sr / 512), 0, len(total_env) - 1))
                if i1 <= i0:
                    bar_energy.append(0.0)
                else:
                    bar_energy.append(float(np.mean(total_env[i0:i1])))
            rest_guard = float(np.percentile(bar_energy, basic_rest_guard_pct)) if bar_energy else 0.0

            def _slot(q: float) -> float:
                return round(q / grid_step) * grid_step

            def _has_pitch_group(pitches: list[int], group: set[int]) -> bool:
                return any(p in group for p in pitches)

            hh_group = {G.CLOSED_HH, G.OPEN_HH, G.CRASH}
            snare_group = {G.SNARE}
            kick_group = {G.KICK}

            for bar in range(bar_count):
                if bar_energy[bar] < rest_guard:
                    continue
                base = bar * 4.0
                # HH: 8비트 격자를 기본으로 보강
                for off in (0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5):
                    q = _slot(base + off)
                    ps = final_events.setdefault(q, [])
                    if not _has_pitch_group(ps, hh_group):
                        ps.append(G.CLOSED_HH)
                # Snare: 2,4박
                for off in (1.0, 3.0):
                    q = _slot(base + off)
                    ps = final_events.setdefault(q, [])
                    if not _has_pitch_group(ps, snare_group):
                        ps.append(G.SNARE)
                # Kick: 1,3박
                for off in (0.0, 2.0):
                    q = _slot(base + off)
                    ps = final_events.setdefault(q, [])
                    if not _has_pitch_group(ps, kick_group):
                        ps.insert(0, G.KICK)

    # 필인 후보 마디: 랙탐·크래시 등 명확한 필 신호만 사용한다.
    # (과거) 비킥 타격 합산은 16분 하이햇 그루브에서도 마디당 수십으로 불어나
    # 거의 모든 마디가 fill_bars가 되어 preserve_fill 로 스네어+탐 제거가 꺼지는 문제가 있었다.
    # LOW_TOM 은 그루브 구간 오검출이 많아 필인 트리거에서 제외한다.
    fill_bars: set[int] = set()
    bar_slots: dict[int, list[tuple[float, list[int]]]] = {}
    for q, ps in final_events.items():
        bar = int(q // 4.0)
        bar_slots.setdefault(bar, []).append((q, ps))
    for bar, slots in bar_slots.items():
        has_fill_voice = any(
            any(p in {G.HIGH_TOM, G.MID_TOM, G.CRASH} for p in ps) for _q, ps in slots
        )
        if has_fill_voice:
            fill_bars.add(bar)

    if ensure_core_groove:
        # 노트가 존재하는 활성 마디는 최소 기본박(킥 1·3, 스네어 2·4, HH >= core_hh_min)을 보장
        hh_group = {G.CLOSED_HH, G.OPEN_HH, G.CRASH, G.RIDE_BELL}
        sn_group = {G.SNARE, G.SIDE_STICK}
        kk_group = {G.KICK}

        by_bar: dict[int, dict[float, list[int]]] = {}
        for q, ps in final_events.items():
            bar = int(q // 4.0)
            by_bar.setdefault(bar, {})[q] = ps

        for bar, slots in by_bar.items():
            if bar in fill_bars:
                # 필인 마디는 기본박 강제 주입을 건너뛰어 패턴 보존
                continue
            base = bar * 4.0

            def _slot(q: float) -> float:
                return round(q / grid_step) * grid_step

            def _has_at(q: float, group: set[int]) -> bool:
                ps = final_events.get(_slot(q), [])
                return any(p in group for p in ps)

            # 킥 1,3박
            for off in (0.0, 2.0):
                q = _slot(base + off)
                ps = final_events.setdefault(q, [])
                if not any(p in kk_group for p in ps):
                    ps.insert(0, G.KICK)

            # 스네어(또는 사이드스틱) 2,4박
            for off in (1.0, 3.0):
                q = _slot(base + off)
                ps = final_events.setdefault(q, [])
                if not any(p in sn_group for p in ps):
                    ps.append(G.SNARE)

            # 하이햇/라이드 최소 개수 채우기 (8비트 슬롯 우선)
            hh_count = sum(
                1
                for off in (0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5)
                if _has_at(base + off, hh_group)
            )
            if hh_count < core_hh_min:
                for off in (0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5):
                    q = _slot(base + off)
                    ps = final_events.setdefault(q, [])
                    if not any(p in hh_group for p in ps):
                        ps.append(G.CLOSED_HH)
                        hh_count += 1
                    if hh_count >= core_hh_min:
                        break

    # 전체 슬롯에 연주 가능성 후처리 적용
    for q in list(final_events.keys()):
        preserve_fill = int(q // 4.0) in fill_bars
        fixed = _make_playable_slot(final_events[q], preserve_fill=preserve_fill)
        if fixed:
            final_events[q] = fixed
        else:
            final_events.pop(q, None)

    # 범용 과검출 보정:
    # 사이드스틱/라이드는 일반적으로 빈도가 낮으므로, 과다 검출 시 스네어/하이햇으로 환원한다.
    total_side = sum(1 for ps in final_events.values() if G.SIDE_STICK in ps)
    total_snare = sum(1 for ps in final_events.values() if G.SNARE in ps)
    max_side = int(max(0, round(total_snare * side_to_snare_cap_ratio)))
    if side_to_snare_cap_ratio >= 0.0 and total_side > max_side:
        overflow = total_side - max_side
        for q in sorted(final_events.keys()):
            if overflow <= 0:
                break
            ps = final_events[q]
            if G.SIDE_STICK in ps and G.SNARE not in ps:
                final_events[q] = [G.SNARE if p == G.SIDE_STICK else p for p in ps]
                overflow -= 1

    total_ride = sum(1 for ps in final_events.values() if G.RIDE_BELL in ps)
    total_hh = sum(1 for ps in final_events.values() if (G.CLOSED_HH in ps or G.OPEN_HH in ps))
    max_ride = int(max(0, round(total_hh * ride_to_hh_cap_ratio)))
    if ride_to_hh_cap_ratio >= 0.0 and total_ride > max_ride:
        overflow = total_ride - max_ride
        for q in sorted(final_events.keys()):
            if overflow <= 0:
                break
            ps = final_events[q]
            if G.RIDE_BELL in ps:
                repl: list[int] = []
                for p in ps:
                    if p == G.RIDE_BELL:
                        if G.CLOSED_HH not in repl and G.OPEN_HH not in repl:
                            repl.append(G.CLOSED_HH)
                    elif p not in repl:
                        repl.append(p)
                final_events[q] = repl
                overflow -= 1

    tom_group = {G.HIGH_TOM, G.MID_TOM, G.LOW_TOM}
    total_tom = sum(1 for ps in final_events.values() if any(p in tom_group for p in ps))
    total_snare2 = sum(1 for ps in final_events.values() if G.SNARE in ps)
    max_tom = int(max(0, round(total_snare2 * tom_to_snare_cap_ratio)))
    if tom_to_snare_cap_ratio >= 0.0 and total_tom > max_tom:
        overflow = total_tom - max_tom
        for q in sorted(final_events.keys()):
            if overflow <= 0:
                break
            ps = final_events[q]
            if int(q // 4.0) in fill_bars:
                continue
            if any(p in tom_group for p in ps):
                repl = [p for p in ps if p not in tom_group]
                if G.SNARE not in repl:
                    repl.append(G.SNARE)
                final_events[q] = list(dict.fromkeys(repl))
                overflow -= 1

    # 출력 MIDI 악기 제한:
    # crash, closed/open hihat, kick, snare, low/high/floor tom, ride 만 허용
    for q in list(final_events.keys()):
        remapped: list[int] = []
        for p in final_events[q]:
            if p == G.SIDE_STICK:
                p = G.SNARE
            elif p == G.RIDE_BELL:
                p = G.RIDE
            elif p == G.MID_TOM:
                p = G.FLOOR_TOM
            remapped.append(p)
        allowed = {
            G.CRASH,
            G.CLOSED_HH,
            G.OPEN_HH,
            G.KICK,
            G.SNARE,
            G.LOW_TOM,
            G.HIGH_TOM,
            G.FLOOR_TOM,
            G.RIDE,
        }
        final_events[q] = [p for p in dict.fromkeys(remapped) if p in allowed]
        if not final_events[q]:
            final_events.pop(q, None)

    # RIDE_BELL→RIDE 리맵 이후에도 심벌 중복·탐 중복이 남을 수 있어 한 번 더 정리한다.
    for q in list(final_events.keys()):
        preserve_fill = int(q // 4.0) in fill_bars
        fixed = _make_playable_slot(final_events[q], preserve_fill=preserve_fill)
        if fixed:
            final_events[q] = fixed
        else:
            final_events.pop(q, None)

    if repair_empty_bar and final_events:
        # 원신호(onset) 근거가 충분한데 마디가 통째 비는 현상을 복구한다.
        all_onsets = (kick_f, snare_f, hh_f, crash_f, tom_f)
        raw_hits_by_bar: dict[int, int] = {}
        for arr in all_onsets:
            for f in arr:
                sec = float(librosa.frames_to_time(int(f), sr=sr, hop_length=512))
                b = int((sec / quarter_sec) // 4.0)
                raw_hits_by_bar[b] = raw_hits_by_bar.get(b, 0) + 1

        total_env = low_env + mid_env + high_env
        bar_energy: dict[int, float] = {}
        max_bar_idx = int(np.ceil((len(y) / sr) / quarter_sec / 4.0))
        for b in range(max_bar_idx):
            q0 = b * 4.0
            q1 = q0 + 4.0
            i0 = int(np.clip(round((q0 * quarter_sec) * sr / 512), 0, len(total_env) - 1))
            i1 = int(np.clip(round((q1 * quarter_sec) * sr / 512), 0, len(total_env) - 1))
            if i1 <= i0:
                bar_energy[b] = 0.0
            else:
                bar_energy[b] = float(np.mean(total_env[i0:i1]))
        energy_guard = (
            float(np.percentile(list(bar_energy.values()), repair_bar_energy_pct))
            if bar_energy
            else 0.0
        )

        bar_has_events: dict[int, bool] = {}
        for q in final_events.keys():
            b = int(q // 4.0)
            bar_has_events[b] = True

        def _slot(q: float) -> float:
            return round(q / grid_step) * grid_step

        for b in range(max_bar_idx):
            if bar_has_events.get(b, False):
                continue
            if raw_hits_by_bar.get(b, 0) < repair_min_raw_hits:
                continue
            if bar_energy.get(b, 0.0) < energy_guard:
                continue
            # 인접 마디가 살아 있는 경우에만 복구(무음 tail 과검출 방지)
            if not (bar_has_events.get(b - 1, False) or bar_has_events.get(b + 1, False)):
                continue

            base = b * 4.0
            q_k = _slot(base + 0.0)
            q_s = _slot(base + 1.0)
            q_h = _slot(base + 0.5)
            final_events.setdefault(q_k, [])
            if G.KICK not in final_events[q_k]:
                final_events[q_k].insert(0, G.KICK)
            final_events.setdefault(q_s, [])
            if G.SNARE not in final_events[q_s]:
                final_events[q_s].append(G.SNARE)
            final_events.setdefault(q_h, [])
            if G.CLOSED_HH not in final_events[q_h]:
                final_events[q_h].append(G.CLOSED_HH)

    _apply_reference_kit_constraints(
        final_events,
        allowed=reference_allowed_gm,
        remap=reference_gm_remap,
    )

    if reference_measure_slots is not None:
        _tol_slot = float(reference_slot_tolerance_ql if reference_slot_tolerance_ql is not None else 0.28)
        prune_events_to_reference_slots(
            final_events,
            reference_measure_slots,
            tol_ql=_tol_slot,
        )
        snap_events_to_reference_onsets(
            final_events,
            reference_measure_slots,
            tol_ql=_tol_slot,
        )
        if reference_overwrite_touched_measures:
            overwrite_touched_measures_with_reference_slots(final_events, reference_measure_slots)

    # 정답 슬롯 스냅/덮어쓰기가 1/6, 1/12 같은 3연음 격자를 만들 수 있어,
    # 최종 출력에서는 beat_division 격자(기본 16분)로 다시 스냅해 3연음 표기를 막는다.
    if disallow_tuplets and final_events:
        snap_step = 0.5 if simplify_to_eighth else float(step_q)
        snapped: dict[float, list[int]] = {}
        for q, ps in final_events.items():
            tq = round(float(q) / snap_step) * snap_step
            cur = snapped.setdefault(tq, [])
            for p in ps:
                if p not in cur:
                    cur.append(p)
        for q in list(snapped.keys()):
            preserve_fill = int(q // 4.0) in fill_bars
            snapped[q] = _make_playable_slot(snapped[q], preserve_fill=preserve_fill)
            if not snapped[q]:
                snapped.pop(q, None)
        final_events = snapped

    # NOTE: 정답 슬롯 스냅/덮어쓰기가 3연음 위치(1/6, 1/12 등)로 키를 밀 수 있어,
    # 최종적으로 표기 단순화(8분 격자)는 가장 마지막에 적용한다.
    if simplify_to_eighth:
        # 전 구간 8분 격자 고정: 16분/3연음 등 복잡 표기 제거
        merged: dict[float, list[int]] = {}
        for q, ps in final_events.items():
            tq = round(q * 2.0) / 2.0
            cur = merged.setdefault(tq, [])
            for p in ps:
                if p not in cur:
                    cur.append(p)

        for q in list(merged.keys()):
            preserve_fill = int(q // 4.0) in fill_bars
            merged[q] = _make_playable_slot(merged[q], preserve_fill=preserve_fill)
            if not merged[q]:
                merged.pop(q, None)
        final_events = merged

    part = stream.Part()
    drum_inst = instrument.UnpitchedPercussion()
    drum_inst.instrumentName = "Drumset"
    drum_inst.midiChannel = 9
    part.insert(0, drum_inst)
    part.insert(0, clef.PercussionClef())
    part.insert(0, meter.TimeSignature("4/4"))
    shown_bpm = float(round(tempo_bpm)) if abs(tempo_bpm - round(tempo_bpm)) < 0.6 else float(tempo_bpm)
    part.insert(0, m21tempo.MetronomeMark(number=shown_bpm))

    for q, ps in sorted(final_events.items(), key=lambda kv: kv[0]):
        # 동시 타격은 단일 코드로 표기해 과도한 보이스 분기를 줄인다.
        c = gm_pitches_to_percussion_chord(ps)
        # 예전: 킥/스네어/탐만 16분 길이, 심벌·햇만 있는 칸은 8분 → 악보에 16·8분이 섞임.
        # simplify_to_eighth 이면 온셋이 이미 8분 격자이므로 길이도 8분(ql=0.5)으로 통일.
        # 아니면 스냅 격자(step_q)에 맞춰 모든 타건을 동일 길이로 둔다.
        if simplify_to_eighth:
            c.quarterLength = 0.5
        else:
            c.quarterLength = float(step_q)
        part.insert(q, c)

    # 정답 악보 마디 수까지 타격이 없으면 MusicXML 마디가 잘리므로, 빈 마디는 전마디 rest 로 채운다.
    if reference_measure_slots:
        max_mn = max(reference_measure_slots.keys())
        bars_with_hit = {int(q // 4.0) + 1 for q in final_events}
        for mn in range(1, max_mn + 1):
            if mn in bars_with_hit:
                continue
            bi = mn - 1
            r = m21note.Rest()
            r.quarterLength = 4.0
            part.insert(float(bi * 4.0), r)

    score = stream.Score()
    score.insert(0, m21tempo.MetronomeMark(number=shown_bpm))
    score.append(part)

    _ensure_dir(out_xml.parent)
    if out_midi is not None:
        _ensure_dir(out_midi.parent)
        write_drum_midi(score, out_midi)
    write_drum_musicxml(score, out_xml, gm_display_positions=reference_gm_display_positions)
    return out_midi, out_xml
