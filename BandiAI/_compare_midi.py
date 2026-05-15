import pretty_midi, os, sys
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
os.chdir(r"C:\Users\SSAFY\Desktop\nkw601\project\S14P31C103\BandiAI")

BPM = 160.0
BEAT = 60.0 / BPM
SIXTEENTH = BEAT / 4

def to_beat(t): return t / BEAT
def nearest_16th(t): return round(t / SIXTEENTH) * SIXTEENTH

def analyze(path, label, max_notes=30):
    print(f"\n{'='*60}")
    print(f"  {label}")
    print(f"{'='*60}")
    try:
        pm = pretty_midi.PrettyMIDI(str(path))
        tc = pm.get_tempo_changes()
        print(f"  MIDI tempo: {list(tc[1][:3])}  (song BPM={BPM})")
        print(f"  duration: {pm.get_end_time():.2f}s = {to_beat(pm.get_end_time()):.1f} beats")
        for i, inst in enumerate(pm.instruments):
            notes = sorted(inst.notes, key=lambda n: n.start)
            if not notes:
                continue
            pitches = [n.pitch for n in notes]
            print(f"\n  Track[{i}] '{inst.name}' is_drum={inst.is_drum}  n={len(notes)}")
            print(f"    pitch range: {min(pitches)}~{max(pitches)}")
            print(f"    first: t={notes[0].start:.3f}s = beat {to_beat(notes[0].start):.2f}  pitch={notes[0].pitch}")
            print(f"    last:  t={notes[-1].start:.3f}s = beat {to_beat(notes[-1].start):.2f}")
            print(f"    {'time':>8}  {'beat':>6}  {'pitch':>5}  {'dur':>6}  {'16th_err':>8}")
            for n in notes[:max_notes]:
                err = n.start - nearest_16th(n.start)
                print(f"    {n.start:8.3f}  {to_beat(n.start):6.2f}  {n.pitch:5d}  {n.end-n.start:6.3f}  {err:+.4f}")
            if len(notes) > max_notes:
                print(f"    ...{len(notes)-max_notes} more")
    except Exception as e:
        import traceback
        print(f"  ERROR: {e}")
        traceback.print_exc()

analyze("result/happy/midi/melody.mid", "RESULT: melody.mid")
analyze("result/happy/midi/guitar.mid", "RESULT: guitar.mid")

print("\n\n--- ANSWER FILES ---")
analyze("original/answer/happy_answer_final_zzin.mid", "ANSWER: happy_answer_final_zzin.mid")
analyze("original/guitar/happy/happy_answer.mid", "ANSWER: happy_answer.mid (guitar)")
analyze("original/drum/happy/happy_drum_answer.mid", "ANSWER: happy_drum_answer.mid")
