// Looking for a board: the one question that is sent to everyone, and what is made of the answers.
import { EVERYONE_AT, type Found, line, Looking, question } from "./look.ts";
import { assert, assertEquals } from "./testing_test.ts";

/** A board's answer, as the document says the board sends it. */
const answer = (address: string, name: string, model = "ngc-full", firmware = "3.0.5", serial = "S0000001") =>
  new TextEncoder().encode(`WING,${address},${name},${model},${serial},${firmware}`);

Deno.test("the one thing sent to everyone is a question that changes nothing", () => {
  // Five letters, to the board's own port. A board is asked who it is and is told nothing.
  assertEquals(new TextDecoder().decode(question()), "WING?");
  assertEquals(EVERYONE_AT, "255.255.255.255:2222");
});

Deno.test("a board that answers is kept by where its answer came from, once, without its serial number", () => {
  const looking = new Looking();
  // It says it is somewhere else, as a board behind another network would. Where the answer came from is
  // what is kept, since that is where it can be reached.
  assert(looking.hear(answer("192.168.1.62", "Front of house"), "192.168.68.40"));
  assertEquals(looking.list(), [
    { address: "192.168.68.40", name: "Front of house", model: "ngc-full", firmware: "3.0.5" },
  ]);
  assert(!JSON.stringify(looking.list()).includes("S0000001"));
  // The same answer again is nothing new. A different one from the same place replaces it.
  assert(!looking.hear(answer("192.168.1.62", "Front of house"), "192.168.68.40"));
  assert(looking.hear(answer("192.168.1.62", "Front of house", "ngc-full", "3.1"), "192.168.68.40"));
  assertEquals(looking.list().map((f) => f.firmware), ["3.1"]);
  // A second board is listed with it, in the order of their addresses and not of their answering.
  assert(looking.hear(answer("192.168.68.9", "Monitors"), "192.168.68.9"));
  assertEquals(looking.list().map((f) => f.address), ["192.168.68.9", "192.168.68.40"]);
});

Deno.test("what is not a board's answer is not listed", () => {
  const looking = new Looking();
  const bytes = (text: string) => new TextEncoder().encode(text);
  // The question itself, heard back. Another maker's answer. One cut short. Noise, and nothing.
  assert(!looking.hear(question(), "192.168.68.41"));
  assert(!looking.hear(bytes("X32,192.168.68.42,Stage,X32C,S1,4.09"), "192.168.68.42"));
  assert(!looking.hear(bytes("WING,192.168.68.43,Stage"), "192.168.68.43"));
  assert(!looking.hear(bytes("WINGS,192.168.68.43,Stage,ngc-full,S1,3.0.5"), "192.168.68.43"));
  assert(!looking.hear(new Uint8Array([1, 2, 3]), "192.168.68.44"));
  assert(!looking.hear(new Uint8Array(0), "192.168.68.45"));
  assert(!looking.hear(bytes("WING,x,Stage,ngc-full,S1,3.0.5," + "x".repeat(400)), "192.168.68.46"));
  // An answer from somewhere that is not an address on a local network as this driver reaches one.
  assert(!looking.hear(answer("x", "Stage"), "fe80::1"));
  assert(!looking.hear(answer("x", "Stage"), "192.168.68.999"));
  assertEquals(looking.list(), []);
});

Deno.test("what a board says of itself is shown as plain text and no more", () => {
  const looking = new Looking();
  // Anything on the network can answer, with anything. Only what can be printed is kept, and not much.
  const odd = new TextEncoder().encode(
    "WING,x,Stage\u0007\n<b>" + "x".repeat(100) + ",ngc\u0008-full,S1,3.0\u001b[31m",
  );
  assert(looking.hear(odd, "10.0.0.5"));
  const [found] = looking.list();
  assert(found.name.startsWith("Stage<b>xxx") && found.name.length === 40, found.name);
  assertEquals([found.model, found.firmware], ["ngc-full", "3.0[31m"]);
  // However many answer, only a handful are offered.
  for (let i = 1; i <= 30; i++) looking.hear(answer("x", `Board ${i}`), `10.0.1.${i}`);
  assertEquals(looking.list().length, 8);
});

Deno.test("a board is one line for a person choosing between them", () => {
  const found: Found = {
    address: "192.168.68.40",
    name: "Front of house",
    model: "ngc-full",
    firmware: "3.0.5",
  };
  assertEquals(line(found), "Front of house (ngc-full, firmware 3.0.5)");
  assertEquals(line({ ...found, name: "" }), "A board with no name (ngc-full, firmware 3.0.5)");
  assertEquals(line({ ...found, firmware: "" }), "Front of house (ngc-full)");
});
