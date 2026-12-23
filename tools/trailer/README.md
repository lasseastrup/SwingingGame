# The trailer

A minute and a half of the real game: no mock-ups, nothing painted over. Every shot is a little script
for the game's own stage (`src/story/stage.ts`), filmed frame by frame at whatever speed the machine can
draw it, and cut to a piece of music written for it, in which every number is a multiple of 14 frames.

| File | What |
| --- | --- |
| `grid.mjs` | The time: 30 frames a second, 14 to a beat, 56 to a bar; where the sections begin; the frames of the ending |
| `shots/*.ts` | The shots by name: `commercial` (A), `flying`, `fives`, `town` (B), `moon` (C to F), `joy` (G, H) |
| `kit.ts` | What a shot is made of: a swing through a street, a hand that goes where it is told, an empty road, a clock in frames |
| `take.mjs` | A day's filming, for `tools/film.mjs` |
| `edit.mjs` | The edit: which shot from which frame, which words of which recorded line, how loud each shot is |
| `cut.mjs` | The cutting room: takes + edit + music → film, by way of the game's own sound engine and `tools/audio/mixdown.mjs` |
| `music/` | The music as rendered (not in git) |

## Making it

```bash
# the music (tools/audio/score/cues/trailer.ts); a few minutes
node tools/audio/score/render.mjs --cue tools/audio/score/cues/trailer.ts --wav tools/trailer/music/trailer.wav --stems

# the pictures: an hour or two on a machine without a graphics card
node tools/film.mjs tools/trailer/take.mjs --size 1920x1080 --css 1120x630 --quality ultra --out film/trailer

# a shot or two again
SHOTS=nose,palm node tools/film.mjs tools/trailer/take.mjs --size 1920x1080 --css 1120x630 --quality ultra --out film/trailer

# the film
node tools/trailer/cut.mjs --takes film/trailer --music tools/trailer/music/trailer.wav --button tools/trailer/music/button.wav --out film/car-with-arms.mp4
```

For looking at the staging, `--stills 8` instead of a film gives every eighth frame as a picture, and
`--size 640x360 --quality medium` a rough cut in a fraction of the time.

## A shot

```ts
export const SOMEWHERE: Record<string, FilmShot> = {
  name: {
    lead: 40,          // frames that go by unseen first: whatever has to settle, settles
    frames: 28 + 8,    // what is filmed, with a few to spare for the edit
    *play(k) {         // a flow on a stage of its own; everything it puts out is cleared away after it
      const now = clock(k, -40);
      …
      yield* forever();
    },
  },
};
```

What we learned: put the palm where the picture needs it and the hand will follow (`hand`); a car that hangs from
its left hand shows its roof to a camera on its right; whoever stands within 26 metres of a set and was not
invited is in the picture (`empty`); a camera that is given a direction of no length films nothing but white
until the page is loaded again; and a joke needs eight frames of nobody doing anything.
