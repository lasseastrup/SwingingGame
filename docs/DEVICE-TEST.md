# Trying Pocket Swing on an iPhone

What only a real device can tell (PLAN §6): the frame rate on a real GPU, how the touch controls
feel, how the game sounds, Safari's own behaviour, heat and battery. The headless harness checks
everything else on every merge.

## Setting up

1. Open <https://lasseastrup.github.io/SwingingGame/> in Safari and turn the phone to landscape.
2. Share → **Add to Home Screen**, then open it from the Home Screen: full screen, no browser bars.
3. Turn the volume up. Note whether you hear anything with the ringer switch off.

## Checklist

### Loading

- [ ] The menu appears within about 3 s, and the planet keeps turning smoothly while the city loads.
- [ ] Play works within about 8 s of opening.
- [ ] The second launch is quicker; in airplane mode the game still launches (offline).

### Frame rate and heat

To see numbers, open <https://lasseastrup.github.io/SwingingGame/?stats=1> in Safari (the Home
Screen app starts without the option). A read-out under the pause button shows the frame rate, the
display's refresh rate and worst frame, frame CPU, draw calls and triangles, the graphics tier and
pixel ratio (and what Auto has changed), and for 10 s after loading, when the menu showed and when
the game became playable. A screenshot of it is the most useful thing to send back.

- [ ] Free Swing for 10 minutes. Does it stay smooth? Note any stutter and when it happens (diving,
  swinging between towers, on the night side, after a few minutes).
- [ ] Does the phone get hot? How much battery do 10 minutes take?
- [ ] Settings → Graphics: try Low, Medium and High, and note which feel smooth.

### Touch

- [ ] The left half fires from the left hand and the right half from the right. A press always
  answers: a line, or a fizzle at the hand.
- [ ] A tap zips, holding both is a double swing, pressing both together is a slingshot. Are taps
  read as taps and holds as holds?
- [ ] Releasing on the upswing: can you feel the sweet spot (the chime, the flash)?
- [ ] Steering: alternate to go straight, hold one side to turn. Can you go where you want?
- [ ] The edges: near the notch or Dynamic Island, and the home indicator. Any missed touches, or
  system gestures (Control Centre, the home swipe) getting in the way?
- [ ] Both landscape orientations work. Portrait shows the "turn your phone" card and pauses.

### Sound

- [ ] Sound starts on the first touch. The music builds as flow rises; effects are clear over it.
- [ ] Anything too loud, harsh, repetitive or missing?

### Interruptions

- [ ] Switch to another app and back; lock and unlock the phone. The game pauses, resumes cleanly,
  and the sound comes back.
- [ ] Settings and progress survive closing the app.

### Feel: the most important part

- [ ] The first minute: can you swing without knowing anything? Does the tutorial teach it?
- [ ] After ten minutes: are you getting faster? Do perfect releases feel rewarding?
- [ ] The camera: any discomfort, disorientation, or clipping into buildings?
- [ ] Anything that looks broken: buildings, streets, the city's edge where the streets meet the countryside and the shore.

## What to send back

- The iPhone model and the iOS version.
- How smooth it felt on each graphics setting, with a screenshot of the `?stats=1` read-out.
- The three things that felt worst and the three that felt best.
- Screenshots of anything broken.
