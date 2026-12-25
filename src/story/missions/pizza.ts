/**
 * 2. CAR WITH PIZZA? Five of them, in one hand, while the other does the swinging. People on cranes
 * get hungry too. Teaches carrying, throwing, and that the city has an upstairs.
 *
 * The tower leans, and Olive with it, but no pizza is ever lost by driving: the tables are the task.
 */
import type { Vec3 } from '../../contracts/world';
import { addScaled, copy, cross, normalize, projectOnPlane, scale, v3 } from '../../sim/vec';
import type { Actor, BystanderId } from '../../contracts/story';
import { around, beside } from '../camera';
import type { Flow } from '../flow';
import type { Mission } from '../mission';
import type { Places, Spot, Stretch } from '../places';
import type { Objective, Stage } from '../stage';
import { UP_TO_IT, aboard, above, deliver, hover, laneOf, meet, ringRoad, titleShot, upAt } from './kit';

const ORDERS = 5;
/** How long a pizza stays a pizza (s). */
const HOT = 190;

/** So many boxes come out of a van that is driven through (and so many there are in it). */
const OUT = 4;
const ABOARD = 16;

function restaurant(p: Places): Stretch {
  return p.stretch([-110, -275], 60, { district: 'oldtown' });
}

export const pizza: Mission = {
  id: 'pizza',
  number: 2,
  title: { lead: 'CAR WITH', word: 'PIZZA?', line: 'title.pizza', colour: 'mustard', finePrint: 'Serving suggestion. Do not serve car.' },
  giver: { who: 'olive' },
  where: (p) => p.kerb(restaurant(p), 24, 'right', 0.5),
  hour: 14.4,
  place: 'Slice of Life, the old town',
  reward: { fans: 1500, bolts: 150 },
  front: { headline: 'PIZZA ARRIVES HOT; RESIDENTS SUSPICIOUS', subhead: 'Crane operator: “Finally, a restaurant that looks up”' },
  scenes: ['pizza', 'pizzaRadio'],
  furniture: ['balloon', 'hungTable'],
  beats: ['theOrder', 'balcony', 'upstairs', 'crane', 'bus', 'normsTable'],
  *play(k, giver) {
    const { a: olive, at } = meet(k, pizza, giver);
    k.traffic(0.5);
    herVan(k);
    yield* k.beat('theOrder', (k) => theOrder(k, olive));
    olive.play('wave');
    yield* k.part((k) => round(k, at));
  },
  *after(k) {
    yield* k.call('nana', 'pizzaRadio.mittens', 0.4, 'pizzaRadio.longer');
  },
};

/**
 * Her van, in the road where the driver got out of it. Through it, by all means: those in the hand stay
 * there whatever happens, so the ones that end on the street are its own. Any other van of hers will do.
 */
function herVan(k: Stage): void {
  const at = k.places.lane(restaurant(k.places), 46);
  if (k.hire('pizza', at)) k.clearRoad(at.point, 16, 120);
  let left = ABOARD;
  let told = false;
  k.on('vehicleHit', (e) => {
    if (e.vehicle !== 'pizza' || e.how !== 'crash' || left <= 0) return;
    const up = k.hero.up;
    k.burst('pizza', e.position, 1.6);
    k.cue('splat', e.position);
    k.shout('SPLAT', 'good');
    for (let n = 0; n < OUT; n++, left--) {
      // Up out of the roof and on ahead of the car, fanned out: it drives through them as they come down.
      const v = scale(v3(), k.hero.now.velocity, 0.55 + 0.16 * n);
      addScaled(v, v, up, 6 + 1.1 * n);
      const p = beside(e.position, k.hero.ahead, 0.4 * n, 1.4 + 0.25 * n, 0.55 * (n % 2 === 0 ? 1 : -1), v3());
      k.host.props.spawn('pizzaBox', p, v);
    }
    if (told) return;
    told = true;
    k.fork(k.speech.say('pizzaRadio.street', { patience: 1.5 }));
  });
}

