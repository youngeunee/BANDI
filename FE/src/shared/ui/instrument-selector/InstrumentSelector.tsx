"use client";

import styles from "./InstrumentSelector.module.css";

const INSTRUMENTS = ["기타", "드럼", "건반", "베이스"] as const;
export type Instrument = (typeof INSTRUMENTS)[number];

type InstrumentSelectorProps = {
  selected: Instrument[];
  onChange: (selected: Instrument[]) => void;
};

export function InstrumentSelector({
  selected,
  onChange,
}: InstrumentSelectorProps) {
  const toggle = (instrument: Instrument) => {
    if (selected.includes(instrument)) {
      onChange(selected.filter((i) => i !== instrument));
    } else {
      onChange([...selected, instrument]);
    }
  };

  return (
    <div className={styles.root}>
      <p className={styles.label}>
        <span aria-hidden>•</span> 필요한 세션을 선택해주세요.
      </p>
      <div className={styles.tagRow}>
        {INSTRUMENTS.map((instrument) => {
          const isActive = selected.includes(instrument);
          return (
            <button
              key={instrument}
              type="button"
              onClick={() => toggle(instrument)}
              aria-pressed={isActive}
              className={`${styles.tag} ${isActive ? styles.tagActive : styles.tagInactive}`}
            >
              {instrument}
            </button>
          );
        })}
      </div>
    </div>
  );
}
