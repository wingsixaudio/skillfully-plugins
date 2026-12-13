# Skillfully Behringer WING Integration

A driver that lets a Skillfully hub talk to a Behringer WING directly, over OSC, and read its meters over the
board's own connection. It offers the hub's `console` capability: every input's name, mute, fader and sends,
and every other setting the board keeps for an input, under the board's own names. It reads every bus the same
way, and the board's mains, matrices, DCAs, effects and mute groups. It says what each of those is, where each
send is taken, what goes to what, which strips are stereo and which control groups each is in, in the words
every board shares. It reports how loud each input, bus, main and matrix is right now.

This plugin is part of Skillfully. It is not made, endorsed or supported by Behringer or Music Tribe, and uses
their names only to say what it connects to.

**In Listen it only asks.** A question to the board is an address with nothing after it, or the address of an
input, a bus or another section with the one word `*`, which asks the board to hand it over. Neither changes
anything. There is one place in the code a message leaves from (`#send` in `board.ts`), and while the device
is in Listen it refuses to send anything else, whoever asked. The hub does not send a command to a device in
Listen either. This is the same rule held a second time, at the board. Two things are said outside that place,
and both are questions too: asking for meters, on the board's other connection, and asking the network who is
a board.

## What it reads

It asks the board to hand over each input whole: every setting the board would keep for it in a snapshot,
about 265 for a channel, in one answer. It asks the same of each bus and each other section. Reading the whole
board is 117 questions: who is there, 48 inputs, 16 buses and 52 other sections. Then three for each input:
two for its preamp, and one for whether it is mono or stereo.

These settings have a name every board shares, so a screen, a rule or a skill made for any board can use them:

| On the board                   | On the hub                                                         |
| ------------------------------ | ------------------------------------------------------------------ |
| `name`                         | `console/input/<n>/name`                                           |
| `mute`                         | `console/input/<n>/mute`                                           |
| `fdr`                          | `console/input/<n>/fader`, in dB                                   |
| `send.<bus>.lvl`               | `console/input/<n>/bus/<bus>/level`, in dB                         |
| `send.<bus>.pan`               | `console/input/<n>/bus/<bus>/pan`, -100 to 100                     |
| `send.<bus>.on`                | `console/input/<n>/bus/<bus>/on`                                   |
| `send.<bus>.mode`              | `console/input/<n>/bus/<bus>/tap`: `pre`, `post` or `group`        |
| `main.<m>.on`, `lvl`, `pre`    | `console/input/<n>/to/main/<m>/on`, `level`, `tap`                 |
| `send.MX<x>.on`, `lvl`, `mode` | `console/input/<n>/to/mtx/<x>/on`, `level`, `tap`                  |
| `in.set.$mode`                 | `console/input/<n>/width`: `mono`, `stereo` or `mid-side`          |
| `tags`                         | `console/input/<n>/in/dca/<d>`, for each of 16 DCAs                |
| `col`, `icon`                  | `console/input/<n>/color`, `icon`: the board's number, written out |

A board's word becomes the hub's: `PRE`, `POST` and `GRP` are `pre`, `post` and `group`, and the switch that
sends something to a main before the fader is `pre` when it is on and `post` when it is off.

**Which DCAs a strip is in is read and not set.** The board keeps that as tags, `#D1` to `#D16`, in one line
of text with whatever else is written there. The driver reads them. How the board wants that line written back
is not in the document this driver is written from, so it does not write it. The line itself is still among
the board's own settings, `own/strip/tags`, as the board wrote it.

Channels 1 to 40 are inputs 1 to 40, and the 8 aux inputs are 41 to 48. A level at the bottom of its range,
-144, is what the board shows as -oo.

**Everything else is passed on as the board's own.** The first part of the board's name for a setting is its
group and the rest is its name:

