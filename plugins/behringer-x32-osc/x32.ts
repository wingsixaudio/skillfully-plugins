// What an X32 is, as far as this driver reads it: where the values the hub has shared names for live on the
// board, and how the board writes each one. Value names on the hub's side come from the platform's
// capabilities/console.json.
//
// Every address here, what kind of value it holds and how many steps it has were checked against
// Patrick-Gilles Maillot's "Unofficial X32/M32 OSC Remote Protocol" (version 4.09-03, December 2026) and the
// command tables he publishes with his X32 tools (github.com/pmaillot/X32-Behringer).
//
// A value the hub has a shared name for is a row of SHARED. Beyond those, this file names the groups of
// settings the board keeps for a strip, since the board does not list them itself, and nothing inside a group.
//
// The board's mains, matrices and DCAs are neither inputs nor buses. The hub has one place for whatever a
// board has besides those, a section, of a sort the board names. Here they are main st and main m, mtx 1
// to 6 and dca 1 to 8, as the board itself writes them. Its six mute groups and its eight effect slots are
// sections too: mutegroup 1 to 6 and fx 1 to 8.

import { FED_SLOTS, SLOTS } from "./effects.ts";
import { type Arg, decimal, text, whole } from "./osc.ts";
import type { Value, Values } from "./sdk.ts";

/** The board listens for OSC on this UDP port and answers to wherever the question came from. */
export const PORT = 10023;

/**
 * 32 channels, 8 aux inputs and 8 effect returns are the hub's inputs 1 to 48, in that order. Buses are 1 to
 * 16. Every model of the board has the same ones, whatever sockets and faders it has.
 */
export const CHANNELS = 32, AUX = 8, RETURNS = 8, INPUTS = CHANNELS + AUX + RETURNS, BUSES = 16;
/** The stereo main and the mono one, six matrices and eight DCAs. Every model has the same ones too. */
export const MAINS = ["st", "m"], MATRICES = 6, DCAS = 8;
/** Six mute groups: each a switch that mutes everything put in it. */
export const MUTE_GROUPS = 6;

/** A level in dB. The board writes its lowest level as -oo, and that is the bottom of its fader: -90. */
export const LEVEL = { min: -90, max: 10 };

/**
 * How the board holds one kind of value, and so how it is read and written.
 *   name    text
 *   level   a position from 0 to 1 along a fader, in a fixed number of steps
 *   pan     a position from 0 (left) to 1 (right), in steps
 *   on      a whole number: 1 is on
 *   mute    the board keeps the opposite, "on": 1 is not muted
 *   tap     a whole number that stands for one of a few places a send is taken from, in the board's order
 *   bit     one bit of a whole number the board keeps for several things at once: which DCAs a strip is in
 */
type Kind = "name" | "level" | "pan" | "on" | "mute" | "tap" | "bit" | "count";

/**
 * Where a send is taken from, in the order the board numbers them: IN/LC, <-EQ, EQ->, PRE, POST and GRP, in
 * the words every board shares. What a bus or a main sends to a matrix has the first five.
 */
export const TAPS = ["input", "pre-eq", "post-eq", "pre", "post", "group"];
const TAPS_ON = TAPS.slice(0, 5);

/**
 * What a strip is. A main and a matrix keep their name, mute and fader where an input and a bus do. A DCA
 * keeps its mute and fader one step higher, so it is a kind of its own here. On the hub all three are
 * sections.
 */
type Of = "input" | "bus" | "section" | "dca" | "mutegroup";

interface Shared {
  /** What it is a setting of. */
  of: Of;
  /** The end of the hub's key, after console/input/<n>/, console/bus/<n>/ or console/section/<sort>/<which>/. */
  key: string;
  /** Where it lives on the board, from the input or bus down. */
  at: string;
  kind: Kind;
  /** One for each bus. */
  perBus?: boolean;
  /** One for each of this many of something else: {n} in the key, {nn} and {npair} in the address. */
  each?: number;
  /** For a section: only the ones whose address starts with this. */
  under?: string;
  /** How many positions the board has for it. A fader has more than a send. */
  steps?: number;
  /** For a tap: the hub's word for each of the board's numbers, from 0. */
  words?: string[];
  /** For a bit: {n} counts the bits, the first being 1. */
  bits?: boolean;
  /** Read and never set, whatever kind it is. */
  readOnly?: boolean;
}

/** A name on the board is at most this long. A longer one is cut before it is sent. */
export const NAME_MOST = 12;

/**
 * What can feed a channel or an aux input, in the order the board numbers them: nothing, one of its 32
 * input slots, an aux socket, the USB player, an effect, or a bus.
 */
const padded = (n: number) => String(n).padStart(2, "0");
export const SOURCES = [
  "OFF",
  ...Array.from({ length: 32 }, (_, i) => `In ${padded(i + 1)}`),
  ...Array.from({ length: 6 }, (_, i) => `Aux ${i + 1}`),
  "USB L",
  "USB R",
  ...["1L", "1R", "2L", "2R", "3L", "3R", "4L", "4R"].map((fx) => `Fx ${fx}`),
  ...Array.from({ length: 16 }, (_, i) => `Bus ${padded(i + 1)}`),
];
/** What feeds a channel or an aux input: one of the board's numbered sources, read and not set. */
const fedBy = (under: string): Shared => ({
  of: "input",
  under,
  key: "source",
  at: "config/source",
  kind: "tap",
  words: SOURCES,
  readOnly: true,
});

