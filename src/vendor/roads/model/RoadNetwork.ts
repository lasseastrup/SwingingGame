import { Vector3 } from 'three';
import { Emitter } from '../core/events';
import { reserveUid, resetUids } from '../core/uid';
import { RoadSpline, type RoadSplineJSON } from './RoadSpline';
import { SectionList, type ProfileSpan } from './ProfileSpan';
import { CrossingList, type RoadCrossing } from './RoadCrossing';
import { DEFAULT_PROFILE, defaultProfileLibrary, type Profile } from './Profile';

export interface ResolutionSettings {
  /**
   * Longest chord the sweep will emit, in metres. Straight roads are sampled
   * at exactly this spacing.
   */
  maxSegmentLength: number;
  /**
   * Largest heading change allowed between consecutive samples, in degrees.
   * This is what densifies curves; a subdivision count could not.
   */
  maxAngleDeg: number;
}

export interface JunctionSettings {
  /** Kerb radius at intersection corners, in metres. */
  cornerRadius: number;
  /** Extra breathing room added to every computed arm trim. */
  clearance: number;
  crosswalks: boolean;
  stopLines: boolean;
}

export interface NetworkSettings {
  /** Drives lane order, marking colour, arrow direction and signal placement. */
  drivingSide: 'left' | 'right';
  resolution: ResolutionSettings;
  junction: JunctionSettings;
  /**
   * Vertical gap above which two splines that cross in plan are treated as an
   * overpass rather than an intersection.
   */
  overpassClearance: number;
  /** Endpoint snap radius in the editor, in metres. */
  snapDistance: number;
  groundY: number;
  /**
   * How round the outside of a corner is, from 0 for square to 1 for the curve itself.
   *
   * Only a bend too tight for its cross-section to follow has a corner at all — see `squareOff` —
   * so on any road drawn with radii a car could take, this changes nothing.
   */
  bendRoundness: number;
  /**
   * Whether a median stops the turns that would cross it, for nodes that have
   * not said otherwise. Default **off**.
   *
   * A median is a kerb, and a kerb is not something a car drives over: on a
   * divided road the movements crossing it do not exist, which is why a filling
   * station on a dual carriageway is right-in and right-out. So the rule is
   * right, and the default is off anyway — switching it on across a network
   * built without it removes movements wholesale, and what follows is not only
   * the turns: junctions with fewer conflicting movements stop qualifying for
   * signals, which takes their pedestrian phases with them. Measured on the
   * demo, whose boulevard is divided, that halved the signalised crossings.
   *
   * So it is opted into a node at a time — see `medianBlocksTurnsAt` — until
   * that ripple is understood well enough to make it the default, which is then
   * a change to this line.
   */
  medianBlocksTurns: boolean;
}

export function defaultSettings(): NetworkSettings {
  return {
    drivingSide: 'right',
    resolution: { maxSegmentLength: 4, maxAngleDeg: 4 },
    junction: { cornerRadius: 6, clearance: 1.0, crosswalks: true, stopLines: true },
    overpassClearance: 4.5,
    snapDistance: 6,
    groundY: 0,
    bendRoundness: 1,
    medianBlocksTurns: false,
  };
}

export interface NetworkJSON {
  version: 1;
  settings: NetworkSettings;
  profiles: Profile[];
  splines: RoadSplineJSON[];
  sections: { splineId: string; spans: ProfileSpan[] }[];
  /** Absent in files written before crossings could be placed by hand. */
  crossings?: { splineId: string; list: RoadCrossing[] }[];
}

// A type alias, not an interface: interfaces have no implicit index signature,
// so they fail the emitter's `Record<string, unknown>` constraint.
type NetworkEvents = {
  /** A spline's geometry changed. `draft` marks an in-progress drag. */
  splineChanged: { splineId: string; draft: boolean };
  /** Splines were added or removed — topology may have changed wholesale. */
  structureChanged: void;
  /** Sections or profiles changed; geometry is unaffected but surfacing is. */
  sectionsChanged: { splineId: string | null };
  settingsChanged: void;
};

/**
 * The document: every spline the user has drawn, the profile library, which
 * profile applies where, and the global settings.
 *
 * This is the authoring layer. It knows nothing about junctions or meshes —
 * those are derived from it by `graph/` and `mesh/`, which listen to the events
 * emitted here.
 */
export class RoadNetwork {
  readonly events = new Emitter<NetworkEvents>();
  readonly splines = new Map<string, RoadSpline>();
  readonly profiles = new Map<string, Profile>();
  readonly sections = new Map<string, SectionList>();
  /** Pedestrian crossings placed along a road, away from any junction. */
  readonly crossings = new Map<string, CrossingList>();
  settings: NetworkSettings = defaultSettings();

  /** Length at last rebuild, so section boundaries can be kept anchored. */
  private lastLength = new Map<string, number>();

  constructor() {
    for (const p of defaultProfileLibrary()) this.profiles.set(p.id, p);
  }

  get defaultProfileId(): string {
    return this.profiles.keys().next().value as string;
  }

  profile(id: string): Profile {
    return this.profiles.get(id) ?? (this.profiles.values().next().value as Profile);
  }

  /** Profile in force at a point on a spline. */
  profileAt(splineId: string, u: number): Profile {
    const list = this.sections.get(splineId);
    if (!list) return this.profile(this.defaultProfileId);
    return this.profile(list.spanAt(u).profileId);
  }

  sectionList(splineId: string): SectionList {
    let list = this.sections.get(splineId);
    if (!list) {
      list = new SectionList(this.defaultProfileId);
      this.sections.set(splineId, list);
    }
    return list;
  }

