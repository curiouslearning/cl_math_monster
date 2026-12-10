import { Rive, Layout, Fit, Alignment } from '@rive-app/canvas';
import { MONSTER_PHASES, MONSTER_PHASE_ARTBOARDS } from '@constants';
import { AudioPlayer } from '@components/audio-player';
import { RiveMonsterComponent } from './rive-monster-component';
import gameStateService from '@gameStateService';

jest.mock('@gameSettingsService', () => ({
  __esModule: true,
  default: {
    getCanvasSizeValues: jest.fn(),
    getRiveCanvasValue: jest.fn(),
    subscribe: jest.fn(),
    publish: jest.fn(),
    EVENTS: {
      GAME_TRAIL_EFFECT_TOGGLE_EVENT: 'GAME_TRAIL_EFFECT_TOGGLE_EVENT',
    },
    getDevicePixelRatioValue: () => 2
  }
}));

jest.mock('@components/audio-player');

// The Math Monster Rive files have a state machine with no inputs. Tests
// that need that set this to true before creating the component.
let mockNoStateMachineInputs = false;

jest.mock('@rive-app/canvas', () => {
  return {
    RuntimeLoader: {
      setWasmUrl: jest.fn(),
    },
    Rive: jest.fn().mockImplementation(({ onLoad, stateMachines }) => {
      const handlers: { [type: string]: (event: any) => void } = {};
      const food = { scaleX: 1, scaleY: 1 };
      const instance = {
        __esModule: true,
        play: jest.fn(),
        stop: jest.fn(),
        reset: jest.fn(),
        handlers,
        food,
        artboard: { transformComponent: jest.fn((name) => (name === 'Food' ? food : null)) },
        on: jest.fn((type, handler) => { handlers[type] = handler; }),
        stateMachineInputs: jest.fn().mockImplementation((name) => {
          if (mockNoStateMachineInputs) return [];
          if (stateMachines) {
            return [
              { name: 'backToIdle', fire: jest.fn() },
              { name: 'isStomped', fire: jest.fn() },
              { name: 'isMouthOpen', fire: jest.fn() },
              { name: 'isMouthClosed', fire: jest.fn() },
              { name: 'isChewing', fire: jest.fn() },
              { name: 'isHappy', fire: jest.fn() },
              { name: 'isSpit', fire: jest.fn() },
              { name: 'isSad', fire: jest.fn() }
            ];
          }
          return undefined;
        }),
        cleanup: jest.fn(),
        cleanupInstances: jest.fn()
      };

      if (onLoad && stateMachines) {
        setTimeout(() => onLoad(), 0);
      }

      return instance;
    }),
    Layout: jest.fn().mockImplementation((config) => ({
      fit: 'Contain',
      alignment: 'Center'
    })),
    Fit: { Contain: 'Contain' },
    Alignment: { Center: 'Center' },
    EventType: { RiveEvent: 'RiveEvent', Stop: 'stop', Loop: 'loop' }
  };
});

jest.mock('@gameStateService', () => ({
  __esModule: true,
  default: {
    saveHitBoxRanges: jest.fn()
  }
}));

