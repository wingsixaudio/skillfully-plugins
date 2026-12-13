// The board's meters.
//
// OSC on this board carries no meters. They are asked for over the board's own connection, TCP port 2222, on
// the channel it keeps for meter requests. The board then sends the readings as datagrams, to a port the
// request names, for five seconds after it was last asked.
//
// Everything here is written from the protocol document. None of it has been tried on a real board. This
// file holds what is said and how the answer is read. The two network connections are opened in main.ts.

import { AUX, BUSES, CHANNELS, SECTIONS } from "./wing.ts";

/** The board's own connection. */
export const NATIVE_PORT = 2222;

// On that connection one byte is kept apart: followed by D0 to DD it chooses a channel, and anything else
// after it is data. So where data itself holds that byte followed by one in D0 to DE, a DE is put between.
const ESCAPE = 0xdf, STUFFING = 0xde;
/** The channel for meter requests. */
const TO_METERS = [ESCAPE, 0xd3];
// What a meter request is made of.
const PORT = 0xd3, REPORT = 0xd4, BEGIN = 0xdc, END = 0xde;
/** The board's sorts of strip that send meters, by the byte that asks for each. */
const SORT = { channel: 0xa0, aux: 0xa1, bus: 0xa2, main: 0xa3, matrix: 0xa4 };
/**
 * Each of those sends eight readings: what comes in, left and right, what goes out, left and right, and four
 * of its gate and its dynamics.
 */
const READINGS = 8, IN = 0, OUT = 2;

/**
 * A meter in dB. The board sends each reading as a whole number of 256ths of a dB. The document does not say
 * how low or how high one goes, so a reading is held to the range the hub draws for another board: nothing at
 * all is the bottom, and the top leaves room above full scale.
 */
export const METER = { min: -90, max: 18 };

interface Asked {
  sort: number;
  /** Which one, from 0. */
  index: number;
  /** The hub's name for its meter. */
  key: string;
  /** Which of its readings: what comes in, for an input, and what goes out, for everything else. */
  from: number;
}

/** Some meters asked for together, which the board sends back together under one number. */
export interface Collection {
  id: number;
  asked: Asked[];
}

const run = (count: number, sort: number, from: number, key: (n: number) => string): Asked[] =>
  Array.from({ length: count }, (_, index) => ({ sort, index, key: key(index + 1), from }));
const sized = (sort: string) => SECTIONS.find(([s]) => s === sort)![1];

/**
 * Two collections, so that each answer fits in one datagram on any network: the inputs, and everything a mix
 * comes out of. An input's meter is what comes into it, before its fader and its mute. A bus's, a main's and
 * a matrix's is what goes out of it. A DCA has no meter: no sound goes through one.
 */
export const COLLECTIONS: Collection[] = [
  {
    id: 1,
    asked: [
      ...run(CHANNELS, SORT.channel, IN, (n) => `console/input/${n}/meter`),
      ...run(AUX, SORT.aux, IN, (n) => `console/input/${CHANNELS + n}/meter`),
    ],
  },
  {
    id: 2,
    asked: [
      ...run(BUSES, SORT.bus, OUT, (n) => `console/bus/${n}/meter`),
      ...run(sized("main"), SORT.main, OUT, (n) => `console/section/main/${n}/meter`),
      ...run(sized("mtx"), SORT.matrix, OUT, (n) => `console/section/mtx/${n}/meter`),
    ],
  },
];
/** Every meter this driver reports. */
export const METER_KEYS: string[] = COLLECTIONS.flatMap((c) => c.asked.map((a) => a.key));

/** Bytes as the board's connection wants them: on the meter channel, with the byte it keeps apart stuffed. */
export function framed(data: number[]): Uint8Array {
  const out = [...TO_METERS];
  for (let i = 0; i < data.length; i++) {
    out.push(data[i]);
    const next = data[i + 1];
    if (data[i] === ESCAPE && (next === undefined || (next >= 0xd0 && next <= STUFFING))) out.push(STUFFING);
  }
  return Uint8Array.from(out);
}

const long = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];

/** Where the board is to send its meters: a port on this computer. Said once on each connection. */
export const sendTo = (port: number): Uint8Array => framed([PORT, (port >> 8) & 0xff, port & 0xff]);

/** Ask for a collection. It is a question: it changes nothing on the board. */
export function ask(c: Collection): Uint8Array {
  const data = [REPORT, ...long(c.id), BEGIN];
  let sort = -1;
  for (const a of c.asked) {
    // The sort is said once, and then each one of it.
    if (a.sort !== sort) data.push(sort = a.sort);
    data.push(a.index);
  }
  return framed([...data, END]);
}