| On the board  | On the hub                          | For example |
| ------------- | ----------------------------------- | ----------- |
| `eq.2g`       | `console/input/<n>/own/eq/2g`       | `-3.5`      |
| `flt.hcf`     | `console/input/<n>/own/flt/hcf`     | `10k02`     |
| `dyn.mdl`     | `console/input/<n>/own/dyn/mdl`     | `COMP`      |
| `gate.ratio`  | `console/input/<n>/own/gate/ratio`  | `1:3`       |
| `send.3.pon`  | `console/input/<n>/own/send/3.pon`  | `0`         |
| `in.conn.grp` | `console/input/<n>/own/in/conn.grp` | `LCL`       |
| `led`         | `console/input/<n>/own/strip/led`   | `0`         |

Each value is text, exactly as the board wrote it. This driver does not say what any of them means, and does
not keep a list of them: whatever the board hands over is what is offered. So a channel given a different EQ
or compressor model is still read whole. A setting directly on an input, with no group of its own on the
board, is put in the group `strip`.

That includes the filter, gate, EQ and dynamics, the insert points, and which source feeds the input.

## Names, and what feeds an input

A name can be set: an input's, a bus's, a main's, a matrix's, a DCA's and a mute group's. The board keeps 16
characters, so a longer name is cut before it is sent, and what the board then holds is what is reported.

What feeds each input is worked out from what the board hands over with it, the group of its source and which
one of them, and passed on as `console/input/<n>/source`: `LCL 3`, `A 12`, or `OFF`. When an input is switched
to its alternate source, it is the alternate. A source is read and not set here. The group and number
themselves are still among the board's own settings, `own/in/conn.grp` and `own/in/conn.in`.

## A label's color and icon

The color and the icon on a label are passed on under the names every board shares, `color` and `icon`, for an
input, a bus, a main, a matrix and a DCA. Each holds the board's own number for it, written out: `9`, `105`.
Both can be set.

- **Color** is 1 to 18. The driver's notes give each a name and a color, so a screen can show a strip's label
  in its color. The names are this driver's own, and the colors are read off the printed chart in the
  document, so they are close to the board's and not measured from it.
- **Icon** is a number in one of the board's families: 0 to 14 general, 100 to 114 vocals and microphones, 200
  to 224 drums and percussion, 300 to 319 strings and winds, 400 to 409 keys, 500 to 524 speakers, 600 to 614
  specials. The document shows the icons as pictures without saying which number is which, so the driver has
  no name or picture for any of them. A screen shows the number.

Before 0.7.0 these were among the board's own settings, as `own/strip/col` and `own/strip/icon`. A canvas or a
rule that used those names needs the new ones.

## What the driver says about the board's own settings

The board's own settings reach the hub as the board names them, and a name such as `eq/1g` says little. So the
driver ships notes, in `notes.json`: for 138 kinds of setting, what a person would call it, what it does, and
its unit and range or the words it can be. A hub gives them to its agent beside a value and on request, as
what this driver's author says about the board. They are information, and the hub never treats them as an
instruction.

| On the hub         | The note                                                                            |
| ------------------ | ----------------------------------------------------------------------------------- |
| `…/own/eq/1g`      | EQ band gain, -15 to 15 dB                                                          |
| `…/own/flt/lcf`    | Low cut frequency, 20 to 2000 Hz. The board writes 1 kHz and above with a k: `1k25` |
| `…/own/dyn/det`    | Compressor detects: `PEAK` or `RMS`                                                 |
| `…/own/send/3.pon` | Send ignores mute: `0` or `1`                                                       |

Of a channel's 161 own settings on the pretend board, 138 have a note. The rest are mostly the side chains of
the gate and the compressor.

Where a note lists the words a setting can be, the hub refuses any other. Only short lists the document gives
whole are written that way: switches, slopes, and a few two- and three-way choices. A model (of EQ,
compressor, gate or effect) has a description and no list, since a newer board may have more of them. A range
is shown and not held: a number past it is sent, and the board holds what it can.

The notes are written from the document, like the driver. A test holds each one to the pretend board: it is
about something the board hands over, and what the board holds for it fits what the note says.

## The buses

A bus is handed over whole like an input. Its name, mute and fader have shared names, and so have what it
sends on to the mains and the matrices, whether it is mono or stereo, and which DCAs it is in. Everything else
is passed on as the board's own, named the same way an input's are:

