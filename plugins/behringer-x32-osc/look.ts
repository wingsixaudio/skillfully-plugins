// Looking for a board on the local network.
//
// A board answers one question, "who is there", whoever asks it. Sent to everyone on the network at once,
// every board that hears it answers for itself, with its name, its model and its firmware. That is how the
// board's own apps find it, and it is all this file does: it makes the question, and reads who answered.
//
// The question has nothing after its address, so it changes nothing. It is the only thing ever sent to
// everyone, and it is the same bytes every time.
//
// What comes back is from the network, and anything on the network can answer. So what is kept of an
// answer is small, and none of it is trusted for anything but showing to a person: where it came from, as
// the network says and not as the answer claims, and three short pieces of plain text. A person picks a
// board. Nothing here fills in an address by itself.

import { decode, encode } from "./osc.ts";
import { identityIn, PORT, WHO } from "./x32.ts";

/** Everyone on the local network. */
export const EVERYONE = "255.255.255.255";
/** What looking needs to be allowed to reach, as the hub is asked for it. */
export const EVERYONE_AT = `${EVERYONE}:${PORT}`;

/** The most boards that are offered. A room has one or two. */
const MOST = 8;

/** A board that answered. */
export interface Found {
  /** Where the answer came from. */
  address: string;
  name: string;
  model: string;
  firmware: string;
}

/** The question, as the bytes that are sent. */
export const question = (): Uint8Array => encode(WHO, []);

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
/** Text a person is shown: what can be printed, and no more of it than fits on a line. */
const plain = (text: string) => text.replace(/[^\x20-\x7e]/g, "").trim().slice(0, 40);

/** Who has answered so far. */
export class Looking {
  #found = new Map<string, Found>();

  /**
   * Take in something that arrived, with the address it arrived from. True when it was a board that had
   * not answered before, or one that now answers differently.
   */
  hear(packet: Uint8Array, from: string): boolean {
    if (!IPV4.test(from)) return false;
    let who;
    try {
      const said = decode(packet);
      who = said?.address === WHO ? identityIn(said.args) : undefined;
    } catch {
      return false;
    }
    if (!who) return false;
    const found = {
      address: from,
      name: plain(who.name),
      model: plain(who.model),
      firmware: plain(who.firmware),
    };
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
