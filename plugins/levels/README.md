# Levels

A screen for a Skillfully hub. It shows how loud each thing was while it was playing: its average, its peak,
and for how long, over the last hour, the last three hours, a day, a week or 35 days. Open one row and it
draws that one over time.

It answers the questions a person running sound has after a service, or between songs:

- Which input came closest to too much?
- Which was much quieter than the rest?
- Did the keys jump when the patch changed?

## What it reads

The hub keeps a short summary of each half minute a meter was playing: the most it read, the mean of what it
read while playing, and for how long it played. Levels asks the hub for those. It never sees a reading as it
happens, and nothing is kept on the screen.

It works with any device that has meters, not only a soundboard. Meters of one kind are set out together on
one scale, so they are compared by eye:

- The bar is the **average while playing**, from where that kind of meter counts as playing.
- The lighter part runs on to the **peak**, and the mark at its end is the peak.
- The scale is tinted where that kind of meter says a reading is high, and again where it is too much. A peak
  that got there is shown in that color.

A row is called by the name of the thing on the device, with the color and the icon of its label where the
device's driver says what those look like. A thing with no name is called by what it is: Input 7.

## What it needs

- A device with meters, chosen for it under **Screens** by whoever runs the hub.
- A role with **See how loud things were**. That lets a person see every meter on the devices the screen was
  given, and their names. It changes nothing: the screen only reads.
- A hub that can answer a screen's `meter-history` question. An older hub shows no rows.

## What it does not do

- It does not show a meter as it moves. Canvas draws live meters.
- It does not say which song was playing. The summaries are by time.
- It keeps nothing. How far back it can show is how long the hub keeps its summaries, which is 35 days.

## Checked

Its own logic has tests (`levels_test.ts`) that run with no permissions. The screen has been looked at in a
real browser at desk and phone width, in a hub with the simulated board. It has not been looked at with a real
board's meters.
