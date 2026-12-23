# Twenty minutes with a real phone

Everything in this game has been checked by a machine without a graphics card, without a loudspeaker and
without thumbs. This list is for what only a phone can tell: whether it loads, fits, runs, sounds and feels as
it should. What is most likely to go wrong comes first, so stop where you like: what you have by then is the
most useful part. It is written for an iPhone with Safari, and an Android phone with Chrome is just as
welcome.

| Part | Where | Minutes |
| --- | --- | --- |
| **One:** loading, memory, frame rate, sound, screen (1 to 6) | in Safari, with the read-out on | 10 |
| **Two:** installing, offline, controls, the story (7 to 10) | from the Home Screen | 10 |

## Before you start

- [ ] Note the phone, the version of iOS, and the battery's percentage. Wi-Fi on, volume up, ringer switch on.
- [ ] If this phone has had the game before, delete the site's data in the settings of Safari, and the old
  icon from the Home Screen. (Or keep both, press *Update* when it says that a new version is ready, and leave
  out the first loading time.)
- [ ] The address for part one is <https://lasseastrup.github.io/SwingingGame/?stats=1>. It serves what was
  last published from `main`.

To try a version that is not published: `npm run build && npm run preview` on a computer in the same network,
then `http://<the computer>:4173/?stats=1`. That does for everything but 7 and 8, which need https.

**The read-out** stands under the pause button and is renewed twice a second. A screenshot of it is worth more
than any description.

| Line | What it says | As it should be |
| --- | --- | --- |
| `FPS 60 · 60 Hz · worst 18 ms` | frames a second, what the screen can do, the longest frame just now | the first two alike, the third below 34 |
| `CPU 4.2 ms avg · 6.8 p95` | what the game itself needs for a frame | under 9 on an iPhone 14 |
| `MAIN 96 draws (131 all) · 512k tris` | how much is drawn | under 200 draws, under 900k |
| `TIER medium auto · PR 1.50 (0.75–1.50)` | the quality in use, and how sharp the picture is (from … to …) | a phone starts on medium; the nearer to 1.50, the better |
| `AUTO from medium · PR ↓3 ↑1 · min 0.95 · tier ↓1` | what the game has given up so far to stay smooth | best if it never appears |
| `LOAD menu 2.6 s · play 5.9 s · shaders async` | how long loading took; it goes ten seconds after one can play | under 3 and under 8 on an iPhone 12 |
| `VIEW`, `WIN`, `VV`, `SAFE` | what the browser believes the screen to be | `VIEW`, `canvas`, `WIN` and `VV` alike, once the phone lies still |

## Part one: in Safari

### 1. Loading (2 minutes)

- [ ] Open the address with the phone upright. There is a picture at once, and a card asks for the phone to be
  turned.
- [ ] Turn it. The menu comes, with a planet turning beside it. **Do not press anything yet:** does the planet
  turn evenly while the city is still being built?
- [ ] When the `LOAD` line has both numbers: screenshot.
- [ ] Reload the page. Is it quicker, and by how much?

### 2. Memory (2 minutes)

When a phone runs out of memory, the page reloads by itself, or Safari says that a problem occurred
repeatedly, or the picture freezes and the pause screen comes up. If any of it happens, note what you did just
before.

- [ ] Garage: turn the car round, open every shelf, try on a few hats. Back to the menu.
- [ ] Map, Album, and back.
- [ ] Courses → *Avenue Run*, drive a little, pause → Photo, take a picture. Back to the menu.
- [ ] *Planet 5150* in the corner: roll the die and make another planet, wait for its city, have a look at it,
  then go back to 5150.

### 3. Frame rate (3 minutes)

- [ ] Courses → *Avenue Run*: half a minute down the longest street, driving and swinging. Screenshot.
- [ ] The same by night, between the towers:
  <https://lasseastrup.github.io/SwingingGame/?stats=1&unlock=all&tod=night>, Courses → *Downtown Slalom*.
  Screenshot.
- [ ] Once more, a quarter of a minute each, with *Low* and with *High*: pause → Settings → Picture → Quality.
  Which of them are smooth? Is *Low* still good to look at? Then back to *Auto*.
- [ ] Where does it stumble: in the dive from the menu, in fast turns, when many people are about, at the
  first of something?

If it is slow, the read-out says why: `CPU` far over 9 is the game's own work, `CPU` low and `FPS` low is the
picture.

### 4. Sound (1 minute)

