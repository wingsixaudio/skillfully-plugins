// A pretend X32: it answers OSC the way Patrick-Gilles Maillot's "Unofficial X32/M32 OSC Remote Protocol"
// says the board does, for its inputs, its buses, its mains, its matrices, its DCAs and its effect slots. The driver's tests
// talk to it in memory. Run by itself
// it answers on the network, so the driver can be tried with no board:
//
//   deno run --allow-net plugins/behringer-x32-osc/pretend_x32_test.ts
//
// then give the device the address of the computer this runs on. The file is named _test so that it is left
// out of the package a hub installs.
//
// It was checked against that document (version 4.09-03) and against the stand-in for the board that he
// publishes (github.com/pmaillot/X32-Behringer), not against a board. Where those do not settle what a real
// board does, this file says so at the place it guesses.

import { effectsFor, labelsOf } from "./effects.ts";
import { type Arg, block, decimal, decode, encode, type Message, text, whole } from "./osc.ts";

type Held =
  | { kind: "s"; value: string }
  | { kind: "i"; value: number }
  /** A whole number that is not a switch, such as which preamp feeds an input. The board decides it. */
  | { kind: "n"; value: number }
  /** A whole number from 0 up to a most: one of a few choices, or a bit for each of several things. */
  | { kind: "e"; value: number; max: number }
  /** A position from 0 to 1, kept in a fixed number of steps. */
  | { kind: "f"; value: number; steps: number };

/** The board stops telling a program about changes this long after it last asked to be told. */
export const HEARING_MS = 10_000;
/** How many programs it tells at once. The document says four at most. */
export const HEARERS = 4;

const two = (n: number) => String(n).padStart(2, "0");

/**
 * The settings an effect starts with, as one line. A hall and a delay start with lines like the ones a board
 * writes, the hall's with two spaces in one place, as a board lines its columns up. Any other starts with a
 * 0 for each setting the driver's table says it has: this file does not know what a board starts them at.
 */
export function startsAs(word: string): string {
  if (word === "HALL") return "20 1.57  46 5k74 25 0.0 83 7k20 0.95 25 50 40";
  if (word === "DLY") return "25 350 ST 1 1 0 10 20k0 10 50 50 20k0";
  return Array.from({ length: labelsOf(word)?.length ?? 0 }, () => "0").join(" ");
}

export class PretendX32 {
  /** Every value it has, by its own address. */
  readonly tree = new Map<string, Held>();
  /** Every message it has been sent, oldest first. Tests read this to see exactly what reached the board. */
  readonly heard: Message[] = [];
  /** Switched off: it hears nothing and says nothing. */
  off = false;
  /** What it says it is. A smaller mixer of the same maker answers the same question. */
  model = "X32";
  /** Addresses it does not answer, as a board on other firmware might not. */
  ignores: (address: string, m: Message) => boolean = () => false;
  /** Lose this many of the next messages it is sent, as a network sometimes does. */
  lose = 0;
  /** The time, so a test can let the telling run out. */
  now: () => number = () => Date.now();
  /** Who is being told of changes, by who they are, and until when. */
  readonly #hearers = new Map<string, { reply: (packet: Uint8Array) => void; until: number }>();
  /** Who is being sent which set of meters, and until when. */
  readonly #metered = new Map<string, { set: string; reply: (packet: Uint8Array) => void; until: number }>();
  /** Each group of settings it keeps, by name, as the line it hands over. */
  readonly groups = new Map<string, string>();
  /** How it writes a line it is given, where that is not as it was given. */
  writes: (group: string, line: string) => string = (_, line) => line;
  /**
   * Does it tell the one who set a value that the other strip of a tied pair moved with it? An X32 Compact
   * on firmware 4.09 does. The document does not say, and another firmware might not, so a driver has to be
   * right either way.
   */
  tellsOfTheOther = true;
  /** What its 70 meters read, each as a fraction of full scale. The last six are the matrices. */
  readonly levels = new Float32Array(70);
  /**
   * What its second set reads: 16 buses, 6 matrices, the left and the right of the stereo main, the mono
   * main, and then how hard each of their compressors is working.
   */
  readonly mains = new Float32Array(49);

