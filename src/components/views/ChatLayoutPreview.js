import { css, html, LitElement } from '../../assets/lit-core-2.7.4.min.js';
import { AssistantView } from './AssistantView.js';

// Sample chat drawn with the overlay's own layout code, so the preview matches the real thing
const SAMPLE = [
    {
        id: 'pv1',
        kind: 'speech',
        state: 'answered',
        question: 'How would you find duplicates in a large list?',
        answer: "**Use a hash set.** Walk the list once and keep the values you've seen. Anything already in the set is a duplicate.",
    },
    { id: 'pv2', kind: 'typed', state: 'answered', question: "What's the time complexity?", answer: '**O(n) time, O(n) memory.**' },
    {
        id: 'pv3',
        kind: 'vision',
        state: 'answered',
        question: 'Two Sum, LeetCode #1',
        answer: 'Keep a map of value → index. For each number, check if target minus it is already in the map.',
    },
];

export class ChatLayoutPreview extends LitElement {
    static properties = { layout: { type: String } };

    static styles = [
        AssistantView.styles,
        css`
            :host {
                display: block;
            }
            .response-container.chat {
                height: auto;
                max-height: 460px;
                overflow-y: auto;
                border: 1px solid var(--border, rgba(255, 255, 255, 0.1));
                border-radius: 10px;
                background: rgba(0, 0, 0, 0.25);
                font-size: 14px;
            }
        `,
    ];

    constructor() {
        super();
        this.layout = 'cards';
    }

    _html() {
        const view = Object.create(AssistantView.prototype);
        // Plain values in place of the overlay's reactive properties
        Object.defineProperties(view, {
            _requests: { value: SAMPLE },
            _openEarlier: { value: new Set() },
            _chatStyle: { value: this.layout || 'cards' },
        });
        return view._chatHtml();
    }

    render() {
        return html`<div class="response-container chat"></div>`;
    }

    updated() {
        const box = this.renderRoot.querySelector('.response-container');
        if (box) box.innerHTML = this._html();
    }
}

customElements.define('chat-layout-preview', ChatLayoutPreview);
