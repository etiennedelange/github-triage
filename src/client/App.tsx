import { LiveAnnouncer } from "@/components/triage/live";
import { RefreshFx } from "@/components/triage/refresh-fx";
import { Workbench } from "@/components/triage/workbench";

export function App() {
  return (
    <RefreshFx>
      <Workbench />
      <LiveAnnouncer />
    </RefreshFx>
  );
}