  constructor() {
    const strip = (at: string, sends: boolean) => {
      this.tree.set(`${at}/config/name`, { kind: "s", value: "" });
      // Its label's color, one of sixteen, and its icon, one of 74 that count from 1.
      this.tree.set(`${at}/config/color`, { kind: "e", value: 0, max: 15 });
      this.tree.set(`${at}/config/icon`, { kind: "e", value: 1, max: 74 });
      // 1 is on, which is not muted.
      this.tree.set(`${at}/mix/on`, { kind: "i", value: 1 });
      this.tree.set(`${at}/mix/fader`, { kind: "f", value: 0, steps: 1024 });
      if (!sends) return;
      for (let b = 1; b <= 16; b++) {
        this.tree.set(`${at}/mix/${two(b)}/on`, { kind: "i", value: 0 });
        this.tree.set(`${at}/mix/${two(b)}/level`, { kind: "f", value: 0, steps: 161 });
        // One pan for each pair of buses, kept at the odd one. The middle is 0.5.
        if (b % 2 === 1) this.tree.set(`${at}/mix/${two(b)}/pan`, { kind: "f", value: 0.5, steps: 101 });
      }
    };
    for (let n = 1; n <= 32; n++) strip(`/ch/${two(n)}`, true);
    for (let n = 1; n <= 8; n++) strip(`/auxin/${two(n)}`, true);
    for (let n = 1; n <= 8; n++) strip(`/fxrtn/${two(n)}`, true);
    for (let n = 1; n <= 16; n++) strip(`/bus/${two(n)}`, false);
    // The stereo main, the mono one and six matrices keep a name, a switch and a fader where a bus does.
    for (const which of ["st", "m"]) strip(`/main/${which}`, false);
    for (let n = 1; n <= 6; n++) strip(`/mtx/${two(n)}`, false);
    // A DCA is counted with one digit and keeps its switch and its fader one step higher.
    for (let n = 1; n <= 8; n++) {
      this.tree.set(`/dca/${n}/config/name`, { kind: "s", value: "" });
      this.tree.set(`/dca/${n}/config/color`, { kind: "e", value: 0, max: 15 });
      this.tree.set(`/dca/${n}/config/icon`, { kind: "e", value: 1, max: 74 });
      this.tree.set(`/dca/${n}/on`, { kind: "i", value: 1 });
      this.tree.set(`/dca/${n}/fader`, { kind: "f", value: 0, steps: 1024 });
    }
    // Where each thing goes, and which groups it is in. An input and a bus go to the stereo main with a
    // switch and to the mono one with a switch and a level. A bus and a main go to each matrix with a
    // switch and a level. Where a send is taken is a number, kept for each pair at the odd one: an input's
    // send is one of six, starting before the fader here, and what goes to a matrix one of five, starting
    // after it. Which DCAs and which mute groups a strip is in is a number with a bit for each.
    // What feeds each channel and aux input, by the board's number for it: channel 1 by its first input
    // slot, and so on. An aux input by an aux socket, for the six there are, and the last two by USB.
    for (let n = 1; n <= 32; n++) {
      this.tree.set(`/ch/${two(n)}/config/source`, { kind: "e", value: n, max: 64 });
    }
    for (let n = 1; n <= 8; n++) {
      this.tree.set(`/auxin/${two(n)}/config/source`, { kind: "e", value: 32 + n, max: 64 });
    }
    const routed = (at: string, mains: boolean, matrices: boolean) => {
      if (mains) {
        this.tree.set(`${at}/mix/st`, { kind: "i", value: 1 });
        this.tree.set(`${at}/mix/mono`, { kind: "i", value: 0 });
        this.tree.set(`${at}/mix/mlevel`, { kind: "f", value: 0, steps: 161 });
      }
      for (let m = 1; matrices && m <= 6; m++) {
        this.tree.set(`${at}/mix/${two(m)}/on`, { kind: "i", value: 0 });
        this.tree.set(`${at}/mix/${two(m)}/level`, { kind: "f", value: 0, steps: 161 });
        if (m % 2 === 1) this.tree.set(`${at}/mix/${two(m)}/type`, { kind: "e", value: 4, max: 4 });
      }
      this.tree.set(`${at}/grp/dca`, { kind: "e", value: 0, max: 255 });
      this.tree.set(`${at}/grp/mute`, { kind: "e", value: 0, max: 63 });
    };
    for (const [kind, count] of [["ch", 32], ["auxin", 8], ["fxrtn", 8]] as const) {
      for (let n = 1; n <= count; n++) {
        routed(`/${kind}/${two(n)}`, true, false);
        for (let b = 1; b <= 16; b += 2) {
          this.tree.set(`/${kind}/${two(n)}/mix/${two(b)}/type`, { kind: "e", value: 3, max: 5 });
        }
      }
    }
    for (let n = 1; n <= 16; n++) routed(`/bus/${two(n)}`, true, true);
    for (const which of ["st", "m"]) routed(`/main/${which}`, false, true);
    for (let n = 1; n <= 6; n++) routed(`/mtx/${two(n)}`, false, false);
    // Six mute groups, each a switch.
    for (let n = 1; n <= 6; n++) this.tree.set(`/config/mute/${n}`, { kind: "i", value: 0 });
    // Whether each pair of neighbours is tied as a stereo pair. None is, to begin with.
    for (const [kind, count] of [["ch", 32], ["aux", 8], ["fx", 8], ["bus", 16], ["mtx", 6]] as const) {
      for (let n = 1; n < count; n += 2) {
        this.tree.set(`/config/${kind}link/${n}-${n + 1}`, { kind: "i", value: 0 });
      }
    }

    // The groups of settings each strip has, and the line each starts as. The lines are the document's own
    // examples and what Maillot's stand-in for the board starts with.
    const band = "PEQ 124.7 +0.00 2.0";
    const eq = (bands: number): [string, string][] => [
      ["eq", "OFF"],
      ...Array.from({ length: bands }, (_, i): [string, string] => [`eq/${i + 1}`, band]),
    ];
    const dyn: [string, string][] = [
      ["dyn", "OFF COMP RMS LOG -20.0 3.0 1 0.00 10 0.00 151 POST 0 100 OFF"],
      ["dyn/filter", "OFF 3.0 990.9"],
      ["insert", "OFF POST OFF"],
    ];
    const kept = (at: string, groups: [string, string][]) => {
      for (const [name, line] of groups) this.groups.set(`${at}/${name}`, line);
    };
    for (let n = 1; n <= 32; n++) {
      kept(`ch/${two(n)}`, [
        ["delay", "OFF 0.3"],
        ["preamp", "+0.0 OFF OFF 24 120"],
        ["gate", "OFF GATE -80.0 60.0 0 0.02 100 0"],
        ["gate/filter", "OFF 3.0 990.9"],
        ...dyn,
        ...eq(4),
        ["grp", "%00000000 %000000"],
        ["automix", "OFF -12.0"],
      ]);
    }
    for (let n = 1; n <= 8; n++) {
      kept(`auxin/${two(n)}`, [["preamp", "+0.0 OFF"], ...eq(4), ["grp", "%00000000 %000000"]]);
      kept(`fxrtn/${two(n)}`, [...eq(4), ["grp", "%00000000 %000000"]]);
    }
    for (let n = 1; n <= 16; n++) kept(`bus/${two(n)}`, [...dyn, ...eq(6), ["grp", "%00000000 %000000"]]);
    for (const which of ["st", "m"]) kept(`main/${which}`, [...dyn, ...eq(6)]);
    for (let n = 1; n <= 6; n++) kept(`mtx/${two(n)}`, [...dyn, ...eq(6)]);
    // Eight effect slots. Each keeps which effect is in it and that effect's settings. The first four are
    // also fed, each side from a bus, and start out fed from the last four buses.
    ["HALL", "PLAT", "DLY", "D/RV", "GEQ2", "GEQ", "DES", "LEC"].forEach((word, i) => {
      this.groups.set(`fx/${i + 1}`, word);
      if (i < 4) this.groups.set(`fx/${i + 1}/source`, `MIX${13 + i} MIX${13 + i}`);
      this.groups.set(`fx/${i + 1}/par`, startsAs(word));
    });

    // The 32 sockets on the board itself each have a preamp, and each channel starts out fed by its own.
    // An aux input is fed by something that has none. The other 96 preamps are on stage boxes.
    for (let n = 0; n < 128; n++) {
      this.tree.set(`/headamp/${String(n).padStart(3, "0")}/gain`, { kind: "f", value: 0, steps: 145 });
      this.tree.set(`/headamp/${String(n).padStart(3, "0")}/phantom`, { kind: "i", value: 0 });
    }
    for (let n = 0; n < 40; n++) this.tree.set(`/-ha/${two(n)}/index`, { kind: "n", value: n < 32 ? n : -1 });
  }

