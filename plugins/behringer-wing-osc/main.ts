// Behringer WING, spoken to directly over OSC.
//
// What the board is and where its values live is in wing.ts. The conversation with it is in board.ts.
// What is said about its meters is in meters.ts. This file is the wiring: the settings, the network
// connections, and the link to the hub.

import { createSocket, type Socket } from "node:dgram";
import { connect, type Socket as Line } from "node:net";
import manifest from "./plugin.json" with { type: "json" };
import { Wing } from "./board.ts";
import { ASK_PORT, EVERYONE, EVERYONE_AT, type Found, line, Looking, question } from "./look.ts";
import { Meters, NATIVE_PORT } from "./meters.ts";
import { type CommandOutcome, runPlugin, type SettingsField } from "./sdk.ts";
import { PORT, unread } from "./wing.ts";

/** The hub wants a full state within three seconds of starting a driver. The first reading gets two. */
const FIRST_READING_MS = 2000;
/** How long after the board's own connection is lost, or could not be made, it is tried again. */
const REDIAL_MS = 5000;
/** How often a board is looked for while this driver has not been told where one is. */
const LOOK_EVERY_MS = 10_000;

/** The settings, with the boards that answered on this network offered where the address is typed. */
const formWith = (found: Found[]): SettingsField[] => [
  {
    id: "host",
    label: "Board address",
    kind: "text",
    ...(found.length ? { choices: found.map((f) => ({ id: f.address, label: line(f) })) } : {}),
    help: found.length
      ? "Choose a board that answered on this network, or type its IP address, from its network settings."
      : "The board's IP address, from its network settings. For example 192.168.1.50.",
  },
  {
    id: "subscribe",
    label: "Hear changes as they happen",
    kind: "toggle",
    default: false,
    help:
      "The board lets one program at a time subscribe to its changes over OSC. Turn this on only when nothing else subscribes to this board that way, such as a Companion module for it. Off, every value is read again every 30 seconds.",
  },
  {
    id: "meters",
    label: "Read the meters",
    kind: "toggle",
    default: true,
    help:
      "How loud each input, bus, main and matrix is right now. The board sends its meters over a second connection, which is one of the few it allows at a time. Turn this off if another program cannot connect to the board, or on a slow or crowded network.",
  },
];

let socket: Socket | undefined;
let wing: Wing | undefined;
let looker: Socket | undefined;
let looking: ReturnType<typeof setInterval> | undefined;

/**
 * Ask everyone on the network who is a board, and offer whoever answers where the address is typed. With
 * no address yet, it goes on asking now and then, so a board that is switched on later turns up.
 *
 * Looking is asked for in the manifest, and a superuser may not have allowed it. Then nothing is looked
 * for and the address is typed, as before.
 */
async function look(hasAddress: boolean, found: (boards: Found[]) => void): Promise<void> {
  const [answers, everyone] = await Promise.all([
    Deno.permissions.query({ name: "net", host: "0.0.0.0:0" }),
    Deno.permissions.query({ name: "net", host: EVERYONE_AT }),
  ]);
  if (answers.state !== "granted" || everyone.state !== "granted") return;
  const heard = new Looking();
  const udp = createSocket("udp4");
  looker = udp;
  udp.on("error", () => {});
  udp.on("message", (datagram: Uint8Array, from: { address: string }) => {
    if (heard.hear(new Uint8Array(datagram), from.address)) found(heard.list());
  });
  await new Promise<void>((ready) => udp.bind(0, ready));
  try {
    udp.setBroadcast(true);
  } catch {
    // This computer will not send to everyone. The address is typed.
    return;
  }
  const ask = () => {
    try {
      udp.send(question(), ASK_PORT, EVERYONE);
    } catch { /* not sent is the same as nobody answering */ }
  };
  ask();
  if (!hasAddress) looking = setInterval(ask, LOOK_EVERY_MS);
}
/** Ends the reading of meters: both of its connections, and any wait to try again. */
let stopMeters: (() => void) | undefined;

/**
 * Read the board's meters. They do not come over OSC: they are asked for on the board's own connection and
 * arrive as datagrams at a port of this driver's. Asking changes nothing on the board, so it is done in
 * Listen too. A board that cannot be reached that way is tried again, and everything else goes on without.
 */
