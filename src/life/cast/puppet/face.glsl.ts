/**
 * The faces and the clothes, painted in the fragment shader.
 *
 * A face is a few signed distance functions in the head's own angular coordinates, so it is crisp
 * nose to nose and needs no texture: dot eyes that pop into cartoon whites when startled, lids,
 * brows, a mouth that opens, smiles and goes round, cheeks, freckles, lashes, painted beards and
 * glasses. The same code draws a bystander and the Mayor.
 *
 * Face row (four texels, see rig.ts FACE): 0 look x, y, upper lid, lower lid; 1 brow height, brow
 * angle (+ worried, − cross), brow lopsidedness, pop; 2 mouth open, curve, width, round;
 * 3 blush, teeth, tongue, dizzy.
 */
export const FACE_GLSL = /* glsl */ `
float ppEllipse(vec2 p, vec2 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 1e-4);
}
float ppSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0));
}
// How wide a pixel is on whatever is measured by x. Never nothing: over the end of a sleeve the way along
// the arm is the same from one pixel to the next, and what is divided by that, or asked to run smoothly from
// an edge to the same edge, is not a number (on some cards; others say black, or white).
float ppWide(float x) { return max(fwidth(x), 1e-5); }
// How far round from b towards a. Right in the middle, as at a fingertip, there is no such way, and the answer
// is not a number on some cards: it is b's way there.
float ppRound(float a, float b) { return atan(a, a == 0.0 && b == 0.0 ? 1.0 : b); }
float ppFill(float d, float aa) { return clamp(0.5 - d / max(aa, 1e-6), 0.0, 1.0); }

// Patches: a few big blots, no two cows' the same (k says which cow).
float ppPatches(vec3 r, float k) {
  vec3 q = r * 1.35 + k * vec3(7.13, 3.71, 5.17);
  float s = sin(q.x * 3.1 + 1.7 * sin(q.z * 2.3)) + sin(q.y * 3.7 + 1.9 * sin(q.x * 2.1 + 1.0)) + sin(q.z * 3.3 + 1.6 * sin(q.y * 2.7 + 2.0));
  return smoothstep(-1.0, 1.0, (s - 0.55) / max(length(vec2(dFdx(s), dFdy(s))) * 1.2, 0.02));
}

// One eye: p from its centre (angular head units), s = +1 for the puppet's left eye.
void ppEye(inout vec3 col, vec2 p, float s, float aa, vec4 eyes, vec4 f0, vec4 f1, vec4 f3, vec4 paint, float slit, vec3 lineInk, vec3 lidInk, vec3 whiteInk) {
  float pop = clamp(f1.w, 0.0, 1.0);
  float white = max(eyes.w, pop);
  float size = max(eyes.x, aa * 0.75);
  vec2 dotR = size * vec2(0.86, 1.18);
  vec2 ball = mix(dotR, size * vec2(1.72, 2.0) * (1.0 + 0.22 * pop), white);
  vec2 pupil = mix(dotR, size * vec2(1.12, 1.3) * mix(1.0, 0.46, pop), white);
  // A cat's: narrow until it is startled.
  pupil *= mix(vec2(1.0), vec2(0.30, 1.22), slit * (1.0 - 0.8 * pop));
  vec2 gaze = f0.xy * max(ball - pupil * 0.78, vec2(0.0));
  float dBall = ppEllipse(p, ball);
  float closed = clamp(f0.z, 0.0, 1.0);
  // The upper lid's edge, a flat curve that comes down; the lower lid pushes up in the middle.
  float k = p.x / ball.x;
  float upper = mix(ball.y * 1.08, -ball.y * 0.32, closed) - ball.y * 0.22 * k * k * (1.0 - closed) + ball.y * 0.28 * k * k * closed;
  // Lids take the brows' side: down at the outer ends when tender, at the inner ones when cross.
  float tilt = clamp(f1.y, -1.0, 1.0);
  upper -= ball.y * 0.34 * tilt * k * s * (1.0 - closed) * smoothstep(0.05, 0.4, closed + 0.35 * max(0.0, -tilt));
  float lower = mix(-ball.y * 1.15, ball.y * 0.34, clamp(f0.w, 0.0, 1.0)) - ball.y * 0.5 * k * k * clamp(f0.w, 0.0, 1.0);
  // A big eye closes all the way; of a dot, what shows under the lid is the lashes.
  lower = mix(lower, upper + aa, smoothstep(0.72, 0.97, closed) * white);
  float open = ppFill(p.y - upper, aa) * ppFill(lower - p.y, aa);
  float inBall = ppFill(dBall, aa);
  if (white > 0.02) {
    // A rim round the white keeps it readable on pale skin.
    col = mix(col, lineInk, ppFill(dBall - max(0.016, aa * 0.7), aa) * white * 0.9);
    col = mix(col, lidInk, inBall * white);
    col = mix(col, whiteInk, inBall * open * white);
  }
  float dPupil = ppEllipse(p - gaze, pupil);
  if (f3.w > 0.02) {
    // Dizzy: a spiral where the pupil was.
    float a = ppRound(p.y, p.x) * s;
    float r = length(p / ball);
    float spiral = abs(fract(r * 2.0 - a / 6.2832 + f3.w * 3.0) - 0.5) - 0.2;
    float on = ppFill(spiral * ball.y * 0.5, aa) * step(r, 1.0);
    col = mix(col, mix(whiteInk, lineInk, on), inBall);
  } else {
    float eye = ppFill(dPupil, aa) * mix(1.0, inBall, white) * open;
    col = mix(col, lineInk, eye);
    // Two highlights make it alive.
    vec2 h = p - gaze - pupil * vec2(-0.3, 0.36);
    float shine = ppFill(ppEllipse(h, pupil * mix(0.34, 0.4, pop)), aa) + 0.7 * ppFill(length(p - gaze - pupil * vec2(0.32, -0.42)) - pupil.x * 0.15, aa);
    col = mix(col, mix(whiteInk * 1.15, vec3(1.1), slit), eye * clamp(shine, 0.0, 1.0) * smoothstep(aa * 0.3, aa * 1.6, pupil.x * 0.5));
  }
  // The closing lid's edge.
  float lidLine = abs(p.y - upper) - max(0.013, aa * 0.5);
  col = mix(col, lineInk, ppFill(max(lidLine, abs(p.x) - ball.x * 1.02), aa) * smoothstep(0.12, 0.35, closed));
  if (paint.w > 0.02) {
    vec2 o = vec2(p.x * s, p.y);
    float top = min(ball.y * 0.86, upper);
    float l = ppSegment(o, vec2(ball.x * 0.72, top * 0.78), vec2(ball.x * 1.5, top + ball.y * 0.34));
    l = min(l, ppSegment(o, vec2(ball.x * 0.9, top * 0.45), vec2(ball.x * 1.68, top * 0.62 + ball.y * 0.06)));
    col = mix(col, lineInk, ppFill(l - max(0.012, aa * 0.4), aa) * paint.w);
  }
}

// q: the point on the unit head (x left, y up, z front).
vec3 ppFace(vec3 skin, vec3 q, int row) {
  vec2 f = vec2(atan(q.x, max(q.z, 1e-3)), asin(clamp(q.y, -1.0, 1.0)));
  float aa = clamp(length(fwidth(q)) * 1.05, 1e-3, 0.6);
  // (Its patches too, before the back of the head has gone: how soft their edges are goes by the pixels next door.)
  vec4 worn = PP_LOOK(row, 20);
  float patches = 0.0;
  if (abs(worn.x - 16.0) < 0.5) patches = ppPatches(q * vec3(0.9, 0.7, 0.9) + vec3(0.35, 0.2, 0.9), worn.y);
  if (q.z < -0.05) return skin;
  vec4 f0 = PP_POSE(row, PP_FACE), f1 = PP_POSE(row, PP_FACE + 1), f2 = PP_POSE(row, PP_FACE + 2), f3 = PP_POSE(row, PP_FACE + 3);
  vec4 eyes = PP_LOOK(row, 22), paint = PP_LOOK(row, 23), odd = PP_LOOK(row, 27);
  vec3 lineInk = PP_LOOK(row, 12).rgb, hair = PP_LOOK(row, 7).rgb, lip = PP_LOOK(row, 13).rgb, white = PP_LOOK(row, 15).rgb;
  if (abs(worn.x - 16.0) < 0.5) {
    // Patches on the face as well, but never right up to an eye: it would be lost.
    float clear = smoothstep(1.45, 1.6, length((vec2(abs(f.x), f.y) - eyes.yz) / (eyes.x * vec2(0.86, 1.18))));
    skin = mix(skin, PP_LOOK(row, 2).rgb, clear * patches);
  }
  vec3 col = skin;
  // Features slide a little with the look, as if the face were soft.
  vec2 g = f - f0.xy * vec2(0.05, 0.035);
  float seen = smoothstep(-0.05, 0.2, q.z);

  // Beard and stubble: the lower face in the hair's colour, clear of the mouth (over 1: a muzzle, which is not).
  if (paint.y > 0.02) {
    float edge = -0.16 - 0.10 * cos(g.x * 2.0) + (paint.y > 1.0 ? -1.0 : 0.22) * smoothstep(0.5, paint.y > 1.0 ? 1.45 : 1.1, abs(g.x));
    float mouthHole = ppEllipse(g - vec2(0.0, -0.36), vec2(0.17 * f2.z + 0.03, 0.085 + 0.2 * f2.x));
    float beard = ppFill(g.y - edge, aa) * (1.0 - ppFill(mouthHole, aa) * 0.85 * step(paint.y, 1.0));
    col = mix(col, hair, beard * min(1.0, paint.y));
  }
  // Cheeks.
  vec2 ck = vec2(abs(g.x) - 0.63, g.y + 0.245) / vec2(0.16, 0.105);
  float cheek = exp(-pow(dot(ck, ck), 1.5));
  col = mix(col, mix(col, lip, 0.62) * vec3(1.12, 0.9, 0.9), clamp(cheek * f3.x, 0.0, 0.85));
  if (paint.z > 0.02) {
    vec2 c = vec2(abs(g.x) - 0.48, g.y + 0.16);
    vec2 cell = floor(c / 0.085);
    vec2 r = fract(sin(vec2(dot(cell, vec2(12.9, 78.2)), dot(cell, vec2(39.3, 11.1)))) * 4375.5);
    float d = length(fract(c / 0.085) - 0.3 - 0.4 * r) * 0.085 - 0.012;
    col = mix(col, col * vec3(0.72, 0.5, 0.4), ppFill(d, aa) * step(abs(c.x), 0.2) * step(abs(c.y), 0.1) * paint.z);
  }

  vec2 e0 = vec2(eyes.y, eyes.z);
  vec3 lid = skin * 0.86;
  ppEye(col, g - e0, 1.0, aa, eyes, f0, f1, f3, paint, odd.y, lineInk, lid, white);
  ppEye(col, g - vec2(-e0.x, e0.y), -1.0, aa, eyes, f0, f1, f3, paint, odd.y, lineInk, lid, white);

  // Brows: two strokes in the hair's colour that do half of the acting.
  float reach = eyes.x * 1.15 + 0.03;
  float lift = eyes.x * (1.9 + 0.9 * max(eyes.w, f1.w)) + 0.075 + f1.x * 0.15;
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? 1.0 : -1.0;
    vec2 p = vec2((g.x - s * e0.x) * s, g.y - e0.y - lift - f1.z * s * 0.10);
    float bend = -0.22 * (p.x / reach) * (p.x / reach) * reach + 0.02;
    // Angle: + lifts the inner ends (worried), − drops them (cross).
    float d = ppSegment(vec2(p.x, p.y - bend), vec2(-reach, f1.y * 0.115), vec2(reach, -f1.y * 0.085)) - max(0.03 * odd.z + 0.35 * max(0.0, eyes.x - 0.105), aa * 0.55);
    col = mix(col, mix(hair, lineInk, odd.w), ppFill(d, aa) * step(0.01, odd.z));
  }

  // The mouth: between an upper and a lower curve; closed, a stroke.
  {
    float open = clamp(f2.x, 0.0, 1.3), curve = f2.y, wide = f2.z * mix(0.185, 0.105, clamp(f2.w, 0.0, 1.0)), round = clamp(f2.w, 0.0, 1.0);
    vec2 p = g - vec2(0.0, -0.335 - 0.03 * open);
    float kx = p.x / max(wide, 0.02);
    float smile = curve * 0.105 * (kx * kx - 0.5);
    float hTop = open * mix(0.045, 0.13, round) * max(0.0, 1.0 - kx * kx);
    float hBot = open * mix(0.19, 0.15, round) * sqrt(max(0.0, 1.0 - kx * kx));
    float th = max(0.0175, aa * 0.5);
    float dTop = p.y - smile - hTop, dBot = smile - hBot - p.y;
    // Slope-correct so the stroke keeps its width up the ends of a grin.
    float lean = curve * 0.21 * kx / max(wide, 0.02), slope = inversesqrt(1.0 + lean * lean);
    float d = max(max(dTop, dBot) * slope, (abs(kx) - 1.0) * wide);
    float line = ppFill(d - th, aa);
    vec3 inside = lip * vec3(0.33, 0.16, 0.2);
    float hole = ppFill(d, aa) * smoothstep(0.02, 0.09, open);
    // Tongue and teeth.
    float tongue = ppFill(ppEllipse(p - vec2(0.0, smile - hBot * 0.98), vec2(wide * 0.72, 0.03 + hBot * 0.52)), aa);
    inside = mix(inside, lip * vec3(1.25, 0.75, 0.78), tongue * clamp(f3.z, 0.0, 1.0));
    float teeth = ppFill(-(p.y - (smile + hTop - 0.045 * min(1.0, open * 2.0) - 0.012)), aa) * clamp(f3.y, 0.0, 1.0);
    // Nine years old: two teeth and a gap.
    teeth *= mix(1.0, ppFill(abs(p.x) - 0.085, aa) * ppFill(0.012 - abs(p.x), aa), odd.x);
    inside = mix(inside, white, teeth);
    col = mix(col, mix(lineInk, lip * 0.35, 0.4), line);
    col = mix(col, inside, hole);
  }

  // Glasses, painted on: 1 round, 2 square, 3 dark.
  if (paint.x > 0.5) {
    vec2 p = vec2(abs(g.x) - e0.x, g.y - e0.y);
    vec2 r = vec2(0.205, 0.2);
    float ring;
    if (paint.x > 1.5) {
      vec2 b = abs(p + vec2(0.0, paint.x > 2.5 ? 0.012 : 0.0)) - vec2(0.17, paint.x > 2.5 ? 0.10 : 0.125);
      ring = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0) - 0.055;
    } else ring = ppEllipse(p, r);
    float bridge = max(abs(p.y - 0.035) - 0.02, abs(g.x) - max(0.02, e0.x - 0.2));
    float temple = max(max(abs(p.y - 0.045) - 0.018, 0.2 - p.x), -q.z - 0.05);
    float frame = min(min(abs(ring) - max(0.02, aa * 0.4), bridge), temple);
    if (paint.x > 2.5) {
      float glint = (1.0 - smoothstep(0.0, 0.02, abs(p.x + p.y * 0.7 + 0.05) - 0.03)) * step(0.0, p.y + 0.02);
      col = mix(col, mix(lineInk * 0.7, vec3(0.5, 0.6, 0.75), 0.25 * glint + 0.1), ppFill(ring, aa));
      col = mix(col, lineInk, ppFill(min(bridge, temple), aa));
    } else {
      col = mix(col, white, ppFill(ring, aa) * 0.10);
      col = mix(col, PP_LOOK(row, 9).rgb, ppFill(frame, aa));
    }
  }
  return mix(skin, col, seen);
}
`;

