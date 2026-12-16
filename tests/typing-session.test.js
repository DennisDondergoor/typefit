// Tests for TypingSession (docs/app.js). Run from the repo root: node --test
//
// app.js is a browser script (no exports, and it starts the App on load), so
// the TypingSession class is cut out of the source and evaluated on its own.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'docs', 'app.js'), 'utf8');
const start = src.indexOf('class TypingSession');
const end = src.indexOf('\nclass ', start + 1);
assert.ok(start >= 0 && end > start, 'TypingSession class not found in docs/app.js');
const TypingSession = new Function(`${src.slice(start, end)}\nreturn TypingSession;`)();

// Controllable clock. Starts well above 0: the session treats a startTime of
// 0 as "not started".
let now;
const realNow = Date.now;
beforeEach(() => {
    now = 1_000_000;
    Date.now = () => now;
});
afterEach(() => {
    Date.now = realNow;
});

// Type each character of `keys`, advancing the clock `msPerKey` between
// keystrokes. Returns the result of the last handleKey call.
function type(session, keys, msPerKey = 0) {
    let done = false;
    [...keys].forEach((k, i) => {
        if (i > 0) now += msPerKey;
        done = session.handleKey(k);
    });
    return done;
}

test('correct keys advance and the last one completes the session', () => {
    const s = new TypingSession('abc');
    assert.equal(type(s, 'ab'), false);
    assert.equal(s.position, 2);
    assert.equal(s.endTime, null);
    assert.equal(type(s, 'c'), true);
    assert.equal(s.endTime, now);
    assert.equal(s.handleKey('x'), false, 'keys after the end are ignored');
});

test('a wrong key does not advance but counts against accuracy', () => {
    const s = new TypingSession('ab');
    s.handleKey('x');
    assert.equal(s.position, 0);
    assert.equal(s.lastKeyIncorrect, true);
    type(s, 'ab');
    assert.equal(s.getStats().accuracy, 67); // 2 correct of 3 typed
});

test('repeated wrong keys at the same position each count', () => {
    const s = new TypingSession('a');
    type(s, 'xxxa');
    assert.equal(s.getStats().accuracy, 25);
});

test('backspace right after a wrong key only clears the error mark', () => {
    const s = new TypingSession('abc');
    type(s, 'ax');
    s.handleBackspace();
    assert.equal(s.position, 1, 'the correctly typed "a" is kept');
    assert.equal(s.lastKeyIncorrect, false);
    assert.equal(s.correctChars, 1);
});

test('backspace over correct text then retyping does not inflate the counts', () => {
    const s = new TypingSession('abc');
    type(s, 'ab');
    s.handleBackspace();
    s.handleBackspace();
    assert.equal(s.position, 0);
    assert.equal(s.correctChars, 0);
    type(s, 'abc');
    assert.equal(s.totalTyped, 3, 'retyped positions are not counted twice');
    assert.equal(s.getStats().accuracy, 100);
});

test('wrong keys while retyping backspaced text count against accuracy', () => {
    const s = new TypingSession('abcd');
    type(s, 'ab');
    s.handleBackspace();
    type(s, 'xy');     // two mistakes on the revisited "b"
    s.handleBackspace(); // clear the error mark
    type(s, 'bcd');
    assert.equal(s.totalTyped, 6); // 4 new positions + 2 mistakes
    assert.equal(s.getStats().accuracy, 67);
});

test('a Tab miss while retyping counts against accuracy', () => {
    const s = new TypingSession('ab');
    type(s, 'ab');
    s.handleBackspace();
    s.handleTab(); // "b" ahead, not a space
    assert.equal(s.totalTyped, 3);
});

test('backspace at the start does nothing', () => {
    const s = new TypingSession('a');
    s.handleBackspace();
    assert.equal(s.position, 0);
    assert.equal(s.correctChars, 0);
});

test('accented letters accept the plain letter, and the accented one', () => {
    const s = new TypingSession('Müller café');
    assert.equal(type(s, 'Muller cafe'), true);
    assert.equal(s.getStats().accuracy, 100);
    assert.equal(type(new TypingSession('é'), 'é'), true);
});

test('curly quotes accept straight quotes', () => {
    const s = new TypingSession('\u201CIt\u2019s\u201D \u2018ok\u2019');
    assert.equal(type(s, '"It\'s" \'ok\''), true);
});