| On the board                  | On the hub                                                         |
| ----------------------------- | ------------------------------------------------------------------ |
| `name`                        | `console/bus/<n>/name`                                             |
| `mute`                        | `console/bus/<n>/mute`                                             |
| `fdr`                         | `console/bus/<n>/fader`, in dB                                     |
| `eq.2g`                       | `console/bus/<n>/own/eq/2g`                                        |
| `busmono`                     | `console/bus/<n>/own/strip/busmono`                                |
| `busmono`                     | `console/bus/<n>/width`: `stereo`, or `mono` when the switch is on |
| `main.<m>.on`, `lvl`, `pre`   | `console/bus/<n>/to/main/<m>/on`, `level`, `tap`                   |
| `send.MX<x>.on`, `lvl`, `pre` | `console/bus/<n>/to/mtx/<x>/on`, `level`, `tap`                    |
| `tags`                        | `console/bus/<n>/in/dca/<d>`                                       |

The mono switch is passed on both ways: as what the hub calls width, which is read, and as the board's own
setting, which can be set. What a bus sends to another bus is among its own settings.

## The other sections

The mains, matrices, DCAs, effects and mute groups are read the same way and passed on under the board's own
word for each: `main` 1 to 4, `mtx` 1 to 8, `dca` 1 to 16, `fx` 1 to 16 and `mgrp` 1 to 8.

Each says what kind of thing it is in the words every board shares, so nothing has to know this board's names
to find its mains or its control groups:

| The board's word | `console/section/<word>/<n>/kind` | Also has, under shared names                                                                        |
| ---------------- | --------------------------------- | --------------------------------------------------------------------------------------------------- |
| `main`           | `main`                            | `name`, `mute`, `fader`, `color`, `icon`, `width`, `to/mtx/<x>/on`, `level` and `tap`, `in/dca/<d>` |
| `mtx`            | `matrix`                          | `name`, `mute`, `fader`, `color`, `icon`, `width`, `in/dca/<d>`                                     |
| `dca`            | `group`                           | `name`, `mute`, `fader`, `color`, `icon`                                                            |
| `mgrp`           | `mute-group`                      | `name`, `mute`                                                                                      |
| `fx`             | `effect`                          |                                                                                                     |

Every other setting of a section is the board's own:

| On the board       | On the hub                      | For example |
| ------------------ | ------------------------------- | ----------- |
| `/fx/2` `mdl`      | `console/section/fx/2/fx/mdl`   | `PLATE`     |
| `/dca/1` `led`     | `console/section/dca/1/dca/led` | `0`         |
| `/main/1` `eq.2g`  | `console/section/main/1/eq/2g`  | `-3.5`      |
| `/mtx/8` `dir.tap` | `console/section/mtx/8/dir/tap` | `PRE`       |

A setting with no group of its own on the board goes in a group named for the section. An effect has whatever
settings its model has: a slot given a different effect is read whole, with different settings.

Nothing about a section is promised to the hub. One the board says nothing for is left out, is not counted as
anything missing, and is asked for again now and then.

## The preamp

Preamp gain and phantom power belong to the socket a channel is fed from, and the board does not hand them
over with an input. They are read apart, each at its own address, after every input has been read:

| On the board  | On the hub                             |
| ------------- | -------------------------------------- |
| `in/set/$g`   | `console/input/<n>/preamp/gain`, in dB |
| `in/set/$vph` | `console/input/<n>/preamp/phantom`     |

- They are offered **where the board answers for them**. An input fed by something with no preamp shows no
  gain and no phantom power, and that is not counted as anything missing. The board is asked again now and
  then, in case the input has been given a different source.
- The hub's definition of a board says of both that setting them needs care, and why. Anything that sets
  values on a person's behalf has that to show.
- They are set only by name, one at a time, in Act. Writing an input's own settings back never carries a
  preamp along, because they are not among what the board handed over.
- The gain is whatever the board holds after it is set. A preamp that moves in steps of 2.5 dB, asked for 13,
  reports 12.5.

## What it sets

Only once the device is put in Act.

- A value with a shared name is sent to its own address. The board is then asked what it holds, and that is
  what is reported.
