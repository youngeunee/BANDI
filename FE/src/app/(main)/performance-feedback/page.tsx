import { PerformanceFeedbackMock } from "@/views/performance-feedback-mock";
import { RECORD_MENU_ITEMS } from "@/widgets/record-menu/record-menu.constants";

export default function PerformanceFeedbackPage() {
  return <PerformanceFeedbackMock pageTitle={RECORD_MENU_ITEMS[2]} />;
}
