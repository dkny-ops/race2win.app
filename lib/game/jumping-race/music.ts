const pending = new WeakSet<HTMLAudioElement>();

function play(audio: HTMLAudioElement): void {
  if (pending.has(audio)) return;
  pending.add(audio);
  void audio.play().catch(() => console.warn("jumping_music_playback_unavailable")).finally(() => pending.delete(audio));
}

/** Prime the same element during the player's gesture, without audible output. */
export function primeJumpingMusic(audio: HTMLAudioElement, allowed: boolean): void {
  audio.muted = true;
  audio.volume = 0;
  audio.currentTime = 0;
  if (allowed) play(audio);
}

/** Unmute at GO; a paused element gets a best-effort recovery attempt. */
export function revealJumpingMusic(audio: HTMLAudioElement, allowed: boolean): void {
  audio.muted = !allowed;
  if (allowed && audio.paused) play(audio);
}
