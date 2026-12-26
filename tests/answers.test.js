const { sent, storage, chunk } = require('./setup');
const test = require('node:test');
const assert = require('node:assert');

// Speech-to-text and the chat model are replaced
let heard = '';
let sttDelay = 0;
let speechRequests = [];
let chats = [];
let judge = () => ({ answer: true, incomplete: false, question: heard, category: 'general' });
let vocabulary = '[]';
let slowChat = false;
const speechPath = require.resolve('../src/utils/speech');
require.cache[speechPath] = {
    id: speechPath,
    filename: speechPath,
    loaded: true,
    exports: {
        prepareFallback: async () => {},
        stopFallback() {},
        transcribeSpeech: async options => {
            speechRequests.push(options);
            const text = heard;
            if (sttDelay) await new Promise(r => setTimeout(r, sttDelay));
            return { text, engine: 'cloud', reason: '' };
        },
    },
};
const providers = require('../src/utils/providers');
providers.streamChat = async ({ messages, signal }) => {
    const text = messages.map(m => m.content).join('\n');
    if (text.includes('about to be transcribed')) return vocabulary;
    if (text.includes('You decide whether')) return JSON.stringify(judge(text));
    chats.push(messages.at(-1).content);
    if (slowChat) await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('stopped', 'AbortError'))));
    return 'I would check the bet history first.';
};
const fast = require('../src/utils/fastai');
const { getCurrentSessionData } = require('../src/utils/gemini');
storage.setGroqApiKey('test-key');

const wait = ms => new Promise(r => setTimeout(r, ms));
const realNow = Date.now;
const later = ms => (Date.now = () => realNow() + ms);
const speak = () => {
    for (let i = 0; i < 20; i++) fast.processAudio('them', chunk(0.1));
};
const pause = () => {
    for (let i = 0; i < 8; i++) fast.processAudio('them', chunk(0));
};
/** The other side says something and stops; resolves when an automatic answer would be there. */
async function they(text) {
    heard = text;
    speak();
    pause();
    await wait(40);
}
async function start(mode, instructions = '') {
    storage.setPreferences({ audioMode: 'both', autoAnswerMode: mode, responsePace: 'instant', autoNotes: false, claimCheck: false });
    Date.now = realNow;
    sttDelay = 0;
    speechRequests = [];
    chats = [];
    sent.length = 0;
    assert.equal((await fast.initializeFastSession('interview', instructions, 'en-US')).success, true);
    return getCurrentSessionData().sessionId;
}
const lastStatus = () => sent.filter(m => m.channel === 'update-status').at(-1).data;

for (const mode of ['smart', 'question']) {
    test(`${mode}: the same question again gets no second answer, a changed one does`, async () => {
        await start(mode);
        await they('So. But do you have experience in making this yourself?');
        await they('So. But do you have experience in making it?');
        assert.match(lastStatus(), /already on screen/);
        await they('So. But do you have experience in making it?');
        assert.equal(chats.length, 1);
        await they('Do you have experience in making a casino?');
        assert.equal(chats.length, 2);
        await they('How would you handle a deposit dispute with a client?');
        await they('How would you handle a withdrawal dispute with a client?');
        assert.equal(chats.length, 4);
        later(4 * 60 * 1000);
        await they('How would you handle a withdrawal dispute with a client?');
        assert.equal(chats.length, 5);
        await fast.closeFastSession();
    });
}

test('the judge is told which questions already have an answer', async () => {
    await start('smart');
    await they('Are you used to a Ledger wallet?');
    let seen = '';
    judge = text => ((seen = text), { answer: false });
    await they('A hardware wallet, have you had one?');
    judge = () => ({ answer: true, incomplete: false, question: heard, category: 'general' });
    assert.match(seen, /Already answered:\n- Are you used to a Ledger wallet\?/);
    assert.equal(chats.length, 1);
    await fast.closeFastSession();
});

