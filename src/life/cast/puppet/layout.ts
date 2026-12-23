/**
 * How a puppet is laid out in its textures: one row per puppet.
 *
 * Everybody in the city, the crowd and the named cast, is a puppet: a handful of rigid nodes
 * (hips, head, hands, shoes…) and rubber hoses between them. The CPU works out where the nodes and
 * the hoses' control points are (rig.ts, about a microsecond each), writes them into one row of the
 * *pose* texture, and the vertex shader does all the bending. What a puppet looks like (colours,
 * build, prints, which hair) is written once into its row of the *look* texture. So a crowd is a
 * handful of instanced draws whose only per-instance attribute is a row number, and the palm of a
 * raised hand is known exactly on the CPU, because it is computed there.
 *
 * Body space is x = the puppet's left, y = up, z = the way it faces, in metres of a grown-up.
 */

// ---------------------------------------------------------------------------------------------
// The pose texture (rewritten every frame)

/** Texels (RGBA32F) per row of the pose texture. */
export const POSE_TEXELS = 80;
/** Three texels: the rows of the affine matrix from body space to the mesh's space. */
export const T_ROOT = 0;
/** Three texels a node: the rows of its affine matrix, node space to body space. */
export const T_NODES = 3;
export const NODE_COUNT = 14;
/** Four texels a hose: Bézier control points; w: radius scale at the root, at the tip, unused, unused. */
export const T_LIMBS = T_NODES + NODE_COUNT * 3; // 45
export const LIMB_COUNT = 6;
export const T_FACE = T_LIMBS + LIMB_COUNT * 4; // 69: four texels
export const T_HANDS = T_FACE + 4; // 73: two texels, left and right: spread, index curl, curl, thumb
export const T_SKIRT = T_HANDS + 2; // 75: sway x, sway z, flare, lift
export const T_MISC = T_SKIRT + 1; // 76: fill light, glow, spare, spare

export const NODE = {
  hips: 0,
  chest: 1,
  head: 2,
  handL: 3,
  handR: 4,
  footL: 5,
  footR: 6,
  /** Free nodes: hats that wobble, tails, things that are held. */
  a: 7,
  b: 8,
  c: 9,
  d: 10,
  e: 11,
  f: 12,
  g: 13,
} as const;

export const LIMB = { armL: 0, armR: 1, legL: 2, legR: 3, a: 4, b: 5 } as const;

// ---------------------------------------------------------------------------------------------
// The look texture (written when a puppet is cast in its part)

export const LOOK_TEXELS = 32;

/** Palette slots: texels 0–15 of the look row (rgb linear, a = gloss 0–1). */
export const INK = {
  skin: 0,
  top: 1,
  top2: 2,
  bottom: 3,
  bottom2: 4,
  shoe: 5,
  sole: 6,
  hair: 7,
  hat: 8,
  hat2: 9,
  prop: 10,
  prop2: 11,
  line: 12,
  mouth: 13,
  palm: 14,
  light: 15,
} as const;

/** The other look texels. */
export const LOOK = {
  /** Chest, belly, hip width factors; depth factor. */
  body: 16,
  /** Head width, height, depth factors; jaw (−1 pointed … 1 heavy). */
  head: 17,
  /** Arm radius, leg radius (m); sleeve length, trouser length (0–1 along the hose). */
  limbs: 18,
  /** Skirt: length below the waist (m), flare (m at the hem), which ink, how much of the front is open. */
  skirt: 19,
  /** Print on the top, its scale; print on the bottom, its scale. */
  prints: 20,
  /** Slot variants: hair, hat, held thing; sock length (0–1 up the hose from the ankle). */
  slots: 21,
  /** Eyes: size, spacing, height on the head, how much white (0 dots … 1 cartoon whites). */
  eyes: 22,
  /** Face paint: glasses (0 none, 1 round, 2 square, 3 dark), beard 0–1, freckles 0–1, lashes 0–1. */
  paint: 23,
  /** Sizes: hands, shoes, nose, ears. */
  sizes: 24,
  /** Cuffs: sleeve flare, trouser flare; belly forward (m); waist height (m). */
  cuts: 25,
  /** Sign: atlas column, row; how far up its node the middle of the card is (m). */
  sign: 26,
  /** Gap between the front teeth 0–1; how much of a slit the pupils are 0–1; brows: thickness, how dark. */
  odd: 27,
} as const;

/** Prints, painted by the fragment shader in the puppet's own clothes space. */
export const PRINT = {
  plain: 0,
  stripes: 1,
  pinstripe: 2,
  dots: 3,
  gingham: 4,
  dungarees: 5,
  jacket: 6,
  chevron: 7,
  heart: 8,
  hivis: 9,
  argyle: 10,
  flowers: 11,
  star: 12,
  apron: 13,
  yoke: 14,
  sash: 15,
  /** A cow's patches; its scale is where in the pattern this cow is. */
  patches: 16,
  /** A coupé: its glass, its trim and its doors. */
  coupe: 17,
  /** One broad band round the chest. */
  band: 18,
} as const;

/** What a vertex is (aPart.x): how the shader places it. */
export const KIND = {
  /** Rigid on a node, or blended between two: aPart = kind, node A, node B, weight of B. */
  node: 0,
  /** On a hose: aPart = kind, limb, zone (0 clothed, 1 bare), position along the zone. */
  hose: 1,
  /** From the wardrobe: aPart = kind, slot, index in the slot, level of detail. */
  slot: 2,
  /** A finger: aPart = kind, hand (0 left, 1 right), finger (0–2, 3 the thumb), unused. */
  finger: 3,
  /** The torso, shaped by the build: aPart = kind, half (0 shirt, 1 trousers), unused, unused. */
  torso: 4,
  /** The skirt or coat: aPart = kind, 0 outside / 1 lining, position down it (0–1), unused. */
  skirt: 5,
  /** The head, shaped by the build, with the face painted on: aPart = kind, 1 with a face. */
  head: 6,
} as const;

/** Rest measurements of a grown-up (body space, m). */
export const REST = {
  hipY: 0.42,
  /** The hem of the shirt. */
  waistY: 0.5,
  chestY: 0.62,
  neckY: 0.915,
  shoulderX: 0.142,
  shoulderY: 0.825,
  legX: 0.09,
  /** Centre of the head above the neck, and its half sizes. */
  headUp: 0.285,
  headW: 0.285,
  headH: 0.3,
  headD: 0.268,
  /** The whole height without hair. */
  height: 1.515,
} as const;
