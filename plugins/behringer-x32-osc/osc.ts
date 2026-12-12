// Open Sound Control 1.0 messages, as bytes. Only what a mixing board's remote protocol uses: an address
// and arguments that are text, whole numbers, decimals or a block of bytes. Nothing here knows about any
// board.

export type Arg =
  | { type: "s"; value: string }
  | { type: "i"; value: number }
  | { type: "f"; value: number }
  | { type: "b"; value: Uint8Array };

export interface Message {
  address: string;
  args: Arg[];
}

export const text = (value: string): Arg => ({ type: "s", value });
export const whole = (value: number): Arg => ({ type: "i", value });
export const decimal = (value: number): Arg => ({ type: "f", value });
export const block = (value: Uint8Array): Arg => ({ type: "b", value });

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: false });

/** Text ends with a zero and is then filled with zeros to a multiple of four bytes. */
function padded(s: string): Uint8Array {
  const bytes = enc.encode(s);
  const out = new Uint8Array((bytes.length + 4) & ~3);
  out.set(bytes);
  return out;
}

/**
 * One message as the bytes of one datagram. An address begins with a slash. `bare` allows one that does
 * not, for a device that answers with one.
 */
export function encode(address: string, args: Arg[] = [], bare = false): Uint8Array {
  if (!address.startsWith("/") && !(bare && /^[a-z]+$/.test(address))) {
    throw new Error(`not an OSC address: ${address}`);
  }
  const parts: Uint8Array[] = [padded(address), padded("," + args.map((a) => a.type).join(""))];
  for (const a of args) {
    if (a.type === "s") {
      parts.push(padded(a.value));
    } else if (a.type === "b") {
      // A block of bytes is its length, then the bytes, filled with zeros to a multiple of four.
      const out = new Uint8Array(4 + ((a.value.length + 3) & ~3));
      new DataView(out.buffer).setInt32(0, a.value.length);
      out.set(a.value, 4);
      parts.push(out);
    } else {
      const four = new Uint8Array(4);
      const view = new DataView(four.buffer);
      if (a.type === "i") {
        if (!Number.isInteger(a.value) || a.value < -2147483648 || a.value > 2147483647) {
          throw new Error(`not a 32-bit whole number: ${a.value}`);
        }
        view.setInt32(0, a.value);
      } else {
        if (!Number.isFinite(a.value)) throw new Error(`not a number: ${a.value}`);
        view.setFloat32(0, a.value);
      }
      parts.push(four);
    }
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/**
 * Read one datagram. Null for anything that is not a whole, well-formed message this file understands:
 * a datagram comes from the network, so nothing about it is taken on trust. A bundle is not read. An
 * address begins with a slash, unless it is one of the words in `bare`: a device may answer with an
 * address that has none, and whoever calls this says which ones it expects.
 */
export function decode(bytes: Uint8Array, bare: readonly string[] = []): Message | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  const str = (): string | null => {
    let end = at;
    while (end < bytes.length && bytes[end] !== 0) end++;
    if (end >= bytes.length) return null; // no closing zero
    const s = dec.decode(bytes.subarray(at, end));
    at = (end + 4) & ~3;
    return at <= bytes.length ? s : null;
  };
  const address = str();
  if (address === null || !(address.startsWith("/") || bare.includes(address))) return null;
  // A message with no arguments may leave the type tags out altogether.
  if (at === bytes.length) return { address, args: [] };
  const tags = str();
  if (tags === null || !tags.startsWith(",")) return null;
  const args: Arg[] = [];
  for (const tag of tags.slice(1)) {
    if (tag === "s") {
      const value = str();
      if (value === null) return null;
      args.push({ type: "s", value });
    } else if (tag === "i" || tag === "f") {
      if (at + 4 > bytes.length) return null;
      args.push({ type: tag, value: tag === "i" ? view.getInt32(at) : view.getFloat32(at) });
      at += 4;
    } else if (tag === "b") {
      if (at + 4 > bytes.length) return null;
      const size = view.getInt32(at);
      at += 4;
      if (size < 0 || at + size > bytes.length) return null;
      args.push({ type: "b", value: bytes.slice(at, at + size) });
      at += (size + 3) & ~3;
    } else {
      return null; // a kind of argument this file does not read
    }
  }
  return { address, args };
}
