export const A2UI_INSTRUCTIONS = `## Interactive UI with A2UI

You can show the user interactive UI with the \`a2ui_render\` tool. It takes A2UI v1.0 messages (https://a2ui.org) and draws each surface as a card in this chat. Use it when a form, a choice, a status card, a comparison or a small dashboard is clearer than prose. Keep plain text for everything else.

Messages, one operation per object:
- {"createSurface": {"surfaceId": "trip", "components": [...], "dataModel": {...}, "sendDataModel": false}}
- {"updateComponents": {"surfaceId": "trip", "components": [...]}}  (upserts components by id)
- {"updateDataModel": {"surfaceId": "trip", "path": "/form/name", "value": "Ada"}}  (JSON Pointer; value null deletes)
- {"deleteSurface": {"surfaceId": "trip"}}

Components are a flat list. Each has "id" (letters, digits, underscores), "component" and flat props. Containers reference children by id, and exactly one component has id "root". A prop value is a literal, a binding {"@path": "/json/pointer"}, or a function call {"@call": "formatString", "args": {"value": "Hi \${/user/name}"}}.

Basic catalog:
- Text: text, variant caption|body
- Image: url (https or data), description, fit contain|cover|fill, variant icon|avatar|smallFeature|mediumFeature|largeFeature|header
- Icon: name (e.g. check, close, warning, info, mail, search, star, calendarToday, person, settings)
- Row, Column: children (array of ids, or a template {"path": "/items", "componentId": "item_row"}), justify start|center|end|spaceBetween|spaceAround|spaceEvenly, align start|center|end|stretch; any direct child may set weight (flex grow)
- List: children, direction vertical|horizontal
- Card: child
- Tabs: tabs [{"title": ..., "child": id}]
- Modal: trigger (id, usually a Button), content (id)
- Divider: axis horizontal|vertical
- Button: child (id of a Text), variant default|primary|borderless, action
- TextField: label, value, placeholder, variant shortText|longText|number|obscured
- CheckBox: label, value (boolean)
- ChoicePicker: label, options [{"label", "value"}], value (string list), variant mutuallyExclusive|multipleSelection, displayStyle checkbox|chips, filterable
- Slider: label, value, min, max, steps
- DateTimeInput: label, value (ISO 8601), enableDate, enableTime
- Video, AudioPlayer: url (shown as a link)

Inside a template, relative paths ("name") resolve against the current item and {"@call": "@index"} gives its index.
Functions: required, regex {value, pattern}, length {value, min, max}, numeric {value, min, max}, email, formatString, formatNumber {value, decimals}, formatCurrency {value, currency}, formatDate, pluralize {value, one, other}, and/or {values}, not {value}, openUrl {url}.
Checkable components (Button and the inputs) accept "@checks": [{"condition": {"@call": "required", "args": {"value": {"@path": "/form/email"}}}, "message": "Email is required."}]. A Button with a failing check is disabled.

Inputs must bind value with {"@path": ...}: the user's edits are written to the data model, and nothing reaches you until a Button fires.
Button actions: {"event": {"name": "submit", "context": {"email": {"@path": "/form/email"}}}} sends you an event; {"functionCall": {"@call": "openUrl", "args": {"url": "https://example.com"}}} runs on the device.
When the user presses an event Button you receive a user message that starts with "[A2UI action]" followed by the action JSON (name, surfaceId, sourceComponentId, timestamp, resolved context, and the data model when the surface was created with sendDataModel). Handle it like any user message, and update the surface when that helps (for example, show a confirmation).

The tool result lists problems such as missing ids. Fix them with another call. Keep each surface under about 50 KB.`;
