# Skillfully Behringer X32 Integration

A driver that lets a Skillfully hub talk to a Behringer X32 or a Midas M32 directly, over OSC. It offers the
hub's `console` capability: every input's name, mute, fader and sends, every bus's name, mute and fader, the
name, mute and fader of the mains, the matrices and the DCAs, the preamp that feeds each input, each group of
settings the board keeps for an input, a bus, a main or a matrix, and the meters.

This plugin is part of Skillfully. It is not made, endorsed or supported by Behringer, Midas or Music Tribe,
and uses their names only to say what it connects to.

**In Listen it only asks.** A question to the board is an address with nothing after it. Two requests have to
say what they are asking for: `/node` with the name of one group of settings this driver knows, which asks the
board to hand that group over, and `/meters` with one of the two sets of meters this driver reads. None of
these changes anything. There is one place in the code a message leaves from (`#send` in `board.ts`), and
while the device is in Listen it refuses to send anything else, whoever asked. The hub does not send a command
to a device in Listen either. This is the same rule held a second time, at the board.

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

### The mains, the matrices and the DCAs

These are neither inputs nor buses. The hub has one place for whatever a board has besides those, a
**section**, of a sort the board names. This driver uses the board's own names for them:

| On the board              | On the hub                                            |
| ------------------------- | ----------------------------------------------------- |
| `/main/st` `mix/fader`    | `console/section/main/st/fader`, in dB                |
| `/main/st` `mix/on`       | `console/section/main/st/mute`, the other way round   |
| `/main/st` `config/name`  | `console/section/main/st/name`                        |
| `/main/m`, the same three | `console/section/main/m/...`                          |
| `/mtx/<01-06>`, the same  | `console/section/mtx/<1-6>/...`                       |
| `/dca/<1-8>/fader`        | `console/section/dca/<1-8>/fader`, in dB              |
| `/dca/<1-8>/on`           | `console/section/dca/<1-8>/mute`, the other way round |
| `/dca/<1-8>/config/name`  | `console/section/dca/<1-8>/name`                      |

- **Main st** is the stereo main, the one most boards call LR. **Main m** is the mono one.
- They are set, and move in steps, as an input's fader and mute do.
- A hub too old to know that a section can have a fader refuses this driver, and says it needs a newer version
  of Skillfully.

Reading the whole board is about 3,100 questions: who is there, one for each value above, one for each group
of the board's own settings, up to three for each input's preamp, and one for each pair that can be tied.

## Finding the board

A board does not have to be found by reading its address off its screen. Once this driver is allowed to look,
it asks everyone on the local network who is a board, and each one that answers is offered where the address
is typed, by its name, model and firmware.

- **It is one question, the same one the board's own apps find it with.** `/xinfo`, with nothing after it,
  sent to every device on the network at once. It changes nothing on any of them. It is the only thing this
  driver ever sends to more than one device.
- **Looking is its own permission.** The manifest asks for `255.255.255.255:10023`, which the hub shows as a
  broadcast to the local network, with a note that every device receives it. A superuser allows it on the
  device's page or does not. Without it nothing is looked for, and the address is typed.
- **A person picks.** A board that answers is offered. Nothing fills the address in by itself, and what the
  driver may reach is still decided by the address a person chose and a superuser allowed.
- **What a board says of itself is only shown.** Anything on a network can answer. A board is listed by where
  its answer came from, which is where it can be reached, and not by the address it claims. Its name, model
  and firmware are cut to plain text. Only the X32 and M32 family is listed.
- **When.** At every start, once. With no address filled in, again every ten seconds, so a board that is
  switched on later turns up.
- A board on another network, or behind a router that does not pass broadcasts on, is not found. Its address
  can still be typed.

## The board's own settings

The board keeps the rest of what an input, a bus, a main or a matrix is set to in groups, and hands a group
over as one line of text. Each group is passed on as that line, exactly as the board wrote it:

| On the board        | On the hub                            | For example                        |
| ------------------- | ------------------------------------- | ---------------------------------- |
| `ch/09/eq/1`        | `console/input/9/own/eq/1`            | `PEQ 124.7 +0.00 2.0`              |
| `ch/09/eq`          | `console/input/9/own/eq/settings`     | `ON`                               |
| `ch/09/gate`        | `console/input/9/own/gate/settings`   | `OFF GATE -80.0 60.0 0 0.02 100 0` |
| `ch/09/gate/filter` | `console/input/9/own/gate/filter`     | `OFF 3.0 990.9`                    |
| `ch/09/preamp`      | `console/input/9/own/preamp/settings` | `+0.0 OFF OFF 24 120`              |
| `bus/03/dyn/filter` | `console/bus/3/own/dyn/filter`        | `OFF 3.0 990.9`                    |
| `main/st/eq/1`      | `console/section/main/st/eq/1`        | `PEQ 124.7 +0.00 2.0`              |
| `mtx/02/dyn`        | `console/section/mtx/2/dyn/settings`  | `OFF COMP RMS LOG -20.0 3.0 ...`   |

