import { Injectable, signal } from '@angular/core';

/** The slice of the browser's SpeechRecognition API we use (it is not in TypeScript's DOM types yet). */
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
interface RecognitionEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}

/**
 * Speech-to-text through the browser's built-in recognition (Chrome, Edge, Safari). The audio is handled by the
 * browser vendor's service, not by this app, which only receives the resulting text. Unsupported browsers
 * (Firefox) simply keep the text box.
 */
@Injectable({ providedIn: 'root' })
export class VoiceInput {
  private readonly Ctor: (new () => Recognition) | undefined =
    (window as unknown as { SpeechRecognition?: new () => Recognition }).SpeechRecognition ??
    (window as unknown as { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition;

  readonly supported = !!this.Ctor;
  readonly listening = signal(false);
  /** what has been heard so far in this turn, shown live */
  readonly interim = signal('');
  readonly error = signal<string | null>(null);

  private rec?: Recognition;

  /** Listens for one utterance and calls `onFinal` with the full text once the person stops talking. */
  start(onFinal: (text: string) => void): void {
    if (!this.Ctor || this.listening()) return;
    const rec = new this.Ctor();
    this.rec = rec;
    rec.lang = navigator.language || 'en-US';
    rec.continuous = false;
    rec.interimResults = true;
    this.error.set(null);
    this.interim.set('');

    let finalText = '';
    rec.onresult = (e) => {
      let heard = '';
      for (let i = 0; i < e.results.length; i++) {
        heard += e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText = heard;
      }
      this.interim.set(heard);
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        this.error.set('Microphone access is blocked. Allow it in your browser, or type instead.');
      } else if (e.error !== 'no-speech' && e.error !== 'aborted') {
        this.error.set('Could not hear you. Please try again or type instead.');
      }
    };
    rec.onend = () => {
      this.listening.set(false);
      this.interim.set('');
      this.rec = undefined;
      if (finalText.trim()) onFinal(finalText.trim());
    };
    this.listening.set(true);
    try {
      rec.start();
    } catch {
      this.listening.set(false);
    }
  }

  /** Stops listening; whatever was already recognised is still delivered. */
  stop(): void {
    this.rec?.stop();
  }

  cancel(): void {
    this.rec?.abort();
  }
}
