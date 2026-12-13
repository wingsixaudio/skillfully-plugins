# Skillfully Behringer X32 Integration

A driver that lets a Skillfully hub talk to a Behringer X32 or a Midas M32 directly, over OSC. It offers the
hub's `console` capability: every input's name, mute, fader and sends, every bus's name, mute and fader, the
name, mute and fader of the mains, the matrices and the DCAs, the color and icon of each one's label, the
preamp that feeds each input, each group of settings the board keeps for an input, a bus, a main or a matrix,
the effect in each of the board's eight slots with its settings, and the meters.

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

## Names, and what feeds an input

A name can be set: an input's, a bus's, a main's, a matrix's and a DCA's. The board keeps 12 characters, so a
longer name is cut before it is sent, and what the board then holds is what is reported. A name is plain text:
anything else is refused and nothing is sent.

What feeds each channel and aux input is read from `config/source` and passed on in the board's words, as
`console/input/<n>/source`: `In 17`, `Aux 2`, `USB L`, `Fx 1L`, `Bus 03` or `OFF`. `In 01` to `In 32` are the
board's input slots, which its routing fills, so `In 17` is not always socket 17. An effect return is fed by
one side of an effect, which is known without asking. A source is read and not set.

The color and the icon of a strip's label are under the hub's shared names for them: `console/input/<n>/color`
and `.../icon` for an input, the same under `console/bus/<n>/` for a bus, and
`console/section/<sort>/<which>/color` and `.../icon` for a main, a matrix and a DCA. What is under each is
the board's own word. A color is one of sixteen: `OFF`, `RD`, `GN`, `YE`, `BL`, `MG`, `CY`, `WH`, and each of
those with an `i` after it for the label drawn the other way round. An icon is its number on the board, `1` to
`74`. Both can be set. An icon is set only to one of the 74. A number the board holds that is not one of them
is still passed on as it is.

The driver's notes say what each word looks like, for a screen to show: the color of each of the board's
words, and a picture of each icon, in `icons/`. The colors are close to the board's and not measured from it.
The pictures are this driver's own drawings of the same 73 subjects, a kick drum, a handheld mic, a monitor
wedge, and are not the board's artwork or copies of it. They are plain shapes, and a screen shows one in
whatever color suits where it is. The label drawn the other way round has the same color as the label it
reverses: nothing yet tells a screen to swap the two.

## The effects

The board has eight slots that each hold one effect. Each is a section on the hub, `fx` 1 to 8, of the kind
`effect`.

| On the board  | On the hub                              | For example |
| ------------- | --------------------------------------- | ----------- |
| `fx/1`        | `console/section/fx/1/fx/type`          | `HALL`      |
| `fx/1/source` | `console/section/fx/1/source/l` and `r` | `MIX13`     |
| `fx/1/par`    | `console/section/fx/1/par/decay`        | `1.57`      |
|               | `console/section/fx/1/par/damping`      | `5k74`      |

- **Which effect** is the board's word for it: `HALL`, `PLAT`, `DLY`, `D/RV` and so on, 61 of them. The notes
  give each its name in full, such as Hall Reverb.
- **What feeds it.** The first four slots are fed, a side at a time, from a mix bus (`MIX1` to `MIX16`) or the
  mono main (`M/C`), and come back on the effect returns: slot 1 on inputs 41 and 42, slot 2 on 43 and 44, and
  so on. `INS` means the slot is used in a strip's path instead. The last four slots are only ever used that
  way, and have nothing that feeds them here. So to find the reverb on a voice: the input's send to a bus, the
  slot that bus feeds, and the effect returns that slot comes back on.
- **Its settings.** The board hands an effect's settings over as one line of values with no names on them:
  `20 1.57 46 5k74 25 0.0 83 7k20 0.95 25 50 40` for a hall. Which value is which depends on the effect, and
  the board does not say. This driver carries a table of each effect's settings, in order, under the labels
  the board shows for them (`effects.ts`), and tells the hub of each value by itself under its label:
  `par/pre-delay`, `par/decay`, `par/size`. A value stays as the board wrote it, so 5,740 Hz is `5k74`.
- **Numbered when unsure.** The names are used only when the board hands over exactly as many values as the
  table has for that effect. If it hands over more or fewer, or the effect is one the table does not have, the
  values are numbered as the board counts them, `par/01`, `par/02`: a wrong name would be worse than none.
- **Another effect, other settings.** When another effect is loaded into a slot, at the board or from the hub,
  the settings the hub had for that slot are let go of and the new effect's are read.
- **Kept up to date.** When the board says a setting of an effect changed, that slot's line is read again.

The table is taken from the effect tables in Maillot's document and has not been checked against a real board.
His document and his stand-in for the board do not agree on how many settings nine of the effects have
(`VREV`, `FILT`, `FL/R`, `MODD`, `CMB`, `CMB2`, `FAC2`, `FAC1M` and `ENH`). A real board will settle each one:
where this driver's table is the one that is wrong, that effect's settings show up numbered.

## How the board is routed