  /** How the board writes a value: its address and the one value. An answer and a change look the same. */
  #said(address: string, h: Held): Uint8Array {
    const one: Arg = h.kind === "s"
      ? text(h.value)
      : h.kind === "i" || h.kind === "n" || h.kind === "e"
      ? whole(h.value)
      : decimal(h.value);
    return encode(address, [one]);
  }

  #put(h: Held, arg: Arg): boolean {
    if (h.kind === "s") {
      if (arg.type !== "s") return false;
      // A name on the board is at most 12 characters.
      h.value = arg.value.slice(0, 12);
      return true;
    }
    if (arg.type === "s" || arg.type === "b" || !Number.isFinite(arg.value)) return false;
    // Which preamp feeds an input is decided by how the board is patched. It cannot be set this way.
    if (h.kind === "n") return false;
    if (h.kind === "i") {
      h.value = arg.value >= 0.5 ? 1 : 0;
      return true;
    }
    // One of a few choices, or a number with a bit for each of several things. What the board does with a
    // number past the most is not in the document. This one will not take it.
    if (h.kind === "e") {
      if (!Number.isInteger(arg.value) || arg.value < 0 || arg.value > h.max) return false;
      h.value = arg.value;
      return true;
    }
    // The board keeps a position inside its range, at the nearest of its steps.
    const inside = Math.min(1, Math.max(0, arg.value));
    h.value = Math.round(inside * (h.steps - 1)) / (h.steps - 1);
    return true;
  }

  /**
   * Tell everyone who asked to be told, apart from `but`: the document says the board echoes a change made
   * by another program or at the desk, and Maillot's stand-in does not tell the one that made it. The driver asks what the board holds after a set either way.
   */
  #tell(address: string, h: Held, but?: string): void {
    if (this.off) return;
    for (const [who, hearer] of this.#hearers) {
      if (this.now() >= hearer.until) this.#hearers.delete(who);
      else if (who !== but) hearer.reply(this.#said(address, h));
    }
  }

  /**
   * One datagram arrives. Anything it says in return goes to `reply`. `from` is who sent it: on a network,
   * their address and port.
   */
  handle(packet: Uint8Array, reply: (packet: Uint8Array) => void, from = "one"): void {
    if (this.off) return;
    if (this.lose > 0) {
      this.lose--;
      return;
    }
    const m = decode(packet);
    if (!m) return;
    this.heard.push(m);
    if (this.ignores(m.address, m)) return;
    if (m.address === "/xinfo") {
      return reply(
        encode("/xinfo", [text("192.0.2.10"), text("Pretend"), text(this.model), text("4.06")]),
      );
    }
    if (m.address === "/xremote") {
      // What a real board does when one more program asks than it can tell is not known here. This one
      // stops telling whoever asked longest ago.
      this.#hearers.delete(from);
      if (this.#hearers.size >= HEARERS) this.#hearers.delete(this.#hearers.keys().next().value!);
      this.#hearers.set(from, { reply, until: this.now() + HEARING_MS });
      return;
    }
    const named = m.args.length === 1 && m.args[0].type === "s" ? m.args[0].value : undefined;
    if (m.address === "/node") {
      // Hand over a group: its name with a slash in front, its line, and the end of a line, under an
      // address that has no slash. A group it does not have gets no answer.
      const line = named === undefined ? undefined : this.groups.get(named);
      if (line === undefined) return;
      return reply(encode("node", [text(`/${named} ${line}\n`)], true));
    }
    if (m.address === "/") {
      // Take a group back: its name, with or without a slash in front, a space, and its line. The board
      // echoes what it was sent, and tells the other programs.
      if (named === undefined) return;
      const said = named.startsWith("/") ? named.slice(1) : named;
      const space = said.indexOf(" ");
      const group = space < 0 ? said : said.slice(0, space);
      if (!this.groups.has(group) || space < 0) return;
      const slot = /^fx\/(\d)$/.exec(group);
      if (slot) {
        // Another effect in a slot: one the slot can hold, or nothing happens. Its settings start over.
        const word = said.slice(space + 1);
        if (!effectsFor(Number(slot[1])).includes(word)) return;
        reply(packet);
        return this.#load(Number(slot[1]), word, from);
      }
      this.groups.set(group, this.writes(group, said.slice(space + 1)));
      reply(packet);
      return this.#tellGroup(group, from);
    }
    if (m.address === "/meters") {
      // Only the two sets of meters this driver reads. The board has seventeen. Each is asked for by itself.
      if (named !== "/meters/0" && named !== "/meters/2") return;
      this.#metered.set(`${from} ${named}`, { set: named, reply, until: this.now() + HEARING_MS });
      return;
    }
    const h = this.tree.get(m.address);
    // The board says nothing about an address it does not have.
    if (!h) return;
    if (!m.args.length) return reply(this.#said(m.address, h));
    // A set. The board does not answer one. It tells the other programs that are hearing changes.
    if (this.#put(h, m.args[0])) {
      this.#tell(m.address, h, from);
      this.#together(m.address, h, this.tellsOfTheOther ? undefined : from);
    }
  }

  /**
   * Tied as a stereo pair, two strips share their fader, their mute, and what they send to each bus. Where
   * each sits between left and right, and what each is called, stay their own.
   */
  #together(address: string, h: Held, but?: string): void {
    const m = /^\/(ch|auxin|fxrtn|bus|mtx)\/(\d\d)\/mix\/(fader|on|\d\d\/level|\d\d\/on)$/.exec(address);
    if (!m) return;
    const n = Number(m[2]), first = n - (n + 1) % 2;
    const kind = { ch: "ch", auxin: "aux", fxrtn: "fx", bus: "bus", mtx: "mtx" }[m[1]];
    if (this.tree.get(`/config/${kind}link/${first}-${first + 1}`)?.value !== 1) return;
    const beside = `/${m[1]}/${two(n === first ? n + 1 : n - 1)}/mix/${m[3]}`;
    const other = this.tree.get(beside);
    if (!other || other.value === h.value) return;
    other.value = h.value;
    this.#tell(beside, other, but);
  }

  /**
   * A group changed. The board does not hand the group over to those hearing changes. It tells them of one
   * setting in it, at that setting's own address, as a number. Which setting is not this file's to know, so
   * it is called "x" here: the driver only looks at which group the address is in.
   */
  #tellGroup(group: string, but?: string): void {
    this.#tell(`/${group}/x`, { kind: "f", value: 0.5, steps: 2 }, but);
  }

  #load(slot: number, word: string, but?: string): void {
    if (this.groups.get(`fx/${slot}`) === word) return;
    this.groups.set(`fx/${slot}`, word);
    this.groups.set(`fx/${slot}/par`, startsAs(word));
    // The board tells of the effect at fx/1/type, and of a setting at fx/1/par/01: a number each time.
    this.#tell(`/fx/${slot}/type`, { kind: "e", value: effectsFor(slot).indexOf(word), max: 60 }, but);
    this.#tellGroup(`fx/${slot}/par`, but);
  }

  /** Someone loads another effect into a slot at the board itself. */
  load(slot: number, word: string): void {
    if (!effectsFor(slot).includes(word)) {
      throw new Error(`slot ${slot} of the pretend board cannot hold ${word}`);
    }
    this.#load(slot, word);
  }

  /** Someone changes a group of settings at the board itself. */
  moveGroup(group: string, line: string): void {
    if (!this.groups.has(group)) throw new Error(`the pretend board has no ${group}`);
    this.groups.set(group, line);
    this.#tellGroup(group);
  }

  /** Someone patches an input to another source: a preamp by its number, or -1 for something with none. */
  patch(input: number, preamp: number): void {
    const address = `/-ha/${two(input - 1)}/index`;
    const h = this.tree.get(address);
    if (!h) throw new Error(`the pretend board has no ${address}`);
    h.value = preamp;
    this.#tell(address, h);
  }

  /** Send the meters once to everyone who asked for them: how many, then each, least significant byte first. */
  meter(): void {
    if (this.off) return;
    const blockOf = (levels: Float32Array) => {
      const bytes = new Uint8Array(4 + levels.length * 4);
      const view = new DataView(bytes.buffer);
      view.setInt32(0, levels.length, true);
      levels.forEach((level, i) => view.setFloat32(4 + i * 4, level, true));
      return block(bytes);
    };
    const sets: Record<string, Arg> = { "/meters/0": blockOf(this.levels), "/meters/2": blockOf(this.mains) };
    for (const [who, wants] of this.#metered) {
      if (this.now() >= wants.until) this.#metered.delete(who);
      else wants.reply(encode(wants.set, [sets[wants.set]]));
    }
  }

  /** Someone changes a value at the board itself. Everyone hearing changes is told. */
  move(address: string, value: number | string): void {
    const h = this.tree.get(address);
    if (!h) throw new Error(`the pretend board has no ${address}`);
    const arg = typeof value === "string"
      ? text(value)
      : h.kind === "i" || h.kind === "e"
      ? whole(value)
      : decimal(value);
    if (!this.#put(h, arg)) throw new Error(`${address} cannot be ${value}`);
    this.#tell(address, h);
    this.#together(address, h);
  }

  /** What a value is now. */
  at(address: string): number | string {
    const h = this.tree.get(address);
    if (!h) throw new Error(`the pretend board has no ${address}`);
    return h.value;
  }

  /**
   * Every message it was sent that could have changed something: one with something after its address,
   * apart from the two requests the board takes as questions, for a group to be handed over and for meters.
   */
  get changes(): Message[] {
    return this.heard.filter((m) => m.args.length > 0 && m.address !== "/node" && m.address !== "/meters");
  }
}

