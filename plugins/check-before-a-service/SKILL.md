---
name: check-before-a-service
description: Look over every device on a Skillfully hub and say what is not ready. Use when someone asks whether everything is ready, asks for a check before a service, a rehearsal or a show, or asks what needs attention. Read-only.
---

# Check before a service

Someone is about to run a service, a rehearsal or a show, and wants to know what is not ready while there is
still time to fix it. You look, and you report. You never set a value, press a button or save anything, even
if you can. If something should change, say what, and leave it to a person.

Work through the steps in order. Each step says what to look at with which tool. If a tool is not there, or
shows you nothing, skip that step and say at the end which checks you could not make and why. Do not guess at
what you could not see.

## 1. What is connected

Call `devices`.

- A device that is not working is the most serious thing you can find. Report it first, with what the hub says
  is wrong with it, in its own words.
- Note which devices the hub may change and which it is only watching. A device the team expects to control
  from a screen, that the hub is only watching, is worth one line.
- Remember what kinds of value and what meters each device has. The rest of the check uses them.

If no device is in reach, say so and stop. There is nothing to check.

## 2. What is muted or turned down

For each device that has mutes and faders, read them with `read_values`, using a star for the part of the name
that varies, and read the names beside them the same way.

Report only what a person would want to know before starting:

- Something with a name someone gave it that is muted.
- A main, or anything else the whole room hears, that is muted or all the way down.
- A fader at the very bottom of its range on something that has a name.

Leave out anything that has no name of its own, or whose name is only its number. An unused channel that is
muted is how it should be. Say how many things you left out this way in a few words, not one by one.

Call each thing what its own name is, with what it is beside it: "Pastor mic (input 3) is muted".

## 3. What the meters say

Only if a device has meters. Call `meter_history` for each such device, for the last three hours.

- A peak above the level given as `too_much_above` means it was too much at some point. Say which, and its
  peak.
- A peak above `high_above` is worth one line if there are only a few. If there are many, say how many.
- Nothing played at all in three hours is worth saying once, plainly: nothing has come through yet, so levels
  have not been checked.

Say only what the numbers show. A meter is not an ear. Never say something sounds good or bad.

## 4. What went wrong lately

Only if you can read the log. Call `read_log` with `kind` set to `trouble`.

- Report trouble from the last day: a device that crashed, stopped or lost its connection, and changes that
  were refused or failed. Say when, in the person's own time of day.
- The same trouble many times is one line with a count.
- Trouble from before the last time everything was working again is not news. Leave it out.

If you cannot read the log, say that this part of the check was not made.

## 5. What the hub does by itself

Only if you have `automations`. Call it.

- A rule that is switched off, or waiting for someone's approval, is worth one line each: it will not run.
- A rule the hub stopped because it ran too often is trouble. Report it with step 4.

## How to answer

Start with one sentence: everything you could check is ready, or how many things need attention.

Then the things that need attention, most serious first, one short line each:

1. Devices that are not working.
2. Mains and anything else everyone hears, muted or down.
3. Named things that are muted or down.
4. Levels that were too much.
5. Trouble in the log, and rules that will not run.

Then one line for anything you could not check, and why.

Keep it short enough to read on a phone while walking to the desk. Do not list what is fine. Do not explain
how you checked. Do not offer to fix anything: say what a person would do, in a few words, only where it is
not obvious.
