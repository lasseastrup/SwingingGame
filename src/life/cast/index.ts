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
import { BYSTANDER_MODELS } from './parts/bystanders';
import { CAT, cat } from './parts/cat';
import { COW, cow } from './parts/cow';
import { LEGS, Strider } from './parts/legs';
import { MAYOR, MAYOR_BARE, mayor } from './parts/mayor';
import { Moon, Quarry } from './parts/moon';
import { MOON_ARMS, MOON_ZS } from './parts/moon/arms';
import { NANA, NANA_KNITTING, nana } from './parts/nana';
import { NORM, NORM_OPEN, norm } from './parts/norm';
import { OLIVE, olive } from './parts/olive';
import { PERIGEE, perigee } from './parts/perigee';
import { PIP, pip } from './parts/pip';
import { Player, type Part } from './player';
import { Troupe, type ModelSource } from './troupe';
import { hypot } from './puppet/hypot';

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
const TRUNK: ModelSource[] = [...MARKS, PIP, NORM, MAYOR, OLIVE, PERIGEE, BO, PERSON, CAT, COW, LEGS, NANA, ...BYSTANDER_MODELS, NORM_OPEN, MAYOR_BARE, NANA_KNITTING, MOON_ZS, MOON_ARMS];

/** Metres from the camera, with a lens as one drives with: full detail; a shadow; at all. */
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
  const quarry = new Quarry();
  root.add(quarry.sample);
  const players = new Set<Player>();
  let count = 0;

  function partOf(who: CastId, o: ActorOptions): Part {
    if (who === 'legs') return new Strider(o, troupe);
    if (who === 'moon') return new Moon(o, troupe, quarry);
    const beast = BEASTS[who];
    if (beast) return new Beast(beast(o), troupe);
    return new Human((PEOPLE[who] ?? anybody)(o), troupe);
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
    const { zoom } = troupe.materials;
    const c = f.camera;
    const w = f.cameraForward;
    for (const p of players) {
      p.update(dt, f);
      if (!p.visible) continue;
      const s = p.stand;
      const half = p.part.tall * 0.5;
      const x = s.x + s.ux * half - c.x, y = s.y + s.uy * half - c.y, z = s.z + s.uz * half - c.z;
      const d = hypot(x, y, z);
      if (p.part.afloat) {
        // As large as it is, it is seen from anywhere, and from standing on it.
        p.part.show(p, troupe, d < p.part.tall * 7, false, true);
        continue;
      }
      if (d > FAR) continue;
      // Behind the camera only the shadow is of any interest.
      const lit = d < p.part.tall * 2.5 + 4 || x * w.x + y * w.y + z * w.z > d * 0.25;
      p.part.show(p, troupe, d / zoom < NEAR, d / zoom < SHADOW, lit);
    }
    for (const p of players) (p.badge as Badge).update(dt, p, f);
    // The Moon's ground comes last: whoever is on their way there takes a while.
    if (!troupe.end()) quarry.dig(2);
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
      quarry.dispose();
      troupe.dispose();
    },
  };
}

