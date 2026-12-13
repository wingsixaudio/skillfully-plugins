// What a WING is, as far as this driver reads it: where the values the hub has shared names for live on the
// board, how the board hands over a whole input, bus or other section at once, and how it writes its answers. Addresses and formats
// are from Patrick-Gilles Maillot's "WING Remote Protocols" (firmware 3.0.5 and 3.1.3). Value names on the hub's side
// come from the platform's capabilities/console.json.
//
// A setting the hub has a shared name for is a row of SHARED. Every other setting is passed on under the
// board's own name, and nothing in this file names one.

import { type Arg, decimal, text, whole } from "./osc.ts";
import type { Value, Values } from "./sdk.ts";

/** The board listens for OSC on this UDP port and answers to wherever the question came from. */
export const PORT = 2223;

/** 40 channels and 8 aux inputs are the hub's inputs 1 to 48, in that order. Buses are 1 to 16. */
export const CHANNELS = 40, AUX = 8, INPUTS = CHANNELS + AUX, BUSES = 16;

/**
 * What else the board hands over whole, by the board's own word for each sort and how many it has: mains,
 * matrices, DCAs, effects and mute groups. The hub is told of these under the board's names and nothing else.
 */
export const SECTIONS: [sort: string, count: number][] = [
  ["main", 4],
  ["mtx", 8],
  ["dca", 16],
  ["fx", 16],
  ["mgrp", 8],
];

/**
 * What each of the board's sorts of section is, in the words every board shares. The board's own word for a
 * sort stays its name on the hub. This is what a screen, a rule or an agent goes by.
 */
export const KIND: Record<string, string> = {
  main: "main",
  mtx: "matrix",
  dca: "group",
  fx: "effect",
  mgrp: "mute-group",
};
const MAINS = 4, MATRICES = 8;
/** The board's control groups. A strip is put in one with a tag: #D1 to #D16. */
export const DCAS = 16;

/** A level in dB. The board writes its lowest level as -oo and holds it as -144. */
export const LEVEL = { min: -144, max: 10 };

/** The board's word for something, and the hub's word for the same thing. */
type Words = [board: string, hub: string][];
/** Where an input's send is taken: before the fader, after it, or as a group. */
const TAPS: Words = [["PRE", "pre"], ["POST", "post"], ["GRP", "group"]];
/** Where the board has only a switch for it: on is before the fader. */
const PRE: Words = [["0", "post"], ["1", "pre"]];
/** A bus, a main and a matrix are stereo unless their mono switch is on. */
const MONO: Words = [["0", "stereo"], ["1", "mono"]];
/** An input is what its source is. */
const MODE: Words = [["M", "mono"], ["ST", "stereo"], ["M/S", "mid-side"]];
/** Things the board numbers and the hub passes on as the board's own word: the number, written out. */
const numbered = (from: number, to: number): Words =>
  Array.from({ length: to - from + 1 }, (_, i) => [String(from + i), String(from + i)]);
/** A label's color is one of these, and its picture one of these. Not every number is a picture. */
const COLORS = numbered(1, 18), ICONS = numbered(0, 999);

/**
 * The color and the picture on a label. The board may leave either out, so neither is promised: nothing is
 * said of one before the board has.
 */
function labels(on: Shared["on"], sorts?: string[]): Shared[] {
  const one = { on, ...(sorts ? { sorts } : {}), kind: "text" as const, writable: true, loose: true };
  return [
    { ...one, key: "color", at: "col", words: COLORS, unread: "1" },
    { ...one, key: "icon", at: "icon", words: ICONS, unread: "0" },
  ];
}

interface Shared {
  /** What it is a setting of. */
  on: "input" | "bus" | "section";
  /** For a section: which of the board's sorts have it. */
  sorts?: string[];
  /** The end of the hub's key, after console/input/<n>/, console/bus/<n>/ or console/section/<sort>/<n>/. */
  key: string;
  /** The setting's name on the board, from the input down, with dots: as the board writes it in a handover. */
  at: string;
  kind: "text" | "number" | "boolean";
  /** One for each bus. */
  perBus?: boolean;
  /** One for each of this many of something else: {n} in the key and in the name. */
  each?: number;
  /** For text that is one of a few words: the board's word for each, and the hub's. */
  words?: Words;
  /**
   * Reported where the board has it, and not promised: nothing is said of it before the board has, and one
   * the board leaves out is not counted as missing.
   */
  loose?: boolean;
  /** Also passed on among the board's own settings, under the board's name, where it can be set. */
  also?: boolean;
  /** Every input has one, and the board does not hand it over with the input: it is asked for by its address. */
  apart?: boolean;
  writable?: boolean;
  min?: number;
  max?: number;
  /** What the hub is told before the board has answered. */
  unread: Value;
  /**
   * Not every input has one, and the board does not hand it over with the input. It is asked for by its own
   * address, and offered only where the board answers.
   */
  sometimes?: boolean;
}