/**
 * The label a strip shows on the board, beside its name: its color, one of sixteen under the board's own
 * word for each, the last eight being the first eight with the label's colors the other way round, and its
 * icon, one of 74 by number. Neither has a shared name on the hub, so each is passed on as one of the
 * board's own settings, in the board's words. The driver's notes say what each word and number is.
 */
export const COLORS = "OFF RD GN YE BL MG CY WH OFFi RDi GNi YEi BLi MGi CYi WHi".split(" ");
export const ICONS = Array.from({ length: 74 }, (_, i) => String(i + 1));
const label = (of: Of): Shared[] => {
  const own = of === "input" || of === "bus" ? "own/" : "";
  return [
    { of, key: `${own}config/color`, at: "config/color", kind: "tap", words: COLORS },
    // A number passed on as the board holds it, and set only to one of the 74 it lists.
    { of, key: `${own}config/icon`, at: "config/icon", kind: "count", words: ICONS },
  ];
};

/** Which DCAs and which mute groups a strip is in: one bit each of two numbers the board keeps for it. */
const groups = (of: Of, under?: string): Shared[] => [
  { of, under, key: "in/dca/{n}", at: "grp/dca", kind: "bit", each: DCAS, bits: true },
  { of, under, key: "in/mutegroup/{n}", at: "grp/mute", kind: "bit", each: MUTE_GROUPS, bits: true },
];
/** Into the stereo main with a switch, and into the mono main with a switch and a level. */
const toMains = (of: Of): Shared[] => [
  { of, key: "to/main/st/on", at: "mix/st", kind: "on" },
  { of, key: "to/main/m/on", at: "mix/mono", kind: "on" },
  { of, key: "to/main/m/level", at: "mix/mlevel", kind: "level", steps: 161 },
];
/** Into each matrix with a switch and a level. Where it is taken is kept for each pair, at the odd one. */
const toMatrices = (of: Of, under?: string): Shared[] => [
  { of, under, key: "to/mtx/{n}/on", at: "mix/{nn}/on", kind: "on", each: MATRICES },
  { of, under, key: "to/mtx/{n}/level", at: "mix/{nn}/level", kind: "level", each: MATRICES, steps: 161 },
  { of, under, key: "to/mtx/{n}/tap", at: "mix/{npair}/type", kind: "tap", each: MATRICES, words: TAPS_ON },
];

const SHARED: Shared[] = [
  { of: "input", key: "name", at: "config/name", kind: "name" },
  fedBy("/ch/"),
  fedBy("/auxin/"),
  { of: "input", key: "mute", at: "mix/on", kind: "mute" },
  { of: "input", key: "fader", at: "mix/fader", kind: "level", steps: 1024 },
  { of: "input", key: "bus/{bus}/level", at: "mix/{bus}/level", kind: "level", perBus: true, steps: 161 },
  // The board has one pan for each pair of buses, kept at the odd one. See panAt.
  { of: "input", key: "bus/{bus}/pan", at: "mix/{pair}/pan", kind: "pan", perBus: true, steps: 101 },
  { of: "input", key: "bus/{bus}/on", at: "mix/{bus}/on", kind: "on", perBus: true },
  // Where a send is taken is kept for each pair of buses too, at the odd one.
  { of: "input", key: "bus/{bus}/tap", at: "mix/{pair}/type", kind: "tap", perBus: true, words: TAPS },
  ...toMains("input"),
  ...groups("input"),
  ...toMains("bus"),
  ...toMatrices("bus"),
  ...groups("bus"),
  ...toMatrices("section", "/main/"),
  ...groups("section"),
  // A mute group is a switch at its own address, and has nothing else.
  { of: "mutegroup", key: "mute", at: "", kind: "on" },
  { of: "bus", key: "name", at: "config/name", kind: "name" },
  { of: "bus", key: "mute", at: "mix/on", kind: "mute" },
  { of: "bus", key: "fader", at: "mix/fader", kind: "level", steps: 1024 },
  { of: "section", key: "name", at: "config/name", kind: "name" },
  { of: "section", key: "mute", at: "mix/on", kind: "mute" },
  { of: "section", key: "fader", at: "mix/fader", kind: "level", steps: 1024 },
  { of: "dca", key: "name", at: "config/name", kind: "name" },
  { of: "dca", key: "mute", at: "on", kind: "mute" },
  { of: "dca", key: "fader", at: "fader", kind: "level", steps: 1024 },
  ...label("input"),
  ...label("bus"),
  ...label("section"),
  ...label("dca"),
];

/** One value with a shared name: its name on the hub and where it lives on the board. */
export interface Place {
  key: string;
  /** Its own OSC address: /ch/09/mix/03/level */
  address: string;
  kind: Kind;
  writable: boolean;
  steps: number;
  /** What the hub is told before the board has answered. */
  unread: Value;
  /** For a tap: the hub's word for each of the board's numbers, from 0. */
  words?: string[];
  /** For a bit: which one, the first being 0. */
  bit?: number;
}

