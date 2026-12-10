import { BaseHTML } from '@components/baseHTML/base-html';
import { RiveMonsterComponent, RiveMonsterComponentProps } from '@components/riveMonster/rive-monster-component';
import {
  MONSTER_RIVE,
  MONSTER_PHASE_ARTBOARDS,
  EVOLUTION_TRANSITION,
  AUDIO_INTRO,
  AUDIO_MONSTER_EVOLVE
} from '@constants';
import { Rive, Layout, Fit, Alignment } from '@rive-app/canvas';
import gameStateService from '@gameStateService';
import { AudioPlayer } from '@components/audio-player';
import { isDocumentVisible } from '@common';

export interface EvolutionAnimationProps extends RiveMonsterComponentProps {
  monsterPhaseNumber: number;
  onComplete?: () => void;
}

const CANVAS_Z_INDEX_MAP = {
  evolution: {
    zIndex: '13',
  },
  normal: {
    zIndex: '4',
  }
};

export class EvolutionAnimationComponent extends RiveMonsterComponent {
  
  public static readonly POOF_SFX_EVENT = "PoofSFX";
  public static readonly SWOOSH_SFX_EVENT = "SwooshSFX";

  public static readonly POOF_SFX_AUDIO = "./assets/audios/Evolution/Poof.mp3"
  public static readonly SWOOSH_SFX_AUDIO = "./assets/audios/Evolution/Swoosh.mp3"

  static shouldInitialize(): boolean {
    const { monsterPhaseNumber } = gameStateService.getLevelEndSceneData();
    const newPhase = gameStateService.checkMonsterPhaseUpdation();
    return newPhase > monsterPhaseNumber;
  }
  private backgroundElement: BaseHTML;
  protected evolutionProps: EvolutionAnimationProps;
  public monsterPhaseNumber: number;
  public evolveMonster: boolean;
  private readonly EVOLUTION_ANIMATION_COMPLETE_DELAY = 5000;
  // Timings within the burst transition (it runs for 5 seconds): the cloud
  // fully hides the monster between roughly 2.3s and 3s.
  private readonly TRANSITION_POOF_DELAY = 2000;
  private readonly TRANSITION_SWAP_DELAY = 2600;
  private readonly TRANSITION_END_DELAY = 5000;
  private transitionCanvas: HTMLCanvasElement | null = null;
  private transitionRive: Rive | null = null;
  private transitionTimeoutIds: number[] = [];
  private readonly EVOLUTION_ANIMATION_FADE_EFFECT_DELAY = 500;
  private isPlayingIntroFromVisibilityChange: boolean = false;
  private evolutionCompleteTimeoutId: number | null = null;
  private fadeEffectTimeoutId: number | null = null;
  private evolutionSoundEffectsTimeoutId: number | null = null;
  private lastVisibilityState: boolean = true;

  /**
   * Bound reference to the handleVisibilityChange method.
   * This ensures the same function reference is used for both adding and removing
   * the event listener, which is necessary for proper cleanup.
   */
  private boundHandleVisibilityChange: (event: DocumentEventMap['visibilitychange']) => void;

  constructor(props: EvolutionAnimationProps) {
    // Start on the monster as it was; the burst transition hides the swap
    // to its next phase.
    super({
      ...props,
      src: MONSTER_RIVE,
      artboard: MONSTER_PHASE_ARTBOARDS[EvolutionAnimationComponent.getNewPhaseIndex(props.monsterPhaseNumber) - 1],
      isEvolving: false,
    });
    
    this.evolutionProps = props;
    this.monsterPhaseNumber = gameStateService.checkMonsterPhaseUpdation();
    this.initialize();
    this.addEventListener();
    
    // Preload audio files during initialization to avoid delays later
    this.preloadAudioFiles();
    
    this.startAnimation();
  }

  protected override preloadAudioAssets(): void {
    AudioPlayer.instance.preloadGameAudio(EvolutionAnimationComponent.POOF_SFX_AUDIO);
    AudioPlayer.instance.preloadGameAudio(EvolutionAnimationComponent.SWOOSH_SFX_AUDIO);
  }
  
  protected override initializeListeners(): void {
    
    this.subscribe(EvolutionAnimationComponent.POOF_SFX_EVENT, () => { AudioPlayer.instance.playAudio(EvolutionAnimationComponent.POOF_SFX_AUDIO); });
    this.subscribe(EvolutionAnimationComponent.SWOOSH_SFX_EVENT, () => { AudioPlayer.instance.playAudio(EvolutionAnimationComponent.SWOOSH_SFX_AUDIO); });
  }

