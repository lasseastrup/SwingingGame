import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// SWING: these run beside every other workstream's tests on a shared machine, where the long
// simulations here can take several times their unloaded 1–4 s; the default 5 s timeout made them flaky.
vi.setConfig({ testTimeout: 60_000 });
import { RoadNetwork } from '../../../src/vendor/roads/model/RoadNetwork';
import { buildDemoScene } from '../../../src/vendor/roads/demo/scene';
import { bakeOf, walkOf } from './helpers';
import { SRC, filesUnder, hits, read, withoutComments } from './source';

/**
 * The boundaries between the three packages, enforced.
 *
 * A road system, a traffic system and a pedestrian system are meant to be
 * extractable as three independent packages, and the way that stays true is
 * that none of them imports another: the road system *produces* a `LaneNetwork`
 * and a `WalkNetwork`, and the other two each *consume* one. That is easy to
 * write down and easy to break — one convenient import of a maths helper is all
 * it takes, and nothing else in the project would notice.
 *
 * The rule with the least obvious payoff is that the two consumers may not
 * import *each other*. Nothing would look wrong: pedestrians and traffic share
 * a junction and it is tempting to let a walker see a car. But a pedestrian
 * package that reaches into the traffic package is one package with two
 * directories, and the moment it exists neither can ship alone.
 *
 * So it is a test. These read source text rather than module graphs on purpose:
 * a bundler resolves what is imported, but the question here is what is
 * *written*, which is what a person copying a directory into a new repository
 * would have to satisfy.
 */

/** Every `from '...'` and bare `import '...'` in a file. */
function importsOf(source: string): string[] {
  const found: string[] = [];
  const pattern = /(?:^|\n)\s*(?:import|export)[\s\S]*?from\s+['"]([^'"]+)['"]|(?:^|\n)\s*import\s+['"]([^'"]+)['"]/g;
  for (const match of source.matchAll(pattern)) found.push(match[1] ?? match[2]);
  return found;
}

/**
 * What each consumer is allowed to reach for outside itself.
 *
 * Two entries each, and the second one is a decision rather than a convenience.
 * Traffic and pedestrians share tarmac at a crossing and cannot see each other
 * through a contract that describes only roads or only footways, so they share
 * `Occupancy` — which is a set of names and nothing else, is optional on both
 * sides, and is owned by neither. Widening this list is how the three packages
 * quietly become one, so anything added here should be as small and as
 * refusable as that.
 */
const CONTRACTS = {
  traffic: new Set(['../lanenet/LaneNetwork', '../conflict/Occupancy']),
  pedestrians: new Set(['../walknet/WalkNetwork', '../conflict/Occupancy']),
};

