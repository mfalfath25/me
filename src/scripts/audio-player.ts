export const DEFAULT_VOLUME = 0.5;

/** Format seconds as `m:ss` (or `h:mm:ss` when >= 1 hour). */
export function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const ss = String(secs).padStart(2, '0');
  if (hours > 0) return `${hours}:${String(mins).padStart(2, '0')}:${ss}`;
  return `${mins}:${ss}`;
}

export function clampVolume(value: number, fallback = DEFAULT_VOLUME): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

function bindPlayer(root: HTMLElement): void {
  if (root.dataset.audioReady === 'true') return;
  root.dataset.audioReady = 'true';

  const audio = root.querySelector<HTMLAudioElement>('[data-audio-el]');
  const toggleBtn = root.querySelector<HTMLButtonElement>('[data-audio-toggle]');
  const seekInput = root.querySelector<HTMLInputElement>('[data-audio-seek]');
  const timeEl = root.querySelector<HTMLElement>('[data-audio-time]');
  const muteBtn = root.querySelector<HTMLButtonElement>('[data-audio-mute]');
  const volumeInput = root.querySelector<HTMLInputElement>('[data-audio-volume]');

  if (!audio || !toggleBtn || !seekInput || !timeEl || !muteBtn || !volumeInput) return;

  const playLabel = toggleBtn.dataset.labelPlay ?? 'Play';
  const pauseLabel = toggleBtn.dataset.labelPause ?? 'Pause';
  const muteLabel = muteBtn.dataset.labelMute ?? 'Mute';
  const unmuteLabel = muteBtn.dataset.labelUnmute ?? 'Unmute';
  const defaultVolume = clampVolume(Number(root.dataset.defaultVolume ?? DEFAULT_VOLUME));

  let lastVolume = defaultVolume;
  let isSeeking = false;

  const syncPlayback = () => {
    const playing = !audio.paused && !audio.ended;
    toggleBtn.setAttribute('aria-pressed', String(playing));
    toggleBtn.setAttribute('aria-label', playing ? pauseLabel : playLabel);
  };

  const syncProgress = () => {
    const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    const current = isSeeking ? Number(seekInput.value) : audio.currentTime;
    if (!isSeeking) {
      seekInput.max = String(duration || 1);
      seekInput.value = String(duration ? Math.min(current, duration) : 0);
      seekInput.disabled = duration === 0;
    }
    const pct = duration > 0 ? Math.min(100, Math.max(0, (current / duration) * 100)) : 0;
    seekInput.style.setProperty('--progress', `${pct}%`);
    timeEl.textContent =
      duration > 0 ? `${formatAudioTime(current)} / ${formatAudioTime(duration)}` : formatAudioTime(current);
  };

  const syncVolume = () => {
    const muted = audio.muted || audio.volume === 0;
    const shown = muted ? 0 : audio.volume;
    muteBtn.setAttribute('aria-pressed', String(muted));
    muteBtn.setAttribute('aria-label', muted ? unmuteLabel : muteLabel);
    volumeInput.value = String(shown);
    volumeInput.style.setProperty('--progress', `${shown * 100}%`);
  };

  toggleBtn.addEventListener('click', () => {
    if (audio.paused || audio.ended) {
      void audio.play().catch(() => undefined);
    } else {
      audio.pause();
    }
  });

  seekInput.addEventListener('pointerdown', () => {
    isSeeking = true;
  });
  seekInput.addEventListener('input', () => {
    isSeeking = true;
    const target = Number(seekInput.value);
    if (Number.isFinite(target)) audio.currentTime = target;
    syncProgress();
  });
  const endSeek = () => {
    isSeeking = false;
    syncProgress();
  };
  seekInput.addEventListener('change', endSeek);
  seekInput.addEventListener('pointerup', endSeek);

  muteBtn.addEventListener('click', () => {
    if (audio.muted || audio.volume === 0) {
      audio.muted = false;
      if (audio.volume === 0) audio.volume = lastVolume > 0 ? lastVolume : defaultVolume;
    } else {
      lastVolume = audio.volume;
      audio.muted = true;
    }
  });

  volumeInput.addEventListener('input', () => {
    const next = clampVolume(Number(volumeInput.value), defaultVolume);
    audio.volume = next;
    audio.muted = next === 0;
    if (next > 0) lastVolume = next;
  });

  audio.addEventListener('play', syncPlayback);
  audio.addEventListener('pause', syncPlayback);
  audio.addEventListener('ended', syncPlayback);
  audio.addEventListener('timeupdate', syncProgress);
  audio.addEventListener('loadedmetadata', syncProgress);
  audio.addEventListener('durationchange', syncProgress);
  audio.addEventListener('volumechange', syncVolume);

  // Set default volume before trying autoplay so playback never starts at 100%.
  audio.volume = defaultVolume;
  syncPlayback();
  syncProgress();
  syncVolume();

  if (root.dataset.autoplay === 'false') return;
  void audio.play().catch(() => {
    // Unmuted autoplay is blocked on fresh loads in most browsers until a user gesture.
    syncPlayback();
  });
}

export function initAudioPlayers(): void {
  document.querySelectorAll<HTMLElement>('[data-audio-player]').forEach(bindPlayer);
}