- **Which groups.** A channel has its delay, preamp settings (trim, polarity and low cut), gate and its
  filter, dynamics and its filter, insert, EQ and its four bands, DCA and mute groups, and automix. An aux
  input has its preamp settings, EQ and groups. An effect return has its EQ and groups. A bus has its dynamics
  and filter, insert, EQ and its six bands, and groups. A main and a matrix have their dynamics and filter,
  insert, and EQ and its six bands. A DCA has no groups: its name, mute and fader are all of it.
- **A section has no `own` in its name.** Everything a section has besides its name, mute and fader is the
  board's own, so a group of a main is `section/main/st/eq/1`.
- **What a line means is the board's.** This driver does not say what is in a line and keeps no list of
  settings. A group's settings are in the order the board writes them.
- **Not offered a second time.** The groups that hold a name, mute, fader or send are not passed on as the
  board's own, because those values have shared names above.
- **The same lines as the board's files.** A scene, a snippet and a channel preset saved from the board hold
  these same lines.
- **Kept up to date.** When the board says one setting in a group changed, the group is read again.

## The preamp

Preamp gain and phantom power belong to a socket, not to an input, and the board says which preamp feeds each
channel and each aux input.

| On the board                | On the hub                             |
| --------------------------- | -------------------------------------- |
| `/-ha/<n>/index`            | which preamp feeds input `<n>`         |
| `/headamp/<preamp>/gain`    | `console/input/<n>/preamp/gain`, in dB |
| `/headamp/<preamp>/phantom` | `console/input/<n>/preamp/phantom`     |

- They are offered **where the board says an input has a preamp**. One fed by something else, such as the USB
  card, shows no gain and no phantom power, and that is not counted as anything missing. An effect return
  never has one.
- **A preamp can feed more than one input.** Setting its gain changes it for every input it feeds, and each of
  them is told. The hub's definition of a board says of both that setting them needs care, and why.
- Gain goes from -12 to 60 dB in steps of half a dB. Asked for 30.2, the board holds 30.
- An input that is patched to another source at the board is looked at again, and has that source's preamp, or
  none.

## The meters

How loud every input, bus, matrix and main is right now, 20 times a second, in dB below full scale:

| On the hub                        | From the board's                              |
| --------------------------------- | --------------------------------------------- |
| `console/input/<n>/meter`         | `/meters/0`, before the fader and the mute    |
| `console/bus/<n>/meter`           | `/meters/0`                                   |
| `console/section/mtx/<1-6>/meter` | `/meters/0`                                   |
| `console/section/main/st/meter`   | `/meters/2`, the louder of its left and right |
| `console/section/main/m/meter`    | `/meters/2`                                   |

- The board sends its meters in sets. Two requests bring these: one set has every input, bus and matrix, and
  another has the mains. Each lasts ten seconds, so this driver asks again every five.
- The stereo main is one section with one meter. What matters about a main is whether either side is too much,
  so its meter reads the louder side.
- The board has headroom above full scale, so a meter can read up to 18. Nothing at all is -90.
- The hub passes the newest readings on to screens that are showing them and keeps no reading. It keeps a
  short summary of each half minute a meter was playing.
- A DCA has no meter: no sound goes through one.
- **Read the meters** in the device's settings turns them off, for a slow or crowded network.

## What it sets

Only once the device is put in Act.

- A value with a shared name, or a preamp's gain or phantom power, is sent to its own address. The board is
  then asked what it holds, and that is what is reported.
- A group of the board's own settings goes back as **one line**, in the form the board hands it over in. The
  group is then read again and reported as the board now writes it. Asked for a frequency of `250.0`, a board
  whose nearest step is 248.9 reports `248.9`.
- Only a group the board has handed over can be set, and only with a line made of letters, digits, spaces and
  the signs `+ - . %`, up to 160 characters, so a line cannot carry a second one inside it.
- A preamp is set only by name, one value at a time. Writing a group back never reaches a preamp's gain or
  phantom power: they are not in any group this driver passes on.
