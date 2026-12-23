/** A map for the workbench: the real city's streets, and pins where the play layer might have put them. */
import type { MapPin, MapView } from '../../contracts/meta';
import type { CityLayout } from '../../contracts/city';
import { Rng } from '../../core/rng';
import { CHALLENGES } from '../../modes/challenges';
import { generateCityLayout } from '../../world/layout';

const MISSIONS: readonly [id: string, title: string][] = [
  ['arms', 'CAR WITH ARMS?'],
  ['pizza', 'CAR WITH PIZZA?'],
  ['hat', 'CAR WITH HAT?'],
  ['ticket', 'CAR WITH TICKET?'],
  ['legs', 'CAR WITH LEGS?'],
  ['cow', 'CAR WITH COW?'],
  ['disguise', 'CAR WITH DISGUISE?'],
  ['friends', 'CAR WITH FRIENDS?'],
  ['moon', 'CAR WITH MOON?'],
  ['nana', 'CAR WITH NANA?'],
];
const TAGS = ['Left glove. Magician’s assistant. Vanished once too often.', 'Left glove. Slightly damp.', 'Left glove. Was waving to the crane driver. The crane driver was waving back.', 'Left glove. The cows say it is not theirs.'];

const layouts = new Map<number, CityLayout>();

/** With so many missions answered and so many gloves found. */
export function fakeMap(done = 3, gloves = 5, seed = 1): MapView {
  let layout = layouts.get(seed);
  if (!layout) layouts.set(seed, (layout = generateCityLayout(seed)));
  const rng = new Rng(77);
  const somewhere = (): { x: number; z: number } => {
    const s = rng.pick(layout.streets.filter((r) => r.role === 'street'));
    const [x, z] = s.points[Math.floor(s.points.length / 2)];
    return { x, z };
  };
  const pins: MapPin[] = [];
  MISSIONS.forEach(([id, label], i) => {
    const at = somewhere();
    if (i > done) return;
    pins.push({ id: `mission:${id}`, kind: i < done ? 'replay' : 'mission', ...at, label, sub: i < done ? 'Again?' : 'Somebody has a question.', done: i < done });
  });
  CHALLENGES.forEach((c, i) => pins.push({ id: `course:${c.id}`, kind: 'course', ...somewhere(), label: c.name, sub: i < 2 ? 'Best medal: gold' : c.description, done: i < 2, locked: i === CHALLENGES.length - 1 }));
  for (let i = 0; i < gloves; i++) pins.push({ id: `glove:${i}`, kind: 'glove', ...somewhere(), label: `Lost glove no. ${i * 3 + 1}`, sub: TAGS[i % TAGS.length], done: true });
  const mark = (kind: 'needle' | 'crane' | 'waterTower', label: string, sub: string) => {
    const l = layout.lots.find((q) => q.landmark === kind);
    if (l) pins.push({ id: `landmark:${kind}`, kind: 'landmark', x: l.outline[0][0], z: l.outline[0][1], label, sub });
  };
  mark('needle', 'The Needle', 'You cannot miss it. Several have.');
  mark('crane', 'The Crane', 'Temporary, since before anybody can remember.');
  mark('waterTower', 'The Water Tower', 'Full.');
  return { layout, hero: { x: 96, z: 92, heading: -0.7 }, pins };
}
