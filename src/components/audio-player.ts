import { Window } from "@common";
import { AUDIO_PATH_BTN_CLICK } from "@constants";
import { loadBinary } from "../utils/loadBinary";

export class AudioPlayer {
  public static instance: AudioPlayer;

  private audioContext: AudioContext | null;
  private sourceNode: AudioBufferSourceNode | null;
  private audioQueue: string[];

  private promptAudioBuffer: AudioBuffer | null;
  private clickSoundBuffer: AudioBuffer | null;
  private static audioBuffers: Map<string, AudioBuffer> = new Map();
  public audioSourcs: Array<AudioBufferSourceNode> = [];
  private isClickSoundLoaded: boolean;
  private playAudioTimeoutId: any;
  private isPromptAudioPlaying: boolean;

  constructor() {
    if( AudioPlayer.instance )
      return AudioPlayer.instance;
    AudioPlayer.instance = this;
    this.audioContext = AudioContextManager.getAudioContext();
    this.sourceNode = null;
    this.audioQueue = [];
    this.clickSoundBuffer = null; // Initialize the clickSoundBuffer
    this.isClickSoundLoaded = false; // Initialize as false
    this.isPromptAudioPlaying = false;

  }

  async playButtonClickSound() {
    const audioSrc: string = AUDIO_PATH_BTN_CLICK;

    if (!this.isClickSoundLoaded) {
      // Load and decode the audio on demand if it hasn't been loaded
      try {
        this.clickSoundBuffer = await this.loadAndDecodeAudio(audioSrc);
        AudioPlayer.audioBuffers.set(audioSrc, this.clickSoundBuffer);
        this.isClickSoundLoaded = true; // Set the flag to true after loading
      } catch (error) {
        console.error("Error loading or decoding click sound:", error);
        return;
      }
    }

    // Play the audio using the buffer if it exists
    if (this.clickSoundBuffer) {
      const sourceNode = this.audioContext!.createBufferSource();
      sourceNode.buffer = this.clickSoundBuffer;
      sourceNode.connect(this.audioContext!.destination);
      sourceNode.start();
    } else {
      console.error("Click sound buffer is not available.");
    }
  }

  private async loadAndDecodeAudio(audioSrc: string): Promise<AudioBuffer> {
    // Route binary fetch through loadBinary so file:// (offline container)
    // uses XHR instead of fetch (which rejects file:// per spec).
    const arrayBuffer = await loadBinary(audioSrc);
    return await this.audioContext.decodeAudioData(arrayBuffer);
  }

  async preloadPromptAudio(audioSrc: string) {
    try {
      const audioBuffer: AudioBuffer = await this.loadAndDecodeAudio(audioSrc);
      if (audioBuffer) {
        this.promptAudioBuffer = audioBuffer;
      }
    } catch (error) {
      console.warn("[FTM] preloadPromptAudio failed for", audioSrc, error);
    }
  }

  async preloadGameAudio(audioSrc: string) {
    if (AudioPlayer.audioBuffers.has(audioSrc)) {
      return;
    }

    try {
      const audioBuffer: AudioBuffer = await this.loadAndDecodeAudio(audioSrc);
      if (audioBuffer) {
        AudioPlayer.audioBuffers.set(audioSrc, audioBuffer);
      }
    } catch (error) {
      // Some assets may be corrupt or in an unsupported codec on this
      // device. Install a 1-frame silent buffer so playback code that
      // assumes the entry exists never crashes, and so the preload bar
      // does not stall on a single bad file.
      console.warn("[FTM] preloadGameAudio failed for", audioSrc, error);
      try {
        const silent = this.audioContext!.createBuffer(1, 1, 22050);
        AudioPlayer.audioBuffers.set(audioSrc, silent);
      } catch (_) {
        /* AudioContext unavailable — give up silently. */
      }
    }
  }

  playAudio(audioSrc: string, volume: number = 1, onEnded?: () => void) {
    const audioBuffer: AudioBuffer = AudioPlayer.audioBuffers.get(audioSrc);
    if (audioBuffer) {
      const sourceNode = this.audioContext.createBufferSource();
      const gainNode = this.audioContext.createGain();
      sourceNode.buffer = audioBuffer;
      sourceNode.connect(gainNode);
      gainNode.connect(this.audioContext.destination);

      // handle end of playback
      if (onEnded) {
        sourceNode.onended = onEnded;
      }

      gainNode.gain.value = volume; // Set volume (1 = full, 0.5 = half, etc.)

      this.audioSourcs.push(sourceNode);
      sourceNode.start();

      return sourceNode;
    }
    return null;
  }

  /**
 * Stops the currently playing audio immediately (if any).
 * Useful when you want to cut off playback before it completes.
 */
  public stopAudio = (): void => {
    // Stop single active sourceNode if it's playing
    if (this.sourceNode) {
      try {
        this.sourceNode.stop();
      } catch (err) {
        console.warn("Audio already stopped:", err);
      }
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }

    // Also stop any queued/parallel sources (like prompt/game audios)
    if (this.audioSourcs.length > 0) {
      this.audioSourcs.forEach((src) => {
        try {
          src.stop();
        } catch (err) {
          console.warn("Audio already stopped:", err);
        }
        src.disconnect();
      });
      this.audioSourcs = [];
    }

    // Reset playback flags and queues
    this.isPromptAudioPlaying = false;
    this.audioQueue = [];

    // Clear any pending timeout for debounced play
    if (this.playAudioTimeoutId) {
      clearTimeout(this.playAudioTimeoutId);
      this.playAudioTimeoutId = null;
    }
  };