/** A preamp's gain in dB. The range depends on what kind of socket it is. This is the widest. */
export const GAIN = { min: -3, max: 45.5 };

const SHARED: Shared[] = [
  { on: "input", key: "name", at: "name", kind: "text", writable: true, unread: "" },
  { on: "input", key: "mute", at: "mute", kind: "boolean", writable: true, unread: false },
  { on: "input", key: "fader", at: "fdr", kind: "number", writable: true, ...LEVEL, unread: LEVEL.min },
  ...labels("input"),
  // A bus itself has a name, a mute and a fader, written the same way an input's are.
  { on: "bus", key: "name", at: "name", kind: "text", writable: true, unread: "" },
  { on: "bus", key: "mute", at: "mute", kind: "boolean", writable: true, unread: false },
  { on: "bus", key: "fader", at: "fdr", kind: "number", writable: true, ...LEVEL, unread: LEVEL.min },
  {
    on: "input",
    key: "bus/{bus}/level",
    at: "send.{bus}.lvl",
    kind: "number",
    perBus: true,
    writable: true,
    ...LEVEL,
    unread: LEVEL.min,
  },
  {
    on: "input",
    key: "bus/{bus}/pan",
    at: "send.{bus}.pan",
    kind: "number",
    perBus: true,
    writable: true,
    min: -100,
    max: 100,
    unread: 0,
  },
  {
    on: "input",
    key: "bus/{bus}/on",
    at: "send.{bus}.on",
    kind: "boolean",
    perBus: true,
    writable: true,
    unread: false,
  },
  {
    on: "input",
    key: "bus/{bus}/tap",
    at: "send.{bus}.mode",
    kind: "text",
    words: TAPS,
    perBus: true,
    writable: true,
    unread: "post",
  },
  // An input is mono, stereo or mid-side as its source is. The board says so at an address of its own, and
  // does not hand it over with the input.
  { on: "input", key: "width", at: "in.set.$mode", kind: "text", words: MODE, unread: "mono", apart: true },
  { on: "bus", key: "width", at: "busmono", kind: "text", words: MONO, also: true, unread: "stereo" },
  // What an input and a bus go to: each main and each matrix, with a switch, a level, and where it is taken.
  ...(["input", "bus"] as const).flatMap((on): Shared[] => [
    ...feeds(on, "main", "main.{n}", MAINS, PRE, "pre"),
    ...feeds(on, "mtx", "send.MX{n}", MATRICES, on === "input" ? TAPS : PRE, on === "input" ? "mode" : "pre"),
  ]),
  // A main goes to each matrix the same way.
  ...feeds("section", "mtx", "send.MX{n}", MATRICES, PRE, "pre").map((f) => ({ ...f, sorts: ["main"] })),
  // A main, a matrix and a DCA have a name, a mute and a fader that mean what an input's do. A mute group
  // has a name and a mute.
  ...strips(["main", "mtx", "dca"], true),
  ...strips(["mgrp"], false),
  // A bus, a main, a matrix and a DCA have a label as an input does. A mute group has none.
  ...labels("bus"),
  ...labels("section", ["main", "mtx", "dca"]),
  {
    on: "section",
    sorts: ["main", "mtx"],
    key: "width",
    at: "busmono",
    kind: "text",
    words: MONO,
    also: true,
    loose: true,
    unread: "stereo",
  },
  // The preamp that feeds the input, where one does. The board keeps these apart from the input's own
  // settings: they are not in what it hands over, and nothing sets them unless it is asked to by name.
  {
    on: "input",
    key: "preamp/gain",
    at: "in.set.$g",
    kind: "number",
    writable: true,
    ...GAIN,
    unread: 0,
    sometimes: true,
  },
  {
    on: "input",
    key: "preamp/phantom",
    at: "in.set.$vph",
    kind: "boolean",
    writable: true,
    unread: false,
    sometimes: true,
  },
];

