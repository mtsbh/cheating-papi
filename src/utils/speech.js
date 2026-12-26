// Speech-to-text with a safety net: the chosen cloud provider first, and the built-in
// Whisper on this computer whenever the cloud refuses (daily limit, outage, no network).

const os = require('os');
const { getPreferences } = require('../storage');
const { resolveRole, transcribe, createWavBuffer } = require('./providers');
const {
    ensureNativeBinary,
    ensureWhisperModel,
    getAvailablePort,
    startNativeServer,
    stopNativeServer,
    waitForServer,
} = require('./native-ai-runtime');

const RETRY_CLOUD_MS = 60 * 1000;
// A daily limit frees one request every few minutes: trying each time would only add delay
const RETRY_CLOUD_AFTER_DAILY_LIMIT_MS = 30 * 60 * 1000;
const LOCAL_TIMEOUT_MS = 60 * 1000;

let cloudBlockedUntil = 0;
let cloudProblem = '';
let server = null; // { process, baseUrl }
let starting = null;

const isEnglish = language => !language || language === 'en';

function installFiles() {
    return Promise.all([ensureNativeBinary('whisper'), ensureWhisperModel(getPreferences().whisperModel)]);
}

/** Called when a session starts: the fallback must not wait for a download in the middle of a call. */
async function prepareFallback(language) {
    cloudBlockedUntil = 0;
    if (!isEnglish(language)) return;
    await installFiles();
}

async function startServer() {
    if (server && server.process.exitCode === null) return server;
    starting ??= (async () => {
        const [executablePath, modelPath] = await installFiles();
        const port = await getAvailablePort();
        const threads = Math.max(2, Math.min(8, Math.floor(os.cpus().length / 2)));
        const child = startNativeServer({
            executablePath,
            arguments: ['-m', modelPath, '--host', '127.0.0.1', '--port', String(port), '-t', String(threads), '-sns'],
            name: 'Whisper fallback',
        });
        const spawnFailed = new Promise((_, reject) => child.once('error', reject));
        const baseUrl = `http://127.0.0.1:${port}`;
        try {
            await Promise.race([waitForServer(`${baseUrl}/`, child, 30000), spawnFailed]);
        } catch (error) {
            stopNativeServer(child);
            throw error;
        }
        server = { process: child, baseUrl };
        return server;
    })().finally(() => (starting = null));
    return starting;
}

/** Whisper can loop and write one sentence several times in a row: keep it once. */
function cleanSpeech(text) {
    const sentences = text.replace(/^[\s,.;:]+/, '').match(/[^.?!…]+[.?!…]*\s*/g) || [];
    const words = s => (s.toLowerCase().match(/[\p{L}\p{N}']+/gu) || []).join(' ');
    return sentences
        .filter((s, i) => !i || words(s).split(' ').length < 4 || words(s) !== words(sentences[i - 1]))
        .join('')
        .trim();
}

async function transcribeLocally(pcm16k, prompt) {
    const { baseUrl } = await startServer();
    const form = new FormData();
    form.append('file', new Blob([createWavBuffer(pcm16k)], { type: 'audio/wav' }), 'speech.wav');
    form.append('response_format', 'json');
    form.append('temperature', '0.0');
    form.append('language', 'en');
    if (prompt) form.append('prompt', prompt);
    form.append('no_timestamps', 'true'); // with timestamps a short window makes it loop on one sentence
    // Whisper always works on a 30 s window (1500 steps). Sizing it to the real length is about 3x faster.
    const steps = Math.ceil((pcm16k.length / 32000) * 50) + 128;
    form.append('audio_ctx', String(Math.max(384, Math.min(1500, steps))));
    const response = await fetch(`${baseUrl}/inference`, { method: 'POST', body: form, signal: AbortSignal.timeout(LOCAL_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`Whisper on this computer returned HTTP ${response.status}`);
    const result = await response.json();
    // Drop sound tags such as [BLANK_AUDIO] and (music)
    return (result.text || '')
        .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Returns { text, engine: 'cloud' | 'local', reason }. Throws only when both refuse.
 * language is the session language; autoLanguage lets the cloud detect it.
 */
async function transcribeSpeech({ pcm16k, language, autoLanguage = false, prompt }) {
    if (Date.now() >= cloudBlockedUntil) {
        try {
            const { providerId, model } = resolveRole('stt');
            const text = await transcribe({ providerId, model, pcm16k, language: autoLanguage ? undefined : language, prompt });
            return { text: cleanSpeech(text), engine: 'cloud', reason: '' };
        } catch (error) {
            const daily = error.status === 429 && /per day|RPD|ASD/i.test(error.message);
            cloudProblem = daily
                ? 'daily limit reached'
                : error.status === 429
                  ? 'rate limit reached'
                  : error.status
                    ? `error ${error.status}`
                    : error.message.slice(0, 120);
            cloudBlockedUntil = Date.now() + (daily ? RETRY_CLOUD_AFTER_DAILY_LIMIT_MS : RETRY_CLOUD_MS);
            console.warn('[Speech] cloud refused:', error.message);
        }
    }
    if (!isEnglish(language)) throw new Error(`${cloudProblem}; the built-in Whisper only understands English`);
    try {
        return { text: cleanSpeech(await transcribeLocally(pcm16k, prompt)), engine: 'local', reason: cloudProblem };
    } catch (error) {
        throw new Error(`${cloudProblem}; Whisper on this computer failed too: ${error.message}`);
    }
}

function stopFallback() {
    stopNativeServer(server?.process);
    server = null;
}

module.exports = { prepareFallback, transcribeSpeech, cleanSpeech, stopFallback };
