import { EventType as RiveEventType, Rive } from '@rive-app/canvas';

const STICKER_FOLDER = './assets/images/stickers/';

export const STICKER_IMAGES: { [sticker: string]: string } = {
  one: STICKER_FOLDER + 'sticker_1.png',
  two: STICKER_FOLDER + 'sticker_2.png',
  three: STICKER_FOLDER + 'sticker_3.png',
  multiply: STICKER_FOLDER + 'sticker_multiply.png',
  divide: STICKER_FOLDER + 'sticker_divide.png',
};

export interface StickerLayout {
  // Height of a sticker, in the artboard's own units.
  size: number;
  // Which sticker goes on each of the artboard's targets, in target order
  // (`<artboard>_Sticker_1` first). null leaves a target bare.
  stickers: (string | null)[];
}

/**
 * Each monster artboard carries up to four sticker targets on its armor,
 * exported as `<artboard>_Sticker_<n>`. The numbers go on first; the
 * operation symbols join them once the armor has grown.
 */
export const MONSTER_STICKERS: { [artboard: string]: StickerLayout } = {
  Monster_6_1: { size: 46, stickers: ['one', 'two', 'three', null] },
  Monster_6_2: { size: 40, stickers: ['one', 'two', 'three', null] },
  Monster_6_3: { size: 46, stickers: ['one', 'two', 'three', 'multiply'] },
  Monster_6_4: { size: 46, stickers: ['one', 'two', 'multiply', 'divide'] },
};

const imageCache: { [src: string]: HTMLImageElement } = {};

function loadImage(src: string): HTMLImageElement {
  if (!imageCache[src]) {
    const image = new Image();
    image.src = src;
    imageCache[src] = image;
  }
  return imageCache[src];
}

function isReady(image: HTMLImageElement): boolean {
  return image.complete && image.naturalWidth > 0;
}

interface Placement {
  target: string;
  image: HTMLImageElement;
}

/**
 * Draws the stickers onto a monster's canvas, on top of each frame Rive
 * renders. Every frame it reads where the artboard's sticker targets are, so
 * the stickers ride along with the armor as the monster moves.
 */
export class MonsterStickers {
  private rive: Rive | null = null;
  private placements: Placement[] = [];
  private size: number = 0;
  private drawQueued: boolean = false;

  constructor(private readonly canvas: HTMLCanvasElement) {}

  /**
   * Starts drawing the stickers for `artboard` over what `rive` renders.
   * Artboards with no sticker layout, or whose file has no targets, are
   * simply left bare.
   */
  public attach(rive: Rive, artboard: string | undefined): void {
    this.detach();
    const layout = artboard ? MONSTER_STICKERS[artboard] : undefined;
    if (!rive || !layout) return;

    this.size = layout.size;
    this.placements = layout.stickers
      .map((sticker, index) => ({ sticker, target: `${artboard}_Sticker_${index + 1}` }))
      .filter(({ sticker }) => sticker && STICKER_IMAGES[sticker])
      .map(({ sticker, target }) => {
        const image = loadImage(STICKER_IMAGES[sticker]);
        // A sticker that arrives after Rive has gone quiet still gets drawn.
        if (!isReady(image)) image.addEventListener('load', this.onFrame, { once: true });
        return { target, image };
      });
    if (!this.placements.length) return;

    this.rive = rive;
    rive.on(RiveEventType.Advance, this.onFrame);
  }

  public detach(): void {
    try {
      this.rive?.off(RiveEventType.Advance, this.onFrame);
    } catch (error) {
      // The Rive instance was already cleaned up.
    }
    this.rive = null;
    this.placements = [];
  }

  // Rive reports each frame just before it clears and redraws the canvas,
  // so the stickers go on right after that frame's drawing has finished.
  private onFrame = (): void => {
    if (this.drawQueued || !this.rive) return;
    this.drawQueued = true;
    queueMicrotask(() => {
      this.drawQueued = false;
      this.draw();
    });
  };

  private draw(): void {
    const rive = this.rive;
    if (!rive) return;
    try {
      const artboard = (rive as any).artboard;
      const context = this.canvas.getContext('2d');
      const view = this.artboardToCanvas(rive);
      if (!artboard || !context || !view) return;

      for (const { target, image } of this.placements) {
        if (!isReady(image)) continue;
        const node = artboard.transformComponent(target);
        if (!node) continue;
        const world = node.worldTransform();
        const height = this.size;
        const width = height * (image.naturalWidth / image.naturalHeight);

        context.save();
        context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
        context.transform(world.xx, world.xy, world.yx, world.yy, world.tx, world.ty);
        context.drawImage(image, -width / 2, -height / 2, width, height);
        context.restore();
      }
    } catch (error) {
      // The artboard was replaced mid-frame; the next frame draws again.
    }
  }

  // Where Rive puts the artboard on the canvas: fitted inside the layout
  // box without distortion (Fit.Contain) and centred in it.
  private artboardToCanvas(rive: Rive): { scale: number; x: number; y: number } | null {
    const bounds = rive.bounds;
    const layout = rive.layout;
    if (!bounds || !layout) return null;

    const boxMinX = layout.minX || 0;
    const boxMinY = layout.minY || 0;
    const boxWidth = (layout.maxX || this.canvas.width) - boxMinX;
    const boxHeight = (layout.maxY || this.canvas.height) - boxMinY;
    const artboardWidth = bounds.maxX - bounds.minX;
    const artboardHeight = bounds.maxY - bounds.minY;
    if (artboardWidth <= 0 || artboardHeight <= 0) return null;

    const scale = Math.min(boxWidth / artboardWidth, boxHeight / artboardHeight);
    return {
      scale,
      x: boxMinX + (boxWidth - artboardWidth * scale) / 2 - bounds.minX * scale,
      y: boxMinY + (boxHeight - artboardHeight * scale) / 2 - bounds.minY * scale,
    };
  }
}
