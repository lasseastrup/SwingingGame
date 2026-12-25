/**
 * 5. CAR WITH TICKET? The Department of Normal Vehicles has a list of what a car has. It is a short
 * list. Everything the Inspector throws comes back to him.
 */
import { addScaled, copy, cross, dist, scale, sub, v3 } from '../../sim/vec';
import type { Actor } from '../../contracts/story';
import type { Vec3 } from '../../contracts/world';
import { around, beside } from '../camera';
import type { Flow } from '../flow';
import type { Mission } from '../mission';
import type { Piece } from '../pieces';
import type { Places, Spot, Stretch } from '../places';
import type { Objective, Stage } from '../stage';
import { above, Escort, facing, meet, ringRoad, titleShot, Track } from './kit';

const RETURNS = 8;
/** How fast the car crawls with a clamp on (m/s), and for how long at the most (s). */
const CLAMPED = 7.5;
const CLAMP_TIME = 7;

function beat(p: Places): Stretch {
  return p.stretch([150, 110], 60, { minWidth: 12 });
}

export const ticket: Mission = {
  id: 'ticket',
  number: 5,
  title: { lead: 'CAR WITH', word: 'TICKET?', line: 'title.ticket', colour: 'mustard', finePrint: 'Form 1A: Notice of Arms. Allow 28 days for shaking of hands.' },
  giver: { who: 'norm' },
  where: (p) => p.kerb(beat(p), 30, 'right', 0.3),
  hour: 17.7,
  place: 'The ring road',
  reward: { fans: 10_000, bolts: 300 },
  front: { headline: 'DEPARTMENT CLAMPS SELF', subhead: '“That was the whole budget,” says man in coat' },
  scenes: ['ticket', 'ticketRadio'],
  furniture: ['clamp', 'clampomatic'],
  beats: ['theList', 'shakeItOff', 'returnToSender', 'clampomatic', 'theBudget'],
  *play(k, giver) {
    const { a: norm, at } = meet(k, ticket, giver, 6);
    k.traffic(0.08);
    k.clearRoad(at.point, 60, 30);
    // By then it has shaken it off, and there is a road to be chased along.
    const underWay = () => k.hero.place(k.places.lane(beat(k.places), 12));
    yield* k.beat('theList', (k) => theList(k, norm));
    yield* k.beat('shakeItOff', (k) => shakeItOff(k, norm, at));
    yield* k.beat('returnToSender', (k) => returnToSender(k, norm), underWay);
    yield* k.beat('clampomatic', (k) => clampomatic(k, norm), underWay);
    yield* k.beat('theBudget', (k) => theBudget(k, norm), underWay);
  },
  *after(k) {
    yield* k.call('nana', 'ticketCall.news', 0.3, 'ticketCall.photogenic', 0.5, 'ticketCall.sleeve');
  },
};

/** Wheels. That is the list. */
function* theList(k: Stage, norm: Actor): Flow {
  yield* k.scene(
    function* (k) {
      k.music('dialogue');
      norm.play('handsOnHips');
      yield* k.converse(norm, 'ticket.why');
      k.hero.gesture('shrug', 1.6);
      yield* k.answer('shrug', 1.5);
      k.camera.cut(k.closeUp(norm, -1, { distance: 2, distanceTo: 1.7 }));
      yield* k.wait(0.5);
      yield* k.say('ticket.those');
      k.camera.cut(k.portrait({ distance: 5, yaw: 8, yawTo: 2 }));
      k.hero.feel('worried', 2);
      k.hero.gesture('inspect', 1.2);
      yield* k.wait(1.2);
      yield* k.converse(norm, 'ticket.fourThings');
      norm.play('write');
      k.cue('ticketPrint', norm.position(v3()));
      yield* k.wait(0.5);
      yield* k.converse(norm, 'ticket.clampYou');
      yield* titleShot(k, ticket);
    },
    { release: 0.3 },
  );
}

