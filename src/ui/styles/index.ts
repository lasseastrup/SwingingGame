/** Every style sheet of the interface as one string, for the one `<style>` it puts on the page. */
import { FONT_CSS } from '../lettering/font';
import base from './base.css?inline';
import hud from './hud.css?inline';
import story from './story.css?inline';
import title from './title.css?inline';
import old from '../ui.css?inline';

export const css = [FONT_CSS, old, base, hud, title, story].join('\n');
