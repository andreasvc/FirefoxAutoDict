const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const script = readFileSync(join(__dirname, "../autodict.js"), "utf8");
const language = (code, percentage = 100) => ({
    isReliable: true,
    languages: [{ language: code, percentage }],
});

function setup() {
    const listeners = new Map();
    const document = {
        addEventListener(name, listener) {
            assert.equal(listeners.has(name), false);
            listeners.set(name, listener);
        },
    };
    class Element {
        ownerDocument = document;
        isConnected = true;
        isContentEditable = false;
        value = "";
        parentElement = null;
        attributes = new Map();
        attributeWrites = [];

        getAttribute(name) { return this.attributes.get(name) ?? null; }
        hasAttribute(name) { return this.attributes.has(name); }
        setAttribute(name, value) {
            this.attributeWrites.push([name, value]);
            this.attributes.set(name, String(value));
        }
        removeAttribute(name) {
            this.attributeWrites.push([name, null]);
            this.attributes.delete(name);
        }
        get lang() { return this.getAttribute("lang") ?? ""; }
        set lang(value) { this.setAttribute("lang", value); }
        get spellcheck() {
            const value = this.getAttribute("spellcheck");
            return value === null ? (this.parentElement?.spellcheck ?? true) : value !== "false";
        }
        set spellcheck(value) { this.setAttribute("spellcheck", value); }
        closest(selector) {
            assert.equal(selector, "[lang]");
            return this.hasAttribute("lang") ? this : this.parentElement?.closest(selector);
        }
        matches(selector) {
            assert.equal(selector, ":disabled");
            return Boolean(this.disabled);
        }
    }
    class HTMLInputElement extends Element { type = "text"; }
    class HTMLTextAreaElement extends Element {}
    const requests = [];
    let nextTimer = 0;
    const timers = new Map();
    let removed;
    runInNewContext(script, {
        document, HTMLInputElement, HTMLTextAreaElement,
        browser: { i18n: { detectLanguage: text => new Promise((resolve, reject) => {
            requests.push({ text, resolve, reject });
        }) } },
        setTimeout(callback, milliseconds) {
            assert.equal(milliseconds, 500);
            timers.set(++nextTimer, callback);
            return nextTimer;
        },
        clearTimeout: timer => timers.delete(timer),
        MutationObserver: class {
            constructor(callback) { removed = callback; }
            observe(target, options) {
                assert.equal(target, document);
                assert.equal(options.childList && options.subtree, true);
            }
        },
    });
    function event(name, target, properties = {}) {
        if (name === "focusin") {
            document.activeElement = target;
        }
        listeners.get(name)({ target, ...properties });
    }
    function input(field, text) {
        if (field.isContentEditable) {
            field.innerText = text;
        } else {
            field.value = text;
        }
        event("input", field);
    }
    function runTimers() {
        for (const [timer, callback] of timers) {
            timers.delete(timer);
            callback();
        }
    }
    function remove(field) {
        field.isConnected = false;
        removed([{ removedNodes: [field] }]);
    }
    return {
        document, Element, input, event, timers, requests, runTimers, remove,
        textInput: () => new HTMLInputElement(),
        textarea: () => new HTMLTextAreaElement(),
    };
}

async function finish(request, result) {
    request.resolve(result);
    // The content script also attaches an error handler before awaiting detection.
    await Promise.resolve();
    await Promise.resolve();
}

test("debounces each field independently and caches unchanged text", async () => {
    const { textarea, input, event, timers, requests, runTimers } = setup();
    const first = textarea();
    const second = textarea();
    input(first, "draft");
    input(second, "another field");
    input(first, "finished draft");
    assert.equal(timers.size, 2);
    runTimers();
    assert.deepEqual(requests.map(({ text }) => text), ["another field", "finished draft"]);
    await finish(requests[0], language("en"));
    await finish(requests[1], language("nl"));
    assert.equal(second.lang, "en");
    assert.equal(first.lang, "nl");
    const writes = first.attributeWrites.length;
    event("focusin", first);
    input(first, " finished draft ");
    runTimers();
    assert.equal(requests.length, 2);
    assert.equal(first.attributeWrites.length, writes);
});

