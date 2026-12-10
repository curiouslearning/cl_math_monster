import { EvolutionAnimationComponent } from './evolution-animation';
import { RiveMonsterComponent } from '@components/riveMonster/rive-monster-component';
import { MONSTER_RIVE, MONSTER_PHASE_ARTBOARDS, EVOLUTION_TRANSITION } from '@constants';
import { Rive } from '@rive-app/canvas';
import * as CommonUtils from '@common';
import { AudioPlayer } from '@components/audio-player';

// Mock dependencies
const mockDestroy = jest.fn();
const mockDispose = jest.fn();
const mockMonsterConstructor = jest.fn();
const mockSwitchArtboard = jest.fn();
const mockTransitionCleanup = jest.fn();

jest.mock('@components/audio-player');

// The burst transition is its own Rive instance on a temporary canvas.
jest.mock('@rive-app/canvas', () => ({
  Rive: jest.fn().mockImplementation(() => ({ cleanup: mockTransitionCleanup })),
  Layout: jest.fn().mockImplementation((config) => config),
  Fit: { Cover: 'cover', Contain: 'contain' },
  Alignment: { Center: 'center' },
}));

// Mock gameStateService
jest.mock('@gameStateService', () => ({
  __esModule: true,
  default: {
    getLevelEndSceneData: jest.fn().mockReturnValue({ monsterPhaseNumber: 0 }),
    checkMonsterPhaseUpdation: jest.fn().mockReturnValue(1),
    updateMonsterPhaseState: jest.fn()
  }
}));

jest.mock('@components/baseHTML/base-html', () => ({
  BaseHTML: jest.fn().mockImplementation(() => ({
    destroy: mockDestroy,
    _init: jest.fn(),
    render: jest.fn()
  }))
}));

// Mock RiveMonsterComponent as a real class so the evolution component can
// extend it and override its methods.
jest.mock('@components/riveMonster/rive-monster-component', () => {
  class RiveMonsterComponent {
    static Animations = { HAPPY: 'Happy' };
    props: any;
    constructor(props: any) {
      mockMonsterConstructor(props);
      this.props = props;
    }
    dispose() { mockDispose(); }
    switchArtboard(...args: any[]) { mockSwitchArtboard(...args); }
    subscribe() {}
    play() {}
  }
  return { RiveMonsterComponent };
});

// Mock isDocumentVisible function
jest.mock('@common', () => {
  const actual = jest.requireActual('@common');
  return {
    ...actual,
    isDocumentVisible: jest.fn(),
    Utils: {
      ...actual.Utils,
      getLanguageSpecificFont: jest.fn().mockResolvedValue('font-name')
    }
  };
});