/** One wheel, clamped. For about as long as it takes to notice. */
function* shakeItOff(k: Stage, norm: Actor, at: Spot): Flow {
  const clamp = k.piece('clamp', null);
  const wheel = v3();
  let wobble = 0;
  let flying = 0;
  k.each((gdt) => {
    wobble = Math.max(0, wobble - gdt * 2.4);
    if (flying > 0) return;
    onWheel(k, wheel);
    clamp.place(wheel, k.hero.ahead);
    clamp.turn(0, 0, 0.5 * wobble * Math.sin(k.time * 60));
  });
  k.cue('clampLock', k.hero.at);
  k.hero.feel('surprised', 1.2);
  k.hero.speedLimit(1.2);
  k.own(() => k.hero.speedLimit(Infinity));
  k.music('sneak');
  const o = k.objective('Shake it off', 5);
  k.prompt({ button: 'slap', action: 'tap', text: 'SLAP it off' });
  for (let n = 1; n <= 5; n++) {
    yield* k.until(() => k.slapPressed);
    o.add();
    wobble = 0.5 + 0.12 * n;
    k.cue('clampBreak', wheel, 0.25 + 0.1 * n);
    k.burst('sparks', wheel, 0.4 + 0.1 * n);
    k.host.sim.punch(0.8, 0.12 + 0.05 * n);
    yield* k.wait(0.1);
  }
  k.prompt(null);
  k.noObjective();
  k.hero.speedLimit(Infinity);
  k.shout('PING', 'good');
  // Over the road, off a lamp post, and into the paperwork.
  const from = copy(v3(), wheel);
  const p = v3();
  const head = norm.head(v3());
  flying = 1;
  for (let t = 0; t < 0.8; ) {
    yield;
    t += k.gdt;
    const f = Math.min(1, t / 0.8);
    p.x = from.x + (head.x - from.x) * f;
    p.y = from.y + (head.y - from.y) * f;
    p.z = from.z + (head.z - from.z) * f;
    clamp.place(above(p, 9 * f * (1 - f)), k.hero.ahead);
    clamp.turn(t * 17, t * 9, 0);
  }
  clamp.visible = false;
  k.cue('boing', head);
  k.burst('paper', head, 1.4);
  norm.play('panic', 0.7);
  yield* k.scene(function* (k) {
    // Whoever has shaken it off three streets away hears about it here.
    if (k.hero.to(at.point) > 14) k.hero.place(facing(k, at, 8));
    k.camera.cut(k.closeUp(norm, 1));
    yield* k.wait(0.8);
    norm.play('write');
    yield* k.say('ticket.deposit');
    norm.play('phone');
    k.camera.cut(k.overCar(norm, -1));
    yield* k.say('ticket.others');
    // Somewhere, many garage doors.
    k.cue('clampLock', at.point, 0.6);
    k.hero.feel('worried', 1.6);
    yield* k.wait(0.8);
  });
}

function onWheel(k: Stage, out: Vec3): Vec3 {
  return beside(k.hero.at, k.hero.ahead, 1.15, -0.55, 0.95, out);
}

/** Where clamps come from, and go back to. */
interface Sender {
  mouth(out: Vec3): Vec3;
  hit(at: Vec3): void;
}

interface Clamp {
  piece: Piece;
  state: 'idle' | 'coming' | 'going' | 'on';
  t: number;
  seconds: number;
  from: Vec3;
  at: Vec3;
  curve: number;
  shaken: number;
  sender: Sender | null;
}

/** Everything the Department has in the air. */
class Clamps {
  private readonly pool: Clamp[] = [];
  private readonly up = v3();
  private readonly right = v3();
  private readonly to = v3();
  /** How many are on the car now. */
  on = 0;

