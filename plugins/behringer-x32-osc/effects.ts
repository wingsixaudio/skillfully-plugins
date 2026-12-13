// The effects an X32 can load into its eight slots, and the settings each one has, in the order the board
// hands them over and under the labels the board gives them.
//
// The board hands an effect's settings over as one line of values with no names on them. Which value is
// which depends on the effect in the slot, and the board does not say. These tables do. They are taken from
// the effect parameter tables and the list of effects in Patrick-Gilles Maillot's "Unofficial X32/M32 OSC
// Remote Protocol" (version 4.09-03), restated here. None of it has been checked against a real board.
//
// Where that document is plainly wrong or has a hole, this file says what it did:
// - RPLT and ROOM list "Echo Feed L" twice, and CHAM "Reflection Gain L" twice. The second of each is taken
//   to be the right side.
// - FAC2 and FAC1M have nothing listed for their eighth setting, where the document's own count has a
//   switch. It is taken to be the second side's "Active", as the first setting is the first side's.
// - A graphic EQ's bands are listed as "31 x Eq Level". They are named here by the 31 third-octave bands
//   from 20 Hz to 20 kHz.
//
// A label an effect uses twice gets a number the second time, so that every setting has a name of its own.
// Maillot's stand-in for the board hands over a different number of settings than these tables hold for a
// few effects. The driver uses these names only when the board hands over exactly as many values as the
// table has. Otherwise it numbers them, as the board does.

const BANDS = "20 25 31.5 40 50 63 80 100 125 160 200 250 315 400 500 630 " +
  "800 1k 1k25 1k6 2k 2k5 3k15 4k 5k 6k3 8k 10k 12k5 16k 20k";
const bands = (side: string) => BANDS.split(" ").map((b) => `${b} Hz ${side}`).join(", ");
const DUAL_EQ = `${bands("A")}, Master Level A, ${bands("B")}, Master Level B`;
const STEREO_EQ = `${bands("L/R")}, Master Level L/R`;

/**
 * Each effect by the board's word for it: what the board calls it in full, and then the labels of its
 * settings in the board's order, with a comma and a space between them.
 */