/** You: arms. */
function* theOrder(k: Stage, olive: Actor): Flow {
  yield* k.scene(
    function* (k) {
      k.music('dialogue');
      k.camera.cut(k.overCar(olive, 1, { fov: 46 }));
      olive.play('point');
      yield* k.say('pizza.you');
      yield* k.answer('inspect', 1);
      yield* k.converse(olive, 'pizza.quit');
      k.camera.cut(around(k.hero.at, k.hero.ahead, { distance: 6.5, distanceTo: 5.6, yaw: -38, yawTo: -30, pitch: 5, lift: 0.7, fov: 38, seconds: 5 }));
      // One, two, three: each lands with a bounce, and the eyes go up with the tower.
      for (let n = 1; n <= ORDERS; n++) {
        k.play.carry.take('pizza', { hand: 'left', count: n, wobble: 1 });
        k.cue('boing', k.hero.at, 0.4 + 0.12 * n);
        yield* k.wait(0.24);
      }
      k.hero.feel('worried', 1.6);
      yield* k.wait(0.3);
      k.camera.cut(k.closeUp(olive, -1));
      olive.play('handsOnHips');
      yield* k.say('pizza.oneHand');
      yield* titleShot(k, pizza);
    },
    { release: 0.5 },
  );
}

/** The round: five tables, none of them at the restaurant. */
function* round(k: Stage, home: Spot): Flow {
  k.music('errand');
  const o = k.objective('Five pizzas, one hand', ORDERS);
  let left = ORDERS;
  /** One hand full: five, less what the tables `before` this one have had. */
  const pack = (before: number) => {
    left = ORDERS - before;
    k.play.carry.take('pizza', { hand: 'left', count: left, wobble: 1 });
    if (before > 0) o.add(before);
  };
  pack(0);
  let warmth = 1;
  let cold = false;
  k.each((gdt) => {
    warmth = Math.max(0.06, warmth - gdt / HOT);
    o.meter(warmth, warmth > 0.5 ? 'Hot' : warmth > 0.2 ? 'Warm' : 'A plate');
    if (warmth > 0.2 || cold) return;
    cold = true;
    k.chat('pizzaRadio.cold');
  });
  // Olive can feel it, wherever she is.
  let leaned = -40;
  k.each(() => {
    if (k.play.carry.peril < 0.8 || k.time - leaned < 40) return;
    leaned = k.time;
    k.fork(k.speech.say('pizzaRadio.leaning', { patience: 0.6 }));
  });
  // In the air with one hand full is what the front page wants.
  k.on('throw', () => {
    if (!k.hero.grounded) k.photograph();
  });
  const served = () => {
    left--;
    warmth = Math.min(1, warmth + 0.22);
    o.add();
    k.shout(k.hero.grounded ? 'DELIVERED' : 'AIR MAIL', k.hero.grounded ? 'good' : 'great');
  };

  yield* k.beat('balcony', (k) => balcony(k, o, home, served));
  yield* k.beat('upstairs', (k) => upstairs(k, o, home, served), () => pack(1));
  yield* k.beat('crane', (k) => crane(k, o, served), () => pack(2));
  yield* k.beat('bus', (k) => bus(k, o, served), () => pack(3));
  yield* k.beat('normsTable', (k) => normsTable(k, o, served), () => pack(4));
}

/** Somebody for a table, with a voice of the crowd's. */
const guest = (k: Stage, at: Spot, as: BystanderId): Actor => k.actor('person', at, { as });

function* balcony(k: Stage, o: Objective, home: Spot, served: () => void): Flow {
  const roof = k.places.roof([home.x, home.z], { min: 8, max: 30, atLeast: 40, within: 170 }) ?? k.places.roofs[0];
  const a = guest(k, k.places.edge(roof, home.x, home.z, 0.8), 'crowd1');
  o.text('Table one is a balcony');
  k.chat(0.4, 'pizzaRadio.balcony');
  const p = v3();
  const near = () => k.hero.to(a.position(p)) < 24;
  k.fork(k.teach(UP_TO_IT, () => k.hero.now.haul.on || near(), 2.5, 9));
  // Worth reading near the table, and only there.
  k.hint({ button: 'slap', action: 'tap', text: 'SLAP to throw it to them' }, () => k.play.carry.item !== null && near());
  yield* deliver(k, a, { item: 'pizza', label: 'Table one', reach: 20 });
  served();
  yield* k.say('pizza.march');
  k.chat('pizzaRadio.round');
  yield* k.wait(0.6);
}