  private initialize() {
    this.initializeBackground();
    this.setCanvasPosition('evolution');
    this.lastVisibilityState = isDocumentVisible();
  }

  private initializeBackground() {
    this.backgroundElement = new BaseHTML(
      {
        selectors: { root: '#background' }
      },
      'levelend-background',
      (id) => (`<div id="${id}"></div>`),
      true
    );
  }

  /**
   * Adds event listener to pause audio when tab is not visible
   */
  addEventListener() {
    // Use a bound method reference to ensure we can properly remove it later
    this.boundHandleVisibilityChange = this.handleVisibilityChange.bind(this);
    document.addEventListener('visibilitychange', this.boundHandleVisibilityChange, false);
  }

  /**
   * Pauses all audio playback
   * This method is used when the document is not visible
   */
  private pauseAudios() {
    // Only stop audios if the document is not visible
    if (!isDocumentVisible() && AudioPlayer.instance) {
      AudioPlayer.instance.stopAllAudios();
      this.isPlayingIntroFromVisibilityChange = false;
    }
  }

  /**
   * Handler for visibility change events that manages audio playback based on tab visibility
   */
  handleVisibilityChange = () => {
    const currentVisibility = isDocumentVisible();
    
    // Only process if visibility actually changed
    if (currentVisibility !== this.lastVisibilityState) {
      this.lastVisibilityState = currentVisibility;
      
      !currentVisibility ? this.pauseAudios() : this.playIntroAudio();
    }
  };

  /**
   * Preloads all audio files needed for the evolution animation
   * This ensures audio plays without delay when needed
   */
  private preloadAudioFiles() {
    // Preload intro audio and evolution audio during initialization
    AudioPlayer.instance.preloadGameAudio(AUDIO_INTRO);
    AudioPlayer.instance.preloadGameAudio(AUDIO_MONSTER_EVOLVE);
  }

  /**
   * Plays the intro audio when returning to the tab
   */
  private playIntroAudio() {
    // Set flag to indicate we're playing intro audio due to visibility change
    this.isPlayingIntroFromVisibilityChange = true;
    
    // Play both audio files with a 1-second delay between them if the document is visible
    if (isDocumentVisible()) {
      // Play the first audio immediately
      AudioPlayer.instance.playAudio(AUDIO_MONSTER_EVOLVE);
      
      // Play the second audio after a 1-second delay
      setTimeout(() => {
        // Double-check visibility before playing the delayed audio
        if (isDocumentVisible()) {
          AudioPlayer.instance.playAudio(AUDIO_INTRO);
        }
      }, 1000);
    } else {
      this.isPlayingIntroFromVisibilityChange = false;
    }
  }

  /**
   * Clears all timeouts to prevent memory leaks and unexpected behavior
   */
  private clearAllTimeouts() {
    if (this.evolutionCompleteTimeoutId !== null) {
      clearTimeout(this.evolutionCompleteTimeoutId);
      this.evolutionCompleteTimeoutId = null;
    }
    
    if (this.fadeEffectTimeoutId !== null) {
      clearTimeout(this.fadeEffectTimeoutId);
      this.fadeEffectTimeoutId = null;
    }
    
    if (this.evolutionSoundEffectsTimeoutId !== null) {
      clearTimeout(this.evolutionSoundEffectsTimeoutId);
      this.evolutionSoundEffectsTimeoutId = null;
    }

    this.transitionTimeoutIds.forEach((id) => clearTimeout(id));
    this.transitionTimeoutIds = [];
  }

  // The phase the monster is growing into (1, 2 or 3), from the new phase number.
  private static getNewPhaseIndex(phase: number): number {
    const lastPhase = MONSTER_PHASE_ARTBOARDS.length - 1;
    return Math.min(Math.max(Math.round(phase) || 1, 1), lastPhase);
  }

  /** Plays the burst transition on a temporary canvas above the monster. */
  private startTransitionOverlay() {
    const monsterCanvas = this.evolutionProps.canvas;
    const parent = monsterCanvas?.parentElement;
    if (!parent) return;

    const canvas = document.createElement('canvas');
    canvas.width = monsterCanvas.width;
    canvas.height = monsterCanvas.height;
    // The monster sits in the lower three quarters of its canvas, so the
    // burst (centred on its own canvas) is shifted down to land on it.
    canvas.style.cssText =
      'position:absolute;left:0;top:12.5%;width:100%;height:100%;z-index:14;pointer-events:none;';
    parent.appendChild(canvas);
    this.transitionCanvas = canvas;

    this.transitionRive = new Rive({
      src: EVOLUTION_TRANSITION.src,
      canvas,
      artboard: EVOLUTION_TRANSITION.artboard,
      animations: [EVOLUTION_TRANSITION.animation],
      autoplay: true,
      layout: new Layout({ fit: Fit.Cover, alignment: Alignment.Center }),
      useOffscreenRenderer: true,
    });
  }