const TABLE: Record<string, [title: string, settings: string]> = {
  HALL: [
    "Hall Reverb",
    "Pre Delay, Decay, Size, Damping, Diffuse, Level, Lo Cut, Hi Cut, Bass Multi, Spread, " +
    "Shape, Mod Speed",
  ],
  AMBI: ["Ambiance", "Pre Delay, Decay, Size, Damping, Diffuse, Level, Lo Cut, Hi Cut, Modulate, Tail Gain"],
  RPLT: [
    "Rich Plate Reverb",
    "Pre Delay, Decay, Size, Damping, Diffuse, Level, Lo Cut, Hi Cut, Bass Multi, Spread, " +
    "Attack, Spin, Echo L, Echo R, Echo Feed L, Echo Feed R",
  ],
  ROOM: [
    "Room Reverb",
    "Pre Delay, Decay, Size, Damping, Diffuse, Level, Lo Cut, Hi Cut, Bass Multi, Spread, " +
    "Shape, Spin, Echo L, Echo R, Echo Feed L, Echo Feed R",
  ],
  CHAM: [
    "Chamber Reverb",
    "Pre Delay, Decay, Size, Damping, Diffuse, Level, Lo Cut, Hi Cut, Bass Multi, Spread, " +
    "Shape, Spin, Reflection L, Reflection R, Reflection Gain L, Reflection Gain R",
  ],
  PLAT: [
    "Plate Reverb",
    "Pre Delay, Decay, Size, Damping, Diffuse, Level, Lo Cut, Hi Cut, Bass Multi, Xover, Mod " +
    "Depth, Mod Speed",
  ],
  VREV: [
    "Vintage Reverb",
    "Pre Delay, Decay, Modulate, Vintage, Position, Level, Lo Cut, Hi Cut, Lo Multiply, Hi " +
    "Multiply",
  ],
  VRM: [
    "Vintage Room",
    "Reverb Delay, Decay, Size, Density, ER Level, Level, Lo Multiply, Hi Multiply, Lo Cut, " +
    "Hi Cut, ER Left, ER Right, Freeze",
  ],
  GATE: [
    "Gated Reverb",
    "Pre Delay, Decay, Attack, Density, Spread, Level, Lo Cut, Hi Shv Freq, Hi Shv Gain, " +
    "Diffuse",
  ],
  RVRS: [
    "Reverse Reverb",
    "Pre Delay, Decay, Rise, Diffuse, Spread, Level, Lo Cut, Hi Shv Freq, Hi Shv Gain",
  ],
  DLY: [
    "Stereo Delay",
    "Mix, Time, Mode, Factor L, Factor R, Offset L/R, Lo Cut, Hi Cut, Feed Lo Cut, Feed Left, " +
    "Feed Right, Feed Hi Cut",
  ],
  "3TAP": [
    "3-Tap Delay",
    "Time, Gain Base, Pan Base, Feedback, Lo Cut, Hi Cut, Factor A, Gain A, Pan A, Factor B, " +
    "Gain B, Pan B, Cross Feed, Mono, Dry",
  ],
  "4TAP": [
    "Rhythm Delay",
    "Time, Gain Base, Feedback, Lo Cut, Hi Cut, Spread, Factor A, Gain A, Factor B, Gain B, " +
    "Factor C, Gain C, Cross Feed, Mono, Dry",
  ],
  CRS: [
    "Stereo Chorus",
    "Speed, Depth L, Depth R, Delay L, Delay R, Mix, Lo Cut, Hi Cut, Phase, Wave, Spread",
  ],
  FLNG: [
    "Stereo Flanger",
    "Speed, Depth L, Depth R, Delay L, Delay R, Mix, Lo Cut, Hi Cut, Phase, Feed Lo Cut, Feed " +
    "Hi Cut, Feed",
  ],
  PHAS: [
    "Stereo Phaser",
    "Speed, Depth, Resonance, Base, Stages, Mix, Wave, Phase, Env. Modulation, Attack, Hold, " +
    "Release",
  ],
  DIMC: ["Dimension-C", "Active, Mode, Dry, Mode 1, Mode 2, Mode 3, Mode 4"],
  FILT: [
    "Mood Filter",
    "Speed, Depth, Resonance, Base, Mode, Mix, Wave, Phase, Env. Modulation, Attack, Release, " +
    "Drive, 4 Pole, Side Chain",
  ],
  ROTA: ["Rotary Speaker", "Lo Speed, Hi Speed, Accelerate, Distance, Balance, Mix, Stop, Slow"],
  PAN: ["Tremolo/Panner", "Speed, Phase, Wave, Depth, Env. Speed, Env. Depth, Attack, Hold, Release"],
  SUB: ["Suboctaver", "Active, Range, Dry, Octave -1, Octave -2, Active, Range, Dry, Octave -1, Octave -2"],
  "D/RV": [
    "Delay+Chamber",
    "Time, Pattern, Feed Hi Cut, Feedback, Cross Feed, Balance, Pre Delay, Decay, Size, " +
    "Damping, Lo Cut, Mix",
  ],
  "CR/R": [
    "Chorus+Chamber",
    "Speed, Depth, Delay, Phase, Wave, Balance, Pre Delay, Decay, Size, Damping, Lo Cut, Mix",
  ],
  "FL/R": [
    "Flanger+Chamber",
    "Speed, Depth, Delay, Phase, Feed, Balance, Pre Delay, Decay, Size, Damping, Lo Cut, Mix",
  ],
  "D/CR": [
    "Delay+Chorus",
    "Time, Pattern, Feed Hi Cut, Feedback, Cross Feed, Balance, Speed, Depth, Delay, Phase, " +
    "Wave, Mix",
  ],
  "D/FL": [
    "Delay+Flanger",
    "Time, Pattern, Feed Hi Cut, Feedback, Cross Feed, Balance, Speed, Depth, Delay, Phase, " +
    "Feed, Mix",
  ],
  MODD: [
    "Modulation Delay",
    "Time, Delay, Feed, Lo Cut, Hi Cut, Depth, Rate, Setup, Type, Decay, Damping, Balance, " +
    "Mix",
  ],
  GEQ2: ["Dual Graphic EQ", DUAL_EQ],
  GEQ: ["Stereo Graphic EQ", STEREO_EQ],
  TEQ2: ["Dual TrueEQ", DUAL_EQ],
  TEQ: ["Stereo TrueEQ", STEREO_EQ],
  DES2: ["Dual DeEsser", "Lo Band A, Hi Band A, Lo Band B, Hi Band B, Voice A, Voice B"],
  DES: ["Stereo DeEsser", "Lo Band L, Hi Band L, Lo Band R, Hi Band R, Voice, Mode"],
  P1A: [
    "Stereo Xtec EQ1",
    "Active, Gain, Lo Boost, Lo Freq, Lo Att, Hi Width, Hi Boost, Hi Freq, Alt Sel, Hi Freq, " +
    "Transformer",
  ],
  P1A2: [
    "Dual Xtec EQ1",
    "Active A, Gain A, Lo Boost A, Lo Freq A, Lo Att A, Hi Width A, Hi Boost A, Hi Freq A, " +
    "Alt Sel A, Hi Freq A, Transformer A, Active B, Gain B, Lo Boost B, Lo Freq B, Lo Att B, " +
    "Hi Width B, Hi Boost B, Hi Freq B, Alt Sel B, Hi Freq B, Transformer B",
  ],
  PQ5: [
    "Stereo Xtec EQ5",
    "Active, Gain, Lo Freq, Lo Boost, Mid Freq, Mid Boost, Hi Freq, Hi Boost, Transformer",
  ],
  PQ5S: [
    "Dual Xtec EQ5",
    "Active A, Gain A, Lo Freq A, Lo Boost A, Mid Freq A, Mid Boost A, Hi Freq A, Hi Boost A, " +
    "Transformer A, Active B, Gain B, Lo Freq B, Lo Boost B, Mid Freq B, Mid Boost B, Hi Freq " +
    "B, Hi Boost B, Transformer B",
  ],
  WAVD: ["Wave Designer", "Attack A, Sustain A, Gain A, Attack B, Sustain B, Gain B"],
  LIM: ["Precision Limiter", "Input Gain, Out Gain, Squeeze, Knee, Attack, Release, Stereo Link, Auto Gain"],
  CMB: [
    "Combinator",
    "Active, Band Solo, Mix, Attack, Release, Autorelease, SBC speed, SBC ON, Xover, Xover " +
    "Slope, Ratio, Threshold, Gain, Band 1 Threshold, Band 1 Gain, Band 1 Lock, Band 2 " +
    "Threshold, Band 2 Gain, Band 2 Lock, Band 3 Threshold, Band 3 Gain, Band 3 Lock, Band 4 " +
    "Threshold, Band 4 Gain, Band 4 Lock, Band 5 Threshold, Band 5 Gain, Band 5 Lock, Meter " +
    "Mode",
  ],
  CMB2: [
    "Dual Combinator",
    "Active A, Band Solo A, Mix A, Attack A, Release A, Autorelease A, SBC speed A, SBC ON A, " +
    "Xover A, Xover Slope A, Ratio A, Threshold A, Gain A, Band 1 Threshold A, Band 1 Gain A, " +
    "Band 1 Lock A, Band 2 Threshold A, Band 2 Gain A, Band 2 Lock A, Band 3 Threshold A, " +
    "Band 3 Gain A, Band 3 Lock A, Band 4 Threshold A, Band 4 Gain A, Band 4 Lock A, Band 5 " +
    "Threshold A, Band 5 Gain A, Band 5 Lock A, Meter Mode A, Active B, Band Solo B, Mix B, " +
    "Attack B, Release B, Autorelease B, SBC speed B, SBC ON B, Xover B, Xover Slope B, Ratio " +
    "B, Threshold B, Gain B, Band 1 Threshold B, Band 1 Gain B, Band 1 Lock B, Band 2 " +
    "Threshold B, Band 2 Gain B, Band 2 Lock B, Band 3 Threshold B, Band 3 Gain B, Band 3 " +
    "Lock B, Band 4 Threshold B, Band 4 Gain B, Band 4 Lock B, Band 5 Threshold B, Band 5 " +
    "Gain B, Band 5 Lock B, Meter Mode B",
  ],
  FAC: ["Fair Comp", "Active, Input Gain, Threshold, Time, Bias, Gain, Balance"],
  FAC1M: [
    "M/S Fair Comp",
    "Active, Input Gain, Threshold, Time, Bias, Gain, Balance, Active, Input Gain, Threshold, " +
    "Time, Bias, Gain, Balance",
  ],
  FAC2: [
    "Dual Fair Comp",
    "Active, Input Gain, Threshold, Time, Bias, Gain, Balance, Active, Input Gain, Threshold, " +
    "Time, Bias, Gain, Balance",
  ],
  LEC: ["Leisure Comp", "Active, Gain, Peak, Mode, Gain"],
  LEC2: [
    "Dual Leisure Comp",
    "Active A, Gain A, Peak A, Mode A, Gain A, Active B, Gain B, Peak B, Mode B, Gain B",
  ],
  ULC: ["Ultimo Comp", "Active, Input Gain, Out Gain, Attack, Release, Ratio"],
  ULC2: [
    "Dual Ultimo Comp",
    "Active A, Input Gain A, Out Gain A, Attack A, Release A, Ratio A, Active B, Input Gain " +
    "B, Out Gain B, Attack B, Release B, Ratio B",
  ],
  ENH2: [
    "Dual Enhancer",
    "Out Gain A, Bass Gain A, Bass Freq A, Mid Gain A, Mid Q A, Hi Gain A, Hi Freq A, Solo A, " +
    "Out Gain B, Bass Gain B, Bass Freq B, Mid Gain B, Mid Q B, Hi Gain B, Hi Freq B, Solo B",
  ],
  ENH: ["Stereo Enhancer", "Out Gain, Spread, Bass Gain, Bass Freq, Mid Gain, Mid Q, Hi Gain, Hi Freq"],
  EXC2: [
    "Dual Exciter",
    "Tune A, Peak A, Zero Fill A, Timbre A, Harmonics A, Mix A, Solo A, Tune B, Peak B, Zero " +
    "Fill B, Timbre B, Harmonics B, Mix B, Solo B",
  ],
  EXC: ["Stereo Exciter", "Tune, Peak, Zero Fill, Timbre, Harmonics, Mix, Solo"],
  IMG: ["Stereo Imager", "Balance, Mono Pan, Stereo Pan, Shv Gain, Shv Freq, Shv Q, Out Gain"],
  EDI: [
    "Edison EX1",
    "Active, Stereo Input, Stereo Output, ST Spread, LMF Spread, Balance, Center Distance, " +
    "Out Gain",
  ],
  SON: [
    "Sound Maxer",
    "Active A, Lo Contour A, Process A, Out Gain A, Active B, Lo Contour B, Process B, Out " +
    "Gain B",
  ],
  AMP2: [
    "Dual Guitar Amp",
    "Preamp A, Buzz A, Punch A, Crunch A, Drive A, Level A, Low A, High A, Cabinet A, Preamp " +
    "B, Buzz B, Punch B, Crunch B, Drive B, Level B, Low B, High B, Cabinet B",
  ],
  AMP: ["Stereo Guitar Amp", "Preamp, Buzz, Punch, Crunch, Drive, Level, Low, High, Cabinet"],
  DRV2: [
    "Dual Tube Stage",
    "Drive A, Even Har A, Odd Har A, Gain A, Lo Cut A, Hi Cut A, Lo Gain A, Lo Freq A, Hi " +
    "Gain A, Hi Freq A, Drive B, Even Har B, Odd Har B, Gain B, Lo Cut B, Hi Cut B, Lo Gain " +
    "B, Lo Freq B, Hi Gain B, Hi Freq B",
  ],
  DRV: [
    "Stereo Tube Stage",
    "Drive, Even Har, Odd Har, Gain, Lo Cut, Hi Cut, Lo Gain, Lo Freq, Hi Gain, Hi Freq",
  ],
  PIT2: [
    "Dual Pitch Shifter",
    "Semitone 1, Cent 1, Delay 1, Gain 1, Pan 1, Mix 1, Semitone 2, Cent 2, Delay 2, Gain 2, " +
    "Pan 2, Mix 2, Hi Cut",
  ],
  PIT: ["Stereo Pitch", "Semitone, Cent, Delay, Gain, Pan, Mix"],
};