/** The board counts with two digits: /ch/01, /bus/16. */
const two = (n: number) => String(n).padStart(2, "0");

/** The board's own address of one of the hub's inputs. */
export function strip(input: number): string {
  if (input <= CHANNELS) return `/ch/${two(input)}`;
  if (input <= CHANNELS + AUX) return `/auxin/${two(input - CHANNELS)}`;
  return `/fxrtn/${two(input - CHANNELS - AUX)}`;
}

/**
 * Buses are panned in pairs: 1 with 2, 3 with 4. The board keeps one pan for the pair, at the odd bus, and it
 * is where the input sits between the two once they are linked as a stereo bus. So both buses of a pair have
 * the same pan here, and setting either sets both.
 */
export const pairOf = (bus: number): number => bus - (bus + 1) % 2;

const UNREAD: Record<Kind, Value> = {
  name: "",
  level: LEVEL.min,
  pan: 0,
  on: false,
  mute: false,
  tap: "post",
  bit: false,
  count: "",
};

/** Every value with a shared name, one input, bus or section at a time. */
export const PLACES: Place[] = [];
const strips: { of: Of; at: string; base: string }[] = [
  ...Array.from({ length: INPUTS }, (_, i) => ({
    of: "input" as const,
    at: strip(i + 1),
    base: `console/input/${i + 1}`,
  })),
  ...Array.from({ length: BUSES }, (_, i) => ({
    of: "bus" as const,
    at: `/bus/${two(i + 1)}`,
    base: `console/bus/${i + 1}`,
  })),
  ...MAINS.map((which) => ({
    of: "section" as const,
    at: `/main/${which}`,
    base: `console/section/main/${which}`,
  })),
  ...Array.from({ length: MATRICES }, (_, i) => ({
    of: "section" as const,
    at: `/mtx/${two(i + 1)}`,
    base: `console/section/mtx/${i + 1}`,
  })),
  // The board counts its DCAs with one digit: /dca/1.
  ...Array.from({ length: DCAS }, (_, i) => ({
    of: "dca" as const,
    at: `/dca/${i + 1}`,
    base: `console/section/dca/${i + 1}`,
  })),
  // A mute group is one switch among the board's general settings. Here it is a section like a DCA.
  ...Array.from({ length: MUTE_GROUPS }, (_, i) => ({
    of: "mutegroup" as const,
    at: `/config/mute/${i + 1}`,
    base: `console/section/mutegroup/${i + 1}`,
  })),
];
for (const s of strips) {
  for (const f of SHARED) {
    if (f.of !== s.of || (f.under && !s.at.startsWith(f.under))) continue;
    for (let n = 1; n <= (f.perBus ? BUSES : f.each ?? 1); n++) {
      const within = f.at.replace("{bus}", two(n)).replace("{pair}", two(pairOf(n)))
        .replace("{nn}", two(n)).replace("{npair}", two(pairOf(n)));
      PLACES.push({
        key: `${s.base}/${f.key.replace("{bus}", String(n)).replace("{n}", String(n))}`,
        address: within ? `${s.at}/${within}` : s.at,
        kind: f.kind,
        writable: !f.readOnly,
        steps: f.steps ?? 2,
        // Where a send is taken starts as the hub's usual word. Any other word of the board's starts empty.
        unread: f.words && f.words !== TAPS && f.words !== TAPS_ON ? "" : UNREAD[f.kind],
        ...(f.words ? { words: f.words } : {}),
        ...(f.bits ? { bit: n - 1 } : {}),
      });
    }
  }
}

/**
 * What this driver knows of the board without asking: what kind of thing each of its sections is, in the
 * words every board shares, and that the stereo main is stereo and the mono one mono. Every model of the
 * board has the same sections, so these are said from the start.
 */
export const KNOWN: Values = {
  ...Object.fromEntries(MAINS.map((which) => [`console/section/main/${which}/kind`, "main"])),
  // An effect return is fed by one side of one of the first four effects, and by nothing else.
  ...Object.fromEntries(
    Array.from({ length: RETURNS }, (_, i) => [
      `console/input/${CHANNELS + AUX + i + 1}/source`,
      `Fx ${Math.floor(i / 2) + 1}${i % 2 ? "R" : "L"}`,
    ]),
  ),
  "console/section/main/st/width": "stereo",
  "console/section/main/m/width": "mono",
  ...Object.fromEntries(
    Array.from({ length: MATRICES }, (_, i) => [`console/section/mtx/${i + 1}/kind`, "matrix"]),
  ),
  ...Object.fromEntries(
    Array.from({ length: DCAS }, (_, i) => [`console/section/dca/${i + 1}/kind`, "group"]),
  ),
  ...Object.fromEntries(
    Array.from({ length: MUTE_GROUPS }, (_, i) => [`console/section/mutegroup/${i + 1}/kind`, "mute-group"]),
  ),
  ...Object.fromEntries(
    Array.from({ length: SLOTS }, (_, i) => [`console/section/fx/${i + 1}/kind`, "effect"]),
  ),
};

