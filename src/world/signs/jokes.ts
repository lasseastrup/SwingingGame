/**
 * Everything written on the city's walls, in the voice of VISION §3: deadpan world, absurd fact, short, kind. Nothing
 * here is a real brand or person. Shops first, by the kind of street they belong in; then the signs that hang and
 * glow; then the posters, the billboards and what replaces them as the car becomes famous.
 *
 * Capitals only, in the letters of font.ts. A shop's second line is smaller, and usually the joke.
 */
import type { DistrictId } from '../../contracts/city';
import type { Display } from '../buildings/facade';

/** How a sign is written: painted boards in several manners, or neon. */
export type Manner = 'board' | 'cream' | 'neon' | 'gilt' | 'slab' | 'script' | 'round' | 'stripe' | 'stencil';

export interface Shop {
  name: string;
  line?: string;
  manner: Manner;
  /** Drawn with a twist of its own: blurred, upside down, cut off, or with nothing on it. */
  trick?: 'blur' | 'flip' | 'cut' | 'blank' | 'crooked';
  /** Where it trades; anywhere if it does not say. */
  at?: readonly DistrictId[];
  /** What it can have in its window; anything at all if it does not say. */
  sells?: readonly Display[];
}

const TOWN: readonly DistrictId[] = ['oldtown', 'residential'];
const BUSY: readonly DistrictId[] = ['downtown', 'midtown'];
const QUAY: readonly DistrictId[] = ['harbour'];

