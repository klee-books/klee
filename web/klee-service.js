import { setFlags } from "./assets/flags.js";
import { loadRenderer } from "./assets/renderer-wasm.js";
import { initializeLanguageService } from "./assets/language-servers.js";

// Original file contents, shared by all services using the same VFS.
const originalFiles = new WeakMap();

const generatedFiles = new WeakMap();

let mainFileCounter = 0;

export function resetMainFileCounter() {
    mainFileCounter = 0;
}

class KleeService extends HTMLElement {
    constructor() {
        super();

        this.source = null;
        this.service = null;
        this.filepath = "";
        this.multilineInput = false;
        this.sourceSnapshot = null;

        this.fileExtractor = async (path, filename) => {
            const url = new URL(
                filename,
                new URL(
                    path,
                    new URL("book/", document.baseURI)
                )
            );

            const response = await fetch(url, {
                cache: "no-store"
            });

            if (!response.ok) {
                throw new Error(
                    `Unable to load ${url}: ` +
                    `${response.status} ${response.statusText}`
                );
            }

            return new Uint8Array(await response.arrayBuffer());
        };
    }

    get language() {
        const language = this.getAttribute("language");

        if (!language) {
            throw new Error(
                "No language specified for klee-service"
            );
        }

        return language;
    }

    async initialize(source, flags) {
        this.initialization = (async () => {
            setFlags(this, flags);
            this.source = source;
        })();

        return this.initialization;
    }

    async build(fileExtractor, vfs) {
        this.renderer = await loadRenderer();
        await this.initialization;

        if (fileExtractor) {
            this.fileExtractor = fileExtractor;
        }

        this.vfs = vfs;

        return await this.compile(this.source);
    }

    getFilepath() {
        return this.flags?.["service-name"] ?? this.filepath;
    }

    async compile(source) {
        if (!this.vfs) {
            throw new Error("No VFS was supplied to the service");
        }

        let files;

        const lines = source.replace(/\r\n/g, "\n").split("\n");

        if (lines[0].trim().startsWith("./")) {
            files = await this.loadDirectory(lines);
        } else {
            files = [
                {
                    path: this.allocateMainFilename(),
                    data: new TextEncoder().encode(source)
                }
            ];
        }

        this.filepath = "";

        for (const file of files) {
            if (
                !this.filepath && file.path.endsWith(`.${this.language}`)
            ) {
                this.filepath = file.path;
            }

            this.rememberOriginalFile(file.path, file.data);

            const generated = generatedFiles.get(this.vfs);

            if (
                !this.vfs.fileExists(file.path) ||
                generated?.has(this.vfs.normalize(file.path))
            ) {
                const slash = file.path.lastIndexOf("/");

                if (slash !== -1) {
                    this.vfs.createDirectory(file.path.slice(0, slash));
                }

                this.vfs.writeFile(file.path, file.data);
            }
        }

        if (!this.filepath) {
            throw new Error("No source file was found");
        }

        this.service = await initializeLanguageService(
            this.language,
            this.filepath,
            this.vfs
        );

        if (this.service.initializationError) {
            throw new Error(this.service.initializationError);
        }

        this.sourceSnapshot = this.getSourceSnapshot();

        this.source = source;
        return this.service;
    }

    getSourceSnapshot() {
        const snapshot = new Map();

        for (const path of this.vfs.getFilenames(".", true)) {
            if (!path.endsWith(`.${this.language}`)) {
                continue;
            }

            const normalized = this.vfs.normalize(path);

            snapshot.set(
                normalized,
                new Uint8Array(this.vfs.readFile(normalized))
            );
        }

        return snapshot;
    }

    hasSourceChanges(current) {
        if (!this.sourceSnapshot) {
            return true;
        }

        const previous = this.sourceSnapshot;

        if (current.size !== previous.size) {
            return true;
        }

        for (const [path, data] of current) {
            const original = previous.get(path);

            if (!original || original.length !== data.length) {
                return true;
            }

            for (let i = 0; i < data.length; i++) {
                if (data[i] !== original[i]) {
                    return true;
                }
            }
        }

        return false;
    }

    async reinitializeIfStale() {
        const current = this.getSourceSnapshot();

        if (!this.hasSourceChanges(current)) {
            return "";
        }

        this.service = await initializeLanguageService(
            this.language,
            this.filepath,
            this.vfs
        );

        if (this.service.initializationError) {
            throw new Error(this.service.initializationError);
        }

        this.sourceSnapshot = this.getSourceSnapshot();

        return await this.compileMain();
    }

