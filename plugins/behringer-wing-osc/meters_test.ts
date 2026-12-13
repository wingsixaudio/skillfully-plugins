// The board's meters: what is said on the board's own connection to ask for them, and how what it sends back
// is read. Against the pretend board's meter side, which reads the same pages of the document by itself.

import manifest from "./plugin.json" with { type: "json" };
import {
  ask,
  askAgain,
  COLLECTIONS,
  framed,
  METER,
  METER_KEYS,
  Meters,
  readingsIn,
  sendTo,
} from "./meters.ts";
import { METERS_MS, PretendMeters } from "./pretend_meters_test.ts";
import { assert, assertEquals } from "./testing_test.ts";

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const IN9 = "console/input/9/meter";

Deno.test("a meter request is the bytes the document shows, and the byte the connection keeps apart is stuffed", () => {
  // The document's own three examples: the port 14135, collection 2 as channel 2 alone, and asking again.
  assertEquals(hex(sendTo(0x3737)), "dfd3d33737");
  const one = { id: 2, asked: [{ sort: 0xa0, index: 1, key: "x", from: 0 }] };
  assertEquals(hex(ask(one)), "dfd3d400000002dca001de");
  assertEquals(hex(askAgain(one)), "dfd3d400000002");
  // And its two examples of stuffing. One at the very end is stuffed too.
  assertEquals(hex(framed([0xd7, 0xdf, 0xd4, 0xab, 0xcf, 0x08])), "dfd3d7dfded4abcf08");
  assertEquals(hex(framed([0xd7, 0xdf, 0xe0, 0x66, 0xc1, 0xd3, 0x00, 0x7f])), "dfd3d7dfe066c1d3007f");
  assertEquals(hex(framed([0x01, 0xdf])), "dfd301dfde");
  // A port that holds that byte reaches the board whole.
  const line = new PretendMeters().connect();
  line.receive(sendTo(0xdfd4));
  assertEquals(line.port, 0xdfd4);
});

Deno.test("the meters asked for are every input, bus, main and matrix, and the ones its manifest promises", () => {
  const [inputs, mixes] = COLLECTIONS;
  // The sort is said once and then each one of it: 40 channels, then 8 aux inputs.
  const asked = hex(ask(inputs));
  assert(asked.startsWith("dfd3d400000001dca0000102"), asked.slice(0, 40));
  assert(asked.endsWith("2627a10001020304050607de"), asked.slice(-40));
  assertEquals([inputs.asked.length, mixes.asked.length], [48, 16 + 4 + 8]);
  assertEquals(METER_KEYS.length, 76);
  assertEquals(
    [METER_KEYS[0], METER_KEYS[40], METER_KEYS[48], METER_KEYS[64], METER_KEYS[75]],
    [
      "console/input/1/meter",
      "console/input/41/meter",
      "console/bus/1/meter",
      "console/section/main/1/meter",
      "console/section/mtx/8/meter",
    ],
  );
  // Each answer fits in one datagram on an ordinary network.
  for (const c of COLLECTIONS) assert(4 + c.asked.length * 16 <= 1400);
  const { meter, bus, section } = manifest.capabilities.console;
  assertEquals([meter, bus.meter, section.meter], [METER, METER, METER]);
  // The board is told of this driver's meters and nothing else: no DCA, which no sound goes through.
  assert(!METER_KEYS.some((k) => k.includes("/dca/")));
});

function joined(tuning = {}) {
  const board = new PretendMeters();
  const line = board.connect();
  const told = { meters: [] as Record<string, number>[], events: [] as [string, unknown][] };
  const meters = new Meters((bytes) => line.receive(bytes), {
    meters: (v) => told.meters.push(v),
    event: (name, data) => told.events.push([name, data]),
  }, { againMs: 5, ...tuning });
  /** The board sends what it would send now. */
  const send = (now?: number) => {
    for (const d of line.datagrams()) meters.receive(d, now);
  };
  return { board, line, meters, told, send };
}

