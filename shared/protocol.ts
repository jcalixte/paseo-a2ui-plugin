import { z } from "zod";

export const A2UI_VERSION = "1.0";
export const BASIC_CATALOG_ID = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

export const SURFACE_ROW_KIND = "a2ui-surface";
export const SURFACE_ROW_VERSION = 1;

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export const BASIC_COMPONENTS = [
  "Text",
  "Image",
  "Icon",
  "Video",
  "AudioPlayer",
  "Row",
  "Column",
  "List",
  "Card",
  "Tabs",
  "Modal",
  "Divider",
  "Button",
  "TextField",
  "CheckBox",
  "ChoicePicker",
  "Slider",
  "DateTimeInput",
] as const;

export interface A2uiComponent {
  id: string;
  component: string;
  [prop: string]: unknown;
}

const jsonValue: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([z.null(), z.boolean(), z.number(), z.string(), z.array(jsonValue), z.record(z.string(), jsonValue)]),
);

const componentSchema = z.looseObject({
  id: z.string().min(1).describe('Unique id in the surface. One component must have id "root".'),
  component: z.string().min(1).describe("Basic catalog component name, e.g. Column, Text, Button."),
});

const surfaceId = z.string().min(1);
const version = z.string().optional();

export const createSurfaceMessage = z.object({
  version,
  createSurface: z.object({
    surfaceId,
    catalogId: z.string().optional(),
    sendDataModel: z.boolean().optional(),
    components: z.array(componentSchema).optional(),
    dataModel: z.record(z.string(), jsonValue).optional(),
  }),
});

export const updateComponentsMessage = z.object({
  version,
  updateComponents: z.object({ surfaceId, components: z.array(componentSchema) }),
});

export const updateDataModelMessage = z.object({
  version,
  updateDataModel: z.object({
    surfaceId,
    path: z.string().optional().describe('JSON Pointer, defaults to "/".'),
    value: jsonValue.describe("New value at path. null deletes the key."),
  }),
});

export const deleteSurfaceMessage = z.object({
  version,
  deleteSurface: z.object({ surfaceId }),
});

export const a2uiMessage = z.union([
  createSurfaceMessage,
  updateComponentsMessage,
  updateDataModelMessage,
  deleteSurfaceMessage,
]);

export type A2uiMessage = z.output<typeof a2uiMessage>;

export interface SurfaceState {
  surfaceId: string;
  catalogId: string;
  sendDataModel: boolean;
  components: Record<string, A2uiComponent>;
  dataModel: JsonObject;
  revision: number;
  deleted: boolean;
}

export const surfaceRowSchema = z.object({
  surfaceId: z.string(),
  catalogId: z.string(),
  sendDataModel: z.boolean(),
  components: z.record(z.string(), componentSchema),
  dataModel: z.record(z.string(), jsonValue),
  revision: z.number(),
  deleted: z.boolean(),
});

export type SurfaceRow = z.output<typeof surfaceRowSchema>;

/** Left behind where a surface used to be drawn once a later row carries it. */
export const supersededRowSchema = z.object({
  surfaceId: z.string(),
  superseded: z.literal(true),
});

export type SupersededRow = z.output<typeof supersededRowSchema>;

export const timelineRowSchema = z.union([surfaceRowSchema, supersededRowSchema]);

export type TimelineRow = z.output<typeof timelineRowSchema>;
