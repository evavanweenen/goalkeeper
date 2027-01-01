# Goalkeeper

Make an agreement with yourself. Choose concrete goals for the year, check in every day, and see what you really do. Oura and Garmin can fill in sleep, bedtimes, steps and sports.

Everyone runs their own private copy. It lives in your own Google account, stores everything in a Google Sheet you own, and needs no server.

## What it looks like

<img src="docs/welcome.png" width="240" alt="Welcome screen that explains the idea">
<img src="docs/goals.png" width="240" alt="Goals screen with a list of goals for the year">
<img src="docs/today.png" width="240" alt="Today screen with the goals of the day">
<img src="docs/progress.png" width="240" alt="Progress screen with what you did this year">
<img src="docs/goal.png" width="240" alt="Stats of one goal, with a chart per week">
<img src="docs/data.png" width="240" alt="Data screen with a chart of a health metric">
<img src="docs/connections.png" width="240" alt="Connections between habits and health">
<img src="docs/month.png" width="240" alt="Look back at a month">
<img src="docs/today-dark.png" width="240" alt="Today screen in the dark version">

The data in the pictures is made up. The app follows the light or dark setting of your phone.

## Setup

You need a Google account and a computer. Oura and Garmin are optional.

### 1. Create the project

1. Create a Google Sheet called "Goalkeeper" and choose **Extensions > Apps Script**. Name the project "Goalkeeper" too.
2. Under **Project Settings** (the gear), turn on **Show "appsscript.json" manifest file in editor**.
3. Add every file from `src/` with the same name, leaving out the ending: `.gs` files as **Script**, `.html` files as **HTML**. Replace everything in the new file with the content from here. `appsscript.json` already exists, so only replace its content. Delete the default `Code.gs`.
4. Not in Central Europe? Change `timeZone` in `appsscript.json`, and the time zone of the Sheet under **File > Settings**.

If you are used to a terminal, you can [upload the files with clasp](#uploading-with-clasp) instead.

### 2. Put it online

1. Open `Import.gs`, select the function `setup` and press **Run**. Google warns that the app is not verified, because it is your own private script. Choose **Advanced > Go to Goalkeeper** and allow access. This creates the tabs in your Sheet and turns on the daily import.
2. Choose **Deploy > New deployment > Web app**. Set **Execute as** to **Me** and **Who has access** to **Only myself**.
3. Open the address ending in `/exec` on your phone and add a shortcut to your home screen.

### 3. Connect your data

In the app, open the settings with the gear at the top right.

- **Oura:** create your own application in the [Oura developer portal](https://developer.ouraring.com/applications), using the redirect address shown in the app. If it asks which data the application may use, allow daily, workout, session, tag, SpO2, stress and heart health. If it asks for a website, privacy policy and terms, you can use the pages of this repository as long as you run the app unchanged.
- **Garmin:** create a [personal API key](https://connect.garmin.com/app/settings/personalApiToken), preferably valid for one year.

Under **What to import** you can switch groups of data on and off. Weight, food and water, menstrual cycle and Oura tags are off until you switch them on. Then choose **Import history** to fetch older days. Never share your keys, and don't post them in an issue.

If the page won't open while several Google accounts are signed in, use a browser profile where only the account that owns the Sheet is signed in.

## Good to know

- Data is fetched daily around 11:00, and when you open the app if the last import is over an hour old. Each import covers the last 7 days, so late syncs are filled in.
- Goals can use almost any imported value: per day, such as a sleep score of at least 85, or as a total, such as 150 intensity minutes per week. For sports you choose what counts: the number of times, kilometres, hours, metres climbed or calories, such as cycling 1,500 km a year. You can also ask for a time of day, such as a walk started between 15:00 and 16:00.
- You can also fill in goals yourself: with yes or no, or with a number, such as 50 books a year or 3 hours of piano a week.
- A yes/no goal can also be something to avoid, such as "Phone in bed": not at all, or at most a number of times. "No" is then a good day. A day without an answer doesn't count as one.
- Tap a goal in **Progress** for its totals, charts and calendar. Tap the name of a past month to look back at it.
- **Data** shows any imported metric over any period. Tap or drag in a chart to read a day.
- **Data > Connections** compares what you do with the night after it and the next day. It needs at least 30 days with both, and at least 8 days of each kind. It is strict on purpose: weekday patterns and slow changes are taken out first, and it corrects for the number of comparisons. A connection still doesn't prove that one thing causes the other, and it is no medical advice.
- If both Oura and Garmin are connected, sport goals count the Garmin activities, so that nothing counts twice.
- A night counts for the day you wake up on, as in Oura. A crown is a score of 85 or higher.
- If a goal starts in the middle of a week or month, that first period asks for a smaller share.
- Ill or on holiday? **Take a break** pauses your goals. Those days don't count, and a week or month with a break asks for a smaller share.
- The app suggests an icon for each goal from its name. Tap the icon while editing the goal to choose another.
- The Garmin key lasts at most a year. You get an email 14, 7 and 1 days before it expires.
- You may reorder columns and add your own in the Sheet, but keep the existing column names.
- The Oura and Garmin keys are stored in your private script settings, not in the Sheet.

## Changing the app

`src/` is what runs at Google: `.gs` files are the server part, `.html` files the page. `Rules.html` decides when a goal is met, `Stats.html` calculates averages and connections, `Charts.html` draws the charts, `Fields.gs` lists everything that can be imported, and `Icons.html` holds the icons.

With a recent version of [Node](https://nodejs.org) installed:

```bash
node --test test/*.test.js   # run the tests
node --test test/browser*.js  # click through the app in Chrome, about 15 seconds
node test/make-preview.js    # then open test/preview.html: the app with made-up data
```

To update your app by hand, paste the changed files and save. Then choose **Deploy > Manage deployments**, the pencil, **New version** and **Deploy**, so the address stays the same.

### Uploading with clasp

[clasp](https://github.com/google/clasp) is Google's own upload tool. Its login can manage all your Apps Script projects and more, so log out with `npx @google/clasp logout` when you are done.

1. Turn on the Apps Script API in your [Apps Script settings](https://script.google.com/home/usersettings).
2. Run `npx @google/clasp login`.
3. Run `./deploy.sh`. The first time, this creates a new Sheet and project called Goalkeeper. Later runs update the app at the same address.

Then run `setup` as described above. To use a project you already have, first create a file `.clasp.json` with `{ "scriptId": "YOUR_SCRIPT_ID", "rootDir": "src" }`.

## Privacy and terms

See the [privacy policy](PRIVACY.md) and [terms of service](TERMS.md). Goalkeeper is an independent project and is not affiliated with Oura, Garmin or Google. The code is available under the [MIT license](LICENSE). The icons are from [Phosphor](https://phosphoricons.com), also under the MIT license.
