// A plan and the place in it: which item is on now, and what the hub is told about it.
//
// The place is kept here. Next, Back and Start over move it. Where a team asks for it, and until someone
// presses Next, the place is worked out from the clock: an estimate, and said to be one.

import type { Item, Occasion, Scheduled } from "./planning_center.ts";
import type { Row, Values } from "./sdk.ts";

/** The same rows as before are kept as they are, so a list is told to the hub again only when it has changed. */
const kept = (was: Row[], now: Row[]): Row[] => (JSON.stringify(was) === JSON.stringify(now) ? was : now);

export interface Kept {
  plan: string;
  place: number;
  started: string;
}

export class Plan {
  occasion: Occasion | undefined;
  items: Item[] = [];
  /** When the plan was last read. */
  updated = "";
  /** The order and who is on, as the lists the hub is told. */
  #order: Row[] = [];
  #people: Row[] = [];
  /** 0 before the first item, 1 to the number of items while one is on, one more after the last. */
  #place = 0;
  #started = "";
  /** Someone has moved the place for this occasion, so the clock no longer decides it. */
  #pressed = false;

  constructor(public clock = false) {}

  /** Take what was just read. A different occasion starts from before its first item. */
  load(occasion: Occasion | undefined, items: Item[], now: Date, people: Scheduled[] = []): void {
    if (occasion?.id !== this.occasion?.id) (this.#place = 0), (this.#started = ""), (this.#pressed = false);
    this.occasion = occasion;
    this.items = items;
    // A row has every field its list names and nothing else. A title is cut to what the list allows.
    this.#order = kept(
      this.#order,
      items.slice(0, 200).map((item, i) => ({
        number: i + 1,
        title: item.title.slice(0, 120),
        kind: item.kind,
        length: item.length,
        part: item.part,
        key: item.key,
        description: item.description,
        tempo: item.tempo,
        meter: item.meter,
      })),
    );
    this.#people = kept(
      this.#people,
      people.map((p) => ({
        name: p.name,
        team: p.team,
        position: p.position,
        status: p.status,
        // Left out when Planning Center gave none: the hub's list lets it be.
        ...(p.person ? { person: p.person } : {}),
      })),
    );
    this.updated = now.toISOString();
    // An order that got shorter cannot leave the place past its end.
    if (this.#place > items.length + 1) this.#place = items.length + 1;
  }

  /** Go on with what was kept from before a restart, when it is still the same occasion. */
  resume(kept: Kept | undefined): void {
    if (!kept || kept.plan !== this.occasion?.id || !Number.isInteger(kept.place)) return;
    this.#place = Math.min(Math.max(kept.place, 0), this.items.length + 1);
    this.#started = typeof kept.started === "string" ? kept.started : "";
    this.#pressed = true;
  }

  get kept(): Kept | undefined {
    return this.occasion && this.#pressed
      ? { plan: this.occasion.id, place: this.#place, started: this.#started }
      : undefined;
  }

  move(what: "advance" | "back" | "restart", now: Date): void {
    const from = this.at(now).place;
    const to = what === "restart"
      ? 0
      : what === "advance"
      ? Math.min(from + 1, this.items.length + 1)
      : Math.max(from - 1, 0);
    // Start over hands the place back to the clock, where the clock is in use.
    this.#pressed = what !== "restart";
    if (to !== from || !this.#started) this.#started = now.toISOString();
    this.#place = to;
  }

  /** Where the plan is now, and how that is known. */
  at(now: Date): { place: number; started: string; by: "button" | "clock" } {
    if (this.#pressed || !this.clock) return { place: this.#place, started: this.#started, by: "button" };
    return { ...this.#byClock(now), by: "clock" };
  }

  /** The item a service time has reached, going by each item's length. Items before and after are not timed. */
  #byClock(now: Date): { place: number; started: string } {
    const t = now.getTime();
    const time = (this.occasion?.times ?? []).find((x) =>
      x.kind === "service" && Date.parse(x.starts) <= t && (!x.ends || t < Date.parse(x.ends))
    );
    if (!time) return { place: 0, started: "" };
    let from = Date.parse(time.starts);
    for (const [i, item] of this.items.entries()) {
      if (item.part !== "during" || item.length <= 0) continue;
      const until = from + item.length * 1000;
      if (t < until) return { place: i + 1, started: new Date(from).toISOString() };
      from = until;
    }
    return { place: this.items.length + 1, started: "" };
  }

  /** Every value of the plan capability, as it stands now. */
  values(now: Date): Values {
    const { place, started, by } = this.at(now);
    const on = this.items[place - 1], next = this.items[place];
    // The plan's times as they are, by the clock: the first that has not started, and one under way.
    const t = now.getTime(), times = this.occasion?.times ?? [];
    const coming = times.find((x) => Date.parse(x.starts) > t);
    const under = times.find((x) => Date.parse(x.starts) <= t && !!x.ends && t < Date.parse(x.ends));
    return {
      "plan/time/next/starts": coming?.starts ?? "",
      "plan/time/next/ends": coming?.ends ?? "",
      "plan/time/next/kind": coming?.kind ?? "",
      "plan/time/next/name": coming?.name ?? "",
      "plan/time/now/kind": under?.kind ?? "",
      "plan/time/now/name": under?.name ?? "",
      "plan/time/now/ends": under?.ends ?? "",
      "plan/next/title": this.occasion?.title ?? "",
      "plan/next/starts": this.occasion?.starts ?? "",
      "plan/updated": this.updated,
      "plan/now/running": !!on,
      "plan/now/by": by,
      "plan/now/items": this.items.length,
      "plan/now/item/number": on ? place : 0,
      "plan/now/item/title": on?.title ?? "",
      "plan/now/item/kind": on?.kind ?? "",
      "plan/now/item/key": on?.key ?? "",
      "plan/now/item/length": on?.length ?? 0,
      "plan/now/item/started": on ? started : "",
      "plan/now/item/part": on?.part ?? "",
      "plan/now/item/description": on?.description ?? "",
      "plan/now/item/tempo": on?.tempo ?? 0,
      "plan/now/item/meter": on?.meter ?? "",
      "plan/now/next/title": next?.title ?? "",
      "plan/now/next/kind": next?.kind ?? "",
      "plan/now/next/description": next?.description ?? "",
      "plan/items": this.#order,
      "plan/people": this.#people,
    };
  }
}
