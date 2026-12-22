/** The voices the service ships with (stock voices only: nobody real is imitated here). */
export const VOICES = {
  George: 'JBFqnCBsd6RMkjVDRZzb',
  Daniel: 'onwK4e9ZLuTAKqWW03F9',
  Brian: 'nPczCjzI2devNBz1zQrb',
  Bill: 'pqHfZKP75CvOlQylNhV4',
  Lily: 'pFZP5JQG7iQjIQuC4Bku',
  Charlie: 'IKne3meq5aSn9XLyUdCD',
  Callum: 'N2lVS1w4EtoT3dr4eOWO',
  Jessica: 'cgSgspJ2msm6clMCkdW9',
  Laura: 'FGY2WhTYpPnrIDTdsKH5',
  Alice: 'Xb7hH8MSUJpSbSDYk0k2',
  Matilda: 'XrExE9yKIg1WjnnlVkGX',
  Will: 'bIHbv24MWmeRgasZH58o',
  Liam: 'TX3LPaxmHKxFdv7VOQHJ',
  Chris: 'iP95p4xoKVk53GoZ742B',
  Eric: 'cjVigY5qzO86Huf0OWal',
  Roger: 'CwhRBWXzGAHq8TQ4Fs17',
  River: 'SAz9YHcvj6GT2YYXdXww',
  Sarah: 'EXAVITQu4vr4xnSDxMaL',
  Aria: '9BWtsMINqrJLrRacOk9x',
  Charlotte: 'XB0fDUnXU5powFXDhCwa',
  Gigi: 'jBpfuIE2acCO8z3wKNLl',
  Glinda: 'z9fAnlkpzviPz146aGWa',
  Fin: 'D38z5RcWu1voky8WS1ja',
  Harry: 'SOYHLrjzK2X1ezoPC6cr',
  Dorothy: 'ThT5KcBeYPX3keUQqHPh',
  Mimi: 'zrHiDhphv9ZnVXBqCLjz',
  Dave: 'CYw3kZ02Hs0563khs1Fj',
  Joseph: 'Zlb1dXrM653N07WRdFW3',
  James: 'ZQe5CZNOzWyzPSCn5a3c',
  Jeremy: 'bVMeCyTHy58xNoL34h3p',
  Michael: 'flq6f7yk4E4fJM5XTYuZ',
  Clyde: '2EiwWnXFnvU5JabPnv8n',
  Arnold: 'VR6AewLTigWG4xSOukaG',
  Grace: 'oWAxZDx7w5VEj9dCyTzz',
  Freya: 'jsCqWAovK2LkecY7zXl4',
  Serena: 'pMsXgVXv3BLzUgSXRplE',
};

/**
 * The cast. One stock voice each, and a chain of ffmpeg filters that turns it into the character.
 *
 * `prefix`   a direction put in front of the line's own (an accent, mostly: Handover says "trousers")
 * `tape`     speed of the tape: pitch, throat and pace together, with no artefacts. Below 1 is bigger.
 * `tempo`    pace alone, afterwards (1 = leave it)
 * `chain`    the character's equalising, dynamics and dirt
 * `rate`     sample rate of the files, where 24 kHz is not enough
 * `graph`    a filter graph instead of a chain, for whoever needs several of themselves (the Moon)
 * `room`     the character's own room: it rings on after the line has ended, and the line's length in
 *            the manifest does not count it
 * `longest`  the longest silence kept inside a line, in seconds. The service pauses for two; a beat is 0.85.
 * `level`    dB relative to the rest of the cast
 */
