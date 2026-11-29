# Skillfully Planning Center Integration

A driver that lets a Skillfully hub follow a plan kept in
[Planning Center Services](https://www.planningcenter.com/services). It offers the hub's `plan` capability:
the next occasion and when it starts, the item that is on now with its kind, key and length, what the plan
says happens in it, a song's tempo and meter, the whole order as a list, and who is scheduled.

This plugin is part of Skillfully. It is not made, endorsed or supported by Planning Center, and uses its name
only to say what it connects to. It talks to Planning Center through the API Planning Center publishes, with a
token from your own account, under the terms your account already has with them.

**It only reads.** Every request it makes is a GET, and there is one place in the code that makes one
(`Client.get` in `planning_center.ts`). Nothing is ever changed in Planning Center.

## What it reads

| From Planning Center                | Becomes                                                     |
| ----------------------------------- | ----------------------------------------------------------- |
| The service types this user can see | The choices for the Service type setting                    |
| The next plan of the chosen type    | `plan/next/title`, `plan/next/starts`                       |
| That plan's times                   | When it starts, and what the clock goes by                  |
| That plan's items, in order         | The order: each item's title, kind, key, length and part    |
| Each item's description             | What happens in it, for the item on, the next, and each row |
| A song's arrangement                | Its tempo in beats a minute, and its meter                  |
| Who is scheduled for that plan      | `plan/people`: a name, a team, a position and a status      |

The order is also offered whole, as the list `plan/items`, for a screen to show.

A description is passed on as one run of words, up to 500 characters. Of an arrangement only its tempo and
meter are read. If this Planning Center user may not see arrangements, the order is read without them.

This version needs a hub whose `plan` definition has item details. An older hub says the plugin does not fit
its definition and keeps running the version it had; update the hub first.

**About people.** For each person scheduled it keeps five things: Planning Center's id for them, their name,
the team, what they are down to do, and whether they have confirmed. The id is what lets the hub offer them as
an account, or link them to one, and know them again next week. Planning Center's answer carries more, such as
a photo and a reason for declining. None of that is kept or passed on, and the hub's list has no field it
could travel in. Email, phone and the rest of a person's record are never asked for. Turn off **Read who is
scheduled** in the device's settings and nothing about people is read at all.

On the hub, who is scheduled is one value, `plan/people`. It goes only to the screens you give this device to,
and only to people whose role may read it.

It asks for nothing from People, Giving, Groups, Check-Ins, Registrations, Calendar or Publishing.

## The place in the order

Planning Center is not told how far along the plan is, and is not asked. The plugin keeps the place itself.

- **Next**, **Back** and **Start over** move it. Put them on a canvas as buttons.
- Nothing is on until someone presses Next. A restart of the hub in the middle of a plan carries on from the
  same item.
- **Estimate from the clock** is a setting, off unless a team turns it on. With it on, and until someone
  presses Next, the item is worked out from the service time and each item's length. `plan/now/by` then says
  `clock`. It is only as right as the plan's timings, so a rule that acts on it acts on a guess. A rule can
  ask for `plan/now/by` to be `button` to act only on a place someone set.

## Setting it up

1. In Planning Center, sign in as a user who can only **view** Services. The plugin can then do no more than
   read, whatever it asks for.
2. Make a personal access token at <https://api.planningcenteronline.com/oauth/applications>.
3. On the hub, open the device's page. Allow it to reach `api.planningcenteronline.com`, then enter the
   application ID and the secret. The secret is kept in the hub's database and is never shown again, logged or
   written to a file.
4. Choose the service type to follow.

## How often it asks

Every 5 minutes, and every minute from three hours before an occasion to an hour after it: three requests each
time, or two with **Read who is scheduled** off. A plan with more than 100 people scheduled takes one more for
each further hundred, up to 300 people. Planning Center allows 100 requests in 20 seconds by default. The
plugin reads the allowance from each answer, waits when told to, and slows down by itself once half of it is
used.

If Planning Center cannot be reached, the hub keeps showing the plan as it was last read, and `plan/updated`
says when that was. If the ID and secret are refused, the plugin stops asking and says so on the device's
page.

## What its status says

The device's page, and Home on the hub, say why when it is not reading.

| Status                | What it means                                                                    |
| --------------------- | -------------------------------------------------------------------------------- |
| Settings incomplete   | The ID and secret are not entered, or no service type is chosen. Nothing is read |
| Authentication failed | Planning Center refused the ID and secret. Nothing is read                       |
| Permission denied     | This user may not read something. The reason says what                           |
| Cannot be reached     | Planning Center did not answer. The plan stays as it was last read               |

One of these is a warning, not a stop: if this Planning Center user may not see who is scheduled, the plan is
still read, the list of people is empty, and the device says so. Use a user who can, or turn off **Read who is
scheduled**.

## Not yet

Following Services Live.

Two limits to know about: the order is read up to 100 items, and who is scheduled up to 300 rows.

## License

[MIT](LICENSE).
