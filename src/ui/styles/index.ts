/** Every style sheet of the interface as one string, for the one `<style>` it puts on the page. */
import { FONT_CSS } from '../lettering/font';
import base from './base.css?inline';
import hud from './hud.css?inline';
import story from './story.css?inline';
import title from './title.css?inline';
import menus from './menus.css?inline';
import meta from './meta.css?inline';
import map from './map.css?inline';
import photo from './photo.css?inline';
import moments from './moments.css?inline';

export const css = [FONT_CSS, base, hud, title, story, menus, meta, map, photo, moments].join('\n');
