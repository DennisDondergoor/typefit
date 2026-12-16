// Content checks for docs/data.js and docs/books.js. Run from the repo root: node --test
//
// app.js trusts this content as is: it has no runtime handling for empty
// paragraphs or chapters, Gutenberg _italic_ markers, tab characters or
// snippets that start with whitespace. These tests keep that trust earned —
// run them after adding or editing content.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// The content files declare top-level consts, which don't become properties
// of the vm context, so append code that copies them onto it.
function load(file, names) {
    const ctx = vm.createContext({});
    const src = fs.readFileSync(path.join(__dirname, '..', 'docs', file), 'utf8');
    vm.runInContext(`${src}\n${names.map(n => `globalThis.${n} = ${n};`).join('\n')}`, ctx);
    return ctx;
}

const { SENTENCES, PYTHON_SNIPPETS } = load('data.js', ['SENTENCES', 'PYTHON_SNIPPETS']);
const { BOOKS } = load('books.js', ['BOOKS']);

const paragraphs = BOOKS.flatMap(book =>
    book.chapters.flatMap((chapter, c) =>
        chapter.paragraphs.map((text, p) => ({ text, where: `${book.id} ch${c} p${p}` }))));

// What TypingSession accepts for a character: itself, or the same character
// with accents stripped and curly quotes straightened. So a character is
// typeable when its normalized form is plain ASCII, or it is one of the extras
// below (dashes accept "-"; € is Option+Shift+2 on a Mac).
const EXTRA_TYPEABLE = new Set(['\n', '\u2014', '\u2013', '€']);
function untypeable(text) {
    const bad = new Set();
    for (const ch of text) {
        const norm = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'");
        if (!/^[\x20-\x7e]$/.test(norm) && !EXTRA_TYPEABLE.has(ch)) bad.add(ch);
    }
    return [...bad];
}

// Array.from: arrays built from the vm's content are vm-realm arrays, which
// deepStrictEqual never treats as equal to a local [] (different prototype).
function assertNone(items, message) {
    assert.deepEqual(Array.from(items).slice(0, 10), [], message);
}

test('every book has chapters, and every chapter has paragraphs', () => {
    assert.ok(BOOKS.length > 0);
    for (const book of BOOKS) {
        assert.ok(book.chapters.length > 0, `${book.id} has no chapters`);
        book.chapters.forEach((chapter, c) => {
            assert.ok(chapter.paragraphs.length > 0, `${book.id} chapter ${c} has no paragraphs`);
        });
    }
});

test('book ids are unique', () => {
    const ids = BOOKS.map(b => b.id);
    assert.equal(new Set(ids).size, ids.length);
});

test('no empty or whitespace-only paragraphs', () => {
    assertNone(paragraphs.filter(p => !p.text.trim()).map(p => p.where), 'empty paragraphs');
});

test('no Gutenberg _italic_ markers in book text', () => {
    assertNone(paragraphs.filter(p => /(?<!_)_[^_]+_(?!_)/.test(p.text)).map(p => p.where),
        'paragraphs with _italic_ markers');
});

test('no tab characters anywhere (Tab only skips spaces)', () => {
    assertNone(SENTENCES.filter(s => s.includes('\t')), 'sentences with tabs');
    assertNone(PYTHON_SNIPPETS.filter(s => s.includes('\t')), 'snippets with tabs');
    assertNone(paragraphs.filter(p => p.text.includes('\t')).map(p => p.where), 'paragraphs with tabs');
});

test('no empty sentences or snippets, and no snippet starts with whitespace', () => {
    assertNone(SENTENCES.filter(s => !s.trim()), 'empty sentences');
    assertNone(PYTHON_SNIPPETS.filter(s => !s.trim()), 'empty snippets');
    assertNone(PYTHON_SNIPPETS.filter(s => /^\s/.test(s)), 'snippets starting with whitespace');
});

test('every character can be typed', () => {
    assertNone(SENTENCES.flatMap(untypeable), 'untypeable characters in sentences');
    assertNone(PYTHON_SNIPPETS.flatMap(untypeable), 'untypeable characters in snippets');
    assertNone(paragraphs.flatMap(p => untypeable(p.text).map(ch => `${p.where}: ${ch}`)),
        'untypeable characters in books');
});
