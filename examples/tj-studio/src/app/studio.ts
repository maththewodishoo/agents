import { useAgent } from "agents/react";
import type { StudioState } from "../shared";

const EMPTY: StudioState = {
  tasks: [],
  model: "",
  lastAutomationCheck: 0
};

export function useStudio() {
  const agent = useAgent<StudioState>({ agent: "StudioAgent", name: "studio" });
  const state = agent.state ?? EMPTY;
  return {
    state,
    connected: Boolean(agent.state),
    tasks: state.tasks,
    call: (method: string, args: unknown[] = []) =>
      agent.call(method, args) as Promise<unknown>
  };
}