export const SHOPS: readonly Shop[] = [
  { name: "BOB'S PRETTY GOOD HATS", manner: 'board', sells: ['hats'] },
  { name: 'LAWYER', line: '(ALSO BAGELS)', manner: 'gilt', sells: ['bread'] },
  { name: 'THE SECOND BANK', manner: 'gilt', at: BUSY },
  { name: 'THE FIRST BANK', line: 'CLOSED FOR SECOND THOUGHTS', manner: 'gilt', at: BUSY },
  { name: 'NORMAL MOTORS', line: 'NOTHING TO SEE HERE', manner: 'slab', at: BUSY, sells: ['toys'] },
  { name: 'SLICE OF LIFE', line: 'PIZZA', manner: 'script', sells: ['bread', 'cheese'] },
  { name: "TUESDAY'S", line: 'CLOSED TUESDAYS', manner: 'round', sells: ['cakes', 'tins'] },
  { name: 'THE OTHER BAKERY', manner: 'cream', sells: ['bread', 'cakes'] },
  { name: 'HALF A SANDWICH', line: 'FULL PRICE', manner: 'board', sells: ['bread', 'cheese'] },
  { name: 'SOUP.', line: 'JUST SOUP.', manner: 'cream', sells: ['tins'] },
  { name: 'LEFT SHOES', line: 'RIGHT SHOES ACROSS TOWN', manner: 'board', sells: ['shoes'] },
  { name: 'RIGHT SHOES', line: 'LEFT SHOES ACROSS TOWN', manner: 'board', sells: ['shoes'] },
  { name: 'KEYS CUT', line: 'LOCKS FORGIVEN', manner: 'slab', sells: ['lamps', 'tins'] },
  { name: 'DOORS', line: 'PLEASE USE WINDOW', manner: 'board' },
  { name: 'WINDOWS', line: 'PLEASE USE DOOR', manner: 'board' },
  { name: 'QUIET DRUMS', manner: 'neon', sells: ['guitars'] },
  { name: 'PRE-OWNED MIRRORS', line: 'SLIGHTLY SEEN', manner: 'cream', sells: ['barber'] },
  { name: 'SPARE TIME', line: 'SOLD BY THE HOUR', manner: 'gilt' },
  { name: 'CHAIRS', line: 'TRY SITTING', manner: 'round', sells: ['barber', 'lamps'] },
  { name: 'DENTIST', line: "IT'S FINE", manner: 'cream', sells: ['barber', 'fish'] },
  { name: 'THE BIG SMALL SHOP', manner: 'round' },
  { name: 'THE SMALL BIG SHOP', manner: 'round' },
  { name: 'GRAVITY SUPPLIES', line: 'SINCE ALWAYS', manner: 'slab', at: BUSY },
  { name: 'MOSTLY LAMPS', manner: 'neon', sells: ['lamps'] },
  { name: 'EMERGENCY CAKE', line: 'OPEN ALL NIGHT', manner: 'neon', sells: ['cakes'] },
  { name: 'NAPS', line: 'BY APPOINTMENT', manner: 'script', sells: ['lamps'] },
  { name: 'BEIGE', line: '& OTHER EXCITEMENTS', manner: 'cream', sells: ['hats', 'shoes', 'tins'] },
  { name: 'A SHOP', manner: 'board' },
  { name: 'ANOTHER SHOP', manner: 'board' },
  { name: 'MUSEUM OF THIS STREET', manner: 'gilt', at: TOWN, sells: ['books', 'shoes', 'hats', 'lamps'] },
  { name: 'LOST PROPERTY', line: 'PLEASE LOSE MORE', manner: 'slab', sells: ['hats', 'shoes', 'toys'] },
  { name: 'THE HANDOVER', line: 'NEWS, EVENTUALLY', manner: 'gilt', at: BUSY, sells: ['books', 'screens'] },
  { name: 'PIGEON POST', line: 'ASK A PIGEON', manner: 'round', sells: ['books', 'bread'] },
  { name: 'HAIRCUTS', line: 'BOTH KINDS', manner: 'stripe', sells: ['barber'] },
  { name: "UNCLE'S AUNT'S DINER", manner: 'neon', sells: ['cakes', 'tins'] },
  { name: 'TOFU?', line: 'YES.', manner: 'round', sells: ['cheese', 'tins'] },
  { name: 'ROUND TABLES', line: '(AND ONE SQUARE)', manner: 'cream', sells: ['lamps', 'cheese'] },
  { name: 'OPTICIAN', manner: 'cream', trick: 'blur', sells: ['screens', 'books'] },
  { name: 'SPELING SCHOOL', manner: 'board', sells: ['books'] },
  { name: 'PUNCTUALITY CLUB', line: 'BACK IN 5 MINUTES', manner: 'gilt' },
  { name: 'ANONYMOUS FLOWERS', line: 'FROM YOU KNOW WHO', manner: 'script', at: TOWN, sells: ['flowers'] },
  { name: 'TEA', line: 'COFFEE BY PERMISSION', manner: 'script', sells: ['cakes', 'bread'] },
  { name: 'COFFEE', line: 'STRONG OPINIONS', manner: 'board', sells: ['cakes', 'bread'] },
  { name: 'PLANTS', line: "THEY'RE LISTENING", manner: 'round', sells: ['flowers'] },
  { name: 'BALLOONS', line: '(THE HEAVY KIND)', manner: 'round', sells: ['toys'] },
  { name: 'KITES', line: 'WIND NOT INCLUDED', manner: 'script', at: TOWN, sells: ['toys'] },
  { name: 'MAPS', line: 'YOU ARE HERE', manner: 'slab', sells: ['books'] },
  { name: 'CHEESE', line: '& CONSEQUENCES', manner: 'board', at: TOWN, sells: ['cheese'] },
  { name: 'BUTTONS', line: 'SOME ASSEMBLY', manner: 'cream', sells: ['tins', 'hats'] },
  { name: 'WOOL', line: 'GATHERING', manner: 'script', at: TOWN, sells: ['hats', 'toys'] },
  { name: 'THE TALL CAFE', line: 'MIND YOUR HEAD', manner: 'board', sells: ['cakes', 'bread'] },
  { name: 'FIRST-HAND GLOVES', manner: 'cream', sells: ['shoes', 'hats'] },
  { name: 'HARDWARE', line: '& FEELINGS', manner: 'slab', sells: ['tins', 'lamps'] },
  { name: 'PETS', line: '(THEY CHOOSE YOU)', manner: 'round', sells: ['fish', 'toys'] },
  { name: 'MISTER BUSINESS', line: 'BUSINESS', manner: 'gilt', at: BUSY },
  { name: 'ACCOUNTANT', line: 'THE FUN ONE', manner: 'neon' },
  { name: 'ACCOUNTANT', line: 'THE SERIOUS ONE', manner: 'gilt' },
  { name: 'CAR WASH', line: 'HANDS FREE', manner: 'stripe', sells: ['laundry'] },
  { name: 'ELBOW GREASE', line: 'BY THE TIN', manner: 'slab', sells: ['tins'] },
  { name: 'SCISSORS', line: 'BEATS PAPER', manner: 'board', sells: ['barber'] },
  { name: 'PAPER', line: 'BEATS ROCK', manner: 'board', sells: ['books'] },
  { name: 'ROCKS', line: 'BEAT SCISSORS', manner: 'board' },
  { name: 'STAIRS', line: 'GOING UP', manner: 'slab' },
  { name: 'LIFT MUSIC', line: 'LIVE', manner: 'neon', at: BUSY, sells: ['guitars'] },
  { name: 'BREAD', line: 'STILL WARM', manner: 'cream', at: TOWN, sells: ['bread'] },
  { name: 'CRUMBS', line: "YESTERDAY'S BREAD", manner: 'cream', sells: ['bread'] },
  { name: 'JAM', line: 'NOT TRAFFIC', manner: 'script', sells: ['tins', 'fruit'] },
  { name: 'PICKLES', line: "IT'S A LONG STORY", manner: 'board', sells: ['tins', 'fruit'] },
  { name: 'RUGS', line: 'PULLED GENTLY', manner: 'gilt', sells: ['lamps'] },
  { name: 'TRAVEL AGENT', line: 'STAY A WHILE', manner: 'round', sells: ['screens', 'books'] },
  { name: 'ICE CREAM', line: 'THERE IS ALSO WINTER', manner: 'stripe', sells: ['cakes'] },
  { name: 'WAITING ROOM', line: '(NOT ATTACHED TO ANYTHING)', manner: 'cream', sells: ['barber', 'fish'] },
  { name: 'SPOONS', line: 'ASK ABOUT FORKS', manner: 'slab' },
  { name: 'FORKS', line: 'ASK ABOUT SPOONS', manner: 'slab' },
  { name: 'ADVICE', line: 'FREE. WORTH IT.', manner: 'cream', sells: ['books', 'screens'] },
  { name: 'MOON CHEESE', line: 'LOCAL', manner: 'neon', sells: ['cheese'] },
  { name: 'TELESCOPES', line: 'TRY IT AT HOME', manner: 'gilt', sells: ['screens', 'lamps'] },
  { name: 'VERY TALL HATS', line: 'BY APPOINTMENT TO THE MAYOR', manner: 'gilt', sells: ['hats'] },
  { name: 'NANA KNITS', line: 'SLEEVES, ANY LENGTH', manner: 'script', sells: ['hats', 'toys'] },
  { name: 'GLOVES', line: 'ALL SIZES. ALL.', manner: 'board', sells: ['shoes', 'hats'] },
  { name: 'DEPT. OF NORMAL VEHICLES', line: 'TAKE A NUMBER', manner: 'slab', at: BUSY, sells: ['toys', 'screens'] },
  { name: 'HANDRAILS', line: 'BRING HANDS', manner: 'slab' },
  { name: 'PIANO TUNER', line: 'HMMMMMM', manner: 'script', sells: ['guitars'] },
  { name: 'A VERY LONG SIGN THAT DID NOT QUITE FIT', manner: 'board', trick: 'cut' },
  { name: 'UPSIDE DOWN CAKE', manner: 'script', trick: 'flip', sells: ['cakes'] },
  { name: 'SIGN SHOP', manner: 'cream', trick: 'blank' },
  { name: 'PICTURE HANGING', line: 'PERFECT EVERY TIME', manner: 'cream', trick: 'crooked' },
  { name: 'THE EMPTY SHOP', line: 'NEW STOCK DAILY', manner: 'board', sells: ['tins', 'cheese', 'hats'] },
  { name: 'PLUMBER', line: 'DRY HUMOUR', manner: 'slab', sells: ['laundry'] },
  { name: 'LADDERS', line: 'STEP IN', manner: 'slab' },
  { name: 'BOOKS', line: 'HE DID IT', manner: 'gilt', sells: ['books'] },
  { name: 'MORE BOOKS', line: 'NO, SHE DID', manner: 'gilt', sells: ['books'] },
  { name: 'BEDS', line: 'KEEP IT DOWN', manner: 'round' },
  { name: 'CLOCKS', line: 'ABOUT TIME', manner: 'gilt', sells: ['screens', 'lamps'] },
  { name: 'LONG NOODLES', manner: 'neon', sells: ['tins'] },
  { name: 'DUMPLINGS', line: 'YES, THERE ARE MORE', manner: 'neon', sells: ['bread', 'cakes'] },
  { name: 'CURRY', line: 'MEDIUM, HE SAID', manner: 'board', sells: ['tins'] },
  { name: 'SALAD', line: 'IF YOU MUST', manner: 'round', sells: ['fruit'] },
  { name: 'PANCAKES', line: 'STACKED IN YOUR FAVOUR', manner: 'stripe', sells: ['cakes'] },
  { name: 'GOOD TOAST', manner: 'cream', sells: ['bread'] },
  { name: 'BETTER TOAST', manner: 'cream', sells: ['bread'] },
  { name: 'BEST TOAST', line: '(WE CAME SECOND)', manner: 'cream', sells: ['bread'] },
  { name: 'THE LAST RECORD SHOP', line: 'THERE IS ONE MORE', manner: 'neon', sells: ['guitars', 'screens'] },
  { name: 'TROUSERS & SONS', manner: 'gilt', sells: ['hats', 'shoes'] },
  { name: 'SHIRTS', line: 'SHOES OPTIONAL', manner: 'board', sells: ['hats', 'shoes'] },
  { name: 'PARTY SUPPLIES', line: 'CALM DOWN', manner: 'round', sells: ['toys', 'hats'] },
  { name: 'FURNITURE', line: 'SIT. STAY.', manner: 'slab', sells: ['lamps'] },
  { name: 'ONE BIG CARROT', manner: 'cream', at: TOWN, sells: ['fruit'] },
  { name: 'UMBRELLAS', line: 'WE KNEW YOU WOULD BE BACK', manner: 'board' },
  { name: 'SECRET AGENCY', line: '(PLEASE RING)', manner: 'cream', sells: ['flowers', 'fish'] },
  { name: 'THE CORNER SHOP', line: 'WE MOVED', manner: 'board', sells: ['fruit', 'tins'] },
  { name: 'STATIONERY', line: 'NOT MOVING', manner: 'gilt', sells: ['books'] },
  { name: 'BUBBLE WRAP', line: 'USED', manner: 'round' },
  { name: 'YOGA', line: 'FOR ONE HOUR I LIE DOWN', manner: 'script', sells: ['laundry', 'flowers'] },
  { name: 'GYM', line: '(STAIRS ONLY)', manner: 'slab', sells: ['laundry'] },
  { name: 'WISHING WELLS', line: 'EXACT CHANGE', manner: 'gilt', at: TOWN },
  { name: 'ODD SOCKS', line: 'EVEN SOCKS EXTRA', manner: 'round', sells: ['shoes'] },
  { name: 'WALLPAPER', line: 'ON THE OTHER WALL', manner: 'cream' },
  { name: 'SMALL TALK', line: 'WARM, ISN\'T IT', manner: 'script', sells: ['flowers', 'cakes'] },
  { name: 'THE SHY CHEF', line: 'PLEASE LOOK AWAY', manner: 'board', sells: ['cheese', 'tins'] },
  { name: 'PRETZELS', line: 'NOT STRAIGHTFORWARD', manner: 'slab', sells: ['bread'] },
  { name: 'LEMONS', line: 'WE ALSO SELL LEMONADE NOW', manner: 'stripe', sells: ['fruit'] },
  { name: 'ECHO PROOFING', line: 'PROOFING', manner: 'slab', at: BUSY },
  { name: 'FISH', line: 'THEY WERE HERE FIRST', manner: 'board', at: ['harbour', 'oldtown'], sells: ['fish'] },
  { name: 'ROPE', line: 'KNOTS EXTRA', manner: 'stencil', at: QUAY, sells: ['tins'] },
  { name: 'ANCHORS', line: 'HEAVILY REDUCED', manner: 'stencil', at: QUAY },
  { name: 'SAILS', line: 'NOW ON', manner: 'stencil', at: QUAY },
  { name: 'CRANES', line: 'THE BIRD KIND', manner: 'stencil', at: QUAY, sells: ['toys'] },
  { name: 'WAREHOUSE 4', line: 'HAS ANYONE SEEN 3', manner: 'stencil', at: QUAY },
  { name: 'WAREHOUSE OF WARES', manner: 'stencil', at: QUAY },
  { name: 'LIGHTHOUSE KEEPER', line: 'LIGHT LUNCHES', manner: 'stencil', at: QUAY, sells: ['lamps', 'cakes'] },
  { name: 'BOXES', line: '(CONTENTS: BOXES)', manner: 'stencil', at: QUAY },
  { name: 'IMPORT', line: 'EXPORT AROUND THE BACK', manner: 'stencil', at: QUAY },
  { name: 'NORMAL MOTORS WORKS', line: 'CARS BUILT HERE: 1', manner: 'stencil', at: QUAY },
];

