import { MONSTER_PHASES, MONSTER_PHASE_ARTBOARDS, CACHED_RIVE_WASM, EventType, EventNames } from '@constants';
import { EventType as RiveEventType, RuntimeLoader, Fit, Alignment } from '@rive-app/canvas';
import gameSettingsService from '@gameSettingsService';
import gameStateService from '@gameStateService';
import { RiveComponent, RiveComponentConfig } from '@components/riveComponent/rive-component';
import { AudioPlayer } from '@components/audio-player';
import { MonsterStickers } from './monster-stickers';

RuntimeLoader.setWasmUrl(CACHED_RIVE_WASM);
export interface RiveMonsterComponentProps {
  canvas: HTMLCanvasElement; // Canvas element where the animation will render
  autoplay: boolean;
  fit?: string; // Fit property (e.g contain, cover, etc.)
  alignment?: string; // Alignment property (e.g topCenter, bottomLeft, etc.)
  width?: number; // Optional width for the Rive animation
  height?: number; // Optional height for the Rive animation
  onLoad?: () => void; // Callback once Rive animation is loaded
  src?: string;
  artboard?: string; // Artboard inside `src`; defaults to the first monster phase
  isEvolving?: boolean;
}
export class RiveMonsterComponent extends RiveComponent {

  public static readonly DISAPPOINTED_SFX_EVENT = "DisappointedSFX";
  public static readonly EAT_SFX_EVENT = "EatSFX";
  public static readonly SPIT_SFX_EVENT = "MonsterSpitSFX";

  public static readonly DISAPPOINTED_SFX_AUDIO = "./assets/audios/MonsterGameplay/Disappointed.mp3"
  public static readonly EAT_SFX_AUDIO = "./assets/audios/MonsterGameplay/Eat.mp3"
  public static readonly SPIT_SFX_AUDIO = "./assets/audios/MonsterGameplay/Spit.mp3"

  private phaseIndex: number = 0;
  protected stateMachineName: string = "State Machine 1"  // Define the state machine
  private scale: number;

  // Static readonly properties for all monster animations
  public static readonly Animations = {
    //new animation
    IDLE: "Idle",
    SAD: "Sad",
    STOMP: "Stomp",
    STOMPHAPPY: "StompHappy",
    SPIT: "Spit",
    CHEW: "Chew",
    MOUTHOPEN: "MouthOpen",
    MOUTHCLOSED: "MouthClosed",
    HAPPY: "Happy",
  };

  /**
   * The Math Monster Rive files ship their animations as plain timelines:
   * "State Machine 1" exists but has no inputs. For those files the
   * component runs in direct mode and plays the timeline that matches each
   * trigger name itself, instead of firing a state machine input.
   */
  private static readonly TRIGGER_ANIMATIONS: { [trigger: string]: string } = {
    backToIdle: "Idle",
    isStomped: "Stomp",
    isMouthOpen: "MouthOpen",
    isMouthClosed: "MouthClosed",
    isChewing: "Chew",
    isHappy: "Happy",
    isSpit: "Spit",
    isSad: "Sad",
  };
  // In a state machine these sounds are raised as Rive events; timelines
  // played directly raise none, so direct mode plays them from code.
  private static readonly TRIGGER_SFX: { [trigger: string]: string } = {
    isChewing: RiveMonsterComponent.EAT_SFX_AUDIO,
    isSpit: RiveMonsterComponent.SPIT_SFX_AUDIO,
    isSad: RiveMonsterComponent.DISAPPOINTED_SFX_AUDIO,
  };
  // Milliseconds into each artboard's Spit timeline at which the "puh" starts.
  // This is when the mouth opens: 950ms for the egg, 800ms for the others
  // (800ms confirmed by ear). If it drifts, suspect audio playback latency.
  private static readonly SPIT_SFX_DELAY_MS: { [artboard: string]: number } = {
    Monster_6_1: 950,
    Monster_6_2: 800,
    Monster_6_3: 800,
    Monster_6_4: 800,
  };
  private pendingSfxTimeout: ReturnType<typeof setTimeout> | null = null;
  // Poses that hold until the next trigger instead of returning to Idle.
  private static readonly HOLD_ANIMATIONS = ["Idle", "MouthOpen"];

  private directMode: boolean = false;
  private currentAnimation: string | null = null;
  private switchingAnimation: boolean = false;
  private stickers: MonsterStickers | null = null;

  constructor(protected readonly props: RiveMonsterComponentProps) {
    super(props.canvas);
    this.init();
    this.scale = gameSettingsService.getDevicePixelRatioValue();

    this.preloadAudioAssets();
    this.initializeListeners();
  }

  protected preloadAudioAssets(): void {
    AudioPlayer.instance.preloadGameAudio(RiveMonsterComponent.DISAPPOINTED_SFX_AUDIO);
    AudioPlayer.instance.preloadGameAudio(RiveMonsterComponent.EAT_SFX_AUDIO);
    AudioPlayer.instance.preloadGameAudio(RiveMonsterComponent.SPIT_SFX_AUDIO);
  }
  
