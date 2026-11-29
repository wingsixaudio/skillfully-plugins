# Skillfully Planning Center Integration

A driver that lets a Skillfully hub follow a plan kept in
[Planning Center Services](https://www.planningcenter.com/services). It offers the hub's `plan` capability:
the next occasion and when it starts, and the item that is on now with its kind, key and length.

This plugin is part of Skillfully. It is not made, endorsed or supported by Planning Center, and uses its name
only to say what it connects to. It talks to Planning Center through the API Planning Center publishes, with a
token from your own account, under the terms your account already has with them.

**It only reads.** Every request it makes is a GET, and there is one place in the code that makes one
(`Client.get` in `planning_center.ts`). Nothing is ever changed in Planning Center.

## What it reads

| From Planning Center                | Becomes                                                  |
| ----------------------------------- | -------------------------------------------------------- |
| The service types this user can see | The choices for the Service type setting                 |
| The next plan of the chosen type    | `plan/next/title`, `plan/next/starts`                    |
| That plan's times                   | When it starts, and what the clock goes by               |
| That plan's items, in order         | The order: each item's title, kind, key, length and part |

It reads nothing about people. It asks for nothing from People, Giving, Groups, Check-Ins, Registrations,
Calendar or Publishing.

## The place in the order

Planning Center is not told where the plan has got to, and is not asked. The plugin keeps the place itself.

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

Every 5 minutes, and every minute from three hours before an occasion to an hour after it: two requests each
time. Planning Center allows 100 requests in 20 seconds by default. The plugin reads the allowance from each
answer, waits when told to, and slows down by itself once half of it is used.

If Planning Center cannot be reached, the hub keeps showing the plan as it was last read, and `plan/updated`
says when that was. If the ID and secret are refused, the plugin stops asking and says so on the device's
page.

## Not yet

Following Services Live, the whole order as a list, who is scheduled, and the roster. The last three need an
addition to the hub's contract first.

## License

[MIT](LICENSE).
