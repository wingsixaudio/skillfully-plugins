// Levels against a real hub: what it is handed when it asks how loud things were, and that what it makes of
// the answer is what a person would read. This needs the platform, so it is run with it (see
// CONTRIBUTING.md). What Levels works out from an answer is in levels_test.ts, with no hub.

import "./levels.js";
import {
  assert,
  assertEquals,
  board,
  claimedHub,
  Phone,
  SIM_CONSOLE,
  SIM_SWITCH,
  until,
} from "../../.platform/testkit/mod.ts";

// deno-lint-ignore no-explicit-any
const L = (globalThis as any).SkillfullyLevels;
const LEVELS = import.meta.dirname!;
const IN1 = "console/input/1/meter";

Deno.test("someone given Levels is told how loud the board was, and draws it from what a hub sends", async () => {
  const hub = await claimedHub(
    [{ dir: SIM_CONSOLE, mode: "act" }, { dir: SIM_SWITCH, mode: "act" }, { dir: LEVELS }],
    // Summed up every part of a second, where a hub in use takes half a minute.
    { meters: { windowMs: 400 } },
  );
  try {
    // It asks for any device and is given the ones here. It can change none of them.
    assertEquals(hub.approvals.of("levels").sort(), ["sim-console", "sim-switch"]);
    const desk = board(hub), began = Date.now();
    assert((await desk.set("console/input/1/fader", 0, { actor: "p_test", via: "test" })).ok);
    assert((await desk.set("console/input/1/mute", false, { actor: "p_test", via: "test" })).ok);
    await until(
      "the hub has summed up what input 1 played",
      // Long enough that it is counted as playing: a summary is a whole part of a second or it is nothing.
      () =>
        hub.meterHistory.totals(desk.id, began - 1000, Date.now() + 1000).some((r) =>
          r.meter === IN1 && r.playing >= 0.5
        ),
      10000,
    );

    const tech = hub.role("Sound tech", { levels: ["see"] }, "levels");
    const sam = await hub.member("Sam", { roles: [tech] });
    const phone = await Phone.connect(hub, sam, "levels");
    await until("the page is told what is here", () => phone.hello !== null);
    assertEquals(phone.hello.screen, "levels");

    // Of the devices it was given, the ones with meters are the ones it offers. A switch has none.
    const offered = L.withMeters(phone.hello.plugins, phone.hello.capabilities);
    assertEquals(offered.map((p: { id: string }) => p.id), ["sim-console"]);

    const told = await phone.history({ since: began - 1000 });
    assertEquals([told.type, told.plugin, told.more], ["meter-history", "sim-console", false]);
    // What the page makes of it: a row for input 1, under what it is, on that kind of meter's own scale.
    const groups = L.rowsOf(told.totals, phone.hello.capabilities, offered[0], phone.state, "loudest");
    // deno-lint-ignore no-explicit-any
    const rows = groups.flatMap((g: any) => g.rows);
    // deno-lint-ignore no-explicit-any
    const one = rows.find((r: any) => r.meter === IN1);
    assert(one, JSON.stringify(groups).slice(0, 400));
    assert(one.peak <= 0 && one.peak >= -40 && one.playing > 0, JSON.stringify(one));
    assert(/1/.test(one.name), `it is called ${one.name}`);

    // One of them over time, in steps.
    const steps = await phone.history({ since: began - 1000, meter: IN1, every: "30s" });
    assert(steps.points.length >= 1, JSON.stringify(steps));
    assert(L.timeline(steps.points, began - 1000, Date.now(), 30000).length >= 1);

    // It only reads. The hub refuses a change from it, whoever is at it and whatever the page sends.
    const no = await phone.set("console/input/1/fader", -20);
    assertEquals([no.ok, no.error.code], [false, "not_allowed"]);
    const owner = await Phone.connect(hub, hub.owner, "levels");
    assertEquals((await owner.set("console/input/1/fader", -20)).ok, false);

    // Someone with no role on it is told nothing of the past either.
    const kim = await hub.member("Kim");
    const refused = await Phone.connect(hub, kim, "levels").then(
      async (p) => {
        const t = await Promise.race([
          p.history({ since: began - 1000 }),
          new Promise((r) => setTimeout(() => r({ totals: [] }), 500)),
        ]) as { totals: unknown[] };
        await p.close();
        return t.totals;
      },
      () => [],
    );
    assertEquals(refused, []);
    await phone.close();
    await owner.close();
  } finally {
    await hub.stop();
  }
});
