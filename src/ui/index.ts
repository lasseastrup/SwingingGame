/**
 * The game's UI (DESIGN §12): menus, HUD, tutorial prompts, loader, rotate card and the update
 * prompt, as plain DOM and CSS over the canvas. It receives data and emits callbacks; it knows
 * nothing about the simulation or the renderer. See README.md in this directory for the API.
 */
import type { ControlScheme, CueId, GameEvent, Hand, PlayerSnapshot, Progress, QualityLevel, Settings } from '../contracts/game';
import { css } from './styles';
import { MetaView, type MetaScreen } from './meta';
import { StoryView } from './story';
import { DAILY } from './copy/daily';
import { daysLine, sheetOf, todayOf } from './daily';
import { watchDevice } from './device';
import { h } from './dom';
import { Hud, type HudStick, type InputDevice } from './hud';
import { unit, type ControlsLayout } from './hud/layout';
import { Nav } from './nav';
import { Dialog, Loader, RotateCard, Toast } from './overlays';
import { isChallengeUnlocked, medalCounts, nextChallenge, recordChallengeResult } from './progress';
import { applyInsets, insetsFromSearch, measureInsets, type Insets } from './safeArea';
import { ChallengesScreen } from './screens/challenges';
import { CreditsScreen } from './screens/credits';
import { MenuScreen } from './screens/menu';
import { NewPlanetScreen } from './screens/newPlanet';
import { PauseScreen, type PauseOptions } from './screens/pause';
import { ResultsScreen } from './screens/results';
import { SettingsScreen, type SettingChange } from './screens/settings';
import { StandByCard, type StandByOptions } from './standBy';
import { Preferences } from './storage';
import { isUiTarget } from './target';
import type { TutorialStep } from './tutorial';
import { TutorialView } from './tutorialView';
import type { ChallengeDescriptor, HudInfo, ResultsData, ScreenName, UICallbacks, UIOptions } from './types';

export * from './types';
export { isUiTarget, UI_ATTR, UI_SELECTOR } from './target';
export type { HudStick, InputDevice } from './hud';
export { buttonAt, controlsLayout, unit, type ControlsLayout } from './hud/layout';
export { Preferences, MemoryStore, browserStore, loadSettings, saveSettings, loadProgress, saveProgress, newProgress, STORAGE_KEYS } from './storage';
export type { KeyValueStore } from './storage';
export { formatTime, formatTimeShort, formatKmh, kmh, formatDistance, parseSeed, randomSeed } from './format';
export { medalFor, recordChallengeResult, isChallengeUnlocked, nextChallenge, medalCounts, collectSpark, sparksCollected } from './progress';
export { TutorialMachine } from './tutorial';
export type { TutorialStep, TutorialSide, TutorialIcon } from './tutorial';
export { standardTutorial, type TutorialSource } from './tutorialScript';
export { parseInsets, type Insets } from './safeArea';
export { registerServiceWorker } from './pwa';
export { logoSvg } from './logo';
export type { PauseOptions, PauseStats } from './screens/pause';
export type { StandByOptions } from './standBy';

/** Screens that sit on the menu, and Back returns to whatever opened them. */
const SUBSCREENS = new Set<ScreenName>(['challenges', 'settings', 'newplanet', 'credits']);
/** Screens the app opens with something to show (`ui.meta`), and closes again. */
const META_SCREENS = new Set<ScreenName>(['garage', 'album', 'map', 'photo']);
const isMeta = (s: ScreenName): s is MetaScreen => META_SCREENS.has(s);

const WAY_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Escape']);

