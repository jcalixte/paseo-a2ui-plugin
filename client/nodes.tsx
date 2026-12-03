import { ExternalLink, Icon, Modal, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useContext, useState, type ReactNode } from "react";
import { Image, Pressable, Text, View, type ImageResizeMode, type ViewStyle } from "react-native";
import {
  absolutePath,
  boundPath,
  failedChecks,
  getAt,
  resolve,
  resolveText,
  type Scope,
} from "../shared/binding";
import type { A2uiComponent, JsonValue } from "../shared/protocol";
import { isSafeUrl } from "./action";
import { ModalTriggerContext, TextColorContext, useSurface } from "./context";
import { lucideName } from "./icons";

const MAX_DEPTH = 40;

interface NodeProps {
  id: string;
  scope: Scope;
  ancestors: readonly string[];
  /** Set by Row and Column so a child's `weight` becomes flex grow. */
  inFlex?: boolean;
}

interface ComponentProps {
  component: A2uiComponent;
  scope: Scope;
  ancestors: readonly string[];
}

export function Node({ id, scope, ancestors, inFlex }: NodeProps) {
  const { surface, theme } = useSurface();
  const component = surface.components[id];
  if (!component) {
    return <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>Loading…</Text>;
  }
  if (ancestors.includes(id) || ancestors.length > MAX_DEPTH) {
    return <Text style={{ color: theme.colors.statusDanger, fontSize: 12 }}>Cyclic component "{id}"</Text>;
  }
  const hidden = resolve((component["@accessibility"] as { hidden?: unknown } | undefined)?.hidden, scope);
  if (hidden === true) return null;
  const Renderer = RENDERERS[component.component] ?? Unsupported;
  const next = [...ancestors, id];
  const weight = typeof component.weight === "number" ? component.weight : undefined;
  const rendered = <Renderer component={component} scope={scope} ancestors={next} />;
  if (!inFlex) return rendered;
  return <View style={weight !== undefined ? { flexGrow: weight, flexBasis: 0, minWidth: 0 } : { flexShrink: 1 }}>{rendered}</View>;
}

function accessibilityLabel(component: A2uiComponent, scope: Scope): string | undefined {
  const a11y = component["@accessibility"] as { label?: unknown } | undefined;
  const label = a11y?.label === undefined ? "" : resolveText(a11y.label, scope);
  return label || undefined;
}

/** Child entries of a container: fixed ids, or one entry per item of a template's list. */
function childEntries(children: unknown, scope: Scope): { key: string; id: string; scope: Scope }[] {
  if (Array.isArray(children)) {
    return children
      .filter((id): id is string => typeof id === "string")
      .map((id, index) => ({ key: `${id}:${index}`, id, scope }));
  }
  if (!children || typeof children !== "object") return [];
  const { path, componentId } = children as { path?: unknown; componentId?: unknown };
  if (typeof path !== "string" || typeof componentId !== "string") return [];
  const base = absolutePath(path, scope.base);
  const list = getAt(scope.model, base);
  const keys = Array.isArray(list)
    ? list.map((_, index) => String(index))
    : list && typeof list === "object"
      ? Object.keys(list)
      : [];
  return keys.map((key, index) => ({
    key: `${componentId}:${key}`,
    id: componentId,
    scope: { model: scope.model, base: `${base}/${key.replace(/~/g, "~0").replace(/\//g, "~1")}`, index },
  }));
}

const JUSTIFY: Record<string, ViewStyle["justifyContent"]> = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  spaceBetween: "space-between",
  spaceAround: "space-around",
  spaceEvenly: "space-evenly",
};
const ALIGN: Record<string, ViewStyle["alignItems"]> = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  stretch: "stretch",
};

function Stack({ component, scope, ancestors, direction }: ComponentProps & { direction: "row" | "column" }) {
  const { compact } = useSurface();
  const justify = JUSTIFY[String(component.justify)] ?? "flex-start";
  const align = ALIGN[String(component.align)] ?? "stretch";
  return (
    <View
      accessibilityLabel={accessibilityLabel(component, scope)}
      style={{ flexDirection: direction, justifyContent: justify, alignItems: align, gap: compact ? 8 : 10 }}
    >
      {childEntries(component.children, scope).map((entry) => (
        <Node key={entry.key} id={entry.id} scope={entry.scope} ancestors={ancestors} inFlex />
      ))}
    </View>
  );
}

