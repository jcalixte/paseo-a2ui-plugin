Lets your agents show interactive UI in the chat using [A2UI](https://a2ui.org), an open protocol for agent-generated interfaces. Instead of answering with a wall of text, an agent can draw a form, a set of choices, a status card or a small dashboard, and you answer by tapping and typing.

## How it works

Every interactive agent session gets an `a2ui_render` tool and short instructions describing A2UI v1.0 and its basic component catalog. The agent sends A2UI messages to the tool, and the plugin draws each surface as a card in the agent's timeline. When a turn ends, its cards move below the agent's final message so they stay visible outside the turn details. A surface has one live card, at the end of the turn that last changed it, and earlier spots show a short note pointing down.

Inputs write to the surface's data model on your device. When you press a button that carries an event, the plugin sends the agent a message starting with `[A2UI action]` with the action name and its resolved values, and the agent continues from there. Buttons that open links run on your device and only accept http and https URLs.

## Components

The full basic catalog renders with Paseo's own controls and theme colors on desktop, web and mobile: Text, Image, Icon, Row, Column, List, Card, Tabs, Modal, Divider, Button, TextField, CheckBox, ChoicePicker, Slider and DateTimeInput. Data binding, list templates, validation checks and the catalog's formatting functions are supported.

## Limits

- Slider is drawn as a stepper with a progress bar, and DateTimeInput as a text field that checks the ISO 8601 format.
- Video and AudioPlayer show a link instead of a player.
- Only the basic catalog is supported. Custom catalogs and renderer functions are not.
- Surfaces live in the daemon's memory. They disappear after a daemon restart, and a surface is limited to about 60 KB.
- Edits you make in a card stay on that device until you press a button that sends them.