/** Ask to go on being sent a collection. The board stops five seconds after it was last asked. */
export const askAgain = (c: Collection): Uint8Array => framed([REPORT, ...long(c.id)]);

const tenth = (db: number) => Math.round(Math.min(METER.max, Math.max(METER.min, db)) * 10) / 10 + 0;

/**
 * What a datagram from the board says its meters read: the number of the collection, then every reading it
 * was asked for, in the order asked, each as two bytes. A stereo strip's meter is the louder of its two
 * sides. `unread` is for a datagram that carries one of this driver's numbers and is not the length that
 * collection should be: the board does not send meters the way the document says. Undefined for anything
 * else: nothing from the network is taken on trust.
 */
export function readingsIn(
  datagram: Uint8Array,
): { id: number; values: Record<string, number> } | { id: number; unread: number } | undefined {
  if (datagram.length < 4) return undefined;
  const view = new DataView(datagram.buffer, datagram.byteOffset, datagram.byteLength);
  const id = view.getUint32(0);
  const c = COLLECTIONS.find((x) => x.id === id);
  if (!c) return undefined;
  if (datagram.length !== 4 + c.asked.length * READINGS * 2) return { id, unread: datagram.length };
  const values: Record<string, number> = {};
  c.asked.forEach((a, i) => {
    const at = 4 + (i * READINGS + a.from) * 2;
    values[a.key] = tenth(Math.max(view.getInt16(at), view.getInt16(at + 2)) / 256);
  });
  return { id, values };
}

export interface MeterTuning {
  /** How often the board is asked to go on sending. It stops after five seconds. */
  againMs: number;
  /** The least time between two lots of readings passed on. The hub wants about twenty a second at most. */
  paceMs: number;
  /** A collection not heard from for this long is left out, so nothing old is passed on as now. */
  staleMs: number;
}
const TUNING: MeterTuning = { againMs: 2000, paceMs: 50, staleMs: 1500 };

/** Who is told what the meters read, and when the board sends something that is not understood. */
export interface MeterHears {
  meters(values: Record<string, number>): void;
  event(name: string, data?: Record<string, unknown>): void;
}

/**
 * The conversation about meters. It is handed a way to send on the board's connection and is told when that
 * connection opens and shuts, and of every datagram that arrives. It never changes anything on the board.
 */
export class Meters {
  readonly #send: (bytes: Uint8Array) => void;
  readonly #hears: MeterHears;
  readonly #tuning: MeterTuning;
  #again: ReturnType<typeof setInterval> | undefined;
  /** What each collection last read, and when. */
  readonly #last = new Map<number, { values: Record<string, number>; at: number }>();
  #passedOn = 0;
  /** Said once for each connection, not for every datagram. */
  #saidUnread = false;

  constructor(
    send: (bytes: Uint8Array) => void,
    hears: MeterHears,
    tuning: Partial<MeterTuning> = {},
  ) {
    this.#send = send;
    this.#hears = hears;
    this.#tuning = { ...TUNING, ...tuning };
  }

  /** The connection is open. Say where the meters are to go, ask for them, and keep asking. */
  open(port: number): void {
    this.shut();
    this.#send(sendTo(port));
    for (const c of COLLECTIONS) this.#send(ask(c));
    this.#again = setInterval(() => {
      for (const c of COLLECTIONS) this.#send(askAgain(c));
    }, this.#tuning.againMs);
  }

  /** The connection is gone, or the driver is stopping. */
  shut(): void {
    if (this.#again !== undefined) clearInterval(this.#again);
    this.#again = undefined;
    this.#last.clear();
    this.#saidUnread = false;
  }

  /** A datagram arrived at the port the board was told. */
  receive(datagram: Uint8Array, now = Date.now()): void {
    if (this.#again === undefined) return;
    const read = readingsIn(datagram);
    if (!read) return;
    if ("unread" in read) {
      if (!this.#saidUnread) {
        this.#hears.event("console.meters.unread", { collection: read.id, bytes: read.unread });
      }
      this.#saidUnread = true;
      return;
    }
    this.#last.set(read.id, { values: read.values, at: now });
    if (now - this.#passedOn < this.#tuning.paceMs) return;
    this.#passedOn = now;
    // Every meter there is a fresh reading of, each time: the hub takes one it is not sent to have stopped.
    const all: Record<string, number> = {};
    for (const { values, at } of this.#last.values()) {
      if (now - at <= this.#tuning.staleMs) Object.assign(all, values);
    }
    this.#hears.meters(all);
  }
}