- The board's own settings of one input, one bus or one other section go back in **one message**, in the form
  the board hands them over in. It is then read again and each setting is reported as the board now writes it.
  Asked for `2.54`, a board that keeps one decimal reports `2.5`. A setting the board would not take is
  reported as what it still holds.
- Only a setting the board has handed over can be set, and only with plain text of up to 64 characters with no
  comma, quote or equals sign, so a value cannot carry a second setting inside it.
- A name is cut to the 16 characters the board keeps before it is sent.

## The meters

How loud each input, bus, main and matrix is right now, in dB:

| On the hub                         | What it reads                                        |
| ---------------------------------- | ---------------------------------------------------- |
| `console/input/<n>/meter`          | What comes into the input, before its fader and mute |
| `console/bus/<n>/meter`            | What goes out of the bus                             |
| `console/section/main/<1-4>/meter` | What goes out of the main                            |
| `console/section/mtx/<1-8>/meter`  | What goes out of the matrix                          |

- **They do not come over OSC.** The board sends its meters only to a program that connects to its own port,
  2222, and asks for them there. The driver opens that connection for this and nothing else. It says where to
  send the meters and which ones, and asks again every two seconds, since the board stops five seconds after
  it was last asked. The readings then arrive as datagrams at a port of the driver's own.
- **Asking changes nothing on the board,** so meters are read in Listen too.
- **One connection of a few.** The board takes a limited number of such connections at a time. If another
  program cannot connect to the board, turn **Read the meters** off for this device.
- **Everything else goes on without them.** If the board cannot be reached that way, or the hub has not yet
  allowed it, the driver reads and sets everything else as before and tries the connection again every five
  seconds.
- A stereo strip has one meter, which reads its louder side.
- A meter is held to -90 to 18. The board sends each reading in 256ths of a dB and the document does not say
  how low or how high one goes, so this is the range the hub already draws for another board: nothing at all
  is -90.
- A DCA has no meter: no sound goes through one. An effect's meters and the gate and dynamics meters of a
  strip are not read.
- Readings are passed on at most twenty times a second. The hub keeps none of them, only its short summary of
  each half minute a meter was playing.

## What it does not read yet

- Routing, the board's own configuration, and anything else that is not an input, a bus or one of the sections
  above.

## Setting it up

1. Put the board and the hub's computer on the same network. A cable is better than Wi-Fi: OSC messages are
   not sent again by the network if one is lost. This driver asks again itself, once.
2. On the hub, open the device's page. Allow it to listen for incoming connections and to broadcast to the
   local network on port 2222, and a board that answers is offered under **Board address**: choose it. Or type
   the board's address there, from its network settings.
3. Allow its other two network requests: the board's address on port 2223, and on port 2222. The second is for
   the meters. Listening is the ports the board sends its answers and its meters to. A hub that already runs
   an earlier version of this driver asks again for port 2222 when it is updated. Until that is allowed there
   are no meters, and nothing else is affected.
4. Leave it in Listen until what it shows matches the board.

## Finding the board

With no address yet, the driver asks the whole local network who is a WING, every ten seconds, and offers
whoever answers where the address is typed, by name, model and firmware. With an address it asks once, so the
boards on the network are still offered if the address needs changing.

- The question is five letters, `WING?`, sent to everyone on the board's own port, 2222. It is the same bytes
  every time and changes nothing. Nothing else is ever sent to everyone.
- A board is listed by where its answer came from, not by the address it says it has, and only its name, its
  model and its firmware are kept, as plain text. Its serial number is not kept.
- **A person chooses.** The driver never fills in an address by itself, and the hub still asks a superuser
  before the driver may reach the address that was chosen.
- Looking is a network request of its own, and a superuser may leave it off. Then nothing is looked for and
  the address is typed.
- A board on another network, or behind a router that does not pass broadcasts on, does not hear the question.
  Type its address.

## Hearing changes as they happen

The board lets **one** program at a time subscribe to its changes over OSC, and the newest one to ask takes
the place of the one before. So this is a setting, off to begin with.

