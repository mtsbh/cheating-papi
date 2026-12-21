<img src="docs/images/icon.png" alt="Cheating Papi icon" width="96" />

# Cheating Papi

A real-time AI assistant for interviews, calls and meetings. It listens to the call and to your microphone, reads your screen when you want it to, and shows short answers in an always-on-top overlay.

Cheating Papi is a fork of [Cheating Daddy](https://github.com/sohzm/cheating-daddy) by sohzm. The original uses Gemini Live. This fork adds a faster engine that works with free AI providers, your CVs and job instructions, notes after each call, new chat layouts and a redesigned interface. The sections below describe this fork.

> [!NOTE]
> Built and tested on Windows. macOS and Linux code from the original is still here, but this fork has not been tested on them.

## What it does

- **Answers while you talk.** It hears the other side (system audio, shown as "Them") and you (microphone, "You") on separate channels, turns speech into text, spots questions and answers them one by one.
- **Reads your screen.** Take a screenshot or select a region, or turn on **Monitor screen** in the overlay: it checks the screen every 15 s to 5 min and answers only when it sees a question or task. This works even when nobody is speaking.
- **Uses your own material.** **About me** holds what is true for every call. Your CV files are added there, and each CV can have its own highlights. Each saved **Job Instructions** set keeps its own CV, profile, language and Honest / Confident mode, and loading a set switches all of them.
- **Stays honest.** Answers are grounded in your CV and About me. Words that are not in your material are flagged with "Not in your CV" so you can check them before you say them.
- **Takes notes.** After a session you get notes in the profile's format, the transcript, the answers and the screen answers. You can edit, regenerate, tag, pin, export (Markdown, text, JSON, PDF, email) and ask questions over past sessions. Stories you told in a call can be added to About me.
- **Prepares you.** Rehearse questions, get a role insight from a job ad, research a company, and let the AI write job instructions from a job ad.

## Engines

Pick one on the Home page.

| Engine                   | What it uses                                                                                                                                                                                                                                   |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Fast mode** (default)  | Speech-to-text and answers from the AI provider you choose: Groq, Cerebras, OpenRouter, Google Gemini API, Mistral, OpenAI, Anthropic Claude, Ollama (local), Deepgram (speech only) or any OpenAI-compatible server. Several have free tiers. |
| **Local AI**             | Whisper and a llama.cpp model downloaded and run on this computer.                                                                                                                                                                             |
| **Gemini Live (legacy)** | The original engine, with a Gemini API key.                                                                                                                                                                                                    |

## Profiles

Job Interview, Coding Interview, System Design Interview, Looking for Work, Salary & Offer Negotiation, Sales Call, Recruiting (I interview), Business Meeting, Team Meeting, Presentation, Negotiation, Lecture, Seminar (answers from my files only), Call Center / Support, Exam Assistant and **AI Annotation / Data Labeling** (rater and AI-trainer interviews, and guideline-based tasks: verdict first, reasons tied to the guideline, then a confidence line).

You can also add your own modes and **skills**: reusable instructions you run from the overlay chat with `/name`. Skills can be imported from `SKILL.md` files. Built in:

| Skill       | What it does                                                                   |
| ----------- | ------------------------------------------------------------------------------ |
| `/pitch`    | "Tell me about yourself" in 30-60 seconds, from About me and the job's CV      |
| `/ask`      | 3 smart questions to ask the interviewer at the end                            |
| `/stuck`    | When you don't know: an honest bridge, then your closest real experience       |
| `/whyus`    | Why this company or role, specific to the job                                  |
| `/salary`   | Answers a pay question from your Formalities range, or asks for theirs         |
| `/weakness` | A real, non-critical weakness with what you do about it                        |
| `/star`     | Turns an answer into a STAR story                                              |
| `/code`     | Explains a coding solution out loud: idea, steps, complexity, edge cases, code |
| `/rubric`   | AI annotation: rates a response against a rubric, verdict first                |
| `/close`    | A short closing statement and a question about next steps                      |
| `/humanize` | Rewrites text so it sounds like a person                                       |
| `/eli5`     | Explains a topic very simply                                                   |

## Main window

<img src="docs/images/menu.png" alt="Sidebar menu: grey icons, the open page in its own colour" width="200" />

- **Home:** pick the engine, the saved call setup and the profile, then start.
- **Job Instructions:** one saved set per job: instructions, CV, profile, language and mode.
- **About me & Prep:** your general facts, CV files with highlights per CV, Rehearse, Role insight and Company research.
- **Modes & Skills:** built-in and your own modes, and skills.
- **Notes:** past sessions with notes, transcript and answers.
- **Settings:** audio, language, appearance and chat layout, window and shortcuts.

## Overlay

The overlay buttons are grouped and colour-coded:

- **Answer:** answer now.
- **Rewrite:** Shorter, Longer, Simpler, Follow-ups and Translate.
- **Screen:** Region screenshot and Monitor screen.
- **Voice:** Ask by voice and Pause.
- **Views:** Chat or Single, Requests, Actions and Notepad.

In the Chat view each speaker keeps one colour: the interviewer is amber, you are blue, the screen is teal and the AI is purple. Choose one of four chat layouts in **Settings → Appearance → Chat layout**. The preview below it shows the layout you pick.

| Cards                                       | Messenger                                                       |
| ------------------------------------------- | --------------------------------------------------------------- |
| ![Cards layout](docs/images/chat-cards.png) | ![Messenger layout](docs/images/chat-messenger.png)             |
| Each question and its answer in one card.   | Chat bubbles with avatars. Only your messages are on the right. |

| Lanes                                                          | Prompter                                                          |
| -------------------------------------------------------------- | ----------------------------------------------------------------- |
| ![Lanes layout](docs/images/chat-lanes.png)                    | ![Prompter layout](docs/images/chat-prompter.png)                 |
| Interviewer on the left, you on the right, answers full width. | The newest answer is large. Earlier ones fold into one line each. |

## Keyboard shortcuts (Windows)

All shortcuts can be changed in Settings. On macOS, Ctrl is Cmd, and moving the window uses Alt.

| Action                  | Shortcut                                |
| ----------------------- | --------------------------------------- |
| Move the window         | `Ctrl + Arrow keys`                     |
| Show or hide the window | `Ctrl + \`                              |
| Click-through on or off | `Ctrl + M`                              |
| Answer now              | `Ctrl + Alt + Enter`                    |
| Region screenshot       | `Ctrl + Shift + Enter`                  |
| Push to talk            | `Ctrl + Shift + Space`                  |
| Quick ask               | `Ctrl + Shift + K`                      |
| Previous / next answer  | `Ctrl + [` / `Ctrl + ]`                 |
| Scroll the answer       | `Ctrl + Shift + Up / Down`              |
| Window opacity          | `Ctrl + Shift + ,` / `Ctrl + Shift + .` |
| Emergency erase         | `Ctrl + Shift + E`                      |

## Privacy

- Your CVs, About me, job instructions, notes and memory are stored on this computer, in `%APPDATA%\cheating-daddy-config` on Windows.
- Text and audio are sent only to the AI provider you choose. With Local AI or Ollama they stay on this computer.
- Past sessions are searched on this computer, offline by default. They are used only when a question refers to an earlier call ("last time", "your previous interview").
- Old sessions can be deleted automatically (Settings → Delete sessions automatically).

## Run from source

```
npm install
npm start
```

Build a Windows installer with `npm run make`. The installer is written to `out/make/squirrel.windows/x64/`.

## Credits

Based on [Cheating Daddy](https://github.com/sohzm/cheating-daddy) by sohzm. See [LICENSE](LICENSE). Menu icons are [Fluent UI System Icons](https://github.com/microsoft/fluentui-system-icons) by Microsoft (MIT licence).
