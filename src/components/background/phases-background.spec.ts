import { Rive } from '@rive-app/canvas';
import { MONSTER_BACKGROUND } from '@constants';
import { PhasesBackground } from './phases-background';

// Artboards the mocked background file contains, as name -> animations.
let mockFileArtboards: { [name: string]: string[] } = {};

jest.mock('@rive-app/canvas', () => ({
  Rive: jest.fn().mockImplementation((options) => {
    const instance = {
      options,
      reset: jest.fn(),
      pause: jest.fn(),
      cleanup: jest.fn(),
      get contents() {
        return {
          artboards: Object.entries(mockFileArtboards).map(([name, animations]) => ({ name, animations })),
        };
      },
    };
    return instance;
  }),
  Layout: jest.fn().mockImplementation((config) => config),
  Fit: { Cover: 'cover' },
  Alignment: { Center: 'center' },
}));

describe('PhasesBackground', () => {
  const RiveMock = Rive as unknown as jest.Mock;
  const latestRive = () => RiveMock.mock.results[RiveMock.mock.results.length - 1].value;
  const finishLoading = (rive = latestRive()) => rive.options.onLoad();
  let background: PhasesBackground;

  beforeEach(() => {
    document.body.innerHTML = '<div id="background"><div id="background-elements"></div></div>';
    mockFileArtboards = { Background_6_1: ['Cloud 1 Loop', 'Cloud 2 Loop'] };
    RiveMock.mockClear();
    background = new PhasesBackground();
  });

  afterEach(() => {
    background.clearBackgroundContent();
  });

  it('draws the background on its own canvas', () => {
    background.generateBackground(0);

    const canvas = document.querySelector('#background-elements canvas#phasebg-canvas');
    expect(canvas).not.toBeNull();
    expect(latestRive().options).toEqual(expect.objectContaining({
      src: MONSTER_BACKGROUND.src,
      canvas,
      artboard: 'Background_6_1',
      animations: ['Cloud 1 Loop', 'Cloud 2 Loop'],
      autoplay: true,
    }));
  });

  it('keeps the first scene for the first monster phase', () => {
    background.generateBackground(0);
    finishLoading();

    expect(latestRive().reset).not.toHaveBeenCalled();
  });

  it.each([
    [1, 'Background_6_2'],
    [2, 'Background_6_3'],
    [3, 'Background_6_4'],
  ])('switches to the scene for monster phase %d (%s) when the file has it', (phase, artboard) => {
    mockFileArtboards[artboard] = ['Birds Loop'];

    background.generateBackground(phase as 1 | 2 | 3);
    finishLoading();

    expect(latestRive().reset).toHaveBeenCalledWith({
      artboard,
      animations: ['Birds Loop'],
      autoplay: true,
    });
  });

  it('stays on the first scene when the file has no scene for the phase', () => {
    background.generateBackground(2);
    finishLoading();

    expect(latestRive().reset).not.toHaveBeenCalled();
  });

  it('ignores a background that was replaced before it finished loading', () => {
    mockFileArtboards.Background_6_2 = ['Birds Loop'];
    background.generateBackground(1);
    const first = latestRive();
    background.generateBackground(1);

    finishLoading(first);

    expect(first.cleanup).toHaveBeenCalled();
    expect(first.reset).not.toHaveBeenCalled();
  });

  it('pauses and cleans up the running scene', () => {
    background.generateBackground(0);
    const rive = latestRive();

    background.pause();
    expect(rive.pause).toHaveBeenCalled();

    background.clearBackgroundContent();
    expect(rive.cleanup).toHaveBeenCalled();
    expect(document.querySelector('#background-elements').innerHTML).toBe('');
  });
});
