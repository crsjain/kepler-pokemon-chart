import { state, getStageInfo } from './state.js';
import { playHolidaySound } from './holidays.js';

let audioCtx = null;

export function playSound(type) {
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }

    // Holiday Mode (docs/prd_holiday_mode.md) has its own check-off sounds.
    if (playHolidaySound(type, audioCtx)) return;
    // Without it, a finished day sounds like any other check.
    if (type === 'dayComplete') type = 'check';
    else if (type === 'catchDayComplete') type = 'catch';

    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);

    const now = audioCtx.currentTime;
    const volumeMultiplier = 0.5; // Fixed comfortable volume

    if (type === 'catch') {
      // Pokéball catch: three soft wobble ticks, then a bright "click" (matches the 0.9s .just-caught wobble).
      osc.type = 'square';
      gain.gain.setValueAtTime(0.0001, now);
      [0, 0.3, 0.6].forEach(t => {
        osc.frequency.setValueAtTime(330, now + t);
        gain.gain.setValueAtTime(0.03 * volumeMultiplier, now + t);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.06);
      });
      osc.frequency.setValueAtTime(587.33, now + 0.9); // D5
      osc.frequency.setValueAtTime(880, now + 0.98); // A5
      gain.gain.setValueAtTime(0.05 * volumeMultiplier, now + 0.9);
      gain.gain.exponentialRampToValueAtTime(0.01 * volumeMultiplier, now + 1.1);
      osc.start(now);
      osc.stop(now + 1.1);
    } else if (type === 'check') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(587.33, now); // D5
      osc.frequency.setValueAtTime(880, now + 0.08); // A5
      gain.gain.setValueAtTime(0.05 * volumeMultiplier, now);
      gain.gain.exponentialRampToValueAtTime(0.01 * volumeMultiplier, now + 0.2);
      osc.start(now);
      osc.stop(now + 0.2);
    } else if (type === 'uncheck') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, now); // A3
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.12); // A2
      gain.gain.setValueAtTime(0.05 * volumeMultiplier, now);
      gain.gain.exponentialRampToValueAtTime(0.01 * volumeMultiplier, now + 0.12);
      osc.start(now);
      osc.stop(now + 0.12);
    } else if (type === 'levelUp') {
      const notes = [261.63, 329.63, 392.00, 523.25]; // C4, E4, G4, C5
      osc.type = 'triangle';
      notes.forEach((freq, idx) => {
        osc.frequency.setValueAtTime(freq, now + idx * 0.08);
      });
      gain.gain.setValueAtTime(0.1 * volumeMultiplier, now);
      gain.gain.exponentialRampToValueAtTime(0.01 * volumeMultiplier, now + 0.4);
      osc.start(now);
      osc.stop(now + 0.4);
    } else if (type === 'badge') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(523.25, now); // C5
      osc.frequency.setValueAtTime(659.25, now + 0.08); // E5
      osc.frequency.setValueAtTime(783.99, now + 0.16); // G5
      osc.frequency.setValueAtTime(1046.50, now + 0.24); // C6
      gain.gain.setValueAtTime(0.08 * volumeMultiplier, now);
      gain.gain.exponentialRampToValueAtTime(0.01 * volumeMultiplier, now + 0.5);
      osc.start(now);
      osc.stop(now + 0.5);
    } else if (type === 'megaSuccess') {
      osc.type = 'square';
      // Triumphant fanfare: C5 -> G5 -> E5 -> A5 -> B5 -> C6
      const notes = [523.25, 783.99, 659.25, 880.00, 987.77, 1046.50];
      const durations = [0.08, 0.08, 0.08, 0.08, 0.08, 0.25];
      let currentOffset = 0;
      notes.forEach((freq, idx) => {
        osc.frequency.setValueAtTime(freq, now + currentOffset);
        currentOffset += durations[idx];
      });
      gain.gain.setValueAtTime(0.08 * volumeMultiplier, now);
      gain.gain.exponentialRampToValueAtTime(0.01 * volumeMultiplier, now + 0.75);
      osc.start(now);
      osc.stop(now + 0.75);
    } else if (type === 'hold_start') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(330, now); // E4
      gain.gain.setValueAtTime(0.02 * volumeMultiplier, now);
      gain.gain.exponentialRampToValueAtTime(0.001 * volumeMultiplier, now + 0.05);
      osc.start(now);
      osc.stop(now + 0.05);
    } else if (type === 'unlock') {
      osc.type = 'triangle';
      const notes = [261.63, 329.63, 392.00, 523.25, 659.25, 783.99]; // C4, E4, G4, C5, E5, G5
      notes.forEach((freq, idx) => {
        osc.frequency.setValueAtTime(freq, now + idx * 0.06);
      });
      gain.gain.setValueAtTime(0.08 * volumeMultiplier, now);
      gain.gain.exponentialRampToValueAtTime(0.01 * volumeMultiplier, now + 0.4);
      osc.start(now);
      osc.stop(now + 0.4);
    }
  } catch (e) {
    console.warn('Audio playback failed or blocked:', e);
  }
}


