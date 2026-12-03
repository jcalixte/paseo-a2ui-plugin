import { resolve, type Scope } from "../shared/binding";
import { A2UI_VERSION, type JsonObject } from "../shared/protocol";

export const ACTION_PREFIX = "[A2UI action]";

export type ResolvedAction =
  | { kind: "event"; prompt: string }
  | { kind: "openUrl"; url: string }
  | { kind: "none" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isSafeUrl(url: unknown): url is string {
  return typeof url === "string" && /^https?:\/\//i.test(url);
}

/** Turns a Button `action` into the prompt to send, or a local function to run. */
export function resolveAction(input: {
  action: unknown;
  surfaceId: string;
  sourceComponentId: string;
  scope: Scope;
  sendDataModel: boolean;
  dataModel: JsonObject;
  now?: Date;
}): ResolvedAction {
  const { action, scope } = input;
  if (!isRecord(action)) return { kind: "none" };

  const call = action.functionCall;
  if (isRecord(call)) {
    if (call["@call"] !== "openUrl") {
      resolve(call, scope);
      return { kind: "none" };
    }
    const args = resolve(call.args ?? {}, scope);
    const url = isRecord(args) ? args.url : undefined;
    return isSafeUrl(url) ? { kind: "openUrl", url } : { kind: "none" };
  }

  const event = action.event;
  if (!isRecord(event) || typeof event.name !== "string") return { kind: "none" };
  const context = resolve(event.context ?? {}, scope);
  const userMessage = event.userMessage === undefined ? undefined : resolve(event.userMessage, scope);
  const message = {
    version: A2UI_VERSION,
    action: {
      name: event.name,
      surfaceId: input.surfaceId,
      sourceComponentId: input.sourceComponentId,
      timestamp: (input.now ?? new Date()).toISOString(),
      context: isRecord(context) ? context : {},
      ...(typeof userMessage === "string" && userMessage ? { userMessage } : {}),
      ...(input.sendDataModel ? { metadata: { dataModel: input.dataModel } } : {}),
    },
  };
  const headline = typeof userMessage === "string" && userMessage ? userMessage : event.name;
  return { kind: "event", prompt: `${ACTION_PREFIX} ${headline}\n${JSON.stringify(message)}` };
}
