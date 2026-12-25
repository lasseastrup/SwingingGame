/** What the stand-by card says (`standBy.ts`): first what is the matter, then what helps. */
export const STAND_BY = Object.freeze({
  /** Kept from this page for a while, because it was lost twice. */
  blocked: Object.freeze({
    why: 'The graphics card dropped the picture twice. The browser saw it, and is keeping the two of them apart for two minutes.',
    key: 'Press this, and the picture is back at once.',
    phone: 'Close the game and open it again, and the picture is back at once.',
    wait: 'Or wait for this long. Then it comes back by itself.',
    late: 'Any moment now. It is only being careful.',
  }),
  /** There is none to be had. */
  off: Object.freeze({
    why: 'The browser has no graphics card for the game just now. The planet is still there. It is only dark.',
    again: 'Close the whole browser, and open it again.',
    setting: 'Still dark? Look for “graphics acceleration” in the browser’s settings. It has to be on.',
    phone: 'Still dark? Then it is the phone that wants a restart. It has been a long day.',
  }),
  /** It can be had back. */
  ready: Object.freeze({
    why: 'The graphics card has a firm grip again.',
    button: 'Picture, please',
  }),
  saved: 'Nothing is lost: the story is where you left it.',
});
