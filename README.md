# CAR WITH ARMS?

A cartoon car with arms on a tiny planet: drive it like a kart round a city that wraps all the way
round a pocket-sized world, drift through the corners, and press the button to shoot an arm out of
a window, super long, grab a building and swing. Landscape, iPhone first. (It began as *Pocket
Swing*, a web-swinging hero; the swinging is the same, the line is now an arm.)

**Play:** <https://lasseastrup.github.io/SwingingGame/> (every push to `main` deploys there). On an
iPhone, open it in Safari, turn the phone sideways, then Share → **Add to Home Screen** and launch it
from there: full screen, and it works offline after the first visit.

**Status: playable, in development.** The first playable game (milestones M1–M4) is done; feel,
performance and polish (M5–M6) are under way. See the plan, and
[`docs/DEVICE-TEST.md`](docs/DEVICE-TEST.md) for what to try on a phone.

## How to play

Free roam (Play) uses a stick and a button:

| Input | What happens |
| --- | --- |
| A thumb on the left half: the stick | Drive where it points (as the camera sees it), as fast as it is pushed; let go to stop |
| Push it hard to one side at speed | Drift: sparks turn blue, orange, purple; straighten out for a mini-turbo |
| Tap the button (right half) on the ground | Hop |
| Hold the button | An arm grabs the marked building and you swing; let go on the upswing for a boost |
| Tap it in the air | Zip toward the building |

On a desktop: WASD or the arrows are the stick, Space the button, P or Esc pauses. The challenges
use two hands: hold the left or right half to send that side's arm, alternate to go straight, hold
one longer to turn (← / A and → / D on a keyboard). Settings → Controls switches free roam to two
hands too, or `?controls=hands`.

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
