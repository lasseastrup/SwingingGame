/** A short take for trying the film camera itself: the high street, a title card, a few seconds of play. */
export async function run(film) {
  await film.sandbox('settings', { tutorialDone: true, timeOfDay: 'golden' });
  await film.sandbox('gameClock');
  await film.roll();
  await film.sandbox('mission', 'pizza', ['arms']);
  await film.skip(0.5);
  await film.shot('probe', Number(process.env.SECONDS ?? 1));
}
