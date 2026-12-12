// A pretend X32: it answers OSC the way Patrick-Gilles Maillot's "Unofficial X32/M32 OSC Remote Protocol"
// says the board does, for its inputs and its buses. The driver's tests talk to it in memory. Run by itself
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

import { type Arg, decimal, decode, encode, type Message, text, whole } from "./osc.ts";

type Held =
  | { kind: "s"; value: string }
  | { kind: "i"; value: number }
  /** A position from 0 to 1, kept in a fixed number of steps. */
  | { kind: "f"; value: number; steps: number };

/** The board stops telling a program about changes this long after it last asked to be told. */
export const HEARING_MS = 10_000;
/** How many programs it tells at once. The document says four at most. */
export const HEARERS = 4;

const two = (n: number) => String(n).padStart(2, "0");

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

  constructor() {
    const strip = (at: string, sends: boolean) => {
      this.tree.set(`${at}/config/name`, { kind: "s", value: "" });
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
  }

  /** How the board writes a value: its address and the one value. An answer and a change look the same. */
  #said(address: string, h: Held): Uint8Array {
    const one: Arg = h.kind === "s" ? text(h.value) : h.kind === "i" ? whole(h.value) : decimal(h.value);
    return encode(address, [one]);
  }

  #put(h: Held, arg: Arg): boolean {
    if (h.kind === "s") {
      if (arg.type !== "s") return false;
      // A name on the board is at most 12 characters.
      h.value = arg.value.slice(0, 12);
      return true;
    }
    if (arg.type === "s" || !Number.isFinite(arg.value)) return false;
    if (h.kind === "i") {
      h.value = arg.value >= 0.5 ? 1 : 0;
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
    const h = this.tree.get(m.address);
    // The board says nothing about an address it does not have.
    if (!h) return;
    if (!m.args.length) return reply(this.#said(m.address, h));
    // A set. The board does not answer one. It tells the other programs that are hearing changes.
    if (this.#put(h, m.args[0])) this.#tell(m.address, h, from);
  }

  /** Someone changes a value at the board itself. Everyone hearing changes is told. */
  move(address: string, value: number | string): void {
    const h = this.tree.get(address);
    if (!h) throw new Error(`the pretend board has no ${address}`);
    const arg = typeof value === "string" ? text(value) : h.kind === "i" ? whole(value) : decimal(value);
    if (!this.#put(h, arg)) throw new Error(`${address} cannot be ${value}`);
    this.#tell(address, h);
  }

  /** What a value is now. */
  at(address: string): number | string {
    const h = this.tree.get(address);
    if (!h) throw new Error(`the pretend board has no ${address}`);
    return h.value;
  }

  /** Every message it was sent that could have changed something: one with a value after its address. */
  get changes(): Message[] {
    return this.heard.filter((m) => m.args.length > 0);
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