What goes where on the board, and what is in which group, is read and set under names every board shares:

| On the board                                       | On the hub                                                                              |
| -------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `mix/<odd bus>/type`                               | `console/input/<n>/bus/<b>/tap`: `input`, `pre-eq`, `post-eq`, `pre`, `post` or `group` |
| `mix/st`                                           | `…/to/main/st/on`, for an input and a bus                                               |
| `mix/mono`, `mix/mlevel`                           | `…/to/main/m/on` and `level`                                                            |
| a bus's and a main's `mix/<m>/on`, `level`, `type` | `…/to/mtx/<m>/on`, `level`, `tap`                                                       |
| `grp/dca`, `grp/mute`                              | `…/in/dca/<1 to 8>` and `…/in/mutegroup/<1 to 6>`, each true or false                   |
| `/config/mute/<n>`                                 | `console/section/mutegroup/<n>/mute`                                                    |
| `/config/chlink/1-2` and the like                  | `…/linked`: the strip it is tied to, or 0 for none                                      |

The board numbers the places a send can be taken from, IN/LC, <-EQ, EQ->, PRE, POST and GRP, and the hub has a
word for each. It keeps one for each pair of buses, so setting it for bus 5 sets it for bus 6.

**Which DCAs a strip is in is one number on the board, with a bit for each DCA.** To change one, the driver
first asks the board what the number is now, changes the one bit, and sends the number back. If the board does
not answer, nothing is sent. So putting a channel in DCA 3 never takes it out of another DCA, including one
someone put it in at the board a moment ago.

Each main, matrix, DCA, mute group and effect slot says what kind of thing it is (`kind`: `main`, `matrix`,
`group`, `mute-group` or `effect`), so nothing has to know this board's names to find them. The stereo main
says it is stereo and the mono main that it is mono.

## What the driver says about the board

The driver ships notes, in `notes.json`, that a hub gives to its agent as what this driver's author says about
the board. They say what the board does that a name does not: that a tap and a pan are kept once for a pair of
buses, that inputs fed by one preamp share its gain, and what is in each line of the board's own settings, in
order, with its range. A gate's line, for one: on, mode, threshold, range, attack, hold, release, key source.
They name each label color and each of the 74 icons, with the color and a picture of each, each effect in
full, what can feed an effect, and what the commonest settings of a reverb and a delay do. They are
information, and the hub never treats them as an instruction.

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
- A name is cut to the 12 characters the board keeps before it is sent.
- A label's color is set to one of the board's sixteen words, and its icon to one of its 74 numbers.
- One setting of an effect, or what feeds one side of it, is set by asking the board for that slot's line as
  it is now and handing the line back with the one value changed. So a setting someone turned at the board a
  moment ago is not undone. The line is then read again, and what the board holds is reported. A value is one
  number or word as the board writes them, such as `1.5`, `5k74`, `-12` or `ON`.
- Loading another effect into a slot is setting `fx/type` to another of the board's words. What the slot was
  set to is gone, as it is at the board, and the new effect's settings are read before that is reported. The
  first four slots take any effect. The last four take the 34 made to sit in a strip's path.
- Things kept as one line or one number on the board are set one at a time, each after reading it: two
  settings of one effect, or one strip put in two DCAs, asked for in the same breath, both land.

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

- Where the stereo main is panned, and how what goes to a pair of matrices is panned.
- An effect's own meters, such as how hard a limiter in a slot is working.
- The other settings kept in the same groups as a fader or a send.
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

Version 0.7.0 has been connected to the same board, and a hub's agent read its values and its notes there.
Whether every address answered was not looked at that time.

With version 0.8.0 a hub's agent was asked to rename an input on that board, and after a person said yes the
board showed the new name. With 0.9.0 it read the color of that input's label and set its icon, and the board
took the icon.

Not yet set on a real board: a group of the board's own settings, and anything versions 0.5.0 to 0.7.0 add,
which is the mains, the matrices, the DCAs and mute groups and what is in them, where sends are taken, what
goes to the mains and matrices, and which strips are tied. Not yet looked at there: what the board says feeds
an input. Not yet tried there at all: the effects that 0.9.0 adds, and the label's color and icon under the
names 0.10.0 gives them, with its pictures. For the effects that leaves open whether a real board hands a
slot's settings over as the document says, whether it takes a line of them back, and how it writes an effect
whose word has a slash in it. If a real board does not answer for one of them, the device's status says how
many answers are missing and the log names them. A set of meters a real board does not send is simply not
shown.

His stand-in is not a board either. It sends meters that do not move, and it has no sockets to patch, so how a
real board's meters read and what it says when an input is patched to another source are still to be seen. It
hands over 64 values for whatever is in one of the last four effect slots, and starts every icon at 0, which
is not one of the board's 74. Against it, version 0.9.0 read all eight slots, set a setting, what feeds a
side, a color and an icon, and loaded another effect, one with a slash in its word among them.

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
kept, and the shape of the board's fader. It names no setting inside a strip's group. `effects.ts` holds the
board's effects and the labels of each one's settings, in order, and says where it had to choose.
