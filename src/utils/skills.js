// Skills: reusable instruction sets invoked from the overlay chat with /name.
// Stored locally; SKILL.md files (YAML frontmatter name/description + body) can be imported.

const fs = require('fs');
const path = require('path');
const { ipcMain, dialog, BrowserWindow } = require('electron');

// Dialogs belong to the app window, not a popped-out notes window or a hidden PDF window
const appWindow = () => BrowserWindow.getAllWindows().find(w => !w.isDestroyed() && w.webContents.getURL().startsWith('file:')) || null;
const { getConfigDir } = require('../storage');

const BUILTIN_SKILLS = [
    {
        name: 'humanize',
        description: 'Rewrite text so it sounds like a real person, not an AI',
        instructions:
            'Rewrite the text so it sounds natural and human when spoken. Remove AI tells: no "Certainly", "Great question", "delve", "leverage", "In conclusion", no em-dash chains, no lists unless needed. Use plain words, contractions and varied sentence length. Keep the meaning and facts.',
        builtIn: true,
    },
    {
        name: 'star',
        description: 'Turn an answer into a STAR story (Situation, Task, Action, Result)',
        instructions: 'Restructure the answer as a short STAR story with a measurable result. Max 120 words, spoken style.',
        builtIn: true,
    },
    {
        name: 'eli5',
        description: 'Explain like I am five',
        instructions: 'Explain the topic in very simple words with one everyday analogy. Max 80 words.',
        builtIn: true,
    },
    {
        name: 'pitch',
        description: 'Tell me about yourself: a 30-60 second pitch for this job',
        instructions:
            'Write my spoken answer to "Tell me about yourself" for this job. Use only About me, the CV for this job and the job instructions. Present, past, future: who I am now and my strongest fit for this role, two concrete results with numbers from my CV, why I want this job. 90-140 words, first person, no list. Never invent experience.',
        builtIn: true,
    },
    {
        name: 'ask',
        description: '3 smart questions to ask the interviewer',
        instructions:
            'Give me 3 short questions to ask the interviewer at the end, based on the job instructions and what was said in this call. One about the role and success in the first 90 days, one about the team or how work is done, one about the company or product. Nothing about salary or holidays. One line each.',
        builtIn: true,
    },
    {
        name: 'stuck',
        description: "When I don't know: an honest bridge, then what I do know",
        instructions:
            "I don't know the full answer to the question. Write what I say: one honest sentence that I haven't done exactly that, then the closest real experience from my CV or About me, then how I would approach or learn it, step by step. 60-90 words, calm and confident. Never pretend I did something I didn't.",
        builtIn: true,
    },
    {
        name: 'rubric',
        description: 'AI annotation: rate a response against a guideline or rubric',
        instructions:
            'Rate the AI response or task in the request (or on screen) against the guideline or rubric given. Start with the verdict in bold (score or pass/fail, or the better response for a comparison). Then 2-4 reasons, each tied to a named rubric point: accuracy, instruction following, helpfulness, safety, style. Name the most serious issue first. End with "Confidence: high/medium/low" and one line on what would change the verdict.',
        builtIn: true,
    },
    {
        name: 'salary',
        description: 'Answer a salary or pay question',
        instructions:
            'Write my answer to the salary question. If Formalities in About me or the job instructions give my expected range, use it: give the range, anchored slightly high, and say it depends on the full package. If no range is given, ask politely for their budget range for the role first and say I am flexible for the right fit. 40-70 words. Never invent a number.',
        builtIn: true,
    },
    {
        name: 'weakness',
        description: 'Answer "what is your weakness" honestly',
        instructions:
            'Write my answer to "What is your biggest weakness?". Pick a real, non-critical weakness that fits my CV or About me (not one the job needs most), give a short real example, then what I do about it now and the result. 60-90 words, honest, no fake weaknesses like "I work too hard".',
        builtIn: true,
    },
    {
        name: 'code',
        description: 'Explain a coding solution out loud',
        instructions:
            'For the coding problem in the request or on screen, give what I say out loud: 1) the idea in one sentence, 2) the steps, 3) time and space complexity, 4) two edge cases. Then the code in one short block in the language shown or asked. Keep the spoken part under 80 words.',
        builtIn: true,
    },
    {
        name: 'whyus',
        description: 'Why this company or this role',
        instructions:
            'Write my answer to "Why do you want to work here?" or "Why this role?". Use the job instructions and job description: one specific thing about the company or product, how my real experience fits what they need, and what I want to learn or build there. 60-90 words, first person, specific not generic.',
        builtIn: true,
    },
    {
        name: 'close',
        description: 'A short closing statement at the end of the interview',
        instructions:
            'Write a short closing I say at the end of the interview: thank them, sum up in one sentence why I fit this role with one real result from my CV, say I am interested, and ask about the next steps. 40-60 words, warm and confident.',
        builtIn: true,
    },
];

