import type { PluginClientContext } from "@getpaseo/plugin/client";
import { clearDrafts, TimelineCard } from "./client/surface-card";
import { SURFACE_ROW_KIND, SURFACE_ROW_VERSION, timelineRowSchema } from "./shared/protocol";

export default function contribute(client: PluginClientContext) {
  client.addTimelineRenderer({
    kind: SURFACE_ROW_KIND,
    version: SURFACE_ROW_VERSION,
    schema: timelineRowSchema,
    Component: TimelineCard,
  });
  return () => clearDrafts();
}