  constructor(private readonly k: Stage) {
    for (let i = 0; i < 7; i++) {
      const c: Clamp = { piece: k.piece('clamp', null, { seed: i }), state: 'idle', t: 0, seconds: 1, from: v3(), at: v3(), curve: 0, shaken: 0, sender: null };
      c.piece.visible = false;
      this.pool.push(c);
      k.thing({
        kind: 'clamp',
        reach: 7.4,
        at: (out) => {
          if (c.state !== 'coming') return false;
          copy(out, c.at);
          return true;
        },
        slapped: () => this.back(c),
      });
    }
    k.each((gdt) => this.update(gdt));
    k.own(() => k.hero.speedLimit(Infinity));
    k.hint({ button: 'slap', action: 'tap', text: 'SLAP it back!' }, () => this.pool.some((c) => c.state === 'coming' && dist(c.at, k.hero.at) < 11));
    k.hint({ button: 'slap', action: 'tap', text: 'SLAP it off' }, () => this.on > 0);
  }

  throw(sender: Sender, curve = 0, seconds?: number): void {
    const c = this.pool.find((x) => x.state === 'idle');
    if (!c) return;
    const { hero } = this.k;
    sender.mouth(c.at);
    // Reckoned from the car: however fast that goes, the clamp has the same idea.
    sub(c.from, c.at, hero.at);
    c.state = 'coming';
    c.t = 0;
    c.seconds = seconds ?? Math.min(2.6, Math.max(1.35, dist(c.at, hero.at) / 18));
    c.curve = curve;
    c.sender = sender;
    c.piece.visible = true;
    this.k.cue('clampFly', c.at);
  }

  private back(c: Clamp): void {
    copy(c.from, c.at);
    c.state = 'going';
    c.t = 0;
    c.seconds = 0.42;
    this.k.cue('clampBreak', c.at, 0.7);
    this.k.burst('sparks', c.at, 0.8);
  }

  private update(gdt: number): void {
    const { k } = this;
    const { hero } = k;
    copy(this.up, hero.up);
    cross(this.right, hero.ahead, hero.up);
    let on = 0;
    for (const c of this.pool) {
      if (c.state === 'idle') continue;
      c.t += gdt;
      const f = Math.min(1, c.t / c.seconds);
      if (c.state === 'coming') {
        // Fast, then hanging there for a moment like a question: that is when to answer it.
        const e = (1 - f) ** 1.7;
        copy(c.at, hero.at);
        addScaled(c.at, c.at, c.from, e);
        addScaled(c.at, c.at, this.up, 5.5 * 4 * e * (1 - e) * 0.5);
        addScaled(c.at, c.at, this.right, c.curve * Math.sin(Math.PI * f));
        c.piece.place(c.at, hero.ahead);
        c.piece.turn(c.t * 7, c.t * 4, 0);
        if (f >= 1) this.lock(c);
      } else if (c.state === 'going') {
        c.sender!.mouth(this.to);
        c.at.x = c.from.x + (this.to.x - c.from.x) * f;
        c.at.y = c.from.y + (this.to.y - c.from.y) * f;
        c.at.z = c.from.z + (this.to.z - c.from.z) * f;
        addScaled(c.at, c.at, this.up, 3 * f * (1 - f));
        c.piece.place(c.at, hero.ahead);
        c.piece.turn(-c.t * 26, 0, c.t * 13);
        if (f >= 1) {
          c.state = 'idle';
          c.piece.visible = false;
          k.burst('bolts', c.at, 1);
          k.cue('clampBreak', c.at);
          c.sender!.hit(c.at);
        }
      } else {
        on++;
        onWheel(k, c.at);
        c.piece.place(c.at, hero.ahead);
        c.piece.turn(0, 0, 0.25 * Math.sin(k.time * 40) * Math.max(0, 1 - (k.time % 1) * 3));
        if (k.slapPressed && c.t > 0.15) {
          c.shaken++;
          k.burst('sparks', c.at, 0.5);
          k.cue('clampBreak', c.at, 0.4);
        }
        if (c.shaken < 3 && c.t < CLAMP_TIME) continue;
        c.state = 'idle';
        c.piece.visible = false;
        k.host.props.spawn('clamp', c.at, addScaled(v3(), scale(v3(), this.right, 6), this.up, 7));
        k.cue('clampBreak', c.at);
        on--;
      }
    }
    if (on === this.on) return;
    this.on = on;
    hero.speedLimit(on > 0 ? CLAMPED : Infinity);
  }

