import { childStorage } from "@common";
import { getData, DataModal, customFonts, GameScore } from "@data";
import { SceneHandler } from "@sceneHandler/scene-handler";
import { AUDIO_URL_PRELOAD, IsCached, PreviousPlayedLevel } from "@constants";
import { Workbox } from "workbox-window";
import { AnalyticsIntegration, AnalyticsEventType } from "./analytics/analytics-integration";
import {
  Utils,
  VISIBILITY_CHANGE,
  Debugger,
  lang,
  pseudoId,
  isDocumentVisible,
} from "@common";
import { AudioPlayer } from "@components";
import { loadBinary } from "./utils/loadBinary";
import { RuntimeLoader } from "@rive-app/canvas";
import {
  SessionStart,
  SessionEnd,
} from "./analytics/analytics-event-interface";
import { URL } from "@data";
import './styles/main.scss';
import gameStateService from "./gameStateService";
import { FeatureFlagsService } from '@curiouslearning/features';
import * as Sentry from '@sentry/browser';

// On file:// (offline React Native container) we cannot rely on Rive's
// auto-detection or its CDN fallback for WebAssembly. The bundled
// rive_fallback.wasm works in every WebView we ship to, so force it
// before any Rive instance is constructed. On HTTP(S) we leave Rive to
// auto-detect — it will load the full rive.wasm when the browser
// supports it. This call is idempotent; the per-component setWasmUrl
// calls under @components/riveMonster, @components/riveComponent, and
// @scenes/progress-scene also set the same URL via the dynamic
// CACHED_RIVE_WASM constant.
if (typeof window !== 'undefined' && window.location.protocol === 'file:') {
  RuntimeLoader.setWasmUrl('./assets/rive/rive_fallback.wasm');
}

// `Sentry` and `FeatureFlagsService` are imported normally above. In
// STANDALONE builds, webpack's `NormalModuleReplacementPlugin`
// (configured in `webpack.config.js`) redirects `@sentry/browser` and
// `@curiouslearning/features` to local stubs under
// `src/standalone-stubs/` so no real SDK code is bundled and no network
// traffic fires. In CDN builds the real packages are used. Either way
// `Sentry.init()` is intentionally not called today — see
// BUILD-STANDALONE.md.
//
// `featureFlagService` is also instantiated in `scene-handler.ts` for
// the Quick-Start gate; both sites share the same import, so the
// replacement plugin handles them uniformly.
const featureFlagService = new FeatureFlagsService({
  metaData: { userId: pseudoId },
});
// Reference Sentry once so the `import * as Sentry` is not eliminated
// as unused — keeps the replacement plugin's stub in the standalone
// bundle in case future code calls Sentry.init() / captureException()
// without being aware of the guard.
void Sentry;

declare const window: any;

class App {
  private canvas: HTMLCanvasElement;
  private riveCanvas: HTMLCanvasElement;
  private treasureCanvas: HTMLCanvasElement;
  private versionInfoElement: HTMLElement;
  private lang: string;
  private is_cached: Map<string, boolean>;
  private progressBar: HTMLElement | null;
  private progressBarContainer: HTMLElement | null;
  private channel: BroadcastChannel;
  private sceneHandler: SceneHandler;
  private loadingElement: HTMLElement;
  private majVersion: string;
  private minVersion: string;
  private dataModal: DataModal;
  private startSessionTime: number;
  private titleTextElement: HTMLElement | null;
  private feedBackTextElement: HTMLElement | null;
  public currentProgress: any;
  public background: HTMLElement | null;
  analyticsIntegration: AnalyticsIntegration;
  private logged25: boolean = false;
  private logged50: boolean = false;
  private logged75: boolean = false;

  constructor(lang: string) {
    this.lang = lang;
    this.currentProgress = 25; // Initialize fake progress to 25%
    this.background = document.getElementById("background") as HTMLElement;
    try {
      this.channel = new BroadcastChannel("my-channel");
    } catch (e) {
      this.channel = null as any;
    }
    this.progressBar = document.getElementById("progress-bar") as HTMLElement;
    this.titleTextElement = document.getElementById("title") as HTMLElement;
    this.feedBackTextElement = document.getElementById("feedback-text") as HTMLElement;
    this.progressBarContainer = document.getElementById(
      "progress-bar-container"
    ) as HTMLElement;
    this.versionInfoElement = document.getElementById(
      "version-info-id"
    ) as HTMLElement;
    this.loadingElement = document.getElementById(
      "loading-screen"
    ) as HTMLElement;
    this.is_cached = this.initializeCachedData();
    this.startSessionTime = 0;
    this.init();
    this.channel.addEventListener("message", this.handleServiceWorkerMessage);
    window.addEventListener("beforeunload", this.handleBeforeUnload);
    document.addEventListener(VISIBILITY_CHANGE, this.handleVisibilityChange);
  }