  protected initializeListeners(): void {
    
    this.subscribe(RiveMonsterComponent.DISAPPOINTED_SFX_EVENT, () => { AudioPlayer.instance.playAudio(RiveMonsterComponent.DISAPPOINTED_SFX_AUDIO); });
    this.subscribe(RiveMonsterComponent.EAT_SFX_EVENT, () => { AudioPlayer.instance.playAudio(RiveMonsterComponent.EAT_SFX_AUDIO); });
    this.subscribe(RiveMonsterComponent.SPIT_SFX_EVENT, () => { AudioPlayer.instance.playAudio(RiveMonsterComponent.SPIT_SFX_AUDIO); });
  }

  protected override createRiveConfig(): RiveComponentConfig {
    const { isEvolving, src, autoplay, artboard } = this.props;
    const canvasWidth = this.canvas.width;
    const canvasHeight = this.canvas.height;
    // We can increase or decrease the percent at which the min Y need to be set (0.25 = 25%)
    const minY = canvasHeight * 0.25;
    const maxY = canvasHeight;
    return {
      
      src: src || MONSTER_PHASES[this.phaseIndex],
      artboard: artboard || (src ? undefined : MONSTER_PHASE_ARTBOARDS[this.phaseIndex]),
      canvas: this.canvas,
      autoplay: autoplay,
      fit: Fit.Contain,
      alignment: Alignment.Center,
      minY: minY,
      maxX: canvasWidth,
      maxY: maxY,
      stateMachine: this.stateMachineName,
      onLoad: !isEvolving ? () => this.handleLoad() : undefined,
    };
  }

  // Runs each time a Rive instance finishes loading, including after the
  // monster is swapped to another artboard.
  protected override riveOnLoadCallback(): void {
    if (!this.stickers) this.stickers = new MonsterStickers(this.canvas);
    this.stickers.attach(this.riveInstance, this.config.artboard);
    super.riveOnLoadCallback();
  }

  getInputs() {
    // Don't try to get state machine inputs if we're in evolution mode
    if (this.props.isEvolving) {
      return [];
    }
    return this.riveInstance.stateMachineInputs(this.stateMachineName);
  }

  /**
The extra space above the monster in the Rive file ensures proper animation, but it causes the monster to be placed at the bottom of the screen (due to those excess spaces)). The moveCanvasUpOrDown function adjusts the position of the animation after it plays, removing the unnecessary space above and only used on the evolution animation because the other Rive monsters doesn't have an excessive spacing.
*/
  public evolutionOffSet(offsetY: number) {
    //Set a fix of 50px on top for rive to properly align the evolution scene.
    const canvas = this.props.canvas;
    canvas.style.top = `${offsetY}px`;
  }


  handleLoad() {
    const inputs = this.getInputs() || [];
    const requiredTriggers = Object.keys(RiveMonsterComponent.TRIGGER_ANIMATIONS);

    const missingTriggers = requiredTriggers.filter(
      (name) => !inputs.some((input) => input.name === name)
    );

    if (missingTriggers.length === requiredTriggers.length) {
      this.enableDirectMode();
    } else if (missingTriggers.length) {
      console.error(`Missing state machine inputs: ${missingTriggers.join(', ')}`);
    }

    if (this.props.onLoad) this.props.onLoad();
  }

  private enableDirectMode() {
    this.directMode = true;
    const onFinished = (name: string) => {
      if (this.switchingAnimation || name !== this.currentAnimation) return;
      if (RiveMonsterComponent.HOLD_ANIMATIONS.includes(name)) return;
      this.playDirect(RiveMonsterComponent.Animations.IDLE);
    };
    // One-shot timelines stop when they end; looping ones report each loop.
    this.riveInstance.on(RiveEventType.Stop, (event) => {
      const names = ([] as string[]).concat((event.data as string | string[]) || []);
      names.forEach(onFinished);
    });
    this.riveInstance.on(RiveEventType.Loop, (event) => {
      const name = (event.data as { animation?: string })?.animation;
      if (name) onFinished(name);
    });
    if (this.props.autoplay) {
      this.playDirect(RiveMonsterComponent.Animations.IDLE);
    }
  }

  /**
   * Replaces the monster on the canvas with another artboard of the same
   * file (used when the monster grows to its next phase).
   */
  public switchArtboard(artboard: string, thenPlay?: string) {
    this.stickers?.detach();
    this.riveInstance?.cleanup();
    this.directMode = false;
    this.currentAnimation = null;
    this.config.artboard = artboard;
    const onLoad = this.config.onLoad;
    this.config.onLoad = () => {
      this.handleLoad();
      if (thenPlay) this.play(thenPlay);
      this.config.onLoad = onLoad;
    };
    this.initializeRive();
  }

