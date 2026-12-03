const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const WHISPER_BIN_CANDIDATES = [
  process.env.WHISPER_CLI_PATH,
  '/opt/homebrew/bin/whisper-cli',
  '/usr/local/bin/whisper-cli',
  'whisper-cli',
].filter(Boolean);

function findWhisperBinary() {
  for (const candidate of WHISPER_BIN_CANDIDATES) {
    if (candidate === 'whisper-cli') return candidate;
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

class LocalTranscriber {
  constructor(modelsDir) {
    this.modelsDir = modelsDir;
    this.modelPath = path.join(modelsDir, 'ggml-tiny.en.bin');
  }

  getStatus() {
    const bin = findWhisperBinary();
    const hasModel = fs.existsSync(this.modelPath);
    return {
      ready: Boolean(bin && hasModel),
      bin,
      modelPath: this.modelPath,
      hasBin: Boolean(bin),
      hasModel,
    };
  }

  async transcribeWavBuffer(wavBuffer) {
    const status = this.getStatus();
    if (!status.hasBin) {
      throw new Error('whisper-cli not installed. Run: brew install whisper-cpp');
    }
    if (!status.hasModel) {
      throw new Error(
        `Whisper model missing at ${this.modelPath}. Download ggml-tiny.en.bin into models/.`
      );
    }

    const tmpFile = path.join(
      os.tmpdir(),
      `sticky-live-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`
    );

    fs.writeFileSync(tmpFile, wavBuffer);

    try {
      const stdout = await new Promise((resolve, reject) => {
        execFile(
          status.bin,
          [
            '-m',
            this.modelPath,
            '-f',
            tmpFile,
            '-l',
            'en',
            '--no-timestamps',
            '-np',
            '-t',
            '4',
          ],
          { timeout: 15000, maxBuffer: 1024 * 1024 },
          (err, out, stderr) => {
            if (err) {
              reject(new Error(stderr?.trim() || err.message));
              return;
            }
            resolve(out || '');
          }
        );
      });

      // Strip Whisper non-speech tokens like [BLANK_AUDIO], (music), etc.
      const cleaned = stdout
        .replace(/\[[^\]]+\]/g, ' ')
        .replace(/\([^)]+\)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      return cleaned;
    } finally {
      fs.unlink(tmpFile, () => {});
    }
  }
}

module.exports = { LocalTranscriber };
