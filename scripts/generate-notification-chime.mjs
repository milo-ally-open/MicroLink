import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "src/renderer/src/assets/notification-chime.wav");
const sampleRate = 44_100;
const duration = 0.92;
const frames = Math.round(sampleRate * duration);
const pcm = Buffer.alloc(frames * 2);
const notes = [
  { frequency: 880, start: 0, gain: 0.34 },
  { frequency: 1174.66, start: 0.19, gain: 0.28 },
  { frequency: 1396.91, start: 0.39, gain: 0.22 }
];

for (let frame = 0; frame < frames; frame++) {
  const time = frame / sampleRate;
  let sample = 0;
  for (const note of notes) {
    const elapsed = time - note.start;
    if (elapsed < 0 || elapsed > 0.58) continue;
    const attack = Math.min(1, elapsed / 0.018);
    const envelope = attack * Math.exp(-elapsed * 5.2);
    sample += note.gain * envelope * (
      Math.sin(2 * Math.PI * note.frequency * elapsed) +
      0.16 * Math.sin(2 * Math.PI * note.frequency * 2 * elapsed)
    );
  }
  const softLimited = Math.tanh(sample * 1.2) * 0.78;
  pcm.writeInt16LE(Math.round(softLimited * 32767), frame * 2);
}

const wav = Buffer.alloc(44 + pcm.length);
wav.write("RIFF", 0);
wav.writeUInt32LE(wav.length - 8, 4);
wav.write("WAVE", 8);
wav.write("fmt ", 12);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(sampleRate, 24);
wav.writeUInt32LE(sampleRate * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write("data", 36);
wav.writeUInt32LE(pcm.length, 40);
pcm.copy(wav, 44);

await mkdir(path.dirname(output), { recursive: true });
await writeFile(output, wav);
console.info(`Generated original VibeStudio notification sound: ${output}`);
