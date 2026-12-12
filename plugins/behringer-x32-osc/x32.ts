// What an X32 is, as far as this driver reads it: where the values the hub has shared names for live on the
// board, and how the board writes each one. Value names on the hub's side come from the platform's
// capabilities/console.json.
//
// Every address here, what kind of value it holds and how many steps a fader has were checked against the
// command tables Patrick-Gilles Maillot publishes with his X32 tools (github.com/pmaillot/X32-Behringer). He
// also wrote the "Unofficial X32/M32 OSC Remote Protocol" document. This driver was written without it.
//
// A value the hub has a shared name for is a row of SHARED. Nothing else of the board is named in this file.

import { type Arg, decimal, whole } from "./osc.ts";
import type { Value, Values } from "./sdk.ts";

/** The board listens for OSC on this UDP port and answers to wherever the question came from. */
export const PORT = 10023;

/**
 * 32 channels, 8 aux inputs and 8 effect returns are the hub's inputs 1 to 48, in that order. Buses are 1 to
 * 16. Every model of the board has the same ones, whatever sockets and faders it has.
 */
export const CHANNELS = 32, AUX = 8, RETURNS = 8, INPUTS = CHANNELS + AUX + RETURNS, BUSES = 16;

/** A level in dB. The board writes its lowest level as -oo, and that is the bottom of its fader: -90. */
export const LEVEL = { min: -90, max: 10 };

/**
 * How the board holds one kind of value, and so how it is read and written.
 *   name    text
 *   level   a position from 0 to 1 along a fader, in a fixed number of steps
 *   pan     a position from 0 (left) to 1 (right), in steps
 *   on      a whole number: 1 is on
 *   mute    the board keeps the opposite, "on": 1 is not muted
 */
type Kind = "name" | "level" | "pan" | "on" | "mute";

interface Shared {
  /** What it is a setting of. */
  of: "input" | "bus";
  /** The end of the hub's key, after console/input/<n>/ or console/bus/<n>/. */
  key: string;
  /** Where it lives on the board, from the input or bus down. */
  at: string;
  kind: Kind;
  /** One for each bus. */
  perBus?: boolean;
  /** How many positions the board has for it. A fader has more than a send. */
  steps?: number;
}

const SHARED: Shared[] = [
  { of: "input", key: "name", at: "config/name", kind: "name" },
  { of: "input", key: "mute", at: "mix/on", kind: "mute" },
  { of: "input", key: "fader", at: "mix/fader", kind: "level", steps: 1024 },
  { of: "input", key: "bus/{bus}/level", at: "mix/{bus}/level", kind: "level", perBus: true, steps: 161 },
  // The board has one pan for each pair of buses, kept at the odd one. See panAt.
  { of: "input", key: "bus/{bus}/pan", at: "mix/{pair}/pan", kind: "pan", perBus: true, steps: 101 },
  { of: "input", key: "bus/{bus}/on", at: "mix/{bus}/on", kind: "on", perBus: true },
  { of: "bus", key: "name", at: "config/name", kind: "name" },
  { of: "bus", key: "mute", at: "mix/on", kind: "mute" },
  { of: "bus", key: "fader", at: "mix/fader", kind: "level", steps: 1024 },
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

const UNREAD: Record<Kind, Value> = { name: "", level: LEVEL.min, pan: 0, on: false, mute: false };

/** Every value with a shared name, one input or bus at a time. */
export const PLACES: Place[] = [];
const strips: { of: "input" | "bus"; at: string; base: string }[] = [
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
];
for (const s of strips) {
  for (const f of SHARED) {
    if (f.of !== s.of) continue;
    for (let bus = 1; bus <= (f.perBus ? BUSES : 1); bus++) {
      PLACES.push({
        key: `${s.base}/${f.key.replace("{bus}", String(bus))}`,
        address: `${s.at}/${f.at.replace("{bus}", two(bus)).replace("{pair}", two(pairOf(bus)))}`,
        kind: f.kind,
        // A name is never set.
        writable: f.kind !== "name",
        steps: f.steps ?? 2,
        unread: UNREAD[f.kind],
      });
    }
  }
}

/** What the hub is told about every value it is promised, before the board has answered for it. */
export const unread = (): Values => Object.fromEntries(PLACES.map((p) => [p.key, p.unread]));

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
 * end to end, steep at the bottom and gentle at the top. The same four lines as in Maillot's tools.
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
  a && a.type !== "s" && Number.isFinite(a.value) ? a.value : undefined;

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
  if (n < 0 || n > 1) return undefined;
  return place.kind === "level" ? dbAt(n) : Math.round(n * 200 - 100);
}

/** What to send to a value's address to set it. */
export function toSet(place: Place, value: number | boolean): Arg[] {
  if (place.kind === "on") return [whole(value ? 1 : 0)];
  if (place.kind === "mute") return [whole(value ? 0 : 1)];
  const position = place.kind === "level" ? positionAt(Number(value)) : (Number(value) + 100) / 200;
  return [decimal(position)];
}

/**
 * What the board should say a value is once it has been set: the nearest of its own steps. An answer that is
 * anything else is either a late answer from before the set, or a board that would not take it.
 */
export function expected(place: Place, value: number | boolean): Value {
  if (place.kind === "on" || place.kind === "mute") return value === true;
  // The position goes to the board as a 32-bit decimal, and that is what the board rounds to a step.
  const sent = Math.fround(place.kind === "level" ? positionAt(Number(value)) : (Number(value) + 100) / 200);
  const position = stepped(sent, place.steps);
  return place.kind === "level" ? dbAt(position) : Math.round(position * 200 - 100);
}

/** The range a value can be set within, where it is a number. */
export function range(place: Place): { min: number; max: number } | undefined {
  if (place.kind === "level") return LEVEL;
  if (place.kind === "pan") return { min: -100, max: 100 };
  return undefined;
}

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
