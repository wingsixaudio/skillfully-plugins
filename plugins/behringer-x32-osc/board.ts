// The conversation with the board: ask it for each value, keep what it answers, notice when it stops
// answering, and set a value only when the hub has been put in Act.
//
// This file does not open a network connection. It is handed a way to send a datagram and is told when one
// arrives, so the tests can put a pretend board on the other end with no network at all. It uses nothing of
// the program it runs in but timers, so it can be moved to another runtime as it is.

import { type Arg, decode, encode } from "./osc.ts";
import type { CommandError, HealthStatus, Mode, Sets, Value, Values } from "./sdk.ts";
import {
  ADDRESSES,
  expected,
  type Identity,
  identityIn,
  type Place,
  placeOf,
  placesAt,
  range,
  toSet,
  unread,
  valueIn,
} from "./x32.ts";

/** How fast and how patiently the board is talked to. */
export interface Pace {
  /** How many questions may be waiting for an answer at once. The board's own speed sets the rest. */
  atOnce: number;
  /** How long to wait for one answer. */
  answerMs: number;
  /** How many times one question is asked before giving up on it. A datagram can be lost. */
  tries: number;
  /** How often the board is asked whether it is there. Also how often hearing its changes is renewed. */
  beatMs: number;
  /** Every value is read again after this many beats when changes are not being heard as they happen. */
  readEvery: number;
  /** The same, when the board is telling us about changes itself. A lost datagram is caught here. */
  readEverySubscribed: number;
  /** Changes are passed on together, at most this often. */
  tellMs: number;
}

export const USUAL: Pace = {
  atOnce: 8,
  answerMs: 300,
  tries: 2,
  beatMs: 5000,
  readEvery: 12,
  readEverySubscribed: 60,
  tellMs: 100,
};

export interface Hears {
  changed(values: Values): void;
  health(status: HealthStatus, reason?: string): void;
  event(name: string, data?: Record<string, unknown>): void;
}

/** How one reading of the whole board went. */
export interface Pass {
  asked: number;
  answered: number;
  /** Addresses the board said nothing about. */
  silent: string[];
  /** Addresses it answered in a way this driver does not understand, with the kinds of what it sent. */
  odd: string[];
  /** The board stopped answering part way through. */
  gone: boolean;
}

type Timer = ReturnType<typeof setTimeout>;

const LISTEN: CommandError = { code: "read_only", message: "This device is in Listen. Nothing was sent." };

/** Sent with nothing after it, this asks the board to tell us of changes for the next ten seconds. */
export const HEAR = "/xremote";
/** Sent with nothing after it, this asks the board who it is. */
export const WHO = "/xinfo";

/** After this many questions in a row with no answer, the board is asked whether it is still there. */
const QUIET_RUN = 16;
/** Up to this many unanswered addresses are tried again on every reading: a few can be bad luck. */
const FEW = 32;

/** Do one thing for each item, with at most `atOnce` of them under way. */
async function each<T>(items: T[], atOnce: number, fn: (item: T) => Promise<unknown>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.max(1, atOnce) }, worker));
}

export class X32 {
  /** False in Listen. While it is false, nothing that carries a value is sent: see #send. */
  writes = false;
  /** Ask the board to tell us of changes as they happen. */
  subscribe = true;
  identity: Identity | undefined;

  readonly #out: (packet: Uint8Array) => void;
  readonly #pace: Pace;
  readonly #hears: Hears;
  readonly #held = new Map<string, Value>(Object.entries(unread()) as [string, Value][]);
  /** Questions waiting for an answer, by address. */
  readonly #waiting = new Map<
    string,
    {
      promise: Promise<Arg[] | undefined>;
      settle: (args: Arg[] | undefined) => void;
      timer: Timer | undefined;
    }
  >();
  /** Addresses the board has not answered since it was last found. They are not asked again until then. */
  readonly #silent = new Set<string>();
  readonly #odd = new Map<string, string>();
  #pending: Values = {};
  #telling: Timer | undefined;
  #beat: Timer | undefined;
  #beats = 0;
  #missed = 0;
  #reading = false;
  #readOnce = false;
  #closed = false;
  #told = "";

  constructor(out: (packet: Uint8Array) => void, hears: Hears, pace: Partial<Pace> = {}) {
    this.#out = out;
    this.#hears = hears;
    this.#pace = { ...USUAL, ...pace };
  }

  /** Every value, as last heard from the board. One it has not answered for yet is its "unread" one. */
  values(): Values {
    return Object.fromEntries(this.#held);
  }

  setMode(mode: Mode): void {
    this.writes = mode === "act";
  }

  /**
   * The one place a datagram leaves from. A question changes nothing on the board: it is an address with
   * nothing after it. Anything with an argument is a change, and in Listen it is not sent, whoever asked
   * for it.
   */
  #send(address: string, args: Arg[] = []): void {
    if (args.length > 0 && !this.writes) {
      throw new Error("In Listen, nothing that changes the board is sent.");
    }
    this.#out(encode(address, args));
  }

