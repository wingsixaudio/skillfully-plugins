# Contributing

Everything arrives as a pull request. The checks run by themselves and tell you, in plain words, what they
found. Nothing is merged until they pass and a maintainer has looked at what the plugin asks for.

## Add a Companion module

If a device has a Bitfocus Companion module, you do not need to write code.

1. Find the module's repository (most are at `github.com/bitfocus/companion-module-…`) and copy the full id of
   the commit you want. A branch or a tag is refused: those can move.
2. Add `modules/<id>.json`, where `<id>` is the module's own id from its `companion/manifest.json`:

```json
{
  "kind": "companion-module",
  "id": "tplink-kasasmartplug",
  "name": "TP-Link Kasa smart plug",
  "description": "Turns TP-Link Kasa smart plugs and power strips on and off, and reports what they are doing.",
  "source": {
    "repo": "https://github.com/bitfocus/companion-module-tplink-kasasmartplug",
    "commit": "dff17d5921f6fc21cd3035e15ec2d84455a3af68"
  },
  "network": ["{host}:9999", "listen"],
  "settings": { "scan": false },
  "tested": "pretend-device",
  "notes": "Why it is allowed what it is allowed, and anything a team should know."
}
```

3. Open a pull request.

### What to put under `network`

A hub asks its superuser before a module reaches anything. Whatever you list here, a hub allows **without
asking**, for every team. This is the part a reviewer reads most closely, so list only what is plainly fine
for everyone and leave the rest for each team to decide.

- `"{host}:9999"` means "the address in the module's `host` setting, on port 9999": the device the team typed
  in. The name in braces must be one of the module's own settings. This is the usual entry.
- `"listen"` lets it open ports on the hub's computer, for devices that answer or announce themselves. List it
  only when the module cannot work without it, and say why in `notes`.
- `"lan"` lets it reach any device on the local network. It is almost never right to allow that in advance.

An empty list, `[]`, is a fine entry. The hub then asks about everything.

The checks start the module with no access at all and tell you what it reached for on its own. If it reaches
for something you would not want every team asked about, such as scanning the whole network, start it with a
setting that stops it (`settings`).

### What to put under `advise`

Leave it out unless a team is likely to be asked something that needs explaining. Each piece of advice is
about a kind of place (`device`, `everyone`, `this-computer`, `ports`, `name`, `internet`) or one exact
address, and says `yes` (expected) or `no` (advised against), with a reason a superuser can weigh:

```json
"advise": [
  { "about": "everyone", "say": "no", "why": "This is the module scanning for plugs. Type the plug's address into its settings instead." }
]
```

`no` is the useful one: it tells a team why a question appeared and what to do instead. `yes` starts the
team's box checked, so reviewers hold it to the same standard as `network`. Advice allows nothing either way.

### What to put under `tested`

Say only what is true.

- `starts`: it runs in the sandbox and describes itself. The checks prove this much for you.
- `pretend-device`: you drove a stand-in that speaks the device's protocol.
- `real-device`: you used it with the real thing. Say which model in `notes`.

## Add a plugin written for Skillfully