/** The small signs that hang out over the pavement: a picture, or a word that fits one. */
export type IconName =
  | 'hat' | 'pizza' | 'bagel' | 'key' | 'scissors' | 'cup' | 'cake' | 'fish' | 'boot' | 'book' | 'note' | 'tooth'
  | 'glasses' | 'moon' | 'cow' | 'cat' | 'glove' | 'sock' | 'toast' | 'umbrella' | 'bed' | 'clock' | 'soup' | 'car'
  | 'carArms' | 'hand' | 'star' | 'sun' | 'chair' | 'carrot' | 'anchor' | 'flower' | 'bulb' | 'heart';

export const BLADES: readonly { icon: IconName; sells: readonly Display[] }[] = [
  { icon: 'hat', sells: ['hats'] },
  { icon: 'pizza', sells: ['bread', 'cheese'] },
  { icon: 'bagel', sells: ['bread'] },
  { icon: 'key', sells: ['lamps', 'tins'] },
  { icon: 'scissors', sells: ['barber'] },
  { icon: 'cup', sells: ['cakes', 'bread'] },
  { icon: 'cake', sells: ['cakes'] },
  { icon: 'fish', sells: ['fish'] },
  { icon: 'boot', sells: ['shoes'] },
  { icon: 'book', sells: ['books'] },
  { icon: 'note', sells: ['guitars'] },
  { icon: 'tooth', sells: ['barber'] },
  { icon: 'glasses', sells: ['books', 'screens'] },
  { icon: 'umbrella', sells: ['hats'] },
  { icon: 'bed', sells: ['lamps', 'laundry'] },
  { icon: 'clock', sells: ['screens'] },
  { icon: 'soup', sells: ['tins'] },
  { icon: 'chair', sells: ['barber', 'lamps'] },
  { icon: 'carrot', sells: ['fruit'] },
  { icon: 'flower', sells: ['flowers'] },
  { icon: 'bulb', sells: ['lamps'] },
  { icon: 'sock', sells: ['laundry', 'shoes'] },
  { icon: 'cat', sells: ['toys', 'fish'] },
  { icon: 'anchor', sells: ['fish', 'tins'] },
];

