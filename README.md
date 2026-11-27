# Crater Duel

A local two-player artillery game built with TypeScript and Canvas 2D. Shots carve the battlefield, unsupported ground crumbles, and a cannon can take damage when it falls.

## Run locally

Use Node.js 22.18 or later.

```sh
npm ci
npm run dev
```

Open the local address printed by Vite. To play on a phone on the same network, run `npm run dev -- --host 0.0.0.0` and open the printed network address on the phone.

## Controls

| Input | Action |
| --- | --- |
| Up / Down | Raise / lower the barrel by one degree |
| Right / Left | Increase / decrease power by one point |
| Shift + an arrow key | Adjust by five |
| 1–5 | Select Basic shot, Split shot, Burrow shot, Shield, or Dirt wall |
| Space | Fire the selected shot or deploy the selected defense |
| F | Toggle full screen |

Tap or drag a slider to aim. The angle bar also accepts vertical swipes. The separate Fire button commits the action. For a dirt wall, use the position slider, tap a marked site in the arena, or move between legal positions with Left and Right.

Each player has 100 HP and receives one credit at the start of each round. The basic shell is free. Split Shot, Shield, and Dirt Wall cost two credits each. Burrow Shot costs three. Both players keep their own aim settings. Turns change automatically after impacts and settling finish.

The higher HP total wins after round 12. Equal HP or simultaneous knockouts produce a draw. **Play rematch** restores the starting terrain and gives the other player the opening turn. **Restart match** generates a fresh symmetrical landscape. Full screen is in the top toolbar. Sound and screen shake are available in Settings.

## Build and test

```sh
npm test
npm run build
npm run preview
```

The production build is in `dist/`. The simulation uses a fixed 120 Hz step and a seeded 600 × 288 terrain mask. Its tests cover repeated shots, thin-wall collisions, economy, defenses, falls, knockouts, and the round limit.

For desktop and touch browser tests, install Chromium once and run the suite.

```sh
npx playwright install chromium
npm run test:browser
```

The suite builds the game and serves it under `/crater-duel/`. It checks a full match and rematch, automatic turn changes, touch input, control visibility across viewport sizes, full screen, and terrain regeneration.

## Deploy to GitHub Pages

In the GitHub repository, choose **Settings → Pages → Build and deployment → Source → GitHub Actions**. Push the project to the repository’s default branch, or run **Deploy Crater Duel to Pages** from the Actions tab on that branch.

The workflow installs locked dependencies, runs the simulation and Chromium tests, uploads `dist/`, and deploys it to the `github-pages` environment. The completed deployment shows the site URL. Relative asset paths support both a project URL and a root domain. [Deployment workflow](.github/workflows/pages.yml) · [GitHub Pages setup](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

## First playtest

On the starting landscape, the same basic shot at 30° and 82% power takes 30 HP from an exposed opponent and deals zero damage behind a wall placed 28 terrain cells in front of them. Switching to Burrow Shot at that aim drills through the cover and drops the cannon. This comparison is reproduced in the [simulation tests](tests/duel.test.ts).

For the first two-person session, time the match against the four-to-six-minute target and ask whether either player changed their plan because of what the other built or destroyed.

<details>
<summary>Arena artwork</summary>

The built-in image generator produced the [canyon backdrop](public/assets/copper-canyon.jpg). The terrain, vehicles, projectile effects, and inventory sprites are drawn separately.

Generation prompt:

```text
Use case: stylized-concept. Game asset: a panoramic background plate for a polished 2D pixel art artillery game named Crater Duel. Make a wide landscape, ideally 3:1. Full-bleed original hand-pixelled 1990s 16-bit sci-fi western arcade environment, side-on, perfectly horizontal. Dramatic DOS game matte painting made of visible square chunky pixels, clear stepped edges, clusters, limited color palette, no blur. Upper half: long ornamental wisps of salmon and lavender horizontal pixel clouds spread through a rich dusty twilight purple-to-peach sky, selectively placed tiny stars. One beautifully striped apricot Saturn-like planet with slender diagonal rings, a modest 10 percent of picture width, centered at 72 percent across and 29 percent down. Horizon of winding colorful desert mesas, distant serrated mountains in muted dusty violet, nearer sunlit copper-pink cliffs, a narrow winding canyon and atmospheric layers, distinctive sandstone buttes. Lower third: medium-distance dark plum shadowed canyon plateaus. Balanced large-scale composition, warm glowing peach light toward left center horizon. Interesting western rock formations and recognizable sharp buttes in middle and sides. Tranquil open sky for a projectile to travel through. This is BACKGROUND SCENERY for a playable level: no foreground turf or raised platforms, no cannons, no vehicles, no characters, no projectiles, no labels, no letters, no frame, no UI. Pure exquisite crisp pixel artwork, wide scenic composition.
```

</details>