/** What goes from a strip into each of some mixes: a switch, a level, and where it is taken. */
function feeds(
  on: Shared["on"],
  sort: string,
  at: string,
  each: number,
  words: Words,
  tap: string,
): Shared[] {
  const to = `to/${sort}/{n}`;
  const one = { on, each, loose: true, writable: true };
  return [
    { ...one, key: `${to}/on`, at: `${at}.on`, kind: "boolean", unread: false },
    { ...one, key: `${to}/level`, at: `${at}.lvl`, kind: "number", ...LEVEL, unread: LEVEL.min },
    { ...one, key: `${to}/tap`, at: `${at}.${tap}`, kind: "text", words, unread: "post" },
  ];
}

/** The name and mute a section has itself, and its fader where it has one. */
function strips(sorts: string[], fader: boolean): Shared[] {
  const one = { on: "section" as const, sorts, loose: true };
  return [
    { ...one, key: "name", at: "name", kind: "text", writable: true, unread: "" },
    { ...one, key: "mute", at: "mute", kind: "boolean", writable: true, unread: false },
    ...(fader
      ? [{
        ...one,
        key: "fader",
        at: "fdr",
        kind: "number" as const,
        writable: true,
        ...LEVEL,
        unread: LEVEL.min,
      }]
      : []),
  ];
}

/**
 * Something the board hands over whole: one of the hub's inputs, a bus, or another section of the board.
 */
export interface Strip {
  /** Its own address on the board: /ch/9, /bus/3, /fx/2 */
  at: string;
  sort: "input" | "bus" | "section";
  /** The start of the hub's names for what is in it: console/input/9, console/bus/3, console/section/fx/2 */
  base: string;
  /** The group its settings go in when the board gives them none. */
  loose: string;
}

/** One value with a shared name: its name on the hub and where it lives on the board. */
export interface Place {
  key: string;
  /** The address of the input or bus it belongs to: /ch/9 */
  strip: string;
  /** Its name within that, as the board writes it in a handover: send.3.lvl */
  within: string;
  /** Its own OSC address: /ch/9/send/3/lvl */
  address: string;
  kind: "text" | "number" | "boolean";
  writable: boolean;
  min?: number;
  max?: number;
  unread: Value;
  sometimes: boolean;
  /** For text that is one of a few words: the board's word for each, and the hub's. */
  words?: Words;
  loose: boolean;
  /** Not in what the board hands over: asked for at its own address. */
  apart: boolean;
}

/** The board's own address of one of the hub's inputs. */
export function strip(input: number): string {
  return input <= CHANNELS ? `/ch/${input}` : `/aux/${input - CHANNELS}`;
}

/** The group that settings directly on an input or a bus go in, since the board gives them none. */
export const LOOSE = "strip";

/** Everything the board hands over whole: the inputs, then the buses, then its other sections. */
export const STRIPS: Strip[] = [
  ...Array.from({ length: INPUTS }, (_, i): Strip => ({
    at: strip(i + 1),
    sort: "input",
    base: `console/input/${i + 1}`,
    loose: LOOSE,
  })),
  ...Array.from({ length: BUSES }, (_, i): Strip => ({
    at: `/bus/${i + 1}`,
    sort: "bus",
    base: `console/bus/${i + 1}`,
    loose: LOOSE,
  })),
  // A section's loose settings go under the board's word for what it is: fx/3/fx/mdl, dca/1/dca/fdr.
  ...SECTIONS.flatMap(([sort, count]) =>
    Array.from({ length: count }, (_, i): Strip => ({
      at: `/${sort}/${i + 1}`,
      sort: "section",
      base: `console/section/${sort}/${i + 1}`,
      loose: sort,
    }))
  ),
];
const BY_AT = new Map(STRIPS.map((s) => [s.at, s]));
const BY_BASE = new Map(STRIPS.map((s) => [s.base, s]));

/** Which input, bus or section an address on the board is, or is part of. */
export function stripAt(address: string): Strip | undefined {
  const m = /^(\/[a-z]+\/[1-9][0-9]?)(\/|$)/.exec(address);
  return m ? BY_AT.get(m[1]) : undefined;
}

