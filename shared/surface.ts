import { setAt } from "./binding";
import {
  BASIC_CATALOG_ID,
  BASIC_COMPONENTS,
  type A2uiComponent,
  type A2uiMessage,
  type SurfaceState,
} from "./protocol";

export type Surfaces = Readonly<Record<string, SurfaceState>>;

export interface ApplyResult {
  surfaces: Surfaces;
  surfaceId: string;
  problems: string[];
}

function emptySurface(surfaceId: string, revision: number): SurfaceState {
  return {
    surfaceId,
    catalogId: BASIC_CATALOG_ID,
    sendDataModel: false,
    components: {},
    dataModel: {},
    revision,
    deleted: false,
  };
}

function withComponents(state: SurfaceState, components: A2uiComponent[]): SurfaceState {
  const next = { ...state.components };
  for (const component of components) next[component.id] = component;
  return { ...state, components: next };
}

export function applyMessage(surfaces: Surfaces, message: A2uiMessage): ApplyResult {
  const problems: string[] = [];
  if ("createSurface" in message) {
    const { surfaceId, catalogId, sendDataModel, components, dataModel } = message.createSurface;
    const previous = surfaces[surfaceId];
    if (previous && !previous.deleted) {
      problems.push(`createSurface "${surfaceId}": surface already existed and was replaced.`);
    }
    if (catalogId && catalogId !== BASIC_CATALOG_ID) {
      problems.push(`createSurface "${surfaceId}": only the basic catalog is supported; rendering with it.`);
    }
    let state = emptySurface(surfaceId, (previous?.revision ?? 0) + 1);
    state.sendDataModel = sendDataModel ?? false;
    if (components) state = withComponents(state, components as A2uiComponent[]);
    if (dataModel) state.dataModel = dataModel;
    return { surfaces: { ...surfaces, [surfaceId]: state }, surfaceId, problems };
  }

  const surfaceId =
    "updateComponents" in message
      ? message.updateComponents.surfaceId
      : "updateDataModel" in message
        ? message.updateDataModel.surfaceId
        : message.deleteSurface.surfaceId;
  const current = surfaces[surfaceId];
  if (!current || current.deleted) {
    problems.push(`Unknown surface "${surfaceId}": send createSurface first. Message skipped.`);
    return { surfaces, surfaceId, problems };
  }

  let next: SurfaceState;
  if ("updateComponents" in message) {
    next = withComponents(current, message.updateComponents.components as A2uiComponent[]);
  } else if ("updateDataModel" in message) {
    const { path, value } = message.updateDataModel;
    next = { ...current, dataModel: setAt(current.dataModel, path ?? "/", value) };
  } else {
    next = { ...current, deleted: true };
  }
  next.revision = current.revision + 1;
  return { surfaces: { ...surfaces, [surfaceId]: next }, surfaceId, problems };
}

/** Ids a component references as children, including template and tab children. */
export function referencedIds(component: A2uiComponent): string[] {
  const ids: string[] = [];
  const add = (value: unknown) => {
    if (typeof value === "string") ids.push(value);
  };
  add(component.child);
  add(component.trigger);
  add(component.content);
  const { children, tabs } = component;
  if (Array.isArray(children)) children.forEach(add);
  else if (children && typeof children === "object") add((children as { componentId?: unknown }).componentId);
  if (Array.isArray(tabs)) for (const tab of tabs) add((tab as { child?: unknown })?.child);
  return ids;
}

const KNOWN = new Set<string>(BASIC_COMPONENTS);

export function validateSurface(state: SurfaceState): string[] {
  if (state.deleted) return [];
  const problems: string[] = [];
  const { components, surfaceId } = state;
  if (!components.root) problems.push(`Surface "${surfaceId}" has no component with id "root"; nothing renders yet.`);
  for (const component of Object.values(components)) {
    if (!KNOWN.has(component.component)) {
      problems.push(`Component "${component.id}" uses unknown type "${component.component}".`);
    }
    for (const id of referencedIds(component)) {
      if (!components[id]) problems.push(`Component "${component.id}" references missing id "${id}".`);
    }
  }
  return problems;
}