export const CAST = {
  // Four thousand commercials: close to the microphone, a little larger than life.
  gary: {
    voice: 'George',
    rate: 32000,
    tape: 0.955,
    chain: 'highpass=f=50,equalizer=f=115:t=q:w=0.9:g=3,equalizer=f=380:t=q:w=1:g=-2.5,equalizer=f=3400:t=q:w=0.9:g=2.5,highshelf=f=8500:g=4,acompressor=threshold=0.09:ratio=3:attack=6:release=140:knee=6',
  },
  // At the far end of a studio, so no bottom, no top. The room itself is the player's `off` channel.
  director: {
    voice: 'Dave',
    tape: 1.02,
    chain: 'highpass=f=260:p=1,highpass=f=180,equalizer=f=1300:t=q:w=0.8:g=3,lowpass=f=6200,acompressor=threshold=0.08:ratio=4:attack=4:release=90',
  },
  // Old age is a slight tremor and less chest.
  nana: {
    voice: 'Dorothy',
    tape: 0.985,
    chain: 'highpass=f=130,vibrato=f=5.1:d=0.055,tremolo=f=5.1:d=0.1,equalizer=f=240:t=q:w=1:g=-2,equalizer=f=2300:t=q:w=1.2:g=2.5,acompressor=threshold=0.1:ratio=2.5:attack=10:release=160',
  },
  // A nine-year-old's throat is a sixth shorter than a grown-up's.
  pip: {
    voice: 'Jessica',
    prefix: '[British accent]',
    tape: 1.16,
    tempo: 0.95,
    chain: 'highpass=f=190,equalizer=f=420:t=q:w=1:g=-1.5,equalizer=f=4200:t=q:w=1:g=2,acompressor=threshold=0.1:ratio=2.5:attack=6:release=110',
  },
  // A very small man doing the voice of a very large one.
  mayor: {
    voice: 'Joseph',
    tape: 1.19,
    tempo: 0.88,
    chain: 'highpass=f=170,equalizer=f=780:t=q:w=1.4:g=3.5,equalizer=f=300:t=q:w=1:g=-2,equalizer=f=2900:t=q:w=1.3:g=2,acompressor=threshold=0.08:ratio=3:attack=5:release=110',
  },
  // The nose: a dip where the mouth would be, a ridge above it.
  norm: {
    voice: 'Daniel',
    tape: 1.06,
    chain: 'highpass=f=150,equalizer=f=560:t=q:w=1.3:g=-7,equalizer=f=1080:t=q:w=2.4:g=8,equalizer=f=2500:t=q:w=1.6:g=4,lowpass=f=9500,agate=threshold=0.012:ratio=2:attack=2:release=60,acompressor=threshold=0.08:ratio=3:attack=4:release=80',
  },
  // Compressed until the breaths are as loud as the words.
  perigee: {
    voice: 'Alice',
    tape: 1.03,
    chain: 'highpass=f=150,equalizer=f=5200:t=q:w=0.9:g=4,acompressor=threshold=0.045:ratio=4:attack=3:release=70',
  },
  legs: {
    voice: 'Charlotte',
    tape: 0.95,
    chain: 'highpass=f=60,equalizer=f=170:t=q:w=0.8:g=3,equalizer=f=2800:t=q:w=1.2:g=-1.5,highshelf=f=7500:g=2,acompressor=threshold=0.08:ratio=3:attack=12:release=180',
  },
  // A grande dame: a bigger chest than the voice came with.
  olive: {
    voice: 'Lily',
    tape: 0.93,
    tempo: 1.05,
    chain: 'highpass=f=90,equalizer=f=230:t=q:w=0.9:g=3,equalizer=f=1500:t=q:w=1:g=1.5,equalizer=f=3300:t=q:w=1.2:g=2,acompressor=threshold=0.09:ratio=2.5:attack=8:release=140',
  },
  bo: {
    voice: 'Clyde',
    prefix: '[West Country accent]',
    tape: 0.95,
    chain: 'highpass=f=60,equalizer=f=190:t=q:w=0.9:g=3,equalizer=f=3000:t=q:w=1:g=-2,lowpass=f=9000,acompressor=threshold=0.1:ratio=2.5:attack=12:release=200',
  },
  // Four and a half billion years old and shy: herself lowered, an octave of rock under her, and her
  // own whisper on top, in a room with nothing in it.
  moon: {
    voice: 'Sarah',
    tape: 0.84,
    tempo: 0.89,
    longest: 1.2,
    graph:
      '[0:a]asplit=3[a][b][c];' +
      '[a]equalizer=f=230:t=q:w=0.8:g=2,equalizer=f=2600:t=q:w=1:g=2[high];' +
      '[b]asetrate=24000,aresample=48000,atempo=2.0,lowpass=f=1100,volume=0.32[low];' +
      "[c]highpass=f=900,afftfilt=real='hypot(re,im)*cos((random(0)*2-1)*6.283)':imag='hypot(re,im)*sin((random(1)*2-1)*6.283)':win_size=1024:overlap=0.75,highpass=f=1400,volume=0.24[breath];" +
      '[high][low][breath]amix=inputs=3:normalize=0,acompressor=threshold=0.1:ratio=2.5:attack=15:release=250[out]',
    room: { seconds: 3, delay: 0.07, dark: 3200, low: 240, wet: 0.34 },
  },
  // Six of the people of Handover.
  crowd1: { voice: 'Aria', prefix: '[British accent]', chain: 'highpass=f=120,equalizer=f=3000:t=q:w=1:g=1.5,acompressor=threshold=0.1:ratio=2.5:attack=6:release=110' },
  crowd2: { voice: 'Laura', prefix: '[British accent]', tape: 1.05, chain: 'highpass=f=140,equalizer=f=1700:t=q:w=1.2:g=2,highshelf=f=7000:g=2,acompressor=threshold=0.1:ratio=2.5:attack=6:release=110' },
  crowd3: { voice: 'Eric', prefix: '[British accent]', tape: 0.98, chain: 'highpass=f=90,equalizer=f=700:t=q:w=1.2:g=2,equalizer=f=2700:t=q:w=1:g=1,acompressor=threshold=0.1:ratio=2.5:attack=6:release=110' },
  // Has been shouting since this morning.
  crowd4: { voice: 'Harry', prefix: '[British accent]', tape: 1.06, chain: 'highpass=f=200,volume=2.2,asoftclip=type=tanh:threshold=0.55:oversample=4,equalizer=f=1900:t=q:w=1:g=3,equalizer=f=350:t=q:w=1:g=-3,acompressor=threshold=0.12:ratio=3:attack=3:release=80' },
  crowd5: { voice: 'Michael', prefix: '[British accent]', tape: 0.97, chain: 'highpass=f=80,equalizer=f=480:t=q:w=1.1:g=2.5,equalizer=f=3600:t=q:w=1:g=-1.5,acompressor=threshold=0.1:ratio=2.5:attack=8:release=140' },
  crowd6: { voice: 'Brian', prefix: '[British accent]', tape: 0.93, chain: 'highpass=f=60,equalizer=f=140:t=q:w=0.8:g=4,equalizer=f=1000:t=q:w=1:g=2,volume=1.6,asoftclip=type=tanh:threshold=0.8:oversample=4,acompressor=threshold=0.1:ratio=3:attack=6:release=130' },
};