export interface UI {
  readonly root: HTMLElement;
  /** What the story asks for (contracts/story.ts). */
  readonly story: StoryView;
  /** Fame, garage, album, map, photo mode (contracts/meta.ts). */
  readonly meta: MetaView;
  /** Settings and progress, as saved on the device. */
  readonly prefs: Preferences;
  /** The screen on top. */
  readonly screen: ScreenName;
  /** Switch screens. Menu pages open over the menu, `pause` and `results` over the HUD. */
  show(screen: ScreenName): void;
  /** Go back one screen (the menu's Back buttons and Escape). */
  back(): void;
  /** Per frame: HUD and tutorial. */
  update(dt: number, snapshot: PlayerSnapshot, info?: HudInfo): void;
  /** Per game event: HUD flashes and tutorial conditions. */
  onEvent(e: GameEvent): void;
  readonly menu: {
    /** Continue instead of Play; `next` says with what, on the button: "CAR WITH HAT?". */
    setContinue(on: boolean, next?: string): void;
    setSeed(seed: number): void;
    /** The story is over: the logo has lost its question mark, for good. */
    setFinished(on: boolean): void;
  };
  readonly hud: {
    update(snapshot: PlayerSnapshot, info?: HudInfo): void;
    onEvent(e: GameEvent): void;
    /** Flash a hand straight from raw input (optional; events flash it too). */
    press(hand: Hand): void;
    /** Two hands' indicators, or the stick and the action button (DESIGN §2.4). */
    setControls(c: ControlScheme): void;
    /** The stick scheme, every frame: the stick as the input layer has it, and the action button. */
    setStick(stick: HudStick, actionHeld: boolean): void;
    /** The SLAP button, down or up. */
    setSlap(down: boolean): void;
    /** What the player is using, for the glyphs: thumbs, a keyboard, a gamepad. The interface finds out by itself, until it is told. */
    setInput(device: InputDevice): void;
    /** Where the stick and the two buttons are drawn (CSS px), for the input layer to feel them there. */
    readonly buttons: Readonly<ControlsLayout>;
    readonly visible: boolean;
  };
  readonly pause: { open(o?: PauseOptions): void };
  readonly results: {
    /** Show results computed elsewhere. */
    open(data: ResultsData): void;
    /** Record a finished run in progress (saved), then show its results. Null for an unknown id. */
    finish(challengeId: string, time: number): ResultsData | null;
  };
  readonly challenges: { set(list: readonly ChallengeDescriptor[]): void; list(): readonly ChallengeDescriptor[] };
  readonly tutorial: {
    /** Start prompting; when done or skipped, `settings.tutorialDone` is saved and `onTutorialDone` called. */
    start(steps: TutorialStep[]): void;
    update(dt: number): void;
    onEvent(e: GameEvent): void;
    skip(): void;
    /** Stop without finishing (nothing saved). */
    stop(): void;
    readonly active: boolean;
    /** The current step's id, or null; and whether it is prompting or praising. */
    readonly step: string | null;
    readonly phase: 'idle' | 'prompt' | 'praise' | 'done';
  };
  readonly loader: {
    show(label?: string, tip?: string): void;
    /** 0–1, with an optional stage label ("Raising the city"). */
    progress(fraction: number, label?: string): void;
    hide(): void;
    readonly visible: boolean;
  };
  /** There is no picture and none to be had: a card with what brings it back, over everything. `show` may be called every second. */
  readonly standBy: { show(o: StandByOptions): void; hide(): void };
  readonly rotate: {
    /** True while the rotate-your-phone card is up: keep the game paused. */
    readonly blocked: boolean;
    /** Re-check the orientation now (it is also checked on every resize). */
    check(): void;
  };
  readonly settings: {
    get(): Readonly<Settings>;
    /** Change a setting from the app (saved, shown, and reported through onSettingsChange). */
    set<K extends keyof Settings>(key: K, value: Settings[K]): void;
    /** Beside the quality: that it is held at no more than `most` for now, and what happened, in small print. */
    note(most: Exclude<QualityLevel, 'auto'> | null, small: string | null): void;
  };
  readonly progress: {
    get(): Progress;
    /** Save after changing progress in place (e.g. a spark collected). */
    save(): void;
  };
  /** "A new version is ready — Update": `apply` activates it (see registerServiceWorker). */
  offerUpdate(apply: () => void): void;
  /** A short message at the bottom of the screen. */
  toast(message: string, ms?: number): void;
  /** Ask for `onFirstGesture` again on the next user gesture (e.g. iOS interrupted the audio). */
  rearmGesture(): void;
  /** For InputController's `ignore` option: presses on UI never reach the hands. */
  isUiTarget(target: EventTarget | null): boolean;
  dispose(): void;
}

export function createUI(container: HTMLElement, callbacks: UICallbacks = {}, options: UIOptions = {}): UI {
  return new UIShell(container, callbacks, options);
}

class UIShell implements UI {
  readonly root: HTMLElement;
  readonly prefs: Preferences;
  private readonly style: HTMLStyleElement;
  private readonly probe: HTMLElement;
  private stack: ScreenName[] = ['none'];
  private readonly views: Partial<Record<ScreenName, { el: HTMLElement }>>;
  private readonly pages = h('div', { class: 'ps-pages' });
  private readonly nav: Nav;
  /** What the menu came from, so that it only makes an entrance when it has one to make. */
  private before: ScreenName = 'none';
  private readonly menuScreen = new MenuScreen();
  private readonly challengesScreen = new ChallengesScreen({
    cue: (cue, strength) => this.cb.onEvent?.({ type: 'cue', cue, strength }),
    calm: () => this.reduced,
    daySeen: () => this.prefs.daySeen,
    dayStamped: () => this.prefs.dayStamped,
    seeDay: (day, stamped) => this.prefs.seeDay(day, stamped),
  });
  private readonly settingsScreen: SettingsScreen;
  private readonly newPlanetScreen: NewPlanetScreen;
  private creditsScreen: CreditsScreen | null = null;
  private readonly pauseScreen = new PauseScreen();
  private readonly resultsScreen = new ResultsScreen();
  private readonly hudView = new Hud();
  private readonly tutorialView: TutorialView;
  private readonly loaderView = new Loader();
  private readonly rotateCard = new RotateCard();
  /** Drawn when it is needed, which is hardly ever. */
  private standByCard: StandByCard | null = null;
  private readonly dialog = new Dialog();
  private readonly toastView = new Toast();
  readonly story: StoryView;
  readonly meta: MetaView;
  private readonly unlockAll: boolean;
  private readonly defaultSeed: number;
  private seed: number;
  private blocked = false;
  private pressed: Element | null = null;
  private reduceQuery: MediaQueryList | null = null;
  private readonly cleanups: Array<() => void> = [];
  private disarmGesture: (() => void) | null = null;