test('"Okay?" is not a question, and a sentence that trails off is given time to finish', async () => {
    await start('question');
    await they('Okay?');
    assert.equal(chats.length, 0);
    await they('Have you ever worked for...');
    assert.equal(chats.length, 0);
    await they('one company, or did you do everything for yourself?');
    assert.equal(chats.length, 1);
    assert.match(chats[0], /ever worked for[\s\S]*one company/);
    await fast.closeFastSession();
});

test('one question is answered once when two checks overlap', async () => {
    await start('smart');
    await they('What do you know about payment fraud?');
    assert.equal(chats.length, 1);
    heard = 'Which tools would you use for that work?';
    speak();
    pause();
    await fast.answerNow(); // pressed while the automatic check is on its way
    await wait(60);
    assert.equal(chats.length, 2);
    await fast.closeFastSession();
});

test('Answer never uses a line from minutes ago', async () => {
    await start('manual');
    await they('We have more than one million people gambling every month.');
    fast.getRequests().forEach(r => assert.equal(r.state, 'to_answer'));
    later(9 * 60 * 1000);
    const result = await fast.answerNow();
    assert.equal(result.success, false);
    assert.match(result.error, /Nothing new was heard/);
    assert.equal((await fast.runAction('what_to_answer')).success, false);
    assert.equal(chats.length, 0);
    await fast.closeFastSession();
});

test('Answer pressed while they are still speaking includes the last words, once', async () => {
    await start('question');
    await they('We have more than one million people gambling every month.');
    later(9 * 60 * 1000);
    sttDelay = 50;
    heard = 'How would you find the fraud among them?';
    speak(); // no pause yet
    const [first, second] = await Promise.all([fast.answerNow(), fast.answerNow()]);
    assert.equal(first.success, true);
    assert.equal(second.success, false);
    await wait(100);
    assert.equal(chats.length, 1);
    assert.match(chats[0], /find the fraud/);
    assert.doesNotMatch(chats[0], /one million/);
    await fast.closeFastSession();
});

test('a question that waited through a long pause is left for a click', async () => {
    await start('question');
    slowChat = true;
    await they('What is your notice period at the moment?'); // being answered
    await they('Which tools do you use for reports?'); // waiting in the queue
    fast.setPaused(true);
    slowChat = false;
    await wait(20);
    later(10 * 60 * 1000);
    fast.setPaused(false);
    await wait(40);
    assert.equal(chats.length, 1);
    const waiting = fast.getRequests()[1];
    assert.equal(waiting.state, 'to_answer');
    fast.answerRequestNow(waiting.id);
    await wait(40);
    assert.equal(fast.getRequests()[1].state, 'answered');
    await fast.closeFastSession();
});

test('speech-to-text gets the terms of the call, never earlier speech', async () => {
    vocabulary = '["withdrawal", "sports betting", "Ledger wallet"]';
    const id = await start('manual', 'Call with Cheval about an online bookmaker. Yasen introduced us. He runs KYC checks and may use Betby.');
    await they('We will show you the wallet.');
    await they('It is a physical wallet.');
    const { prompt } = speechRequests[1];
    assert.match(prompt, /withdrawal, sports betting, Ledger wallet/);
    assert.match(prompt, /Cheval/);
    assert.match(prompt, /Betby/);
    assert.doesNotMatch(prompt, /show you/);
    // On noise Whisper may return the terms themselves
    await they('Withdrawal, sports betting, Ledger wallet.');
    await fast.closeFastSession();
    const session = storage.getSession(id);
    assert.equal(session.transcript.length, 2);
    assert.equal(session.speechPrompt, prompt);
    vocabulary = '[]';
});

test('names are found in the instructions without AI', () => {
    const { namesFrom, speechPrompt } = require('../src/utils/vocabulary');
    const names = namesFrom(
        '# CONTEXT\nInformal call with Cheval, who is NOT my boss. It is not a test. We check KYC with LazyBet.com. Ask about SEPA.'
    );
    assert.deepEqual(names.sort(), ['Cheval', 'KYC', 'LazyBet.com', 'SEPA']);
    assert.ok(speechPrompt(Array.from({ length: 500 }, (_, i) => `Name${i}`)).length <= 481);
    assert.equal(speechPrompt([]), '');
});
