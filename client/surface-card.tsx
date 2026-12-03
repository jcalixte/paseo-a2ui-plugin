import { usePaseo, type PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { rootScope, setAt, type Scope } from "../shared/binding";
import type { JsonObject, JsonValue, SurfaceRow, TimelineRow } from "../shared/protocol";
import { resolveAction } from "./action";
import { SurfaceContext, type SurfaceContextValue } from "./context";
import { Node } from "./nodes";
import { openExternal } from "./web";

interface Draft {
  revision: number;
  model: JsonObject;
}

/** User edits per agent surface, kept while the timeline unmounts rows that scroll away. */
const drafts = new Map<string, Draft>();

export function clearDrafts(): void {
  drafts.clear();
}

export function TimelineCard(props: PluginTimelineItemProps<TimelineRow>) {
  const { data } = props.item;
  if ("superseded" in data) {
    return (
      <Text style={{ color: props.theme.colors.foregroundMuted, fontSize: 12, paddingVertical: 4 }}>
        ↓ UI updated further down.
      </Text>
    );
  }
  return <SurfaceCard {...props} surface={data} />;
}

function SurfaceCard({ agentId, surface, theme, layout }: PluginTimelineItemProps<TimelineRow> & { surface: SurfaceRow }) {
  const paseo = usePaseo();
  const toast = useToast();
  const key = `${agentId}/${surface.surfaceId}`;
  const [draft, setDraft] = useState<Draft | undefined>(() => drafts.get(key));
  const [pending, setPending] = useState(false);
  const model = draft && draft.revision === surface.revision ? draft.model : surface.dataModel;

  const setValue = useCallback(
    (pointer: string, value: JsonValue) => {
      setDraft((previous) => {
        const base = previous && previous.revision === surface.revision ? previous.model : surface.dataModel;
        const next = { revision: surface.revision, model: setAt(base, pointer, value) };
        drafts.set(key, next);
        return next;
      });
    },
    [key, surface.revision, surface.dataModel],
  );

  const fireAction = useCallback(
    (action: unknown, sourceComponentId: string, scope: Scope) => {
      const resolved = resolveAction({
        action,
        surfaceId: surface.surfaceId,
        sourceComponentId,
        scope,
        sendDataModel: surface.sendDataModel,
        dataModel: scope.model,
      });
      if (resolved.kind === "openUrl") {
        openExternal(resolved.url).catch(() => toast.error("Could not open the link."));
        return;
      }
      if (resolved.kind !== "event") return;
      setPending(true);
      paseo.agents
        .ref(agentId)
        .send(resolved.prompt)
        .catch((error: unknown) => toast.error(`Could not send the action: ${error instanceof Error ? error.message : String(error)}`))
        .finally(() => setPending(false));
    },
    [agentId, paseo, surface.surfaceId, surface.sendDataModel, toast],
  );

  const context = useMemo<SurfaceContextValue>(
    () => ({ surface: { ...surface, dataModel: model }, theme, compact: layout.compact, pending, setValue, fireAction }),
    [surface, model, theme, layout.compact, pending, setValue, fireAction],
  );

  if (surface.deleted) {
    return <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, paddingVertical: 4 }}>UI surface closed.</Text>;
  }
  return (
    <SurfaceContext.Provider value={context}>
      <View style={{ paddingVertical: 6, maxWidth: layout.compact ? undefined : 720, gap: 8 }}>
        <Node id="root" scope={rootScope(model)} ancestors={[]} />
      </View>
    </SurfaceContext.Provider>
  );
}