  crossingList(splineId: string): CrossingList {
    let list = this.crossings.get(splineId);
    if (!list) {
      list = new CrossingList();
      this.crossings.set(splineId, list);
    }
    return list;
  }

  // -------------------------------------------------------------------------
  // Mutation
  // -------------------------------------------------------------------------

  addSpline(points: Vector3[] = [], name?: string): RoadSpline {
    const spline = new RoadSpline(undefined, name);
    for (const p of points) spline.addPoint(p);
    this.splines.set(spline.id, spline);
    this.sections.set(spline.id, new SectionList(this.defaultProfileId));
    this.crossings.set(spline.id, new CrossingList());
    this.lastLength.set(spline.id, spline.length);
    this.events.emit('structureChanged', undefined);
    return spline;
  }

  removeSpline(id: string): boolean {
    if (!this.splines.delete(id)) return false;
    this.sections.delete(id);
    this.crossings.delete(id);
    this.lastLength.delete(id);
    this.events.emit('structureChanged', undefined);
    return true;
  }

  /**
   * Re-derive a spline's curves after an edit and notify listeners.
   *
   * Also re-anchors section boundaries: they live in `u`, but the edit may have
   * changed the spline's length, which would otherwise drag every boundary
   * along the road behind the user's back.
   */
  touchSpline(id: string, draft = false): void {
    const spline = this.splines.get(id);
    if (!spline) return;

    const before = this.lastLength.get(id) ?? spline.length;
    spline.rebuild();
    const after = spline.length;
    if (Math.abs(after - before) > 1e-6) {
      this.sections.get(id)?.rescale(before, after);
      this.crossings.get(id)?.rescale(before, after);
    }
    this.lastLength.set(id, after);
    this.events.emit('splineChanged', { splineId: id, draft });
  }

  /**
   * Change some settings, keeping the objects the UI is bound to.
   *
   * In place rather than replacing, and the nested records too. The panel hands
   * `settings.junction` straight to lil-gui, which keeps the reference — so a
   * patch that swapped the object left the corner-radius slider editing a record
   * nothing reads, showing 6 m while the network built at 1 m and doing nothing
   * when dragged. Only `File → Load` reached it until a scene arrived that sets
   * its own junction sizing on the way in.
   */
  updateSettings(patch: Partial<NetworkSettings>): void {
    const { resolution, junction, ...rest } = patch;
    Object.assign(this.settings, rest);
    if (resolution) Object.assign(this.settings.resolution, resolution);
    if (junction) Object.assign(this.settings.junction, junction);
    this.events.emit('settingsChanged', undefined);
  }

  updateProfile(id: string, patch: Partial<Profile>): void {
    const existing = this.profiles.get(id);
    if (!existing) return;
    this.profiles.set(id, { ...existing, ...patch, id });
    this.events.emit('sectionsChanged', { splineId: null });
  }

  addProfile(p: Profile): void {
    this.profiles.set(p.id, p);
    this.events.emit('sectionsChanged', { splineId: null });
  }

  notifySections(splineId: string | null): void {
    this.events.emit('sectionsChanged', { splineId });
  }

  clear(): void {
    this.splines.clear();
    this.sections.clear();
    this.crossings.clear();
    this.lastLength.clear();
    this.events.emit('structureChanged', undefined);
  }

  // -------------------------------------------------------------------------
  // Serialisation
  // -------------------------------------------------------------------------

  toJSON(): NetworkJSON {
    return {
      version: 1,
      settings: this.settings,
      profiles: [...this.profiles.values()],
      splines: [...this.splines.values()].map((s) => s.serialize()),
      sections: [...this.sections.entries()].map(([splineId, list]) => ({
        splineId,
        spans: list.spans.map((s) => ({ ...s })),
      })),
      crossings: [...this.crossings.entries()]
        .filter(([, list]) => list.length > 0)
        .map(([splineId, list]) => ({
          splineId,
          list: list.crossings.map((c) => ({ ...c })),
        })),
    };
  }

  loadJSON(json: NetworkJSON): void {
    resetUids();
    this.splines.clear();
    this.sections.clear();
    this.crossings.clear();
    this.profiles.clear();
    this.lastLength.clear();

    this.settings = { ...defaultSettings(), ...json.settings };
    for (const p of json.profiles) {
      reserveUid(p.id);
      // Over the defaults, so a save written before a field existed loads as a
      // road rather than as one with an undefined width or an undefined speed
      // limit. Profiles are the one part of a document that has grown fields.
      //
      // Spelled with the identity first because `makeProfile` builds them that
      // way, and a save is compared as text in more than one place: putting the
      // keys back in a different order would be a document that no longer
      // round-trips, over a change that altered no value.
      const { id, name, ...rest } = p;
      this.profiles.set(id, { id, name, ...DEFAULT_PROFILE, ...rest });
    }
    if (this.profiles.size === 0) {
      for (const p of defaultProfileLibrary()) this.profiles.set(p.id, p);
    }

    for (const sj of json.splines) {
      const spline = RoadSpline.fromJSON(sj);
      this.splines.set(spline.id, spline);
      this.lastLength.set(spline.id, spline.length);
    }
    for (const entry of json.sections) {
      for (const s of entry.spans) reserveUid(s.id);
      this.sections.set(entry.splineId, new SectionList(this.defaultProfileId, entry.spans));
    }
    for (const entry of json.crossings ?? []) {
      for (const c of entry.list) reserveUid(c.id);
      this.crossings.set(entry.splineId, new CrossingList(entry.list));
    }
    for (const id of this.splines.keys()) {
      if (!this.sections.has(id)) this.sections.set(id, new SectionList(this.defaultProfileId));
      if (!this.crossings.has(id)) this.crossings.set(id, new CrossingList());
    }

    this.events.emit('structureChanged', undefined);
  }
}
