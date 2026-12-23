/**
 * Little pictures for the signs, in flat shapes with one spot colour, drawn in a box 100 units square (y down). They
 * are the city's pictograms: hanging signs are made of them, and posters and billboards borrow them.
 */
import type { IconName } from './jokes';

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function drawIcon(c: Ctx, name: IconName, ink: string, spot: string, paper: string): void {
  c.lineCap = c.lineJoin = 'round';
  const fill = (s: string) => {
    c.fillStyle = s;
    c.fill();
  };
  const line = (s: string, w: number) => {
    c.strokeStyle = s;
    c.lineWidth = w;
    c.stroke();
  };
  const shape = (...p: number[]) => {
    c.beginPath();
    for (let i = 0; i < p.length; i += 2) (i ? c.lineTo : c.moveTo).call(c, p[i], p[i + 1]);
    c.closePath();
  };
  const path = (...p: number[]) => {
    c.beginPath();
    for (let i = 0; i < p.length; i += 2) (i ? c.lineTo : c.moveTo).call(c, p[i], p[i + 1]);
  };
  const oval = (x: number, y: number, rx: number, ry = rx, turn = 0, from = 0, to = Math.PI * 2) => {
    c.beginPath();
    c.ellipse(x, y, rx, ry, turn, from, to);
  };
  const box = (x: number, y: number, w: number, h: number, r: number) => {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  };
  const glove = (x: number, y: number, s: number, flip = 1) => {
    c.save();
    c.translate(x, y);
    c.scale(s * flip, s);
    for (const [a, b] of [[-17, -26], [-5, -32], [8, -28]]) {
      c.beginPath();
      c.moveTo(a * 0.6, 0);
      c.lineTo(a, b);
      line(paper, 13);
    }
    c.beginPath();
    c.moveTo(8, 6);
    c.lineTo(25, -6);
    line(paper, 12);
    oval(0, 4, 18, 17);
    fill(paper);
    box(-15, 20, 30, 9, 4);
    fill(spot);
    c.restore();
  };
  const car = (arms: boolean) => {
    if (arms) {
      c.beginPath();
      c.moveTo(24, 58);
      c.quadraticCurveTo(2, 46, 14, 26);
      line(ink, 7);
      c.beginPath();
      c.moveTo(76, 58);
      c.quadraticCurveTo(100, 46, 87, 26);
      line(ink, 7);
      glove(14, 18, 0.42);
      glove(87, 18, 0.42, -1);
    }
    box(16, 50, 68, 28, 11);
    fill(spot);
    c.beginPath();
    c.moveTo(28, 52);
    c.quadraticCurveTo(32, 33, 42, 32);
    c.lineTo(60, 32);
    c.quadraticCurveTo(69, 33, 73, 52);
    c.closePath();
    fill(spot);
    c.beginPath();
    c.moveTo(34, 51);
    c.quadraticCurveTo(37, 39, 44, 38);
    c.lineTo(58, 38);
    c.quadraticCurveTo(64, 39, 67, 51);
    c.closePath();
    fill(paper);
    for (const x of [44, 57]) {
      oval(x, 46, 3.2, 4.4);
      fill(ink);
    }
    for (const x of [31, 69]) {
      oval(x, 78, 9.5);
      fill(ink);
      oval(x, 78, 4);
      fill(paper);
    }
  };
  switch (name) {
    case 'hat':
      oval(50, 70, 42, 9);
      fill(ink);
      shape(27, 68, 31, 26, 69, 26, 73, 68);
      fill(ink);
      oval(50, 26, 19, 5);
      fill(ink);
      shape(28.6, 56, 71.4, 56, 72.6, 66, 27.4, 66);
      fill(spot);
      break;
    case 'pizza':
      c.beginPath();
      c.moveTo(50, 90);
      c.lineTo(17, 26);
      c.quadraticCurveTo(50, 8, 83, 26);
      c.closePath();
      fill(spot);
      c.beginPath();
      c.moveTo(15, 28);
      c.quadraticCurveTo(50, 8, 85, 28);
      line(ink, 10);
      for (const [x, y, r] of [[42, 38, 7], [60, 44, 6.5], [49, 61, 6]]) {
        oval(x, y, r);
        fill(ink);
      }
      break;
    case 'bagel':
      oval(50, 50, 38);
      fill(spot);
      oval(50, 50, 13);
      fill(paper);
      for (let i = 0; i < 12; i++) {
        const a = i * 0.55 + (i % 3) * 0.1, r = 21 + (i % 3) * 5;
        oval(50 + Math.cos(a) * r, 50 + Math.sin(a) * r, 2.6, 1.6, a);
        fill(ink);
      }
      break;
    case 'key':
      oval(29, 50, 17);
      line(ink, 9);
      path(46, 50, 88, 50, 88, 64);
      line(ink, 9);
      path(72, 50, 72, 62);
      line(ink, 9);
      break;
    case 'scissors':
      path(30, 66, 80, 18);
      line(ink, 7);
      path(70, 66, 20, 18);
      line(ink, 7);
      oval(25, 75, 11);
      line(spot, 7);
      oval(75, 75, 11);
      line(spot, 7);
      break;
    case 'cup':
      box(22, 40, 46, 40, 9);
      fill(ink);
      oval(70, 57, 12);
      line(ink, 7);
      for (const x of [34, 46, 58]) {
        c.beginPath();
        c.moveTo(x, 32);
        c.quadraticCurveTo(x - 6, 24, x, 17);
        line(spot, 5);
      }
      break;
    case 'cake':
      box(20, 48, 60, 34, 5);
      fill(spot);
      box(20, 42, 60, 14, 6);
      fill(ink);
      for (const x of [28, 43, 58, 73]) {
        oval(x, 56, 5, 7);
        fill(ink);
      }
      path(50, 40, 50, 25);
      line(ink, 5);
      oval(50, 17, 4, 6);
      fill(spot);
      break;
    case 'fish':
      oval(44, 50, 31, 19);
      fill(ink);
      shape(68, 50, 92, 32, 92, 68);
      fill(ink);
      oval(29, 45, 4.5);
      fill(paper);
      c.beginPath();
      c.arc(40, 50, 13, -0.9, 0.9);
      line(spot, 4);
      break;
    case 'boot':
      c.beginPath();
      c.moveTo(34, 14);
      c.lineTo(62, 14);
      c.lineTo(61, 52);
      c.quadraticCurveTo(88, 56, 88, 74);
      c.lineTo(34, 74);
      c.closePath();
      fill(ink);
      box(31, 74, 60, 11, 4);
      fill(spot);
      box(31, 14, 34, 10, 4);
      fill(spot);
      break;
    case 'book':
      box(20, 20, 60, 62, 5);
      fill(ink);
      box(30, 20, 50, 54, 3);
      fill(spot);
      path(40, 36, 70, 36);
      line(paper, 5);
      path(40, 48, 62, 48);
      line(paper, 5);
      break;
    case 'note':
      path(38, 74, 38, 22, 76, 15, 76, 66);
      line(ink, 7);
      path(38, 34, 76, 27);
      line(ink, 7);
      oval(29, 75, 12, 9, -0.3);
      fill(spot);
      oval(67, 67, 12, 9, -0.3);
      fill(spot);
      break;
    case 'tooth':
      c.beginPath();
      c.moveTo(50, 26);
      c.bezierCurveTo(28, 8, 12, 28, 23, 52);
      c.bezierCurveTo(28, 66, 26, 88, 36, 87);
      c.bezierCurveTo(44, 86, 42, 62, 50, 62);
      c.bezierCurveTo(58, 62, 56, 86, 64, 87);
      c.bezierCurveTo(74, 88, 72, 66, 77, 52);
      c.bezierCurveTo(88, 28, 72, 8, 50, 26);
      fill(ink);
      c.beginPath();
      c.arc(50, 42, 10, 0.3, Math.PI - 0.3);
      line(spot, 4.5);
      break;
    case 'glasses':
      for (const x of [28, 72]) {
        oval(x, 54, 18, 17);
        fill(spot);
        line(ink, 7);
      }
      c.beginPath();
      c.moveTo(46, 50);
      c.quadraticCurveTo(50, 44, 54, 50);
      line(ink, 7);
      path(12, 44, 6, 34);
      line(ink, 6);
      path(88, 44, 94, 34);
      line(ink, 6);
      break;
    case 'moon':
      oval(50, 50, 36);
      fill(spot);
      for (const [x, y, r] of [[36, 38, 8], [62, 60, 10], [60, 32, 5], [38, 66, 5]]) {
        oval(x, y, r);
        c.globalAlpha = 0.22;
        fill(ink);
        c.globalAlpha = 1;
      }
      for (const x of [42, 58]) {
        oval(x, 47, 3, 4.6);
        fill(ink);
      }
      c.beginPath();
      c.arc(50, 52, 9, 0.35, Math.PI - 0.35);
      line(ink, 3.5);
      break;
    case 'cow':
      box(22, 36, 50, 28, 12);
      fill(paper);
      line(ink, 3);
      oval(38, 45, 9, 7);
      fill(ink);
      oval(58, 55, 8, 6);
      fill(ink);
      box(66, 26, 20, 23, 8);
      fill(paper);
      line(ink, 3);
      box(67, 40, 21, 10, 5);
      fill(spot);
      for (const x of [30, 40, 56, 66]) {
        path(x, 64, x, 78);
        line(ink, 5);
      }
      oval(75, 34, 2.2);
      fill(ink);
      path(22, 44, 13, 56);
      line(ink, 3.5);
      break;
    case 'cat':
      oval(50, 57, 28, 25);
      fill(ink);
      shape(26, 47, 27, 18, 47, 34);
      fill(ink);
      shape(74, 47, 73, 18, 53, 34);
      fill(ink);
      for (const x of [39, 61]) {
        oval(x, 54, 5.5, 7);
        fill(spot);
        oval(x, 54, 1.8, 6);
        fill(ink);
      }
      shape(47, 64, 53, 64, 50, 68);
      fill(paper);
      break;
    case 'glove':
      c.save();
      c.scale(1, 1);
      c.translate(50, 58);
      c.scale(1.5, 1.5);
      for (const [a, b] of [[-17, -24], [-5, -30], [8, -26]]) {
        path(a * 0.6, 0, a, b);
        line(ink, 13);
      }
      path(8, 6, 25, -6);
      line(ink, 12);
      oval(0, 4, 18, 17);
      fill(ink);
      box(-16, 18, 32, 9, 4);
      fill(spot);
      c.restore();
      break;
    case 'hand':
      c.save();
      c.translate(50, 60);
      c.scale(1.45, 1.45);
      for (const [a, b] of [[-20, -20], [-9, -31], [4, -32], [16, -24]]) {
        path(a * 0.55, 0, a, b);
        line(ink, 9.5);
      }
      path(-6, 8, -26, 2);
      line(ink, 10);
      oval(0, 5, 17, 16);
      fill(ink);
      box(-14, 19, 28, 8, 4);
      fill(spot);
      c.restore();
      break;
    case 'sock':
      c.beginPath();
      c.moveTo(38, 12);
      c.lineTo(66, 12);
      c.lineTo(66, 52);
      c.quadraticCurveTo(66, 62, 56, 68);
      c.lineTo(38, 82);
      c.quadraticCurveTo(24, 90, 18, 78);
      c.quadraticCurveTo(14, 68, 26, 60);
      c.lineTo(38, 50);
      c.closePath();
      fill(ink);
      shape(38, 20, 66, 20, 66, 28, 38, 28);
      fill(spot);
      shape(38, 35, 66, 35, 66, 43, 38, 43);
      fill(spot);
      break;
    case 'toast':
      c.beginPath();
      c.moveTo(26, 82);
      c.lineTo(26, 48);
      c.bezierCurveTo(8, 40, 16, 18, 34, 20);
      c.lineTo(66, 20);
      c.bezierCurveTo(84, 18, 92, 40, 74, 48);
      c.lineTo(74, 82);
      c.closePath();
      fill(spot);
      line(ink, 6);
      box(38, 44, 24, 20, 5);
      fill(paper);
      break;
    case 'umbrella':
      c.beginPath();
      c.moveTo(10, 52);
      c.bezierCurveTo(14, 4, 86, 4, 90, 52);
      c.quadraticCurveTo(80, 42, 70, 52);
      c.quadraticCurveTo(60, 42, 50, 52);
      c.quadraticCurveTo(40, 42, 30, 52);
      c.quadraticCurveTo(20, 42, 10, 52);
      fill(ink);
      c.beginPath();
      c.moveTo(50, 48);
      c.lineTo(50, 80);
      c.quadraticCurveTo(50, 90, 41, 90);
      c.quadraticCurveTo(34, 90, 34, 82);
      line(spot, 6);
      break;
    case 'bed':
      path(12, 28, 12, 78);
      line(ink, 7);
      path(12, 68, 88, 68, 88, 78);
      line(ink, 7);
      box(20, 46, 26, 17, 7);
      fill(paper);
      box(42, 44, 46, 22, 8);
      fill(spot);
      break;
    case 'clock':
      oval(50, 50, 36);
      fill(paper);
      line(ink, 8);
      path(50, 27, 50, 50, 66, 58);
      line(ink, 6);
      oval(50, 50, 4);
      fill(spot);
      break;
    case 'soup':
      c.beginPath();
      c.moveTo(12, 46);
      c.quadraticCurveTo(16, 84, 50, 84);
      c.quadraticCurveTo(84, 84, 88, 46);
      c.closePath();
      fill(ink);
      oval(50, 46, 38, 9);
      fill(spot);
      for (const x of [36, 50, 64]) {
        c.beginPath();
        c.moveTo(x, 32);
        c.quadraticCurveTo(x - 7, 24, x, 14);
        line(ink, 4.5);
      }
      break;
    case 'car':
      car(false);
      break;
    case 'carArms':
      car(true);
      break;
    case 'star':
      c.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 17 : 40;
        (i ? c.lineTo : c.moveTo).call(c, 50 + Math.cos(a) * r, 52 + Math.sin(a) * r);
      }
      c.closePath();
      fill(spot);
      line(spot, 6);
      break;
    case 'sun':
      oval(50, 50, 22);
      fill(spot);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        path(50 + Math.cos(a) * 31, 50 + Math.sin(a) * 31, 50 + Math.cos(a) * 42, 50 + Math.sin(a) * 42);
        line(spot, 7);
      }
      break;
    case 'chair':
      path(30, 14, 30, 88);
      line(ink, 7);
      path(30, 56, 70, 56, 70, 88);
      line(ink, 7);
      box(27, 48, 47, 11, 5);
      fill(spot);
      path(30, 22, 30, 38);
      line(spot, 11);
      break;
    case 'carrot':
      c.beginPath();
      c.moveTo(28, 34);
      c.quadraticCurveTo(50, 20, 72, 34);
      c.quadraticCurveTo(66, 72, 50, 92);
      c.quadraticCurveTo(34, 72, 28, 34);
      fill(spot);
      for (const [x, y] of [[36, 10], [50, 6], [64, 10]]) {
        path(50, 28, x, y);
        line(ink, 7);
      }
      path(37, 46, 50, 46);
      line(ink, 3);
      path(52, 60, 62, 60);
      line(ink, 3);
      break;
    case 'anchor':
      oval(50, 18, 8);
      line(ink, 6);
      path(50, 26, 50, 84);
      line(ink, 8);
      path(34, 38, 66, 38);
      line(spot, 8);
      c.beginPath();
      c.moveTo(16, 58);
      c.quadraticCurveTo(22, 86, 50, 86);
      c.quadraticCurveTo(78, 86, 84, 58);
      line(ink, 8);
      break;
    case 'flower':
      path(50, 50, 50, 92);
      line(ink, 6);
      oval(62, 76, 12, 5, -0.6);
      fill(ink);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        oval(50 + Math.cos(a) * 17, 38 + Math.sin(a) * 17, 11);
        fill(spot);
      }
      oval(50, 38, 10);
      fill(ink);
      break;
    case 'bulb':
      oval(50, 40, 26);
      fill(spot);
      shape(36, 58, 64, 58, 60, 72, 40, 72);
      fill(spot);
      box(39, 72, 22, 16, 4);
      fill(ink);
      path(42, 44, 47, 38, 53, 46, 58, 39);
      line(ink, 4);
      break;
    case 'heart':
      c.beginPath();
      c.moveTo(50, 84);
      c.bezierCurveTo(-6, 44, 24, 4, 50, 30);
      c.bezierCurveTo(76, 4, 106, 44, 50, 84);
      fill(spot);
      break;
  }
}
