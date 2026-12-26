import { useEffect } from "react";

import { buildItems, placement, scoped } from "./domain/triage";
import { PAGES, useRoute, type Page } from "./route";
import { clock, github, marks as markStore, scenario, scope, ViewContext, type View } from "./state";
import { ConfirmDialog, DetailSheet } from "./ui/detail";
import { HomePage } from "./ui/home";
import { ActivityPage, InboxPage, MyWorkPage, RepositoriesPage, ReviewsPage, SecurityPage } from "./ui/pages";
import { Palette } from "./ui/palette";
import { SettingsDialog, Toasts } from "./ui/settings";
import { DemoLine, Masthead, Notice, Sidebar, TopBar } from "./ui/shell";
import { WorkbenchPage } from "./ui/workbench";
import { WorkspaceDialog } from "./ui/workspace-dialog";

const VIEWS: Record<Page, () => React.ReactNode> = {
  home: HomePage,
  workbench: WorkbenchPage,
  inbox: InboxPage,
  reviews: ReviewsPage,
  "my-work": MyWorkPage,
  security: SecurityPage,
  repositories: RepositoriesPage,
  activity: ActivityPage,
};

export function App() {
  const { page } = useRoute();
  const all = github.useValue();
  const chosen = scope.useValue();
  const marks = markStore.useValue();
  const now = clock.useValue();
  const state = scenario.useValue();
  const data = scoped(all, chosen);
  const items = buildItems(data, marks, now);
  const view: View = {
    data,
    items,
    active: items.filter((i) => placement(i.id, marks, now) === "active"),
    marks,
    now,
    loading: state === "loading",
    canAct: state !== "offline",
  };
  useEffect(() => {
    document.title = page === "home" ? "GitHub Dispatch" : `${PAGES[page]} – GitHub Dispatch`;
    window.scrollTo(0, 0);
  }, [page]);
  const Current = VIEWS[page];
  return (
    <ViewContext value={view}>
      <div className="flex min-h-dvh">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar />
          <Masthead page={page} />
          <Notice />
          <main className="flex-1">
            <Current />
          </main>
          <DemoLine />
        </div>
      </div>
      <DetailSheet />
      <ConfirmDialog />
      <WorkspaceDialog />
      <SettingsDialog />
      <Palette />
      <Toasts />
    </ViewContext>
  );
}
