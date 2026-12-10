import { JAR_PROGRESSION, MONSTER_PHASE_ARTBOARDS } from '@constants';
import { applyImage, buildMonsterSilhouettes, MonsterSilhouettes } from './monster-silhouette';
import { Fit, Alignment } from '@rive-app/canvas';
import { RiveComponent, RiveComponentConfig } from '../riveComponent/rive-component';
import { AudioPlayer } from '@components/audio-player';

export class JarRiveAnimation extends RiveComponent {

  public static readonly BONUS_RIVE_EVENT = "BonusFillEvent";
  public static readonly END_RIVE_EVENT = "EndEvent";
  public static readonly FILL_RIVE_EVENT = "StarFillEvent";
  public static readonly JAR_FILL_SFX_EVENT = "JarFillSFX";
  public static readonly BONUS_SFX_EVENT = "BonusSFX";
  public static readonly SWOOSH_SFX_EVENT = "SwooshSFX";
  public static readonly SHINE_SFX_EVENT = "ShineSFX";
  public static readonly MATCHBOX_SFX_EVENT = "MatchboxSFX";

  public static readonly BONUS_SFX_AUDIO = "./assets/audios/JarProgression/BonusSFX.mp3"
  public static readonly FILL_SFX_AUDIO = "./assets/audios/JarProgression/JarFillSFX.mp3"
  public static readonly SWOOSH_SFX_AUDIO = "./assets/audios/JarProgression/SwooshSFX.mp3"
  public static readonly SHINE_SFX_AUDIO = "./assets/audios/JarProgression/ShineSFX.mp3"
  public static readonly MATCHBOX_SFX_AUDIO = "./assets/audios/JarProgression/MatchboxSFX.mp3"
  private readonly INPUT_FILL_PERCENT = "Fill Percent";
  private readonly INPUT_SCORE = "Score";
  private readonly INPUT_IS_BONUS = "isBonus";

  constructor(
    canvas: HTMLCanvasElement, 
    private readonly initialFillPercent: number,
    private readonly targetFillPercent: number,
    private readonly bonusFillPercent: number,
    private readonly stars: number,
    private readonly isBonus: boolean,
    // Phase (0-3) of the monster drawn inside the jar: the one being grown into.
    private readonly monsterPhase: number = MONSTER_PHASE_ARTBOARDS.length - 1
  ){
    super(canvas);
    this.preloadAudioAssets();
    this.initializeListeners();

    // The jar file has the old monster's outline baked in as two images.
    // Draw the new monster's outline first, then start the jar with it. If
    // that fails the jar still plays, with its built-in outline.
    const artboard = MONSTER_PHASE_ARTBOARDS[
      Math.min(Math.max(this.monsterPhase, 0), MONSTER_PHASE_ARTBOARDS.length - 1)
    ];
    buildMonsterSilhouettes(artboard)
      .catch((error): null => {
        console.warn('Jar: using built-in monster outline.', error);
        return null;
      })
      .then((silhouettes) => {
        if (this.isDisposed) return;
        this.silhouettes = silhouettes;
        this.init();
      });
  }

  // Names of the images inside the jar Rive file that show the monster.
  private static readonly DARK_SILHOUETTE_ASSET = "Monster_1_4_Silhouette";
  private static readonly FILL_SILHOUETTE_ASSET = "Vector";
  private silhouettes: MonsterSilhouettes | null = null;
  private isDisposed: boolean = false;

  public override dispose() {
    this.isDisposed = true;
    super.dispose();
  }

  protected override createRiveConfig(): RiveComponentConfig {
    const canvasWidth = this.canvas.width;
    const canvasHeight = this.canvas.height;
    // We can increase or decrease the percent at which the min Y need to be set (0.25 = 25%)
    const minY = canvasHeight * 0.25;
    const maxY = canvasHeight;
    return {
      
      src: JAR_PROGRESSION,
      canvas: this.canvas,
      autoplay: false,
      fit: Fit.Contain,
      alignment: Alignment.Center,
      minY: minY,
      maxX: canvasWidth,
      maxY: maxY,
      stateMachine: "State Machine 1",
      assetLoader: (asset) => {
        if (!this.silhouettes || !asset?.isImage) return false;
        const bytes =
          asset.name === JarRiveAnimation.DARK_SILHOUETTE_ASSET ? this.silhouettes.dark :
          asset.name === JarRiveAnimation.FILL_SILHOUETTE_ASSET ? this.silhouettes.fill :
          null;
        if (!bytes) return false;
        applyImage(asset, bytes).catch((error) => console.warn('Jar: outline not applied.', error));
        return true;
      }
    };
  }
  
  private preloadAudioAssets(): void {
    AudioPlayer.instance.preloadGameAudio(JarRiveAnimation.FILL_SFX_AUDIO);
    AudioPlayer.instance.preloadGameAudio(JarRiveAnimation.BONUS_SFX_AUDIO);
    AudioPlayer.instance.preloadGameAudio(JarRiveAnimation.SWOOSH_SFX_AUDIO);
    AudioPlayer.instance.preloadGameAudio(JarRiveAnimation.SHINE_SFX_AUDIO);
    AudioPlayer.instance.preloadGameAudio(JarRiveAnimation.MATCHBOX_SFX_AUDIO);
  }

  private initializeListeners(): void {
    
    this.subscribe(JarRiveAnimation.FILL_RIVE_EVENT, () => { this.setJarFill(this.targetFillPercent); });
    this.subscribe(JarRiveAnimation.BONUS_RIVE_EVENT, () => { this.setJarFill(this.bonusFillPercent);});
    this.subscribe(JarRiveAnimation.JAR_FILL_SFX_EVENT, () => { AudioPlayer.instance.playAudio(JarRiveAnimation.FILL_SFX_AUDIO); });
    this.subscribe(JarRiveAnimation.BONUS_SFX_EVENT, () => { AudioPlayer.instance.playAudio(JarRiveAnimation.BONUS_SFX_AUDIO); });
    this.subscribe(JarRiveAnimation.SWOOSH_SFX_EVENT, () => { AudioPlayer.instance.playAudio(JarRiveAnimation.SWOOSH_SFX_AUDIO); });
    this.subscribe(JarRiveAnimation.SHINE_SFX_EVENT, () => { AudioPlayer.instance.playAudio(JarRiveAnimation.SHINE_SFX_AUDIO); });
    this.subscribe(JarRiveAnimation.MATCHBOX_SFX_EVENT, () => { AudioPlayer.instance.playAudio(JarRiveAnimation.MATCHBOX_SFX_AUDIO); });
  }

  /**
   * Rive onLoad callback — invoked automatically when the Rive file finishes loading.
   * Handles initialization of state machine inputs and orchestrates the jar fill
   * and score animations once the Rive instance is ready.
  */
  protected override riveOnLoadCallback() {
    super.riveOnLoadCallback();
    
    this.setScoreInput(this.stars);
    this.setJarFill(this.initialFillPercent);
    this.setIsBonus(this.isBonus);
    
    this.riveInstance.play();
  }

  public setScoreInput(score: number) {
    this.setNumberInput(this.INPUT_SCORE, score);
  }

  public setJarFill(jarValue: number) {
    this.setNumberInput(this.INPUT_FILL_PERCENT, jarValue);
  }

  public setIsBonus(isBonus: boolean) {
    this.setBooleanInput(this.INPUT_IS_BONUS, isBonus);
  }

  public stopRive(): void {
    this.stop();
  }
}
