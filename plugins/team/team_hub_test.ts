// Team against a real hub: who may read what it keeps, who may save it, and who may put a profile on the
// board. This needs the platform, so it is run with it (see CONTRIBUTING.md). What Team works out from a
// profile is in team_test.ts, with no hub.

import schema from "./team.schema.json" with { type: "json" };
import {
  ajv,
  assert,
  assertEquals,
  claimedHub,
  ofType,
  Phone,
  SIM_CONSOLE,
  SIM_PLAN,
  until,
} from "../../.platform/testkit/mod.ts";

const TEAM = import.meta.dirname!;
const valid = ajv.compile(schema);
const FADER = "console/input/1/fader";
const team = { kind: "team", parts: [{ id: "part_vox", name: "Vocals" }], people: [], queue: [] };

Deno.test("the team is read by those who may see it, saved by those who may keep it, and only a profile's keeper of the board changes the board", async () => {
  const hub = await claimedHub([{ dir: SIM_CONSOLE, mode: "act" }, { dir: SIM_PLAN }, { dir: TEAM }]);
  try {
    assertEquals(hub.approvals.of("team").sort(), ["sim-console", "sim-plan"]);
    assert(valid(team), JSON.stringify(valid.errors));
    // The role Team suggests is one its abilities can make.
    const suggested = hub.screens.get("team")!.manifest.roles![0];
    const lead = hub.role(suggested.name, { team: suggested.abilities });
    const viewer = hub.role("Viewer", { team: ["see"] });
    const keeper = hub.role("Keeper", { team: ["see", "keep"] });

    const sees = await Phone.connect(hub, await hub.member("Sam", { roles: [viewer] }), "team");
    const keeps = await Phone.connect(hub, await hub.member("Kim", { roles: [keeper] }), "team");
    const leads = await Phone.connect(hub, await hub.member("Lee", { roles: [lead] }), "team");
    await until("each is told the board", () => [sees, keeps, leads].every((p) => FADER in p.state));

    // Saving is not for someone who may only see.
    const no = await sees.putDoc("team", team);
    assertEquals(no.ok, false);
    assertEquals(ofType(hub, "skillfully.document.refused").map((e) => e.subject), ["team:team"]);
    const yes = await keeps.putDoc("team", team);
    assertEquals(yes.ok, true, JSON.stringify(yes));
    // Everyone who may see it reads what was saved.
    const read = await sees.docs();
    assertEquals(read.docs.find((d: { id: string }) => d.id === "team")?.doc, team);
    assertEquals(ofType(hub, "skillfully.document.saved").map((e) => e.subject), ["team:team"]);

    // The board: read by all three, changed only by whoever may put profiles on it.
    for (const phone of [sees, keeps]) {
      const refused = await phone.set(FADER, -6);
      assertEquals([refused.ok, refused.error.code], [false, "not_allowed"]);
    }
    const many = await leads.setMany({ [FADER]: -6, "console/input/2/fader": -9 });
    assertEquals(many.ok, true, JSON.stringify(many));
    await until("the others see what was put on the board", () => sees.state[FADER] === -6);

    // Who the plan has on is for whoever was given that, and for nobody else.
    const planned = (p: Phone) => Object.keys(p.values["sim-plan"] ?? {}).length;
    assert(planned(leads) > 0, "the lead is told nothing of the plan");
    assertEquals([planned(sees), planned(keeps)], [0, 0]);
    for (const p of [sees, keeps, leads]) await p.close();
  } finally {
    await hub.stop();
  }
});
