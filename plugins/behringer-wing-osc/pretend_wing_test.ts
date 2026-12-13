// A pretend WING: it answers OSC the way the board's documentation says the board does, for its inputs, its
// buses and its other sections. The driver's tests
// talk to it in memory. Run by itself it answers on the network, and sends meters to whoever asks for them
// on the board's own port, so the driver can be tried with no board:
//
//   deno run --allow-net plugins/behringer-wing-osc/pretend_wing_test.ts
//
// then give the device the address of the computer this runs on. The file is named _test so that it is left
// out of the package a hub installs.
//
// It is written from Patrick-Gilles Maillot's "WING Remote Protocols", not from a board. Where the
// document does not say what the board does, this file says so at the place it guesses.

import { type Arg, decimal, decode, encode, type Message, text, whole } from "./osc.ts";

type Held =
  | { kind: "s"; value: string }
  | { kind: "f" | "hz"; value: number; min: number; max: number }
  | { kind: "i"; value: number; min: number; max: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** A subscription lasts this long unless it is asked for again. */
export const SUBSCRIPTION_MS = 10_000;

// The settings of an input, in the order the board hands them over. Each is name=kind and starting value,
// with a range after colons for a number: i a whole number, f a decimal, hz a frequency, s text.
const sends = (names: string[]) =>
  names.map((n) => `send.${n}: on=i0 lvl=f-144:-144:10 pon=i0 mode=sPRE plink=i0 pan=f0:-100:100`);
// What a bus or a main sends on has a switch for before or after the fader, where an input's send has a word.
const onward = (names: string[]) => names.map((n) => `send.${n}: on=i0 lvl=f-144:-144:10 pre=i0`);
const mains = [1, 2, 3, 4].map((n) => `main.${n}: on=i${n === 1 ? 1 : 0} lvl=f0:-144:10 pre=i0`);
const band = (n: string, hz: string) => `${n}g=f0:-15:15 ${n}f=hz${hz} ${n}q=f2:0.44:10`;
const numbered = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1));

const CHANNEL = [
  "in.set: srcauto=i0 altsrc=i0 inv=i0 trim=f0:-18:18 bal=f0:-9:9 dlymode=sM dly=f0.1:0:500 dlyon=i0",
  "in.conn: grp=sOFF in=i1:1:64 altgrp=sOFF altin=i1:1:64",
  "flt: lc=i0 lcf=hz100.2:20:2000 lcs=s24 hc=i0 hcf=hz10020:50:20000 hcs=s12 tf=i0 mdl=sTILT tilt=f0:-6:6",
  ": clink=i0 col=i1:1:18 name=s icon=i0:0:999 led=i0 mute=i0 fdr=f-144:-144:10 pan=f0:-100:100 wid=f100:-150:150 solosafe=i0 mon=sA proc=sGEDI ptap=sIN",
  `peq: on=i0 ${band("1", "199:20:20000")} ${band("2", "999:20:20000")} ${band("3", "3990:20:20000")}`,
  "gate: on=i0 mdl=sGATE thr=f-40:-80:0 range=f60:3:60 att=f0:0:120 hld=f10:0:200 rel=f199:4:4000 acc=f0:0:100 ratio=s1:3",
  "gatesc: type=sOFF f=hz1000:20:20000 q=f2:0.44:10 src=sSELF tap=sIN",
  `eq: on=i0 mdl=sSTD mix=f100:0:125 lg=f0:-15:15 lf=hz80.2:20:2000 lq=f1:0.44:10 leq=sSHV ${
    band("1", "199:20:20000")
  } ${band("2", "601.4:20:20000")} ${band("3", "1500:20:20000")} ${
    band("4", "3990:20:20000")
  } hg=f0:-15:15 hf=hz12000:50:20000 hq=f1:0.44:10 heq=sSHV`,
  "dyn: on=i0 mdl=sCOMP mix=f100:0:100 gain=f0:-6:12 thr=f-10:-60:0 ratio=s3.0 knee=i3:0:5 det=sRMS att=f10:0:120 hld=f20:1:200 rel=f100:4:4000 env=sLOG auto=i0",
  "dynxo: depth=f10:0:20 type=sOFF f=hz1000:20:20000",
  "dynsc: type=sOFF f=hz1000:20:20000 q=f2:0.44:10 src=sSELF tap=sIN",
  "preins: on=i0 ins=sNONE",
  ...mains,
  ...sends(numbered(16)),
  ...sends(numbered(8).map((n) => `MX${n}`)),
  ": tapwid=f100:-150:150",
  "postins: on=i0 mode=sFX ins=sNONE w=f0:-12:12",
  ": tags=s",
];

