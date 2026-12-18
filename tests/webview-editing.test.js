// Editing tests for the CodeMirror 6 webview (vscode-mdm/media/main.js),
// driven in a real browser through tests/webview/harness.html: the gestures
// that add carets, what each caret reveals, the delimiters that must stay
// literal when broken, the sync with the host and the editing commands.
//
// The editor text IS the file text; what renders where depends on the carets
// (see "Rendering: decorations over the syntax tree" in main.js). Most tests
// open a small fixture of their own rather than example.mdm, so the position
// of every caret is plain to read.
// Run with: node --test --test-concurrency=1 tests/webview-editing.test.js

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {
  open,
  update,
  lastEdit,
  skip,
  docText,
  posOf,
  setSelection,
  selectionRanges,
  coordsAt,
  lineAt,
  postSettings,
  setSettingPosts,
  pressBar,
  barState,
  panelState,
  keyLines,
  clickAt,
  dblClickAt,
} = require("./webview/helpers.js");

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// The outline button asks the host to store mdm.outline and the panel opens
// when the value comes back, the way every other button that holds a state
// works. Nothing here is inside VS Code to answer, so the test posts the
// answer itself; `seeded` carries whatever the test seeded, since the host
// sends every setting in that message and the defaults would undo them.
async function pressOutline(page, shown, seeded) {
  await page.click('#app button[data-type="outline"]');
  await postSettings(page, Object.assign({ outline: shown ? "shown" : "hidden" }, seeded || {}));
  await sleep(200);
}

// A key with a modifier held, the way a user chords it.
async function chord(page, mods, key) {
  for (const m of mods) await page.keyboard.down(m);
  await page.keyboard.press(key);
  for (const m of mods.slice().reverse()) await page.keyboard.up(m);
}

// Counts matching elements inside the editor.
function count(page, selector) {
  return page.evaluate((s) => document.querySelectorAll("#app " + s).length, selector);
}

// The edit messages the webview posted, whole.
function edits(page) {
  return page.evaluate(() => window.__posts.filter((m) => m.type === "edit"));
}

// The host's update, as it arrives in VS Code: only the stretch that differs
// is replaced in the editor.
function hostUpdate(page, text, withFrontMatter, version) {
  return page.evaluate(
    (text, fm, version) =>
      window.postMessage(
        { type: "update", text: text, frontMatter: "x", withFrontMatter: fm, version: version },
        "*"
      ),
    text,
    withFrontMatter !== false,
    version
  );
}

const MATH = "Before.\n\n$$\na^2 + b^2 = c^2\n$$\n\nAfter.\n";
const CODE = "Intro.\n\n```python\nx = 1\n```\n\nAfter.\n";

// ---- Multicursor gestures ----

test("Alt+click adds a caret and typing lands at both", { skip }, async () => {
  const h = await open({ text: "alpha\nbeta\ngamma\n", scores: 0 });
  const first = await coordsAt(h.page, 0);
  const third = await coordsAt(h.page, await posOf(h.page, "gamma"));
  await h.page.mouse.click(first.x, first.y);
  // Two clicks within Chrome's double-click window would read as one double.
  await sleep(600);
  await h.page.keyboard.down("Alt");
  await h.page.mouse.click(third.x, third.y);
  await h.page.keyboard.up("Alt");
  assert.deepEqual(await selectionRanges(h.page), [[0, 0], [11, 11]]);
  await h.page.keyboard.type("X");
  assert.equal(await docText(h.page), "Xalpha\nbeta\nXgamma\n");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("an Alt used with the mouse keeps its release out of the host's menu bar", { skip }, async () => {
  const h = await open({ text: "alpha\nbeta\ngamma\n", scores: 0 });
  // A stand-in for the VS Code preload, which forwards the keys of a webview
  // to the workbench from a bubble listener on the window
  // (contentWindow.addEventListener('keyup', handleInnerKeyup)). What reaches
  // it is what the workbench's menu bar reads: a clean Alt press AND release
  // is what takes the focus into the File menu.
  await h.page.evaluate(() => {
    window.__host = [];
    window.addEventListener("keydown", (e) => window.__host.push("down:" + e.key));
    window.addEventListener("keyup", (e) => window.__host.push("up:" + e.key));
    // And a probe below the document, to show the page itself is untouched.
    window.__page = [];
    window.__mdm.view.contentDOM.addEventListener("keyup", (e) =>
      window.__page.push("up:" + e.key)
    );
  });
  const first = await coordsAt(h.page, 0);
  const third = await coordsAt(h.page, await posOf(h.page, "gamma"));
  await h.page.mouse.click(first.x, first.y);
  await sleep(600);

  // A tap on its own still leaves the page: the File menu is VS Code's and it
  // keeps working from in here.
  await h.page.keyboard.down("Alt");
  await h.page.keyboard.up("Alt");
  assert.deepEqual(await h.page.evaluate(() => window.__host), [
    "down:Alt",
    "up:Alt",
  ]);

  // Used with a click it does not: the press is forwarded, the release is
  // held back, so the workbench never sees the clean pair that focuses the
  // menu bar and the carets stay here.
  await h.page.evaluate(() => {
    window.__host = [];
    window.__page = [];
  });
  await h.page.keyboard.down("Alt");
  await h.page.mouse.click(third.x, third.y);
  await h.page.keyboard.up("Alt");
  assert.deepEqual(await h.page.evaluate(() => window.__host), ["down:Alt"]);
  assert.deepEqual(await h.page.evaluate(() => window.__page), ["up:Alt"]);
  assert.deepEqual(await selectionRanges(h.page), [[0, 0], [11, 11]]);
  await h.page.keyboard.type("X");
  assert.equal(await docText(h.page), "Xalpha\nbeta\nXgamma\n");

  // The next tap is a tap again: what was held back is one release, not the
  // key.
  await h.page.evaluate(() => {
    window.__host = [];
  });
  await h.page.keyboard.down("Alt");
  await h.page.keyboard.up("Alt");
  assert.deepEqual(await h.page.evaluate(() => window.__host), [
    "down:Alt",
    "up:Alt",
  ]);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The owner's report of 2026-10-03, twice the same day: "estoy dando alt tab
// y al regresar sigo sin poder seguir usando ->". Measured in VS Code
// 1.133.0 under kwin_x11 5.27.11, with the switcher's own Alt+Tab: the
// release of Alt is the window manager's and never comes to the page, the
// workbench goes on believing Alt down, and with Alt let go before Tab on
// the way back the release of Tab is the first thing the window is sent.
// The workbench read Alt as let go cleanly off it and took the focus to its
// menu bar; the arrows walked the menus. In the text as in the score mode,
// and in all four orders the two keys can be let go in, away and back, once
// the release was kept here.
test("a release that comes in alone after an Alt whose own release was lost, as Alt+Tab leaves it, is kept from the host, and the next press tells it Alt is up", { skip }, async () => {
  const h = await open({ text: "alpha\nbeta\ngamma\n", scores: 0 });
  // The stand-in for the preload, as above, with the Alt each key carries:
  // it is what the workbench writes down of every key it is sent.
  await h.page.evaluate(() => {
    window.__host = [];
    const hear = (e) => window.__host.push((e.type === "keydown" ? "down:" : "up:") + e.key + (e.altKey ? "+alt" : ""));
    window.addEventListener("keydown", hear);
    window.addEventListener("keyup", hear);
    window.__page = [];
    window.__mdm.view.contentDOM.addEventListener("keyup", (e) => window.__page.push("up:" + e.key));
  });
  const host = () => h.page.evaluate(() => window.__host.splice(0));
  const first = await coordsAt(h.page, 0);
  await h.page.mouse.click(first.x, first.y);
  await sleep(600);
  // Alt down and no release, and a release with no press: sent past the
  // keyboard the test holds, which would put Alt on every key after it.
  const cdp = await h.page.target().createCDPSession();
  const altDown = () => cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Alt", code: "AltLeft", windowsVirtualKeyCode: 18, nativeVirtualKeyCode: 18, modifiers: 1 });
  const up = (key, code, vk, modifiers) => cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: key, code: code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: modifiers || 0 });
  await altDown();
  assert.deepEqual(await host(), ["down:Alt+alt"]);
  // Tab let go after Alt, the window back by then: the page has it, the
  // host does not.
  await up("Tab", "Tab", 9);
  assert.deepEqual(await host(), []);
  assert.deepEqual(await h.page.evaluate(() => window.__page.splice(0)), ["up:Tab"]);
  // Nor any release after it, while no press has told the host.
  await up("Shift", "ShiftLeft", 16);
  assert.deepEqual(await host(), []);
  // The next press tells it, and is typed as it is.
  await h.page.keyboard.type("X");
  assert.deepEqual(await host(), ["down:X", "up:X"]);
  assert.equal(await docText(h.page), "Xalpha\nbeta\ngamma\n");
  // Told, the host is sent every release again.
  await up("Tab", "Tab", 9);
  assert.deepEqual(await host(), ["up:Tab"]);
  // A release with Alt in it says nothing of Alt, and goes on.
  await h.page.keyboard.down("Alt");
  await h.page.keyboard.down("F8");
  await h.page.keyboard.up("F8");
  await h.page.keyboard.up("Alt");
  assert.deepEqual(await host(), ["down:Alt+alt", "down:F8+alt", "up:F8+alt", "up:Alt"]);
  // Alt's own release goes on under whatever name the keyboard gives the
  // key: with Shift held, the left Alt of an X11 keyboard is named Meta.
  await altDown();
  await up("Meta", "AltLeft", 18, 8);
  assert.deepEqual(await host(), ["down:Alt+alt", "up:Meta"]);

  // An Alt the window was left under is no tap, wherever it is let go:
  // back with the key still held, its release is kept from the host too
  // (measured the same day: Alt held, another window opened over VS Code
  // and closed, Alt let go, and the focus was in the menu bar).
  await h.page.keyboard.down("Alt");
  await h.page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await h.page.keyboard.up("Alt");
  assert.deepEqual(await host(), ["down:Alt+alt"]);
  // A key the page made itself is one the host drops (shouldForwardKeyEvent
  // asks for the reader's own), and tells nothing of Alt here either: the
  // release after it goes on.
  await h.page.keyboard.type("Y");
  await host();
  await h.page.evaluate(() => window.__mdm.view.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "a", altKey: true, bubbles: true })));
  await up("Tab", "Tab", 9);
  assert.deepEqual(await host(), ["down:a+alt", "up:Tab"]);
  // A window left with no Alt held keeps nothing back, and the next tap is
  // a tap again: the File menu is VS Code's.
  await h.page.keyboard.type("Y");
  await h.page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await host();
  await h.page.keyboard.down("Alt");
  await h.page.keyboard.up("Alt");
  assert.deepEqual(await host(), ["down:Alt+alt", "up:Alt"]);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("under ctrlCmd it is Ctrl+click that adds the caret, and Alt+click only moves it", { skip }, async () => {
  const h = await open({
    text: "alpha\nbeta\ngamma\n",
    scores: 0,
    seed: { settings: { multiCursorModifier: "ctrlCmd" } },
  });
  const first = await coordsAt(h.page, 0);
  const second = await coordsAt(h.page, await posOf(h.page, "beta"));
  const third = await coordsAt(h.page, await posOf(h.page, "gamma"));
  await h.page.mouse.click(first.x, first.y);
  await sleep(600);
  await h.page.keyboard.down("Alt");
  await h.page.mouse.click(second.x, second.y);
  await h.page.keyboard.up("Alt");
  assert.deepEqual(await selectionRanges(h.page), [[6, 6]]);
  await sleep(600);
  await h.page.keyboard.down("Control");
  await h.page.mouse.click(third.x, third.y);
  await h.page.keyboard.up("Control");
  assert.deepEqual(await selectionRanges(h.page), [[6, 6], [11, 11]]);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("the settings message switches the caret modifier live", { skip }, async () => {
  const h = await open({ text: "alpha\nbeta\ngamma\n", scores: 0 });
  await h.page.evaluate(() =>
    window.postMessage(
      {
        type: "settings",
        settings: {
          theme: "light",
          scoreFill: "none",
          staffLines: "gray",
          scoreAlign: "center",
          frontMatter: "shown",
          multiCursorModifier: "ctrlCmd",
        },
      },
      "*"
    )
  );
  await sleep(200);
  const first = await coordsAt(h.page, 0);
  const third = await coordsAt(h.page, await posOf(h.page, "gamma"));
  await h.page.mouse.click(first.x, first.y);
  await sleep(600);
  await h.page.keyboard.down("Control");
  await h.page.mouse.click(third.x, third.y);
  await h.page.keyboard.up("Control");
  assert.deepEqual(await selectionRanges(h.page), [[0, 0], [11, 11]]);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("Shift+Alt+drag selects a column", { skip }, async () => {
  const h = await open({ text: "one two\nthree four\nfive six\n", scores: 0 });
  const from = await coordsAt(h.page, 0);
  const to = await coordsAt(h.page, (await posOf(h.page, "five")) + 3);
  await h.page.mouse.move(from.x, from.y);
  await h.page.keyboard.down("Shift");
  await h.page.keyboard.down("Alt");
  await h.page.mouse.down();
  await h.page.mouse.move(to.x, to.y, { steps: 8 });
  await h.page.mouse.up();
  await h.page.keyboard.up("Alt");
  await h.page.keyboard.up("Shift");
  assert.deepEqual(await selectionRanges(h.page), [[0, 3], [8, 11], [19, 22]]);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("Ctrl+D selects the next occurrence, Ctrl+Shift+L all of them", { skip }, async () => {
  const h = await open({ text: "foo bar foo baz foo\n", scores: 0 });
  await setSelection(h.page, [{ anchor: 0, head: 3 }]);
  await chord(h.page, ["Control"], "d");
  assert.deepEqual(await selectionRanges(h.page), [[0, 3], [8, 11]]);
  await chord(h.page, ["Control"], "d");
  assert.deepEqual(await selectionRanges(h.page), [[0, 3], [8, 11], [16, 19]]);
  await setSelection(h.page, [{ anchor: 8, head: 11 }]);
  await chord(h.page, ["Control", "Shift"], "l");
  assert.deepEqual(await selectionRanges(h.page), [[0, 3], [8, 11], [16, 19]]);
  await h.page.keyboard.type("q");
  assert.equal(await docText(h.page), "q bar q baz q\n");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("Ctrl+Alt+Down adds a caret below, Ctrl+Alt+Up above, Escape goes back to one", { skip }, async () => {
  const h = await open({ text: "abc\ndef\nghi\n", scores: 0 });
  await setSelection(h.page, 5);
  await chord(h.page, ["Control", "Alt"], "ArrowDown");
  assert.deepEqual(await selectionRanges(h.page), [[5, 5], [9, 9]]);
  await chord(h.page, ["Control", "Alt"], "ArrowUp");
  assert.deepEqual(await selectionRanges(h.page), [[1, 1], [5, 5], [9, 9]]);
  await h.page.keyboard.press("Escape");
  assert.equal((await selectionRanges(h.page)).length, 1);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a multi-caret insert is one undo step", { skip }, async () => {
  const h = await open({ text: "abc\ndef\n", scores: 0 });
  await setSelection(h.page, [{ anchor: 0 }, { anchor: 4 }]);
  await h.page.keyboard.type("Q");
  assert.equal(await docText(h.page), "Qabc\nQdef\n");
  await chord(h.page, ["Control"], "z");
  assert.equal(await docText(h.page), "abc\ndef\n");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---- The pointer and the reveal ----

test("a click into an unfocused document puts a caret where it lands, not a range", { skip }, async () => {
  // The selection an untouched document carries sits at 0, inside the
  // heading. The press focuses the editor, which reveals the `# `, and the
  // heading's text used to move 65 px right between the two readings
  // CodeMirror makes of the same pointer, so the click came out as a range.
  const h = await open({ text: "# The Title Here\n\nSome text.\n", scores: 0 });
  const title = await posOf(h.page, "Title");
  await clickAt(h.page, title + 2);
  const ranges = await selectionRanges(h.page);
  assert.equal(ranges.length, 1);
  assert.equal(ranges[0][0], ranges[0][1], "a caret, not a range: " + JSON.stringify(ranges));
  assert.ok(ranges[0][0] >= title && ranges[0][0] <= title + 5, "in the word that was clicked");
  // And the marks are revealed once the button is up.
  assert.equal((await lineAt(h.page, title)).text.indexOf("# "), 0);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a wobble of the hand between press and release selects no more than it crosses", { skip }, async () => {
  // A drag of 3 px is a drag, and may take the one character it crosses, as
  // in any editor. What it must not do is take the 65 px the `## ` of the
  // heading moved the word by when the press revealed it: that used to
  // select most of the word under a pointer that had barely moved.
  const h = await open({ text: "## Some Title Here\n\nAnd a line.\n", scores: 0 });
  await setSelection(h.page, 24); // the caret elsewhere, the heading at rest
  const title = await posOf(h.page, "Title");
  await clickAt(h.page, title + 2, { move: 3 });
  const ranges = await selectionRanges(h.page);
  assert.equal(ranges.length, 1);
  const [from, to] = ranges[0];
  assert.ok(to - from <= 1, "at most one character: " + JSON.stringify(ranges));
  assert.ok(from >= title && to <= title + 5, "inside the word that was pressed: " + JSON.stringify(ranges));
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a double click selects the word under the pointer, hidden marks and all", { skip }, async () => {
  // The first press reveals the marks and the text moves; the second is
  // read against the word the first put the caret in, not against the
  // pointer, which has not moved but stands over a different character now.
  const h = await open({ text: "## Some Title\n\nA **bold** word here.\n", scores: 0 });
  const title = await posOf(h.page, "Title");
  await dblClickAt(h.page, title + 2);
  assert.deepEqual(await selectionRanges(h.page), [[title, title + 5]]);
  const bold = await posOf(h.page, "bold");
  await dblClickAt(h.page, bold + 2);
  assert.deepEqual(await selectionRanges(h.page), [[bold, bold + 4]]);
  // On a run of punctuation the double click takes the run, as CodeMirror's
  // own does, and not nothing.
  await dblClickAt(h.page, bold - 1);
  assert.deepEqual(await selectionRanges(h.page), [[bold - 2, bold]]);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a triple click selects the line under the pointer, line break included", { skip }, async () => {
  const h = await open({ text: "## Some Title\n\nA **bold** word here.\n", scores: 0 });
  const word = await posOf(h.page, "word");
  await clickAt(h.page, word + 1, { count: 3 });
  const line = await h.page.evaluate((pos) => {
    const l = window.__mdm.view.state.doc.lineAt(pos);
    return [l.from, l.to];
  }, word);
  assert.deepEqual(await selectionRanges(h.page), [[line[0], line[1] + 1]]);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---- A selection drawn with the pointer ----

// Whether the source of each drawn thing of SWEPT is in the text on screen,
// and how many of the blocks that keep their drawing under an open source
// have one drawn: the preview beside an equation in a line, the display
// equation, the table and the score.
const SWEPT =
  "Opening words, with nothing drawn in them, to press in.\n\n" +
  "A ratio $r$ in a line, cited [@knuth1984], and a [link](https://example.org) to follow.\n\n" +
  "$$\nf_n = f_0 2^{n/12}\n$$ {#eq-notes}\n\n" +
  "| Note | Name |\n|---|---|\n| A | la |\n\n" +
  "```abc\nX:1\nK:C\nCDEF GABc|\n```\n\n" +
  "![A picture](icon.png)\n\n" +
  "Closing words, after everything that is drawn.\n";
function sourcesShown(page) {
  return page.evaluate(() => {
    const lines = Array.from(document.querySelectorAll("#app .cm-line")).map((l) => l.textContent);
    const says = (s) => lines.some((t) => t.indexOf(s) !== -1);
    return {
      inline: says("$r$"),
      citation: says("[@knuth1984]"),
      link: says("(https://example.org)"),
      equation: says("$$ {#eq-notes}"),
      table: says("| Note | Name |"),
      score: says("CDEF GABc|"),
      picture: says("![A picture](icon.png)"),
      under: [".mdm-math--preview", ".mdm-math--block", ".mdm-table", ".mdm-score"].filter((s) => document.querySelector("#app " + s)).length,
    };
  });
}

test("a selection dragged over what is drawn shows the source of each as it passes, the button still down: an equation in a line, a citation, a link, a display equation, a table, a score and a picture", { skip }, async () => {
  // What is taken is what is seen (the owner, 2026-10-13): a drawing the
  // selection goes over is put into its source while it goes, the drawing
  // under it, as the keyboard's selection does it. Until then the rendering
  // was held for as long as the button was down, a drag like a click, and
  // the reader let go over an equation that had been a drawing all the way.
  // Every kind of thing that is drawn in place of its text is named here;
  // the header's turn is in webview-title.test.js.
  const base = "file://" + path.resolve(__dirname, "../vscode-mdm/media") + "/";
  const h = await open({ text: SWEPT, scores: 1, height: 1500, seed: { docBase: base } });
  try {
    // The host, for the citation to be a drawing before the drag.
    await h.page.waitForFunction(() => window.__posts.some((m) => m.type === "cites"), { timeout: 10000 });
    await h.page.evaluate(() => {
      const asked = window.__posts.filter((m) => m.type === "cites").pop();
      window.postMessage(
        { type: "cites", seq: asked.seq, state: "ok", missing: [], html: '<p><span id="mdmcite-0"><span class="citation">(Knuth 1984)</span></span></p>' },
        "*"
      );
    });
    await h.page.waitForFunction(() => document.querySelector("#app .mdm-cited") && document.querySelector("#app img.mdm-image"), { timeout: 10000 });
    await sleep(200);
    const nothing = { inline: false, citation: false, link: false, equation: false, table: false, score: false, picture: false, under: 3 };
    assert.deepEqual(await sourcesShown(h.page), nothing, "a source is in view before anything is pressed");
    const from = await coordsAt(h.page, (await posOf(h.page, "Opening")) + 3);
    await h.page.mouse.move(from.x, from.y);
    await h.page.mouse.down();
    // To the closing words, wherever they stand by then: every source that
    // opens on the way pushes them down.
    const closing = await posOf(h.page, "after everything");
    for (let i = 0; i < 4; i++) {
      const to = await coordsAt(h.page, closing);
      await h.page.mouse.move(to.x, to.y, { steps: 6 });
      await sleep(150);
    }
    const everything = { inline: true, citation: true, link: true, equation: true, table: true, score: true, picture: true, under: 4 };
    assert.deepEqual(await sourcesShown(h.page), everything, "with the button still down");
    const taken = (await selectionRanges(h.page))[0];
    assert.ok(taken[0] <= 6 && taken[1] >= closing, "the drag took " + JSON.stringify(taken) + ", which is not from the opening words to the closing ones");
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    await h.page.mouse.up();
    await sleep(150);
    assert.deepEqual(await sourcesShown(h.page), everything, "after the release");
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a press shows nothing until it has travelled five pixels, and from there what it stands in", { skip }, async () => {
  // The hold a click needs (the two tests above) is kept for a click: a
  // press is a drag once the pointer is five pixels from where it went
  // down, which no wobble of a click is.
  const h = await open({ text: "## Some Title Here\n\nAnd a line.\n", scores: 0 });
  try {
    await setSelection(h.page, 24); // the caret elsewhere, the heading at rest
    const title = await posOf(h.page, "Title");
    const at = await coordsAt(h.page, title + 2);
    const marks = async () => (await lineAt(h.page, title)).text.indexOf("## ") === 0;
    await h.page.mouse.move(at.x, at.y);
    await h.page.mouse.down();
    await sleep(100);
    assert.equal(await marks(), false, "the press drew the marks of the heading before its release");
    await h.page.mouse.move(at.x + 4, at.y);
    await sleep(100);
    assert.equal(await marks(), false, "four pixels of travel drew them");
    await h.page.mouse.move(at.x + 6, at.y);
    await sleep(100);
    assert.equal(await marks(), true, "six pixels of travel did not");
    await h.page.mouse.up();
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a button that came up outside the page does not leave the drawing held", { skip }, async () => {
  // The page is an iframe, and a button let go over the workbench around it
  // is never heard here. The drawing waited for that release for good: the
  // keyboard's selection opened nothing until the next press in the page.
  // A move with no button down is that release, heard late.
  const h = await open({ text: "Words to press in.\n\n$$\na^2\n$$\n\nMore words.\n", scores: 0 });
  try {
    const at = await coordsAt(h.page, (await posOf(h.page, "Words")) + 2);
    await h.page.mouse.move(at.x, at.y);
    await h.page.mouse.down();
    await h.page.evaluate(
      (x, y) => window.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y, buttons: 0, bubbles: true })),
      at.x + 40,
      at.y
    );
    await setSelection(h.page, [{ anchor: 0, head: await posOf(h.page, "More") }]);
    await sleep(150);
    assert.equal(await count(h.page, ".cm-line.mdm-math-line"), 3, "the equation the selection reached is not open");
    await h.page.mouse.up();
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// ---- Vertical motion, and the sample it depends on ----

// The number of the line the main caret is on.
function caretLine(page) {
  return page.evaluate(() => {
    const s = window.__mdm.view.state;
    return s.doc.lineAt(s.selection.main.head).number;
  });
}

test("the line CodeMirror measures text by is a line of prose, not a heading", { skip }, async () => {
  // measureTextSize takes the first line in view of twenty characters or
  // fewer whose children are plain text. A setext heading's text carries
  // no mark of its own, so a short one first in the document was the
  // sample, at 62 px, and every line not yet measured was estimated at
  // that: the view jumped when the map was put right and ArrowDown stepped
  // over blank rows. The text of a heading is under an unstyled mark now.
  const prose = await open({ text: "A line of prose.\n\nAnother.\n", scores: 0 });
  const ref = await prose.page.evaluate(() => window.__mdm.view.defaultLineHeight);
  await prose.close();
  const h = await open({ text: "Setext one\n==========\n\nA line of prose.\n", scores: 0 });
  const got = await h.page.evaluate(() => window.__mdm.view.defaultLineHeight);
  assert.ok(Math.abs(got - ref) < 1, "setext first: " + got + " against " + ref);
  // And a heading made at the top while its marks are in view (a new row
  // height makes CodeMirror sample again): the revealed `# ` is plain text
  // as well, and the line is still not taken.
  await setSelection(h.page, 0);
  await h.page.evaluate(() => window.__mdm.view.focus());
  await h.page.keyboard.type("# ");
  await sleep(300);
  const typed = await h.page.evaluate(() => window.__mdm.view.defaultLineHeight);
  assert.ok(Math.abs(typed - ref) < 1, "ATX typed at the top: " + typed + " against " + ref);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("ArrowDown and ArrowUp stop on every blank row in the roman face", { skip }, async () => {
  // A blank row is 16 px and the roman's caret box on an empty line is
  // the text's line height, taller than the row, so CodeMirror's step
  // (half a text height past the box) cleared the blank row under a
  // heading and the second of two blank lines, and the caret could never
  // be put on them. A drawn row the move would skip is taken by number.
  const text = "### H3 heading\n\nPara three.\n\n\nPara four.\n";
  const h = await open({ text, scores: 0, seed: { settings: { textFont: "roman" } } });
  await setSelection(h.page, 0);
  await h.page.evaluate(() => window.__mdm.view.focus());
  const down = [];
  for (let i = 0; i < 6; i++) {
    await h.page.keyboard.press("ArrowDown");
    down.push(await caretLine(h.page));
  }
  assert.deepEqual(down, [2, 3, 4, 5, 6, 7]);
  const up = [];
  for (let i = 0; i < 6; i++) {
    await h.page.keyboard.press("ArrowUp");
    up.push(await caretLine(h.page));
  }
  assert.deepEqual(up, [6, 5, 4, 3, 2, 1]);
  // The column survives the blank rows: from the end of "Para three." two
  // rows down is the end of "Para four.", not its start.
  await setSelection(h.page, text.indexOf("three.") + 6);
  await h.page.keyboard.press("ArrowDown");
  await h.page.keyboard.press("ArrowDown");
  await h.page.keyboard.press("ArrowDown");
  assert.deepEqual(await selectionRanges(h.page), [[text.indexOf("four.") + 5, text.indexOf("four.") + 5]]);
  // Shift extends the same way.
  await setSelection(h.page, 0);
  await h.page.keyboard.down("Shift");
  await h.page.keyboard.press("ArrowDown");
  await h.page.keyboard.up("Shift");
  assert.deepEqual(await selectionRanges(h.page), [[0, 15]]);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("the arrow keys stop on a rule's line and show its source, as a click does", { skip }, async () => {
  // The rule's drawing replaces its line, and CodeMirror's own move went
  // over it to the line beyond: a click on the rule showed its `***` and
  // ArrowDown and ArrowUp never did (reported 2026-11-30). The caret is
  // put on the line by number, which shows the source, and the next press
  // leaves it as from a line of text. Every marker a rule is written
  // with, in both faces; Shift too, and ArrowRight and ArrowLeft, which
  // reach the line by the character.
  for (const font of ["roman", "sans"]) {
    for (const mark of ["***", "---", "___"]) {
      const what = font + " " + mark;
      const h = await open({ text: "Para.\n\n" + mark + "\n\nAfter.\n", scores: 0, seed: { settings: { textFont: font } } });
      // The caret's line, whether the rule is drawn, and whether its
      // source is a line of the page.
      const look = () =>
        h.page.evaluate((mark) => {
          const s = window.__mdm.view.state;
          return [
            s.doc.lineAt(s.selection.main.head).number,
            document.querySelectorAll("#app .mdm-hr").length,
            [...document.querySelectorAll("#app .cm-line")].some((l) => l.textContent === mark),
          ];
        }, mark);
      const walk = async (key, times) => {
        const out = [];
        for (let i = 0; i < times; i++) {
          await h.page.keyboard.press(key);
          out.push(await look());
        }
        return out;
      };
      await setSelection(h.page, 0);
      await h.page.evaluate(() => window.__mdm.view.focus());
      assert.deepEqual(await look(), [1, 1, false], what + ": the rule is not drawn to begin with");
      assert.deepEqual(
        await walk("ArrowDown", 4),
        [[2, 1, false], [3, 0, true], [4, 1, false], [5, 1, false]],
        what + ": down"
      );
      assert.deepEqual(
        await walk("ArrowUp", 4),
        [[4, 1, false], [3, 0, true], [2, 1, false], [1, 1, false]],
        what + ": up"
      );
      // Shift extends onto the line as the move goes onto it.
      await setSelection(h.page, "Para.\n".length);
      await h.page.keyboard.down("Shift");
      await h.page.keyboard.press("ArrowDown");
      await h.page.keyboard.up("Shift");
      assert.deepEqual(await look(), [3, 0, true], what + ": Shift+ArrowDown");
      // By the character, from the blank line on either side.
      await setSelection(h.page, "Para.\n".length);
      assert.deepEqual(await walk("ArrowRight", 1), [[3, 0, true]], what + ": ArrowRight");
      await setSelection(h.page, ("Para.\n\n" + mark + "\n").length);
      assert.deepEqual(await walk("ArrowLeft", 1), [[3, 0, true]], what + ": ArrowLeft");
      assert.deepEqual(h.errors, []);
      await h.close();
    }
  }
});

test("a picture that arrives after its line was measured is measured again", { skip }, async () => {
  // The height map kept a line at one row of text once its picture loaded
  // after the measure, and a click under the picture landed lines lower
  // than the word. The widget asks for the heights to be read again when
  // the picture is in; the extension's own icon (256 px) is the picture,
  // from the folder the harness is told is the document's. Alone in its
  // paragraph the picture is a figure, a block with the alt text under it
  // as its caption: the map is held to the figure's box.
  const base = "file://" + path.resolve(__dirname, "../vscode-mdm/media") + "/";
  const before = "Intro.\n\nPlaceholder.\n\nText below the figure, click on the word target here.\n\nZed.\n";
  const after = "Intro.\n\n![Icon](icon.png)\n\nText below the figure, click on the word target here.\n\nZed.\n";
  const h = await open({ text: before, scores: 0, seed: { docBase: base } });
  await update(h.page, after, true, 0);
  await h.page.waitForFunction(() => {
    const img = document.querySelector("#app img.mdm-image");
    return img && img.complete && img.naturalWidth > 0;
  });
  await sleep(300);
  const line = await h.page.evaluate(() => {
    const v = window.__mdm.view;
    const b = v.lineBlockAt(v.state.doc.line(3).from);
    const img = document.querySelector("#app img.mdm-image");
    const figure = document.querySelector("#app .mdm-figure");
    return {
      map: Math.round(b.height),
      picture: Math.round(img.getBoundingClientRect().height),
      figure: Math.round(figure.getBoundingClientRect().height),
    };
  });
  assert.ok(line.picture >= 200, "the picture is drawn: " + JSON.stringify(line));
  assert.ok(line.figure > line.picture, "the caption stands under the picture: " + JSON.stringify(line));
  assert.ok(Math.abs(line.map - line.figure) <= 1, "map against figure: " + JSON.stringify(line));
  const target = await posOf(h.page, "target");
  await clickAt(h.page, target + 2);
  const [[head]] = await selectionRanges(h.page);
  assert.ok(head >= target && head <= target + 6, "the caret is on the word clicked: " + head + " for " + target);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a caption drawn again when its marks go, though the words are the same", { skip }, async () => {
  // The caption is inline content now, so two figures can draw the same
  // words from different sources (`![*a* b]` and `![a b]`). CodeMirror
  // keeps the DOM of a widget that says it is equal to the new one, so the
  // figure is told apart by the alt as written and not by the words it
  // draws; comparing the words left the emphasis on screen after it was
  // deleted from the file.
  const base = "file://" + path.resolve(__dirname, "../vscode-mdm/media") + "/";
  const h = await open({ text: "![*a* b](icon.png)\n", scores: 0, seed: { docBase: base } });
  const caption = () =>
    h.page.evaluate(() => {
      const c = document.querySelector("#app .mdm-figcaption");
      return c ? c.innerHTML : null;
    });
  await sleep(200);
  assert.equal(await caption(), "<em>a</em> b");
  await update(h.page, "![a b](icon.png)\n", true, 0);
  await sleep(200);
  assert.equal(await caption(), "a b", "the emphasis stayed on screen after it left the file");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---- Links by definition ----

test("a definition typed below turns the brackets above into a link, and its loss turns them back", { skip }, async () => {
  // `[foo]` is a link only while a `[foo]: url` line exists (links.js in
  // vendor-src reads the definitions once per parse). The parse of an edit
  // keeps the fragments of the tree the edit did not touch, so a definition
  // typed under a paragraph left the `[foo]` above it as text: the editor
  // starts the parse over when the set of definitions changes. The filler
  // keeps the paragraph more than 128 characters from the edit: closer than
  // that CodeMirror keeps no fragment at all (TreeFragment.applyChanges and
  // its minGap), and the test would pass with nothing started over.
  const filler = Array.from({ length: 40 }, () => "Filler.").join(" ");
  const h = await open({ text: "See [foo] here.\n\n" + filler + "\n\nEnd.\n", scores: 0 });
  const links = () =>
    h.page.evaluate(() => Array.from(document.querySelectorAll("#app .cm-line .mdm-link")).map((e) => e.textContent));
  assert.deepEqual(await links(), [], "text with no definition");
  const end = await h.page.evaluate(() => window.__mdm.view.state.doc.length);
  await setSelection(h.page, end);
  await h.page.keyboard.type("\n[foo]: https://foo.example");
  await sleep(400);
  // The brackets hidden: the caret is on the definition, not on the link.
  assert.deepEqual(await links(), ["foo"], "a link once its definition is typed");
  const text = await docText(h.page);
  const from = text.indexOf("[foo]: https://foo.example");
  await setSelection(h.page, [{ anchor: from, head: text.length }]);
  await h.page.keyboard.press("Backspace");
  await sleep(400);
  assert.deepEqual(await links(), [], "text again once the definition is gone");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---- Enter ----

// Each document is opened afresh: the harness answers no `applied`, so an
// `update` posted after a press would be merged with the press still
// unconfirmed, which is the sync doing its job and not what these test.
async function enterOn(text, pos) {
  const h = await open({ text, scores: 0 });
  await setSelection(h.page, pos);
  await h.page.keyboard.press("Enter");
  const out = await docText(h.page);
  assert.deepEqual(h.errors, []);
  await h.close();
  return out;
}

test("Enter beside a no-break space keeps it, on either side", { skip }, async () => {
  // CodeMirror's newline took whitespace with \s, which is U+00A0 too: the
  // space of "Op. 27" went with the press. CommonMark and Pandoc both read
  // it as content, and print it.
  const nbsp = "\u00a0";
  assert.equal(await enterOn("Op." + nbsp + "27 was written.\n", 4), "Op." + nbsp + "\n27 was written.\n");
  assert.equal(await enterOn("Op." + nbsp + "27 was written.\n", 3), "Op.\n" + nbsp + "27 was written.\n");
  // The spaces and tabs after the caret still go with the press, and the
  // indentation of the line is carried on, as before.
  assert.equal(await enterOn("  two   words\n", 5), "  two\n  words\n");
});

test("Enter on a line of one no-break space keeps the line", { skip }, async () => {
  // A line of U+00A0 is a paragraph to both readers (blank is spaces and
  // tabs alone), and used to be read as blank: the character was deleted,
  // or written back as an ASCII space through the indent.
  const nbsp = "\u00a0";
  assert.equal(await enterOn(nbsp + "\nAfter.\n", 1), nbsp + "\n\nAfter.\n");
  assert.equal(await enterOn(nbsp + "\nAfter.\n", 0), "\n" + nbsp + "\nAfter.\n");
  // Whereas a line of spaces alone is blank, and Enter at its end takes
  // them over to the new line.
  assert.equal(await enterOn("   \nAfter.\n", 3), "\n   \nAfter.\n");
});

test("Enter in a list item keeps a no-break space and carries the list on", { skip }, async () => {
  const nbsp = "\u00a0";
  assert.equal(await enterOn("- Op." + nbsp + "\n", 6), "- Op." + nbsp + "\n- \n");
  // An item of one no-break space is not an empty item.
  assert.equal(await enterOn("- " + nbsp + "\n", 3), "- " + nbsp + "\n- \n");
  // And the list gestures: a new numbered item; an empty item unmade with
  // a blank line put before the caret's line, whether it is the second
  // item or a later one (lang-markdown loosened a tight list of two first,
  // which P4 of the branch took out: see the drills below); a quote carried
  // on.
  assert.equal(await enterOn("1. one\n", 6), "1. one\n2. \n");
  assert.equal(await enterOn("1. one\n2. two\n3. \n", 17), "1. one\n2. two\n\n\n");
  assert.equal(await enterOn("1. one\n2. \n", 10), "1. one\n\n\n");
  assert.equal(await enterOn("> quoted\n", 8), "> quoted\n> \n");
});

// ---- The editing drills of the bench (section 22), Enter and deletion ----

// Presses `keys` (names, {type: text} or {chord: [modifiers], key}) with
// the caret at `pos`, or with the carets or ranges of `pos` when it is a
// list, and hands back the text, the head of the main selection and
// whether the editor still has the focus.
async function pressOn(text, pos, keys) {
  const h = await open({ text, scores: 0 });
  await setSelection(h.page, Array.isArray(pos) ? pos.map((p) => (typeof p === "number" ? { anchor: p } : p)) : pos);
  for (const key of keys) {
    if (typeof key === "string") await h.page.keyboard.press(key);
    else if (key.chord) await chord(h.page, key.chord, key.key);
    else await h.page.keyboard.type(key.type);
  }
  const out = await docText(h.page);
  const head = await h.page.evaluate(() => window.__mdm.view.state.selection.main.head);
  const focused = await h.page.evaluate(() => window.__mdm.view.hasFocus);
  const ranges = await selectionRanges(h.page);
  assert.deepEqual(h.errors, []);
  await h.close();
  return { text: out, head, focused, ranges };
}

// The control of the bar called `name` pressed `times` times with the
// selection at `pos`, as pressOn takes it. Nearly all of them are rows of a
// menu since the bar went to words, and are reached the way a hand reaches
// one, the word first (pressBar).
async function buttonOn(text, pos, name, times) {
  const h = await open({ text, scores: 0 });
  await setSelection(h.page, Array.isArray(pos) ? pos.map((p) => (typeof p === "number" ? { anchor: p } : p)) : pos);
  for (let i = 0; i < (times || 1); i++) {
    await pressBar(h.page, name);
    await sleep(120);
  }
  const out = await docText(h.page);
  const ranges = await selectionRanges(h.page);
  assert.deepEqual(h.errors, []);
  await h.close();
  return { text: out, ranges };
}
const B = { chord: ["Control"], key: "b" };
const I = { chord: ["Control"], key: "i" };
const E = { chord: ["Control"], key: "e" };
const K = { chord: ["Control"], key: "k" };

// VS Code's webview host listens for keydown on the page's window, in the
// bubble phase and whatever the page did with the default, and hands every
// key to the workbench (did-keydown in VS Code 1.133.0's host page): Ctrl+B
// set bold and hid the Explorer. The listener here stands in for it.
test("the formatting keys stop at the text, and reach VS Code from anywhere else", { skip }, async () => {
  const h = await open({ text: "one word here\n", scores: 0 });
  await h.page.evaluate(() => {
    window.__heard = [];
    window.addEventListener("keydown", (e) => {
      // The modifiers go down on their own first, and are no one's keys.
      if (e.ctrlKey && !/^(Control|Shift|Alt|Meta)$/.test(e.key)) window.__heard.push((e.shiftKey ? "Shift+" : "") + e.code);
    });
  });
  const heard = () => h.page.evaluate(() => window.__heard.splice(0));
  await setSelection(h.page, 5);
  for (const [mods, key] of [[["Control"], "b"], [["Control"], "i"], [["Control"], "e"], [["Control"], "k"]]) {
    await chord(h.page, mods, key);
  }
  assert.notEqual(await docText(h.page), "one word here\n");
  assert.deepEqual(await heard(), []);
  // The block keys too, pressed as a keyboard presses them (levelChord,
  // blockChord): VS Code keeps Ctrl+0 for Focus Side Bar and Ctrl+1 to 8
  // for its editor groups, Ctrl+2 opening a second one, and Ctrl+Shift+T
  // for Reopen Closed Editor and Ctrl+Shift+C for an external terminal, and
  // none of them may fire from the text, nor Ctrl+Shift+Q, which VS Code
  // leaves alone.
  for (const level of [0, 1, 2]) await levelChord(h.page, level);
  for (const name of ["c", "t", "q"]) await blockChord(h.page, name);
  assert.deepEqual(await heard(), []);
  // What the levels do not take is VS Code's from the text as well: a digit
  // past the sixth level, a digit of the number pad and the chord the levels
  // had until 2026-10-03. Not the pad's 0 with Ctrl, which was VS Code's way
  // back to a window at 100 and is the page's since the page has a zoom of
  // its own (2026-11-16, webview-zoom.test.js): it sets no level either, and
  // stops at the page as the zoom's other keys do.
  const before3 = await docText(h.page);
  await levelChord(h.page, 7);
  await levelChord(h.page, 0, "pad");
  await levelChord(h.page, 2, "pad");
  await blockChord(h.page, 2);
  assert.deepEqual(await heard(), ["Digit7", "Numpad2", "Shift+Digit2"]);
  assert.equal(await docText(h.page), before3);
  // A key of the pad says nothing about the next one: the row's digit is
  // answered again straight after it (on the first line, the caret having
  // gone into the code block Ctrl+Shift+C wrote).
  await setSelection(h.page, 4);
  await levelChord(h.page, 3);
  assert.equal((await docText(h.page)).slice(0, 8), "### one ");
  assert.deepEqual(await heard(), []);
  // And the other way for the two the editor gave back: a chord the page
  // does not bind is VS Code's from the text as well, which is the whole of
  // what taking U and O off is worth (Ctrl+Shift+O is its Go to Symbol).
  const before2 = await docText(h.page);
  for (const name of ["u", "o"]) await blockChord(h.page, name);
  assert.deepEqual(await heard(), ["Shift+KeyU", "Shift+KeyO"]);
  assert.equal(await docText(h.page), before2);
  // Ctrl+S is VS Code's to save, from the text as well.
  await chord(h.page, ["Control"], "s");
  assert.deepEqual(await heard(), ["KeyS"]);
  // Out of the text the key is VS Code's, and the text is left alone: the
  // same Ctrl+2 that made a heading goes to the second editor group once
  // the document is nobody's.
  const before = await docText(h.page);
  await h.page.evaluate(() => document.activeElement.blur());
  await chord(h.page, ["Control"], "b");
  await levelChord(h.page, 2);
  assert.deepEqual(await heard(), ["KeyB", "Digit2"]);
  assert.equal(await docText(h.page), before);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("Enter continues a numbered list and renumbers what follows (ED01)", { skip }, async () => {
  const out = await pressOn("1. first\n2. second\n3. third\n", 18, ["Enter"]);
  assert.equal(out.text, "1. first\n2. second\n3. \n4. third\n");
  assert.equal(out.head, 22);
});

test("Enter twice at the end of a list ends it with a blank line, so the next text is a paragraph (ED02, ED18)", { skip }, async () => {
  // A lazy continuation is what the readers made of the text typed under
  // the last item when no blank line parted them (G068).
  let out = await pressOn("- only\n- last\n", 13, ["Enter", "Enter", { type: "para" }]);
  assert.equal(out.text, "- only\n- last\n\npara\n");
  // A list of one item: the same two presses, and the list is never made
  // loose on the way (G069).
  out = await pressOn("- Violin\n", 8, ["Enter", "Enter", { type: "text" }]);
  assert.equal(out.text, "- Violin\n\ntext\n");
  // Inside a quote the blank line is the quote's.
  out = await pressOn("> - a\n", 5, ["Enter", "Enter", { type: "p" }]);
  assert.equal(out.text, "> - a\n> \n> p\n");
  // An empty nested item is unnested, with no line of spaces left behind.
  out = await pressOn("- a\n  - b\n", 9, ["Enter", "Enter"]);
  assert.equal(out.text, "- a\n  - b\n- \n");
});

test("Enter continues a task unchecked, an ordered task too, and a marker followed by a tab (ED03, G084)", { skip }, async () => {
  assert.equal((await pressOn("- [x] write tests\n", 17, ["Enter"])).text, "- [x] write tests\n- [ ] \n");
  assert.equal((await pressOn("1. [ ] Tune\n", 11, ["Enter"])).text, "1. [ ] Tune\n2. [ ] \n");
  assert.equal((await pressOn("-\tItem\n", 6, ["Enter"])).text, "-\tItem\n-\t\n");
});

test("Enter with two carets answers each on its own (ED19)", { skip }, async () => {
  // One in a list, one in a paragraph: the item continued, the paragraph
  // given a plain newline, where any caret outside markup used to send
  // every caret to the plain newline (G072).
  const text = "- apples\n\nA paragraph.\n";
  const out = await pressOn(text, [8, text.indexOf("A paragraph.") + 12], ["Enter"]);
  assert.equal(out.text, "- apples\n- \n\nA paragraph.\n\n");
});

test("Enter at the head of a heading's text opens a line above it (ED32)", { skip }, async () => {
  const out = await pressOn("## Scales again\n", 3, ["Enter"]);
  assert.equal(out.text, "\n## Scales again\n");
  assert.equal(out.head, 4);
});

test("Enter in a fence inside a quote keeps the new line in the quote (ED33)", { skip }, async () => {
  const text = "> ```js\n> let a = 1;\n> ```\n";
  const out = await pressOn(text, 20, ["Enter", { type: "let b = 2;" }]);
  assert.equal(out.text, "> ```js\n> let a = 1;\n> let b = 2;\n> ```\n");
  // And in an item, the item's indentation; a bare fence keeps CodeMirror's
  // own newline, which indents by the code's language.
  assert.equal((await pressOn("- item\n\n  ```js\n  let a = 1;\n  ```\n", 28, ["Enter"])).text, "- item\n\n  ```js\n  let a = 1;\n  \n  ```\n");
  assert.equal((await pressOn("```js\nif (a) {\n```\n", 14, ["Enter"])).text, "```js\nif (a) {\n  \n```\n");
});

test("Ctrl+Enter leaves a paragraph of two source lines whole (G084)", { skip }, async () => {
  const out = await pressOn("Line one\nline two\n\nAfter.\n", 4, [{ chord: ["Control"], key: "Enter" }]);
  assert.equal(out.text.slice(0, 19), "Line one\nline two\n\n");
  assert.ok(out.head > 18, "the caret is not below the paragraph: " + out.head);
});

test("Backspace and Delete beside a character that draws nothing take that character alone (G058)", { skip }, async () => {
  // Under the caret a soft hyphen is a mark over one character, and the keys
  // take it as they take any other.
  let out = await pressOn("soft\u00adhyphen\n", 5, ["Backspace"]);
  assert.equal(out.text, "softhyphen\n");
  assert.equal(out.head, 4);
  out = await pressOn("soft\u00adhyphen\n", 4, ["Delete"]);
  assert.equal(out.text, "softhyphen\n");
  assert.equal(out.head, 4);
});

test("a comment and a processing instruction are raw HTML to the marks and to Ctrl+Enter (G048)", { skip }, async () => {
  const text = "One.\n\n<!-- a\ncomment -->\n\n<?php echo 1; ?>\n\nTwo.\n";
  // Ctrl+B over everything wraps the prose and leaves the raw lines alone.
  let out = await pressOn(text, [{ anchor: 0, head: text.length - 1 }], [B]);
  assert.equal(out.text, "**One.**\n\n<!-- a\ncomment -->\n\n<?php echo 1; ?>\n\n**Two.**\n");
  // Ctrl+Enter on the first line of the comment leaves the comment whole.
  out = await pressOn(text, text.indexOf("<!--") + 5, [{ chord: ["Control"], key: "Enter" }]);
  assert.equal(out.text, "One.\n\n<!-- a\ncomment -->\n\n\n\n<?php echo 1; ?>\n\nTwo.\n");
});

test("Backspace after a later item's marker takes the marker and parts the line from the item above (ED06)", { skip }, async () => {
  // The readers join a line of text under an item into that item; a blank
  // line makes it the paragraph it reads as (G078).
  let out = await pressOn("- keep\n- delete my marker\n", 9, ["Backspace"]);
  assert.equal(out.text, "- keep\n\ndelete my marker\n");
  assert.equal(out.head, 8);
  // The first item of a list: its marker alone goes.
  out = await pressOn("- keep\n", 2, ["Backspace"]);
  assert.equal(out.text, "keep\n");
  // A nested item: the text stays in the item around it, as its paragraph.
  out = await pressOn("- a\n  - b\n", 8, ["Backspace"]);
  assert.equal(out.text, "- a\n\n  b\n");
  // An ordered list renumbers past the item that left it.
  out = await pressOn("1. a\n2. b\n3. c\n", 8, ["Backspace"]);
  assert.equal(out.text, "1. a\n\nb\n2. c\n");
  // A quote's mark goes the same way.
  out = await pressOn("> a\n> b\n", 6, ["Backspace"]);
  assert.equal(out.text, "> a\n\nb\n");
  // Spaces beyond the one after the marker: back to that one space first.
  out = await pressOn("- keep\n-   x\n", 11, ["Backspace"]);
  assert.equal(out.text, "- keep\n- x\n");
  assert.equal(out.head, 9);
});

test("Backspace after the marker of an empty item takes the marker and leaves the caret on its line", { skip }, async () => {
  // An empty item has no text for the item above to take in, so no blank
  // line parts the two: the line stays where it was, with the caret on it
  // (the owner, 2026-10-15: Backspace on the item Enter had just made
  // between two others put the caret on a new line below it).
  const text = "1. Three strings to tune:\n  - G\n  - D\n  - \n  - A\n";
  let out = await pressOn(text, text.indexOf("  - \n") + 4, ["Backspace"]);
  assert.equal(out.text, "1. Three strings to tune:\n  - G\n  - D\n\n  - A\n");
  assert.equal(out.head, text.indexOf("  - \n"), "the caret is not on the line the marker left");
  // At the end of a list, nested in an item, on a quote's empty line, and
  // in an ordered list, renumbered past the item that left it.
  out = await pressOn("- keep\n- \n", 9, ["Backspace"]);
  assert.equal(out.text, "- keep\n\n");
  assert.equal(out.head, 7);
  out = await pressOn("- a\n  - \n", 8, ["Backspace"]);
  assert.equal(out.text, "- a\n  \n");
  assert.equal(out.head, 6);
  out = await pressOn("> a\n> \n", 6, ["Backspace"]);
  assert.equal(out.text, "> a\n\n");
  assert.equal(out.head, 4);
  out = await pressOn("1. a\n2. \n3. c\n", 8, ["Backspace"]);
  assert.equal(out.text, "1. a\n\n2. c\n");
  assert.equal(out.head, 5);
});

test("Backspace after the hashes of a heading takes them all (ED21)", { skip }, async () => {
  const out = await pressOn("## Scales\n", 3, ["Backspace"]);
  assert.equal(out.text, "Scales\n");
  assert.equal(out.head, 0);
  // A step further in, the ordinary deletion.
  assert.equal((await pressOn("## Scales\n", 4, ["Backspace"])).text, "## cales\n");
});

test("Delete and Backspace at the edge of a hidden block open it and take nothing (ED24)", { skip }, async () => {
  const text = "Before the code.\n```text\ncode\n```\nAfter the code.\n";
  let out = await pressOn(text, 16, ["Delete"]);
  assert.equal(out.text, text, "Delete took the line break into the fence");
  assert.equal(out.head, 17, "the caret is not on the opening fence");
  out = await pressOn(text, text.indexOf("After"), ["Backspace"]);
  assert.equal(out.text, text, "Backspace took the line break into the fence");
  assert.equal(out.head, text.indexOf("After") - 1, "the caret is not at the end of the closing fence");
});

test("Backspace after an emoji with a skin tone or a keycap takes the whole glyph (G056)", { skip }, async () => {
  assert.equal((await pressOn("Thumbs \u{1F44D}\u{1F3FD} up\n", 11, ["Backspace"])).text, "Thumbs  up\n");
  assert.equal((await pressOn("Key 1\uFE0F\u20E3 end\n", 7, ["Backspace"])).text, "Key  end\n");
  // An accent alone comes off its letter, as everywhere.
  assert.equal((await pressOn("caf\u0065\u0301\n", 5, ["Backspace"])).text, "cafe\n");
});

test("Tab nests an item under the one above at its content column, and Shift+Tab brings it back (ED05)", { skip }, async () => {
  // Two columns under `- `, three under `1. `: what every reader nests by
  // (G070; the plain indent put two spaces under `1. parent`, which left
  // `2. child` beside it).
  let text = "- parent\n- child\n";
  let out = await pressOn(text, text.indexOf("child"), ["Tab"]);
  assert.equal(out.text, "- parent\n  - child\n");
  out = await pressOn(text, text.indexOf("child"), ["Tab", { chord: ["Shift"], key: "Tab" }]);
  assert.equal(out.text, text);
  text = "1. parent\n2. child\n";
  out = await pressOn(text, text.indexOf("child") + 5, ["Tab"]);
  assert.equal(out.text, "1. parent\n   1. child\n");
  assert.equal(out.head, text.indexOf("child") + 5 + 3, "the caret did not move with its text");
  // A second Tab has nothing to nest under and changes nothing; Shift+Tab
  // brings the item back, numbered after its parent again.
  out = await pressOn(text, text.indexOf("child"), ["Tab", "Tab"]);
  assert.equal(out.text, "1. parent\n   1. child\n");
  out = await pressOn(text, text.indexOf("child"), ["Tab", { chord: ["Shift"], key: "Tab" }]);
  assert.equal(out.text, text);
});

test("Tab and Shift+Tab take an item's children along and renumber the lists they cross", { skip }, async () => {
  // The children go with their item, where the plain indent left them
  // behind as its siblings.
  let text = "- Strings\n- Violin\n  - Tuning\n  - Rosin\n";
  let out = await pressOn(text, text.indexOf("Violin"), ["Tab"]);
  assert.equal(out.text, "- Strings\n  - Violin\n    - Tuning\n    - Rosin\n");
  // Inside a quote, past the quote's own mark.
  text = "> - Violin\n> - Viola\n";
  out = await pressOn(text, text.indexOf("Viola"), ["Tab"]);
  assert.equal(out.text, "> - Violin\n>   - Viola\n");
  // An ordered item nested starts a list of its own at one, and the items
  // it leaves behind close up.
  text = "1. a\n2. b\n3. c\n";
  out = await pressOn(text, text.indexOf("b"), ["Tab"]);
  assert.equal(out.text, "1. a\n   1. b\n2. c\n");
  // Joining the nested list the item above ends with: numbered on from it.
  text = "1. a\n   1. a1\n2. b\n3. c\n";
  out = await pressOn(text, text.indexOf("b"), ["Tab"]);
  assert.equal(out.text, "1. a\n   1. a1\n   2. b\n2. c\n");
  // Out again: after the item that held it, numbered on from it, and the
  // siblings left behind are its children now, numbered from one.
  text = "1. Tune\n   1. Low E\n   2. High E\n2. Play\n";
  out = await pressOn(text, text.indexOf("Low"), [{ chord: ["Shift"], key: "Tab" }]);
  assert.equal(out.text, "1. Tune\n2. Low E\n   1. High E\n3. Play\n");
  // A top-level item has nowhere to go.
  out = await pressOn("- a\n- b\n", 5, [{ chord: ["Shift"], key: "Tab" }]);
  assert.equal(out.text, "- a\n- b\n");
  // A selection over two items takes both.
  text = "- a\n- b\n- c\n";
  out = await pressOn(text, [{ anchor: text.indexOf("b"), head: text.indexOf("c") + 1 }], ["Tab"]);
  assert.equal(out.text, "- a\n  - b\n  - c\n");
});

test("Tab in prose puts a tab at the caret and never makes code of the paragraph (ED20)", { skip }, async () => {
  const text = "First paragraph.\n\nA line of prose that must stay prose.\n";
  let out = await pressOn(text, text.indexOf("that"), ["Tab", "Tab"]);
  assert.equal(out.text, "First paragraph.\n\nA line of prose \t\tthat must stay prose.\n");
  // At the head of the line's text nothing is written, since four columns
  // there would make an indented code block of the paragraph; the key is
  // taken all the same, so the focus stays in the editor.
  out = await pressOn(text, text.indexOf("A line"), ["Tab", "Tab"]);
  assert.equal(out.text, text);
  assert.equal(out.focused, true, "Tab moved the focus out of the editor");
  // In a fence, the unit of indentation at the caret, and Shift+Tab takes
  // one unit off the head of the line.
  out = await pressOn("```python\nx = 1\n```\n", 12, ["Tab"]);
  assert.equal(out.text, "```python\nx   = 1\n```\n");
  out = await pressOn("```python\n  x = 1\n```\n", 14, [{ chord: ["Shift"], key: "Tab" }]);
  assert.equal(out.text, "```python\nx = 1\n```\n");
});

test("Ctrl+B with the caret inside bold takes the bold off, and at its end steps out of it (ED07, ED22)", { skip }, async () => {
  let text = "This is **already bold** text.\n";
  let out = await pressOn(text, text.indexOf("ready"), [B]);
  assert.equal(out.text, "This is already bold text.\n");
  assert.equal(out.head, text.indexOf("ready") - 2);
  // Italic and code take off the run of their own kind.
  out = await pressOn("An *italic* word\n", 6, [I]);
  assert.equal(out.text, "An italic word\n");
  out = await pressOn("Run `make all` now\n", 8, [E]);
  assert.equal(out.text, "Run make all now\n");
  // Bold typed after Ctrl+B is closed by the next Ctrl+B, a step past the
  // closing marks, and no empty pair is left (ED22).
  out = await pressOn("Say\n", 3, [B, { type: "loud" }, B, { type: " soft" }]);
  assert.equal(out.text, "Say**loud** soft\n");
  out = await pressOn("Say\n", 3, [E, { type: "loud" }, E, { type: " soft" }]);
  assert.equal(out.text, "Say`loud` soft\n");
  // A caret in the middle of a word wraps the word.
  out = await pressOn("Make this longer.\n", 7, [B]);
  assert.equal(out.text, "Make **this** longer.\n");
});

test("Ctrl+B and Ctrl+I on a selection write marks the readers read as meant (ED08)", { skip }, async () => {
  // Spaces at the edge of the selection stay outside the marks.
  let out = await pressOn("word next\n", [{ anchor: 0, head: 5 }], [B]);
  assert.equal(out.text, "**word** next\n");
  // Across two paragraphs, or two items: each line's own text is wrapped.
  out = await pressOn("First paragraph.\n\nSecond paragraph.\n", [{ anchor: 0, head: 35 }], [B]);
  assert.equal(out.text, "**First paragraph.**\n\n**Second paragraph.**\n");
  out = await pressOn("- one\n- two\n", [{ anchor: 0, head: 11 }], [B]);
  assert.equal(out.text, "- **one**\n- **two**\n");
  // A selection running out of a bold run extends the run over it.
  let text = "a **bold** word\n";
  out = await pressOn(text, [{ anchor: text.indexOf("ld**"), head: text.indexOf("rd") }], [B]);
  assert.equal(out.text, "a **bold wo**rd\n");
  // Ctrl+I on the text of a bold run makes it bold italic, not italic.
  out = await pressOn("**forte**\n", [{ anchor: 2, head: 7 }], [I]);
  assert.equal(out.text, "***forte***\n");
  // Italic over a selection that starts in bold and runs past it (ED08).
  text = "Some **half bold** plain words.\n";
  out = await pressOn(text, [{ anchor: text.indexOf("half"), head: text.indexOf("plain") + 5 }], [I]);
  assert.equal(out.text, "Some ***half bold** plain* words.\n");
  // A selection inside a bold run comes out of it, the spaces beside it
  // left outside the marks.
  text = "**already bold text**\n";
  out = await pressOn(text, [{ anchor: text.indexOf("bold"), head: text.indexOf("bold") + 4 }], [B]);
  assert.equal(out.text, "**already** bold **text**\n");
  // Code holding a backtick gets a longer fence.
  out = await pressOn("a`b\n", [{ anchor: 0, head: 3 }], [E]);
  assert.equal(out.text, "``a`b``\n");
});

test("the mark keys and buttons write nothing into code or maths in a line, nor at a caret in a fence", { skip }, async () => {
  // A mark there is a character and marks nothing: Ctrl+B wrote `**` into a
  // code span over a selection and around the word at a caret, and a caret
  // on a line of a fence had its word wrapped as prose, where a selection
  // there was already left alone (found 2026-09-29, the twins of the mark
  // typed over a selection).
  const code = "a `let x` b\n";
  let out = await pressOn(code, [{ anchor: 3, head: 8 }], [B]);
  assert.equal(out.text, code);
  out = await pressOn(code, 5, [B]);
  assert.equal(out.text, code);
  out = await pressOn("a $x+y$ b\n", 4, [I]);
  assert.equal(out.text, "a $x+y$ b\n");
  out = await pressOn("```js\nlet x = 1;\n```\n", 7, [B]);
  assert.equal(out.text, "```js\nlet x = 1;\n```\n");
  out = await buttonOn(code, 5, "highlight");
  assert.equal(out.text, code);
  // A selection holding a whole code span is wrapped with it, and one that
  // runs out of a fence into prose still wraps the prose.
  out = await pressOn(code, [{ anchor: 0, head: 11 }], [B]);
  assert.equal(out.text, "**a `let x` b**\n");
  out = await pressOn("```js\nx\n```\n\nProse.\n", [{ anchor: 6, head: 19 }], [B]);
  assert.equal(out.text, "```js\nx\n```\n\n**Prose.**\n");
});

test("Ctrl+K edits the link around the caret instead of nesting one, and makes a selected address the destination (ED29)", { skip }, async () => {
  let text = "Read [the standard](https://abcnotation.com/wiki) first.\n";
  let out = await pressOn(text, text.indexOf("standard"), [K]);
  assert.equal(out.text, text);
  assert.deepEqual(out.ranges, [[text.indexOf("https"), text.indexOf(")")]]);
  // An empty address: the caret between its parentheses.
  text = "See [here]() now.\n";
  out = await pressOn(text, 6, [K]);
  assert.equal(out.text, text);
  assert.deepEqual(out.ranges, [[11, 11]]);
  // An address selected goes where the address goes, the caret in the label.
  text = "See https://abcnotation.com today.\n";
  out = await pressOn(text, [{ anchor: 4, head: 27 }], [K]);
  assert.equal(out.text, "See [](https://abcnotation.com) today.\n");
  assert.deepEqual(out.ranges, [[5, 5]]);
  // Words selected are the label, the caret where the address goes.
  out = await pressOn("See here now.\n", [{ anchor: 4, head: 8 }], [K]);
  assert.equal(out.text, "See [here]() now.\n");
  assert.deepEqual(out.ranges, [[11, 11]]);
});

test("a toolbar button works on the selection where it is, in a table cell or over inline maths (G064)", { skip }, async () => {
  let text = "| a | b |\n|---|---|\n| cell | 2 |\n\nAfter.\n";
  let out = await buttonOn(text, [{ anchor: text.indexOf("cell"), head: text.indexOf("cell") + 4 }], "bold");
  assert.equal(out.text, "| a | b |\n|---|---|\n| **cell** | 2 |\n\nAfter.\n");
  text = "Energy $E=mc^2$ is famous.\n";
  out = await buttonOn(text, [{ anchor: 7, head: 15 }], "bold");
  assert.equal(out.text, "Energy **$E=mc^2$** is famous.\n");
});

test("the list buttons change the kind of a list, take it off again, and leave blank lines and quote marks as they are (ED23)", { skip }, async () => {
  const text = "- Violin\n- Viola\n\n> Cello\n";
  let out = await buttonOn(text, [{ anchor: 0, head: text.length }], "ordered-list");
  assert.equal(out.text, "1. Violin\n2. Viola\n\n> 3. Cello\n");
  out = await buttonOn("1. Violin\n2. Viola\n\n> 3. Cello\n", [{ anchor: 0, head: 29 }], "unordered-list");
  assert.equal(out.text, "- Violin\n- Viola\n\n> - Cello\n");
  out = await buttonOn("- Violin\n- Viola\n\n> - Cello\n", [{ anchor: 0, head: 27 }], "unordered-list");
  assert.equal(out.text, "Violin\nViola\n\n> Cello\n");
  // A heading's hashes make way for the marker, and a task box keeps its
  // place behind the new one.
  out = await buttonOn("# Cello\n", 3, "unordered-list");
  assert.equal(out.text, "- Cello\n");
  out = await buttonOn("- [ ] Violin\n", 8, "ordered-list");
  assert.equal(out.text, "1. [ ] Violin\n");
  // The numbers run from one over the lines taken, blank lines not counted.
  out = await buttonOn("Flute\n\nOboe\n", [{ anchor: 0, head: 12 }], "ordered-list");
  assert.equal(out.text, "1. Flute\n\n2. Oboe\n");
});

test("the strikethrough button writes Pandoc's ~~ and takes it off by the same rules as bold", { skip }, async () => {
  let out = await buttonOn("Some words here.\n", [{ anchor: 5, head: 10 }], "strikethrough");
  assert.equal(out.text, "Some ~~words~~ here.\n");
  // A caret inside the run takes its marks off; one inside a word wraps it.
  out = await buttonOn("Some ~~words~~ here.\n", 9, "strikethrough");
  assert.equal(out.text, "Some words here.\n");
  out = await buttonOn("Some words here.\n", 7, "strikethrough");
  assert.equal(out.text, "Some ~~words~~ here.\n");
  // Not the single ~ of a subscript, which is Pandoc's and stays.
  out = await buttonOn("H~2~O is water.\n", [{ anchor: 6, head: 8 }], "strikethrough");
  assert.equal(out.text, "H~2~O ~~is~~ water.\n");
});

// Pandoc's bracketed span, `[x]{.mark}`, which the page writes as `<mark>`
// (checked with the Pandoc 3.8.3 that the Quarto here ships: `==x==` comes
// out as the four equals signs, so it is not this). The edit is not a pair
// of marks, so it has its own shape. The underline button that wrote the
// other span was taken off on 2026-09-19; what it wrote is still read, which
// AT01 in webview-markdown.test.js holds.
test("the highlight button writes Pandoc's bracketed span, and takes it off again", { skip }, async () => {
  let out = await buttonOn("Some words here.\n", [{ anchor: 5, head: 10 }], "highlight");
  assert.equal(out.text, "Some [words]{.mark} here.\n");
  // A caret inside the span takes it off, class and brackets and attribute.
  out = await buttonOn("Some [words]{.mark} here.\n", 8, "highlight");
  assert.equal(out.text, "Some words here.\n");
  // A caret inside a word wraps the word, as the marks do.
  out = await buttonOn("Some words here.\n", 7, "highlight");
  assert.equal(out.text, "Some [words]{.mark} here.\n");
  // Nowhere to wrap: an empty span with the caret inside it, to type into.
  out = await buttonOn("Words here.\n", 0, "highlight");
  assert.equal(out.text, "[]{.mark}Words here.\n");
  assert.deepEqual(out.ranges, [[1, 1]]);
  // Each line's own text across a selection that spans lines, as the marks
  // do, and blank lines left alone.
  out = await buttonOn("Flute\n\nOboe\n", [{ anchor: 0, head: 12 }], "highlight");
  assert.equal(out.text, "[Flute]{.mark}\n\n[Oboe]{.mark}\n");
  // Not where no mark belongs: inside a fence the line is code.
  out = await buttonOn("```\nx\n```\n", [{ anchor: 4, head: 5 }], "highlight");
  assert.equal(out.text, "```\nx\n```\n");
});

// One button writes a span now, and the shape of the edit is still the
// general one: a class joins the attribute of the span the range is already
// in instead of nesting a second span, and the span goes with its last
// class. The document that proves it is one written by hand with both
// classes, which Pandoc reads and the editor draws whether or not a button
// writes it.
test("a class joins the span it finds instead of nesting, and the last one off takes the span", { skip }, async () => {
  const sel = [{ anchor: 5, head: 10 }];
  // Onto a span that is already there: one attribute, two classes.
  let out = await buttonOn("Some [words]{.underline} here.\n", sel, "highlight");
  assert.equal(out.text, "Some [words]{.underline .mark} here.\n");
  // Off again, and the other class keeps the span with no space at the brace.
  out = await buttonOn("Some [words]{.underline .mark} here.\n", 8, "highlight");
  assert.equal(out.text, "Some [words]{.underline} here.\n");
  out = await buttonOn("Some [words]{.mark .underline} here.\n", 8, "highlight");
  assert.equal(out.text, "Some [words]{.underline} here.\n");
  // And the last class takes the span with it.
  out = await buttonOn("Some [words]{.mark} here.\n", 8, "highlight");
  assert.equal(out.text, "Some words here.\n");
});

// Pandoc's superscript and subscript, `x^2^` and `H~2~O`, which the editor
// draws raised and lowered and the page writes as <sup> and <sub>. The pair
// came to the bar on 2026-09-19 (design-annotation-icons.html). Two things
// are theirs alone and were measured on the pandoc 3.8.3 the Quarto here
// ships: neither mark carries a bare space, so a space inside goes in as
// `\ ` (a no-break space on the page), and neither carries a bracket at the
// head of its content, since `x^[b]^` is an inline footnote there.
test("the superscript and subscript buttons write Pandoc's marks, and escape what cannot stand inside them", { skip }, async () => {
  let out = await buttonOn("The 2nd violin.\n", [{ anchor: 5, head: 7 }], "superscript");
  assert.equal(out.text, "The 2^nd^ violin.\n");
  // A caret inside the run takes its marks off again.
  out = await buttonOn("The 2^nd^ violin.\n", 7, "superscript");
  assert.equal(out.text, "The 2nd violin.\n");
  out = await buttonOn("H2O is water.\n", [{ anchor: 1, head: 2 }], "subscript");
  assert.equal(out.text, "H~2~O is water.\n");
  out = await buttonOn("H~2~O is water.\n", 2, "subscript");
  assert.equal(out.text, "H2O is water.\n");
  // A space inside the content is escaped, and the escape comes off with
  // the marks.
  out = await buttonOn("x a b y\n", [{ anchor: 2, head: 5 }], "superscript");
  assert.equal(out.text, "x ^a\\ b^ y\n");
  out = await buttonOn("x ^a\\ b^ y\n", 4, "superscript");
  assert.equal(out.text, "x a b y\n");
  // And a bracket at the head of it, which would be an inline footnote.
  out = await buttonOn("see [x] here\n", [{ anchor: 4, head: 7 }], "superscript");
  assert.equal(out.text, "see ^\\[x]^ here\n");
});

// Two tildes are the strikethrough and one is the subscript, and the two
// buttons stand three places apart on the same bar. Measured on pandoc
// 3.8.3: `~~~x~~~` is a subscript with the strikeout gone, so a subscript
// asked for over the whole text of a strikethrough cannot be written at all
// and the button leaves the run as it stands; over part of that text it is
// written, and `~~H~2~O~~` is read as the strikeout of H, a subscript 2 and
// an O.
test("the subscript button never writes the strikethrough's pair of tildes", { skip }, async () => {
  let out = await buttonOn("a ~~x~~ b\n", [{ anchor: 4, head: 5 }], "subscript");
  assert.equal(out.text, "a ~~x~~ b\n");
  out = await buttonOn("a ~~H2O~~ b\n", [{ anchor: 5, head: 6 }], "subscript");
  assert.equal(out.text, "a ~~H~2~O~~ b\n");
  // And the strikethrough button is still the one that writes two, over a
  // subscript's single tildes.
  out = await buttonOn("H~2~O is water.\n", [{ anchor: 6, head: 8 }], "strikethrough");
  assert.equal(out.text, "H~2~O ~~is~~ water.\n");
});

// The third of the bracketed spans the editor draws, the same gesture as the
// highlight (toggleSpan), which is what the sheet argued for: the class
// joins the attribute of a span the range is already in instead of nesting a
// second one.
test("the small caps button writes Pandoc's span and joins the one it finds", { skip }, async () => {
  let out = await buttonOn("Some words here.\n", [{ anchor: 5, head: 10 }], "small-caps");
  assert.equal(out.text, "Some [words]{.smallcaps} here.\n");
  out = await buttonOn("Some [words]{.smallcaps} here.\n", 8, "small-caps");
  assert.equal(out.text, "Some words here.\n");
  out = await buttonOn("Some [words]{.mark} here.\n", [{ anchor: 5, head: 10 }], "small-caps");
  assert.equal(out.text, "Some [words]{.mark .smallcaps} here.\n");
});

// The six of the Insert menu (design-annotation-icons.html, the set the
// owner picked). They were one menu button, then six buttons closing the
// first row of a bar in two rows, and are the rows under the word Insert
// since the bar went to words (2026-10-13).
async function insertOn(text, pos, row) {
  const h = await open({ text, scores: 0 });
  await setSelection(h.page, Array.isArray(pos) ? pos.map((p) => (typeof p === "number" ? { anchor: p } : p)) : pos);
  await pressBar(h.page, "insert-" + row);
  await sleep(120);
  const out = await docText(h.page);
  const ranges = await selectionRanges(h.page);
  const open_ = await h.page.$$eval("#app .mdm-toolbar__item--open", (els) => els.length);
  const focused = await h.page.evaluate(() => !!document.activeElement.closest(".cm-content"));
  assert.deepEqual(h.errors, []);
  await h.close();
  return { text: out, ranges, open: open_, focused };
}

// The bar is one row: the outline, and seven words that are each a menu
// (variant A of design-toolbar.html, the owner's pick of 2026-10-13, built in
// two rounds that day: the six words of the text, and then Score, beside
// Page, which took in the buttons of the music that had been left at the far
// end of the row). It stood in two rows of buttons from 2026-09-19, 65px of
// chrome over the text, and is 35px. Nothing stands on it but the outline's
// button and the words, and, while the zoom is not 100, the reading of it at
// the right end of the row (2026-11-16, webview-zoom.test.js). In a pane too
// narrow for the row the words that do not fit take the next one, each whole.
test("the bar is one row, seven words after the outline and nothing else, but the zoom while it is not 100", { skip }, async () => {
  const h = await open({ text: "Text.\n", scores: 0 });
  const seen = () =>
    h.page.evaluate(() => {
      const bar = document.querySelector("#app .mdm-toolbar");
      const box = (el) => {
        const b = el.getBoundingClientRect();
        return { top: Math.round(b.top), left: Math.round(b.left), right: Math.round(b.right) };
      };
      return {
        height: bar.getBoundingClientRect().height,
        inner: Math.round(bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingRight)),
        outline: box(bar.querySelector(':scope > .mdm-toolbar__item > button[data-type="outline"]')),
        // What is drawn: the reading of the zoom is there at 100 and not
        // drawn.
        words: [...bar.querySelectorAll(":scope > .mdm-toolbar__item > .mdm-word")].filter((w) => w.getClientRects().length).map((w) => Object.assign({ name: w.textContent }, box(w))),
        // Whatever stands on the bar itself, the rows of its menus apart.
        controls: [...bar.querySelectorAll("button")].filter((b) => !b.closest(".mdm-menu") && b.getClientRects().length).map((b) => b.getAttribute("data-type")),
      };
    });
  for (const width of [900, 1400]) {
    await h.page.setViewport({ width, height: 900 });
    await sleep(250);
    const s = await seen();
    assert.deepEqual(s.words.map((w) => w.name), ["Edit", "Format", "Paragraph", "Insert", "Page", "Score", "Export"], width + ": the words");
    assert.deepEqual(
      s.controls,
      ["outline", "menu-edit", "menu-format", "menu-paragraph", "menu-insert", "menu-page", "menu-score", "menu-export"],
      width + ": what stands on the bar"
    );
    const tops = [...new Set([s.outline].concat(s.words).map((c) => c.top))];
    assert.equal(tops.length, 1, width + ": the bar is not one row: " + tops);
    // A row of 28px controls, 3px of padding over and under it, and the rule.
    assert.equal(s.height, 35, width + ": the bar is " + s.height + "px tall");
    const run = [Object.assign({ name: "the outline" }, s.outline)].concat(s.words);
    for (let i = 1; i < run.length; i++) {
      assert.ok(run[i - 1].right <= run[i].left, width + ": " + run[i].name + " does not come after " + run[i - 1].name);
    }
  }
  // At another zoom the reading of it comes on the same row, at its right
  // end, and the bar keeps its height; back at 100 it goes.
  await postSettings(h.page, { zoom: 125 });
  await sleep(200);
  const zoomed = await seen();
  assert.deepEqual(zoomed.words.map((w) => w.name), ["Edit", "Format", "Paragraph", "Insert", "Page", "Score", "Export", "125%"]);
  assert.equal(zoomed.controls[zoomed.controls.length - 1], "zoom-reading");
  assert.equal(new Set(zoomed.words.map((w) => w.top)).size, 1, "the reading is not on the row of the words");
  assert.equal(zoomed.words[7].right, zoomed.inner, "the reading is not at the right end of the row");
  assert.equal(zoomed.height, 35);
  await postSettings(h.page, { zoom: 100 });
  await sleep(200);
  assert.equal((await seen()).words.length, 7);
  // Too narrow for the whole row: the words that do not fit take the next,
  // and none is cut by the pane's edge.
  await h.page.setViewport({ width: 420, height: 900 });
  await sleep(250);
  const narrow = await seen();
  const wordTops = [...new Set(narrow.words.map((w) => w.top))];
  assert.equal(wordTops.length, 2, "at " + 420 + "px the words are on " + wordTops.length + " rows, so this reads nothing");
  for (const w of narrow.words) assert.ok(w.right <= narrow.inner, "at " + 420 + "px " + w.name + " is cut by the pane's edge");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A word opens its menu on a press and shuts it on a second one, as every
// drop-down of the bar does, and the menu goes away on Escape and on a press
// anywhere else. The word whose menu is open stands on the disc of a held
// state, which is the whole of the mark. And the manners of a menu bar:
// once a press has opened one menu, the pointer coming to another word opens
// that one in its place, so the row can be looked along without a press on
// each; with nothing open the pointer opens nothing. A press on a word whose
// menu the pointer has just opened leaves it open, where a menu bar would
// shut it: a hand that goes from one word to press another means to see the
// second one's menu, and the pointer gets there before the press does.
test("a word opens its menu on a press, and with one open the pointer on another word opens that one", { skip }, async () => {
  const h = await open({ text: "Some words here.\n", scores: 0 });
  const open_ = () =>
    h.page.evaluate(() =>
      [...document.querySelectorAll("#app .mdm-toolbar__item--open")].map((item) => {
        const b = item.querySelector(":scope > button");
        return [b.getAttribute("data-type"), getComputedStyle(item.querySelector(":scope > .mdm-menu")).display, getComputedStyle(b).backgroundColor];
      })
    );
  const ground = (name, state) =>
    h.page.evaluate(
      (name, state) => {
        // What the two steps of the brass ladder come to on this bar.
        const probe = document.createElement("span");
        probe.style.background = "color-mix(in srgb, var(--mdm-play-accent) " + state + "%, transparent)";
        document.querySelector("#app .mdm-toolbar").appendChild(probe);
        const want = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return [getComputedStyle(document.querySelector('#app button[data-type="' + name + '"]')).backgroundColor, want];
      },
      name,
      state
    );
  const over = async (name) => {
    const at = await h.page.evaluate((n) => {
      const b = document.querySelector('#app button[data-type="' + n + '"]').getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    }, name);
    await h.page.mouse.move(at.x, at.y);
    await sleep(80);
  };
  // Nothing open: the pointer along the words opens nothing.
  for (const name of ["menu-edit", "menu-format", "menu-page"]) await over(name);
  assert.deepEqual(await open_(), [], "the pointer alone opened a menu");
  // Under the pointer a word wears the wash, and no more.
  let [is, want] = await ground("menu-page", 12);
  assert.equal(is, want, "a word under the pointer does not wear the wash");

  // Words that work on no caret: with nobody in the document, Format,
  // Paragraph and Insert are greyed (atCaret in main.js, 2026-11-26).
  await h.page.click('#app button[data-type="menu-score"]');
  await sleep(80);
  let seen = await open_();
  assert.deepEqual(seen.map((s) => s.slice(0, 2)), [["menu-score", "block"]]);
  [is, want] = await ground("menu-score", 22);
  assert.equal(is, want, "the word whose menu is open does not stand on the disc");
  // The focus stays where it was: the bar is not somewhere to be, and it
  // makes no document somebody's. Nobody has been in this one yet, and it
  // stays so (it went into the text here until 2026-11-20, which is how a
  // score at the top of duet.mdm opened under a press on Score); the half
  // with somebody in it is read after the press in the text, below.
  assert.equal(await h.page.evaluate(() => window.__mdm.view.hasFocus), false, "opening a menu put a caret in a document nobody had been in");

  // The pointer on another word, with no press.
  await over("menu-page");
  assert.deepEqual((await open_()).map((s) => s.slice(0, 2)), [["menu-page", "block"]], "the pointer on Page did not open it in place of Score");
  await over("menu-edit");
  assert.deepEqual((await open_()).map((s) => s.slice(0, 2)), [["menu-edit", "block"]]);
  // Not on a button of the bar: the outline is not a menu, and the menu that
  // was open stays.
  await over("outline");
  assert.deepEqual((await open_()).map((s) => s.slice(0, 2)), [["menu-edit", "block"]], "the pointer on a button shut the menu");

  // A press on the word the pointer opened leaves its menu open; the press
  // after that one shuts it, and the pointer opens nothing after.
  await h.page.click('#app button[data-type="menu-edit"]');
  await sleep(80);
  assert.deepEqual((await open_()).map((s) => s.slice(0, 2)), [["menu-edit", "block"]], "a press shut the menu the pointer had just opened");
  await h.page.click('#app button[data-type="menu-edit"]');
  await sleep(80);
  assert.deepEqual(await open_(), [], "a second press left the menu open");
  await over("menu-score");
  assert.deepEqual(await open_(), [], "the pointer opened a menu after the last one was shut");

  // Escape, and a press in the text.
  await h.page.click('#app button[data-type="menu-page"]');
  await sleep(80);
  assert.equal((await open_()).length, 1);
  await h.page.keyboard.press("Escape");
  await sleep(80);
  assert.deepEqual(await open_(), [], "Escape left the menu open");
  await h.page.click('#app button[data-type="menu-page"]');
  await sleep(80);
  await clickAt(h.page, 3);
  assert.deepEqual(await open_(), [], "a press in the text left the menu open");
  // With a caret in the text, a menu opened leaves the focus there.
  await h.page.click('#app button[data-type="menu-page"]');
  await sleep(80);
  assert.equal(await h.page.evaluate(() => window.__mdm.view.hasFocus), true, "opening a menu took the focus off the text");
  await h.page.keyboard.press("Escape");
  await sleep(80);

  // A press on another word, with one open, ends with that one open and no
  // other: the way a hand that does not know the pointer is enough does it.
  await h.page.click('#app button[data-type="menu-edit"]');
  await h.page.click('#app button[data-type="menu-export"]');
  await sleep(80);
  assert.deepEqual((await open_()).map((s) => s[0]), ["menu-export"]);
  // And the same press again shuts it.
  await h.page.click('#app button[data-type="menu-export"]');
  await sleep(80);
  assert.deepEqual(await open_(), []);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// Rows of the Page menu lead to more, the themes and the languages among
// them, and say so with the arrowhead at their far edge. The submenu opens beside its
// row when the pointer comes to the row, and on a press; it stays up while
// the pointer crosses the rows under its own on the way to it, which is a
// diagonal, and goes when the pointer has stayed on another row. A press on
// one of its rows does what the row says and puts every menu away.
test("a row that leads to more opens its submenu beside it, and the pointer may cross other rows on the way in", { skip }, async () => {
  const h = await open({ text: "Some words here.\n", scores: 0, seed: { themes: [{ name: "Monokai", kind: "dark" }] } });
  const center = (name) =>
    h.page.evaluate((n) => {
      const b = document.querySelector('#app button[data-type="' + n + '"]').getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2, left: b.left, right: b.right, top: b.top, bottom: b.bottom };
    }, name);
  // Two of the rows of the Page menu that lead to more, each with its
  // submenu: the themes and the languages. The zoom's (above them) and the
  // faces' (between them, since the face became a list, 2026-11-16) open
  // the same way and are named below.
  const subs = () =>
    h.page.evaluate(() =>
      [...document.querySelectorAll('#app .mdm-toolbar button[data-type="menu-page"] + .mdm-menu > .mdm-menu__group')]
        .filter((g) => /^mdm-(theme|hyphenation)$/.test(g.querySelector(":scope > button").getAttribute("data-type")))
        .map((g) => {
        const row = g.querySelector(":scope > button");
        const sub = g.querySelector(":scope > .mdm-menu");
        const s = sub.getBoundingClientRect();
        const r = row.getBoundingClientRect();
        const first = sub.querySelector(".mdm-menu__item");
        return {
          name: row.getAttribute("data-type"),
          more: !!row.querySelector(".mdm-menu__more svg"),
          shown: getComputedStyle(sub).display !== "none",
          left: s.left - g.closest(".mdm-menu").getBoundingClientRect().right,
          level: first ? Math.round(first.getBoundingClientRect().top - r.top) : null,
          washed: getComputedStyle(row).backgroundColor !== "rgba(0, 0, 0, 0)",
        };
      })
    );
  await h.page.click('#app button[data-type="menu-page"]');
  await sleep(80);
  assert.deepEqual(
    await h.page.evaluate(() =>
      [...document.querySelectorAll('#app .mdm-toolbar button[data-type="menu-page"] + .mdm-menu > .mdm-menu__group > button')].map((b) => b.getAttribute("data-type"))
    ),
    ["mdm-zoom", "mdm-theme", "mdm-text-font", "mdm-hyphenation"]
  );
  let seen = await subs();
  assert.deepEqual(seen.map((s) => [s.name, s.more, s.shown]), [["mdm-theme", true, false], ["mdm-hyphenation", true, false]]);

  // The pointer on the row: the themes, beside the panel and level with the row.
  const theme = await center("mdm-theme");
  await h.page.mouse.move(theme.x, theme.y);
  await sleep(80);
  seen = await subs();
  assert.deepEqual(seen.map((s) => s.shown), [true, false], "the pointer on Theme did not open the themes");
  assert.ok(seen[0].left >= 0 && seen[0].left <= 4, "the themes are " + seen[0].left + "px from their panel's edge");
  assert.equal(seen[0].level, 0, "the first theme is not level with the row it hangs from");

  // Down across the rows under it and into the submenu, as a hand goes to the
  // last theme: the submenu is still there when the pointer arrives. One
  // stroke, a straight line from the row to the last theme, so that the time
  // between the row it crosses and the submenu is the stroke's own and not
  // this test's; and it does cross one, leaving the panel below the row of
  // the themes.
  const last = await center("mdm-theme-4");
  const font = await center("mdm-text-font");
  const panelRight = await h.page.$eval("#app .mdm-toolbar__item--open > .mdm-menu", (el) => el.getBoundingClientRect().right);
  const leaves = theme.y + ((last.y - theme.y) * (panelRight - theme.x)) / (last.x - theme.x);
  assert.ok(leaves > font.top + 2 && leaves < font.bottom + 60, "the stroke crosses no row on its way to the submenu, so this reads nothing: " + leaves);
  await h.page.mouse.move(last.x, last.y, { steps: 10 });
  await sleep(400);
  seen = await subs();
  assert.deepEqual(seen.map((s) => s.shown), [true, false], "the themes went from under the pointer");
  // The row it hangs from keeps the wash of a row under the pointer for as
  // long as the submenu is up, with the pointer gone from it.
  assert.ok(seen[0].washed, "the row lost its wash with the pointer in its submenu");
  await h.page.mouse.click(last.x, last.y);
  await sleep(120);
  assert.deepEqual(await setSettingPosts(h.page), [{ type: "setSetting", key: "theme", value: "Monokai" }]);
  assert.equal(await h.page.$$eval("#app .mdm-toolbar__item--open, #app .mdm-menu__group--open", (els) => els.length), 0, "a press on a row of the submenu left a menu open");

  // The submenu holds itself, and not only its rows: across a row and onto
  // its own edge, where no row of it is, it is still there.
  await h.page.click('#app button[data-type="menu-page"]');
  await h.page.mouse.move(theme.x, theme.y);
  await sleep(80);
  const edge = await h.page.evaluate(() => {
    const sub = document.querySelector("#app .mdm-menu__group--open > .mdm-menu");
    const b = sub.getBoundingClientRect();
    const at = { x: b.left + b.width / 2, y: b.bottom - 2 };
    return Object.assign(at, { bare: document.elementFromPoint(at.x, at.y) === sub });
  });
  assert.ok(edge.bare, "the point picked on the submenu's edge is on one of its rows, so this reads nothing");
  await h.page.mouse.move(font.x, font.y);
  await h.page.mouse.move(edge.x, edge.y);
  await sleep(400);
  assert.deepEqual((await subs()).map((s) => s.shown), [true, false], "the themes went with the pointer on their own edge");

  // The pointer staying on another row puts the submenu away, and on the
  // other row that leads to more, opens that one in its place.
  await h.page.mouse.move(theme.x, theme.y);
  await sleep(80);
  assert.deepEqual((await subs()).map((s) => s.shown), [true, false]);
  // A row that leads nowhere, Justified text: the faces' row under Theme
  // leads to a submenu of its own since the face became a list (2026-11-16),
  // and the pointer staying on it opens the faces, as it opens the languages.
  const align = await center("mdm-text-align");
  await h.page.mouse.move(align.x, align.y);
  await h.page.waitForFunction(() => !document.querySelector("#app .mdm-menu__group--open"), { timeout: 3000 });
  const hyph = await center("mdm-hyphenation");
  await h.page.mouse.move(theme.x, theme.y);
  await sleep(80);
  await h.page.mouse.move(hyph.x, hyph.y);
  await h.page.waitForFunction(
    () => {
      const open = document.querySelectorAll("#app .mdm-menu__group--open > button");
      return open.length === 1 && open[0].getAttribute("data-type") === "mdm-hyphenation";
    },
    { timeout: 3000 }
  );

  // A press opens it too, and a second press does not shut it.
  await h.page.keyboard.press("Escape");
  await h.page.mouse.move(5, 300);
  await pressBar(h.page, "mdm-theme");
  await sleep(80);
  assert.deepEqual((await subs()).map((s) => s.shown), [true, false], "a press on Theme did not open the themes");
  await h.page.click('#app button[data-type="mdm-theme"]');
  await sleep(80);
  assert.deepEqual((await subs()).map((s) => s.shown), [true, false], "a second press on Theme shut the themes");
  // Escape puts the submenu away with its menu, and the menu opens again
  // with none.
  await h.page.keyboard.press("Escape");
  await sleep(80);
  await h.page.mouse.move(5, 300);
  await h.page.click('#app button[data-type="menu-page"]');
  await sleep(80);
  assert.deepEqual((await subs()).map((s) => s.shown), [false, false], "the menu opened with a submenu left over");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A submenu hangs to the right of its panel, and #app clips what passes its
// right edge: where the pane ends before the submenu would, it hangs to the
// left instead, and in a pane too narrow for either it is moved in over its
// own panel. Whatever the width, every row of it is inside the pane.
test("a submenu that would pass the pane's edge opens on the other side, and inside the pane at any width", { skip }, async () => {
  const h = await open({ text: "Text.\n", scores: 0 });
  const sides = [];
  for (const width of [900, 560, 430, 300, 900]) {
    await h.page.setViewport({ width, height: 900 });
    await sleep(250);
    for (const row of ["mdm-theme", "mdm-hyphenation"]) {
      await pressBar(h.page, row);
      await sleep(120);
      const m = await h.page.evaluate((row) => {
        const group = document.querySelector('#app button[data-type="' + row + '"]').parentNode;
        const sub = group.querySelector(":scope > .mdm-menu").getBoundingClientRect();
        const panel = group.closest(".mdm-menu").getBoundingClientRect();
        const pane = document.getElementById("app").getBoundingClientRect();
        return {
          shown: sub.width > 0,
          left: sub.left,
          right: sub.right,
          top: sub.top,
          bottom: sub.bottom,
          panelLeft: panel.left,
          panelRight: panel.right,
          paneLeft: pane.left,
          paneRight: pane.right,
          paneBottom: pane.bottom,
          page: document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth,
        };
      }, row);
      assert.ok(m.shown, width + ": " + row + " did not open");
      assert.ok(m.right <= m.paneRight + 0.5, width + ": " + row + " passes the right edge by " + (m.right - m.paneRight) + "px");
      assert.ok(m.left >= m.paneLeft - 0.5, width + ": " + row + " passes the left edge by " + (m.paneLeft - m.left) + "px");
      assert.ok(m.bottom <= m.paneBottom + 0.5, width + ": " + row + " passes the foot of the pane");
      assert.equal(m.page, 0, width + ": the page scrolls sideways by " + m.page + "px with " + row + " open");
      sides.push(m.left >= m.panelRight ? "right" : m.right <= m.panelLeft ? "left" : "over");
      await h.page.keyboard.press("Escape");
      await sleep(60);
    }
  }
  // The three places it can stand were all seen, and at 900px again it is
  // back at the right: nothing of a narrower pane is left on it.
  for (const side of ["right", "left", "over"]) assert.ok(sides.includes(side), "no width put a submenu " + side + ": " + sides);
  assert.deepEqual(sides.slice(0, 2), ["right", "right"]);
  assert.deepEqual(sides.slice(-2), ["right", "right"], "back at 900px the submenus are not back at the right: " + sides);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The press that puts away what is open for editing is read where it lands
// (dismissFromOutside), and a row is two presses: the word, and then the
// row. So a word over rows that work on the selection leaves the block
// open, or its row would find the selection gone; and under it a row that
// does not work on the selection puts the block away as the button it was
// did, while one that does finds the selection where it is. A word with no
// such row puts the block away at once.
test("a word over rows that work on the selection leaves the block open, and each row answers for itself", { skip }, async () => {
  const text = "Before.\n\n$$\na^2 + b^2\n$$\n\nAfter.\n";
  const h = await open({ text, scores: 0 });
  const at = text.indexOf("a^2");
  const source = () => count(h.page, ".cm-line.mdm-src-line");
  const inside = async () => {
    await h.page.keyboard.press("Escape");
    await setSelection(h.page, [{ anchor: at, head: at + 3 }]);
    await sleep(250);
    assert.ok((await source()) > 0, "the equation never opened");
  };
  // Every word over a row that works on the selection, or that reads where
  // the caret is (the switch of the score mode, under Score): pressed, the
  // source is still there.
  for (const word of ["menu-edit", "menu-format", "menu-paragraph", "menu-insert", "menu-score"]) {
    await inside();
    await h.page.click('#app button[data-type="' + word + '"]');
    await sleep(200);
    assert.ok((await source()) > 0, "a press on " + word + " put the equation away");
  }
  // And the two that have none: pressed, it is put away.
  for (const word of ["menu-page", "menu-export"]) {
    await inside();
    await h.page.click('#app button[data-type="' + word + '"]');
    await sleep(200);
    assert.equal(await source(), 0, "a press on " + word + " left the equation open");
  }
  // Under Edit, the search works on the selection and finds it: the field
  // is filled with what was selected inside the block.
  await inside();
  await pressBar(h.page, "find");
  await sleep(250);
  assert.equal(await h.page.$eval('#app .mdm-search [name="search"]', (f) => f.value), "a^2", "Find did not find the selection where it was");
  await h.page.click('#app .mdm-search [name="close"]');
  // Under the same word, the switch of Ctrl+D is not about the selection:
  // its row puts the block away, as its button did.
  await inside();
  await pressBar(h.page, "mdm-match-substring");
  await sleep(200);
  assert.equal(await source(), 0, "a row that does not work on the selection left the equation open");
  // And under Score, whose word the switch of the mode keeps exempt, a row
  // about the look of a score.
  await inside();
  await pressBar(h.page, "mdm-staff-lines");
  await sleep(200);
  assert.equal(await source(), 0, "a row of the Score menu that does not read the caret left the equation open");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The equation button is a toggle, `$` being a pair of marks like the rest
// (INLINE_KIND): the selection is wrapped, and pressed inside an equation it
// takes the dollars off.
test("the Equation button wraps the selection in dollars and takes them off again", { skip }, async () => {
  let out = await insertOn("Energy is famous.\n", [{ anchor: 0, head: 6 }], "equation");
  assert.equal(out.text, "$Energy$ is famous.\n");
  assert.equal(out.open, 0);
  assert.equal(out.focused, true);
  out = await insertOn("$Energy$ is famous.\n", 4, "equation");
  assert.equal(out.text, "Energy is famous.\n");
  // Nowhere to wrap: an empty pair with the caret inside it, to type into.
  out = await insertOn("Text.\n", 0, "equation");
  assert.equal(out.text, "$$Text.\n");
  assert.deepEqual(out.ranges, [[1, 1]]);
});

// The three that stand on lines of their own go where the code block's empty
// block goes: under the whole of the block the caret is in, never through
// it, on a blank line when the caret is on one, and inside the quote or the
// item around them.
test("the Equation block, Table and Horizontal rule buttons write a block of their own where a block belongs", { skip }, async () => {
  let out = await insertOn("Text.\n", 2, "equation-block");
  assert.equal(out.text, "Text.\n\n$$\n\n$$\n");
  assert.deepEqual(out.ranges, [[10, 10]]);
  out = await insertOn("Text.\n", 2, "table");
  assert.equal(out.text, "Text.\n\n|  |  |\n| --- | --- |\n|  |  |\n|  |  |\n");
  assert.deepEqual(out.ranges, [[9, 9]]);
  out = await insertOn("Text.\n", 2, "rule");
  assert.equal(out.text, "Text.\n\n***\n");
  assert.deepEqual(out.ranges, [[10, 10]]);
  // A paragraph of two lines is not cut in two: the rule goes under it.
  out = await insertOn("One\ntwo\n", 1, "rule");
  assert.equal(out.text, "One\ntwo\n\n***\n");
  // On a blank line the block is written there.
  out = await insertOn("Text.\n\n", 6, "rule");
  assert.equal(out.text, "Text.\n\n***\n");
  // Inside a quote the block carries the quote's mark, parted from the text
  // above by a line of the quote's own.
  out = await insertOn("> Cello\n", 3, "rule");
  assert.equal(out.text, "> Cello\n>\n> ***\n");
  // Inside a list item no blank line is written, which would be all the
  // block added to the list besides itself.
  out = await insertOn("- Violin\n", 4, "rule");
  assert.equal(out.text, "- Violin\n  ***\n");
});

// The picture row is the link gesture with a `!` in front (linkGesture), so
// what Ctrl+K does with a selection it does with one too, and a file name
// counts as an address, which is what a picture's address usually is.
test("the Picture button writes an image and puts a file name where the address goes", { skip }, async () => {
  let out = await insertOn("See here.\n", [{ anchor: 4, head: 8 }], "picture");
  assert.equal(out.text, "See ![here]().\n");
  assert.deepEqual(out.ranges, [[12, 12]]);
  out = await insertOn("score.png\n", [{ anchor: 0, head: 9 }], "picture");
  assert.equal(out.text, "![](score.png)\n");
  assert.deepEqual(out.ranges, [[2, 2]]);
  // Inside an image already, its address is selected to be typed over, and
  // no second image is nested in it.
  const text = "A ![staff](score.png) here.\n";
  out = await insertOn(text, 5, "picture");
  assert.equal(out.text, text);
  assert.deepEqual(out.ranges, [[text.indexOf("score.png"), text.indexOf(")")]]);
});

// The footnote row writes the reference after the words the caret is in,
// which is where its glyph shows it, and the note at the end of the
// document, because Pandoc reads a definition at the top level alone
// (parseFootnoteDef): nothing is written inside the quote or the item the
// caret stands in. The caret is left in the note, which is what a reader
// types next.
test("the Footnote button numbers the reference and opens its note at the end of the document", { skip }, async () => {
  let out = await insertOn("The tune is old.\n", 8, "footnote");
  assert.equal(out.text, "The tune[^1] is old.\n\n[^1]: \n");
  assert.deepEqual(out.ranges, [[28, 28]]);
  // The lowest number the document has not used, references and notes alike.
  out = await insertOn("A[^1] tune.\n\n[^1]: First.\n", 10, "footnote");
  assert.equal(out.text, "A[^1] tune[^2].\n\n[^1]: First.\n\n[^2]: \n");
  // From inside a quote the note still goes to the top level, under it.
  out = await insertOn("> Cello\n", 7, "footnote");
  assert.equal(out.text, "> Cello[^1]\n\n[^1]: \n");
});

// The music symbols, the first of the Insert group (SYMBOLS in main.js):
// notes, rests and accidentals from Unicode's musical symbols, written into
// the text as that character, which CommonMark, Pandoc and GitHub all read as
// text (the owner's call on 2026-09-23, over a code between dollars that all
// three take for maths). The list is the decision, character by character:
// a note precomposed (U+1D15F, not the black notehead and the combining stem
// that NFC turns it into, which Bravura Text and FreeSerif draw wrong), a
// dotted note as its note and the combining augmentation dot, and the flat,
// natural and sharp from the Miscellaneous Symbols block, where Unicode keeps
// them.
const SYMBOL_PANEL = [
  ["Notes", [
    ["breve", "\u{1D15C}", "Breve"],
    ["whole", "\u{1D15D}", "Whole note"],
    ["half", "\u{1D15E}", "Half note"],
    ["quarter", "\u{1D15F}", "Quarter note"],
    ["eighth", "\u{1D160}", "Eighth note"],
    ["sixteenth", "\u{1D161}", "Sixteenth note"],
    ["32nd", "\u{1D162}", "32nd note"],
    ["64th", "\u{1D163}", "64th note"],
    ["128th", "\u{1D164}", "128th note"],
  ]],
  ["Dotted notes", [
    ["dotted-whole", "\u{1D15D}\u{1D16D}", "Dotted whole note"],
    ["dotted-half", "\u{1D15E}\u{1D16D}", "Dotted half note"],
    ["dotted-quarter", "\u{1D15F}\u{1D16D}", "Dotted quarter note"],
    ["dotted-eighth", "\u{1D160}\u{1D16D}", "Dotted eighth note"],
    ["dotted-sixteenth", "\u{1D161}\u{1D16D}", "Dotted sixteenth note"],
  ]],
  ["Rests", [
    ["whole-rest", "\u{1D13B}", "Whole rest"],
    ["half-rest", "\u{1D13C}", "Half rest"],
    ["quarter-rest", "\u{1D13D}", "Quarter rest"],
    ["eighth-rest", "\u{1D13E}", "Eighth rest"],
    ["sixteenth-rest", "\u{1D13F}", "Sixteenth rest"],
    ["32nd-rest", "\u{1D140}", "32nd rest"],
    ["64th-rest", "\u{1D141}", "64th rest"],
    ["128th-rest", "\u{1D142}", "128th rest"],
  ]],
  ["Beamed notes", [
    ["beamed-eighths", "\u266B", "Beamed eighth notes"],
    ["beamed-sixteenths", "\u266C", "Beamed sixteenth notes"],
  ]],
  ["Accidentals", [
    ["double-flat", "\u{1D12B}", "Double flat"],
    ["flat", "\u266D", "Flat"],
    ["natural", "\u266E", "Natural"],
    ["sharp", "\u266F", "Sharp"],
    ["double-sharp", "\u{1D12A}", "Double sharp"],
  ]],
];

// Each family is a run of cells under its header, flush left, a family to a
// row but for the beamed pair and the accidentals, which share the last one:
// the owner's layout of 2026-09-23, over a grid that stood every dotted note,
// pair and rest under the note of its value and left the panel a ragged left
// edge. A cell's name is on the caption line under the rows, since a tooltip
// is put away while its panel is open. The panel hangs from the Music symbol
// row of the Insert menu, the last of its rows and the one that is the
// music's, under a rule: it was a button of the bar until the music went
// under the words (2026-10-13).
test("the Music symbol row of the Insert menu opens its notes, rests and accidentals, a family to a row and flush left", { skip }, async () => {
  const h = await open({ text: "Text.\n", scores: 0 });
  // Insert works where the caret is, and greys with nobody in the document.
  await setSelection(h.page, 0);
  await pressBar(h.page, "insert-symbol");
  await sleep(120);
  assert.equal(
    await h.page.$eval("#app .mdm-menu--glyphs", (panel) => getComputedStyle(panel).display !== "none" && panel.parentNode.querySelector(":scope > button").getAttribute("data-type")),
    "insert-symbol",
    "the symbols do not hang from their row"
  );
  const families = await h.page.evaluate(() => {
    const panel = document.querySelector("#app .mdm-menu--glyphs");
    const out = [];
    for (const el of panel.querySelectorAll(".mdm-menu__head, .mdm-menu__item")) {
      if (el.classList.contains("mdm-menu__head")) {
        out.push([el.textContent, []]);
        continue;
      }
      const box = el.getBoundingClientRect();
      out[out.length - 1][1].push([
        el.getAttribute("data-type").replace(/^symbol-/, ""),
        el.textContent,
        el.getAttribute("aria-label"),
        Math.round(box.left),
        Math.round(box.top),
        Math.round(box.right),
      ]);
    }
    return out;
  });
  assert.deepEqual(
    families.map(([head, cells]) => [head, cells.map((c) => c.slice(0, 3))]),
    SYMBOL_PANEL
  );
  const row = new Map(families);
  for (const [head, cells] of families) {
    assert.equal(new Set(cells.map((c) => c[4])).size, 1, head + " is not one row");
  }
  const left = (head) => row.get(head)[0][3];
  const top = (head) => row.get(head)[0][4];
  for (const head of ["Dotted notes", "Rests", "Beamed notes"]) {
    assert.equal(left(head), left("Notes"), head + " does not start at the edge the notes start at");
  }
  assert.ok(
    top("Notes") < top("Dotted notes") && top("Dotted notes") < top("Rests") && top("Rests") < top("Beamed notes"),
    "the families are not one under the other"
  );
  assert.equal(top("Accidentals"), top("Beamed notes"), "the accidentals do not share the beamed pair's row");
  const pair = row.get("Beamed notes");
  assert.ok(left("Accidentals") > pair[pair.length - 1][5], "the accidentals do not stand beside the beamed pair");
  const caption = () => h.page.$eval("#app .mdm-menu--glyphs .mdm-menu__caption", (c) => c.textContent);
  assert.equal(await caption(), "\u00a0");
  await h.page.hover('#app .mdm-menu [data-type="symbol-dotted-quarter"]');
  await sleep(60);
  assert.equal(await caption(), "Dotted quarter note");
  // A name is a cell's: the pointer on the row the panel hangs from, or on
  // another row of the menu, names nothing.
  await h.page.hover('#app .mdm-toolbar button[data-type="insert-symbol"]');
  await sleep(60);
  assert.equal(await caption(), "\u00a0", "the caption names something that is not a symbol");
  await h.page.hover('#app .mdm-menu [data-type="symbol-dotted-quarter"]');
  await sleep(60);
  // Blank again when the panel opens anew: a click on a cell hides the panel
  // under the pointer, with the name it was showing still on it.
  await h.page.click('#app .mdm-menu [data-type="symbol-dotted-quarter"]');
  await sleep(120);
  await pressBar(h.page, "insert-symbol");
  await sleep(120);
  assert.equal(await caption(), "\u00a0");
  assert.deepEqual(h.errors, []);
  await h.close();
});

async function symbolOn(text, pos, name) {
  const h = await open({ text, scores: 0 });
  await setSelection(h.page, Array.isArray(pos) ? pos.map((p) => (typeof p === "number" ? { anchor: p } : p)) : pos);
  // The word, the row, and the cell: three presses, and the selection is
  // still where it was for the third (every one of them is exempt from the
  // press that puts a block away).
  await pressBar(h.page, "symbol-" + name);
  await sleep(120);
  const out = await docText(h.page);
  const ranges = await selectionRanges(h.page);
  const open_ = await h.page.$$eval("#app .mdm-toolbar__item--open, #app .mdm-menu__group--open", (els) => els.length);
  const focused = await h.page.evaluate(() => !!document.activeElement.closest(".cm-content"));
  assert.deepEqual(h.errors, []);
  await h.close();
  return { text: out, ranges, open: open_, focused };
}

// What a key does with a character: in at the caret, over a selection, at
// every caret, with the caret after it and the keyboard back in the text.
test("a music symbol goes in at every caret and over a selection, with the caret after it", { skip }, async () => {
  let out = await symbolOn("A crotchet: .\n", 12, "quarter");
  assert.equal(out.text, "A crotchet: \u{1D15F}.\n");
  assert.deepEqual(out.ranges, [[14, 14]]);
  assert.equal(out.open, 0);
  assert.equal(out.focused, true);
  // Two code points, four code units: the caret lands after the dot.
  out = await symbolOn("Tempo =60\n", 6, "dotted-quarter");
  assert.equal(out.text, "Tempo \u{1D15F}\u{1D16D}=60\n");
  assert.deepEqual(out.ranges, [[10, 10]]);
  out = await symbolOn("Bb and Eb.\n", [{ anchor: 1, head: 2 }, { anchor: 8, head: 9 }], "flat");
  assert.equal(out.text, "B\u266D and E\u266D.\n");
  assert.deepEqual(out.ranges, [[2, 2], [9, 9]]);
  // Inside a block open for editing, which the three presses leave open: the
  // symbol goes into the equation's source, and not under it.
  out = await symbolOn("Before.\n\n$$\na^2\n$$\n\nAfter.\n", 15, "sharp");
  assert.equal(out.text, "Before.\n\n$$\na^2\u266F\n$$\n\nAfter.\n");
});

// From the keyboard: a cell with the focus names itself on the caption,
// and the panel opens blank the next time, with no name left over from the
// focus. The pointer never takes the focus off the text (the bar's mousedown
// keeps it there), so the keyboard is the one road these two can be seen on.
// The focus on a cell leaves the document nobody's (syncFocus), with no
// caret on screen, and what works where the caret is writes nothing then
// (atCaret in main.js; the owner's ask of 2026-11-26, after Centered text
// had centred a paragraph the caret had left): Enter on the cell is stopped
// with the rest. It wrote the symbol and handed the keyboard back to the
// text until then (NBP2 in tests/README.md).
test("a music symbol's cell names itself from the keyboard, writes nothing with the focus on it, and the panel opens blank again", { skip }, async () => {
  const h = await open({ text: "In B .\n", scores: 0 });
  await setSelection(h.page, [{ anchor: 4 }]);
  await pressBar(h.page, "insert-symbol");
  await sleep(120);
  const caption = () => h.page.$eval("#app .mdm-menu--glyphs .mdm-menu__caption", (c) => c.textContent);
  await h.page.focus('#app .mdm-menu [data-type="symbol-flat"]');
  await sleep(60);
  assert.equal(await caption(), "Flat");
  await h.page.keyboard.press("Enter");
  await sleep(120);
  assert.equal(await docText(h.page), "In B .\n", "a cell wrote with the focus on it and no caret on screen");
  await setSelection(h.page, [{ anchor: 4 }]);
  await pressBar(h.page, "insert-symbol");
  await sleep(120);
  assert.equal(await caption(), "\u00a0");
  // And the same after Escape, which shuts the menus with a cell still
  // holding the focus.
  await h.page.focus('#app .mdm-menu [data-type="symbol-sharp"]');
  await sleep(60);
  assert.equal(await caption(), "Sharp");
  await h.page.keyboard.press("Escape");
  await sleep(120);
  await setSelection(h.page, [{ anchor: 4 }]);
  await pressBar(h.page, "insert-symbol");
  await sleep(120);
  assert.equal(await caption(), "\u00a0", "the name the focus left was still there after Escape");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A panel hangs from the left edge of its word and #app clips what passes
// its right edge, so a menu wider than the room left there opens moved in,
// and back under its word when there is room again. The last word is the one
// it happens to: Export, whose menu is wider than the word.
test("a menu that would pass the pane's right edge opens moved in, and under its word when there is room", { skip }, async () => {
  const h = await open({ text: "Text.\n", scores: 0 });
  const moved = [];
  for (const width of [900, 520, 900]) {
    await h.page.setViewport({ width, height: 900 });
    await sleep(250);
    await h.page.click('#app button[data-type="menu-export"]');
    await sleep(120);
    const m = await h.page.evaluate(() => {
      const item = document.querySelector("#app .mdm-toolbar__item--open");
      const panel = item.querySelector(".mdm-menu").getBoundingClientRect();
      const button = item.querySelector("button").getBoundingClientRect();
      const pane = document.getElementById("app").getBoundingClientRect();
      return { left: panel.left, right: panel.right, width: panel.width, button: button.left, paneLeft: pane.left, paneRight: pane.right };
    });
    assert.ok(m.right <= m.paneRight, width + ": the menu passes the right edge by " + (m.right - m.paneRight) + "px");
    assert.ok(m.left >= m.paneLeft, width + ": the menu passes the left edge");
    if (m.button + m.width <= m.paneRight - 4) {
      assert.equal(Math.round(m.left), Math.round(m.button), width + ": the menu does not stand under its word");
      moved.push(false);
    } else {
      assert.ok(m.left < m.button, width + ": the menu was not moved in");
      moved.push(true);
    }
    await h.page.click('#app button[data-type="menu-export"]');
    await sleep(120);
  }
  assert.deepEqual(moved, [false, true, false], "the menu was never short of room, or never had it back, so this reads nothing");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("the task button puts a box behind the marker a line has, makes a bulleted task of a line with none, and takes only the box off", { skip }, async () => {
  const text = "- Violin\n1. Viola\n# Cello\nFlute\n";
  let out = await buttonOn(text, [{ anchor: 0, head: text.length }], "task-list");
  assert.equal(out.text, "- [ ] Violin\n1. [ ] Viola\n- [ ] Cello\n- [ ] Flute\n");
  // Every line a task already: the boxes go, ticked or not, the items stay.
  out = await buttonOn("- [ ] Violin\n1. [x] Viola\n", [{ anchor: 0, head: 25 }], "task-list");
  assert.equal(out.text, "- Violin\n1. Viola\n");
  // Some a task and some not: the rest get a box, the ticked one keeps it.
  out = await buttonOn("- [x] Violin\n- Viola\n", [{ anchor: 0, head: 20 }], "task-list");
  assert.equal(out.text, "- [x] Violin\n- [ ] Viola\n");
  // Inside a quote the box goes behind the quote's > and the marker.
  out = await buttonOn("> - Cello\n", 6, "task-list");
  assert.equal(out.text, "> - [ ] Cello\n");
});

// In a table's row the list buttons work on the cells, where the editor and
// the export read a list (cellItems in main.js, cell_lines in mdm.lua; MDM's
// reading, taken on 2026-10-02). They wrote their marker in front of the
// row, `- [ ] | task1 | bullet1 |`, and the row became a list item and left
// the table. A line of a cell is a line here, from its head or a `<br>` to
// the next, and the buttons do with it what they do with a line of prose.
test("in a table's row the list and task buttons write their marker into the cell and not in front of the row (TB14)", { skip }, async () => {
  const text = "| a | b |\n|---|---|\n| task1 | bullet1 |\n";
  let out = await buttonOn(text, text.indexOf("sk1"), "task-list");
  assert.equal(out.text, "| a | b |\n|---|---|\n| - [ ] task1 | bullet1 |\n");
  assert.deepEqual(out.ranges, [[text.indexOf("sk1") + 6, text.indexOf("sk1") + 6]]);
  out = await buttonOn(text, text.indexOf("llet1"), "unordered-list");
  assert.equal(out.text, "| a | b |\n|---|---|\n| task1 | - bullet1 |\n");
  out = await buttonOn(text, text.indexOf("llet1"), "ordered-list");
  assert.equal(out.text, "| a | b |\n|---|---|\n| task1 | 1. bullet1 |\n");
  // Twice, the box goes and the item stays, as on a line of prose.
  out = await buttonOn(text, text.indexOf("sk1"), "task-list", 2);
  assert.equal(out.text, "| a | b |\n|---|---|\n| - task1 | bullet1 |\n");
  // A caret before the first pipe takes the first cell, and one in the
  // header its cell.
  out = await buttonOn(text, text.indexOf("| task1"), "task-list");
  assert.equal(out.text, "| a | b |\n|---|---|\n| - [ ] task1 | bullet1 |\n");
  out = await buttonOn(text, 3, "unordered-list");
  assert.equal(out.text, "| - a | b |\n|---|---|\n| task1 | bullet1 |\n");
  // In an empty cell the marker goes in at the caret and the caret after
  // it, where the words of the item will be typed.
  const empty = "| a | b |\n|---|---|\n|   | x |\n";
  out = await buttonOn(empty, empty.indexOf("|   |") + 2, "task-list");
  assert.equal(out.text, "| a | b |\n|---|---|\n| - [ ]   | x |\n");
  assert.deepEqual(out.ranges, [[empty.indexOf("|   |") + 8, empty.indexOf("|   |") + 8]]);
  // A line past a <br> is a line of its own.
  const broken = "| a | b |\n|---|---|\n| - [ ] one<br>two | x |\n";
  out = await buttonOn(broken, broken.indexOf("two") + 1, "task-list");
  assert.equal(out.text, "| a | b |\n|---|---|\n| - [ ] one<br>- [ ] two | x |\n");
  // A selection takes every line of a cell it touches, row after row.
  const rows = "| a | b |\n|---|---|\n| one | x |\n| two | y |\n";
  out = await buttonOn(rows, [{ anchor: rows.indexOf("one"), head: rows.indexOf("two") + 2 }], "unordered-list");
  assert.equal(out.text, "| a | b |\n|---|---|\n| - one | - x |\n| - two | y |\n");
  // The alignment row takes no marker.
  out = await buttonOn(text, text.indexOf("---") + 1, "task-list");
  assert.equal(out.text, text);
});

// A box in a table's cell is the prose's box, and a click ticks it in the
// source while the table stays drawn; a click anywhere else on the table
// opens its source, as it always has. The owner asked for both, in those
// words (2026-10-02).
test("a click on a box in a table's cell ticks it and leaves the table shut, and a click on the rest of the table opens its source (TB15)", { skip }, async () => {
  const text = "Before.\n\n| tasks | bullets |\n|---|---|\n| - [ ] task1 | - bullet1 |\n| - [x] task2<br>- [ ] three | x |\n";
  const h = await open({ text, scores: 0, height: 900 });
  try {
    const box = (i) =>
      h.page.evaluate((i) => {
        const r = document.querySelectorAll("#app .mdm-table input.mdm-task")[i].getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, i);
    const state = () =>
      h.page.evaluate(() => ({
        boxes: Array.from(document.querySelectorAll("#app .mdm-table input.mdm-task")).map((b) => b.checked),
        open: document.querySelectorAll("#app .cm-line.mdm-table-line").length,
      }));
    await setSelection(h.page, 0);
    let at = await box(0);
    await h.page.mouse.click(at.x, at.y);
    await sleep(150);
    assert.equal(await docText(h.page), text.replace("- [ ] task1", "- [x] task1"));
    assert.deepEqual(await state(), { boxes: [true, true, false], open: 0 }, "the click opened the table");
    assert.deepEqual(await selectionRanges(h.page), [[0, 0]], "the click moved the caret");
    // The press is held, as on the prose's box: the focus stays in the
    // text, where the browser would have given it to the box.
    assert.equal(await h.page.evaluate(() => window.__mdm.view.hasFocus), true, "the box took the focus");
    // The second line of a cell, done and undone.
    at = await box(1);
    await h.page.mouse.click(at.x, at.y);
    await sleep(150);
    at = await box(2);
    await h.page.mouse.click(at.x, at.y);
    await sleep(150);
    assert.equal(await docText(h.page), text.replace("- [ ] task1", "- [x] task1").replace("- [x] task2", "- [ ] task2").replace("- [ ] three", "- [x] three"));
    // The words of a cell open the source at the cell, as before.
    const words = await h.page.evaluate(() => {
      const td = document.querySelectorAll("#app .mdm-table tbody td")[1];
      const r = td.getBoundingClientRect();
      return { x: r.right - 4, y: r.top + r.height / 2 };
    });
    await h.page.mouse.click(words.x, words.y);
    await sleep(200);
    assert.equal((await state()).open, 4, "a click on a cell's words did not open the table");
    const [[caret]] = await selectionRanges(h.page);
    assert.equal(caret, text.indexOf("- bullet1"), "the caret is not at the cell's words");
    // Open, the drawing under the source still ticks its boxes, and the
    // caret stays in the source.
    at = await box(0);
    await h.page.mouse.click(at.x, at.y);
    await sleep(150);
    assert.match(await docText(h.page), /\| - \[ \] task1 \|/);
    assert.deepEqual(await selectionRanges(h.page), [[caret, caret]]);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("the quote button quotes the whole of the blocks it touches and takes a quote off again", { skip }, async () => {
  // A caret quotes its whole paragraph: a line left out would stay in the
  // quote as lazy continuation.
  let out = await buttonOn("First line\nsecond line.\n\nNext.\n", 3, "quote");
  assert.equal(out.text, "> First line\n> second line.\n\nNext.\n");
  out = await buttonOn("> First line\n> second line.\n\nNext.\n", 20, "quote");
  assert.equal(out.text, "First line\nsecond line.\n\nNext.\n");
  // Two blocks selected are one quote, the blank line between them marked;
  // the blank lines at the edges are not.
  let text = "\nOne.\n\n- a\n- b\n\nAfter.\n";
  out = await buttonOn(text, [{ anchor: 0, head: 15 }], "quote");
  assert.equal(out.text, "\n> One.\n>\n> - a\n> - b\n\nAfter.\n");
  // A fence touched is taken whole, fences and all.
  text = "```\ncode\n```\n";
  out = await buttonOn(text, 6, "quote");
  assert.equal(out.text, "> ```\n> code\n> ```\n");
  // A score is a fence like any other, taken whole from any of its lines.
  out = await buttonOn("```abc\nX:1\nK:C\n```\n", 12, "quote");
  assert.equal(out.text, "> ```abc\n> X:1\n> K:C\n> ```\n");
  // A lazy line has no > of its own and is in the quote all the same, so
  // the quote comes off rather than going a level deeper.
  out = await buttonOn("> a\nb\n", 2, "quote");
  assert.equal(out.text, "a\nb\n");
  // Off takes one level: a quote in a quote comes out one level up, and a
  // quote inside a list item loses the > behind the marker.
  out = await buttonOn("> > deep\n", 5, "quote");
  assert.equal(out.text, "> deep\n");
  out = await buttonOn("- > quoted item\n", 6, "quote");
  assert.equal(out.text, "- quoted item\n");
  // A triple click's selection, ending at the head of the next line, does
  // not take that line.
  out = await buttonOn("One.\n\nTwo.\n", [{ anchor: 0, head: 6 }], "quote");
  assert.equal(out.text, "> One.\n\nTwo.\n");
  // The header is never quoted.
  out = await buttonOn("---\ntitle: T\n---\n\nText.\n", [{ anchor: 0, head: 23 }], "quote");
  assert.equal(out.text, "---\ntitle: T\n---\n\n> Text.\n");
});

test("on an empty line the line buttons start a line of their kind, parted from a paragraph above as Pandoc needs", { skip }, async () => {
  // Under a blank line: the marker on the line, the caret after it.
  let out = await buttonOn("Text.\n\n\n", 7, "task-list");
  assert.equal(out.text, "Text.\n\n- [ ] \n");
  assert.deepEqual(out.ranges, [[13, 13]]);
  out = await buttonOn("Text.\n\n\n", 7, "quote");
  assert.equal(out.text, "Text.\n\n> \n");
  out = await buttonOn("Text.\n\n\n", 7, "unordered-list");
  assert.equal(out.text, "Text.\n\n- \n");
  out = await buttonOn("Text.\n\n\n", 7, "ordered-list");
  assert.equal(out.text, "Text.\n\n1. \n");
  // Right under a paragraph the line stays blank and the marker goes on
  // the next one: Pandoc 3.8.3 reads `Text.` over `- a` as `Text. - a`.
  out = await buttonOn("Text.\n\n", 6, "unordered-list");
  assert.equal(out.text, "Text.\n\n- \n");
  assert.deepEqual(out.ranges, [[9, 9]]);
  // In a quote, with the quote's marks on both lines.
  out = await buttonOn("> Text.\n>\n", 9, "unordered-list");
  assert.equal(out.text, "> Text.\n>\n> - \n");
  // Under an item an item is the list's next one, with no blank line; a
  // quote there would be read into the item's text, and is parted.
  out = await buttonOn("- a\n\n", 4, "task-list");
  assert.equal(out.text, "- a\n- [ ] \n");
  out = await buttonOn("- a\n\n", 4, "quote");
  assert.equal(out.text, "- a\n\n> \n");
  // Not in a fence, where a line is code.
  out = await buttonOn("```\n\n```\n", 4, "unordered-list");
  assert.equal(out.text, "```\n\n```\n");
});

// The Paragraph menu opens on Paragraph and the six levels; a row sets
// the level of every selected line, and the level the caret's line has
// already, picked again, takes the heading off. Level 0 is the Paragraph row.
async function headingOn(text, pos, level) {
  const h = await open({ text, scores: 0 });
  await setSelection(h.page, Array.isArray(pos) ? pos.map((p) => (typeof p === "number" ? { anchor: p } : p)) : pos);
  await pressBar(h.page, level ? "heading-" + level : "paragraph");
  await sleep(120);
  const out = await docText(h.page);
  const ranges = await selectionRanges(h.page);
  const open_ = await h.page.$$eval("#app .mdm-toolbar__item--open", (els) => els.length);
  // The focus back in the text, as from every button that acts on the caret.
  const focused = await h.page.evaluate(() => !!document.activeElement.closest(".cm-content"));
  assert.deepEqual(h.errors, []);
  await h.close();
  return { text: out, ranges, open: open_, focused };
}

// The rows of the levels: the seven under the Heading row the Paragraph
// menu opens on, which were the heading button's own menu while the bar was
// buttons and the menu's first seven rows until 2026-12-07.
const menuRows = (page) =>
  page.$$eval('#app button[data-type="menu-paragraph"] + .mdm-menu button[data-type="headings"] + .mdm-menu > .mdm-menu__item', (els) =>
    els.slice(0, 7).map((el) => [el.getAttribute("data-type"), el.textContent])
  );

// The Paragraph row went when the ticked level picked again started taking
// the heading off, and it is back with the keys: at the keyboard there is no
// tick to read, so a hand needs one key that says paragraph whatever the line
// was. Every row names its key, written as VS Code writes it per platform.
test("the Paragraph menu opens on the Heading row, over Paragraph and the six levels, the caret's line ticked, each naming its key", { skip }, async () => {
  const h = await open({ text: "## Title\n\nBody.\n", scores: 0 });
  await setSelection(h.page, 4);
  await h.page.click('#app button[data-type="menu-paragraph"]');
  assert.deepEqual(await menuRows(h.page), [
    ["paragraph", "ParagraphCtrl+0"],
    ["heading-1", "Heading 1Ctrl+1"],
    ["heading-2", "Heading 2✓Ctrl+2"],
    ["heading-3", "Heading 3Ctrl+3"],
    ["heading-4", "Heading 4Ctrl+4"],
    ["heading-5", "Heading 5Ctrl+5"],
    ["heading-6", "Heading 6Ctrl+6"],
  ]);
  // Read again at each opening: on a paragraph the tick is on Paragraph.
  await h.page.click('#app button[data-type="menu-paragraph"]');
  await setSelection(h.page, 12);
  await h.page.click('#app button[data-type="menu-paragraph"]');
  assert.deepEqual(
    (await menuRows(h.page)).filter((r) => r[1].includes("✓")).map((r) => r[0]),
    ["paragraph"]
  );
  assert.deepEqual(h.errors, []);
  await h.close();

  // On a Mac the row names Cmd+Option, which is what the keymap binds there
  // (the digits left Shift for Ctrl alone on a PC, 2026-10-03, and stayed
  // under Option on a Mac).
  const mac = await open({ text: "Body.\n", scores: 0, platform: "MacIntel" });
  await setSelection(mac.page, 2);
  await mac.page.click('#app button[data-type="menu-paragraph"]');
  assert.deepEqual((await menuRows(mac.page))[0], ["paragraph", "Paragraph✓⌥⌘0"]);
  assert.deepEqual(mac.errors, []);
  await mac.close();
});

test("a heading level from the menu goes after a quote's mark, in place of a list marker, over the level a line had, and makes ATX of a setext heading (G065)", { skip }, async () => {
  let out = await headingOn("> Cello\n", 3, 1);
  assert.equal(out.text, "> # Cello\n");
  assert.equal(out.open, 0);
  assert.equal(out.focused, true);
  out = await headingOn("- Violin\n", 3, 1);
  assert.equal(out.text, "# Violin\n");
  out = await headingOn("## Title\n", 4, 5);
  assert.equal(out.text, "##### Title\n");
  out = await headingOn("Title\n=====\n\nBody.\n", 2, 3);
  assert.equal(out.text, "### Title\n\nBody.\n");
  // The ticked level again: a paragraph, the hashes or the underline gone,
  // and for every selected line, a list item staying an item.
  out = await headingOn("## Title\n", 4, 2);
  assert.equal(out.text, "Title\n");
  out = await headingOn("Title\n-----\n\nBody.\n", 2, 2);
  assert.equal(out.text, "Title\n\nBody.\n");
  out = await headingOn("## Title\n- Violin\n", [{ anchor: 12, head: 3 }], 2);
  assert.equal(out.text, "Title\n- Violin\n");
  // Every selected line, whatever it was, blank lines left alone.
  out = await headingOn("one\n\ntwo\n###### six\n", [{ anchor: 0, head: 19 }], 2);
  assert.equal(out.text, "## one\n\n## two\n## six\n");
});

test("a heading level from the menu on an empty line writes the hashes to type after, parted from a paragraph or an item above", { skip }, async () => {
  let out = await headingOn("Text.\n\n\n", 7, 2);
  assert.equal(out.text, "Text.\n\n## \n");
  assert.deepEqual(out.ranges, [[10, 10]]);
  // Right under a paragraph, and right under an item, Pandoc would read the
  // hashes into the text above.
  out = await headingOn("Text.\n\n", 6, 1);
  assert.equal(out.text, "Text.\n\n# \n");
  out = await headingOn("- a\n\n", 4, 3);
  assert.equal(out.text, "- a\n\n### \n");
});

// A row of the menu works on the selection where it is: with the caret in
// inline maths, which shows its source while the caret is in it, a press on
// the row put the maths away first and the caret with it onto the line below.
test("a heading level from the menu lands on the line the caret was in, inside inline maths", { skip }, async () => {
  const out = await headingOn("Energy $E=mc^2$ here.\n\nAfter.\n", 9, 2);
  assert.equal(out.text, "## Energy $E=mc^2$ here.\n\nAfter.\n");
});

// ---- The code block button and Ctrl+Shift+C ----
//
// The block twin of inline code, its rules a level up: on a blank line an
// empty block with the caret right after the opening backticks, where the
// language is typed; with a bare caret in text, a block under the paragraph
// or block it is in, never through it; a selection put in a block; from
// inside a block, its fences taken off, an empty one leaving a blank line.

test("the code block button opens an empty block with the caret after its backticks, and a second press leaves a blank line", { skip }, async () => {
  let out = await buttonOn("Some prose.\n\n", 13, "code-block");
  assert.equal(out.text, "Some prose.\n\n```\n```");
  assert.deepEqual(out.ranges, [[16, 16]]);
  out = await buttonOn("Some prose.\n\n", 13, "code-block", 2);
  assert.equal(out.text, "Some prose.\n\n");
  assert.deepEqual(out.ranges, [[13, 13]]);
  // Text on both sides of the blank line: a blank line parts the block from
  // each, the air the page leaves around a block. A second press leaves
  // those two where they are: taking them would have glued the paragraphs
  // together in the case that reads the same, the caret two lines under
  // the text.
  out = await buttonOn("Before.\n\nAfter.\n", 8, "code-block");
  assert.equal(out.text, "Before.\n\n```\n```\n\nAfter.\n");
  assert.deepEqual(out.ranges, [[12, 12]]);
  out = await buttonOn("Before.\n\nAfter.\n", 8, "code-block", 2);
  assert.equal(out.text, "Before.\n\n\n\nAfter.\n");
  assert.deepEqual(out.ranges, [[9, 9]]);
});

test("with a bare caret in text the code block opens under the paragraph, heading, table or equation, never through it", { skip }, async () => {
  // Two lines, one paragraph.
  let out = await buttonOn("Here is the tune:\nstill the same paragraph.\n", 5, "code-block");
  assert.equal(out.text, "Here is the tune:\nstill the same paragraph.\n\n```\n```\n");
  assert.deepEqual(out.ranges, [[48, 48]]);
  out = await buttonOn("# Title\nText.\n", 3, "code-block");
  assert.equal(out.text, "# Title\n\n```\n```\n\nText.\n");
  out = await buttonOn("| a | b |\n|---|---|\n| 1 | 2 |\n\nAfter.\n", 22, "code-block");
  assert.equal(out.text, "| a | b |\n|---|---|\n| 1 | 2 |\n\n```\n```\n\nAfter.\n");
  out = await buttonOn("$$\nE=mc^2\n$$\n\nAfter.\n", 5, "code-block");
  assert.equal(out.text, "$$\nE=mc^2\n$$\n\n```\n```\n\nAfter.\n");
  // Inside a callout, before its closing :::.
  out = await buttonOn("::: {.callout-note}\ninside\n:::\n", 26, "code-block");
  assert.equal(out.text, "::: {.callout-note}\ninside\n\n```\n```\n\n:::\n");
});

test("the code block button puts the selected lines in a block, under a longer fence when a fence is among them, and takes a block it cuts into whole", { skip }, async () => {
  let out = await buttonOn('print("hi")\nx = 1\n', [{ anchor: 0, head: 17 }], "code-block");
  assert.equal(out.text, '```\nprint("hi")\nx = 1\n```\n');
  assert.deepEqual(out.ranges, [[3, 3]]);
  // Blank lines at the edges stay outside, and so does the line a selection
  // ends at the head of (a triple click takes the line break).
  out = await buttonOn("\n\nx = 1\n\nnext\n", [{ anchor: 0, head: 9 }], "code-block");
  assert.equal(out.text, "\n\n```\nx = 1\n```\n\nnext\n");
  assert.deepEqual(out.ranges, [[5, 5]]);
  // A fence among the lines: one backtick more outside, as inline code
  // around a backtick gets a longer run.
  out = await buttonOn("para\n\n```\ncode\n```\n", [{ anchor: 0, head: 19 }], "code-block");
  assert.equal(out.text, "````\npara\n\n```\ncode\n```\n````\n");
  // Ending inside that fence takes the fence whole.
  out = await buttonOn("para\n\n```\ncode\n```\n", [{ anchor: 0, head: 12 }], "code-block");
  assert.equal(out.text, "````\npara\n\n```\ncode\n```\n````\n");
  // And a callout it runs into.
  out = await buttonOn("before\n\n::: {.callout-note}\ninside\n:::\n", [{ anchor: 0, head: 30 }], "code-block");
  assert.equal(out.text, "```\nbefore\n\n::: {.callout-note}\ninside\n:::\n```\n");
});

test("inside a fenced block the code block button takes the fences off and leaves the lines, in a quote and in a list as well", { skip }, async () => {
  let out = await buttonOn("```abc\nX:1\nK:C\n```\n", 10, "code-block");
  assert.equal(out.text, "X:1\nK:C\n");
  assert.deepEqual(out.ranges, [[3, 3]]);
  // From the fence line the caret lands at the head of what was the first
  // line of the block.
  out = await buttonOn("```abc\nX:1\n```\n", 6, "code-block");
  assert.equal(out.text, "X:1\n");
  assert.deepEqual(out.ranges, [[0, 0]]);
  out = await buttonOn("```abc\nX:1\n```\n", [{ anchor: 0, head: 14 }], "code-block");
  assert.equal(out.text, "X:1\n");
  out = await buttonOn("> ```abc\n> X:1\n> ```\n", 14, "code-block");
  assert.equal(out.text, "> X:1\n");
  out = await buttonOn("- ```\n  code\n  ```\n", 10, "code-block");
  assert.equal(out.text, "- code\n");
});

test("the code block carries the marks of the quote or the item it opens in, and Enter after the language goes on inside it", { skip }, async () => {
  let out = await buttonOn("> A quote.\n", 10, "code-block");
  assert.equal(out.text, "> A quote.\n>\n> ```\n> ```\n");
  // An empty quoted line takes the block, and gives back a bare > for it,
  // with no space left after the mark.
  out = await buttonOn("> T\n>\n> U\n", 5, "code-block");
  assert.equal(out.text, "> T\n>\n> ```\n> ```\n>\n> U\n");
  out = await buttonOn("> T\n>\n> U\n", 5, "code-block", 2);
  assert.equal(out.text, "> T\n>\n>\n>\n> U\n");
  // In a list no blank line: it would be all the block added to the list
  // besides itself.
  out = await buttonOn("- Violin\n- Viola\n", 8, "code-block");
  assert.equal(out.text, "- Violin\n  ```\n  ```\n- Viola\n");
  // An empty item takes the fence on its marker's line.
  out = await buttonOn("- Violin\n- \n", 11, "code-block");
  assert.equal(out.text, "- Violin\n- ```\n  ```\n");
  out = await buttonOn("- Violin\n- \n", 11, "code-block", 2);
  assert.equal(out.text, "- Violin\n- \n");
  // A task's box is content: the block stands at the item's column, where
  // Pandoc reads it as the item's; set past the box it is paragraph text.
  out = await buttonOn("- [ ] Buy milk\n", 14, "code-block");
  assert.equal(out.text, "- [ ] Buy milk\n  ```\n  ```\n");
  for (const [text, at, typed] of [
    ["> A quote.\n", 10, "> A quote.\n>\n> ```abc\n> X:1\n> ```\n"],
    ["- [ ] Buy milk\n", 14, "- [ ] Buy milk\n  ```abc\n  X:1\n  ```\n"],
  ]) {
    const h = await open({ text, scores: 0 });
    await setSelection(h.page, at);
    await pressBar(h.page, "code-block");
    await sleep(120);
    await h.page.keyboard.type("abc");
    await h.page.keyboard.press("Enter");
    await h.page.keyboard.type("X:1");
    assert.equal(await docText(h.page), typed);
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// Enter's continuation counts a task's box, for the text after it, and the
// new line of a fence in a task was set past the box: four spaces of the
// item's own went into every line of the code, and a score's `X:1` was read
// indented (measured with Pandoc 3.8.3).
test("Enter in a fence inside a task keeps to the item's column, not past its box (G071)", { skip }, async () => {
  const out = await pressOn("- [ ] a\n  ```\n  x\n  ```\n", 17, ["Enter", { type: "y" }]);
  assert.equal(out.text, "- [ ] a\n  ```\n  x\n  y\n  ```\n");
});

// C, with the second modifier every block key has: the code block was on
// Notion's Ctrl+Shift+8 for a day and moved for the symmetry, so that every
// digit is a heading level and every block without one is a letter. Not E,
// the letter of its inline twin, which is Show Explorer in VS Code. The row
// names the key as VS Code writes it on each platform.
test("Ctrl+Shift+C does what the Code block row does, the row names it, and abc typed after the backticks makes a score", { skip }, async () => {
  const text = "Some prose.\n\n";
  const keyOf = async (page) => {
    const row = await barState(page, "code-block");
    return [row.under, row.name, row.key, row.keys];
  };
  const h = await open({ text, scores: 0 });
  assert.deepEqual(await keyOf(h.page), ["menu-paragraph", "Code block", "Ctrl+Shift+C", "Control+Shift+C"]);
  await setSelection(h.page, 13);
  await blockChord(h.page, "c");
  assert.equal(await docText(h.page), "Some prose.\n\n```\n```");
  assert.deepEqual(await selectionRanges(h.page), [[16, 16]]);
  await h.page.keyboard.type("abc");
  for (const line of ["X:1", "K:C", "CDEF|"]) {
    await h.page.keyboard.press("Enter");
    await h.page.keyboard.type(line);
  }
  assert.equal(await docText(h.page), "Some prose.\n\n```abc\nX:1\nK:C\nCDEF|\n```");
  await setSelection(h.page, 0);
  await h.page.waitForFunction(() => document.querySelectorAll("#app .mdm-score svg").length > 0, { timeout: 5000 });
  assert.deepEqual(h.errors, []);
  await h.close();

  const mac = await open({ text, scores: 0, platform: "MacIntel" });
  assert.deepEqual(await keyOf(mac.page), ["menu-paragraph", "Code block", "⌥⌘C", "Meta+Alt+C"]);
  await setSelection(mac.page, 13);
  await chord(mac.page, ["Meta", "Alt"], "c");
  assert.equal(await docText(mac.page), "Some prose.\n\n```\n```");
  assert.deepEqual(mac.errors, []);
  await mac.close();
});

// ---- The Quarto block button and Ctrl+Shift+Q ----
//
// The code block's twin for a fenced div (the owner, 2026-12-17): `::: {}`
// over `:::`, the caret between the braces, where the div's class or label
// is typed. The braces are what make the ::: a fence: `:::` over `:::` is a
// paragraph of colons to Pandoc (Quarto 1.11.9's Pandoc 3.10) and to the
// editor. Its rules are the code block's but two, because a div holds blocks
// and other divs: the fences come off from one of the div's own ::: lines and
// not from inside it, where a new div is written, and a selection takes in
// the whole of the blocks it touches.

test("the Quarto block button opens an empty div with the caret between its braces, and a second press leaves a blank line", { skip }, async () => {
  let out = await buttonOn("Some prose.\n\n", 13, "quarto-block");
  assert.equal(out.text, "Some prose.\n\n::: {}\n:::");
  assert.deepEqual(out.ranges, [[18, 18]]);
  out = await buttonOn("Some prose.\n\n", 13, "quarto-block", 2);
  assert.equal(out.text, "Some prose.\n\n");
  assert.deepEqual(out.ranges, [[13, 13]]);
  // A blank line parts the div from the text on either side, and the second
  // press leaves those two where they are, as the code block's does.
  out = await buttonOn("Before.\n\nAfter.\n", 8, "quarto-block");
  assert.equal(out.text, "Before.\n\n::: {}\n:::\n\nAfter.\n");
  assert.deepEqual(out.ranges, [[14, 14]]);
  out = await buttonOn("Before.\n\nAfter.\n", 8, "quarto-block", 2);
  assert.equal(out.text, "Before.\n\n\n\nAfter.\n");
});

test("with a bare caret in text the Quarto block opens under the block it is in, and inside a div as a div of its own, with no blank line beside a :::", { skip }, async () => {
  let out = await buttonOn("Here is the tune:\nstill the same paragraph.\n", 5, "quarto-block");
  assert.equal(out.text, "Here is the tune:\nstill the same paragraph.\n\n::: {}\n:::\n");
  out = await buttonOn("# Title\nText.\n", 3, "quarto-block");
  assert.equal(out.text, "# Title\n\n::: {}\n:::\n\nText.\n");
  out = await buttonOn("```js\nx = 1\n```\n\nAfter.\n", 9, "quarto-block");
  assert.equal(out.text, "```js\nx = 1\n```\n\n::: {}\n:::\n\nAfter.\n");
  out = await buttonOn("---\ntitle: x\n---\n\nText.\n", 11, "quarto-block");
  assert.equal(out.text, "---\ntitle: x\n---\n\n::: {}\n:::\n\nText.\n");
  // From inside a div, a div in it: a callout in a column is one. A blank
  // line beside the outer div's ::: would be a row the page does not have.
  out = await buttonOn("::: {.columns}\n\n:::\n", 15, "quarto-block");
  assert.equal(out.text, "::: {.columns}\n::: {}\n:::\n:::\n");
  assert.deepEqual(out.ranges, [[20, 20]]);
  out = await buttonOn("::: {.columns}\ninside\n:::\n", 18, "quarto-block");
  assert.equal(out.text, "::: {.columns}\ninside\n\n::: {}\n:::\n:::\n");
});

test("the Quarto block puts the whole of the blocks a selection touches in a div, in the innermost container that holds them", { skip }, async () => {
  let out = await buttonOn("One.\n\nTwo.\n", [{ anchor: 0, head: 10 }], "quarto-block");
  assert.equal(out.text, "::: {}\nOne.\n\nTwo.\n:::\n");
  assert.deepEqual(out.ranges, [[5, 5]]);
  // Half a paragraph is no block: all of it goes in.
  out = await buttonOn("One half\nof it, and the rest\nof one paragraph.\n\nTwo.\n", [{ anchor: 4, head: 14 }], "quarto-block");
  assert.equal(out.text, "::: {}\nOne half\nof it, and the rest\nof one paragraph.\n:::\n\nTwo.\n");
  // Nor are some items of a list, nor an item's first line: the list goes
  // in whole, and a task's box with it (Pandoc reads no box inside a div).
  out = await buttonOn("- a\n- b\n- c\n- d\n", [{ anchor: 6, head: 11 }], "quarto-block");
  assert.equal(out.text, "::: {}\n- a\n- b\n- c\n- d\n:::\n");
  out = await buttonOn("- Violin\n- Viola\n", [{ anchor: 2, head: 8 }], "quarto-block");
  assert.equal(out.text, "::: {}\n- Violin\n- Viola\n:::\n");
  out = await buttonOn("- [ ] one task\n- [ ] two\n", [{ anchor: 10, head: 14 }], "quarto-block");
  assert.equal(out.text, "::: {}\n- [ ] one task\n- [ ] two\n:::\n");
  // A paragraph after an item's first is the item's own block, and so is a
  // list nested in it, which takes a blank line above the div: Pandoc reads
  // a ::: straight under the item's text as that text.
  out = await buttonOn("- a\n\n  b\n- c\n", [{ anchor: 7, head: 8 }], "quarto-block");
  assert.equal(out.text, "- a\n\n  ::: {}\n  b\n  :::\n- c\n");
  out = await buttonOn("- a\n  - b\n  - c\n- d\n", [{ anchor: 8, head: 15 }], "quarto-block");
  assert.equal(out.text, "- a\n\n  ::: {}\n  - b\n  - c\n  :::\n- d\n");
  // In a quote, the quote's marks on the new lines.
  out = await buttonOn("> a\n>\n> b\n", [{ anchor: 2, head: 9 }], "quarto-block");
  assert.equal(out.text, "> ::: {}\n> a\n>\n> b\n> :::\n");
  // A div the selection reaches a ::: of goes in whole; inside one, the
  // new div is the inner one.
  out = await buttonOn("para\n\n::: {.callout-note}\ninside\n:::\n", [{ anchor: 0, head: 30 }], "quarto-block");
  assert.equal(out.text, "::: {}\npara\n\n::: {.callout-note}\ninside\n:::\n:::\n");
  out = await buttonOn("::: {.x}\none\n\ntwo\n:::\n", [{ anchor: 9, head: 17 }], "quarto-block");
  assert.equal(out.text, "::: {.x}\n::: {}\none\n\ntwo\n:::\n:::\n");
  // From the div's own opener into it: the div whole, and not a div in it.
  out = await buttonOn("::: {.x}\none\n:::\n", [{ anchor: 0, head: 12 }], "quarto-block");
  assert.equal(out.text, "::: {}\n::: {.x}\none\n:::\n:::\n");
  // The header is no block of the page.
  out = await buttonOn("---\ntitle: x\n---\n\nText.\n", [{ anchor: 0, head: 23 }], "quarto-block");
  assert.equal(out.text, "---\ntitle: x\n---\n\n::: {}\nText.\n:::\n");
});

test("on one of a div's own ::: lines the Quarto block takes its fences off, and text under the closer is kept off the div's last paragraph", { skip }, async () => {
  let out = await buttonOn("::: {.callout-note}\nNote.\n:::\n", 3, "quarto-block");
  assert.equal(out.text, "Note.\n");
  out = await buttonOn("::: {.callout-note}\nNote.\n:::\n", 27, "quarto-block");
  assert.equal(out.text, "Note.\n");
  out = await buttonOn("x\n\n::: {}\na\n:::\nmore\n", 14, "quarto-block");
  assert.equal(out.text, "x\n\na\n\nmore\n");
  out = await buttonOn("> ::: {}\n> a\n> :::\n> b\n", 17, "quarto-block");
  assert.equal(out.text, "> a\n>\n> b\n");
  // Not under a closer when the next line is the list's next item.
  out = await buttonOn("- a\n\n  ::: {}\n  b\n  :::\n- c\n", 9, "quarto-block");
  assert.equal(out.text, "- a\n\n  b\n- c\n");
});

test("the Quarto block carries the marks of the quote or the item it opens in, and stands under an empty item's marker", { skip }, async () => {
  let out = await buttonOn("> A quote.\n", 10, "quarto-block");
  assert.equal(out.text, "> A quote.\n>\n> ::: {}\n> :::\n");
  // Under text in an item the blank line is owed as well: Pandoc reads a
  // ::: straight under the item's text as that text.
  out = await buttonOn("- Violin\n- Viola\n", 8, "quarto-block");
  assert.equal(out.text, "- Violin\n\n  ::: {}\n  :::\n- Viola\n");
  // In an empty item the div goes on the line under the marker, which the
  // editor reads as the item's (a div after the marker it does not, CTP11),
  // and the second press gives the item back as it was.
  out = await buttonOn("- Violin\n- \n", 11, "quarto-block");
  assert.equal(out.text, "- Violin\n- \n  ::: {}\n  :::\n");
  assert.deepEqual(out.ranges, [[19, 19]]);
  out = await buttonOn("- Violin\n- \n", 11, "quarto-block", 2);
  assert.equal(out.text, "- Violin\n- \n");
  out = await buttonOn("> - \n", 4, "quarto-block");
  assert.equal(out.text, "> - \n>   ::: {}\n>   :::\n");
});

// Enter between the name typed and the `}` goes on into the div, as Enter
// after a code block's language does: a line break before the brace would
// take the div apart. What is written is a div to the editor too, which
// draws a callout's frame once the caret is out of it.
test("Enter at the end of what a div's braces say goes on inside the div, in a quote and an item as well", { skip }, async () => {
  for (const [text, at, typed] of [
    ["Some prose.\n\n", 13, "Some prose.\n\n::: {.callout-note}\nA note.\n:::"],
    ["> A quote.\n", 10, "> A quote.\n>\n> ::: {.callout-note}\n> A note.\n> :::\n"],
    ["- Violin\n- \n", 11, "- Violin\n- \n  ::: {.callout-note}\n  A note.\n  :::\n"],
  ]) {
    const h = await open({ text, scores: 0 });
    await setSelection(h.page, at);
    await pressBar(h.page, "quarto-block");
    await sleep(120);
    await h.page.keyboard.type(".callout-note");
    await h.page.keyboard.press("Enter");
    await h.page.keyboard.type("A note.");
    assert.equal(await docText(h.page), typed);
    const callout = await h.page.evaluate(() => {
      const CM = window.__mdm.CM;
      const view = window.__mdm.view;
      const at = view.state.doc.toString().indexOf("A note.");
      for (let n = CM.syntaxTree(view.state).resolveInner(at, 1); n; n = n.parent) if (n.name === "Callout") return true;
      return false;
    });
    assert.ok(callout, "the editor does not read a div in " + JSON.stringify(typed));
    assert.deepEqual(h.errors, []);
    await h.close();
  }
  // Enter elsewhere on the opener's line is the plain newline.
  const out = await pressOn("::: {.callout-note}\nA.\n:::\n", 5, ["Enter"]);
  assert.equal(out.text, "::: {\n.callout-note}\nA.\n:::\n");
});

// Q with the block keys' second modifier, the code block's C with a Q (the
// owner's call). VS Code binds neither Ctrl+Shift+Q nor Cmd+Option+Q (read
// in 1.151.0).
test("Ctrl+Shift+Q does what the Quarto block row does, and the row names it", { skip }, async () => {
  const text = "Some prose.\n\n";
  const keyOf = async (page) => {
    const row = await barState(page, "quarto-block");
    return [row.under, row.name, row.key, row.keys];
  };
  const h = await open({ text, scores: 0 });
  assert.deepEqual(await keyOf(h.page), ["menu-paragraph", "Quarto block", "Ctrl+Shift+Q", "Control+Shift+Q"]);
  await setSelection(h.page, 13);
  await blockChord(h.page, "q");
  assert.equal(await docText(h.page), "Some prose.\n\n::: {}\n:::");
  assert.deepEqual(await selectionRanges(h.page), [[18, 18]]);
  await blockChord(h.page, "q");
  assert.equal(await docText(h.page), "Some prose.\n\n");
  assert.deepEqual(h.errors, []);
  await h.close();

  const mac = await open({ text, scores: 0, platform: "MacIntel" });
  assert.deepEqual(await keyOf(mac.page), ["menu-paragraph", "Quarto block", "\u2325\u2318Q", "Meta+Alt+Q"]);
  await setSelection(mac.page, 13);
  await chord(mac.page, ["Meta", "Alt"], "q");
  assert.equal(await docText(mac.page), "Some prose.\n\n::: {}\n:::");
  assert.deepEqual(mac.errors, []);
  await mac.close();
});

// The bar does not take the focus off the text. Unfocused the document draws
// itself with nobody in it, so the source of the caret's line went away for
// as long as a button was held down and came back when it was let go: the
// owner saw the `##` of a heading go and return around a press on the
// heading menu (2026-09-19), and it was every button of the bar. Measured
// with the control held, which is where it shows; the pointer leaves it
// before it is let go, so no press is made and the text is the same one
// throughout. A word, a button, and a row under a word that has been opened:
// the three things the bar is made of now. And a legend, which is no button
// and is pressed all the same by whoever takes it for a row. Not the score
// panel, chrome as the bar is: it is up only under the score mode, where the
// text holds no caret to lose, and what a press on it has to leave alone
// there is the mode's keyboard (SM112 in webview-score-mode.test.js).
test("a word, a button or a row of the bar held down leaves the caret's line showing its source, and the focus in the text", { skip }, async () => {
  const h = await open({ text: "## From equations to score\n\nBody.\n", scores: 0 });
  await setSelection(h.page, 6);
  await sleep(150);
  const state = () =>
    h.page.evaluate(() => [document.querySelector("#app .cm-line").textContent, window.__mdm.view.hasFocus]);
  assert.deepEqual(await state(), ["## From equations to score", true]);
  const hold = async (name) => {
    const at = await h.page.evaluate((selector) => {
      const b = document.querySelector(selector).getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2, shown: b.width > 0 };
    }, '#app .mdm-toolbar [data-type="' + name + '"]');
    assert.ok(at.shown, name + " is not on screen to be held");
    await h.page.mouse.move(at.x, at.y);
    await h.page.mouse.down();
    await sleep(60);
    assert.deepEqual(await state(), ["## From equations to score", true], name + " held down");
    await h.page.mouse.move(at.x, at.y + 300);
    await h.page.mouse.up();
    await sleep(80);
  };
  for (const name of ["menu-format", "menu-page", "menu-score", "outline"]) await hold(name);
  for (const [word, row] of [
    ["menu-format", "bold"],
    ["menu-paragraph", "unordered-list"],
    ["menu-page", "mdm-theme"],
    ["menu-score", "mdm-staff-lines"],
  ]) {
    await h.page.click('#app button[data-type="' + word + '"]');
    await sleep(80);
    assert.deepEqual(await state(), ["## From equations to score", true], word + " opened");
    await hold(row);
    await h.page.keyboard.press("Escape");
    await sleep(60);
  }
  // A legend, under the row of the Score menu that leads to it.
  await pressBar(h.page, "score-notes");
  await sleep(80);
  await hold("score-keys-sides");
  await h.page.keyboard.press("Escape");
  await sleep(60);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The other side of the same rule: the bar keeps a document that is
// somebody's, and it does not make one somebody's. A document carries a
// selection before anybody has put a caret in it, at character 0, inside
// whatever block the file opens on, and the rendering ignores it while
// nobody is in the document. Every word of the bar handed the text the focus
// on its press, which woke that selection: duet.mdm, whose first line is a
// score, opened its ABC on a press on Score (the owner, 2026-11-20), and the
// outline's button and the menus of the row of favorites did the same. The
// headphones were mended of it before (webview-player.test.js, "the
// headphones of a fresh document"). Every kind of block a file can open on,
// the title block of its header with them, and every control of the bar that
// writes nothing. What writes does take the reader into the text, and is
// asked last. The switch of the score mode is not among those that write
// nothing: the mode writes into the text, and leaving it gives the text the
// focus so that Ctrl+Z reaches what it wrote (SM08), which opens the block at
// the top of a document nobody had been in (FBP1 in tests/README.md).
test("a press on the bar that writes nothing leaves a document nobody has been in as it was, whatever block it opens on", { skip }, async () => {
  const { frontMatter } = require("../vscode-mdm/transforms.js");
  const titled = "---\ntitle: A title\n---\n\nProse under the title.\n";
  const cases = [
    { name: "a score", text: "```abc\nX:1\nK:C\nCDEF|\n```\n\nProse after.\n", scores: 1 },
    { name: "a table", text: "| a | b |\n|---|---|\n| 1 | 2 |\n\nProse after.\n", scores: 0 },
    { name: "a display equation", text: "$$\ne^{i\\pi} + 1 = 0\n$$\n\nProse after.\n", scores: 0 },
    { name: "the title block", text: titled, scores: 0, withFrontMatter: false, frontMatter: frontMatter(titled) },
  ];
  const WORDS = ["menu-edit", "menu-format", "menu-paragraph", "menu-insert", "menu-page", "menu-score", "menu-export"];
  // The row of favorites' own menus: the heading levels, the face, the zoom.
  const MENUS = ["headings", "mdm-text-font", "mdm-zoom"];
  // Rows that change a setting or a panel, and write nothing.
  const ROWS = ["mdm-staff-lines", "page-outline", "page-favorites", "mdm-match-substring"];
  const state = (page) =>
    page.evaluate(() => ({
      source: document.querySelectorAll("#app .cm-line.mdm-src-line").length,
      inline: document.querySelectorAll("#app .mdm-math-src").length,
      header:
        document.querySelectorAll("#app .cm-line.mdm-fm-line").length +
        window.__posts.filter((m) => m.type === "header" && m.open).length,
      focus: window.__mdm.view.hasFocus,
      selection: window.__mdm.view.state.selection.ranges.map((r) => [r.from, r.to]),
    }));
  const asOpened = { source: 0, inline: 0, header: 0, focus: false, selection: [[0, 0]] };
  for (const one of cases) {
    const h = await open({
      text: one.text,
      scores: one.scores,
      withFrontMatter: one.withFrontMatter,
      frontMatter: one.frontMatter,
      seed: { settings: { favorites: "shown" } },
    });
    assert.deepEqual(await state(h.page), asOpened, one.name + ": the fixture must open with the untouched caret on the block at the top");
    const after = async (what) => {
      await sleep(150);
      assert.deepEqual(await state(h.page), asOpened, one.name + ": " + what + " opened a document nobody had been in");
      await h.page.keyboard.press("Escape");
      await sleep(80);
    };
    // The row's own buttons by the row: the face and the zoom are rows of
    // the Page menu as well, under the same names.
    for (const name of WORDS.concat(["outline"])) {
      await h.page.click('#app .mdm-toolbar button[data-type="' + name + '"]');
      await after(name);
    }
    for (const name of MENUS) {
      await h.page.click('#app .mdm-favorites button[data-type="' + name + '"]');
      await after("the row's " + name);
    }
    for (const name of ROWS) {
      await pressBar(h.page, name);
      await after(name);
    }
    assert.deepEqual(h.errors, []);
    await h.close();
  }
  // What writes into the text works where the caret is, and a document
  // nobody has been in has no caret on screen: Bold is greyed there, from
  // the menu and from the row of favorites, and a press writes nothing (the
  // owner's ask of 2026-11-26, after Centered text had centred a paragraph
  // the caret had left; until then Bold took the reader in and wrote at
  // character 0). Once a click has put a caret in the text, Bold takes the
  // reader back there, a row under a word and a button of the row of
  // favorites alike, so that what is typed next goes where the mark was
  // written.
  for (const [how, press] of [
    ["the Bold row", (page) => pressBar(page, "bold")],
    ["the Bold button", (page) => page.click('#app .mdm-favorites button[data-type="bold"]')],
  ]) {
    const h = await open({ text: "Some words.\n", scores: 0, seed: { settings: { favorites: "shown" } } });
    assert.equal((await barState(h.page, "bold")).off, true, how + ": Bold is not greyed in a document nobody has been in");
    await h.page.evaluate(() => document.querySelector('#app .mdm-favorites button[data-type="bold"]').click());
    await sleep(150);
    assert.equal(await docText(h.page), "Some words.\n", how + ": Bold wrote into a document nobody has been in");
    const words = await h.page.evaluate(() => {
      const b = document.querySelector("#app .cm-content > .cm-line").getBoundingClientRect();
      return { x: b.left + 40, y: b.top + b.height / 2 };
    });
    await h.page.mouse.click(words.x, words.y);
    await sleep(150);
    assert.equal((await barState(h.page, "bold")).off, false, how + ": Bold still greyed with a caret in the text");
    await setSelection(h.page, 0);
    await press(h.page);
    await sleep(150);
    assert.equal(await h.page.evaluate(() => window.__mdm.view.hasFocus), true, how + " left the text without the focus");
    await h.page.keyboard.type("x");
    await sleep(100);
    assert.equal(await docText(h.page), "**x**Some words.\n", how + ": what was typed after it went elsewhere");
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// The other half of a document that is nobody's: what works where the caret
// is has no caret on screen to work at, and greys out (atCaret in main.js).
// The owner, 2026-11-26: a click left of the line numbers and then Centered
// text centred the paragraph the caret had just left, "quiero que el botón
// se deshabilite en ese caso". Every control of the bar that says it works
// on the selection or writes into the text is walked by what it says it is
// (mdm-btn--caret, mdm-btn--edit, a cell of a panel of such), not by a list
// of names, so that one added later is greyed or named here: the ones that
// stay live with nobody in are named, each for why, and greyed only by a
// state of their own (nothing to undo, no score to walk). Three ways to a
// document that is nobody's, each followed by Centered text: the document
// as it opens, a click in the dead margin, and a second click on a drawing,
// which puts its source away. A press on what is greyed writes nothing and
// opens nothing, from the pointer and from the keyboard; a click in the text
// gives every one of them back.
const LIVE_WITH_NOBODY = {
  "menu-edit": "a word over rows that do not all work at the caret (Undo, Find)",
  undo: "the history is undone wherever the caret is",
  redo: "the same",
  find: "the search opens on its matches, and from outside the text on purpose (openSearch, G118)",
  replace: "the same",
  "mdm-hyphenation": "writes the language into the header, wherever the caret is",
  "menu-score": "a word over rows that do not all work at the caret (Score navigation)",
  "mdm-score-navigation": "the mode starts on a score in sight, and holds no caret of the text",
  "favorites-more": "the », whose rows say it one by one",
};
test("what works where the caret is greys out while nobody is in the document, and a press on it does nothing, until a caret is in the text", { skip }, async () => {
  const TEXT = "First paragraph.\n\nSecond paragraph.\n\n$$\ne^{i\\pi} + 1 = 0\n$$\n\nLast paragraph.\n";
  const h = await open({ text: TEXT, scores: 0, seed: { settings: { favorites: "shown" } } });
  // Every flagged control: its name, where it is, greyed, greyed by a state
  // of its own, and whether it is in sight to be pressed by the pointer.
  const walk = () =>
    h.page.evaluate(() =>
      Array.from(document.querySelectorAll("#app .mdm-toolbar [data-type]"))
        .filter((el) => el.matches(".mdm-btn--caret, .mdm-btn--edit, .mdm-btn--caret [data-type]"))
        .map((el) => {
          const style = getComputedStyle(el);
          const glyph = el.classList.contains("mdm-btn") && el.querySelector(":scope > svg");
          return {
            name: el.getAttribute("data-type"),
            where: el.closest(".mdm-favorites") ? "row" : el.classList.contains("mdm-word") ? "word" : "menu",
            greyed: (style.pointerEvents === "none" && Number(style.opacity) < 1) || (!!glyph && Number(getComputedStyle(glyph).opacity) < 1),
            own: el.classList.contains("mdm-menu__item--off") || el.classList.contains("mdm-btn--off"),
          };
        })
    );
  const nobody = async (how) => {
    const all = await walk();
    assert.ok(all.length > 60, how + ": the walk found " + all.length + " controls");
    for (const c of all) {
      const live = Object.prototype.hasOwnProperty.call(LIVE_WITH_NOBODY, c.name);
      assert.equal(c.greyed, live ? c.own : true, how + ": " + c.where + " " + c.name + (c.greyed ? " greyed" : " not greyed") + " with nobody in the document");
    }
    for (const name of Object.keys(LIVE_WITH_NOBODY)) assert.ok(all.some((c) => c.name === name), how + ": " + name + " is no longer on the bar");
    for (const name of ["menu-format", "menu-paragraph", "menu-insert", "bold", "align-center", "alignment", "indent", "indent-more", "headings", "insert-table", "symbol-quarter"]) {
      assert.ok(all.some((c) => c.name === name && c.greyed), how + ": " + name + " is not greyed");
    }
    // The pointer: the greyed words open nothing, the greyed buttons of the
    // row neither open nor write. The keyboard: Enter on a row or a button
    // left focused, a click by script, writes nothing either, Centered text
    // of the menu and of the Alignment button, and a music symbol's cell.
    const text = await docText(h.page);
    const selection = await selectionRanges(h.page);
    // Each read on its own: a press on a button without a panel shuts
    // whatever one is open, which would hide one that a greyed press opened.
    const shut = async (what) => {
      await sleep(80);
      assert.equal(await h.page.$$eval("#app .mdm-toolbar__item--open", (els) => els.length), 0, how + ": " + what + ", greyed, opened its panel");
    };
    for (const name of ["menu-format", "menu-paragraph", "menu-insert"]) {
      await h.page.click('#app .mdm-toolbar button[data-type="' + name + '"]');
      await shut(name);
    }
    for (const name of ["bold", "alignment", "indent", "headings", "insert-table", "code-block"]) {
      await h.page.click('#app .mdm-favorites button[data-type="' + name + '"]');
      await shut("the row's " + name);
    }
    await h.page.evaluate(() => {
      document.querySelectorAll('#app .mdm-toolbar [data-type="align-center"], #app .mdm-toolbar [data-type="indent-more"], #app .mdm-toolbar [data-type="bold"], #app .mdm-toolbar [data-type="insert-rule"], #app .mdm-toolbar [data-type="symbol-quarter"], #app .mdm-toolbar [data-type="unordered-list"]').forEach((el) => el.click());
    });
    await sleep(200);
    assert.equal(await docText(h.page), text, how + ": a greyed control wrote into the text");
    assert.deepEqual(await selectionRanges(h.page), selection, how + ": a greyed control moved the selection");
    assert.equal(await h.page.evaluate(() => window.__mdm.view.hasFocus), false, how + ": a greyed control took the reader into the text");
  };
  // A click in the text: nothing is greyed but by a state of its own.
  const somebody = async (how) => {
    for (const c of await walk()) assert.equal(c.greyed, c.own, how + ": " + c.where + " " + c.name + (c.greyed ? " greyed" : " not greyed") + " with a caret in the text");
  };
  const clickOn = async (needle) => {
    const at = await h.page.evaluate((needle) => {
      const l = Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find((x) => x.textContent === needle);
      const b = l.getBoundingClientRect();
      return { x: b.left + 30, y: b.top + b.height / 2, margin: b.left - 60 };
    }, needle);
    await sleep(700);
    await h.page.mouse.click(at.x, at.y);
    await sleep(200);
    return at;
  };

  await nobody("a document just opened");
  await clickOn("Second paragraph.");
  await somebody("a click in the text");
  // The owner's way: the caret in a paragraph, then a click out in the
  // margin left of the line numbers.
  const at = await clickOn("Second paragraph.");
  await sleep(700);
  await h.page.mouse.click(at.margin, at.y);
  await sleep(200);
  await nobody("a click in the dead margin");
  await clickOn("Last paragraph.");
  await somebody("a click in the text after the margin");
  // A drawing opened by a click and put away by a second one.
  const eq = await h.page.evaluate(() => {
    const b = document.querySelector("#app .mdm-math--block .katex-display").getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  });
  await sleep(700);
  await h.page.mouse.click(eq.x, eq.y);
  await sleep(300);
  await somebody("a click on a drawing");
  const again = await h.page.evaluate(() => {
    const b = document.querySelector("#app .mdm-math--block .katex-display").getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  });
  await sleep(700);
  await h.page.mouse.click(again.x, again.y);
  await sleep(300);
  await nobody("a second click on a drawing");
  // And with a caret back in, Centered text does its work where the caret is.
  await clickOn("Last paragraph.");
  await pressBar(h.page, "align-center");
  await sleep(200);
  assert.match(await docText(h.page), /::: \{\.text-center\}\nLast paragraph\.\n:::/, "Centered text did nothing with a caret in the text");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---- The rest of the block keys ----

// The digit is the level, 0 the paragraph, and a letter names the block that
// has no level (D19). The digits are on Ctrl alone since 2026-10-03 (the
// owner's call; they were on Ctrl+Shift) and the letters on Ctrl+Shift. The
// keys are the page's own keymap and carry
// CodeMirror's stopPropagation, so a key answered here never reaches the
// workbench as well. Three of the letters are bound: C for the code block, T
// for the boxes and, since 2026-12-17, Q for the Quarto block. U, O and Q
// were the bullets, the numbers and the quote for a day and were given back
// on 2026-09-19 (the marks are so little to type that the chord bought
// nothing, and on Linux fcitx5 takes Ctrl+Shift+U for its `U+` prompt before
// any editor sees it), so U and O are pressed here to prove they do nothing
// and reach VS Code instead.
//
// Pressed the way a keyboard presses them, which is not the way
// page.keyboard.press does: a browser applies Shift to `key` itself, so
// Ctrl+Shift+U arrives as "U" and Ctrl+Shift+2 as whatever the layout writes
// over the 2, while press("2") with Shift held sends a plain "2".
// CodeMirror reads those through different branches of its keymap (it falls
// back to the key's base name by keyCode), and one of them is not the branch
// a keyboard reaches: with Puppeteer's own "u", Ctrl+Shift+U ran Ctrl+U
// first, which is undoSelection in historyKeymap. The owner's board is the
// Spanish one, where none of these digits is the character it is named
// after, so that is the layout the keys are pressed in here.
const LAYOUTS = {
  // code and keyCode of the key, then what each layout writes with Shift.
  0: ["Digit0", 48, { us: ")", es: "=" }],
  1: ["Digit1", 49, { us: "!", es: "!" }],
  2: ["Digit2", 50, { us: "@", es: '"' }],
  3: ["Digit3", 51, { us: "#", es: "\u00b7" }],
  5: ["Digit5", 53, { us: "%", es: "%" }],
  6: ["Digit6", 54, { us: "^", es: "&" }],
  c: ["KeyC", 67, { us: "C", es: "C" }],
  u: ["KeyU", 85, { us: "U", es: "U" }],
  o: ["KeyO", 79, { us: "O", es: "O" }],
  t: ["KeyT", 84, { us: "T", es: "T" }],
  q: ["KeyQ", 81, { us: "Q", es: "Q" }],
};

// Ctrl+Shift+<name> on `layout`, dispatched through CDP because Puppeteer's
// keyboard cannot send a shifted character with its own keyCode.
async function blockChord(page, name, layout) {
  const [code, keyCode, shifted] = LAYOUTS[name];
  const cdp = await page.createCDPSession();
  for (const type of ["rawKeyDown", "keyUp"]) {
    await cdp.send("Input.dispatchKeyEvent", {
      type: type,
      key: shifted[layout || "es"],
      code: code,
      windowsVirtualKeyCode: keyCode,
      nativeVirtualKeyCode: keyCode,
      // Ctrl and Shift, as CDP numbers the modifiers.
      modifiers: 2 | 8,
    });
  }
  await cdp.detach();
}

// `text` with the caret at `pos` and Ctrl+Shift+<name> pressed on `layout`.
async function blockKeyOn(text, pos, name, layout) {
  const h = await open({ text, scores: 0 });
  await setSelection(h.page, Array.isArray(pos) ? pos.map((p) => (typeof p === "number" ? { anchor: p } : p)) : pos);
  await blockChord(h.page, name, layout);
  await sleep(120);
  const out = await docText(h.page);
  assert.deepEqual(h.errors, []);
  await h.close();
  return out;
}

// Ctrl+<digit>, the key of a level, as a keyboard sends it: on the row over
// the letters, where a Spanish or a US board writes the digit and a French
// one another character on the same key (`from` "fr": the level has to be
// the key's own and not the character it prints, which is CodeMirror's
// fall back to the key's base name by keyCode), or on the number pad
// ("pad"), which writes the same digit from another key.
const AZERTY_ROW = ["\u00e0", "&", "\u00e9", '"', "'", "(", "-", "\u00e8"];
async function levelChord(page, level, from) {
  const pad = from === "pad";
  const cdp = await page.createCDPSession();
  for (const type of ["rawKeyDown", "keyUp"]) {
    await cdp.send("Input.dispatchKeyEvent", {
      type: type,
      key: from === "fr" ? AZERTY_ROW[level] : String(level),
      code: (pad ? "Numpad" : "Digit") + level,
      windowsVirtualKeyCode: (pad ? 96 : 48) + level,
      nativeVirtualKeyCode: (pad ? 96 : 48) + level,
      isKeypad: pad,
      // Ctrl alone, as CDP numbers the modifiers.
      modifiers: 2,
    });
  }
  await cdp.detach();
}

// `text` with the caret at `pos` and Ctrl+<level> pressed, `from` as above.
async function levelKeyOn(text, pos, level, from) {
  const h = await open({ text, scores: 0 });
  await setSelection(h.page, Array.isArray(pos) ? pos.map((p) => (typeof p === "number" ? { anchor: p } : p)) : pos);
  await levelChord(h.page, level, from);
  await sleep(120);
  const out = await docText(h.page);
  assert.deepEqual(h.errors, []);
  await h.close();
  return out;
}

test("Ctrl+<digit> sets the heading of that level, the level a line has takes it off, and 0 is the paragraph", { skip }, async () => {
  assert.equal(await levelKeyOn("Title\n\nBody.\n", 2, 2), "## Title\n\nBody.\n");
  // The level the line already is, as the ticked row of the menu does.
  assert.equal(await levelKeyOn("## Title\n", 4, 2), "Title\n");
  // Another level over it, and the first and the last of the six.
  assert.equal(await levelKeyOn("## Title\n", 4, 1), "# Title\n");
  assert.equal(await levelKeyOn("## Title\n", 4, 5), "##### Title\n");
  assert.equal(await levelKeyOn("## Title\n", 4, 6), "###### Title\n");
  // 0 is the paragraph whatever the level was, which is what it is for: at
  // the keyboard nothing says what level the line is.
  assert.equal(await levelKeyOn("###### Title\n", 8, 0), "Title\n");
  assert.equal(await levelKeyOn("Body.\n", 2, 0), "Body.\n");
  // Every selected line, blank lines left alone, as a row does.
  assert.equal(await levelKeyOn("one\n\ntwo\n", [{ anchor: 0, head: 8 }], 3), "### one\n\n### two\n");
  // Not in a score, where no heading belongs: the line is left as it is.
  assert.equal(await levelKeyOn("```abc\nX:1\n```\n", 9, 1), "```abc\nX:1\n```\n");
  // The same key on a French board, where it writes an e with an accent
  // and not a 2: the level is the key's own, not the character it prints.
  assert.equal(await levelKeyOn("Title\n", 2, 2, "fr"), "## Title\n");
  // There are six levels, and a seventh digit is no key of the editor's.
  assert.equal(await levelKeyOn("Title\n", 2, 7), "Title\n");
  // The digit of the number pad is another key, which VS Code tells apart
  // too (Ctrl+Numpad0 resets its zoom): it sets no level and no paragraph.
  assert.equal(await levelKeyOn("Title\n", 2, 2, "pad"), "Title\n");
  assert.equal(await levelKeyOn("## Title\n", 4, 0, "pad"), "## Title\n");
  // And the chord the levels had until 2026-10-03 is given back: on the
  // Spanish board and on the US one it leaves the line as it is.
  assert.equal(await blockKeyOn("Title\n", 2, 2), "Title\n");
  assert.equal(await blockKeyOn("Title\n", 2, 2, "us"), "Title\n");

  // On a Mac the levels are where they were, under Cmd+Option with the
  // letters, and Cmd and a digit is not the editor's.
  const mac = await open({ text: "Title\n", scores: 0, platform: "MacIntel" });
  await setSelection(mac.page, 2);
  await chord(mac.page, ["Meta"], "2");
  assert.equal(await docText(mac.page), "Title\n");
  await chord(mac.page, ["Meta", "Alt"], "2");
  assert.equal(await docText(mac.page), "## Title\n");
  assert.deepEqual(mac.errors, []);
  await mac.close();
});

test("Ctrl+Shift+T does what its row does, and the lists and the quote name no key", { skip }, async () => {
  const keys = async (page) => {
    const out = [];
    for (const name of ["unordered-list", "ordered-list", "task-list", "quote"]) {
      const row = await barState(page, name);
      out.push([row.name, row.key, row.keys]);
    }
    return out;
  };
  const h = await open({ text: "Violin\n", scores: 0 });
  // U, O and Q were theirs for a day and went on 2026-09-19: a row that
  // names a key the editor no longer answers is a row that lies, so the
  // three name none, and carry no aria-keyshortcuts for a screen reader
  // either.
  assert.deepEqual(await keys(h.page), [
    ["Unordered list", null, null],
    ["Ordered list", null, null],
    ["Task list", "Ctrl+Shift+T", "Control+Shift+T"],
    ["Quote", null, null],
  ]);
  assert.deepEqual(h.errors, []);
  await h.close();

  // Every row writes its own mark, key or no key.
  const pairs = [
    ["unordered-list", "- Violin\n"],
    ["ordered-list", "1. Violin\n"],
    ["task-list", "- [ ] Violin\n"],
    ["quote", "> Violin\n"],
  ];
  for (const [button, written] of pairs) {
    const byButton = await buttonOn("Violin\n", 3, button);
    assert.equal(byButton.text, written, button);
  }
  // The one key left boxes the line and, pressed again, takes the box off
  // and leaves the item, as its button does.
  assert.equal(await blockKeyOn("Violin\n", 3, "t"), "- [ ] Violin\n");
  assert.equal(await blockKeyOn("- [ ] Violin\n", 8, "t"), "- Violin\n");
  // The two that went leave the text alone now; Q is the Quarto block's.
  for (const name of ["u", "o"]) assert.equal(await blockKeyOn("Violin\n", 3, name), "Violin\n", name);

  // On a Mac the row is Cmd+Option, where Cmd+Shift+3, 4 and 5 are the
  // system's screenshots.
  const mac = await open({ text: "Violin\n", scores: 0, platform: "MacIntel" });
  assert.deepEqual((await keys(mac.page))[2], ["Task list", "\u2325\u2318T", "Meta+Alt+T"]);
  await setSelection(mac.page, 3);
  await chord(mac.page, ["Meta", "Alt"], "t");
  assert.equal(await docText(mac.page), "- [ ] Violin\n");
  assert.deepEqual(mac.errors, []);
  await mac.close();
});

// ---- The clicks of the bench (section 22) ----

// The centre of the first element under #app that `selector` matches and
// whose text holds `needle`, shifted by `dx` from its left edge when given.
function centerOf(page, selector, needle, dx) {
  return page.evaluate(
    (selector, needle, dx) => {
      const el = Array.from(document.querySelectorAll("#app " + selector)).find(
        (e) => needle === null || e.textContent.includes(needle)
      );
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: dx === null ? b.left + b.width / 2 : b.left + dx, y: b.top + b.height / 2 };
    },
    selector,
    needle === undefined ? null : needle,
    dx === undefined ? null : dx
  );
}

test("a click on the drawn bullet or number puts the caret at the item's text (ED25, G066)", { skip }, async () => {
  // The drawing stands for `- `: the caret used to land beside the hidden
  // dash, and the letter typed next unmade the item (`x- Viola`).
  let h = await open({ text: "- Violin\n- Viola\n", scores: 0 });
  await sleep(200);
  let at = await h.page.evaluate(() => {
    const b = document.querySelectorAll("#app .mdm-bullet")[1].getBoundingClientRect();
    return { x: b.left + 3, y: b.top + b.height / 2 };
  });
  await h.page.mouse.click(at.x, at.y);
  await sleep(150);
  await h.page.keyboard.type("x");
  assert.equal(await docText(h.page), "- Violin\n- xViola\n");
  assert.deepEqual(h.errors, []);
  await h.close();
  // The number of an ordered item, clicked on its right half.
  h = await open({ text: "1. one\n2. two\n", scores: 0 });
  await sleep(200);
  at = await h.page.evaluate(() => {
    const b = document.querySelectorAll("#app .mdm-li-number")[1].getBoundingClientRect();
    return { x: b.right - 3, y: b.top + b.height / 2 };
  });
  await h.page.mouse.click(at.x, at.y);
  await sleep(150);
  await h.page.keyboard.type("x");
  assert.equal(await docText(h.page), "1. one\n2. xtwo\n");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a task box flips its own text inside a quote and on a `2)` item (G076)", { skip }, async () => {
  const text = "> - [ ] quoted task\n\n2) [x] paren task\n\n> 1. [x] quote ordered\n";
  const h = await open({ text, scores: 0 });
  await sleep(200);
  for (let i = 0; i < 3; i++) {
    const at = await h.page.evaluate((i) => {
      const b = document.querySelectorAll("#app input.mdm-task")[i].getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }, i);
    await h.page.mouse.click(at.x, at.y);
    await sleep(700);
  }
  assert.equal(await docText(h.page), "> - [x] quoted task\n\n2) [ ] paren task\n\n> 1. [ ] quote ordered\n");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("Ctrl+click follows a link, Alt+click when Ctrl adds a caret, and a plain click edits it (ED12, G083)", { skip }, async () => {
  const text = "See [CommonMark](https://spec.commonmark.org/0.31.2/) and <https://x.org> and https://y.org and <a@b.org>.\n";
  let h = await open({ text, scores: 0 });
  await sleep(200);
  const posts = () => h.page.evaluate(() => window.__posts.filter((m) => m.type === "openLink").map((m) => m.href));
  const ctrlClick = async (needle, mod) => {
    const at = await centerOf(h.page, ".mdm-link", needle);
    assert.ok(at, "no link drawn for " + needle);
    await h.page.keyboard.down(mod || "Control");
    await h.page.mouse.click(at.x, at.y);
    await h.page.keyboard.up(mod || "Control");
    await sleep(700);
  };
  // A plain click puts the caret in the label and follows nothing.
  let at = await centerOf(h.page, ".mdm-link", "CommonMark");
  await h.page.mouse.click(at.x, at.y);
  await sleep(700);
  const head = (await selectionRanges(h.page))[0][0];
  assert.ok(head >= 5 && head <= 15, "the caret is not in the label: " + head);
  assert.deepEqual(await posts(), []);
  // Ctrl+click follows it, and moves no caret.
  const before = await selectionRanges(h.page);
  await ctrlClick("CommonMark");
  assert.deepEqual(await posts(), ["https://spec.commonmark.org/0.31.2/"]);
  assert.deepEqual(await selectionRanges(h.page), before, "Ctrl+click moved the caret");
  // An autolink and a bare address are their own destination, and an
  // address with an @ and no scheme is mail.
  await ctrlClick("x.org");
  await ctrlClick("y.org");
  await ctrlClick("a@b.org");
  assert.deepEqual(await posts(), [
    "https://spec.commonmark.org/0.31.2/",
    "https://x.org",
    "https://y.org",
    "mailto:a@b.org",
  ]);
  assert.deepEqual(h.errors, []);
  await h.close();
  // With editor.multiCursorModifier = ctrlCmd, Ctrl+click adds a caret and
  // Alt+click is what follows, as VS Code swaps them.
  h = await open({ text, scores: 0, seed: { settings: { multiCursorModifier: "ctrlCmd" } } });
  await sleep(200);
  await setSelection(h.page, 0);
  await ctrlClick("CommonMark");
  assert.deepEqual(await posts(), []);
  assert.equal((await selectionRanges(h.page)).length, 2, "Ctrl+click did not add a caret");
  await ctrlClick("CommonMark", "Alt");
  assert.deepEqual(await posts(), ["https://spec.commonmark.org/0.31.2/"]);
  assert.deepEqual(h.errors, []);
  await h.close();
  // A link to a heading of this document moves the caret to the heading,
  // and nothing goes to the host.
  h = await open({ text: "# Scales again\n\nSee [the scales](#scales-again) below.\n", scores: 0 });
  await sleep(200);
  await ctrlClick("the scales");
  assert.deepEqual(await posts(), []);
  assert.deepEqual(await selectionRanges(h.page), [[2, 2]]);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// Followed when the click is let go and not when it is pressed, as VS
// Code's own editor follows a link on mouseup. From the press, VS Code's "Do
// you want Code to open the external website?" came up before the window had
// taken the release, and the window kept the pointer grabbed: the pointer
// stayed the hand and the dialog's Open took no click (VS Code 1.133 on X11,
// 2026-10-14). The click of the release is the follow's and opens no
// drawing: on a link in a table's cell it opened the table's source. Every
// drawing a link can be followed out of is named here (a table's cell, a
// figure's caption; the title block's in webview-title.test.js, the list of
// references in webview-markdown.test.js; an equation and a score draw no
// link), and so are a link to a heading and a reference to an equation,
// which are followed inside the document.
test("a link is followed when the click is let go and not when it is pressed, and its click opens no drawing", { skip }, async () => {
  const filler = Array.from({ length: 80 }, (_, i) => "Paragraph " + i + " between the heading and the links.").join("\n\n");
  const text =
    "# Scales\n\n$$\nE = mc^2\n$$ {#eq-one}\n\n" + filler +
    "\n\nProse with [a prose link](https://p.org), [the heading](#scales) and @eq-one.\n\n" +
    "| A | B |\n|---|---|\n| [cell link](https://t.org) | - [ ] other cell |\n\n" +
    "![A caption with [caption link](https://f.org)](pic.png)\n\nEnd of the text.\n";
  const h = await open({ text, scores: 0, height: 700 });
  await sleep(200);
  const posts = () => h.page.evaluate(() => window.__posts.filter((m) => m.type === "openLink").map((m) => m.href));
  const scrollTop = () => h.page.evaluate(() => window.__mdm.view.scrollDOM.scrollTop);
  const caret = text.length - 3;
  // The thing to press in view, with the caret back at the end of the text.
  const reach = async (sel, needle) => {
    await setSelection(h.page, caret);
    const at = await h.page.evaluate((sel, needle) => {
      const el = Array.from(document.querySelectorAll("#app " + sel)).find((e) => e.textContent.includes(needle));
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const b = el.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }, sel, needle);
    assert.ok(at, "nothing drawn for " + needle);
    await sleep(100);
    return at;
  };
  const cases = [
    [".mdm-link", "a prose link", "https://p.org"],
    [".mdm-link", "cell link", "https://t.org"],
    [".mdm-link", "caption link", "https://f.org"],
    [".mdm-link", "the heading", null],
    [".mdm-eqref", "1", null],
  ];
  for (const [sel, needle, href] of cases) {
    const at = await reach(sel, needle);
    const sent = (await posts()).length;
    const top = await scrollTop();
    await h.page.keyboard.down("Control");
    await h.page.mouse.move(at.x, at.y);
    await h.page.mouse.down();
    await sleep(200);
    assert.equal((await posts()).length, sent, needle + ": followed on the press");
    assert.deepEqual(await selectionRanges(h.page), [[caret, caret]], needle + ": the press moved the caret");
    assert.equal(await scrollTop(), top, needle + ": the press moved the page");
    await h.page.mouse.up();
    await h.page.keyboard.up("Control");
    await sleep(300);
    if (href) {
      assert.deepEqual((await posts()).slice(sent), [href], needle + ": not followed on the release");
      // The drawing it is in stays drawn: no caret went into its source.
      assert.deepEqual(await selectionRanges(h.page), [[caret, caret]], needle + ": the click opened what the link is in");
    } else if (needle === "the heading") {
      assert.deepEqual(await selectionRanges(h.page), [[2, 2]], "the link to the heading was not followed on the release");
    } else {
      assert.notEqual(await scrollTop(), top, "the reference was not followed on the release");
      assert.deepEqual(await selectionRanges(h.page), [[caret, caret]]);
    }
  }
  // A press dragged off what it went down on follows nothing, and its click
  // opens nothing either: off the link onto the other cell of its table,
  // and off the prose's link onto the words beside it.
  for (const [needle, to] of [["cell link", "other cell"], ["a prose link", "Prose with"]]) {
    const at = await reach(".mdm-link", needle);
    const off = await h.page.evaluate((to) => {
      const range = document.createRange();
      const walk = document.createTreeWalker(document.querySelector("#app .cm-content"), NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const i = n.textContent.indexOf(to);
        if (i === -1) continue;
        range.setStart(n, i);
        range.setEnd(n, i + 3);
        const b = range.getBoundingClientRect();
        return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      }
      return null;
    }, to);
    assert.ok(off, "no words " + to);
    const sent = (await posts()).length;
    await h.page.keyboard.down("Control");
    await h.page.mouse.move(at.x, at.y);
    await h.page.mouse.down();
    await h.page.mouse.move(off.x, off.y, { steps: 4 });
    await h.page.mouse.up();
    await h.page.keyboard.up("Control");
    await sleep(300);
    assert.equal((await posts()).length, sent, needle + ": followed though dragged off");
    assert.deepEqual(await selectionRanges(h.page), [[caret, caret]], needle + ": the press dragged off opened something");
  }
  // Dragged out of the text, into the margin beside it, the press has a
  // click that never reaches the text, and the next click in the text is
  // its own: the box in the table's other cell, which its click ticks
  // (handleChromeClick), is ticked.
  let at = await reach(".mdm-link", "cell link");
  const margin = await h.page.evaluate((y) => {
    const x = document.querySelector("#app .cm-content").getBoundingClientRect().left - 8;
    const under = document.elementFromPoint(x, y);
    return under && !under.closest(".cm-content") ? { x, y } : null;
  }, at.y);
  assert.ok(margin, "no margin beside the text");
  await h.page.keyboard.down("Control");
  await h.page.mouse.move(at.x, at.y);
  await h.page.mouse.down();
  await h.page.mouse.move(margin.x, margin.y, { steps: 4 });
  await h.page.mouse.up();
  await h.page.keyboard.up("Control");
  await sleep(700);
  at = await reach(".mdm-table input.mdm-task", "");
  await h.page.mouse.click(at.x, at.y);
  await sleep(300);
  assert.ok((await docText(h.page)).includes("| - [x] other cell |"), "the click after a press dragged out of the text was taken for the press's");
  // A press to follow whose release never came (the button let go over
  // another frame of the window) is forgotten by the next press: a plain
  // click on the link then edits it and follows nothing.
  at = await reach(".mdm-link", "a prose link");
  const sent = (await posts()).length;
  await h.page.evaluate(() => {
    const link = Array.from(document.querySelectorAll("#app .mdm-link")).find((e) => e.textContent.includes("a prose link"));
    link.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, ctrlKey: true, button: 0, detail: 1 }));
  });
  await sleep(700);
  await h.page.mouse.click(at.x, at.y);
  await sleep(300);
  assert.equal((await posts()).length, sent, "a plain click followed the link a press before it went down on");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a link to a heading goes to the heading the page gives that identifier", { skip }, async () => {
  // Each heading with the identifier Quarto 1.9.37 wrote for it
  // (2026-09-29): its attributes are not its text, a repeat takes `-1` and
  // `-2` counted against every identifier before it, one written on a
  // heading included and matched case and all, a link gives its label and
  // not its address, code and maths their source, a note's call its label,
  // and the dashes and the ellipsis of smart punctuation go. The guess
  // before this kept `{.unnumbered}` in the text and gave no `-1`, so the
  // first two links went nowhere and the third to the first heading.
  const heads = [
    ["# Intro {.unnumbered}", "intro"],
    ["# Intro", "intro-1"],
    ["## Intro {-}", "intro-2"],
    ['## *Scales* and [modes](https://x.org/m "T")', "scales-and-modes"],
    ["## The `foo_bar` rule and $E=mc^2$", "the-foo_bar-rule-and-emc2"],
    ["## 1. Allegro -- fast... don't", "allegro-fast-dont"],
    ["## Own {#MyOwn}", "MyOwn"],
    ["## MyOwn", "myown"],
    ["## First {#allegro}", "allegro"],
    ["## Allegro", "allegro-1"],
    ["## A call[^1] here", "a-call1-here"],
    ["## 123", "section"],
    ["Setext {#set}\n------", "set"],
  ];
  let text = "";
  const starts = [];
  for (const [line] of heads) {
    starts.push(text.length + /^(?:#{1,6}[ \t]+)?/.exec(line)[0].length);
    text += line + "\n\n";
  }
  text += heads.map(([, id], i) => "[to" + i + "](#" + id + ")").join(" ") + "\n\n[^1]: The note.\n";
  const h = await open({ text, scores: 0 });
  await sleep(200);
  for (let i = 0; i < heads.length; i++) {
    await setSelection(h.page, text.length - 3);
    await sleep(50);
    const at = await h.page.evaluate((label) => {
      const el = Array.from(document.querySelectorAll("#app .mdm-link")).find((e) => e.textContent === label);
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const b = el.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }, "to" + i);
    assert.ok(at, "no link drawn for #" + heads[i][1]);
    await h.page.keyboard.down("Control");
    await h.page.mouse.click(at.x, at.y);
    await h.page.keyboard.up("Control");
    await sleep(100);
    assert.deepEqual(await selectionRanges(h.page), [[starts[i], starts[i]]], "#" + heads[i][1]);
  }
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("Ctrl+click on a reference to an equation brings the equation into view, and so does a link to its label, the caret staying", { skip }, async () => {
  // The equation far above the reference, out of the pane and out of what
  // CodeMirror draws, as the page's link goes to it; the caret stays where it
  // was, since a caret in an equation opens its source (showEquation).
  const filler = Array.from({ length: 200 }, (_, i) => "Paragraph " + i + " between the equation and the reference.").join("\n\n");
  const text = "$$\nE = mc^2\n$$ {#eq-mass}\n\n" + filler + "\n\nSee @eq-mass and [the law](#eq-mass).\n";
  const h = await open({ text, scores: 0, height: 600 });
  const inView = () =>
    h.page.evaluate(() => {
      const eq = document.querySelector("#app .mdm-math--numbered");
      if (!eq) return false;
      const b = eq.getBoundingClientRect();
      return b.top >= 0 && b.bottom <= window.innerHeight;
    });
  for (const target of [".mdm-eqref-link", ".mdm-link"]) {
    const caret = text.length - 2;
    await setSelection(h.page, caret);
    await h.page.evaluate(() => {
      const s = window.__mdm.view.scrollDOM;
      s.scrollTop = s.scrollHeight;
    });
    await sleep(100);
    assert.equal(await inView(), false, "the equation was in view before the click");
    const at = await h.page.evaluate((sel) => {
      const el = document.querySelector("#app " + sel);
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const b = el.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }, target);
    assert.ok(at, "nothing drawn for " + target);
    await h.page.keyboard.down("Control");
    await h.page.mouse.click(at.x, at.y);
    await h.page.keyboard.up("Control");
    await sleep(300);
    assert.equal(await inView(), true, target + " did not bring the equation into view");
    assert.deepEqual(await selectionRanges(h.page), [[caret, caret]], target);
  }
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("Ctrl+click on a reference to a figure brings the figure into view, and so does a link to its label, the caret staying", { skip }, async () => {
  // As for an equation (the test above): the figure far above the
  // reference, out of the pane, and the caret left where it was, since a
  // caret in a figure opens its source (showFigure). A picture and a div
  // that is a figure, each by its own reference and by a link to its label.
  const filler = Array.from({ length: 200 }, (_, i) => "Paragraph " + i + " between the figure and the reference.").join("\n\n");
  const text =
    "![A picture](a.svg){#fig-picture}\n\n::: {#fig-tune}\nA tune would stand here.\n\nIts caption.\n:::\n\n" + filler +
    "\n\nSee @fig-picture and [the picture](#fig-picture), @fig-tune and [the tune](#fig-tune).\n";
  const h = await open({ text, scores: 0, height: 600, seed: { docBase: "https://vsc.test/home/me/papers" } });
  const inView = (selector) =>
    h.page.evaluate((selector) => {
      const el = document.querySelector("#app " + selector);
      if (!el) return false;
      const b = el.getBoundingClientRect();
      return b.top >= 0 && b.bottom <= window.innerHeight;
    }, selector);
  const cases = [
    [".mdm-eqref-link[data-mdm-fig='fig-picture']", ".mdm-figcaption"],
    [".mdm-link", ".mdm-figcaption"],
    [".mdm-eqref-link[data-mdm-fig='fig-tune']", ".mdm-figure-lead"],
    [".mdm-link ~ .mdm-link", ".mdm-figure-lead"],
  ];
  for (const [target, lands] of cases) {
    const caret = text.length - 2;
    await setSelection(h.page, caret);
    await h.page.evaluate(() => {
      const s = window.__mdm.view.scrollDOM;
      s.scrollTop = s.scrollHeight;
    });
    await sleep(100);
    assert.equal(await inView(lands), false, "the figure was in view before the click on " + target);
    const at = await h.page.evaluate((sel) => {
      const el = document.querySelector("#app " + sel);
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const b = el.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }, target);
    assert.ok(at, "nothing drawn for " + target);
    await h.page.keyboard.down("Control");
    await h.page.mouse.click(at.x, at.y);
    await h.page.keyboard.up("Control");
    await sleep(300);
    assert.equal(await inView(lands), true, target + " did not bring the figure into view");
    assert.deepEqual(await selectionRanges(h.page), [[caret, caret]], target);
  }
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("Ctrl+click on a reference to a table brings the table into view, and so does a link to its label, the caret staying", { skip }, async () => {
  // As for a figure (the test above): a table whose caption carries the
  // label and a div that is a table, each by its own reference and by a
  // link to its label (showTable).
  const table = (name) => "| " + name + " | x |\n|---|---|\n| r | y |\n";
  const filler = Array.from({ length: 200 }, (_, i) => "Paragraph " + i + " between the table and the reference.").join("\n\n");
  const text =
    table("A") + "\n: The shapes {#tbl-shapes}\n\n::: {#tbl-pair}\n" + table("B") + "\n" + table("C") + "\nThe pair.\n:::\n\n" + filler +
    "\n\nSee @tbl-shapes and [the shapes](#tbl-shapes), @tbl-pair and [the pair](#tbl-pair).\n";
  const h = await open({ text, scores: 0, height: 600 });
  const inView = (selector) =>
    h.page.evaluate((selector) => {
      const el = document.querySelector("#app " + selector);
      if (!el) return false;
      const b = el.getBoundingClientRect();
      return b.top >= 0 && b.bottom <= window.innerHeight;
    }, selector);
  const cases = [
    [".mdm-eqref-link[data-mdm-tbl='tbl-shapes']", ".mdm-table-caption"],
    [".mdm-link", ".mdm-table-caption"],
    [".mdm-eqref-link[data-mdm-tbl='tbl-pair']", ".mdm-table-lead"],
    [".mdm-link ~ .mdm-link", ".mdm-table-lead"],
  ];
  for (const [target, lands] of cases) {
    const caret = text.length - 2;
    await setSelection(h.page, caret);
    await h.page.evaluate(() => {
      const s = window.__mdm.view.scrollDOM;
      s.scrollTop = s.scrollHeight;
    });
    await sleep(100);
    assert.equal(await inView(lands), false, "the table was in view before the click on " + target);
    const at = await h.page.evaluate((sel) => {
      const el = document.querySelector("#app " + sel);
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const b = el.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }, target);
    assert.ok(at, "nothing drawn for " + target);
    await h.page.keyboard.down("Control");
    await h.page.mouse.click(at.x, at.y);
    await h.page.keyboard.up("Control");
    await sleep(300);
    assert.equal(await inView(lands), true, target + " did not bring the table into view");
    assert.deepEqual(await selectionRanges(h.page), [[caret, caret]], target);
  }
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a click on the label of an open figure, equation or table puts the caret in the label and leaves the source open, and what is typed goes into it", { skip }, async () => {
  // The label is part of the source of what it names, and a caret in it
  // keeps that source open, whatever the kind of block. A picture did not:
  // its braces come after its address, the picture was drawn again as soon
  // as the caret was past the address, and a click on `{#fig-circle}` put
  // the picture where the line had been, so the label could not be reached
  // to be edited (the owner, 2026-10-12).
  const text =
    "Intro.\n\n" +
    "![A picture](a.svg){#fig-picture}\n\n" +
    "$$\na = b\n$$ {#eq-one}\n\n" +
    "| A | x |\n|---|---|\n| r | y |\n\n: The caption {#tbl-one}\n\n" +
    "End.\n";
  const h = await open({ text, scores: 0, height: 1200, seed: { docBase: "https://vsc.test/home/me/papers" } });
  const label = (name) =>
    h.page.evaluate((name) => {
      const e = Array.from(document.querySelectorAll("#app .mdm-attr")).find((x) => x.textContent.indexOf(name) >= 0);
      if (!e) return null;
      const b = e.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }, name);
  const seen = () =>
    h.page.evaluate(() => ({
      lines: Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).map((l) => l.textContent).filter((t) => t.trim()),
      pictures: document.querySelectorAll("#app .cm-content img.mdm-image").length,
      differ: window.__mdm.checkDecorations(),
    }));
  // The label, a place inside what it names, and the lines of source that
  // are on screen while that is open.
  const cases = [
    ["fig-picture", text.indexOf("A picture") + 2, ["![A picture](a.svg){#fig-picture}"]],
    ["eq-one", text.indexOf("a = b") + 1, ["$$", "a = b", "$$ {#eq-one}"]],
    ["tbl-one", text.indexOf("| r |") + 3, ["| A | x |", "|---|---|", "| r | y |", ": The caption {#tbl-one}"]],
  ];
  try {
    for (const [name, inside, source] of cases) {
      await setSelection(h.page, inside);
      await sleep(200);
      const at = await label(name);
      assert.ok(at, name + ": the label is not on screen with its source open");
      await h.page.mouse.click(at.x, at.y);
      await sleep(250);
      const from = text.indexOf("{#" + name);
      const to = from + name.length + 3;
      const [[anchor, head]] = await selectionRanges(h.page);
      assert.equal(anchor, head, name);
      assert.ok(head > from && head < to, name + ": the caret is at " + head + ", outside the braces (" + from + " to " + to + ")");
      let now = await seen();
      for (const line of source) assert.ok(now.lines.includes(line), name + ": " + JSON.stringify(line) + " is not on screen after the click");
      assert.equal(now.differ, null, name);
      // The one picture of the document is drawn while its source is shut,
      // and under its source, not in place of it, while the caret is in its
      // braces (the source line is on show, above): one picture either way.
      assert.equal(now.pictures, 1, name);
      // Typed, a letter goes into the label and the source stays.
      await h.page.keyboard.type("z");
      await sleep(250);
      const typed = await docText(h.page);
      assert.equal(typed, text.slice(0, head) + "z" + text.slice(head), name);
      now = await seen();
      assert.equal(now.pictures, 1, name + ", typed");
      assert.equal(now.differ, null, name + ", typed");
      await h.page.keyboard.press("Backspace");
      await sleep(250);
      assert.equal(await docText(h.page), text, name);
    }
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a click on the caption of a table puts the caret in the caption's words, written after the table or before it, and a click on a cell in the cell", { skip }, async () => {
  // The caption is drawn by the table's widget, under the table or over it
  // as it is written beside the table, outside it: the click finds its
  // words by how far they are from the head of the table, on either side
  // (TableWidget, revealBlock). Open, the caption's line and the blank one
  // between are lines of the table's card, three rows and two more (the
  // owner, 2026-11-20). With the source open, a second click on the
  // drawing puts both away.
  const table = (name) => "| " + name + " | x |\n|---|---|\n| r" + name + " | y |\n";
  const text = "Intro.\n\n" + table("A") + "\n: After caption {#tbl-a}\n\nProse.\n\n: Before caption {#tbl-b}\n\n" + table("B") + "\nEnd.\n";
  const h = await open({ text, scores: 0, height: 900 });
  const centre = (selector, index) =>
    h.page.evaluate(
      (selector, index) => {
        const b = document.querySelectorAll("#app " + selector)[index].getBoundingClientRect();
        return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      },
      selector,
      index
    );
  const open2 = () =>
    h.page.evaluate(() => ({
      card: document.querySelectorAll("#app .cm-line.mdm-table-line").length,
      captions: Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).map((l) => l.textContent).filter((t) => /^: /.test(t)),
    }));
  try {
    await setSelection(h.page, 2);
    await h.page.evaluate(() => document.activeElement && document.activeElement.blur());
    await sleep(150);
    assert.deepEqual(await open2(), { card: 0, captions: [] });
    // The caption written after its table.
    let at = await centre(".mdm-table-caption", 0);
    await h.page.mouse.click(at.x, at.y);
    await sleep(250);
    assert.deepEqual(await selectionRanges(h.page), [[text.indexOf("After caption"), text.indexOf("After caption")]]);
    assert.deepEqual(await open2(), { card: 5, captions: [": After caption {#tbl-a}"] });
    // The one written before its table: the first is put away as the caret
    // leaves it.
    at = await centre(".mdm-table-caption", 1);
    await h.page.mouse.click(at.x, at.y);
    await sleep(250);
    assert.deepEqual(await selectionRanges(h.page), [[text.indexOf("Before caption"), text.indexOf("Before caption")]]);
    assert.deepEqual(await open2(), { card: 5, captions: [": Before caption {#tbl-b}"] });
    // A second click on the drawing puts its source away, caption and all.
    at = await centre(".mdm-table-caption", 1);
    await h.page.mouse.click(at.x, at.y);
    await sleep(250);
    assert.deepEqual(await open2(), { card: 0, captions: [] });
    // A cell, as before: the caret at the cell's words, in the table.
    at = await centre(".mdm-table tbody td", 0);
    await h.page.mouse.click(at.x, at.y);
    await sleep(250);
    assert.deepEqual(await selectionRanges(h.page), [[text.indexOf("rA"), text.indexOf("rA")]]);
    assert.deepEqual(await open2(), { card: 5, captions: [": After caption {#tbl-a}"] });
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a paste that carries no text leaves the selection as it was (G082)", { skip }, async () => {
  const h = await open({ text: "Insert placeholder here\n", scores: 0 });
  await setSelection(h.page, [{ anchor: 7, head: 18 }]);
  const paste = (types) =>
    h.page.evaluate((types) => {
      const dt = new DataTransfer();
      for (const [type, value] of types) dt.setData(type, value);
      const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
      window.__mdm.view.contentDOM.dispatchEvent(ev);
    }, types);
  // Rich text alone, as a page copies it: the word stays, selected still.
  await paste([["text/html", "<b>rich</b>"]]);
  await sleep(100);
  assert.equal(await docText(h.page), "Insert placeholder here\n");
  assert.deepEqual(await selectionRanges(h.page), [[7, 18]]);
  // Text on the clipboard is pasted as ever.
  await paste([["text/plain", "a word"]]);
  await sleep(100);
  assert.equal(await docText(h.page), "Insert a word here\n");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("Up and Down stop on a rule glued to a hidden block, and step into the block from it (G101)", { skip }, async () => {
  // A rule glued to a table shielded it from the arrow keys, which asked
  // the neighbouring line alone. The caret stops on the rule's line now
  // (the arrow keys stop on a rule's line...), and the table is the
  // neighbouring line from there.
  let text = "Before.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n***\nAfter.\n";
  const below = text.indexOf("***");
  let out = await pressOn(text, text.indexOf("After"), ["ArrowUp"]);
  assert.ok(out.head >= below && out.head <= below + 3, "Up did not stop on the rule: " + out.head);
  out = await pressOn(text, text.indexOf("After"), ["ArrowUp", "ArrowUp"]);
  assert.equal(out.text, text);
  const last = text.indexOf("| 1 | 2 |");
  assert.ok(out.head >= last && out.head <= last + 9, "Up did not enter the table from the rule: " + out.head);
  text = "Before.\n***\n| a | b |\n|---|---|\n| 1 | 2 |\n\nAfter.\n";
  const above = text.indexOf("***");
  out = await pressOn(text, 3, ["ArrowDown"]);
  assert.ok(out.head >= above && out.head <= above + 3, "Down did not stop on the rule: " + out.head);
  out = await pressOn(text, 3, ["ArrowDown", "ArrowDown"]);
  assert.equal(out.text, text);
  const first = text.indexOf("| a | b |");
  assert.ok(out.head >= first && out.head <= first + 9, "Down did not enter the table from the rule: " + out.head);
});

// ---- The outline and the search ----

test("the outline lists every heading of a long document as the parse lands, with no caret move (G111)", { skip }, async () => {
  // Opened with the panel shown, the list was filled once from the first
  // 3000 characters parsed and stayed there until a keystroke.
  const filler = "Some prose to fill the section with words enough to matter. ".repeat(6) + "\n\n";
  let text = "";
  for (let i = 1; i <= 80; i++) text += "## Section " + i + "\n\n" + filler;
  let h = await open({ text, scores: 0, seed: { settings: { outline: "shown", frontMatter: "hidden" } } });
  await sleep(600);
  const rows = (page) => page.evaluate(() => document.querySelectorAll("#app .mdm-outline__row").length);
  assert.equal(await rows(h.page), 80);
  assert.deepEqual(h.errors, []);
  await h.close();
  // Past the parser's own reach, the viewport and 100000 characters after
  // it: the rest is parsed for the panel between frames.
  const big = "Words of prose that fill the section with text enough to count. ".repeat(16) + "\n\n";
  text = "";
  for (let i = 1; i <= 300; i++) text += "## Section " + i + "\n\n" + big;
  assert.ok(text.length > 250000, "the document is not past the parser's reach: " + text.length);
  h = await open({ text, scores: 0, seed: { settings: { outline: "shown", frontMatter: "hidden" } } });
  await h.page.waitForFunction(() => document.querySelectorAll("#app .mdm-outline__row").length === 300, { timeout: 15000 });
  assert.equal(await rows(h.page), 300);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("an outline row reads as the editor draws the heading: marks off, a link its label, maths set, a sharp kept, a setext heading whole, attributes off (G112, G113)", { skip }, async () => {
  const text =
    [
      "## Sonata in F#",
      "",
      "## Title ##",
      "",
      "# A *heading* with `code`, $e^{i\\pi}+1=0$, a [link](https://commonmark.org)",
      "",
      "Theme and",
      "variations",
      "=========",
      "",
      "## Attributed {#sec-attr .unnumbered}",
      "",
      "> ## Quoted",
      "",
      "- ## In a list",
      "",
    ].join("\n") + "\n";
  const h = await open({ text, scores: 0, seed: { settings: { outline: "shown", frontMatter: "hidden" } } });
  await sleep(400);
  const rows = await h.page.evaluate(() =>
    Array.from(document.querySelectorAll("#app .mdm-outline__row")).map((r) => ({
      text: r.textContent,
      title: r.title,
      katex: r.querySelectorAll(".katex").length,
      marks: Array.from(r.querySelectorAll("em, code, .mdm-link")).map((e) => e.tagName.toLowerCase()),
    }))
  );
  assert.deepEqual(
    rows.map((r) => r.title),
    [
      "Sonata in F#",
      "Title",
      "A heading with code, $e^{i\\pi}+1=0$, a link",
      "Theme and variations",
      "Attributed",
      "Quoted",
      "In a list",
    ]
  );
  assert.deepEqual(rows.map((r) => r.text).filter((t, i) => i !== 2), ["Sonata in F#", "Title", "Theme and variations", "Attributed", "Quoted", "In a list"]);
  assert.ok(rows[2].text.startsWith("A heading with code, ") && rows[2].text.endsWith(", a link"), "the row shows source: " + rows[2].text);
  assert.equal(rows[2].katex, 1, "the equation is not set in the row");
  assert.deepEqual(rows[2].marks, ["em", "code", "span"]);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("Ctrl+F opens the search from an unfocused document, and a match inside a hidden block opens the block (G118)", { skip }, async () => {
  const text = "Prose with GABc in it.\n\n```text\nGABc again\n```\n\nAfter.\n";
  const h = await open({ text, scores: 0 });
  await sleep(200);
  assert.equal(await h.page.evaluate(() => window.__mdm.view.hasFocus), false, "the document opened focused");
  await chord(h.page, ["Control"], "f");
  await sleep(200);
  assert.equal(await h.page.evaluate(() => !!document.querySelector("#app .mdm-search")), true, "no search panel opened");
  assert.equal(
    await h.page.evaluate(() => document.activeElement && document.activeElement.getAttribute("name") === "search"),
    true,
    "the search field did not take the focus"
  );
  await h.page.keyboard.type("GABc");
  await h.page.keyboard.press("Enter");
  await sleep(200);
  assert.deepEqual(await selectionRanges(h.page), [[text.indexOf("GABc"), text.indexOf("GABc") + 4]]);
  // The next match sits in a hidden code block: selected, it is in view,
  // with the block open around it.
  await h.page.keyboard.press("Enter");
  await sleep(300);
  const second = text.indexOf("GABc again");
  assert.deepEqual(await selectionRanges(h.page), [[second, second + 4]]);
  assert.ok(
    (await h.page.evaluate(() => document.querySelectorAll("#app .cm-line.mdm-fence-line").length)) > 0,
    "the code block did not open on its match"
  );
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The panel is inside the view and outside the text, and the handler that
// takes a press in the margin beside the text (deadMargin in main.js) took a
// press on it too: a click on the search field left the focus on the body,
// so what was typed went nowhere and Escape could not close the panel. Each
// control of the panel is pressed with the pointer here, as a reader does.
test("the search panel takes the pointer: a click on its field types there, and Escape or its button closes it", { skip }, async () => {
  const text = "Prose with a word in it, and another word.\n";
  const h = await open({ text, scores: 0 });
  await setSelection(h.page, 2);
  await chord(h.page, ["Control"], "f");
  await sleep(200);
  // Back into the text, and then to the field by the pointer.
  await h.page.click("#app .cm-content");
  await h.page.click('#app .mdm-search [name="search"]');
  assert.equal(
    await h.page.evaluate(() => document.activeElement && document.activeElement.getAttribute("name")),
    "search",
    "a click on the search field did not give it the focus"
  );
  await h.page.keyboard.type("word");
  assert.equal(await h.page.$eval('#app .mdm-search [name="search"]', (f) => f.value), "word");
  await h.page.click('#app .mdm-search [name="replace"]');
  await h.page.keyboard.type("term");
  assert.equal(await h.page.$eval('#app .mdm-search [name="replace"]', (f) => f.value), "term");
  await h.page.click('#app .mdm-search [name="replaceAll"]');
  assert.equal(await docText(h.page), text.replace(/word/g, "term"));
  // Escape from the field closes the panel.
  await h.page.click('#app .mdm-search [name="search"]');
  await h.page.keyboard.press("Escape");
  await sleep(100);
  assert.equal(await h.page.evaluate(() => !!document.querySelector("#app .mdm-search")), false, "Escape left the panel open");
  // And so does its own button.
  await chord(h.page, ["Control"], "f");
  await sleep(200);
  await h.page.click('#app .mdm-search [name="close"]');
  await sleep(100);
  assert.equal(await h.page.evaluate(() => !!document.querySelector("#app .mdm-search")), false, "the close button left the panel open");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The search is a row under the toolbar, the way the player's row is
// (searchPanel in main.js, design-search.html variant C): it stands between
// the bar and the text rather than over the text, its controls are the
// toolbar's brass buttons, an option that is on sits on the disc, and it
// counts the matches as VS Code does ("2 of 5", "? of 5" off every match).
test("the search is a row under the toolbar that counts its matches and keeps its options on the disc", { skip }, async () => {
  const text = "A word, a Word, a WORD.\n\nMore words and a word.\n";
  const h = await open({ text, scores: 0 });
  // Ctrl+F over a selected word searches for it.
  await setSelection(h.page, [{ anchor: 2, head: 6 }]);
  await chord(h.page, ["Control"], "f");
  await sleep(200);
  const panel = () =>
    h.page.evaluate(() => {
      const p = document.querySelector("#app .mdm-search");
      const bar = document.querySelector("#app .mdm-toolbar").getBoundingClientRect();
      const row = document.querySelector("#app .cm-panels-top").getBoundingClientRect();
      const first = document.querySelector("#app .cm-content .cm-line").getBoundingClientRect();
      const ink = getComputedStyle(document.querySelector("#app .mdm-toolbar .mdm-btn")).color;
      return {
        value: p.querySelector('[name="search"]').value,
        focus: document.activeElement && document.activeElement.getAttribute("name"),
        count: p.querySelector(".mdm-search__count").textContent,
        on: [...p.querySelectorAll(".mdm-btn--on")].map((b) => b.name),
        gap: row.top - bar.bottom,
        clear: first.top - row.bottom,
        glyphs: [...p.querySelectorAll("button")].map((b) => [b.name, b.classList.contains("mdm-btn"), getComputedStyle(b).color === ink]),
      };
    });
  let seen = await panel();
  assert.equal(seen.value, "word");
  assert.equal(seen.focus, "search");
  // The field with the keyboard is ringed in the brass by its own 1px border
  // and nothing over it: a box-shadow made it a 2px ring, which the owner
  // found too heavy (2026-09-19).
  const ring = await h.page.evaluate(() => {
    const f = getComputedStyle(document.querySelector("#app .mdm-search__field--find"));
    const brass = getComputedStyle(document.querySelector("#app")).getPropertyValue("--mdm-play-accent").trim();
    const probe = document.createElement("span");
    probe.style.color = brass;
    document.body.appendChild(probe);
    const want = getComputedStyle(probe).color;
    probe.remove();
    return { width: f.borderTopWidth, color: f.borderTopColor, want, shadow: f.boxShadow };
  });
  assert.equal(ring.width, "1px");
  assert.equal(ring.color, ring.want, "the focused field is not ringed in the brass");
  assert.equal(ring.shadow, "none", "the focused field has a second ring over its border");
  assert.ok(Math.abs(seen.gap) <= 1, "the row does not stand under the toolbar: " + seen.gap);
  assert.ok(seen.clear >= 0, "the row covers the text by " + -seen.clear + "px");
  for (const [name, btn, brass] of seen.glyphs) {
    assert.ok(btn && brass, "the " + name + " button is not one of the toolbar's brass buttons");
  }
  assert.deepEqual(
    seen.glyphs.map((g) => g[0]),
    ["case", "word", "re", "prev", "next", "select", "replace", "replaceAll", "close"]
  );
  // Five matches without the case, the selection on the first.
  assert.equal(seen.count, "1 of 5");
  await h.page.keyboard.press("Enter");
  assert.equal((await panel()).count, "2 of 5");
  await h.page.keyboard.down("Shift");
  await h.page.keyboard.press("Enter");
  await h.page.keyboard.up("Shift");
  assert.equal((await panel()).count, "1 of 5");
  // The case on: the disc, and three matches.
  await h.page.click('#app .mdm-search [name="case"]');
  seen = await panel();
  assert.deepEqual(seen.on, ["case"]);
  assert.equal(seen.focus, "search", "a press on an option took the focus out of the field");
  assert.equal(seen.count, "1 of 3");
  // Whole words as well: "words" goes.
  await h.page.click('#app .mdm-search [name="word"]');
  assert.equal((await panel()).count, "1 of 2");
  // Off every match, the place is unknown.
  await setSelection(h.page, 0);
  assert.equal((await panel()).count, "? of 2");
  await h.page.click('#app .mdm-search [name="search"]');
  await h.page.keyboard.press("End");
  await h.page.keyboard.type("zz");
  assert.equal((await panel()).count, "No results");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The tips of the row's arrows and of its close name their keys as the
// rows of the menus do (keyLabel), and so on a Mac as its keyboard prints
// them: they were written out as a PC's, Shift+Enter and Escape, where a
// Mac reads \u21e7Return and Esc (2026-11-22).
test("the search row's tips name its keys as the platform writes them", { skip }, async () => {
  for (const [platform, want] of [
    [undefined, ["Previous match (Shift+Enter)", "Next match (Enter)", "Close (Escape)"]],
    ["MacIntel", ["Previous match (\u21e7Return)", "Next match (Return)", "Close (Esc)"]],
  ]) {
    const h = await open({ text: "A word.\n", scores: 0, platform });
    await pressBar(h.page, "find");
    await h.page.waitForSelector("#app .mdm-search");
    const tips = await h.page.$$eval('#app .mdm-search [name="prev"], #app .mdm-search [name="next"], #app .mdm-search [name="close"]', (els) => els.map((el) => el.getAttribute("aria-label")));
    assert.deepEqual(tips, want, platform || "a PC");
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// The row is under the toolbar's drop-downs and over the text. CodeMirror's
// base theme stacks its panels at 300, and the theme menu, which hung from
// the toolbar (z-index 2), opened under the search row (seen 2026-09-19);
// the row is at 1 now, still over the scroller, which is a layer of its own
// at 0. Read with elementFromPoint where the two overlap, and over the text
// scrolled under the row.
test("a drop-down of the toolbar opens over the search row, and the text scrolls under it", { skip }, async () => {
  const text = Array.from({ length: 80 }, (_, i) => "Line " + i + " with a word in it.").join("\n\n") + "\n";
  const h = await open({ text, scores: 0 });
  await setSelection(h.page, 3);
  await chord(h.page, ["Control"], "f");
  await sleep(200);
  await h.page.click('#app button[data-type="menu-edit"]');
  await sleep(200);
  const hit = await h.page.evaluate(() => {
    const row = document.querySelector("#app .cm-panels-top").getBoundingClientRect();
    const menu = document.querySelector("#app .mdm-toolbar__item--open .mdm-menu").getBoundingClientRect();
    const x = Math.max(row.left, menu.left) + 10;
    const y = (Math.max(row.top, menu.top) + Math.min(row.bottom, menu.bottom)) / 2;
    const el = document.elementFromPoint(x, y);
    return { overlap: menu.top < row.bottom && menu.bottom > row.top, inMenu: !!(el && el.closest(".mdm-menu")), el: el && el.className };
  });
  assert.ok(hit.overlap, "the menu does not reach down over the search row, so this reads nothing");
  assert.ok(hit.inMenu, "the search row is drawn over the menu: " + hit.el);
  // A click on the text puts the menu away and leaves the search open.
  await h.page.click("#app .cm-content");
  await h.page.evaluate(() => {
    window.__mdm.view.scrollDOM.scrollTop = 600;
  });
  await sleep(200);
  const over = await h.page.evaluate(() => {
    const row = document.querySelector("#app .cm-panels-top").getBoundingClientRect();
    const content = document.querySelector("#app .cm-content").getBoundingClientRect();
    const el = document.elementFromPoint(content.left + 20, (row.top + row.bottom) / 2);
    return { under: content.top < row.top, inRow: !!(el && el.closest(".cm-panels")), el: el && el.className };
  });
  assert.ok(over.under, "the text was not scrolled under the row, so this reads nothing");
  assert.ok(over.inRow, "the text is drawn over the search row: " + over.el);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---- What must open ----

test("a paragraph of twelve thousand asterisks a side opens, as text", { skip }, async () => {
  // Lezer writes the emphasis tree of a paragraph recursively, a frame per
  // level, and a run this long nested some thousands deep: the editor never
  // built its view and a paste of the run was dropped. A run of twenty or
  // more delimiters is text now (vendor-src/src/markdown/runs.js).
  const run = "*".repeat(12000);
  const text = "Para\n\n" + run + "a" + run + "\n";
  const h = await open({ text, scores: 0 });
  assert.equal(await docText(h.page), text);
  assert.ok((await count(h.page, ".cm-content .cm-line")) >= 3);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---- Reveal semantics ----

test("a display equation is a widget over hidden source until a caret enters it", { skip }, async () => {
  const h = await open({ text: MATH, scores: 0 });
  // Untouched: the three source lines are out of the flow, the widget stands.
  assert.equal(await count(h.page, ".cm-line.mdm-math-line"), 0);
  assert.equal(await count(h.page, ".mdm-math.mdm-math--block .katex-display"), 1);
  const hidden = await h.page.evaluate(() => {
    const w = document.querySelector("#app .mdm-math--block");
    const prev = w.previousElementSibling;
    return {
      contenteditable: prev.getAttribute("contenteditable"),
      height: prev.offsetHeight,
      className: prev.className,
      line: prev.getAttribute("data-mdm-line"),
    };
  });
  // The cover over the source takes no height and is not editable, as
  // CodeMirror's own placeholder was; what it adds is the number of the first
  // line it swallows, drawn in the margin beside the drawing (the `$$` of MATH
  // is line 3).
  assert.deepEqual(hidden, {
    contenteditable: "false",
    height: 0,
    className: "mdm-blockline",
    line: "3",
  });
  // A caret in the equation: the source shows, the widget stays as preview.
  await setSelection(h.page, await posOf(h.page, "a^2"));
  assert.equal(await count(h.page, ".cm-line.mdm-math-line.mdm-src-line"), 3);
  assert.equal(await count(h.page, ".cm-line.mdm-math-first"), 1);
  assert.equal(await count(h.page, ".cm-line.mdm-math-last"), 1);
  assert.equal(await count(h.page, ".mdm-math--block .katex-display"), 1);
  assert.equal((await lineAt(h.page, await posOf(h.page, "a^2"))).text, "a^2 + b^2 = c^2");
  // Out again: hidden again.
  await setSelection(h.page, 0);
  assert.equal(await count(h.page, ".cm-line.mdm-math-line"), 0);
  assert.equal(await count(h.page, ".mdm-math--block"), 1);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("an equation that does not compile shows KaTeX's message while open and its source when left", { skip }, async () => {
  const h = await open({ text: "Before.\n\n$$\n\\frac{a\n$$\n\nAfter.\n", scores: 0 });
  // Untouched and broken: the source, marked, and no drawing.
  assert.equal(await count(h.page, ".cm-line.mdm-math-line.mdm-math--broken"), 3);
  assert.equal(await count(h.page, ".mdm-math--block"), 0);
  // Touched: the widget carries the error instead of a drawing.
  await setSelection(h.page, await posOf(h.page, "\\frac"));
  const error = await h.page.evaluate(() => {
    const w = document.querySelector("#app .mdm-math--block");
    return w ? { error: w.classList.contains("mdm-math--error"), text: w.textContent } : null;
  });
  assert.ok(error, "no widget while the broken block is open");
  assert.equal(error.error, true);
  assert.match(error.text, /KaTeX parse error/);
  // Fixed by typing: the drawing takes the widget's place.
  await h.page.keyboard.press("End");
  await h.page.keyboard.type("}{b}");
  assert.equal(await count(h.page, ".mdm-math--error"), 0);
  assert.equal(await count(h.page, ".mdm-math--block .katex-display"), 1);
  assert.equal(await count(h.page, ".mdm-math--broken"), 0);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("inline math renders in place and shows its source when touched", { skip }, async () => {
  const h = await open({ text: "Take $x^2$ here.\n\nOther.\n", scores: 0 });
  // Caret off it: a rendered widget replaces the source, no preview beside it.
  await setSelection(h.page, await posOf(h.page, "Other"));
  assert.equal(await count(h.page, "span.mdm-math:not(.mdm-math--preview) .katex"), 1);
  assert.equal(await count(h.page, ".mdm-math-src"), 0);
  assert.equal(await count(h.page, ".mdm-math--preview"), 0);
  // Caret on it: the replace goes, the source shows, and a live preview of the
  // rendered equation appears beside it.
  await setSelection(h.page, await posOf(h.page, "x^2"));
  assert.equal(await count(h.page, "span.mdm-math:not(.mdm-math--preview)"), 0);
  assert.equal(await count(h.page, ".mdm-math-src"), 1);
  assert.equal(await count(h.page, ".mdm-math--preview .katex"), 1);
  // The source itself is the literal delimiters and body (the preview is a
  // widget after it, so it is not part of the document text).
  assert.equal(await docText(h.page), "Take $x^2$ here.\n\nOther.\n");
  assert.equal(
    await h.page.evaluate(() => document.querySelector("#app .mdm-math-src").textContent),
    "$x^2$"
  );
  // Broken inline math keeps its source with the broken class, and the preview
  // goes while there is nothing to draw.
  await h.page.keyboard.type("\\frac{");
  assert.equal(await count(h.page, ".mdm-math-src.mdm-math--broken"), 1);
  assert.equal(await count(h.page, ".mdm-math--preview"), 0);
  // Off a broken one, the source stays (no render to replace it with).
  await setSelection(h.page, await posOf(h.page, "Other"));
  assert.equal(await count(h.page, ".mdm-math-src.mdm-math--broken"), 1);
  assert.equal(await count(h.page, "span.mdm-math"), 0);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("two carets open two equations at once", { skip }, async () => {
  const h = await open({
    text: "One.\n\n$$\na = 1\n$$\n\nTwo.\n\n$$\nb = 2\n$$\n\nEnd.\n",
    scores: 0,
  });
  assert.equal(await count(h.page, ".cm-line.mdm-math-line"), 0);
  assert.equal(await count(h.page, ".mdm-math--block"), 2);
  await setSelection(h.page, [
    { anchor: await posOf(h.page, "a = 1") },
    { anchor: await posOf(h.page, "b = 2") },
  ]);
  assert.equal(await count(h.page, ".cm-line.mdm-math-line"), 6);
  assert.equal(await count(h.page, ".mdm-math--block"), 2);
  await setSelection(h.page, await posOf(h.page, "b = 2"));
  assert.equal(await count(h.page, ".cm-line.mdm-math-line"), 3);
  assert.equal((await lineAt(h.page, await posOf(h.page, "b = 2"))).text, "b = 2");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a heading hides its # until the caret is on its line", { skip }, async () => {
  const h = await open({ text: "# Title\n\ntext\n", scores: 0 });
  await setSelection(h.page, await posOf(h.page, "text"));
  let line = await lineAt(h.page, 0);
  assert.match(line.className, /\bmdm-h\b/);
  assert.match(line.className, /\bmdm-h1\b/);
  assert.equal(line.text, "Title");
  await setSelection(h.page, 3);
  line = await lineAt(h.page, 0);
  assert.equal(line.text, "# Title");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("emphasis, strong and inline code hide their marks unless touched", { skip }, async () => {
  const h = await open({ text: "Some **bold** and *it* and `code` words.\n\nOther.\n", scores: 0 });
  await setSelection(h.page, await posOf(h.page, "Other"));
  assert.equal((await lineAt(h.page, 0)).text, "Some bold and it and code words.");
  assert.equal(await count(h.page, ".mdm-inline-code"), 1);
  await setSelection(h.page, await posOf(h.page, "bold"));
  assert.equal((await lineAt(h.page, 0)).text, "Some **bold** and it and code words.");
  await setSelection(h.page, await posOf(h.page, "code"));
  assert.equal((await lineAt(h.page, 0)).text, "Some bold and it and `code` words.");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("bullets and rules render unless their line is touched", { skip }, async () => {
  const h = await open({ text: "Intro.\n\n- one\n- two\n\n---\n\nEnd.\n", scores: 0 });
  assert.equal(await count(h.page, ".cm-line.mdm-li"), 2);
  assert.equal(await count(h.page, "span.mdm-bullet"), 2);
  assert.equal(await count(h.page, "div.mdm-hr"), 1);
  await setSelection(h.page, await posOf(h.page, "one"));
  assert.equal(await count(h.page, "span.mdm-bullet"), 1);
  assert.equal((await lineAt(h.page, await posOf(h.page, "one"))).text, "- one");
  await setSelection(h.page, await posOf(h.page, "---"));
  assert.equal(await count(h.page, "div.mdm-hr"), 0);
  assert.equal((await lineAt(h.page, await posOf(h.page, "---"))).text, "---");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test(
  "a task checkbox click flips the text and posts the edit",
  { skip },
  async () => {
  const h = await open({ text: "Tasks:\n\n- [ ] milk\n- [x] eggs\n", scores: 0 });
  assert.equal(await count(h.page, "input.mdm-task"), 2);
  const checked = await h.page.evaluate(() =>
    Array.from(document.querySelectorAll("#app input.mdm-task")).map((b) => b.checked)
  );
  assert.deepEqual(checked, [false, true]);
  await h.page.click("#app input.mdm-task");
  assert.equal(await docText(h.page), "Tasks:\n\n- [x] milk\n- [x] eggs\n");
  assert.equal(await lastEdit(h.page), "Tasks:\n\n- [x] milk\n- [x] eggs\n");
  // The click did not drop the caret into the line: the box still renders.
  assert.equal(await count(h.page, "input.mdm-task"), 2);
  assert.deepEqual(h.errors, []);
  await h.close();
  }
);

// Its fences are code, drawn as a comment is on a touched line too (the
// owner, 2026-11-26: code keeps the look of code while its `:::` is there;
// 2026-11-27: every code as a comment); until then a touched fence was set
// as prose.
test("a callout paints its kind and draws its fences as a comment is, on a touched line too", { skip }, async () => {
  const h = await open({ text: "Intro.\n\n::: {.callout-warning}\nMind the gap.\n:::\n\nAfter.\n", scores: 0 });
  assert.equal(await count(h.page, ".cm-line.mdm-co-line.mdm-co--warning"), 3);
  assert.equal(await count(h.page, ".cm-line.mdm-co-first"), 1);
  assert.equal(await count(h.page, ".cm-line.mdm-co-last"), 1);
  assert.equal(await count(h.page, ".cm-line.mdm-co-fence"), 2);
  assert.equal(await count(h.page, ".mdm-co-fence-text"), 2);
  await setSelection(h.page, await posOf(h.page, "callout-warning"));
  assert.equal(await count(h.page, ".cm-line.mdm-co-fence"), 2, "the touched fence still drawn as code");
  assert.equal(await count(h.page, ".mdm-co-fence-text"), 2, "in the comment's ink");
  assert.match((await lineAt(h.page, await posOf(h.page, "Mind"))).className, /\bmdm-co-line\b/);
  // Without its closing fence the callout is plain text.
  await update(h.page, "Intro.\n\n::: {.callout-warning}\nMind the gap.\n\nAfter.\n", true, 0);
  assert.equal(await count(h.page, ".mdm-co-line"), 0);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---- The code of a fenced div ----
//
// The page prints none of a div's code, so while no caret is in the div the
// editor keeps the code out of sight and draws a brass bar beside the div's
// lines; a caret in any of them, by a click on a line, on the bar or between
// the bar and the words, or by the arrows, takes the bar away and gives the
// code back until the caret leaves the div (the owner, 2026-11-26).

const DIV_DOC = "::: {.text-center}\nREFEREE REPORT\n\nThe title\n:::\n\nAfter.\n";
const DIV_BAR = ["REFEREE REPORT", "", "The title"];

// The ::: lines on screen, the lines the bar stands beside and how many of
// them draw it, and the line of the main caret.
function divState(page) {
  return page.evaluate(() => {
    const view = window.__mdm.view;
    return {
      code: Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).filter((l) => /^:::/.test(l.textContent.trim())).length,
      bar: Array.from(document.querySelectorAll("#app .cm-line.mdm-div-mark")).map((l) => l.textContent),
      // Drawn, and not only classed: the line's ::after, in the margin.
      drawn: Array.from(document.querySelectorAll("#app .cm-line.mdm-div-mark")).filter((l) => {
        const bar = getComputedStyle(l, "::after");
        return bar.content !== "none" && parseFloat(bar.width) > 0 && parseFloat(bar.left) < 0;
      }).length,
      line: view.state.doc.lineAt(view.state.selection.main.head).number,
    };
  });
}

test("the code of a fenced div is out of sight beside a bar while no caret is in it, and a caret in it takes the bar away and gives the code back", { skip }, async () => {
  const h = await open({ text: DIV_DOC, scores: 0 });
  try {
    await setSelection(h.page, await posOf(h.page, "After"));
    assert.deepEqual(await divState(h.page), { code: 0, bar: DIV_BAR, drawn: 3, line: 7 });
    await setSelection(h.page, await posOf(h.page, "The title"));
    assert.deepEqual(await divState(h.page), { code: 2, bar: [], drawn: 0, line: 4 });
    // Down onto the closer, still in the div; down again, out of it.
    await h.page.keyboard.press("ArrowDown");
    let s = await divState(h.page);
    assert.deepEqual([s.code, s.line], [2, 5], JSON.stringify(s));
    await h.page.keyboard.press("ArrowDown");
    s = await divState(h.page);
    assert.deepEqual([s.code, s.bar, s.line], [0, DIV_BAR, 6], JSON.stringify(s));
    // Any div, whatever it says to the page, and from the line above it.
    await update(h.page, "Intro.\n\n::: {lang=\"es\" .my-format}\nDentro.\n:::\n", false, 0);
    await setSelection(h.page, 0);
    s = await divState(h.page);
    assert.deepEqual([s.code, s.bar], [0, ["Dentro."]], JSON.stringify(s));
    await h.page.keyboard.press("ArrowDown");
    await h.page.keyboard.press("ArrowDown");
    s = await divState(h.page);
    assert.deepEqual([s.code, s.bar, s.line], [2, [], 3], JSON.stringify(s));
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a press on the bar beside a fenced div, between it and the words, or on its words puts the caret in that line and gives the code back", { skip }, async () => {
  const h = await open({ text: DIV_DOC, scores: 0 });
  try {
    const away = () => h.page.evaluate(() => document.activeElement && document.activeElement.blur());
    await away();
    assert.deepEqual(await divState(h.page), { code: 0, bar: DIV_BAR, drawn: 3, line: 1 });
    const at = await h.page.evaluate(() => {
      const line = Array.from(document.querySelectorAll("#app .cm-line.mdm-div-mark")).find((l) => l.textContent === "The title");
      const box = line.getBoundingClientRect();
      const bar = box.left + parseFloat(getComputedStyle(line, "::after").left);
      return { bar: bar + 1, gap: box.left - 3, words: box.left + box.width / 2, y: box.top + box.height / 2 };
    });
    for (const x of [at.bar, at.gap, at.words]) {
      await away();
      await new Promise((r) => setTimeout(r, 600));
      await h.page.mouse.click(x, at.y);
      const s = await divState(h.page);
      assert.deepEqual([s.code, s.bar, s.line], [2, [], 4], "a press at " + Math.round(x) + ": " + JSON.stringify(s));
    }
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("the code of a fenced div is typed by hand: plain text until its closer is written, then out of sight when the caret leaves the div", { skip }, async () => {
  const h = await open({ text: "Para.\n\n", scores: 0 });
  try {
    await setSelection(h.page, "Para.\n\n".length);
    await h.page.keyboard.type("::: {.text-center}");
    await h.page.keyboard.press("Enter");
    await h.page.keyboard.type("Signed");
    // No closer yet: no div, the lines are text as typed.
    assert.equal((await divState(h.page)).code, 1);
    await h.page.keyboard.press("Enter");
    await h.page.keyboard.type(":::");
    assert.equal(await docText(h.page), "Para.\n\n::: {.text-center}\nSigned\n:::");
    const align = () =>
      h.page.evaluate(() => {
        const line = Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find((l) => l.textContent === "Signed");
        return getComputedStyle(line).textAlign;
      });
    let s = await divState(h.page);
    assert.deepEqual([s.code, await align()], [2, "center"], "closed, the caret on the closer: " + JSON.stringify(s));
    // Up through the div, its code on screen, and out of it above the opener.
    await h.page.keyboard.press("ArrowUp");
    await h.page.keyboard.press("ArrowUp");
    s = await divState(h.page);
    assert.deepEqual([s.code, s.line], [2, 3], "on the opener: " + JSON.stringify(s));
    await h.page.keyboard.press("ArrowUp");
    s = await divState(h.page);
    assert.deepEqual([s.code, s.bar, s.line, await align()], [0, ["Signed"], 2, "center"], "out of the div: " + JSON.stringify(s));
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// The owner's test-doc, 2026-11-26: a colon of the last ::: taken out and
// typed again, with nothing after the closer but blank lines, and the div
// was not read again, its lines left at the left: the parse went on from the
// one that read the opener with no closer (fencesChanged in main.js).
test("a closer of a fenced div taken apart and written back gives the div back, with nothing after it but blank lines", { skip }, async () => {
  // The owner's own text: the parse goes on from the last one only over a
  // stretch long enough to keep (CodeMirror's fragments), which a short
  // title before the closer was not, and the div was read again anyway.
  const text =
    "::: {.text-center}\nREFEREE REPORT\n\n" +
    "**Log-normal Superstatistics Reveals Statistical Resilience in the Panic Response of Confined Ants**\n\n" +
    "XC10962V/Reyes\n:::\n\n";
  const h = await open({ text, scores: 0 });
  try {
    const read = () =>
      h.page.evaluate(() => {
        let divs = 0;
        window.__mdm.CM.syntaxTree(window.__mdm.view.state).iterate({
          enter: (n) => {
            if (n.name === "Callout") divs++;
          },
        });
        const line = Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find((l) => l.textContent === "REFEREE REPORT");
        return [divs, getComputedStyle(line).textAlign];
      });
    for (const [col, key] of [[3, "Backspace"], [2, "Backspace"], [0, "Delete"]]) {
      await setSelection(h.page, text.indexOf("\n:::\n") + 1 + col);
      await h.page.keyboard.press(key);
      assert.deepEqual(await read(), [0, "justify"], "a colon taken out at " + col);
      await h.page.keyboard.type(":");
      assert.deepEqual(await read(), [1, "center"], "the colon typed back at " + col);
      assert.equal(await docText(h.page), text);
    }
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// The rows Centered text and Right-aligned text of the Paragraph menu (the
// owner, 2026-11-26): the blocks the selection touches put in a fenced div
// of Bootstrap's class, the alignment taken off by the row of its side or
// turned by the other one, and nothing done in a quote. A list is taken
// whole (2026-12-07; nothing was done in one before).
test("Left-aligned, Centered and Right-aligned text put the blocks in an aligned div, take it off and turn it", { skip }, async () => {
  const cases = [
    // A paragraph, all of it, whatever line the caret is on.
    ["First line\nsecond line.\n\nNext.\n", 15, "align-center", "::: {.text-center}\nFirst line\nsecond line.\n:::\n\nNext.\n"],
    // Two paragraphs a selection touches, the blank line between them in.
    ["One.\n\nTwo.\n\nThree.\n", [{ anchor: 1, head: 8 }], "align-right", "::: {.text-end}\nOne.\n\nTwo.\n:::\n\nThree.\n"],
    // A blank line over the opener, which Pandoc needs, and under the closer.
    ["# Title\nText.\nMore.\n", 9, "align-center", "# Title\n\n::: {.text-center}\nText.\nMore.\n:::\n"],
    // Taken off by the row of its side: the whole div when it says nothing else.
    ["::: {.text-center}\nX.\n:::\n", 20, "align-center", "X.\n"],
    // Turned by the other row.
    ["::: {.text-center}\nX.\n:::\n", 20, "align-right", "::: {.text-end}\nX.\n:::\n"],
    ["::: text-end\nX.\n:::\n", 14, "align-center", "::: text-center\nX.\n:::\n"],
    // What else its code says stays.
    ["::: {.text-center lang=\"es\"}\nX.\n:::\n", 30, "align-center", "::: {lang=\"es\"}\nX.\n:::\n"],
    // On an empty line: a div with the line in it.
    ["Text.\n\n\n", 7, "align-center", "Text.\n\n::: {.text-center}\n\n:::\n"],
    // Left-aligned takes off the code of whatever side the div names, and
    // does nothing out of one.
    ["::: {.text-center}\nX.\n:::\n", 20, "align-left", "X.\n"],
    ["::: {.text-end lang=\"es\"}\nX.\n:::\n", 27, "align-left", "::: {lang=\"es\"}\nX.\n:::\n"],
    ["Plain.\n", 2, "align-left", "Plain.\n"],
    // In a list, the list whole; in a quote, nothing.
    ["- an item\n", 4, "align-center", "::: {.text-center}\n- an item\n:::\n"],
    ["- one\n- two\n  - nested\n\nAfter.\n", 18, "align-right", "::: {.text-end}\n- one\n- two\n  - nested\n:::\n\nAfter.\n"],
    ["1. one\n2. two\n", 11, "align-center", "::: {.text-center}\n1. one\n2. two\n:::\n"],
    ["> quoted\n", 4, "align-right", "> quoted\n"],
    ["> - quoted item\n", 6, "align-center", "> - quoted item\n"],
  ];
  for (const [text, pos, name, want] of cases) {
    const out = await buttonOn(text, pos, name);
    assert.equal(out.text, want, name + " on " + JSON.stringify(text));
  }
  // The row of the side the caret's div stands on is ticked, the other not;
  // in a list, as in a paragraph.
  const h = await open({ text: "::: {.text-end}\nX.\n:::\n\n- an item\n", scores: 0 });
  try {
    await setSelection(h.page, 17);
    await pressBar(h.page, "menu-paragraph");
    const ticks = async () => Promise.all(["align-left", "align-center", "align-right"].map(async (n) => (await barState(h.page, n)).on));
    assert.deepEqual(await ticks(), [false, false, true]);
    await h.page.keyboard.press("Escape");
    await setSelection(h.page, 25);
    await pressBar(h.page, "menu-paragraph");
    // In a list, out of any div: at the left, and the two others ready.
    assert.deepEqual(await ticks(), [true, false, false]);
    assert.deepEqual(
      [(await barState(h.page, "align-left")).off, (await barState(h.page, "align-center")).off, (await barState(h.page, "align-right")).off],
      [false, false, false]
    );
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// The line pressed stays under the pointer as a div's code comes and goes
// over it, the page scrolling instead (the owner, 2026-11-26: "keep the
// clicked line and move the text"), in a document too short to scroll as in
// a long one, going into the div; and coming out of it under it, where the
// page is scrolled far enough to give back the rows that went, which a div
// at the very top of a document is not (holdPressedLine). And with the
// opener over the head of the pane, where CodeMirror's measure keeps the
// line at the head still by itself: a hold made inside that measure was
// added to its own, and the line pressed went up by the opener's row with
// the text under the div staying put (the owner's referee report,
// 2026-11-26, a div at the very top of a document whose header is put
// away), here a div at the head of the text and one scrolled past its
// opener.
test("a press that gives a div its code back or takes it away keeps the line pressed where it stood", { skip }, async () => {
  const block = "::: {.text-center}\nREFEREE REPORT\n\nThe title\n\nXC10962V/Reyes\n:::\n\nAfter the block.\n";
  const filler = Array.from({ length: 40 }, (_, i) => "Filler paragraph " + i + ".").join("\n\n");
  const lineTop = (page, text) =>
    page.evaluate((text) => {
      const line = Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find((l) => l.textContent === text);
      return line ? line.getBoundingClientRect().top : null;
    }, text);
  // A press as a hand makes one, the button held for 120 ms: the drawing
  // waits for the release (renderField), and a hold taken on the press
  // itself held the line for a press with no time in it and for no hand's
  // (the second reading of 2026-11-26).
  const pressOn = async (page, text) => {
    const at = await page.evaluate((text) => {
      const line = Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find((l) => l.textContent === text);
      const r = document.createRange();
      r.selectNodeContents(line);
      const b = r.getBoundingClientRect();
      return { x: b.left + 20, y: b.top + b.height / 2 };
    }, text);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await sleep(120);
    await page.mouse.up();
    await sleep(400);
  };
  const code = (page) =>
    page.evaluate(() => Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).filter((l) => /^:::/.test(l.textContent.trim())).length);
  const long = filler + "\n\nBefore the block.\n\n" + block + "\n" + filler + "\n";
  // The line put at the head of the pane, or null for the page as it opens.
  const cases = [
    ["short", "Before the block.\n\n" + block, "center"],
    ["long", long, "center"],
    ["head", block + "\n" + filler + "\n", null],
    ["past", long, "The title"],
  ];
  for (const [label, text, place] of cases) {
    const h = await open({ text, scores: 0, height: 700 });
    try {
      // The block in the middle of the pane, or the line asked for at its
      // head, the text read.
      if (place) {
        await h.page.evaluate((place) => {
          const view = window.__mdm.view;
          const centre = place === "center";
          const at = view.state.doc.toString().indexOf(centre ? "REFEREE REPORT" : place);
          view.dispatch({ effects: window.__mdm.CM.EditorView.scrollIntoView(at, { y: centre ? "center" : "start" }) });
        }, place);
        await sleep(300);
      }
      await h.page.evaluate(() => document.activeElement && document.activeElement.blur());
      await sleep(300);
      // Where the opener is: in sight for the first two, and over the head
      // of the pane for the last two, which is what they are for.
      const over = await h.page.evaluate(() => {
        const head = document.querySelector("#app .cm-scroller").getBoundingClientRect().top;
        const first = Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find((l) => l.textContent === "REFEREE REPORT");
        return { scrolled: document.querySelector("#app .cm-scroller").scrollTop, past: !!first && first.getBoundingClientRect().bottom <= head };
      });
      if (label === "head") assert.equal(over.scrolled, 0, "head: the page was scrolled before the press");
      if (label === "past") assert.ok(over.past, "past: the opener is in sight");
      const before = await lineTop(h.page, "XC10962V/Reyes");
      await pressOn(h.page, "XC10962V/Reyes");
      assert.equal(await code(h.page), 2, label + ": the code did not come back");
      assert.ok(Math.abs((await lineTop(h.page, "XC10962V/Reyes")) - before) <= 1, label + ": the line pressed moved, going in");
      if (label === "short") {
        await pressOn(h.page, "After the block.");
        assert.equal(await code(h.page), 0, "the code stayed");
        const room = await h.page.evaluate(() => document.getElementById("app").style.getPropertyValue("--mdm-hold-room"));
        assert.equal(room, "0px", "the room under the text was kept");
      }
      if (label === "long" || label === "past") {
        const after = await lineTop(h.page, "After the block.");
        await pressOn(h.page, "After the block.");
        assert.equal(await code(h.page), 0, label + ": the code stayed");
        assert.ok(Math.abs((await lineTop(h.page, "After the block.")) - after) <= 1, label + ": the line pressed moved, coming out");
      }
      assert.deepEqual(h.errors, []);
    } finally {
      await h.close();
    }
  }
});

// The same the other way round (the owner, 2026-11-26): a press outside the
// text, which leaves the document to nobody and puts the div's code away,
// keeps the line the caret was on where it stood. The dead margin, whose
// release draws it, and the bare part of the bar, which is drawn as the
// focus goes; with the div in the middle of the pane, where its opener's
// row going lifted that line by the row, and scrolled past its opener
// (holdPressedLine). And with the caret's line scrolled out of the pane,
// under it or over it, the line held is the first in sight: over it, the
// two rows going lifted all the text in sight, which CodeMirror does not
// make up for, and a line held out of sight would move what is. Nor is
// it the div's opener when that is the first line in sight.
test("a press in the dead margin or on the bare bar that puts a div's code away keeps the caret's line where it stood", { skip }, async () => {
  const block = "::: {.text-center}\nREFEREE REPORT\n\nThe title\n\nXC10962V/Reyes\n:::\n\nAfter the block.\n";
  const filler = Array.from({ length: 40 }, (_, i) => "Filler paragraph " + i + ".").join("\n\n");
  const text = filler + "\n\nBefore the block.\n\n" + block + "\n" + filler + "\n";
  const lineAt = (page, text) =>
    page.evaluate((text) => {
      const line = Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find((l) => l.textContent === text);
      if (!line) return null;
      const r = document.createRange();
      r.selectNodeContents(line);
      const b = r.getBoundingClientRect();
      return { x: b.left + 20, y: b.top + b.height / 2, top: line.getBoundingClientRect().top };
    }, text);
  const pressAt = async (page, at) => {
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await sleep(120);
    await page.mouse.up();
    await sleep(400);
  };
  const code = (page) =>
    page.evaluate(() => Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).filter((l) => /^:::/.test(l.textContent.trim())).length);
  const cases = [
    ["margin", "center"],
    ["margin", "The title"],
    ["bar", "center"],
    ["bar", "The title"],
    ["margin", "under the pane"],
    ["margin", "over the pane"],
  ];
  for (const [where, place] of cases) {
    {
      const label = where + ", " + place;
      const h = await open({ text, scores: 0, height: 700 });
      try {
        await h.page.evaluate((place) => {
          const view = window.__mdm.view;
          const centre = place === "center" || place.startsWith("under") || place.startsWith("over");
          const at = view.state.doc.toString().indexOf(centre ? "REFEREE REPORT" : place);
          view.dispatch({ effects: window.__mdm.CM.EditorView.scrollIntoView(at, { y: centre ? "center" : "start" }) });
        }, place);
        await sleep(300);
        await h.page.evaluate(() => document.activeElement && document.activeElement.blur());
        await sleep(300);
        await pressAt(h.page, await lineAt(h.page, "XC10962V/Reyes"));
        assert.equal(await code(h.page), 2, label + ": the code did not come back");
        // The caret's line scrolled 150px out of the pane, which puts nothing
        // away, and the line held is then the one in the middle of the pane.
        let held = "XC10962V/Reyes";
        if (place.startsWith("under") || place.startsWith("over")) {
          held = await h.page.evaluate((under) => {
            const s = document.querySelector("#app .cm-scroller");
            const pane = s.getBoundingClientRect();
            const line = Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find((l) => l.textContent === "XC10962V/Reyes").getBoundingClientRect();
            s.scrollTop += under ? line.top - pane.bottom - 150 : line.bottom - pane.top + 150;
            const middle = pane.top + pane.height / 2;
            const near = Array.from(document.querySelectorAll("#app .cm-content > .cm-line"))
              .filter((l) => /^Filler paragraph/.test(l.textContent))
              .sort((a, b) => Math.abs(a.getBoundingClientRect().top - middle) - Math.abs(b.getBoundingClientRect().top - middle))[0];
            return near ? near.textContent : null;
          }, place.startsWith("under"));
          await sleep(300);
          assert.ok(held && /^Filler paragraph/.test(held), label + ": the middle of the pane is " + held);
          assert.equal(await code(h.page), 2, label + ": the scroll put the code away");
        }
        const before = await lineAt(h.page, held);
        const outside = await h.page.evaluate(
          (where, y) => {
            if (where === "margin") return { x: Math.max(2, document.querySelector("#app .cm-content").getBoundingClientRect().left - 30), y: y };
            // A stretch of the bar with no control on it, from its right end.
            const bar = document.querySelector("#app .mdm-toolbar");
            const b = bar.getBoundingClientRect();
            for (let x = b.right - 3; x > b.left; x -= 4) {
              for (let yy = b.top + 3; yy < b.bottom; yy += 4) if (document.elementFromPoint(x, yy) === bar) return { x: x, y: yy };
            }
            return null;
          },
          where,
          before.y
        );
        assert.ok(outside, label + ": no bare stretch of the bar");
        await pressAt(h.page, outside);
        assert.equal(await code(h.page), 0, label + ": the code stayed");
        assert.equal(await h.page.evaluate(() => window.__mdm.view.hasFocus), false, label + ": the text kept the focus");
        const after = await lineAt(h.page, held);
        assert.ok(Math.abs(after.top - before.top) <= 1, label + ": " + held + " moved, " + before.top + " to " + after.top);
        assert.deepEqual(h.errors, []);
      } finally {
        await h.close();
      }
    }
  }
  // A div taller than the pane, its opener the first line in sight and the
  // caret's line under the pane: the opener is what goes, and held by it
  // the text in sight went up by its row.
  const tall = "::: {.text-center}\n" + Array.from({ length: 40 }, (_, i) => "Inside paragraph " + i + ".").join("\n\n") + "\n:::\n";
  const h = await open({ text: filler + "\n\n" + tall + "\n" + filler + "\n", scores: 0, height: 700 });
  try {
    await h.page.evaluate(() => {
      const view = window.__mdm.view;
      const at = view.state.doc.toString().indexOf("Inside paragraph 39.");
      view.dispatch({ effects: window.__mdm.CM.EditorView.scrollIntoView(at, { y: "center" }) });
    });
    await sleep(300);
    await h.page.evaluate(() => document.activeElement && document.activeElement.blur());
    await sleep(300);
    await pressAt(h.page, await lineAt(h.page, "Inside paragraph 39."));
    assert.ok((await code(h.page)) >= 1, "tall: the code did not come back");
    // The opener brought to the head of the pane, which scrolling does
    // without putting anything away, and set 4px under it.
    await h.page.evaluate(() => {
      const view = window.__mdm.view;
      const at = view.state.doc.toString().indexOf("::: {.text-center}");
      view.dispatch({ effects: window.__mdm.CM.EditorView.scrollIntoView(at, { y: "start" }) });
    });
    await sleep(300);
    const opener = await h.page.evaluate(() => {
      const s = document.querySelector("#app .cm-scroller");
      const pane = s.getBoundingClientRect();
      const line = Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find((l) => l.textContent === "::: {.text-center}");
      if (!line) return null;
      s.scrollTop += line.getBoundingClientRect().top - pane.top - 4;
      const caret = Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find((l) => l.textContent === "Inside paragraph 39.");
      return { below: !caret || caret.getBoundingClientRect().top >= pane.bottom };
    });
    assert.ok(opener, "tall: the opener is not drawn");
    assert.ok(opener.below, "tall: the caret's line is in sight");
    await sleep(300);
    assert.ok((await code(h.page)) >= 1, "tall: the scroll put the code away");
    const before = await lineAt(h.page, "Inside paragraph 3.");
    const margin = await h.page.evaluate((y) => ({ x: Math.max(2, document.querySelector("#app .cm-content").getBoundingClientRect().left - 30), y: y }), before.y);
    await pressAt(h.page, margin);
    assert.equal(await code(h.page), 0, "tall: the code stayed");
    const after = await lineAt(h.page, "Inside paragraph 3.");
    assert.ok(Math.abs(after.top - before.top) <= 1, "tall: the text in sight moved, " + before.top + " to " + after.top);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// What the second reading of 2026-11-26 found the rows doing, and the code
// of a div hidden where a caret could stand on it unseen.
test("the alignment rows leave the header and a div's edges alone, take a list whole, keep two paragraphs apart and the caret in the text", { skip }, async () => {
  const cases = [
    // A selection out of a div: nothing, where the closer went inside the
    // div. One into a list: the list whole, where the list was split in two
    // (and where nothing was done from the second reading of 2026-11-26 to
    // 2026-12-07).
    ["::: {.column}\nB inside.\n:::\n\nC outside.\n", [{ anchor: 16, head: 33 }], "align-center", "::: {.column}\nB inside.\n:::\n\nC outside.\n"],
    ["Para.\n\n- item a\n- item b\n", [{ anchor: 1, head: 12 }], "align-center", "::: {.text-center}\nPara.\n\n- item a\n- item b\n:::\n"],
    ["Para.\n\n- item a\n- item b\n", [{ anchor: 10, head: 6 }], "align-center", "Para.\n\n::: {.text-center}\n- item a\n- item b\n:::\n"],
    // Two carets: the main one's paragraph alone, not the one between.
    ["One.\n\nTwo.\n\nThree.\n", [{ anchor: 1 }, { anchor: 14 }], "align-center", "::: {.text-center}\nOne.\n:::\n\nTwo.\n\nThree.\n"],
    // Text straight under the closer stays a paragraph of its own.
    ["::: {.text-center}\nClosing words.\n:::\nNext paragraph.\n", 21, "align-center", "Closing words.\n\nNext paragraph.\n"],
    // Left-aligned in a div a div around it aligns otherwise: the left named.
    ["::: {.text-center}\n::: {.text-end}\nX.\n:::\n:::\n", 36, "align-left", "::: {.text-center}\n::: {.text-start}\nX.\n:::\n:::\n"],
    // A side in a class attribute, taken off.
    ["::: {class=\"text-center\"}\nX.\n:::\n", 28, "align-center", "X.\n"],
    // A list inside a centred div is centred: the row ticked takes the
    // div off (it was left as it was while a list kept its place).
    ["::: {.text-center}\n- an item\n:::\n", 23, "align-center", "- an item\n"],
  ];
  for (const [text, pos, name, want] of cases) {
    const out = await buttonOn(text, pos, name);
    assert.equal(out.text, want, name + " on " + JSON.stringify(text));
  }
  // The caret at the end of the last line stays in the div, before its
  // closer, and so the code stays on screen.
  const end = await buttonOn("Line one.\n", 9, "align-center");
  assert.equal(end.text, "::: {.text-center}\nLine one.\n:::\n");
  assert.deepEqual(end.ranges, [[28, 28]]);
  // The header: nothing written over it.
  const header = "---\ntitle: \"My document\"\nauthor: Someone\n---\n\nBody.\n";
  const h = await open({ text: header, scores: 0, withFrontMatter: true, seed: { settings: { frontMatter: "shown" } } });
  try {
    await setSelection(h.page, await posOf(h.page, "Someone"));
    await pressBar(h.page, "align-center");
    await sleep(150);
    assert.equal(await docText(h.page), header);
    // In a list inside a centred div, Centered is ticked and Left-aligned
    // not.
    await update(h.page, "::: {.text-center}\n- an item\n:::\n", false, 0);
    await setSelection(h.page, 23);
    await pressBar(h.page, "menu-paragraph");
    assert.deepEqual(
      [(await barState(h.page, "align-left")).on, (await barState(h.page, "align-center")).on],
      [false, true]
    );
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// The indent (the owner's picks of 2026-12-06 off design-indent-button.html,
// B3 with I1): a div whose style sets its lines in by two em, written by
// Increase indent round the blocks the selection touches, stepped by two em
// a press either way and taken off with the last of it; an item nested and
// lifted, as Tab and Shift+Tab do; nothing in a quote. A new div beside the
// `:::` of another, aligned or set in, opens on the line after it with no
// blank line between, which the page reads as a div all the same (Quarto
// 1.11.9's Pandoc, 2026-12-06) and the editor drew as a row the page does
// not have; beside text the blank line stays, which Pandoc needs.
test("Increase and Decrease indent set the blocks in by a div's margin, step it and take it off, nest an item and leave a quote alone", { skip }, async () => {
  const IN = (em) => '::: {style="margin-left: ' + em + 'em"}\n';
  const cases = [
    // A paragraph, all of it, whatever line the caret is on.
    ["First line\nsecond line.\n\nNext.\n", "second", "indent-more", 1, IN(2) + "First line\nsecond line.\n:::\n\nNext.\n"],
    // Two presses, two steps; back down, and the code goes with the last.
    ["First line.\n\nNext.\n", "First", "indent-more", 2, IN(4) + "First line.\n:::\n\nNext.\n"],
    [IN(4) + "X.\n:::\n", "X.", "indent-less", 1, IN(2) + "X.\n:::\n"],
    [IN(2) + "X.\n:::\n", "X.", "indent-less", 1, "X.\n"],
    [IN(1.5) + "X.\n:::\n", "X.", "indent-more", 1, IN(3.5) + "X.\n:::\n"],
    [IN(1) + "X.\n:::\n", "X.", "indent-less", 1, "X.\n"],
    // What else the code says stays, in the style and out of it.
    ['::: {lang="es" style="margin-left: 2em"}\nX.\n:::\n', "X.", "indent-less", 1, '::: {lang="es"}\nX.\n:::\n'],
    ['::: {style="color: red; margin-left: 2em"}\nX.\n:::\n', "X.", "indent-more", 1, '::: {style="color: red; margin-left: 4em"}\nX.\n:::\n'],
    ['::: {style="color: red; margin-left: 2em"}\nX.\n:::\n', "X.", "indent-less", 1, '::: {style="color: red"}\nX.\n:::\n'],
    // Text straight under the closer stays a paragraph of its own.
    [IN(2) + "Closing.\n:::\nNext.\n", "Closing", "indent-less", 1, "Closing.\n\nNext.\n"],
    // In an aligned div, a div of its own inside it, with no blank lines.
    ["::: {.text-center}\nX.\n:::\n", "X.", "indent-more", 1, "::: {.text-center}\n" + IN(2) + "X.\n:::\n:::\n"],
    // A margin in another unit is the writer's: a div inside it, and
    // nothing taken off it.
    ['::: {style="margin-left: 20px"}\nX.\n:::\n', "X.", "indent-more", 1, '::: {style="margin-left: 20px"}\n' + IN(2) + "X.\n:::\n:::\n"],
    ['::: {style="margin-left: 20px"}\nX.\n:::\n', "X.", "indent-less", 1, '::: {style="margin-left: 20px"}\nX.\n:::\n'],
    // A blank line over the opener after text, which Pandoc needs.
    ["# Title\nText.\n", "Text", "indent-more", 1, "# Title\n\n" + IN(2) + "Text.\n:::\n"],
    // On an empty line: a div with the line in it.
    ["Text.\n\n\n", null, "indent-more", 1, "Text.\n\n" + IN(2) + "\n:::\n"],
    // Out of any div, Decrease does nothing.
    ["Plain.\n", "Plain", "indent-less", 1, "Plain.\n"],
    // An item nests under the one above and comes back out.
    ["- one\n- two\n", "two", "indent-more", 1, "- one\n  - two\n"],
    ["- one\n  - two\n", "two", "indent-less", 1, "- one\n- two\n"],
    ["1. one\n2. two\n", "two", "indent-more", 1, "1. one\n   1. two\n"],
    // The first item of a list, with nothing to nest it under, sets the
    // list in whole and back out, by a div as a paragraph is (2026-12-07,
    // Word's way with a list's first item); a nested list's first item has
    // no such div, and nothing moves.
    ["- one\n- two\n", "one", "indent-more", 1, IN(2) + "- one\n- two\n:::\n"],
    ["Text.\n\n1. one\n2. two\n   - nested\n\nAfter.\n", "one", "indent-more", 1, "Text.\n\n" + IN(2) + "1. one\n2. two\n   - nested\n:::\n\nAfter.\n"],
    [IN(2) + "- one\n- two\n:::\n", "one", "indent-more", 1, IN(4) + "- one\n- two\n:::\n"],
    [IN(2) + "- one\n- two\n:::\n", "one", "indent-less", 1, "- one\n- two\n"],
    ["- one\n- two\n", "one", "indent-less", 1, "- one\n- two\n"],
    ["- one\n  - two\n", "two", "indent-more", 1, "- one\n  - two\n"],
    // In a quote, nothing.
    ["> quoted\n", "quoted", "indent-more", 1, "> quoted\n"],
    ["> quoted\n", "quoted", "indent-less", 1, "> quoted\n"],
  ];
  for (const [text, needle, name, times, want] of cases) {
    const pos = needle === null ? text.length - 1 : text.indexOf(needle) + 1;
    const out = await buttonOn(text, pos, name, times);
    assert.equal(out.text, want, name + (times > 1 ? " x" + times : "") + " on " + JSON.stringify(text));
  }
  // A selection over the whole list, its first item in it: the list whole.
  const whole = await buttonOn("- one\n- two\n", [{ anchor: 2, head: 11 }], "indent-more");
  assert.equal(whole.text, IN(2) + "- one\n- two\n:::\n");
  // The alignment's rows, which write a div the same way, with no blank
  // line beside the ::: of another either: in a div that sets its lines in,
  // and under the closer of one beside it.
  const twins = [
    [IN(2) + "X.\n:::\n", "X.", "align-center", IN(2) + "::: {.text-center}\nX.\n:::\n:::\n"],
    ["::: {.text-end}\nA.\n:::\nB.\n", "B.", "align-center", "::: {.text-end}\nA.\n:::\n::: {.text-center}\nB.\n:::\n"],
    ["::: {.text-end}\nA.\n:::\nB.\n", "B.", "indent-more", "::: {.text-end}\nA.\n:::\n" + IN(2) + "B.\n:::\n"],
  ];
  for (const [text, needle, name, want] of twins) {
    const out = await buttonOn(text, text.indexOf(needle) + 1, name);
    assert.equal(out.text, want, name + " on " + JSON.stringify(text));
  }
  // What was written with no blank line is a div to the editor: its code
  // out of sight off the caret, and the row that wrote it takes it off.
  const h = await open({ text: "::: {.text-end}\nA.\n:::\n::: {.text-center}\nB.\n:::\n\nEnd.\n", scores: 0 });
  try {
    await setSelection(h.page, await posOf(h.page, "End"));
    await sleep(200);
    const shown = await h.page.evaluate(() => Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).filter((l) => l.getBoundingClientRect().height > 1).map((l) => l.textContent));
    assert.deepEqual(shown, ["A.", "B.", "", "End.", ""], "the code of two divs, one under the other, is not out of sight");
    await setSelection(h.page, (await posOf(h.page, "B.")) + 1);
    await pressBar(h.page, "align-center");
    await sleep(150);
    assert.equal(await docText(h.page), "::: {.text-end}\nA.\n:::\nB.\n\nEnd.\n");
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// Where the rows stand and what they say: in the Paragraph menu one row
// for the alignment and one for the indent, each leading to its rows (the
// owner, 2026-12-06: "en paragraph que salga un solo indent que se
// despliega en los dos", and of the alignment's rows, which stood in the
// menu itself, "no es homogéneo"); the Indent row in the lines of the I1
// glyph without its triangle, its two rows with it, pointing the way the
// lines go. Decrease is greyed where there is nothing to take off, both in
// a quote; in an item and in a div that sets its lines in, both work.
test("the Paragraph menu has one Heading, one Alignment and one Indent row, each over its rows, and the indent's rows grey where they have nothing to do", { skip }, async () => {
  const text = "Plain.\n\n" + '::: {style="margin-left: 2em"}\nSet in.\n:::\n' + "\n- an item\n\n> quoted\n";
  const h = await open({ text, scores: 0 });
  try {
    const said = [];
    for (const name of ["alignment", "align-left", "align-center", "align-right", "indent", "indent-less", "indent-more"]) {
      const s = await barState(h.page, name);
      said.push([name, s.kind, s.under, s.name, s.key]);
    }
    assert.deepEqual(said, [
      ["alignment", "row", "menu-paragraph", "Alignment", null],
      ["align-left", "row", "menu-paragraph", "Left-aligned text", null],
      ["align-center", "row", "menu-paragraph", "Centered text", null],
      ["align-right", "row", "menu-paragraph", "Right-aligned text", null],
      ["indent", "row", "menu-paragraph", "Indent", null],
      ["indent-less", "row", "menu-paragraph", "Decrease indent", null],
      ["indent-more", "row", "menu-paragraph", "Increase indent", null],
    ]);
    // The rows that lead to the others, and the ones they lead to: the
    // levels under the Heading row (2026-12-07, "sí, hazlo también con los
    // headings"), and Increase before Decrease (the same day).
    const sub = await h.page.evaluate(() =>
      ["headings", "alignment", "indent"].map((name) => {
        const row = document.querySelector('#app .mdm-word[data-type="menu-paragraph"] + .mdm-menu > .mdm-menu__group > button[data-type="' + name + '"]');
        return row ? Array.from(row.parentNode.querySelectorAll(":scope > .mdm-menu > [data-type]")).map((el) => el.getAttribute("data-type")) : null;
      })
    );
    assert.deepEqual(sub, [
      ["paragraph", "heading-1", "heading-2", "heading-3", "heading-4", "heading-5", "heading-6"],
      ["align-left", "align-center", "align-right"],
      ["indent-more", "indent-less"],
    ]);
    // The glyphs: the Alignment row wears Centered text's, the Indent row
    // the lines alone, and each of its rows the lines and a triangle.
    const glyph = async (name) => (await barState(h.page, name)).glyph;
    assert.equal(await glyph("alignment"), await glyph("align-center"));
    const lines = (await glyph("indent")).replace(/^<svg[^>]*>|<\/svg>$/g, "");
    assert.match(lines, /^(<rect [^>]*><\/rect>){4}$/, "the Indent row's glyph is not the four lines alone");
    for (const [name, tip] of [
      ["indent-less", "M4.9 5.2v5.4L1.3 7.9Z"],
      ["indent-more", "M1.3 5.2v5.4L4.9 7.9Z"],
    ]) {
      const g = await glyph(name);
      assert.ok(g.includes(lines), name + " does not draw the Indent row's lines");
      assert.ok(g.includes('d="' + tip + '"'), name + " does not point the way its lines go");
    }
    // Greyed by where the caret is.
    const offAt = async (needle) => {
      await h.page.keyboard.press("Escape");
      await setSelection(h.page, (await posOf(h.page, needle)) + 1);
      await pressBar(h.page, "menu-paragraph");
      return [(await barState(h.page, "indent-less")).off, (await barState(h.page, "indent-more")).off];
    };
    assert.deepEqual(await offAt("Plain"), [true, false], "in a paragraph");
    assert.deepEqual(await offAt("Set in"), [false, false], "in a div set in");
    assert.deepEqual(await offAt("an item"), [true, false], "in a list's first item, out of any div");
    assert.deepEqual(await offAt("quoted"), [true, true], "in a quote");
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// A list's or a quote's marks typed at the head of a line (the owner,
// 2026-12-07: "quiero que cuando uno ponga el - del bullet el texto no se
// vaya hacia la derecha, sino que se quede donde está y cuando el cursor
// abandone la línea entonces sale el bullet y se mueve el texto si hace
// falta"): the line drawn as it was while the caret stays on it, the marks
// at its head where its first letter stood and no marker drawn; the caret
// gone, the item or the quote drawn, its words where an item's or a
// quote's stand. A bullet, a number and a quote alike; the next line of a
// paragraph the marks went in front of, which is the item's or the
// quote's, with them; a `> ` under a quote's empty line, which takes the
// line into the quote above; and the document left to nobody by a press
// in the dead margin, the caret still on the line, drawing it as the caret
// leaving would. An item that Enter continues is drawn as an item at once,
// as before.
test("a bullet, a number or a quote typed at the head of a line leaves it drawn as it was until the caret leaves it", { skip }, async () => {
  const h = await open({
    text: "Hello world.\n\nOther words.\n\nNext words.\n\nTwo rows\nof one paragraph.\n\nSome rows\nof a second paragraph.\n\n> a quote\n>\nJoined words.\n\nLast words.\n\n- an item\n\n> quoted\n",
    scores: 0,
  });
  try {
    const x = (needle) =>
      h.page.evaluate((needle) => {
        const v = window.__mdm.view;
        const c = v.coordsAtPos(v.state.doc.toString().indexOf(needle));
        return c ? Math.round(c.left - document.querySelector("#app .cm-content").getBoundingClientRect().left) : null;
      }, needle);
    const markerOn = (needle) =>
      h.page.evaluate((needle) => {
        const line = Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find((l) => l.textContent.indexOf(needle) >= 0);
        return !!line && !!line.querySelector(".mdm-li-marker");
      }, needle);
    // What the frame sets the line in by: 0px for a line in no quote and no
    // item (style.css, --mdm-inset).
    const insetOf = (needle) =>
      h.page.evaluate((needle) => {
        const line = Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find((l) => l.textContent.indexOf(needle) >= 0);
        return line ? parseFloat(getComputedStyle(line).getPropertyValue("--mdm-inset")) || 0 : null;
      }, needle);
    const away = async () => {
      await setSelection(h.page, await posOf(h.page, "quoted"));
      await sleep(250);
    };
    const itemAt = await x("an item");
    const quoteAt = await x("quoted");
    assert.ok(itemAt > 10 && quoteAt > 10, "the fixture's item and quote are not set in: " + itemAt + ", " + quoteAt);
    for (const [needle, marks, at, under] of [
      ["Hello", "- ", itemAt],
      ["Other", "1. ", itemAt],
      ["Next", "> ", quoteAt],
      ["Two", "- ", itemAt, "of one paragraph"],
      ["Some", "> ", quoteAt, "of a second paragraph"],
      ["Joined", "> ", quoteAt],
    ]) {
      const before = await x(needle);
      await setSelection(h.page, await posOf(h.page, needle));
      await h.page.keyboard.type(marks);
      await sleep(250);
      assert.equal(await x(marks + needle), before, JSON.stringify(marks) + " typed: the marks do not stand where the line's first letter stood");
      assert.equal(await insetOf(needle), 0, JSON.stringify(marks) + " typed: the line is set in as an item's or a quote's");
      assert.equal(await markerOn(needle), false, JSON.stringify(marks) + " typed: a marker is drawn with the caret on the line");
      if (under) assert.equal(await insetOf(under), 0, JSON.stringify(marks) + " typed: the paragraph's next line is set in as an item's or a quote's");
      await h.page.keyboard.type("x");
      await sleep(150);
      assert.equal(await x(marks + "x" + needle), before, JSON.stringify(marks) + " and a letter typed: the line was drawn anew");
      await away();
      assert.equal(await x("x" + needle), at, JSON.stringify(marks) + ": the caret gone, the words are not where an item's or a quote's are");
      assert.ok((await insetOf(needle)) > 0, JSON.stringify(marks) + ": the caret gone, the line is not set in");
      if (under) assert.ok((await insetOf(under)) > 0, JSON.stringify(marks) + ": the caret gone, the paragraph's next line is not set in");
      if (marks !== "> ") assert.equal(await markerOn(needle), true, JSON.stringify(marks) + ": the caret gone, no marker is drawn");
    }
    // Enter at the end of an item: the next is drawn as an item at once,
    // its marks where an item's stand.
    await setSelection(h.page, (await posOf(h.page, "an item")) + "an item".length);
    await h.page.keyboard.press("Enter");
    await h.page.keyboard.type("new");
    await sleep(250);
    assert.equal(
      await docText(h.page),
      "- xHello world.\n\n1. xOther words.\n\n> xNext words.\n\n- xTwo rows\nof one paragraph.\n\n> xSome rows\nof a second paragraph.\n\n> a quote\n>\n> xJoined words.\n\nLast words.\n\n- an item\n- new\n\n> quoted\n"
    );
    assert.ok((await x("- new")) >= itemAt - 1, "the item Enter made is not drawn as an item: " + (await x("- new")));
    // The marks typed, then a press out in the dead margin, left of the
    // line numbers: the document is nobody's and the line is drawn as an
    // item, the caret where it was.
    await setSelection(h.page, await posOf(h.page, "Last words"));
    await h.page.keyboard.type("- ");
    await sleep(250);
    assert.equal(await insetOf("Last words"), 0, "\"- \" typed before the press in the margin: the line is set in");
    const margin = await h.page.evaluate(() => {
      const l = Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find((x) => x.textContent.indexOf("Last words") >= 0);
      const b = l.getBoundingClientRect();
      return { x: b.left - 60, y: b.top + b.height / 2 };
    });
    await sleep(700);
    await h.page.mouse.click(margin.x, margin.y);
    await sleep(250);
    assert.equal(await h.page.evaluate(() => document.querySelector("#app").classList.contains("mdm--nobody")), true, "the press in the margin did not leave the document to nobody");
    assert.equal(await x("Last words"), itemAt, "the document left to nobody, the words are not where an item's are");
    assert.equal(await markerOn("Last words"), true, "the document left to nobody, no marker is drawn");
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("the code of a div in a quote comes back when the caret is on its line, and a top-level opener set in is no div", { skip }, async () => {
  const lines = (page) =>
    page.evaluate(() => Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).map((l) => l.textContent));
  const h = await open({ text: "Intro.\n\n> ::: {.text-center}\n> Quoted centred.\n> :::\n\nAfter.\n", scores: 0 });
  try {
    // Down from the blank line onto the opener's line: the caret is on a
    // line on screen, the code back, where it stood on a hidden one.
    await setSelection(h.page, "Intro.\n".length);
    await h.page.keyboard.press("ArrowDown");
    const shown = (await lines(h.page)).filter((t) => /:::/.test(t));
    assert.equal(shown.length, 2, "the code is not on screen with the caret on its line: " + JSON.stringify(await lines(h.page)));
    // Set in by a space, at the top level, Pandoc reads no div: nothing put
    // away and nothing aligned, as it was drawn before.
    await update(h.page, "Intro.\n\n ::: {.text-center}\nNot a div.\n:::\n\nAfter.\n", false, 0);
    await h.page.evaluate(() => document.activeElement && document.activeElement.blur());
    await sleep(200);
    const drawn = await h.page.evaluate(() => {
      const all = Array.from(document.querySelectorAll("#app .cm-content > .cm-line"));
      const line = all.find((l) => l.textContent === "Not a div.");
      return { code: all.filter((l) => /:::/.test(l.textContent)).length, align: getComputedStyle(line).textAlign };
    });
    assert.deepEqual(drawn, { code: 2, align: "justify" });
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// A figure's div inside a centred div: its caption stands where the figure
// does, at the right by the header here, as on the page; the div's centre
// took it (the second reading of 2026-11-26: the caption at the right on the
// page and in the middle in the editor).
test("a caption inside a centred div stands where what it captions does", { skip }, async () => {
  const picture = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAiIGhlaWdodD0iNzAiLz4=";
  const text = "---\nfig-align: right\n---\n\n::: {.text-center}\nCentred words.\n\n::: {#fig-z}\n![Alt](" + picture + ")\n\nA caption of the figure div.\n:::\n:::\n";
  const h = await open({ text, scores: 0, withFrontMatter: true });
  try {
    await h.page.evaluate(() => document.activeElement && document.activeElement.blur());
    await sleep(300);
    const sides = await h.page.evaluate(() =>
      Array.from(document.querySelectorAll("#app .cm-content > .cm-line"))
        .filter((l) => /Centred words|A caption of/.test(l.textContent))
        .map((l) => getComputedStyle(l).textAlign)
    );
    assert.deepEqual(sides, ["center", "right"]);
    // A picture alone in its paragraph inside the centred div, its source
    // open: set as typed, its drawing standing where the prose is set.
    await update(h.page, "::: {.text-center}\n![](" + picture + ")\n:::\n", false, 0);
    await setSelection(h.page, await posOf(h.page, "![]"));
    await sleep(200);
    const source = await h.page.evaluate(() => {
      const line = Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find((l) => l.textContent.indexOf("![]") === 0);
      return line ? getComputedStyle(line).textAlign : null;
    });
    assert.notEqual(source, "center");
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a blockquote hides its > until the caret is on that line", { skip }, async () => {
  const h = await open({ text: "Intro.\n\n> first\n\n> second\n", scores: 0 });
  let line = await lineAt(h.page, await posOf(h.page, "first"));
  assert.match(line.className, /\bmdm-quote\b/);
  assert.equal(line.text, "first");
  assert.equal((await lineAt(h.page, await posOf(h.page, "second"))).text, "second");
  await setSelection(h.page, await posOf(h.page, "first"));
  assert.equal((await lineAt(h.page, await posOf(h.page, "first"))).text, "> first");
  assert.equal((await lineAt(h.page, await posOf(h.page, "second"))).text, "second");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test(
  "the > of a blockquote's continuation line is hidden too",
  { skip },
  async () => {
    const h = await open({ text: "Intro.\n\n> first\n> second\n", scores: 0 });
    assert.equal((await lineAt(h.page, await posOf(h.page, "first"))).text, "first");
    assert.equal((await lineAt(h.page, await posOf(h.page, "second"))).text, "second");
    await setSelection(h.page, await posOf(h.page, "first"));
    assert.equal((await lineAt(h.page, await posOf(h.page, "first"))).text, "> first");
    assert.equal((await lineAt(h.page, await posOf(h.page, "second"))).text, "second");
    assert.deepEqual(h.errors, []);
    await h.close();
  }
);

test("front matter lines carry the header classes and keep their --- visible", { skip }, async () => {
  const h = await open({ text: "---\ntitle: A\nauthor: B\n---\n\nBody.\n", scores: 0 });
  await setSelection(h.page, await posOf(h.page, "Body"));
  assert.equal(await count(h.page, ".cm-line.mdm-fm-line"), 4);
  const first = await lineAt(h.page, 0);
  assert.match(first.className, /\bmdm-fm-first\b/);
  assert.match(first.className, /\bmdm-fm-mark\b/);
  assert.equal(first.text, "---");
  const last = await lineAt(h.page, await posOf(h.page, "---", 0, 1));
  assert.match(last.className, /\bmdm-fm-last\b/);
  assert.match(last.className, /\bmdm-fm-mark\b/);
  assert.equal(last.text, "---");
  assert.equal((await lineAt(h.page, await posOf(h.page, "title"))).text, "title: A");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---- Literal delimiters ----

test("deleting one $ of the closing $$ leaves plain text, retyping it renders, undo restores", { skip }, async () => {
  const h = await open({ text: MATH, scores: 0 });
  await setSelection(h.page, await posOf(h.page, "$$", 2, 1));
  await h.page.keyboard.press("Backspace");
  const broken = "Before.\n\n$$\na^2 + b^2 = c^2\n$\n\nAfter.\n";
  assert.equal(await docText(h.page), broken);
  assert.equal(await count(h.page, ".mdm-math-line"), 0);
  assert.equal(await count(h.page, ".mdm-math--block"), 0);
  assert.equal(await count(h.page, ".mdm-math--broken"), 0);
  const line = await lineAt(h.page, await posOf(h.page, "a^2"));
  assert.equal(line.className, "cm-line");
  assert.equal(line.text, "a^2 + b^2 = c^2");
  // Nothing puts the $ back: a second later the text is what was typed.
  await sleep(700);
  assert.equal(await docText(h.page), broken);
  await h.page.keyboard.type("$");
  assert.equal(await docText(h.page), MATH);
  assert.equal(await count(h.page, ".cm-line.mdm-math-line"), 3);
  assert.equal(await count(h.page, ".mdm-math--block .katex-display"), 1);
  await chord(h.page, ["Control"], "z");
  assert.equal(await docText(h.page), broken);
  await chord(h.page, ["Control"], "z");
  assert.equal(await docText(h.page), MATH);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("deleting a backtick of a closing fence leaves literal text that nothing regenerates", { skip }, async () => {
  const h = await open({ text: CODE, scores: 0 });
  await setSelection(h.page, await posOf(h.page, "```", 3, 1));
  await h.page.keyboard.press("Backspace");
  const broken = "Intro.\n\n```python\nx = 1\n``\n\nAfter.\n";
  assert.equal(await docText(h.page), broken);
  await sleep(700);
  assert.equal(await docText(h.page), broken);
  assert.equal((await lineAt(h.page, await posOf(h.page, "``\n"))).text, "``");
  await h.page.keyboard.type("`");
  assert.equal(await docText(h.page), CODE);
  // Back to a fence, open because the caret is on it.
  assert.equal(await count(h.page, ".cm-line.mdm-fence-line"), 2);
  assert.equal(await count(h.page, ".cm-line.mdm-code-line"), 3);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("typing $$, a formula and $$ in a paragraph ends rendered", { skip }, async () => {
  const h = await open({ text: "Start.\n\n\n\nEnd.\n", scores: 0 });
  await setSelection(h.page, 8);
  await h.page.keyboard.type("$$");
  await h.page.keyboard.press("Enter");
  await h.page.keyboard.type("e = mc^2");
  await h.page.keyboard.press("Enter");
  await h.page.keyboard.type("$$");
  assert.equal(await docText(h.page), "Start.\n\n$$\ne = mc^2\n$$\n\nEnd.\n");
  assert.equal(await count(h.page, ".cm-line.mdm-math-line"), 3);
  assert.equal(await count(h.page, ".mdm-math--block .katex-display"), 1);
  await setSelection(h.page, 0);
  assert.equal(await count(h.page, ".cm-line.mdm-math-line"), 0);
  assert.equal(await count(h.page, ".mdm-math--block .katex-display"), 1);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---- Sync with the host ----

test("a keystroke posts an edit with the typed text", { skip }, async () => {
  const h = await open({ text: "Hello\n", scores: 0 });
  await setSelection(h.page, 5);
  await h.page.keyboard.type(" world");
  assert.equal(await lastEdit(h.page), "Hello world\n");
  const last = (await edits(h.page)).pop();
  assert.equal(last.withFrontMatter, true);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("an external update keeps a caret outside the change in place and is not echoed", { skip }, async () => {
  const h = await open({ text: "alpha\nbeta\ngamma\n", scores: 0 });
  await setSelection(h.page, 8); // after "be"
  await hostUpdate(h.page, "alpha\nbeta\ngammas\n");
  await sleep(100);
  assert.equal(await docText(h.page), "alpha\nbeta\ngammas\n");
  assert.deepEqual(await selectionRanges(h.page), [[8, 8]]);
  await hostUpdate(h.page, "alphas\nbeta\ngammas\n");
  await sleep(100);
  assert.equal(await docText(h.page), "alphas\nbeta\ngammas\n");
  const ranges = await selectionRanges(h.page);
  assert.equal((await docText(h.page)).slice(0, ranges[0][0]), "alphas\nbe");
  // And text put in from outside at the caret itself goes after it: the
  // caret stays where the reader left it, before what arrived. (The one
  // change that takes the carets along is the header's lines coming in
  // over the head of the body: webview-title.test.js.)
  await hostUpdate(h.page, "alphas\nbeXXta\ngammas\n");
  await sleep(100);
  const after = await selectionRanges(h.page);
  assert.equal((await docText(h.page)).slice(0, after[0][0]), "alphas\nbe", "the caret went after what an outside change put in at it");
  await sleep(500);
  assert.deepEqual(await edits(h.page), []);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("an update carrying CRs gains no line and moves no caret", { skip }, async () => {
  // The host sends LF (see transforms.js), but a CR that got through used to
  // rewrite the document from the first line break on: CodeMirror splits an
  // inserted string on /\r\n?|\n/, so the CR left dangling at the end of the
  // replacement came out as one more line, and the caret was mapped to the
  // start of the change, which is the end of line 1.
  const h = await open({ text: "alpha\nbeta\ngamma\n", scores: 0 });
  await setSelection(h.page, 8); // after "be"
  await hostUpdate(h.page, "alpha\r\nbeta\r\ngamma\r\n");
  await sleep(100);
  // The caret first: it is the half the text assertion would hide by failing
  // ahead of it, and the half the bug was named after.
  assert.deepEqual(await selectionRanges(h.page), [[8, 8]]);
  assert.equal(await docText(h.page), "alpha\nbeta\ngamma\n");
  // And a real change inside a CRLF text still lands, in LF.
  await hostUpdate(h.page, "alpha\r\nbeta\r\ngammas\r\n");
  await sleep(100);
  assert.equal(await docText(h.page), "alpha\nbeta\ngammas\n");
  assert.deepEqual(await selectionRanges(h.page), [[8, 8]]);
  await sleep(500);
  assert.deepEqual(await edits(h.page), []);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("an update that arrives while an edit is debounced is merged, not dropped", { skip }, async () => {
  // A keystroke waits 300 ms before it is posted, and a change the host
  // makes in that window used to be thrown away: the debounced edit then
  // wrote the stale text over it, and nothing said so. Both must survive,
  // and what goes out is the merged text, based on the host's version.
  const h = await open({ text: "alpha\nbeta\ngamma\n", scores: 0 });
  await setSelection(h.page, 5); // after "alpha"
  await h.page.keyboard.type("X");
  // Inside the debounce: a change the host made elsewhere in the document.
  await hostUpdate(h.page, "alpha\nbeta\ngammaZ\n", true, 7);
  assert.equal(await lastEdit(h.page), "alphaX\nbeta\ngammaZ\n");
  assert.equal(await docText(h.page), "alphaX\nbeta\ngammaZ\n");
  const last = (await edits(h.page)).pop();
  assert.equal(last.base, 7);
  assert.equal(typeof last.seq, "number");
  // The caret stayed on its word through the merge.
  assert.deepEqual(await selectionRanges(h.page), [[6, 6]]);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a line put in from outside among lines like it goes where it was put, and the carets stay on their rows (G090)", { skip }, async () => {
  // From the two texts alone the new row can only be told to stand at the
  // end of the run, and a caret on the second row was left on the first
  // copy. The host says where the change was made.
  const h = await open({ text: "row\nrow\nrow\nend\n", scores: 0 });
  await setSelection(h.page, 6); // in the second row, after "ro"
  const update = (changes, text, version) =>
    h.page.evaluate(
      (changes, text, version) =>
        window.postMessage(
          { type: "update", text, frontMatter: "x", withFrontMatter: true, version, changes },
          "*"
        ),
      changes,
      text,
      version
    );
  // A row put in at the head of the document.
  await update([{ from: { line: 0, ch: 0 }, to: { line: 0, ch: 0 }, text: "row\n" }], "row\nrow\nrow\nrow\nend\n", 2);
  await sleep(150);
  assert.equal(await docText(h.page), "row\nrow\nrow\nrow\nend\n");
  assert.deepEqual(await selectionRanges(h.page), [[10, 10]], "the caret went down with its row");
  // An account that does not lead to the text that came with it is left
  // aside, and the texts are compared as before: the change still lands.
  await update([{ from: { line: 0, ch: 0 }, to: { line: 0, ch: 0 }, text: "x" }], "row\nrow\nrow\nrow\nEND\n", 3);
  await sleep(150);
  assert.equal(await docText(h.page), "row\nrow\nrow\nrow\nEND\n");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a host change that crosses an edit in flight is merged when the document comes back", { skip }, async () => {
  // The edit was posted, and before the host wrote it the file changed under
  // it: the host answers with the document instead of writing, the editor
  // folds its unconfirmed typing into that text and sends again on the new
  // base. Nothing typed is lost and nothing the host changed is undone.
  const h = await open({ text: "alpha\nbeta\ngamma\n", scores: 0 });
  await setSelection(h.page, 5);
  await h.page.keyboard.type("X");
  assert.equal(await lastEdit(h.page), "alphaX\nbeta\ngamma\n");
  // The host's answer to a stale edit: the document as it stands, without
  // the X, at a later version.
  await hostUpdate(h.page, "alpha\nbeta\ngammaZ\n", true, 3);
  await sleep(500);
  const sent = await edits(h.page);
  assert.equal(sent.length, 2, "the merge is sent again");
  assert.equal(sent[1].text, "alphaX\nbeta\ngammaZ\n");
  assert.equal(sent[1].base, 3);
  assert.equal(await docText(h.page), "alphaX\nbeta\ngammaZ\n");
  // And the host writing it settles the two sides: nothing more goes out.
  await h.page.evaluate(
    (seq) => window.postMessage({ type: "applied", seq: seq, version: 4 }, "*"),
    sent[1].seq
  );
  await hostUpdate(h.page, "alphaX\nbeta\ngammaZ\n", true, 4);
  await sleep(500);
  assert.equal((await edits(h.page)).length, 2);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("Ctrl+Z leaves what the host wrote in place and undoes what was typed here", { skip }, async () => {
  // A change that came from the host (the header button, the language the
  // menu writes, the text editor beside this one) is not this editor's to
  // undo: Ctrl+Z after the header button used to delete the header from the
  // file, or write it twice.
  const h = await open({ text: "one\ntwo\n", scores: 0 });
  await setSelection(h.page, 3);
  await h.page.keyboard.type("A");
  assert.equal(await lastEdit(h.page), "oneA\ntwo\n");
  await h.page.evaluate(() => window.postMessage({ type: "applied", seq: 1, version: 2 }, "*"));
  await hostUpdate(h.page, "oneA\ntwo\nthree\n", true, 3);
  await sleep(100);
  assert.equal(await docText(h.page), "oneA\ntwo\nthree\n");
  await chord(h.page, ["Control"], "z");
  assert.equal(await docText(h.page), "one\ntwo\nthree\n");
  await chord(h.page, ["Control"], "z");
  assert.equal(await docText(h.page), "one\ntwo\nthree\n", "nothing of the host's is undone");
  await chord(h.page, ["Control"], "y");
  assert.equal(await docText(h.page), "oneA\ntwo\nthree\n");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// Inside VS Code Ctrl+Z is undone twice: here, by CodeMirror's history, and
// by the workbench, which undoes the text model under the editor and sends
// the text that leaves. The host writes an edit over the stretch a
// comparison of the texts finds, and a line put in among blank lines is
// found at the end of the run where CodeMirror put it at the head: mapped
// over each other as two writers' changes, the two undos took out one line
// break more than had gone in, on screen and in the file. Reported from VS
// Code with the code block button on a blank line; a plain Enter there did
// the same, and Ctrl+Y wrote the block twice.
test("Ctrl+Z and Ctrl+Y answered by the workbench as well as here leave the text they come to, no line short and no block twice", { skip }, async () => {
  const before = "Before.\n\nAfter.\n";
  const cases = [
    {
      act: (page) => pressBar(page, "code-block"),
      after: "Before.\n\n```\n```\n\nAfter.\n",
      // What the host wrote: "```\n```\n\n" at the head of the third line.
      undo: [{ from: { line: 2, ch: 0 }, to: { line: 5, ch: 0 }, text: "" }],
      redo: [{ from: { line: 2, ch: 0 }, to: { line: 2, ch: 0 }, text: "```\n```\n\n" }],
    },
    {
      act: (page) => page.keyboard.press("Enter"),
      after: "Before.\n\n\nAfter.\n",
      undo: [{ from: { line: 2, ch: 0 }, to: { line: 3, ch: 0 }, text: "" }],
      redo: [{ from: { line: 2, ch: 0 }, to: { line: 2, ch: 0 }, text: "\n" }],
    },
  ];
  for (const c of cases) {
    const h = await open({ text: before, scores: 0 });
    const workbench = (changes, text, version) =>
      h.page.evaluate(
        (changes, text, version) =>
          window.postMessage({ type: "update", text, frontMatter: "x", withFrontMatter: true, version, changes }, "*"),
        changes,
        text,
        version
      );
    await setSelection(h.page, 8);
    await c.act(h.page);
    assert.equal(await lastEdit(h.page), c.after);
    const sent = (await edits(h.page)).pop();
    await h.page.evaluate((seq) => window.postMessage({ type: "applied", seq: seq, version: 2 }, "*"), sent.seq);
    await chord(h.page, ["Control"], "z");
    await workbench(c.undo, before, 3);
    await sleep(500);
    assert.equal(await docText(h.page), before, "the undo took a line more than went in");
    assert.equal((await edits(h.page)).pop().text, before, "the file was sent a line short");
    await chord(h.page, ["Control"], "y");
    await workbench(c.redo, c.after, 4);
    await sleep(500);
    assert.equal(await docText(h.page), c.after, "the redo wrote it twice");
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

test("a flush from the host sends the held edit at once and answers behind it", { skip }, async () => {
  const h = await open({ text: "Hello\n", scores: 0 });
  await setSelection(h.page, 5);
  await h.page.keyboard.type("!");
  await h.page.evaluate(() => window.postMessage({ type: "flush", id: 4 }, "*"));
  await sleep(50); // well inside the 300 ms the keystroke would have waited
  const posts = await h.page.evaluate(() =>
    window.__posts.filter((m) => m.type === "edit" || m.type === "flushed")
  );
  assert.deepEqual(posts.map((m) => m.type), ["edit", "flushed"]);
  assert.equal(posts[0].text, "Hello!\n");
  assert.equal(posts[1].id, 4);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("Ctrl+S sends the held edit ahead of the save", { skip }, async () => {
  const h = await open({ text: "Hello\n", scores: 0 });
  await setSelection(h.page, 5);
  await h.page.keyboard.type("!");
  await chord(h.page, ["Control"], "s");
  await sleep(50);
  const sent = await edits(h.page);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].text, "Hello!\n");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a header typed into a file that had none stays on screen, ticks its row, and a press hides it", { skip }, async () => {
  // The row is named for what it shows, ticked while its own press keeps the
  // header in view and greyed in a file that has none.
  const label = async (h) => {
    const row = await barState(h.page, "mdm-front-matter");
    return [row.under, row.name, row.on, row.off];
  };
  // The host's answer to a header typed here: the same text, carrying it.
  // One that draws nothing stays as typed (`pinned`), and the row is ticked
  // and a press hides it. One that draws a title is open as a click on that
  // title would have left it, to go when the carets leave it: the row did
  // not open it, so it is not ticked, and a press keeps the source
  // (webview-title.test.js has the rest of that). The row is reached through
  // the word Page, whose press puts no such source away on the way.
  const cases = [
    ["lang: en", true, ["menu-page", "YAML header", true, false], { type: "header", open: false }],
    ["title: t", false, ["menu-page", "YAML header", false, false], { type: "header", open: true }],
  ];
  for (const [line, pinned, lamp, asked] of cases) {
    const h = await open({
      text: "Body\n",
      scores: 0,
      withFrontMatter: false,
      frontMatter: "",
    });
    assert.deepEqual(await label(h), ["menu-page", "YAML header", false, true]);
    // The header as typed, the caret still in it: the host's answer brings
    // no text the editor does not hold already.
    await h.page.evaluate((key) => {
      window.__mdm.view.dispatch({ changes: { from: 0, insert: "---\n" + key + "\n---\n\n" }, selection: { anchor: 6 } });
    }, line);
    await h.page.evaluate(
      (key, stays) =>
        window.postMessage(
          { type: "update", text: "---\n" + key + "\n---\n\nBody\n", frontMatter: "---\n" + key + "\n---\n", withFrontMatter: true, pinned: stays, hiddenLines: 0 },
          "*"
        ),
      line,
      pinned
    );
    await sleep(100);
    assert.deepEqual(await label(h), lamp, line);
    await pressBar(h.page, "mdm-front-matter");
    const posts = await h.page.evaluate(() => window.__posts.filter((m) => m.type === "header"));
    assert.deepEqual(posts, [asked], line);
    assert.deepEqual(await setSettingPosts(h.page), [], "the press asked for a setting");
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

test("with the header hidden the text has no front matter and edits say so", { skip }, async () => {
  const h = await open({
    text: "---\ntitle: A\n---\n\nBody.\n",
    scores: 0,
    withFrontMatter: false,
    seed: { settings: { frontMatter: "hidden" } },
  });
  assert.equal(await docText(h.page), "Body.\n");
  assert.equal(await count(h.page, ".mdm-fm-line"), 0);
  await setSelection(h.page, 5);
  await h.page.keyboard.type("!");
  assert.equal(await lastEdit(h.page), "Body.!\n");
  assert.equal((await edits(h.page)).pop().withFrontMatter, false);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---- Commands ----

test("Ctrl+B wraps every range and unwraps it again", { skip }, async () => {
  const h = await open({ text: "abc\ndef\n", scores: 0 });
  await setSelection(h.page, [
    { anchor: 0, head: 3 },
    { anchor: 4, head: 7 },
  ]);
  await chord(h.page, ["Control"], "b");
  assert.equal(await docText(h.page), "**abc**\n**def**\n");
  assert.deepEqual(await selectionRanges(h.page), [[2, 5], [10, 13]]);
  await chord(h.page, ["Control"], "b");
  assert.equal(await docText(h.page), "abc\ndef\n");
  // A collapsed caret gets the pair and lands inside it.
  await setSelection(h.page, 3);
  await chord(h.page, ["Control"], "i");
  assert.equal(await docText(h.page), "abc**\ndef\n");
  assert.deepEqual(await selectionRanges(h.page), [[4, 4]]);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The four rows of the Format menu that share a Mod- binding name it at
// their far edge, and the chord a row names is the one that does what the
// row does: each is pressed on a selected word and the file compared with a
// press of the row on the same selection. On a Mac the row says the Cmd
// CodeMirror binds `Mod` to there, read under a navigator.platform that says
// Mac.
test("the Bold, Italic, Inline code and Link rows name the shortcut that does what they do", { skip }, async () => {
  const text = "one word here\n";
  const h = await open({ text, scores: 0 });
  const rows = ["bold", "italic", "inline-code", "link"];
  const named = [];
  for (const name of rows) {
    const row = await barState(h.page, name);
    named.push([row.under, row.name, row.key, row.keys]);
  }
  assert.deepEqual(named, [
    ["menu-format", "Bold", "Ctrl+B", "Control+B"],
    ["menu-format", "Italic", "Ctrl+I", "Control+I"],
    ["menu-format", "Inline code", "Ctrl+E", "Control+E"],
    ["menu-format", "Link", "Ctrl+K", "Control+K"],
  ]);
  const word = [{ anchor: 4, head: 8 }];
  for (let i = 0; i < rows.length; i++) {
    const key = /^Ctrl\+(.)$/.exec(named[i][2])[1].toLowerCase();
    await setSelection(h.page, word);
    await pressBar(h.page, rows[i]);
    const clicked = await docText(h.page);
    assert.notEqual(clicked, text, rows[i] + " changed nothing, so the comparison reads nothing");
    await h.page.evaluate((t) => {
      const view = window.__mdm.view;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: t } });
    }, text);
    await setSelection(h.page, word);
    await chord(h.page, ["Control"], key);
    assert.equal(await docText(h.page), clicked, "Ctrl+" + key.toUpperCase() + " does not do what " + rows[i] + " does");
    await h.page.evaluate((t) => {
      const view = window.__mdm.view;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: t } });
    }, text);
  }
  assert.deepEqual(h.errors, []);
  await h.close();

  const mac = await open({ text, scores: 0, platform: "MacIntel" });
  const bold = await barState(mac.page, "bold");
  assert.deepEqual(
    [await mac.page.evaluate(() => navigator.platform), bold.name, bold.key, bold.keys],
    ["MacIntel", "Bold", "\u2318B", "Meta+B"]
  );
  // And the Cmd it names is what CodeMirror binds there.
  await setSelection(mac.page, word);
  await chord(mac.page, ["Meta"], "b");
  assert.equal(await docText(mac.page), "one **word** here\n");
  await mac.close();
});

// Ctrl+Shift+<letter> as a keyboard sends it, the shifted character under
// the key's own code, through CDP for the reason blockChord gives.
async function ctrlShift(page, letter) {
  const upper = letter.toUpperCase();
  const cdp = await page.createCDPSession();
  for (const type of ["rawKeyDown", "keyUp"]) {
    await cdp.send("Input.dispatchKeyEvent", {
      type: type,
      key: upper,
      code: "Key" + upper,
      windowsVirtualKeyCode: upper.charCodeAt(0),
      nativeVirtualKeyCode: upper.charCodeAt(0),
      modifiers: 2 | 8,
    });
  }
  await cdp.detach();
}

// The rows that came with the menus name keys that had no button: the keys
// CodeMirror binds by itself and the few the editor binds beside them. A row
// is there for its key to be found, so the key it names has to be the one
// that does what the row does, and that is held by doing both: the key is
// pressed on a fixture in one editor and the row on the same fixture in
// another, and the two must leave the same text, the same selection and the
// same search row, none of which may be what they started from.
const KEYED = [
  {
    row: "undo",
    text: "one\n",
    at: 3,
    before: (page) => page.keyboard.type("X"),
    key: (page) => chord(page, ["Control"], "z"),
  },
  {
    row: "redo",
    text: "one\n",
    at: 3,
    before: async (page) => {
      await page.keyboard.type("X");
      await chord(page, ["Control"], "z");
    },
    key: (page) => chord(page, ["Control"], "y"),
  },
  { row: "find", text: "one word here\n", at: [{ anchor: 4, head: 8 }], key: (page) => chord(page, ["Control"], "f") },
  { row: "replace", text: "one word here\n", at: [{ anchor: 4, head: 8 }], key: (page) => chord(page, ["Control"], "h") },
  { row: "select-next-match", text: "two and two and two\n", at: 1, times: 2, key: (page) => chord(page, ["Control"], "d") },
  { row: "select-all-matches", text: "two and two and two\n", at: [{ anchor: 0, head: 3 }], key: (page) => ctrlShift(page, "l") },
  { row: "add-caret-above", text: "first line\nsecond line\nthird line\n", at: 14, key: (page) => chord(page, ["Control", "Alt"], "ArrowUp") },
  { row: "add-caret-below", text: "first line\nsecond line\nthird line\n", at: 14, key: (page) => chord(page, ["Control", "Alt"], "ArrowDown") },
  { row: "move-line-up", text: "first line\nsecond line\nthird line\n", at: 14, key: (page) => chord(page, ["Alt"], "ArrowUp") },
  { row: "move-line-down", text: "first line\nsecond line\nthird line\n", at: 14, key: (page) => chord(page, ["Alt"], "ArrowDown") },
  { row: "delete-line", text: "first line\nsecond line\nthird line\n", at: 14, key: (page) => ctrlShift(page, "k") },
  { row: "line-break", text: "A paragraph of words.\n", at: 14, key: (page) => chord(page, ["Shift"], "Enter") },
  { row: "leave-block", text: CODE, at: CODE.indexOf("x = 1") + 2, key: (page) => chord(page, ["Control"], "Enter") },
];

async function keyedState(one, how) {
  const h = await open({ text: one.text, scores: 0 });
  await setSelection(h.page, one.at);
  if (one.before) await one.before(h.page);
  await sleep(100);
  const read = () =>
    h.page.evaluate(() => {
      const v = window.__mdm.view;
      const panel = document.querySelector("#app .mdm-search");
      return {
        text: v.state.doc.toString(),
        ranges: v.state.selection.ranges.map((r) => [r.from, r.to]),
        search: panel ? [panel.querySelector('[name="search"]').value, document.activeElement && document.activeElement.getAttribute("name")] : null,
      };
    });
  const start = await read();
  for (let i = 0; i < (one.times || 1); i++) {
    if (how === "key") await one.key(h.page);
    else await pressBar(h.page, one.row);
    await sleep(150);
  }
  const end = await read();
  assert.deepEqual(h.errors, []);
  await h.close();
  return { start, end };
}

test("every row of the Edit and Paragraph menus that names a key does what the key does", { skip }, async () => {
  for (const one of KEYED) {
    const byKey = await keyedState(one, "key");
    assert.notDeepEqual(byKey.end, byKey.start, "the key of " + one.row + " did nothing, so the comparison reads nothing");
    const byRow = await keyedState(one, "row");
    assert.deepEqual(byRow.start, byKey.start, one.row + ": the two editors did not start alike");
    assert.deepEqual(byRow.end, byKey.end, "the row " + one.row + " does not do what its key does");
  }
  // And the two that can have nothing to do say so with their menu shut,
  // as the buttons they were did on the bar: greyed on a fresh document,
  // Undo live once something is typed, and Redo once it is taken back.
  const h = await open({ text: "one\n", scores: 0 });
  await setSelection(h.page, 3);
  const greyed = async () => [(await barState(h.page, "undo")).off, (await barState(h.page, "redo")).off];
  assert.deepEqual(await greyed(), [true, true], "on a fresh document");
  await h.page.keyboard.type("X");
  await sleep(100);
  assert.deepEqual(await greyed(), [false, true], "with a letter typed");
  await chord(h.page, ["Control"], "z");
  await sleep(100);
  assert.deepEqual(await greyed(), [true, false], "with the letter taken back");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("Ctrl+Enter leaves a fenced block into a fresh paragraph below it", { skip }, async () => {
  const h = await open({ text: CODE, scores: 0 });
  await setSelection(h.page, (await posOf(h.page, "x = 1")) + 2);
  await chord(h.page, ["Control"], "Enter");
  assert.equal(await docText(h.page), "Intro.\n\n```python\nx = 1\n```\n\n\n\nAfter.\n");
  const head = (await selectionRanges(h.page))[0][0];
  assert.equal(head, (await posOf(h.page, "```", 3, 1)) + 2);
  // A plain line of prose, out of the fence. It is empty, so it also carries
  // the class that draws the gap between paragraphs at an em.
  assert.equal((await lineAt(h.page, head)).className, "cm-line mdm-blank");
  await h.page.keyboard.type("New.");
  assert.equal(await docText(h.page), "Intro.\n\n```python\nx = 1\n```\n\nNew.\n\nAfter.\n");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("ArrowDown from the line above a hidden equation puts the caret inside it", { skip }, async () => {
  const h = await open({ text: MATH, scores: 0 });
  await setSelection(h.page, 3);
  await h.page.keyboard.press("ArrowDown");
  assert.deepEqual(await selectionRanges(h.page), [[8, 8]]);
  assert.equal(await count(h.page, ".cm-line.mdm-math-line"), 0);
  await h.page.keyboard.press("ArrowDown");
  assert.deepEqual(await selectionRanges(h.page), [[9, 9]]);
  assert.equal(await count(h.page, ".cm-line.mdm-math-line"), 3);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test(
  "ArrowUp from below a hidden equation steps onto the blank line, then into its last line",
  { skip },
  async () => {
    const h = await open({ text: MATH, scores: 0 });
    await setSelection(h.page, await posOf(h.page, "After"));
    await h.page.keyboard.press("ArrowUp");
    assert.deepEqual(await selectionRanges(h.page), [[31, 31]]);
    await h.page.keyboard.press("ArrowUp");
    assert.deepEqual(await selectionRanges(h.page), [[await posOf(h.page, "$$", 0, 1), await posOf(h.page, "$$", 0, 1)]]);
    assert.equal(await count(h.page, ".cm-line.mdm-math-line"), 3);
    assert.deepEqual(h.errors, []);
    await h.close();
  }
);

test("ArrowDown crosses every wrapped row before opening an adjacent score", { skip }, async () => {
  const paragraph =
    "That is what the score below draws, one note per mode: each n is a partial, the name acoustics gives to a single component of a complex sound. The upper system is the first eight partials of a low C, the lower one pairs each partial with the next and names the ratio underneath; the seventh is the odd one out, 31 cents flat of the tempered minor seventh, hence the mark over the B flat.";
  const text = paragraph + "\n```abc\nX:1\nK:C\nCDEF|\n```\n";
  const h = await open({ text: text, scores: 1 });
  await h.page.setViewport({ width: 480, height: 900 });
  await sleep(150);

  // Pick one position near the left edge of every visual row. There is no
  // blank document line between this paragraph and the hidden ABC source:
  // that is the case in which the block handler used to mistake every row
  // for the last one and jump straight to the score.
  const rows = await h.page.evaluate(() => {
    const { view } = window.__mdm;
    const line = view.state.doc.line(1);
    const byTop = [];
    for (let pos = line.from; pos <= line.to; pos++) {
      const c = view.coordsAtPos(pos, 1);
      if (!c) continue;
      const top = Math.round(c.top);
      let row = byTop.find((r) => Math.abs(r.top - top) <= 1);
      if (!row) {
        row = { top: top, pos: pos, left: c.left };
        byTop.push(row);
      } else if (c.left < row.left) {
        row.pos = pos;
        row.left = c.left;
      }
    }
    return byTop.sort((a, b) => a.top - b.top);
  });
  assert.ok(rows.length >= 3, "the paragraph did not wrap: " + JSON.stringify(rows));

  for (let i = 0; i < rows.length - 1; i++) {
    await setSelection(h.page, rows[i].pos);
    await h.page.keyboard.press("ArrowDown");
    const landed = await h.page.evaluate(() => {
      const { view } = window.__mdm;
      const head = view.state.selection.main.head;
      const c = view.coordsAtPos(head);
      return { line: view.state.doc.lineAt(head).number, top: Math.round(c.top) };
    });
    assert.equal(landed.line, 1, "row " + (i + 1) + " jumped into the score");
    assert.ok(landed.top > rows[i].top, "ArrowDown did not leave visual row " + (i + 1));
  }

  await setSelection(h.page, rows[rows.length - 1].pos);
  await h.page.keyboard.press("ArrowDown");
  assert.equal(
    await h.page.evaluate(() => {
      const { view } = window.__mdm;
      return view.state.doc.lineAt(view.state.selection.main.head).number;
    }),
    2,
    "the last visual row did not open the adjacent score"
  );
  assert.ok((await count(h.page, ".cm-line.mdm-abc-line")) > 0);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a click on a rendered equation or score opens it at the start of its source", { skip }, async () => {
  const h = await open({});
  const math = await h.page.evaluate(() => {
    const r = document.querySelector("#app .mdm-math--block").getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await h.page.mouse.click(math.x, math.y);
  assert.deepEqual(await selectionRanges(h.page), [[await posOf(h.page, "y(x,t) = \\sum"), await posOf(h.page, "y(x,t) = \\sum")]]);
  assert.equal(await count(h.page, ".cm-line.mdm-math-line"), 5);
  const score = await h.page.evaluate(() => {
    const r = document.querySelector("#app .mdm-score code.language-abc svg").getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await h.page.mouse.click(score.x, score.y);
  const at = await posOf(h.page, "%%stretchlast");
  assert.deepEqual(await selectionRanges(h.page), [[at, at]]);
  assert.equal(await count(h.page, ".cm-line.mdm-math-line"), 0);
  assert.ok((await count(h.page, ".cm-line.mdm-code-line.mdm-src-line")) > 0);
  assert.equal(await count(h.page, ".mdm-score"), 3);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---- Code chrome ----

test("a code block carries a copy button, and nothing else, beside it", { skip }, async () => {
  const h = await open({ text: CODE, scores: 0 });
  assert.equal(await count(h.page, ".cm-line.mdm-code-line"), 1);
  assert.equal(await count(h.page, ".cm-line.mdm-fence-line"), 0);
  // The corner used to name the language as well ("python", beside the
  // button); the chrome is the button alone now, in the rail in the margin,
  // put away at rest and up while the pointer is on the block or its source
  // is open. What is put away is the button, and the rail keeps its box.
  const chrome = () =>
    h.page.evaluate(() => {
      const all = document.querySelectorAll("#app .mdm-chrome.mdm-chrome--code");
      const c = all[0];
      return c
        ? {
            rails: all.length,
            text: c.textContent,
            buttons: Array.from(c.children).map((b) => b.classList[0]),
            shown: Array.from(c.children).every((b) => getComputedStyle(b).visibility === "visible"),
          }
        : null;
    });
  const away = await coordsAt(h.page, 2);
  await h.page.mouse.move(away.x, away.y);
  await sleep(100);
  assert.deepEqual(await chrome(), { rails: 1, text: "", buttons: ["mdm-copy"], shown: false });
  const over = await coordsAt(h.page, (await posOf(h.page, "x = 1")) + 2);
  await h.page.mouse.move(over.x, over.y);
  await sleep(200);
  assert.equal((await chrome()).shown, true, "the copy did not come up with the pointer on the block");
  await h.page.mouse.move(away.x, away.y);
  await sleep(100);
  assert.equal((await chrome()).shown, false, "the copy stayed up with the pointer off the block");
  // A caret in the block shows the fences.
  await setSelection(h.page, await posOf(h.page, "x = 1"));
  assert.equal(await count(h.page, ".cm-line.mdm-fence-line"), 2);
  assert.equal(await count(h.page, ".cm-line.mdm-code-line"), 3);
  // And takes the rail, still one for the block, to the top of the card, up
  // with the pointer still off the block.
  await sleep(200);
  assert.deepEqual(await chrome(), { rails: 1, text: "", buttons: ["mdm-copy"], shown: true });
  assert.equal(await count(h.page, ".cm-line.mdm-fence-line .mdm-chrome--code"), 1);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A line box must not drift from CodeMirror's height map, or a click and a
// vertical caret move land on the wrong line. Heading lines used to carry a
// top margin, which the height map does not see (it measures the line box):
// every line below a heading sat lower on screen than the map believed, so a
// click on the lower half of a paragraph fell through to the line beneath it.
// The fix draws the spacing with padding, which is inside the box. This holds
// the invariant: for every line, the painted top equals the mapped top.
test("no line drifts from the height map (a click lands on the line clicked)", { skip }, async () => {
  const h = await open({ seed: { settings: { theme: "light", frontMatter: "hidden" } } });
  const drift = await h.page.evaluate(() => {
    const { view } = window.__mdm;
    const doc = view.state.doc;
    const contentTop =
      view.contentDOM.getBoundingClientRect().top + view.documentPadding.top;
    let worst = 0;
    let worstLine = 0;
    for (let i = 1; i <= doc.lines; i++) {
      const line = doc.line(i);
      // The box CodeMirror hit-tests against is the .cm-line element. Its top
      // must match the height map; a margin (outside the box) shifts the
      // element without the map knowing, a padding (inside it) does not.
      let node = view.domAtPos(line.from).node;
      if (node.nodeType !== 1) node = node.parentElement;
      const el = node && node.closest ? node.closest(".cm-line") : null;
      if (!el) continue;
      const mapped = contentTop + view.lineBlockAt(line.from).top;
      const d = Math.abs(el.getBoundingClientRect().top - mapped);
      if (d > worst) {
        worst = d;
        worstLine = i;
      }
    }
    return { worst, worstLine };
  });
  // A pixel or two of rounding is fine; the margin bug drove this past 30.
  assert.ok(
    drift.worst <= 3,
    "line " + drift.worstLine + " drifts " + drift.worst + "px from the map"
  );
  // And a click just right of the end of a heading, and of the first paragraph
  // after it, lands the caret on that very line. The two lines are read off the
  // syntax tree rather than matched by their words: example.mdm is written and
  // rewritten by hand and the wording drifts.
  const numbers = await h.page.evaluate(() => {
    const { view, CM } = window.__mdm;
    const doc = view.state.doc;
    let heading = 0;
    let para = 0;
    CM.syntaxTree(view.state).iterate({
      enter(n) {
        if (!heading) {
          if (/^ATXHeading[1-6]$/.test(n.name)) heading = doc.lineAt(n.from).number;
          return;
        }
        if (!para && n.name === "Paragraph") para = doc.lineAt(n.from).number;
      },
    });
    return [heading, para];
  });
  assert.ok(numbers[0] && numbers[1], "no heading with a paragraph under it: " + numbers);
  for (const number of numbers) {
    await setSelection(h.page, 0);
    await sleep(60);
    const to = await h.page.evaluate((n) => {
      const { view } = window.__mdm;
      const line = view.state.doc.line(n);
      const c = view.coordsAtPos(line.to, -1);
      return { line: n, x: c.right, y: (c.top + c.bottom) / 2 };
    }, number);
    await h.page.mouse.click(to.x + 40, to.y);
    await sleep(80);
    const landed = await h.page.evaluate(
      () => window.__mdm.view.state.doc.lineAt(window.__mdm.view.state.selection.main.head).number
    );
    assert.equal(landed, to.line, "a click near line " + to.line + " missed it");
  }
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The outline is a panel down the left edge (as in the Vditor version, not a
// drop-down): its button leads the bar and toggles the panel, which lists the
// headings, marks the section the caret is in, jumps to the one picked and
// stays open while the document is navigated.
test("the outline panel lists the headings, marks the section and jumps", { skip }, async () => {
  const h = await open({ seed: { settings: { theme: "light", frontMatter: "hidden" } } });
  // The button leads the toolbar.
  assert.equal(
    await h.page.evaluate(() =>
      document.querySelector("#app .mdm-toolbar__item button").getAttribute("data-type")
    ),
    "outline"
  );
  // Hidden until pressed.
  assert.equal(
    await h.page.evaluate(() =>
      getComputedStyle(document.querySelector("#app .mdm-outline")).display
    ),
    "none"
  );
  // The press asks the host and repaints nothing by itself.
  await h.page.click('#app button[data-type="outline"]');
  await sleep(150);
  assert.deepEqual(await setSettingPosts(h.page), [
    { type: "setSetting", key: "outline", value: "shown" },
  ]);
  assert.equal(
    await h.page.evaluate(() =>
      document.getElementById("app").classList.contains("mdm-outline--open")
    ),
    false,
    "the panel opened before the host answered"
  );
  await postSettings(h.page, { outline: "shown", theme: "light", frontMatter: "hidden" });
  await sleep(200);
  const panel = await h.page.evaluate(() => ({
    open: document.getElementById("app").classList.contains("mdm-outline--open"),
    display: getComputedStyle(document.querySelector("#app .mdm-outline")).display,
    width: Math.round(document.querySelector("#app .mdm-outline").getBoundingClientRect().width),
    btnOn: document.querySelector('#app button[data-type="outline"]').classList.contains("mdm-btn--on"),
    rows: Array.from(document.querySelectorAll("#app .mdm-outline__row")).map((r) => r.textContent),
  }));
  assert.equal(panel.open, true);
  assert.equal(panel.display, "block");
  assert.ok(panel.width >= 240, "the panel is a side column, was " + panel.width + "px");
  assert.equal(panel.btnOn, true);
  assert.deepEqual(panel.rows, [
    "From equations to score",
    "From code to scores",
    "From score to sound",
  ]);
  // The caret in the second section marks it.
  await h.page.evaluate(() => {
    const { view } = window.__mdm;
    const at = view.state.doc.toString().indexOf("From code to scores");
    view.dispatch({ selection: { anchor: at + 5 } });
  });
  await sleep(120);
  assert.equal(
    await h.page.evaluate(() =>
      Array.from(document.querySelectorAll("#app .mdm-outline__row")).findIndex((r) =>
        r.className.includes("current")
      )
    ),
    1,
    "the section in view is not marked"
  );
  // A pick does not merely bring the heading into view: it pulls it up to the
  // top of the pane, so the section starts where the eye already is. Read on
  // the middle heading, which has document enough under it to fill the pane:
  // a pane of 2000, since at the page's 0.81 the 2600 the harness opens at
  // left it 23px short of the top (at 1258 down a document that scrolls 1235
  // with the outline open, where at 0.9 it stood at 1402 of 1594).
  await h.page.setViewport({ width: 900, height: 2000 });
  await sleep(200);
  const landing = async (nth) => {
    await h.page.click("#app .mdm-outline__row:nth-child(" + nth + ")");
    await sleep(250);
    return h.page.evaluate(() => {
      const { view } = window.__mdm;
      const head = view.state.selection.main.head;
      const pane = view.scrollDOM;
      const box = pane.getBoundingClientRect();
      return {
        text: view.state.doc.lineAt(head).text,
        top: Math.round(view.coordsAtPos(head).top - box.top),
        bottomed: pane.scrollTop >= pane.scrollHeight - pane.clientHeight - 2,
        open: document.getElementById("app").classList.contains("mdm-outline--open"),
      };
    });
  };
  const middle = await landing(2);
  assert.equal(middle.text, "## From code to scores");
  assert.equal(middle.open, true, "the panel closed after a pick");
  assert.ok(!middle.bottomed, "the pane ran to its end on a heading with room under it");
  assert.ok(
    middle.top >= 0 && middle.top <= 24,
    "the heading landed " + middle.top + "px from the top of the pane, not at it"
  );
  // Picking the last heading jumps there and leaves the panel open. There is
  // not enough document under it to fill the pane, so the scroll clamps: the
  // heading lands as high as it can and the document ends at the bottom edge,
  // which is the whole of what "as high as it can" means here.
  const last = await landing(3);
  assert.equal(last.text, "## From score to sound");
  assert.equal(last.open, true, "the panel closed after a pick");
  assert.ok(
    last.bottomed || (last.top >= 0 && last.top <= 24),
    "the last heading neither reached the top nor ran the pane to its end"
  );
  // A document with no headings shows the empty note.
  await h.page.evaluate(() =>
    window.__mdm.view.dispatch({
      changes: { from: 0, to: window.__mdm.view.state.doc.length, insert: "no headings here\n" },
    })
  );
  await sleep(120);
  assert.equal(
    await h.page.evaluate(() => {
      const e = document.querySelector("#app .mdm-outline__empty");
      return e ? e.textContent : null;
    }),
    "No headings"
  );
  assert.deepEqual(h.errors, []);
  await h.close();
});

// Inline maths shows a live render beside its source while the caret is in it,
// the way the Vditor editor did: with the caret off it, a rendered widget
// replaces the source; with the caret in it the source stays and, once the
// LaTeX compiles, the render appears just after the closing delimiter; while
// it does not compile the source stands alone.
test("inline maths shows a live preview beside the source while editing", { skip }, async () => {
  const h = await open({
    text: "Here is $f_n = n f_1$ inline.\n",
    scores: 0,
    seed: { settings: { frontMatter: "hidden" } },
  });
  await h.page.evaluate(() => window.__mdm.view.focus());
  // Caret off it: a rendered widget, no source, no preview.
  await h.page.evaluate(() => window.__mdm.view.dispatch({ selection: { anchor: 0 } }));
  await sleep(150);
  assert.deepEqual(
    await h.page.evaluate(() => ({
      rendered: document.querySelectorAll("#app .mdm-math:not(.mdm-math--preview)").length,
      src: document.querySelectorAll("#app .mdm-math-src").length,
      preview: document.querySelectorAll("#app .mdm-math--preview").length,
    })),
    { rendered: 1, src: 0, preview: 0 }
  );
  // Caret inside: source shown and a compiled preview after it.
  await h.page.evaluate(() => {
    const at = window.__mdm.view.state.doc.toString().indexOf("f_n") + 1;
    window.__mdm.view.dispatch({ selection: { anchor: at } });
  });
  await sleep(200);
  const on = await h.page.evaluate(() => {
    const prev = document.querySelector("#app .mdm-math--preview");
    return {
      src: !!document.querySelector("#app .mdm-math-src"),
      preview: !!prev,
      katex: prev ? !!prev.querySelector(".katex") : false,
    };
  });
  assert.deepEqual(on, { src: true, preview: true, katex: true });
  // Break the LaTeX: the source stays (marked broken) and the preview goes.
  await h.page.evaluate(() => {
    const at = window.__mdm.view.state.doc.toString().indexOf("f_n") + 1;
    window.__mdm.view.dispatch({ changes: { from: at, insert: "\\zq{" } });
  });
  await sleep(200);
  const broken = await h.page.evaluate(() => ({
    src: !!document.querySelector("#app .mdm-math-src"),
    broken: !!document.querySelector("#app .mdm-math-src.mdm-math--broken"),
    preview: !!document.querySelector("#app .mdm-math--preview"),
  }));
  assert.deepEqual(broken, { src: true, broken: true, preview: false });
  assert.deepEqual(h.errors, []);
  await h.close();
});

// Outside the text column there is no document: the strip of pane either side
// of it is dead, and the pointer says so before a click is made. What made it
// worth spelling out is that CodeMirror listens on its scroller, so the strip
// used to answer a click like any other part of the pane, and not even
// consistently: the box of .cm-content stood 50px out from the text, and over
// a block widget a click inside that invisible edge opened the score's source
// while one a finger's width further out landed on the line after the block.
// The box is now the column itself, so the boundary the pointer changes at and
// the boundary a click stops at are the same one (main.js, style.css).
const MARGINS = [
  "Short line.",
  "",
  "A second paragraph, somewhere quiet for the caret to go back to.",
  "",
  "```python",
  "x = 1",
  "```",
  "",
  "```abc",
  "X:1",
  "K:C",
  "CDEF|",
  "```",
  "",
  "Tail.",
  "",
].join("\n");

// The one thing a click out in the dead margin does: put away whatever is open
// for editing. A caret in a fenced block or in an equation carries its source,
// and the click takes the caret out of it, so the drawing comes back, the way a
// click in the text below it would leave things.
const DISMISS = [
  "A paragraph with $x^2 + y^2$ inside it, and words after the equation.",
  "",
  "$$",
  "e^{i\\pi} + 1 = 0",
  "$$",
  "",
  "```python",
  "x = 1",
  "```",
  "",
  "```abc",
  "X:1",
  "K:C",
  "CDEF|",
  "```",
  "",
  "Tail paragraph.",
  "",
].join("\n");

// The same, ending at the score: there is no line after the block for the
// caret to take, so it goes to the one above instead.
const DISMISS_AT_END = ["Text above.", "", "```abc", "X:1", "K:C", "CDEF|", "```"].join(
  "\n"
);

test("a click outside the text puts away what is open for editing", { skip }, async () => {
  const h = await open({ text: DISMISS, withFrontMatter: false, scores: 1 });
  await h.page.setViewport({ width: 1400, height: 1200 });
  await sleep(400);
  const margin = await h.page.evaluate(() => {
    const c = window.__mdm.view.contentDOM.getBoundingClientRect();
    return { x: c.right + 60, y: c.top + 20 };
  });
  // What is open: the source lines of a score or a display equation, the
  // fences a code block shows only while a caret is in it, and the source of
  // an inline equation.
  const shown = () =>
    h.page.evaluate(() => ({
      source: document.querySelectorAll("#app .cm-line.mdm-src-line").length,
      fences: document.querySelectorAll("#app .cm-line.mdm-fence-line").length,
      inline: document.querySelectorAll("#app .mdm-math-src").length,
    }));
  const cases = [
    { name: "an inline equation", needle: "x^2", open: (v) => v.inline > 0 },
    { name: "a display equation", needle: "e^{i", open: (v) => v.source > 0 },
    { name: "a code block", needle: "x = 1", open: (v) => v.fences > 0 },
    { name: "a score", needle: "CDEF", open: (v) => v.source > 0 },
  ];
  for (const one of cases) {
    const at = await posOf(h.page, one.needle, 1);
    await setSelection(h.page, at);
    await sleep(250);
    const before = await shown();
    assert.ok(one.open(before), one.name + " never opened: " + JSON.stringify(before));
    await h.page.mouse.click(margin.x, margin.y);
    await sleep(250);
    assert.deepEqual(
      await shown(),
      { source: 0, fences: 0, inline: 0 },
      one.name + " stayed open after a click in the margin"
    );
    const head = await h.page.evaluate(
      () => window.__mdm.view.state.selection.main.head
    );
    assert.ok(head !== at, one.name + " left the caret where it was");
  }
  // Not only the margin: the outline, the toolbar and its buttons are outside
  // the text too, and a click on any of them puts the block away before it is
  // answered by whatever it was for.
  const elsewhere = [
    ["the outline panel", "#app .mdm-outline__title"],
    ["a word of the bar whose rows are not about the selection", '#app button[data-type="menu-page"]'],
    ["the toolbar itself", "#app .mdm-toolbar"],
  ];
  await pressOutline(h.page, true);
  for (const [name, selector] of elsewhere) {
    await setSelection(h.page, await posOf(h.page, "CDEF", 1));
    await sleep(250);
    assert.ok((await shown()).source > 0, "the score never opened for " + name);
    const box = await h.page.evaluate((sel) => {
      const r = document.querySelector(sel).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, selector);
    await h.page.mouse.click(box.x, box.y);
    await sleep(250);
    assert.deepEqual(
      await shown(),
      { source: 0, fences: 0, inline: 0 },
      "the score stayed open after a click on " + name
    );
  }
  await pressOutline(h.page, false);

  // Nothing open: the margin does nothing at all, not even move the caret.
  await setSelection(h.page, 2);
  await sleep(150);
  await h.page.mouse.click(margin.x, margin.y);
  await sleep(200);
  assert.equal(
    await h.page.evaluate(() => window.__mdm.view.state.selection.main.head),
    2,
    "the margin moved the caret with nothing open"
  );

  // A block that ends the document has no line after it: the caret takes the
  // one above. Left where the old gutter handler put it, the start of the
  // block's own first line, the block counted as touched and stayed open.
  await update(h.page, DISMISS_AT_END, false, 1);
  await sleep(300);
  const inScore = await posOf(h.page, "CDEF", 1);
  await setSelection(h.page, inScore);
  await sleep(250);
  assert.ok((await shown()).source > 0, "the score at the end never opened");
  await h.page.mouse.click(margin.x, margin.y);
  await sleep(250);
  assert.deepEqual(
    await shown(),
    { source: 0, fences: 0, inline: 0 },
    "a score ending the document stayed open"
  );
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a click that closes a block, or lands on a drawing, keeps the other carets", { skip }, async () => {
  const h = await open({ text: DISMISS, withFrontMatter: false, scores: 1 });
  await h.page.setViewport({ width: 1400, height: 1200 });
  await sleep(400);
  const drawing = () =>
    h.page.evaluate(() => {
      const svg = document.querySelector("#app .mdm-score code.language-abc svg");
      const r = svg.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
  const srcLines = () =>
    h.page.evaluate(
      () => document.querySelectorAll("#app .cm-line.mdm-src-line").length
    );

  // Two carets out in the prose, and the score clicked with the multicursor
  // modifier down: the caret at its source is ADDED. Replacing the selection
  // here, which is what it used to do, wiped both of them.
  const first = await posOf(h.page, "paragraph");
  const tail = await posOf(h.page, "Tail");
  await setSelection(h.page, [{ anchor: first }, { anchor: tail }]);
  await sleep(250);
  const score = await drawing();
  await h.page.keyboard.down("Alt");
  await h.page.mouse.click(score.x, score.y);
  await h.page.keyboard.up("Alt");
  await sleep(250);
  const added = await selectionRanges(h.page);
  assert.equal(added.length, 3, "the drawing swallowed the other carets");
  assert.deepEqual(added[0], [first, first]);
  assert.deepEqual(added[2], [tail, tail]);
  assert.ok((await srcLines()) > 0, "the score never opened at its source");

  // Without the modifier it still replaces them: a plain click means "put the
  // caret here", as it does anywhere else in the document. On the drawing of
  // a score that is shut, so the two carets go back to the prose first: a
  // plain click on one whose source is open puts the source away instead
  // (the test of the second click, below).
  await setSelection(h.page, [{ anchor: first }, { anchor: tail }]);
  await sleep(600); // two clicks in a row on one spot read as a double
  assert.equal(await srcLines(), 0, "the score stayed open with no caret in it");
  const again = await drawing();
  await h.page.mouse.click(again.x, again.y);
  await sleep(250);
  assert.equal((await selectionRanges(h.page)).length, 1);

  // And the click that closes an open block moves the caret that is in it,
  // not the ones that are not: three carets, one of them inside the code
  // block, used to come back as the single caret that left the block.
  const margin = await h.page.evaluate(() => {
    const c = window.__mdm.view.contentDOM.getBoundingClientRect();
    return { x: c.right + 60, y: c.top + 20 };
  });
  const inCode = await posOf(h.page, "x = 1");
  await setSelection(h.page, [
    { anchor: first },
    { anchor: inCode },
    { anchor: tail },
  ]);
  await sleep(250);
  await h.page.mouse.click(margin.x, margin.y);
  await sleep(250);
  const kept = await selectionRanges(h.page);
  assert.equal(kept.length, 3, "the margin swallowed the other carets");
  assert.deepEqual(kept[0], [first, first]);
  assert.deepEqual(kept[2], [tail, tail]);
  assert.notDeepEqual(kept[1], [inCode, inCode], "the caret never left the block");
  assert.equal(
    await h.page.evaluate(
      () => document.querySelectorAll("#app .cm-line.mdm-fence-line").length
    ),
    0,
    "the code block stayed open"
  );

  // The margin took the focus with the click, which is what draws the
  // document with nobody in it; what it did not do is forget the carets.
  assert.equal(
    await h.page.evaluate(() => window.__mdm.view.hasFocus),
    false,
    "the margin left the document focused"
  );

  // All three still edit, once somebody is in the document again.
  await h.page.evaluate(() => window.__mdm.view.focus());
  await sleep(150);
  const before = await docText(h.page);
  await h.page.keyboard.type("Z");
  await sleep(200);
  const after = await docText(h.page);
  assert.equal(
    after.split("Z").length - before.split("Z").length,
    3,
    "typing did not land at every caret"
  );
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The second click on a drawing. The first opens its source; the owner asked
// (2026-10-02) for the next one to put it away again, "the same as a click
// outside the text", for a table, an equation and a score: the hand that
// opened it shuts it. Each block has a screen of prose above and below it,
// so the page has room to hold the drawing where it was clicked, the score
// has a heading straight under it, which is where the caret goes when it
// leaves and whose `##` says whether the document was left to nobody, and
// the table has a formula in a cell, which is part of the table's drawing.
const SECOND_CLICK = (function () {
  const filler = function (tag) {
    const out = [];
    for (let i = 1; i <= 12; i++) {
      out.push("Filler " + tag + " " + i + ", so that the page has somewhere to scroll to.", "");
    }
    return out;
  };
  return []
    .concat(
      filler("a"),
      ["| a | b |", "|---|---|", "| 1 | 2 |", "| $k^2$ | 4 |", ""],
      filler("b"),
      ["$$", "e^{i\\pi} + 1 = 0", "$$", ""],
      filler("c"),
      ["```abc", "X:1", "K:C", "CDEF|", "```", "## Under the score", ""],
      filler("d"),
      ["A paragraph with $x^2 + y^2$ inside it, and words after the equation.", ""],
      filler("e")
    )
    .join("\n");
})();

// What the tests of the second click read: the source lines on show, the
// source of an inline equation, whether anybody is in the document, and the
// marks of a heading, which only a caret in a document that is somebody's
// brings up.
function secondClickRig(h) {
  return {
    state: () =>
      h.page.evaluate(() => ({
        source: document.querySelectorAll("#app .cm-line.mdm-src-line").length,
        inline: document.querySelectorAll("#app .mdm-math-src").length,
        focus: window.__mdm.view.hasFocus,
        marks: Array.from(document.querySelectorAll("#app .cm-line")).some(
          (l) => l.textContent.indexOf("## ") === 0
        ),
      })),
    head: () => h.page.evaluate(() => window.__mdm.view.state.selection.main.head),
    // The middle of a drawing, which has to be in the pane: a press sent to
    // a point under the pane's foot lands on the page and not on the
    // drawing, and reads as a click outside the text.
    box: (sel) =>
      h.page.evaluate((sel) => {
        const r = document.querySelector(sel).getBoundingClientRect();
        const pane = window.__mdm.view.scrollDOM.getBoundingClientRect();
        const at = { x: r.x + r.width / 2, y: r.y + r.height / 2, top: r.top };
        if (at.y <= pane.top || at.y >= pane.bottom) {
          throw new Error(sel + " is off the pane, at " + Math.round(at.y));
        }
        return at;
      }, sel),
    // The block brought to the middle of the pane: CodeMirror draws what is
    // on screen and little else, so a drawing has to be scrolled to before
    // it can be clicked.
    centre: async (needle) => {
      const at = await posOf(h.page, needle);
      await h.page.evaluate((at) => {
        const view = window.__mdm.view;
        view.dispatch({ effects: window.__mdm.CM.EditorView.scrollIntoView(at, { y: "center" }) });
      }, at);
      await sleep(400);
    },
    // The caret in the prose just above the block, and the block centred.
    bring: async function (caret, needle) {
      await setSelection(h.page, await posOf(h.page, caret));
      await this.centre(needle);
    },
    // Two clicks less than half a second apart on one spot read as a double.
    click: async (at, options) => {
      await sleep(600);
      await h.page.mouse.click(at.x, at.y, options || {});
      await sleep(350);
    },
    margin: () =>
      h.page.evaluate(() => {
        const c = window.__mdm.view.contentDOM.getBoundingClientRect();
        const s = window.__mdm.view.scrollDOM.getBoundingClientRect();
        return { x: c.right + 60, y: s.top + 20 };
      }),
  };
}

// The scrollbar is not "outside the text" in that sense. Scrolling is how a
// long table or a long header is read while its source is open, and the
// handle is as good a way down it as the wheel. Measured before this was
// mended (2026-10-04, with the bars drawn): a drag of the handle took the
// carets out of an open table, its three source rows gone, and left the
// focus on the scroller, so what was typed next went nowhere. The owner's
// word the day after: tables, equations and scores are not to be put away
// by scrolling, and all these pieces behave the same unless he says
// otherwise (CLAUDE.md, "One behaviour for every drawn block"). The header's
// source is held to the same in webview-title.test.js.
test("the scrollbar's handle puts nothing away, and the text has the focus back when it is let go", { skip }, async () => {
  const text =
    ["| a | b |", "|---|---|", "| 1 | 2 |", ""].join("\n") +
    "\n" +
    DISMISS +
    "\n" +
    Array.from({ length: 50 }, (_, i) => "Paragraph " + (i + 1) + " of a document long enough to scroll.").join("\n\n") +
    "\n";
  const h = await open({ text: text, withFrontMatter: false, frontMatter: "", scores: 1, height: 600, bars: true });
  const shown = () =>
    h.page.evaluate(() => ({
      table: document.querySelectorAll("#app .cm-line.mdm-table-line").length,
      source: document.querySelectorAll("#app .cm-line.mdm-src-line").length,
      fences: document.querySelectorAll("#app .cm-line.mdm-fence-line").length,
      inline: document.querySelectorAll("#app .mdm-math-src").length,
    }));
  const bar = await h.page.evaluate(() => {
    const s = window.__mdm.view.scrollDOM;
    const box = s.getBoundingClientRect();
    return { wide: s.offsetWidth - s.clientWidth, x: box.right - (s.offsetWidth - s.clientWidth) / 2, y: box.top + 20 };
  });
  assert.ok(bar.wide > 5, "no scrollbar is drawn, so nothing was under test");
  const cases = [
    { name: "a table", needle: "| 1 |", open: (v) => v.table > 0 },
    { name: "an inline equation", needle: "x^2", open: (v) => v.inline > 0 },
    { name: "a display equation", needle: "e^{i", open: (v) => v.source > 0 },
    { name: "a code block", needle: "x = 1", open: (v) => v.fences > 0 },
    { name: "a score", needle: "CDEF", open: (v) => v.source > 0 },
  ];
  for (const one of cases) {
    await h.page.evaluate(() => {
      window.__mdm.view.scrollDOM.scrollTop = 0;
    });
    const at = (await posOf(h.page, one.needle, 1)) + 1;
    await setSelection(h.page, at);
    await h.page.evaluate(() => window.__mdm.view.focus());
    await sleep(250);
    const before = await shown();
    assert.ok(one.open(before), one.name + " never opened: " + JSON.stringify(before));
    // A short drag of the handle: the page moves and the block stays drawn.
    await h.page.mouse.move(bar.x, bar.y);
    await h.page.mouse.down();
    await h.page.mouse.move(bar.x, bar.y + 12, { steps: 3 });
    await sleep(150);
    assert.ok((await h.page.evaluate(() => window.__mdm.view.scrollDOM.scrollTop)) > 20, one.name + ": the handle did not scroll the page");
    await h.page.mouse.up();
    await sleep(250);
    assert.equal(await h.page.evaluate(() => window.__mdm.view.state.selection.main.head), at, one.name + ": the scrollbar moved the caret");
    assert.equal(await h.page.evaluate(() => window.__mdm.view.hasFocus), true, one.name + ": the text was left without the focus");
    await h.page.evaluate(() => {
      window.__mdm.view.scrollDOM.scrollTop = 0;
    });
    await sleep(250);
    assert.deepEqual(await shown(), before, one.name + " was put away by the scrollbar");
    // And what is typed next goes where the caret is.
    await h.page.keyboard.type("Z");
    await sleep(150);
    assert.equal((await docText(h.page)).slice(at, at + 1), "Z", one.name + ": what was typed after the drag went nowhere");
    await h.page.keyboard.press("Backspace");
    await sleep(700);
  }
  // A press on the bar with the document nobody's leaves it nobody's.
  await h.page.evaluate(() => window.__mdm.view.contentDOM.blur());
  await sleep(100);
  await h.page.mouse.move(bar.x, bar.y);
  await h.page.mouse.down();
  await h.page.mouse.move(bar.x, bar.y + 12, { steps: 3 });
  await h.page.mouse.up();
  await sleep(250);
  assert.equal(await h.page.evaluate(() => window.__mdm.view.hasFocus), false, "the scrollbar gave the text a focus it did not have");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a second click on a drawing puts its source away, as a click outside the text does", { skip }, async () => {
  const h = await open({ text: SECOND_CLICK, withFrontMatter: false, scores: 1 });
  await h.page.setViewport({ width: 1400, height: 700 });
  await sleep(400);
  const rig = secondClickRig(h);
  const shut = { source: 0, inline: 0, focus: false, marks: false };
  const cases = [
    { name: "a table", caret: "Filler a 12", needle: "| 1 | 2 |", block: "#app .mdm-table", on: "#app .mdm-table td" },
    { name: "a display equation", caret: "Filler b 12", needle: "e^{i", block: "#app .mdm-math--block", on: "#app .mdm-math--block" },
    { name: "a score", caret: "Filler c 12", needle: "CDEF", block: "#app .mdm-score", on: "#app .mdm-score code.language-abc svg" },
  ];
  for (const one of cases) {
    await rig.bring(one.caret, one.needle);
    assert.equal((await rig.state()).source, 0, one.name + " was open before it was clicked");
    await rig.click(await rig.box(one.on));
    const opened = await rig.state();
    assert.ok(opened.source > 0 && opened.focus, one.name + " did not open on the first click: " + JSON.stringify(opened));

    // The second click, on the drawing that now stands under its source.
    const before = await rig.box(one.block);
    await rig.click(await rig.box(one.on));
    assert.deepEqual(await rig.state(), shut, one.name + " was not put away by the second click");
    const head = await rig.head();
    // Held under the pointer: the source stood above the drawing, and its
    // lines going would have lifted the drawing by their height.
    const after = await rig.box(one.block);
    assert.ok(
      Math.abs(after.top - before.top) <= 2,
      one.name + " moved " + Math.round(after.top - before.top) + "px from under the pointer as its source went"
    );

    // The same as a click outside the text: open again, shut from the
    // margin, and the caret is left where the second click left it.
    await rig.click(await rig.box(one.on));
    assert.ok((await rig.state()).source > 0, one.name + " did not open again");
    await rig.click(await rig.margin());
    assert.deepEqual(await rig.state(), shut, one.name + " was not put away from the margin");
    assert.equal(head, await rig.head(), one.name + ": the second click and the margin leave the caret in different places");
  }

  // An inline equation shows its drawing beside its source while it is
  // edited (the preview), and that is the drawing its second click lands on.
  // The paragraph's, in a line, and not the one in the table's cell, which
  // CodeMirror kept drawn above the pane once the page was set at 0.9 and
  // was the first to match (2026-11-16).
  const inlineEq = "#app .cm-line .mdm-math:not(.mdm-math--block)";
  await rig.bring("Filler d 12", "x^2");
  await rig.click(await rig.box(inlineEq));
  const inline = await rig.state();
  assert.ok(inline.inline > 0 && inline.focus, "the inline equation did not open: " + JSON.stringify(inline));
  await rig.click(await rig.box("#app .mdm-math--preview"));
  assert.deepEqual(await rig.state(), shut, "the inline equation was not put away by a click on its preview");
  const head = await rig.head();
  await rig.click(await rig.box(inlineEq));
  await rig.click(await rig.margin());
  assert.equal(head, await rig.head(), "the preview and the margin leave the caret in different places");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("the click that puts a source away is one plain click, on a drawing that was open when it was pressed", { skip }, async () => {
  const h = await open({ text: SECOND_CLICK, withFrontMatter: false, scores: 1 });
  await h.page.setViewport({ width: 1400, height: 700 });
  await sleep(400);
  const rig = secondClickRig(h);

  // A double click is the gesture that says "edit this" elsewhere, and its
  // second press must not shut what its first one opened. Where the page
  // can hold the line that was clicked, that press lands on the source,
  // which opened under the pointer; where it cannot (a block at the head of
  // the document) it lands on the drawing, open by then. That is the press
  // sent here, on its own: the second of a double, on an open drawing.
  await rig.bring("Filler a 12", "| 1 | 2 |");
  await setSelection(h.page, await posOf(h.page, "1 | 2"));
  await rig.centre("| 1 | 2 |");
  assert.ok((await rig.state()).source > 0, "a caret in the table did not open it");
  const twice = await rig.box("#app .mdm-table td");
  await h.page.mouse.move(twice.x, twice.y);
  await h.page.mouse.down({ clickCount: 2 });
  await h.page.mouse.up({ clickCount: 2 });
  await sleep(350);
  const doubled = await rig.state();
  assert.ok(doubled.source > 0 && doubled.focus, "the second press of a double click put the table away: " + JSON.stringify(doubled));

  // With the multicursor modifier the click adds a caret, as it does on a
  // drawing that is shut. On another cell: a caret added where one stands
  // already is the same caret.
  await sleep(600);
  const cell = await rig.box("#app .mdm-table tbody tr:last-child td");
  await h.page.keyboard.down("Alt");
  await h.page.mouse.click(cell.x, cell.y);
  await h.page.keyboard.up("Alt");
  await sleep(300);
  assert.equal((await selectionRanges(h.page)).length, 2, "Alt+click on an open table added no caret");
  assert.ok((await rig.state()).source > 0, "Alt+click put the table away");

  // The carets that are elsewhere stay where they are, as they do for a
  // click in the margin: the one in the table is the one that comes out.
  const above = await posOf(h.page, "Filler a 12");
  const below = await posOf(h.page, "Filler b 1,");
  await setSelection(h.page, [{ anchor: above }, { anchor: await posOf(h.page, "1 | 2") }, { anchor: below }]);
  await rig.centre("| 1 | 2 |");
  assert.ok((await rig.state()).source > 0, "a caret in the table did not open it");
  await rig.click(await rig.box("#app .mdm-table td"));
  const kept = await selectionRanges(h.page);
  assert.equal(kept.length, 3, "the second click swallowed the other carets");
  assert.deepEqual(kept[0], [above, above]);
  assert.deepEqual(kept[2], [below, below]);
  assert.equal((await rig.state()).source, 0, "the table stayed open with three carets");

  // A press on an open drawing that is dragged off it and let go in the
  // prose is no click on the drawing: nothing is put away, and nothing of
  // it is kept for the next click, which adds its caret with the modifier
  // down and, without it, opens a table drawn shut.
  await rig.centre("| 1 | 2 |");
  await rig.click(await rig.box("#app .mdm-table td"));
  assert.ok((await rig.state()).source > 0, "the table did not open again");
  await rig.centre("| 1 | 2 |");
  await sleep(200);
  const pressed = await rig.box("#app .mdm-table td");
  const released = await coordsAt(h.page, above);
  await h.page.mouse.move(pressed.x, pressed.y);
  await h.page.mouse.down();
  await h.page.mouse.move(released.x, released.y, { steps: 3 });
  await h.page.mouse.up();
  await sleep(300);
  assert.ok((await rig.state()).source > 0, "a press dragged off the drawing put its source away");
  await sleep(600);
  const other = await rig.box("#app .mdm-table tbody tr:last-child td");
  await h.page.keyboard.down("Alt");
  await h.page.mouse.click(other.x, other.y);
  await h.page.keyboard.up("Alt");
  await sleep(300);
  assert.equal((await selectionRanges(h.page)).length, 2, "Alt+click after a press that was dragged off added no caret");
  assert.ok((await rig.state()).source > 0, "Alt+click after a press that was dragged off put the table away");
  await rig.click(await rig.margin());
  assert.equal((await rig.state()).source, 0, "the margin did not put the table away");
  await rig.click(await rig.box("#app .mdm-table td"));
  assert.ok((await rig.state()).source > 0, "a table drawn shut did not open after a press that was dragged off it");

  // A slow click, the button held for longer than the half second a press
  // accounts for a focus that went nowhere (leftByHand): the document is
  // left to nobody all the same, which the heading under the score tells,
  // the caret having gone to it.
  await rig.bring("Filler c 12", "CDEF");
  await rig.click(await rig.box("#app .mdm-score code.language-abc svg"));
  assert.ok((await rig.state()).source > 0, "the score did not open");
  await sleep(600);
  const score = await rig.box("#app .mdm-score code.language-abc svg");
  await h.page.mouse.move(score.x, score.y);
  await h.page.mouse.down();
  await sleep(700);
  // The press is held, so the caret the click will bring out of the block
  // is still in the text while the button is down. Left to the browser the
  // press takes the native selection away, and in a real VS Code window a
  // slow click then found the caret at the head of the document (see
  // handleMouseDown); here the selection gone is all there is to see.
  assert.equal(
    await h.page.evaluate(() => {
      const s = getSelection();
      return !!s.anchorNode && window.__mdm.view.contentDOM.contains(s.anchorNode);
    }),
    true,
    "the press on an open drawing took the native selection out of the text"
  );
  await h.page.mouse.up();
  await sleep(350);
  assert.deepEqual(
    await rig.state(),
    { source: 0, inline: 0, focus: false, marks: false },
    "a slow click did not leave the document as a click outside the text does"
  );
  assert.equal(await rig.head(), await posOf(h.page, "## Under the score"), "the caret is not on the line under the score");

  // Open is what the reader saw when the button went down. A table that is
  // the whole document keeps its caret when the margin is clicked (there is
  // no line to send it to) and is drawn shut, the document being nobody's:
  // the press on it hands the focus back, and by the click the caret reads
  // as a block open again. That click is the first on a shut drawing.
  // Typed over the document and not sent by the host: `update` waits for a
  // line of text, and a table drawn shut leaves none.
  await h.page.evaluate(() => {
    const view = window.__mdm.view;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "| a | b |\n|---|---|\n| 1 | 2 |" } });
  });
  await sleep(300);
  await setSelection(h.page, await posOf(h.page, "1 | 2"));
  await sleep(250);
  assert.ok((await rig.state()).source > 0, "the table that is the document never opened");
  await rig.click(await rig.margin());
  const left = await rig.state();
  assert.deepEqual([left.source, left.focus], [0, false], "the margin did not leave the table drawn shut");
  await rig.click(await rig.box("#app .mdm-table td"));
  const back = await rig.state();
  assert.ok(back.source > 0 && back.focus, "the first click on a table drawn shut did not open it: " + JSON.stringify(back));
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A formula in a cell is drawn as an equation in the prose is, and was taken
// for one: a click on it opened the table with the caret at the table's
// end, where a click on the rest of the cell puts it at the cell (measured
// on 86ad194, 2026-10-03). It is the table's drawing, for the click that
// opens the table and for the one that puts it away.
test("a formula in a table's cell is the table's drawing: a click on it opens the table at the cell, and the next puts it away", { skip }, async () => {
  const h = await open({ text: SECOND_CLICK, withFrontMatter: false, scores: 1 });
  await h.page.setViewport({ width: 1400, height: 700 });
  await sleep(400);
  const rig = secondClickRig(h);
  await rig.bring("Filler a 12", "| 1 | 2 |");
  await rig.click(await rig.box("#app .mdm-table .mdm-math"));
  const opened = await rig.state();
  assert.ok(opened.source > 0 && opened.focus, "the table did not open: " + JSON.stringify(opened));
  assert.deepEqual(
    await selectionRanges(h.page),
    [[await posOf(h.page, "$k^2$"), await posOf(h.page, "$k^2$")]],
    "the caret is not at the cell of the formula that was clicked"
  );
  await rig.click(await rig.box("#app .mdm-table .mdm-math"));
  assert.deepEqual(
    await rig.state(),
    { source: 0, inline: 0, focus: false, marks: false },
    "a click on the formula of an open table did not put the table away"
  );
  assert.deepEqual(h.errors, []);
  await h.close();
});

// Visual mode. What a caret reveals hangs on the selection, and a selection
// outlives the focus: a click on the bare part of the toolbar took the focus
// away and the heading went on showing its `##`, with no caret left in it to
// account for them.
const VISUAL = [
  "## From equations to score",
  "",
  "A paragraph with **bold** and $x^2$ in it.",
  "",
  "$$",
  "e^{i\\pi} + 1 = 0",
  "$$",
  "",
  "```python",
  "x = 1",
  "```",
  "",
  "```abc",
  "X:1",
  "K:C",
  "CDEF|",
  "```",
  "",
  "Tail.",
  "",
].join("\n");

test("a click off the text puts the document in visual mode", { skip }, async () => {
  const h = await open({ text: VISUAL, withFrontMatter: false, scores: 1 });
  await h.page.setViewport({ width: 1400, height: 1200 });
  await sleep(400);

  // The document as it looks from outside: the marks that only show under a
  // caret, and whether a caret is drawn at all.
  const look = () =>
    h.page.evaluate(() => {
      const v = window.__mdm.view;
      const lines = Array.from(document.querySelectorAll("#app .cm-line")).map(
        (l) => l.textContent
      );
      return {
        focus: v.hasFocus,
        head: v.state.selection.main.head,
        heading: lines.some((t) => t.indexOf("## ") === 0),
        bold: lines.some((t) => t.indexOf("**") !== -1),
        fences: document.querySelectorAll("#app .cm-line.mdm-fence-line").length,
        source: document.querySelectorAll("#app .cm-line.mdm-src-line").length,
        inline: document.querySelectorAll("#app .mdm-math-src").length,
        carets: Array.from(document.querySelectorAll("#app .cm-cursor")).filter(
          (c) => getComputedStyle(c).display !== "none"
        ).length,
      };
    });

  const margin = await h.page.evaluate(() => {
    const c = window.__mdm.view.contentDOM.getBoundingClientRect();
    return { x: c.right + 60, y: c.top + 20 };
  });
  // The bare strip of the bar, past the last of its words.
  const bare = await h.page.evaluate(() => {
    const bar = document.querySelector("#app .mdm-toolbar").getBoundingClientRect();
    const word = document.querySelector('#app button[data-type="menu-export"]').getBoundingClientRect();
    return { x: (word.right + bar.right) / 2, y: bar.top + bar.height / 2 };
  });

  // A caret in the heading shows its `##`, the case this was reported from.
  const inHeading = await posOf(h.page, "From equations", 4);
  await setSelection(h.page, inHeading);
  await sleep(250);
  const open1 = await look();
  assert.ok(open1.heading, "the heading never showed its marks");
  assert.equal(open1.carets, 1, "no caret was drawn in the heading");

  await h.page.mouse.click(margin.x, margin.y);
  await sleep(250);
  const away = await look();
  assert.equal(away.focus, false, "the margin left the document focused");
  assert.equal(away.heading, false, "the heading kept its marks with nobody in it");
  assert.equal(away.carets, 0, "a caret was still drawn with nobody in it");
  assert.equal(away.head, inHeading, "the margin moved the caret out of the heading");

  // And back: the same caret, the same marks. Nothing was thrown away.
  const back = await coordsAt(h.page, inHeading);
  await h.page.mouse.click(back.x, back.y);
  await sleep(250);
  const again = await look();
  assert.equal(again.focus, true, "the click back never focused the document");
  assert.ok(again.heading, "the marks never came back");

  // The bare part of the bar is outside the text as much as the margin is.
  const inBold = await posOf(h.page, "bold", 1);
  await setSelection(h.page, inBold);
  await sleep(250);
  assert.ok((await look()).bold, "the bold never showed its marks");
  await h.page.mouse.click(bare.x, bare.y);
  await sleep(250);
  const afterBar = await look();
  assert.equal(afterBar.focus, false, "the bare bar left the document focused");
  assert.equal(afterBar.bold, false, "the bold kept its marks with nobody in it");

  // Leaving the window is not leaving the document. The focus stays on the
  // element while the desktop hands the window over, so an Alt+Tab away and
  // back finds the document exactly as it was left, open block and all.
  for (const one of [
    { name: "an inline equation", needle: "x^2", open: (v) => v.inline > 0 },
    { name: "a display equation", needle: "e^{i", open: (v) => v.source > 0 },
    { name: "a code block", needle: "x = 1", open: (v) => v.fences > 0 },
    { name: "a score", needle: "CDEF", open: (v) => v.source > 0 },
  ]) {
    const at = await posOf(h.page, one.needle, 1);
    await setSelection(h.page, at);
    await sleep(250);
    assert.ok(one.open(await look()), one.name + " never opened");
    const other = await h.browser.newPage();
    await other.bringToFront();
    await sleep(300);
    assert.ok(one.open(await look()), one.name + " was put away with the window gone");
    await other.close();
    await h.page.bringToFront();
    await sleep(300);
    const back2 = await look();
    assert.ok(one.open(back2), one.name + " never came back");
    assert.equal(back2.head, at, one.name + " came back with the caret moved");
  }

  // And the same if the focus is taken off the text as the window goes: a
  // blur nobody in the page asked for is not somebody leaving the document.
  const inScore = await posOf(h.page, "CDEF", 1);
  await setSelection(h.page, inScore);
  await sleep(250);
  assert.ok((await look()).source > 0, "the score never opened");
  await h.page.evaluate(() => document.activeElement.blur());
  await sleep(300);
  const dropped = await look();
  assert.equal(dropped.focus, false, "the blur never landed");
  assert.ok(dropped.source > 0, "a blur nobody asked for put the score away");
  assert.equal(dropped.head, inScore, "a blur nobody asked for moved the caret");

  assert.deepEqual(h.errors, []);
  await h.close();
});

test("the margins beside the text are dead, and the pointer says so", { skip }, async () => {
  const h = await open({ text: MARGINS, withFrontMatter: false, scores: 1 });
  // A wide pane, so there is a real margin beside the 820px column.
  await h.page.setViewport({ width: 1400, height: 1000 });
  await sleep(400);
  // The heights to probe at: a short paragraph line, a line of code, and the
  // score, a block widget with no text of its own.
  const spots = await h.page.evaluate(() => {
    const lines = Array.from(document.querySelectorAll("#app .cm-line"));
    const mid = (el) => {
      const r = el.getBoundingClientRect();
      return (r.top + r.bottom) / 2;
    };
    const para = lines.find((l) => l.textContent === "Short line.");
    // The chrome of a code block (its language tag and copy button) is an
    // inline widget in the first line, so that line's text reads "pythonx = 1".
    const code = lines.find(
      (l) => l.classList.contains("mdm-code-line") && l.textContent.endsWith("x = 1")
    );
    const score = document.querySelector("#app .mdm-score");
    const view = window.__mdm.view;
    const content = view.contentDOM.getBoundingClientRect();
    const column = para.getBoundingClientRect();
    const scroller = view.scrollDOM.getBoundingClientRect();
    return {
      para: mid(para),
      code: mid(code),
      score: mid(score),
      content: { left: content.left, right: content.right },
      column: { left: column.left, right: column.right },
      scroller: { left: scroller.left, right: scroller.right },
      cursorContent: getComputedStyle(view.contentDOM).cursor,
      cursorScroller: getComputedStyle(view.scrollDOM).cursor,
    };
  });
  // One boundary for the two: what the pointer changes at is the edge of the
  // live area, and both are the edge of the text.
  assert.equal(spots.cursorContent, "text", "the text lost its I-beam");
  assert.equal(spots.cursorScroller, "default", "the margin does not show a pointer");
  assert.ok(
    Math.abs(spots.content.left - spots.column.left) < 1 &&
      Math.abs(spots.content.right - spots.column.right) < 1,
    "the live box is not the text column: " +
      JSON.stringify(spots.content) +
      " vs " +
      JSON.stringify(spots.column)
  );

  const caretAfterClick = async (x, y) => {
    await setSelection(h.page, 0);
    await sleep(120);
    await h.page.evaluate(() => document.activeElement.blur());
    await sleep(60);
    await h.page.mouse.click(x, y);
    await sleep(160);
    return h.page.evaluate(() => ({
      head: window.__mdm.view.state.selection.main.head,
      focus: window.__mdm.view.hasFocus,
      src: document.querySelectorAll("#app .mdm-src-line").length,
    }));
  };

  // Inside the column, a hair from its edge: the click lands, so nothing below
  // can pass by everything being dead.
  for (const where of ["para", "code"]) {
    const live = await caretAfterClick(spots.column.right - 8, spots[where]);
    assert.ok(live.head > 0, "a click inside the column did nothing at the " + where);
    assert.equal(live.focus, true, "a click inside the column did not focus the editor");
  }
  const onScore = await caretAfterClick(spots.column.right - 8, spots.score);
  assert.ok(onScore.src > 0, "a click on the score did not open its source");

  // Out in either margin, from a hair past the text to the far edge of the
  // pane: no caret, no focus, and no score opened.
  const outside = [
    spots.column.right + 8,
    spots.column.right + 60,
    spots.scroller.right - 40,
    spots.column.left - 8,
    spots.column.left - 60,
    spots.scroller.left + 15,
  ];
  for (const where of ["para", "code", "score"]) {
    for (const x of outside) {
      const dead = await caretAfterClick(x, spots[where]);
      assert.deepEqual(
        dead,
        { head: 0, focus: false, src: 0 },
        "a click at x=" + Math.round(x) + " beside the " + where + " was answered"
      );
    }
  }
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The outline is as wide as the user drags it. The grip is a strip over the
// panel's edge, a flex item of no width so it takes nothing from the row (a
// child of the panel would be clipped by its own scroll), and what it sets is
// a custom property on #app, in force for as long as the editor is open.
test("the outline panel is as wide as the grip is dragged", { skip }, async () => {
  const h = await open({ seed: { settings: { frontMatter: "hidden" } } });
  await h.page.setViewport({ width: 1200, height: 900 });
  await sleep(300);
  const gripShown = () =>
    h.page.evaluate(
      () => getComputedStyle(document.querySelector("#app .mdm-outline__grip")).display
    );
  const panel = () =>
    h.page.evaluate(() => {
      const r = document.querySelector("#app .mdm-outline").getBoundingClientRect();
      return { width: Math.round(r.width), edge: r.right };
    });
  // Closed, there is nothing to take hold of.
  assert.equal(await gripShown(), "none", "the grip shows with the panel closed");
  await pressOutline(h.page, true, { frontMatter: "hidden" });
  assert.equal(await gripShown(), "block", "the grip did not come with the panel");
  const open250 = await panel();
  assert.ok(
    Math.abs(open250.width - 250) <= 2,
    "the panel did not open at its 250px: " + open250.width
  );
  const drag = async (from, to) => {
    await h.page.mouse.move(from, 400);
    await h.page.mouse.down();
    await h.page.mouse.move(to, 400, { steps: 8 });
    await h.page.mouse.up();
    await sleep(150);
  };
  await drag(open250.edge, open250.edge + 120);
  const wider = await panel();
  assert.ok(
    Math.abs(wider.width - (open250.width + 120)) <= 3,
    "the panel did not follow the grip: " + wider.width
  );
  // Dragged past its floor it stops there, and the editor keeps a column of
  // its own however far the grip is pushed the other way.
  await drag(wider.edge, 10);
  const narrow = await panel();
  // A pixel of slack throughout: the box the test measures carries the
  // panel's border, the width the grip sets does not.
  assert.ok(
    Math.abs(narrow.width - 140) <= 2,
    "the panel went past its floor: " + narrow.width
  );
  await drag(narrow.edge, 1190);
  const widest = await panel();
  assert.ok(
    widest.width <= 1200 - 200 + 2,
    "the panel left the editor no room: " + widest.width
  );
  // Every drop leaves the width with the host, once per gesture and not once
  // per frame, and what it stores is the width the panel came to rest at.
  const stored = (await setSettingPosts(h.page)).filter((m) => m.key === "outlineWidth");
  assert.equal(stored.length, 3, "one write per drag: " + JSON.stringify(stored));
  assert.ok(
    Math.abs(stored[2].value - widest.width) <= 2,
    "the width stored is not the one on screen: " + stored[2].value
  );
  assert.deepEqual(h.errors, []);
  await h.close();
});

// Ctrl+D matches whole words by default, like VS Code: "score" walks the
// standalone occurrences and steps over "scores". The switch in the Edit menu
// turns on substring matching, where "score" also lands inside "scores".
// Regression guard for the toggle the user asked for.
test("the Ctrl+D switch of the Edit menu takes whole-word matching to substring", { skip }, async () => {
  const h = await open({ text: "score and scores and a score here\n", scores: 0, seed: { settings: { frontMatter: "hidden" } } });
  await h.page.evaluate(() => window.__mdm.view.focus());
  const ranges = () => h.page.evaluate(() => window.__mdm.view.state.selection.ranges.map((r) => [r.from, r.to]));
  // Default: whole word. The "score" inside "scores" (10-16) is skipped.
  await h.page.evaluate(() => window.__mdm.view.dispatch({ selection: { anchor: 2 } }));
  await chord(h.page, ["Control"], "d");
  await chord(h.page, ["Control"], "d");
  await chord(h.page, ["Control"], "d");
  assert.deepEqual(await ranges(), [[0, 5], [23, 28]]);
  // The switch is a row, named for what it turns on and ticked while that is
  // on: it was a button whose tip named what the click switched to, with a
  // text for each state. It names the feature and not the chord: the key is
  // one way of reaching a multicursor and the row over it is another.
  const matchRow = async () => {
    const row = await barState(h.page, "mdm-match-substring");
    return { under: row.under, name: row.name, ticked: row.on };
  };
  assert.deepEqual(await matchRow(), { under: "menu-edit", name: "Match inside words", ticked: false });
  // Switched on. The press asks the host (mdm.multicursorMatch) and the row
  // is ticked when the value comes back, the way the rest of the bar works,
  // so the switch is still on when the document is opened again.
  await pressBar(h.page, "mdm-match-substring");
  await sleep(150);
  assert.deepEqual(await setSettingPosts(h.page), [
    { type: "setSetting", key: "multicursorMatch", value: "substring" },
  ]);
  assert.equal((await matchRow()).ticked, false, "ticked before the host answered");
  await postSettings(h.page, { multicursorMatch: "substring", frontMatter: "hidden" });
  await sleep(200);
  await h.page.evaluate(() => window.__mdm.view.focus());
  assert.deepEqual(await matchRow(), { under: "menu-edit", name: "Match inside words", ticked: true });
  // Now the "score" inside "scores" is caught too.
  await h.page.evaluate(() => window.__mdm.view.dispatch({ selection: { anchor: 2 } }));
  await chord(h.page, ["Control"], "d");
  await chord(h.page, ["Control"], "d");
  await chord(h.page, ["Control"], "d");
  assert.deepEqual(await ranges(), [[0, 5], [10, 15], [23, 28]]);
  await h.page.keyboard.type("Q");
  assert.equal(await docText(h.page), "Q and Qs and a Q here\n");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---- The numbers in the margin ----

// The number is an attribute on the line, printed by the stylesheet in the
// margin of the text column, so what the tests read is the attribute (what a
// line is numbered) and the class list (which must not have grown).

test("every line carries its number, and a paragraph that wraps carries one", { skip }, async () => {
  const long =
    "A paragraph long enough to wrap over more than one row of the column, " +
    "which is one line of the document and takes one number for all of it.";
  const h = await open({ text: "Alpha.\n\n" + long + "\n\nOmega.\n", scores: 0 });
  const seen = await h.page.evaluate(() => {
    const lines = [...document.querySelectorAll("#app .cm-content .cm-line")];
    return {
      numbers: lines.map((l) => l.getAttribute("data-mdm-line")),
      classes: lines.map((l) => l.className),
      heights: lines.map((l) => l.getBoundingClientRect().height),
    };
  });
  // Six: the file ends in a newline, so there is a last empty line.
  assert.deepEqual(seen.numbers, ["1", "2", "3", "4", "5", "6"]);
  // The long one really did wrap (a .cm-line is one box however many rows it
  // draws, so what says it wrapped is its height), and it still took one
  // number, at its first row.
  assert.ok(
    seen.heights[2] > seen.heights[0] * 1.5,
    "the paragraph did not wrap: " + seen.heights[2] + " against " + seen.heights[0]
  );
  // The number rides on an attribute; the classes say what the line is and
  // are what the rest of the suite reads.
  assert.deepEqual(seen.classes, [
    "cm-line",
    "cm-line mdm-blank",
    "cm-line",
    "cm-line mdm-blank",
    "cm-line",
    "cm-line mdm-blank",
  ]);
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a drawn block is numbered by its first line, and by every line once a caret opens it", { skip }, async () => {
  const h = await open({ text: MATH, scores: 0 });
  // Every number on screen, in the order they are drawn, marking the ones
  // that ride on the cover over hidden source rather than on a line.
  const numbers = () =>
    h.page.evaluate(() =>
      [...document.querySelectorAll("#app .cm-content [data-mdm-line]")].map(
        (e) =>
          e.getAttribute("data-mdm-line") +
          (e.classList.contains("mdm-blockline") ? "*" : "")
      )
    );
  // Closed: the three lines of the equation are out of the flow and carry no
  // number of their own, and the cover over them says where the block starts.
  // Nothing here special-cases a block: a decoration inside a block
  // replacement is never reached, so the cover is the only thing left to say
  // it.
  assert.deepEqual(await numbers(), ["1", "2", "3*", "6", "7", "8"]);
  await setSelection(h.page, await posOf(h.page, "a^2"));
  assert.deepEqual(await numbers(), ["1", "2", "3", "4", "5", "6", "7", "8"]);
  // And back to the cover when the caret leaves.
  await setSelection(h.page, 0);
  assert.deepEqual(await numbers(), ["1", "2", "3*", "6", "7", "8"]);
  // The numbering follows an edit above it, the cover included: the number is
  // the whole state of the cover, so it is updated in place and the drawing
  // beside it, an engraving in the case of a score, is never rebuilt for it.
  await h.page.keyboard.type("New line.\n");
  assert.deepEqual(await numbers(), ["1", "2", "3", "4*", "7", "8", "9"]);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The bar is grouped by concept, and since 2026-10-13 the concepts are
// words, each over a menu: the owner's pick of variant A of
// design-toolbar.html. Before that it was two rows of buttons (2026-09-19),
// which is where the order inside each menu comes from. Written out in full
// because the order carries decisions that no single control can hold on its
// own.
//
// The bar: the outline leads, because its panel opens down the left edge and
// the button sits on the side the panel appears. Then the words, in the
// order a document is made in: what is done to the text as a whole, the
// marks on words, what a line is, what a document holds beside its words,
// what the page is set in, the music, and last the one that leaves the
// editor. Score stands beside Page, where the owner asked for it; the sheet
// drew it apart at the far end of the row, where the six buttons of the
// music stood for the hours between the two rounds.
//
// The menus: a rule is where a run of rows ends. In Edit, going back and
// forth, the search, the carets (the switch that was the multicursor button
// third among them) and the lines. In Format the marks in the order the bar
// had them, the small caps, superscript and subscript where they came in
// with the words on 2026-09-19 (design-annotation-icons.html), and under a
// rule the two that are not a way of saying a word, the link and the inline
// code, which is last so that it is the one beside the next menu: one marks
// words inside a line and the other makes the line a block. In Paragraph
// the levels, the blocks that have none, and the two ways out of a line.
// In Insert the six that were one menu button, then six buttons, in the
// order a reader meets them, and under a rule the one that is the music's,
// the symbols, with their panel of glyphs for a submenu. In Page the
// outline, and under a rule the theme, which the rest of the look depends
// on, the face, the two that decide how a line meets the right edge, and the
// header. In Score the two switches, of the mode and of the panel that keeps
// its keys at the side; what the keys of the mode do, in three runs each
// under a row of its own, the notes, the bars, and the moving and the
// selecting; the playing; and the three that dress a score, the box, the
// lines inside it and where the box sits.
// And at the end of the row, the reading of the zoom (drawn only while the
// zoom is not 100), a word over the zoom's rows as the Zoom row of the Page
// menu leads to them.
// Under them the row of favorites, a line of its own (webview-favorites.test.js
// holds what is in it; the harness opens with it put away).
const BAR = ["outline", "|", "menu-edit", "menu-format", "menu-paragraph", "menu-insert", "menu-page", "menu-score", "menu-export", "zoom-reading", "favorites"];

const ZOOM_ROWS = ["zoom-in", "zoom-out", "zoom-actual", "|", "zoom-50", "zoom-67", "zoom-75", "zoom-80", "zoom-90", "zoom-100", "zoom-110", "zoom-125", "zoom-150", "zoom-175", "zoom-200", "zoom-250", "zoom-300"];

const MENUS = {
  "menu-edit": [
    "undo",
    "redo",
    "|",
    "find",
    "replace",
    "|",
    "select-next-match",
    "select-all-matches",
    "mdm-match-substring",
    "add-caret-above",
    "add-caret-below",
    "|",
    "move-line-up",
    "move-line-down",
    "delete-line",
  ],
  "menu-format": ["bold", "italic", "strikethrough", "superscript", "subscript", "small-caps", "highlight", "|", "link", "inline-code"],
  "menu-paragraph": [
    ["headings", ["paragraph", "heading-1", "heading-2", "heading-3", "heading-4", "heading-5", "heading-6"]],
    "|",
    "code-block",
    "quarto-block",
    "unordered-list",
    "ordered-list",
    "task-list",
    "quote",
    "|",
    ["alignment", ["align-left", "align-center", "align-right"]],
    ["indent", ["indent-more", "indent-less"]],
    "|",
    "line-break",
    "leave-block",
  ],
  "menu-insert": ["insert-equation", "insert-equation-block", "insert-table", "insert-picture", "insert-footnote", "insert-rule", "|", ["insert-symbol", "glyphs"]],
  "menu-page": [
    "page-outline",
    "page-favorites",
    ["mdm-zoom", ZOOM_ROWS],
    "|",
    ["mdm-theme", ["mdm-theme-0", "mdm-theme-1", "mdm-theme-2", "mdm-theme-3"]],
    ["mdm-text-font", ["font-roman", "font-sans"]],
    "mdm-text-align",
    [
      "mdm-hyphenation",
      ["none", "de", "en", "es", "fr", "it", "nl", "pl", "pt", "ru", "uk"].map((tag) => "mdm-hyphenation-" + tag),
    ],
    "mdm-front-matter",
    "mdm-code",
    "mdm-code-wrap",
  ],
  "menu-score": [
    "mdm-score-navigation",
    "mdm-score-panel",
    "|",
    [
      "score-notes",
      [
        "score-note-1",
        "score-note-2",
        "score-note-3",
        "score-note-4",
        "score-note-5",
        "score-note-6",
        "score-note-7",
        "|",
        "score-rest",
        "score-keys-rest",
        "|",
        "score-keys-sides",
        "score-chord",
        "score-take-out",
        "|",
        "score-dot",
        "score-sharp",
        "score-flat",
        "score-natural",
        "|",
        "score-tie-before",
        "score-tie-after",
      ],
    ],
    ["score-bars", ["score-bar-before", "score-bar-after"]],
    [
      "score-moves",
      [
        "score-keys-across",
        "score-keys-step",
        "score-keys-staff",
        "score-keys-line",
        "|",
        "score-keys-select",
        "score-keys-select-parts",
        "score-select-all",
        "score-copy",
        "score-cut",
        "score-paste",
        "score-let-go",
      ],
    ],
    "|",
    "score-play",
    "mdm-follow",
    "|",
    ["mdm-score-fill", ["mdm-score-none", "mdm-score-paper", "mdm-score-slate", "mdm-score-brass"]],
    "mdm-staff-lines",
    "mdm-score-align",
    "mdm-score-rows",
  ],
  "menu-export": ["# Document", "mdm-export-html", "mdm-export-pdf", "mdm-export-both", "# Audio", "(one file per score)", "mdm-export-midi", "mdm-export-wav"],
  "zoom-reading": ZOOM_ROWS,
};

test("the bar is grouped by what a control is about, and so is the menu under each word", { skip }, async () => {
  const h = await open({});
  const seen = await h.page.evaluate(() => {
    const rows = (panel) =>
      [...panel.children].map((el) =>
        el.classList.contains("mdm-menu__rule")
          ? "|"
          : el.classList.contains("mdm-menu__head")
          ? "# " + el.textContent
          : el.classList.contains("mdm-menu__note")
          ? "(" + el.textContent + ")"
          : el.classList.contains("mdm-menu__group")
          ? [
              el.querySelector(":scope > button").getAttribute("data-type"),
              // The one submenu that is not a list of rows: the music symbols,
              // whose cells are read by a test of their own.
              el.querySelector(":scope > .mdm-menu").classList.contains("mdm-menu--glyphs") ? "glyphs" : rows(el.querySelector(":scope > .mdm-menu")),
            ]
          : el.getAttribute("data-type")
      );
    const bar = [];
    const menus = {};
    for (const el of document.querySelector("#app .mdm-toolbar").children) {
      if (el.classList.contains("mdm-toolbar__sep")) {
        bar.push("|");
        continue;
      }
      if (el.classList.contains("mdm-favorites")) {
        bar.push("favorites");
        continue;
      }
      const button = el.querySelector(":scope > button");
      bar.push(button.getAttribute("data-type"));
      if (button.classList.contains("mdm-word")) menus[button.getAttribute("data-type")] = rows(el.querySelector(":scope > .mdm-menu"));
    }
    return { bar, menus };
  });
  assert.deepEqual(seen.bar, BAR);
  assert.deepEqual(seen.menus, MENUS);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// What each row says: its name, and at its far edge the key it shares with
// the keyboard, written as VS Code writes one on the platform in use. The
// names of the rows that were buttons are the names their tips had; a row
// that is a switch is named for what it turns on, since the tick beside it
// says whether it is on (Justified text, YAML header, Match inside words,
// Favorites, and of the music Follow the playhead, Ink staff lines and
// Scores at the left), where its button's tip named what the press would
// lead to. A row with a glyph wears the one its button wore, and the glyph
// of a family that was one button stands on the first row of the family.
// The levels name Ctrl and the digit on a PC, the keys main gave them on
// 2026-10-03, and Option and Cmd with it on a Mac.
const ROWS = [
  // name, what it says, its key on a PC and on a Mac, whether it has a glyph
  ["undo", "Undo", "Ctrl+Z", "\u2318Z", true],
  ["redo", "Redo", "Ctrl+Y", "\u21e7\u2318Z", true],
  ["find", "Find", "Ctrl+F", "\u2318F", true],
  ["replace", "Replace", "Ctrl+H", "\u2325\u2318F", false],
  ["select-next-match", "Add the next match", "Ctrl+D", "\u2318D", true],
  ["select-all-matches", "Select every match", "Ctrl+Shift+L", "\u21e7\u2318L", false],
  ["mdm-match-substring", "Match inside words", null, null, false],
  ["add-caret-above", "Add a caret above", "Ctrl+Alt+\u2191", "\u2325\u2318\u2191", false],
  ["add-caret-below", "Add a caret below", "Ctrl+Alt+\u2193", "\u2325\u2318\u2193", false],
  ["move-line-up", "Move the line up", "Alt+\u2191", "\u2325\u2191", false],
  ["move-line-down", "Move the line down", "Alt+\u2193", "\u2325\u2193", false],
  ["delete-line", "Delete the line", "Ctrl+Shift+K", "\u21e7\u2318K", false],
  ["bold", "Bold", "Ctrl+B", "\u2318B", true],
  ["italic", "Italic", "Ctrl+I", "\u2318I", true],
  ["strikethrough", "Strikethrough", null, null, true],
  ["superscript", "Superscript", null, null, true],
  ["subscript", "Subscript", null, null, true],
  ["small-caps", "Small caps", null, null, true],
  ["highlight", "Highlight", null, null, true],
  ["link", "Link", "Ctrl+K", "\u2318K", true],
  ["inline-code", "Inline code", "Ctrl+E", "\u2318E", true],
  // The levels, under one row of their own since 2026-12-07.
  ["headings", "Heading", null, null, true],
  ["paragraph", "Paragraph", "Ctrl+0", "\u2325\u23180", false],
  ["heading-1", "Heading 1", "Ctrl+1", "\u2325\u23181", true],
  ["heading-2", "Heading 2", "Ctrl+2", "\u2325\u23182", false],
  ["heading-3", "Heading 3", "Ctrl+3", "\u2325\u23183", false],
  ["heading-4", "Heading 4", "Ctrl+4", "\u2325\u23184", false],
  ["heading-5", "Heading 5", "Ctrl+5", "\u2325\u23185", false],
  ["heading-6", "Heading 6", "Ctrl+6", "\u2325\u23186", false],
  ["code-block", "Code block", "Ctrl+Shift+C", "\u2325\u2318C", true],
  ["quarto-block", "Quarto block", "Ctrl+Shift+Q", "\u2325\u2318Q", true],
  ["unordered-list", "Unordered list", null, null, true],
  ["ordered-list", "Ordered list", null, null, true],
  ["task-list", "Task list", "Ctrl+Shift+T", "\u2325\u2318T", true],
  ["quote", "Quote", null, null, true],
  // Each over its rows.
  ["alignment", "Alignment", null, null, true],
  ["align-left", "Left-aligned text", null, null, true],
  ["align-center", "Centered text", null, null, true],
  ["align-right", "Right-aligned text", null, null, true],
  ["indent", "Indent", null, null, true],
  ["indent-more", "Increase indent", null, null, true],
  ["indent-less", "Decrease indent", null, null, true],
  ["line-break", "Line break", "Shift+Enter", "\u21e7Return", false],
  ["leave-block", "Out of the block", "Ctrl+Enter", "\u2318Return", false],
  ["insert-equation", "Equation", null, null, true],
  ["insert-equation-block", "Equation block", null, null, true],
  ["insert-table", "Table", null, null, true],
  ["insert-picture", "Picture", null, null, true],
  ["insert-footnote", "Footnote", null, null, true],
  ["insert-rule", "Horizontal rule", null, null, true],
  ["insert-symbol", "Music symbol", null, null, true],
  ["page-outline", "Outline", null, null, true],
  ["page-favorites", "Favorites", null, null, false],
  ["mdm-zoom", "Zoom", null, null, true],
  ["mdm-theme", "Theme", null, null, true],
  ["mdm-text-font", "Font", null, null, true],
  ["mdm-text-align", "Justified text", null, null, true],
  ["mdm-hyphenation", "Hyphenation", null, null, true],
  ["mdm-front-matter", "YAML header", null, null, true],
  ["mdm-code", "Show code", null, null, true],
  // VS Code's key for its own word wrap, which is Alt+Z on every platform.
  ["mdm-code-wrap", "Wrap code", "Alt+Z", "\u2325Z", false],
  ["mdm-score-navigation", "Score navigation", null, null, true],
  ["mdm-score-panel", "Side panel", null, null, true],
  ["score-notes", "Notes", null, null, false],
  ["score-bars", "Bars", null, null, false],
  ["score-moves", "Move and select", null, null, false],
  ["score-play", "Play/pause", "Space", "Space", true],
  ["mdm-follow", "Follow the playhead", null, null, true],
  ["mdm-score-fill", "Score fill", null, null, true],
  ["mdm-staff-lines", "Ink staff lines", null, null, true],
  ["mdm-score-align", "Scores at the left", null, null, true],
  ["mdm-score-rows", "Full-width systems", null, null, true],
  ["mdm-export-html", "HTML", null, null, false],
  ["mdm-export-pdf", "PDF", null, null, false],
  ["mdm-export-both", "HTML + PDF", null, null, false],
  ["mdm-export-midi", "MIDI", null, null, false],
  ["mdm-export-wav", "WAV", null, null, false],
  // The zoom's, under the Zoom row of the Page menu and under the reading at
  // the end of the bar: the keys are the ones VS Code zooms its window with,
  // Ctrl++ written as Firefox writes it, the key a keyboard with a + of its
  // own presses.
  ["zoom-in", "Zoom in", "Ctrl++", "\u2318+", false],
  ["zoom-out", "Zoom out", "Ctrl+-", "\u2318-", false],
  ["zoom-actual", "Actual size", "Ctrl+NumPad0", "\u2318NumPad0", false],
].concat([50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300].map((step) => ["zoom-" + step, step + "%", null, null, false]));

test("every row says its name, and the key it shares with the keyboard as the platform writes it", { skip }, async () => {
  for (const [platform, column] of [
    [undefined, 2],
    ["MacIntel", 3],
  ]) {
    const h = await open({ text: "Text.\n", scores: 0, platform });
    const said = [];
    for (const row of ROWS) {
      const s = await barState(h.page, row[0]);
      assert.ok(s && s.kind === "row", row[0] + " is not a row of a menu");
      said.push([row[0], s.name, s.key, s.glyph !== ""]);
    }
    assert.deepEqual(said, ROWS.map((row) => [row[0], row[1], row[column], row[4]]), platform || "a PC");
    // And every row of the menus of the bar is in that list: one added
    // without a line here would be a row nobody decided the name of. The
    // rows under the rows of the Paragraph menu are counted too, which were
    // its own until they went under a row each (2026-12-06 and 2026-12-07).
    const all = await h.page.$$eval(
      "#app .mdm-word + .mdm-menu > .mdm-menu__item, #app .mdm-word + .mdm-menu > .mdm-menu__group > .mdm-menu__item, #app .mdm-word[data-type='menu-paragraph'] + .mdm-menu .mdm-menu__item",
      (els) => [...new Set(els.map((el) => el.getAttribute("data-type")))]
    );
    assert.deepEqual(all.slice().sort(), ROWS.map((row) => row[0]).sort(), platform || "a PC");
    // The glyph of the outline is the one drawing in both places it stands.
    const [button, row] = [await barState(h.page, "outline"), await barState(h.page, "page-outline")];
    assert.ok(button.glyph !== "" && button.glyph === row.glyph, "the outline's row does not wear the outline's glyph");
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// What the keys of the score mode do, under the three rows of the Score menu
// that lead to them: the rows variant A of design-toolbar.html drew there,
// but for the three it marked as what the editor cannot do yet (a metronome,
// a check of the bars and a fill of one with rests). A row with one key is a
// command, and names the key as every row does. A row that shows a pair of
// keys or a run of them is a legend: the pair is written with what its two
// keys share once, the run by its two ends, two runs told apart by a modifier
// as one with the two modifiers either side of a slash, as the name has its two
// halves (Note to the left/right, the owner's ask of 2026-10-14), and it names
// no one key to whoever reads the bar without seeing it. The glyphs are the ones the sheet
// drew.
//
// The names are the owner's where he gave one (2026-10-13, the round after
// the rows were first written), and the others were brought to what his have
// in common: left and right for where a thing goes, a slash between the two
// halves of a pair of keys, and no article at the head of a name.
//
// The score panel shows the same keys, read off the same roster (scoreRoster
// in main.js), on two faces. On Buttons, the commands: a figure, the rest,
// the chord and what takes out as keys of its pad, and the rest as the rows
// they are in the menu; the legends are not there, being a help and no
// buttons. On Keys, every one of them as a line, but the seven figures,
// which are one line there, as the two sides of a tie and of a barline
// are (SM119 holds that face whole). Whatever stands in
// two places says the same in both.
const SCORE_ROWS = [
  // name, what it says, its keys on a PC and on a Mac, whether it has a
  // glyph, and what it is: a command, a key of the panel's pad, or a legend;
  // and the platform it is on where it is one's alone: what takes out with
  // the glyph of the key is Take out on a PC and Take out and move left on
  // a Mac (2026-11-22)
  ["score-note-1", "Whole note", "1", "1", true, "pad"],
  ["score-note-2", "Half note", "2", "2", true, "pad"],
  ["score-note-3", "Quarter note", "3", "3", true, "pad"],
  ["score-note-4", "Eighth note", "4", "4", true, "pad"],
  ["score-note-5", "Sixteenth note", "5", "5", true, "pad"],
  ["score-note-6", "32nd note", "6", "6", true, "pad"],
  ["score-note-7", "64th note", "7", "7", true, "pad"],
  ["score-rest", "Rest", "0", "0", true, "pad"],
  ["score-keys-rest", "Rest of given length", "Shift+1\u20267", "\u21e71\u20267", true, "legend"],
  ["score-keys-sides", "Note to the left/right", "Ctrl/Alt+1\u20267", "\u2303/\u23251\u20267", false, "legend"],
  ["score-chord", "A note more in the chord", "Enter", "Return", true, "pad"],
  ["score-take-out", "Take out", "Delete", null, true, "pad", "pc"],
  ["score-take-back", "Take out and move left", null, "Delete", true, "pad", "mac"],
  ["score-dot", "Dot", ".", ".", true, "pad"],
  ["score-sharp", "Sharp", "Shift+\u2191", "\u21e7\u2191", true, "pad"],
  ["score-flat", "Flat", "Shift+\u2193", "\u21e7\u2193", true, "pad"],
  ["score-natural", "Natural", "Shift+\u2191+\u2193", "\u21e7\u2191\u2193", true, "pad"],
  ["score-tie-before", "Tie to the left", "Ctrl+L", "\u2303L", true, "pad"],
  ["score-tie-after", "Tie to the right", "Alt+L", "\u2325L", true, "pad"],
  ["score-bar-before", "Add bar to the left", "Ctrl+B", "\u2303B", true, "command"],
  ["score-bar-after", "Add bar to the right", "Alt+B", "\u2325B", true, "command"],
  ["score-keys-across", "Move left/right", "\u2190/\u2192", "\u2190/\u2192", false, "legend"],
  ["score-keys-step", "Step up/down", "\u2191/\u2193", "\u2191/\u2193", false, "legend"],
  ["score-keys-staff", "Staff above/below", "Ctrl+\u2191/\u2193", "\u2318\u2191/\u2193", false, "legend"],
  ["score-keys-line", "Line above/below", "Ctrl+Shift+\u2191/\u2193", "\u21e7\u2318\u2191/\u2193", false, "legend"],
  ["score-keys-select", "Select", "Shift+\u2190/\u2192", "\u21e7\u2190/\u2192", false, "legend"],
  ["score-keys-select-parts", "Select in every part", "Ctrl+Shift+\u2190/\u2192", "\u21e7\u2318\u2190/\u2192", false, "legend"],
  ["score-select-all", "Select all scores", "Ctrl+A", "\u2318A", false, "command"],
  ["score-copy", "Copy", "Ctrl+C", "\u2318C", false, "command"],
  ["score-cut", "Cut", "Ctrl+X", "\u2318X", false, "command"],
  ["score-paste", "Paste", "Ctrl+V", "\u2318V", false, "command"],
  ["score-let-go", "Let go", "Escape", "Esc", false, "command"],
];

test("the rows under Notes, Bars and Move and select name the keys of the score mode, a legend its pair or its run, and the score panel says the same", { skip }, async () => {
  for (const [platform, column] of [
    [undefined, 2],
    ["MacIntel", 3],
  ]) {
    const h = await open({ text: "Text.\n", scores: 0, platform });
    const said = [];
    const glyphs = new Map();
    const lines = (await keyLines(h.page)).filter((l) => typeof l !== "string");
    const rows = SCORE_ROWS.filter((row) => !row[6] || row[6] === (platform ? "mac" : "pc"));
    for (const row of rows) {
      const s = await barState(h.page, row[0]);
      assert.ok(s, row[0] + " is not under the Score menu");
      assert.equal(s.under, "menu-score", row[0]);
      assert.equal(s.kind, row[5] === "legend" ? "legend" : "row", row[0]);
      // A legend names no one key: nothing for a screen reader to announce
      // as the shortcut of a control, which it is not. Nor does Natural,
      // whose two arrows held together no shortcut of ARIA can name
      // (keyAria).
      assert.equal(s.keys === null, row[5] === "legend" || row[0] === "score-natural", row[0] + " and aria-keyshortcuts");
      said.push([row[0], s.name, s.key, s.glyph !== ""]);
      if (s.glyph) glyphs.set(row[0], s.glyph);
      // The same thing on the panel's Buttons face: a key of the pad, with
      // its name where the caption reads it and its key under its glyph, or
      // the row again; and no legend.
      const p = await panelState(h.page, row[0]);
      if (row[5] === "legend") assert.equal(p, null, row[0] + " is on the Buttons face of the score panel");
      else {
        assert.ok(p, row[0] + " is not on the score panel");
        assert.equal(p.kind, row[5] === "pad" ? "key" : "row", row[0] + " on the panel");
        assert.deepEqual([p.name, p.key, p.keys, p.glyph], [s.name, s.key, s.keys, s.glyph], row[0] + " does not say on the panel what it says in the menu");
      }
      // And on its Keys face, a line that says the same, but a figure's.
      const line = lines.find((l) => l.line === row[0]);
      // The figures are one line there, and the two sides of a tie and of
      // a barline one line each (SM119 reads those).
      if (/^score-(note|tie|bar)-/.test(row[0])) assert.equal(line, undefined, row[0] + " is a line of its own on the Keys face");
      else {
        assert.ok(line, row[0] + " is not on the Keys face");
        assert.deepEqual([line.name, line.key, line.glyph], [s.name, s.key, s.glyph], row[0] + " does not say on the Keys face what it says in the menu");
      }
    }
    assert.deepEqual(said, rows.map((row) => [row[0], row[1], row[column], row[4]]), platform || "a PC");
    // Every row of the three submenus is in that list, and so is every
    // control of the panel but its three switches (the two at its head and
    // the playhead's), the two words over its faces and the play: the
    // commands of the list, the rows of the menu itself (ROWS), and the
    // words, which are the panel's own.
    const under = await h.page.$$eval(
      '#app .mdm-toolbar [data-type="score-notes"] + .mdm-menu > [data-type], #app .mdm-toolbar [data-type="score-bars"] + .mdm-menu > [data-type], #app .mdm-toolbar [data-type="score-moves"] + .mdm-menu > [data-type]',
      (els) => els.map((el) => el.getAttribute("data-type"))
    );
    assert.deepEqual(under, rows.map((row) => row[0]), platform || "a PC");
    const onPanel = await h.page.$$eval("#app .mdm-score-panel [data-type]", (els) => els.map((el) => el.getAttribute("data-type")));
    assert.deepEqual(
      onPanel.slice().sort(),
      rows.filter((row) => row[5] !== "legend")
        .map((row) => row[0])
        .concat(["mdm-score-navigation", "mdm-score-panel", "score-face-buttons", "score-face-keys", "score-play", "mdm-follow"])
        .sort(),
      platform || "a PC"
    );
    // The two switches at the panel's head are their rows of the menu as
    // buttons, with the glyph each row wears (2026-10-15); the play and the
    // playhead are rows there as here.
    for (const name of ["mdm-score-navigation", "mdm-score-panel", "score-play", "mdm-follow"]) {
      const [s, p] = [await barState(h.page, name), await panelState(h.page, name)];
      const head = name === "mdm-score-navigation" || name === "mdm-score-panel";
      assert.deepEqual([p.kind, p.name, p.key, p.glyph], [head ? "switch" : "row", s.name, s.key, s.glyph], name + " does not say on the panel what it says in the menu");
    }
    // No two of the glyphs are one drawing.
    assert.equal(new Set(glyphs.values()).size, glyphs.size, "two rows of the score's keys wear the same glyph");
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// A legend is read and not pressed. A press on one, which a hand that takes
// it for a row will make, does nothing: the menu it stands in stays up, the
// text is not written into, and the focus does not leave the text, since a
// press on the chrome never takes it.
test("a press on a legend does nothing: its menu stays up, and the focus stays in the text", { skip }, async () => {
  const h = await open({ text: "Some words here.\n", scores: 0 });
  await setSelection(h.page, 5);
  await pressBar(h.page, "score-moves");
  await sleep(120);
  const open_ = () => h.page.$$eval("#app .mdm-toolbar__item--open > button, #app .mdm-menu__group--open > button", (els) => els.map((el) => el.getAttribute("data-type")));
  assert.deepEqual(await open_(), ["menu-score", "score-moves"]);
  const look = await h.page.$eval('#app .mdm-toolbar [data-type="score-keys-staff"]', (el) => {
    const cs = getComputedStyle(el);
    return { tag: el.tagName, cursor: cs.cursor, role: el.getAttribute("role") };
  });
  // No button, and no hand over it.
  assert.deepEqual(look, { tag: "DIV", cursor: "default", role: null });
  await h.page.click('#app .mdm-toolbar [data-type="score-keys-staff"]');
  await sleep(120);
  assert.deepEqual(await open_(), ["menu-score", "score-moves"], "a press on a legend shut its menu");
  assert.equal(await h.page.evaluate(() => window.__mdm.view.hasFocus), true, "a press on a legend took the focus off the text");
  assert.equal(await docText(h.page), "Some words here.\n");
  // Nor does the wash of a row come under the pointer on one, which is
  // standing on it since the press; a row that can be pressed wears it.
  const ground = (name) => h.page.$eval('#app .mdm-toolbar [data-type="' + name + '"]', (el) => getComputedStyle(el).backgroundColor);
  assert.equal(await ground("score-keys-staff"), "rgba(0, 0, 0, 0)", "a legend wears the wash of a row under the pointer");
  await h.page.hover('#app .mdm-toolbar [data-type="mdm-score-panel"]');
  await sleep(80);
  assert.notEqual(await ground("mdm-score-panel"), "rgba(0, 0, 0, 0)", "a row under the pointer wears no wash, so the legend's bare ground says nothing");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---- What the classics do: the round of 2026-09-27 ----
//
// The gestures a Markdown editor is expected to have (Markdown All in One,
// Office Viewer, Typora, VS Code's own editor) that this one lacked: a hard
// line break on Shift+Enter, Tab between the cells of a table, a mark typed
// over a selection wrapping it, an address pasted over words linking them,
// a picture pasted or dropped written beside the document, and Ctrl+H for
// the replace field.

// A paste of the given types and files, dispatched on the text the way the
// browser dispatches one (the G082 test does the same for text alone).
function pasteInto(page, types, files) {
  return page.evaluate(
    (types, files) => {
      const dt = new DataTransfer();
      for (const [type, value] of types) dt.setData(type, value);
      for (const f of files) dt.items.add(new File([new Uint8Array(f.bytes)], f.name, { type: f.type }));
      const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
      window.__mdm.view.contentDOM.dispatchEvent(ev);
    },
    types,
    files || []
  );
}

// The eight bytes every PNG begins with, and one more.
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1];

function picturePosts(page) {
  return page.evaluate(() =>
    window.__posts
      .filter((m) => m.type === "pasteImage")
      .map((m) => ({ id: m.id, name: m.name, mime: m.mime, bytes: Array.from(m.bytes) }))
  );
}

// The host's answer to a paste, as it arrives in the page.
function pictureWritten(page, id, path) {
  return page.evaluate(
    (id, path) => window.postMessage({ type: "pasteImage", id: id, ok: path !== null, path: path }, "*"),
    id,
    path
  );
}

const SHIFT_ENTER = { chord: ["Shift"], key: "Enter" };

test("Shift+Enter writes a hard line break, the next line carrying the container's marks", { skip }, async () => {
  // Pandoc's own form of a hard break, the backslash, and the spaces
  // either side of the caret taken with it.
  let out = await pressOn("A paragraph of words.\n", 14, [SHIFT_ENTER]);
  assert.equal(out.text, "A paragraph of\\\nwords.\n");
  assert.equal(out.head, 16);
  // Inside a nested item the next line is indented to the item's text;
  // inside a quote it carries the `>`.
  out = await pressOn("- an item\n  - nested words\n", 20, [SHIFT_ENTER]);
  assert.equal(out.text, "- an item\n  - nested\\\n    words\n");
  out = await pressOn("> quoted words\n", 8, [SHIFT_ENTER]);
  assert.equal(out.text, "> quoted\\\n> words\n");
  // A selection on one line is replaced by the break.
  out = await pressOn("A b c\n", [{ anchor: 2, head: 3 }], [SHIFT_ENTER]);
  assert.equal(out.text, "A\\\nc\n");
  assert.equal(out.head, 3);
  // In a table cell, where a line cannot break, the `<br>` a cell reads.
  const table = "| a | b |\n|---|---|\n| 1 | 2 |\n";
  out = await pressOn(table, table.indexOf("1") + 1, [SHIFT_ENTER]);
  assert.equal(out.text, "| a | b |\n|---|---|\n| 1<br> | 2 |\n");
  assert.equal(out.head, table.indexOf("1") + 5);
  // Where a break would not be one the key is Enter: a heading, a blank
  // line, the head of an item's text (a new item, as Enter makes one), and
  // a fence, where the newline is CodeMirror's own.
  out = await pressOn("# Title\n\nText.\n", 7, [SHIFT_ENTER]);
  assert.equal(out.text, "# Title\n\n\nText.\n");
  out = await pressOn("One.\n\nTwo.\n", 5, [SHIFT_ENTER]);
  assert.equal(out.text, "One.\n\n\nTwo.\n");
  out = await pressOn("- item\n", 2, [SHIFT_ENTER]);
  assert.ok(!out.text.includes("\\"), out.text);
  out = await pressOn("```js\ncode\n```\n", 10, [SHIFT_ENTER]);
  assert.equal(out.text, "```js\ncode\n\n```\n");
  // Inside code or maths in a line a backslash is no break either (Pandoc
  // prints `co\ de` for one typed into `code`), so the key is Enter there
  // too; just before the opening mark and just past the closing one it
  // breaks the line.
  const enter = async (text, pos) => (await pressOn(text, pos, ["Enter"])).text;
  const code = "A `code span` here.\n";
  out = await pressOn(code, code.indexOf("span"), [SHIFT_ENTER]);
  assert.ok(!out.text.includes("\\"), out.text);
  assert.equal(out.text, await enter(code, code.indexOf("span")));
  const maths = "Then $a+b$ holds.\n";
  out = await pressOn(maths, maths.indexOf("+"), [SHIFT_ENTER]);
  assert.ok(!out.text.includes("\\"), out.text);
  assert.equal(out.text, await enter(maths, maths.indexOf("+")));
  out = await pressOn(code, code.indexOf("`"), [SHIFT_ENTER]);
  assert.equal(out.text, "A\\\n`code span` here.\n");
  out = await pressOn(code, code.indexOf(" here"), [SHIFT_ENTER]);
  assert.equal(out.text, "A `code span`\\\nhere.\n");
});

test("Tab walks the cells of a table, and adds a row after the last", { skip }, async () => {
  const table = "Before.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nAfter.\n";
  const h = await open({ text: table, scores: 0 });
  const one = table.indexOf("1");
  await setSelection(h.page, one);
  await h.page.keyboard.press("Tab");
  // The next cell, its text selected to be typed over.
  assert.deepEqual(await selectionRanges(h.page), [[one + 4, one + 5]]);
  // From the last cell of the last row, a new row as wide as the header,
  // with the caret in its first cell.
  await h.page.keyboard.press("Tab");
  assert.equal(await docText(h.page), "Before.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n|  |  |\n\nAfter.\n");
  const row = one + 8;
  assert.deepEqual(await selectionRanges(h.page), [[row + 2, row + 2]]);
  await h.page.keyboard.type("x");
  assert.equal(await docText(h.page), "Before.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n| x |  |\n\nAfter.\n");
  // Shift+Tab walks back, into the row above at its end, and stops at the
  // first cell of the header.
  await chord(h.page, ["Shift"], "Tab");
  assert.deepEqual(await selectionRanges(h.page), [[one + 4, one + 5]]);
  await chord(h.page, ["Shift"], "Tab");
  assert.deepEqual(await selectionRanges(h.page), [[one, one + 1]]);
  const a = table.indexOf("a");
  await chord(h.page, ["Shift"], "Tab");
  assert.deepEqual(await selectionRanges(h.page), [[a + 4, a + 5]]);
  await chord(h.page, ["Shift"], "Tab");
  assert.deepEqual(await selectionRanges(h.page), [[a, a + 1]]);
  await chord(h.page, ["Shift"], "Tab");
  assert.deepEqual(await selectionRanges(h.page), [[a, a + 1]]);
  // From the header's last cell to the body's first, past the alignment
  // row, and from the alignment row itself to the same cell.
  await setSelection(h.page, a + 4);
  await h.page.keyboard.press("Tab");
  assert.deepEqual(await selectionRanges(h.page), [[one, one + 1]]);
  await setSelection(h.page, table.indexOf("---") + 1);
  await h.page.keyboard.press("Tab");
  assert.deepEqual(await selectionRanges(h.page), [[one, one + 1]]);
  assert.equal(await docText(h.page), "Before.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n| x |  |\n\nAfter.\n", "a tab was typed into the table");
  assert.deepEqual(h.errors, []);
  await h.close();

  // In a quote the `>` marks stand between the rows in the tree, and the
  // new row carries one; in an item the new row is indented to the text.
  const quoted = "> | a | b |\n> |---|---|\n> | 1 | 2 |\n";
  let out = await pressOn(quoted, quoted.indexOf("b"), ["Tab"]);
  assert.deepEqual(out.ranges, [[quoted.indexOf("1"), quoted.indexOf("1") + 1]]);
  out = await pressOn(quoted, quoted.indexOf("2"), ["Tab", { type: "x" }]);
  assert.equal(out.text, "> | a | b |\n> |---|---|\n> | 1 | 2 |\n> | x |  |\n");
  const listed = "- | a | b |\n  |---|---|\n  | 1 | 2 |\n";
  out = await pressOn(listed, listed.indexOf("2"), ["Tab", { type: "x" }]);
  assert.equal(out.text, "- | a | b |\n  |---|---|\n  | 1 | 2 |\n  | x |  |\n");
  // Outside a table Tab is what it was: a tab in the text.
  out = await pressOn("Words here\n", 5, ["Tab"]);
  assert.equal(out.text, "Words\t here\n");
});

test("a mark typed over a selection wraps it, and types over it in code", { skip }, async () => {
  const h = await open({ text: "A paragraph of words.\n", scores: 0 });
  await setSelection(h.page, [{ anchor: 2, head: 11 }]);
  await h.page.keyboard.type("*");
  assert.equal(await docText(h.page), "A *paragraph* of words.\n");
  // The words stay selected, so the next mark goes on outside the first;
  // a bracket closes with its own other half.
  assert.deepEqual(await selectionRanges(h.page), [[3, 12]]);
  await h.page.keyboard.type("(");
  assert.equal(await docText(h.page), "A *(paragraph)* of words.\n");
  await h.page.keyboard.type('"');
  assert.equal(await docText(h.page), 'A *("paragraph")* of words.\n');
  assert.deepEqual(await selectionRanges(h.page), [[5, 14]]);
  // A selection made backwards keeps its direction.
  await setSelection(h.page, [{ anchor: 14, head: 5 }]);
  await h.page.keyboard.type("_");
  assert.equal(await docText(h.page), 'A *("_paragraph_")* of words.\n');
  assert.equal(await h.page.evaluate(() => window.__mdm.view.state.selection.main.anchor), 15);
  // A caret types the character, and two selections are both wrapped.
  await setSelection(h.page, 0);
  await h.page.keyboard.type("*");
  assert.equal(await docText(h.page), '*A *("_paragraph_")* of words.\n');
  await setSelection(h.page, [
    { anchor: 1, head: 2 },
    { anchor: 24, head: 29 },
  ]);
  await h.page.keyboard.type("`");
  assert.equal(await docText(h.page), '*`A` *("_paragraph_")* of `words`.\n');
  assert.deepEqual(h.errors, []);
  await h.close();
  // In a fence and in the header the key types over the selection, as any
  // key does.
  let out = await pressOn("```js\nlet x = 1;\n```\n", [{ anchor: 10, head: 11 }], [{ type: "*" }]);
  assert.equal(out.text, "```js\nlet * = 1;\n```\n");
  out = await pressOn("---\ntitle: t\n---\n\nBody\n", [{ anchor: 11, head: 12 }], [{ type: '"' }]);
  assert.equal(out.text, '---\ntitle: "\n---\n\nBody\n');
  // So inside code, maths or an address in a line, where the mark would go
  // in as a character: `*` over the text of a code span wrote `*` into it,
  // and `$` over maths doubled its dollars (found 2026-09-28). A whole code
  // span inside the selection is wrapped with it.
  out = await pressOn("a `let x` b\n", [{ anchor: 3, head: 8 }], [{ type: "*" }]);
  assert.equal(out.text, "a `*` b\n");
  out = await pressOn("a $x+y$ b\n", [{ anchor: 3, head: 6 }], [{ type: "$" }]);
  assert.equal(out.text, "a $$$ b\n");
  out = await pressOn("a [w](https://x.org) b\n", [{ anchor: 6, head: 11 }], [{ type: "_" }]);
  assert.equal(out.text, "a [w](_://x.org) b\n");
  out = await pressOn("a `let x` b\n", [{ anchor: 2, head: 9 }], [{ type: "*" }]);
  assert.equal(out.text, "a *`let x`* b\n");
});

test("Ctrl+H opens the search row with the replace field focused, and stops at the text", { skip }, async () => {
  const h = await open({ text: "one word here\n", scores: 0 });
  await h.page.evaluate(() => {
    window.__heard = [];
    window.addEventListener("keydown", (e) => {
      if (e.ctrlKey && !/^(Control|Shift|Alt|Meta)$/.test(e.key)) window.__heard.push(e.code);
    });
  });
  const focused = () => h.page.evaluate(() => document.activeElement && document.activeElement.name);
  await setSelection(h.page, [{ anchor: 4, head: 8 }]);
  await chord(h.page, ["Control"], "h");
  await sleep(100);
  assert.ok(await h.page.evaluate(() => !!document.querySelector("#app .mdm-search")), "no search row");
  assert.equal(await focused(), "replace");
  // The find field was seeded from the selection, as Ctrl+F seeds it.
  assert.equal(await h.page.evaluate(() => document.querySelector("#app .mdm-search input[name=search]").value), "word");
  // The workbench never hears the key from the text.
  assert.deepEqual(await h.page.evaluate(() => window.__heard.splice(0)), []);
  // From the find field the same key moves to the replace field.
  await chord(h.page, ["Control"], "f");
  await sleep(50);
  assert.equal(await focused(), "search");
  await chord(h.page, ["Control"], "h");
  await sleep(50);
  assert.equal(await focused(), "replace");
  // Escape closes the row and the text takes the keyboard back.
  await h.page.keyboard.press("Escape");
  await sleep(50);
  assert.ok(await h.page.evaluate(() => !document.querySelector("#app .mdm-search")), "the row stayed open");
  assert.ok(await h.page.evaluate(() => window.__mdm.view.hasFocus));
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("an address pasted over selected words makes them a link", { skip }, async () => {
  const h = await open({ text: "See the standard and the site.\n", scores: 0 });
  await setSelection(h.page, [{ anchor: 8, head: 16 }]);
  // A trailing line ending, which a browser may put after a copied address.
  await pasteInto(h.page, [["text/plain", "https://abcnotation.com/\n"]]);
  await sleep(100);
  assert.equal(await docText(h.page), "See the [standard](https://abcnotation.com/) and the site.\n");
  assert.deepEqual(await selectionRanges(h.page), [[44, 44]]);
  // Over two selections at once, both are linked; `www.` is an address
  // too, written with the scheme the page needs to follow it.
  await setSelection(h.page, [
    { anchor: 4, head: 7 },
    { anchor: 53, head: 57 },
  ]);
  await pasteInto(h.page, [["text/plain", "www.example.org/page"]]);
  await sleep(100);
  assert.equal(
    await docText(h.page),
    "See [the](https://www.example.org/page) [standard](https://abcnotation.com/) and the [site](https://www.example.org/page).\n"
  );
  // Pasted as text as ever: with nothing selected, over an address, and
  // inside a link already.
  const before = await docText(h.page);
  await setSelection(h.page, 0);
  await pasteInto(h.page, [["text/plain", "https://example.org/"]]);
  await sleep(100);
  assert.equal(await docText(h.page), "https://example.org/" + before);
  await setSelection(h.page, [{ anchor: 0, head: 20 }]);
  await pasteInto(h.page, [["text/plain", "https://other.org/"]]);
  await sleep(100);
  assert.equal(await docText(h.page), "https://other.org/" + before);
  const inLink = (await docText(h.page)).indexOf("standard");
  await setSelection(h.page, [{ anchor: inLink, head: inLink + 8 }]);
  await pasteInto(h.page, [["text/plain", "https://other.org/"]]);
  await sleep(100);
  assert.equal((await docText(h.page)).slice(inLink - 1, inLink + 19), "[https://other.org/]");
  assert.deepEqual(h.errors, []);
  await h.close();
  // Words with a bracket in them, half a mark, a code span and a picture
  // are pasted over; a whole mark inside the selection is linked with it,
  // and text that is not an address alone is text.
  const cases = [
    ["a [b] c\n", 2, 5, "a https://x.org/ c\n"],
    ["**bold** words\n", 4, 14, "**bohttps://x.org/\n"],
    ["a `code` b\n", 3, 7, "a `https://x.org/` b\n"],
    ["a ![pic](p.png) b\n", 4, 7, "a ![https://x.org/](p.png) b\n"],
    ["see **bold** words\n", 4, 18, "see [**bold** words](https://x.org/)\n"],
    ["a b\n", 0, 1, "see https://x.org/ b\n"],
  ];
  for (const [text, from, to, want] of cases) {
    const h2 = await open({ text, scores: 0 });
    await setSelection(h2.page, [{ anchor: from, head: to }]);
    await pasteInto(h2.page, [["text/plain", want.startsWith("see https") ? "see https://x.org/" : "https://x.org/"]]);
    await sleep(100);
    assert.equal(await docText(h2.page), want);
    assert.deepEqual(h2.errors, []);
    await h2.close();
  }
});

test("a field of a tune or a drive pasted over words is text, and Ctrl+K takes it for the label", { skip }, async () => {
  // One letter before a colon is no scheme (CommonMark 6.5 wants two to
  // 32): `K:G`, `M:6/8` and `X:1` are fields of a tune and `C:\` a drive,
  // and each made the words it was pasted over a link to it (found
  // 2026-09-28).
  for (const field of ["K:G", "M:6/8", "X:1", "C:\\Music\\tune.mdm"]) {
    const h = await open({ text: "the key here\n", scores: 0 });
    await setSelection(h.page, [{ anchor: 4, head: 7 }]);
    await pasteInto(h.page, [["text/plain", field]]);
    await sleep(100);
    assert.equal(await docText(h.page), "the " + field + " here\n");
    assert.deepEqual(h.errors, []);
    await h.close();
  }
  // A scheme of two letters is an address still.
  const h = await open({ text: "write to me\n", scores: 0 });
  await setSelection(h.page, [{ anchor: 9, head: 11 }]);
  await pasteInto(h.page, [["text/plain", "tel:5550100"]]);
  await sleep(100);
  assert.equal(await docText(h.page), "write to [me](tel:5550100)\n");
  assert.deepEqual(h.errors, []);
  await h.close();
  // Ctrl+K, whose rule the paste shares: a field selected is the label, the
  // caret where the address goes, where an address selected is the address.
  let out = await pressOn("see X:1 here\n", [{ anchor: 4, head: 7 }], [K]);
  assert.equal(out.text, "see [X:1]() here\n");
  out = await pressOn("see tel:5550100 here\n", [{ anchor: 4, head: 15 }], [K]);
  assert.equal(out.text, "see [](tel:5550100) here\n");
});

test("a picture pasted goes to the host, and comes back as a picture at the caret", { skip }, async () => {
  const h = await open({ text: "See the chart here.\n", scores: 0 });
  await setSelection(h.page, [{ anchor: 8, head: 13 }]);
  await pasteInto(h.page, [], [
    { name: "chart.png", type: "image/png", bytes: PNG },
    { name: "chart 2.png", type: "image/png", bytes: PNG },
  ]);
  await sleep(200);
  // The bytes, the name and the kind, one message per picture and in order;
  // the text is untouched until the host answers.
  assert.deepEqual(await picturePosts(h.page), [
    { id: "picture-1", name: "chart.png", mime: "image/png", bytes: PNG },
    { id: "picture-2", name: "chart 2.png", mime: "image/png", bytes: PNG },
  ]);
  assert.equal(await docText(h.page), "See the chart here.\n");
  // The first written: the selected words are its label, and since another
  // follows it takes a line of its own; the last leaves the caret in its
  // label, to type the caption into.
  await pictureWritten(h.page, "picture-1", "doc-images/chart.png");
  await sleep(100);
  assert.equal(await docText(h.page), "See the ![chart](doc-images/chart.png)\n here.\n");
  await pictureWritten(h.page, "picture-2", "doc-images/chart%202.png");
  await sleep(100);
  assert.equal(await docText(h.page), "See the ![chart](doc-images/chart.png)\n![](doc-images/chart%202.png) here.\n");
  assert.deepEqual(await selectionRanges(h.page), [[41, 41]]);
  // An answer nobody asked for, and a refusal, change nothing.
  await pictureWritten(h.page, "picture-9", "x.png");
  await pictureWritten(h.page, "picture-2", "again.png");
  await sleep(100);
  assert.equal(await docText(h.page), "See the ![chart](doc-images/chart.png)\n![](doc-images/chart%202.png) here.\n");
  // The edit reached the host as any edit does.
  const sent = await lastEdit(h.page);
  assert.ok(sent.includes("![](doc-images/chart%202.png)"), sent);
  assert.deepEqual(h.errors, []);
  await h.close();

  // Text on the clipboard beside a picture is pasted as text: a
  // spreadsheet copies a picture of its cells with them. A file of another
  // kind is nothing to the editor, and the selection stays as it was
  // (G082).
  const h2 = await open({ text: "Cells here.\n", scores: 0 });
  await setSelection(h2.page, [{ anchor: 0, head: 5 }]);
  await pasteInto(h2.page, [["text/plain", "1\t2"]], [{ name: "image.png", type: "image/png", bytes: PNG }]);
  await sleep(100);
  assert.equal(await docText(h2.page), "1\t2 here.\n");
  assert.deepEqual(await picturePosts(h2.page), []);
  await setSelection(h2.page, [{ anchor: 0, head: 3 }]);
  await pasteInto(h2.page, [], [{ name: "notes.pdf", type: "application/pdf", bytes: [37, 80, 68, 70] }]);
  await sleep(100);
  assert.equal(await docText(h2.page), "1\t2 here.\n");
  assert.deepEqual(await selectionRanges(h2.page), [[0, 3]]);
  assert.deepEqual(await picturePosts(h2.page), []);
  assert.deepEqual(h2.errors, []);
  await h2.close();
});

test("a picture dropped on the text lands where it was let go", { skip }, async () => {
  const h = await open({ text: "Drop on this line.\n\nNot here.\n", scores: 0 });
  await setSelection(h.page, 25);
  const at = await coordsAt(h.page, 8);
  await h.page.evaluate(
    (png, at) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(png)], "dropped.png", { type: "image/png" }));
      const ev = new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: at.x, clientY: at.y });
      window.__mdm.view.contentDOM.dispatchEvent(ev);
    },
    PNG,
    at
  );
  await sleep(200);
  assert.deepEqual(
    (await picturePosts(h.page)).map((m) => [m.id, m.name]),
    [["picture-1", "dropped.png"]]
  );
  assert.deepEqual(await selectionRanges(h.page), [[8, 8]]);
  await pictureWritten(h.page, "picture-1", "doc-images/dropped.png");
  await sleep(100);
  assert.equal(await docText(h.page), "Drop on ![](doc-images/dropped.png)this line.\n\nNot here.\n");
  assert.deepEqual(await selectionRanges(h.page), [[10, 10]]);
  assert.deepEqual(h.errors, []);
  await h.close();
});
