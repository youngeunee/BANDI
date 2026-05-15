from madmom.features.beats import RNNBeatProcessor, DBNBeatTrackingProcessor
import numpy as np

def detect_beats_and_bpm(audio_path, fps=100):
    # 1) beat activation 추출
    act = RNNBeatProcessor()(audio_path)

    # 2) beat time(sec) 추적
    proc = DBNBeatTrackingProcessor(fps=fps)
    beats = proc(act)

    # 3) beat 간격으로 BPM 계산
    intervals = np.diff(beats)  # beat 사이 시간 차이
    median_interval = np.median(intervals)  # 튀는 값 방지용 median
    bpm = 60.0 / median_interval

    return beats, bpm

if __name__ == "__main__":
    audio_file = "/mnt/c/Users/SSAFY/Desktop/nkw601/project/S14P31C103/BandiAI/original/audio/happy.mp3"

    beats, bpm = detect_beats_and_bpm(audio_file)

    print(f"Detected {len(beats)} beats")
    print(f"Estimated BPM: {bpm:.2f}")

    print("First 20 beats:")
    for t in beats[:20]:
        print(f"{t:.3f}")