  /** A datagram arrived from the board: an answer, or a change it is telling us of. Both look the same. */
  receive(packet: Uint8Array): void {
    if (this.#closed) return;
    const m = decode(packet);
    if (!m) return;
    const sent = m.args.map((a) => a.type).join("") || "nothing";
    for (const place of placesAt(m.address)) this.#take(place, valueIn(place, m.args), sent);
    const w = this.#waiting.get(m.address);
    if (w) {
      clearTimeout(w.timer);
      this.#waiting.delete(m.address);
      w.settle(m.args);
    }
  }

  /** Keep what the board said about one value, and pass it on if it is news. */
  #take(place: Place, v: Value | undefined, sent: string): Value | undefined {
    if (v === undefined) {
      this.#odd.set(place.address, sent);
      return undefined;
    }
    this.#odd.delete(place.address);
    if (this.#held.get(place.key) !== v) {
      this.#held.set(place.key, v);
      this.#pending[place.key] = v;
      this.#telling ??= setTimeout(() => this.#tell(), this.#pace.tellMs);
    }
    return v;
  }

  #tell(): void {
    clearTimeout(this.#telling);
    this.#telling = undefined;
    const values = this.#pending;
    this.#pending = {};
    if (Object.keys(values).length) this.#hears.changed(values);
  }