test('hyphen is accepted for em and en dashes, but not the other way round', () => {
    assert.equal(type(new TypingSession('a\u2014b\u2013c'), 'a-b-c'), true);
    const s = new TypingSession('-');
    s.handleKey('\u2014');
    assert.equal(s.position, 0);
});

test('newlines are typed with "\\n" (Enter)', () => {
    const s = new TypingSession('a\nb');
    assert.equal(type(s, 'a\nb'), true);
});

test('Tab skips up to 4 spaces', () => {
    const s = new TypingSession('      x'); // 6 spaces
    assert.equal(s.handleTab(), false);
    assert.equal(s.position, 4);
    s.handleTab();
    assert.equal(s.position, 6);
    assert.equal(s.correctChars, 6);
    assert.equal(s.totalTyped, 6);
    assert.equal(s.handleKey('x'), true);
    assert.equal(s.getStats().accuracy, 100);
});

test('Tab with no space ahead counts as a miss and does not move', () => {
    const s = new TypingSession('ab');
    s.handleTab();
    assert.equal(s.position, 0);
    assert.equal(s.totalTyped, 1);
    assert.equal(s.correctChars, 0);
});

test('a Tab miss shows the error mark, and Backspace then only clears it', () => {
    const s = new TypingSession('ab');
    s.handleKey('a');
    s.handleTab();
    assert.equal(s.lastKeyIncorrect, true);
    s.handleBackspace();
    assert.equal(s.position, 1, 'the correctly typed "a" is kept');
    assert.equal(s.lastKeyIncorrect, false);
});

test('a space skipped by Tab clears an earlier error mark', () => {
    const s = new TypingSession(' a');
    s.handleKey('x');
    s.handleTab();
    assert.equal(s.lastKeyIncorrect, false);
    assert.equal(s.position, 1);
});

test('Tab can complete the session', () => {
    const s = new TypingSession('a  ');
    s.handleKey('a');
    assert.equal(s.handleTab(), true);
});

test('Tab over already-typed spaces does not recount them', () => {
    const s = new TypingSession('a    b');
    s.handleKey('a');
    s.handleTab();
    s.handleBackspace();
    s.handleBackspace();
    s.handleTab(); // back over 2 spaces that were typed before
    assert.equal(s.position, 5);
    assert.equal(s.totalTyped, 5);
});

test('WPM is exact for short and long texts at a steady pace', () => {
    // 80 WPM = 400 chars/min = 150 ms between keystrokes
    for (const text of ['Yes.', '"Oh, no!"', 'x'.repeat(174)]) {
        const s = new TypingSession(text);
        type(s, text, 150);
        assert.equal(s.getStats().wpm, 80, `text of length ${text.length}`);
    }
});

test('stats before the first keystroke are zero, with 100% accuracy', () => {
    const stats = new TypingSession('abc').getStats();
    assert.equal(stats.wpm, 0);
    assert.equal(stats.accuracy, 100);
    assert.equal(stats.elapsedMs, 0);
    assert.equal(stats.totalChars, 3);
});

test('elapsed time runs from the first to the last keystroke', () => {
    const s = new TypingSession('abc');
    now += 5000; // reading time before typing is not counted
    type(s, 'abc', 1250);
    now += 9999; // time after finishing is not counted either
    const stats = s.getStats();
    assert.equal(stats.elapsedMs, 2500);
    assert.equal(stats.elapsedSeconds, 2);
});

test('paused time is excluded', () => {
    const s = new TypingSession('ab');
    s.handleKey('a');
    now += 1000;
    s.pause();
    now += 60_000;
    s.resume();
    now += 1000;
    s.handleKey('b');
    assert.equal(s.getStats().elapsedMs, 2000);
});

test('a backdated pause (idle auto-pause) excludes the idle stretch', () => {
    const s = new TypingSession('ab');
    s.handleKey('a');
    const lastKey = now;
    now += 15_000;
    s.pause(lastKey);
    now += 30_000;
    s.resume();
    now += 500;
    s.handleKey('b');
    assert.equal(s.getStats().elapsedMs, 500);
});

test('a backdated pause never starts before the session did', () => {
    const s = new TypingSession('ab');
    s.handleKey('a');
    s.pause(now - 10_000);
    assert.equal(s.pauseStartTime, s.startTime);
});

test('pause is ignored before the first keystroke and when already paused', () => {
    const s = new TypingSession('ab');
    s.pause();
    assert.equal(s.isPaused, false);
    s.handleKey('a');
    s.pause();
    const first = s.pauseStartTime;
    now += 1000;
    s.pause();
    assert.equal(s.pauseStartTime, first);
});
