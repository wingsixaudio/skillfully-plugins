// What the Levels screen works out from the hub's summaries, with no page.
import "./levels.js";

// deno-lint-ignore no-explicit-any
const L = (globalThis as any).SkillfullyLevels;
function assert(ok: unknown, why = "assertion failed"): asserts ok {
  if (!ok) throw new Error(why);
}
const same = (a: unknown, b: unknown, why = "") => {
  const [x, y] = [JSON.stringify(a), JSON.stringify(b)];
  assert(x === y, `${why} got ${x}, wanted ${y}`);
};

/** The definitions a hub hands a screen for a board, as far as its meters go. */
const CAPABILITIES = {
  console: {
    title: "Soundboard",
    values: [],
    meters: [
      {
        key: "input/{input}/meter",
        title: "Input meter",
        unit: "dB",
        when: "meter",
        min: "meter.min",
        max: "meter.max",
        playing: -60,
        high: -12,
        over: -3,
      },
      {
        key: "bus/{bus}/meter",
        title: "Bus meter",
        unit: "dB",
        when: "bus.meter",
        min: "bus.meter.min",
        max: "bus.meter.max",
        playing: -60,
        high: -12,
        over: -3,
      },
      {
        key: "section/{sort}/{which}/meter",
        title: "Section meter",
        unit: "dB",
        when: "section.meter",
        min: "section.meter.min",
        max: "section.meter.max",
      },
    ],
  },
  switch: { title: "Switch", values: [] },
};
const BOARD = {
  id: "desk",
  name: "Desk",
  capabilities: {
    console: { meter: { min: -90, max: 18 }, bus: { meter: { min: -90, max: 18 } }, section: {} },
  },
};
const total = (meter: string, average: number, peak: number, playing = 60) => ({
  meter,
  at: 1000,
  last: 61_000,
  peak,
  average,
  playing,
});

Deno.test("a meter is known by the definition it fits, with its range from what the device says", () => {
  const input = L.kindOf("console/input/12/meter", CAPABILITIES, BOARD);
  same([input.group, input.title, input.unit, input.which, input.min, input.max], [
    "console/input/{input}/meter",
    "Input meter",
    "dB",
    ["12"],
    -90,
    18,
  ]);
  same([input.playing, input.high, input.over, input.nth], [-60, -12, -3, 0]);
  const main = L.kindOf("console/section/main/st/meter", CAPABILITIES, BOARD);
  same([main.title, main.which, main.playing, main.high], [
    "Section meter",
    ["main", "st"],
    undefined,
    undefined,
  ]);
  // A name no definition fits, and a device of a kind the screen was told nothing of.
  same(L.kindOf("console/input/12/meter/extra", CAPABILITIES, BOARD), null);
  same(L.kindOf("lamp/level", CAPABILITIES, BOARD), null);
  same(L.kindOf("console/input/3/meter", undefined, undefined), null);
});

Deno.test("a meter is called by its strip's name, and by what it is when it has none", () => {
  same(L.about("console/input/3/meter"), {
    name: "console/input/3/name",
    color: "console/input/3/color",
    icon: "console/input/3/icon",
  });
  const rows = L.rowsOf(
    [
      total("console/input/3/meter", -20, -9),
      total("console/input/10/meter", -30, -2),
      total("console/input/2/meter", -40, -25),
    ],
    CAPABILITIES,
    BOARD,
    { "console/input/3/name": " Lead Vox ", "console/input/3/color": "RD", "console/input/10/name": "" },
    "counted",
  );
  same(rows.length, 1);
  const [inputs] = rows;
  same([inputs.title, inputs.rows.map((r: { name: string }) => r.name)], ["Inputs", [
    "Input 2",
    "Lead Vox",
    "Input 10",
  ]]);
  same(inputs.rows.map((r: { named: boolean }) => r.named), [false, true, false]);
  same([inputs.rows[1].color, inputs.rows[1].colorKey], ["RD", "console/input/3/color"]);
  // Whether its peak was high, too much, or neither.
  same(inputs.rows.map((r: { zone: string }) => r.zone), ["fine", "high", "over"]);
  // Loudest first, by peak.
  const loud = L.rowsOf(
    [
      total("console/input/3/meter", -20, -9),
      total("console/input/10/meter", -30, -2),
      total("console/input/2/meter", -40, -25),
    ],
    CAPABILITIES,
    BOARD,
    {},
    "loudest",
  );
  same(loud[0].rows.map((r: { meter: string }) => r.meter.split("/")[2]), ["10", "3", "2"]);
});