function ListNode({ component, scope, ancestors }: ComponentProps) {
  const entries = childEntries(component.children, scope);
  if (component.direction !== "horizontal") return <Stack component={component} scope={scope} ancestors={ancestors} direction="column" />;
  return (
    <ScrollView horizontal contentContainerStyle={{ gap: 10 }}>
      {entries.map((entry) => (
        <Node key={entry.key} id={entry.id} scope={entry.scope} ancestors={ancestors} />
      ))}
    </ScrollView>
  );
}

const TEXT_SIZES: Record<string, { fontSize: number; fontWeight?: "600" | "700" }> = {
  h1: { fontSize: 22, fontWeight: "700" },
  h2: { fontSize: 19, fontWeight: "700" },
  h3: { fontSize: 17, fontWeight: "600" },
  h4: { fontSize: 15, fontWeight: "600" },
  h5: { fontSize: 14, fontWeight: "600" },
  body: { fontSize: 14 },
  caption: { fontSize: 12 },
};

function TextNode({ component, scope }: ComponentProps) {
  const { theme } = useSurface();
  const forced = useContext(TextColorContext);
  const variant = String(component.variant ?? "body");
  const size = TEXT_SIZES[variant] ?? TEXT_SIZES.body;
  const color = forced ?? (variant === "caption" ? theme.colors.foregroundMuted : theme.colors.foreground);
  return (
    <Text accessibilityLabel={accessibilityLabel(component, scope)} style={{ ...size, color, lineHeight: size.fontSize * 1.4 }}>
      {resolveText(component.text, scope)}
    </Text>
  );
}

const IMAGE_SIZES: Record<string, ViewStyle> = {
  icon: { width: 24, height: 24 },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  smallFeature: { width: 96, height: 72 },
  mediumFeature: { width: "100%", height: 160 },
  largeFeature: { width: "100%", height: 240 },
  header: { width: "100%", height: 180 },
};
const FIT: Record<string, ImageResizeMode> = {
  contain: "contain",
  cover: "cover",
  fill: "stretch",
  none: "center",
  scaleDown: "contain",
};

function ImageNode({ component, scope }: ComponentProps) {
  const { theme } = useSurface();
  const url = resolveText(component.url, scope);
  const size = IMAGE_SIZES[String(component.variant)] ?? IMAGE_SIZES.mediumFeature;
  const description = resolveText(component.description, scope) || accessibilityLabel(component, scope);
  if (!isSafeUrl(url) && !/^data:image\//i.test(url)) {
    return <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>[image: {description ?? "unavailable"}]</Text>;
  }
  return (
    <Image
      source={{ uri: url }}
      accessibilityLabel={description}
      resizeMode={FIT[String(component.fit)] ?? "stretch"}
      style={[{ borderRadius: 8, backgroundColor: theme.colors.surface2 }, size] as never}
    />
  );
}

function IconNode({ component, scope }: ComponentProps) {
  const { theme } = useSurface();
  const forced = useContext(TextColorContext);
  const color = forced ?? theme.colors.foreground;
  const name = component.name;
  if (name && typeof name === "object" && "svgPath" in name) {
    const path = resolveText((name as { svgPath: unknown }).svgPath, scope).replace(/[^a-zA-Z0-9.,\s-]/g, "");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${path}" fill="${color}"/></svg>`;
    return <Icon icon={{ svg }} size={20} color={color} />;
  }
  return <Icon name={lucideName(resolveText(name, scope))} size={20} color={color} />;
}

function MediaLink({ component, scope }: ComponentProps) {
  const { theme } = useSurface();
  const url = resolveText(component.url, scope);
  const label = component.component === "Video" ? "Open video" : "Open audio";
  if (!isSafeUrl(url)) return <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>[{label.toLowerCase()} unavailable]</Text>;
  return (
    <ExternalLink href={url} accessibilityLabel={label}>
      <Text style={{ color: theme.colors.accent, fontSize: 14 }}>▶ {label}</Text>
    </ExternalLink>
  );
}

function CardNode({ component, scope, ancestors }: ComponentProps) {
  const { theme, compact } = useSurface();
  return (
    <View
      accessibilityLabel={accessibilityLabel(component, scope)}
      style={{
        padding: compact ? 12 : 16,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
      }}
    >
      {typeof component.child === "string" && <Node id={component.child} scope={scope} ancestors={ancestors} />}
    </View>
  );
}