  /** Ask the board one question. Undefined when it does not answer. */
  ask(address: string): Promise<Arg[] | undefined> {
    if (this.#closed) return Promise.resolve(undefined);
    const flying = this.#waiting.get(address);
    if (flying) return flying.promise;
    let settle!: (args: Arg[] | undefined) => void;
    const promise = new Promise<Arg[] | undefined>((r) => (settle = r));
    let left = this.#pace.tries;
    const entry: { promise: typeof promise; settle: typeof settle; timer: Timer | undefined } = {
      promise,
      settle,
      timer: undefined,
    };
    const attempt = () => {
      left--;
      this.#send(address);
      entry.timer = setTimeout(() => {
        if (left > 0 && !this.#closed) return attempt();
        this.#waiting.delete(address);
        settle(undefined);
      }, this.#pace.answerMs);
    };
    this.#waiting.set(address, entry);
    attempt();
    return promise;
  }

  /** Ask who is there. */
  async identify(): Promise<Identity | undefined> {
    const args = await this.ask(WHO);
    return args && identityIn(args);
  }

  /** Read every value once. */
  async readAll(): Promise<Pass> {
    const pass: Pass = { asked: 0, answered: 0, silent: [], odd: [], gone: false };
    // Many unanswered addresses are ones this board does not have, and asking for them again on every
    // reading would keep it busy for nothing. They are asked again when the board is next found.
    if (this.#silent.size <= FEW) this.#silent.clear();
    let quiet = 0;
    await each(ADDRESSES.filter((a) => !this.#silent.has(a)), this.#pace.atOnce, async (address) => {
      if (pass.gone || this.#closed) return;
      pass.asked++;
      if (await this.ask(address)) {
        quiet = 0;
        pass.answered++;
        return;
      }
      this.#silent.add(address);
      // A long run of silence is either a board that has gone, or one that does not have these addresses.
      // Asking who is there tells the two apart.
      if (++quiet >= QUIET_RUN) {
        quiet = 0;
        if (!(await this.identify())) pass.gone = true;
      }
    });
    if (pass.gone) this.#silent.clear();
    pass.silent = [...this.#silent];
    pass.odd = [...this.#odd].map(([address, why]) => `${address} (${why})`);
    return pass;
  }

  /** Set values on the board, and answer with what it then says each one is. */
  async set(sets: Sets): Promise<{ values: Sets; errors: Record<string, CommandError> }> {
    const out: { values: Sets; errors: Record<string, CommandError> } = { values: {}, errors: {} };
    await each(Object.entries(sets), this.#pace.atOnce, async ([key, wanted]) => {
      const r = await this.#setOne(key, wanted);
      if (typeof r === "object") out.errors[key] = r;
      else out.values[key] = r;
    });
    return out;
  }

  async #setOne(key: string, wanted: Value): Promise<number | boolean | CommandError> {
    const place = placeOf(key);
    if (!place) return { code: "unknown_key", message: `${key} does not exist on this board` };
    if (!place.writable) return { code: "read_only", message: "This cannot be set from here." };
    const within = range(place);
    if (!within) {
      if (typeof wanted !== "boolean") return { code: "invalid", message: "This must be true or false." };
    } else if (typeof wanted !== "number" || !Number.isFinite(wanted)) {
      return { code: "invalid", message: "This must be a number." };
    } else if (wanted < within.min || wanted > within.max) {
      return { code: "out_of_range", message: `This goes from ${within.min} to ${within.max}.` };
    }
    if (!this.writes) return LISTEN;
    // An answer already on its way would be to the old value. Let it land first.
    await this.#waiting.get(place.address)?.promise;
    this.#send(place.address, toSet(place, wanted as number | boolean));
    // The board does not answer a set. Ask what it holds now, and report that.
    let back = await this.#read(place);
    if (typeof back !== "object" && back !== expected(place, wanted as number | boolean)) {
      // This may be a late answer from before the set. Asking once more settles it.
      const again = await this.#read(place);
      if (typeof again !== "object") back = again;
    }
    return back;
  }

  async #read(place: Place): Promise<number | boolean | CommandError> {
    const args = await this.ask(place.address);
    if (!args) return { code: "timeout", message: "The board did not say what it is set to now." };
    const v = this.#take(place, valueIn(place, args), args.map((a) => a.type).join("") || "nothing");
    if (typeof v !== "number" && typeof v !== "boolean") {
      return { code: "internal", message: "The board answered in a way this driver does not understand." };
    }
    return v;
  }

  // --- Keeping up with the board ---

  /** Find the board and read it. Comes back once it has been read, or was not found, or `within` ms pass. */
  async start(within: number): Promise<void> {
    // A beat that goes wrong is a beat missed. The next one still comes.
    const round = () => this.#round().catch(() => {});
    const first = round();
    this.#beat = setInterval(round, this.#pace.beatMs);
    let timer: Timer | undefined;
    await Promise.race([first, new Promise((r) => (timer = setTimeout(r, within)))]);
    clearTimeout(timer);
  }

  /** One beat: is the board there, keep hearing its changes, and read everything when it is time to. */
  async #round(): Promise<void> {
    if (this.#closed) return;
    // The board stops telling after ten seconds. It is asked again on every beat, also during a long reading.
    if (this.subscribe && this.identity) this.#send(HEAR);
    if (this.#reading) return;
    this.#reading = true;
    try {
      const who = await this.identify();
      if (this.#closed) return;
      if (!who) {
        // One missed beat can be a lost datagram. Two is a board that is not answering.
        if (++this.#missed >= 2 || !this.identity) this.#lost();
        return;
      }
      this.#missed = 0;
      if (!this.identity) {
        this.identity = who;
        this.#silent.clear();
        this.#readOnce = false;
        this.#hears.event("console.connected", { model: who.model, firmware: who.firmware, name: who.name });
        if (this.subscribe) this.#send(HEAR);
      }
      const every = this.subscribe ? this.#pace.readEverySubscribed : this.#pace.readEvery;
      if (!this.#readOnce || this.#beats % every === 0) {
        if (!this.#readOnce) this.#say("degraded", "Reading the board.");
        const pass = await this.readAll();
        if (this.#closed) return;
        if (pass.gone) return this.#lost();
        this.#readOnce = true;
        this.#tell();
        this.#report(pass);
      }
      this.#beats++;
    } finally {
      this.#reading = false;
    }
  }

  #lost(): void {
    if (this.identity) this.#hears.event("console.disconnected");
    this.identity = undefined;
    this.#beats = 0;
    this.#say("down", "No answer from the board. Check its address, and that it is on the same network.");
  }

  #report(pass: Pass): void {
    const missing = pass.silent.length + pass.odd.length;
    // Said once for each different set of missing answers, with a few addresses so someone can look.
    const detail = JSON.stringify([pass.silent, pass.odd]);
    if (detail !== this.#told && missing) {
      this.#hears.event("console.unread", {
        silent: pass.silent.length,
        notUnderstood: pass.odd.length,
        examples: [...pass.silent, ...pass.odd].slice(0, 8),
      });
    }
    this.#told = detail;
    if (!missing) return this.#say("ok");
    this.#say(
      "degraded",
      `${missing} answers from the board are missing or not understood. The log names them.`,
    );
  }

  #status = "";
  #say(status: HealthStatus, reason?: string): void {
    const now = `${status} ${reason ?? ""}`;
    if (now === this.#status) return;
    this.#status = now;
    this.#hears.health(status, reason);
  }

  close(): void {
    this.#closed = true;
    clearInterval(this.#beat);
    clearTimeout(this.#telling);
    for (const w of this.#waiting.values()) {
      clearTimeout(w.timer);
      w.settle(undefined);
    }
    this.#waiting.clear();
  }
}
