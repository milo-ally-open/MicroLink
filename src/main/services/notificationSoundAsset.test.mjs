import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const assetPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../renderer/src/assets/notification-chime.wav");

test("bundled VibeStudio notification chime is an original, non-silent PCM WAV asset", async () => {
  const wav = await readFile(assetPath);
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.toString("ascii", 8, 12), "WAVE");
  assert.equal(wav.toString("ascii", 12, 16), "fmt ");
  assert.equal(wav.readUInt16LE(20), 1, "PCM encoding");
  assert.equal(wav.readUInt16LE(22), 1, "mono channel");
  assert.equal(wav.readUInt32LE(24), 44_100, "sample rate");
  assert.equal(wav.readUInt16LE(34), 16, "sample depth");
  assert.ok(wav.length > 44_000 && wav.length < 120_000, "short, compact notification sound");
  const pcm = wav.subarray(44);
  const hasAudibleSamples = pcm.some((sample) => sample !== 0);
  assert.equal(hasAudibleSamples, true);
});