Deno.test("it says where to send, asks for both collections, and reads what the board sends back", () => {
  const { board, line, meters, told, send } = joined();
  meters.open(14135);
  assertEquals(line.port, 14135);
  assertEquals([...line.collections.keys()], [1, 2]);
  assertEquals([line.collections.get(1)!.strips.length, line.collections.get(2)!.strips.length], [48, 28]);
  assertEquals(
    [
      line.collections.get(1)!.strips[8],
      line.collections.get(1)!.strips[47],
      line.collections.get(2)!.strips[27],
    ],
    ["/ch/9", "/aux/8", "/mtx/8"],
  );

  // An input's meter is what comes into it. A bus's, a main's and a matrix's is what goes out of it. A
  // stereo strip reads its louder side.
  board.loud("/ch/9", [-18.5, -30], [-60, -60]);
  board.loud("/aux/1", [-40, -12.25]);
  board.loud("/bus/3", [-3, -3], [-24, -20]);
  board.loud("/main/1", [0, 0], [-6.04, -9]);
  board.loud("/mtx/8", [0, 0], [3, 1]);
  send(1000);
  send(1100);
  const v = told.meters.at(-1)!;
  assertEquals(Object.keys(v).sort(), [...METER_KEYS].sort());
  assertEquals(
    [
      v[IN9],
      v["console/input/41/meter"],
      v["console/bus/3/meter"],
      v["console/section/main/1/meter"],
      v["console/section/mtx/8/meter"],
    ],
    [-18.5, -12.2, -20, -6, 3],
  );
  // Nothing at all is the bottom of the range, whatever the board sends for it.
  assertEquals([v["console/input/1/meter"], v["console/bus/16/meter"]], [METER.min, METER.min]);
  meters.shut();
});

Deno.test("readings are passed on no faster than the hub wants them, and none that is old", () => {
  const { board, meters, told, send, line } = joined({ paceMs: 50, staleMs: 1500 });
  meters.open(5000);
  board.loud("/ch/9", [-10, -10]);
  const [inputs, mixes] = line.datagrams();
  meters.receive(inputs, 1000);
  meters.receive(mixes, 1010);
  meters.receive(inputs, 1020);
  // The first is passed on at once, with what had arrived. The next two come too soon.
  assertEquals(told.meters.length, 1);
  assertEquals(Object.keys(told.meters[0]).length, 48);
  meters.receive(inputs, 1060);
  assertEquals([told.meters.length, Object.keys(told.meters[1]).length], [2, 76]);
  // The other collection stops coming. After a while it is left out, and not passed on as it last was.
  meters.receive(inputs, 3000);
  assertEquals([told.meters.length, Object.keys(told.meters[2]).length], [3, 48]);
  assertEquals(told.meters[2][IN9], -10);
  void send;
  meters.shut();
});

Deno.test("it keeps asking, so the board keeps sending, and stops asking when the connection shuts", async () => {
  const { board, line, meters, told, send } = joined({ againMs: 5 });
  let now = 10_000;
  board.now = () => now;
  meters.open(5000);
  const sent = () => line.heard.length;
  const first = sent();
  // Asked again, a collection is sent for another five seconds from then.
  now += METERS_MS - 100;
  await new Promise((r) => setTimeout(r, 30));
  assert(sent() > first, "it asked again");
  assertEquals(hex(Uint8Array.from(line.heard.slice(first, first + 10))), "d400000001d400000002");
  now += 200;
  send(now);
  assertEquals(told.meters.length, 1);
  // Shut, it says no more, and the board stops by itself. A datagram that still arrives is not passed on.
  meters.shut();
  const quiet = sent();
  await new Promise((r) => setTimeout(r, 30));
  assertEquals(sent(), quiet);
  const late = line.datagrams();
  now += METERS_MS + 1;
  assertEquals(line.datagrams().length, 0);
  for (const d of late) meters.receive(d, now);
  assertEquals(told.meters.length, 1);
});

Deno.test("nothing from the network is taken on trust", () => {
  const { line, meters, told } = joined();
  meters.open(5000);
  const [inputs] = line.datagrams();
  // Not one of this driver's collections, and too short to be anything.
  const other = inputs.slice();
  other[3] = 9;
  assertEquals([readingsIn(other), readingsIn(inputs.slice(0, 3)), readingsIn(new Uint8Array(0))], [
    undefined,
    undefined,
    undefined,
  ]);
  // One of them, and not the length the document says it should be: the board does not send meters the way
  // this driver was written to read them. That is said once, and nothing is made of the bytes.
  for (const cut of [inputs.slice(0, 100), inputs.slice(0, inputs.length - 2)]) meters.receive(cut, 1000);
  assertEquals(told.meters.length, 0);
  assertEquals(told.events, [["console.meters.unread", { collection: 1, bytes: 100 }]]);
  // A reading past the range is held to it.
  const loud = inputs.slice();
  new DataView(loud.buffer).setInt16(4, 32767);
  const read = readingsIn(loud);
  assert(read && "values" in read);
  assertEquals(read.values["console/input/1/meter"], METER.max);
  meters.shut();
});
