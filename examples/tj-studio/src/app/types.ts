import type { Bootstrap } from "../shared";

export type Route =
  | "home"
  | "agents"
  | "create"
  | "workspace"
  | "activity"
  | "assistant"
  | "media"
  | "research"
  | "github"
  | "memory"
  | "settings"
  | "harness"
  | "automations";

export type Navigate = (route: Route) => void;

export interface ScreenProps {
  navigate: Navigate;
  bootstrap: Bootstrap;
  refresh: () => Promise<void>;
  openProject: (projectId: string) => void;
}

/** Rendered only while the real payload is loading, never as fake data. */
export const EMPTY_BOOTSTRAP: Bootstrap = {
  stats: { models: 0, projects: 0, agents: 0, completedTasks: 0 },
  agents: [],
  models: [],
  projects: [],
  activity: [],
  providers: [],
  capabilities: [],
  memoryCount: 0,
  conversations: [],
  assistantModel: ""
};
