import { defineAgentTool } from "@getpaseo/plugin/server";
import { z } from "zod";
import { a2uiMessage, SURFACE_ROW_KIND, SURFACE_ROW_VERSION, type JsonObject, type SurfaceRow } from "../shared/protocol";
import { applyMessage, validateSurface, type Surfaces } from "../shared/surface";

const MAX_ROW_BYTES = 60 * 1024;

function utf8Length(text: string): number {
  return encodeURIComponent(text).replace(/%[0-9A-F]{2}/g, "x").length;
}

const surfacesByAgent = new Map<string, Surfaces>();

export function forgetAgent(agentId: string): void {
  surfacesByAgent.delete(agentId);
}

export function surfaceRowId(surfaceId: string): string {
  return `surface-${surfaceId}`;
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
    const before = surfacesByAgent.get(agent.id) ?? {};
    let surfaces = before;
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
      const state = surfaces[surfaceId];
      if (!state) continue;
      problems.push(...validateSurface(state));
      const row: SurfaceRow = state;
      const bytes = utf8Length(JSON.stringify(row));
      if (bytes > MAX_ROW_BYTES) {
        problems.push(`Surface "${surfaceId}" is ${bytes} bytes, over the ${MAX_ROW_BYTES} byte limit. Not drawn.`);
        surfaces = { ...surfaces, [surfaceId]: before[surfaceId] }; // keep the last drawn state
        continue;
      }
      await paseo.agents.ref(agent.id).timeline.append({
        type: "plugin",
        id: surfaceRowId(surfaceId),
        kind: SURFACE_ROW_KIND,
        version: SURFACE_ROW_VERSION,
        data: row as unknown as JsonObject,
      });
      rendered.push(state.deleted ? `Deleted surface "${surfaceId}".` : `Drew surface "${surfaceId}" (revision ${state.revision}).`);
    }
    surfacesByAgent.set(
      agent.id,
      Object.fromEntries(Object.entries(surfaces).filter(([, state]) => state !== undefined)),
    );

    const lines = [...rendered];
    if (problems.length > 0) lines.push("Problems:", ...problems.map((problem) => `- ${problem}`));
    return { text: lines.join("\n") || "Nothing to draw.", isError: rendered.length === 0 };
  },
});
