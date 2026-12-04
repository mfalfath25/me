import { describe, expect, it } from 'vitest';

import { clampVolume, DEFAULT_VOLUME, formatAudioTime } from './audio-player';

describe('DEFAULT_VOLUME', () => {
  it('defaults to 50%', () => {
    expect(DEFAULT_VOLUME).toBe(0.5);
  });
});

describe('formatAudioTime', () => {
  it('formats seconds as m:ss or h:mm:ss', () => {
    expect(formatAudioTime(0)).toBe('0:00');
    expect(formatAudioTime(5)).toBe('0:05');
    expect(formatAudioTime(65.9)).toBe('1:05');
    expect(formatAudioTime(3661)).toBe('1:01:01');
  });

  it('handles invalid or negative durations safely', () => {
    expect(formatAudioTime(-1)).toBe('0:00');
    expect(formatAudioTime(Number.NaN)).toBe('0:00');
    expect(formatAudioTime(Number.POSITIVE_INFINITY)).toBe('0:00');
  });
});

describe('clampVolume', () => {
  it('clamps between 0 and 1 and falls back on non-finite values', () => {
    expect(clampVolume(-0.2)).toBe(0);
    expect(clampVolume(0.5)).toBe(0.5);
    expect(clampVolume(1.5)).toBe(1);
    expect(clampVolume(Number.NaN)).toBe(0.5);
  });
});