/** Upright neon, read from the top down. */
export const NEON: readonly string[] = [
  'HOTEL', 'HOTEL?', 'DINER', 'SOUP', 'NAPS', 'BAGELS', 'JAZZ-ISH', 'BOWLING', 'CINEMA', 'HATS', 'PIES', 'DANCE',
  'ARCADE', 'NOODLES', 'YES', 'LATE', 'MAGIC', 'TOAST', 'PIANO', 'OPEN-ISH',
];

export interface Poster {
  lines: readonly string[];
  icon?: IconName;
  fame?: boolean;
}

export const POSTERS: readonly Poster[] = [
  { lines: ['LOST:', 'ONE SOCK', 'REWARD:', 'OTHER SOCK'], icon: 'sock' },
  { lines: ['YARD SALE', 'WHOLE YARD'] },
  { lines: ['TONIGHT:', 'TOMORROW', 'A PLAY'], icon: 'moon' },
  { lines: ['THE QUIET', 'BAND', 'LIVE'], icon: 'note' },
  { lines: ['CHESS IN', 'THE PARK', 'BRING A PAWN'] },
  { lines: ['COW SEEN', 'FLOATING', 'NOT WORRIED'], icon: 'cow' },
  { lines: ['TUG OF WAR', 'NEEDS', 'OTHER SIDE'] },
  { lines: ['LEARN', 'PATIENCE', 'IN 10 YEARS'], icon: 'clock' },
  { lines: ['FOUND:', 'A KEY', 'NOW LOST'], icon: 'key' },
  { lines: ['STAR SHOW', 'WITH PROF.', 'PERIGEE'], icon: 'star' },
  { lines: ['POST', 'NO', 'BILLS', 'SORRY, BILL'] },
  { lines: ['BIG HAT', 'PARADE', 'DUCK'], icon: 'hat' },
];

