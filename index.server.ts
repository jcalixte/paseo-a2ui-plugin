import type { PluginServerContext } from "@getpaseo/plugin/server";
import { A2UI_INSTRUCTIONS } from "./server/instructions";
import { forgetAgent, renderTool } from "./server/render-tool";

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
    server.addHook("agent.archive.after", async ({ agent }) => forgetAgent(agent.id)),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
