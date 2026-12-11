import { BaseBackgroundComponent } from "@components/background/base-background/base-background-component";
import { MONSTER_BACKGROUND } from '@constants';
import { Rive, Layout, Fit, Alignment } from '@rive-app/canvas';

// 0 = Egg monster state | 1 = Hatched monster state | 2 = grown up monster state | 3 = final monster state
type PhaseNumber = 0 | 1 | 2 | 3;

/**
 * Gameplay background: one animated Rive scene drawn on its own canvas
 * behind the monster and stones.
 */
export class PhasesBackground extends BaseBackgroundComponent {
  // Only one background runs at a time, whichever scene created it.
  private static activeRive: Rive | null = null;

  constructor() {
    super("background");
  }

  private getBackgroundElement() {
    return document.getElementById("background-elements");
  }

  // Builds the background for a monster phase. Each phase has its own
  // artboard in the background file; if the file does not contain that
  // artboard, the first phase's scene is shown instead.
  public generateBackground(phase: PhaseNumber): void {
    const backgroundElementsContainer = this.getBackgroundElement();

    if (!backgroundElementsContainer) return;

    this.clearBackgroundContent();

    const section = document.createElement("div");
    section.className = 'evolution-phase-bg';

    const canvas = document.createElement("canvas");
    canvas.id = "phasebg-canvas";
    const scale = window.devicePixelRatio || 1;
    const bounds = (this.element || backgroundElementsContainer).getBoundingClientRect();
    canvas.width = Math.round((bounds.width || window.innerWidth) * scale);
    canvas.height = Math.round((bounds.height || window.innerHeight) * scale);

    section.append(canvas);
    backgroundElementsContainer.appendChild(section);

    const wantedArtboard = MONSTER_BACKGROUND.phaseArtboards[phase] ?? MONSTER_BACKGROUND.artboard;

    // Asking Rive for an artboard the file lacks fails the whole load, so
    // start on the one that is always there and switch once the file's
    // contents are known.
    const rive = new Rive({
      src: MONSTER_BACKGROUND.src,
      canvas,
      artboard: MONSTER_BACKGROUND.artboard,
      animations: MONSTER_BACKGROUND.animations,
      autoplay: true,
      layout: new Layout({ fit: Fit.Cover, alignment: Alignment.Center }),
      useOffscreenRenderer: true,
      onLoad: () => {
        if (PhasesBackground.activeRive !== rive) return; // already replaced
        if (wantedArtboard === MONSTER_BACKGROUND.artboard) return;
        const found = rive.contents?.artboards?.find((artboard) => artboard.name === wantedArtboard);
        if (!found) return;
        rive.reset({
          artboard: wantedArtboard,
          animations: found.animations,
          autoplay: true,
        });
      },
    });
    PhasesBackground.activeRive = rive;
  }

  // Freezes the scene on its current frame (it stays visible behind the
  // level-end screen) so it stops using the CPU once gameplay is over.
  public pause(): void {
    PhasesBackground.activeRive?.pause();
  }

  private static disposeActive(): void {
    PhasesBackground.activeRive?.cleanup();
    PhasesBackground.activeRive = null;
  }

  // Clears only the content within the #background-elements container
  public clearBackgroundContent(): void {
    PhasesBackground.disposeActive();
    const backgroundElementsContainer = this.getBackgroundElement();
    if (backgroundElementsContainer) {
      backgroundElementsContainer.innerHTML = ""; // Clear only dynamic background elements
    }
  }
}
