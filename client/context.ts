import type { PluginTheme } from "@getpaseo/plugin";
import { createContext, useContext } from "react";
import type { Scope } from "../shared/binding";
import type { JsonValue, SurfaceRow } from "../shared/protocol";

export interface SurfaceContextValue {
  surface: SurfaceRow;
  theme: PluginTheme;
  compact: boolean;
  /** The agent is running a turn, or one was just requested: event buttons wait. */
  busy: boolean;
  setValue(pointer: string, value: JsonValue): void;
  fireAction(action: unknown, sourceComponentId: string, scope: Scope): void;
}

export const SurfaceContext = createContext<SurfaceContextValue | null>(null);

export function useSurface(): SurfaceContextValue {
  const value = useContext(SurfaceContext);
  if (!value) throw new Error("A2UI component rendered outside a surface");
  return value;
}

/** Text color forced by an enclosing Button, so its label stays readable on the fill. */
export const TextColorContext = createContext<string | null>(null);

/** Set inside a Modal trigger: pressing a Button opens the modal instead of firing its action. */
export const ModalTriggerContext = createContext<(() => void) | null>(null);
