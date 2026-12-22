const { sent, storage, chunk } = require('./setup');
const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert');

// Speech-to-text is replaced: `stt` decides what each request returns
let stt;
let requests = [];
const speechPath = require.resolve('../src/utils/speech');
require.cache[speechPath] = {
    id: speechPath,
    filename: speechPath,
    loaded: true,
    exports: {
        prepareFallback: async () => {},
        stopFallback() {},
        transcribeSpeech: async options => {
            requests.push(options);
            return stt(options);
        },
    },
};
const fast = require('../src/utils/fastai');
const { getCurrentSessionData } = require('../src/utils/gemini');
const { sessionToText } = require('../src/utils/notes');

storage.setGroqApiKey('test-key');
storage.setPreferences({ audioMode: 'both', autoAnswerMode: 'manual', autoNotes: false });

const feed = (speaker, level, frames) => {
    for (let i = 0; i < frames; i++) fast.processAudio(speaker, chunk(level));
};
const alerts = () => {
    const open = new Map();
    for (const { channel, data } of sent) if (channel === 'session-alert') data.text ? open.set(data.id, data) : open.delete(data.id);
    return open;
};
async function start() {
    sent.length = 0;
    requests = [];
    assert.equal((await fast.initializeFastSession('interview', '', 'en-US')).success, true);
    return getCurrentSessionData().sessionId;
}

test('bursts with short pauses are one request, for both sides', async () => {
    stt = () => ({ text: 'What would you check before approving a withdrawal?', engine: 'cloud' });
    await start();
    for (let i = 0; i < 4; i++) {
        feed('them', 0.1, 15);
        feed('them', 0, 10); // 1 s pause: used to be a separate request
    }
    feed('them', 0, 10);
    for (let i = 0; i < 3; i++) {
        feed('you', 0.1, 15);
        feed('you', 0, 30); // 3 s to think
    }
    await fast.closeFastSession();
    assert.equal(requests.length, 2);
});

test('quiet speech at 0.008 on the microphone is heard', async () => {
    stt = () => ({ text: 'I check the bet history first', engine: 'cloud' });
    const id = await start();
    feed('you', 0.0005, 100);
    feed('you', 0.008, 20);
    await fast.closeFastSession();
    assert.equal(storage.getSession(id).transcript[0].speaker, 'you');
});

test('the last words are saved when the call ends in the middle of a sentence', async () => {
    stt = async () => (await new Promise(r => setTimeout(r, 50)), { text: 'We will call you on Monday', engine: 'cloud' });
    const id = await start();
    feed('them', 0.1, 20);
    await fast.closeFastSession();
    assert.equal(storage.getSession(id).transcript[0].text, 'We will call you on Monday');
});

test('when transcription fails: loud alert, audio on disk, and the gap is recovered at the end', async () => {
    let works = false;
    stt = () => {
        if (!works) throw new Error('daily limit reached');
        return { text: 'The salary is discussed next week', engine: 'local', reason: 'daily limit reached' };
    };
    const id = await start();
    feed('them', 0, 20);
    feed('them', 0.1, 20);
    feed('them', 0, 20);
    await new Promise(r => setTimeout(r, 20));
    assert.match(alerts().get('stt').text, /TRANSCRIPTION STOPPED.*still being saved/s);
    const firstAudio = requests[0].pcm16k;
    works = true;
    await fast.closeFastSession();
    const session = storage.getSession(id);
    assert.equal(session.gaps.length, 0);
    assert.equal(session.transcript[0].text, 'The salary is discussed next week');
    // The retry must read back exactly the same speech from the file
    assert.ok(Buffer.compare(requests[1].pcm16k, firstAudio) === 0);
    const wav = fs.readFileSync(path.join(storage.getRecordingDir(id), 'them.wav'));
    assert.equal(wav.readUInt32LE(40), wav.length - 44);
    storage.deleteSession(id);
    assert.equal(fs.existsSync(storage.getRecordingDir(id)), false);
});

test('a switch to local Whisper is announced and then cleared', async () => {
    let engine = 'local';
    stt = () => ({ text: 'Tell me about your last job please', engine, reason: 'daily limit reached' });
    await start();
    const speak = async () => {
        feed('them', 0.1, 20);
        feed('them', 0, 20);
        await new Promise(r => setTimeout(r, 20));
    };
    await speak();
    assert.equal(alerts().get('stt').level, 'warn');
    engine = 'cloud';
    await speak();
    assert.equal(alerts().has('stt'), false);
    await fast.closeFastSession();
});

test('a silent microphone and a stopped call are reported', async () => {
    stt = () => ({ text: 'ok then let us start now', engine: 'cloud' });
    await start();
    feed('them', 0.1, 5);
    feed('you', 0.00001, 5);
    fast.checkAudioHealth(Date.now() + 1000);
    assert.equal(alerts().has('mic'), false);
    const now = Date.now;
    Date.now = () => now() + 16000;
    feed('them', 0, 1);
    feed('you', 0.00001, 1);
    fast.checkAudioHealth();
    assert.match(alerts().get('mic').text, /SILENT/);
    assert.equal(alerts().has('system-audio'), false);
    fast.checkAudioHealth(Date.now() + 16000);
    assert.match(alerts().get('system-audio').text, /CALL AUDIO STOPPED/);
    Date.now = now;
    await fast.closeFastSession();
});

test('the other side heard through the speakers is not saved as the user', async () => {
    let calls = 0;
    // The other side takes longer to transcribe than its echo
    stt = async () => {
        if (calls++ === 0) await new Promise(r => setTimeout(r, 50));
        return { text: 'How do you decide which withdrawal needs a review?', engine: 'cloud' };
    };
    const id = await start();
    feed('them', 0.1, 20);
    feed('them', 0, 20);
    feed('you', 0.05, 20);
    await fast.closeFastSession();
    assert.deepEqual(
        storage.getSession(id).transcript.map(e => e.speaker),
        ['them']
    );
});

test('notes get the transcript and its gaps, never the AI suggestions', () => {
    const text = sessionToText({
        transcript: [{ speaker: 'them', text: 'Hello', timestamp: 1 }],
        gaps: [{ speaker: 'them', timestamp: 2, length: 320000 }],
        conversationHistory: [{ transcription: 'Hello', ai_response: 'I cut fraud by 40%' }],
    });
    assert.ok(!text.includes('40%'));
    assert.match(text, /MISSING: about 10 s of Them/);
    assert.match(text, /nothing You said was captured/);
});
