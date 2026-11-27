# Crater Duel

A turn-based artillery game built with TypeScript and Canvas 2D. When the game opens, choose **Two players** to share a keyboard or touchscreen, or **Play vs CPU** for a solo duel from the left hill. Shots carve craters, and a long fall can damage either cannon.

[Play Crater Duel in your browser](https://gregwhitaker.github.io/crater-duel/)

![Player 1 lines up a split shot across Copper Canyon while Player 2 waits under a shield.](docs/images/crater-duel.webp)

## How to play

Each cannon starts with 100 HP. Knock out the other cannon or finish round 12 with more HP. A double knockout or a tie at the round limit ends in a draw.

Pick one action per turn by clicking its card or pressing its number. Both players earn one credit at the start of each round, and unspent credits carry over.

| Key | Loadout | Credits | Effect |
| --- | --- | ---: | --- |
| 1 | Basic shot | 0 | Carves a crater and deals 30 damage on a direct hit. |
| 2 | Split shot | 2 | Splits into three shells at the top of its arc. |
| 3 | Burrow shot | 3 | Drills into the ground before exploding. |
| 4 | Shield | 2 | Blocks one enemy blast until your next turn. Falls can still hurt you. |
| 5 | Dirt wall | 2 | Builds destructible cover on supported ground near your cannon. |

The wind arrow points where shells drift. Strength ranges from 1 to 3, and ↔ marks calm air. The wind changes after both players take a turn. Each player keeps their aim settings.

Each match generates a fresh valley. Some have a central ridge that blocks low shots, or rock shelves whose narrow supports can collapse. The four AI-generated backdrops rotate in random order, visiting Copper Canyon, Aurora Fjord, Ember Caldera, and Sporewood Basin once per shuffle.

**Play rematch** keeps the same opponent and gives the other player the first turn. **Restart match** lets you choose an opponent again. Choosing the current mode keeps the opening player. Completed matches count toward the series score. Solo and two-player series have separate wins and draws, which stay with the browser tab across rematches and reloads.

## Controls

- Use ↑ and ↓ to raise or lower the barrel, and → and ← to increase or decrease power. Hold **Shift** to adjust by five. Press **Space** to fire or deploy.
- On a touchscreen, tap or drag the sliders, then tap the action button. Swiping vertically on the angle slider also adjusts the barrel.
- To place a dirt wall, use the position slider, tap a marked site, or move between sites with ← and →.
- Press **F** to toggle full screen. Sound and screen shake are available in **Settings**.

## Run locally

Use Node.js 22.18 or later.

```sh
npm ci
npm run dev
```

Open the local address printed by Vite. To play on a phone on the same network, run `npm run dev -- --host 0.0.0.0` and open the printed network address on the phone.

## Build and test

- `npm test` runs the simulation tests.
- `npm run build` checks TypeScript and writes the production build to `dist/`.
- `npm run preview` serves the production build locally.
- `npm run test:browser` builds the game and runs desktop and touch tests in Chromium. Install Chromium before the first run with `npx playwright install chromium`.

## Deploy to GitHub Pages

In the repository’s **Settings → Pages**, set **Source** to **GitHub Actions**. Push to the default branch or run **Deploy Crater Duel to Pages** from the Actions tab on that branch. The workflow runs both test suites before publishing `dist/`. [Deployment workflow](.github/workflows/pages.yml)

## License

Crater Duel is licensed under the [Apache License 2.0](LICENSE). The bundled Barlow and Space Mono fonts use the [SIL Open Font License 1.1](public/assets/font-licenses.txt).
