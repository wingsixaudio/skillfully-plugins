// Behringer WING, spoken to directly over OSC.
//
// What the board is and where its values live is in wing.ts. The conversation with it is in board.ts.
// This file is the wiring: the settings, the one network connection, and the link to the hub.

import { createSocket, type Socket } from "node:dgram";
import manifest from "./plugin.json" with { type: "json" };
import { Wing } from "./board.ts";
import { type CommandOutcome, runPlugin, type SettingsField } from "./sdk.ts";
import { PORT, unread } from "./wing.ts";

/** The hub wants a full state within three seconds of starting a driver. The first reading gets two. */
const FIRST_READING_MS = 2000;

const form: SettingsField[] = [
  {
    id: "host",
    label: "Board address",
    kind: "text",
    help: "The board's IP address, from its network settings. For example 192.168.1.50.",
  },
  {
    id: "subscribe",
    label: "Hear changes as they happen",
    kind: "toggle",
    default: false,
    help:
      "The board lets one program at a time subscribe to its changes over OSC. Turn this on only when nothing else subscribes to this board that way, such as a Companion module for it. Off, every value is read again every 30 seconds.",
  },
];

let socket: Socket | undefined;
let wing: Wing | undefined;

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
    wing?.close();
    socket?.close();
  },
});