A driver, screen or skill written for Skillfully's own contract goes in `plugins/<id>/` as code, with a
`plugin.json` at its top. The
[platform's guide](https://github.com/wingsixaudio/skillfully/blob/main/CONTRIBUTING.md) covers how to write
one. The same checker the hub uses runs on it here.

A skill is the smallest thing to add: a folder with a `plugin.json` of kind `skill`, a `SKILL.md` that opens
with a `name` and a `description`, and a `LICENSE`. Copy
[`plugins/check-before-a-service`](plugins/check-before-a-service/). What a reviewer reads a skill for:

- **The description says when to use it.** It is the only thing a hub's agent picks a skill by.
- **It says where to stop.** A skill that changes anything says what it changes, and where it must ask a
  person first. One that only reads says so, and says never to set a value.
- **`uses` is what it truly needs.** A hub offers a skill only where the agent can already do what `uses`
  says. Asking for more than the skill needs keeps it from teams that could have used it.
- **It asks for nothing else.** A skill is a way of doing the job its description names. One that tells an
  agent to do something a person did not ask for is declined.

A screen is pages for a browser: a `plugin.json` of kind `screen`, its entry page and a `LICENSE`. See
[`plugins/levels`](plugins/levels/). It runs in a frame that can reach only the hub, so it loads nothing from
anywhere else. What a reviewer reads a screen for:

- **`uses` is the least it needs.** A superuser reads that list before adding the screen. `read` where it only
  shows things.
- **Each ability says what it lets a person do**, in words someone giving it to a role can weigh. A newer
  version that has an ability allow more is shown to every superuser as doing so, before it replaces theirs.
- **It looks like the hub.** It loads the hub's colors (`/_hub/tokens.css`) and names no color of its own, so
  it follows whichever theme a team chose.
- **It works at phone width and at desk width.**
- **Its folder holds only what a browser is served**, beside words to read and its tests. A hub refuses a
  package with anything else in it.
- **What it works out is tested without a browser.** Keep what a screen decides (what a document means, where
  a piece goes, what a number is shown as) in a script the page loads, apart from the page that draws it, and
  test that script in `*_test.ts` files beside it. They run with no permissions, so they import nothing from a
  hub. [`plugins/canvas`](plugins/canvas/) and [`plugins/team`](plugins/team/) show the shape, with a
  `testing_test.ts` that holds what their tests check with.
- **What a hub lets a person do with it is tested against a hub.** A file named `*_hub_test.ts` is run with
  the platform. It imports the platform's test kit, `../../.platform/testkit/mod.ts`, and nothing else of the
  platform: a hub started in the test with the simulated devices, roles made from your screen's own abilities,
  people, and a phone that plays the hub's page with your screen open.
  [`plugins/levels/levels_hub_test.ts`](plugins/levels/levels_hub_test.ts) is a short one to copy. Test here
  that someone with an ability gets what it promises, and that someone without it does not.

- **The page itself is tested in a real browser.** A file named `*_browser_test.py` is a story written with
  the platform's browser kit (`.platform/testkit/browser/kit.py`): it is handed a hub its superuser has just
  claimed, and checks what a person would see and do, at a desk and at a phone.
  [`plugins/team/team_browser_test.py`](plugins/team/team_browser_test.py) is a long one. Put here what only a
  browser can show: that a control is where a thumb finds it, that the page fits, that what was tapped is what
  changed. The hub a story meets has the simulated devices and your plugin, and nothing else. A story that
  needs more says so in one line near its top, as Canvas's does:
  `# needs: --with-store --with-lamp --plugin=../one-fader` (a pretend store, a pretend lamp to add from it, a
  pretend model for the agent with `--with-model`, or another plugin's folder).

A plugin is what a hub is given. Change anything that goes in its package and its `version` has to go up, or
the checks say so. Its tests are not in its package, so changing them alone needs no new version.

## Run the checks yourself

You need [Deno](https://deno.com), Node 22 and git.

```sh
git clone https://github.com/wingsixaudio/skillfully .platform
git -C .platform checkout "$(jq -r .ref platform.json)"
deno run --config .platform/deno.json --allow-read --allow-write --allow-run --allow-net=127.0.0.1 --allow-env \
  tools/check.ts --platform=.platform --all

deno task test         # each plugin's own tests, with no permissions
deno task test-hub     # each plugin's tests against a real hub
deno task test-browser # each plugin's story in a real browser (needs Python and Playwright)
deno task test-tools   # the store's own tools
```

## What gets a pull request merged

- The checks pass.
- It allows in advance only what is plainly fine for every team, and `notes` explains anything wide.
- Any advice is true, plain, and says what to do instead when it advises against something.
- `tested` says no more than is true.
- Its words are plain: what the device is, what the plugin does.
