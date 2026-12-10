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

  // Builds the background. The phase is accepted for future per-phase
  // scenes; today every phase shares the same one.
  public generateBackground(_phase: PhaseNumber): void {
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

    PhasesBackground.activeRive = new Rive({
      src: MONSTER_BACKGROUND.src,
      canvas,
      artboard: MONSTER_BACKGROUND.artboard,
      animations: MONSTER_BACKGROUND.animations,
      autoplay: true,
      layout: new Layout({ fit: Fit.Cover, alignment: Alignment.Center }),
      useOffscreenRenderer: true,
    });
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