describe('the contract', () => {
  it('imports nothing at all', () => {
    // Not "imports nothing from the road system" — nothing. A shared contract
    // that pulls in a maths helper stops being copyable, and this is the file
    // both packages have to carry.
    const source = read(join(SRC, 'lanenet', 'LaneNetwork.ts'));
    expect(importsOf(source)).toEqual([]);
  });

  it('is the only thing the traffic system depends on', () => {
    const files = filesUnder(join(SRC, 'traffic'));
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      for (const specifier of importsOf(read(file))) {
        // Its own package, a contract, or a third-party module.
        const local = specifier.startsWith('.');
        if (!local) continue;
        expect(
          specifier.startsWith('./') || CONTRACTS.traffic.has(specifier),
          `${file} imports ${specifier}`,
        ).toBe(true);
      }
    }
  });

  it('keeps the simulation itself free of a renderer', () => {
    // The split inside the package matters as much as the one around it: the
    // simulation is the part that would be ported to C#, and it can only stay
    // portable if nothing in it knows what a mesh is.
    const source = read(join(SRC, 'traffic', 'Traffic.ts'));
    expect(importsOf(source).filter((s) => s.includes('three'))).toEqual([]);
  });

  it('takes its inputs from a log that depends on nothing', () => {
    // The event log is the one thing a networked version has to serialise and
    // agree on byte for byte, so it imports nothing at all — not even the
    // contract. It is values and an order over them.
    const events = join(SRC, 'traffic', 'Events.ts');
    expect(importsOf(read(events))).toEqual([]);
    // And it is the only door: nothing outside the package may write to the
    // conditions, which is enforced by there being no way to — `inForce` is a
    // getter over a private field and `submit` is what changes it.
    const traffic = withoutComments(read(join(SRC, 'traffic', 'Traffic.ts')));
    expect(traffic).toContain('private conditions: Conditions');
    expect(traffic).toContain('get inForce(): Conditions');
  });

  it('keeps the rewind a driver rather than a decider', () => {
    // `Rewind` is the one file in the package that is explicitly *local*: the
    // brief says the save-state policy is a setting, not architecture, and that it
    // never has to agree between clients. Two machines keeping states at different
    // ages compute the same world; one just takes longer to repair.
    //
    // That is only true while it decides nothing. So it may call `snapshot`,
    // `restore`, `advance` and `receive` — and it may not read a vehicle or a
    // condition, because the moment it does, its stride arithmetic is upstream of
    // something and the "never has to agree" claim quietly stops holding. This is
    // also why it is not in `decidingFiles` in tests/rules.test.ts.
    const file = join(SRC, 'traffic', 'Rewind.ts');
    const source = withoutComments(read(file));
    for (const call of ['snapshot()', 'restore(', 'advance()', 'receive(']) {
      expect(source, `Rewind.ts should drive via ${call}`).toContain(call);
    }
    expect(hits([file], /\.vehicles\b|\.distance\b|\.speed\b|\.checksum\b|\bconditions\b|\.inForce\b/)).toEqual([]);
  });

  it('takes its population from a curve that depends on nothing', () => {
    // Like the event log, and for the same reason: every client works out the same
    // target for the same tick, so this has to be a function and not a reading of
    // anything. It imports nothing at all.
    expect(importsOf(read(join(SRC, 'traffic', 'Population.ts')))).toEqual([]);
    // And the curve is a table, not trigonometry. `sin` is banned in a deciding file
    // because ECMAScript leaves it implementation-approximated, and a target two
    // engines disagree about is two cities of different sizes.
    const source = withoutComments(read(join(SRC, 'traffic', 'Population.ts')));
    expect(source).toContain('const CURVE');
    expect(hits([join(SRC, 'traffic', 'Population.ts')], /Math\s*\.\s*(sin|cos|exp|pow)\b/)).toEqual([]);
  });

  it('never names a centreline', () => {
    // The type says it cannot: `Traffic.setNetwork` takes `LaneTopology`, which
    // is the network with `points` and `distances` omitted, so a centreline is
    // not reachable from inside. This is here because the type is one keystroke
    // from being widened back — `LaneNetwork` is right there, it satisfies the
    // narrower type, and swapping it would compile and pass every other test in
    // the suite.
    //
    // What that would cost is the whole reason the seam is where it is. A
    // simulation that samples geometry has to be handed the geometry: every
    // snapshot carries a few thousand points per junction instead of a few dozen
    // scalars, a port reimplements curve sampling and has to agree with this one
    // bit for bit, and "lane, and how far along it" stops being the complete
    // vocabulary between a road system and the things driving on it.
    const file = join(SRC, 'traffic', 'Traffic.ts');
    const shape = /\bsamplePath\b|\.points\b|\.distances\b|\bLanePath\b|\bLaneNetworkLane\b/;
    expect(hits([file], shape)).toEqual([]);
    // And the door itself, since widening this one annotation is what would let
    // all of the above back in without breaking anything that would notice.
    expect(withoutComments(read(file))).toContain('setNetwork(network: LaneTopology)');
  });

  it('keeps the geometry it does need in a file that is allowed it', () => {
    // Somewhere still has to put a car in the world, and that is `Bodies.ts`:
    // it reads `pathId`, `distance`, `offset` and `speed` off each vehicle and
    // samples the centreline to turn them into a position and a heading. One
    // direction only, nothing written back, nothing in the checksum.
    //
    // So this is the other half of the test above rather than an exception to
    // it. The gate is worth having only if the thing it forbids is possible
    // somewhere, or it is just describing a file nobody was going to change.
    const bodies = withoutComments(read(join(SRC, 'traffic', 'Bodies.ts')));
    expect(bodies.includes('samplePath')).toBe(true);
    expect(importsOf(bodies).filter((s) => s.includes('three'))).toEqual([]);
  });
});