/** What some of the posters become as the car is talked about: one for each, in their order. */
export const FAME_POSTERS: readonly Poster[] = [
  { lines: ['SEEN:', 'CAR', 'HAS ARMS', 'ARMS: 2'], icon: 'carArms' },
  { lines: ['HE HELD', 'THE DOOR', 'THANK YOU'], icon: 'hand' },
  { lines: ['TONIGHT:', 'CAR?', 'A PLAY'], icon: 'carArms' },
  { lines: ['WAVE BACK', 'IT IS', 'ONLY POLITE'], icon: 'hand' },
  { lines: ['ARM', 'WRESTLING', 'CANCELLED', 'HE WON'], icon: 'hand' },
  { lines: ['COW SEEN', 'WAVING', 'AT CAR'], icon: 'cow' },
  { lines: ['TUG OF WAR', 'OTHER SIDE', 'FOUND'], icon: 'carArms' },
  { lines: ['LEARN TO', 'HIGH FIVE', 'A CAR'], icon: 'hand' },
  { lines: ['GLOVES', 'FOR CARS', 'FINALLY'], icon: 'glove' },
  { lines: ['THE MOON', 'WANTS ITS', 'ARMS BACK', '(NO RUSH)'], icon: 'moon' },
  { lines: ['POST', 'NO', 'BILLS', 'CAR FINE'] },
  { lines: ['HATS FOR', 'BONNETS', 'AT BOB\'S'], icon: 'hat' },
];