// An aux input has no filter, gate or second EQ, and a simpler compressor.
const AUX_INPUT = [
  CHANNEL[0],
  CHANNEL[1],
  ": col=i1:1:18 name=s icon=i0:0:999 led=i0 mute=i0 fdr=f-144:-144:10 pan=f0:-100:100 wid=f100:-150:150 solosafe=i0 mon=sA",
  CHANNEL[7],
  "dyn: on=i0 thr=f-10:-60:0 depth=f10:0:20 fast=i0 peak=i0 ingain=f0:-6:12",
  CHANNEL[11],
  ...mains,
  ...sends(numbered(16)),
  ...sends(numbered(8).map((n) => `MX${n}`)),
  ": tags=s",
];

// What the document lists for a bus, a main and a matrix: the same strip an input has, without what comes
// before the mix. Which settings each group holds is taken from the channel's, which is a guess.
const OUTPUT = (to: string[]) => [
  "in.set: inv=i0 trim=f0:-18:18 bal=f0:-9:9",
  ": col=i1:1:18 name=s icon=i0:0:999 led=i0 busmono=i0 mute=i0 fdr=f-144:-144:10 pan=f0:-100:100 wid=f100:-150:150 mon=sA",
  CHANNEL[7],
  CHANNEL[8],
  CHANNEL[9],
  CHANNEL[10],
  CHANNEL[11],
  ...to,
  "postins: on=i0 mode=sFX ins=sNONE w=f0:-12:12",
  "dly: on=i0 mode=sMS dly=f0.1:0:500",
  ": tags=s",
];
// A bus goes to the mains, to other buses and to the matrices. A main goes to the matrices.
const BUS = OUTPUT([...mains, ...onward(numbered(16)), ...onward(numbered(8).map((n) => `MX${n}`))]);
const MAIN = OUTPUT(onward(numbered(8).map((n) => `MX${n}`)));
const MATRIX = OUTPUT(["dir: on=i0 lvl=f0:-144:10 inv=i0 in=sOFF tap=sPRE"]);
const DCA = [": name=s col=i1:1:18 icon=i0:0:999 led=i0 mute=i0 fdr=f-144:-144:10 mon=sA"];
const MUTE_GROUP = [": name=s mute=i0"];
// An effect has a model, and settings that depend on the model. The document shows them as plain names and
// as numbers. An empty slot has only the first two.
const EFFECT = [": mdl=sNONE fxmix=f100:0:100"];
const PLATE = [
  ": mdl=sPLATE fxmix=f100:0:100 pdel=f20:0:200 dcy=f1.5:0.2:10 size=f50:2:100 1=f0:-15:15 2=f0:-15:15",
];

function held(spec: string): Held {
  const kind = spec.startsWith("hz") ? "hz" : spec[0] as "s" | "i" | "f";
  const rest = spec.slice(kind.length);
  if (kind === "s") return { kind, value: rest };
  const [value, min, max] = rest.split(":").map(Number);
  return { kind, value, min: min ?? 0, max: max ?? 1 };
}

export class PretendWing {
  /** Every setting it has, by its own address. */
  readonly tree = new Map<string, Held>();
  /** The settings of each input, by the input's address, in the order it hands them over. */
  readonly strips = new Map<string, string[]>();
  /** Every message it has been sent, oldest first. Tests read this to see exactly what reached the board. */
  readonly heard: Message[] = [];
  /** Switched off: it hears nothing and says nothing. */
  off = false;
  /** Addresses it does not answer, as a board on other firmware might not. */
  ignores: (address: string, m: Message) => boolean = () => false;
  /** Lose this many of the next messages it is sent, as a network sometimes does. */
  lose = 0;
  /** The time, so a test can let a subscription run out. */
  now: () => number = () => Date.now();
  #subscriber: { reply: (packet: Uint8Array) => void; until: number } | undefined;

