"use strict";

const DEBOUNCE_MS = 500;
const fields = new WeakMap();
const composing = new WeakSet();
// A timer ID also identifies the request while detection is in flight.
const pending = new Map();

function isTextControl(element) {
    return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;
}

function editableField(target) {
    if (isTextControl(target)) {
        return target;
    }
    if (!target?.isContentEditable) {
        return null;
    }
    while (target.parentElement?.isContentEditable) {
        target = target.parentElement;
    }
    return target;
}

function canDetect(element, state) {
    if (!element.isConnected || element.ownerDocument !== document || !element.spellcheck ||
        composing.has(element) ||
        (element.hasAttribute("lang") && element.lang !== state?.languageAttribute)) {
        return false;
    }

    if (isTextControl(element)) {
        return !element.readOnly && !element.matches(":disabled") &&
            (!(element instanceof HTMLInputElement) || ["text", "search"].includes(element.type));
    }
    return element.isContentEditable && !element.parentElement?.isContentEditable;
}

function readText(element) {
    return (isTextControl(element) ? element.value : element.innerText).trim();
}

function reliableLanguage({ isReliable, languages }) {
    const best = languages[0];
    return isReliable && best?.percentage > 50 && best.language !== "un" ? best.language : null;
}

function updateLanguage(element, state, language) {
    const inherited = element.parentElement?.closest("[lang]")?.getAttribute("lang").toLowerCase() ?? "";
    const code = language?.toLowerCase();
    const attribute = !code || inherited === code || inherited.startsWith(code + "-") ? null : language;
    if (attribute === element.getAttribute("lang")) {
        return;
    }

    if (attribute === null) {
        element.removeAttribute("lang");
    } else {
        element.lang = attribute;
    }
    state.languageAttribute = attribute;

    // Firefox needs a refresh while a text control is focused. Contenteditable
    // picks up the language on refocus, without resetting the editing host.
    if (isTextControl(element) && element === document.activeElement) {
        const spellcheck = element.getAttribute("spellcheck");
        element.spellcheck = false;
        if (spellcheck === null) {
            element.removeAttribute("spellcheck");
        } else {
            element.setAttribute("spellcheck", spellcheck);
        }
    }
}

async function detect(element, state, request) {
    try {
        if (!canDetect(element, state)) {
            return;
        }

        const text = readText(element);
        if (text !== state.text) {
            const result = text ? await browser.i18n.detectLanguage(text).catch(() => null) : null;
            if (text && !result) {
                return;
            }
            if (pending.get(element) !== request || !canDetect(element, state) || readText(element) !== text) {
                return;
            }
            state.text = text;
            state.language = result && reliableLanguage(result);
        }
        if (!text || state.language) {
            updateLanguage(element, state, state.language);
        }
    } finally {
        if (pending.get(element) === request) {
            pending.delete(element);
        }
    }
}

function cancel(element) {
    clearTimeout(pending.get(element));
    pending.delete(element);
}

function schedule(element) {
    if (!element) {
        return;
    }
    cancel(element);
    let state = fields.get(element);
    if (!canDetect(element, state)) {
        return;
    }
    if (!state) {
        state = { languageAttribute: null, text: null, language: null };
        fields.set(element, state);
    }
    const request = setTimeout(() => detect(element, state, request), DEBOUNCE_MS);
    pending.set(element, request);
}

document.addEventListener("focusin", event => schedule(editableField(event.target)), true);
document.addEventListener("input", event => {
    const element = editableField(event.target);
    if (event.isComposing) {
        beginComposition(element);
    } else {
        schedule(element);
    }
}, true);

function beginComposition(element) {
    if (element) {
        composing.add(element);
        cancel(element);
    }
}

document.addEventListener("compositionstart", event => beginComposition(editableField(event.target)), true);
document.addEventListener("compositionend", event => {
    const element = editableField(event.target);
    composing.delete(element);
    schedule(element);
}, true);

// Delegation handles added fields. Observe removals only to release pending work.
new MutationObserver(records => {
    if (pending.size && records.some(record => record.removedNodes.length)) {
        for (const element of pending.keys()) {
            if (!element.isConnected || element.ownerDocument !== document) {
                cancel(element);
            }
        }
    }
}).observe(document, { childList: true, subtree: true });

schedule(editableField(document.activeElement));
