/**
 * The tune the whole score is about, and the parts that always go with it. Every piece has some of it;
 * the finale and the credits have all of it, and so has the adaptive music when it comes round to it.
 */
import { REST } from './pieces/write';

/** The theme, large: car, with, arms; and an answer. */
export const THEME = 'D5:4 B4 F#5:8 | A4:4 B4 D5:8 | D5:4 B4 G5:8 | F#5:4 E5 C#5:6 .:2 | D5:4 B4 F#5:8 | A4:4 B4 D5:8 | E5:4 F#5 G5 E5 | D5:12 .:4';
export const THEME_CHORDS = 'I vi IV V I/iii vi/IV ii/V I';
export const THEME_BRASS =
  "[F#4 A4 D5]:4 [D4 F#4 B4] [A4 D5 F#5]:8 | [D4 F#4 A4]:4 [D4 F#4 B4] [F#4 B4 D5]:8 | [G4 B4 D5]:4 [D4 G4 B4] [B4 D5 G5]:8 | [A4 C#5 F#5]:4 [A4 C#5 E5] [E4 A4 C#5]:6 .:2 | [F#4 A4 D5]:4 [D4 F#4 B4] [A4 C#5 F#5]:8 | [D4 F#4 A4]:4 [D4 F#4 B4] [G4 B4 D5]:8 | [G4 B4 E5]:4 [B4 D5 F#5] [A4 E5 G5] [G4 C#5 E5] | [F#4 A4 D5]:6 .:2 [F#4 A4 D5]:2' [F#4 A4 D5]' [F#4 A4 D5]:4'";
export const THEME_HIGH = 'A5:16 | B5:8~ A5 | G5:8~ B5 | A5:12 .:4 | A5:8~ C#6 | D6:8~ B5 | B5:8~ C#6 | D6:12 .:4';
export const THEME_CAR = `D5:4 .:12 | A4:4 .:12 | ${REST} | ${REST} | D5:4 .:12 | A4:4 .:12 | ${REST} | ${REST}`;
export const THEME_WITH = `.:4 B4 .:8 | .:4 B4 .:8 | ${REST} | ${REST} | .:4 B4 .:8 | .:4 B4 .:8 | ${REST} | ${REST}`;
export const THEME_ARMS = `.:8 F#5:8 | .:8 D5:8 | ${REST} | ${REST} | .:8 F#5:8 | .:8 D5:8 | ${REST} | ${REST}`;
export const THEME_AAH = `[A3 D4]:16 | [B3 D4]:16 | [B3 D4 G4]:16 | [A3 C#4 E4]:16 | [A3 D4]:16 | [B3 D4]:16 | [B3 E4]:8 [C#4 E4] | [A3 D4 F#4]:12 .:4`;
