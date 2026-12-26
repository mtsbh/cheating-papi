require('./setup');
const test = require('node:test');
const assert = require('node:assert');
const { cleanSpeech } = require('../src/utils/speech');

test('a sentence that Whisper loops on is kept once', () => {
    const line = 'If you are coming for a fixed game, you can wait 10 years.';
    assert.equal(cleanSpeech(`We are not bet365. ${line} ${line} ${line}`), `We are not bet365. ${line}`);
});

test('normal speech is left alone', () => {
    for (const text of [
        'Yes. Yes. I agree.',
        'It costs 2.5 percent, see lazybet.com for more',
        'Are you sure? Are you sure about that date?',
        'Как сте? Добре.',
        '',
    ])
        assert.equal(cleanSpeech(text), text);
    assert.equal(cleanSpeech(', every cash out must be approved'), 'every cash out must be approved');
});