describe('EvolutionAnimationComponent', () => {
  let evolutionAnimation: EvolutionAnimationComponent;
  let canvas: HTMLCanvasElement;
  let backgroundElement: HTMLElement;
  let levelendBackground: HTMLElement;
  let addEventListenerSpy: jest.SpyInstance;
  let removeEventListenerSpy: jest.SpyInstance;

  beforeEach(() => {
    // Create a canvas element for testing
    canvas = document.createElement('canvas');
    canvas.id = 'rivecanvas';

    // Create background element
    backgroundElement = document.createElement('div');
    backgroundElement.id = 'background';
    document.body.appendChild(backgroundElement);

    // Create levelend-background element
    levelendBackground = document.createElement('div');
    levelendBackground.id = 'levelend-background';
    document.body.appendChild(levelendBackground);

    // Spy on document event listeners
    addEventListenerSpy = jest.spyOn(document, 'addEventListener');
    removeEventListenerSpy = jest.spyOn(document, 'removeEventListener');

    // Reset all mocks before each test
    jest.clearAllMocks();
    
    // Mock isDocumentVisible to return true by default
    (CommonUtils.isDocumentVisible as jest.Mock).mockReturnValue(true);
  });

  afterEach(() => {
    if (evolutionAnimation) {
      evolutionAnimation.dispose();
    }
    // Clean up elements
    [backgroundElement, levelendBackground].forEach(element => {
      if (element && element.parentNode) {
        element.parentNode.removeChild(element);
      }
    });
    
    // Restore spies
    addEventListenerSpy.mockRestore();
    removeEventListenerSpy.mockRestore();
    
    // Reset mocks
    jest.clearAllMocks();
  });

  it.each([
    [1, 'Monster_6_1'],
    [2, 'Monster_6_2'],
    [3, 'Monster_6_3'],
  ])('should start phase %d\'s evolution on the monster as it was (%s)', (monsterPhaseNumber, artboard) => {
    evolutionAnimation = new EvolutionAnimationComponent({
      canvas,
      monsterPhaseNumber,
      autoplay: true
    });

    expect(mockMonsterConstructor).toHaveBeenCalledWith({
      canvas,
      monsterPhaseNumber,
      autoplay: true,
      src: MONSTER_RIVE,
      artboard,
      isEvolving: false,
    });
  });

  it('should treat an unknown phase number as the last evolution', () => {
    evolutionAnimation = new EvolutionAnimationComponent({
      canvas,
      monsterPhaseNumber: 999, // Unknown phase
      autoplay: true
    });

    const lastPhase = MONSTER_PHASE_ARTBOARDS.length - 1;
    expect(mockMonsterConstructor).toHaveBeenCalledWith(
      expect.objectContaining({ artboard: MONSTER_PHASE_ARTBOARDS[lastPhase - 1] })
    );
  });

  it('should play the burst transition on its own canvas above the monster', () => {
    jest.useFakeTimers();
    document.body.appendChild(canvas);

    evolutionAnimation = new EvolutionAnimationComponent({
      canvas,
      monsterPhaseNumber: 1,
      autoplay: true
    });

    const overlay = (Rive as unknown as jest.Mock).mock.calls[0][0];
    expect(overlay).toEqual(expect.objectContaining({
      src: EVOLUTION_TRANSITION.src,
      artboard: EVOLUTION_TRANSITION.artboard,
      animations: [EVOLUTION_TRANSITION.animation],
      autoplay: true,
    }));
    expect(overlay.canvas).not.toBe(canvas);
    expect(overlay.canvas.parentElement).toBe(document.body);

    // The burst runs for 5 seconds, then its canvas is taken away.
    jest.advanceTimersByTime(4999);
    expect(overlay.canvas.parentElement).toBe(document.body);
    jest.advanceTimersByTime(1);
    expect(overlay.canvas.parentElement).toBeNull();
    expect(mockTransitionCleanup).toHaveBeenCalled();

    canvas.remove();
    jest.useRealTimers();
  });

  it('should swap to the next phase while the burst hides the monster', () => {
    jest.useFakeTimers();

    evolutionAnimation = new EvolutionAnimationComponent({
      canvas,
      monsterPhaseNumber: 2,
      autoplay: true
    });

    jest.advanceTimersByTime(2599);
    expect(mockSwitchArtboard).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    expect(mockSwitchArtboard).toHaveBeenCalledWith('Monster_6_3', 'Happy');

    jest.useRealTimers();
  });

  it('should play the swoosh at the start and the poof as the cloud closes in', () => {
    jest.useFakeTimers();
    const playAudio = AudioPlayer.instance.playAudio as jest.Mock;

    evolutionAnimation = new EvolutionAnimationComponent({
      canvas,
      monsterPhaseNumber: 1,
      autoplay: true
    });

    expect(playAudio).toHaveBeenCalledWith(EvolutionAnimationComponent.SWOOSH_SFX_AUDIO);
    expect(playAudio).not.toHaveBeenCalledWith(EvolutionAnimationComponent.POOF_SFX_AUDIO);

    jest.advanceTimersByTime(2000);
    expect(playAudio).toHaveBeenCalledWith(EvolutionAnimationComponent.POOF_SFX_AUDIO);

    jest.useRealTimers();
  });

  it('should stay silent while the tab is hidden', () => {
    jest.useFakeTimers();
    (CommonUtils.isDocumentVisible as jest.Mock).mockReturnValue(false);

    evolutionAnimation = new EvolutionAnimationComponent({
      canvas,
      monsterPhaseNumber: 1,
      autoplay: true
    });
    jest.advanceTimersByTime(5000);

    expect(AudioPlayer.instance.playAudio).not.toHaveBeenCalled();

    jest.useRealTimers();
  });

  it('should cancel the swap and remove the burst when disposed early', () => {
    jest.useFakeTimers();
    document.body.appendChild(canvas);

    evolutionAnimation = new EvolutionAnimationComponent({
      canvas,
      monsterPhaseNumber: 1,
      autoplay: true
    });
    const overlayCanvas = (Rive as unknown as jest.Mock).mock.calls[0][0].canvas;

    jest.advanceTimersByTime(1000);
    evolutionAnimation.dispose();
    jest.advanceTimersByTime(10000);

    expect(overlayCanvas.parentElement).toBeNull();
    expect(mockSwitchArtboard).not.toHaveBeenCalled();
    expect(mockDispose).toHaveBeenCalled();

    canvas.remove();
    jest.useRealTimers();
  });

  it('should set canvas position correctly', () => {
    evolutionAnimation = new EvolutionAnimationComponent({
      canvas,
      monsterPhaseNumber: 1,
      autoplay: true
    });

    // Test evolution position
    evolutionAnimation.setCanvasPosition('evolution');
    expect(canvas.style.zIndex).toBe('13');

    // Test normal position
    evolutionAnimation.setCanvasPosition('normal');
    expect(canvas.style.zIndex).toBe('4');
  });

  it('should call onComplete callback after animation completes', () => {
    // Mock isDocumentVisible to return true for this test
    (CommonUtils.isDocumentVisible as jest.Mock).mockReturnValue(true);
    
    const onComplete = jest.fn();
    
    // Use fake timers before creating the component
    jest.useFakeTimers();
    
    evolutionAnimation = new EvolutionAnimationComponent({
      canvas,
      monsterPhaseNumber: 1,
      autoplay: true,
      onComplete
    });
    
    // Fast-forward time to trigger the timeout callback
    jest.advanceTimersByTime(4999);
    expect(onComplete).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1); // Match component's EVOLUTION_ANIMATION_COMPLETE_DELAY
    
    // Verify the onComplete callback was called
    expect(onComplete).toHaveBeenCalled();
    
    // Restore real timers
    jest.useRealTimers();
  });

  it('should handle evolution completion by updating background and canvas position', () => {
    evolutionAnimation = new EvolutionAnimationComponent({
      canvas,
      monsterPhaseNumber: 1,
      autoplay: true
    });

    // Call handleEvolutionComplete directly
    evolutionAnimation['handleEvolutionComplete']();

    // Check if background got fade-out class
    expect(levelendBackground.classList.contains('fade-out')).toBe(true);
    
    // Check if canvas position was updated
    expect(canvas.style.zIndex).toBe('4'); // normal position
  });

  it('should call stopAllAudios and play audio with delay when playEvolutionCompletionAudios is called', () => {
    // Mock setTimeout
    jest.useFakeTimers();
    
    evolutionAnimation = new EvolutionAnimationComponent({
      canvas,
      monsterPhaseNumber: 1,
      autoplay: true
    });

    // Mock isDocumentVisible to return true for this test
    jest.spyOn(CommonUtils, 'isDocumentVisible').mockReturnValue(true);

    // The burst's own swoosh has already played; count only what follows.
    (AudioPlayer.instance.playAudio as jest.Mock).mockClear();

    // Call playEvolutionCompletionAudios directly
    evolutionAnimation['playEvolutionCompletionAudios']();

    // Check if stopAllAudios was called
    expect(AudioPlayer.instance.stopAllAudios).toHaveBeenCalled();
    
    // Check if playAudio was called once initially (for AUDIO_MONSTER_EVOLVE)
    expect(AudioPlayer.instance.playAudio).toHaveBeenCalledTimes(1);
    
    // Fast-forward time by 1 second
    jest.advanceTimersByTime(1000);
    
    // Check if playAudio was called again (for AUDIO_INTRO)
    expect(AudioPlayer.instance.playAudio).toHaveBeenCalledTimes(2);
    
    // Restore timers and mocks
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('should add visibility change event listener on initialization', () => {
    evolutionAnimation = new EvolutionAnimationComponent({
      canvas,
      monsterPhaseNumber: 1,
      autoplay: true
    });

    // Check if addEventListener was called with the correct event and handler
    expect(addEventListenerSpy).toHaveBeenCalledWith(
      'visibilitychange', 
      expect.any(Function), 
      false
    );
  });

  it('should stop all audios when document is not visible', () => {
    evolutionAnimation = new EvolutionAnimationComponent({
      canvas,
      monsterPhaseNumber: 1,
      autoplay: true
    });

    // Mock isDocumentVisible to return false
    (CommonUtils.isDocumentVisible as jest.Mock).mockReturnValue(false);

    // Call pauseAudios directly
    evolutionAnimation['pauseAudios']();

    // Check if stopAllAudios was called
    expect(AudioPlayer.instance.stopAllAudios).toHaveBeenCalled();
  });

  it('should not stop audios when document is visible', () => {
    evolutionAnimation = new EvolutionAnimationComponent({
      canvas,
      monsterPhaseNumber: 1,
      autoplay: true
    });

    // Reset the mock to ensure clean state
    (AudioPlayer.instance.stopAllAudios as jest.Mock).mockClear();

    // Mock isDocumentVisible to return true
    (CommonUtils.isDocumentVisible as jest.Mock).mockReturnValue(true);

    // Call pauseAudios directly
    evolutionAnimation['pauseAudios']();

    // Check that stopAllAudios was not called
    expect(AudioPlayer.instance.stopAllAudios).not.toHaveBeenCalled();
  });
});
