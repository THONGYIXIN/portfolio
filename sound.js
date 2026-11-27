// Reusable Web Audio sound effects. Gameplay pages call these functions instead of duplicating audio logic.

const SOUND_KEY = 'neonclash_sound';
let context = null;

// Creates the Web Audio context lazily after a user interaction, which avoids browser autoplay restrictions.
const getContext = () => {
  if (!context) context = new (window.AudioContext || window.webkitAudioContext)();
  if (context.state === 'suspended') context.resume();
  return context;
};

// Reads the saved sound preference.
export const soundEnabled = () => localStorage.getItem(SOUND_KEY) !== 'off';
// Updates and persists the player's sound preference.
export const setSoundEnabled = (enabled) => localStorage.setItem(SOUND_KEY, enabled ? 'on' : 'off');

// Plays one short synthesised tone used to build lightweight sound effects without external audio files.
const tone = ({ frequency = 440, endFrequency = frequency, duration = 0.12, type = 'sine', gain = 0.06, delay = 0 }) => {
  if (!soundEnabled()) return;
  try {
    const ctx = getContext();
    const start = ctx.currentTime + delay;
    const oscillator = ctx.createOscillator();
    const amp = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(30, endFrequency), start + duration);
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(gain, start + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(amp);
    amp.connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  } catch {
    // Sound is decorative. A browser that blocks Web Audio should never break gameplay.
  }
};

// Plays several tones together for richer reward/win sounds.
const chord = (frequencies, options = {}) => frequencies.forEach((frequency, index) => tone({ ...options, frequency, delay: (options.delay || 0) + index * 0.045 }));

// Plays the standard UI click sound.
export const playClick = () => tone({ frequency: 420, endFrequency: 560, duration: 0.055, type: 'triangle', gain: 0.035 });
// Plays the sound used when opening a detail modal.
export const playModal = () => tone({ frequency: 330, endFrequency: 520, duration: 0.11, type: 'sine', gain: 0.04 });
// Plays the Fighter shooting sound.
export const playShoot = () => tone({ frequency: 230, endFrequency: 105, duration: 0.075, type: 'square', gain: 0.028 });
// Plays feedback when a projectile hits a target.
export const playHit = () => tone({ frequency: 120, endFrequency: 70, duration: 0.09, type: 'sawtooth', gain: 0.04 });
// Plays feedback when Q ability is activated.
export const playAbility = () => chord([330, 494, 659], { duration: 0.16, type: 'triangle', gain: 0.035 });
// Plays the charged Super effect.
export const playSuper = () => chord([220, 330, 440, 660], { duration: 0.23, type: 'sawtooth', gain: 0.04 });
// Plays the reward-claim sound.
export const playReward = () => chord([523, 659, 784, 1047], { duration: 0.18, type: 'triangle', gain: 0.045 });
// Plays successful Shop purchase feedback.
export const playPurchase = () => chord([392, 523, 659], { duration: 0.16, type: 'sine', gain: 0.04 });
// Plays crate/capsule opening feedback.
export const playCrate = () => chord([196, 294, 440, 659, 988], { duration: 0.18, type: 'triangle', gain: 0.045 });
// Plays the battle victory sound.
export const playWin = () => chord([392, 494, 587, 784], { duration: 0.24, type: 'triangle', gain: 0.05 });
// Plays the battle defeat sound.
export const playLoss = () => {
  tone({ frequency: 330, endFrequency: 230, duration: 0.2, type: 'sine', gain: 0.045 });
  tone({ frequency: 220, endFrequency: 145, duration: 0.28, type: 'sine', gain: 0.04, delay: 0.14 });
};

// Uses event delegation so newly rendered buttons also receive click sounds without extra listeners.
export const bindGlobalButtonSounds = () => {
  document.addEventListener('click', (event) => {
    const target = event.target.closest('button, .btn, .nav-link');
    if (!target || target.dataset.sound === 'none') return;
    playClick();
  });
};
