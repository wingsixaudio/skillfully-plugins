// The conversation with the board: ask it for each value, keep what it answers, notice when it stops
// answering, and set a value only when the hub has been put in Act.
//
// This file does not open a network connection. It is handed a way to send a datagram and is told when one
// arrives, so the tests can put a pretend board on the other end with no network at all. It uses nothing of
// the program it runs in but timers, so it can be moved to another runtime as it is.

import { effectsFor, settingNames } from "./effects.ts";
import { type Arg, decode, encode, whole } from "./osc.ts";
import type { CommandError, HealthStatus, Mode, Sets, Value, Values } from "./sdk.ts";
import {
  ADDRESSES,
  effectGroup,
  effectPart,
  expected,
  FED,
  fedAt,
  fedIn,
  fedInput,
  FEEDS,
  GAIN,
  gainAt,
  gainIn,
  gainKey,
  gainOut,
  type Group,
  groupAround,
  groupAt,
  groupOf,
  GROUPS,
  HAND_OVER,
  HANDED,
  handedIn,
  handOver,
  type Identity,
  identityIn,
  linkedAs,
  MAIN_METER_SET,
  mainMetersIn,
  maskWith,
  METER_SET,
  METER_SETS,
  meterRequest,
  METERS,
  metersIn,
  near,
  otherHalf,
  pairAt,
  pairId,
  PAIRS,
  phantomAt,
  phantomIn,
  phantomKey,
  type Place,
  placeOf,
  placesAt,
  preampAt,
  range,
  sendable,
  SIDES,
  TAKE,
  take,
  tiedIn,
  toSet,
  unread,
  valueIn,
  WHO,
  writable,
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
  /** Told that one setting in a group changed, the group is read again after this long. */
  againMs: number;
}

export const USUAL: Pace = {
  atOnce: 8,
  answerMs: 300,
  tries: 2,
  beatMs: 5000,
  readEvery: 12,
  readEverySubscribed: 60,
  tellMs: 100,
  againMs: 250,
};

export interface Hears {
  changed(values: Values): void;
  /** A value the board had is gone: the hub should be told all of them again. */
  replaced(): void;
  /** What the meters read right now. Passed straight on and kept nowhere. */
  meters(values: Record<string, number>): void;
  health(status: HealthStatus, reason?: string): void;
  event(name: string, data?: Record<string, unknown>): void;
}

/** How one reading of the whole board went. */
export interface Pass {
  asked: number;
  answered: number;
  /** What the board said nothing about. */
  silent: string[];
  /** Addresses it answered in a way this driver does not understand, with the kinds of what it sent. */
  odd: string[];
  /** The board stopped answering part way through. */
  gone: boolean;
}

type Timer = ReturnType<typeof setTimeout>;

const LISTEN: CommandError = { code: "read_only", message: "This device is in Listen. Nothing was sent." };
const NO_ANSWER: CommandError = { code: "timeout", message: "The board did not say what it is set to now." };
const NOT_UNDERSTOOD: CommandError = {
  code: "internal",
  message: "The board answered in a way this driver does not understand.",
};

/** Sent with nothing after it, this asks the board to tell us of changes for the next ten seconds. */
export const HEAR = "/xremote";

/** How long a reading of the mains stands for what they read now. The board sends one every 50 ms. */
const MAINS_FRESH_MS = 500;

/** After this many questions in a row with no answer, the board is asked whether it is still there. */
const QUIET_RUN = 16;
/** Up to this many unanswered questions are tried again on every reading: a few can be bad luck. */
const FEW = 32;

/** What a question is waited for under. A group is asked for at one address they all share. */
const forGroup = (g: Group) => `${HAND_OVER} ${g.node}`;

/** Do one thing for each item, with at most `atOnce` of them under way. */
async function each<T>(items: T[], atOnce: number, fn: (item: T) => Promise<unknown>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.max(1, atOnce) }, worker));
}

export class X32 {
  /** False in Listen. While it is false, nothing that changes the board is sent: see #send. */
  writes = false;
  /** Ask the board to tell us of changes as they happen. */
  subscribe = true;
  /** Ask the board for its meters. */
  metering = true;
  identity: Identity | undefined;