/** Every value with a shared name, one input or bus at a time. */
export const PLACES: Place[] = [];
/** The board's sort of a section, from its address: /mtx/3 is mtx. */
export const sortOf = (s: Strip) => (s.sort === "section" ? s.at.split("/")[1] : s.sort);
/**
 * The names within each sort of strip that the hub has shared names for, and so are not passed on as the
 * board's own. One that is passed on both ways is not among them.
 */
const WITHIN = new Map<string, Set<string>>();
const BY_STRIP = new Map<string, Place[]>();
for (const s of STRIPS) {
  const taken = WITHIN.get(sortOf(s)) ?? new Set<string>();
  WITHIN.set(sortOf(s), taken);
  const places: Place[] = [];
  BY_STRIP.set(s.at, places);
  for (const f of SHARED) {
    if (f.on !== s.sort || (f.sorts && !f.sorts.includes(sortOf(s)))) continue;
    for (let n = 1; n <= (f.perBus ? BUSES : f.each ?? 1); n++) {
      const fill = (t: string) => t.replace("{bus}", String(n)).replace("{n}", String(n));
      const within = fill(f.at);
      if (!f.also) taken.add(within);
      places.push({
        key: `${s.base}/${fill(f.key)}`,
        strip: s.at,
        within,
        address: `${s.at}/${within.replaceAll(".", "/")}`,
        kind: f.kind,
        writable: !!f.writable,
        ...(f.min === undefined ? {} : { min: f.min }),
        ...(f.max === undefined ? {} : { max: f.max }),
        unread: f.unread,
        sometimes: !!f.sometimes,
        ...(f.words ? { words: f.words } : {}),
        loose: !!f.loose,
        apart: !!f.apart || !!f.sometimes,
      });
    }
  }
  PLACES.push(...places);
}

/** What the hub is told about every value it is promised, before the board has answered for it. */
export const unread = (): Values => ({
  ...Object.fromEntries(PLACES.filter((p) => !p.sometimes && !p.loose).map((p) => [p.key, p.unread])),
  // What feeds each input is not known until the board hands the input over.
  ...Object.fromEntries(Array.from({ length: INPUTS }, (_, i) => [`console/input/${i + 1}/source`, ""])),
});

/** A name on the board is at most this long. A longer one is cut before it is sent. */
export const NAME_MOST = 16;

/**
 * What feeds an input, from what the board hands over with it: the group of sockets or streams its source
 * is in and which one of them, as the board writes both, such as LCL 3. An input can have a second source
 * to fall back on, and a switch for which of the two is in use. Undefined when the board did not say.
 */
export function sourceIn(settings: Map<string, string>): string | undefined {
  const alt = settings.get("in.set.altsrc") === "1";
  const group = settings.get(alt ? "in.conn.altgrp" : "in.conn.grp");
  const which = settings.get(alt ? "in.conn.altin" : "in.conn.in");
  if (group === undefined || which === undefined) return undefined;
  const shown = group === "OFF" ? "OFF" : `${group} ${which}`;
  return /^[\x20-\x7e]{1,24}$/.test(shown) ? shown : undefined;
}

const BY_KEY = new Map(PLACES.map((p) => [p.key, p]));
const BY_ADDRESS = new Map(PLACES.map((p) => [p.address, p]));

export const placeOf = (key: string): Place | undefined => BY_KEY.get(key);
export const placeAt = (address: string): Place | undefined => BY_ADDRESS.get(address);
/** The shared values of one input, bus or section, by its address. */
export const placesOf = (at: string): Place[] => BY_STRIP.get(at) ?? [];

/**
 * Which control groups a strip is in, from the tags the board keeps for it: #D1 to #D16, with whatever else
 * the board or a person wrote beside them. Read only: how the board wants tags written back is not in the
 * document this driver is written from.
 */