  constructor() {
    const build = (strip: string, groups: string[]) => {
      const names: string[] = [];
      for (const g of groups) {
        const colon = g.indexOf(":");
        const node = g.slice(0, colon);
        for (const item of g.slice(colon + 1).trim().split(" ")) {
          const eq = item.indexOf("=");
          const name = (node ? node + "." : "") + item.slice(0, eq);
          names.push(name);
          this.tree.set(`${strip}/${name.replaceAll(".", "/")}`, held(item.slice(eq + 1)));
        }
      }
      this.strips.set(strip, names);
    };
    for (let n = 1; n <= 40; n++) build(`/ch/${n}`, CHANNEL);
    // The first 24 channels are fed from the board's own sockets, which have preamps. The board answers for
    // a preamp's gain and phantom power at the channel, and does not hand them over with it. What it says
    // for an input with no preamp is not in the document. This one says nothing.
    for (let n = 1; n <= 24; n++) {
      this.tree.set(`/ch/${n}/in/set/$g`, { kind: "f", value: 0, min: -2.5, max: 45 });
      this.tree.set(`/ch/${n}/in/set/$vph`, { kind: "i", value: 0, min: 0, max: 1 });
    }
    for (let n = 1; n <= 8; n++) build(`/aux/${n}`, AUX_INPUT);
    // Whether an input is mono, stereo or mid-side follows its source. The board says so at an address of
    // its own and does not hand it over. Here the channels are mono and the aux inputs stereo.
    for (let n = 1; n <= 40; n++) this.tree.set(`/ch/${n}/in/set/$mode`, { kind: "s", value: "M" });
    for (let n = 1; n <= 8; n++) this.tree.set(`/aux/${n}/in/set/$mode`, { kind: "s", value: "ST" });
    for (let n = 1; n <= 16; n++) build(`/bus/${n}`, BUS);
    for (let n = 1; n <= 4; n++) build(`/main/${n}`, MAIN);
    for (let n = 1; n <= 8; n++) build(`/mtx/${n}`, MATRIX);
    for (let n = 1; n <= 16; n++) build(`/dca/${n}`, DCA);
    for (let n = 1; n <= 8; n++) build(`/mgrp/${n}`, MUTE_GROUP);
    // The first four effect slots have a reverb in them. The rest are empty.
    for (let n = 1; n <= 16; n++) build(`/fx/${n}`, n <= 4 ? PLATE : EFFECT);
  }