/** Settings every take shares. Stability 0.5 is the service's "natural": 0 wanders, 1 flattens the jokes. */
export const SETTINGS = { stability: 0.5, similarity: 0.8, style: 0, seed: 7 };

/** Who was heard for which part, and on which line. `prefix` goes in front of the line's own directions. */
export const AUDITIONS = {
  nana: { line: 'armsCall.beige', voices: ['Dorothy', 'Matilda', 'Lily', 'Glinda'] },
  pip: { line: 'arms.best', voices: ['Gigi', 'Mimi', 'Jessica'] },
  mayor: { line: 'hat.tall', voices: ['Daniel', 'Roger', 'Bill', 'Joseph'] },
  norm: { line: 'ticket.fourThings', voices: ['Callum', 'Chris', 'Eric', 'Daniel', 'Joseph', 'Dave'] },
  perigee: { line: 'cow.letters', prefix: '[British accent]', voices: ['Alice', 'Laura', 'Aria', 'Freya'] },
  legs: { line: 'legs.howLost', voices: ['Roger', 'River', 'Charlotte', 'Callum'] },
  olive: { line: 'pizzaRadio.street', voices: ['Charlotte', 'Glinda', 'Aria', 'Serena'] },
  bo: { line: 'cow.twelve', voices: ['Fin', 'James', 'Clyde', 'Brian'] },
  moon: { line: 'moon.looking', voices: ['Brian', 'River', 'Sarah', 'Lily'] },
  director: { line: 'advert.hand2', voices: ['Harry', 'Dave', 'Charlie', 'Jeremy'] },
  crowd1: { line: 'bark.a4', prefix: '[British accent]', voices: ['Alice', 'Jessica', 'Dorothy'] },
  crowd2: { line: 'bark.b3', prefix: '[British accent]', voices: ['Grace', 'Laura', 'Sarah'] },
  crowd3: { line: 'bark.c3', prefix: '[British accent]', voices: ['Eric', 'Joseph', 'Will'] },
  crowd4: { line: 'bark.d6', prefix: '[British accent]', voices: ['Harry', 'Liam', 'Jeremy'] },
  crowd5: { line: 'bark.e6', prefix: '[British accent]', voices: ['Bill', 'Michael', 'James'] },
  crowd6: { line: 'bark.f3', prefix: '[British accent]', voices: ['Arnold', 'Brian', 'Clyde'] },
  // A second look at the parts the first round left open.
  gary2: { line: 'advert.normal', voices: ['George'] },
  nana2: { line: 'armsCall.yes', voices: ['Dorothy', 'Lily'] },
  pip2: { line: 'arms.cat', prefix: '[British]', voices: ['Gigi', 'Jessica', 'Laura', 'Dorothy'] },
  olive2: { line: 'pizzaRadio.street', voices: ['Lily', 'Alice'] },
  bo2: { line: 'cow.dunno', prefix: '[West Country accent]', voices: ['James', 'Clyde', 'Fin', 'Bill'] },
  legs2: { line: 'legs.stroll', voices: ['Charlotte', 'River'] },
};
