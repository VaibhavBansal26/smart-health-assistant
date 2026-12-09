import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, Subject, of } from 'rxjs';
import { ChatStatus, ChatStreamEvent, ChatTurn } from '../../core/models/models';
import { AuthService } from '../../core/services/auth.service';
import { ChatService } from '../../core/services/chat.service';
import { ChatStore } from '../../core/services/chat.store';
import { VoiceInput } from '../../core/services/voice-input.service';
import { VoiceOutput } from '../../core/services/voice-output.service';
import { AvatarComponent } from './avatar.component';

class FakeChat {
  events = new Subject<ChatStreamEvent>();
  histories: ChatTurn[][] = [];
  status(): Observable<ChatStatus> {
    return of({ provider: 'claude', model: 'm' });
  }
  stream(h: ChatTurn[]): Observable<ChatStreamEvent> {
    this.histories.push(h);
    this.events = new Subject<ChatStreamEvent>();
    return this.events;
  }
}

class FakeVoice {
  said: string[] = [];
  speaking = signal(false);
  level = signal(0);
  muted = signal(false);
  enqueue = (t: string) => this.said.push(t);
  stop = jasmine.createSpy('stop');
  setMuted = (m: boolean) => this.muted.set(m);
}

class FakeMic {
  supported = true;
  listening = signal(false);
  interim = signal('');
  error = signal<string | null>(null);
  onFinal?: (t: string) => void;
  start = (cb: (t: string) => void) => {
    this.onFinal = cb;
    this.listening.set(true);
  };
  stop = () => this.listening.set(false);
  cancel = jasmine.createSpy('cancel');
}

describe('AvatarComponent', () => {
  let fixture: ComponentFixture<AvatarComponent>;
  let chat: FakeChat;
  let voice: FakeVoice;
  let mic: FakeMic;
  let store: ChatStore;

  function create(): void {
    fixture = TestBed.createComponent(AvatarComponent);
    fixture.detectChanges();
  }
  const flush = () => fixture.detectChanges();
  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ChatService, useClass: FakeChat },
        { provide: AuthService, useValue: { logout: () => undefined } },
        { provide: VoiceOutput, useClass: FakeVoice },
        { provide: VoiceInput, useClass: FakeMic },
      ],
    });
    chat = TestBed.inject(ChatService) as unknown as FakeChat;
    voice = TestBed.inject(VoiceOutput) as unknown as FakeVoice;
    mic = TestBed.inject(VoiceInput) as unknown as FakeMic;
    store = TestBed.inject(ChatStore);
  });

  it('says it is an AI, not a doctor', () => {
    create();
    expect(text()).toContain('Not a real doctor');
    expect(text()).toContain('Dr. Aria is an AI');
  });

  it('speaks each sentence as soon as it is complete, never half a sentence', () => {
    create();
    store.send('I have a headache');
    flush();
    chat.events.next({ type: 'delta', text: 'I am sorry to hear that. How long' });
    flush();
    expect(voice.said).toEqual(['I am sorry to hear that.']);
    chat.events.next({ type: 'delta', text: ' has it lasted? Rest well' });
    flush();
    expect(voice.said).toEqual(['I am sorry to hear that.', 'How long has it lasted?']);
    chat.events.complete();
    flush();
    expect(voice.said).toEqual(['I am sorry to hear that.', 'How long has it lasted?', 'Rest well']);
  });

  it('reads an emergency aloud immediately, interrupting anything else', () => {
    create();
    store.send('crushing chest pain');
    flush();
    chat.events.next({ type: 'emergency', message: 'Call emergency services now.' });
    flush();
    expect(voice.stop).toHaveBeenCalled();
    expect(voice.said).toEqual(['This may be an emergency. Call emergency services now.']);
    flush();
    expect(voice.said.length).toBe(1); // not repeated on later change detection
    expect(text()).toContain('This may be an emergency');
  });

  it('does not read old messages from the text chat when the page opens', () => {
    store.send('hello');
    chat.events.next({ type: 'delta', text: 'Earlier answer. More text.' });
    chat.events.complete();
    create();
    expect(voice.said).toEqual([]);
  });

  it('does not speak what arrives after Stop', () => {
    create();
    store.send('hi');
    flush();
    chat.events.next({ type: 'delta', text: 'First sentence. Second' });
    flush();
    (fixture.nativeElement as HTMLElement).querySelectorAll('button').forEach((b) => {
      if (b.textContent?.trim() === 'Stop') b.click();
    });
    flush();
    expect(voice.said).toEqual(['First sentence.']);
    expect(voice.stop).toHaveBeenCalled();
  });

  it('sends what the microphone heard and silences the doctor when the person starts talking', () => {
    create();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.mic')!.click();
    expect(voice.stop).toHaveBeenCalled(); // barge-in
    mic.onFinal?.('my throat hurts');
    expect(chat.histories.at(-1)).toEqual([{ role: 'user', content: 'my throat hurts' }]);
  });

  it('shows a typed fallback when the browser has no speech recognition', () => {
    mic.supported = false;
    create();
    expect((fixture.nativeElement as HTMLElement).querySelector('button.mic')).toBeNull();
    expect(text()).toContain('Voice input is not supported');
  });

  it('opens the mouth with the voice level and closes it when quiet', () => {
    create();
    const mouth = () => Number((fixture.nativeElement as HTMLElement).querySelector('ellipse.mouth')!.getAttribute('ry'));
    voice.level.set(0);
    flush();
    const closed = mouth();
    voice.level.set(1);
    flush();
    expect(mouth()).toBeGreaterThan(closed + 10);
  });

  it('shows the state: listening, thinking, speaking', () => {
    create();
    const face = () => (fixture.nativeElement as HTMLElement).querySelector('.face')!.getAttribute('data-state');
    expect(face()).toBe('idle');
    store.send('hi');
    flush();
    expect(face()).toBe('thinking');
    voice.speaking.set(true);
    flush();
    expect(face()).toBe('speaking');
    voice.speaking.set(false);
    mic.listening.set(true);
    flush();
    expect(face()).toBe('listening');
  });

  it('stops the voice and the microphone when the page is left', () => {
    create();
    fixture.destroy();
    expect(voice.stop).toHaveBeenCalled();
    expect(mic.cancel).toHaveBeenCalled();
  });
});