/** What the hub is told about every value with a shared name, before the board has answered for it. */
export const unread = (): Values => ({
  ...Object.fromEntries(PLACES.map((p) => [p.key, p.unread])),
  ...KNOWN,
  // No two strips are taken to be tied until the board says they are.
  ...Object.assign({}, ...PAIRS.map((p) => linkedAs(p, false))),
});

const BY_KEY = new Map(PLACES.map((p) => [p.key, p]));
const BY_ADDRESS = new Map<string, Place[]>();
for (const p of PLACES) BY_ADDRESS.set(p.address, [...(BY_ADDRESS.get(p.address) ?? []), p]);

export const placeOf = (key: string): Place | undefined => BY_KEY.get(key);
/** The values kept at one address on the board. More than one for a pan, which two buses share. */
export const placesAt = (address: string): Place[] => BY_ADDRESS.get(address) ?? [];
/** Every address the board is asked about, each once. */
export const ADDRESSES: string[] = [...BY_ADDRESS.keys()];

// --- Levels ---

/**
 * One decimal, as the board itself shows a level. A fader's steps do not land on round numbers: the step the
 * board uses for 0 dB is a hair under it, and the board shows that as 0.0.
 */
const tidy = (n: number) => Math.round(n * 10) / 10 + 0;

/**
 * A fader's position, 0 to 1, as the level in dB it stands for. The board's fader is four straight lines
 * end to end, steep at the bottom and gentle at the top. The four lines are from the appendix of Maillot's document.
 */
export function dbAt(position: number): number {
  const f = Math.min(1, Math.max(0, position));
  if (f >= 0.5) return tidy(f * 40 - 30);
  if (f >= 0.25) return tidy(f * 80 - 50);
  if (f >= 0.0625) return tidy(f * 160 - 70);
  return tidy(f * 480 - 90);
}

/** The other way: the position that stands for a level in dB. */
export function positionAt(db: number): number {
  const d = Math.min(LEVEL.max, Math.max(LEVEL.min, db));
  if (d < -60) return (d + 90) / 480;
  if (d < -30) return (d + 70) / 160;
  if (d < -10) return (d + 50) / 80;
  return (d + 30) / 40;
}

/** The nearest position the board has: it keeps a fader in a fixed number of steps. */
const stepped = (position: number, steps: number) => Math.round(position * (steps - 1)) / (steps - 1);

/** A number the board sent, whichever way it wrote it. A whole number and a decimal are both numbers. */
const number = (a: Arg | undefined): number | undefined =>
  a && (a.type === "i" || a.type === "f") && Number.isFinite(a.value) ? a.value : undefined;

/**
 * What the board said one value is. Its answer to a question, and what it tells a program that is hearing
 * changes, are the same: the address and the one value. Undefined when the answer is not one this driver
 * understands, or is outside what the value can be: nothing from the network is taken on trust.
 */
export function valueIn(place: Place, args: Arg[]): Value | undefined {
  if (args.length !== 1) return undefined;
  if (place.kind === "name") {
    return args[0].type === "s" && args[0].value.length <= 64 ? args[0].value : undefined;
  }
  const n = number(args[0]);
  if (n === undefined) return undefined;
  if (place.kind === "on") return n === 0 || n === 1 ? n === 1 : undefined;
  if (place.kind === "mute") return n === 0 || n === 1 ? n === 0 : undefined;
  // One of the board's numbers for where a send is taken. A number it has no word for is not passed on.
  if (place.kind === "tap") return Number.isInteger(n) ? place.words?.[n] : undefined;
  // A whole number, passed on as the board holds it, written out.
  if (place.kind === "count") return Number.isInteger(n) && n >= 0 ? String(n) : undefined;
  // One bit of a number that holds several. The number is never more than the bits it has would make.
  if (place.kind === "bit") {
    return Number.isInteger(n) && n >= 0 && n < 256 ? ((n >> place.bit!) & 1) === 1 : undefined;
  }
  if (n < 0 || n > 1) return undefined;
  return place.kind === "level" ? dbAt(n) : Math.round(n * 200 - 100);
}

/**
 * What to send to a value's address to set it. One bit of a number is not set this way: the whole number is
 * sent, made from what the board has just said the others are (see maskWith).
 */
export function toSet(place: Place, value: number | boolean | string): Arg[] {
  if (place.kind === "name") return [text(String(value).slice(0, NAME_MOST))];
  if (place.kind === "tap") return [whole(place.words!.indexOf(String(value)))];
  if (place.kind === "count") return [whole(Number(value))];
  if (place.kind === "on") return [whole(value ? 1 : 0)];
  if (place.kind === "mute") return [whole(value ? 0 : 1)];
  const position = place.kind === "level" ? positionAt(Number(value)) : (Number(value) + 100) / 200;
  return [decimal(position)];
}

/**
 * What the board should say a value is once it has been set: the nearest of its own steps. An answer that is
 * anything else is either a late answer from before the set, or a board that would not take it.
 */