  private lock(c: Clamp): void {
    const { k } = this;
    // One is enough to be going on with (slowly).
    if (this.pool.some((x) => x.state === 'on')) {
      c.state = 'idle';
      c.piece.visible = false;
      return;
    }
    c.state = 'on';
    c.t = 0;
    c.shaken = 0;
    k.cue('clampLock', k.hero.at);
    k.host.sim.punch(2, 0.5);
    k.shout('CLAMPED', 'bad');
    k.hero.feel('surprised', 1);
  }

  /** Nothing of theirs near the car any more. */
  clear(): void {
    for (const c of this.pool) {
      c.state = 'idle';
      c.piece.visible = false;
    }
  }
}

function* returnToSender(k: Stage, norm: Actor): Flow {
  const near = k.places.chart(k.hero.at);
  const track = Track.of(ringRoad(k.places, near));
  const clamps = new Clamps(k);
  const o = k.objective('Send the clamps back', RETURNS);
  k.music('chase');
  let sent = 0;
  const hit = (body: { id: number } | null, at: Vec3) => {
    sent++;
    o.add();
    k.shout(['RETURNED', 'TO SENDER', 'NOT KNOWN AT THIS ADDRESS', 'NO, THANK YOU'][sent % 4], 'good');
    if (body) k.host.traffic.push(body.id, scale(v3(), k.hero.ahead, 5), at);
    remark(k, sent);
  };
  const vans: { escort: Escort; sender: Sender }[] = [];
  for (const [gap, right] of [[30, 3.4], [40, -3.2]] as const) {
    const escort = new Escort(k, track, gap, right);
    const ride = k.hire('dnv', escort.spot());
    const p = v3();
    const sender: Sender = {
      mouth: (out) => (ride ? addScaled(out, ride.roof(out), ride.body.forward, -1) : copy(out, escort.spot(2).point)),
      hit: (at) => hit(ride?.body ?? null, at),
    };
    vans.push({ escort, sender });
    k.each((gdt) => {
      escort.update(gdt);
      ride?.carry(escort.spot(), Math.abs(escort.speed));
      if (gap !== 30) return;
      // He directs operations from the roof of the first one.
      if (ride) ride.roof(p);
      else copy(p, escort.spot().point);
      const s = escort.spot();
      norm.place(p, scale(v3(), s.ahead, -1));
    });
  }
  norm.play('point');
  k.marker(() => vans[0].sender.mouth(v3()), { label: 'Norm', aside: true });
  let turn = 0;
  while (sent < RETURNS) {
    const van = vans[turn++ % vans.length];
    clamps.throw(van.sender, turn % 3 === 0 ? 5 : turn % 3 === 1 ? -4 : 0);
    // By and by they come in pairs.
    if (sent >= 4) {
      yield* k.wait(0.55);
      clamps.throw(vans[turn % vans.length].sender, turn % 2 ? 3.5 : -3.5);
    }
    yield* k.wait(sent < 2 ? 2.7 : 2.1);
  }
  clamps.clear();
  k.cue('success');
  k.shout('ALL RETURNED', 'great');
  yield* k.wait(0.8);
}

function remark(k: Stage, sent: number): void {
  const line = { 1: 'ticketRadio.returnTo', 3: 'ticket.theyreNew', 5: 'ticket.sendingBack', 7: 'ticket.resisting' }[sent];
  if (line) k.fork(k.speech.say(line, { patience: 2.5, channel: line.startsWith('ticket.') ? 'radio' : undefined }));
}