// Run by itself: answer on the network.
if (import.meta.main) {
  const { createSocket } = await import("node:dgram");
  const board = new PretendX32();
  board.move("/ch/01/config/name", "Kick");
  board.move("/ch/02/config/name", "Snare");
  board.move("/ch/09/config/name", "Lead Vox");
  board.move("/ch/09/mix/fader", 0.75);
  board.move("/ch/09/mix/01/on", 1);
  board.move("/ch/09/mix/01/level", 0.6);
  board.move("/auxin/01/config/name", "Track L");
  board.move("/bus/01/config/name", "Ears 1");
  board.move("/bus/01/mix/fader", 0.75);
  board.move("/main/st/mix/fader", 0.75);
  board.move("/mtx/01/config/name", "Lobby");
  board.move("/dca/1/config/name", "Band");
  board.move("/dca/1/fader", 0.75);
  board.moveGroup("ch/09/eq/1", "PEQ 250.0 -3.50 2.0");
  board.move("/headamp/008/gain", 0.5);
  // A little signal on the first few inputs and the first bus, so a meter has something to show.
  for (const [i, level] of [[0, 0.5], [1, 0.25], [8, 0.7], [48, 0.5], [64, 0.3]]) board.levels[i] = level;
  // And on the stereo main, a little louder on the left.
  [board.mains[22], board.mains[23]] = [0.6, 0.5];
  setInterval(() => board.meter(), 50);
  const socket = createSocket("udp4");
  socket.on("message", (packet: Uint8Array, from: { address: string; port: number }) => {
    board.handle(
      new Uint8Array(packet),
      (answer) => socket.send(answer, from.port, from.address),
      `${from.address}:${from.port}`,
    );
  });
  const port = Number(Deno.args[0] ?? 10023);
  socket.bind(port, () => console.log(`A pretend X32 is answering on UDP port ${port}. Ctrl+C stops it.`));
}
