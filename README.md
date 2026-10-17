# Pocket Swing

*Working title.* A web-swinging game on a tiny planet: swing through a city that wraps all the way
round a pocket-sized world, steering with two thumbs. The left side of the screen fires a line from
the left hand, the right side from the right hand. Landscape, iPhone first.

**Status: in development.** The game is being built in milestones; see the plan.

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

`.github/workflows/pages.yml` builds every push. To publish `main` to GitHub Pages, switch Pages
on once: **Settings → Pages → Source: GitHub Actions**.
