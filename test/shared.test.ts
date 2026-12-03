import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveAction } from "../client/action";
import { failedChecks, getAt, resolve, rootScope, setAt } from "../shared/binding";
import { a2uiMessage, type A2uiMessage } from "../shared/protocol";
import { applyMessage, validateSurface, type Surfaces } from "../shared/surface";

function run(messages: unknown[], start: Surfaces = {}) {
  let surfaces = start;
  const problems: string[] = [];
  for (const raw of messages) {
    const result = applyMessage(surfaces, a2uiMessage.parse(raw) as A2uiMessage);
    surfaces = result.surfaces;
    problems.push(...result.problems);
  }
  return { surfaces, problems };
}

const form = [
  {
    version: "1.0",
    createSurface: {
      surfaceId: "signup",
      dataModel: { form: { email: "" } },
      components: [
        { id: "root", component: "Column", children: ["email", "submit"] },
        { id: "email", component: "TextField", label: "Email", value: { "@path": "/form/email" } },
        { id: "submit_label", component: "Text", text: "Sign up" },
        {
          id: "submit",
          component: "Button",
          child: "submit_label",
          variant: "primary",
          action: { event: { name: "signup", context: { email: { "@path": "/form/email" } } } },
        },
      ],
    },
  },
];

test("createSurface stores components and data", () => {
  const { surfaces, problems } = run(form);
  assert.deepEqual(problems, []);
  assert.equal(surfaces.signup.revision, 1);
  assert.equal(surfaces.signup.components.email.component, "TextField");
  assert.deepEqual(validateSurface(surfaces.signup), []);
});

test("updates upsert components, set and delete data, and bump the revision", () => {
  const { surfaces } = run([
    ...form,
    { updateComponents: { surfaceId: "signup", components: [{ id: "submit_label", component: "Text", text: "Join" }] } },
    { updateDataModel: { surfaceId: "signup", path: "/form/email", value: "ada@example.com" } },
    { updateDataModel: { surfaceId: "signup", path: "/extra", value: 1 } },
    { updateDataModel: { surfaceId: "signup", path: "/extra", value: null } },
  ]);
  const state = surfaces.signup;
  assert.equal(state.components.submit_label.text, "Join");
  assert.deepEqual(state.dataModel, { form: { email: "ada@example.com" } });
  assert.equal(state.revision, 5);
});

test("messages to an unknown surface are skipped with a problem", () => {
  const { surfaces, problems } = run([{ updateDataModel: { surfaceId: "nope", value: {} } }]);
  assert.deepEqual(surfaces, {});
  assert.match(problems[0], /Unknown surface "nope"/);
});

test("deleteSurface marks the surface deleted and allows re-creation", () => {
  const { surfaces, problems } = run([...form, { deleteSurface: { surfaceId: "signup" } }, ...form]);
  assert.deepEqual(problems, []);
  assert.equal(surfaces.signup.deleted, false);
  assert.equal(surfaces.signup.revision, 3);
});

test("validation reports a missing root, unknown types and dangling references", () => {
  const { surfaces } = run([
    {
      createSurface: {
        surfaceId: "bad",
        components: [
          { id: "main", component: "Column", children: ["ghost"] },
          { id: "chart", component: "PieChart" },
        ],
      },
    },
  ]);
  const problems = validateSurface(surfaces.bad);
  assert.equal(problems.length, 3);
  assert.match(problems.join("\n"), /no component with id "root"/);
  assert.match(problems.join("\n"), /unknown type "PieChart"/);
  assert.match(problems.join("\n"), /missing id "ghost"/);
});

test("the message schema rejects an object without an operation", () => {
  assert.equal(a2uiMessage.safeParse({ version: "1.0" }).success, false);
});

test("JSON Pointer reads and writes, including arrays and escaped keys", () => {
  const model = setAt({ items: [{ name: "a" }] }, "/items/1", { name: "b" });
  assert.equal(getAt(model, "/items/1/name"), "b");
  assert.equal(getAt(setAt({}, "/a~1b", 1), "/a~1b"), 1);
  assert.deepEqual(setAt({ items: [1, 2, 3] }, "/items/1", null), { items: [1, 3] });
});

test("bindings resolve absolute and template-relative paths and functions", () => {
  const model = { user: { name: "Ada" }, items: [{ title: "first" }] };
  assert.equal(resolve({ "@path": "/user/name" }, rootScope(model)), "Ada");
  const itemScope = { model, base: "/items/0", index: 0 };
  assert.equal(resolve({ "@path": "title" }, itemScope), "first");
  assert.equal(resolve({ "@call": "@index" }, itemScope), 0);
  assert.equal(
    resolve({ "@call": "formatString", args: { value: "Hi ${/user/name}" } }, rootScope(model)),
    "Hi Ada",
  );
  assert.deepEqual(resolve({ "@@path": "/x" }, rootScope(model)), { "@path": "/x" });
});

test("checks report failing rules", () => {
  const checks = [
    { condition: { "@call": "required", args: { value: { "@path": "/email" } } }, message: "Email is required." },
    { condition: { "@call": "email", args: { value: { "@path": "/email" } } }, message: "Not an email." },
  ];
  assert.deepEqual(failedChecks(checks, rootScope({ email: "" })), ["Email is required.", "Not an email."]);
  assert.deepEqual(failedChecks(checks, rootScope({ email: "ada@example.com" })), []);
});

test("an event action becomes an [A2UI action] prompt with resolved context", () => {
  const resolved = resolveAction({
    action: { event: { name: "signup", context: { email: { "@path": "/form/email" } } } },
    surfaceId: "signup",
    sourceComponentId: "submit",
    scope: rootScope({ form: { email: "ada@example.com" } }),
    sendDataModel: true,
    dataModel: { form: { email: "ada@example.com" } },
    now: new Date("2026-12-03T10:00:00Z"),
  });
  assert.equal(resolved.kind, "event");
  if (resolved.kind !== "event") return;
  const [headline, json] = resolved.prompt.split("\n");
  assert.equal(headline, "[A2UI action] signup");
  assert.deepEqual(JSON.parse(json), {
    version: "1.0",
    action: {
      name: "signup",
      surfaceId: "signup",
      sourceComponentId: "submit",
      timestamp: "2026-12-03T10:00:00.000Z",
      context: { email: "ada@example.com" },
      metadata: { dataModel: { form: { email: "ada@example.com" } } },
    },
  });
});

test("openUrl runs locally and only for http(s) links", () => {
  const base = { surfaceId: "s", sourceComponentId: "b", scope: rootScope({}), sendDataModel: false, dataModel: {} };
  const open = (url: string) =>
    resolveAction({ ...base, action: { functionCall: { "@call": "openUrl", args: { url } } } });
  assert.deepEqual(open("https://a2ui.org"), { kind: "openUrl", url: "https://a2ui.org" });
  assert.deepEqual(open("javascript:alert(1)"), { kind: "none" });
});