export function expected(place: Place, value: number | boolean | string): Value {
  if (place.kind === "name") return String(value).slice(0, NAME_MOST);
  if (place.kind === "tap" || place.kind === "count") return String(value);
  if (place.kind === "on" || place.kind === "mute" || place.kind === "bit") return value === true;
  // The position goes to the board as a 32-bit decimal, and that is what the board rounds to a step.
  const sent = Math.fround(place.kind === "level" ? positionAt(Number(value)) : (Number(value) + 100) / 200);
  const position = stepped(sent, place.steps);
  return place.kind === "level" ? dbAt(position) : Math.round(position * 200 - 100);
}

/**
 * Does the board hold what was wanted, to within one of its own steps? Two requests made a moment apart for
 * the same place on a fader's way somewhere differ by less than that.
 */
export function near(place: Place, held: Value, wanted: number | boolean | string): boolean {
  const want = expected(place, wanted);
  if (typeof want !== "number" || typeof held !== "number") return held === want;
  const step = 1.5 / (place.steps - 1);
  return place.kind === "level"
    ? Math.abs(positionAt(held) - positionAt(want)) <= step
    : Math.abs(held - want) <= 200 * step;
}

/**
 * Two neighbouring strips can be tied on the board as a stereo pair: an odd one and the one after it. Tied,
 * the board itself moves some of what the two have together: a fader, a mute, more or less by its own
 * settings. Where it says whether a pair is tied is here. What it then moves together is not assumed
 * anywhere in this driver: it is found by looking at the other strip after one has been set (board.ts).
 */
export interface Pair {
  /** Where the board says whether these two are tied: /config/auxlink/1-2 */
  address: string;
  of: "input" | "bus" | "mtx";
  /** The odd one of the two, counted as the hub counts inputs and buses, and as the board counts matrices. */
  first: number;
}
const odd = (count: number) => Array.from({ length: count / 2 }, (_, i) => 2 * i + 1);
export const PAIRS: Pair[] = [
  ...odd(CHANNELS).map((n) => ({ address: `/config/chlink/${n}-${n + 1}`, of: "input" as const, first: n })),
  ...odd(AUX).map((n) => ({
    address: `/config/auxlink/${n}-${n + 1}`,
    of: "input" as const,
    first: CHANNELS + n,
  })),
  ...odd(RETURNS).map((n) => ({
    address: `/config/fxlink/${n}-${n + 1}`,
    of: "input" as const,
    first: CHANNELS + AUX + n,
  })),
  ...odd(BUSES).map((n) => ({ address: `/config/buslink/${n}-${n + 1}`, of: "bus" as const, first: n })),
  ...odd(MATRICES).map((n) => ({ address: `/config/mtxlink/${n}-${n + 1}`, of: "mtx" as const, first: n })),
];
/**
 * What the hub is told of a pair: for each of the two, the one it is tied to, or that it is tied to none.
 * An input and a bus say the other's number, and 0 for none. A matrix, which the board names, says the
 * other's name, and nothing for none.
 */
export function linkedAs(pair: Pair, tied: boolean): Record<string, Value> {
  const a = pair.first, b = pair.first + 1;
  if (pair.of === "mtx") {
    return {
      [`console/section/mtx/${a}/linked`]: tied ? String(b) : "",
      [`console/section/mtx/${b}/linked`]: tied ? String(a) : "",
    };
  }
  return {
    [`console/${pair.of}/${a}/linked`]: tied ? b : 0,
    [`console/${pair.of}/${b}/linked`]: tied ? a : 0,
  };
}
/**
 * The whole number to send for one bit to be as wanted, with every other bit as the board last said it was.
 * `held` is what is held of each value by name.
 */
export function maskWith(place: Place, wanted: boolean, held: (key: string) => Value | undefined): number {
  let mask = 0;
  for (const p of placesAt(place.address)) {
    if (p.bit !== undefined && (p.key === place.key ? wanted : held(p.key) === true)) mask |= 1 << p.bit;
  }
  return mask;
}
const PAIR_BY_ADDRESS = new Map(PAIRS.map((p) => [p.address, p]));
export const pairAt = (address: string): Pair | undefined => PAIR_BY_ADDRESS.get(address);
/** What names a pair inside this driver: which kind of strip, and the odd one's number. */
export const pairId = (of: Pair["of"], first: number): string => `${of} ${first}`;
/** Whether the board says a pair is tied. Undefined when the answer is not one this driver understands. */
export function tiedIn(args: Arg[]): boolean | undefined {
  const n = args.length === 1 ? number(args[0]) : undefined;
  return n === 0 || n === 1 ? n === 1 : undefined;
}
/**
 * The same value on the other strip of a pair: an input's fader and the fader of the input beside it. With
 * the pair it belongs to. Undefined for a name that is not a value of an input, a bus or a matrix: a main
 * and a DCA are never one of a pair.
 */
export function otherHalf(key: string): { key: string; pair: string } | undefined {
  const m = /^console\/(input|bus|section\/mtx)\/(\d+)(\/.+)$/.exec(key);
  if (!m) return undefined;
  const n = Number(m[2]), first = n - (n + 1) % 2;
  const other = `console/${m[1]}/${n === first ? n + 1 : n - 1}${m[3]}`;
  const of = m[1] === "section/mtx" ? "mtx" : m[1] as "input" | "bus";
  return placeOf(other) ? { key: other, pair: pairId(of, first) } : undefined;
}