  readonly menu: UI['menu'];
  readonly hud: UI['hud'];
  readonly pause: UI['pause'];
  readonly results: UI['results'];
  readonly challenges: UI['challenges'];
  readonly tutorial: UI['tutorial'];
  readonly loader: UI['loader'];
  readonly standBy: UI['standBy'];
  readonly rotate: UI['rotate'];
  readonly settings: UI['settings'];
  readonly progress: UI['progress'];

  constructor(
    container: HTMLElement,
    private readonly cb: UICallbacks,
    private readonly options: UIOptions,
  ) {
    const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
    this.prefs = new Preferences(options.storage === undefined ? undefined : options.storage);
    this.unlockAll = options.unlockAll ?? params.get('unlock') === 'all';
    this.defaultSeed = options.defaultSeed ?? 1;
    this.seed = options.seed ?? this.defaultSeed;

    this.style = h('style', { 'data-ui-style': 'pocket-swing' });
    this.style.textContent = css;
    document.head.append(this.style);

    this.settingsScreen = new SettingsScreen(this.changeSetting);
    this.newPlanetScreen = new NewPlanetScreen(this.defaultSeed);
    this.probe = h('div', {
      'aria-hidden': 'true',
      style: 'position:absolute;left:0;top:0;width:0;height:0;visibility:hidden;padding:var(--sa-t) var(--sa-r) var(--sa-b) var(--sa-l)',
    });
    this.root = h('div', { class: 'ps-ui' });
    const view = () => {
      const i = measureInsets(this.probe);
      const { width, height } = this.viewSize();
      return { w: width, h: height, left: i.left, right: i.right, bottom: i.bottom };
    };
    this.story = new StoryView({
      cue: (cue, strength) => this.cb.onEvent?.({ type: 'cue', cue, strength }),
      reduced: () => this.root.classList.contains('is-reduced'),
      view,
      written: () => this.prefs.settings.subtitles,
      edition: () => this.prefs.progress.story.done.length,
      mark: (what, on) => this.root.classList.toggle(what, on),
    }, this.hudView);
    const cue = (id: CueId, strength: number) => this.cb.onEvent?.({ type: 'cue', cue: id, strength });
    this.meta = new MetaView(this.hudView, {
      cb: this.cb,
      prefs: this.prefs,
      open: (name, el, fill) => {
        if (!this.views[name]) {
          this.views[name] = { el };
          this.pages.append(el);
        }
        if (!this.stack.includes(name)) return this.push(name, fill);
        fill();
        // What had the focus may have been replaced.
        if (this.screen === name) this.nav.renew();
      },
      shut: (name) => {
        if (!this.stack.includes(name)) return;
        this.setStack(this.stack.filter((s) => s !== name));
      },
      cue,
      tap: () => this.ui('tap'),
      reduced: () => this.reduced,
      keys: () => this.nav.active,
      point: () => this.nav.point(),
      quiet: () => this.quiet(),
      banner: (on) => this.root.classList.toggle('is-banner', on),
      sync: () => this.nav.sync(),
      back: () => this.back(),
      toast: (text) => this.toast(text),
      view,
    });
    this.tutorialView = new TutorialView(this.root);
    this.nav = new Nav(this.root, { layer: () => this.layer(), back: () => this.goBack() });
    this.views = {
      menu: this.menuScreen,
      challenges: this.challengesScreen,
      settings: this.settingsScreen,
      newplanet: this.newPlanetScreen,
      pause: this.pauseScreen,
      results: this.resultsScreen,
    };
    this.pages.append(...Object.values(this.views).map((v) => v.el));
    this.root.append(
      this.probe,
      this.hudView.el,
      this.meta.moments.el,
      this.tutorialView.el,
      this.pages,
      this.story.el,
      this.dialog.el,
      this.toastView.el,
      this.loaderView.el,
      this.rotateCard.el,
      this.nav.el,
    );
    container.append(this.root);

    applyInsets(this.root, options.insets === undefined ? insetsFromSearch(params.toString()) : options.insets);
    this.challengesScreen.set(options.challenges ?? []);
    this.menuScreen.setSeed(this.seed);
    this.newPlanetScreen.setSeed(this.seed);
    this.refreshMenu();
    this.applyMotion();

    this.listen(this.root, 'click', (e) => this.onClick(e as MouseEvent));
    this.listen(this.root, 'pointerdown', (e) => this.onPointerDown(e as PointerEvent));
    this.listen(window, 'pointerup', () => this.release());
    this.listen(window, 'pointercancel', () => this.release());
    this.listen(this.root, 'keydown', (e) => this.onInputKey(e as KeyboardEvent));
    this.listen(window, 'keydown', (e) => this.onKey(e as KeyboardEvent));
    this.listen(window, 'pointerdown', () => this.nav.pointer(), true);
    this.listen(window, 'gamepadconnected', () => this.nav.sync());
    this.listen(window, 'resize', () => this.onResize());
    this.listen(window, 'orientationchange', () => this.onResize());
    // The interface's own size, reported after layout: iOS can send the window's resize and the
    // rotation before the rotated layout is in.
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(() => this.onResize());
      observer.observe(this.root);
      this.cleanups.push(() => observer.disconnect());
    }
    this.listen(document, 'visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.prefs.flush();
    });
    this.listen(window, 'pagehide', () => this.prefs.flush());
    // iOS only applies :active-style feedback when a touch listener exists; ours is the class toggle.
    this.listen(this.root, 'touchstart', () => undefined);
    if (typeof matchMedia === 'function') {
      this.reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
      const onReduce = () => this.applyMotion();
      this.reduceQuery.addEventListener?.('change', onReduce);
      this.cleanups.push(() => this.reduceQuery?.removeEventListener?.('change', onReduce));
    }
    this.rearmGesture();
    this.onResize();

    // The public faces of the parts.
    this.menu = {
      setContinue: (on, next) => this.menuScreen.setContinue(on, next),
      setSeed: (seed) => this.setSeed(seed),
      setFinished: (on) => {
        this.menuScreen.setFinished(on, this.reduced);
        this.loaderView.setFinished(on);
      },
    };
    const hud = this.hudView;
    const holding = (device: InputDevice) => {
      if (device === hud.device) return;
      hud.setInput(device);
      this.placeStory();
    };
    const unwatch = watchDevice(holding);
    this.cleanups.push(unwatch);
    this.hud = {
      // The HUD keeps the last info it was given: the pause screen reads the mode and tallies from it.
      update: (s, info) => hud.update(s, info),
      onEvent: (e) => hud.onEvent(e),
      press: (hand) => hud.press(hand),
      setControls: (c) => hud.setControls(c),
      setStick: (stick, held) => hud.setStick(stick, held),
      setSlap: (down) => hud.setSlap(down),
      setInput: (device) => {
        unwatch();
        holding(device);
      },
      get buttons() {
        return hud.buttons;
      },
      get visible() {
        return hud.isVisible;
      },
    };
    this.pause = { open: (o) => this.openPause(o) };
    this.results = { open: (d) => this.openResults(d), finish: (id, t) => this.finish(id, t) };
    this.challenges = {
      set: (list) => {
        this.challengesScreen.set(list);
        this.refreshMenu();
        if (this.screen === 'challenges') this.challengesScreen.render(this.prefs.progress, this.unlockAll);
      },
      list: () => this.challengesScreen.items,
    };
    const tut = this.tutorialView;
    this.tutorial = {
      start: (steps) => tut.start(steps, (skipped) => this.tutorialDone(skipped)),
      update: (dt) => tut.update(dt),
      onEvent: (e) => tut.onEvent(e),
      skip: () => tut.skip(),
      stop: () => tut.stop(),
      get active() {
        return tut.active;
      },
      get step() {
        return tut.machine?.step?.id ?? null;
      },
      get phase() {
        return tut.machine?.phase ?? 'idle';
      },
    };
    const loader = this.loaderView;
    this.loader = {
      show: (label, tip) => {
        loader.show(label, tip);
        this.nav.point();
      },
      progress: (f, label) => loader.progress(f, label),
      hide: () => {
        loader.hide();
        this.nav.sync();
      },
      get visible() {
        return loader.visible;
      },
    };
    this.standBy = {
      show: (o) => {
        const card = (this.standByCard ??= new StandByCard());
        if (!card.el.isConnected) this.root.insertBefore(card.el, this.rotateCard.el);
        card.show(o);
        this.nav.sync();
      },
      hide: () => {
        this.standByCard?.hide();
        this.nav.sync();
      },
    };
    const self = this;
    this.rotate = {
      get blocked() {
        return self.blocked;
      },
      check: () => this.checkRotate(),
    };
    this.settings = {
      get: () => this.prefs.settings,
      set: (key, value) => this.changeSetting(key, value, false),
      note: (most, small) => {
        this.settingsScreen.tell(most, small);
        if (this.screen === 'settings') this.settingsScreen.render(this.prefs.settings, this.prefs.persistent);
      },
    };
    this.progress = {
      get: () => this.prefs.progress,
      save: () => {
        this.prefs.saveProgress();
        this.refreshMenu();
      },
    };
  }

  get screen(): ScreenName {
    return this.stack[this.stack.length - 1];
  }

  show(screen: ScreenName): void {
    if (screen === 'pause') this.pauseScreen.configure(this.pauseOptions());
    if (screen === 'pause' || screen === 'results') this.setStack(['play', screen]);
    else if (SUBSCREENS.has(screen)) this.setStack(['menu', screen]);
    // Those are the app's to open: it knows what goes in them.
    else if (isMeta(screen)) this.openMeta(screen);
    else this.setStack([screen]);
  }

  back(): void {
    const top = this.screen;
    if (this.stack.length < 2 || !(SUBSCREENS.has(top) || isMeta(top))) return;
    if (isMeta(top) && this.meta.escape(top)) return;
    this.ui('back');
    if (isMeta(top)) this.meta.close(top);
    // The app may have closed it already, being told.
    if (this.screen === top) this.setStack(this.stack.slice(0, -1));
  }

  private setStack(to: ScreenName[]): void {
    for (const s of this.stack) if (isMeta(s) && !to.includes(s)) this.meta.left(s);
    this.stack = to;
    this.sync();
  }

  update(dt: number, snapshot: PlayerSnapshot, info?: HudInfo): void {
    this.hudView.update(snapshot, info);
    this.tutorialView.update(dt);
    this.story.update();
    this.meta.update(dt);
  }

  onEvent(e: GameEvent): void {
    this.hudView.onEvent(e);
    this.tutorialView.onEvent(e);
  }

  offerUpdate(apply: () => void): void {
    this.toastView.show('A new version is ready', { label: 'Update', run: apply }, 0);
  }

  toast(message: string, ms = 3200): void {
    this.toastView.show(message, undefined, ms);
  }

  rearmGesture(): void {
    this.disarmGesture?.();
    const types = ['pointerdown', 'pointerup', 'touchend', 'mousedown', 'keydown'] as const;
    const handler = (e: Event) => {
      // Only events that grant user activation (HTML spec), so audio may start inside the callback.
      if (e.type === 'pointerdown' && (e as PointerEvent).pointerType !== 'mouse') return;
      if (e.type === 'pointerup' && (e as PointerEvent).pointerType === 'mouse') return;
      if (e.type === 'keydown' && (e as KeyboardEvent).key === 'Escape') return;
      this.disarmGesture?.();
      this.cb.onFirstGesture?.();
    };
    for (const t of types) window.addEventListener(t, handler, { capture: true, passive: true });
    this.disarmGesture = () => {
      for (const t of types) window.removeEventListener(t, handler, { capture: true });
      this.disarmGesture = null;
    };
  }

  isUiTarget(target: EventTarget | null): boolean {
    return isUiTarget(target);
  }

  dispose(): void {
    this.disarmGesture?.();
    for (const c of this.cleanups) c();
    this.cleanups.length = 0;
    this.prefs.flush();
    this.loaderView.hide();
    this.toastView.hide();
    this.tutorialView.stop();
    this.story.dispose();
    this.nav.dispose();
    this.root.remove();
    this.style.remove();
  }

  // -------------------------------------------------------------------------------------------

  /** The screens follow the stack; `fill` puts something on the one that has just come up. */
  private sync(fill?: () => void): void {
    const top = this.screen;
    if (top === 'credits' && !this.creditsScreen) {
      // Seventeen portraits: drawn when somebody wants to see them.
      this.creditsScreen = this.views.credits = new CreditsScreen(this.options.version ?? '');
      this.pages.append(this.creditsScreen.el);
    }
    if (top === 'menu') this.refreshMenu();
    if (top === 'challenges') this.challengesScreen.render(this.prefs.progress, this.unlockAll);
    if (top === 'settings') this.settingsScreen.render(this.prefs.settings, this.prefs.persistent);
    if (top === 'newplanet' && this.before !== 'newplanet') this.newPlanetScreen.reset();
    for (const [name, view] of Object.entries(this.views) as [ScreenName, { el: HTMLElement }][]) {
      const open = name === top;
      if (view.el.classList.contains('is-open') !== open) view.el.classList.toggle('is-open', open);
    }
    if (top === 'menu' && this.before !== 'menu') this.menuScreen.enter(!SUBSCREENS.has(this.before) && !META_SCREENS.has(this.before), this.reduced);
    this.hudView.setVisible(top === 'play');
    if (top !== 'newplanet' && document.activeElement === this.newPlanetScreen.input) this.newPlanetScreen.input.blur();
    this.before = top;
    fill?.();
    this.nav.sync();
  }

  /** What has the player's attention and the keys: null while that is the game. */
  private layer(): HTMLElement | null {
    if (this.blocked) return null;
    if (this.standByCard?.open) return this.standByCard.el;
    if (this.loaderView.visible) return null;
    if (this.dialog.open) return this.dialog.el;
    // A pause may be put over the front page.
    if (this.story.paper.open && this.screen === 'play') return this.story.paper.el;
    const own = isMeta(this.screen) ? this.meta.layer(this.screen) : null;
    return own ?? this.views[this.screen]?.el ?? null;
  }

  /** Esc or B, in a menu. */
  private goBack(): boolean {
    if (this.standByCard?.open) return true;
    if (this.dialog.open) {
      this.dialog.close(false);
      this.nav.sync();
      return true;
    }
    if (this.story.paper.open && this.screen === 'play') return true;
    if ((SUBSCREENS.has(this.screen) || isMeta(this.screen)) && this.stack.length > 1) {
      this.back();
      return true;
    }
    return false;
  }

  /** Whether news can be shown now: not over a scene, a card, a front page or a menu, and rather not over a voice or a big word. */
  private quiet(): 'yes' | 'talk' | 'no' {
    const c = this.root.classList;
    if (this.screen !== 'play' || this.blocked || this.loaderView.visible) return 'no';
    if (c.contains('is-title') || c.contains('is-cinema') || c.contains('is-paper') || c.contains('is-asked')) return 'no';
    return this.story.speaking || this.hudView.shouts.busy ? 'talk' : 'yes';
  }

  private get reduced(): boolean {
    return this.root.classList.contains('is-reduced');
  }

  private push(screen: ScreenName, fill?: () => void): void {
    if (this.screen === screen) return;
    this.stack.push(screen);
    this.ui('open');
    this.sync(fill);
  }

  private onClick(e: MouseEvent): void {
    const el = (e.target as Element | null)?.closest?.('[data-action]') as HTMLElement | null;
    if (!el || !this.root.contains(el) || (el as HTMLButtonElement).disabled) return;
    this.act(el.dataset.action ?? '', el);
  }

  private act(action: string, el: HTMLElement): void {
    const was = this.layer();
    if (this.meta.handle(action, el)) {
      // It may have put something over itself, or taken it away: the keys go with it.
      if (this.layer() !== was) this.nav.sync();
      return;
    }
    switch (action) {
      case 'play':
        this.ui('tap');
        this.show('play');
        this.cb.onPlay?.();
        return;
      case 'challenges':
      case 'settings':
      case 'newplanet':
      case 'credits':
        this.push(action);
        return;
      case 'garage':
      case 'album':
      case 'map':
      case 'photo':
        this.openMeta(action);
        return;
      case 'beep':
        this.pauseScreen.honk(this.reduced);
        if (this.cb.onBeep) this.cb.onBeep();
        else this.cb.onEvent?.({ type: 'cue', cue: 'honk', strength: 0.8 });
        return;
      case 'back':
        this.back();
        return;
      case 'challenge':
        this.startChallenge(el.dataset.id ?? '');
        return;
      case 'locked':
        this.ui('tap');
        el.animate?.([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(0)' }], { duration: 260 });
        return;
      case 'pause':
        this.openPause();
        this.cb.onPause?.();
        return;
      case 'resume':
        this.ui('close');
        this.show('play');
        this.cb.onResume?.();
        return;
      case 'restart':
        this.ui('tap');
        this.show('play');
        this.cb.onRestart?.();
        return;
      case 'notnow':
        this.ui('back');
        this.show('play');
        this.cb.onNotNow?.();
        return;
      case 'quit':
        this.ui('back');
        this.tutorialView.stop();
        this.show('menu');
        this.cb.onQuit?.();
        return;
      case 'retry':
        if (this.resultsScreen.data) this.startChallenge(this.resultsScreen.data.challenge.id);
        return;
      case 'next':
        if (this.resultsScreen.data?.next) this.startChallenge(this.resultsScreen.data.next.id);
        return;
      case 'roll':
        this.ui('toggle');
        this.newPlanetScreen.roll();
        return;
      case 'generate': {
        const seed = this.newPlanetScreen.value();
        if (seed !== null) this.newPlanet(seed);
        return;
      }
      case 'default-planet':
        this.newPlanet(this.defaultSeed);
        return;
      case 'replay-tutorial':
        this.ui('tap');
        this.changeSetting('tutorialDone', false, false);
        this.cb.onReplayTutorial?.();
        this.toast('The ropes will be shown next time you press Play.');
        return;
      case 'reset-progress':
        this.ui('open');
        void this.confirmReset();
        return;
      case 'skip-tutorial':
        this.ui('tap');
        this.tutorialView.skip();
        return;
      case 'toast-action':
        this.ui('tap');
        this.toastView.runAction();
        return;
      case 'toast-close':
        this.ui('close');
        this.toastView.hide();
        return;
      case 'reload':
        this.ui('tap');
        this.cb.onReload?.();
        return;
      case 'dialog-ok':
        this.dialog.close(true);
        return;
      case 'dialog-cancel':
        this.ui('close');
        this.dialog.close(false);
        return;
      case 'settings-tab':
        this.ui('tap');
        this.settingsScreen.handle(action, el);
        return;
      case 'toggle':
      case 'seg':
        this.settingsScreen.handle(action, el);
        return;
      default:
        return;
    }
  }

  private changeSetting: SettingChange = (key, value, live) => {
    let changed: boolean;
    if (live) {
      changed = this.prefs.setDeferred(key, value);
    } else {
      changed = this.prefs.set(key, value);
      this.prefs.flush();
    }
    if (!changed) return;
    this.settingsScreen.render(this.prefs.settings, this.prefs.persistent);
    if (key === 'reduceMotion') this.applyMotion();
    if (!live) this.ui('toggle');
    this.cb.onSettingsChange?.(this.prefs.settings, key);
  };

  private async confirmReset(): Promise<void> {
    const asked = this.dialog.confirm({
      title: 'Forget everything?',
      body: 'Every mission, medal, sticker, hat, bolt and fan on this device. The car will have to introduce itself again. Your settings stay as they are.',
      confirm: 'Forget it all',
      cancel: 'Keep it',
      danger: true,
    });
    this.nav.sync();
    const ok = await asked;
    this.nav.sync();
    if (!ok) return;
    this.ui('tap');
    this.prefs.resetProgress();
    this.refreshMenu();
    if (this.screen === 'challenges') this.challengesScreen.render(this.prefs.progress, this.unlockAll);
    this.cb.onResetProgress?.();
    this.toast('Forgotten. Pleased to meet you.');
  }

  private startChallenge(id: string): void {
    if (!id) return;
    this.ui('tap');
    this.show('play');
    this.cb.onChallenge?.(id);
  }

  private newPlanet(seed: number): void {
    this.ui('tap');
    this.setSeed(seed);
    this.show('menu');
    this.cb.onNewPlanet?.(seed);
  }

  private setSeed(seed: number): void {
    this.seed = seed;
    this.menuScreen.setSeed(seed);
    this.newPlanetScreen.setSeed(seed);
  }

  /** What the pause screen can tell without being told: the objective, or the run's tallies. */
  private pauseOptions(o: PauseOptions = {}): PauseOptions {
    return {
      restart: o.restart ?? this.lastMode() === 'challenge',
      mission: o.mission ?? this.hudView.lastInfo.mission,
      subtitle: o.subtitle,
      stats: o.stats === undefined ? this.lastStats() : o.stats,
      objective: o.objective === undefined ? this.hudView.goalText : o.objective,
    };
  }

  private openPause(o?: PauseOptions): void {
    this.pauseScreen.configure(this.pauseOptions(o));
    this.ui('open');
    this.setStack(['play', 'pause']);
  }

  /** The app is asked for what goes in there and opens it (`ui.meta`); the screen changes when it does. */
  private openMeta(which: 'garage' | 'album' | 'map' | 'photo'): void {
    this.ui('tap');
    if (which === 'garage') this.cb.onGarageOpen?.();
    else if (which === 'album') this.cb.onAlbumOpen?.();
    else if (which === 'map') this.cb.onMapOpen?.();
    else this.cb.onPhotoOpen?.();
  }

  /** `again`: today's course had been driven before. */
  private openResults(d: ResultsData, again = false): void {
    this.resultsScreen.set(d, !d.challenge.daily ? undefined : again ? DAILY.again : daysLine(this.prefs.progress.stats));
    this.ui('open');
    this.setStack(['play', 'results']);
  }

  private finish(challengeId: string, time: number): ResultsData | null {
    const list = this.challengesScreen.items;
    const challenge = list.find((c) => c.id === challengeId);
    if (!challenge) return null;
    const rec = recordChallengeResult(this.prefs.progress, challenge, time);
    this.prefs.saveProgress();
    this.refreshMenu();
    // The game counts today after this.
    const again = todayOf(this.prefs.progress.stats).done;
    const next = nextChallenge(list, challengeId);
    const nextOpen = next !== null && (this.unlockAll || isChallengeUnlocked(list, list.indexOf(next), this.prefs.progress));
    const data: ResultsData = { challenge, time, medal: rec.medal, best: rec.best, newBest: rec.newBest, next: nextOpen ? next : null };
    this.openResults(data, again);
    return data;
  }

  private tutorialDone(skipped: boolean): void {
    this.changeSetting('tutorialDone', true, false);
    this.cb.onTutorialDone?.(skipped);
  }

  /** What the HUD last showed: Restart is offered by default after a challenge. */
  private lastMode(): HudInfo['mode'] {
    return this.hudView.lastInfo.mode;
  }

  /** Free Swing's tallies as the HUD last had them, for the pause screen; null in a challenge. */
  private lastStats(): HudInfo['stats'] | null {
    const info = this.hudView.lastInfo;
    return info.mode === 'free' && info.stats.show ? info.stats : null;
  }

  private refreshMenu(): void {
    const { items } = this.challengesScreen;
    const c = medalCounts(this.prefs.progress, items);
    const now = new Date();
    const today = todayOf(this.prefs.progress.stats, now);
    const waiting = !today.done && items.some((i) => i.daily);
    this.menuScreen.setMedals(c.gold + c.silver + c.bronze, waiting ? { number: sheetOf(now).number, fresh: this.prefs.daySeen !== today.day } : null);
  }

  private applyMotion(): void {
    const on = this.prefs.settings.reduceMotion || (this.reduceQuery?.matches ?? false);
    this.root.classList.toggle('is-reduced', on);
    this.hudView.setReducedMotion(on);
  }

  /** The interface's size: the root fills the screen, and its box is right once the layout is. */
  private viewSize(): { width: number; height: number } {
    const width = this.root.clientWidth || window.innerWidth;
    const height = this.root.clientHeight || window.innerHeight;
    return { width, height };
  }

  private onResize(): void {
    const insets: Insets = measureInsets(this.probe);
    const { width, height } = this.viewSize();
    // The style sheet works this out as well; here it is exact where `vh` is not (a browser's bars).
    document.documentElement.style.fontSize = `${unit(width, height).toFixed(2)}px`;
    this.hudView.layout(width, height, insets);
    this.placeStory();
    this.nav.point();
    this.checkRotate();
  }

  /** Where who is speaking may stand: between the stick and the buttons, or anywhere when there are none. */
  private placeStory(): void {
    const { width, height } = this.viewSize();
    const rem = unit(width, height);
    const { stick, hand, slap } = this.hudView.buttons;
    if (this.hudView.device !== 'touch') this.story.layout(width, width * 0.16, width * 0.16, rem);
    else this.story.layout(width, stick.x + stick.r + 12, width - Math.min(slap.x - slap.r, hand.x - hand.r) + 12, rem);
  }

  private checkRotate(): void {
    const mode = this.options.rotateCard ?? 'touch';
    const touch = (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
    const applies = mode === 'always' || (mode === 'touch' && touch);
    const { width, height } = this.viewSize();
    const blocked = applies && height > width;
    if (blocked === this.blocked) return;
    this.blocked = blocked;
    this.rotateCard.set(blocked);
    if (blocked && this.screen === 'play') {
      // Rotating mid-swing pauses; turning back shows the pause screen, so play resumes on purpose.
      this.openPause();
      this.cb.onPause?.();
    }
    this.cb.onRotate?.(blocked);
  }

  private onPointerDown(e: PointerEvent): void {
    const el = (e.target as Element | null)?.closest?.('.ps-press');
    if (!el) return;
    this.release();
    el.classList.add('is-pressed');
    this.pressed = el;
  }

  private release(): void {
    this.pressed?.classList.remove('is-pressed');
    this.pressed = null;
  }

  private onInputKey(e: KeyboardEvent): void {
    // Enter in the seed field generates.
    if (e.key === 'Enter' && e.target === this.newPlanetScreen.input) {
      e.preventDefault();
      const seed = this.newPlanetScreen.value();
      if (seed !== null) this.newPlanet(seed);
    }
  }

  private onKey(e: KeyboardEvent): void {
    // A key a menu has used is not a key of the game: the input layer listens on the window as well,
    // after us, and would hop with the Enter that pressed Play.
    if (this.nav.key(e)) {
      if (WAY_KEYS.has(e.key)) e.preventDefault();
      e.stopImmediatePropagation();
    }
  }

  private ui(action: 'tap' | 'open' | 'close' | 'back' | 'toggle'): void {
    this.cb.onEvent?.({ type: 'ui', action });
  }

  private listen(t: EventTarget, type: string, fn: EventListener, capture = false): void {
    t.addEventListener(type, fn, capture);
    this.cleanups.push(() => t.removeEventListener(type, fn, capture));
  }
}
