import type { PluginServerContext } from "@getpaseo/plugin/server";
import { A2UI_INSTRUCTIONS } from "./server/instructions";
import { forgetAgent, relocateAfterTurn, renderTool } from "./server/render-tool";

export default function contribute(server: PluginServerContext) {
  const removers = [
    server.addHook("agent.open.before", async ({ request }) => {
      if (request.purpose === "history") return;
      return {
        ...request,
        tools: [...request.tools, renderTool],
        appendSystemPrompt: [...(request.appendSystemPrompt ?? []), A2UI_INSTRUCTIONS],
      };
    }),
    server.addHook("agent.turn.after", async ({ agent }, { paseo }) => {
      await relocateAfterTurn(paseo, agent.id).catch((error: unknown) => console.error("Moving A2UI surfaces failed", error));
    }),
    server.addHook("agent.archive.after", async ({ agent }) => forgetAgent(agent.id)),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
