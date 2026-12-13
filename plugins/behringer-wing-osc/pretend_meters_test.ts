// The meter side of a pretend WING: what the board does on its own connection when it is asked for meters,
// as the board's documentation describes it. Used by the driver's tests in memory, and by the pretend board
// when it is run by itself. The file is named _test so that it is left out of the package a hub installs.
//
// It is written from Patrick-Gilles Maillot's "WING Remote Protocols", not from a board, and apart from the
// driver's own reading of the same pages. Where the document does not say what the board does, this file
// says so at the place it guesses.

/** How long the board goes on sending a collection after it was last asked. */
export const METERS_MS = 5000;
/** What a strip that sends meters sends: in left and right, out left and right, then gate and dynamics. */
const WORDS = 8;
/** The sorts of strip that can be asked for, by the byte that asks, and how many of each the board has. */
const SORTS: Record<number, [sort: string, count: number]> = {
  0xa0: ["ch", 40],
  0xa1: ["aux", 8],
  0xa2: ["bus", 16],
  0xa3: ["main", 4],
  0xa4: ["mtx", 8],
};
// The document does not say what a meter reads when there is nothing at all. This guesses the least two
// bytes can hold, which is -128 dB.
const SILENCE = -128;

interface Level {
  in: [number, number];
  out: [number, number];
}

/** One program connected to the board's own port. */
export class PretendMeterLine {
  /** Where it asked for its meters to be sent. */
  port: number | undefined;
  /** What it asked for, by the number it gave, and until when each is sent. */
  readonly collections = new Map<number, { strips: string[]; until: number }>();
  /** Every byte it sent on the meter channel, with the stuffing taken out. Tests read this. */
  readonly heard: number[] = [];
  #channel = -1;
  #escaped = false;
  /** What has arrived of a message that is not whole yet. */
  #pending: number[] = [];
  readonly #board: PretendMeters;

  constructor(board: PretendMeters) {
    this.#board = board;
  }

  /** Bytes arrive on the connection, in whatever pieces the network delivers them. */
  receive(bytes: Uint8Array): void {
    for (const b of bytes) {
      if (this.#escaped) {
        this.#escaped = false;
        if (b === 0xde) this.#data(0xdf);
        else if (b >= 0xd0 && b <= 0xdd) this.#channel = b - 0xd0;
        else if (b === 0xdf) {
          this.#data(0xdf);
          this.#escaped = true;
        } else {
          this.#data(0xdf);
          this.#data(b);
        }
      } else if (b === 0xdf) this.#escaped = true;
      else this.#data(b);
    }
    // What arrived together is read together.
    this.#take();
  }

  #data(b: number): void {
    // Only the meter channel is listened to here.
    if (this.#channel !== 3) return;
    this.heard.push(b);
    this.#pending.push(b);
  }

  /** Take every whole message off the front of what has arrived. */
  #take(): void {
    for (;;) {
      const p = this.#pending;
      if (!p.length) return;
      if (p[0] === 0xd3) {
        if (p.length < 3) return;
        this.port = (p[1] << 8) | p[2];
        p.splice(0, 3);
      } else if (p[0] === 0xd4) {
        if (p.length < 5) return;
        const id = ((p[1] << 24) | (p[2] << 16) | (p[3] << 8) | p[4]) >>> 0;
        const until = this.#board.now() + METERS_MS;
        if (p[5] === 0xdc) {
          const end = p.indexOf(0xde, 6);
          if (end < 0) return;
          const strips: string[] = [];
          let sort: [string, number] | undefined;
          for (const b of p.slice(6, end)) {
            if (b >= 0x80) sort = SORTS[b];
            // One the board does not have, or a sort this pretend board does not know, is left out.
            else if (sort && b < sort[1]) strips.push(`/${sort[0]}/${b + 1}`);
          }
          this.collections.set(id, { strips, until });
          p.splice(0, end + 1);
        } else {
          // The number alone: go on sending that collection. A request cut by the network just after its
          // number would be taken for this. The driver sends each request whole.
          const known = this.collections.get(id);
          if (known) known.until = until;
          p.splice(0, 5);
        }
      } else p.shift();
    }
  }

  /** The datagrams the board would send this program now: one for each collection still being sent. */
  datagrams(): Uint8Array[] {
    if (this.port === undefined) return [];
    const out: Uint8Array[] = [];
    for (const [id, c] of this.collections) {
      if (this.#board.now() > c.until) continue;
      const bytes = new Uint8Array(4 + c.strips.length * WORDS * 2);
      const view = new DataView(bytes.buffer);
      view.setUint32(0, id);
      c.strips.forEach((strip, i) => {
        const l = this.#board.level(strip);
        const words = [...l.in, ...l.out, SILENCE, 0, SILENCE, 0];
        words.forEach((db, w) => view.setInt16(4 + (i * WORDS + w) * 2, Math.round(db * 256)));
      });
      out.push(bytes);
    }
    return out;
  }
}

/** The board's meters: how loud each strip is, and who has asked to be told. */
export class PretendMeters {
  /** The time, so a test can let a request run out. */
  now: () => number = () => Date.now();
  readonly #levels = new Map<string, Level>();

  /** A program connects to the board's own port. */
  connect(): PretendMeterLine {
    return new PretendMeterLine(this);
  }

  /** How loud a strip is, in dB: what comes in and what goes out, each left and right. */
  loud(strip: string, into: [number, number], out: [number, number] = into): void {
    this.#levels.set(strip, { in: into, out });
  }

  level(strip: string): Level {
    return this.#levels.get(strip) ?? { in: [SILENCE, SILENCE], out: [SILENCE, SILENCE] };
  }
}
