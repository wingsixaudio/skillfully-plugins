# Skillfully Behringer X32 Integration

A driver that lets a Skillfully hub talk to a Behringer X32 or a Midas M32 directly, over OSC. It offers the
hub's `console` capability: every input's name, mute, fader and sends, and every bus's name, mute and fader.

This plugin is part of Skillfully. It is not made, endorsed or supported by Behringer, Midas or Music Tribe,
and uses their names only to say what it connects to.

**In Listen it only asks.** A question to the board is an address with nothing after it. It changes nothing.
There is one place in the code a message leaves from (`#send` in `board.ts`), and while the device is in
Listen it refuses to send anything with a value after its address, whoever asked. The hub does not send a
command to a device in Listen either. This is the same rule held a second time, at the board.

## What it reads

| On the board             | On the hub                                     |
| ------------------------ | ---------------------------------------------- |
| `config/name`            | `console/input/<n>/name`                       |
| `mix/on`                 | `console/input/<n>/mute`, the other way round  |
| `mix/fader`              | `console/input/<n>/fader`, in dB               |
| `mix/<bus>/level`        | `console/input/<n>/bus/<bus>/level`, in dB     |
| `mix/<bus>/on`           | `console/input/<n>/bus/<bus>/on`               |
| `mix/<odd bus>/pan`      | `console/input/<n>/bus/<bus>/pan`, -100 to 100 |
| `/bus/<n>` `config/name` | `console/bus/<n>/name`                         |
| `/bus/<n>` `mix/on`      | `console/bus/<n>/mute`, the other way round    |
| `/bus/<n>` `mix/fader`   | `console/bus/<n>/fader`, in dB                 |

- **The inputs.** Channels 1 to 32 are inputs 1 to 32, the 8 aux inputs are 33 to 40, and the 8 effect returns
  are 41 to 48. Every model in the family has the same ones, whatever sockets and faders it has.
- **Mute.** The board keeps "on" where the hub keeps "mute". On is not muted.
- **Levels.** The board keeps a fader as a position from 0 to 1, and this driver turns that into dB the way
  the board's own screen does, to one decimal. The bottom of a fader, which the board shows as -oo, is -90.
- **Steps.** A fader has 1024 positions and a send has 161, so a level that is set lands on the nearest one
  and that is what is reported. Asked for -7.1 on a send, the board holds -7.0.
- **Pan.** The board keeps one pan for each pair of buses (1 with 2, 3 with 4), and it is where the input sits
  between the two once they are linked as a stereo bus. Both buses of a pair show the same pan here, and
  setting either sets both. It moves in steps of 2.

Reading the whole board is about 2,100 questions: who is there, then one for each value.

## What it sets

Only once the device is put in Act. A value is sent to its own address. The board is then asked what it holds,
and that is what is reported. A name is never set.

## What it does not read yet

- Preamp gain and phantom power.
- The board's own settings of an input or a bus, such as its EQ and compressor.
- The mains, matrices, DCAs, effects and mute groups.
- Meters.

## Setting it up

1. Put the board and the hub's computer on the same network. A cable is better than Wi-Fi: OSC messages are
   not sent again by the network if one is lost. This driver asks again itself, once.
2. On the board, press **Setup** and open **Network** to see its IP address.
3. On the hub, open the device's page and type that address under **Board address**.
4. Allow its two network requests: the board's address on port 10023, and listening for incoming connections.
   The second is the port the board sends its answers to.
5. Leave it in Listen until what it shows matches the board.

## Hearing changes as they happen

The board tells a few programs at a time about each change, for ten seconds after each one last asked. This
driver asks every five seconds. Asking is a question like any other: it carries no value and changes nothing
on the board, so it is sent in Listen too.

- **On**, which is how it starts: a move of a fader at the board shows on the hub at once. Every value is
  still read again every 5 minutes in case a message was lost.
- **Off:** every value is read again once a minute. Turn it off if another program that is connected to the
  board, such as its own remote app, stops following it.

## What its status says

| Status                                                   | What it means                                                                                                |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Settings incomplete. Type the board's address.           | There is nothing to talk to yet.                                                                             |
| Waiting to be allowed to listen for the board's answers. | Allow the request on the device's page.                                                                      |
| No answer from the board.                                | Nothing at that address says it is an X32 or M32. What was last read is kept, and it keeps asking every 5 s. |
| Reading the board.                                       | It was found and is being read for the first time.                                                           |
| N answers from the board are missing or not understood.  | Those values are left as they were. The device's log names a few of the addresses, under `console.unread`.   |

It asks eight questions at a time and waits for the answers, so the board sets the pace. A question with no
answer in 0.3 seconds is asked once more.

A smaller mixer from the same maker answers "who is there" the same way and keeps its values somewhere else.
This driver looks at the model it is told and leaves anything that is not an X32 or M32 alone.

## What has and has not been tried

It has been run against a pretend board: by its own tests, and by the hub's conformance test over a real
network connection on one computer. **It has not been run against a real X32.** The pretend board answers the
way Patrick-Gilles Maillot's document says the board does, and the way the stand-in for the board that he
publishes does. Where those do not settle what a real board does, the pretend board guesses, and says so in
its code: what the board does when one more program asks to hear changes than it can tell.

The first reading of a real board, in Listen, is what will show whether every address answers.

To try it without a board:

```sh
deno run --allow-net plugins/behringer-x32-osc/pretend_x32_test.ts
```

Then give the device the address of the computer that is running on.

## Where the addresses come from

Patrick-Gilles Maillot's "Unofficial X32/M32 OSC Remote Protocol", version 4.09-03 of December 2026, and the
command tables he publishes with his X32 tools at
[github.com/pmaillot/X32-Behringer](https://github.com/pmaillot/X32-Behringer). Every address this driver
uses, what kind of value it holds, the number of steps a fader, a send and a pan have, the shape of the fader,
the answer to "who is there", and how the board tells up to four programs of changes for ten seconds at a time
were checked against both. Neither the document nor any of his code is part of this repository.

`x32.ts` holds the values that have shared names, one row each, and the shape of the board's fader. It names
no other setting.
