// What a WING is, as far as this driver reads it: where each value the hub knows lives on the board, and how
// the board writes its answers. Addresses and ranges are from Patrick-Gilles Maillot's "WING Remote
// Protocols" (firmware 3.0.5). Value names on the hub's side come from the platform's capabilities/console.json.
//
// To read more of the board, add a row to FIELDS. Nothing else in this file names a setting.

import { type Arg, decimal } from "./osc.ts";
import type { Value, Values } from "./sdk.ts";

/** The board listens for OSC on this UDP port and answers to wherever the question came from. */
export const PORT = 2223;

/** 40 channels and 8 aux inputs are the hub's inputs 1 to 48, in that order. Buses are 1 to 16. */
export const CHANNELS = 40, AUX = 8, INPUTS = CHANNELS + AUX, BUSES = 16;

/** A send level in dB. The board writes its lowest level as -oo and holds it as -144. */
export const LEVEL = { min: -144, max: 10 };

interface Field {
  /** The end of the hub's key, after console/input/<n>/. */
  key: string;
  /** The end of the board's address, after /ch/<n> or /aux/<n>. */
  at: string;
  kind: "text" | "number";
  /** One for each bus. */
  perBus?: boolean;
  writable?: boolean;
  min?: number;
  max?: number;
  /** What the hub is told before the board has answered. */
  unread: Value;
}

const FIELDS: Field[] = [
  { key: "name", at: "/name", kind: "text", unread: "" },
  {
    key: "bus/{bus}/level",
    at: "/send/{bus}/lvl",
    kind: "number",
    perBus: true,
    writable: true,
    ...LEVEL,
    unread: LEVEL.min,
  },
  {
    key: "bus/{bus}/pan",
    at: "/send/{bus}/pan",
    kind: "number",
    perBus: true,
    writable: true,
    min: -100,
    max: 100,
    unread: 0,
  },
];

/** One value: its name on the hub and its address on the board. */
export interface Place {
  key: string;
  address: string;
  kind: "text" | "number";
  writable: boolean;
  min?: number;
  max?: number;
  unread: Value;
}

/** The board's own path to one of the hub's inputs. */
export function strip(input: number): string {
  return input <= CHANNELS ? `/ch/${input}` : `/aux/${input - CHANNELS}`;
}

/** Every value this driver reads, in the order it asks for them: one input at a time. */
export const PLACES: Place[] = [];
for (let input = 1; input <= INPUTS; input++) {
  for (const f of FIELDS) {
    for (let bus = 1; bus <= (f.perBus ? BUSES : 1); bus++) {
      PLACES.push({
        key: `console/input/${input}/${f.key.replace("{bus}", String(bus))}`,
        address: strip(input) + f.at.replace("{bus}", String(bus)),
        kind: f.kind,
        writable: !!f.writable,
        ...(f.min === undefined ? {} : { min: f.min }),
        ...(f.max === undefined ? {} : { max: f.max }),
        unread: f.unread,
      });
    }
  }
}

/** What the hub is told about every value before the board has answered for it. */
export const unread = (): Values => Object.fromEntries(PLACES.map((p) => [p.key, p.unread]));

const BY_KEY = new Map(PLACES.map((p) => [p.key, p]));
const BY_ADDRESS = new Map(PLACES.map((p) => [p.address, p]));

export const placeOf = (key: string): Place | undefined => BY_KEY.get(key);
export const placeAt = (address: string): Place | undefined => BY_ADDRESS.get(address);

/** Two decimals: enough for anything the board shows, and it drops the noise of a 32-bit decimal. */
const tidy = (n: number) => Math.round(n * 100) / 100;

/**
 * What the board said a value is. Its answer to a question is three arguments, the value as the board
 * would show it, then as a position from 0 to 1, then as the number itself. A change it reports to a
 * subscriber is the number alone. Either way the number itself comes last. Undefined when the answer is not
 * one this driver understands, or is outside what the setting can be: nothing from the network is taken on
 * trust.
 */
export function valueIn(place: Place, args: Arg[]): Value | undefined {
  if (!args.length) return undefined;
  if (place.kind === "text") {
    const only = args[0];
    // Names on the board are at most 16 characters. Anything much longer is not a name.
    return only.type === "s" && only.value.length <= 64 ? only.value : undefined;
  }
  const last = args[args.length - 1];
  let n: number;
  if (last.type === "s") {
    const shown = last.value.trim();
    if (!shown) return undefined;
    n = shown === "-oo" ? LEVEL.min : Number(shown);
  } else {
    n = last.value;
  }
  if (!Number.isFinite(n)) return undefined;
  n = tidy(n);
  if ((place.min !== undefined && n < place.min) || (place.max !== undefined && n > place.max)) {
    return undefined;
  }
  return n;
}

/** What to send to set a number: the number itself, as a decimal. */
export function toSet(value: number): Arg[] {
  return [decimal(tidy(value))];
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