describe('RiveMonsterComponent', () => {
  let canvas, gameCanvas, component;

  beforeEach(() => {
    jest.useFakeTimers();
    mockNoStateMachineInputs = false;

    Object.defineProperty(window, 'devicePixelRatio', {
      value: 1,
      configurable: true
    });

    jest.spyOn(console, 'warn');

    canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 600;

    Object.defineProperty(window, 'getComputedStyle', {
      value: () => ({
        top: '0px'
      }),
      configurable: true
    });

    gameCanvas = document.createElement('canvas');
    gameCanvas.width = 800;
    gameCanvas.height = 600;

    Object.defineProperty(canvas, 'getBoundingClientRect', {
      value: () => ({
        width: 800,
        height: 600,
        top: 0,
        left: 0,
        right: 800,
        bottom: 600
      }),
      configurable: true
    });

    component = new RiveMonsterComponent({
      canvas,
      autoplay: true
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  it('should initialize RiveMonsterComponent with correct properties', () => {
    expect(component).toBeDefined();
    expect(component['riveInstance']).toBeDefined();
    expect(component['props'].canvas).toBe(canvas);
  });

  it('should call Rive with correct parameters on instantiation', () => {
    expect(Rive).toHaveBeenCalledWith({
      src: MONSTER_PHASES[0],
      artboard: MONSTER_PHASE_ARTBOARDS[0],
      canvas,
      autoplay: true,
      layout: {
        fit: 'Contain',
        alignment: 'Center'
      },
      stateMachines: ['State Machine 1'],
      assetLoader: undefined,
      onLoad: expect.any(Function),
      useOffscreenRenderer: true,
    });
  });

  it('should call onLoad callback if provided', () => {
    const onLoadMock = jest.fn();
    new RiveMonsterComponent({
      canvas,
      autoplay: true,
      onLoad: onLoadMock
    });

    jest.runAllTimers();
    expect(onLoadMock).toHaveBeenCalled();
  });

  it('should play the specified animation', () => {
    component.play('Idle');
    expect(component['riveInstance'].play).toHaveBeenCalledWith('Idle');
  });

  it('should stop the animation', () => {
    component.stop();
    expect(component['riveInstance'].stop).toHaveBeenCalled();
  });


  it('should trigger state machine input if found', () => {
    const fireMock = jest.fn();
    jest.spyOn(component, 'getInputs').mockReturnValue([{ name: 'isHappy', fire: fireMock }]);

    component.triggerInput('isHappy');
    expect(fireMock).toHaveBeenCalled();
  });

  it('should log a warning if input is not found', () => {
    console.warn = jest.fn();
    component.triggerInput('nonExistentInput');
    expect(console.warn).toHaveBeenCalledWith('Input nonExistentInput not found.');
  });

  it('should dispose of Rive instance', () => {
    const riveInstance = component['riveInstance'];
    component.dispose();

    expect(riveInstance.cleanup).toHaveBeenCalled();
    expect(component['riveInstance']).toBeNull();
  });

  it('should return empty array for getInputs when in evolution mode', () => {
    const evolutionComponent = new RiveMonsterComponent({
      canvas,
      autoplay: true,
      isEvolving: true
    });

    const inputs = evolutionComponent.getInputs();
    expect(inputs).toEqual([]);
  });

  it('should return state machine inputs when not in evolution mode', () => {
    const inputs = component.getInputs();
    expect(inputs).toEqual([
      { name: 'backToIdle', fire: expect.any(Function) },
      { name: 'isStomped', fire: expect.any(Function) },
      { name: 'isMouthOpen', fire: expect.any(Function) },
      { name: 'isMouthClosed', fire: expect.any(Function) },
      { name: 'isChewing', fire: expect.any(Function) },
      { name: 'isHappy', fire: expect.any(Function) },
      { name: 'isSpit', fire: expect.any(Function) },
      { name: 'isSad', fire: expect.any(Function) },
    ]);
  });

  it('should cleanup previous instance when evolving', () => {
    const previousMonster = new RiveMonsterComponent({
      canvas,
      autoplay: true,
      isEvolving: true
    });
    

    const initialInstance = previousMonster['riveInstance'];
    previousMonster.dispose();
    const evolutionComponent = new RiveMonsterComponent({
      canvas,
      autoplay: true,
      isEvolving: true
    });

    expect(initialInstance.cleanup).toHaveBeenCalled();
    expect(evolutionComponent['riveInstance']).toBeDefined();
    expect(evolutionComponent['riveInstance']).not.toBe(initialInstance);
  });

  describe('with the Math Monster files (timelines, no state machine inputs)', () => {
    const EAT = RiveMonsterComponent.EAT_SFX_AUDIO;
    const SPIT = RiveMonsterComponent.SPIT_SFX_AUDIO;
    const SAD = RiveMonsterComponent.DISAPPOINTED_SFX_AUDIO;
    const playAudio = AudioPlayer.instance.playAudio as jest.Mock;

    const createLoaded = (artboard?: string) => {
      mockNoStateMachineInputs = true;
      const monster = new RiveMonsterComponent({ canvas, autoplay: true, artboard });
      jest.advanceTimersByTime(0); // the mocked Rive reports "loaded" on the next tick
      return monster;
    };
    const rive = (monster) => monster['riveInstance'];
    const soundsPlayed = (audio: string) => playAudio.mock.calls.filter(([src]) => src === audio).length;

    afterEach(() => {
      window.history.pushState({}, '', window.location.pathname);
    });

    it('plays the Idle timeline as soon as the monster loads', () => {
      const monster = createLoaded();

      expect(rive(monster).reset).toHaveBeenCalledWith({
        artboard: 'Monster_6_1',
        animations: ['Idle'],
        autoplay: true,
      });
      expect(rive(monster).play).toHaveBeenCalledWith('Idle');
    });

    it.each([
      ['backToIdle', 'Idle'],
      ['isStomped', 'Stomp'],
      ['isMouthOpen', 'MouthOpen'],
      ['isMouthClosed', 'MouthClosed'],
      ['isChewing', 'Chew'],
      ['isHappy', 'Happy'],
      ['isSpit', 'Spit'],
      ['isSad', 'Sad'],
    ])('plays the timeline for %s from the rest pose', (trigger, timeline) => {
      const monster = createLoaded('Monster_6_2');
      rive(monster).reset.mockClear();
      rive(monster).play.mockClear();

      monster.triggerInput(trigger);

      expect(rive(monster).reset).toHaveBeenCalledWith({
        artboard: 'Monster_6_2',
        animations: [timeline],
        autoplay: true,
      });
      // reset() alone does not restart a timeline that has already ended.
      expect(rive(monster).play).toHaveBeenCalledWith(timeline);
    });

    it('warns about a trigger it has no timeline for', () => {
      const monster = createLoaded();
      console.warn = jest.fn();

      monster.triggerInput('isDancing');

      expect(console.warn).toHaveBeenCalledWith('Input isDancing not found.');
    });

    it('plays the eating sound straight away when chewing', () => {
      const monster = createLoaded();

      monster.triggerInput('isChewing');

      expect(playAudio).toHaveBeenCalledWith(EAT);
    });

    it('plays the disappointed sound straight away when sad', () => {
      const monster = createLoaded();

      monster.triggerInput('isSad');

      expect(playAudio).toHaveBeenCalledWith(SAD);
    });

    it.each([
      ['Monster_6_1', 950],
      ['Monster_6_2', 800],
      ['Monster_6_3', 800],
      ['Monster_6_4', 800],
    ])('holds the spit sound for %s until the mouth opens at %dms', (artboard, delay) => {
      const monster = createLoaded(artboard);

      monster.triggerInput('isSpit');
      jest.advanceTimersByTime(delay - 1);
      expect(soundsPlayed(SPIT)).toBe(0);

      jest.advanceTimersByTime(1);
      expect(soundsPlayed(SPIT)).toBe(1);
    });

    it('lets ?spitSfxMs= in the page address override the spit sound delay', () => {
      window.history.pushState({}, '', '?spitSfxMs=300');
      const monster = createLoaded('Monster_6_2');

      monster.triggerInput('isSpit');
      jest.advanceTimersByTime(299);
      expect(soundsPlayed(SPIT)).toBe(0);

      jest.advanceTimersByTime(1);
      expect(soundsPlayed(SPIT)).toBe(1);
    });

    it('drops a waiting spit sound when another animation starts first', () => {
      const monster = createLoaded('Monster_6_2');

      monster.triggerInput('isSpit');
      jest.advanceTimersByTime(400);
      monster.triggerInput('backToIdle');
      jest.advanceTimersByTime(2000);

      expect(soundsPlayed(SPIT)).toBe(0);
    });

    it('drops a waiting spit sound when the monster is disposed', () => {
      const monster = createLoaded('Monster_6_2');

      monster.triggerInput('isSpit');
      monster.dispose();
      jest.advanceTimersByTime(2000);

      expect(soundsPlayed(SPIT)).toBe(0);
    });

    it('goes back to Idle when a one-shot timeline ends', () => {
      const monster = createLoaded();
      monster.triggerInput('isChewing');
      rive(monster).reset.mockClear();

      rive(monster).handlers.stop({ data: ['Chew'] });

      expect(rive(monster).reset).toHaveBeenCalledWith(
        expect.objectContaining({ animations: ['Idle'] })
      );
    });

    it('goes back to Idle when a looping timeline completes a loop', () => {
      const monster = createLoaded();
      monster.triggerInput('isHappy');
      rive(monster).reset.mockClear();

      rive(monster).handlers.loop({ data: { animation: 'Happy' } });

      expect(rive(monster).reset).toHaveBeenCalledWith(
        expect.objectContaining({ animations: ['Idle'] })
      );
    });

    it('holds the open mouth instead of going back to Idle', () => {
      const monster = createLoaded();
      monster.triggerInput('isMouthOpen');
      rive(monster).reset.mockClear();

      rive(monster).handlers.stop({ data: ['MouthOpen'] });

      expect(rive(monster).reset).not.toHaveBeenCalled();
    });

    it('ignores the end of a timeline that has already been replaced', () => {
      const monster = createLoaded();
      monster.triggerInput('isChewing');
      monster.triggerInput('isMouthOpen');
      rive(monster).reset.mockClear();

      rive(monster).handlers.stop({ data: ['Chew'] });

      expect(rive(monster).reset).not.toHaveBeenCalled();
    });

    it('keeps the spat-out object hidden while the monster is not spitting', () => {
      const monster = createLoaded();
      expect(rive(monster).food).toEqual({ scaleX: 0, scaleY: 0 });

      monster.triggerInput('isChewing');
      jest.advanceTimersByTime(3000);

      expect(rive(monster).food).toEqual({ scaleX: 0, scaleY: 0 });
    });

    it.each([
      ['Monster_6_1', 900],
      ['Monster_6_2', 750],
    ])('shows the spat-out object for %s only once it leaves the mouth at %dms', (artboard, release) => {
      const monster = createLoaded(artboard);
      rive(monster).food.scaleX = 1;
      rive(monster).food.scaleY = 1; // the Spit timeline starts from the rest pose

      monster.triggerInput('isSpit');
      jest.advanceTimersByTime(release - 1);
      expect(rive(monster).food).toEqual({ scaleX: 0, scaleY: 0 });

      jest.advanceTimersByTime(1);
      expect(rive(monster).food).toEqual({ scaleX: 1, scaleY: 1 });
    });

    it('still fires state machine inputs for files that have them', () => {
      mockNoStateMachineInputs = false;
      const monster = new RiveMonsterComponent({ canvas, autoplay: true });
      jest.advanceTimersByTime(0);

      monster.triggerInput('isChewing');

      expect(monster['riveInstance'].reset).not.toHaveBeenCalled();
      expect(playAudio).not.toHaveBeenCalledWith(EAT);
    });
  });
});