test("uses only a reliable majority and restores inheritance when empty", async () => {
    const { Element, textarea, input, requests, runTimers } = setup();
    const parent = new Element();
    parent.lang = "en-GB";
    const field = textarea();
    field.parentElement = parent;
    input(field, "English prose");
    runTimers();
    await finish(requests[0], language("en"));
    assert.equal(field.hasAttribute("lang"), false);

    input(field, "Dutch prose");
    runTimers();
    await finish(requests[1], language("nl"));
    assert.equal(field.lang, "nl");

    const uncertain = [
        { ...language("en"), isReliable: false },
        language("en", 50),
        language("un"),
        { isReliable: true, languages: [] },
    ];
    for (const [index, result] of uncertain.entries()) {
        input(field, "different text " + index);
        runTimers();
        await finish(requests[index + 2], result);
        assert.equal(field.lang, "nl");
    }

    input(field, " ");
    runTimers();
    assert.equal(field.hasAttribute("lang"), false);
    assert.equal(parent.lang, "en-GB");
});

test("ignores stale requests and retries after detection fails", async () => {
    const { textarea, input, requests, runTimers } = setup();
    const field = textarea();
    input(field, "old text");
    runTimers();
    input(field, "new text");
    runTimers();
    await finish(requests[1], language("nl"));
    await finish(requests[0], language("en"));
    assert.equal(field.lang, "nl");

    input(field, "edited again");
    runTimers();
    requests[2].reject(new Error("detection failed"));
    await Promise.resolve();
    await Promise.resolve();
    input(field, "edited again");
    runTimers();
    assert.equal(requests.length, 4);
    field.value = "scripted change";
    await finish(requests[3], language("en"));
    assert.equal(field.lang, "nl");
});

test("delegates dynamic and nested editors and cancels work when removed", async () => {
    const { Element, event, input, textarea, runTimers, timers, requests, remove } = setup();
    const host = new Element();
    host.isContentEditable = true;
    host.innerText = "nested editor";
    const child = new Element();
    child.isContentEditable = true;
    child.parentElement = host;
    event("focusin", child);
    assert.equal(timers.size, 1);
    runTimers();
    await finish(requests[0], language("nl"));
    assert.equal(host.lang, "nl");
    assert.equal(child.hasAttribute("lang"), false);
    host.innerText = "changed nested text";
    event("input", host);
    assert.equal(timers.size, 1);
    runTimers();
    const disappearing = textarea();
    input(disappearing, "pending timer");
    remove(disappearing);
    assert.equal(timers.size, 0);
    remove(host);
    await finish(requests[1], language("en"));
    assert.equal(host.lang, "nl");
    assert.equal(child.hasAttribute("lang"), false);
    assert.deepEqual(requests.map(({ text }) => text), ["nested editor", "changed nested text"]);
});

test("honors opt-outs and leaves original attributes intact", async () => {
    const { Element, textInput, textarea, event, input, requests, runTimers } = setup();
    const password = textInput();
    password.type = "password";
    const off = new Element();
    off.spellcheck = false;
    const inheritedOff = textarea();
    inheritedOff.parentElement = off;
    const fixedLanguage = textarea();
    fixedLanguage.lang = "fr";
    const readonly = textarea();
    readonly.readOnly = true;
    const disabled = textarea();
    disabled.disabled = true;
    for (const field of [password, inheritedOff, fixedLanguage, readonly, disabled]) {
        input(field, "ignored text");
    }
    runTimers();
    assert.equal(requests.length, 0);
    assert.equal(fixedLanguage.lang, "fr");

    for (const spellcheck of [null, "true", ""]) {
        const field = textarea();
        if (spellcheck !== null) {
            field.setAttribute("spellcheck", spellcheck);
        }
        event("focusin", field);
        input(field, "checked text");
        runTimers();
        await finish(requests.at(-1), language("nl"));
        assert.equal(field.lang, "nl");
        assert.equal(field.getAttribute("spellcheck"), spellcheck);
        assert.deepEqual(field.attributeWrites.slice(-2), [["spellcheck", false], ["spellcheck", spellcheck]]);
    }

    const field = textarea();
    input(field, "site changes language during detection");
    runTimers();
    field.lang = "fr";
    await finish(requests.at(-1), language("nl"));
    assert.equal(field.lang, "fr");
});

test("leaves editable markup alone and waits for IME composition to end", async () => {
    const { Element, event, input, timers, requests, runTimers } = setup();
    const field = new Element();
    field.isContentEditable = true;
    field.setAttribute("contenteditable", "plaintext-only");
    field.attributeWrites.length = 0;
    input(field, "old text");
    runTimers();
    event("compositionstart", field);
    field.innerText = "composing";
    event("input", field, { isComposing: true });
    await finish(requests[0], language("fr"));
    assert.equal(timers.size, 0);
    assert.equal(field.hasAttribute("lang"), false);
    event("compositionend", field);
    input(field, "committed text");
    runTimers();
    await finish(requests[1], language("nl"));
    assert.deepEqual(field.attributeWrites, [["lang", "nl"]]);
    assert.equal(field.getAttribute("contenteditable"), "plaintext-only");
});