  private async init() {
    // BOOKMARK: Initialize the Firebase Integration singleton.
    // This must be called once at app startup before any other Firebase methods.
    // This step makes sure that the analytics are initialized before any 
    // tracking is done.
    try {
      await Promise.race([
        AnalyticsIntegration.initializeAnalytics(),
        new Promise<void>((resolve) => setTimeout(resolve, 5000)),
      ]);
    } catch (e) {
      console.warn('[CRStandalone] Analytics init failed/timed out:', e);
    }
    this.analyticsIntegration = AnalyticsIntegration.getInstance();
    const font = await Utils.getLanguageSpecificFont(this.lang);
    await this.loadAndCacheFont(font, `./assets/fonts/${font}.ttf`);
    await this.loadTitleFeedbackCustomFont();
    await this.preloadGameAudios();
    try {
      await Promise.race([
        featureFlagService.initialize(),
        new Promise<void>((resolve) => setTimeout(resolve, 5000)),
      ]);
    } catch (e) {
      console.warn('[CRStandalone] Feature flags init failed/timed out:', e);
    }
    this.handleLoadingScreen();
    this.setupCanvas();
    const data = await getData();
    this.majVersion = data.majversion;
    this.minVersion = data.minversion;
    this.dataModal = this.createDataModal(data);
    this.globalInitialization(data);
    this.logSessionStartFirebaseEvent();
    window.addEventListener("resize", () => {
      this.handleResize(this.dataModal);
    });

    const playedInfo = childStorage.getItem(this.lang + "gamePlayedInfo");
    const nextPlayableLevel = playedInfo ? JSON.parse(playedInfo).length - 1 : 0;
    const storageKey = Debugger.DebugMode
      ? PreviousPlayedLevel + this.lang + "Debug"
      : PreviousPlayedLevel + this.lang;

    childStorage.setItem(storageKey, nextPlayableLevel.toString());
    GameScore.migrateOldScoresToNewStars(); // Migrate old scores to new star counts
    if (this.is_cached.has(this.lang)) {
      this.handleCachedScenario(this.dataModal);
    }
    this.registerWorkbox();
  }

  private async loadTitleFeedbackCustomFont() {
    const customTitleFeedbackFont = customFonts[this.lang] || customFonts.default;
    const fontFamily = `'${customTitleFeedbackFont}', sans-serif`;

    await this.loadAndCacheFont(customTitleFeedbackFont, `./assets/fonts/${customTitleFeedbackFont}.ttf`);
    [this.titleTextElement, this.feedBackTextElement].forEach(element => {
      if (element) {
        element.style.fontFamily = fontFamily;
      }
    });
  }
  private logDownloadPercentageComplete(percentage: number, timeDifferenceFromSessonStart: number) {
    const eventData = {
      json_version_number: this.getJsonVersionNumber(),
      ms_since_session_start: timeDifferenceFromSessonStart,
    };

    const eventMap = {
      25: AnalyticsEventType.DOWNLOAD_25,
      50: AnalyticsEventType.DOWNLOAD_50,
      75: AnalyticsEventType.DOWNLOAD_75,
      100: AnalyticsEventType.DOWNLOAD_COMPLETED,
    };

    const eventType = eventMap[percentage];
    if (eventType) {
      this.analyticsIntegration.track(eventType, eventData);
    } else {
      console.warn(`Unsupported progress percentage: ${percentage}`);
    }
    if ((percentage === 25 && this.logged25) ||
      (percentage === 50 && this.logged50) ||
      (percentage === 75 && this.logged75)) {
      return;
    }; // Event already logged, no need to send again }
  }
  private logSessionStartFirebaseEvent() {
    let lastSessionEndTime = childStorage.getItem("lastSessionEndTime");
    let lastTime = 0;
    this.startSessionTime = new Date().getTime();
    if (lastSessionEndTime) {
      let parsedTimestamp = parseInt(lastSessionEndTime);
      if (!isNaN(parsedTimestamp)) {
        lastTime = Math.abs(new Date().getTime() - parsedTimestamp);
      }
    }
    const daysSinceLast = lastTime ? lastTime / (1000 * 60 * 60 * 24) : 0;
    const roundedDaysSinceLast = parseFloat(daysSinceLast.toFixed(3));
    
    this.analyticsIntegration.track(
      AnalyticsEventType.SESSION_START,
      {
        json_version_number: this.getJsonVersionNumber(),
        days_since_last: roundedDaysSinceLast,
      }
    );
  }

