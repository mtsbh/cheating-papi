// Names and terms that speech-to-text should expect in this call. Without them "withdrawal" becomes
// "world war" and "Yasen" becomes "Yesson".

const MAX_PROMPT_CHARS = 480; // Whisper reads at most 224 tokens, and unusual names take many of them

const COMMON =
    /^(I|I'm|I've|I'd|A|An|The|He|She|It|We|You|They|My|His|Her|Your|Our|If|In|On|At|To|Of|Or|And|But|For|Not|No|Yes|Never|Always|When|What|Who|How|Why|Where|Say|Ask|Use|Do|Max|First|Then|This|That|These|There|Give|Keep|Only|About|Context|Goal|Me|Name|Role|Company|Job|Tell|Avoid|Be|Is|Are|With|From|By|As)$/;

/** Names found without any AI: words with a capital letter that is not only there because a sentence starts. */
function namesFrom(text) {
    const counts = new Map();
    const lowercase = new Set(String(text || '').match(/(?<![\p{L}\p{N}])\p{Ll}+(?![\p{L}\p{N}])/gu));
    for (const line of String(text || '').split(/\n/)) {
        if (/^\s*#/.test(line)) continue; // headings
        for (const match of line.matchAll(/[\p{L}\p{N}][\p{L}\p{N}.+#'’-]*[\p{L}\p{N}+#]/gu)) {
            const word = match[0].replace(/['’]s$/, '');
            const startsSentence = /(^|[.!?:]\s+|[-*•"“(]\s*)$/.test(line.slice(0, match.index));
            const isName = /^\p{Lu}/u.test(word) && !startsSentence;
            const isMixed = /\p{Ll}\p{Lu}|\p{Lu}{2}/u.test(word); // KYC, LazyBet.com, SaaS
            if (word.length > 24 || COMMON.test(word) || !(isName || isMixed)) continue;
            // "NOT" and "FRAUD" are only emphasis when the same word is also written normally
            if (word === word.toUpperCase() && lowercase.has(word.toLowerCase())) continue;
            counts.set(word, (counts.get(word) || 0) + 1);
        }
    }
    return [...counts].sort((a, b) => b[1] - a[1]).map(([word]) => word);
}

/** The text sent along with the audio: as many terms as fit. */
function speechPrompt(terms) {
    const seen = new Set();
    let prompt = '';
    for (const raw of terms) {
        const term = String(raw).replace(/\s+/g, ' ').trim();
        if (!term || term.length > 40 || seen.has(term.toLowerCase())) continue;
        if (prompt.length + term.length + 3 > MAX_PROMPT_CHARS) break;
        seen.add(term.toLowerCase());
        prompt += (prompt ? ', ' : '') + term;
    }
    return prompt && prompt + '.';
}

const plain = text => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).join(' ');

/** On noise Whisper sometimes returns the prompt itself instead of speech. */
function isPromptEcho(text, prompt) {
    const words = plain(text);
    return !!prompt && words.split(' ').length >= 4 && ` ${plain(prompt)} `.includes(` ${words} `);
}

/** chat(messages) returns the model's text. */
async function termsFromAi(chat, context) {
    const raw = await chat([
        {
            role: 'user',
            content: `A live call is about to be transcribed. From the notes below, list up to 40 names and terms that are likely to be spoken and that speech recognition could mishear: people, companies, products, abbreviations, and the usual words of this field even if the notes do not contain them. Most important first. Use the language of the call. Reply with a JSON array of strings only.\n\nNotes:\n${context.slice(0, 8000)}`,
        },
    ]);
    const list = JSON.parse(raw.slice(raw.indexOf('['), raw.lastIndexOf(']') + 1));
    return list.filter(term => typeof term === 'string').slice(0, 40);
}

module.exports = { namesFrom, speechPrompt, isPromptEcho, termsFromAi };
