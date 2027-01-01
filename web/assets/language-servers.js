const LANGUAGE_SERVER = new Map([
    ["lua", new URL("https://klee-books.github.io/lua-server/")],
    ["ml", new URL("https://klee-books.github.io/ocaml-server/")],
    ["php", new URL("https://klee-books.github.io/php-server/")],
    ["pf", new URL("https://pf-lang.github.io/pipefish/klee/")],
    ["py", new URL("https://klee-books.github.io/python-server/")],
    ["rb", new URL("https://klee-books.github.io/ruby-server/")],
    ["scm", new URL("https://klee-books.github.io/scheme-server/")],
]);

const loadedServers = new Map();

async function loadLanguageServer(language) {
    const directory = LANGUAGE_SERVER.get(language);

    if (!directory) {
        throw new Error(
            `No language server is registered for language "${language}"`
        );
    }

    if (!loadedServers.has(language)) {
        const loading = import(
            new URL("klee-server.js", directory).href
        );

        loadedServers.set(language, loading);

        loading.catch(() => {
            loadedServers.delete(language);
        });
    }

    return loadedServers.get(language);
}

export async function initializeLanguageService(
    language,
    filepath,
    vfs
) {
    if (!language) {
        throw new Error("No language specified");
    }

    const server = await loadLanguageServer(language);

    if (typeof server.initialize !== "function") {
        throw new Error(
            `Language server "${language}" does not export initialize()`
        );
    }

    return server.initialize(filepath, vfs);
}

export function hasLanguageServer(extension) {
    return LANGUAGE_SERVER.has(extension.slice(1));
}

export async function getLanguageHighlighter(extension) {
    const language = extension.slice(1);

    const service = await initializeLanguageService(
        language,
        "",
        null
    );

    return service.highlight;
}