  private logSessionEndFirebaseEvent() {
    this.analyticsIntegration.track(
      AnalyticsEventType.SESSION_END,
      {
        json_version_number: this.getJsonVersionNumber(),
        duration: (new Date().getTime() - this.startSessionTime) / 1000,
      }
    );
    childStorage.setItem("lastSessionEndTime", new Date().getTime().toString());
  }

  private initializeCachedData(): Map<string, boolean> {
    const storedData = localStorage.getItem(IsCached);
    const cached: Map<string, boolean> = storedData ? new Map(JSON.parse(storedData)) : new Map();
    // The standalone build ships every asset next to index.html and has no
    // service worker to report download progress, so the language is always
    // ready. Without this the loading bar would wait forever at 25%.
    if (process.env.STANDALONE === 'true') {
      cached.set(this.lang, true);
    }
    return cached;
  }

  private async loadAndCacheFont(fontName: string, fontPath: string) {
    try {
      // loadBinary() picks XHR on file:// (Android WebView in the offline
      // container — fetch and Cache.put both reject file:// per spec) and
      // fetch+Cache on HTTP(S) (PWA / CDN target). Once we have the bytes
      // we hand them straight to FontFace, bypassing the CSS url() loader
      // path which would also re-trigger fetch under the hood.
      const buf = await loadBinary(fontPath);
      const font = new FontFace(fontName, buf);
      await font.load();
      (document as any).fonts.add(font);
    } catch (error) {
      // Font loading must never block init. The browser will fall back to
      // a system font; gameplay continues. Log so QA can spot missing
      // fonts in the container.
      console.warn(`[FTM] loadAndCacheFont failed for ${fontName} ${fontPath}`, error);
    }
  }

  private handleLoadingScreen = () => {
    if (this.is_cached.get(lang)) {
      this.progressBarContainer.style.display = "none";
      this.progressBar.style.display = "none";
    } else {
      this.progressBarContainer.style.display = "flex";
      this.progressBar.style.display = "flex";
      this.progressBar.style.width = "25%";
    }

  };

