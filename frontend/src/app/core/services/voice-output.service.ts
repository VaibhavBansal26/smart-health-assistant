import { Injectable, NgZone, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { speakable } from '../utils/sentence.util';
import { SpeechService } from './speech.service';

interface Item {
  text: string;
  /** audio fetched ahead of time while earlier sentences are still playing; null = use the browser voice */
  audio: Promise<Blob | null>;
}

/**
 * Speaks sentences one after another and reports how loud the voice is right now (`level`, 0..1) so the avatar's
 * mouth can follow it. Uses the server voice (ElevenLabs) when configured and falls back to the browser's own
 * voice when it is not, or when one request fails. Nothing is stored: audio lives in memory only.
 */
@Injectable({ providedIn: 'root' })
export class VoiceOutput {
  private readonly speech = inject(SpeechService);
  private readonly zone = inject(NgZone);

  readonly speaking = signal(false);
  readonly level = signal(0);
  readonly muted = signal(false);
  /** 'server' | 'browser' once known */
  readonly engine = signal<'server' | 'browser' | null>(null);

  private queue: Item[] = [];
  private running = false;
  private generation = 0;
  /** asked once, shared by every sentence queued while the answer is still on its way */
  private serverCheck?: Promise<boolean>;

  private ctx?: AudioContext;
  private analyser?: AnalyserNode;
  private audio?: HTMLAudioElement;
  private raf = 0;
  /** resolves whatever is playing right now, so stop() can never leave the queue loop waiting forever */
  private endCurrent?: () => void;

  enqueue(text: string): void {
    const clean = speakable(text);
    if (!clean || this.muted()) return;
    this.queue.push({ text: clean, audio: this.fetch(clean) });
    void this.pump();
  }

  /** Cuts the voice off immediately (new question, Stop, mute, leaving the page). */
  stop(): void {
    this.generation++;
    this.queue = [];
    this.audio?.pause();
    this.audio = undefined;
    window.speechSynthesis?.cancel();
    this.endCurrent?.();
    this.finish();
  }

  setMuted(muted: boolean): void {
    this.muted.set(muted);
    if (muted) this.stop();
  }

  private async fetch(text: string): Promise<Blob | null> {
    this.serverCheck ??= firstValueFrom(this.speech.status()).then(
      (s) => s.enabled,
      () => false,
    );
    const serverOk = await this.serverCheck;
    this.engine.set(serverOk ? 'server' : 'browser');
    if (!serverOk) return null;
    try {
      return await firstValueFrom(this.speech.synthesize(text));
    } catch {
      return null; // this sentence falls back to the browser voice
    }
  }

  private async pump(): Promise<void> {
    if (this.running) return;
    this.running = true;
    const gen = this.generation;
    this.speaking.set(true);
    try {
      while (this.queue.length && gen === this.generation) {
        const item = this.queue.shift()!;
        const blob = await item.audio;
        if (gen !== this.generation) break;
        if (blob) await this.playBlob(blob, gen);
        else await this.playBrowser(item.text, gen);
      }
    } finally {
      this.running = false;
      if (this.queue.length) void this.pump(); // sentences queued right after a stop(), before this loop noticed it
      else if (gen === this.generation) this.finish();
    }
  }

  private finish(): void {
    cancelAnimationFrame(this.raf);
    this.speaking.set(false);
    this.level.set(0);
  }

  private playBlob(blob: Blob, gen: number): Promise<void> {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(blob);
      const el = new Audio(url);
      this.audio = el;
      const done = () => {
        URL.revokeObjectURL(url);
        cancelAnimationFrame(this.raf);
        this.endCurrent = undefined;
        resolve();
      };
      this.endCurrent = done;
      el.onended = done;
      el.onerror = done;
      try {
        this.ctx ??= new AudioContext();
        this.analyser ??= this.ctx.createAnalyser();
        this.analyser.fftSize = 512;
        const src = this.ctx.createMediaElementSource(el);
        src.connect(this.analyser);
        this.analyser.connect(this.ctx.destination);
        void this.ctx.resume();
        this.measure(gen);
      } catch {
        /* no Web Audio: the voice still plays, the mouth just moves less */
      }
      el.play().catch(done);
    });
  }

  /** Reads the loudness of what is playing, ~60 times a second, outside Angular's change detection. */
  private measure(gen: number): void {
    const analyser = this.analyser;
    if (!analyser) return;
    const data = new Uint8Array(analyser.fftSize);
    this.zone.runOutsideAngular(() => {
      const tick = () => {
        if (gen !== this.generation) return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const v of data) sum += ((v - 128) / 128) ** 2;
        const rms = Math.sqrt(sum / data.length);
        this.zone.run(() => this.level.set(Math.min(1, rms * 4)));
        this.raf = requestAnimationFrame(tick);
      };
      tick();
    });
  }

  private playBrowser(text: string, gen: number): Promise<void> {
    return new Promise((resolve) => {
      const synth = window.speechSynthesis;
      if (!synth) return resolve();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = navigator.language;
      u.rate = 1;
      // the browser voice gives no loudness, so the mouth follows a gentle pulse while it talks
      const t0 = performance.now();
      this.zone.runOutsideAngular(() => {
        const tick = () => {
          if (gen !== this.generation) return;
          this.zone.run(() => this.level.set(0.35 + 0.35 * Math.abs(Math.sin((performance.now() - t0) / 110))));
          this.raf = requestAnimationFrame(tick);
        };
        tick();
      });
      const done = () => {
        cancelAnimationFrame(this.raf);
        this.endCurrent = undefined;
        resolve();
      };
      this.endCurrent = done;
      u.onend = done;
      u.onerror = done;
      synth.speak(u);
    });
  }
}
