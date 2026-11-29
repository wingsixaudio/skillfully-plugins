# Skillfully Behringer WING Integration

A driver that lets a Skillfully hub talk to a Behringer WING directly, over OSC. It offers the hub's `console`
capability: every input's name, and how much of each input goes to each bus and where it is panned there.

This plugin is part of Skillfully. It is not made, endorsed or supported by Behringer or Music Tribe, and uses
their names only to say what it connects to.

**In Listen it only asks.** A question to the board is an address with nothing after it, and it changes
nothing. Anything that sets a value carries the value after the address. There is one place in the code a
message leaves from (`#send` in `board.ts`), and while the device is in Listen it refuses to send one that
carries a value, whoever asked. The hub does not send a command to a device in Listen either. This is the same
rule held a second time, at the board.

## What it reads

| On the board                              | On the hub                                     |
| ----------------------------------------- | ---------------------------------------------- |
| `/ch/1/name` to `/ch/40/name`             | `console/input/1/name` to `…/40/name`          |
| `/aux/1/name` to `/aux/8/name`            | `console/input/41/name` to `…/48/name`         |
| `/ch/<n>/send/<bus>/lvl`, and for `/aux/` | `console/input/<n>/bus/<bus>/level`, in dB     |
| `/ch/<n>/send/<bus>/pan`, and for `/aux/` | `console/input/<n>/bus/<bus>/pan`, -100 to 100 |

That is 48 inputs to 16 buses: 1,584 values. A level at the bottom of its range, -144, is what the board shows
as -oo.

Put in Act, it sets a send level or a send pan, then asks the board what it holds and reports that. A name is
never set.

## What it does not read yet

- Whether a send is switched on. The board keeps that apart from the send's level, so a send can show a level
  here and still be off.
- Whether a send is before or after the fader, and whether its pan follows the channel's.
- Faders, mutes, EQ, dynamics, gate, preamp gain and phantom power.
- Sends to the mains and the matrices, and anything about the buses themselves.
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
- **On:** the board tells this driver about each change as it happens, and every value is still read again
  every 5 minutes in case a message was lost. Anything else subscribed to the board over OSC, such as a
  Companion module for it, stops hearing changes while this is on.

## What its status says

| Status                                                   | What it means                                                                                               |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Settings incomplete. Type the board's address.           | There is nothing to talk to yet.                                                                            |
| Waiting to be allowed to listen for the board's answers. | Allow the request on the device's page.                                                                     |
| No answer from the board.                                | Nothing at that address says it is a WING. What was last read is kept, and it keeps asking every 5 seconds. |
| Reading the board.                                       | It was found and is being read for the first time.                                                          |
| The board did not answer for N of 1584 values.           | Those values are left as they were. The device's log names a few of the addresses, under `console.unread`.  |

It asks eight questions at a time and waits for the answers, so the board sets the pace. A question with no
answer in 0.3 seconds is asked once more.

## What has and has not been tried

It has been run against a pretend board that answers the way the board's documentation describes, through a
real hub and over a real network connection on one computer. **It has not been run against a real WING.**
Where the documentation does not say what the board does, the pretend board guesses, and says so in its code:
what the board says about an address it does not have, and whether it rounds a level it is given.

To try it without a board:

```sh
deno run --allow-net plugins/behringer-wing-osc/pretend_wing_test.ts
```

Then give the device the address of the computer that is running on.

## Where the addresses come from

Patrick-Gilles Maillot's "WING Remote Protocols", written for firmware 3.0.5 and later. The document is not
part of this repository. `wing.ts` holds the few addresses this driver uses, one row for each kind of value.