- [ ] Reload the page. It is quiet until the first touch, and then there is sound: at the first try?
- [ ] Ringer switch off: a web page should fall silent. On again: it is back.
- [ ] Go to another app and return. Lock the phone and unlock it. Each time the game has paused, and the sound
  is back after *Resume*. If you can, let somebody call you.

### 5. Safe areas (half a minute)

- [ ] Drive with the notch or the island on the left, then on the right. The picture goes under it, and
  nothing to press or read does.
- [ ] No black bars, no strip of page at an edge. The whole car is in the picture, a little below the middle.

### 6. Rotation (half a minute)

This was broken the first time a phone met this game, in October: after turning it, the car stood below the
screen.

- [ ] Turn the phone upright in the middle of a swing. The game pauses and the card is there. Turn it back:
  the pause screen waits, and after *Resume* the car is where it belongs.
- [ ] Turn it from one side to the other, quickly, three times. Still right? Screenshot if not, with the
  read-out.

## Part two: from the Home Screen

Without the read-out: the app starts without what was added to the address.

### 7. Installing (1 minute)

- [ ] In Safari, Share → **Add to Home Screen**, and start the game from there. The icon is right and the name
  is *Car With Arms?*. There are no browser bars. It lies on its side by itself, or asks to be turned.
- [ ] Is what you did in Safari still there (a medal, money), or does the game begin afresh? Either will do,
  but nobody knows which it is.
- [ ] Leave it on the menu for a minute, with the network on: it is putting itself away for offline use.

### 8. Offline (1 minute)

- [ ] Close the game altogether (swipe it away). Aeroplane mode on, Wi-Fi off. Start it: the menu comes, and a
  course can be driven, with sound.
- [ ] Network on again. (Without it people are silent until you have heard them once, and have subtitles.)

### 9. Controls (along the way)

- [ ] The stick appears where the left thumb lands, also at the very edge. No page swipes back, nothing is
  selected or magnified, and nothing zooms when you hammer on it.
- [ ] It stays there, however far the thumb slides: the fist stops at the ring, and the car still goes where the
  thumb points. Does the thumb find its way back to the middle without looking?
- [ ] HAND and SLAP lie under the right thumb without looking. Steer, hold HAND and tap SLAP, all at once:
  nothing sticks, nothing gets lost.
- [ ] **Swinging** (Free Swing, three minutes). Keep HAND held and only steer: does the car go where you meant it to,
  round corners too? Then let go each time the button lights up: can the thumb do it without looking, and does it feel
  like more? Dive off a roof and catch it low. Swing into a house and keep HAND held, up the wall and onto the roof:
  does the stick go on meaning what it says while the view turns? Tap in the air. Is there anything the car does that
  you did not ask for?
- [ ] The Control Centre and the home bar stay out of the way while you play.
- [ ] Is a press answered at once? Taps are read as taps, holds as holds?

### 10. The story's first minutes (8 minutes)

Best with somebody who has never seen the game, and without a word from you. If the game remembers you,
Settings → Comfort → *Forget everything* makes it new.

- [ ] Close the game, start it, and press *Play* as soon as the menu is there, before the city is ready. What
  comes first: the commercial, as it should, or the city?
- [ ] The commercial runs without stumbling, and the voice fits the picture. Then there is one button, on its
  own. Do they press it?
- [ ] The fall, the title, the street. Do they know where to drive? How long until the first high five?
- [ ] Fourteen hands: does it feel like a clap? Do they find out that SLAP can be held?
- [ ] The cat on the roof: do they get up there? How many tries, how long, and what do they say?
- [ ] The front page, the phone call. Then, without a word from anybody: do they find the person with the
  **?**
- [ ] Can one hear every word over the music and the engine? Read every subtitle in time? Is a face ever
  hidden behind something?
- [ ] When do they laugh?

At the end:

- [ ] The battery's percentage. Is the phone warm, or hot? Did the picture get coarser or slower towards the
  end?

## What to send back

Copy this, and leave out what you did not get to.

```text
Phone, iOS:
Battery before / after, warm or hot:
LOAD menu / play, first time and second:
FPS and TIER: Avenue Run / night / low / high:
Reloaded, froze or lost its picture (after what):
Sound: at the first touch / after another app / after locking:
Screen or rotation wrong (screenshot):
Installed: name, icon, began afresh or not:
Offline: started or not, what was missing:
Story: where they got stuck, where they laughed, minutes until the cat was home:
The three worst things:
The three best things:
```

Whoever gets this back: what has now been checked comes off the list in [`PLAN.md`](PLAN.md) §11, and what was
found goes on it.