function TabsNode({ component, scope, ancestors }: ComponentProps) {
  const { theme } = useSurface();
  const [selected, setSelected] = useState(0);
  const tabs = (Array.isArray(component.tabs) ? component.tabs : []) as { title?: unknown; child?: unknown }[];
  const current = tabs[Math.min(selected, tabs.length - 1)];
  return (
    <View style={{ gap: 10 }}>
      <View accessibilityRole="tablist" style={{ flexDirection: "row", flexWrap: "wrap", borderBottomWidth: 1, borderColor: theme.colors.border }}>
        {tabs.map((tab, index) => {
          const active = index === selected;
          const title = resolveText(tab.title, scope);
          return (
            <Pressable
              key={index}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={title}
              onPress={() => setSelected(index)}
              style={{
                paddingVertical: 8,
                paddingHorizontal: 12,
                borderBottomWidth: 2,
                borderColor: active ? theme.colors.accent : "transparent",
                marginBottom: -1,
              }}
            >
              <Text style={{ color: active ? theme.colors.foreground : theme.colors.foregroundMuted, fontWeight: active ? "600" : "400" }}>
                {title}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {typeof current?.child === "string" && <Node id={current.child} scope={scope} ancestors={ancestors} />}
    </View>
  );
}

function ModalNode({ component, scope, ancestors }: ComponentProps) {
  const [open, setOpen] = useState(false);
  const title = accessibilityLabel(component, scope) ?? "Details";
  return (
    <>
      <ModalTriggerContext.Provider value={() => setOpen(true)}>
        {typeof component.trigger === "string" && <Node id={component.trigger} scope={scope} ancestors={ancestors} />}
      </ModalTriggerContext.Provider>
      <Modal title={title} open={open} onOpenChange={setOpen}>
        <Modal.Content>
          {typeof component.content === "string" && <Node id={component.content} scope={scope} ancestors={ancestors} />}
        </Modal.Content>
      </Modal>
    </>
  );
}

function DividerNode({ component }: ComponentProps) {
  const { theme } = useSurface();
  const vertical = component.axis === "vertical";
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={vertical ? { width: 1, alignSelf: "stretch", backgroundColor: theme.colors.border } : { height: 1, alignSelf: "stretch", backgroundColor: theme.colors.border }}
    />
  );
}

function isEventAction(action: unknown): boolean {
  return typeof action === "object" && action !== null && "event" in action;
}

function ButtonNode({ component, scope, ancestors }: ComponentProps) {
  const { theme, busy, fireAction } = useSurface();
  const openModal = useContext(ModalTriggerContext);
  const problems = failedChecks(component["@checks"], scope);
  const sendsEvent = !openModal && isEventAction(component.action);
  const waiting = sendsEvent && busy;
  const disabled = waiting || problems.length > 0;
  const variant = String(component.variant ?? "default");
  const fill =
    variant === "primary" ? theme.colors.accent : variant === "borderless" ? "transparent" : theme.colors.surface2;
  const textColor =
    variant === "primary" ? theme.colors.accentForeground : variant === "borderless" ? theme.colors.accent : theme.colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel(component, scope)}
      accessibilityHint={problems[0] ?? (waiting ? "Waiting for the agent to finish" : undefined)}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => (openModal ? openModal() : fireAction(component.action, component.id, scope))}
      style={({ pressed }) => ({
        minHeight: 36,
        paddingVertical: 8,
        paddingHorizontal: 14,
        borderRadius: 8,
        borderWidth: variant === "default" ? 1 : 0,
        borderColor: theme.colors.border,
        backgroundColor: fill,
        opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        alignSelf: "flex-start",
        gap: 6,
      })}
    >
      <TextColorContext.Provider value={textColor}>
        {typeof component.child === "string" && <Node id={component.child} scope={scope} ancestors={ancestors} />}
      </TextColorContext.Provider>
    </Pressable>
  );
}

/** The value of an input: bound to the data model through `@path`, or local when literal. */
function useInputValue(prop: unknown, scope: Scope): [unknown, (value: JsonValue) => void] {
  const { setValue } = useSurface();
  const path = boundPath(prop, scope);
  const [local, setLocal] = useState<unknown>(() => resolve(prop, scope));
  if (path) return [getAt(scope.model, path), (value) => setValue(path, value)];
  return [local, setLocal];
}

function Field({ label, problems, children }: { label?: string; problems: string[]; children: ReactNode }) {
  const { theme } = useSurface();
  return (
    <View style={{ gap: 4 }}>
      {label ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontWeight: "600" }}>{label}</Text> : null}
      {children}
      {problems.map((problem, index) => (
        <Text key={index} accessibilityLiveRegion="polite" style={{ color: theme.colors.statusDanger, fontSize: 12 }}>
          {problem}
        </Text>
      ))}
    </View>
  );
}

