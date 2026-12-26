// Keeps the call audio on this computer, so speech survives even when transcription fails.
// One 16 kHz mono WAV per side: recordings/<sessionId>/them.wav and you.wav.

const fs = require('fs');
const path = require('path');
const { ipcMain, shell } = require('electron');
const { getRecordingDir, getSession, saveSession } = require('../storage');

const HEADER_BYTES = 44;
const BYTES_PER_SECOND = 32000;
const HEADER_EVERY_BYTES = BYTES_PER_SECOND * 5; // the file stays playable if the app crashes

function wavHeader(dataBytes) {
    const header = Buffer.alloc(HEADER_BYTES);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + dataBytes, 4);
    header.write('WAVEfmt ', 8);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(16000, 24);
    header.writeUInt32LE(BYTES_PER_SECOND, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36);
    header.writeUInt32LE(dataBytes, 40);
    return header;
}

/** onError is called once if the disk refuses a write; recording then stops. */
function startRecording(sessionId, onError = () => {}) {
    const dir = getRecordingDir(sessionId);
    const files = {};
    let failed = false;

    const guard = fn => {
        if (failed) return;
        try {
            fn();
        } catch (error) {
            failed = true;
            console.error('[Recorder] stopped:', error.message);
            onError(error);
        }
    };

    return {
        append(speaker, pcm) {
            guard(() => {
                let file = files[speaker];
                if (!file) {
                    fs.mkdirSync(dir, { recursive: true });
                    file = files[speaker] = { fd: fs.openSync(path.join(dir, `${speaker}.wav`), 'w'), bytes: 0, headerAt: 0 };
                    fs.writeSync(file.fd, wavHeader(0), 0, HEADER_BYTES, 0);
                }
                fs.writeSync(file.fd, pcm, 0, pcm.length, HEADER_BYTES + file.bytes);
                file.bytes += pcm.length;
                if (file.bytes - file.headerAt >= HEADER_EVERY_BYTES) {
                    fs.writeSync(file.fd, wavHeader(file.bytes), 0, HEADER_BYTES, 0);
                    file.headerAt = file.bytes;
                }
            });
        },
        /** Bytes of audio written so far for one side, or null when that side is not being recorded. */
        position(speaker) {
            return failed || !files[speaker] ? null : files[speaker].bytes;
        },
        close() {
            for (const file of Object.values(files)) {
                try {
                    fs.writeSync(file.fd, wavHeader(file.bytes), 0, HEADER_BYTES, 0);
                } catch (error) {
                    console.error('[Recorder] close failed:', error.message);
                }
                fs.closeSync(file.fd);
            }
            const seconds = Math.round(Math.max(0, ...Object.values(files).map(f => f.bytes)) / BYTES_PER_SECOND);
            for (const key of Object.keys(files)) delete files[key];
            return seconds;
        },
    };
}

function readSegment(sessionId, speaker, offset, length) {
    const fd = fs.openSync(path.join(getRecordingDir(sessionId), `${speaker}.wav`), 'r');
    try {
        const pcm = Buffer.alloc(length);
        const read = fs.readSync(fd, pcm, 0, length, HEADER_BYTES + offset);
        return pcm.subarray(0, read);
    } finally {
        fs.closeSync(fd);
    }
}

/** Transcribes the parts that failed during the call, from the saved audio. Stops at the first failure. */
async function retryGaps(sessionId) {
    const { transcribeSpeech } = require('./speech');
    const { isPromptEcho } = require('./vocabulary');
    const saved = getSession(sessionId);
    const prompt = saved?.speechPrompt || '';
    const todo = (saved?.gaps || []).filter(g => typeof g.offset === 'number');
    let recovered = 0;
    let error = '';
    for (const gap of todo) {
        let text;
        try {
            const pcm16k = readSegment(sessionId, gap.speaker, gap.offset, gap.length);
            ({ text } = await transcribeSpeech({ pcm16k, language: gap.language, autoLanguage: gap.autoLanguage, prompt }));
            if (isPromptEcho(text, prompt)) text = '';
        } catch (e) {
            error = e.message;
            break;
        }
        // Re-read each time: notes or titles may have been saved meanwhile
        const session = getSession(sessionId);
        if (!session) break;
        const transcript = [...(session.transcript || [])];
        if (text) transcript.push({ speaker: gap.speaker, text, timestamp: gap.timestamp, offset: gap.offset, length: gap.length });
        transcript.sort((a, b) => a.timestamp - b.timestamp);
        const gaps = (session.gaps || []).filter(g => !(g.speaker === gap.speaker && g.timestamp === gap.timestamp));
        saveSession(sessionId, { transcript, gaps });
        recovered += 1;
    }
    return { recovered, remaining: getSession(sessionId)?.gaps?.length || 0, error };
}

function setupRecorderIpcHandlers() {
    const wrap = fn => async (event, sessionId) => {
        try {
            if (typeof sessionId !== 'string' || !/^\d+$/.test(sessionId)) throw new Error('Invalid session id');
            return { success: true, data: await fn(sessionId) };
        } catch (error) {
            return { success: false, error: error.message };
        }
    };
    ipcMain.handle(
        'recording:open',
        wrap(async sessionId => {
            const dir = getRecordingDir(sessionId);
            if (!fs.existsSync(dir)) throw new Error('No audio was saved for this session');
            const problem = await shell.openPath(dir);
            if (problem) throw new Error(problem);
        })
    );
    ipcMain.handle('recording:retry', wrap(retryGaps));
}

module.exports = { startRecording, readSegment, retryGaps, setupRecorderIpcHandlers };