describe('the walk contract', () => {
  it('imports nothing at all', () => {
    const source = read(join(SRC, 'walknet', 'WalkNetwork.ts'));
    expect(importsOf(source)).toEqual([]);
  });

  it('is the only thing the pedestrian system depends on', () => {
    const files = filesUnder(join(SRC, 'pedestrians'));
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      for (const specifier of importsOf(read(file))) {
        if (!specifier.startsWith('.')) continue;
        expect(
          specifier.startsWith('./') || CONTRACTS.pedestrians.has(specifier),
          `${file} imports ${specifier}`,
        ).toBe(true);
      }
    }
  });

  it('keeps the simulation itself free of a renderer', () => {
    const source = read(join(SRC, 'pedestrians', 'Pedestrians.ts'));
    expect(importsOf(source).filter((s) => s.includes('three'))).toEqual([]);
  });

  it('samples the footway, because for a walker that is a decision', () => {
    // The asymmetry with traffic is deliberate and it is worth being precise
    // about, because "the simulation holds no geometry" would be the tidier rule
    // and it would be false here.
    //
    // A car is on exactly one lane and changes lane by a manoeuvre the
    // simulation itself draws, so where it *is* follows from four numbers and
    // nothing reads the position back. A walker steps off a footway onto a
    // crossing and onto a different footway at an angle, and the handover is
    // done in world space: `transfer` takes the point they had reached and
    // `reanchor` turns it back into a distance and an offset on the path they
    // landed on. That answer decides where they walk next, so the sampling is
    // upstream of a decision and not downstream of one.
    //
    // Which does not mean it has to stay that way. The equivalent of the seat
    // table would be baked frame changes at each handover — for each pair of
    // paths that meet, the rotation and offset between them — and then a
    // transfer is arithmetic on two scalars like a lane change is. That is a
    // real piece of work in the bake rather than a rename, so it is written
    // down here as the shape of the fix rather than done badly.
    const file = join(SRC, 'pedestrians', 'Pedestrians.ts');
    expect(withoutComments(read(file)).includes('sampleWalk')).toBe(true);
    // It reads the shape through the contract's own function, though, and never
    // walks the arrays itself — that much is the same rule traffic keeps.
    expect(hits([file], /\.points\b|\.distances\b/)).toEqual([]);
  });

  it('states the same signal cycle the lane contract does', async () => {
    // The two contracts each carry their own copy of the clock, because the
    // alternative is a third package that both depend on for twenty lines of
    // arithmetic — which is the dependency they exist to avoid. Duplication is
    // only safe if something checks it, and a crossing that says walk while the
    // traffic beside it says go is the worst bug either package could have.
    const lanes = await import('../../../src/vendor/roads/lanenet/LaneNetwork');
    const walk = await import('../../../src/vendor/roads/walknet/WalkNetwork');

    expect(walk.SIGNAL_GREEN).toBe(lanes.SIGNAL_GREEN);
    expect(walk.SIGNAL_AMBER).toBe(lanes.SIGNAL_AMBER);
    expect(walk.SIGNAL_ALL_RED).toBe(lanes.SIGNAL_ALL_RED);
    expect(walk.SIGNAL_STAGE).toBe(lanes.SIGNAL_STAGE);

    // And agree instant by instant, across a whole cycle of every group count
    // a junction here can have — at every stage length, not just the shortest.
    // Stage is per node now, so a clock that only matched at the default would
    // be a clock that matched nowhere the demo actually runs.
    for (const stage of [walk.SIGNAL_STAGE, 14, 16.9, 19.8, 30]) {
      expect(walk.greenTicksIn(stage)).toBe(lanes.greenTicksIn(stage));
      for (let groups = 1; groups <= 5; groups++) {
        for (let t = 0; t < stage * groups; t += 0.1) {
          for (let g = 0; g < groups; g++) {
            expect(
              walk.signalAspect(t, g, walk.evenStages(groups, stage)),
              `stage=${stage} t=${t.toFixed(1)} g=${g}/${groups}`,
            ).toBe(lanes.signalAspect(t, g, lanes.evenStages(groups, stage)));
          }
        }
      }
    }
  });

  it('sizes every junction the same way in both bakes', async () => {
    // The third fact the two have to share, after the crossing names and the
    // signal groups: how long a stage runs for. Both read it from
    // `crossingStageTicks`, so this is really asserting that neither bake has
    // quietly started deriving its own — which would not show up as anything
    // but pedestrians and traffic disagreeing about when the red is over.
    const network = new RoadNetwork();
    buildDemoScene(network);
    const lanes = bakeOf(network, { turnPockets: true });
    const walk = walkOf(network, { turnPockets: true });

    const byId = new Map(walk.nodes.map((n) => [n.id, n]));
    let signalised = 0;
    for (const node of lanes.nodes) {
      const other = byId.get(node.id);
      expect(other, node.id).toBeDefined();
      expect(other!.groups, node.id).toBe(node.groups);
      expect(other!.stages, node.id).toEqual(node.stages);
      if (node.groups > 0) signalised += 1;
    }
    expect(signalised, 'no signalised junction to compare').toBeGreaterThan(2);
  });
});

