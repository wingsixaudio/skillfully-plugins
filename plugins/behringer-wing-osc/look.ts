// Looking for a board on the local network.
//
// A board says who it is to whoever sends it five letters, WING?, on its own port: the word WING, then its
// address, name, model, serial number and firmware, separated by commas. Sent to everyone on the network at
// once, every board that hears it answers for itself. That is all this file does: it makes the question,
// and reads who answered.
//
// The question is the same five bytes every time and changes nothing. It is the only thing ever sent to
// everyone.
//
// This is written from the protocol document, which says the question is sent to a board's address and that
// the maker's own library finds a board by asking the whole network. That a board answers when everyone is
// asked at once has not been tried on one.
//
// What comes back is from the network, and anything on the network can answer. So what is kept of an
// answer is small, and none of it is trusted for anything but showing to a person: where it came from, as
// the network says and not as the answer claims, and three short pieces of plain text. The serial number is
// not kept. A person picks a board. Nothing here fills in an address by itself.

import { NATIVE_PORT } from "./meters.ts";

/** Everyone on the local network. */
export const EVERYONE = "255.255.255.255";
/** Where the question goes: the board's own port. */
export const ASK_PORT = NATIVE_PORT;
/** What looking needs to be allowed to reach, as the hub is asked for it. */
export const EVERYONE_AT = `${EVERYONE}:${ASK_PORT}`;

/** The most boards that are offered. A room has one or two. */
const MOST = 8;
/** An answer longer than this is not one. */
const LONGEST = 300;

/** A board that answered. */
export interface Found {
  /** Where the answer came from. */
  address: string;
  name: string;
  model: string;
  firmware: string;
}

/** The question, as the bytes that are sent. */
export const question = (): Uint8Array => new TextEncoder().encode("WING?");

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
/** Text a person is shown: what can be printed, and no more of it than fits on a line. */
const plain = (text: string | undefined) => (text ?? "").replace(/[^\x20-\x7e]/g, "").trim().slice(0, 40);

/** Who has answered so far. */
export class Looking {
  #found = new Map<string, Found>();

  /**
   * Take in something that arrived, with the address it arrived from. True when it was a board that had
   * not answered before, or one that now answers differently.
   */
  hear(datagram: Uint8Array, from: string): boolean {
    if (!IPV4.test(from) || datagram.length > LONGEST) return false;
    // Each byte is read as one letter, so nothing in an answer can be more than it looks.
    const parts = String.fromCharCode(...datagram).split(",");
    // The word, then five things. Fewer is not a board's answer.
    if (parts[0] !== "WING" || parts.length < 6) return false;
    const found = { address: from, name: plain(parts[2]), model: plain(parts[3]), firmware: plain(parts[5]) };
    const had = this.#found.get(from);
    if (had && had.name === found.name && had.model === found.model && had.firmware === found.firmware) {
      return false;
    }
    if (!had && this.#found.size >= MOST) return false;
    this.#found.set(from, found);
    return true;
  }

  /** Everyone who answered, in the order of their addresses, so the list does not jump about. */
  list(): Found[] {
    const number = (a: string) => a.split(".").reduce((n, part) => n * 256 + Number(part), 0);
    return [...this.#found.values()].sort((a, b) => number(a.address) - number(b.address));
  }
}

/** A board as one line for a person choosing between them. */
export function line(found: Found): string {
  const what = [found.model, found.firmware && `firmware ${found.firmware}`].filter(Boolean).join(", ");
  return `${found.name || "A board with no name"}${what ? ` (${what})` : ""}`;
}