export function groupsIn(tags: string): Set<number> {
  const out = new Set<number>();
  for (const m of tags.matchAll(/#D([1-9][0-9]?)(?![0-9])/g)) {
    if (Number(m[1]) <= DCAS) out.add(Number(m[1]));
  }
  return out;
}
/** The sorts of strip that can be in a control group: everything that carries sound. */
export const grouped = (s: Strip): boolean => s.sort !== "section" || ["main", "mtx"].includes(sortOf(s));
/** One of the hub's names for whether a strip is in a control group. */
export const MEMBER =
  /^console\/(?:(?:input|bus)\/[1-9][0-9]?|section\/[a-z]+\/[1-9][0-9]?)\/in\/dca\/[1-9][0-9]?$/;

/** Two decimals: enough for anything the board shows, and it drops the noise of a 32-bit decimal. */
const tidy = (n: number) => Math.round(n * 100) / 100;

/** A number as the board writes one in text: -oo for the bottom of a level, otherwise plain digits. */
function numberIn(shown: string): number | undefined {
  const s = shown.trim();
  if (s === "-oo") return LEVEL.min;
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : undefined;
}

function fits(place: Place, v: Value | undefined): Value | undefined {
  if (v === undefined) return undefined;
  // One of a few words: the hub's word for the board's. A word this driver does not know is not passed on.
  if (place.words) return place.words.find(([board]) => board === String(v))?.[1];
  if (place.kind === "text") return typeof v === "string" && v.length <= 64 ? v : undefined;
  if (place.kind === "boolean") return v === 0 || v === 1 ? v === 1 : undefined;
  if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
  const n = tidy(v);
  return (place.min !== undefined && n < place.min) || (place.max !== undefined && n > place.max)
    ? undefined
    : n;
}

/**
 * What the board said one value is, asked for by its own address. Its answer is the value as it would show
 * it, then as a position from 0 to 1, then the number itself. A change it reports to a subscriber is the
 * number alone. Either way the number itself comes last. Undefined when the answer is not one this driver
 * understands, or is outside what the setting can be: nothing from the network is taken on trust.
 */
export function valueIn(place: Place, args: Arg[]): Value | undefined {
  if (!args.length) return undefined;
  const last = args[args.length - 1];
  // A word comes as text. A switch that stands for one of two words comes as a number, last.
  if (place.words) return fits(place, args[0].type === "s" && args.length === 1 ? args[0].value : last.value);
  if (place.kind === "text") return args[0].type === "s" ? fits(place, args[0].value) : undefined;
  return fits(place, last.type === "s" ? numberIn(last.value) : last.value);
}

/** The same, from the text the board writes for the value when it hands over a whole input. */
export function valueShown(place: Place, shown: string): Value | undefined {
  return fits(place, place.kind === "text" ? shown : numberIn(shown));
}

/** What to send to one value's own address to set it. */
export function toSet(value: number | boolean): Arg[] {
  return typeof value === "boolean" ? [whole(value ? 1 : 0)] : [decimal(tidy(value))];
}

/**
 * The same for a value that is one of a few words: the board's word for it, or the number of the switch that
 * stands for it. Undefined for a word this board has nothing for.
 */
export function wordToSet(place: Place, word: string): Arg[] | undefined {
  const board = place.words?.find(([, hub]) => hub === word)?.[0];
  if (board === undefined) return undefined;
  return /^[0-9]+$/.test(board) ? [whole(Number(board))] : [text(board)];
}

// --- A whole input, bus or section at once ---

/**
 * Sent to the address of an input, a bus or another section, this one word asks the board to hand over every
 * setting of it that the board would keep in a snapshot. It is a question: it changes nothing.
 */
export const HAND_OVER = "*";
export const handOver = (): Arg[] => [text(HAND_OVER)];

const SEGMENT = /^[A-Za-z0-9_$]{1,24}$/;
/** More settings than any input has, and a longer answer than the board can send. */
const MOST_SETTINGS = 2000, LONGEST = 40_000;

/**
 * Read what the board hands over: name=value pairs separated by commas, each name with dots between its
 * parts. A name is written from where the one before it was: plain, it is beside or below it. Each dot in
 * front of it climbs one level first. A value with anything unusual in it is in single quotes.
 *
 *   in.set.inv=0,trim=0.0,.conn.grp=LCL,in=1,..flt.lc=0   is   in.set.inv  in.set.trim  in.conn.grp
 *                                                               in.conn.in  flt.lc
 *
 * The answer is each setting's full name within the input and its value exactly as written. Null for
 * anything that is not wholly of this form: half a handover is not passed on.
 */
export function settingsIn(handed: string): Map<string, string> | null {
  if (handed.length > LONGEST) return null;
  const out = new Map<string, string>();
  let node: string[] = [];
  let at = 0;
  while (at < handed.length) {
    if (handed[at] === ",") {
      at++;
      continue;
    }
    const eq = handed.indexOf("=", at);
    if (eq < 0) return null;
    let name = handed.slice(at, eq);
    let up = 0;
    while (name[up] === ".") up++;
    name = name.slice(up);
    if (up > node.length) return null;
    const parts = name.split(".");
    if (!parts.every((p) => SEGMENT.test(p))) return null;
    const full = [...node.slice(0, node.length - up), ...parts];
    node = full.slice(0, -1);
    at = eq + 1;
    let value: string;
    if (handed[at] === "'") {
      const close = handed.indexOf("'", at + 1);
      if (close < 0) return null;
      value = handed.slice(at + 1, close);
      at = close + 1;
      if (at < handed.length && handed[at] !== ",") return null;
    } else {
      const comma = handed.indexOf(",", at);
      value = handed.slice(at, comma < 0 ? handed.length : comma);
      at = comma < 0 ? handed.length : comma;
    }
    const key = full.join(".");
    if (out.has(key) || out.size >= MOST_SETTINGS) return null;
    out.set(key, value);
  }
  return out.size ? out : null;
}

/** A value this driver will write into a handover: printable, and nothing that would end the value early. */
export const writable = (value: string): boolean => /^[\x20-\x7e]{0,64}$/.test(value) && !/[',=]/.test(value);

/** Settings in the form the board takes them back: the same form it hands them over in. */
export function settingsOut(settings: [name: string, value: string][]): string {
  let node: string[] = [];
  const items: string[] = [];
  for (const [name, value] of settings) {
    const parts = name.split(".");
    if (!parts.every((p) => SEGMENT.test(p)) || name.includes("$") || !writable(value)) {
      throw new Error(`cannot be written: ${name}`);
    }
    let same = 0;
    while (same < node.length && same < parts.length - 1 && node[same] === parts[same]) same++;
    const shown = /^[A-Za-z0-9.+-]*$/.test(value) ? value : `'${value}'`;
    items.push(".".repeat(node.length - same) + parts.slice(same).join(".") + "=" + shown);
    node = parts.slice(0, -1);
  }
  return items.join(",");
}

/**
 * A setting of the board's own, as the hub names it: its first part is its group and the rest its name, so
 * an input's eq.1g is own/eq/1g and its send.3.mode is own/send/3.mode. A bus's are named the same way. In
 * another section every setting is the board's own, and goes straight under the section: fx/3/fx/mdl.
 * Undefined for one the hub has a shared name for.
 */
export function ownKey(strip: Strip, within: string): string | undefined {
  // A name with a $ in it is one of the board's passing or read-only values. The hub has no name for those.
  if (WITHIN.get(sortOf(strip))?.has(within) || within.includes("$")) return undefined;
  const dot = within.indexOf(".");
  const [group, setting] = dot < 0 ? [strip.loose, within] : [within.slice(0, dot), within.slice(dot + 1)];
  // A group the board names the same as the one loose settings go in could not be told from it on the way back.
  if (dot >= 0 && group === strip.loose) return undefined;
  return `${strip.base}/${strip.sort === "section" ? "" : "own/"}${group}/${setting}`;
}

/** The other way: which input, bus or section, and which of the board's settings, one of the hub's keys is. */
export function ownAt(key: string): { strip: Strip; within: string } | undefined {
  const m = /^(console\/(?:input|bus)\/[1-9][0-9]?)\/own\/([A-Za-z0-9_]+)\/([A-Za-z0-9_.]+)$/.exec(key) ??
    /^(console\/section\/[a-z]+\/[1-9][0-9]?)\/([A-Za-z0-9_]+)\/([A-Za-z0-9_.]+)$/.exec(key);
  const strip = m && BY_BASE.get(m[1]);
  if (!m || !strip) return undefined;
  return { strip, within: m[2] === strip.loose ? m[3] : `${m[2]}.${m[3]}` };
}

/** Who answered. The board's serial number is in its answer too and is not kept. */
export interface Identity {
  name: string;
  model: string;
  firmware: string;
}

/**
 * The board's answer to "/?": the word WING, then its address, name, model, serial number and firmware,
 * separated by commas. Undefined when whatever answered is not a WING.
 */
export function identityIn(args: Arg[]): Identity | undefined {
  const parts = args.filter((a) => a.type === "s").map((a) => String(a.value)).join(",").split(",");
  if (parts[0]?.trim() !== "WING") return undefined;
  const short = (s: string | undefined) => (s ?? "").trim().slice(0, 64);
  return { name: short(parts[2]), model: short(parts[3]), firmware: short(parts[5]) };
}