function skillsPath() {
    return path.join(getConfigDir(), 'skills.json');
}

function readCustom() {
    try {
        return JSON.parse(fs.readFileSync(skillsPath(), 'utf8')).skills || [];
    } catch {
        return [];
    }
}

function writeCustom(skills) {
    fs.mkdirSync(path.dirname(skillsPath()), { recursive: true });
    fs.writeFileSync(skillsPath(), JSON.stringify({ skills }, null, 2), 'utf8');
}

function slug(name) {
    return String(name)
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40);
}

function listSkills() {
    const custom = readCustom();
    const customNames = new Set(custom.map(s => s.name));
    return [...BUILTIN_SKILLS.filter(s => !customNames.has(s.name)), ...custom];
}

function getSkill(name) {
    return listSkills().find(s => s.name === slug(name)) || null;
}

function parseSkillMarkdown(text, fallbackName) {
    const match = /^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/.exec(text.replace(/\r\n/g, '\n'));
    const meta = {};
    let body = text;
    if (match) {
        body = match[2];
        for (const line of match[1].split('\n')) {
            const kv = /^(\w+):\s*(.*)$/.exec(line.trim());
            if (kv) meta[kv[1].toLowerCase()] = kv[2].replace(/^["']|["']$/g, '');
        }
    }
    const name = slug(meta.name || fallbackName);
    if (!name || !body.trim()) throw new Error('A skill needs a name and instructions');
    return { name, description: (meta.description || '').slice(0, 200), instructions: body.trim().slice(0, 12000) };
}

function saveSkill(skill) {
    const name = slug(skill.name);
    if (!name || !skill.instructions?.trim()) throw new Error('Name and instructions are required');
    const entry = {
        name,
        description: String(skill.description || '').slice(0, 200),
        instructions: String(skill.instructions).trim().slice(0, 12000),
    };
    const skills = readCustom().filter(s => s.name !== name);
    skills.push(entry);
    writeCustom(skills);
    return entry;
}

function setupSkillsIpcHandlers() {
    ipcMain.handle('skills:list', async () => ({ success: true, data: listSkills() }));

    ipcMain.handle('skills:save', async (event, skill) => {
        try {
            return { success: true, data: saveSkill(skill || {}) };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('skills:delete', async (event, name) => {
        writeCustom(readCustom().filter(s => s.name !== slug(name)));
        return { success: true };
    });

    ipcMain.handle('skills:import', async () => {
        const result = await dialog.showOpenDialog(appWindow(), {
            title: 'Import SKILL.md',
            properties: ['openFile', 'multiSelections'],
            filters: [{ name: 'Skill', extensions: ['md', 'markdown', 'txt'] }],
        });
        if (result.canceled) return { success: true, data: [] };
        const added = [];
        const errors = [];
        for (const file of result.filePaths) {
            try {
                const fallback =
                    path.basename(file).toLowerCase() === 'skill.md' ? path.basename(path.dirname(file)) : path.basename(file, path.extname(file));
                added.push(saveSkill(parseSkillMarkdown(fs.readFileSync(file, 'utf8'), fallback)));
            } catch (error) {
                errors.push(`${path.basename(file)}: ${error.message}`);
            }
        }
        return { success: true, data: added, errors };
    });
}

module.exports = { listSkills, getSkill, parseSkillMarkdown, setupSkillsIpcHandlers };