function* upstairs(k: Stage, o: Objective, home: Spot, served: () => void): Flow {
  const crane = k.places.landmark('crane', [home.x, home.z]);
  const to = crane ? [crane.x, crane.z] : [0, 0];
  const [hx, hz] = k.places.chart(k.hero.at);
  const s = k.places.stretch([hx + (to[0] - hx) * 0.45, hz + (to[1] - hz) * 0.45], 40);
  const over = k.places.on(s, 20);
  const foot = above(over.point, 34);
  const basket = hover(k, 'balloon', { x: 0.95, y: 0.55, z: 0.95 }, foot, over.ahead, { bob: 0.9, drift: 3 });
  const silk = k.body('balloon', { x: 3.4, y: 3.6, z: 3.4 }, { solid: false });
  const balloon = k.piece('balloon', { ...over, point: foot }, { colour: 0xff6b57 });
  const a = guest(k, { ...over, point: foot }, 'crowd6');
  k.each(() => {
    balloon.place(basket.foot, basket.ahead);
    a.place(above(basket.foot, 0.15), basket.ahead);
    addScaled(silk.position, basket.foot, basket.body.up, 9.6);
    silk.velocity.x = basket.body.velocity.x;
    silk.velocity.y = basket.body.velocity.y;
    silk.velocity.z = basket.body.velocity.z;
  });
  o.text('Table two has a view');
  const smell = k.fork(
    (function* () {
      yield* k.wait(5);
      yield* k.call('nana', 'pizzaRadio.smell');
    })(),
  );
  yield* deliver(k, a, { item: 'pizza', label: 'Table two', reach: 28 });
  served();
  yield* k.until(() => smell.done, 6);
  yield* k.say('pizza.allDay');
}

/** How far under the jib its floor hangs, so that it is no higher than this over the street (m). */
const LET_DOWN = 9;
const NO_HIGHER = 28;
/** Half as wide as that floor, and half as thick (m). */
const FLOOR: Readonly<Vec3> = { x: 3.6, y: 0.2, z: 3.6 };

/** On its hook hangs a floor that is not part of a house as yet, and on that is a table for one. */
function* crane(k: Stage, o: Objective, served: () => void): Flow {
  const mark = k.places.landmark('crane', k.places.chart(k.hero.at));
  // (Its tip is well over the jib.)
  const drop = mark ? Math.max(LET_DOWN, mark.height - 8 - NO_HIGHER) : 0;
  const jib = mark && k.places.jib(mark, drop, FLOOR.x + 1.5);
  const a = guest(k, jib ? { ...k.places.floor(jib.hook, jib.ahead), point: jib.hook } : (k.places.roof(k.places.chart(k.hero.at), { min: 24, max: 80, atLeast: 60 }) ?? k.places.roofs[0]), 'crowd3');
  if (jib) onHook(k, a, jib, drop);
  o.text('Table three is on the crane');
  yield* deliver(k, a, { item: 'pizza', label: 'Table three', reach: 22 });
  served();
  yield* k.say('pizza.anchovy');
}

