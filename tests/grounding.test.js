const { storage } = require('./setup');
const test = require('node:test');
const assert = require('node:assert');
const { removeInventedClaims } = require('../src/utils/grounding');

storage.updatePreference('personalProfile', {
    facts: 'I graded 25,000+ betting records. Arbitrage 2020 to 2022. I worked with 5 teams. I built a pipeline that graded bets. I improved the review process.',
});

test('a result with an invented number is removed, the rest stays', () => {
    const out = removeInventedClaims('**I review withdrawals carefully.** I built a pipeline that cut fraud by 40%. I look at bet history first.');
    assert.equal(out, '**I review withdrawals carefully.** I look at bet history first.');
});

test('numbers from the facts stay, however they are written', () => {
    for (const s of ['I graded 25,000 records.', 'I graded over 25k records.', 'I graded 25 000 records.', 'I did arbitrage from 2020 to 2022.'])
        assert.equal(removeInventedClaims(s), s);
});

test('spelled-out and impersonal claims are caught', () => {
    assert.equal(removeInventedClaims('Fraud was reduced by forty percent.'), '');
    assert.equal(removeInventedClaims('I have 15 years of experience.'), '');
});

test('what the user said in the call counts as a fact', () => {
    assert.equal(removeInventedClaims('I handled 300 cases.', 'I handled 300 cases last year'), 'I handled 300 cases.');
});

test('ideas, questions, lists and code are not claims', () => {
    for (const s of [
        'I would hold anything above 5,000 for 24 hours.',
        'Is the limit 5,000?',
        '1. Check the bets\n2. Check the wallet',
        '```js\nconst my = 400;\n```',
    ])
        assert.equal(removeInventedClaims(s), s);
});

test('while streaming, an unfinished sentence is held back', () => {
    assert.equal(removeInventedClaims('I check bets. I cut fraud by 4', '', { streaming: true }), 'I check bets.');
});

test('a removed bold sentence does not leave broken bold text', () => {
    assert.equal(removeInventedClaims('**I cut fraud by 40%. I am careful.** Next.'), '**I am careful.** Next.');
});

test('percentages and "by half" need their own support', () => {
    // Real model output: the profile has a 5 and 25,000, but no 5% and no halving
    const lead =
        '**I built a pipeline that graded over 25 000 betting records and flagged the uncertain 5 % for manual review, which cut alerts by half.** ';
    const out = removeInventedClaims(lead + 'I know the patterns.');
    assert.ok(!/5 %|by half/.test(out) && out.endsWith('I know the patterns.'), out);
    assert.equal(removeInventedClaims('I cut false alerts by half.'), '');
});

test('text without invented numbers is returned unchanged', () => {
    const s = '**I check bets.** **What do you use today?**';
    assert.equal(removeInventedClaims(s), s);
});

test('bold stays balanced when its last or every sentence is removed', () => {
    assert.equal(removeInventedClaims('**I am careful. I cut fraud by 40%.** Next.'), '**I am careful.** Next.');
    assert.equal(removeInventedClaims('**I cut fraud by 40%. I saved 30%.** Next.'), 'Next.');
});

test('an invented outcome without a number goes, the true part stays', () => {
    assert.equal(
        removeInventedClaims('**I built a pipeline that graded over 25 000 betting records, which cut fraud alerts by a large margin.** Next.'),
        '**I built a pipeline that graded over 25 000 betting records.** Next.'
    );
    assert.equal(
        removeInventedClaims('I built the pipeline that processed 25 000+ records and reduced fraud alerts dramatically.'),
        'I built the pipeline that processed 25 000+ records.'
    );
    assert.equal(removeInventedClaims('I check bets. That let the team focus and lowered manual workload.'), 'I check bets.');
    assert.equal(removeInventedClaims('I improved the review process.'), 'I improved the review process.');
});

test('general knowledge is left alone when only the user is checked', () => {
    const s = 'TLS 1.3 cut handshake latency by 50%.';
    assert.equal(removeInventedClaims(s, '', { firstPersonOnly: true }), s);
});
