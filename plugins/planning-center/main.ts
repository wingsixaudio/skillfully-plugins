// Planning Center, read-only: the next plan of one service type, and the place in its order.
//
// What it reads from Planning Center is in planning_center.ts. What it tells the hub is in place.ts.
// This file is the wiring: settings, when to read again, and the three actions that move the place.
// Value names come from the platform's capabilities/plan.json.

import manifest from "./plugin.json" with { type: "json" };
import {
  Client,
  lastEnd,
  near,
  nextOccasion,
  occasionById,
  order,
  Refused,
  refused,
  type Scheduled,
  scheduled,
  serviceTypes,
  standing,
} from "./planning_center.ts";
import { type Kept, Plan } from "./place.ts";
import { type CommandOutcome, runPlugin, type SettingsField, type Values } from "./sdk.ts";

const MINUTE = 60_000;
/** How often the plan is read: often around an occasion, seldom otherwise. */
const NEAR_MS = MINUTE, FAR_MS = 5 * MINUTE;
/** Around an occasion means from three hours before any of its times to an hour after that time ends. */
const BEFORE_MS = 180 * MINUTE, AFTER_MS = 60 * MINUTE;

const plan = new Plan();
let client: Client | undefined;
let serviceType = "";
let kept: Kept | undefined;
let types: { id: string; name: string }[] = [];
let told: Values = {};
let reading: ReturnType<typeof setTimeout> | undefined;
let ticking: ReturnType<typeof setInterval> | undefined;
let stopped = false;
/** The setting: whether to read who is scheduled at all. */
let readPeople = true;
/** Planning Center said this user may not see who is scheduled. Asking again would not help. */
let peopleRefused = false;
let lastPeople: { plan: string; people: Scheduled[] } | undefined;

function form(): SettingsField[] {
  return [
    {
      id: "applicationId",
      label: "Application ID",
      kind: "text",
      help:
        "From a personal access token, made at api.planningcenteronline.com/oauth/applications. Use a Planning Center user who can only view Services: this plugin only reads.",
    },
    { id: "secret", label: "Secret", kind: "secret" },
    types.length
      ? {
        id: "serviceType",
        label: "Service type",
        kind: "choice",
        choices: types.map((t) => ({ id: t.id, label: t.name })),
        help: "The plans this hub follows.",
      }
      : {
        id: "serviceType",
        label: "Service type",
        kind: "note",
        help: "Listed here once the application ID and secret are accepted.",
      },
    {
      id: "people",
      label: "Read who is scheduled",
      kind: "toggle",
      default: true,
      help:
        "The name, team and position of each person scheduled for the plan, for the screens and roles you give them to. Turn off to read nothing about people.",
    },
    {
      id: "clock",
      label: "Estimate from the clock",
      kind: "toggle",
      default: false,
      help:
        "Until someone presses Next, work out the item that is on from the start time and each item's length. An estimate: rules that act on it act on a guess.",
    },
  ];
}

/** Tell the hub what changed since it was last told. */
function tell(): void {
  const now = plan.values(new Date());
  const changed = Object.fromEntries(Object.entries(now).filter(([key, value]) => told[key] !== value));
  told = now;
  link.changed(changed);
}

/**
 * Who is scheduled, when the setting asks for it. This never stops the plan being read: a user who may not
 * see who is scheduled is not asked again, and when Planning Center cannot be reached the last answer stands.
 */
async function whoIsOn(c: Client, type: string, id: string): Promise<Scheduled[]> {
  if (!readPeople || peopleRefused) return [];
  try {
    lastPeople = { plan: id, people: await scheduled(c, type, id) };
  } catch (err) {
    if (err instanceof Refused) peopleRefused = true;
  }
  return !peopleRefused && lastPeople?.plan === id ? lastPeople.people : [];
}

async function read(): Promise<void> {
  if (!client || stopped) return;
  let again = FAR_MS;
  try {
    if (!types.length) {
      types = await serviceTypes(client);
      link.settings(form());
    }
    const waiting = standing({ keys: true, serviceType, types, readPeople, peopleRefused });
    if (waiting.status === "down") {
      // Nothing is read until this is settled, so the device is not working, and says what it is waiting for.
      link.health(waiting.status, waiting.reason);
    } else {
      // The plan being followed is kept until an hour after its last time, and read again by its id.
      // Asking for "the next plan" in the middle of one could answer with next week's.
      const current = plan.occasion;
      const occasion = (current && Date.now() <= lastEnd(current) + AFTER_MS
        ? await occasionById(client, serviceType, current.id)
        : undefined) ?? await nextOccasion(client, serviceType);
      const items = occasion ? await order(client, serviceType, occasion.id) : [];
      plan.load(occasion, items, new Date(), occasion ? await whoIsOn(client, serviceType, occasion.id) : []);
      // Once, after a restart: carry on from where the place was.
      plan.resume(kept);
      kept = undefined;
      // Said again now that the people have been asked for: only then is it known whether they were refused.
      const now = standing({ keys: true, serviceType, types, readPeople, peopleRefused });
      link.health(now.status, now.reason);
      if (near(plan.occasion, Date.now(), BEFORE_MS, AFTER_MS)) {
        again = NEAR_MS;
      }
    }
  } catch (err) {
    if (err instanceof Refused) {
      // Asking again would not help, and what the hub already has stays as it is.
      const said = refused(err);
      link.health(said.status, said.reason);
      return;
    }
    link.health("degraded", "Planning Center cannot be reached. Showing the plan as it was last read");
  }
  tell();
  if (!stopped) reading = setTimeout(read, again);
}

const MOVES: Record<string, "advance" | "back" | "restart"> = {
  "plan/now/advance": "advance",
  "plan/now/back": "back",
  "plan/now/restart": "restart",
};

const link = runPlugin(manifest, {
  start(settings, _mode, before) {
    const id = typeof settings.applicationId === "string" ? settings.applicationId.trim() : "";
    const secret = typeof settings.secret === "string" ? settings.secret.trim() : "";
    serviceType = typeof settings.serviceType === "string" || typeof settings.serviceType === "number"
      ? String(settings.serviceType)
      : "";
    plan.clock = settings.clock === true;
    readPeople = settings.people !== false;
    kept = before && typeof before.plan === "string" ? (before as unknown as Kept) : undefined;
    told = plan.values(new Date());
    link.settings(form());
    if (!id || !secret) {
      const waiting = standing({ keys: false, serviceType, types, readPeople, peopleRefused });
      link.health(waiting.status, waiting.reason);
      return;
    }
    client = new Client(id, secret, (url, init) => fetch(url, init));
    // The place can move by the clock, so what the hub was told is looked at again every second.
    ticking = setInterval(tell, 1000);
    queueMicrotask(read);
  },
  fullState: () => (told = plan.values(new Date())),
  command(set): CommandOutcome {
    const out: CommandOutcome = { values: {}, errors: {} };
    for (const [key, wanted] of Object.entries(set)) {
      const move = MOVES[key];
      if (move && wanted === true) {
        plan.move(move, new Date());
        out.values[key] = true;
      } else if (move) {
        out.errors[key] = { code: "invalid", message: "send true to do this" };
      } else if (key in told) {
        out.errors[key] = { code: "read_only", message: `${key} cannot be set` };
      } else {
        out.errors[key] = { code: "unknown_key", message: `${key} does not exist on this plan` };
      }
    }
    // The place is kept for the next start, so that a restart in the middle of a plan carries on.
    const now = plan.kept;
    if (now) link.keep({ ...now });
    tell();
    return out;
  },
  stop() {
    stopped = true;
    clearTimeout(reading);
    clearInterval(ticking);
  },
});