Deno.test("kinds are set out in the order their definition lists them, each on a scale of its own", () => {
  const groups = L.rowsOf(
    [
      total("console/section/main/st/meter", -10, -1),
      total("console/bus/2/meter", -22, -14),
      total("console/input/1/meter", -18, -6),
      total("other/thing/level", 3, 7),
    ],
    CAPABILITIES,
    BOARD,
    {},
    "counted",
  );
  same(groups.map((g: { title: string }) => g.title), ["Inputs", "Buses", "Sections", "Other"]);
  // A scale starts where its kind counts as playing and ends at the round number above the loudest peak,
  // never below where too much begins.
  const [inputs, buses, sections, other] = groups;
  same([inputs.scale.lo, inputs.scale.hi], [-60, 0]);
  same([buses.scale.lo, buses.scale.hi], [-60, 0]);
  assert(
    inputs.scale.ticks.includes(-60) && inputs.scale.ticks.includes(0) && inputs.scale.ticks.length <= 10,
  );
  // A kind that says nothing of where playing begins starts at the least it can read.
  same(sections.scale.lo, 0);
  // A meter under a name the device chose is on a scale made from what it read.
  assert(other.scale.hi >= 7 && other.rows[0].name === "thing level");
  // A peak past full scale stretches the scale, up to the most the device says its meter reads.
  const hot = L.rowsOf([total("console/input/1/meter", -6, 9)], CAPABILITIES, BOARD, {}, "counted")[0];
  assert(hot.scale.hi >= 9 && hot.scale.hi <= 18, JSON.stringify(hot.scale));
  same([
    L.place(-60, inputs.scale),
    L.place(0, inputs.scale),
    L.place(-30, inputs.scale),
    L.place(40, inputs.scale),
  ], [0, 1, 0.5, 1]);
});

Deno.test("what the hub sends that is not a summary is left out", () => {
  const rows = L.rowsOf(
    [
      null,
      7,
      { meter: 3 },
      { meter: "console/input/1/meter", peak: "loud", average: -3 },
      total("console/input/1/meter", -18, -6),
    ],
    CAPABILITIES,
    BOARD,
    null,
    "counted",
  );
  same(rows.map((g: { rows: unknown[] }) => g.rows.length), [1]);
  same(L.rowsOf("nothing", CAPABILITIES, BOARD, {}, "counted"), []);
});

Deno.test("only a device with meters is offered", () => {
  const lamp = { id: "lamp", name: "Lamp", capabilities: { switch: {} } };
  const quiet = { id: "quiet", name: "Quiet desk", capabilities: { console: { bus: {}, section: {} } } };
  const own = { id: "own", name: "Own", capabilities: { switch: {} }, meters: ["switch/outlet/1/watts"] };
  // The section meter has no condition this screen can read from the options alone, so a board is offered.
  same(L.withMeters([lamp, BOARD, own], CAPABILITIES).map((p: { id: string }) => p.id), ["desk", "own"]);
  same(L.withMeters([lamp, quiet], CAPABILITIES).map((p: { id: string }) => p.id), []);
  same(L.withMeters(undefined, CAPABILITIES), []);
});

Deno.test("names are in the order a person counts in, and times and readings are said plainly", () => {
  const names = [
    "console/input/10/meter",
    "console/input/2/meter",
    "console/bus/1/meter",
    "console/input/2/a",
  ];
  same([...names].sort(L.inOrder), [
    "console/bus/1/meter",
    "console/input/2/a",
    "console/input/2/meter",
    "console/input/10/meter",
  ]);
  same([
    L.lasted(0),
    L.lasted(59),
    L.lasted(60),
    L.lasted(2460),
    L.lasted(3600),
    L.lasted(7500),
    L.lasted(-5),
  ], [
    "0 s",
    "59 s",
    "1 min",
    "41 min",
    "1 h",
    "2 h 05 min",
    "0 s",
  ]);
  same([L.shown(-18.24, "dB"), L.shown(3, ""), L.shown(Number.NaN, "dB"), L.shown("x", "dB")], [
    "−18.2 dB",
    "3.0",
    "",
    "",
  ]);
  same([L.heading("Input meter"), L.heading("Bus meter"), L.heading("Loudness"), L.heading("Other")], [
    "Inputs",
    "Buses",
    "Loudness",
    "Other",
  ]);
});

Deno.test("one meter over time is broken where it did not play, and not drawn through silence", () => {
  const scale = { lo: -60, hi: 0 };
  const point = (at: number, average: number, peak: number) => ({ at, average, peak, playing: 30 });
  const runs = L.timeline(
    [point(0, -30, -20), point(30_000, -30, -10), point(150_000, -45, -40), null, { at: "x" }],
    0,
    300_000,
    scale,
    30_000,
  );
  // Two steps that follow each other are one run. The one after a gap begins another.
  same(runs.map((r: unknown[]) => r.length), [2, 1]);
  same([runs[0][0].x, runs[0][1].x, runs[1][0].x], [0.05, 0.15, 0.55]);
  same([runs[0][0].average, runs[0][0].peak], [0.5, L.place(-20, scale)]);
  same(L.timeline(undefined, 0, 1000, scale, 30_000), []);
});