/** The whole budget. It clamps. O-matically. */
function* clampomatic(k: Stage, norm: Actor): Flow {
  const near = k.places.chart(k.hero.at);
  const track = Track.of(ringRoad(k.places, near));
  // In the lanes and not down the middle: that is planted, and Norm stands as high up as the trees.
  const escort = new Escort(k, track, 36, 5.4, 30);
  const machine = k.piece('clampomatic', escort.spot());
  const body = k.body('clamp', { x: 2.7, y: 2.6, z: 4.4 });
  const p = v3();
  const button = v3();
  let shake = 0;
  let heat = 0;
  const pose = (gdt: number) => {
    escort.update(gdt);
    const s = escort.spot();
    // It drives backwards, the better to see who it is clamping.
    const face = scale(v3(), s.ahead, -1);
    shake = Math.max(0, shake - gdt * 2);
    machine.place(s.point, face);
    machine.turn(0.05 * shake * Math.sin(k.time * 40), 0, 0.09 * shake * Math.sin(k.time * 33));
    machine.set('heat', heat);
    addScaled(body.position, s.point, normal(s.point), body.half.y);
    copy(body.forward, face);
    copy(body.up, normal(s.point));
    cross(body.right, body.forward, body.up);
    scale(body.velocity, s.ahead, Math.abs(escort.speed));
    beside(s.point, face, 0.6, 5.6, 0, button);
    norm.place(beside(s.point, face, -2.6, 5.25, 0, p), face);
  };
  pose(1 / 60);
  const off = k.each(pose);
  yield* k.scene(
    function* (k) {
      k.music('dialogue');
      norm.play('phone');
      k.camera.cut(k.closeUp(norm, 1, { pitch: -4 }));
      yield* k.say('ticket.clampomatic');
      k.camera.cut(around(() => body.position, () => body.forward, { distance: 19, distanceTo: 12, yaw: 30, yawTo: 14, pitch: -4, pitchTo: 2, fov: 46, seconds: 3.4 }));
      machine.set('jaw', 1);
      k.cue('clampLock', body.position);
      k.host.sim.punch(0, 0.5);
      yield* k.say('ticketRadio.itClamps');
      machine.set('jaw', 0);
      yield* k.answer('stretch', 1.2);
    },
    { release: 0.4 },
  );
  k.music('boss');
  const clamps = new Clamps(k);
  const o = k.objective('Stop the Clamp-o-Matic', 3);
  k.marker(() => above(body.position, 4), { label: 'Clamp-o-Matic', hidden: () => heat > 0, aside: true });
  let hits = 0;
  const sender: Sender = {
    mouth: (out) => beside(body.position, body.forward, 4.2, 0.4, 0, out),
    hit(at) {
      hits++;
      shake = 1;
      k.host.sim.punch(0, 0.25);
      k.burst('smoke', at, 1.2);
      k.shout(['CLANG', 'BONK', 'RETURNED'][hits % 3], 'good');
    },
  };
  for (let round = 1; round <= 3; round++) {
    hits = 0;
    o.text('Send them back');
    while (hits < 3) {
      const n = 1 + round;
      machine.set('jaw', 1);
      for (let i = 0; i < n && hits < 3; i++) {
        clamps.throw(sender, (i - (n - 1) / 2) * 5);
        yield* k.wait(0.62 - 0.08 * round);
      }
      machine.set('jaw', 0);
      yield* k.wait(1.7);
    }
    clamps.clear();
    yield* overheated(k, o, { escort, body, button, setHeat: (h) => void (heat = h), shake: () => void (shake = 1.6) }, round);
  }
  off();
  machine.visible = false;
  body.active = false;
  k.photograph();
}