/** The range a value can be set within, where it is a number. */
export function range(place: Place): { min: number; max: number } | undefined {
  if (place.kind === "level") return LEVEL;
  if (place.kind === "pan") return { min: -100, max: 100 };
  return undefined;
}

/** The question a board answers with who it is. It has nothing after it, so it changes nothing. */
export const WHO = "/xinfo";

/** Who answered. */
export interface Identity {
  name: string;
  model: string;
  firmware: string;
}

/**
 * The board's answer to "/xinfo": its address, its name, its model and its firmware, as four pieces of text.
 * Undefined when whatever answered is not one of this family. A smaller mixer of the same maker answers the
 * same question and keeps its values somewhere else, so the model is looked at.
 */
export function identityIn(args: Arg[]): Identity | undefined {
  if (args.length !== 4 || !args.every((a) => a.type === "s")) return undefined;
  const [, name, model, firmware] = args.map((a) => String(a.value).trim().slice(0, 64));
  return /^(X32|M32)/.test(model) ? { name, model, firmware } : undefined;
}

// --- The board's own settings, a group at a time ---

/**
 * The groups of settings the board keeps for each kind of strip, apart from the ones that hold a value with a
 * shared name. The board hands a group over as one line of text and takes it back the same way. This driver
 * does not say what is in a line.
 */
const eq = (bands: number) => ["eq", ...Array.from({ length: bands }, (_, i) => `eq/${i + 1}`)];
const GROUPS_OF: [starts: string, groups: string[]][] = [
  ["/ch/", [
    "delay",
    "preamp",
    "gate",
    "gate/filter",
    "dyn",
    "dyn/filter",
    "insert",
    ...eq(4),
    "automix",
  ]],
  ["/auxin/", ["preamp", ...eq(4)]],
  ["/fxrtn/", [...eq(4)]],
  ["/bus/", ["dyn", "dyn/filter", "insert", ...eq(6)]],
  ["/main/", ["dyn", "dyn/filter", "insert", ...eq(6)]],
  ["/mtx/", ["dyn", "dyn/filter", "insert", ...eq(6)]],
];

/** One group of one strip's own settings: its name on the hub and what the board calls it. */
export interface Group {
  key: string;
  /** What the board is asked for, with no slash in front: ch/09/eq/1 */
  node: string;
  /**
   * For a group that is part of an effect slot: which slot, and what its line holds. The effect in the slot
   * is one word and one value. What feeds its two sides and its settings are several values in one line, and
   * the hub is told of each by itself, under `key` and then its own name.
   */
  effect?: { slot: number; holds: "effect" | "sides" | "settings" };
}

/**
 * On the hub a group is own/<group>/<part>, as the board nests them: eq/1 is own/eq/1 and gate/filter is
 * own/gate/filter. The settings a group holds itself, beside its parts, are own/<group>/settings. A section
 * has no "own" in its name, since everything it has is the board's own: section/main/st/eq/1.
 */
export const GROUPS: Group[] = strips.flatMap((s): Group[] =>
  (GROUPS_OF.find(([starts]) => s.at.startsWith(starts))?.[1] ?? []).map((g) => ({
    key: `${s.base}/${s.of === "section" ? "" : "own/"}${g.includes("/") ? g : `${g}/settings`}`,
    node: `${s.at.slice(1)}/${g}`,
  }))
);

// --- Effects ---

/**
 * The board has eight slots that each hold one effect. On the hub a slot is a section, fx 1 to fx 8. The
 * board keeps three things for a slot, each a line: which effect is in it (fx/1), what feeds its two sides
 * (fx/1/source, for the first four slots only, which are fed from a bus and come back on the effect
 * returns), and the effect's settings (fx/1/par). The effects are asked for first, since the names of a
 * slot's settings depend on which effect is in it.
 */
const slots = Array.from({ length: SLOTS }, (_, i) => i + 1);
export const effectBase = (slot: number): string => `console/section/fx/${slot}`;
GROUPS.push(
  ...slots.map((slot): Group => ({
    key: `${effectBase(slot)}/fx/type`,
    node: `fx/${slot}`,
    effect: { slot, holds: "effect" },
  })),
  ...slots.filter((slot) => slot <= FED_SLOTS).map((slot): Group => ({
    key: `${effectBase(slot)}/source`,
    node: `fx/${slot}/source`,
    effect: { slot, holds: "sides" },
  })),
  ...slots.map((slot): Group => ({
    key: `${effectBase(slot)}/par`,
    node: `fx/${slot}/par`,
    effect: { slot, holds: "settings" },
  })),
);
const EFFECT_GROUPS = new Map(
  GROUPS.filter((g) => g.effect).map((g) => [`${g.effect!.slot} ${g.effect!.holds}`, g]),
);
/** One of the three lines the board keeps for an effect slot. */
export const effectGroup = (slot: number, holds: "effect" | "sides" | "settings"): Group | undefined =>
  EFFECT_GROUPS.get(`${slot} ${holds}`);
