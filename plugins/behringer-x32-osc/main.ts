// Behringer X32 and Midas M32, spoken to directly over OSC.
//
// What the board is and where its values live is in x32.ts. The conversation with it is in board.ts.
// This file is the wiring: the settings, the one network connection, and the link to the hub. It is the
// only file here that uses anything of the program it runs in.

import { createSocket, type Socket } from "node:dgram";
import manifest from "./plugin.json" with { type: "json" };
import { X32 } from "./board.ts";
import { type CommandOutcome, runPlugin, type SettingsField } from "./sdk.ts";
import { PORT, unread } from "./x32.ts";

/** The hub wants a full state within three seconds of starting a driver. The first reading gets two. */
const FIRST_READING_MS = 2000;

const form: SettingsField[] = [
  {
    id: "host",
    label: "Board address",
    kind: "text",
    help: "The board's IP address, from its Setup screen, under Network. For example 192.168.1.60.",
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
      "How loud each input and bus is right now, twenty times a second. Turn it off on a slow or crowded network.",
  },
];

let socket: Socket | undefined;
let x32: X32 | undefined;

const refusal = (message: string): CommandOutcome["errors"][string] => ({
  code: "device_unreachable",
  message,
});

const link = runPlugin(manifest, {
  async start(settings, mode) {
    link.settings(form);
    const host = String(settings.host ?? "").trim();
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
    x32?.close();
    socket?.close();
  },
});
