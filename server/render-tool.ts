import { defineAgentTool, type AgentToolContext } from "@getpaseo/plugin/server";
import { z } from "zod";
import {
  a2uiMessage,
  SURFACE_ROW_KIND,
  SURFACE_ROW_VERSION,
  type JsonObject,
  type TimelineRow,
} from "../shared/protocol";
import { applyMessage, validateSurface, type Surfaces } from "../shared/surface";

type PaseoApi = AgentToolContext["paseo"];

const MAX_ROW_BYTES = 60 * 1024;

function utf8Length(text: string): number {
  return encodeURIComponent(text).replace(/%[0-9A-F]{2}/g, "x").length;
}

interface AgentSurfaces {
  surfaces: Surfaces;
  /** The timeline row that currently draws each surface. */
  liveRows: Map<string, string>;
  /** Surfaces drawn during the running turn, moved below its final message when it ends. */
  touchedThisTurn: Set<string>;
  nextRow: number;
}

const agents = new Map<string, AgentSurfaces>();

function agentState(agentId: string): AgentSurfaces {
  let state = agents.get(agentId);
  if (!state) {
    state = { surfaces: {}, liveRows: new Map(), touchedThisTurn: new Set(), nextRow: 1 };
    agents.set(agentId, state);
  }
  return state;
}

export function forgetAgent(agentId: string): void {
  agents.delete(agentId);
}

async function appendRow(paseo: PaseoApi, agentId: string, id: string, row: TimelineRow): Promise<void> {
  await paseo.agents.ref(agentId).timeline.append({
    type: "plugin",
    id,
    kind: SURFACE_ROW_KIND,
    version: SURFACE_ROW_VERSION,
    data: row as unknown as JsonObject,
  });
}

/**
 * Draws a surface on a fresh row and turns its previous row into an "updated below" note.
 * Paseo folds a finished turn's rows into "View turn details" up to the final assistant message,
 * so a surface has to move to a row appended after that message to stay visible.
 */
async function drawOnNewRow(paseo: PaseoApi, agentId: string, state: AgentSurfaces, surfaceId: string) {
  const surface = state.surfaces[surfaceId];
  if (!surface) return;
  const previous = state.liveRows.get(surfaceId);
  const rowId = `surface-${surfaceId}-${state.nextRow++}`;
  await appendRow(paseo, agentId, rowId, surface);
  state.liveRows.set(surfaceId, rowId);
  if (previous) await appendRow(paseo, agentId, previous, { surfaceId, superseded: true });
}

/** Moves the surfaces a finished turn drew below its final message. */
export async function relocateAfterTurn(paseo: PaseoApi, agentId: string): Promise<void> {
  const state = agents.get(agentId);
  if (!state || state.touchedThisTurn.size === 0) return;
  const touched = [...state.touchedThisTurn];
  state.touchedThisTurn.clear();
  for (const surfaceId of touched) {
    if (state.surfaces[surfaceId]?.deleted) continue;
    await drawOnNewRow(paseo, agentId, state, surfaceId);
  }
}

export const renderTool = defineAgentTool({
  name: "a2ui_render",
  title: "Render A2UI",
  description:
    "Show interactive UI to the user. Takes A2UI v1.0 messages (createSurface, updateComponents, " +
    "updateDataModel, deleteSurface) and draws each surface as a card in the chat. Button events " +
    'come back as a user message starting with "[A2UI action]".',
  input: z.object({
    messages: z.array(a2uiMessage).min(1).describe("A2UI v1.0 messages, applied in order."),
  }),
  async execute({ messages }, { agent, paseo }) {
    const state = agentState(agent.id);
    let surfaces = state.surfaces;
    const touched = new Set<string>();
    const problems: string[] = [];
    for (const message of messages) {
      const result = applyMessage(surfaces, message);
      if (result.surfaces !== surfaces) touched.add(result.surfaceId);
      surfaces = result.surfaces;
      problems.push(...result.problems);
    }

    const rendered: string[] = [];
    for (const surfaceId of touched) {
      const surface = surfaces[surfaceId];
      if (!surface) continue;
      problems.push(...validateSurface(surface));
      const bytes = utf8Length(JSON.stringify(surface));
      if (bytes > MAX_ROW_BYTES) {
        problems.push(`Surface "${surfaceId}" is ${bytes} bytes, over the ${MAX_ROW_BYTES} byte limit. Not drawn.`);
        continue;
      }
      state.surfaces = { ...state.surfaces, [surfaceId]: surface };
      const liveRow = state.liveRows.get(surfaceId);
      if (liveRow && (state.touchedThisTurn.has(surfaceId) || surface.deleted)) {
        await appendRow(paseo, agent.id, liveRow, surface);
      } else {
        await drawOnNewRow(paseo, agent.id, state, surfaceId);
      }
      state.touchedThisTurn.add(surfaceId);
      rendered.push(
        surface.deleted ? `Deleted surface "${surfaceId}".` : `Drew surface "${surfaceId}" (revision ${surface.revision}).`,
      );
    }

    const lines = [...rendered];
    if (problems.length > 0) lines.push("Problems:", ...problems.map((problem) => `- ${problem}`));
    return { text: lines.join("\n") || "Nothing to draw.", isError: rendered.length === 0 };
  },
});
