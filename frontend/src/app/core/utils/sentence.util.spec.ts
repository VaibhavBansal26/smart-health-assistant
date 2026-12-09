import { speakable, splitSentences } from './sentence.util';

describe('splitSentences', () => {
  it('releases finished sentences and keeps the unfinished tail', () => {
    expect(splitSentences('Hello there. How are')).toEqual({ ready: ['Hello there.'], rest: 'How are' });
  });

  it('does not release a sentence until whitespace follows the full stop', () => {
    expect(splitSentences('It is 37.5')).toEqual({ ready: [], rest: 'It is 37.5' });
    expect(splitSentences('Take care.')).toEqual({ ready: [], rest: 'Take care.' });
  });

  it('does not split decimals', () => {
    expect(splitSentences('A fever of 38.5 degrees is high. Rest')).toEqual({
      ready: ['A fever of 38.5 degrees is high.'],
      rest: 'Rest',
    });
  });

  it('handles questions, exclamations and line breaks', () => {
    const r = splitSentences('Does it hurt? Tell me!\n- Drink water\nok');
    expect(r.ready).toEqual(['Does it hurt?', 'Tell me!', '- Drink water']);
    expect(r.rest).toBe('ok');
  });

  it('returns nothing for empty input', () => {
    expect(splitSentences('')).toEqual({ ready: [], rest: '' });
  });
});

describe('speakable', () => {
  it('removes list dashes and markdown so the voice does not read symbols', () => {
    expect(speakable('- Rest\n- **Drink** water')).toBe('Rest Drink water');
    expect(speakable('## Hi `there`')).toBe('Hi there');
  });
});