/** The effects a slot can hold. The first four slots take any. The last four take these, which sit in a strip's path. */
const INSERTS = ("GEQ2 GEQ TEQ2 TEQ DES2 DES P1A P1A2 PQ5 PQ5S WAVD LIM FAC FAC1M FAC2 LEC LEC2 " +
  "ULC ULC2 ENH2 ENH EXC2 EXC IMG EDI SON AMP2 AMP DRV2 DRV PHAS FILT PAN SUB").split(" ");

/** How many slots the board has, and how many of them are fed from a bus and come back on effect returns. */
export const SLOTS = 8, FED_SLOTS = 4;

/** The board's words for the effects a slot can hold. */
export const effectsFor = (slot: number): string[] => (slot <= FED_SLOTS ? Object.keys(TABLE) : INSERTS);

/** What the board calls an effect in full: "Hall Reverb" for HALL. Undefined for a word not in the table. */
export const effectTitle = (word: string): string | undefined => TABLE[word]?.[0];

/**
 * A label as part of a value's name: lowercase, with a dash where the label has anything but a letter, a
 * digit or the point inside a number. "Pre Delay" is pre-delay, "Octave -1" is octave-1, "31.5 Hz A" is
 * 31.5-hz-a.
 */
export const named = (label: string): string =>
  label.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/\.(?!\d)/g, "").replace(/^-+|-+$/g, "");

/** Each effect's settings as labels, a repeated one numbered, and as names. */
const SETTINGS = new Map<string, { labels: string[]; names: string[] }>();
for (const [word, [, listed]] of Object.entries(TABLE)) {
  const seen = new Map<string, number>();
  const labels = listed.split(", ").map((label) => {
    const times = (seen.get(label) ?? 0) + 1;
    seen.set(label, times);
    return times === 1 ? label : `${label} ${times}`;
  });
  SETTINGS.set(word, { labels, names: labels.map(named) });
}

/** The labels of an effect's settings, in the board's order. Undefined for a word not in the table. */
export const labelsOf = (word: string): string[] | undefined => SETTINGS.get(word)?.labels;

const two = (n: number) => String(n).padStart(2, "0");

/**
 * What to call each of the values the board handed over for the effect in a slot. The table's names, when
 * the board handed over exactly as many as the table has for that effect. Otherwise their numbers, 01 on, as
 * the board itself counts them: a wrong name would be worse than none.
 */
export function settingNames(word: string, count: number): string[] {
  const known = SETTINGS.get(word)?.names;
  return known && known.length === count ? known : Array.from({ length: count }, (_, i) => two(i + 1));
}
