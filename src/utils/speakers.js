// Tells the people on the other side apart after the call, by voice, on this computer.
// The saved call audio is split into turns; each transcript line gets a person number (Them 1, Them 2...).

const fs = require('fs');
const os = require('os');
const path = require('path');
const { ipcMain, utilityProcess } = require('electron');
const { getRecordingDir, getSession, saveSession } = require('../storage');
const { getModelsDirectory, installVerifiedFile } = require('./native-ai-runtime');

const MAX_PEOPLE = 8;
const BYTES_PER_SECOND = 32000;

const MODELS = {
    segmentationModel: {
        filename: 'pyannote-segmentation-3-0.onnx',
        url: 'https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/main/model.onnx',
        sha256: '220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079',
    },
    embeddingModel: {
        filename: '3dspeaker-campplus-zh-en-16k.onnx',
        url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx',
        sha256: '53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b',
    },
};

/** Downloaded once (about 35 MB) and checksum-verified, like the other local models. */
async function installModels() {
    const paths = {};
    for (const [key, { filename, url, sha256 }] of Object.entries(MODELS)) {
        paths[key] = await installVerifiedFile({ url, sha256, destinationPath: path.join(getModelsDirectory(), 'speakers', filename) });
    }
    return paths;
}

function runWorker(job) {
    return new Promise((resolve, reject) => {
        const child = utilityProcess.fork(path.join(__dirname, 'speakersWorker.js'), [], { serviceName: 'Speaker separation' });
        child.once('message', message => {
            child.kill();
            if (message.error) reject(new Error(message.error));
            else resolve(message.turns);
        });
        child.once('exit', code => reject(new Error(`Speaker separation stopped (code ${code})`)));
        child.postMessage(job);
    });
}

/** Undoes an earlier split, so the separation can be run again with another number of people. */
function joinPieces(transcript) {
    const joined = [];
    for (const { person, ...entry } of transcript) {
        const previous = joined.findLast(e => e.speaker === entry.speaker);
        if (entry.offset !== undefined && previous?.offset === entry.offset) {
            previous.text += ` ${entry.text}`;
            previous.timestamp = entry.timestamp;
        } else joined.push(entry);
    }
    return joined;
}

/**
 * Splits one transcript line between the people who speak during it. The text has no word times, so each sentence
 * is placed by its share of the speech in the line.
 * turns: [{ start, end, speaker }] in seconds of the same audio file.
 */
function splitEntry(entry, turns) {
    const from = entry.offset / BYTES_PER_SECOND;
    const to = from + entry.length / BYTES_PER_SECOND;
    const inside = turns
        .map(t => ({ speaker: t.speaker, start: Math.max(t.start, from), end: Math.min(t.end, to) }))
        .filter(t => t.end - t.start > 0.1)
        .sort((a, b) => a.start - b.start);
    if (!inside.length) return [entry];
    const spoken = inside.reduce((sum, t) => sum + t.end - t.start, 0);
    const sentences = entry.text.match(/[^.!?…]+[.!?…]*\s*/g) || [entry.text];
    const total = sentences.reduce((n, s) => n + s.length, 0);

    const pieces = [];
    let before = 0;
    for (const sentence of sentences) {
        // The turn that is running when the middle of this sentence is spoken
        let left = ((before + sentence.length / 2) / total) * spoken;
        const turn = inside.find(t => (left -= t.end - t.start) <= 0) || inside.at(-1);
        before += sentence.length;
        const last = pieces.at(-1);
        if (last?.person === turn.speaker) last.text += sentence;
        else pieces.push({ ...entry, text: sentence, person: turn.speaker, startsAt: turn.start });
    }
    return pieces.map(({ startsAt, ...piece }, i) => ({
        ...piece,
        text: piece.text.trim(),
        // Keep the line's own time for the last piece and place the others before it, in order
        timestamp: i === pieces.length - 1 ? entry.timestamp : entry.timestamp - Math.round((to - pieces[i + 1].startsAt) * 1000),
    }));
}

/** Adds person numbers (1 = first to speak) to the other side's lines. Returns { transcript, people }. */
function applyTurns(transcript, turns) {
    const lines = joinPieces(transcript).flatMap(e => (e.speaker === 'them' && e.offset !== undefined ? splitEntry(e, turns) : [e]));
    const order = [...new Set(lines.filter(e => e.person !== undefined).map(e => e.person))];
    const numbered = lines.map(({ person, ...e }) => (person === undefined || order.length < 2 ? e : { ...e, person: order.indexOf(person) + 1 }));
    return { transcript: numbered.sort((a, b) => a.timestamp - b.timestamp), people: order.length };
}

let busy = false;

/** count: how many people were on the other side, or 0 to find out. */
async function separateSpeakers(sessionId, count = 0) {
    if (busy) throw new Error('Speakers are already being separated');
    if (require('./fastai').isFastActive()) throw new Error('End the current call first');
    const wavPath = path.join(getRecordingDir(sessionId), 'them.wav');
    if (!fs.existsSync(wavPath)) throw new Error('No call audio was saved for this session');
    busy = true;
    try {
        const models = await installModels();
        const threads = Math.max(1, Math.min(6, Math.floor(os.cpus().length / 2)));
        const turns = await runWorker({ wavPath, ...models, count, threads });
        // Read again: this takes minutes and the session may have been edited or deleted meanwhile
        const session = getSession(sessionId);
        if (!session) throw new Error('Session not found');
        const result = applyTurns(session.transcript || [], turns);
        saveSession(sessionId, { transcript: result.transcript });
        return { people: result.people };
    } finally {
        busy = false;
    }
}

function setupSpeakersIpcHandlers() {
    ipcMain.handle('recording:speakers', async (event, sessionId, count) => {
        try {
            if (typeof sessionId !== 'string' || !/^\d+$/.test(sessionId)) throw new Error('Invalid session id');
            const people = Number.isInteger(count) && count >= 2 && count <= MAX_PEOPLE ? count : 0;
            return { success: true, data: await separateSpeakers(sessionId, people) };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });
}

module.exports = { MAX_PEOPLE, applyTurns, separateSpeakers, setupSpeakersIpcHandlers };