/** Hangs that floor on the hook, with somebody in the middle of it: what hangs on a rope swings a little. */
function onHook(k: Stage, a: Actor, jib: { hook: Vec3; ahead: Vec3 }, drop: number): void {
  const { hook, ahead } = jib;
  const table = k.piece('hungTable', null);
  table.reachTo(hook);
  const body = k.body('platform', FLOOR);
  const up = upAt(hook);
  const aside = cross(v3(), up, ahead);
  const at = v3();
  const before = v3();
  let t = 0;
  const swing = (dt: number) => {
    t += dt;
    copy(before, at);
    copy(body.up, up);
    addScaled(body.up, body.up, ahead, 0.03 * Math.sin(t * 0.83));
    addScaled(body.up, body.up, aside, 0.045 * Math.sin(t * 0.71 + 1));
    normalize(body.up, body.up);
    addScaled(at, hook, body.up, -drop);
    projectOnPlane(body.forward, ahead, body.up);
    normalize(body.forward, body.forward);
    cross(body.right, body.forward, body.up);
    addScaled(body.position, at, body.up, -FLOOR.y);
    if (dt > 0) for (const c of ['x', 'y', 'z'] as const) body.velocity[c] = (at[c] - before[c]) / dt;
    table.place(at, body.forward, body.up);
    a.place(at, body.forward, body.up);
  };
  swing(0);
  k.each(swing);
}

function* bus(k: Stage, o: Objective, served: () => void): Flow {
  const near = k.places.chart(k.hero.at);
  const ring = ringRoad(k.places, near);
  const road = laneOf(ring, near, 2600);
  const r = k.hire('bus', k.places.spot(road[0][0], road[0][1]));
  const start = k.places.on(k.places.stretch(near, 40), 20);
  const a = guest(k, start, 'crowd4');
  if (r) {
    r.drive(road, 7.5, 6);
    aboard(k, a, r, 1);
    // The rest of the traffic gives it room.
    let since = 0;
    k.each((gdt) => {
      since -= gdt;
      if (since > 0) return;
      since = 1;
      k.clearRoad(r.body.position, 24, 1.6);
    });
  }
  o.text('Table four is on the 12:15');
  yield* deliver(k, a, { item: 'pizza', label: 'Table four', reach: 20 });
  served();
  yield* k.say('pizza.doArms');
}

/** He has ordered before. He has sent it back before. */
function* normsTable(k: Stage, o: Objective, served: () => void): Flow {
  const [hx, hz] = k.places.chart(k.hero.at);
  const s = k.places.stretch([hx * 0.6, hz * 0.6], 40, { minWidth: 6 });
  const at = k.places.kerb(s, 20, 'right', 0.3);
  const norm = k.actor('norm', at);
  o.text('Table five would like it plain');
  const p = v3();
  yield* k.part(function* (k) {
    k.marker(() => norm.head(p), { kind: 'person', label: 'Table five' });
    // (The picture cuts to the two of them, so a car that only comes swinging past will do.)
    yield* k.until(() => k.hero.to(norm.position(p)) < 16 && k.hero.speed < 27);
  });
  yield* k.scene(
    function* (k) {
      k.hero.place(k.places.floor(k.places.kerb(s, 20, 'right', -4).point, { x: -at.ahead.x, y: -at.ahead.y, z: -at.ahead.z }));
      k.music('dialogue');
      k.camera.cut(k.closeUp(norm, 1));
      norm.play('handsOnHips');
      yield* k.say('pizza.plain');
      k.camera.cut(k.overThem(norm, -1));
      k.hero.gesture('offer', 2.2);
      yield* k.wait(1.5);
      // A plain pizza. On the end of something that is not.
      k.camera.cut(k.closeUp(norm, -1, { distance: 1.9, distanceTo: 1.5, seconds: 2.2 }));
      norm.play('think');
      yield* k.wait(0.9);
      yield* k.say('pizza.anArm');
      k.camera.cut(k.portrait({ distance: 4.8 }));
      k.hero.feel('worried');
      k.hero.gesture('coverEyes', 1.4);
      yield* k.wait(1.5);
      k.hero.feel('neutral');
      k.camera.cut(k.overCar(norm, 1));
      norm.play('write');
      k.cue('ticketPrint', norm.position(p));
      yield* k.say('pizza.form');
    },
    { release: 0.4 },
  );
  k.play.carry.free();
  served();
  norm.play('write');
  k.hero.feel('joy', 2.5);
  yield* k.say('pizzaRadio.sitDown');
}
