/*
 * ZzFX - Zuper Zmall Zound Zynth v1.4.0 by Frank Force
 * https://github.com/KilledByAPixel/ZzFX
 *
 * ZzFX MIT License
 *
 * Copyright (c) 2019 - Frank Force
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 *
 * This module vendors only the deterministic sample generator from ZzFX so the
 * shared audio engine can pregenerate and cache AudioBuffers. No AudioContext is
 * created at import time.
 */

export const ZZFX_SAMPLE_RATE = 44100;

export interface ZzfxParameters {
  volume: number;
  randomness: number;
  frequency: number;
  attack: number;
  sustain: number;
  release: number;
  shape: number;
  shapeCurve: number;
  slide: number;
  deltaSlide: number;
  pitchJump: number;
  pitchJumpTime: number;
  repeatTime: number;
  noise: number;
  modulation: number;
  bitCrush: number;
  delay: number;
  sustainVolume: number;
  decay: number;
  tremolo: number;
  filter: number;
}

export const ZZFX_PARAMETER_COUNT = 21;

/** Generate mono Float32 samples using the ZzFX v1.4.0 algorithm. */
export function buildZzfxSamples(
  parameters: ZzfxParameters,
  sampleRate = ZZFX_SAMPLE_RATE,
): Float32Array {
  let {
    volume, randomness, frequency, attack, sustain, release, shape, shapeCurve,
    slide, deltaSlide, pitchJump, pitchJumpTime, repeatTime, noise, modulation,
    bitCrush, delay, sustainVolume, decay, tremolo, filter,
  } = parameters;

  const PI2 = Math.PI * 2;
  const abs = Math.abs;
  const sign = (value: number) => value < 0 ? -1 : 1;
  const startSlide = slide *= 500 * PI2 / sampleRate / sampleRate;
  let startFrequency = frequency *=
    (1 + randomness * 2 * Math.random() - randomness) * PI2 / sampleRate;

  let modOffset = 0;
  let repeat = 0;
  let crush = 0;
  let jump = 1;
  let t = 0;
  let i = 0;
  let s = 0;

  const quality = 2;
  const w = PI2 * abs(filter) * 2 / sampleRate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / 2 / quality;
  const a0 = 1 + alpha;
  const a1 = -2 * cos / a0;
  const a2 = (1 - alpha) / a0;
  const b0 = (1 + sign(filter) * cos) / 2 / a0;
  const b1 = -(sign(filter) + cos) / a0;
  const b2 = b0;
  let x2 = 0, x1 = 0, y2 = 0, y1 = 0;

  const minAttack = 9;
  attack = attack * sampleRate || minAttack;
  decay *= sampleRate;
  sustain *= sampleRate;
  release *= sampleRate;
  delay *= sampleRate;
  deltaSlide *= 500 * PI2 / sampleRate ** 3;
  modulation *= PI2 / sampleRate;
  pitchJump *= PI2 / sampleRate;
  pitchJumpTime *= sampleRate;
  repeatTime = repeatTime * sampleRate | 0;

  const length = attack + decay + sustain + release + delay | 0;
  if (length <= 0 || !Number.isFinite(length)) return new Float32Array(0);
  const buffer = new Float32Array(length);

  for (; i < length; buffer[i++] = s * volume) {
    if (!(++crush % (bitCrush * 100 | 0))) {
      s = shape
        ? shape > 1
          ? shape > 2
            ? shape > 3
              ? shape > 4
                ? (t / PI2 % 1 < shapeCurve / 2 ? 1 : -1)
                : Math.sin(t ** 3)
              : Math.max(Math.min(Math.tan(t), 1), -1)
            : 1 - (2 * t / PI2 % 2 + 2) % 2
          : 1 - 4 * abs(Math.round(t / PI2) - t / PI2)
        : Math.sin(t);

      s = (repeatTime
        ? 1 - tremolo + tremolo * Math.sin(PI2 * i / repeatTime)
        : 1) *
        (shape > 4 ? s : sign(s) * abs(s) ** shapeCurve) *
        (i < attack ? i / attack
          : i < attack + decay ? 1 - ((i - attack) / decay) * (1 - sustainVolume)
          : i < attack + decay + sustain ? sustainVolume
          : i < length - delay ? (length - i - delay) / release * sustainVolume
          : 0);

      s = delay
        ? s / 2 + (delay > i ? 0 : (i < length - delay ? 1 : (length - i) / delay) * buffer[i - delay | 0] / 2 / volume)
        : s;

      if (filter) s = y1 = b2 * x2 + b1 * (x2 = x1) + b0 * (x1 = s) - a2 * y2 - a1 * (y2 = y1);
    }

    const f = (frequency += slide += deltaSlide) * Math.cos(modulation * modOffset++);
    t += f + f * noise * (i * i * PI2 % 2 - 1);

    if (jump && ++jump > pitchJumpTime) {
      frequency += pitchJump;
      startFrequency += pitchJump;
      jump = 0;
    }

    if (repeatTime && !(++repeat % repeatTime)) {
      frequency = startFrequency;
      slide = startSlide;
      jump ||= 1;
    }
  }

  return buffer;
}
