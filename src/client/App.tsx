import { LiveAnnouncer } from "@/components/triage/live";
import { Workbench } from "@/components/triage/workbench";

export function App() {
  return (
    <>
      <Workbench />
      <LiveAnnouncer />
    </>
  );
}
