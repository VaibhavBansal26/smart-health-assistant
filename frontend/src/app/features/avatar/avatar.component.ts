import { Component, ElementRef, OnDestroy, computed, effect, inject, untracked, viewChild } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ChatStore } from '../../core/services/chat.store';
import { SymptomDraftService } from '../../core/services/symptom-draft.service';
import { VoiceInput } from '../../core/services/voice-input.service';
import { VoiceOutput } from '../../core/services/voice-output.service';
import { splitSentences } from '../../core/utils/sentence.util';

export type AvatarState = 'idle' | 'listening' | 'thinking' | 'speaking';

/**
 * "Dr. Aria": the same safe chat as /chat (emergency rules, no diagnoses, rate limits), but you talk to a face.
 * Your words come in through the microphone (or the text box), the answer streams back and is spoken sentence by
 * sentence as it arrives, and the mouth follows the loudness of the voice. It is an AI and says so on screen.
 */
@Component({
  selector: 'app-avatar',
  imports: [ReactiveFormsModule],
  templateUrl: './avatar.component.html',
  styleUrl: './avatar.component.scss',
})
export class AvatarComponent implements OnDestroy {
  protected readonly store = inject(ChatStore);
  protected readonly voice = inject(VoiceOutput);
  protected readonly mic = inject(VoiceInput);
  private readonly drafts = inject(SymptomDraftService);
  private readonly router = inject(Router);

  protected readonly input = new FormControl('', { nonNullable: true });
  private readonly captions = viewChild<ElementRef<HTMLElement>>('captions');

  protected readonly state = computed<AvatarState>(() => {
    if (this.mic.listening()) return 'listening';
    if (this.voice.speaking()) return 'speaking';
    if (this.store.sending()) return 'thinking';
    return 'idle';
  });

  protected readonly statusText = computed(() => {
    switch (this.state()) {
      case 'listening':
        return this.mic.interim() || 'Listening…';
      case 'thinking':
        return 'Thinking…';
      case 'speaking':
        return 'Speaking…';
      default:
        return this.mic.supported ? 'Tap the microphone and tell me how you feel.' : 'Type how you feel below.';
    }
  });

  /** mouth opening in SVG units, driven by the voice loudness */
  protected readonly mouth = computed(() => 3 + this.voice.level() * 26);

  protected readonly lastReply = computed(() => {
    const list = this.store.messages();
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].role !== 'user') return list[i];
    }
    return null;
  });

  // what has already been handed to the voice
  private spokenId = 0;
  private spokenLen = 0;
  private readonly spokenEmergencies = new Set<number>();
  private suppressId = 0;

  constructor() {
    this.store.loadStatus();
    // Anything already in the conversation (from the text chat) is not read aloud on arrival.
    for (const m of this.store.messages()) {
      if (m.role === 'emergency') this.spokenEmergencies.add(m.id);
      if (m.role === 'assistant') {
        this.spokenId = m.id;
        this.spokenLen = m.text.length;
      }
    }

    effect(() => {
      const list = this.store.messages();
      untracked(() => this.speakNew(list));
    });
    effect(() => {
      this.store.messages();
      setTimeout(() => {
        const el = this.captions()?.nativeElement;
        if (el) el.scrollTop = el.scrollHeight;
      });
    });
  }

  ngOnDestroy(): void {
    this.voice.stop();
    this.mic.cancel();
  }

  private speakNew(list: ReturnType<ChatStore['messages']>): void {
    for (const m of list) {
      if (m.role === 'emergency' && !this.spokenEmergencies.has(m.id)) {
        // safety message: say it right away, over anything else being said
        this.spokenEmergencies.add(m.id);
        this.voice.stop();
        this.voice.enqueue(`This may be an emergency. ${m.text}`);
      }
    }
    const reply = [...list].reverse().find((m) => m.role === 'assistant');
    if (!reply || reply.id === this.suppressId) return;
    if (reply.id !== this.spokenId) {
      this.spokenId = reply.id;
      this.spokenLen = 0;
    }
    const pending = reply.text.slice(this.spokenLen);
    if (!pending) return;
    if (reply.streaming) {
      const { ready, rest } = splitSentences(pending);
      ready.forEach((s) => this.voice.enqueue(s));
      this.spokenLen += pending.length - rest.length;
    } else {
      this.voice.enqueue(pending);
      this.spokenLen = reply.text.length;
    }
  }

  protected toggleMic(): void {
    if (this.mic.listening()) {
      this.mic.stop();
      return;
    }
    this.voice.stop(); // talking over the doctor interrupts her
    this.mic.start((text) => this.send(text));
  }

  protected send(text = this.input.value): void {
    const t = text.trim();
    if (!t || this.store.sending()) return;
    this.input.reset();
    this.voice.stop();
    this.store.send(t);
  }

  protected stop(): void {
    const reply = this.lastReply();
    if (reply) this.suppressId = reply.id; // do not read out what arrives after Stop
    this.voice.stop();
    this.store.stop();
  }

  protected toggleMute(): void {
    this.voice.setMuted(!this.voice.muted());
  }

  protected onKeydown(e: KeyboardEvent): void {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      this.send();
    }
  }

  protected newConversation(): void {
    this.voice.stop();
    this.spokenId = 0;
    this.spokenLen = 0;
    this.suppressId = 0;
    this.store.reset();
  }

  protected findDoctor(): void {
    this.drafts.set(this.store.userText().slice(0, 1000));
    this.router.navigateByUrl('/recommend');
  }
}