/** Prints on clothes. `r` is the point on the body at rest (m); a and b the two inks. */
export const PRINT_GLSL = /* glsl */ `
float ppBand(float x, float w) {
  // An anti-aliased square wave that fades to grey-half when the stripes are finer than the pixels.
  w = max(w, 1e-4);
  float s = smoothstep(0.25 - w, 0.25 + w, abs(fract(x) - 0.5));
  return mix(s, 0.5, smoothstep(0.35, 0.9, w));
}
vec3 ppPrint(int id, float k, vec3 r, vec3 a, vec3 b) {
  if (id == 0) return a;
  float px = max(length(fwidth(r)), 1e-5);
  float ang = ppRound(r.x, r.z);
  float u = ang * 0.2, v = r.y;
  float n = 0.0;
  if (id == 1) n = ppBand(v / (0.105 * k), px / (0.105 * k));
  else if (id == 2) n = 1.0 - smoothstep(0.006 * k, 0.006 * k + px, abs(fract(u / (0.0628 * k)) - 0.5) * 0.0628 * k);
  else if (id == 3 || id == 11) {
    float s = 0.0898 * k;
    vec2 g = vec2(u / s, v / s);
    g.x += 0.5 * mod(floor(g.y), 2.0);
    vec2 c = (fract(g) - 0.5) * s;
    if (id == 3) n = ppFill(length(c) - 0.024 * k, px * 1.4);
    else {
      float f = ppRound(c.y, c.x);
      n = ppFill(length(c) - 0.02 * k * (1.0 + 0.35 * cos(f * 5.0)), px * 1.4);
      vec3 mid = mix(b, vec3(1.0, 0.72, 0.18), 0.85);
      b = mix(b, mid, ppFill(length(c) - 0.0085 * k, px * 1.4));
    }
  } else if (id == 4) {
    float s = 0.0628 * k;
    n = 0.5 * ppBand(u / s, px / s) + 0.5 * ppBand(v / s, px / s);
  } else if (id == 5) {
    // Dungarees: a bib and straps over the shirt (which is a checked one when the scale says so).
    if (k > 1.5) a *= mix(vec3(1.0), vec3(0.62, 0.5, 0.5), 0.5 * ppBand(u / 0.0785, px / 0.0785) + 0.5 * ppBand(v / 0.0785, px / 0.0785));
    float front = step(0.0, r.z);
    float bib = ppFill(max(abs(u) - 0.092 - 0.25 * max(0.0, 0.72 - v), v - 0.815), px * 1.4) * front;
    float strap = ppFill(abs(abs(u) - mix(0.075, 0.062, front)) - 0.0185, px * 1.4) * step(0.70, v);
    float low = ppFill(v - 0.665 - 0.02 * cos(ang), px * 1.4);
    n = max(max(bib, strap), low);
    float button = ppFill(length(vec2(abs(u) - 0.072, v - 0.79)) - 0.012, px * 1.4) * front;
    float pocket = ppFill(abs(max(abs(u) - 0.045, abs(v - 0.735) - 0.035)) - 0.004, px * 1.4) * front;
    b = mix(b, b * 0.72, pocket);
    b = mix(b, vec3(1.0, 0.83, 0.42), button);
  } else if (id == 6) {
    // An open jacket: a wedge of shirt, lapels, two buttons.
    float w = 0.018 + 0.30 * max(0.0, v - 0.70);
    float front = step(0.0, r.z);
    n = ppFill(abs(u) - w, px * 1.4) * front;
    float lapel = ppFill(abs(abs(u) - w - 0.03) - 0.03, px * 1.4) * step(0.70, v) * front;
    a = mix(a, a * 0.7, lapel);
    a = mix(a, a * 0.45, ppFill(length(vec2(u - 0.035, v - 0.665)) - 0.009, px * 1.4) * front);
  } else if (id == 7) {
    float y = v + abs(abs(fract(u / 0.1257) - 0.5) - 0.25) * 0.09;
    n = ppFill(abs(y - 0.775) - 0.022 * k, px * 1.4) + ppFill(abs(y - 0.70) - 0.022 * k, px * 1.4);
  } else if (id == 8) {
    vec2 p = vec2(abs(u), v - 0.755) / (0.058 * k);
    p.y -= 0.42 * sqrt(max(p.x, 0.0)) - 0.12;
    n = ppFill((length(p) - 0.92) * 0.058 * k, px * 1.4) * step(0.0, r.z);
  } else if (id == 9) {
    float band = min(abs(v - 0.79), abs(v - 0.68)) - 0.0165;
    float brace = max(abs(abs(u) - 0.085) - 0.0165, 0.79 - v);
    n = ppFill(min(band, brace), px * 1.4);
  } else if (id == 10) {
    vec2 g = vec2(u / 0.0785, (v - 0.72) / 0.105);
    vec2 c = abs(fract(g) - 0.5);
    n = 0.85 * ppFill((c.x + c.y - 0.40) * 0.08, px * 1.4) * step(0.0, r.z);
  } else if (id == 12) {
    // A five-pointed star: fold the plane into one point, then one edge.
    vec2 p = vec2(u, v - 0.755) / (0.06 * k);
    float f = abs(mod(ppRound(p.x, p.y) + 0.62832, 1.25664) - 0.62832);
    vec2 s = length(p) * vec2(cos(f), sin(f));
    n = ppFill(dot(s - vec2(1.0, 0.0), vec2(0.5257, 0.8507)) * 0.06 * k, px * 1.4) * step(0.0, r.z);
  } else if (id == 13) {
    float d = max(abs(u) - 0.125 - 0.07 * (1.0 - smoothstep(0.66, 0.76, v)), v - 0.85);
    n = max(ppFill(d, px * 1.4) * step(0.0, r.z), ppFill(abs(v - 0.655) - 0.012, px * 1.4));
  } else if (id == 14) n = ppFill(0.835 + 0.012 * cos(ang * 6.0) - v, px * 1.4);
  else if (id == 15) n = ppFill(abs((v - 0.75) * 0.8 - u * 0.75) - 0.032, px * 1.4);
  else if (id == 18) n = ppFill(abs(v - 0.722) - 0.04 * k, px * 1.4);
  else if (id == 16) {
    n = ppPatches(r, k);
  } else if (id == 17) {
    // A coupé (r: from the middle of its belly): glass between the pillars, a bright line along the flank, two doors.
    float w = px * 1.4, out_ = abs(r.x);
    float along = (r.z + 0.16) / (r.z > -0.16 ? 0.8 : 1.2), roof = 0.5 + 0.385 * sqrt(max(0.0, 1.0 - along * along));
    float pillarA = abs((r.z - 0.47) * 0.6 + (r.y - 0.54) * 0.8) - 0.026;
    float pillarC = abs((r.z + 0.93) * -0.55 + (r.y - 0.54) * 0.835) - 0.05;
    float glass = max(max(0.555 - r.y, r.y - roof + 0.062), max(-pillarA, -pillarC));
    n = ppFill(glass, w);
    // What the sky leaves on it.
    float s = r.x * 0.9 + r.z * 0.35 + (r.y - 0.5) * 0.75;
    b = mix(b, b * 1.6 + vec3(0.05, 0.09, 0.16), ppFill(min(abs(s - 0.05) - 0.045, abs(s - 0.16) - 0.016), w));
    float flank = step(0.5, out_);
    float door = min(max(abs(r.z - 0.34 + (r.y - 0.3) * 0.12) - 0.004, max(r.y - 0.53, 0.09 - r.y)), max(abs(r.z + 0.47 - (r.y - 0.3) * 0.16) - 0.004, max(r.y - 0.53, 0.09 - r.y)));
    a = mix(a, a * 0.5, ppFill(door, w) * flank * (1.0 - smoothstep(0.006, 0.02, px)));
    a = mix(a, vec3(0.86, 0.9, 0.97), ppFill(max(abs(r.y - 0.345) - 0.0095, abs(r.z + 0.03) - 1.24), w) * flank);
    a = mix(a, a * 0.35, ppFill(r.y - 0.055, w));
  }
  return mix(a, b, clamp(n, 0.0, 1.0));
}
`;