export interface Advert {
  /** The big line or two, and what is under it. */
  head: readonly string[];
  small?: string;
  icon?: IconName;
  back: string;
  ink: string;
  spot: string;
}

const NAVY = '#16204a', CREAM = '#fbefd9', CORAL = '#ef6f5e', TEAL = '#1f8f8a', MUSTARD = '#d9a13b', PINK = '#f3b3b0', SKY = '#8fc4d8', PLUM = '#5d2f5b', SAGE = '#8fb08a', RED = '#b5323c';

export const ADVERTS: readonly Advert[] = [
  { head: ['ONE PREVIOUS', 'CAR'], small: 'NORMAL MOTORS', icon: 'car', back: CREAM, ink: NAVY, spot: CORAL },
  { head: ["IT'S PIZZA."], small: 'SLICE OF LIFE', icon: 'pizza', back: RED, ink: CREAM, spot: MUSTARD },
  { head: ['VISIT THE MOON', "IT'S UP."], icon: 'moon', back: NAVY, ink: CREAM, spot: MUSTARD },
  { head: ['THIS BILLBOARD IS', '12 METRES WIDE'], back: MUSTARD, ink: NAVY, spot: CREAM },
  { head: ['SLEEP'], small: 'TRY IT TONIGHT', icon: 'bed', back: '#2b3a78', ink: '#d8e4ff', spot: SKY },
  { head: ['TOAST'], small: 'NOW BIGGER THAN BREAD', icon: 'toast', back: TEAL, ink: CREAM, spot: MUSTARD },
  { head: ['PRETTY', 'GOOD HATS'], small: "BOB'S. ON HEADS NOW.", icon: 'hat', back: PINK, ink: PLUM, spot: CORAL },
  { head: ['READ IT AFTER', 'IT HAPPENS'], small: 'THE HANDOVER', back: '#ece6d8', ink: '#22222a', spot: RED },
  { head: ['HAVE YOU COUNTED', 'YOUR WHEELS?'], small: 'DEPT. OF NORMAL VEHICLES', icon: 'car', back: SAGE, ink: '#20331f', spot: CREAM },
  { head: ['SOUP'], small: 'THINK ABOUT IT', icon: 'soup', back: CORAL, ink: CREAM, spot: NAVY },
  { head: ['DAVE'], small: '(HE PAID FOR THIS)', back: SKY, ink: NAVY, spot: CORAL },
  { head: ['HIGHER', 'THAN EVER'], small: "FARMER BO'S MILK", icon: 'cow', back: '#a9d3e0', ink: '#22405c', spot: CREAM },
  { head: ['QUIET PLEASE'], small: 'BILLBOARD SLEEPING', back: PLUM, ink: '#f0d9e6', spot: MUSTARD },
  { head: ['IF YOU CAN READ', 'THIS, HELLO'], back: '#f0e2c4', ink: TEAL, spot: CORAL },
];