  playAudioQueue = (loop: boolean = false, ...fileUrl: string[]): void => {
    if (fileUrl.length > 0) {
      this.audioQueue = fileUrl;
      this.playFetch(0, loop);
    }
  };


  playPromptAudio = (onEndedCallback: () => void | null = null) => {
    if (this.promptAudioBuffer) {
      const sourceNode = this.audioContext.createBufferSource();
      sourceNode.buffer = this.promptAudioBuffer;
      sourceNode.connect(this.audioContext.destination);
      this.audioSourcs.push(sourceNode);

      // Set up a callback that fires when the audio playback ends.
      sourceNode.onended = onEndedCallback;
      //Start the audio play.
      sourceNode.start();
    }
  };


  /**
  ** To manage audio playback in response to user clicks, we use both a timeout delay 
  ** and a playback flag (`isPromptAudioPlaying`).
  **
  ** - The `setTimeout` serves as a debounce mechanism, preventing immediate playback on every click.
  **   The delay is dynamically calculated as half of the audio’s duration. This adapts to different 
  **   sound lengths and avoids relying on a fixed delay like 500ms.
  **
  ** - The `isPromptAudioPlaying` flag ensures that once an audio clip is actively playing, 
  **   no other playback is triggered until it ends. This prevents overlapping or duplicated playback.
  ** - An optional `externalCallback` can now be provided, allowing external logic (e.g., starting animations)
  **   to be triggered right after the audio finishes playing. This keeps the method flexible and decoupled.
  **
  ** Using both strategies together allows us to:
  ** - Prevent audio spam and overlapping sounds
  ** - Ensure that at least one playback still happens even during rapid clicks
  ** - Maintain a smooth and responsive user experience during frequent interactions
  ** 
  **/
  handlePlayPromptAudioClickEvent(externalCallback: () => void = null) {
    // Only proceed if audio isn't already playing
    if (this.promptAudioBuffer && !this.isPromptAudioPlaying) {
      const audioDuration = this.promptAudioBuffer?.duration;
      // Use half of the audio's duration as a dynamic debounce delay.
      // This helps reduce audio spam from rapid clicks, while ensuring
      // at least one playback occurs during bursts of input.
      const timeoutDelay = audioDuration / 2;

      if (this.playAudioTimeoutId) {
        this.isPromptAudioPlaying = true;
        clearTimeout(this.playAudioTimeoutId);
      }

      // Schedule the next audio play after current one ends
      this.playAudioTimeoutId = setTimeout(() => {
        //Call playPromptAudio with a callback for onended method to call.
        this.playPromptAudio(() => {
          this.isPromptAudioPlaying = false;

          // Trigger optional external callback after audio finishes
          if (externalCallback) {
            externalCallback();
          }
        });
      }, timeoutDelay);
    }
  }

  stopFeedbackAudio = (): void => {
    if (this.sourceNode) {
      this.sourceNode.stop();
      this.sourceNode = null;
    }
    this.audioQueue = [];
  };

  stopAllAudios = () => {
    if (this.sourceNode) {
      this.sourceNode.stop();
      this.sourceNode = null;
    }
    this.audioQueue = [];

    this.audioSourcs.forEach((sourceNode) => {
      sourceNode.stop();
    });
    this.audioSourcs = [];
  };

  private playFetch = (index: number, loop: boolean) => {
    if (index >= this.audioQueue.length) {
      this.stopFeedbackAudio();
      return;
    }

    if (this.audioQueue[index]) {
      // loadBinary picks XHR on file:// (offline container) and
      // fetch+Cache on HTTP(S). Wrapped in a catch so a missing
      // feedback-audio file cannot leave a dangling unhandled rejection
      // in the WebView.
      loadBinary(this.audioQueue[index])
        .then((buffer) => {
          this.audioContext?.decodeAudioData(buffer, (audioBuffer) => {
            this.sourceNode = this.audioContext?.createBufferSource();
            this.sourceNode.buffer = audioBuffer;
            this.sourceNode.connect(this.audioContext?.destination);
            this.sourceNode.loop = loop;
            this.sourceNode.onended = () => this.handleAudioEnded(index, loop);
            this.sourceNode.start();
          });
        })
        .catch((error) => {
          console.warn("[FTM] playFetch failed for", this.audioQueue[index], error);
          this.handleAudioEnded(index, loop);
        });
    }
  };

  private handleAudioEnded = (index: number, loop: boolean): void => {
    if (this.sourceNode) {
      this.sourceNode.onended = null;
      this.sourceNode.stop();
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    this.playFetch(index + 1, loop);
  };
}

class AudioContextManager {
  private static instance: AudioContext | null = null;
  static getAudioContext(): AudioContext {
    if (!AudioContextManager.instance) {
      AudioContextManager.instance = new (window.AudioContext ||
        (window as Window).webkitAudioContext)();
    }
    return AudioContextManager.instance;
  }
}