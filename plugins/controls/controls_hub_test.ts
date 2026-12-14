// Controls against a real hub: every value of the devices it was given, to whoever may see them, and a
// change only from whoever may make one. This needs the platform, so it is run with it (see CONTRIBUTING.md).

import {
  assert,
  assertEquals,
  claimedHub,
  Phone,
  SIM_CONSOLE,
  SIM_PLAN,
  SIM_SWITCH,
  until,
} from "../../.platform/testkit/mod.ts";

const CONTROLS = import.meta.dirname!;
const FADER = "console/input/1/fader", OUTLET = "switch/outlet/1/on";

Deno.test("it shows any device it was given, and only someone who may operate changes one", async () => {
  const hub = await claimedHub([
    { dir: SIM_CONSOLE, mode: "act" },
    { dir: SIM_SWITCH, mode: "act" },
    { dir: SIM_PLAN },
    { dir: CONTROLS },
  ]);
  try {
    // It asks for any kind of device, so it is offered every one here.
    assertEquals(hub.approvals.of("controls").sort(), ["sim-console", "sim-plan", "sim-switch"]);
    const watcher = hub.role("Watcher", { controls: ["watch"] });
    const tech = hub.role("Technician", { controls: ["watch", "operate"] });
    const looks = await Phone.connect(hub, await hub.member("Sam", { roles: [watcher] }), "controls");
    const works = await Phone.connect(hub, await hub.member("Kim", { roles: [tech] }), "controls");
    await until(
      "both are told every device",
      () =>
        [looks, works].every((p) =>
          FADER in (p.values["sim-console"] ?? {}) && OUTLET in (p.values["sim-switch"] ?? {})
        ),
    );
    // What each kind of device is comes with it, which is all the page draws from.
    const kinds = Object.keys(looks.hello.capabilities ?? {});
    assert(kinds.includes("console") && kinds.includes("switch") && kinds.includes("plan"), kinds.join(" "));
    assertEquals(looks.hello.plugins.map((p: { id: string }) => p.id).sort(), [
      "sim-console",
      "sim-plan",
      "sim-switch",
    ]);

    const no = await looks.set(FADER, -12);
    assertEquals([no.ok, no.error.code], [false, "not_allowed"]);
    assertEquals((await works.set(FADER, -12)).ok, true);
    const on = !works.values["sim-switch"][OUTLET];
    assertEquals((await works.set(OUTLET, on, "sim-switch")).ok, true);
    await until(
      "the one who only watches sees both move",
      () => looks.values["sim-console"][FADER] === -12 && looks.values["sim-switch"][OUTLET] === on,
    );
    // A plan only reads. Nobody changes it from here, whatever their role.
    const plan = await works.set("plan/next/title", "Changed", "sim-plan");
    assertEquals(plan.ok, false);

    // A device the screen is no longer given is gone from it, for everyone.
    hub.approvals.set(hub.owner.id, "controls", ["sim-console"]);
    const after = await Phone.connect(hub, await hub.member("Lee", { roles: [tech] }), "controls");
    await until("it is told the board", () => FADER in (after.values["sim-console"] ?? {}));
    assertEquals(after.hello.plugins.map((p: { id: string }) => p.id), ["sim-console"]);
    assertEquals((await after.set(OUTLET, true, "sim-switch")).ok, false);
    for (const p of [looks, works, after]) await p.close();
  } finally {
    await hub.stop();
  }
});
