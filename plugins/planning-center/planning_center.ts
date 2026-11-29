// Reading from Planning Center Services, and turning what it says into a plan the hub understands.
//
// Everything here reads. There is one place a request is made (Client.get) and it can only GET.
// Field names are Planning Center's, as its API answered on 2026-11-28 at version 2018-11-01.

export const API = "https://api.planningcenteronline.com";
export const AGENT = "Skillfully (https://github.com/wingsixaudio/skillfully-plugins)";
export const VERSION = "2018-11-01";

export interface Item {
  title: string;
  kind: "song" | "header" | "media" | "item";
  key: string;
  /** Seconds. 0 when the plan does not say. */
  length: number;
  part: "before" | "during" | "after";
  /** What the plan says happens in the item. Empty when it says nothing. */
  description: string;
  /** Beats a minute, for a song whose arrangement says. 0 otherwise. */
  tempo: number;
  /** Such as 4/4. Empty when the arrangement does not say. */
  meter: string;
}
export interface Time {
  kind: "rehearsal" | "service" | "other";
  name: string;
  starts: string;
  ends: string;
}
export interface Occasion {
  id: string;
  title: string;
  /** When its first service time starts, or failing that its first time of any kind. */
  starts: string;
  times: Time[];
}

/** One thing a person is down to do on a plan. A name and what they are doing: nothing else about anyone. */
export interface Scheduled {
  /** Planning Center's own id for the person: the same from one plan to the next. Empty when it gave none. */
  person: string;
  name: string;
  team: string;
  position: string;
  status: "confirmed" | "unconfirmed" | "declined";
}

/** The id and secret were refused, or may not read this. Asking again will not help. */
export class Refused extends Error {
  /** True when it was the application ID and secret that were refused, not one thing this user asked for. */
  constructor(message: string, readonly signIn = false) {
    super(message);
  }
}
/** There is nothing at that address: a plan that has been removed, say. */
export class NotFound extends Error {}

export type Get = (
  url: string,
  init: { method: "GET"; headers: Record<string, string> },
) => Promise<Response>;

/** A resource as JSON:API gives it. */
interface Resource {
  id: string;
  type: string;
  attributes?: Record<string, unknown>;
  relationships?: Record<
    string,
    { data?: { id: string; type: string } | { id: string; type: string }[] | null }
  >;
}
interface Answer {
  data?: Resource | Resource[];
  included?: Resource[];
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const number = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

export class Client {
  /** What Planning Center last said about its limit: how many requests, in how many seconds, and how many used. */
  pace: { limit: number; period: number; count: number } | undefined;
  #auth: string;

