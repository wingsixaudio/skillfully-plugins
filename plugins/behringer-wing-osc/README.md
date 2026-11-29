# Skillfully Behringer WING Integration

A driver that lets a Skillfully hub talk to a Behringer WING directly, over OSC. It offers the hub's `console`
capability: every input's name, mute, fader and sends, and every other setting the board keeps for an input,
under the board's own names.

This plugin is part of Skillfully. It is not made, endorsed or supported by Behringer or Music Tribe, and uses
their names only to say what it connects to.

**In Listen it only asks.** A question to the board is an address with nothing after it, or an input's address
with the one word `*`, which asks the board to hand that input over. Neither changes anything. There is one
place in the code a message leaves from (`#send` in `board.ts`), and while the device is in Listen it refuses
to send anything else, whoever asked. The hub does not send a command to a device in Listen either. This is
the same rule held a second time, at the board.

## What it reads

It asks the board to hand over each input whole: every setting the board would keep for it in a snapshot,
about 265 for a channel, in one answer. Reading every input of the board is 49 questions, and then two for
each input's preamp.

Six kinds of setting have a name every board shares, so a screen made for any board can use them:

| On the board     | On the hub                                     |
| ---------------- | ---------------------------------------------- |
| `name`           | `console/input/<n>/name`                       |
| `mute`           | `console/input/<n>/mute`                       |
| `fdr`            | `console/input/<n>/fader`, in dB               |
| `send.<bus>.lvl` | `console/input/<n>/bus/<bus>/level`, in dB     |
| `send.<bus>.pan` | `console/input/<n>/bus/<bus>/pan`, -100 to 100 |
| `send.<bus>.on`  | `console/input/<n>/bus/<bus>/on`               |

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
| `send.3.mode` | `console/input/<n>/own/send/3.mode` | `PRE`       |
| `in.conn.grp` | `console/input/<n>/own/in/conn.grp` | `LCL`       |
| `col`         | `console/input/<n>/own/strip/col`   | `1`         |

Each value is text, exactly as the board wrote it. This driver does not say what any of them means, and does
not keep a list of them: whatever the board hands over is what is offered. So a channel given a different EQ
or compressor model is still read whole. A setting directly on an input, with no group of its own on the
board, is put in the group `strip`.

That includes the filter, gate, EQ and dynamics, the sends' modes, the sends to the mains and the matrices,
the insert points, and which source feeds the input.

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
- The board's own settings of one input go back in **one message**, in the form the board hands them over in.
  The input is then read again and each setting is reported as the board now writes it. Asked for `2.54`, a
  board that keeps one decimal reports `2.5`. A setting the board would not take is reported as what it still
  holds.
- Only a setting the board has handed over can be set, and only with plain text of up to 64 characters with no
  comma, quote or equals sign, so a value cannot carry a second setting inside it.
- A name is never set.

## What it does not read yet

- The buses, mains and matrices themselves, and the effects.
- Meters.

## Setting it up

1. Put the board and the hub's computer on the same network. A cable is better than Wi-Fi: OSC messages are
   not sent again by the network if one is lost. This driver asks again itself, once.
2. On the hub, open the device's page and type the board's address under **Board address**.
3. Allow its two network requests: the board's address on port 2223, and listening for incoming connections.
   The second is the port the board sends its answers to.
4. Leave it in Listen until what it shows matches the board.

## Hearing changes as they happen

The board lets **one** program at a time subscribe to its changes over OSC, and the newest one to ask takes
the place of the one before. So this is a setting, off to begin with.

- **Off:** every value is read again every 30 seconds. Nothing else that talks to the board is disturbed.
- **On:** the board tells this driver about each change as it happens. A change to one of the board's own
  settings arrives as a number, so the input it belongs to is read again for the board's own way of writing
  it. Every value is still read again every 5 minutes in case a message was lost. Anything else subscribed to
  the board over OSC, such as a Companion module for it, stops hearing changes while this is on.

## What its status says

| Status                                                   | What it means                                                                                               |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Settings incomplete. Type the board's address.           | There is nothing to talk to yet.                                                                            |
| Waiting to be allowed to listen for the board's answers. | Allow the request on the device's page.                                                                     |
| No answer from the board.                                | Nothing at that address says it is a WING. What was last read is kept, and it keeps asking every 5 seconds. |
| Reading the board.                                       | It was found and is being read for the first time.                                                          |
| N answers from the board are missing or not understood.  | Those values are left as they were. The device's log names a few of the addresses, under `console.unread`.  |
| The board does not hand over whole inputs.               | Names, mutes, faders and sends are read one at a time. The board's own settings are not read.               |

It asks about eight inputs at a time and waits for the answers, so the board sets the pace. A question with no
answer in 0.3 seconds is asked once more.

## What has and has not been tried

It has been run against a pretend board that answers the way the board's documentation describes, through a
real hub and over a real network connection on one computer. **It has not been run against a real WING.**
Where the documentation does not say what the board does, the pretend board guesses, and says so in its code:
what the board says about an address it does not have, what it says about the preamp of an input that has
none, whether it rounds a level it is given, how it writes a name with a space in it, and what it does with
the rest of a message after a setting it will not take.

To try it without a board:

```sh
deno run --allow-net plugins/behringer-wing-osc/pretend_wing_test.ts
```

Then give the device the address of the computer that is running on.

## Where the addresses come from

Patrick-Gilles Maillot's "WING Remote Protocols", written for firmware 3.0.5 and later. The document is not
part of this repository. `wing.ts` holds the six settings that have shared names, one row each, and the form
the board hands an input over in. It names no other setting.