describe('the shared channel', () => {
  it('imports nothing at all, like the contracts it sits beside', () => {
    const source = read(join(SRC, 'conflict', 'Occupancy.ts'));
    expect(importsOf(source)).toEqual([]);
  });

  it('carries names, and nothing either simulation could model with', () => {
    // The tell that this has stopped being a channel and started being a shared
    // model. Naming the two owners is fine and necessary — that is what a set of
    // strings is for. Carrying a speed, a length or a position is not: at that
    // point the two simulations are one and should be merged honestly instead
    // of pretending through a widening interface.
    const source = read(join(SRC, 'conflict', 'Occupancy.ts')).toLowerCase();
    const body = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    for (const word of ['speed', 'length', 'width', 'velocity', 'lane', 'footway', 'signal']) {
      expect(body.includes(word), `Occupancy mentions "${word}" outside a comment`).toBe(false);
    }
  });
});

describe('the two simulations', () => {
  it('never import each other', () => {
    for (const [mine, theirs] of [
      ['traffic', 'pedestrians'],
      ['pedestrians', 'traffic'],
    ]) {
      for (const file of filesUnder(join(SRC, mine))) {
        for (const specifier of importsOf(read(file))) {
          expect(specifier.includes(`${theirs}/`), `${file} imports ${specifier}`).toBe(false);
        }
      }
    }
  });

  it('do not reach for the contract the other one consumes', () => {
    // Pedestrians reading the lane network would be the subtle version of the
    // same mistake: no import of the traffic package, but a dependency on the
    // shape of the thing it consumes.
    for (const file of filesUnder(join(SRC, 'pedestrians'))) {
      for (const specifier of importsOf(read(file))) {
        expect(specifier.includes('lanenet'), `${file} imports ${specifier}`).toBe(false);
      }
    }
    for (const file of filesUnder(join(SRC, 'traffic'))) {
      for (const specifier of importsOf(read(file))) {
        expect(specifier.includes('walknet'), `${file} imports ${specifier}`).toBe(false);
      }
    }
  });
});

