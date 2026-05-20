"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import type { PartTypeFilterKey } from "@/features/my-scores/model/sheetInstrument";

import styles from "./InstrumentFilterDropdown.module.css";

type Option = { key: PartTypeFilterKey; label: string };

type Props = {
  value: PartTypeFilterKey;
  options: Option[];
  onChange: (key: PartTypeFilterKey) => void;
};

export function InstrumentFilterDropdown({ value, options, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected = options.find((opt) => opt.key === value) ?? options[0];

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  useEffect(() => {
    setOpen(false);
  }, [value]);

  if (options.length === 0) {
    return null;
  }

  return (
    <div ref={rootRef} className={`${styles.root} ${open ? styles.rootOpen : ""}`}>
      <div className={styles.triggerWrap}>
        <button
          type="button"
          className={styles.trigger}
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={listId}
          aria-label={`악기 필터: ${selected?.label ?? "전체"}`}
        >
          <span className={styles.triggerValue}>{selected?.label ?? "전체"}</span>
          <ChevronDown
            size={13}
            strokeWidth={2.25}
            className={open ? styles.chevronOpen : styles.chevron}
            aria-hidden
          />
        </button>
      </div>
      {open ? (
        <ul id={listId} className={styles.menu} role="listbox" aria-label="악기 필터">
          {options.map((opt) => (
            <li key={opt.key} role="presentation">
              <button
                type="button"
                role="option"
                aria-selected={value === opt.key}
                className={value === opt.key ? styles.optionActive : styles.option}
                onClick={() => onChange(opt.key)}
              >
                {opt.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