  // Milliseconds into each artboard's Spit timeline at which the mouth opens
  // and the spat-out object starts to fly.
  private static readonly SPIT_RELEASE_MS: { [artboard: string]: number } = {
    Monster_6_1: 900,
    Monster_6_2: 750,
    Monster_6_3: 750,
    Monster_6_4: 750,
  };
  private foodTimeout: ReturnType<typeof setTimeout> | null = null;

  /**
   * The artboards carry the object the monster spits out as a node called
   * "Food". Only the Spit timeline moves it, and only once the mouth opens;
   * the rest of the time it sits on the ground under the monster. So it is
   * shrunk away for every timeline, and shown again just as it is spat out.
   */
  private hideFoodUntilSpat(animationName: string) {
    if (this.foodTimeout) {
      clearTimeout(this.foodTimeout);
      this.foodTimeout = null;
    }
    try {
      const food = (this.riveInstance as any)?.artboard?.transformComponent?.("Food");
      if (!food) return;
      const scaleX = food.scaleX;
      const scaleY = food.scaleY;
      food.scaleX = 0;
      food.scaleY = 0;
      if (animationName !== "Spit") return;
      const release = RiveMonsterComponent.SPIT_RELEASE_MS[this.config.artboard] ?? 750;
      this.foodTimeout = setTimeout(() => {
        this.foodTimeout = null;
        try {
          food.scaleX = scaleX;
          food.scaleY = scaleY;
        } catch (error) {
          // The artboard was replaced in the meantime; nothing to restore.
        }
      }, release);
    } catch (error) {
      // Artboards without a Food node simply have nothing to hide.
    }
  }

  private playDirect(animationName: string) {
    if (!this.riveInstance) return;
    // A sound still waiting for the previous timeline no longer applies.
    if (this.pendingSfxTimeout) {
      clearTimeout(this.pendingSfxTimeout);
      this.pendingSfxTimeout = null;
    }
    this.switchingAnimation = true;
    try {
      // Start every timeline from the artboard's rest pose. Each timeline
      // only moves the parts it animates, so without this a pose left by the
      // previous one (an open mouth, say) would carry over into the next.
      this.currentAnimation = animationName;
      this.riveInstance.reset({
        artboard: this.config.artboard,
        animations: [animationName],
        autoplay: true,
      });
      // reset() only restarts playback if Rive is still drawing frames. Once
      // a one-shot timeline has ended (a held open mouth, say) Rive has
      // stopped drawing, so playback has to be started again explicitly.
      this.riveInstance.play(animationName);
      this.hideFoodUntilSpat(animationName);
    } finally {
      this.switchingAnimation = false;
    }
  }

  public dispose() {
    if (this.pendingSfxTimeout) {
      clearTimeout(this.pendingSfxTimeout);
      this.pendingSfxTimeout = null;
    }
    if (this.foodTimeout) {
      clearTimeout(this.foodTimeout);
      this.foodTimeout = null;
    }
    this.stickers?.detach();
    super.dispose();
  }

  // For tuning by ear: add ?spitSfxMs=<milliseconds> to the page URL to
  // override the built-in delay without rebuilding.
  private getSpitSfxDelay(): number {
    try {
      const override = new URLSearchParams(window.location.search).get('spitSfxMs');
      if (override !== null && !isNaN(Number(override))) return Math.max(0, Number(override));
    } catch (error) {
      // No usable URL (tests, unusual hosts): fall through to the default.
    }
    return RiveMonsterComponent.SPIT_SFX_DELAY_MS[this.config.artboard] ?? 0;
  }

  public triggerInput(inputName: string) {
    if (this.directMode) {
      const animationName = RiveMonsterComponent.TRIGGER_ANIMATIONS[inputName];
      if (!animationName) {
        console.warn(`Input ${inputName} not found.`);
        return;
      }
      this.playDirect(animationName);
      const sfx = RiveMonsterComponent.TRIGGER_SFX[inputName];
      if (sfx) {
        const delay = inputName === 'isSpit' ? this.getSpitSfxDelay() : 0;
        if (delay > 0) {
          this.pendingSfxTimeout = setTimeout(() => {
            this.pendingSfxTimeout = null;
            AudioPlayer.instance.playAudio(sfx);
          }, delay);
        } else {
          AudioPlayer.instance.playAudio(sfx);
        }
      }
      return;
    }
    const stateMachineInput = this.getInputs().find(input => input.name === inputName);
    if (stateMachineInput) {
      stateMachineInput.fire(); // Trigger input
    } else {
      console.warn(`Input ${inputName} not found.`);
    }
  }

  play(animationName: string) {
    if (this.directMode) {
      this.playDirect(animationName);
      return;
    }
    this.riveInstance?.play(animationName);
  }

  stop() {
    this.stopRiveMonster();
  }

  stopRiveMonster() {
    this.switchingAnimation = true;
    try {
      this.riveInstance?.stop();
      this.currentAnimation = null;
    } finally {
      this.switchingAnimation = false;
    }
  }
}
