// One fader against a real hub: a person moves the sends into their own bus and nobody else's. This needs
// the platform, so it is run with it (see CONTRIBUTING.md).

import {
  assert,
  assertEquals,
  claimedHub,
  ofType,
  Phone,
  SIM_CONSOLE,
  until,
} from "../../.platform/testkit/mod.ts";

const FADER = import.meta.dirname!;
const mine = "console/input/1/bus/3/level", theirs = "console/input/1/bus/4/level";

Deno.test("each person is held to their own bus, by what their role allows and by nothing the page sends", async () => {
  const hub = await claimedHub([{ dir: SIM_CONSOLE, mode: "act" }, { dir: FADER }]);
  try {
    assertEquals(hub.approvals.of("one-fader"), ["sim-console"]);
    // The role the screen suggests is one its abilities can make.
    const suggested = hub.screens.get("one-fader")!.manifest.roles![0];
    const musician = hub.role(suggested.name, { "one-fader": suggested.abilities }, "one-fader");
    const listener = hub.role("Listener", { "one-fader": ["watch"] });

    const sam = await Phone.connect(
      hub,
      await hub.member("Sam", { roles: [musician], slots: { ears: 3 } }),
      "one-fader",
    );
    const kim = await Phone.connect(
      hub,
      await hub.member("Kim", { roles: [listener], slots: { ears: 3 } }),
      "one-fader",
    );
    sam.watch({ "sim-console": ["**"] });
    kim.watch({ "sim-console": ["**"] });
    await until("each is told their own bus", () => mine in sam.state && mine in kim.state);
    // Told of the sends into their own bus and the names of the inputs. Not of anyone else's mix.
    assert(!(theirs in sam.state), "a person was told of someone else's mix");
    assert("console/input/1/name" in sam.state);

    assertEquals((await sam.set(mine, -8)).ok, true);
    await until("the one who only watches sees it move", () => kim.state[mine] === -8);
    // Someone else's bus, a fader of the board, and a change from someone who may only watch.
    for (
      const [phone, key] of [[sam, theirs], [sam, "console/input/1/fader"], [kim, mine]] as [Phone, string][]
    ) {
      const no = await phone.set(key, -20);
      assertEquals([no.ok, no.error.code], [false, "not_allowed"], key);
    }
    assertEquals(ofType(hub, "skillfully.command.rejected").length, 3);

    // The last few entries about it are for whoever may see them.
    const seen = await sam.log(20);
    assert(
      seen.entries.some((e: { subject?: string }) => String(e.subject).includes("bus/3/level")),
      JSON.stringify(seen).slice(0, 300),
    );
    // Someone who may not see the log is told nothing of it: the hub does not answer at all.
    const unseen = await Promise.race([kim.log(20), new Promise((r) => setTimeout(() => r(null), 400))]);
    assertEquals(unseen, null);

    // With no bus of their own, a person has nothing to move.
    const lee = await Phone.connect(hub, await hub.member("Lee", { roles: [musician] }), "one-fader");
    lee.watch({ "sim-console": ["**"] });
    assertEquals((await lee.set(mine, -8)).ok, false);
    for (const p of [sam, kim, lee]) await p.close();
  } finally {
    await hub.stop();
  }
});
