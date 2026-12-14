// Ask against a real hub, with a pretend model in place of a real one: who may talk to the agent, who may
// have it do things, and that it never does for a person more than that person may do themselves. This needs
// the platform, so it is run with it (see CONTRIBUTING.md).

import {
  assert,
  assertEquals,
  board,
  claimedHub,
  Phone,
  pretendModel,
  results,
  says,
  type Sent,
  SIM_CONSOLE,
  until,
  uses,
} from "../../.platform/testkit/mod.ts";

const ASK = import.meta.dirname!;
// The person's own reach is what they may do on their other screens. These two are the ones beside this one.
const FADER = `${ASK}/../one-fader`, CONTROLS = `${ASK}/../controls`;
const MINE = "console/input/1/bus/1/level", THEIRS = "console/input/1/bus/2/level";
const set = (value: string, to: number) => uses("set_value", { device: "sim-console", value, to });
const tools = (sent: Sent) => (sent.body.tools as { name: string }[]).map((t) => t.name);

/** A hub with an agent that may operate the whole board, and the model answering as the test says. */
async function asking(reply: (sent: Sent, nth: number) => unknown[]) {
  const model = pretendModel(reply);
  const hub = await claimedHub(
    [{ dir: SIM_CONSOLE, mode: "act" }, { dir: FADER }, { dir: CONTROLS }, { dir: ASK }],
    { engine: { againMs: 10 } },
  );
  hub.agentWith(model, { roles: [hub.role("Operator", { controls: ["watch", "operate"] })] });
  const musician = hub.role("Musician", { "one-fader": ["watch", "adjust"] });
  const asks = hub.role("Asks", { ask: ["ask"] });
  const acts = hub.role("Asks and acts", { ask: ["ask", "act"] });
  return {
    hub,
    model,
    /** A musician whose ears are bus 1, who may ask, and may have the agent do things unless told not. */
    person: (name: string, may = true) =>
      hub.member(name, { roles: [musician, may ? acts : asks], slots: { ears: 1 } }),
    async done() {
      await hub.stop();
      await model.stop();
    },
  };
}

Deno.test("someone who may ask is answered in words, and only someone who may act is offered a change", async () => {
  const t = await asking(() => [says("Input 1 is at unity.")]);
  try {
    const asker = await Phone.connect(t.hub, await t.person("Sam", false), "ask");
    asker.ask("Where is input 1?");
    await until("Sam is answered", () => asker.ended.length === 1);
    assertEquals(asker.said, "Input 1 is at unity.");
    const actor = await Phone.connect(t.hub, await t.person("Kim"), "ask");
    actor.ask("Where is input 1?");
    await until("Kim is answered", () => actor.ended.length === 1);
    // The model is offered a way to change things only for someone who may have it do things.
    assert(!tools(t.model.sent[0]).includes("set_value"), tools(t.model.sent[0]).join(" "));
    assert(tools(t.model.sent[1]).includes("set_value"), tools(t.model.sent[1]).join(" "));
    // What the person said went to the model. Nothing that signs anyone in did.
    assert(t.model.sent[0].text.includes("Where is input 1?"));

    // Someone with nothing on Ask cannot open it to talk at all.
    const nobody = await t.hub.member("Lee");
    const refused = await Phone.connect(t.hub, nobody, "ask").then(
      async (p) => {
        p.ask("Hello?");
        await new Promise((r) => setTimeout(r, 300));
        const heard = p.heard.length;
        await p.close();
        return heard;
      },
      () => 0,
    );
    assertEquals(refused, 0);
    assertEquals(t.model.sent.length, 2, "the model was asked on behalf of someone who may not ask");
    await asker.close();
    await actor.close();
  } finally {
    await t.done();
  }
});

Deno.test("a change is made only after the person's yes, and a no changes nothing", async () => {
  const t = await asking((sent, nth) =>
    nth === 1 || nth === 3 ? [says("I will ask."), set(MINE, nth === 1 ? -12 : -20)] : [
      says(`It came back: ${results(sent)[0].content}`),
    ]
  );
  try {
    const phone = await Phone.connect(t.hub, await t.person("Kim"), "ask");
    const held = () => board(t.hub).state.get(MINE);
    const before = held();
    phone.ask("Bring input 1 up to -12 in my ears.");
    await until("it stops to ask", () => phone.ended.length === 1);
    assertEquals(phone.asked.length, 1);
    assertEquals(held(), before, "it was changed before the yes");
    phone.answer(true);
    await until("it is done", () => phone.ended.length === 2);
    assertEquals(held(), -12);

    phone.ask("Now take it down to -20.");
    await until("it stops to ask again", () => phone.ended.length === 3);
    phone.answer(false);
    await until("it hears the no", () => phone.ended.length === 4);
    assertEquals(held(), -12, "a no still changed it");
    await phone.close();
  } finally {
    await t.done();
  }
});

Deno.test("the agent does for a person only what that person may do on their other screens", async () => {
  // The agent may operate the whole board. Kim may move the sends into her own bus and nothing else.
  const t = await asking((sent, nth) =>
    nth === 1 ? [set(THEIRS, -12)] : [says(`It came back: ${results(sent)[0].content}`)]
  );
  try {
    const phone = await Phone.connect(t.hub, await t.person("Kim"), "ask");
    const before = board(t.hub).state.get(THEIRS);
    phone.ask("Turn input 1 up in the drummer's ears.");
    await until("it ends", () => phone.ended.length === 1);
    // Nothing was put to her to say yes to: it was never hers to change.
    assertEquals(phone.asked, []);
    assertEquals(board(t.hub).state.get(THEIRS), before);
    const told = results(t.model.sent[1])[0];
    assertEquals(told.is_error, true, JSON.stringify(told).slice(0, 300));
    await phone.close();
  } finally {
    await t.done();
  }
});
