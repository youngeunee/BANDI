import styles from "./UploadSection.module.css";
import { ACCEPT_AUDIO_ONLY } from "@/shared/constants/upload";
import { SpeakerIcon } from "@/shared/ui/speaker-icon";

type UploadSectionProps = {
  instruction: string;
  onFileChange?: (file: File | null) => void;
};

export function UploadSection({ instruction, onFileChange }: UploadSectionProps) {
  return (
    <div className={styles.root}>
      <p className={styles.instruction}>{instruction}</p>
      <label className={styles.dropzone}>
        <input
          type="file"
          accept={ACCEPT_AUDIO_ONLY}
          className={styles.fileInput}
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            onFileChange?.(file);
            e.target.value = "";
          }}
        />
        <SpeakerIcon className={styles.speakerIcon} />
        <p className={styles.hintPrimary}>.mp3 · .wav 파일을 눌러 선택하세요</p>
        <p className={styles.hintSub}>click to upload</p>
      </label>
    </div>
  );
}