/** What each advert above turns into, by and by, as the car becomes famous: one for each, in their order. */
export const FAME_ADVERTS: readonly Advert[] = [
  { head: ['WE MEANT', 'TO DO THAT'], small: 'NORMAL MOTORS', icon: 'carArms', back: CREAM, ink: NAVY, spot: CORAL },
  { head: ['DELIVERED', 'BY HAND.'], small: 'SLICE OF LIFE', icon: 'pizza', back: RED, ink: CREAM, spot: MUSTARD },
  { head: ['PROUD SPONSOR', 'OF HIS ARMS'], small: 'THE MOON', icon: 'moon', back: NAVY, ink: CREAM, spot: MUSTARD },
  { head: ['CAR WITH', 'ARMS?'], small: "HE'S JUST LIKE US.", icon: 'carArms', back: TEAL, ink: CREAM, spot: MUSTARD },
  { head: ['HE SLEEPS IN', 'A GARAGE'], small: 'SO CAN YOU. BEDS.', icon: 'bed', back: '#2b3a78', ink: '#d8e4ff', spot: SKY },
  { head: ['ARMS'], small: 'NOW ON CARS', icon: 'hand', back: CORAL, ink: CREAM, spot: NAVY },
  { head: ['HATS FOR', 'BONNETS'], small: "BOB'S. PRETTY GOOD.", icon: 'hat', back: PINK, ink: PLUM, spot: CORAL },
  { head: ['CAR DOES', 'THING'], small: 'THE HANDOVER. DAILY NOW.', icon: 'carArms', back: '#ece6d8', ink: '#22222a', spot: RED },
  { head: ['ARMS', 'ARE FINE'], small: 'D.N.V. HAS CHECKED', icon: 'hand', back: SAGE, ink: '#20331f', spot: CREAM },
  { head: ['THE SOUP HE', 'POINTED AT'], icon: 'soup', back: CORAL, ink: CREAM, spot: NAVY },
  { head: ['DAVE'], small: '(HAS MET THE CAR)', back: SKY, ink: NAVY, spot: CORAL },
  { head: ['SLEEVES,', 'FINALLY'], small: 'NANA KNITS', icon: 'glove', back: '#a9d3e0', ink: '#22405c', spot: CREAM },
  { head: ['THANK YOU FOR', 'NOT SWINGING'], small: 'WE GAVE UP', back: PLUM, ink: '#f0d9e6', spot: MUSTARD },
  { head: ['HIGH', 'FIVE'], small: 'ON A STREET NEAR YOU', icon: 'hand', back: '#f0e2c4', ink: TEAL, spot: CORAL },
];

