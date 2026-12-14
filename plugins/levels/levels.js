// What the Levels screen works out, with no page in it, so it can be run anywhere and tested on its own.
//
// The hub keeps a short summary of each half minute a meter was playing: the most it read, the mean of what
// it read while playing, and for how long it played. This file turns those into rows a person can compare:
// what each meter is, where it sits on a scale, and whether it was too much.
//
// To this file everything it is given is data. Nothing in it is ever run.
(() => {
  /** The stretches of time a person can choose, and the step one meter is drawn in over each. */
  const PERIODS = [
    { id: "hour", title: "Last hour", ms: 3_600_000, every: "30s" },
    { id: "service", title: "Last 3 hours", ms: 3 * 3_600_000, every: "5m" },
    { id: "day", title: "Last day", ms: 86_400_000, every: "30m" },
    { id: "week", title: "Last week", ms: 7 * 86_400_000, every: "1h" },
    { id: "month", title: "Last 35 days", ms: 35 * 86_400_000, every: "1d" },
  ];

  /** A number a definition gives outright, or the name of the place in a device's options that holds it. */
  function bound(v, options) {
    if (typeof v === "number") return v;
    if (typeof v !== "string") return undefined;
    let at = options;
    for (const part of v.split(".")) at = at && typeof at === "object" ? at[part] : undefined;
    return typeof at === "number" ? at : undefined;
  }

  /**
   * What kind of meter a name is, from the definitions the hub hands a screen and what the device says it
   * has. Null for a name no definition fits: a meter a device sends under a name of its own choosing.
   */
  function kindOf(key, capabilities, plugin) {
    const parts = String(key).split("/");
    const capability = parts[0];
    const defined = capabilities && capabilities[capability];
    const options = plugin && plugin.capabilities ? plugin.capabilities[capability] : undefined;
    const defs = (defined && defined.meters) || [];
    for (const def of defs) {
      const want = String(def.key).split("/");
      if (want.length !== parts.length - 1) continue;
      const which = [];
      let fits = true;
      want.forEach((w, i) => {
        if (/^\{.*\}$/.test(w)) which.push(parts[i + 1]);
        else if (w !== parts[i + 1]) fits = false;
      });
      if (!fits) continue;
      const min = bound(def.min, options), max = bound(def.max, options);
      return {
        // Every meter of this kind on this device is on one scale, so they are set out together.
        group: `${capability}/${def.key}`,
        // Kinds are set out in the order their definition lists them: inputs before what they are mixed into.
        nth: defs.indexOf(def),
        title: String(def.title || "Meter"),
        unit: typeof def.unit === "string" ? def.unit : "",
        which,
        min: min === undefined ? 0 : min,
        max: max === undefined ? 1 : max,
        ...(typeof def.playing === "number" ? { playing: def.playing } : {}),
        ...(typeof def.high === "number" ? { high: def.high } : {}),
        ...(typeof def.over === "number" ? { over: def.over } : {}),
      };
    }
    return null;
  }

  /** What a meter belongs to: its name with the last part taken off. Its name, color and icon live there. */
  const stripOf = (key) => String(key).split("/").slice(0, -1).join("/");
  /** The values that say what a meter's strip is called and what its label looks like. */
  const about = (key) => {
    const strip = stripOf(key);
    return { name: `${strip}/name`, color: `${strip}/color`, icon: `${strip}/icon` };
  };

  /** What to call a meter that has no name of its own: what it is, and which one. */
  function called(key, kind) {
    if (!kind) return String(key).split("/").slice(1).join(" ");
    const what = kind.title.replace(/\s+meter$/i, "");
    return [what, ...kind.which].join(" ").trim() || kind.title;
  }

  /** What a group of meters of one kind is headed: what they are meters of, as more than one. */
  function heading(title) {
    const what = String(title).replace(/\s+meter$/i, "");
    if (what === title || !what) return String(title);
    return /(s|x|ch|sh)$/i.test(what) ? `${what}es` : `${what}s`;
  }

  /** Names in the order a person counts in: input 2 before input 10. */
  function inOrder(a, b) {
    const x = String(a).split("/"), y = String(b).split("/");
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if (x[i] === y[i]) continue;
      if (x[i] === undefined) return -1;
      if (y[i] === undefined) return 1;
      const n = Number(x[i]), m = Number(y[i]);
      if (Number.isFinite(n) && Number.isFinite(m) && x[i] !== "" && y[i] !== "") return n - m;
      return x[i] < y[i] ? -1 : 1;
    }
    return 0;
  }

  /** Whether a reading is too much, high, or neither, by where its kind says each begins. */
  function zone(value, kind) {
    if (!kind || typeof value !== "number") return "fine";
    if (kind.over !== undefined && value >= kind.over) return "over";
    if (kind.high !== undefined && value >= kind.high) return "high";
    return "fine";
  }

  /**
   * The scale a group of meters is drawn on. It starts where a meter of that kind counts as playing, since
   * nothing quieter is ever summed up, and ends at the round number above the loudest peak, and no lower
   * than where too much begins. Ticks are the marks a person reads it by.
   */
  function scaleFor(kind, rows) {
    const lo = kind.playing !== undefined ? kind.playing : kind.min;
    const top = Math.max(...rows.map((r) => r.peak), kind.over !== undefined ? kind.over : lo);
    const span = kind.max - lo;
    // A step that gives a handful of marks across the whole range of the kind.
    const step = [1, 2, 5, 6, 10, 12, 20, 50, 100].find((s) => span / s <= 8) || span / 4;
    const hi = Math.min(kind.max, Math.max(lo + step, Math.ceil((top + step * 0.1) / step) * step));
    const ticks = [];
    for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) {
      ticks.push(Math.round(t * 100) / 100);
    }
    for (const mark of [kind.high, kind.over]) {
      // Where high and too much begin are marks too, unless one sits on top of another.
      if (
        mark !== undefined && mark > lo && mark < hi && !ticks.some((t) => Math.abs(t - mark) < step * 0.35)
      ) {
        ticks.push(mark);
      }
    }
    return { lo, hi, ticks: ticks.sort((a, b) => a - b) };
  }

  /** How far along a scale a reading sits, from 0 to 1. */
  const place = (value, scale) => Math.min(1, Math.max(0, (value - scale.lo) / (scale.hi - scale.lo || 1)));

  /** A length of time in the fewest words that say it. */
  function lasted(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    if (s < 60) return `${s} s`;
    const m = Math.round(s / 60);
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60), rest = m % 60;
    return rest ? `${h} h ${String(rest).padStart(2, "0")} min` : `${h} h`;
  }

  /** A reading as a person is shown it: one decimal, a real minus sign, and its unit. */
  function shown(value, unit) {
    if (typeof value !== "number" || !Number.isFinite(value)) return "";
    const text = Math.abs(value).toFixed(1);
    return `${value < 0 ? "−" : ""}${text}${unit ? ` ${unit}` : ""}`;
  }

  /**
   * The rows of one device: each meter that played, with what it is, in groups of a kind. `totals` is what
   * the hub answered, and `values` what the device holds, for the names. A group is in the order a person
   * counts in, or loudest first.
   */
  function rowsOf(totals, capabilities, plugin, values, order) {
    const groups = new Map();
    for (const t of Array.isArray(totals) ? totals : []) {
      if (!t || typeof t.meter !== "string" || typeof t.peak !== "number" || typeof t.average !== "number") {
        continue;
      }
      const kind = kindOf(t.meter, capabilities, plugin) || {
        // A meter under a name the device chose: on a scale of its own, from what it read.
        group: t.meter,
        title: "Other",
        unit: "",
        which: [],
        min: Math.min(0, Math.floor(t.average)),
        max: Math.max(1, Math.ceil(t.peak)),
      };
      const names = about(t.meter);
      const name = values && typeof values[names.name] === "string" ? values[names.name].trim() : "";
      const row = {
        meter: t.meter,
        name: name || called(t.meter, kind.title === "Other" ? null : kind),
        named: !!name,
        color: values ? values[names.color] : undefined,
        icon: values ? values[names.icon] : undefined,
        colorKey: names.color,
        iconKey: names.icon,
        peak: t.peak,
        average: t.average,
        playing: Number(t.playing) || 0,
        at: Number(t.at) || 0,
        last: Number(t.last) || 0,
        zone: zone(t.peak, kind),
      };
      const group = groups.get(kind.group) || { id: kind.group, kind, rows: [] };
      group.rows.push(row);
      groups.set(kind.group, group);
    }
    const nth = (g) => (g.kind.nth === undefined ? 1e9 : g.kind.nth);
    const out = [...groups.values()].sort((a, b) =>
      inOrder(a.id.split("/")[0], b.id.split("/")[0]) || nth(a) - nth(b) || inOrder(a.id, b.id)
    );
    for (const g of out) {
      g.rows.sort(
        order === "loudest"
          ? (a, b) => b.peak - a.peak || inOrder(a.meter, b.meter)
          : (a, b) => inOrder(a.meter, b.meter),
      );
      g.scale = scaleFor(g.kind, g.rows);
      g.title = heading(g.kind.title);
    }
    return out;
  }

  /** The devices a screen was given that have meters at all: by their kind, or by ones they send themselves. */
  function withMeters(plugins, capabilities) {
    return (Array.isArray(plugins) ? plugins : []).filter((p) => {
      if (Array.isArray(p.meters) && p.meters.length) return true;
      return Object.keys(p.capabilities || {}).some((c) => {
        const defs = (capabilities && capabilities[c] && capabilities[c].meters) || [];
        return defs.some((d) => {
          if (!d.when) return true;
          let at = p.capabilities[c];
          for (const part of String(d.when).split(".")) {
            at = at && typeof at === "object" ? at[part] : undefined;
          }
          return !!at;
        });
      });
    });
  }

  /**
   * One meter over time, as the points of a drawing: each step it played in, placed across the stretch of
   * time and up the scale. Steps it did not play in are gaps, so a line is broken there and not drawn through
   * silence.
   */
  function timeline(points, since, until, scale, stepMs) {
    const out = [];
    let run = null, last = -Infinity;
    for (const p of Array.isArray(points) ? points : []) {
      if (!p || typeof p.at !== "number" || typeof p.peak !== "number" || typeof p.average !== "number") {
        continue;
      }
      const x = Math.min(1, Math.max(0, (p.at + stepMs / 2 - since) / (until - since || 1)));
      if (!run || p.at - last > stepMs * 1.5) out.push(run = []);
      run.push({ x, peak: place(p.peak, scale), average: place(p.average, scale), at: p.at, raw: p });
      last = p.at;
    }
    return out;
  }

  globalThis.SkillfullyLevels = {
    PERIODS,
    kindOf,
    about,
    called,
    heading,
    inOrder,
    zone,
    scaleFor,
    place,
    lasted,
    shown,
    rowsOf,
    withMeters,
    timeline,
  };
})();
