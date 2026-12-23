/**
 * The named cast (contracts/story.ts, VISION §4): Pip, Nana, the Mayor and everybody else with a
 * part, standing in the city as actors the story directs.
 *
 * An actor is a `Player` (player.ts: where it is, where it is going, what it was told) with a `Part`
 * (what it is made of and how it moves; parts/). The `Troupe` draws them all from shared textures.
 */
import { Object3D } from 'three';
import type { LifeContext, LifeFocus } from '../../contracts/life';
import type { Actor, ActorOptions, CastId, CastSystem } from '../../contracts/story';
import { Beast, type Creature } from './beast';
import { Floor } from './floor';
import { Human, type Style } from './human';
import { Badge, MARKS } from './marks';
import { PERSON, anybody } from './parts/anybody';
import { BO, bo } from './parts/bo';
import { CAT, cat } from './parts/cat';
import { COW, cow } from './parts/cow';
import { LEGS, Strider } from './parts/legs';
import { MAYOR, MAYOR_BARE, mayor } from './parts/mayor';
import { NANA, NANA_KNITTING, nana } from './parts/nana';
import { NORM, NORM_OPEN, norm } from './parts/norm';
import { OLIVE, olive } from './parts/olive';
import { PERIGEE, perigee } from './parts/perigee';
import { PIP, pip } from './parts/pip';
import { Player, type Part } from './player';
import { Troupe, type ModelSource } from './troupe';

/** Everybody who is built like a person. */
const PEOPLE: Partial<Record<CastId, (o: ActorOptions) => Style>> = {
  person: anybody,
  pip,
  nana,
  mayor,
  norm,
  perigee,
  olive,
  bo,
};

/** Everybody who goes on four legs. */
const BEASTS: Partial<Record<CastId, (o: ActorOptions) => Creature>> = { cat, cow };

/** What to sew while nobody is waiting, the ones that are needed first first. */
const TRUNK: ModelSource[] = [...MARKS, PIP, NORM, MAYOR, OLIVE, PERIGEE, BO, PERSON, CAT, COW, LEGS, NANA, NORM_OPEN, MAYOR_BARE, NANA_KNITTING];

/** Metres from the camera: full detail; a shadow; at all. */
const NEAR = 34;
const SHADOW = 70;
const FAR = 520;

export interface Cast extends CastSystem {
  /** For the sandbox and the budgets. */
  readonly troupe: Troupe;
  readonly players: ReadonlySet<Player>;
}

export function createCast(ctx: LifeContext): Cast {
  const floor = new Floor(ctx);
  const troupe = new Troupe(TRUNK);
  const { root } = troupe;
  const players = new Set<Player>();
  let count = 0;

  function partOf(who: CastId, o: ActorOptions): Part {
    if (who === 'legs') return new Strider(o, troupe);
    const beast = BEASTS[who];
    if (beast) return new Beast(beast(o), troupe);
    const style = PEOPLE[who] ?? anybody;
    return new Human(style({ seed: STANDINS[who], ...o }), troupe);
  }

  // The story keeps these without the system they belong to: no `this` anywhere.
  function create(who: CastId, o: ActorOptions = {}): Actor {
    const node = new Object3D();
    node.name = `actor-${who}`;
    root.add(node);
    count++;
    const p = new Player(who, o, node, partOf(who, o), floor, new Badge(troupe, (count * 0.618) % 1));
    // Not two of them in step.
    p.cue.seed = ((o.seed ?? count) * 0.6180339887 + 0.31) % 1;
    p.cue.clock = p.cue.seed * 20;
    players.add(p);
    return p;
  }

  function remove(actor: Actor): void {
    const p = actor as Player;
    if (!players.delete(p)) return;
    p.part.release(troupe);
    (p.badge as Badge).release();
    p.root.removeFromParent();
  }

  function update(dt: number, f: LifeFocus): void {
    const studio = troupe.materials.uniforms.uStudio.value;
    // As for the crowd: faces stay readable in a dark street.
    studio.x = 0.55 + 0.7 * f.night;
    studio.y = 0.85 + 0.45 * f.night;
    troupe.begin();
    const c = f.camera;
    const w = f.cameraForward;
    for (const p of players) {
      p.update(dt, f);
      if (!p.visible) continue;
      const s = p.stand;
      const half = p.part.tall * 0.5;
      const x = s.x + s.ux * half - c.x, y = s.y + s.uy * half - c.y, z = s.z + s.uz * half - c.z;
      const d = Math.hypot(x, y, z);
      if (d > FAR) continue;
      // Behind the camera only the shadow is of any interest.
      const lit = d < p.part.tall * 2.5 + 4 || x * w.x + y * w.y + z * w.z > d * 0.25;
      p.part.show(p, troupe, d < NEAR, d < SHADOW, lit);
    }
    for (const p of players) (p.badge as Badge).update(dt, p, f);
    troupe.end();
  }

  return {
    root,
    troupe,
    players,
    create,
    remove,
    update,
    dispose() {
      for (const p of [...players]) remove(p);
      troupe.dispose();
    },
  };
}

/** Until somebody has a body of their own, somebody else stands in. */
const STANDINS: Record<CastId, number> = { pip: 5, nana: 9, mayor: 21, norm: 33, perigee: 17, legs: 12, olive: 25, bo: 29, cat: 2, cow: 3, moon: 1, person: 1 };