    async updateErrorReport(errorReport) {
        if (!Array.isArray(errorReport)) {
            this.compileTimeErrors = [];
            return;
        }

        this.compileTimeErrors = errorReport.map((error, index) => {
            let location = "";

            if (error.sourceFile === null) {
                if (
                    this.multilineInput &&
                    error.startLine !== null
                ) {
                    location = ` at line <Y>${error.startLine}<0>`;

                    if (error.startPosition !== null) {
                        location += `:${error.startPosition}`;
                    }

                    if (
                        error.endLine !== null &&
                        error.endLine !== error.startLine
                    ) {
                        location += `-<Y>${error.endLine}<0>`;

                        if (error.endPosition !== null) {
                            location += `:${error.endPosition}`;
                        }
                    } else if (error.endPosition !== null) {
                        location += `-${error.endPosition}`;
                    }

                    location += " of TUI input.";
                }
            } else if (error.startLine !== null) {
                location = ` at line <Y>${error.startLine}<0>`;

                if (error.startPosition !== null) {
                    location += `:${error.startPosition}`;
                }

                if (
                    error.endLine !== null &&
                    error.endLine !== error.startLine
                ) {
                    location += `-<Y>${error.endLine}<0>`;

                    if (error.endPosition !== null) {
                        location += `:${error.endPosition}`;
                    }
                } else if (error.endPosition !== null) {
                    location += `-${error.endPosition}`;
                }

                location += ` of <C>"${error.sourceFile}"<0>.`;
            }

            // Escape HTML-sensitive characters in the message before Markdown rendering.
            const message = String(error.message)
                .replaceAll("&", "&amp;")
                .replaceAll("<", "&lt;")
                .replaceAll(">", "&gt;");

            const punctuation = location ? "" : ".";

            const displayHtml = this.renderer.renderMarkdown(
                `[${index}] <R>Error:<0> ${message}${punctuation}${location}`
            );

            const explanationHtml = this.renderer.renderMarkdown(
                error.explanation
            );

            return {
                ...error,
                index,
                explanationHtml,
                displayHtml
            };
        });
    }

    async getErrorReport() {
        return this.compileTimeErrors;
    }

    async loadDirectory(lines) {
        const base = lines[0].trim();
        const entries = this.parseDirectory(lines.slice(1));
        const files = [];

        for (const path of entries) {
            const data = await this.fileExtractor(base, path);

            files.push({
                path,
                data
            });
        }

        return files;
    }

    async compileMain() {
        if (!this.service) {
            throw new Error("Service has not been initialized");
        }

        return this.handleResult(this.service.initializationResult);
    }

    parseDirectory(lines) {
        const entries = [];
        const stack = [];

        for (const line of lines) {
            if (!line.trim()) {
                continue;
            }

            const match = line.match(/^(\s*)(.*)$/);
            const indent = match[1].replace(/\t/g, "    ").length;
            const name = match[2].trim();

            while (
                stack.length > 0 &&
                indent <= stack[stack.length - 1].indent
            ) {
                stack.pop();
            }

            const path =
                stack.length > 0
                    ? stack[stack.length - 1].path + name
                    : name;

            if (name.endsWith("/")) {
                stack.push({
                    indent,
                    path
                });
            } else {
                entries.push(path);
            }
        }

        return entries;
    }

    async handleResult(response) {
        await this.updateErrorReport(response.errorReport);
        return response.result;
    }

    async do(line) {
        if (!this.service) {
            throw new Error("Service has not been initialized");
        }

        const initializationOutput = await this.reinitializeIfStale();

        this.multilineInput = line.includes("\n");

        const response = await this.service.do(line);
        const result = await this.handleResult(response);

        return [
            initializationOutput,
            result
        ].filter(Boolean).join("\n");
    }

    async highlight(source) {
        if (!this.service) {
            throw new Error("Service has not been initialized");
        }

        return this.service.highlight(source);
    }

    rememberOriginalFile(path, initialData) {
        let originals = originalFiles.get(this.vfs);

        if (!originals) {
            originals = new Map();
            originalFiles.set(this.vfs, originals);
        }

        const normalized = this.vfs.normalize(path);

        if (!originals.has(normalized)) {
            originals.set(
                normalized,
                this.vfs.fileExists(normalized)
                    ? this.vfs.readFile(normalized)
                    : new Uint8Array(initialData)
            );
        }
    }

    revertFile(path) {
        const normalized = this.vfs.normalize(path);
        const originals = originalFiles.get(this.vfs);

        if (!originals) {
            throw new Error(
                `no original version exists for ${normalized}`
            );
        }

        // Revert an individual file.
        if (originals.has(normalized)) {
            const original = originals.get(normalized);

            if (original === null) {
                if (this.vfs.fileExists(normalized)) {
                    this.vfs.deleteFile(normalized);
                }
            } else {
                this.vfs.writeFile(normalized, original);
            }

            return;
        }

        if (this.vfs.fileExists(normalized)) {
            throw new Error(
                `no original version exists for ${normalized}`
            );
        }

        // Revert a folder: remove its current files first.
        let currentFiles = [];

        try {
            currentFiles = this.vfs.getFilenames(normalized, true);
        } catch {
            // Go's old implementation ignored GetFilenames errors here.
        }

        for (const file of currentFiles) {
            this.vfs.deleteFile(file);
        }

        // Restore every original file belonging to this folder.
        for (const [file, original] of originals) {
            const belongs = normalized === "." ||
                file === normalized ||
                file.startsWith(`${normalized}/`);

            if (belongs) {
                this.vfs.writeFile(file, original);
            }
        }
    }

    // When generating services from code, we create source files main-0.uvw, main-1.xyz
    // etc so that they exist in the file system like everything else.
    allocateMainFilename() {
        let generated = generatedFiles.get(this.vfs);

        if (!generated) {
            generated = new Set();
            generatedFiles.set(this.vfs, generated);
        }

        while (true) {
            const number = mainFileCounter++;
            const prefix = `main-${number}.`;

            const collision = this.vfs
                .getFilenames(".", true)
                .some(path => {
                    if (!path.startsWith(prefix)) {
                        return false;
                    }

                    return !generated.has(this.vfs.normalize(path));
                });

            if (!collision) {
                const filename = `main-${number}.${this.language}`;
                generated.add(this.vfs.normalize(filename));
                return filename;
            }
        }
    }
}

customElements.define(
    "klee-service",
    KleeService
);