  constructor(
    id: string,
    secret: string,
    private fetch: Get,
    private wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {
    this.#auth = "Basic " + btoa(`${id}:${secret}`);
  }

  /** GET one path. Slows down when told to, and when more than half of the allowance is used. */
  async get(path: string): Promise<Answer> {
    if (this.pace && this.pace.count >= this.pace.limit / 2) await this.wait(this.pace.period * 1000);
    for (let attempt = 0;; attempt++) {
      const r = await this.fetch(API + path, {
        method: "GET",
        headers: { Authorization: this.#auth, "User-Agent": AGENT, "X-PCO-API-Version": VERSION },
      });
      const said = (name: string) => Number(r.headers.get(name));
      const limit = said("X-PCO-API-Request-Rate-Limit"), period = said("X-PCO-API-Request-Rate-Period");
      if (limit > 0 && period > 0) {
        this.pace = { limit, period, count: said("X-PCO-API-Request-Rate-Count") || 0 };
      }
      if (r.status === 429 && attempt === 0) {
        await r.body?.cancel();
        // As long as it says, and never longer than a minute for one request.
        await this.wait(Math.min(Math.max(said("Retry-After") || 1, 1), 60) * 1000);
        continue;
      }
      if (r.status === 401 || r.status === 403) {
        await r.body?.cancel();
        throw new Refused(
          r.status === 401
            ? "Planning Center refused the application ID and secret"
            : "This Planning Center user cannot read that",
          r.status === 401,
        );
      }
      if (!r.ok) {
        await r.body?.cancel();
        if (r.status === 404) throw new NotFound("Planning Center has nothing there");
        throw new Error(`Planning Center answered ${r.status}`);
      }
      return await r.json() as Answer;
    }
  }
}

const list = (a: Answer): Resource[] => (Array.isArray(a.data) ? a.data : a.data ? [a.data] : []);

/** The service types this user can see, in Planning Center's order. */
export async function serviceTypes(c: Client): Promise<{ id: string; name: string }[]> {
  const a = await c.get("/services/v2/service_types?per_page=100&order=sequence");
  return list(a).map((t) => ({ id: t.id, name: text(t.attributes?.name) || t.id }));
}

const TIME_KINDS = ["rehearsal", "service", "other"] as const;

function occasionOf(plan: Resource, included: Resource[]): Occasion {
  const mine = plan.relationships?.plan_times?.data;
  const ids = new Set((Array.isArray(mine) ? mine : []).map((t) => t.id));
  const times = included
    .filter((r) => r.type === "PlanTime" && ids.has(r.id) && text(r.attributes?.starts_at))
    .map((r): Time => {
      const kind = text(r.attributes?.time_type);
      return {
        kind: (TIME_KINDS as readonly string[]).includes(kind) ? (kind as Time["kind"]) : "other",
        name: text(r.attributes?.name).trim(),
        starts: text(r.attributes?.starts_at),
        ends: text(r.attributes?.ends_at),
      };
    })
    .sort((x, y) => x.starts.localeCompare(y.starts));
  const at = plan.attributes ?? {};
  return {
    id: plan.id,
    title: (text(at.title) || text(at.series_title) || text(at.dates)).slice(0, 200),
    starts: (times.find((t) => t.kind === "service") ?? times[0])?.starts ?? text(at.sort_date),
    times,
  };
}

const plansOf = (serviceType: string) =>
  `/services/v2/service_types/${encodeURIComponent(serviceType)}/plans`;

/** The next plan of a service type, with its times. Nothing when there is none. */
export async function nextOccasion(c: Client, serviceType: string): Promise<Occasion | undefined> {
  const a = await c.get(
    `${plansOf(serviceType)}?filter=future&order=sort_date&per_page=1&include=plan_times`,
  );
  const plan = list(a)[0];
  return plan && occasionOf(plan, a.included ?? []);
}

/** One plan, read again by its id. Nothing when it is no longer there. */
export async function occasionById(
  c: Client,
  serviceType: string,
  id: string,
): Promise<Occasion | undefined> {
  try {
    const a = await c.get(`${plansOf(serviceType)}/${encodeURIComponent(id)}?include=plan_times`);
    const plan = list(a)[0];
    return plan && occasionOf(plan, a.included ?? []);
  } catch (err) {
    if (err instanceof NotFound) return undefined;
    throw err;
  }
}

/** When the last of an occasion's times ends. 0 when it has no times. */
export function lastEnd(o: Occasion): number {
  return Math.max(0, ...o.times.map((t) => Date.parse(t.ends || t.starts)));
}

/**
 * Whether now is close to one of an occasion's times: from `before` ahead of it to `after` past its end.
 * Each time is taken by itself, so a rehearsal on Thursday does not make Friday close to Sunday.
 */
export function near(o: Occasion | undefined, now: number, before: number, after: number): boolean {
  return (o?.times ?? []).some((t) =>
    now >= Date.parse(t.starts) - before && now <= Date.parse(t.ends || t.starts) + after
  );
}

const KINDS = ["song", "header", "media", "item"] as const;
const PARTS: Record<string, Item["part"]> = { pre: "before", during: "during", post: "after" };

/** A plan's items, in order. */
/** As long as a description may be in the hub's list of the order. */
const DESCRIPTION_MOST = 500;

/**
 * The order of a plan. A song's tempo and meter come from its arrangement, which is asked for with the
 * items. A user who may see the order and not the arrangements still gets the order, without them.
 */
export async function order(c: Client, serviceType: string, plan: string): Promise<Item[]> {
  const path = `${plansOf(serviceType)}/${encodeURIComponent(plan)}/items?per_page=100`;
  let a: Answer;
  try {
    a = await c.get(`${path}&include=arrangement`);
  } catch (err) {
    if (!(err instanceof Refused)) throw err;
    a = await c.get(path);
  }
  const arrangements = new Map(
    (a.included ?? []).filter((r) => r.type === "Arrangement").map((r) => [r.id, r.attributes ?? {}]),
  );
  return list(a)
    .sort((x, y) => number(x.attributes?.sequence) - number(y.attributes?.sequence))
    .map((r): Item => {
      const at = r.attributes ?? {}, kind = text(at.item_type);
      const arranged = r.relationships?.arrangement?.data;
      const song = arranged && !Array.isArray(arranged) ? arrangements.get(arranged.id) : undefined;
      const tempo = number(song?.bpm);
      return {
        // Words from a plan are shown and matched, never acted on. They are kept to a length a screen can show.
        title: text(at.title).slice(0, 200),
        kind: (KINDS as readonly string[]).includes(kind) ? (kind as Item["kind"]) : "item",
        key: text(at.key_name).slice(0, 12),
        length: number(at.length),
        part: PARTS[text(at.service_position)] ?? "during",
        // Line breaks become spaces: it is shown as one run of words.
        description: text(at.description).replace(/\s+/g, " ").trim().slice(0, DESCRIPTION_MOST),
        tempo: tempo > 0 && tempo < 1000 ? Math.round(tempo * 10) / 10 : 0,
        meter: /^\d{1,2}\/\d{1,2}$/.test(text(song?.meter)) ? text(song?.meter) : "",
      };
    });
}

const STATUS: Record<string, Scheduled["status"]> = { C: "confirmed", U: "unconfirmed", D: "declined" };
/** As many as the hub's list of who is on may hold. */
export const PEOPLE_MOST = 300;

/**
 * Who is scheduled for a plan, and for what: one entry for each thing a person is down to do. Only the
 * person's id, name, team, position and whether they have said yes are taken from what Planning Center answers.
 * Email, phone and everything else about a person is not asked for.
 */
export async function scheduled(c: Client, serviceType: string, plan: string): Promise<Scheduled[]> {
  const path = `${plansOf(serviceType)}/${encodeURIComponent(plan)}/team_members`;
  const out: Scheduled[] = [];
  let withTeam = true;
  for (let offset = 0; offset < PEOPLE_MOST; offset += 100) {
    let a: Answer;
    try {
      a = await c.get(`${path}?per_page=100&offset=${offset}${withTeam ? "&include=team" : ""}`);
    } catch (err) {
      // A user may be allowed to see who is scheduled and not the teams themselves. Then the team is left empty.
      if (!(err instanceof Refused) || !withTeam || offset > 0) throw err;
      withTeam = false;
      a = await c.get(`${path}?per_page=100&offset=0`);
    }
    const teams = new Map(
      (a.included ?? []).filter((r) => r.type === "Team").map((r) => [r.id, text(r.attributes?.name)]),
    );
    const page = list(a);
    for (const r of page) {
      const at = r.attributes ?? {}, team = r.relationships?.team?.data;
      const person = r.relationships?.person?.data;
      out.push({
        // Its id for the person, which is what lets the hub tell that two rows, or two weeks, are one person.
        person: (person && !Array.isArray(person) ? text(person.id) : "").slice(0, 64),
        // Words from Planning Center are shown and matched, never acted on, and kept to what the list allows.
        name: text(at.name).trim().slice(0, 80),
        team: (team && !Array.isArray(team) ? teams.get(team.id) ?? "" : "").trim().slice(0, 60),
        position: text(at.team_position_name).trim().slice(0, 60),
        status: STATUS[text(at.status)] ?? "unconfirmed",
      });
    }
    if (page.length < 100) break;
  }
  const by = (x: Scheduled) => `${x.team}\n${x.position}\n${x.name}`;
  return out.filter((p) => p.name).sort((x, y) => by(x).localeCompare(by(y))).slice(0, PEOPLE_MOST);
}

/** How the device is doing, as the hub is told it: working, working in part, or not working, and why. */
export type Standing = { status: "ok" | "degraded" | "down"; reason?: string };

/**
 * What to say about a device that could ask Planning Center, from what is set and what it was allowed.
 * The first words of a reason are ones the hub knows a state by, so it is shown as that state.
 * "down" is for when nothing is being read, which is also when the hub lists the device as needing someone.
 */
export function standing(is: {
  /** The application ID and secret are both entered. */
  keys: boolean;
  serviceType: string;
  /** The service types this user can see, once they have been read. */
  types: { id: string }[];
  readPeople: boolean;
  /** Planning Center said this user may not see who is scheduled. */
  peopleRefused: boolean;
}): Standing {
  const waiting = (what: string): Standing => ({ status: "down", reason: `Settings incomplete. ${what}` });
  if (!is.keys) return waiting("Add the application ID and secret in this device's settings");
  if (!is.serviceType) return waiting("Choose a service type in this device's settings");
  if (!is.types.some((t) => t.id === is.serviceType)) {
    return waiting("The chosen service type is not one this Planning Center user can see");
  }
  // The plan is read either way. A user who may not see who is scheduled is a part that is not working,
  // and the device says so for as long as it is asked to read them.
  if (is.readPeople && is.peopleRefused) {
    return {
      status: "degraded",
      reason:
        'Permission denied. This Planning Center user cannot see who is scheduled, so only the plan is read. Use a user who can, or turn off "Read who is scheduled"',
    };
  }
  return { status: "ok" };
}

/** What to say when Planning Center refused: the sign-in itself, or one thing this user asked for. */
export function refused(err: Refused): Standing {
  return {
    status: "down",
    reason: `${
      err.signIn ? "Authentication failed" : "Permission denied"
    }. ${err.message}. Check this device's settings`,
  };
}
