/** The named cast (contracts/story.ts, VISION §4). Placeholder: a peg where each of them will stand. */
import { CylinderGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import type { LifeContext } from '../../contracts/life';
import type { Actor, CastId, CastSystem } from '../../contracts/story';
import type { Vec3 } from '../../contracts/world';

export function createCast(_ctx: LifeContext): CastSystem {
  const root = new Group();
  const geometry = new CylinderGeometry(0.3, 0.4, 1.6, 12).translate(0, 0.8, 0);
  const material = new MeshBasicMaterial({ color: 0xff5fa2 });
  const actors = new Set<Actor>();
  const up = new Vector3();
  const side = new Vector3();
  const m = new Matrix4();

  function create(who: CastId): Actor {
    const node = new Group();
    node.add(new Mesh(geometry, material));
    root.add(node);
    const feet = new Vector3();
    const ahead = new Vector3(0, 0, 1);
    const pose = () => {
      up.copy(feet).normalize();
      side.crossVectors(up, ahead).normalize();
      node.quaternion.setFromRotationMatrix(m.makeBasis(side, up, new Vector3().crossVectors(side, up)));
      node.position.copy(feet);
    };
    const at = (h: number, out: Vec3): Vec3 => {
      up.copy(feet).normalize();
      out.x = feet.x + up.x * h;
      out.y = feet.y + up.y * h;
      out.z = feet.z + up.z * h;
      return out;
    };
    const actor: Actor = {
      who,
      root: node,
      arrived: true,
      visible: true,
      place(p, h) {
        feet.set(p.x, p.y, p.z);
        ahead.set(h.x, h.y, h.z);
        pose();
      },
      goTo(t) {
        feet.set(t.x, t.y, t.z);
        pose();
      },
      face() {},
      play() {},
      mouth() {},
      mark() {},
      palm: (out) => at(1.7, out),
      head: (out) => at(1.6, out),
      position: (out) => at(0, out),
    };
    actors.add(actor);
    return actor;
  }

  return {
    root,
    create,
    remove(a) {
      a.root.removeFromParent();
      actors.delete(a);
    },
    update() {
      for (const a of actors) a.root.visible = a.visible;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      actors.clear();
    },
  };
}
