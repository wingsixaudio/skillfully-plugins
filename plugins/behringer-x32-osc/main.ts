// Behringer X32 and Midas M32, spoken to directly over OSC.
//
// What the board is and where its values live is in x32.ts. The conversation with it is in board.ts.
// This file is the wiring: the settings, the one network connection, and the link to the hub. It is the
// only file here that uses anything of the program it runs in.

import { createSocket, type Socket } from "node:dgram";
import manifest from "./plugin.json" with { type: "json" };
import { X32 } from "./board.ts";
import { EVERYONE, EVERYONE_AT, type Found, line, Looking, question } from "./look.ts";
import { type CommandOutcome, runPlugin, type SettingsField } from "./sdk.ts";
import { PORT, unread } from "./x32.ts";

/** The hub wants a full state within three seconds of starting a driver. The first reading gets two. */
const FIRST_READING_MS = 2000;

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
      ? "Choose a board that answered on this network, or type its IP address, from its Setup screen, under Network."
      : "The board's IP address, from its Setup screen, under Network. For example 192.168.1.60.",
  },
  {
    id: "subscribe",
    label: "Hear changes as they happen",
    kind: "toggle",
    default: true,
    help:
      "The board tells up to four programs at a time about each change, and this is one of them. Turn it off if another program that is connected to the board stops following it. Off, every value is read again once a minute.",
  },
  {
    id: "meters",
    label: "Read the meters",
    kind: "toggle",
    default: true,
    help:
      "How loud each input, bus, matrix and main is right now, twenty times a second. Turn it off on a slow or crowded network.",
  },
];

let socket: Socket | undefined;
let x32: X32 | undefined;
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
  udp.on("message", (packet: Uint8Array, from: { address: string }) => {
    if (heard.hear(new Uint8Array(packet), from.address)) found(heard.list());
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
      udp.send(question(), PORT, EVERYONE);
    } catch { /* not sent is the same as nobody answering */ }
  };
  ask();
  if (!hasAddress) looking = setInterval(ask, LOOK_EVERY_MS);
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
    const board = new X32(
      (packet) => {
        try {
          udp.send(packet, PORT, host);
        } catch { /* not sent is the same as not answered, and the beat reports that */ }
      },
      {
        changed: (values) => link.changed(values),
        replaced: () => link.replaced(),
        meters: (values) => link.meters(values),
        health: (status, reason) => link.health(status, reason),
        event: (name, data) => link.event(name, data),
      },
    );
    x32 = board;
    board.setMode(mode);
    board.subscribe = settings.subscribe !== false;
    board.metering = settings.meters !== false;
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
    await board.start(FIRST_READING_MS);
  },

  fullState: () => x32?.values() ?? unread(),

  async command(set) {
    if (x32) return await x32.set(set);
    const errors: CommandOutcome["errors"] = {};
    for (const key of Object.keys(set)) errors[key] = refusal("The board's address is not filled in.");
    return { values: {}, errors };
  },

  mode: (mode) => x32?.setMode(mode),

  stop() {
    clearInterval(looking);
    looker?.close();
    x32?.close();
    socket?.close();
  },
});