- A name is never set.

### Two strips tied as a stereo pair

The board can tie two neighbouring strips together: channels 1 and 2, aux inputs 1 and 2, buses 3 and 4,
matrices 5 and 6. Tied, it moves some of what the two have together by itself. Set one fader and the other
follows.

Nobody using the hub has to know which strips are tied. The driver reads that from the board
(`/config/chlink`, `/config/auxlink`, `/config/fxlink`, `/config/buslink`, `/config/mtxlink`) and hears when
it changes.

- Asked to set the same value on both strips of a tied pair, it sets **one** and looks at the other. If the
  board has moved the other to within one of its own steps of what was wanted, nothing more is sent. Both are
  reported as the board holds them.
- If the board has not moved it, because that value is not one the pair shares, it is set like any other.
  Which values a pair shares is the board's own setting, and the driver does not assume it: it looks.
- Asked to set one strip of a tied pair by itself, it then asks the board for the other, so the hub hears of
  both whether or not the board says so unasked.

Before this, a rule that faded both strips of a tied pair sent two streams of moves to what the board treats
as one fader. On a board with motor faders the two looked like they were fighting, because they were.

## What it does not read yet

- The effects and the mute groups.
- Where the stereo main is panned, what a bus or a main sends to each matrix, and a DCA's color and icon.
- Whether a send is taken before or after the fader, and the other settings kept in the same groups as a fader
  or a send.
- Gate and compressor gain reduction, and the board's spectrum analyzer.
- Routing, and the board's own configuration.

## Setting it up

1. Put the board and the hub's computer on the same network. A cable is better than Wi-Fi: OSC messages are
   not sent again by the network if one is lost. This driver asks again itself, once.
2. On the hub, open the device's page and allow listening for incoming connections and broadcasting to the
   local network. The device then looks for the board.
3. Open the device's settings and choose the board it found under **Board address**. Or type the address: on
   the board, press **Setup** and open **Network** to see it.
4. Allow the request for the board's address on port 10023. Listening is for the port the board sends its
   answers to.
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
network connection on one computer. It has also been run, on one computer, against the stand-in for the board
that Patrick-Gilles Maillot publishes: the conformance test, and a reading and setting of groups, preamps and
meters. The pretend board answers the way his document says the board does, and the way his stand-in does.
Where those do not settle what a real board does, the pretend board guesses, and says so in its code: what the
board does when one more program asks to hear changes than it can tell. Whether the board tells the one who
set a value that the other strip of a tied pair moved with it was a guess too, until a real board answered it.
The driver is still tested both ways.

**It has been run against one real board**, an X32 Compact on firmware 4.09, up to version 0.4.0:

- In Listen the whole board was read and every address answered. Its meters are read and move.
- In Act, a rule has faded faders on it, which is where two tied strips were first seen to fight.
- With 0.4.0, the same rule on a tied pair of inputs sent moves to one strip only. The board moved the other,
  and told this driver so unasked. Both came back to the same level every time.
- A preamp's gain has been set from a screen, and the board held what was asked for.

Not yet tried on a real board: setting a group of the board's own settings, and everything versions 0.5.0 and
0.6.0 add, which is the mains, the matrices, the DCAs, their groups, and the meters of the mains and the
matrices. If a real board does not answer for one of them, the device's status says how many answers are
missing and the log names them. A set of meters a real board does not send is simply not shown.

His stand-in is not a board either. It sends meters that do not move, and it has no sockets to patch, so how a
real board's meters read and what it says when an input is patched to another source are still to be seen.

To try it without a board:

```sh
deno run --allow-net plugins/behringer-x32-osc/pretend_x32_test.ts
```

Then give the device the address of the computer that is running on.

## Where the addresses come from

Patrick-Gilles Maillot's "Unofficial X32/M32 OSC Remote Protocol", version 4.09-03 of December 2026, and the
command tables he publishes with his X32 tools at
[github.com/pmaillot/X32-Behringer](https://github.com/pmaillot/X32-Behringer). Every address this driver
uses, what kind of value it holds, the number of steps a fader, a send, a pan and a preamp's gain have, the
shape of the fader, the answer to "who is there", how the board tells up to four programs of changes for ten
seconds at a time, how a group is handed over and written back, and how the meters arrive were checked against
both. Neither the document nor any of his code is part of this repository.

`x32.ts` holds the values that have shared names, one row each, the names of the groups, where a preamp is
kept, and the shape of the board's fader. It names no setting inside a group.
