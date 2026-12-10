import { Rive, Layout, Fit, Alignment, decodeImage } from '@rive-app/canvas';
import { MONSTER_RIVE } from '@constants';

/** Raw PNG bytes for the two monster shapes the jar animation draws. */
export interface MonsterSilhouettes {
  dark: Uint8Array;   // the shadowy monster inside the jar
  fill: Uint8Array;   // the same shape in star-yellow, revealed as the jar fills
}

// Size of the images embedded in the jar Rive file that these replace.
const WIDTH = 312;
const HEIGHT = 367;
const RENDER_SIZE = 720;
// Pixels fainter than this are left out, which drops the soft ground shadow.
const ALPHA_THRESHOLD = 200;
const DARK_RGB = [10, 8, 6];
const FILL_RGB = [248, 216, 69];

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

function toPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) return reject(new Error('Could not encode silhouette'));
      blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject);
    }, 'image/png');
  });
}

/**
 * Draws one phase of the monster off-screen in its resting pose and turns
 * it into flat silhouettes, so the jar always matches the current monster
 * artwork without needing hand-made images.
 */
export function buildMonsterSilhouettes(artboard: string): Promise<MonsterSilhouettes> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = RENDER_SIZE;
    canvas.height = RENDER_SIZE;

    const fail = (error: unknown) => {
      try { rive?.cleanup(); } catch (_) { /* already gone */ }
      reject(error);
    };

    const rive: Rive = new Rive({
      src: MONSTER_RIVE,
      canvas,
      artboard,
      animations: ['Idle'],
      autoplay: false,
      layout: new Layout({ fit: Fit.Contain, alignment: Alignment.Center }),
      onLoadError: () => fail(new Error('Could not load the monster for its silhouette')),
      onLoad: async () => {
        try {
          // The spat-out object rests on the ground beside the monster.
          try {
            const food = (rive as any).artboard?.transformComponent?.('Food');
            if (food) { food.scaleX = 0; food.scaleY = 0; }
          } catch (_) { /* no Food node on this artboard */ }

          rive.scrub('Idle', 0);
          rive.drawFrame?.();
          await nextFrame();
          await nextFrame();

          const context = canvas.getContext('2d');
          const source = context.getImageData(0, 0, canvas.width, canvas.height).data;

          let minX = canvas.width, minY = canvas.height, maxX = -1, maxY = -1;
          for (let y = 0; y < canvas.height; y++) {
            for (let x = 0; x < canvas.width; x++) {
              if (source[(y * canvas.width + x) * 4 + 3] > ALPHA_THRESHOLD) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
              }
            }
          }
          if (maxX < 0) throw new Error('The monster drew nothing');

          const shapeWidth = maxX - minX + 1;
          const shapeHeight = maxY - minY + 1;
          const scale = Math.min(WIDTH / shapeWidth, HEIGHT / shapeHeight);

          const paint = (rgb: number[]): HTMLCanvasElement => {
            const flat = document.createElement('canvas');
            flat.width = canvas.width;
            flat.height = canvas.height;
            const flatContext = flat.getContext('2d');
            const pixels = flatContext.createImageData(canvas.width, canvas.height);
            for (let i = 0; i < source.length; i += 4) {
              pixels.data[i] = rgb[0];
              pixels.data[i + 1] = rgb[1];
              pixels.data[i + 2] = rgb[2];
              pixels.data[i + 3] = source[i + 3] > ALPHA_THRESHOLD ? 255 : 0;
            }
            flatContext.putImageData(pixels, 0, 0);

            // Centre it, standing on the bottom edge, at the embedded image's size.
            const output = document.createElement('canvas');
            output.width = WIDTH;
            output.height = HEIGHT;
            const outputContext = output.getContext('2d');
            outputContext.imageSmoothingQuality = 'high';
            outputContext.drawImage(
              flat, minX, minY, shapeWidth, shapeHeight,
              (WIDTH - shapeWidth * scale) / 2, HEIGHT - shapeHeight * scale,
              shapeWidth * scale, shapeHeight * scale
            );
            return output;
          };

          const [dark, fill] = await Promise.all([
            toPngBytes(paint(DARK_RGB)),
            toPngBytes(paint(FILL_RGB)),
          ]);
          rive.cleanup();
          resolve({ dark, fill });
        } catch (error) {
          fail(error);
        }
      },
    });
  });
}

/** Hands PNG bytes to a Rive image asset in place of its embedded picture. */
export async function applyImage(asset: any, bytes: Uint8Array): Promise<void> {
  const image = await decodeImage(bytes);
  asset.setRenderImage(image);
  image.unref();
}