/** The two sides of an effect, as the hub names what feeds each. */
export const SIDES = ["l", "r"];
/** What can feed a side of an effect: nothing, for one put in a strip's path, a mix bus, or the mono main. */
export const FEEDS = ["INS", ...Array.from({ length: BUSES }, (_, i) => `MIX${i + 1}`), "M/C"];
/** The line the board keeps for a slot's settings, or for what feeds it, when the hub's name is one value in it. */
export function effectPart(key: string): { group: Group; name: string } | undefined {
  const m = /^(console\/section\/fx\/\d\/(?:source|par))\/([^/]+)$/.exec(key);
  const group = m && GROUP_BY_KEY.get(m[1]);
  return group?.effect && group.effect.holds !== "effect" ? { group, name: m![2] } : undefined;
}
/** One value in a line, as this driver will send it: a number or a word as the board writes them. */
export const sendable = (value: string): boolean => /^[A-Za-z0-9+.%/:-]{1,24}$/.test(value);
const GROUP_BY_KEY = new Map(GROUPS.map((g) => [g.key, g]));
const GROUP_BY_NODE = new Map(GROUPS.map((g) => [g.node, g]));
export const groupOf = (key: string): Group | undefined => GROUP_BY_KEY.get(key);
export const groupAt = (node: string): Group | undefined => GROUP_BY_NODE.get(node);
/** The group a single setting's own address is part of: /ch/09/eq/1/g is part of ch/09/eq/1. */
export const groupAround = (address: string): Group | undefined =>
  GROUP_BY_NODE.get(address.slice(1, address.lastIndexOf("/")));

/** Sent to this address with a group's name, the board hands the group over. It is a question. */
export const HAND_OVER = "/node";
/** Sent to this address, a group's name and its line are taken by the board. It is a change. */
export const TAKE = "/";
/** The board answers a hand-over under this address, which has no slash. */
export const HANDED = "node";
export const handOver = (g: Group): Arg[] => [text(g.node)];
export const take = (g: Group, line: string): Arg[] => [text(`${g.node} ${line}`)];

/**
 * The longest line passed on. A strip's longest is a little over sixty characters. An effect's settings are
 * up to 64 values in one line.
 */
const LONGEST_LINE = 200, LONGEST_EFFECT_LINE = 800;

/**
 * What the board handed over: which group, and its line as the board wrote it. Its answer is the group's
 * name with a slash in front, a space, the line, and the end of a line. Undefined for anything else.
 */
export function handedIn(args: Arg[]): { group: Group; line: string } | undefined {
  if (args.length !== 1 || args[0].type !== "s") return undefined;
  const said = args[0].value.replace(/\n$/, "");
  const space = said.indexOf(" ");
  const group = said.startsWith("/")
    ? GROUP_BY_NODE.get(said.slice(1, space < 0 ? undefined : space))
    : undefined;
  const line = space < 0 ? "" : said.slice(space + 1);
  // Plain printable text and nothing else. A line is shown to people and may be sent back to the board.
  const longest = group?.effect ? LONGEST_EFFECT_LINE : LONGEST_LINE;
  return group && line.length <= longest && /^[\x20-\x7e]*$/.test(line) ? { group, line } : undefined;
}

/**
 * A line this driver will send to the board: the letters, digits and signs the board writes its own lines
 * with, and nothing that could end the line early or start another.
 */
export const writable = (line: string): boolean =>
  /^[A-Za-z0-9 +.%-]{1,160}$/.test(line) && line === line.trim();

// --- Preamps ---

/**
 * A preamp belongs to a socket, not to an input, and the board says which preamp feeds each of its first 40
 * inputs: the channels and the aux inputs. An effect return has none.
 */
export const FED = CHANNELS + AUX;
export const PREAMPS = 128;
/** Gain in dB, in steps of half a dB. */
export const GAIN = { min: -12, max: 60 };
const GAIN_STEPS = 145;

/** Where the board says which preamp feeds an input. The answer is its number, or -1 for none. */
export const fedAt = (input: number): string => `/-ha/${two(input - 1)}/index`;
const three = (n: number) => String(n).padStart(3, "0");
export const gainAt = (preamp: number): string => `/headamp/${three(preamp)}/gain`;
export const phantomAt = (preamp: number): string => `/headamp/${three(preamp)}/phantom`;
export const gainKey = (input: number): string => `console/input/${input}/preamp/gain`;
export const phantomKey = (input: number): string => `console/input/${input}/preamp/phantom`;

