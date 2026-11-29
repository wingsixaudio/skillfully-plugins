// A pretend WING: it answers OSC the way the board's documentation says the board does. The driver's tests
// talk to it in memory. Run by itself it answers on the network, so the driver can be tried with no board:
//
//   deno run --allow-net plugins/behringer-wing-osc/pretend_wing_test.ts
//
// then give the device the address of the computer this runs on. The file is named _test so that it is left
// out of the package a hub installs.
//
// It is written from Patrick-Gilles Maillot's "WING Remote Protocols", not from a board. Where the
// document does not say what the board does, this file says so at the place it guesses.

import { type Arg, decimal, decode, encode, type Message, text, whole } from "./osc.ts";
import { AUX, BUSES, CHANNELS, LEVEL } from "./wing.ts";

type Held =
  | { kind: "s"; value: string; max: number }
  | { kind: "f"; value: number; min: number; max: number }
  | { kind: "i"; value: number; min: number; max: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** A subscription lasts this long unless it is asked for again. */
export const SUBSCRIPTION_MS = 10_000;

export class PretendWing {
  /** Every setting it has, by address. */
  readonly tree = new Map<string, Held>();
  /** Every message it has been sent, oldest first. Tests read this to see exactly what reached the board. */
  readonly heard: Message[] = [];
  /** Switched off: it hears nothing and says nothing. */
  off = false;
  /** Addresses it does not answer, as a board on other firmware might not. */
  ignores: (address: string) => boolean = () => false;
  /** Lose this many of the next messages it is sent, as a network sometimes does. */
  lose = 0;
  /** The time, so a test can let a subscription run out. */
  now: () => number = () => Date.now();
  #subscriber: { reply: (packet: Uint8Array) => void; until: number } | undefined;

  constructor() {
    const strips = [
      ...Array.from({ length: CHANNELS }, (_, i) => `/ch/${i + 1}`),
      ...Array.from({ length: AUX }, (_, i) => `/aux/${i + 1}`),
    ];
    for (const s of strips) {
      this.tree.set(`${s}/name`, { kind: "s", value: "", max: 16 });
      this.tree.set(`${s}/fdr`, { kind: "f", value: LEVEL.min, ...LEVEL });
      this.tree.set(`${s}/mute`, { kind: "i", value: 0, min: 0, max: 1 });
      for (let b = 1; b <= BUSES; b++) {
        this.tree.set(`${s}/send/${b}/on`, { kind: "i", value: 0, min: 0, max: 1 });
        this.tree.set(`${s}/send/${b}/lvl`, { kind: "f", value: LEVEL.min, ...LEVEL });
        this.tree.set(`${s}/send/${b}/pan`, { kind: "f", value: 0, min: -100, max: 100 });
      }
    }
  }

  /** How the board writes a setting when asked for it. */
  #answer(address: string, h: Held): Uint8Array {
    if (h.kind === "s") return encode(address, [text(h.value)]);
    const position = (h.value - h.min) / (h.max - h.min);
    const shown = h.kind === "f" && h.value <= LEVEL.min ? "-oo" : String(Math.round(h.value * 10) / 10);
    // Shown, then as a position from 0 to 1, then the number itself. The real board's fader positions do
    // not run in a straight line. Nothing here depends on that.
    return encode(address, [
      text(shown),
      decimal(position),
      h.kind === "f" ? decimal(h.value) : whole(h.value),
    ]);
  }

  /** How the board writes a change to whoever subscribed with /*S: the address and the number alone. */
  #event(address: string, h: Held): Uint8Array {
    const one: Arg = h.kind === "s" ? text(h.value) : h.kind === "f" ? decimal(h.value) : whole(h.value);
    return encode(address, [one]);
  }

  #put(h: Held, arg: Arg): boolean {
    if (h.kind === "s") {
      if (arg.type !== "s") return false;
      h.value = arg.value.slice(0, h.max);
      return true;
    }
    const n = arg.type === "s" ? (arg.value.trim() === "-oo" ? h.min : Number(arg.value)) : arg.value;
    if (!Number.isFinite(n)) return false;
    // The board keeps a value inside its range. The document shows it doing so for a fader.
    h.value = clamp(h.kind === "i" ? Math.round(n) : n, h.min, h.max);
    return true;
  }

  /** One datagram arrives. Anything it says in return goes to `reply`. */
  handle(packet: Uint8Array, reply: (packet: Uint8Array) => void): void {
    if (this.off) return;
    if (this.lose > 0) {
      this.lose--;
      return;
    }
    const m = decode(packet);
    if (!m) return;
    this.heard.push(m);
    if (m.address === "/?") {
      return reply(encode("/?", [text("WING,192.0.2.10,Pretend,ngc-full,PRETEND,3.0.5")]));
    }
    if (m.address === "/*S") {
      // One subscriber at a time: whoever asked last.
      this.#subscriber = { reply, until: this.now() + SUBSCRIPTION_MS };
      return;
    }
    const h = this.tree.get(m.address);
    // What the board says about an address it does not have is not in the document. This one says nothing.
    if (!h || this.ignores(m.address)) return;
    if (!m.args.length) return reply(this.#answer(m.address, h));
    // A set. The board does not answer one.
    this.#put(h, m.args[0]);
  }

  /** Someone changes a setting at the board itself. A subscriber is told. */
  move(address: string, value: number | string): void {
    const h = this.tree.get(address);
    if (!h) throw new Error(`the pretend board has no ${address}`);
    if (!this.#put(h, typeof value === "string" ? text(value) : decimal(value))) {
      throw new Error(`${address} cannot be ${value}`);
    }
    const s = this.#subscriber;
    if (!this.off && s && this.now() < s.until) s.reply(this.#event(address, h));
  }

  /** What a setting is now. */
  at(address: string): number | string {
    const h = this.tree.get(address);
    if (!h) throw new Error(`the pretend board has no ${address}`);
    return h.value;
  }

  /** Every message it was sent that carried a value: the ones that could have changed something. */
  get changes(): Message[] {
    return this.heard.filter((m) => m.args.length > 0);
  }
}

// Run by itself: answer on the network.
if (import.meta.main) {
  const { createSocket } = await import("node:dgram");
  const board = new PretendWing();
  board.move("/ch/1/name", "Kick");
  board.move("/ch/2/name", "Snare");
  board.move("/ch/9/name", "Lead Vox");
  board.move("/ch/9/send/1/lvl", -6);
  board.move("/aux/1/name", "Track L");
  const socket = createSocket("udp4");
  socket.on("message", (packet: Uint8Array, from: { address: string; port: number }) => {
    board.handle(new Uint8Array(packet), (answer) => socket.send(answer, from.port, from.address));
  });
  const port = Number(Deno.args[0] ?? 2223);
  socket.bind(port, () => console.log(`A pretend WING is answering on UDP port ${port}. Ctrl+C stops it.`));
}