/** Smoke, a bell, and one large red button nobody was meant to see. */
function* overheated(
  k: Stage,
  o: Objective,
  m: { escort: Escort; body: { position: Vec3; half: Vec3 }; button: Vec3; setHeat(h: number): void; shake(): void },
  round: number,
): Flow {
  yield* k.part(function* (k) {
    m.escort.halt = true;
    m.setHeat(1);
    k.cue('timerWarn');
    k.burst('steam', m.button, 2);
    o.text('Press the button');
    k.marker(() => m.button, { label: 'Do not press' });
    k.hint({ button: 'slap', action: 'tap', text: 'SLAP the button' }, () => k.hero.to(m.button) < 13);
    let pressed = false;
    k.thing({
      kind: 'sign',
      reach: 8.5,
      at(out) {
        copy(out, m.button);
        return true;
      },
      slapped: () => void (pressed = true),
    });
    const steam = k.fork(
      (function* () {
        for (;;) {
          yield* k.wait(0.7);
          k.burst('steam', m.button, 0.8);
        }
      })(),
    );
    yield* k.until(() => pressed);
    steam.cancel();
  });
  o.add();
  m.shake();
  k.cue('timerTick');
  k.burst(round < 3 ? 'bolts' : 'fireworks', m.button, 1 + round);
  k.slow(round < 3 ? 0.35 : 0.12, 0.05);
  k.cue('clampBreak', m.button);
  if (round === 3) {
    // It clamps one last thing.
    k.cue('setCrash', m.body.position);
    k.photograph();
    for (let i = 0; i < 6; i++) {
      const v = beside(v3(), k.hero.ahead, 3 * Math.cos(i), 11 + i, 5 * Math.sin(i * 1.7), v3());
      k.host.props.spawn('clamp', above(m.body.position, 3), v);
    }
    k.burst('smoke', m.body.position, 4);
    k.burst('bolts', m.body.position, 4);
    k.shout('OUT OF ORDER', 'great');
  } else k.shout(round === 1 ? 'CLUNK' : 'THAT DID SOMETHING', 'great');
  yield* k.wait(round < 3 ? 0.45 : 1.3);
  k.slow(1, 0.4);
  m.setHeat(0);
  m.escort.halt = false;
  yield* k.wait(0.9);
}

function normal(p: Vec3): Vec3 {
  return scale(v3(), p, 1 / Math.hypot(p.x, p.y, p.z));
}

function* theBudget(k: Stage, norm: Actor): Flow {
  yield* k.scene(function* (k) {
    k.music('dialogue');
    const [x, z] = k.places.chart(k.hero.at);
    const s = k.places.stretch([x, z], 40, { minWidth: 6 });
    k.hero.place(k.places.on(s, 14));
    const stand = k.places.on(s, 20.5, 0.8);
    norm.place(stand.point, scale(v3(), stand.ahead, -1));
    norm.play('facepalm');
    k.burst('paper', norm.head(v3()), 1);
    k.camera.cut(k.overCar(norm, 1, { back: 5, up: 2.6 }));
    yield* k.wait(1.4);
    yield* k.converse(norm, 'ticket.budget');
    yield* k.answer('offer', 1.3);
    k.camera.cut(k.closeUp(norm, -1));
    norm.play('point');
    yield* k.say('ticket.notOver');
    // He leaves the way he does everything: smoothly. Rather too smoothly.
    const away = k.places.on(s, 38, 0.8);
    norm.play('idle');
    norm.goTo(away.point, 4.2);
    const feet = v3();
    k.camera.cut(around(() => norm.position(feet), () => scale(v3(), k.hero.ahead, -1), { distance: 5, distanceTo: 8, yaw: 160, pitch: 2, lift: 0.3, fov: 36, seconds: 3 }));
    yield* k.wait(1.5);
    k.camera.cut(k.portrait({ distance: 4.8 }));
    k.hero.look(norm.position(v3()));
    k.hero.gesture('think', 1.4);
    yield* k.wait(1.5);
    k.hero.look(null);
  });
}