/**
 * Cotton from nearer than anybody has been to it, in units of a hand (a fifth of one from the wrist to a
 * fingertip): what is left of the light. `piece`: 0 the hand (a right one, its palm towards z), 1 a finger,
 * 2 the cuff. All of it fades out where it would be finer than the pixels.
 */
export const COTTON_GLSL = /* glsl */ `
float ppStitches(vec2 st) {
  // Rows of little Vs, dark between them.
  st.y += abs(fract(st.x) - 0.5) * 1.1;
  float w = max(fwidth(st.x), fwidth(st.y));
  return (1.0 - smoothstep(0.12, 0.6, w)) * (1.0 - smoothstep(0.0, 0.32, min(abs(fract(st.y) - 0.5), abs(fract(st.x) - 0.02) * 1.4)));
}
/** A fold along part of a circle: \`c\` its middle and radius, \`from\` and \`to\` where it runs in y or x, \`w\` how wide it is drawn. */
float ppFold(vec2 p, float w, vec3 c, float t, float from, float to) {
  float d = abs(length(p - c.xy) - c.z);
  float on = smoothstep(from - 0.006, from + 0.012, t) * (1.0 - smoothstep(to - 0.012, to + 0.006, t));
  return on * (0.30 * exp(-d * d / (w * w)) * (0.0009 / w) + 0.12 * exp(-d * d / 0.00002));
}
/** \`away\`: how far off it is seen from, in the hand's own units (a fifth of one is the length of it). */
float ppCotton(int piece, vec3 r, float away) {
  const vec2 CELL = vec2(0.0021, 0.0018);
  float dark;
  if (piece == 0) {
    // Flat enough to be measured straight across; round the edges the rows follow the other way.
    float edge = smoothstep(0.62, 0.8, abs(r.x) / (abs(r.x) + 1.3 * abs(r.z)));
    dark = mix(ppStitches(vec2(r.x, r.y) / CELL), ppStitches(vec2(r.z, r.y) / CELL), edge);
  } else dark = ppStitches(vec2(abs(ppRound(r.x, r.z)) * (piece == 1 ? 0.0275 : 0.07), r.y) / CELL);
  // Seen from beside it, it fills half the view: the eye would close to it, and find the cloth in it.
  float k = (1.0 - 0.17 * dark) * mix(0.7, 1.0, smoothstep(0.25, 0.9, away));
  if (piece == 2) return k;
  // Two halves of cloth, sewn together all the way round.
  float w = ppWide(r.z), line = 0.0009 + 0.7 * fwidth(r.x) + 0.7 * fwidth(r.y);
  float seam = (1.0 - smoothstep(0.0004, 0.0008 + w, abs(r.z + 0.004))) * min(1.0, 0.0012 / w);
  float thread = smoothstep(0.25, 0.3, abs(fract(r.y / 0.0042) - 0.5)) * (1.0 - smoothstep(0.0021, 0.0024 + w, abs(r.z + 0.004))) * (1.0 - smoothstep(0.0008, 0.0024, w));
  k *= 1.0 - 0.42 * max(seam, 0.55 * thread);
  if (piece == 0 && r.z > 0.0) {
    // The lines of its palm: the heart's, the head's, and a long life.
    float folds = max(ppFold(r.xy, line, vec3(-0.030, 0.200, 0.112), r.x, -0.064, 0.026), ppFold(r.xy, line, vec3(0.020, -0.060, 0.135), r.x, -0.036, 0.052));
    folds = max(folds, ppFold(r.xy, line, vec3(0.062, 0.034, 0.047), r.y, 0.010, 0.076) * step(r.x, 0.062));
    k *= 1.0 - folds;
  }
  return k;
}
`;
