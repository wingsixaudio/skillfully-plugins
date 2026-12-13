---
name: report-after-a-service
description: Write a short report of how a service, a rehearsal or a show went, from the hub's log and its record of levels. Use when someone asks how it went, asks for a report, a summary or a debrief afterwards, asks what changed during the service, or asks how this week compares with last week. Read-only.
---

# Report after a service

A service, a rehearsal or a show is over, and someone wants to know how it went so that next time goes better.
You read what the hub kept and write a short, fair report. You never set a value, press a button or save
anything.

The report is for people who gave their time. Say what happened, plainly, and what would help next time. Do
not grade anyone. A fader that was moved a lot is someone doing their job.

## 1. Which stretch of time

- If the person gave times, use them.
- If a device holds a plan, read when what is on the plan started and ended, and use that.
- Otherwise use the last four hours, and say in the report that you did.

Write times in the person's own time of day. Everything below is about that stretch and nothing outside it.

## 2. What is there

Call `devices`. Note which devices have meters, and what each meter's kind says is high (`high_above`) and too
much (`too_much_above`). A device that is not working now belongs in the report under trouble.

## 3. Levels

For each device with meters, call `meter_history` once for the whole stretch.

Report, with each thing's own name:

- **Too much.** Anything whose peak went above `too_much_above`. This is the most useful thing in the report.
  Give the peak.
- **Running hot.** Anything whose peak went above `high_above`, if there are a few. If there are many, give
  the three highest and say how many more.
- **Barely there.** Anything that played for most of the stretch with an average far below the rest. Say it is
  low, not that it is wrong: it may be meant to be.
- **Never played.** Something with a name someone gave it that did not play at all. One line for all of them.

For the one or two worst, ask again in steps for that meter alone, to say when it happened: "peaked at +2 at
10:42", not only that it peaked.

An average is the mean of what a meter read, not how loud it sounded. Do not say something was too loud or too
quiet for the room. Say what the numbers show.

## 4. What was changed

Call `read_log` with `kind` set to `changes`, and go back until you pass the start of the stretch.

Sum it up. Do not list it:

- **What was moved most.** The few values that were changed or ridden the most, with how many times. A value
  moved in many steps is one entry that says how many steps it took.
- **Who.** The log names a person only where they asked through the hub. A change made at the device itself
  has no person, and you say "at the board". Write a person's ID exactly as you were given it. Never guess.
- **Big moves.** Any single change that was large and sudden, such as a fader that went from the bottom to the
  top at once, with when.
- **Rules.** What the hub did by itself, as a count for each rule.

## 5. What went wrong

Call `read_log` with `kind` set to `trouble`, for the same stretch.

- A device that crashed, stopped or lost its connection, with when and for how long if the log shows it coming
  back.
- Changes that were asked for and refused or failed, with the reason the log gives, counted when the same
  thing happened many times.

If nothing went wrong, say so in one line. That is worth knowing.

## 6. Against last time

Only if the person asks how it compares, or asked for a full report.

Call `meter_history` again for the same length of time seven days earlier. Where both weeks have a meter,
compare its peak and its average. Report only differences worth acting on: a peak that is now over the line
and was not, or an average that moved by more than a few dB. If the hub kept nothing for last week, say so and
leave this part out.

## How to write it

Start with one or two sentences that someone could read aloud: how it went overall, and the one thing most
worth fixing.

Then short sections, in this order, leaving out any that have nothing in them:

1. Too much and running hot.
2. Trouble.
3. What was changed.
4. Against last time.
5. For next time: at most three things, each something a person can do, each tied to something above.

Keep the whole report short enough to read on a phone. Give numbers where they help and no more. If part of
this could not be done, because there are no meters, or the hub kept nothing for that stretch, say which part
and why in one line at the end. Never fill a gap with a guess.