  /** How the board writes a value in text. A frequency from 1 kHz up has a k where its point would be. */
  #shown(h: Held): string {
    if (h.kind === "s") return h.value;
    if (h.kind === "i") return String(h.value);
    if (h.kind === "hz" && h.value >= 1000) {
      const [whole, part] = (h.value / 1000).toFixed(2).split(".");
      return `${whole}k${part}`;
    }
    return h.min === -144 && h.value <= -144 ? "-oo" : h.value.toFixed(1);
  }

  /** How the board writes a setting when asked for it at its own address. */
  #answer(address: string, h: Held): Uint8Array {
    if (h.kind === "s") return encode(address, [text(h.value)]);
    const position = (h.value - h.min) / (h.max - h.min);
    // Shown, then as a position from 0 to 1, then the number itself. The real board's fader positions do
    // not run in a straight line. Nothing here depends on that.
    return encode(address, [
      text(this.#shown(h)),
      decimal(position),
      h.kind === "i" ? whole(h.value) : decimal(h.value),
    ]);
  }

  /** How the board writes a change to whoever subscribed with /*S: the address and the value alone. */
  #event(address: string, h: Held): Uint8Array {
    const one: Arg = h.kind === "s" ? text(h.value) : h.kind === "i" ? whole(h.value) : decimal(h.value);
    return encode(address, [one]);
  }

  #put(h: Held, arg: Arg): boolean {
    if (h.kind === "s") {
      if (arg.type !== "s") return false;
      h.value = arg.value;
      return true;
    }
    let n: number;
    if (arg.type === "s") {
      const s = arg.value.trim();
      const k = /^(\d+)k(\d+)$/.exec(s);
      n = s === "-oo" ? h.min : k ? Number(`${k[1]}.${k[2]}`) * 1000 : s === "" ? NaN : Number(s);
    } else {
      n = arg.value;
    }
    if (!Number.isFinite(n)) return false;
    // The board keeps a value inside its range. The document shows it doing so for a fader.
    h.value = clamp(h.kind === "i" ? Math.round(n) : n, h.min, h.max);
    return true;
  }

  /** A whole input, the way the board hands one over: each name written from where the one before it was. */
  handOver(strip: string): string {
    let node: string[] = [];
    let out = "";
    for (const name of this.strips.get(strip)!) {
      const parts = name.split(".");
      let same = 0;
      while (same < node.length && same < parts.length - 1 && node[same] === parts[same]) same++;
      const shown = this.#shown(this.tree.get(`${strip}/${parts.join("/")}`)!);
      // The document shows a value with a colon in it in single quotes. A space and a comma are quoted here
      // too: a guess. A comma left bare would end the value early, so the board has to write it some way.
      const written = /[: ,]/.test(shown) ? `'${shown}'` : shown;
      out += ".".repeat(node.length - same) + parts.slice(same).join(".") + "=" + written + ",";
      node = parts.slice(0, -1);
    }
    return out;
  }

  /** Settings written to an input all at once, in the form it hands them over in. */
  #takeBack(strip: string, written: string): string {
    let node: string[] = [];
    let at = 0;
    let said = "OK";
    while (at < written.length) {
      if (written[at] === ",") {
        at++;
        continue;
      }
      const eq = written.indexOf("=", at);
      if (eq < 0) return "INCOMPLETE DATA";
      let name = written.slice(at, eq);
      let up = 0;
      while (name[up] === ".") up++;
      name = name.slice(up);
      const full = [...node.slice(0, Math.max(0, node.length - up)), ...name.split(".")];
      node = full.slice(0, -1);
      at = eq + 1;
      let value: string;
      if (written[at] === "'") {
        const close = written.indexOf("'", at + 1);
        value = written.slice(at + 1, close);
        at = close + 1;
      } else {
        const comma = written.indexOf(",", at);
        value = written.slice(at, comma < 0 ? written.length : comma);
        at = comma < 0 ? written.length : comma;
      }
      const address = `${strip}/${full.join("/")}`;
      const h = this.tree.get(address);
      // What the board does with the rest after one it cannot take is not in the document. This one goes on.
      if (!h) said = "NODE NOT FOUND";
      else if (!this.#put(h, text(value))) said = "VALUE ERROR";
      else this.#tell(address, h);
    }
    return said;
  }

  #tell(address: string, h: Held): void {
    const s = this.#subscriber;
    if (!this.off && s && this.now() < s.until) s.reply(this.#event(address, h));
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
    if (this.ignores(m.address, m)) return;
    if (m.address === "/?") {
      return reply(encode("/?", [text("WING,192.0.2.10,Pretend,ngc-full,PRETEND,3.0.5")]));
    }
    if (m.address === "/*S") {
      // One subscriber at a time: whoever asked last.
      this.#subscriber = { reply, until: this.now() + SUBSCRIPTION_MS };
      return;
    }
    if (this.strips.has(m.address)) {
      const said = m.args[0];
      if (said?.type !== "s") return;
      if (said.value === "*") return reply(encode(m.address, [text(this.handOver(m.address))]));
      // Settings written back. The document shows the answer coming from the address with a star after it.
      return reply(encode(`${m.address}*`, [text(this.#takeBack(m.address, said.value))]));
    }
    const h = this.tree.get(m.address);
    // What the board says about an address it does not have is not in the document. This one says nothing.
    if (!h) return;
    if (!m.args.length) return reply(this.#answer(m.address, h));
    // A set. The board does not answer one. Whether it tells a subscriber about a change that came over
    // OSC is not in the document. This one does not tell the one who made it.
    // A preamp's gain moves in steps of 2.5 dB.
    if (this.#put(h, m.args[0]) && m.address.endsWith("/$g")) {
      h.value = Math.round(Number(h.value) / 2.5) * 2.5;
    }
  }

  /** Someone changes a setting at the board itself. A subscriber is told. */
  move(address: string, value: number | string): void {
    const h = this.tree.get(address);
    if (!h) throw new Error(`the pretend board has no ${address}`);
    if (!this.#put(h, typeof value === "string" ? text(value) : decimal(value))) {
      throw new Error(`${address} cannot be ${value}`);
    }
    this.#tell(address, h);
  }

  /** What a setting is now. */
  at(address: string): number | string {
    const h = this.tree.get(address);
    if (!h) throw new Error(`the pretend board has no ${address}`);
    return h.value;
  }

  /** Every message it was sent that could have changed something: one with a value, or settings written back. */
  get changes(): Message[] {
    return this.heard.filter((m) => m.args.length > 0 && !(m.args.length === 1 && m.args[0].value === "*"));
  }
}

// Run by itself: answer on the network.
if (import.meta.main) {
  const { createSocket } = await import("node:dgram");
  const board = new PretendWing();
  board.move("/ch/1/name", "Kick");
  board.move("/ch/2/name", "Snare");
  board.move("/ch/9/name", "Lead Vox");
  board.move("/ch/9/send/1/on", 1);
  board.move("/ch/9/send/1/lvl", -6);
  board.move("/ch/9/eq/on", 1);
  board.move("/ch/9/eq/2g", -3.5);
  board.move("/aux/1/name", "Track L");
  const socket = createSocket("udp4");
  socket.on("message", (packet: Uint8Array, from: { address: string; port: number }) => {
    board.handle(new Uint8Array(packet), (answer) => socket.send(answer, from.port, from.address));
  });
  const port = Number(Deno.args[0] ?? 2223);
  socket.bind(port, () => console.log(`A pretend WING is answering on UDP port ${port}. Ctrl+C stops it.`));

  // Its meters, for whoever connects to its own port and asks. Three inputs and the first bus and main are
  // playing, each moving a little, so a meter can be seen to move.
  const { createServer } = await import("node:net");
  const { PretendMeters } = await import("./pretend_meters_test.ts");
  const meters = new PretendMeters();
  const began = Date.now();
  const playing: [strip: string, around: number][] = [
    ["/ch/1", -14],
    ["/ch/2", -20],
    ["/ch/9", -9],
    ["/bus/1", -16],
    ["/main/1", -8],
  ];
  const own = Number(Deno.args[1] ?? 2222);
  createServer((line) => {
    const asked = meters.connect();
    line.on("data", (bytes: Uint8Array) => asked.receive(new Uint8Array(bytes)));
    const tick = setInterval(() => {
      const t = (Date.now() - began) / 1000;
      playing.forEach(([strip, around], i) => {
        const now = around + 6 * Math.sin(t * (1.3 + i * 0.4));
        meters.loud(strip, [now, now - 2]);
      });
      // How often a board sends its meters is not in the document. This sends them twenty times a second.
      if (asked.port !== undefined && line.remoteAddress) {
        for (const d of asked.datagrams()) {
          socket.send(d, asked.port, line.remoteAddress.replace(/^::ffff:/, ""));
        }
      }
    }, 50);
    const end = () => clearInterval(tick);
    line.on("close", end);
    line.on("error", end);
  }).listen(own, () => console.log(`It sends meters to whoever asks on TCP port ${own}.`));

  // Asked who it is on that port, it says, as the document describes: to whoever asked, with the same
  // name, model and firmware it gives over OSC.
  const who = createSocket("udp4");
  who.on("message", (asked: Uint8Array, from: { address: string; port: number }) => {
    if (new TextDecoder().decode(asked) === "WING?") {
      who.send(
        new TextEncoder().encode("WING,192.0.2.10,Pretend,ngc-full,PRETEND,3.0.5"),
        from.port,
        from.address,
      );
    }
  });
  who.bind(own, () => console.log(`It says who it is to whoever asks on UDP port ${own}.`));
}