function inputStyle(theme: ReturnType<typeof useSurface>["theme"], multiline = false) {
  return {
    color: theme.colors.foreground,
    backgroundColor: theme.colors.surface0,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    minHeight: multiline ? 88 : 38,
    textAlignVertical: multiline ? ("top" as const) : ("center" as const),
  };
}

function toNumberIfComplete(text: string): JsonValue {
  const number = Number(text);
  return text.trim() !== "" && !Number.isNaN(number) && !/[.eE+-]$/.test(text) ? number : text;
}

function TextFieldNode({ component, scope }: ComponentProps) {
  const { theme } = useSurface();
  const [value, setValue] = useInputValue(component.value, scope);
  const [touched, setTouched] = useState(false);
  const variant = String(component.variant ?? "shortText");
  const label = resolveText(component.label, scope);
  const problems = touched ? failedChecks(component["@checks"], scope) : [];
  return (
    <Field label={label} problems={problems}>
      <TextInput
        accessibilityLabel={accessibilityLabel(component, scope) ?? label}
        value={value === undefined || value === null ? "" : String(value)}
        placeholder={resolveText(component.placeholder, scope) || undefined}
        placeholderTextColor={theme.colors.foregroundMuted}
        multiline={variant === "longText"}
        secureTextEntry={variant === "obscured"}
        keyboardType={variant === "number" ? "numeric" : "default"}
        onChangeText={(text) => {
          setTouched(true);
          setValue(variant === "number" ? toNumberIfComplete(text) : text);
        }}
        onBlur={() => setTouched(true)}
        style={inputStyle(theme, variant === "longText")}
      />
    </Field>
  );
}

function Box({ checked, round }: { checked: boolean; round?: boolean }) {
  const { theme } = useSurface();
  return (
    <View
      style={{
        width: 18,
        height: 18,
        borderRadius: round ? 9 : 4,
        borderWidth: 1.5,
        borderColor: checked ? theme.colors.accent : theme.colors.foregroundMuted,
        backgroundColor: checked ? theme.colors.accent : "transparent",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {checked ? <Text style={{ color: theme.colors.accentForeground, fontSize: 12, lineHeight: 14, fontWeight: "700" }}>✓</Text> : null}
    </View>
  );
}

function CheckBoxNode({ component, scope }: ComponentProps) {
  const { theme } = useSurface();
  const [value, setValue] = useInputValue(component.value, scope);
  const checked = value === true;
  const label = resolveText(component.label, scope);
  return (
    <Field problems={failedChecks(component["@checks"], scope).slice(0, checked ? 0 : 1)}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel={accessibilityLabel(component, scope) ?? label}
        onPress={() => setValue(!checked)}
        style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 }}
      >
        <Box checked={checked} />
        <Text style={{ color: theme.colors.foreground, fontSize: 14, flexShrink: 1 }}>{label}</Text>
      </Pressable>
    </Field>
  );
}

