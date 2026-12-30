# Board Game Shelf

A mobile-friendly, installable web app for browsing your board games, picking one at random, and keeping a local scoreboard. Shelf cards preserve each image's proportions and pack into distinct horizontal shelves with a dense, Tetris-like arrangement.

## Open the app

Do not open `index.html` from the Files app on a phone. Mobile browsers restrict local `file:` pages from loading their neighboring CSS, scripts, and game data, so the page will look unformatted and the controls and collection will not work.

For phone use with GitHub Pages:

1. Create a GitHub repository and upload the project files, keeping `index.html`, `styles.css`, `app.js`, `assets.js`, `collection-data.js`, `Board Game Expansions(Sheet1).csv`, `supabase-config.js`, `service-worker.js`, `manifest.webmanifest`, `favicon.svg`, and the `Game Images` folder together at the repository root.
2. In the repository, open **Settings → Pages**. Under **Build and deployment**, choose **Deploy from a branch**, select the `main` branch and `/(root)` folder, then save.
3. When Pages finishes publishing, open its HTTPS URL in Safari on your iPhone and use **Share → Add to Home Screen**.

The first visit must be online so the app shell can be cached; game images are cached as they are viewed. The deployed page and its bundled game list and artwork may be publicly accessible, depending on your GitHub Pages setup. Player names, scores, and recorded results remain in browser local storage.

On a computer, you can preview the app locally by opening `index.html` or serving this folder from a local web server. When your spreadsheet changes, choose **Update from spreadsheet** and select the revised CSV. The app accepts the same columns as `Board Game List(Sheet1).csv`.

## Cross-device library sync

The game library syncs through Supabase when you sign in; player names, scores, and recorded results remain local to each browser.

1. In Supabase **SQL Editor**, run [`supabase/schema.sql`](./supabase/schema.sql) to create the private per-user collection table and its row-level security policies.
2. In **Authentication → Providers**, enable Email. Set the Site URL to your GitHub Pages URL and add that URL to the allowed redirect URLs.
3. Open the Pages app, choose **Sign in to sync**, and create an account or sign in. If email confirmation is enabled, confirm the account from your email before signing in.
4. The first account sign-in seeds an empty cloud collection from that browser's saved library. On other devices, sign in with the same account to load the cloud copy. After that, the cloud collection is authoritative; an already-open app refreshes its library when you return to it.

`supabase-config.js` contains the Supabase project URL and publishable key. A publishable key is intended for browser use; never put a Supabase secret or `service_role` key in this repository. Row-level security limits each account to its own library. The local `file:` preview does not sync; use the HTTPS Pages URL.

## Artwork

Game box art is loaded from `Game Images`. Filenames are matched to game names; artwork that cannot be matched gets a simple title card instead. Use **Match artwork folder** to select `Game Images` and match files to games that do not already have artwork.

## Scoreboard data

Player names, groups, wins, and recorded game results are stored in browser local storage and do not sync between devices. Create groups from existing players, then choose a group while recording a game to limit the winner list to that group. The stats-by-game panel can be filtered to a group; its default **All groups** view and the hall of fame remain all-time totals. Record a game without a group to keep it in all-time stats only. Deleting a group moves its sessions into all-time-only stats. Existing player win totals are preserved; game-specific stats start with results recorded in this version. Use the × button to remove a player.

Open a game's details and check **We’ve played this game before** to mark it as already played without adding a session or winner. This status is stored with the library and is preserved when importing a refreshed spreadsheet.

The game spinner's **Play history** filter can include all games, only games marked as played, or only games not yet marked as played.

To add expansions without putting them on the shelves, use a separate CSV with the columns `Expansion Name`, `Base Game`, `Max Players Change`, `Complexity Change`, and optional `Notes`. Use one expansion per row, match `Base Game` to a game in your library, and enter numeric changes (for example, `1` for one additional player or `0.5` for added complexity). Blank expansion-name rows are ignored. The bundled `Board Game Expansions(Sheet1).csv` loads automatically from the Pages site; choose **Update expansions** to upload a replacement file. Open a base game's details to toggle each expansion; enabled changes are added to the base game's stats, spinner filters, and player counts. Re-importing the expansion file keeps each matching expansion's current on/off setting.
