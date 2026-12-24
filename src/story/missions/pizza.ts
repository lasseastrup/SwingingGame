/**
 * 2. CAR WITH PIZZA? Five of them, in one hand, while the other does the swinging. People on cranes
 * get hungry too. Teaches carrying, throwing, and that the city has an upstairs.
 */
import { addScaled, v3 } from '../../sim/vec';
import type { Actor, BystanderId } from '../../contracts/story';
import { around } from '../camera';
import type { Flow } from '../flow';
import type { Mission } from '../mission';
import type { Places, Spot, Stretch } from '../places';
import type { Objective, Stage } from '../stage';
import { aboard, above, deliver, hover, laneOf, meet, ringRoad, roadside, titleShot } from './kit';

const ORDERS = 5;
/** How long a pizza stays a pizza (s). */
const HOT = 190;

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
  furniture: ['balloon'],
  beats: ['theOrder', 'balcony', 'upstairs', 'crane', 'bus', 'normsTable'],
  *play(k, giver) {
    const { a: olive, at } = meet(k, pizza, giver);
    k.traffic(0.5);
    yield* k.beat('theOrder', (k) => theOrder(k, olive));
    olive.play('wave');
    yield* k.part((k) => round(k, at));
  },
  *after(k) {
    yield* k.call('nana', 'pizzaRadio.mittens', 0.4, 'pizzaRadio.longer');
  },
};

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
  let spilled = -30;
  k.play.carry.onSpill = () => {
    const p = k.play.carry.top(v3());
    k.burst('pizza', p, 1.2);
    k.host.props.spawn('pizzaBox', p, { ...k.hero.now.velocity });
    k.cue('splat', p);
    k.shout('SPLAT', 'bad');
    if (k.time - spilled < 30) return;
    spilled = k.time;
    k.fork(k.speech.say('pizzaRadio.street', { patience: 1.5 }));
  };
  k.fork(refills(k, () => left));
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
  // Worth reading near the table, and only there.
  k.hint({ button: 'slap', action: 'tap', text: 'SLAP to throw it to them' }, () => k.play.carry.item !== null && k.hero.to(a.position(p)) < 24);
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
  const foot = above(over.point, 38);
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
  yield* deliver(k, a, { item: 'pizza', label: 'Table two', reach: 24 });
  served();
  yield* k.until(() => smell.done, 6);
  yield* k.say('pizza.allDay');
}

function* crane(k: Stage, o: Objective, served: () => void): Flow {
  const mark = k.places.landmark('crane', k.places.chart(k.hero.at));
  const high = k.places.roof(k.places.chart(k.hero.at), { min: 24, max: 80, atLeast: 60 }) ?? k.places.roofs[0];
  const top = mark ? { ...k.places.floor(mark.top, k.hero.ahead), point: mark.top } : high;
  const a = guest(k, top, 'crowd3');
  o.text('Table three is on the crane');
  yield* deliver(k, a, { item: 'pizza', label: 'Table three', reach: 22 });
  served();
  yield* k.say('pizza.anchovy');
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
    k.marker(() => norm.head(p), { kind: 'person', label: 'Table five', hidden: () => k.play.carry.item === null });
    yield* k.until(() => k.play.carry.item !== null && k.hero.to(norm.position(p)) < 13 && k.hero.speed < 20);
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

/** Dropped them all? Olive has a van, and no illusions. */
function* refills(k: Stage, left: () => number): Flow {
  for (;;) {
    yield* k.until(() => k.play.carry.item === null && left() > 0 && k.play.throws.flights.every((f) => f.item === null) && !k.hero.held);
    yield* k.wait(0.6);
    if (left() <= 0) return;
    yield* k.part(function* (k) {
      const { street, along } = roadside(k.places, k.hero.at);
      const at = k.places.lane(street, along);
      const van = k.hire('pizza', at);
      const p = v3();
      k.clearRoad(at.point, 30, 20);
      k.cue('honk', at.point);
      k.marker(() => (van ? van.roof(p) : at.point), { label: 'More pizza' });
      yield* k.until(() => k.hero.to(at.point) < 9);
      k.play.carry.take('pizza', { hand: 'left', count: left(), wobble: 1 });
      k.cue('boing', k.hero.at);
      k.shout('FRESH ONES', 'good');
      yield* k.wait(1.2);
    });
  }
}
