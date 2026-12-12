import { assert, assertEquals, assertThrows } from "./testing_test.ts";
import { block, decimal, decode, encode, text, whole } from "./osc.ts";

const bytes = (...n: number[]) => new Uint8Array(n);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

Deno.test("a question is its address, ended with a zero and filled to four bytes, and a comma for no arguments", () => {
  assertEquals(encode("/?"), bytes(...ascii("/?"), 0, 0, ...ascii(","), 0, 0, 0));
  assertEquals(encode("/ch/1/fdr").length % 4, 0);
  // An address that already fills its four bytes still gets its closing zero.
  assertEquals(encode("/abc"), bytes(...ascii("/abc"), 0, 0, 0, 0, ...ascii(","), 0, 0, 0));
});

Deno.test("a decimal is four bytes, most significant first", () => {
  assertEquals(
    encode("/a", [decimal(1)]),
    bytes(...ascii("/a"), 0, 0, ...ascii(",f"), 0, 0, 0x3f, 0x80, 0, 0),
  );
  assertEquals(encode("/a", [whole(-2)]).slice(-4), bytes(0xff, 0xff, 0xff, 0xfe));
});

Deno.test("what is written can be read back", () => {
  const m = decode(encode("/ch/12/send/3/lvl", [text("-oo"), decimal(0), decimal(-144)]));
  assertEquals(m, {
    address: "/ch/12/send/3/lvl",
    args: [{ type: "s", value: "-oo" }, { type: "f", value: 0 }, { type: "f", value: -144 }],
  });
  assertEquals(decode(encode("/ch/1/name", [text("Sängerin")]))!.args[0].value, "Sängerin");
  assertEquals(decode(encode("/ch/1/mute", [text("1"), decimal(1), whole(1)]))!.args[2], {
    type: "i",
    value: 1,
  });
  // No arguments, with the comma or with nothing after the address at all.
  assertEquals(decode(encode("/?")), { address: "/?", args: [] });
  assertEquals(decode(bytes(...ascii("/?"), 0, 0)), { address: "/?", args: [] });
});

Deno.test("a datagram that is not a whole message is not read", () => {
  const good = encode("/ch/1/fdr", [text("-3.0"), decimal(0.675), decimal(-3)]);
  for (let cut = 1; cut < good.length; cut++) {
    const m = decode(good.slice(0, cut));
    // Cut anywhere, it is either refused or read as far as it is whole. It never reads past its end.
    assert(m === null || m.args.length <= 3, `cut at ${cut}`);
  }
  assertEquals(decode(good.slice(0, good.length - 2)), null);
  assertEquals(decode(bytes()), null);
  assertEquals(decode(bytes(...ascii("ch/1"), 0, 0, 0, 0)), null, "an address starts with a slash");
  assertEquals(
    decode(bytes(...ascii("/a"), 0, 0, ...ascii("xf"), 0, 0)),
    null,
    "type tags start with a comma",
  );
  assertEquals(
    decode(bytes(...ascii("/a"), 0, 0, ...ascii(",T"), 0, 0)),
    null,
    "a kind it does not read",
  );
  assertEquals(decode(bytes(...ascii("#bundle"), 0, 0, 0, 0, 0, 0, 0, 0, 1)), null, "a bundle");
  assertEquals(decode(bytes(...ascii("/abc"))), null, "no closing zero");
});

Deno.test("only what can be said is sent", () => {
  assertThrows(() => encode("ch/1"));
  assertThrows(() => encode("/a", [decimal(NaN)]));
  assertThrows(() => encode("/a", [decimal(Infinity)]));
  assertThrows(() => encode("/a", [whole(1.5)]));
  assertThrows(() => encode("/a", [whole(2 ** 31)]));
});

Deno.test("a block of bytes is its length, the bytes, and zeros up to four", () => {
  const five = bytes(1, 2, 3, 4, 5);
  const sent = encode("/m", [block(five)]);
  assertEquals(sent, bytes(...ascii("/m"), 0, 0, ...ascii(",b"), 0, 0, 0, 0, 0, 5, 1, 2, 3, 4, 5, 0, 0, 0));
  assertEquals(decode(sent), { address: "/m", args: [block(five)] });
  // What follows a block is still read.
  assertEquals(decode(encode("/m", [block(five), whole(7)]))!.args[1], whole(7));
  // A length that runs past the end of the datagram, or is less than nothing, is not believed.
  const lying = encode("/m", [block(five)]);
  lying[11] = 200;
  assertEquals(decode(lying), null);
  lying[8] = 0xff;
  assertEquals(decode(lying), null);
  assertEquals(decode(sent.slice(0, 10)), null);
});

Deno.test("an address with no slash is read only where it is expected", () => {
  const answer = encode("node", [text("/ch/01/eq OFF\n")], true);
  assertEquals(decode(answer), null);
  assertEquals(decode(answer, ["node"]), { address: "node", args: [text("/ch/01/eq OFF\n")] });
  assertEquals(decode(answer, ["other"]), null);
  assertThrows(() => encode("node", []));
  assertThrows(() => encode("no de", [], true));
});
