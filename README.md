# Board Game Shelf

A mobile-friendly, installable web app for browsing your board games, picking one at random, and keeping a local scoreboard. Shelf cards preserve each image's proportions and pack into distinct horizontal shelves with a dense, Tetris-like arrangement.

## Open the app

Do not open `index.html` from the Files app on a phone. Mobile browsers restrict local `file:` pages from loading their neighboring CSS, scripts, and game data, so the page will look unformatted and the controls and collection will not work.

For phone use with GitHub Pages:

1. Create a GitHub repository and upload the project files, keeping `index.html`, `styles.css`, `app.js`, `assets.js`, `collection-data.js`, `service-worker.js`, `manifest.webmanifest`, `favicon.svg`, and the `Game Images` folder together at the repository root.
2. In the repository, open **Settings → Pages**. Under **Build and deployment**, choose **Deploy from a branch**, select the `main` branch and `/(root)` folder, then save.
3. When Pages finishes publishing, open its HTTPS URL in Safari on your iPhone and use **Share → Add to Home Screen**.

The first visit must be online so the app shell can be cached; game images are cached as they are viewed. The deployed page and its bundled game list and artwork may be publicly accessible, depending on your GitHub Pages setup. Player names, scores, and imported collection changes remain in the browser's local storage and are not uploaded.

On a computer, you can preview the app locally by opening `index.html` or serving this folder from a local web server. When your spreadsheet changes, choose **Update from spreadsheet** and select the revised CSV. The app accepts the same columns as `Board Game List(Sheet1).csv`; imported games and scoreboard changes are saved in that browser on that device.

## Artwork

Game box art is loaded from `Game Images`. Filenames are matched to game names; artwork that cannot be matched gets a simple title card instead. Use **Match artwork folder** to select `Game Images` and match files to games that do not already have artwork.

## Scoreboard data

Player names, wins, and recorded game results are stored in browser local storage and do not sync between devices. Record a game with its winner (or leave the winner blank for a co-op/untracked result) to update both player and game stats. Existing player win totals are preserved; game-specific stats start with results recorded in this version. Use the × button to remove a player.
