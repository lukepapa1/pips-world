import type { ClientState } from "./state";
import { bindOverview } from "./overviewPanel";

const root = document.getElementById("root");
if (!(root instanceof HTMLElement)) throw new Error("Missing preview root");

const state = {
  blueprints: [
    {
      name: "seat",
      version: 1,
      status: "live",
      createdBy: "world",
      createdAt: "2026-11-30T00:00:00.000Z",
      spec: {
        primitives: [
          {
            shape: "box",
            size: [1.2, 0.45, 0.7],
            position: [0, 0.22, 0],
            rotation: [0, 0, 0],
            colour: "#8e3b28",
          },
        ],
      },
    },
  ],
} as ClientState;

bindOverview(root, state);

declare global {
  interface Window {
    __ready: boolean;
  }
}

window.__ready = true;