describe('the road system', () => {
  it('never imports the traffic system', () => {
    // Except the application itself, whose job is to hold one in each hand. The
    // settings panel is the case this rule is really for: wiring a traffic
    // toggle into it by importing the simulation would have been the obvious
    // thing to do, and it would have welded the two packages together through
    // the road system's UI. It takes plain callbacks instead.
    //
    // By *directory*, not by file name. It used to name four modules, which meant
    // a fifth added to either package was unguarded — and one duly was: the props
    // file that draws the cones reached into `traffic/Events` and this test said
    // nothing. So the rule is the whole directory and the exception is written
    // down, which is the arrangement where adding a file cannot quietly widen it.
    const allowed = new Set([
      // Draws a cone where an obstacle is, so it reads the type that says where
      // the obstacles are. It draws only, and the direction is asserted below —
      // the traffic package does not know it exists. The alternative is the host
      // converting `Conditions` into a second shape with the same fields, which
      // satisfies the rule and has to be kept in step by hand.
      'props/Obstacles.ts',
    ]);

    const files = filesUnder(SRC)
      .filter((f) => !f.includes(`${'/'}traffic${'/'}`))
      .filter((f) => !f.includes(`${'/'}pedestrians${'/'}`))
      .filter((f) => f !== join(SRC, 'main.ts'))
      .filter((f) => !allowed.has(f.slice(SRC.length + 1)));

    for (const file of files) {
      for (const specifier of importsOf(read(file))) {
        for (const banned of ['traffic/', 'pedestrians/']) {
          expect(specifier.includes(banned), `${file} imports ${specifier}`).toBe(false);
        }
      }
    }
  });

  it('is not depended on by the simulations it draws for', () => {
    // The other direction, and the one that matters for the exemption above: a
    // props file reading a type is a reader, and a reader is only harmless while
    // nothing reads back. Neither simulation may mention the road system at all,
    // which is already true and is what makes `props/Obstacles.ts` a drawing of
    // the traffic rather than a part of it.
    const files = [...filesUnder(join(SRC, 'traffic')), ...filesUnder(join(SRC, 'pedestrians'))];
    for (const file of files) {
      for (const specifier of importsOf(read(file))) {
        if (!specifier.startsWith('.')) continue;
        for (const banned of ['props/', 'graph/', 'mesh/', 'model/', 'editor/', 'render/', 'demo/']) {
          expect(specifier.includes(banned), `${file} imports ${specifier}`).toBe(false);
        }
      }
    }
  });

  it('reaches for the contract only where it has a reason to', () => {
    // The road system is allowed to depend on the contract — it produces one —
    // but that is a licence worth spending deliberately. Everything upstream
    // describes roads in the road system's own terms; these three describe them
    // in the contract's, each for a reason worth writing down:
    const allowed = new Set([
      // Produce the networks. These are the seams.
      'lanenet/bake.ts',
      'walknet/bake.ts',
      // Reads the signal cycle, so the heads and the traffic share one clock.
      'props/TrafficControl.ts',
      // The same licence, for the other audience: the crossing heads show what
      // `walkSignal` says, so the figure and the walkers under it cannot
      // disagree. Both of these draw and decide nothing.
      'props/CrossingSignals.ts',
      // Sizes the cycle to the widest crossing, which needs the walk contract's
      // clearance pace to do. It is the road system deciding how its own
      // junctions are timed and then telling both bakes the same answer — the
      // alternative is each working it out, which is the drift the duplicated
      // clock below exists to catch and this avoids having to catch.
      'graph/crossings.ts',
      // Draws a cone where an event put an obstacle, which needs the centreline
      // to know where that is. Same licence as the two signal-head files: it
      // draws, and it decides nothing.
      'props/Obstacles.ts',
      // Wires the three packages together, which is the application's job.
      'main.ts',
    ]);

    const offenders = filesUnder(SRC)
      .filter((f) => !f.includes(`${'/'}traffic${'/'}`))
      .filter((f) => !f.includes(`${'/'}pedestrians${'/'}`))
      .filter((file) =>
        importsOf(read(file)).some((s) => s.includes('lanenet/') || s.includes('walknet/')),
      )
      .map((file) => file.slice(SRC.length + 1))
      .filter((name) => !allowed.has(name));

    expect(offenders).toEqual([]);
  });
});