/** Letters that stand on roofs. */
export const ROOF_LETTERS: readonly string[] = [
  'HANDOVER', 'NORMAL MOTORS', 'HOTEL PROBABLY', 'THE SECOND BANK', 'SOUP CO.', 'BIG TOAST', 'HELLO', 'MOSTLY LAMPS',
];

/** Round the foot of the Needle's spire, a side each, for whoever has climbed that far. */
export const NEEDLE_WORDS: readonly string[] = ['WELL DONE', 'NOW WHAT', 'YOU ARE HERE', 'MIND THE STEP'];

/** Cut in stone, on the squares: the plinth's while it is empty, and once it is not; two sculptures', the fountain's, the anchor's. */
export const PLAQUES: readonly { head: string; small: string }[] = [
  { head: 'STATUE TO FOLLOW', small: 'THE COUNCIL REMAINS HOPEFUL' },
  { head: 'CAR WITH ARMS', small: 'NOT TO SCALE. SEE ARMS.' },
  { head: 'UNTITLED', small: '(TITLE ALSO LOST)' },
  { head: 'THIS WAY UP', small: '(WE THINK)' },
  { head: 'WISHES PENDING', small: 'COINS WELCOME' },
  { head: 'LOST ANCHOR', small: 'SHIP STILL LOOKING' },
];

/** On doormats. */
export const DOORMAT = ["OH. IT'S", 'YOU'] as const;

/** What is painted on whole walls. */
export const MURALS = ['hands', 'whale', 'cow', 'hello', 'flowers', 'moon'] as const;
export type Mural = (typeof MURALS)[number];

/** What runs round the news strips downtown, before the car gives them something to say; and after. */
export const NEWS: readonly string[] = [
  'NOTHING HAPPENED TODAY. MORE TOMORROW.',
  'WEATHER: YES.',
  "MAYOR'S HAT NOW TALLER THAN MAYOR.",
  'MOON STILL THERE.',
  'LOCAL PIGEON HAS NO COMMENT.',
  'TRAFFIC: SOME.',
  'SOCK FOUND. INQUIRIES CONTINUE.',
];
export const FAME_NEWS: readonly string[] = [
  'CAR HAS ARMS. ARMS HAVE CAR.',
  'EXPERTS AGREE: ARMS.',
  'D.N.V. MEASURES CAR. CAR MEASURES BACK.',
  'WAVE IF YOU SEE HIM. HE WAVES FIRST.',
  'MOON DENIES EVERYTHING.',
  'LOCAL PIGEON: "HE SEEMS NICE."',
];
