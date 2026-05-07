import { ArrangeWorkspace } from "@/widgets/arrange-workspace";

import styles from "./ArrangePage.module.css";

export function ArrangePage() {
  return (
    <div className={styles.root}>
      <ArrangeWorkspace />
    </div>
  );
}