  private removeTransitionOverlay() {
    this.transitionRive?.cleanup();
    this.transitionRive = null;
    this.transitionCanvas?.remove();
    this.transitionCanvas = null;
  }

  setCanvasPosition(position: 'evolution' | 'normal') {
    const pos = CANVAS_Z_INDEX_MAP[position];
    if (this.evolutionProps.canvas) {
      this.evolutionProps.canvas.style.zIndex = pos.zIndex;
    }
  }

  private handleEvolutionComplete() {
    // Play the audio sequence first before any visual changes
    this.playEvolutionCompletionAudios();
    
    // Then handle the visual changes
    const bgElement = document.getElementById('levelend-background');
    if (bgElement) {
      bgElement.classList.add('fade-out');
    }
    this.setCanvasPosition('normal');
  }

  // Play audio sequence after evolution animation completes
  private playEvolutionCompletionAudios() {
    // First stop any currently playing audio
    AudioPlayer.instance.stopAllAudios();

    // Only proceed if the tab is visible to avoid unnecessary audio playback
    if (!isDocumentVisible()) {
      return;
    }

    // Play the first audio immediately
    AudioPlayer.instance.playAudio(AUDIO_MONSTER_EVOLVE);
    
    // Play the second audio after a 1-second delay
    setTimeout(() => {
      // Double-check visibility before playing the delayed audio
      if (isDocumentVisible()) {
        AudioPlayer.instance.playAudio(AUDIO_INTRO);
      }
    }, 1000);
  }

  public startAnimation() {
    const newPhase = EvolutionAnimationComponent.getNewPhaseIndex(this.evolutionProps.monsterPhaseNumber);
    const later = (fn: () => void, delay: number) => {
      this.transitionTimeoutIds.push(setTimeout(fn, delay) as unknown as number);
    };

    this.startTransitionOverlay();
    if (isDocumentVisible()) {
      AudioPlayer.instance.playAudio(EvolutionAnimationComponent.SWOOSH_SFX_AUDIO);
    }
    later(() => {
      if (isDocumentVisible()) {
        AudioPlayer.instance.playAudio(EvolutionAnimationComponent.POOF_SFX_AUDIO);
      }
    }, this.TRANSITION_POOF_DELAY);
    later(() => {
      this.switchArtboard(
        MONSTER_PHASE_ARTBOARDS[newPhase],
        RiveMonsterComponent.Animations.HAPPY
      );
    }, this.TRANSITION_SWAP_DELAY);
    later(() => this.removeTransitionOverlay(), this.TRANSITION_END_DELAY);

    // Set gray class 900ms before fade-out
    this.fadeEffectTimeoutId = setTimeout(() => {
      const levelEndBg = document.getElementById('levelend-background');
      if (levelEndBg) {
        levelEndBg.classList.add('gray');
      }
    }, this.EVOLUTION_ANIMATION_FADE_EFFECT_DELAY) as unknown as number;

    // Set timeout to handle animation completion
    this.evolutionCompleteTimeoutId = setTimeout(() => {
      // Only proceed with visual and audio effects if the tab is visible
      if (isDocumentVisible()) {
        this.handleEvolutionComplete();

        //update the record in game state.
        gameStateService.updateMonsterPhaseState(this.monsterPhaseNumber);
      }
      
      // Always call onComplete callback regardless of visibility
      // This ensures tests can verify the callback is called
      if (this.evolutionProps.onComplete) {
        this.evolutionProps.onComplete();
      }
      
      // Clear the timeout ID since it has executed
      this.evolutionCompleteTimeoutId = null;
    }, this.EVOLUTION_ANIMATION_COMPLETE_DELAY) as unknown as number;
  }

  public dispose() {
    // Clear all timeouts first to prevent any pending operations
    this.clearAllTimeouts();
    
    this.removeTransitionOverlay();

    if (this.backgroundElement) {
      this.backgroundElement.destroy();
    }

    // Stop any playing audio before disposing
    if (AudioPlayer.instance) {
      AudioPlayer.instance.stopAllAudios();
    }

    // Remove visibility change listener when dispose
    document.removeEventListener('visibilitychange', this.boundHandleVisibilityChange, false);

    super.dispose();
  }
}