  private async registerWorkbox(): Promise<void> {
    if (process.env.STANDALONE === 'true' || window.location.protocol === 'file:') return;
    if ("serviceWorker" in navigator) {
      try {
        const wb = new Workbox("./sw.js", {});
        const registration = await wb.register();
        await navigator.serviceWorker.ready;
        await registration.update();

        if (!this.is_cached.has(this.lang)) {
          this.channel?.postMessage({ command: "Cache", data: this.lang });
        } else {
          fetch(URL + "?cache-bust=" + new Date().getTime(), {
            method: "GET",
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": "no-store",
            },
            cache: "no-store",
          })
            .then(async (response) => {
              if (!response.ok) {
                console.error(
                  "Failed to fetch the content file from the server!"
                );
                return;
              }
              const newContentFileData = await response.json();
              const aheadContentVersion =
                newContentFileData["majversion"] +
                "." +
                newContentFileData["minversion"];
              const cachedVersion = localStorage.getItem(
                "version" + lang.toLowerCase()
              );
              // We need to check here for the content version updates
              // If there's a new content version, we need to remove the cached content and reload
              // We are comparing here the contentVersion with the aheadContentVersion
              if (aheadContentVersion && cachedVersion != aheadContentVersion) {
                console.log("Content version mismatch! Reloading...");
                var cachedItem = JSON.parse(localStorage.getItem("is_cached"));
                console.log("current lang  " + lang);
                var newCachedItem = cachedItem.filter(
                  (e) => !e.toString().includes(lang)
                );
                localStorage.setItem(IsCached, JSON.stringify(newCachedItem));
                localStorage.removeItem("version" + lang.toLowerCase());
                // Clear the cache for tht particular content
                caches.delete(lang);
                this.handleUpdateFoundMessage();
              }
            })
            .catch((error) => {
              console.error("Error fetching the content file: " + error);
            });
        }
        navigator.serviceWorker.addEventListener(
          "message",
          this.handleServiceWorkerMessage
        );
      } catch (error) {
        console.error(`Failed to register service worker: ${error}`);
      }
    }
  }

  private setupCanvas() {
    this.canvas = document.getElementById("canvas") as HTMLCanvasElement;
    this.riveCanvas = document.getElementById("rivecanvas") as HTMLCanvasElement;
    this.treasureCanvas = document.getElementById("treasurecanvas") as HTMLCanvasElement;
    let gameWidth: number = Utils.getResponsiveCanvasWidth();
    this.canvas.height = window.innerHeight;
    this.canvas.width = gameWidth;
    this.riveCanvas.height = window.innerHeight;
    this.riveCanvas.width = gameWidth;
    this.treasureCanvas.height = window.innerHeight;
    this.treasureCanvas.width = gameWidth;
    this.background.style.width = `${gameWidth}px`;
  }

  private createDataModal(data: any): DataModal {
    return new DataModal(
      data.title,
      data.OtherAudios,
      data.Levels,
      data.FeedbackTexts,
      data.RightToLeft,
      data.FeedbackAudios,
      data.majversion,
      data.minversion,
      data.version
    );
  }

  private globalInitialization(data: any) {
    globalThis.aboutCompany = data.aboutCompany;
    globalThis.descriptionText = data.descriptionText;
      this.setupMonsterEvolutionStateAPI();
  }
 private setupMonsterEvolutionStateAPI(): void {
    // Feed The Monster (FTM)
    // Using arrow function to preserve 'this' context and access module-level gameStateService
    window.getMonsterEvolutionState = () => {
      try {
        const monsterPhase = gameStateService.checkMonsterPhaseUpdation();
        const successStars = gameStateService.getSuccessStarsCount();

        return {
          app: "feed_the_monster",
          monsterPhase: monsterPhase,
          successStars: successStars,
          timestamp: Date.now()
        };
      } catch (e) {
        return {
          app: "feed_the_monster",
          monsterPhase: 0,
          successStars: 0,
          error: "STATE_NOT_READY",
          timestamp: Date.now()
        };
      }
    };
  }
  private handleResize(dataModal: DataModal): void {
    if (this.is_cached.has(this.lang)) {
      this.updateVersionInfoElement(dataModal);
      this.setupCanvas();
      this.reinitializeSceneHandler(dataModal);
    }
  }

  private updateVersionInfoElement(dataModal: DataModal): void {
    const isDevOrTestEnv = this.is_cached.has(this.lang) && (Debugger.LocalLink || Debugger.TestLink || Debugger.DevelopmentLink || Debugger.DebugMode);
    
    // Update version info when in development/test environment
    if (isDevOrTestEnv) {
      if (dataModal.majVersion && dataModal.minVersion) {
        this.versionInfoElement.innerHTML += `/j.v${dataModal.majVersion}.${dataModal.minVersion}`;
      } else if (dataModal.version) {
        this.versionInfoElement.innerHTML += `/j.v${dataModal.version}`;
      }
    }
    
    // Set toggle button visibility - show in development/test environment or when debug mode is enabled
    const toggleBtn = document.getElementById("toggle-btn");
    if (toggleBtn) {
      toggleBtn.style.display = (isDevOrTestEnv) ? "block" : "none";
    }
  }

  private reinitializeSceneHandler(dataModal: DataModal): void {
    if (this.sceneHandler) {
      this.sceneHandler.dispose();
    }
    delete this.sceneHandler;
    this.sceneHandler = new SceneHandler(dataModal);
    this.passingDataToContainer();
  }

  private handleCachedScenario(dataModal: DataModal): void {
    this.updateVersionInfoElement(dataModal);
    this.sceneHandler = new SceneHandler(dataModal);
    this.passingDataToContainer();
  }

  public passingDataToContainer = (): void => {
    if (window.Android) {
      window.Android.cachedStatus(this.is_cached.get(this.lang) == true);
    }
  };

  public setContainerAppOrientation(): void {
    if (window.Android) {
      window.Android.setContainerAppOrientation("portrait");
    }
  }

  private handleUpdateFoundMessage(): void {
    let text: string = "Update Found\nPress ok to update";
    const userConfirmed: boolean = confirm(text);
    if (userConfirmed) {
      window.location.reload();
    }
  }

  private handleLoadingMessage = (data: { data: number; version: string }): void => {
    if (this.progressBarContainer && this.progressBar) {
      this.showProgressBar();
      let ms_since_session_start = Date.now() - this.startSessionTime
      const progressValue = Math.min(100, Math.max(0, data.data)); // Ensure progress is between 0 and 100
      // Only update if new progress is greater than the current progress
      if (progressValue > this.currentProgress) {
        this.currentProgress = progressValue;
        this.progressBar.style.width = `${this.currentProgress}%`;
        // Log events only once when progress crosses thresholds
        if (this.currentProgress >= 25 && !this.logged25) {
          this.logDownloadPercentageComplete(25, ms_since_session_start);
          this.logged25 = true;
        }
        if (this.currentProgress >= 50 && !this.logged50) {
          this.logDownloadPercentageComplete(50, ms_since_session_start);
          this.logged50 = true;
        }
        if (this.currentProgress >= 75 && !this.logged75) {
          this.logDownloadPercentageComplete(75, ms_since_session_start);
          this.logged75 = true;
        }

        // Check if download completed
        if (this.isDownloadCompleted(this.currentProgress)) {
          this.cacheLanguage();
          this.logDownloadPercentageComplete(100, ms_since_session_start);
          this.hideLoadingScreen();
        }
      }
    }
  };

  //Shows the progress bar.
  showProgressBar() {
    this.progressBarContainer.classList.add("visible");
    this.progressBar.classList.add("visible");
  }

  //Checks if download is completed.
  isDownloadCompleted(progress) {
    return progress === 100 && !this.is_cached.get(this.lang);
  }
  //Handles caching.
  cacheLanguage() {
    try {
      this.is_cached.set(this.lang, true);
      localStorage.setItem(IsCached, JSON.stringify(Array.from(this.is_cached.entries())));
    } catch (error) {
      console.error("Error caching language:", error);
    }
  }

  getJsonVersionNumber() {
    return !!this.majVersion && !!this.minVersion
      ? this.majVersion + "." + this.minVersion
      : "";
  }
  //Hides the loading screen.
  hideLoadingScreen() {
    try {
      localStorage.setItem("version" + this.lang, this.getJsonVersionNumber());
      this.handleResize(this.dataModal);
    } catch (error) {
      console.error("Error hiding loading screen:", error);
    }
  }

  private handleServiceWorkerMessage = (event: MessageEvent): void => {
    if (event.data.msg === "Loading") {
      this.handleLoadingMessage(event.data);
    } else if (event.data.msg === "Update Found") {
      this.handleUpdateFoundMessage();
    }
  };

  private handleVisibilityChange = () => {
    if (isDocumentVisible()) {
      this.logSessionStartFirebaseEvent();
    } else {
      this.logSessionEndFirebaseEvent();
    }
  };

  private handleBeforeUnload = async (
    event: BeforeUnloadEvent
  ): Promise<void> => {
    this.logSessionEndFirebaseEvent();
    this.dispose();
  };

  private preloadGameAudios = async (): Promise<void> => {
    const audioUrls = AUDIO_URL_PRELOAD;
    const player = new AudioPlayer();

    // Promise.allSettled — one bad audio (missing file, codec failure on
    // a particular OEM WebView) cannot reject the whole preload. The
    // per-asset path inside AudioPlayer.preloadGameAudio also installs a
    // 1-frame silent buffer fallback so downstream playback code that
    // assumes the entry exists never crashes. Resolves regardless —
    // never let a missing audio file strand the loading bar.
    const results = await Promise.allSettled(
      audioUrls.map((audioSrc) => player.preloadGameAudio(audioSrc))
    );

    const failed = results.filter(
      (r) => r.status === "rejected"
    ) as PromiseRejectedResult[];
    if (failed.length) {
      console.warn(
        `[FTM] preloadGameAudios: ${failed.length}/${audioUrls.length} failed`,
        failed.map((r) => String(r.reason)).slice(0, 5)
      );
    }
  };

  // Add the dispose method
  public dispose(): void {
    this.channel.removeEventListener(
      "message",
      this.handleServiceWorkerMessage
    );
    window.removeEventListener("beforeunload", this.handleBeforeUnload);
    document.removeEventListener(
      VISIBILITY_CHANGE,
      this.handleVisibilityChange
    );
    window.removeEventListener("resize", this.handleResize);

    if (navigator.serviceWorker) {
      navigator.serviceWorker.removeEventListener(
        "message",
        this.handleServiceWorkerMessage
      );
    }
    // Perform additional cleanup if necessary
  }
}

const app = new App(lang);
