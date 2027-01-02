import { attachEdgeToggle } from "./assets/edge-toggle.js";
import { renderMermaid } from "./assets/mermaid.js";
import { loadRenderer } from "./assets/renderer-wasm.js";

const stylesheet = new URL(
    "./assets/klee-example.css",
    import.meta.url
).href;

const MARKDOWN_ICON = `
    <svg viewBox="0 0 24 24"
         xmlns="http://www.w3.org/2000/svg"
         aria-hidden="true">
        <path
            fill="currentColor"
            stroke="none"
            d="M22.269 19.385H1.731A1.731 1.731 0 0 1 0 17.654V6.346a1.731 1.731 0 0 1 1.731-1.731h20.538A1.731 1.731 0 0 1 24 6.346v11.308a1.731 1.731 0 0 1-1.731 1.731zM5.077 16.5v-5.077l2.538 3.173 2.539-3.173V16.5h2.538V7.5h-2.538l-2.539 3.173L5.077 7.5H2.538v9h2.539zm13.846 0 3.173-4.038h-2.538V7.5h-2.539v4.962h-2.538L17.654 16.5h1.269z"
        />
    </svg>
`;

const HTML_ICON = `
    <svg viewBox="0 0 24 24"
         fill="none"
         stroke="currentColor"
         stroke-width="2"
         stroke-linecap="round"
         stroke-linejoin="round"
         aria-hidden="true">
        <path d="m8 6-6 6 6 6"/>
        <path d="m16 6 6 6-6 6"/>
        <path d="m14 4-4 16"/>
    </svg>
`;

const TOGGLE_SETTINGS = {
    size: 21,
    overlap: 11,
    inset: 11,
    viewportOffset: 8,
    editIcon: MARKDOWN_ICON,
    previewIcon: HTML_ICON
};

function loadStylesheet() {
    if (
        document.querySelector(
            `link[href="${stylesheet}"]`
        )
    ) {
        return;
    }

    const link = document.createElement("link");

    link.rel = "stylesheet";
    link.href = stylesheet;

    document.head.appendChild(link);
}

class KleeExample extends HTMLElement {
    constructor() {
        super();

        this.markdown = null;
        this.showingMarkdown = false;
        this.detachToggle = null;
    }

    async connectedCallback() {
        if (this.markdown === null) {
            this.markdown = this.textContent;
        }

        await this.renderExample();
    }

    async renderExample() {
        loadStylesheet();

        if (this.detachToggle) {
            this.detachToggle();
            this.detachToggle = null;
        }

        this.showingMarkdown = false;

        const renderer = await loadRenderer();

        const rendered = document.createElement("div");

        rendered.className = "klee-example-rendered";
        rendered.innerHTML =
            renderer.renderMarkdown(this.markdown);

        const source = document.createElement("pre");

        source.className = "klee-example-markdown";
        source.textContent = this.markdown;
        source.hidden = true;

        const toggle = document.createElement("button");

        toggle.type = "button";

        const edgeToggle = attachEdgeToggle(
            this,
            toggle,
            TOGGLE_SETTINGS
        );

        this.detachToggle = () => edgeToggle.detach();

        toggle.addEventListener("click", () => {
            this.showingMarkdown = !this.showingMarkdown;

            rendered.hidden = this.showingMarkdown;
            source.hidden = !this.showingMarkdown;

            edgeToggle.setMode(this.showingMarkdown);
        });

        this.replaceChildren(
            rendered,
            source,
            toggle
        );

        await renderMermaid(rendered);

        edgeToggle.setMode(false);
    }

    disconnectedCallback() {
        if (this.detachToggle) {
            this.detachToggle();
            this.detachToggle = null;
        }
    }
}

customElements.define("klee-example", KleeExample);