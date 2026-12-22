const { storage } = require('./setup');
const test = require('node:test');
const assert = require('node:assert');
const { applyTurns } = require('../src/utils/speakers');
const { sessionToText, updateSessionFields } = require('../src/utils/notes');

const S = 32000; // bytes per second
const line = (text, from, seconds, speaker = 'them') => ({
    speaker,
    text,
    timestamp: (from + seconds) * 1000,
    offset: from * S,
    length: seconds * S,
});

test('lines get the person who speaks in them, numbered in order of appearance', () => {
    const { transcript, people } = applyTurns(
        [
            line('We are starting a casino.', 0, 5),
            line('I agree.', 6, 1, 'you'),
            line('What is fun for players?', 10, 5),
            line('Payments first.', 20, 5),
        ],
        [
            { start: 0, end: 5, speaker: 3 },
            { start: 10, end: 15, speaker: 0 },
            { start: 20, end: 25, speaker: 3 },
        ]
    );
    assert.equal(people, 2);
    assert.deepEqual(
        transcript.map(e => e.person),
        [1, undefined, 2, 1]
    );
});

test('one line with two voices is split at a sentence, and running again starts from the whole line', () => {
    const original = [line('We will show you the wallet. Do you have experience with it?', 0, 10)];
    const turns = [
        { start: 0, end: 4.5, speaker: 0 },
        { start: 6, end: 10, speaker: 1 },
    ];
    const first = applyTurns(original, turns).transcript;
    assert.deepEqual(
        first.map(e => [e.person, e.text]),
        [
            [1, 'We will show you the wallet.'],
            [2, 'Do you have experience with it?'],
        ]
    );
    assert.ok(first[0].timestamp < first[1].timestamp);
    assert.deepEqual(applyTurns(first, turns).transcript, first);
    // One voice after all: back to the original
    assert.deepEqual(applyTurns(first, [{ start: 0, end: 10, speaker: 0 }]).transcript, original);
});

test('lines without saved audio are left as they are', () => {
    const old = [{ speaker: 'them', text: 'Hello', timestamp: 1 }];
    assert.deepEqual(applyTurns(old, [{ start: 0, end: 5, speaker: 0 }]).transcript, old);
});

test('names and a corrected line reach the notes, also for old calls without audio', () => {
    storage.saveSession('1000', {
        transcript: [
            { speaker: 'them', text: 'We start in March', timestamp: 1 },
            { speaker: 'them', text: 'What is fun?', timestamp: 2 },
        ],
    });
    updateSessionFields('1000', { linePerson: { index: 1, timestamp: 2, person: 2 } });
    updateSessionFields('1000', { speakerNames: { them2: 'Maria' } });
    const text = sessionToText(storage.getSession('1000'));
    assert.match(text, /\[Them\]: We start in March\n\[Maria\]: What is fun\?/);
    assert.throws(() => updateSessionFields('1000', { linePerson: { index: 0, timestamp: 99, person: 1 } }), /changed/);
    assert.throws(() => updateSessionFields('1000', { linePerson: { index: 0, timestamp: 1, person: 99 } }), /Invalid/);
});
