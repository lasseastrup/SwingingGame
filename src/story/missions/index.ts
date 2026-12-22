/** The missions, in order (VISION §4). */
import type { Mission } from '../mission';
import { arms } from './arms';
import { cow } from './cow';
import { disguise } from './disguise';
import { friends } from './friends';
import { hat } from './hat';
import { legs } from './legs';
import { moon } from './moon';
import { nana } from './nana';
import { pizza } from './pizza';
import { ticket } from './ticket';

export const MISSIONS: readonly Mission[] = [arms, pizza, hat, legs, ticket, cow, disguise, friends, moon, nana];