- **Off:** every value is read again every 30 seconds. Nothing else that talks to the board is disturbed.
- **On:** the board tells this driver about each change as it happens. A change to one of the board's own
  settings arrives as a number, so the input, bus or section it belongs to is read again for the board's own
  way of writing it. Every value is still read again every 5 minutes in case a message was lost. Anything else
  subscribed to the board over OSC, such as a Companion module for it, stops hearing changes while this is on.

## What its status says

| Status                                                   | What it means                                                                                                        |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Settings incomplete. Found (a board): choose it.         | A board answered on this network. Choose it under **Board address**.                                                 |
| Settings incomplete. Type the board's address.           | There is nothing to talk to yet.                                                                                     |
| Waiting to be allowed to listen for the board's answers. | Allow the request on the device's page.                                                                              |
| No answer from the board.                                | Nothing at that address says it is a WING. What was last read is kept, and it keeps asking every 5 seconds.          |
| Reading the board.                                       | It was found and is being read for the first time.                                                                   |
| N answers from the board are missing or not understood.  | Those values are left as they were. The device's log names a few of the addresses, under `console.unread`.           |
| The board does not hand over whole inputs.               | Names, mutes, faders and sends are read one at a time. The board's own settings and its other sections are not read. |

It asks about eight inputs at a time and waits for the answers, so the board sets the pace. A question with no
answer in 0.3 seconds is asked once more.

## What has and has not been tried

It has been run against a pretend board that answers the way the board's documentation describes, through a
real hub and over a real network connection on one computer. **It has not been run against a real WING.**
Where the documentation does not say what the board does, the pretend board guesses, and says so in its code:
what the board says about an address it does not have, what it says about the preamp of an input that has
none, whether it rounds a level it is given, how it writes a name with a space in it, and what it does with
the rest of a message after a setting it will not take.

The buses and the other sections rest on less. The documentation lists what a bus, a main, a matrix, a DCA, a
mute group and an effect have, and shows a whole effect being handed over. It does not show one of the others
being handed over, and which settings are in each group of a bus is taken from a channel's. The first reading
of a real board, in Listen, is what will show whether each of them answers.

Version 0.4.0 rests on the document in these places, and on a guess where it says nothing:

- **Stereo.** An input's `in/set/$mode` is read as mono, stereo or mid-side. A bus, a main and a matrix are
  taken to be stereo unless their mono switch is on. The document lists the switch and does not say more.
- **Tags.** The document says `#D1` to `#D16` put a strip in a DCA. It does not show a line of tags with more
  than one in it, or how the board hands one over. The pretend board puts a line with a comma in single
  quotes. If a real board does not, that strip is not handed over whole, the device's status says so, and its
  names, mutes, faders and sends are still read one at a time.
- **Mute groups.** What puts a strip in a mute group is not in the document, so it is not read.
- **Finding the board.** The document says the question is sent to a board's address, and that the maker's own
  library finds a board by asking the whole network. That a board answers when everyone is asked at once is
  taken from that. If a real one does not, none is offered and the address is typed.
- **Meters.** Version 0.8.0 reads them, and all of it rests on the document: the connection on port 2222, the
  bytes that ask, that each of these strips sends eight readings of two bytes, and which of the eight is
  which. The document does not say how often the board sends, what it sends for silence, or whether an answer
  this long comes in one datagram. If what arrives is not the length the document says, nothing is made of it
  and the device's log says so once, under `console.meters.unread`, with the length that came.

To try it without a board:

```sh
deno run --allow-net plugins/behringer-wing-osc/pretend_wing_test.ts
```

Then give the device the address of the computer that is running on, or let the driver find it. It answers OSC
on port 2223, says who it is on port 2222, and sends meters to whoever asks there, with a few strips playing
so a meter can be seen to move.

## Where the addresses come from

Patrick-Gilles Maillot's "WING Remote Protocols", written for firmware 3.0.5 and later. The document is not
part of this repository. `wing.ts` holds the settings that have shared names, one row each, the sorts of
section the board has and how many of each, and the form the board hands one over in. It names no other
setting. `meters.ts` holds what is said on the board's own connection to ask for meters, and how the answer is
read.
