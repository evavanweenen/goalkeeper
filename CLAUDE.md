# Instructions for coding agents

Goalkeeper is a phone page for yearly goals. It runs on Google Apps Script with a Google Sheet as storage, and imports data from Oura and Garmin. Read `README.md` first for the setup, the file overview and how to run the tests.

## Vision

**An agreement with yourself.** You choose what you want to do this year, and the app helps you see how it's going. It rests on three ideas:

- **Be concrete:** not "get fitter", but "run twice a week". A goal should be something you can see and count.
- **Check in every day:** it should take a minute and be pleasant to do. Oura and Garmin fill in what they can, so you only answer the rest.
- **Shape your own habits:** see what you really do, and decide for yourself what you want to change. Goals can be changed at any time.

People set their own goals. The app doesn't judge, compare or tell them what is healthy. It does show how habits and health data go together, such as bedtimes and deep sleep, but only when the data is clear about it, and without claiming a cause.

**A personal project, for now.** Everyone who uses it runs their own copy in their own Google account. This is on purpose: it is free, there is no server to look after, and nobody else holds your health data. The price is a setup with several steps, including your own Oura application and Garmin key.

**Maybe later:** one app for several people, possibly hosted somewhere else. That would need accounts, a real database, keeping other people's health data safe, and permission from Oura and Garmin for an app with more users. Don't build for this now. It does help to keep the goal rules and calculations (`Rules.html`, `Stats.html`, `Charts.html`) free of Google code, as they are today, and to keep the Google parts in the `.gs` files.

## Working here

- Make one commit per individual change, as soon as it is finished and tested.
- This repository is public. Never commit keys, script or deployment ids, email addresses, local paths or real health data. `.clasp.json`, `.deployment-id` and `.tools/` are ignored by git for that reason.
- `./deploy.sh` replaces the live app at the same address, and someone uses that app every day. Run the tests first. A commit or push does not update the app.
- If `node` is not installed, look for `.tools/node/bin/node`. `deploy.sh` finds the tools in `.tools/` by itself.
- In Markdown files, keep every paragraph and list item on one line.
- Keep it plain: no build step, no framework and no new dependencies without a good reason.

## Checking a change

- `Rules.html` decides when a goal is met and has no Google or page code, so test it in `test/rules.test.js`. The calculations for charts and connections are in `Stats.html` and tested in `test/stats.test.js`. Server code is tested with the stand-in Google services in `test/fake-google.js`.
- For changes to the page, run `node --test test/browser*.js`, which clicks through the preview in Chrome, and add a test there for new behaviour. Then run `node test/make-preview.js` and look at `test/preview.html` in a browser at phone width, in light and dark. Add `#empty` to the address for a first visit without goals. The preview always shows 10 June 2027.
- If the look of the app changes, renew the pictures in `docs/` from the preview (390 pixels wide, at double size). Only use the made-up data.
- A new server function that the page calls must be added to the list of functions in `test/make-preview.js`.

## Things that are easy to break

- Existing Sheets must keep working. Columns are found by their name, and missing columns are added automatically. Add columns, but don't rename or remove them.
- Goal rows are versions: an edit "from today" ends the old row and adds a new one with the same `series`.
- A goal with rule `sum` adds up a daily value. If its column `a` holds `km`, `hours`, `elevation_m` or `calories`, it adds up a sport instead. For rule `activity`, `a` and `b` are an optional time of day.
- A goal with rule `amount` is a number you fill in. Its unit is in `metric` and the number is the `answer` in Checkins. No answer means zero.
- A goal with rule `manual` and `targetOp` `max` is something to avoid (`Rules.isAvoid`): answer 1 means it happened, 0 is a good day, and "not at all" is `target` 0 per day. Switching between do and avoid starts a new `series`, because the old answers would mean the opposite.
- A night belongs to the day you wake up on. So what you do on a day is compared with the night and day dated one later, but a bedtime with its own date.
- Connections must stay strict. If you change the method or add habits or health values, `test/stats.test.js` has to keep showing fewer than one false connection on average in simulated data.
- The chart colours `--chart` and `--mark` were checked for colour blindness on both backgrounds. Check again if you change them.
- `getHistory` sends all years at once. The page only asks for it on the screens that need it.
- Oura refresh tokens work only once, so refreshing needs the lock that is already there.
- Inside a form, every button that should not save needs `type="button"`. Never name a form field `id`, because that hides the `id` of the form.
- `render()` must not redraw the goal form while someone is filling it in.
- `Icons.html` holds only the icons in use. Take new ones from Phosphor, duotone style, and add them to `ICONS` in `App.html` if people can choose them.

## Look and tone

- The app is kind. Show what someone did, not what they missed: no red crosses, no streaks, no guilt. Stats say how much was done, not how much was missed. Don't advertise this in the app, just do it.
- Use short, plain words that make sense without knowing how the app works inside.
- Emerald green with sky blue and a little soft yellow, a coloured icon for every goal, the font Familjen Grotesk, and both a light and a dark version.