  readonly #out: (packet: Uint8Array) => void;
  readonly #pace: Pace;
  readonly #hears: Hears;
  readonly #held = new Map<string, Value>(Object.entries(unread()) as [string, Value][]);
  /** Questions waiting for an answer, by what they are waited for under. */
  readonly #waiting = new Map<
    string,
    {
      promise: Promise<Arg[] | undefined>;
      settle: (args: Arg[] | undefined) => void;
      timer: Timer | undefined;
    }
  >();
  /** What the board has not answered since it was last found. It is not asked again until then. */
  readonly #silent = new Set<string>();
  readonly #odd = new Map<string, string>();
  /** The pairs of strips the board says are tied as stereo pairs, as it last said. */
  readonly #tied = new Set<string>();
  /** Which preamp feeds each input that has one, as the board last said. */
  readonly #fed = new Map<number, number>();
  /** What the mains' meters last read, and when. They come in a set of their own. */
  #mains: { values: Record<string, number>; at: number } | undefined;
  /** An effect's line of several values, as the board last handed it over: what feeds it, or its settings. */
  readonly #lines = new Map<Group, string>();
  /** The hub's names for the values in such a line, in the line's order. */
  readonly #parts = new Map<Group, string[]>();
  /** Things that are set by reading first and writing after, waiting their turn so that no two cross. */
  readonly #turns = new Map<string, Promise<unknown>>();
  /** Groups to read again because the board said something in them changed. */
  #again = new Set<Group>();
  #againTimer: Timer | undefined;
  #fewer = false;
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
   * The one place a datagram leaves from. A question changes nothing on the board. It is an address with
   * nothing after it, or one of two requests that have to say what they are asking for: a group of settings
   * this driver knows, by name, to be handed over, and one of the two sets of meters it reads. Anything else with
   * something after its address is a change, and in Listen it is not sent, whoever asked for it.
   */
  #send(address: string, args: Arg[] = []): void {
    const named = args.length === 1 && args[0].type === "s" ? args[0].value : undefined;
    const question = args.length === 0 ||
      (address === HAND_OVER && named !== undefined && groupAt(named) !== undefined) ||
      (address === METERS && named !== undefined && METER_SETS.includes(named));
    if (!question && !this.writes) throw new Error("In Listen, nothing that changes the board is sent.");
    this.#out(encode(address, args));
  }

  /** A datagram arrived from the board: an answer, or a change it is telling us of. Both look the same. */
  receive(packet: Uint8Array): void {
    if (this.#closed) return;
    const m = decode(packet, [HANDED]);
    if (!m) return;
    if (m.address === MAIN_METER_SET) {
      // Kept for a moment, and passed on with the next of the larger set: the hub is told of every meter
      // together, twenty times a second, and not in two halves forty times a second.
      const mains = this.metering ? mainMetersIn(m.args) : undefined;
      if (mains) this.#mains = { values: mains, at: Date.now() };
      return;
    }
    if (m.address === METER_SET) {
      const readings = this.metering ? metersIn(m.args) : undefined;
      if (!readings) return;
      // A reading of the mains from a while ago is not what they read now. It is left out.
      const fresh = this.#mains && Date.now() - this.#mains.at < MAINS_FRESH_MS;
      this.#hears.meters(fresh ? { ...readings, ...this.#mains!.values } : readings);
      return;
    }
    let under = m.address;
    if (m.address === HANDED) {
      // A group of settings, handed over whole.
      const handed = handedIn(m.args);
      if (!handed) return;
      this.#handed(handed.group, handed.line);
      under = forGroup(handed.group);
    } else {
      const sent = m.args.map((a) => a.type).join("") || "nothing";
      const places = placesAt(m.address);
      for (const place of places) this.#take(place, valueIn(place, m.args), sent);
      // Whether this is the answer to a question of ours is settled before anything new is asked.
      if (!places.length) this.#other(m.address, m.args, this.#waiting.has(m.address));
    }
    const w = this.#waiting.get(under);
    if (w) {
      clearTimeout(w.timer);
      this.#waiting.delete(under);
      w.settle(m.args);
    }
  }

  /** Something that is not a value with a shared name: a preamp, what feeds an input, or one of its own settings. */
  #other(address: string, args: Arg[], answer: boolean): void {
    const pair = pairAt(address);
    if (pair) {
      // Two strips tied or untied, read at the start or changed at the board since.
      const tied = tiedIn(args);
      if (tied === true) this.#tied.add(pairId(pair.of, pair.first));
      else if (tied === false) this.#tied.delete(pairId(pair.of, pair.first));
      // The hub is told which strip each of the two is tied to, so that a screen or a rule can treat the
      // pair as one thing.
      if (tied !== undefined) {
        for (const [key, value] of Object.entries(linkedAs(pair, tied))) this.#keep(key, value as Value);
      }
      return;
    }
    const preamp = preampAt(address);
    if (preamp) {
      const v = preamp.what === "gain" ? gainIn(args) : phantomIn(args);
      if (v === undefined) return;
      // A preamp can feed more than one input. Each of them is told.
      for (const [input, feeds] of this.#fed) {
        if (feeds === preamp.preamp) {
          this.#keep(preamp.what === "gain" ? gainKey(input) : phantomKey(input), v);
        }
      }
      return;
    }
    const input = fedInput(address);
    // An input has been given another source, unless this is the answer to our own question, which is
    // dealt with by whoever asked. The board has just said what feeds it now, so it is not asked again.
    if (input !== undefined) {
      if (!answer) void this.#fedBy(input, args).then(() => this.#tell());
      return;
    }
    // One setting in a group changed. The board says so with a number. What is kept is the group as the
    // board writes it, so the group is read again.
    const group = groupAround(address);
    if (group && (this.#held.has(group.key) || this.#lines.has(group))) this.#readAgain(group);
  }

  /**
   * A group arrived as the board writes it. A strip's is kept as that one line. An effect slot's are taken
   * apart: which effect is in the slot is one word, and what feeds it and its settings are several values,
   * each told to the hub by itself.
   */
  #handed(group: Group, line: string): void {
    const fx = group.effect;
    if (!fx) return this.#keep(group.key, line);
    if (fx.holds !== "effect") {
      this.#lines.set(group, line);
      return this.#name(group);
    }
    const was = this.#held.get(group.key);
    // Should a board put the word in quotes, it is kept without them.
    const word = /^"[^"]*"$/.test(line) ? line.slice(1, -1) : line;
    if (was === word) return;
    this.#keep(group.key, word);
    const settings = effectGroup(fx.slot, "settings")!;
    // The first time, its settings may have arrived before it did. They can be named now.
    if (was === undefined) return this.#name(settings);
    // Another effect is in the slot. The settings held are the last one's: they are let go of, and the
    // slot's settings are asked for again.
    for (const key of this.#parts.get(settings) ?? []) this.#drop(key);
    this.#parts.delete(settings);
    this.#lines.delete(settings);
    this.#readAgain(settings, true);
  }

  /** The values in an effect's line, in order. The board puts spaces between them, sometimes several. */
  #valuesIn(group: Group): string[] | undefined {
    const line = this.#lines.get(group)?.trim();
    return line === undefined ? undefined : line === "" ? [] : line.split(/ +/);
  }

  /**
   * Tell the hub of each value in an effect's line under a name of its own, and let go of the ones the slot
   * no longer has. What feeds an effect is its two sides. Its settings are named by which effect is in the
   * slot, so they wait until the board has said which.
   */
  #name(group: Group): void {
    const fx = group.effect!;
    const values = this.#valuesIn(group);
    if (!values) return;
    let names: string[];
    if (fx.holds === "sides") {
      if (values.length !== SIDES.length) {
        this.#odd.set(`/${group.node}`, `${values.length} values`);
        return;
      }
      this.#odd.delete(`/${group.node}`);
      names = SIDES;
    } else {
      const effect = this.#held.get(effectGroup(fx.slot, "effect")!.key);
      if (typeof effect !== "string") return;
      names = settingNames(effect, values.length);
    }
    const keys = names.map((name) => `${group.key}/${name}`);
    for (const old of this.#parts.get(group) ?? []) if (!keys.includes(old)) this.#drop(old);
    this.#parts.set(group, keys);
    keys.forEach((key, i) => this.#keep(key, values[i]));
  }

  /** Run one read-then-write after any other of the same thing has finished. */
  #inTurn<T>(what: string, run: () => Promise<T>): Promise<T> {
    const mine = (this.#turns.get(what) ?? Promise.resolve()).then(run, run);
    const done = mine.then(() => {}, () => {});
    this.#turns.set(what, done);
    void done.then(() => {
      if (this.#turns.get(what) === done) this.#turns.delete(what);
    });
    return mine;
  }

  /** Keep what the board said about one value, and pass it on if it is news. */
  #take(place: Place, v: Value | undefined, sent: string): Value | undefined {
    if (v === undefined) {
      this.#odd.set(place.address, sent);
      return undefined;
    }
    this.#odd.delete(place.address);
    this.#keep(place.key, v);
    return v;
  }

  #keep(key: string, v: Value): void {
    if (this.#held.get(key) === v) return;
    this.#held.set(key, v);
    this.#pending[key] = v;
    this.#telling ??= setTimeout(() => this.#tell(), this.#pace.tellMs);
  }

  #drop(key: string): void {
    if (!this.#held.delete(key)) return;
    delete this.#pending[key];
    this.#fewer = true;
    this.#telling ??= setTimeout(() => this.#tell(), this.#pace.tellMs);
  }

  #readAgain(group: Group, now = false): void {
    if (now) return void this.#group(group);
    this.#again.add(group);
    this.#againTimer ??= setTimeout(() => {
      this.#againTimer = undefined;
      const all = [...this.#again];
      this.#again.clear();
      // Which effect is in a slot is asked first: the names of the slot's settings depend on it.
      const first = all.filter((g) => g.effect?.holds === "effect");
      void Promise.all(first.map((g) => this.#group(g))).then(() => {
        for (const g of all) if (!first.includes(g)) void this.#group(g);
      });
    }, this.#pace.againMs);
  }

  #tell(): void {
    clearTimeout(this.#telling);
    this.#telling = undefined;
    const values = this.#pending;
    this.#pending = {};
    // A value is gone, so the hub is told all of them again: one left out of that is one it lets go of.
    if (this.#fewer) {
      this.#fewer = false;
      return this.#hears.replaced();
    }
    if (Object.keys(values).length) this.#hears.changed(values);
  }

  /** Ask the board one question. Undefined when it does not answer. */
  ask(address: string, args: Arg[] = [], under = address): Promise<Arg[] | undefined> {
    if (this.#closed) return Promise.resolve(undefined);
    const flying = this.#waiting.get(under);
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
      this.#send(address, args);
      entry.timer = setTimeout(() => {
        if (left > 0 && !this.#closed) return attempt();
        this.#waiting.delete(under);
        settle(undefined);
      }, this.#pace.answerMs);
    };
    this.#waiting.set(under, entry);
    try {
      attempt();
    } catch (refused) {
      // Not sent at all: there is nothing to wait for.
      this.#waiting.delete(under);
      throw refused;
    }
    return promise;
  }

  /** Ask the board to hand over one group of settings. What it hands over is kept as it arrives. */
  #group(g: Group): Promise<Arg[] | undefined> {
    return this.ask(HAND_OVER, handOver(g), forGroup(g));
  }

  /**
   * Find out which preamp feeds one input, and what that preamp is set to. An input fed by something with no
   * preamp has no gain and no phantom power, and that is an answer, not something missing. False when the
   * board did not say.
   */
  async #preamp(input: number): Promise<boolean> {
    const said = await this.ask(fedAt(input));
    return said ? await this.#fedBy(input, said) : false;
  }

  /** The board has said what feeds one input. Keep that, and read the preamp if it is one. */
  async #fedBy(input: number, said: Arg[]): Promise<boolean> {
    const preamp = fedIn(said);
    if (preamp === undefined) {
      this.#fed.delete(input);
      this.#drop(gainKey(input));
      this.#drop(phantomKey(input));
      return true;
    }
    this.#fed.set(input, preamp);
    const [gain, phantom] = await Promise.all([this.ask(gainAt(preamp)), this.ask(phantomAt(preamp))]);
    const g = gain && gainIn(gain), p = phantom && phantomIn(phantom);
    // The answers are also passed to every input this preamp feeds, by #other. This one is made sure of here.
    if (g !== undefined) this.#keep(gainKey(input), g);
    if (typeof p === "boolean") this.#keep(phantomKey(input), p);
    return g !== undefined && typeof p === "boolean";
  }

  /** Ask who is there. */
  async identify(): Promise<Identity | undefined> {
    const args = await this.ask(WHO);
    return args && identityIn(args);
  }

  /** Read every value once: the ones with shared names, each group of the board's own, and the preamps. */
  async readAll(): Promise<Pass> {
    const pass: Pass = { asked: 0, answered: 0, silent: [], odd: [], gone: false };
    // Many unanswered questions are for things this board does not have, and asking them again on every
    // reading would keep it busy for nothing. They are asked again when the board is next found.
    if (this.#silent.size <= FEW) this.#silent.clear();
    let quiet = 0;
    const asked = async (what: string, ask: () => Promise<unknown>): Promise<void> => {
      if (pass.gone || this.#closed || this.#silent.has(what)) return;
      pass.asked++;
      if (await ask()) {
        quiet = 0;
        pass.answered++;
        return;
      }
      this.#silent.add(what);
      // A long run of silence is either a board that has gone, or one that does not have these. Asking who
      // is there tells the two apart.
      if (++quiet >= QUIET_RUN) {
        quiet = 0;
        if (!(await this.identify())) pass.gone = true;
      }
    };
    // The values the hub is promised come first.
    await each(ADDRESSES, this.#pace.atOnce, (address) => asked(address, () => this.ask(address)));
    await each(GROUPS, this.#pace.atOnce, (g) => asked(g.node, () => this.#group(g)));
    const inputs = Array.from({ length: FED }, (_, i) => i + 1);
    await each(inputs, this.#pace.atOnce, (input) => asked(fedAt(input), () => this.#preamp(input)));
    // Which strips the board has tied as stereo pairs. A board that does not say has none, as far as this goes.
    await each(PAIRS, this.#pace.atOnce, (pair) => asked(pair.address, () => this.ask(pair.address)));
    if (pass.gone) this.#silent.clear();
    pass.silent = [...this.#silent];
    pass.odd = [...this.#odd].map(([address, why]) => `${address} (${why})`);
    return pass;
  }

  /**
   * The same value on the other strip, when the board has the two tied as a stereo pair. Only for the values
   * with shared names: a group of the board's own settings and a preamp are each set whole and by themselves.
   */
  #tiedTo(key: string): string | undefined {
    if (groupOf(key) || !placeOf(key)) return undefined;
    const other = otherHalf(key);
    return other && this.#tied.has(other.pair) ? other.key : undefined;
  }

  /**
   * Set values on the board, and answer with what it then says each one is.
   *
   * Two strips the board has tied as a stereo pair are one thing to it: set one fader and it moves the other.
   * Asked to set the same value on both, sending both would be two hands on one fader, each a hair off the
   * other. So one is set, and the other is looked at. If the board has already moved it to what was wanted,
   * nothing more is sent. If it has not, because the board does not move that value with its pair, it is
   * set as any value is. Nothing here assumes which values a pair shares.
   */
  async set(sets: Sets): Promise<{ values: Sets; errors: Record<string, CommandError> }> {
    const out: { values: Sets; errors: Record<string, CommandError> } = { values: {}, errors: {} };
    const second = new Set<string>();
    for (const key of Object.keys(sets)) {
      const other = second.has(key) ? undefined : this.#tiedTo(key);
      if (other !== undefined && other in sets) second.add(other);
    }
    const done = (key: string, r: Value | CommandError) => {
      if (typeof r === "object") out.errors[key] = r;
      else out.values[key] = r;
    };
    const first = Object.entries(sets).filter(([key]) => !second.has(key));
    await each(first, this.#pace.atOnce, async ([key, wanted]) => {
      const group = groupOf(key);
      const part = effectPart(key);
      const preamp = /^console\/input\/(\d+)\/preamp\/(gain|phantom)$/.exec(key);
      // Everything of one effect slot is set one at a time: a slot's settings are one line on the board.
      const fx = (part?.group ?? group)?.effect;
      const r = part
        ? await this.#inTurn(`fx ${fx!.slot}`, () => this.#setPart(part.group, key, wanted))
        : group && fx
        ? await this.#inTurn(`fx ${fx.slot}`, () => this.#setGroup(group, wanted))
        : group
        ? await this.#setGroup(group, wanted)
        : preamp
        ? await this.#setPreamp(key, Number(preamp[1]), preamp[2] as "gain" | "phantom", wanted)
        : await this.#setOne(key, wanted);
      done(key, r);
      // Set by itself, one of a tied pair may have moved the other. The board need not say so to the one
      // who set it, so it is asked, and the hub hears of the other like any change at the board.
      const other = typeof r === "object" ? undefined : this.#tiedTo(key);
      if (other !== undefined && !(other in sets)) await this.ask(placeOf(other)!.address);
    });
    await each(
      Object.entries(sets).filter(([key]) => second.has(key)),
      this.#pace.atOnce,
      async ([key, wanted]) => done(key, await this.#setSecond(key, wanted)),
    );
    return out;
  }

  /** Why a value cannot be set to this, or where on the board it is. Nothing is sent to find out. */
  #settable(key: string, wanted: Value): Place | CommandError {
    const place = placeOf(key);
    if (!place) return { code: "unknown_key", message: `${key} does not exist on this board` };
    if (!place.writable) return { code: "read_only", message: "This cannot be set from here." };
    const within = range(place);
    if (place.kind === "name") {
      // Plain printable text. The board writes its names with nothing else.
      if (typeof wanted !== "string" || !/^[\x20-\x7e]{0,64}$/.test(wanted)) {
        return {
          code: "invalid",
          message: "A name is plain text: letters, digits, spaces and common signs.",
        };
      }
    } else if (place.kind === "tap" || place.kind === "count") {
      if (typeof wanted !== "string" || !place.words!.includes(wanted)) {
        return { code: "invalid", message: `This is one of: ${place.words!.join(", ")}.` };
      }
    } else if (!within) {
      if (typeof wanted !== "boolean") return { code: "invalid", message: "This must be true or false." };
    } else if (typeof wanted !== "number" || !Number.isFinite(wanted)) {
      return { code: "invalid", message: "This must be a number." };
    } else if (wanted < within.min || wanted > within.max) {
      return { code: "out_of_range", message: `This goes from ${within.min} to ${within.max}.` };
    }
    return this.writes ? place : LISTEN;
  }

  /**
   * The second of a tied pair, after the first has been set. It is looked at first. Where the board has
   * moved it with the first, to within a step of what was wanted, that is the answer and nothing is sent.
   */
  async #setSecond(key: string, wanted: Value): Promise<number | boolean | string | CommandError> {
    const place = this.#settable(key, wanted);
    if (!("address" in place)) return place;
    const args = await this.ask(place.address);
    const held = args &&
      this.#take(place, valueIn(place, args), args.map((a) => a.type).join("") || "nothing");
    if (
      held !== undefined && !Array.isArray(held) && near(place, held, wanted as number | boolean | string)
    ) {
      return held as number | boolean | string;
    }
    return this.#setOne(key, wanted);
  }

  async #setOne(key: string, wanted: Value): Promise<number | boolean | string | CommandError> {
    const place = this.#settable(key, wanted);
    if (!("address" in place)) return place;
    // An answer already on its way would be to the old value. Let it land first.
    await this.#waiting.get(place.address)?.promise;
    // The board does not answer a set. Ask what it holds now, and report that. One answer says what every
    // value kept at that address is.
    const read = async (): Promise<number | boolean | string | CommandError> => {
      const args = await this.ask(place.address);
      if (!args) return NO_ANSWER;
      const sent = args.map((a) => a.type).join("") || "nothing";
      let v: Value | undefined;
      for (const p of placesAt(place.address)) {
        const took = this.#take(p, valueIn(p, args), sent);
        if (p === place) v = took;
      }
      return v === undefined || Array.isArray(v) ? NOT_UNDERSTOOD : v as number | boolean | string;
    };
    const settle = async (): Promise<number | boolean | string | CommandError> => {
      let back = await read();
      if (typeof back !== "object" && back !== expected(place, wanted as number | boolean | string)) {
        // This may be a late answer from before the set. Asking once more settles it.
        const again = await read();
        if (typeof again !== "object") back = again;
      }
      return back;
    };
    if (place.kind !== "bit") {
      this.#send(place.address, toSet(place, wanted as number | boolean | string));
      return settle();
    }
    // Which DCAs a strip is in is one number for all eight. It is asked for first, so that the number
    // sent changes this one and leaves the others as the board has them now, not as they were once read.
    // Two of one strip's set in the same breath take turns, or the second would undo the first.
    return this.#inTurn(place.address, async () => {
      const now = await read();
      if (typeof now === "object") return now;
      this.#send(place.address, [whole(maskWith(place, wanted === true, (k) => this.#held.get(k)))]);
      return settle();
    });
  }

  /**
   * Set the gain or phantom power of the preamp that feeds an input. Only by name, one at a time: nothing
   * else this driver does ever reaches a preamp. Every other input fed by the same preamp hears of it too.
   */
  async #setPreamp(
    key: string,
    input: number,
    what: "gain" | "phantom",
    wanted: Value,
  ): Promise<number | boolean | CommandError> {
    const preamp = this.#fed.get(input);
    if (preamp === undefined || !this.#held.has(key)) {
      return input >= 1 && input <= 48
        ? { code: "unknown_key", message: "The board reports no preamp for this input." }
        : { code: "unknown_key", message: `${key} does not exist on this board` };
    }
    let args: Arg[], hoped: number | boolean;
    if (what === "phantom") {
      if (typeof wanted !== "boolean") return { code: "invalid", message: "This must be true or false." };
      [args, hoped] = [[{ type: "i", value: wanted ? 1 : 0 }], wanted];
    } else {
      if (typeof wanted !== "number" || !Number.isFinite(wanted)) {
        return { code: "invalid", message: "This must be a number." };
      }
      if (wanted < GAIN.min || wanted > GAIN.max) {
        return { code: "out_of_range", message: `This goes from ${GAIN.min} to ${GAIN.max}.` };
      }
      const out = gainOut(wanted);
      [args, hoped] = [out.args, out.expected];
    }
    if (!this.writes) return LISTEN;
    const address = what === "gain" ? gainAt(preamp) : phantomAt(preamp);
    await this.#waiting.get(address)?.promise;
    this.#send(address, args);
    const read = async (): Promise<number | boolean | CommandError> => {
      const said = await this.ask(address);
      if (!said) return NO_ANSWER;
      return (what === "gain" ? gainIn(said) : phantomIn(said)) ?? NOT_UNDERSTOOD;
    };
    let back = await read();
    if (typeof back !== "object" && back !== hoped) {
      const again = await read();
      if (typeof again !== "object") back = again;
    }
    return back;
  }

  /**
   * Hand one group of settings back to the board as one line, the way it hands them over. Only a group it
   * has handed over can be set. The board is then asked for the group again, and what it holds is reported.
   */
  async #setGroup(group: Group, wanted: Value): Promise<string | CommandError> {
    if (!this.#held.has(group.key)) {
      return { code: "unknown_key", message: `${group.key} is not a setting this board has handed over` };
    }
    const fx = group.effect;
    if (fx) {
      // Which effect is in a slot: one of the board's words for the effects that slot can hold.
      const takes = effectsFor(fx.slot);
      if (typeof wanted !== "string" || !takes.includes(wanted)) {
        return { code: "invalid", message: `This slot holds one of: ${takes.join(", ")}.` };
      }
    } else if (typeof wanted !== "string" || !writable(wanted)) {
      return {
        code: "invalid",
        message:
          "One of the board's own settings is a line of text as the board writes it: letters, digits, spaces and the signs + - . %, up to 160 characters.",
      };
    }
    if (!this.writes) return LISTEN;
    // An answer already on its way would be from before the change. Let it land first.
    await this.#waiting.get(forGroup(group))?.promise;
    this.#send(TAKE, take(group, wanted));
    const read = async (): Promise<string | CommandError> => {
      if (!(await this.#group(group))) return NO_ANSWER;
      const now = this.#held.get(group.key);
      return typeof now === "string" ? now : NOT_UNDERSTOOD;
    };
    let back = await read();
    if (typeof back !== "object" && back !== wanted) {
      // The board may write a value its own way, or this may be a late answer. Once more settles it.
      const again = await read();
      if (typeof again !== "object") back = again;
    }
    // Another effect has other settings. They are read before this is reported as done, so that whoever
    // asked finds the slot's new settings there.
    if (fx && typeof back !== "object") {
      await this.#group(effectGroup(fx.slot, "settings")!);
    }
    return back;
  }

  /**
   * Set one value in an effect's line: one of its settings, or what feeds one of its sides. The board takes
   * the line whole. So it is asked for the line as it is now, and handed it back with the one value changed
   * and the others as the board just wrote them. Then it is asked again, and what it holds is reported.
   */
  async #setPart(group: Group, key: string, wanted: Value): Promise<string | CommandError> {
    if (!this.#parts.get(group)?.includes(key)) {
      return { code: "unknown_key", message: `${key} is not a setting this board has handed over` };
    }
    if (group.effect!.holds === "sides") {
      if (typeof wanted !== "string" || !FEEDS.includes(wanted)) {
        return { code: "invalid", message: `This is one of: ${FEEDS.join(", ")}.` };
      }
    } else if (typeof wanted !== "string" || !sendable(wanted)) {
      return {
        code: "invalid",
        message:
          "A setting of an effect is one number or word as the board writes it, such as 1.5, 5k74, -12 or ON.",
      };
    }
    if (!this.writes) return LISTEN;
    await this.#waiting.get(forGroup(group))?.promise;
    if (!(await this.#group(group))) return NO_ANSWER;
    const at = this.#parts.get(group)?.indexOf(key) ?? -1;
    const values = this.#valuesIn(group);
    if (at < 0 || !values || at >= values.length) {
      return {
        code: "unknown_key",
        message: "The effect in this slot has changed, and has no such setting now.",
      };
    }
    values[at] = wanted;
    // Nothing is handed back that the board could read as anything but the values it handed over.
    if (!values.every(sendable)) return NOT_UNDERSTOOD;
    this.#send(TAKE, take(group, values.join(" ")));
    const read = async (): Promise<string | CommandError> => {
      if (!(await this.#group(group))) return NO_ANSWER;
      const now = this.#held.get(key);
      return typeof now === "string" ? now : NOT_UNDERSTOOD;
    };
    let back = await read();
    if (typeof back !== "object" && back !== wanted) {
      const again = await read();
      if (typeof again !== "object") back = again;
    }
    return back;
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

  /** Ask to go on hearing changes and meters. The board stops both ten seconds after it was last asked. */
  #renew(): void {
    if (this.subscribe) this.#send(HEAR);
    if (this.metering) { for (const set of METER_SETS) this.#send(METERS, meterRequest(set)); }
  }

  /** One beat: is the board there, keep hearing from it, and read everything when it is time to. */
  async #round(): Promise<void> {
    if (this.#closed) return;
    // Asked again on every beat, also during a long reading.
    if (this.identity) this.#renew();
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
        this.#renew();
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
    // Said once for each different set of missing answers, with a few of them so someone can look.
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
    clearTimeout(this.#againTimer);
    for (const w of this.#waiting.values()) {
      clearTimeout(w.timer);
      w.settle(undefined);
    }
    this.#waiting.clear();
  }
}
