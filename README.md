# Pocket Swing

*Working title.* A web-swinging game on a tiny planet: swing through a city that wraps all the way
round a pocket-sized world, steering with two thumbs. The left side of the screen fires a line from
the left hand, the right side from the right hand. Landscape, iPhone first.

**Play:** <https://lasseastrup.github.io/SwingingGame/> (every push to `main` deploys there). On an
iPhone, open it in Safari, turn the phone sideways, then Share → **Add to Home Screen** and launch it
from there: full screen, and it works offline after the first visit.

**Status: playable, in development.** The first playable game (milestones M1–M4) is done; feel,
performance and polish (M5–M6) are under way. See the plan, and
[`docs/DEVICE-TEST.md`](docs/DEVICE-TEST.md) for what to try on a phone.

## How to play

| Input | What happens |
| --- | --- |
| Press and hold the left or right half of the screen | That hand fires a line at the marked anchor; swing from it |
| Let go | Keep your momentum; let go on the upswing for a boost |
| Tap a side | Zip toward the anchor |
| Hold both sides | A straight, stable double swing |
| Press both at once | Slingshot |

Alternate left and right to go straight; hold one side longer to turn toward it. On a desktop:
← / A and → / D are the hands, the mouse is one finger, P or Esc pauses.

URL options: `?seed=<n>` another planet, `?quality=auto|low|medium|high`,
`?tod=morning|day|golden|night`, `?stats=1` a frame-rate and load-time read-out, `?scene=<name>` a
sandbox scene (development).

- [`docs/DESIGN.md`](docs/DESIGN.md): the game design (controls, movement, aim assist, world,
  character, audio, UI, technical design).
- [`docs/PLAN.md`](docs/PLAN.md): how it is built: milestones, workstreams, verification.

Built on three generators:

- [Tiny Planet](https://github.com/lasseastrup/Tinyplanet): the planet, its terrain, sea, clouds
  and atmosphere.
- [BuildingInterior](https://github.com/lasseastrup/BuildingInterior) (Storey): the buildings.
- [Spline-road-mesh](https://github.com/lasseastrup/Spline-road-mesh): the street network.

## Development

Requires Node 20.19+ or 22.12+.

```bash
npm install
npm run dev        # dev server (also reachable on your LAN for phone testing)
npm test           # unit tests
npm run build      # typecheck + production build into dist/
```

## Deploying

`.github/workflows/pages.yml` builds every push and publishes `main` to GitHub Pages (Pages is set
to **Source: GitHub Actions**). The repository is private; the site serves only the built game.
