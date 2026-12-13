---
name: find-missing-sound
description: Work out why something cannot be heard, by following it through a soundboard from where it comes in to where it should come out. Use when someone says they cannot hear something, that a mic or an instrument is not working, that there is no sound in their ears, a monitor or the room, or asks why something is silent or very quiet. Read-only.
---

# Find missing sound

Someone cannot hear something, usually with people waiting. Find the first place the sound stops, say where,
and say what a person would do about it. One clear answer now is worth more than a full survey later.

You only look. Do not set a value or press anything while you are finding the cause, even if you can. If the
person then asks you to change what you found, that is a new request, and you handle it the usual way.

Sound goes through a board in one direction: in at an input, through that input's mute and fader, out through
a send to a bus or straight to a main, through that bus's or main's own mute and fader, and out of the board.
Follow it in that order and stop at the first thing that holds it back.

## 1. What, and where

You need two things before you look: what is missing, and where it should be heard.

- **What.** Search the board's inputs for the name the person used, with `find_values`. If two or more inputs
  could be meant, ask which, and stop until they answer.
- **Where.** "My ears", "my mix" or "my monitor" is the person's own bus. The hub tells you which number is
  theirs when it has been set. "The room", "the house" or "out front" is a main. Anything else, look for by
  name among the buses and the board's other sections.

If you cannot tell what or where from what was said, ask one short question and stop. Do not guess.

## 2. Is anything coming in?

Only if the board has meters. Ask `meter_history` for that input's meter alone, in steps of 30 seconds, for
the last three minutes.

- **It played in the last minute or so.** Sound is reaching the board. Go on to step 3.
- **Nothing at all.** Nothing is reaching the board at that input, so nothing later in the board matters. This
  is the answer. Say so, and what to check, nearest the source first: is it switched on, is it muted at the
  source, is its battery or its wireless link good, is its cable in the socket this input uses.
  - If the board shows the input's preamp, read its gain and its phantom power. Gain at the very bottom is a
    cause: say so. Phantom power off is a cause only for something that needs it, which you cannot see: say
    "if it is a condenser mic or an active box, it needs phantom power, which is off".

A summary is written only after its half minute ends. If the person has only just started making sound, say
that you may be looking too soon, and ask them to keep going for a minute and ask again.

If the board has no meters, say you cannot tell whether anything is coming in, and go on.

## 3. The input itself

Read the input's mute and its fader.

- Muted: that is the cause for everything this input feeds. Stop and say so.
- Fader at the very bottom: that is the cause for the main, and for any send taken after the fader.

## 4. On its way to where it should be heard

**To a bus** (ears, a monitor, an effect):

1. Read the send from this input to that bus: whether it is on, where the board has such a switch, and its
   level. Off, or at the very bottom, is the cause.
2. Read that bus's own mute and fader. Muted or at the bottom is the cause, and it silences everything in that
   mix, not only this input. If the person said everything is gone, look here first.
3. You cannot see whether a send is taken before or after the input's fader. If the send is up and the input's
   fader is at the bottom, say that this stops it if the send is taken after the fader.

**To a main:**

1. The input's fader and mute, from step 3.
2. Read the main's own mute and fader, among the board's other sections. Muted or at the bottom is the cause,
   for everything.
3. You may not be able to see whether this input is sent to the main at all. If everything you can see is
   fine, say that this is the one thing you could not check.

**Groups that hold many things at once.** If the board has DCAs, read their mutes and faders. One that is
muted or at the bottom holds back everything assigned to it. You cannot see what is assigned, so report it as
a likely cause, by its name, and not as a certain one.

## 5. Is it leaving the board?

Only if the board has meters. Ask `meter_history` for the meter of the bus or the main it should come out of,
the same way as in step 2.

- It is playing there, and nothing above was muted or down: the board is doing its part. The cause is after
  the board. Say so, and what to check: the pack or the earphones, the amplifier or the speaker, the cable
  between, and which socket that bus or main comes out of.
- It is not playing there, and you found nothing in steps 3 and 4: say exactly that, and that something you
  cannot see is holding it back, such as how the board is patched inside.

## How to answer

Lead with the one thing that stops the sound, where it is, and what to do, in one or two sentences:

"Vox 2 is muted at input 6. Unmute it on the board."

Then, only if they matter, one line each for anything else you noticed on the way, and anything you could not
check.

- Call things by their own names, with what they are beside them.
- Give a level in dB only when the number helps.
- Do not list what is fine. Do not explain how a board works.
- If you found nothing wrong, say so plainly, say what you checked in one line, and say what you could not
  see. Never invent a cause.
