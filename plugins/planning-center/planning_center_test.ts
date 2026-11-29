// What the plugin asks Planning Center for, what it makes of the answers, and how the place moves.
// Planning Center is stood in for by a function, so these run with no network and no account.

import {
  AGENT,
  Client,
  type Get,
  lastEnd,
  near,
  nextOccasion,
  occasionById,
  order,
  Refused,
  refused,
  scheduled,
  serviceTypes,
  standing,
} from "./planning_center.ts";
import { Plan } from "./place.ts";

function equal(actual: unknown, expected: unknown, what = ""): void {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${what}\n  got      ${a}\n  expected ${e}`);
}
const ok = (v: unknown, what = "") => {
  if (!v) throw new Error(what || "expected something true");
};

const LIMITS = {
  "X-PCO-API-Request-Rate-Limit": "100",
  "X-PCO-API-Request-Rate-Period": "20",
  "X-PCO-API-Request-Rate-Count": "1",
};
const json = (body: unknown, status = 200, headers: Record<string, string> = LIMITS) =>
  new Response(JSON.stringify(body), { status, headers });

// Shaped as the API answers, with made-up content.
const TYPES = { data: [{ type: "ServiceType", id: "11", attributes: { name: "Sunday" } }] };
const PLANS = {
  data: [{
    type: "Plan",
    id: "900",
    attributes: { title: null, series_title: "", dates: "March 1, 2026", sort_date: "2026-03-01T15:00:00Z" },
    relationships: { plan_times: { data: [{ type: "PlanTime", id: "3" }, { type: "PlanTime", id: "1" }] } },
  }],
  included: [
    {
      type: "PlanTime",
      id: "3",
      attributes: {
        time_type: "service",
        name: "",
        starts_at: "2026-03-01T15:00:00Z",
        ends_at: "2026-03-01T16:15:00Z",
      },
    },
    {
      type: "PlanTime",
      id: "1",
      attributes: {
        time_type: "rehearsal",
        name: "Run-through",
        starts_at: "2026-03-01T13:30:00Z",
        ends_at: "2026-03-01T14:30:00Z",
      },
    },
    // A time of another plan in the same answer is not this plan's.
    { type: "PlanTime", id: "7", attributes: { time_type: "service", starts_at: "2026-03-08T15:00:00Z" } },
  ],
};
const item = (sequence: number, title: string, more: Record<string, unknown> = {}) => ({
  type: "Item",
  id: String(sequence),
  attributes: {
    sequence,
    title,
    item_type: "item",
    service_position: "during",
    length: 0,
    key_name: null,
    ...more,
  },
});
const ITEMS = {
  data: [
    {
      ...item(3, "First song", { item_type: "song", key_name: "G", length: 240, description: null }),
      relationships: { arrangement: { data: { type: "Arrangement", id: "41" } } },
    },
    item(1, "Countdown", { item_type: "media", service_position: "pre", length: 300 }),
    item(2, "Welcome", {
      length: 60,
      description: "Host on the handheld.\n  Bring the walk-in music down first.",
    }),
    item(5, "Talk", { length: 1800 }),
    item(4, "Songs", { item_type: "header" }),
    item(6, "Walk out", { item_type: "something-new", service_position: "post", length: 120 }),
  ],
  included: [
    { type: "Arrangement", id: "41", attributes: { bpm: 118, meter: "4/4", name: "Radio version" } },
    // An arrangement no item here uses changes nothing.
    { type: "Arrangement", id: "42", attributes: { bpm: 60, meter: "3/4" } },
  ],
};

function standIn() {
  const asked: { url: string; method: string; headers: Record<string, string> }[] = [];
  const get: Get = (url, init) => {
    asked.push({ url, method: init.method, headers: init.headers });
    const path = url.replace("https://api.planningcenteronline.com", "");
    if (path.startsWith("/services/v2/service_types?")) return Promise.resolve(json(TYPES));
    if (path.includes("/plans?")) return Promise.resolve(json(PLANS));
    if (path.includes("/plans/900?")) {
      return Promise.resolve(json({ data: PLANS.data[0], included: PLANS.included }));
    }
    if (path.includes("/plans/900/items?")) return Promise.resolve(json(ITEMS));
    return Promise.resolve(json({ errors: [] }, 404));
  };
  return { asked, client: new Client("app-id", "app-secret", get, () => Promise.resolve()) };
}

Deno.test("it only ever reads, says who it is, and asks for one version", async () => {
  const { asked, client } = standIn();
  await serviceTypes(client);
  const occasion = await nextOccasion(client, "11");
  await order(client, "11", occasion!.id);
  equal(asked.length, 3);
  for (const a of asked) {
    equal(a.method, "GET", a.url);
    equal(a.headers["User-Agent"], AGENT);
    equal(a.headers["X-PCO-API-Version"], "2018-11-01");
    equal(a.headers.Authorization, "Basic " + btoa("app-id:app-secret"));
    // The id and secret travel in the header and nowhere else.
    ok(!a.url.includes("app-id") && !a.url.includes("app-secret"), a.url);
  }
  ok(asked[1].url.includes("filter=future") && asked[1].url.includes("include=plan_times"), asked[1].url);
});

Deno.test("a plan becomes an occasion with its times, and its items an order", async () => {
  const { client } = standIn();
  equal(await serviceTypes(client), [{ id: "11", name: "Sunday" }]);
  const occasion = await nextOccasion(client, "11");
  equal(occasion, {
    id: "900",
    // With no title of its own it is known by its dates.
    title: "March 1, 2026",
    // It starts when its first service time does, not at the rehearsal.
    starts: "2026-03-01T15:00:00Z",
    times: [
      {
        kind: "rehearsal",
        name: "Run-through",
        starts: "2026-03-01T13:30:00Z",
        ends: "2026-03-01T14:30:00Z",
      },
      { kind: "service", name: "", starts: "2026-03-01T15:00:00Z", ends: "2026-03-01T16:15:00Z" },
    ],
  });
  const plain = { description: "", tempo: 0, meter: "" };
  equal(await order(client, "11", "900"), [
    { title: "Countdown", kind: "media", key: "", length: 300, part: "before", ...plain },
    {
      title: "Welcome",
      kind: "item",
      key: "",
      length: 60,
      part: "during",
      // What the plan says happens in it, as one run of words.
      description: "Host on the handheld. Bring the walk-in music down first.",
      tempo: 0,
      meter: "",
    },
    // A song's tempo and meter are its arrangement's.
    {
      title: "First song",
      kind: "song",
      key: "G",
      length: 240,
      part: "during",
      description: "",
      tempo: 118,
      meter: "4/4",
    },
    { title: "Songs", kind: "header", key: "", length: 0, part: "during", ...plain },
    { title: "Talk", kind: "item", key: "", length: 1800, part: "during", ...plain },
    // A kind this plugin does not know is an item.
    { title: "Walk out", kind: "item", key: "", length: 120, part: "after", ...plain },
  ]);
});

Deno.test("refused is said once and plainly; told to slow down, it waits as long as it was told", async () => {
  const waits: number[] = [];
  let calls = 0;
  const slow = new Client("a", "b", () => {
    calls++;
    return Promise.resolve(
      calls === 1 ? json({}, 429, { ...LIMITS, "Retry-After": "7" }) : json({ data: [] }),
    );
  }, (ms) => (waits.push(ms), Promise.resolve()));
  equal(await serviceTypes(slow), []);
  equal([calls, waits], [2, [7000]]);
  equal(slow.pace, { limit: 100, period: 20, count: 1 });

  // More than half the allowance used: the next request waits out the period first.
  const busy = new Client(
    "a",
    "b",
    () => Promise.resolve(json({ data: [] }, 200, { ...LIMITS, "X-PCO-API-Request-Rate-Count": "60" })),
    (ms) => (waits.push(ms), Promise.resolve()),
  );
  await serviceTypes(busy);
  await serviceTypes(busy);
  equal(waits, [7000, 20000]);

  for (const [status, words] of [[401, "refused the application ID and secret"], [403, "cannot read that"]]) {
    const no = new Client("a", "b", () => Promise.resolve(json({}, status as number)));
    const said = await serviceTypes(no).then(() => null, (e) => e);
    ok(said instanceof Refused && said.message.includes(words as string), String(said));
    // What is said never holds the id or the secret.
    ok(!String(said).includes("Basic"), String(said));
  }
  const broken = new Client("a", "b", () => Promise.resolve(json({}, 500)));
  const said = await serviceTypes(broken).then(() => null, (e) => e);
  ok(said instanceof Error && !(said instanceof Refused) && said.message === "Planning Center answered 500");
});

Deno.test("a plan being followed is read again by its id, and each of its times is close by itself", async () => {
  const { asked, client } = standIn();
  const first = await nextOccasion(client, "11");
  equal(await occasionById(client, "11", "900"), first);
  ok(
    asked.at(-1)!.url.endsWith("/services/v2/service_types/11/plans/900?include=plan_times"),
    asked.at(-1)!.url,
  );
  // A plan that has been removed is nothing, and not a failure.
  equal(await occasionById(client, "11", "901"), undefined);

  // A rehearsal three days before, a run-through and two services on the day, as a real plan has them.
  const day = {
    id: "1",
    title: "",
    starts: "2026-03-01T15:00:00Z",
    times: [
      { kind: "rehearsal" as const, name: "", starts: "2026-02-27T00:00:00Z", ends: "2026-02-27T02:00:00Z" },
      { kind: "other" as const, name: "", starts: "2026-03-01T13:00:00Z", ends: "2026-03-01T14:15:00Z" },
      { kind: "service" as const, name: "", starts: "2026-03-01T15:00:00Z", ends: "2026-03-01T16:00:00Z" },
      { kind: "service" as const, name: "", starts: "2026-03-01T17:00:00Z", ends: "" },
    ],
  };
  const H = 3_600_000;
  const close = (when: string) => near(day, Date.parse(when), 3 * H, H);
  equal(
    [
      close("2026-02-26T20:59:00Z"),
      close("2026-02-26T21:00:00Z"),
      close("2026-02-27T03:00:00Z"),
      // The day between the rehearsal and the service is not close to either.
      close("2026-02-28T12:00:00Z"),
      close("2026-03-01T10:00:00Z"),
      close("2026-03-01T16:30:00Z"),
      // A time with no end is close until an hour after it starts.
      close("2026-03-01T18:00:00Z"),
      close("2026-03-01T18:01:00Z"),
    ],
    [false, true, true, false, true, true, true, false],
  );
  equal(lastEnd(day), Date.parse("2026-03-01T17:00:00Z"));
  equal([near(undefined, 0, H, H), lastEnd({ ...day, times: [] })], [false, 0]);
});

async function loaded(clock = false): Promise<Plan> {
  const { client } = standIn();
  const plan = new Plan(clock);
  plan.load(
    await nextOccasion(client, "11"),
    await order(client, "11", "900"),
    new Date("2026-03-01T12:00:00Z"),
  );
  return plan;
}
const at = (plan: Plan, when: string) => {
  const v = plan.values(new Date(when));
  return [v["plan/now/item/number"], v["plan/now/item/title"], v["plan/now/by"], v["plan/now/running"]];
};

Deno.test("the place is moved with Next, Back and Start over, and nothing is on until someone presses Next", async () => {
  const plan = await loaded();
  const v = plan.values(new Date("2026-03-01T15:10:00Z"));
  // In the middle of the service by the clock, and still nothing is on: the clock is not in use.
  equal([v["plan/now/running"], v["plan/now/item/number"], v["plan/now/next/title"], v["plan/now/by"]], [
    false,
    0,
    "Countdown",
    "button",
  ]);
  equal([v["plan/next/title"], v["plan/next/starts"], v["plan/now/items"]], [
    "March 1, 2026",
    "2026-03-01T15:00:00Z",
    6,
  ]);
  equal(v["plan/updated"], "2026-03-01T12:00:00.000Z");
  equal(plan.kept, undefined);

  plan.move("advance", new Date("2026-03-01T14:55:00Z"));
  equal(at(plan, "2026-03-01T14:56:00Z"), [1, "Countdown", "button", true]);
  equal(plan.values(new Date())["plan/now/item/started"], "2026-03-01T14:55:00.000Z");
  plan.move("advance", new Date("2026-03-01T15:00:00Z"));
  plan.move("advance", new Date("2026-03-01T15:01:00Z"));
  const song = plan.values(new Date("2026-03-01T15:02:00Z"));
  equal([song["plan/now/item/kind"], song["plan/now/item/key"], song["plan/now/item/length"]], [
    "song",
    "G",
    240,
  ]);
  equal([song["plan/now/next/title"], song["plan/now/next/kind"]], ["Songs", "header"]);
  plan.move("back", new Date("2026-03-01T15:03:00Z"));
  equal(at(plan, "2026-03-01T15:03:30Z"), [2, "Welcome", "button", true]);

  // What is kept for a restart brings the place back, for the same plan only.
  equal(plan.kept, { plan: "900", place: 2, started: "2026-03-01T15:03:00.000Z" });
  const again = await loaded();
  again.resume(plan.kept);
  equal(at(again, "2026-03-01T15:04:00Z"), [2, "Welcome", "button", true]);
  const other = await loaded();
  other.resume({ plan: "901", place: 2, started: "" });
  equal(at(other, "2026-03-01T15:04:00Z"), [0, "", "button", false]);

  // Past the last item it has ended, and Next does no more. Back returns to the last item.
  for (let i = 0; i < 9; i++) plan.move("advance", new Date("2026-03-01T16:00:00Z"));
  equal(at(plan, "2026-03-01T16:01:00Z"), [0, "", "button", false]);
  plan.move("back", new Date("2026-03-01T16:02:00Z"));
  equal(at(plan, "2026-03-01T16:02:30Z"), [6, "Walk out", "button", true]);
  plan.move("restart", new Date("2026-03-01T16:03:00Z"));
  equal(at(plan, "2026-03-01T16:03:30Z"), [0, "", "button", false]);

  // A plan read again is the same occasion and keeps its place. A different one starts over.
  plan.move("advance", new Date("2026-03-01T16:04:00Z"));
  plan.load(plan.occasion, plan.items, new Date("2026-03-01T16:05:00Z"));
  equal(at(plan, "2026-03-01T16:05:30Z")[0], 1);
  plan.load({ ...plan.occasion!, id: "901" }, plan.items, new Date("2026-03-01T16:06:00Z"));
  equal(at(plan, "2026-03-01T16:06:30Z")[0], 0);
});

Deno.test("the plan's times and each item's part are offered as the plan has them", async () => {
  const plan = await loaded();
  const times = (when: string) => {
    const v = plan.values(new Date(when));
    return [
      v["plan/time/next/kind"],
      v["plan/time/next/starts"],
      v["plan/time/now/kind"],
      v["plan/time/now/name"],
    ];
  };
  // Before anything: the rehearsal is next, and nothing is under way.
  equal(times("2026-03-01T12:00:00Z"), ["rehearsal", "2026-03-01T13:30:00Z", "", ""]);
  // During the rehearsal: the service is next.
  equal(times("2026-03-01T14:00:00Z"), ["service", "2026-03-01T15:00:00Z", "rehearsal", "Run-through"]);
  equal(plan.values(new Date("2026-03-01T14:00:00Z"))["plan/time/now/ends"], "2026-03-01T14:30:00Z");
  // Between the two, and after the last: nothing is under way, and then nothing is next.
  equal(times("2026-03-01T14:45:00Z"), ["service", "2026-03-01T15:00:00Z", "", ""]);
  equal(times("2026-03-01T15:30:00Z"), ["", "", "service", ""]);
  equal(times("2026-03-01T17:00:00Z"), ["", "", "", ""]);

  // An item says which part of the occasion the plan puts it in. With nothing on, it says nothing.
  const part = () => plan.values(new Date("2026-03-01T15:00:00Z"))["plan/now/item/part"];
  equal(part(), "");
  plan.move("advance", new Date("2026-03-01T14:55:00Z"));
  equal(part(), "before");
  plan.move("advance", new Date("2026-03-01T15:00:00Z"));
  equal(part(), "during");
  for (let i = 0; i < 4; i++) plan.move("advance", new Date("2026-03-01T15:50:00Z"));
  equal(part(), "after");
});

Deno.test("asked to, it estimates the item from the clock, until someone presses Next", async () => {
  const plan = await loaded(true);
  // Before the service time nothing is on, whatever the plan has before it.
  equal(at(plan, "2026-03-01T14:59:00Z"), [0, "", "clock", false]);
  // Then each item that has a length takes its turn: Welcome for 60 s, the song for 240, the talk for 1800.
  equal(at(plan, "2026-03-01T15:00:30Z"), [2, "Welcome", "clock", true]);
  equal(at(plan, "2026-03-01T15:03:00Z"), [3, "First song", "clock", true]);
  equal(plan.values(new Date("2026-03-01T15:03:00Z"))["plan/now/item/started"], "2026-03-01T15:01:00.000Z");
  // A header has no length, so the clock never rests on it.
  equal(at(plan, "2026-03-01T15:05:30Z"), [5, "Talk", "clock", true]);
  // When the timed items are done, it has ended.
  equal(at(plan, "2026-03-01T15:40:00Z"), [0, "", "clock", false]);

  // A press takes over from where the clock had it, and the clock no longer moves it.
  plan.move("back", new Date("2026-03-01T15:05:40Z"));
  equal(at(plan, "2026-03-01T15:05:41Z"), [4, "Songs", "button", true]);
  equal(at(plan, "2026-03-01T15:30:00Z"), [4, "Songs", "button", true]);
  // Start over hands it back to the clock.
  plan.move("restart", new Date("2026-03-01T15:06:00Z"));
  equal(at(plan, "2026-03-01T15:06:01Z"), [5, "Talk", "clock", true]);
});

// Who is scheduled, shaped as the API answers, with made-up people. Each carries more than is wanted.
const member = (id: number, name: string, position: string, status: string, team = "5", more = {}) => ({
  type: "PlanPerson",
  id: String(id),
  attributes: {
    name,
    team_position_name: position,
    status,
    photo_thumbnail: "https://example.com/p.jpg",
    ...more,
  },
  relationships: {
    team: { data: { type: "Team", id: team } },
    person: { data: { type: "Person", id: `p${id}` } },
  },
});
const TEAMS = [
  { type: "Team", id: "5", attributes: { name: "Band" } },
  { type: "Team", id: "6", attributes: { name: "Production" } },
];
function peopleStandIn(pages: unknown[][], opts: { teamsRefused?: boolean } = {}) {
  const asked: string[] = [];
  const get: Get = (url) => {
    asked.push(url);
    if (!url.includes("/plans/900/team_members?")) return Promise.resolve(json({ errors: [] }, 404));
    if (opts.teamsRefused && url.includes("include=team")) return Promise.resolve(json({ errors: [] }, 403));
    const offset = Number(new URL(url).searchParams.get("offset"));
    return Promise.resolve(
      json({ data: pages[offset / 100] ?? [], included: url.includes("include=team") ? TEAMS : [] }),
    );
  };
  return { asked, client: new Client("app-id", "app-secret", get, () => Promise.resolve()) };
}

Deno.test("who is scheduled is a name and what they are doing, and nothing else about anyone", async () => {
  const { asked, client } = peopleStandIn([[
    member(1, "Dev Patel", "Sound", "C", "6", { notes: "allergic to cables", decline_reason: "away" }),
    member(2, "Ada Okafor", "Vocals", "C"),
    member(3, "Ada Okafor", "Acoustic guitar", "U"),
    member(4, "Eli Stone", "Slides", "D", "6"),
    member(5, "Finn", "Keys", "something-new"),
    member(6, "", "Drums", "C"),
  ]]);
  const people = await scheduled(client, "11", "900");
  // By team, then position, then name. Someone doing two things is here twice. A row with no name is left out.
  equal(people, [
    { person: "p3", name: "Ada Okafor", team: "Band", position: "Acoustic guitar", status: "unconfirmed" },
    { person: "p5", name: "Finn", team: "Band", position: "Keys", status: "unconfirmed" },
    { person: "p2", name: "Ada Okafor", team: "Band", position: "Vocals", status: "confirmed" },
    { person: "p4", name: "Eli Stone", team: "Production", position: "Slides", status: "declined" },
    { person: "p1", name: "Dev Patel", team: "Production", position: "Sound", status: "confirmed" },
  ]);
  ok(!JSON.stringify(people).includes("example.com") && !JSON.stringify(people).includes("away"));
  equal(asked.length, 1);
  ok(
    asked[0].includes(
      "/services/v2/service_types/11/plans/900/team_members?per_page=100&offset=0&include=team",
    ),
  );
});

Deno.test("more than a page of people is read page by page, up to what the hub's list holds", async () => {
  const page = (from: number, n: number) =>
    Array.from(
      { length: n },
      (_, i) => member(from + i, `Person ${String(from + i).padStart(3, "0")}`, "Choir", "C"),
    );
  const two = peopleStandIn([page(1, 100), page(101, 30)]);
  equal((await scheduled(two.client, "11", "900")).length, 130);
  equal(two.asked.map((u) => new URL(u).searchParams.get("offset")), ["0", "100"]);
  // However many there are, it stops at three pages.
  const many = peopleStandIn([page(1, 100), page(101, 100), page(201, 100), page(301, 100)]);
  equal((await scheduled(many.client, "11", "900")).length, 300);
  equal(many.asked.length, 3);
});

Deno.test("a user who may see who is scheduled and not the teams gets people with no team", async () => {
  const { asked, client } = peopleStandIn([[member(1, "Ada Okafor", "Vocals", "C")]], { teamsRefused: true });
  equal(await scheduled(client, "11", "900"), [{
    person: "p1",
    name: "Ada Okafor",
    team: "",
    position: "Vocals",
    status: "confirmed",
  }]);
  equal(asked.map((u) => u.includes("include=team")), [true, false]);
});

Deno.test("the order and who is on are told as lists, and told again only when they have changed", async () => {
  const { client } = standIn();
  const occasion = await nextOccasion(client, "11");
  const items = await order(client, "11", occasion!.id);
  const people = [{
    person: "77",
    name: "Ada Okafor",
    team: "Band",
    position: "Vocals",
    status: "confirmed" as const,
  }];
  const plan = new Plan();
  const at = new Date("2026-03-01T12:00:00Z");
  plan.load(occasion, items, at, people);
  const first = plan.values(at);
  // A row has every field the hub's list names, and no others.
  equal((first["plan/items"] as unknown[])[0], {
    number: 1,
    title: "Countdown",
    kind: "media",
    length: 300,
    part: "before",
    key: "",
    description: "",
    tempo: 0,
    meter: "",
  });
  equal((first["plan/items"] as unknown[]).length, first["plan/now/items"]);
  equal(first["plan/people"], [{
    name: "Ada Okafor",
    team: "Band",
    position: "Vocals",
    status: "confirmed",
    person: "77",
  }]);

  // Read again and the same: the very same lists, so nothing is told to the hub a second time.
  plan.load(occasion, await order(client, "11", occasion!.id), at, [...people]);
  const second = plan.values(at);
  ok(second["plan/items"] === first["plan/items"] && second["plan/people"] === first["plan/people"]);

  // Someone added: a new list of people, and the order still the same one.
  plan.load(occasion, items, at, [...people, {
    person: "",
    name: "Ben Ruiz",
    team: "Band",
    position: "Drums",
    status: "unconfirmed",
  }]);
  const third = plan.values(at);
  ok(third["plan/people"] !== first["plan/people"] && third["plan/items"] === first["plan/items"]);
  // Someone Planning Center gave no id for has a row without one, which the hub's list allows.
  equal((third["plan/people"] as unknown[])[1], {
    name: "Ben Ruiz",
    team: "Band",
    position: "Drums",
    status: "unconfirmed",
  });
  // With no plan there is nothing in either.
  plan.load(undefined, [], at);
  equal([plan.values(at)["plan/items"], plan.values(at)["plan/people"]], [[], []]);

  // A title longer than the hub's list allows is cut, so the row is not left out.
  plan.load(occasion, [{ ...items[0], title: "x".repeat(200) }], at);
  equal(String((plan.values(at)["plan/items"] as { title: string }[])[0].title).length, 120);
});

Deno.test("the device says what it is waiting for, in words the hub knows a state by", () => {
  const is = {
    keys: true,
    serviceType: "11",
    types: [{ id: "11" }, { id: "12" }],
    readPeople: true,
    peopleRefused: false,
  };
  equal(standing(is), { status: "ok" });

  // Nothing is read until these are settled, so each is "down": the hub then lists the device as needing someone.
  const waiting = [
    [{ ...is, keys: false }, /^Settings incomplete\. Add the application ID and secret/],
    [{ ...is, keys: false, serviceType: "" }, /^Settings incomplete\. Add the application ID and secret/],
    [{ ...is, serviceType: "" }, /^Settings incomplete\. Choose a service type/],
    [{ ...is, serviceType: "99" }, /^Settings incomplete\. The chosen service type is not one this/],
    [{ ...is, types: [] }, /^Settings incomplete\. The chosen service type is not one this/],
  ] as [Parameters<typeof standing>[0], RegExp][];
  for (const [given, words] of waiting) {
    const said = standing(given);
    ok(said.status === "down" && words.test(said.reason ?? ""), JSON.stringify(said));
  }

  // The plan is still read when only the people are refused: a warning, and only while they are asked for.
  const partly = standing({ ...is, peopleRefused: true });
  ok(
    partly.status === "degraded" &&
      /^Permission denied\. .*cannot see who is scheduled/.test(partly.reason ?? ""),
  );
  equal(standing({ ...is, peopleRefused: true, readPeople: false }), { status: "ok" });

  // A refusal names which kind it was: the sign-in itself, or one thing this user asked for.
  const signIn = refused(new Refused("Planning Center refused the application ID and secret", true));
  ok(
    signIn.status === "down" && /^Authentication failed\. Planning Center refused/.test(signIn.reason ?? ""),
  );
  const one = refused(new Refused("This Planning Center user cannot read that"));
  ok(one.status === "down" && /^Permission denied\. This Planning Center user/.test(one.reason ?? ""));
  // The hub takes a reason of up to 300 characters.
  for (const said of [partly, signIn, one, ...waiting.map(([given]) => standing(given))]) {
    ok((said.reason ?? "").length <= 300);
  }
});

Deno.test("what the plan says about an item is offered with it, and held to what a screen can show", async () => {
  const answers = (items: { data: unknown; included: unknown }, refuseArrangements = false) => {
    const asked: string[] = [];
    const get: Get = (url) => {
      asked.push(url);
      if (refuseArrangements && url.includes("include=arrangement")) return Promise.resolve(json({}, 403));
      // Asked without them, the answer has no arrangements in it.
      return Promise.resolve(json(url.includes("include=arrangement") ? items : { data: items.data }));
    };
    return { asked, client: new Client("a", "b", get, () => Promise.resolve()) };
  };
  const song = (id: string, more: Record<string, unknown> = {}) => ({
    ...item(Number(id), "Song " + id, { item_type: "song", ...more }),
    relationships: { arrangement: { data: { type: "Arrangement", id } } },
  });
  const odd = {
    data: [
      song("1", { description: "x".repeat(900) }),
      song("2"),
      song("3"),
      song("4"),
      song("5"),
      { ...item(6, "No arrangement", { item_type: "song" }), relationships: { arrangement: { data: null } } },
    ],
    included: [
      { type: "Arrangement", id: "1", attributes: { bpm: 72.456, meter: "6/8" } },
      // Not a tempo, and not a meter: neither is passed on.
      { type: "Arrangement", id: "2", attributes: { bpm: "fast", meter: "waltz" } },
      { type: "Arrangement", id: "3", attributes: { bpm: -4, meter: "4/4; DROP" } },
      { type: "Arrangement", id: "4", attributes: { bpm: 99999, meter: null } },
      { type: "Arrangement", id: "5", attributes: {} },
      // Something else that shares an id with an arrangement is not one.
      { type: "Song", id: "6", attributes: { bpm: 140, meter: "4/4" } },
    ],
  };
  const { asked, client } = answers(odd);
  const read = await order(client, "11", "900");
  ok(asked.length === 1 && asked[0].includes("include=arrangement"), asked.join(" "));
  equal(read.map((i) => [i.tempo, i.meter]), [[72.5, "6/8"], [0, ""], [0, ""], [0, ""], [0, ""], [0, ""]]);
  // A description is cut to what the hub's list holds, so a long one never costs the row.
  equal(read[0].description.length, 500);

  // A user who may see the order and not the arrangements still gets the order, without tempo or meter.
  const without = answers(odd, true);
  const plain = await order(without.client, "11", "900");
  equal(without.asked.length, 2);
  ok(!without.asked[1].includes("include="), without.asked[1]);
  equal(plain.map((i) => [i.title, i.tempo, i.meter])[0], ["Song 1", 0, ""]);

  // The item that is on, and the one after it, say the same as their rows.
  const { client: usual } = standIn();
  const plan = new Plan();
  plan.load(
    await nextOccasion(usual, "11"),
    await order(usual, "11", "900"),
    new Date("2026-03-01T12:00:00Z"),
  );
  const told = (key: string) => plan.values(new Date("2026-03-01T15:00:00Z"))[`plan/now/${key}`];
  equal([told("item/description"), told("item/tempo"), told("item/meter")], ["", 0, ""]);
  plan.move("advance", new Date("2026-03-01T15:00:00Z"));
  plan.move("advance", new Date("2026-03-01T15:05:00Z"));
  equal(
    [told("item/title"), told("item/description"), told("next/title"), told("next/description")],
    ["Welcome", "Host on the handheld. Bring the walk-in music down first.", "First song", ""],
  );
  plan.move("advance", new Date("2026-03-01T15:06:00Z"));
  equal([told("item/title"), told("item/tempo"), told("item/meter")], ["First song", 118, "4/4"]);
});
