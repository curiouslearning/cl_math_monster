import { MonsterStickers, MONSTER_STICKERS, STICKER_IMAGES } from './monster-stickers';

jest.mock('@rive-app/canvas', () => ({
  EventType: { Advance: 'advance' },
}));

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function makeContext() {
  return {
    save: jest.fn(),
    restore: jest.fn(),
    setTransform: jest.fn(),
    transform: jest.fn(),
    drawImage: jest.fn(),
  };
}

function makeRive(targets: string[]) {
  const handlers: { [type: string]: Function[] } = {};
  const transformComponent = jest.fn((name: string) =>
    targets.includes(name)
      ? { worldTransform: () => ({ xx: 1, xy: 0, yx: 0, yy: 1, tx: 100, ty: 200 }) }
      : null
  );
  return {
    handlers,
    transformComponent,
    artboard: { transformComponent },
    bounds: { minX: 0, minY: 0, maxX: 500, maxY: 500 },
    layout: { minX: 0, minY: 250, maxX: 1000, maxY: 1000 },
    on: jest.fn((type: string, handler: Function) => {
      (handlers[type] = handlers[type] || []).push(handler);
    }),
    off: jest.fn((type: string, handler: Function) => {
      handlers[type] = (handlers[type] || []).filter((h) => h !== handler);
    }),
    advance() {
      (handlers['advance'] || []).forEach((handler) => handler());
    },
  };
}

describe('MonsterStickers', () => {
  let context: ReturnType<typeof makeContext>;
  let canvas: HTMLCanvasElement;
  let imagesLoaded: boolean;

  beforeAll(() => {
    Object.defineProperty(HTMLImageElement.prototype, 'complete', { get: () => imagesLoaded, configurable: true });
    Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', { get: () => (imagesLoaded ? 300 : 0), configurable: true });
    Object.defineProperty(HTMLImageElement.prototype, 'naturalHeight', { get: () => (imagesLoaded ? 600 : 0), configurable: true });
  });

  beforeEach(() => {
    imagesLoaded = true;
    context = makeContext();
    canvas = { width: 1000, height: 1000, getContext: jest.fn(() => context) } as any;
  });

  const targetsFor = (artboard: string) => [1, 2, 3, 4].map((n) => `${artboard}_Sticker_${n}`);

  it('gives the first two stages only the numbers', () => {
    for (const artboard of ['Monster_6_1', 'Monster_6_2']) {
      const used = MONSTER_STICKERS[artboard].stickers.filter(Boolean);
      expect(used).toEqual(['one', 'two', 'three']);
    }
  });

  it('adds the operation symbols on the last two stages', () => {
    expect(MONSTER_STICKERS.Monster_6_3.stickers).toContain('multiply');
    expect(MONSTER_STICKERS.Monster_6_4.stickers).toEqual(expect.arrayContaining(['multiply', 'divide']));
  });

  it('only uses stickers that have an image', () => {
    Object.values(MONSTER_STICKERS).forEach(({ stickers }) =>
      stickers.filter(Boolean).forEach((sticker) => expect(STICKER_IMAGES[sticker]).toBeDefined())
    );
  });

  it('draws each sticker on its target after a frame', async () => {
    const rive = makeRive(targetsFor('Monster_6_1'));
    new MonsterStickers(canvas).attach(rive as any, 'Monster_6_1');

    rive.advance();
    expect(context.drawImage).not.toHaveBeenCalled(); // waits for Rive's own drawing
    await flush();

    expect(context.drawImage).toHaveBeenCalledTimes(3);
    expect(rive.transformComponent).toHaveBeenCalledWith('Monster_6_1_Sticker_1');
    expect(rive.transformComponent).toHaveBeenCalledWith('Monster_6_1_Sticker_3');
    expect(rive.transformComponent).not.toHaveBeenCalledWith('Monster_6_1_Sticker_4');
  });

  it('places stickers where Rive fits the artboard on the canvas', async () => {
    const rive = makeRive(targetsFor('Monster_6_1'));
    new MonsterStickers(canvas).attach(rive as any, 'Monster_6_1');
    rive.advance();
    await flush();

    // 500x500 artboard contained in the 1000x750 box below y=250: scale 1.5, centred across.
    expect(context.setTransform).toHaveBeenCalledWith(1.5, 0, 0, 1.5, 125, 250);
    expect(context.transform).toHaveBeenCalledWith(1, 0, 0, 1, 100, 200);
    const size = MONSTER_STICKERS.Monster_6_1.size;
    const [, x, y, width, height] = context.drawImage.mock.calls[0];
    expect(height).toBe(size);
    expect(width).toBe(size / 2); // keeps the image's proportions
    expect(x).toBe(-width / 2);
    expect(y).toBe(-height / 2);
  });

  it('draws once per frame however many times Rive reports it', async () => {
    const rive = makeRive(targetsFor('Monster_6_2'));
    new MonsterStickers(canvas).attach(rive as any, 'Monster_6_2');
    rive.advance();
    rive.advance();
    await flush();
    expect(context.drawImage).toHaveBeenCalledTimes(3);
  });

  it('leaves the monster bare when the file has no sticker targets', async () => {
    const rive = makeRive([]);
    new MonsterStickers(canvas).attach(rive as any, 'Monster_6_3');
    rive.advance();
    await flush();
    expect(context.drawImage).not.toHaveBeenCalled();
  });

  it('does nothing for an artboard without a sticker layout', () => {
    const rive = makeRive([]);
    new MonsterStickers(canvas).attach(rive as any, 'Explosion');
    expect(rive.on).not.toHaveBeenCalled();
  });

  it('skips stickers whose image has not loaded yet', async () => {
    imagesLoaded = false;
    const rive = makeRive(targetsFor('Monster_6_1'));
    new MonsterStickers(canvas).attach(rive as any, 'Monster_6_1');
    rive.advance();
    await flush();
    expect(context.drawImage).not.toHaveBeenCalled();
  });

  it('stops drawing once detached', async () => {
    const rive = makeRive(targetsFor('Monster_6_1'));
    const stickers = new MonsterStickers(canvas);
    stickers.attach(rive as any, 'Monster_6_1');
    stickers.detach();
    expect(rive.off).toHaveBeenCalledWith('advance', expect.any(Function));
    rive.advance();
    await flush();
    expect(context.drawImage).not.toHaveBeenCalled();
  });

  it('moves to the new artboard when attached again', async () => {
    const first = makeRive(targetsFor('Monster_6_1'));
    const second = makeRive(targetsFor('Monster_6_2'));
    const stickers = new MonsterStickers(canvas);
    stickers.attach(first as any, 'Monster_6_1');
    stickers.attach(second as any, 'Monster_6_2');
    first.advance();
    second.advance();
    await flush();
    expect(first.off).toHaveBeenCalled();
    expect(second.transformComponent).toHaveBeenCalledWith('Monster_6_2_Sticker_1');
    expect(first.transformComponent).not.toHaveBeenCalled();
  });

  it('survives an artboard that throws mid-frame', async () => {
    const rive = makeRive(targetsFor('Monster_6_1'));
    (rive.artboard as any).transformComponent = jest.fn(() => { throw new Error('artboard replaced'); });
    new MonsterStickers(canvas).attach(rive as any, 'Monster_6_1');
    rive.advance();
    await expect(flush()).resolves.toBeUndefined();
  });
});
