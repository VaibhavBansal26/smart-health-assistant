import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { SpeechService } from './speech.service';
import { VoiceOutput } from './voice-output.service';

describe('VoiceOutput', () => {
  let voice: VoiceOutput;
  let spoken: string[];
  let status: jasmine.Spy;

  /** a browser voice that "speaks" instantly */
  function fakeBrowserVoice(): void {
    spoken = [];
    spyOn(window.speechSynthesis, 'speak').and.callFake((u: SpeechSynthesisUtterance) => {
      spoken.push(u.text);
      setTimeout(() => u.onend?.(new Event('end') as SpeechSynthesisEvent));
    });
    spyOn(window.speechSynthesis, 'cancel');
  }

  function setup(enabled: boolean | 'error'): void {
    status = jasmine.createSpy('status').and.returnValue(enabled === 'error' ? throwError(() => new Error('x')) : of({ enabled }));
    TestBed.configureTestingModule({
      providers: [{ provide: SpeechService, useValue: { status, synthesize: () => throwError(() => new Error('x')) } }],
    });
    voice = TestBed.inject(VoiceOutput);
    fakeBrowserVoice();
  }

  const settle = () => new Promise((r) => setTimeout(r, 30));

  it('speaks queued sentences in order with the browser voice when no server voice is configured', async () => {
    setup(false);
    voice.enqueue('First one.');
    voice.enqueue('Second one.');
    await settle();
    expect(spoken).toEqual(['First one.', 'Second one.']);
    expect(voice.engine()).toBe('browser');
    expect(voice.speaking()).toBeFalse();
    expect(status).toHaveBeenCalledTimes(1);
  });

  it('falls back to the browser voice when the server voice fails', async () => {
    setup(true); // configured, but every synthesize call errors
    voice.enqueue('Still heard.');
    await settle();
    expect(spoken).toEqual(['Still heard.']);
  });

  it('falls back when the status check itself fails', async () => {
    setup('error');
    voice.enqueue('Hello.');
    await settle();
    expect(spoken).toEqual(['Hello.']);
  });

  it('ignores text while muted and cuts speech off when muting', async () => {
    setup(false);
    voice.setMuted(true);
    voice.enqueue('Nobody hears this.');
    await settle();
    expect(spoken).toEqual([]);
    expect(voice.speaking()).toBeFalse();
    voice.setMuted(false);
    voice.enqueue('Now they do.');
    await settle();
    expect(spoken).toEqual(['Now they do.']);
  });

  it('stop() drops everything still queued and silences the mouth', async () => {
    setup(false);
    voice.enqueue('One.');
    voice.enqueue('Two.');
    voice.stop();
    await settle();
    expect(spoken.length).toBeLessThan(2);
    expect(voice.speaking()).toBeFalse();
    expect(voice.level()).toBe(0);
  });

  it('strips markdown before speaking', async () => {
    setup(false);
    voice.enqueue('- **Rest** well.');
    await settle();
    expect(spoken).toEqual(['Rest well.']);
  });

  it('can speak again right after being interrupted mid-sentence (barge-in)', async () => {
    setup(false);
    // a browser voice that never finishes by itself: only stop() can end it
    (window.speechSynthesis.speak as jasmine.Spy).and.callFake((u: SpeechSynthesisUtterance) => {
      spoken.push(u.text);
      if (u.text === 'Second.') setTimeout(() => u.onend?.(new Event('end') as SpeechSynthesisEvent));
    });
    voice.enqueue('Long answer.');
    await settle();
    voice.stop(); // the person starts talking over the doctor
    voice.enqueue('Second.');
    await settle();
    expect(spoken).toEqual(['Long answer.', 'Second.']);
    expect(voice.speaking()).toBeFalse();
  });
});
