# Going online: Firebase (free) + GitHub Pages

Until you do this the game runs in **local dev mode** (host and players must be tabs in the same browser,
host protected only by a light password). These steps turn on the real thing:
only **allow-listed Google accounts** can host; players join with a **4-character game code** from their own phones.

## 1. Create the Firebase project (free "Spark" plan)
1. Go to https://console.firebase.google.com and sign in with your Google account.
2. **Add project** → any name (e.g. `emoji-charades`). Google Analytics can be off.

## 2. Register the web app and copy the config
1. Project overview → **</> Web** → register an app (no hosting needed).
2. Copy the `firebaseConfig` values into `firebase-config.js` (apiKey, authDomain, databaseURL, projectId, appId).
   These are public identifiers, safe to publish. Security comes from the rules in step 4.

## 3. Turn on sign-in methods
Build → **Authentication** → Get started → Sign-in method:
- **Google** → enable (pick a support email).
- **Anonymous** → enable (used for players, no signup needed).

## 4. Create the database and paste the rules
1. Build → **Realtime Database** → Create database → pick a region → start in **locked mode**.
   If `databaseURL` is not shown in the config, copy it from the top of the Data tab into `firebase-config.js`.
2. **Rules** tab → replace everything with the contents of `database.rules.json` → **Publish**.

## 5. Add yourself as an authorised host
Realtime Database → **Data** tab → hover the root → **+** → name `allowedHosts` → add a child:
- **Name:** your Google email, lower-case, with every `.` replaced by `,`
  (e.g. `jane.doe@gmail.com` → `jane,doe@gmail,com`)
- **Value:** `true`

Add one child per host. Only you (the project owner, via the console) can edit this list; the rules block everyone else.

## 5b. Import the movie list (host-only)
The movies and notes are not in the repo. They live in `private/` (gitignored) and in the database under `/catalog`.
1. Run `node tools/build-catalog.js` to create `private/catalog.json`.
2. Realtime Database → **Data** tab → add a child of the root named `catalog` with value `true` (first time only).
3. Click `catalog` so that it is the node being viewed, then **⋮ → Import JSON** → choose `private/catalog.json`.
   **Do not import at the root:** an import replaces everything under the current node, including `allowedHosts`.

To change movies later: edit `private/movies.js` / `private/whys.js`, then repeat steps 1 and 3.
Keep your own backup of `private/`, since git does not track it.

## 6. Authorise your website domain
Authentication → Settings → **Authorized domains** → Add `YOUR-GITHUB-USERNAME.github.io`
(`localhost` is already allowed for testing).

## 7. Publish on GitHub Pages
1. Create a new public repo on your GitHub account, e.g. `emoji-charades`.
2. Upload the project files (`index.html`, `host.html`, `*.js`, `style.css`, `database.rules.json`, this file).
   Do **not** upload the `private/` folder: it contains all the answers.
   Do **not** upload any IMDb data files (licence is non-commercial, and the game doesn't need them).
3. Repo **Settings → Pages** → Source: *Deploy from a branch* → `main` / root → Save.
4. After a minute the site is at `https://YOUR-GITHUB-USERNAME.github.io/emoji-charades/`.

## 8. Run a game
- Host: open `/host.html` → **Sign in with Google** → a **Game code** appears. Keep this tab open and in the foreground
  (browsers slow timers in hidden tabs).
- Players / TV: open the site root on their phones or the TV, enter the code, pick a name and team
  (or "big screen" for the TV).

## What is protected, and what is not
- Only allow-listed Google accounts can create a game or publish its state (enforced by Firebase rules, not by the page).
- Players can only read the **redacted** public state (revealed emojis/hints, scores, timer; the answer only after the round
  ends) and write their own name/team. The answers never leave the host's browser before they are revealed.
- A 4-character code can be guessed, like Kahoot; the worst a guesser can do is watch a game or add a fake player.
- Free-tier limits are generous for party use, but a very large audience of anonymous users is not what this is built for.

> Status: the Firebase code path has **not been tested against a real project yet** (needs your project). Local mode is tested.
> If anything fails, check the browser console and the Firebase console's Rules → Monitor tab.