async function readMeters(host: string): Promise<void> {
  // Reaching somewhere the hub has not allowed would end this program, so it is asked about first. A hub
  // that allowed an earlier version of this driver has not allowed this, and is asking a superuser now.
  const may = await Deno.permissions.query({ name: "net", host: `${host}:${NATIVE_PORT}` });
  if (may.state !== "granted") return link.event("console.meters.waiting");
  const udp = createSocket("udp4");
  let line: Line | undefined;
  let again: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const meters = new Meters(
    (bytes) => {
      try {
        line?.write(bytes);
      } catch { /* not sent is the same as a lost connection, which is dialed again */ }
    },
    { meters: (values) => link.meters(values), event: (name, data) => link.event(name, data) },
  );
  udp.on("message", (datagram: Uint8Array) => meters.receive(new Uint8Array(datagram)));
  udp.on("error", () => {});
  await new Promise<void>((ready) => udp.bind(0, ready));
  const dial = () => {
    if (stopped) return;
    const made = connect({ host, port: NATIVE_PORT });
    line = made;
    made.setNoDelay(true);
    made.on("connect", () => meters.open(udp.address().port));
    // Whatever the board says on this connection is not for this driver. It is read so that it does not pile up.
    made.on("data", () => {});
    made.on("error", () => {});
    made.on("close", () => {
      meters.shut();
      if (line === made) line = undefined;
      if (!stopped) again = setTimeout(dial, REDIAL_MS);
    });
  };
  dial();
  stopMeters = () => {
    stopped = true;
    clearTimeout(again);
    meters.shut();
    line?.destroy();
    udp.close();
  };
}

const refusal = (message: string): CommandOutcome["errors"][string] => ({
  code: "device_unreachable",
  message,
});

const link = runPlugin(manifest, {
  async start(settings, mode) {
    link.settings(formWith([]));
    const host = String(settings.host ?? "").trim();
    look(!!host, (boards) => {
      link.settings(formWith(boards));
      if (!host) {
        link.health(
          "down",
          boards.length === 1
            ? `Settings incomplete. Found ${line(boards[0])} at ${
              boards[0].address
            }: choose it in this device's settings.`
            : "Settings incomplete. Boards were found on this network: choose one in this device's settings.",
        );
      }
    }).catch(() => {});
    if (!host) return link.health("down", "Settings incomplete. Type the board's address.");

    const udp = createSocket("udp4");
    socket = udp;
    const board = new Wing(
      (packet) => {
        try {
          udp.send(packet, PORT, host);
        } catch { /* not sent is the same as not answered, and the beat reports that */ }
      },
      {
        changed: (values) => link.changed(values),
        replaced: () => link.replaced(),
        health: (status, reason) => link.health(status, reason),
        event: (name, data) => link.event(name, data),
      },
    );
    wing = board;
    board.setMode(mode);
    board.subscribe = settings.subscribe === true;
    udp.on("message", (packet: Uint8Array) => board.receive(new Uint8Array(packet)));
    // The board answers to the port a question came from, so one has to be open before anything is asked.
    // Opening one that the hub has not allowed would end this program, so it is asked about first. The hub
    // is already putting the question to a superuser, because the manifest asks for it.
    const may = await Deno.permissions.query({ name: "net", host: "0.0.0.0:0" });
    if (may.state !== "granted") {
      return link.health(
        "down",
        "Waiting to be allowed to listen for the board's answers. See this device's network requests.",
      );
    }
    await new Promise<void>((ready) => udp.bind(0, ready));
    // After that, not being able to send is the board not being reachable. The beat reports it.
    udp.on("error", () => {});
    if (settings.meters !== false) await readMeters(host);
    await board.start(FIRST_READING_MS);
  },

  fullState: () => wing?.values() ?? unread(),

  async command(set) {
    if (wing) return await wing.set(set);
    const errors: CommandOutcome["errors"] = {};
    for (const key of Object.keys(set)) errors[key] = refusal("The board's address is not filled in.");
    return { values: {}, errors };
  },

  mode: (mode) => wing?.setMode(mode),

  stop() {
    clearInterval(looking);
    looker?.close();
    stopMeters?.();
    wing?.close();
    socket?.close();
  },
});