/** Which input an address that says what feeds it is about. */
export function fedInput(address: string): number | undefined {
  const m = /^\/-ha\/(\d\d)\/index$/.exec(address);
  const input = m ? Number(m[1]) + 1 : 0;
  return input >= 1 && input <= FED ? input : undefined;
}
/** Which preamp, and which of its two settings, an address is. */
export function preampAt(address: string): { preamp: number; what: "gain" | "phantom" } | undefined {
  const m = /^\/headamp\/(\d\d\d)\/(gain|phantom)$/.exec(address);
  return m && Number(m[1]) < PREAMPS ? { preamp: Number(m[1]), what: m[2] as "gain" | "phantom" } : undefined;
}
/** The preamp an answer names, or undefined for none and for anything that is not an answer. */
export function fedIn(args: Arg[]): number | undefined {
  const n = args.length === 1 ? number(args[0]) : undefined;
  return n !== undefined && Number.isInteger(n) && n >= 0 && n < PREAMPS ? n : undefined;
}
const half = (n: number) => Math.round(n * 2) / 2 + 0;
export function gainIn(args: Arg[]): number | undefined {
  const n = args.length === 1 ? number(args[0]) : undefined;
  return n === undefined || n < 0 || n > 1 ? undefined : half(GAIN.min + n * (GAIN.max - GAIN.min));
}
export function phantomIn(args: Arg[]): boolean | undefined {
  const n = args.length === 1 ? number(args[0]) : undefined;
  return n === 0 || n === 1 ? n === 1 : undefined;
}
/** What to send to set a preamp's gain, and what the board should then say it is. */
export function gainOut(db: number): { args: Arg[]; expected: number } {
  const position = (Math.min(GAIN.max, Math.max(GAIN.min, db)) - GAIN.min) / (GAIN.max - GAIN.min);
  const held = stepped(Math.fround(position), GAIN_STEPS);
  return { args: [decimal(position)], expected: half(GAIN.min + held * (GAIN.max - GAIN.min)) };
}

// --- Meters ---

/**
 * A request the board answers twenty times a second for ten seconds, with one of its sets of meters. This
 * driver reads two: the set with every input, bus and matrix, and the set that has the mains.
 */
export const METERS = "/meters";
export const METER_SET = "/meters/0";
export const MAIN_METER_SET = "/meters/2";
export const METER_SETS = [METER_SET, MAIN_METER_SET];
export const meterRequest = (set: string = METER_SET): Arg[] => [text(set)];
/**
 * A meter in dB below full scale. The board has headroom above it, up to 8 times full scale, which is 18 dB.
 * Nothing at all is the bottom of the range.
 */
export const METER = { min: -90, max: 18 };

/**
 * The board's readings in the order it sends them: 32 channels, 8 aux inputs, 8 effect returns, 16 buses and
 * 6 matrices.
 */
const METER_KEYS: string[] = [
  ...Array.from({ length: INPUTS }, (_, i) => `console/input/${i + 1}/meter`),
  ...Array.from({ length: BUSES }, (_, i) => `console/bus/${i + 1}/meter`),
  ...Array.from({ length: MATRICES }, (_, i) => `console/section/mtx/${i + 1}/meter`),
];

/** The readings in a block of bytes from the board, or undefined when it is not one or holds too few. */
function readings(args: Arg[], atLeast: number): DataView | undefined {
  if (args.length !== 1 || args[0].type !== "b") return undefined;
  const bytes = args[0].value;
  if (bytes.length < 4) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getInt32(0, true);
  return count < atLeast || count > 1024 || 4 + count * 4 > bytes.length ? undefined : view;
}
/** A reading, a fraction of full scale, as dB. Undefined for what is not a number at all. */
function dbOf(level: number): number | undefined {
  if (Number.isNaN(level)) return undefined;
  const db = level > 0 ? 20 * Math.log10(level) : METER.min;
  return Math.round(Math.min(METER.max, Math.max(METER.min, db)) * 10) / 10 + 0;
}

/**
 * What the meters read, from the block of bytes the board sends: how many readings, then each as a decimal,
 * all with their least significant byte first. A reading is how loud the signal is as a fraction of full
 * scale. Undefined for anything that is not such a block or holds fewer readings than this driver has meters.
 */
export function metersIn(args: Arg[]): Record<string, number> | undefined {
  const view = readings(args, METER_KEYS.length);
  if (!view) return undefined;
  const out: Record<string, number> = {};
  for (let i = 0; i < METER_KEYS.length; i++) {
    // Not a number at all is nothing this driver can show.
    const db = dbOf(view.getFloat32(4 + i * 4, true));
    if (db === undefined) return undefined;
    out[METER_KEYS[i]] = db;
  }
  return out;
}

/**
 * Where the mains are in the board's second set of meters: after 16 buses and 6 matrices come the left and
 * the right of the stereo main, then the mono one. The rest of the set is how hard each compressor is
 * working, which this driver does not read.
 */
const MAIN_LEFT = BUSES + MATRICES, MAIN_RIGHT = MAIN_LEFT + 1, MAIN_MONO = MAIN_LEFT + 2;

/**
 * What the mains read, from that set. The stereo main is one section with one meter, so it reads the louder
 * of its two sides: what matters about a main is whether either side is too much.
 */
export function mainMetersIn(args: Arg[]): Record<string, number> | undefined {
  const view = readings(args, MAIN_MONO + 1);
  if (!view) return undefined;
  const at = (i: number) => dbOf(view.getFloat32(4 + i * 4, true));
  const left = at(MAIN_LEFT), right = at(MAIN_RIGHT), mono = at(MAIN_MONO);
  if (left === undefined || right === undefined || mono === undefined) return undefined;
  return {
    "console/section/main/st/meter": Math.max(left, right),
    "console/section/main/m/meter": mono,
  };
}
