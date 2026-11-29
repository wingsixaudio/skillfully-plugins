// The conversation with the board: ask for every value, keep what it answers, notice when it stops
// answering, and set a value only when the hub has been put in Act.
//
// This file does not open a network connection. It is handed a way to send a datagram and is told when one
// arrives, so the tests can put a pretend board on the other end with no network at all.

import { type Arg, decode, encode } from "./osc.ts";
import type { CommandError, HealthStatus, Mode, Sets, Value, Values } from "./sdk.ts";
import { type Identity, identityIn, type Place, placeAt, placeOf, PLACES, toSet, valueIn } from "./wing.ts";

/** How fast and how patiently the board is talked to. */
export interface Pace {
  /** How many questions may be waiting for an answer at once. The board's own speed sets the rest. */
  atOnce: number;
  /** How long to wait for one answer. */
  answerMs: number;
  /** How many times one question is asked before giving up on it. A datagram can be lost. */
  tries: number;
  /** How often the board is asked whether it is there. Also how often a subscription is renewed. */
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
  readEvery: 6,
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

export class Wing {
  /** False in Listen. While it is false, nothing that carries a value is sent: see #send. */
  writes = false;
  /** Take the board's one OSC subscription, to hear changes as they happen. */
  subscribe = false;
  identity: Identity | undefined;

  readonly #out: (packet: Uint8Array) => void;
  readonly #pace: Pace;
  readonly #hears: Hears;
  readonly #held = new Map<string, Value>(PLACES.map((p) => [p.key, p.unread]));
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

  /** Every value, as last heard from the board. A value it has not answered for yet is its "unread" one. */
  values(): Values {
    return Object.fromEntries(this.#held);
  }

  setMode(mode: Mode): void {
    this.writes = mode === "act";
  }

  /**
   * The one place a datagram leaves from. A question has no arguments and changes nothing. Anything with an
   * argument is a change, and in Listen it is not sent, whoever asked for it.
   */
  #send(address: string, args: Arg[] = []): void {
    if (args.length && !this.writes) throw new Error("In Listen, nothing that changes the board is sent.");
    this.#out(encode(address, args));
  }

  /** A datagram arrived from the board. */
  receive(packet: Uint8Array): void {
    if (this.#closed) return;
    const m = decode(packet);
    if (!m) return;
    const place = placeAt(m.address);
    if (place) this.#take(place, m.args);
    const w = this.#waiting.get(m.address);
    if (w) {
      clearTimeout(w.timer);
      this.#waiting.delete(m.address);
      w.settle(m.args);
    }
  }

  /** Keep what the board said about one value, and pass it on if it is news. */
  #take(place: Place, args: Arg[]): Value | undefined {
    const v = valueIn(place, args);
    if (v === undefined) {
      this.#odd.set(place.address, args.map((a) => a.type).join("") || "nothing");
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
    const args = await this.ask("/?");
    return args && identityIn(args);
  }

  /** Read every value once. */
  async readAll(): Promise<Pass> {
    const pass: Pass = { asked: 0, answered: 0, silent: [], odd: [], gone: false };
    // Many unanswered addresses are ones this board does not have, and asking for them again on every
    // reading would keep it busy for nothing. They are asked again when the board is next found.
    if (this.#silent.size <= FEW) this.#silent.clear();
    const todo = PLACES.filter((p) => !this.#silent.has(p.address));
    let quiet = 0;
    await each(todo, this.#pace.atOnce, async (place) => {
      if (pass.gone || this.#closed) return;
      pass.asked++;
      if (await this.ask(place.address)) {
        quiet = 0;
        pass.answered++;
        return;
      }
      this.#silent.add(place.address);
      // A long run of silence is either a board that has gone, or one that does not have these
      // addresses. Asking who is there tells the two apart.
      if (++quiet >= QUIET_RUN) {
        quiet = 0;
        if (!(await this.identify())) pass.gone = true;
      }
    });
    if (pass.gone) this.#silent.clear();
    pass.silent = [...this.#silent];
    pass.odd = [...this.#odd].map(([address, kinds]) => `${address} (${kinds})`);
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

  async #setOne(key: string, wanted: Value): Promise<number | CommandError> {
    const place = placeOf(key);
    if (!place) return { code: "unknown_key", message: `${key} does not exist on this board` };
    if (!place.writable) return { code: "read_only", message: "This cannot be set from here." };
    if (typeof wanted !== "number" || !Number.isFinite(wanted)) {
      return { code: "invalid", message: "This must be a number." };
    }
    if ((place.min !== undefined && wanted < place.min) || (place.max !== undefined && wanted > place.max)) {
      return { code: "out_of_range", message: `This goes from ${place.min} to ${place.max}.` };
    }
    if (!this.writes) return { code: "read_only", message: "This device is in Listen. Nothing was sent." };
    // An answer already on its way would be to the old value. Let it land first.
    await this.#waiting.get(place.address)?.promise;
    const sent = toSet(wanted);
    this.#send(place.address, sent);
    // The board does not answer a set. Ask what it holds now, and report that.
    let back = await this.#read(place);
    if (typeof back === "number" && back !== sent[0].value) {
      // It may have rounded the value, or this may be a late answer from before the set. Asking once
      // more settles which.
      const again = await this.#read(place);
      if (typeof again === "number") back = again;
    }
    return back;
  }

  async #read(place: Place): Promise<number | CommandError> {
    const args = await this.ask(place.address);
    if (!args) return { code: "timeout", message: "The board did not say what it is set to now." };
    const v = this.#take(place, args);
    if (typeof v !== "number") {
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

  /** One beat: is the board there, renew the subscription, and read everything when it is time to. */
  async #round(): Promise<void> {
    if (this.#closed) return;
    // A subscription runs out after ten seconds. It is renewed on every beat, also during a long reading.
    if (this.subscribe && this.identity) this.#send("/*S");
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
        if (this.subscribe) this.#send("/*S");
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
    if (!missing) return this.#say("ok");
    // Said once for each different set of missing values, with a few addresses so someone can look.
    const detail = JSON.stringify([pass.silent, pass.odd]);
    if (detail !== this.#told) {
      this.#told = detail;
      this.#hears.event("console.unread", {
        silent: pass.silent.length,
        notUnderstood: pass.odd.length,
        examples: [...pass.silent, ...pass.odd].slice(0, 8),
      });
    }
    this.#say("degraded", `The board did not answer for ${missing} of ${PLACES.length} values.`);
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