function ChoicePickerNode({ component, scope }: ComponentProps) {
  const { theme } = useSurface();
  const [value, setValue] = useInputValue(component.value, scope);
  const [filter, setFilter] = useState("");
  const selected = Array.isArray(value) ? value.map(String) : typeof value === "string" ? [value] : [];
  const single = component.variant !== "multipleSelection";
  const chips = component.displayStyle === "chips";
  const label = resolveText(component.label, scope);
  const options = (Array.isArray(component.options) ? component.options : [])
    .map((option) => ({
      label: resolveText((option as { label?: unknown }).label, scope),
      value: String((option as { value?: unknown }).value ?? ""),
    }))
    .filter((option) => option.label.toLowerCase().includes(filter.trim().toLowerCase()));
  const toggle = (optionValue: string) => {
    if (single) return setValue([optionValue]);
    setValue(selected.includes(optionValue) ? selected.filter((item) => item !== optionValue) : [...selected, optionValue]);
  };
  return (
    <Field label={label} problems={[]}>
      {component.filterable === true ? (
        <TextInput
          accessibilityLabel={`Filter ${label || "options"}`}
          value={filter}
          onChangeText={setFilter}
          placeholder="Filter"
          placeholderTextColor={theme.colors.foregroundMuted}
          style={inputStyle(theme)}
        />
      ) : null}
      <View accessibilityRole={single ? "radiogroup" : undefined} style={chips ? { flexDirection: "row", flexWrap: "wrap", gap: 6 } : { gap: 2 }}>
        {options.map((option) => {
          const on = selected.includes(option.value);
          return (
            <Pressable
              key={option.value}
              accessibilityRole={single ? "radio" : "checkbox"}
              accessibilityState={{ checked: on }}
              accessibilityLabel={option.label}
              onPress={() => toggle(option.value)}
              style={
                chips
                  ? {
                      paddingVertical: 6,
                      paddingHorizontal: 12,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: on ? theme.colors.accent : theme.colors.border,
                      backgroundColor: on ? theme.colors.accent : theme.colors.surface0,
                    }
                  : { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 5 }
              }
            >
              {chips ? null : <Box checked={on} round={single} />}
              <Text style={{ color: chips && on ? theme.colors.accentForeground : theme.colors.foreground, fontSize: 14 }}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </Field>
  );
}

function SliderNode({ component, scope }: ComponentProps) {
  const { theme } = useSurface();
  const [value, setValue] = useInputValue(component.value, scope);
  const min = typeof component.min === "number" ? component.min : 0;
  const max = typeof component.max === "number" ? component.max : 100;
  const steps = typeof component.steps === "number" && component.steps >= 1 ? component.steps : undefined;
  const step = steps ? (max - min) / steps : max - min > 20 ? Math.round((max - min) / 20) : 1;
  const current = typeof value === "number" ? value : Number(value ?? min) || min;
  const clamp = (number: number) => Math.min(max, Math.max(min, Math.round(number * 1000) / 1000));
  const ratio = max > min ? (current - min) / (max - min) : 0;
  const label = resolveText(component.label, scope);
  const stepButton = (delta: number, glyph: string, name: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name} ${label}`.trim()}
      onPress={() => setValue(clamp(current + delta))}
      style={{ width: 32, height: 32, borderRadius: 8, borderWidth: 1, borderColor: theme.colors.border, alignItems: "center", justifyContent: "center" }}
    >
      <Text style={{ color: theme.colors.foreground, fontSize: 16 }}>{glyph}</Text>
    </Pressable>
  );
  return (
    <Field label={label ? `${label}: ${current}` : String(current)} problems={[]}>
      <View
        accessibilityRole="adjustable"
        accessibilityValue={{ min, max, now: current }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(event) => setValue(clamp(current + (event.nativeEvent.actionName === "increment" ? step : -step)))}
        style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
      >
        {stepButton(-step, "−", "Decrease")}
        <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: theme.colors.surface2, overflow: "hidden" }}>
          <View style={{ width: `${Math.round(ratio * 100)}%`, height: 6, backgroundColor: theme.colors.accent }} />
        </View>
        {stepButton(step, "+", "Increase")}
      </View>
    </Field>
  );
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}(:\d{2})?$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?/;

function DateTimeNode({ component, scope }: ComponentProps) {
  const { theme } = useSurface();
  const [value, setValue] = useInputValue(component.value, scope);
  const [touched, setTouched] = useState(false);
  let date = component.enableDate === true;
  let time = component.enableTime === true;
  if (!date && !time) date = time = true;
  const [pattern, placeholder] = date && time ? [DATE_TIME, "YYYY-MM-DDTHH:MM"] : date ? [DATE, "YYYY-MM-DD"] : [TIME, "HH:MM"];
  const text = value === undefined || value === null ? "" : String(value);
  const problems = touched && text !== "" && !pattern.test(text) ? [`Use the format ${placeholder}.`] : [];
  const label = resolveText(component.label, scope);
  return (
    <Field label={label} problems={[...problems, ...(touched ? failedChecks(component["@checks"], scope) : [])]}>
      <TextInput
        accessibilityLabel={accessibilityLabel(component, scope) ?? label}
        value={text}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.foregroundMuted}
        autoCapitalize="characters"
        onChangeText={(next) => {
          setTouched(true);
          setValue(next);
        }}
        style={inputStyle(theme)}
      />
    </Field>
  );
}

function Unsupported({ component }: ComponentProps) {
  const { theme } = useSurface();
  return (
    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>[unsupported component {component.component}]</Text>
  );
}

const RENDERERS: Record<string, (props: ComponentProps) => ReactNode> = {
  Text: TextNode,
  Image: ImageNode,
  Icon: IconNode,
  Video: MediaLink,
  AudioPlayer: MediaLink,
  Row: (props) => <Stack {...props} direction="row" />,
  Column: (props) => <Stack {...props} direction="column" />,
  List: ListNode,
  Card: CardNode,
  Tabs: TabsNode,
  Modal: ModalNode,
  Divider: DividerNode,
  Button: ButtonNode,
  TextField: TextFieldNode,
  CheckBox: CheckBoxNode,
  ChoicePicker: ChoicePickerNode,
  Slider: SliderNode,
  DateTimeInput: DateTimeNode,
};
