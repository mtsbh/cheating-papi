// Claim check: finds numbers and named tools/companies in an answer that the user's own
// material (About me, CV, call instructions) and the question itself never mention.
// unsupportedClaims is a hint shown under the answer. removeInventedClaims is a filter: a sentence that
// claims a result or experience with a number the user never gave is taken out before it is shown.

const { listDocuments, getPreferences } = require('../storage');

// Words that are capitalised in normal speech and say nothing about experience
const COMMON = new Set(
    `i i'm i've i'd i'll ask yes no ok okay so and but or the a an my we our you your they it this that when what why how which
    hi hello thanks thank sure well also then first second third finally next monday tuesday wednesday thursday friday saturday sunday
    january february march april may june july august september october november december english bulgarian russian`.split(/\s+/)
);

function normalize(text) {
    return String(text || '')
        .toLowerCase()
        .replace(/[  ]/g, ' ');
}

function digitsOnly(text) {
    return String(text || '').replace(/[\s,.  ']/g, '');
}

/** The user's own material, as one lowercase string, cached for a few seconds. */
let cache = { at: 0, text: '' };
function userMaterial() {
    if (Date.now() - cache.at < 5000) return cache.text;
    const prefs = getPreferences();
    const about = Object.values(prefs.personalProfile || {}).join('\n');
    const { activeResumes, resumeText } = require('./documents');
    const resumes = activeResumes(listDocuments()).map(resumeText).join('\n');
    cache = { at: Date.now(), text: normalize([about, resumes, prefs.customPrompt || ''].join('\n')) };
    return cache.text;
}

/**
 * Returns the terms in `answer` that appear neither in the user's material nor in `context`
 * (the question / transcript the answer replies to). Max 6 terms.
 */
function unsupportedClaims(answer, context = '') {
    const material = userMaterial();
    if (!material.trim()) return []; // nothing to check against: no About me, CV or instructions
    const known = material + '\n' + normalize(context);
    const knownDigits = digitsOnly(known);
    // Code blocks are solutions, not claims about the user
    const prose = String(answer || '')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/`[^`]*`/g, ' ');
    const found = new Set();

    for (const raw of prose.match(/\d[\d\s,.  ']*\d|\d/g) || []) {
        const n = digitsOnly(raw);
        if (n.length < 2 && !/%/.test(raw)) continue; // single digits ("2 teams") are too common to flag
        if (!knownDigits.includes(n)) found.add(raw.trim());
    }

    // Named things: words with a capital letter that are not at the start of a sentence, or all-caps acronyms
    const sentences = prose.split(/(?<=[.!?:\n])\s+/);
    for (const sentence of sentences) {
        const words = sentence.match(/[A-Za-z][A-Za-z0-9+#.\-]*[A-Za-z0-9+#]|[A-Z]/g) || [];
        words.forEach((word, i) => {
            const lower = word.toLowerCase();
            const named = /[A-Z]/.test(word.slice(1)) || (i > 0 && /^[A-Z]/.test(word));
            if (!named || word.length < 2 || COMMON.has(lower)) return;
            if (!known.includes(lower)) found.add(word);
        });
    }
    return [...found].slice(0, 6);
}

const NUMBER_WORDS = {
    ten: 10,
    eleven: 11,
    twelve: 12,
    fifteen: 15,
    twenty: 20,
    thirty: 30,
    forty: 40,
    fifty: 50,
    sixty: 60,
    seventy: 70,
    eighty: 80,
    ninety: 90,
};

/**
 * Every number in the text in one form: 25,000 = 25 000 = 25k, forty = 40. Percentages keep their sign, so a "5"
 * in the facts does not support "5%". "By half" and "doubled" are numbers too.
 */
function numbersIn(text) {
    const plain = normalize(text)
        .replace(new RegExp(`\\b(${Object.keys(NUMBER_WORDS).join('|')})\\b`, 'g'), word => NUMBER_WORDS[word])
        .replace(/(\d)[,.\s](?=\d{3}(?!\d))/g, '$1');
    const digits = (plain.match(/\d+(?:[.,]\d+)?(?:\s?(?:%|percent\b|k\b))?/g) || []).map(raw => {
        const value = parseFloat(raw.replace(',', '.')) * (/k$/.test(raw) ? 1000 : 1);
        return `${value}${/%|percent/.test(raw) ? '%' : ''}`;
    });
    const words = plain.match(/\b(by half|in half|halved|halving|doubled|doubling|tripled|tripling|twice)\b/g) || [];
    return [...digits, ...words];
}

const FIRST_PERSON = /\b(i|i've|i'm|my|me|we|we've|our)\b/i;
const IDEA = /\b(would|could|should|might|will|want|looking for|expect|plan|aim|target)\b|['’](d|ll)\b/i;
const RESULT =
    /\b(reduced|cut|cutting|increased|improved|saved|saving|grew|boosted|dropped|lowered|raised|achieved|built|led|handled|processed|reviewed|delivered|fewer|faster)\b/i;

/**
 * Removes sentences that claim the user's experience or results with a number, or an outcome, found neither in
 * their material nor in what they said themselves. When only the end of a sentence is invented, only that goes. Ideas ("I would set a limit of 500") and code stay.
 * firstPersonOnly: leave general knowledge alone ("TLS 1.3 cut latency by 50%") and check only "I / we" sentences.
 * streaming: the answer is still being written, so its unfinished last sentence is held back.
 */
function removeInventedClaims(answer, saidByUser = '', { streaming = false, firstPersonOnly = false } = {}) {
    const text = String(answer || '');
    if (!text) return '';
    const facts = `${userMaterial()}\n${saidByUser}`;
    const known = new Set(numbersIn(facts));
    const factLines = normalize(facts).split(/\n|(?<=[.!?])\s/);
    const invented = sentence => isInvented(sentence, known, factLines, firstPersonOnly);
    const blocks = text.split(/(```[\s\S]*?(?:```|$))/);
    let out = '';
    let bold = false; // inside **...** in the text kept so far
    let emptyBold = false; // the bold was opened by a removed sentence and has no text yet
    blocks.forEach((block, index) => {
        if (index % 2) return void (out += block);
        const sentences = block.split(/(?<=[.!?]["”)*]{0,3}\s)|(?<=\n)/);
        if (streaming && index === blocks.length - 1 && !/[.!?]["”)*]{0,3}\s$|\n$/.test(block)) sentences.pop();
        for (const original of sentences) {
            let sentence = original;
            if (invented(sentence) && FIRST_PERSON.test(sentence)) {
                const shorter = sentence.replace(OUTCOME_TAIL, '');
                if (contentWords(shorter).length >= 3 && !invented(shorter)) sentence = shorter;
            }
            const flipsBold = sentence.split('**').length % 2 === 0;
            if (!invented(sentence)) {
                out += sentence;
                if (flipsBold) bold = !bold;
                if (sentence.trim()) emptyBold = false;
                continue;
            }
            // Keep bold text balanced when its opening or closing mark was in the removed sentence
            if (flipsBold && bold) out = emptyBold ? out.slice(0, -2) : `${out.trimEnd()}** `;
            else if (flipsBold) out += '**';
            if (flipsBold) {
                emptyBold = !bold;
                bold = !bold;
            }
            if (sentence.endsWith('\n')) out += '\n';
        }
    });
    return out.trim();
}

// Verbs that claim an outcome. With these a sentence needs support even when it has no number ("cut fraud dramatically")
const OUTCOME =
    /\b(reduc(?:ed|ing)|cut(?:ting)?|increas(?:ed|ing)|improv(?:ed|ing)|sav(?:ed|ing)|grew|boost(?:ed|ing)|lower(?:ed|ing)|decreas(?:ed|ing)|halv(?:ed|ing)|doubl(?:ed|ing))\b/i;
// "..., which cut alerts by half" / "... and reduced alerts": the invented tail of a sentence that may be true without it
const OUTCOME_TAIL = new RegExp(
    `,?\\s+(?:(?:which|and|that|thereby|while)\\s+(?:(?!\\b(?:which|and|that)\\b)[^,.!?])*?)?${OUTCOME.source}[^.!?*]*`,
    'i'
);

const contentWords = text => normalize(text).match(/\p{L}{4,}/gu) || [];

/** True when one line of the facts tells of an outcome for the same thing. */
function outcomeSupported(sentence, factLines) {
    const object = contentWords(sentence.slice(sentence.search(OUTCOME)).replace(OUTCOME, '')).slice(0, 4);
    if (!object.length) return true;
    return factLines.some(line => OUTCOME.test(line) && object.filter(word => line.includes(word)).length * 2 >= object.length);
}

function isInvented(sentence, known, factLines, firstPersonOnly) {
    // List markers ("1. ") are not claims
    const body = sentence.replace(/^\s*\d+[.)]\s/, '');
    const personal = FIRST_PERSON.test(body);
    if (firstPersonOnly && !personal) return false;
    // "That lowered the workload" continues a claim about the user
    const outcomeClaim = personal || /^\W*(that|this|it|which)\b/i.test(body);
    if (outcomeClaim && !IDEA.test(body) && !body.includes('?') && OUTCOME.test(body) && !outcomeSupported(body, factLines)) return true;
    const numbers = numbersIn(body).filter(n => n.length > 1 && !known.has(n)); // "2 teams" is too common to judge
    if (!numbers.length) return false;
    if (RESULT.test(body)) return !IDEA.test(body) || numbers.some(n => !/^\d+$/.test(n));
    return personal && !IDEA.test(body);
}

module.exports = { unsupportedClaims, removeInventedClaims };
