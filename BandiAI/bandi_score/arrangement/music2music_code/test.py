from api.arranger import BandArranger, DrumArranger

INPUT_MIDI = "test.mid"
DEVICE = "cuda"  # 안 되면 "cpu"

# 1. 기타/베이스/피아노 편곡
band_model = BandArranger(
    "LongshenOu/m2m_arranger",
    hf_ckpt=True,
    device=DEVICE
)

band_mt = band_model.arrange(
    INPUT_MIDI,
    use_preset=None,
    instrument_and_voice=[
        26,  # clean electric guitar
        29,  # overdriven guitar
        33,  # electric bass
        0    # piano
    ]
)

band_mt.to_midi("band_only.mid")
print("band_only.mid 생성 완료")


# 2. 드럼 편곡
drum_model = DrumArranger(
    "LongshenOu/m2m_drummer",
    hf_ckpt=True,
    device=DEVICE
)


drum_mt = drum_model.arrange(
    INPUT_MIDI,
    use_preset="drum",
    merge_with_input=False
)

drum_mt.to_midi("drum_only.mid")
print("drum_only.mid 생성 완료")