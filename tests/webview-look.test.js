// The look and the settings of the webview (vscode-mdm/media/main.js +
// style.css), driven in a real browser through tests/webview/helpers.js: the
// YAML header, the spacing of the blocks, the toolbar buttons and their menus,
// the two grounds, the syntax palette, the scores and the copy button.
//
// The editor is CodeMirror 6: the text in it is the file text, the blocks
// render as widgets under their source lines, and what shows where depends on
// where the carets are (a caret inside a block reveals its source). The tests
// move the carets with the helpers and read the DOM the decorations build.
// Run with: node --test --test-concurrency=1 webview-look.test.js

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { toEditor, fromEditor, frontMatter } = require("../vscode-mdm/transforms.js");

// The page at the zoom's 100, as a factor of the lengths the sheet names
// (PAGE_AT in vscode-mdm/media/main.js), and a level of a frame at it, which
// is a whole number of pixels: a quote's 17 with its bar of 3, and a list's
// 1.5em (--mdm-frame-step, --mdm-frame-bar and --mdm-list-step in style.css).
const PAGE = 0.81;
const STEP = Math.round(17 * PAGE);
const BAR = Math.round(3 * PAGE);
const LEVEL = Math.round(1.5 * 16 * PAGE);
const {
  EXAMPLE,
  open,
  update,
  lastEdit,
  skip,
  docText,
  posOf,
  setSelection,
  caretInBlock,
  caretInScore,
  selectionRanges,
  lineAt,
  settingsMessage,
  postSettings,
  setSettingPosts,
  paintedAt,
  inkPoints,
  LEDGER_FIXTURE,
  pressPanel,
  panelState,
  pressBar,
  barState,
} = require("./webview/helpers.js");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- The memory of the buttons ----------

// Every control of the bar that holds a state stores it as an mdm.* setting,
// so a document opens showing what it was closed with. The three that used to
// live in the page alone (the outline, its width and the Ctrl+D toggle) are the
// ones checked here: the editor is opened on a seeded settings object, which is
// what the host interpolates into the page, and nothing is clicked.
test("the outline and the Ctrl+D toggle come back as they were left", { skip }, async () => {
  const h = await open({
    seed: {
      settings: {
        frontMatter: "hidden",
        outline: "shown",
        outlineWidth: 320,
        multicursorMatch: "substring",
      },
    },
    text: "score and scores and a score here\n",
    scores: 0,
  });
  const panel = await h.page.evaluate(() => {
    const el = document.querySelector("#app .mdm-outline");
    return {
      open: document.getElementById("app").classList.contains("mdm-outline--open"),
      display: getComputedStyle(el).display,
      width: Math.round(el.getBoundingClientRect().width),
      lit: document
        .querySelector('#app button[data-type="outline"]')
        .classList.contains("mdm-btn--on"),
    };
  });
  assert.equal(panel.open, true, "the outline came back shut");
  assert.equal(panel.display, "block");
  assert.equal(panel.lit, true, "the button did not come back lit");
  // A pixel of slack: the box measured carries the panel's border, the width
  // the setting names does not.
  assert.ok(
    Math.abs(panel.width - 320) <= 2,
    "the panel came back at another width: " + panel.width
  );
  // The switch of Ctrl+D is ticked in the Edit menu, and Ctrl+D matches
  // inside words with nothing clicked: the setting is applied and not merely
  // painted. The outline's row in the Page menu is ticked with its button
  // lit, being the same switch in a second place.
  const rows = [await barState(h.page, "mdm-match-substring"), await barState(h.page, "page-outline")];
  assert.deepEqual(
    rows.map((row) => [row.under, row.name, row.on]),
    [
      ["menu-edit", "Match inside words", true],
      ["menu-page", "Outline", true],
    ]
  );
  await h.page.evaluate(() => {
    window.__mdm.view.focus();
    window.__mdm.view.dispatch({ selection: { anchor: 2 } });
  });
  for (let i = 0; i < 3; i++) {
    await h.page.keyboard.down("Control");
    await h.page.keyboard.press("d");
    await h.page.keyboard.up("Control");
  }
  assert.deepEqual(
    await h.page.evaluate(() =>
      window.__mdm.view.state.selection.ranges.map((r) => [r.from, r.to])
    ),
    [[0, 5], [10, 15], [23, 28]],
    "Ctrl+D matched whole words with the setting on substring"
  );
  // Pressing the panel's button asks for the other side of the setting.
  await h.page.click('#app button[data-type="outline"]');
  await sleep(150);
  assert.deepEqual(await setSettingPosts(h.page), [
    { type: "setSetting", key: "outline", value: "hidden" },
  ]);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A width dragged out on a wide window would swallow a narrow pane, so what is
// applied is the setting or the room there is, whichever is less. The setting
// itself is left alone: the panel goes back to its full width as soon as there
// is room for it again.
test("an outline wider than the pane is narrowed to fit, and grows back", { skip }, async () => {
  const h = await open({
    seed: { settings: { frontMatter: "hidden", outline: "shown", outlineWidth: 700 } },
    text: "# One\n\nText.\n",
    scores: 0,
  });
  const width = () =>
    h.page.evaluate(() =>
      Math.round(document.querySelector("#app .mdm-outline").getBoundingClientRect().width)
    );
  await h.page.setViewport({ width: 600, height: 900 });
  await sleep(300);
  const squeezed = await width();
  assert.ok(
    squeezed <= 600 - 200 + 2 && squeezed >= 140,
    "the panel left the editor no room: " + squeezed
  );
  assert.deepEqual(
    await setSettingPosts(h.page),
    [],
    "the fit was written back as if the user had asked for it"
  );
  await h.page.setViewport({ width: 1200, height: 900 });
  await sleep(300);
  assert.ok(
    Math.abs((await width()) - 700) <= 2,
    "the panel did not go back to the width it was left at: " + (await width())
  );
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The panel is a flex sibling of the text, so opening or closing it moves the
// whole column sideways without touching a line of the document. CodeMirror
// draws the caret as a box of its own, placed from coordinates measured
// against the geometry that was there before, and left to itself it does not
// measure again until its resize observer notices, four painted frames later:
// for those four the caret stands where the column used to be, which coming
// back from an open panel is out in the dead margin, well left of the number
// of its line.
//
// What is read is the gap between the caret and the left edge of its own
// line, which is the one thing the panel must not move, sampled at the end of
// every frame: a timeout queued from inside a requestAnimationFrame runs after
// every animation callback of that frame, so what it reads is what the frame
// is painted with rather than the state halfway through its callbacks.
// What moves the column is a setting come back from the host (`post`, the
// message) or a control of the page pressed (`press`, its selector). A caret
// that is not drawn, the text being without the focus, is read as null.
async function caretGapPerFrame(page, act) {
  await page.evaluate((act) => {
    window.__gaps = [];
    const heading = () =>
      [...document.querySelectorAll("#app .cm-line")].find((l) =>
        l.textContent.includes("From equations to score")
      );
    let n = 0;
    const tick = () => {
      setTimeout(() => {
        const caret =
          document.querySelector("#app .cm-cursor-primary") ||
          document.querySelector("#app .cm-cursor");
        const line = heading();
        const drawn = caret && line && caret.getClientRects().length && getComputedStyle(caret).visibility !== "hidden";
        window.__gaps.push(
          drawn
            ? Math.round(
                caret.getBoundingClientRect().left - line.getBoundingClientRect().left
              )
            : null
        );
      }, 0);
      if (++n < 20) requestAnimationFrame(tick);
    };
    if (act.press) document.querySelector(act.press).click();
    else window.postMessage(act.post, "*");
    requestAnimationFrame(tick);
  }, act);
  await sleep(900);
  return page.evaluate(() => window.__gaps);
}

// The same gap read once: null while no caret is drawn, which is how the
// text stands under the score mode.
function caretGap(page) {
  return page.evaluate(() => {
    const caret = document.querySelector("#app .cm-cursor-primary");
    const line = [...document.querySelectorAll("#app .cm-line")].find((l) =>
      l.textContent.includes("From equations to score")
    );
    if (!caret || !line || !caret.getClientRects().length || getComputedStyle(caret).visibility === "hidden") return null;
    return Math.round(caret.getBoundingClientRect().left - line.getBoundingClientRect().left);
  });
}

test("the caret keeps its place in the line while the outline opens and shuts", { skip }, async () => {
  // Wide enough that the text column is at its full 820px with the panel open
  // and shut alike: what the panel changes is then the position of the column
  // and nothing else, which is the case CodeMirror is slowest to notice.
  const h = await open({ seed: { settings: { outline: "hidden", theme: "light" } } });
  await h.page.setViewport({ width: 1400, height: 1200 });
  await sleep(600);
  await setSelection(h.page, await posOf(h.page, "From equations to score"));
  await sleep(300);

  const rest = await caretGap(h.page);
  assert.ok(rest > 0, "the caret is not drawn inside its line to begin with");

  for (const [what, settings] of [
    ["the outline opens", { outline: "shown" }],
    ["the outline shuts", { outline: "hidden" }],
  ]) {
    const moved = await h.page.$eval("#app .cm-content", (c) => c.getBoundingClientRect().left);
    const frames = await caretGapPerFrame(h.page, { post: settingsMessage(settings) });
    assert.notEqual(await h.page.$eval("#app .cm-content", (c) => c.getBoundingClientRect().left), moved, "the column did not move as " + what + ", so this reads nothing");
    const strayed = frames.filter((g) => g !== rest);
    assert.deepEqual(strayed, [], "the caret left its place in the line while " + what + ": " + JSON.stringify(frames.slice(0, 8)));
    assert.equal(await caretGap(h.page), rest, "the caret did not come back to its place");
  }
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The score panel is the outline's twin down the other edge and moves the
// column the same way, but under the score mode alone (it is up while it is
// asked for and the mode is on), and there the text holds no caret for the
// move to leave behind. The caret meets the move on the way out: the mode
// gives it back to the text in the breath the panel goes in, so the first
// frame that draws it has a column that has just moved under it. It is in its
// line from that frame on, and asking the panel for or not out of the mode
// moves nothing.
test("the caret comes back to its place in the line as the score mode is left and the score panel goes with it", { skip }, async () => {
  const h = await open({ seed: { settings: { outline: "hidden", theme: "light" } } });
  await h.page.setViewport({ width: 1400, height: 1200 });
  await sleep(600);
  await setSelection(h.page, await posOf(h.page, "From equations to score"));
  await sleep(300);
  const rest = await caretGap(h.page);
  assert.ok(rest > 0, "the caret is not drawn inside its line to begin with");
  const column = () => h.page.$eval("#app .cm-content", (c) => c.getBoundingClientRect().left);
  const out = await column();

  // Asked for out of the mode: nothing comes up, and nothing moves.
  const asked = await caretGapPerFrame(h.page, { post: settingsMessage({ outline: "hidden", theme: "light", scorePanel: "shown" }) });
  assert.equal(await column(), out, "the column moved as the panel was asked for out of the mode");
  assert.deepEqual(asked.filter((g) => g !== rest), [], "the caret left its place in the line as the panel was asked for out of the mode");

  await pressBar(h.page, "mdm-score-navigation");
  await sleep(400);
  assert.notEqual(await column(), out, "the column did not move as the mode brought the panel up, so this reads nothing");
  assert.equal(await caretGap(h.page), null, "the text holds a caret under the score mode");

  const frames = await caretGapPerFrame(h.page, { press: '#app .mdm-score-panel [data-type="mdm-score-navigation"]' });
  assert.equal(await column(), out, "the column did not come back as the mode was left");
  const drawn = frames.filter((g) => g !== null);
  assert.ok(drawn.length > 0, "the caret was not given back to the text: " + JSON.stringify(frames));
  assert.deepEqual(drawn.filter((g) => g !== rest), [], "the caret was drawn out of its place in the line as the panel went: " + JSON.stringify(frames));
  assert.equal(await caretGap(h.page), rest, "the caret did not come back to its place");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---------- The YAML header ----------

test("typing inside the header keeps the caret and the text", { skip }, async () => {
  const h = await open({});
  // The header is the first lines of the text, painted as YAML; the caret
  // goes after the author's name and the typing is ordinary typing.
  const at = await posOf(h.page, "alpelito7", "alpelito7".length);
  assert.ok(at > 0, "the author line is not in the editor");
  await setSelection(h.page, at);
  await h.page.keyboard.type("ZZ");
  await sleep(900);
  const out = {
    ranges: await selectionRanges(h.page),
    text: await docText(h.page),
    line: await lineAt(h.page, at),
    sent: await h.page.evaluate(
      () => (window.__posts.filter((m) => m.type === "edit").pop() || {}).text
    ),
  };
  assert.deepEqual(out.ranges, [[at + 2, at + 2]]);
  assert.match(out.text, /author: alpelito7ZZ/);
  // The line is still the painted header (the YAML line class), with the
  // typed text in it.
  assert.match(out.line.className, /mdm-fm-line/);
  assert.match(out.line.text, /author: alpelito7ZZ/);
  assert.equal(
    fromEditor(out.sent, EXAMPLE, true),
    EXAMPLE.replace("author: alpelito7", "author: alpelito7ZZ")
  );
  await h.close();
});

// ---------- Spacing ----------

// A paragraph on each side of every kind of block, which is what this test
// measures. It used to read example.mdm, and the pairs it needs come and go as
// that document is rewritten: the run that caught this had no code block with a
// paragraph under it at all.
const SPACING = `---
title: "t"
---

One.

Two paragraphs in a row, which is the gap everything else is measured against.

\`\`\`python
x = 1
\`\`\`

Two.

$$
y = x
$$

Three.

\`\`\`abc
X:1
K:C
CDEF|
\`\`\`

Four.

\`\`\`abc
X:2
K:C
GABc|
\`\`\`

Five.

\`\`\`abc
X:3
K:C
cdef|
\`\`\`

Six.
`;

// The gap between consecutive blocks, keyed by their kinds, from the children
// of .cm-content: a blank line is the Markdown gap itself and separates the
// blocks, the zero-height placeholder of a hidden fence or source is skipped,
// and the lines of one card (code, header) are one block. The gap is from
// the bottom of the last element of a block to the top of the first of the
// next, which for two paragraphs is the height of the blank line between.
function blockGaps(page) {
  return page.evaluate(() => {
    const kids = Array.from(document.querySelector("#app .cm-content").children);
    const kindOf = (el) => {
      if (el.classList.contains("mdm-math--block")) return "math";
      if (el.classList.contains("mdm-score")) return "score";
      if (!el.classList.contains("cm-line")) return "hidden";
      if (el.classList.contains("mdm-code-line")) return "code";
      if (el.classList.contains("mdm-fm-line")) return "header";
      if (el.textContent === "") return "blank";
      return "p";
    };
    const blocks = [];
    let current = null;
    kids.forEach((el) => {
      const kind = kindOf(el);
      if (kind === "hidden") return;
      if (kind === "blank") {
        current = null;
        return;
      }
      const r = el.getBoundingClientRect();
      if (current && current.kind === kind) {
        current.bottom = r.bottom;
      } else {
        current = { kind: kind, top: r.top, bottom: r.bottom };
        blocks.push(current);
      }
    });
    const out = {};
    for (let i = 0; i + 1 < blocks.length; i++) {
      const key = blocks[i].kind + ">" + blocks[i + 1].kind;
      if (!(key in out)) out[key] = blocks[i + 1].top - blocks[i].bottom;
    }
    return out;
  });
}

// Observed: the gap above every block is the blank line, as between two
// paragraphs, but below it the card's (or widget's) margin-bottom of 1em adds
// to the blank line, so code>p, math>p and score>p come out 14-16px wider.
test(
  "code, scores and equations are spaced like paragraphs",
  { skip },
  async () => {
    const h = await open({ text: SPACING });
    const gaps = await blockGaps(h.page);
    const paragraph = gaps["p>p"];
    assert.ok(paragraph > 0, "no paragraph pair to measure against");
    ["p>code", "p>math", "p>score", "code>p", "math>p", "score>p"].forEach((key) => {
      assert.ok(key in gaps, "no " + key + " pair to measure");
      // The line boxes sit at fractional offsets; a pixel of slack.
      assert.ok(
        Math.abs(gaps[key] - paragraph) <= 1,
        key + " was " + gaps[key] + " against " + paragraph
      );
    });
    await h.close();
  }
);

test("a display equation is rendered, not collapsed", { skip }, async () => {
  // The rules that tighten a collapsed block used to reach the span KaTeX
  // renders into, and the equation vanished from the page.
  const h = await open({});
  const math = await h.page.evaluate(() => {
    const el = document.querySelector("#app .mdm-math--block .katex-display");
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { display: getComputedStyle(el).display, h: Math.round(r.height) };
  });
  assert.ok(math, "no equation was rendered");
  assert.notEqual(math.display, "none");
  assert.ok(math.h > 20, "the equation is " + math.h + "px tall");
  await h.close();
});

// ---------- Buttons ----------

// What the webview asked the host about the header, in the order it asked:
// the YAML button and a click on the drawn title both send `header`.
function headerPosts(page) {
  return page.evaluate(() => window.__posts.filter((m) => m.type === "header"));
}

test("the header button takes the editor to the top, on and off", { skip }, async () => {
  const h = await open({ withFrontMatter: false });
  const scrollDown = async () => {
    await h.page.evaluate(() => {
      document.querySelector("#app .cm-scroller").scrollTop = 800;
    });
    const at = await h.page.evaluate(
      () => document.querySelector("#app .cm-scroller").scrollTop
    );
    assert.ok(at > 400, "the document did not scroll: " + at);
  };
  // The press, and what the host answers it with: the document with the
  // header's source open, there to stay as the button's is (`pinned`), or
  // put away (the `header` message in extension.js).
  const press = async (shown) => {
    await pressBar(h.page, "mdm-front-matter");
    await update(h.page, EXAMPLE, shown, undefined, frontMatter(EXAMPLE), shown);
  };
  // The header, when it is in the text, is the run of YAML lines at the top.
  const state = () =>
    h.page.evaluate(() => ({
      scrollTop: document.querySelector("#app .cm-scroller").scrollTop,
      header: !!document.querySelector("#app .cm-line.mdm-fm-line"),
    }));

  await scrollDown();
  await press(true);
  await sleep(900);
  assert.deepEqual(await state(), { scrollTop: 0, header: true });

  // And back: putting the header away takes the block off the top of the
  // document, so it goes to the top too instead of leaving the reader
  // halfway down.
  await scrollDown();
  await press(false);
  await sleep(900);
  assert.deepEqual(await state(), { scrollTop: 0, header: false });
  await h.close();
});

// What the row asks for. Whether the header's source is open is the
// editor's own state, held by the host for this editor and stored nowhere:
// it was the setting mdm.frontMatter until 2026-10-03, and the export read
// it to take the title block off the page, which it no longer does (the
// editor draws that block itself, TitleWidget). The host end is pinned in
// extension-host.test.js. This is the end nothing else holds: that a press
// on the YAML header row of the Page menu asks at all, in the right
// direction, that it asks for no setting, and that the tick follows the
// document and not the press.
test("the YAML header row asks the host to open the header's source and to put it away", { skip }, async () => {
  const h = await open({ withFrontMatter: false, frontMatter: frontMatter(EXAMPLE) });
  const fm = async () => {
    const row = await barState(h.page, "mdm-front-matter");
    return { ticked: row.on, greyed: row.off, name: row.name };
  };

  // Put away is how a document comes up, and a tick from the first opening
  // would say nothing: the tick means the reader has opened it. The row is
  // named for the header, whichever way a press would take it.
  assert.deepEqual(await fm(), {
    ticked: false,
    greyed: false,
    name: "YAML header",
  });
  // A caret in the body, to see below that the row leaves it there.
  await setSelection(h.page, 30);
  const under = () =>
    h.page.evaluate(() => {
      const state = window.__mdm.view.state;
      return state.sliceDoc(state.selection.main.head, state.selection.main.head + 24);
    });
  const caretOn = await under();
  await pressBar(h.page, "mdm-front-matter");
  await sleep(200);
  assert.deepEqual(await headerPosts(h.page), [{ type: "header", open: true }]);
  // The webview does not move itself: the text comes back from the host, and
  // until it does the row is as it was.
  assert.equal((await fm()).ticked, false, "the row was ticked before the host answered");

  // The host answers with the document, the header in its text and there
  // to stay (`pinned`). The tick reads that answer, so it comes once the
  // header is there by the row's doing (one a click on the drawn title
  // opened leaves it unticked: webview-title.test.js).
  await update(h.page, EXAMPLE, true, undefined, frontMatter(EXAMPLE), true);
  await sleep(300);
  assert.deepEqual(await fm(), {
    ticked: true,
    greyed: false,
    name: "YAML header",
  });
  // The caret is left on the words it was on: the row opens the source and
  // the reader chooses where to type (a click on the drawn title is the
  // gesture that takes the caret to a line of the header).
  assert.equal(await under(), caretOn, "the row moved the caret");
  // And back the other way, so the click is a toggle and not a one-way switch.
  await pressBar(h.page, "mdm-front-matter");
  await sleep(200);
  assert.deepEqual(await headerPosts(h.page), [
    { type: "header", open: true },
    { type: "header", open: false },
  ]);
  // No setting is asked for: nothing about the header is stored.
  assert.deepEqual(await setSettingPosts(h.page), []);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A file with no header has nothing to show or hide, so the row greys out
// and a click on it asks for nothing.
test("a file with no YAML header greys the row out", { skip }, async () => {
  const h = await open({
    text: "Just prose, and no header at all.\n",
    scores: 0,
    withFrontMatter: false,
    frontMatter: "",
  });
  const btn = '#app button[data-type="mdm-front-matter"]';
  await h.page.click('#app button[data-type="menu-page"]');
  await sleep(120);
  assert.deepEqual(
    await h.page.evaluate((sel) => {
      const b = document.querySelector(sel);
      return {
        ticked: !!b.querySelector(".mdm-swatch__tick"),
        greyed: b.classList.contains("mdm-menu__item--off"),
        weight: getComputedStyle(b).opacity,
        reachable: getComputedStyle(b).pointerEvents !== "none",
        disabled: b.disabled,
      };
    }, btn),
    {
      ticked: false,
      greyed: true,
      // The weight a greyed button of the bar has.
      weight: "0.35",
      reachable: false,
      disabled: true,
    }
  );
  // Three locks, each of which can be undone on its own: the pointer cannot
  // reach the row (the rule above), a disabled button answers no click, and
  // the handler refuses anyway. The click is dispatched on the element rather
  // than aimed at the screen, which gets past `pointer-events: none`, first
  // as the row stands and then with its `disabled` taken off, which leaves
  // the handler itself as the thing under test.
  await h.page.evaluate((sel) => document.querySelector(sel).click(), btn);
  await sleep(200);
  assert.deepEqual(await headerPosts(h.page), []);
  assert.deepEqual(await setSettingPosts(h.page), []);
  await h.page.evaluate((sel) => {
    const b = document.querySelector(sel);
    b.disabled = false;
    b.click();
  }, btn);
  await sleep(200);
  assert.deepEqual(await headerPosts(h.page), [], "the handler asked for a header the file has not got");
  assert.deepEqual(await setSettingPosts(h.page), [], "the handler asked for a setting");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The header button's press takes the editor to the top, because the header
// appears or disappears at the very top of the document. The hyphenation menu
// writes a header into a file that had none, and it comes up put away
// (writeLanguage in extension.js): the text on screen is the same text before
// and after, and a reader halfway down a document stays where they were.
test("a header written with nothing to move leaves the reader where they were", { skip }, async () => {
  const body = toEditor(EXAMPLE, false);
  const header = "---\nlang: en\n---\n";
  const h = await open({
    text: body,
    withFrontMatter: false,
    frontMatter: "",
  });
  const scrollTop = () =>
    h.page.evaluate(() => window.__mdm.view.scrollDOM.scrollTop);
  await h.page.evaluate(() => {
    window.__mdm.view.scrollDOM.scrollTop = 600;
  });
  await sleep(200);
  const before = await scrollTop();
  assert.ok(before > 100, "the document never scrolled, so nothing was under test");

  // What the host sends when the menu writes the language: the document,
  // which is the same text with a header behind it now.
  await update(h.page, header + "\n" + body, false, 3, header);
  await sleep(300);
  assert.equal(await scrollTop(), before, "choosing a language moved the page");

  // The row itself still goes to the top, now that there is a header to
  // appear there.
  await pressBar(h.page, "mdm-front-matter");
  await update(h.page, header + "\n" + body, true, 3, header);
  await sleep(300);
  assert.equal(await scrollTop(), 0, "the header button did not go to the header");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---------- Copy ----------

// The body of the python block of the example, which is what its copy button
// must hand over.
const PYTHON_SOURCE = (() => {
  const start = EXAMPLE.indexOf("```python\n") + "```python\n".length;
  return EXAMPLE.slice(start, EXAMPLE.indexOf("\n```", start));
})();

// The formula of the first display equation of the example, as written
// between its $$ lines, which is what its copy button must hand over.
const EQUATION_SOURCE = (() => {
  const start = EXAMPLE.indexOf("\n$$\n") + "\n$$\n".length;
  return EXAMPLE.slice(start, EXAMPLE.indexOf("\n$$\n", start));
})();

// Observed: a click on a copy button copies and labels, but its mousedown
// also moves the caret into the block (score and code alike: the block opens
// under the click). The score's pulse survives that, since its widget DOM is
// kept; on a code block the re-render resets the class list of every line
// and takes the pulse class with it within a frame. With the mousedown
// prevented the pulse runs and the caret stays (measured).
test(
  "the copy button copies the source and pulses the block, not the page",
  { skip },
  async () => {
    const h = await open({
      clipboard: true,
    });
    // Score, display equation and code: each carries its copy in a rail in the
    // margin, up on the block the caret is in, so the caret goes into each in
    // turn. The code goes last so that its pulse, the part that failed once,
    // is the last thing checked.
    for (const [kind, blockSel, buttonSel] of [
      ["score", "#app .mdm-score", "#app .mdm-score .mdm-chrome--active .mdm-copy"],
      ["equation", "#app .mdm-math--block", "#app .mdm-math--block .mdm-chrome--active .mdm-copy"],
      ["code", "#app .cm-line.mdm-code-line:has(.mdm-chrome--code)", "#app .mdm-chrome--code.mdm-chrome--active .mdm-copy"],
    ]) {
      const caret = await caretInBlock(h.page, blockSel, 0);
      // The caret was put there with a scroll into view, and CodeMirror
      // redraws the lines of the view once that scroll lands, which resets the
      // class list of every line of a card and takes a pulse with it (the
      // note above). A press made in that window lost the pulse of a code
      // block one run in ten; a reader's press comes after the page has
      // stopped moving.
      await sleep(500);
      const button = await h.page.evaluate((sel) => {
        const btn = document.querySelector(sel);
        const r = btn.getBoundingClientRect();
        return {
          x: r.x + r.width / 2,
          y: r.y + r.height / 2,
          w: r.width,
          opacity: getComputedStyle(btn.closest(".mdm-chrome")).opacity,
        };
      }, buttonSel);
      assert.ok(button.w > 0, kind + ": no copy button to click");
      assert.equal(button.opacity, "1", kind + ": the copy button is not shown");
      await h.page.mouse.click(button.x, button.y);
      await sleep(200);
      assert.deepEqual(
        await h.page.evaluate(() => window.__mdm.view.state.selection.ranges.map((r) => [r.from, r.to])),
        [[caret, caret]],
        kind + ": the press on the copy button moved the caret"
      );
      const out = await h.page.evaluate((sel, kind) => {
        const names = (els) =>
          Array.from(new Set(Array.from(els).map((el) => getComputedStyle(el).animationName)));
        // The caret is in the block, so its source is open, and the pulse
        // runs on every line of its card, fences and all, and not on the
        // drawing under it (the owner, 2026-11-20: what is copied is the
        // source). The python block is the only code block of the example,
        // and the caret in it leaves every score shut, so the code lines
        // that are not a score's source are its card; the caret in a score
        // or an equation opens that one alone.
        const animations =
          kind === "code"
            ? names(document.querySelectorAll("#app .cm-line.mdm-code-line:not(.mdm-src-line)"))
            : kind === "equation"
            ? names(document.querySelectorAll("#app .cm-line.mdm-math-line"))
            : names(document.querySelectorAll("#app .cm-line.mdm-abc-line"));
        const drawing =
          kind === "code"
            ? ["none"]
            : kind === "equation"
            ? names([document.querySelector(sel).closest(".mdm-math--block")])
            : names(document.querySelector(sel).closest(".mdm-score").querySelectorAll("code.language-abc"));
        return {
          copied: window.__copied[window.__copied.length - 1] || "",
          animations: animations,
          drawing: drawing,
          selection: String(getSelection()).length,
          label: document.querySelector(sel).getAttribute("aria-label"),
        };
      }, buttonSel, kind);
      assert.equal(out.selection, 0, kind + ": the page was selected");
      assert.equal(out.label, "Copied");
      assert.deepEqual(out.animations, ["mdm-copy-pulse-code"], kind + ": the card of the source did not pulse, every line of it");
      assert.deepEqual(out.drawing, ["none"], kind + ": the drawing under the open source pulsed");
      if (kind === "code") {
        assert.equal(out.copied, PYTHON_SOURCE);
      } else if (kind === "equation") {
        assert.ok(/\\sum/.test(EQUATION_SOURCE), "the fixture's first equation moved");
        assert.equal(out.copied, EQUATION_SOURCE);
      } else {
        // A score drops the directives that size it for this document.
        assert.ok(!/%%staffwidth/.test(out.copied));
      }
      await sleep(700);
    }
    await h.close();
  }
);

// What a copy pulses is what it copied, which is the source (the owner,
// 2026-11-20: the coloured strip blinks, because that is what is copied and
// not the rendering): with the source of a block open, the card it stands
// on, every line of it with its fences, and not the drawing under it; with
// the source put away, the drawing, which is then the one thing on screen
// standing for it, or the body of a block of code, whose fences are what is
// put away. Every kind of block with a copy button is named, so that the
// next one cannot be left out without this saying so.
const PULSE_FIXTURE = [
  "---",
  "title: A pulse",
  "---",
  "",
  "Some words.",
  "",
  "```python",
  "x = 1",
  "y = 2",
  "```",
  "",
  "```abc",
  "X:1",
  "L:1/4",
  "K:C",
  "CDEF|",
  "```",
  "",
  "$$",
  "a^2 + b^2 = c^2",
  "$$",
  "",
  "| a | b |",
  "| --- | --- |",
  "| 1 | 2 |",
  "",
  "> ```python",
  "> z = 3",
  "> ```",
  "",
  "> ```abc",
  "> X:1",
  "> K:C",
  "> GABc|",
  "> ```",
  "",
  "The end.",
  "",
].join("\n");

// Presses the nth copy button a selector finds (a synthetic click, which is
// what handleChromeClick answers) and reads, in the same task, what took the
// pulse: a line of a card by its text, a drawing by its kind, each with the
// animation it runs. `hold` stops every pulse at its first frame, so that a
// picture taken after shows it at its loudest.
function pressCopy(page, selector, index, hold) {
  return page.evaluate(
    (sel, i, hold) => {
      const btn = document.querySelectorAll(sel)[i];
      if (!btn) return null;
      btn.click();
      if (hold) {
        document.getAnimations().forEach((a) => {
          if (/^mdm-copy-pulse/.test(a.animationName)) {
            a.pause();
            a.currentTime = 0;
          }
        });
      }
      return Array.from(document.querySelectorAll("#app .mdm-copy-pulse")).map((el) => {
        const what = el.classList.contains("cm-line")
          ? el.textContent
          : el.matches("code.language-abc")
            ? "score"
            : el.classList.contains("mdm-math--block")
              ? "equation"
              : el.classList.contains("mdm-table")
                ? "table"
                : el.classList.contains("mdm-title-block")
                  ? "title"
                  : el.className;
        return what + " ~ " + getComputedStyle(el).animationName;
      });
    },
    selector,
    index,
    !!hold
  );
}

test("a copy pulses the source it copied: the card of an open block, every line of it, and the drawing only while the source is put away", { skip }, async () => {
  // The header put away, which is how the host hands a document over; its
  // source is opened by the host as well, with the text it sends (a click
  // on the title asks for it), and so the header is the last one opened.
  const header = frontMatter(PULSE_FIXTURE);
  const h = await open({ text: PULSE_FIXTURE, scores: 2, clipboard: true, withFrontMatter: false, frontMatter: header });
  const card = (lines) => lines.map((line) => line + " ~ mdm-copy-pulse-code");
  const BLOCKS = [
    {
      kind: "header",
      openUp: () => update(h.page, PULSE_FIXTURE, true, 2, header),
      shut: "#app .mdm-title-block .mdm-copy",
      opened: "#app .cm-line.mdm-fm-line .mdm-copy",
      copied: "---\ntitle: A pulse\n---",
      whenShut: ["title ~ mdm-copy-pulse"],
      whenOpen: card(["---", "title: A pulse", "---"]),
    },
    {
      kind: "code",
      drawing: "#app .cm-line.mdm-code-line",
      shut: "#app .mdm-chrome--code .mdm-copy",
      opened: "#app .mdm-chrome--code .mdm-copy",
      copied: "x = 1\ny = 2",
      whenShut: card(["x = 1", "y = 2"]),
      whenOpen: card(["```python", "x = 1", "y = 2", "```"]),
    },
    {
      kind: "score",
      drawing: "#app .mdm-score",
      shut: "#app .mdm-score .mdm-copy",
      opened: "#app .mdm-score .mdm-copy",
      copied: "X:1\nL:1/4\nK:C\nCDEF|",
      whenShut: ["score ~ mdm-copy-pulse"],
      whenOpen: card(["```abc", "X:1", "L:1/4", "K:C", "CDEF|", "```"]),
    },
    {
      kind: "equation",
      drawing: "#app .mdm-math--block",
      shut: "#app .mdm-math--block .mdm-copy",
      opened: "#app .mdm-math--block .mdm-copy",
      copied: "a^2 + b^2 = c^2",
      whenShut: ["equation ~ mdm-copy-pulse"],
      whenOpen: card(["$$", "a^2 + b^2 = c^2", "$$"]),
    },
    {
      kind: "table",
      drawing: "#app .mdm-table",
      shut: "#app .mdm-table .mdm-copy",
      opened: "#app .mdm-table .mdm-copy",
      copied: "| a | b |\n| --- | --- |\n| 1 | 2 |",
      whenShut: ["table ~ mdm-copy-pulse"],
      whenOpen: card(["| a | b |", "| --- | --- |", "| 1 | 2 |"]),
    },
  ];
  for (const b of BLOCKS.slice(1).concat(BLOCKS.slice(0, 1))) {
    await setSelection(h.page, await h.page.evaluate(() => window.__mdm.view.state.doc.length));
    await sleep(250);
    assert.deepEqual(await pressCopy(h.page, b.shut, 0), b.whenShut, b.kind + ", shut: not the pulse of what stands for its source");
    assert.equal(await h.page.evaluate(() => window.__copied[window.__copied.length - 1]), b.copied, b.kind + ", shut: not its source copied");
    await sleep(700);
    if (b.openUp) await b.openUp();
    else await caretInBlock(h.page, b.drawing, 0);
    await sleep(250);
    assert.deepEqual(await pressCopy(h.page, b.opened, 0), b.whenOpen, b.kind + ", open: not the card of its source that pulsed");
    assert.equal(await h.page.evaluate(() => window.__copied[window.__copied.length - 1]), b.copied, b.kind + ", open: not its source copied");
    await sleep(700);
  }
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The pulse of a card is seen where the card is drawn, in a quote as well:
// the ground of a card in a quote is a layer of background-image beside the
// bars (.mdm-framed in style.css), and the pulse used to be a background
// colour, painted under that layer, so a block of code in a quote gave no
// sign of being copied. Read in the picture, at the loudest frame of the
// pulse, against the ground the same point had before the press.
test("a copy's pulse shows on a card in a quote as it does on one outside it", { skip }, async () => {
  const h = await open({ text: PULSE_FIXTURE, scores: 2, clipboard: true, withFrontMatter: false, frontMatter: frontMatter(PULSE_FIXTURE) });
  const end = await h.page.evaluate(() => window.__mdm.view.state.doc.length);
  const CASES = [
    { name: "the code, shut", caret: null, button: "#app .mdm-chrome--code .mdm-copy", index: 0, line: "x = 1" },
    { name: "the quoted code, shut", caret: null, button: "#app .mdm-chrome--code .mdm-copy", index: 1, line: "z = 3" },
    { name: "the quoted code, open", caret: "> z = 3", button: "#app .mdm-chrome--code.mdm-chrome--open .mdm-copy", index: 0, line: "z = 3" },
    { name: "the quoted score, open", caret: "> GABc|", button: "#app .mdm-score .mdm-chrome--open .mdm-copy", index: 0, line: "GABc|" },
  ];
  for (const c of CASES) {
    await setSelection(h.page, c.caret ? await posOf(h.page, c.caret, 2) : end);
    await sleep(300);
    // A point of the line's card clear of its text and of the rail: the
    // right end of the line, inside its padding. The line is found by the
    // end of its text, since an open one in a quote shows its `> `.
    const at = await h.page.evaluate((text) => {
      const line = Array.from(document.querySelectorAll("#app .cm-line")).find((el) => el.textContent.endsWith(text));
      const r = line.getBoundingClientRect();
      return { x: Math.round(r.right - 6), y: Math.round(r.top + r.height / 2) };
    }, c.line);
    const clip = { x: at.x - 2, y: at.y - 2, width: 5, height: 5 };
    const [ground] = await paintedAt(h.page, clip, [at]);
    const pulsed = await pressCopy(h.page, c.button, c.index, true);
    assert.ok(pulsed && pulsed.some((p) => p.includes(c.line + " ~ ")), c.name + ": the line was not among what pulsed (" + JSON.stringify(pulsed) + ")");
    const [loud] = await paintedAt(h.page, clip, [at]);
    const far = Math.max(...loud.map((v, i) => Math.abs(v - ground[i])));
    assert.ok(far >= 12, c.name + ": the pulse is not seen on the card (" + loud + " against " + ground + ")");
    await h.page.evaluate(() => document.getAnimations().forEach((a) => /^mdm-copy-pulse/.test(a.animationName) && a.finish()));
    await sleep(700);
  }
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The copy button answers in its own tooltip, "Copied" where "Copy" was. A
// tooltip is drawn on :hover, so with the pointer resting on the button after
// the click the answer would sit there until the pointer moved off the block.
// It is held for a beat and then put away, and the label goes back to "Copy"
// so the next hover reads as it did. Only a pointer click leaves anything to
// put away: a synthetic one (the rest of the suite) has no hover to fight.
test("the copied sign is shown for a beat and then goes", { skip }, async () => {
  const h = await open({ clipboard: true });
  const SEL = "#app .mdm-score .mdm-chrome .mdm-copy";
  // The chrome of a score is up on the score the caret is in, so the caret
  // goes there before the button can be clicked.
  await caretInScore(h.page, 0);
  const button = await h.page.evaluate((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, SEL);
  const read = () =>
    h.page.evaluate((sel) => {
      const btn = document.querySelector(sel);
      return {
        label: btn.getAttribute("aria-label"),
        drawn: getComputedStyle(btn, "::after").display !== "none",
        hovered: btn.matches(":hover"),
      };
    }, SEL);
  await h.page.mouse.click(button.x, button.y);
  await sleep(150);
  assert.deepEqual(
    await read(),
    { label: "Copied", drawn: true, hovered: true },
    "the sign did not come up on the button the pointer is on"
  );
  await sleep(1600);
  assert.deepEqual(
    await read(),
    { label: "Copy", drawn: false, hovered: true },
    "the sign stayed up under the pointer"
  );
  // The pointer leaves and comes back: the button says what it says again.
  await h.page.mouse.move(5, 5);
  await sleep(200);
  await h.page.mouse.move(button.x, button.y);
  await sleep(300);
  assert.deepEqual(
    await read(),
    { label: "Copy", drawn: true, hovered: true },
    "the tooltip never came back"
  );
  assert.deepEqual(h.errors, []);
  await h.close();
});

// Every block that has buttons carries them in a rail in the margin right of
// the column, the twin of the numbers in the margin left of it: a score (the
// copy over the headphones over the export of its audio), a display equation
// and a block of code (the copy alone). The rail stands 10px off the column,
// level with the top of what it belongs to (the drawing of a score or of an
// equation, the top of a card of code, whether its fences show or not),
// inside the pane. It is up, drawn and taking the pointer, while the pointer
// is on its block or the block's source is open, and put away otherwise, at
// the owner's request (2026-09-14; it had been drawn on every block all the
// time). The caret walks from one kind to the next and out into the prose,
// and at every step the rail of the block the caret opened is the one up, and
// carries the mark that lifts it over the others; the pointer, on each kind
// of block with the caret out in the prose, brings that block's rail up and
// no other.
async function railsAt(page) {
  return page.evaluate(() => {
    const column = document.querySelector("#app .cm-content").getBoundingClientRect();
    const scroller = document.querySelector("#app .cm-scroller");
    const pane = scroller.getBoundingClientRect().left + scroller.clientWidth;
    // The rails of the document's blocks. The card of the YAML header, which
    // the harness opens the example with, carries a copy button of its own
    // since 2026-10-04, shown for as long as the card is and so by another
    // rule than these; webview-title.test.js holds it.
    const rails = Array.from(document.querySelectorAll("#app .mdm-chrome")).filter(
      (rail) => !rail.closest(".cm-line.mdm-fm-line")
    );
    return rails.map((rail) => {
      const r = rail.getBoundingClientRect();
      const st = getComputedStyle(rail);
      const score = rail.closest(".mdm-score");
      const math = rail.closest(".mdm-math--block");
      const card = rail.closest(".cm-line.mdm-code-line");
      const top = (score || math || card).getBoundingClientRect().top;
      return {
        kind: score ? "score" : math ? "equation" : card ? "code" : "?",
        buttons: Array.from(rail.children).map((b) => b.classList[0]),
        drawn:
          st.pointerEvents !== "none" &&
          Array.from(rail.children).every((b) => getComputedStyle(b).visibility === "visible"),
        active: rail.classList.contains("mdm-chrome--active"),
        off: Math.round((r.left - column.right) * 100) / 100,
        level: Math.abs(r.top - top) <= 0.5,
        cardTop: card ? card.classList.contains("mdm-code-first") : null,
        inPane: r.right <= pane + 0.5,
        hit: Array.from(rail.children).every((b) => {
          const q = b.getBoundingClientRect();
          const el = document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2);
          return !!el && b.contains(el);
        }),
      };
    });
  });
}

test("every block's buttons stand beside it in the margin, up while the reader is at the block", { skip }, async () => {
  const h = await open({});
  const score = ["mdm-copy", "mdm-audio-toggle", "mdm-audio-export"];
  const rail = (kind, buttons, active, cardTop, up) => ({
    kind,
    buttons,
    drawn: !!up,
    active: !!active,
    off: 10,
    level: true,
    cardTop: kind === "code" ? cardTop : null,
    inPane: true,
    hit: !!up,
  });
  // The equation, the first score, the python card and the two scores after
  // it, in the order example.mdm writes them. `activeKind` is the block the
  // caret opened, `upAt` the index of a rail brought up by the pointer.
  const expect = (activeKind, cardTop, upAt) => [
    rail("equation", ["mdm-copy"], activeKind === "equation", undefined, activeKind === "equation" || upAt === 0),
    rail("score", score, activeKind === "score", undefined, activeKind === "score" || upAt === 1),
    rail("code", ["mdm-copy"], activeKind === "code", cardTop, activeKind === "code" || upAt === 2),
    rail("score", score, false, undefined, upAt === 3),
    rail("score", score, false, undefined, upAt === 4),
  ];
  // Each rail is read with its block in view, since a hit test off the pane
  // meets nothing.
  const readAll = async () => {
    const out = [];
    // The same rails railsAt reads: the header card's is not one of them.
    const blockRails = () =>
      Array.from(document.querySelectorAll("#app .mdm-chrome")).filter((rail) => !rail.closest(".cm-line.mdm-fm-line"));
    const n = await h.page.evaluate("(" + blockRails.toString() + ")().length");
    for (let i = 0; i < n; i++) {
      await h.page.evaluate("(" + blockRails.toString() + ")()[" + i + '].scrollIntoView({ block: "center" })');
      await sleep(50);
      out.push((await railsAt(h.page))[i]);
    }
    return out;
  };
  assert.deepEqual(await readAll(), expect(null, true), "the rails of a document nobody is in");
  // The drawings are tagged before the caret goes anywhere: the mark going on
  // or off switches a class on the rail and does not draw the score or the
  // equation again (the widget's updateDOM).
  await h.page.evaluate(() => {
    const score = document.querySelector("#app .mdm-score");
    const math = document.querySelector("#app .mdm-math--block");
    score.__tag = "score";
    score.querySelector("svg").__tag = "engraving";
    math.__tag = "math";
    math.querySelector(".katex-display").__tag = "katex";
  });
  const kept = () =>
    h.page.evaluate(() => {
      const score = document.querySelector("#app .mdm-score");
      const math = document.querySelector("#app .mdm-math--block");
      return [score.__tag, score.querySelector("svg").__tag, math.__tag, math.querySelector(".katex-display").__tag];
    });
  const tags = ["score", "engraving", "math", "katex"];
  const marked = () =>
    h.page.evaluate(() =>
      Array.from(document.querySelectorAll("#app .mdm-chrome"))
        .filter((r) => !r.closest(".cm-line.mdm-fm-line"))
        .map((r) => r.classList.contains("mdm-chrome--active"))
    );
  await caretInBlock(h.page, "#app .mdm-score", 0);
  assert.deepEqual(await marked(), [false, true, false, false, false], "in a score");
  assert.deepEqual(await kept(), tags, "a caret going into a score drew a drawing again");
  await caretInBlock(h.page, "#app .mdm-math--block", 0);
  assert.deepEqual(await marked(), [true, false, false, false, false], "in an equation");
  assert.deepEqual(await kept(), tags, "a caret going from a score into an equation drew a drawing again");
  await caretInBlock(h.page, "#app .cm-line.mdm-code-line:has(.mdm-chrome--code)", 0);
  assert.deepEqual(await readAll(), expect("code", true), "in a block of code, its fences showing");
  assert.deepEqual(await kept(), tags, "a caret leaving an equation drew a drawing again");
  // Out into the prose. The top of a card whose fences are hidden is its
  // first line of code, and the rail of a shut card stands there.
  await setSelection(h.page, 3);
  await sleep(300);
  assert.deepEqual(await readAll(), expect(null, true), "back in the prose");
  const shut = await h.page.evaluate(() => {
    const rail = document.querySelector("#app .cm-line.mdm-code-line .mdm-chrome--code");
    const line = rail.closest(".cm-line");
    return line.classList.contains("mdm-code-first") && !line.classList.contains("mdm-fence-line");
  });
  assert.equal(shut, true, "the rail of a shut card is not on its first line of code");
  // The pointer on each block in turn, the caret out in the prose: a line of
  // the card below the first for the code, the drawing for the others.
  const spots = ["#app .mdm-math--block", "#app .mdm-score", "#app .cm-line.mdm-code-line:has(.mdm-chrome--code)", "#app .mdm-score", "#app .mdm-score"];
  const scoreIndex = [null, 0, null, 1, 2];
  for (let i = 0; i < spots.length; i++) {
    const at = await h.page.evaluate(
      (sel, n, code) => {
        const el = document.querySelectorAll(sel)[n];
        el.scrollIntoView({ block: "center" });
        const r = el.getBoundingClientRect();
        return code ? { x: r.left + 60, y: r.bottom + 30 } : { x: r.left + 40, y: r.top + 12 };
      },
      spots[i],
      scoreIndex[i] || 0,
      i === 2
    );
    await h.page.mouse.move(at.x, at.y);
    await sleep(250);
    const all = await railsAt(h.page);
    assert.deepEqual(
      all.map((r) => r.drawn),
      expect(null, true, i).map((r) => r.drawn),
      "the pointer on the " + all[i].kind + " at " + i
    );
  }
  await h.page.mouse.move(5, 5);
  await sleep(250);
  assert.deepEqual((await railsAt(h.page)).map((r) => r.drawn), [false, false, false, false, false], "a rail stayed up after the pointer left");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The rail of a block stays where it stood when the block's source opens: at
// the top of the block, which is the first line of the source once it shows.
// A score and an equation are drawn under their source, and their rail rode
// the drawing down by the height of the source the moment a click opened it,
// away from under the pointer that had just brought it up (seen by the owner,
// 2026-09-14). Read in the document's own coordinates, since opening a block
// near the foot of the pane scrolls the view to show the caret, which moves
// the text and the rail alike. Then a row typed into the source: the rail
// stays on the first line. A card of code keeps its rail on its top line
// either way, the fence or the first line of code.
test("a block's buttons stay where they stood when its source opens", { skip }, async () => {
  const h = await open({});
  const read = (sel, i) =>
    h.page.evaluate(
      (sel, i) => {
        const el = document.querySelectorAll(sel)[i];
        const rail = el.matches(".cm-line") ? el.querySelector(".mdm-chrome--code") : el.querySelector(":scope > .mdm-chrome");
        const scroller = document.querySelector("#app .cm-scroller");
        let first = null;
        if (!el.matches(".cm-line")) {
          const cls = el.matches(".mdm-score") ? "mdm-abc-line" : "mdm-math-line";
          for (let l = el.previousElementSibling; l && l.classList.contains(cls); l = l.previousElementSibling) first = l;
        }
        return {
          doc: rail.getBoundingClientRect().top + scroller.scrollTop,
          onFirst: first ? Math.round((rail.getBoundingClientRect().top - first.getBoundingClientRect().top) * 100) / 100 : null,
        };
      },
      sel,
      i
    );
  for (const [sel, i, kind] of [["#app .mdm-score", 1, "score"], ["#app .mdm-math--block", 0, "equation"]]) {
    await setSelection(h.page, 3);
    await sleep(250);
    const at = await h.page.evaluate(
      (sel, i) => {
        const el = document.querySelectorAll(sel)[i];
        el.scrollIntoView({ block: "center" });
        const r = el.getBoundingClientRect();
        return { x: r.left + 40, y: r.top + 12 };
      },
      sel,
      i
    );
    await h.page.mouse.move(at.x, at.y);
    await sleep(250);
    const shut = await read(sel, i);
    assert.equal(shut.onFirst, null, "the " + kind + " is open before the click");
    await h.page.mouse.click(at.x, at.y);
    await sleep(500);
    const opened = await read(sel, i);
    assert.ok(opened.onFirst !== null, "the click did not open the " + kind);
    assert.ok(
      Math.abs(opened.doc - shut.doc) <= 0.5,
      "the " + kind + "'s rail moved " + (opened.doc - shut.doc).toFixed(1) + "px as its source opened"
    );
    assert.equal(opened.onFirst, 0, "the " + kind + "'s rail is not on the first line of its source");
    // A row typed under the first line of the source.
    const firstRowEnd = await h.page.evaluate(
      (sel, i) => {
        const view = window.__mdm.view;
        const el = document.querySelectorAll(sel)[i];
        let first = null;
        const cls = el.matches(".mdm-score") ? "mdm-abc-line" : "mdm-math-line";
        for (let l = el.previousElementSibling; l && l.classList.contains(cls); l = l.previousElementSibling) first = l;
        return view.state.doc.lineAt(view.posAtDOM(first)).to;
      },
      sel,
      i
    );
    await setSelection(h.page, firstRowEnd);
    await sleep(200);
    await h.page.keyboard.press("Enter");
    await h.page.keyboard.type(kind === "score" ? "%typed" : "% typed");
    await sleep(400);
    const typed = await read(sel, i);
    assert.equal(typed.onFirst, 0, "a row typed into the " + kind + "'s source moved its rail off the first line");
    assert.ok(Math.abs(typed.doc - shut.doc) <= 0.5, "a row typed into the " + kind + "'s source moved its rail");
    await h.page.keyboard.down("Control");
    await h.page.keyboard.press("z");
    await h.page.keyboard.up("Control");
    await sleep(300);
  }
  // The card of code: its rail from the first line of code to the fence.
  await setSelection(h.page, 3);
  await sleep(250);
  const code = "#app .cm-line.mdm-code-line:has(.mdm-chrome--code)";
  await h.page.evaluate((sel) => document.querySelector(sel).scrollIntoView({ block: "center" }), code);
  await sleep(200);
  const shutCode = await read(code, 0);
  await caretInBlock(h.page, code, 0);
  await sleep(300);
  const openCode = await read(code, 0);
  assert.ok(Math.abs(openCode.doc - shutCode.doc) <= 0.5, "the card's rail moved " + (openCode.doc - shutCode.doc).toFixed(1) + "px as its fences showed");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A rail that is put away is not there for the pointer: brought straight to
// where a score's copy stands, without crossing the score, the pointer finds
// the margin, the rail stays down and a press there copies nothing.
test("a put-away rail brings nothing up and takes no press", { skip }, async () => {
  const h = await open({ clipboard: true });
  const at = await h.page.evaluate(() => {
    const score = document.querySelector("#app .mdm-score");
    score.scrollIntoView({ block: "center" });
    const r = score.querySelector(".mdm-copy").getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await h.page.mouse.move(at.x + 300, at.y);
  await sleep(200);
  await h.page.mouse.move(at.x, at.y);
  await sleep(300);
  const seen = await h.page.evaluate(() => {
    const score = document.querySelector("#app .mdm-score");
    const copy = score.querySelector(".mdm-copy");
    const r = copy.getBoundingClientRect();
    const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return {
      visible: getComputedStyle(copy).visibility === "visible",
      hovered: score.querySelector(".mdm-chrome").classList.contains("mdm-chrome--hover"),
      reached: !!el && !!el.closest(".mdm-chrome"),
    };
  });
  assert.deepEqual(seen, { visible: false, hovered: false, reached: false }, "the pointer in the margin met a put-away rail");
  await h.page.mouse.click(at.x, at.y);
  await sleep(500);
  assert.deepEqual(await h.page.evaluate(() => window.__copied || []), [], "a press in the margin copied a score");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// Where the rail of a short block hangs beside the next block's rail, which of
// the two is on top follows the reader: the rail of the block under the
// pointer (a score, a line of code below the first, an equation, or the rail
// itself) over every other, then the rail of the block the caret is in, then
// the rest. The pointer in the margin under a rail is on no block.
test("the rail of the block under the pointer is drawn over the rest", { skip }, async () => {
  const h = await open({});
  const layers = () =>
    h.page.evaluate(() =>
      // The rails of the document's blocks; the header card's, which the
      // harness opens the example with since the card carries a copy button
      // (2026-10-04), is read on its own below.
      Array.from(document.querySelectorAll("#app .mdm-chrome"))
        .filter((r) => !r.closest(".cm-line.mdm-fm-line"))
        .map((r) => [
          r.closest(".mdm-score") ? "score" : r.closest(".mdm-math--block") ? "equation" : "code",
          Number(getComputedStyle(r).zIndex),
        ])
    );
  const top = async () => (await layers()).filter((l) => l[1] === 5).map((l) => l[0]);
  const box = (sel, i) =>
    h.page.evaluate(
      (sel, i) => {
        const el = document.querySelectorAll(sel)[i || 0];
        el.scrollIntoView({ block: "center" });
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      },
      sel,
      i
    );

  assert.deepEqual((await layers()).map((l) => l[1]), [3, 3, 3, 3, 3], "a rail is lifted with nobody in the document");
  // Nor is the header card's, though a caret rests at the head of the
  // document, inside the header: nobody is in the document. Read off the
  // caret alone it was lifted, and stayed lifted when the caret moved on.
  assert.equal(
    await h.page.evaluate(() => Number(getComputedStyle(document.querySelector("#app .cm-line.mdm-fm-line .mdm-chrome")).zIndex)),
    3,
    "the header card's rail is lifted with nobody in the document"
  );
  const score = await box("#app .mdm-score");
  await h.page.mouse.move(score.left + 200, score.top + 12);
  await sleep(250);
  assert.deepEqual(await top(), ["score"], "pointing at a score");
  const button = await h.page.evaluate(() => {
    const b = document.querySelector("#app .mdm-score .mdm-chrome .mdm-copy").getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  });
  await h.page.mouse.move(button.x, button.y);
  await sleep(250);
  assert.deepEqual(await top(), ["score"], "pointing at the score's own copy");
  // Under the rail, in the margin it hangs in. Measured from the rail's own
  // bottom and not from the top of the score: the rail is as tall as the
  // buttons it carries (a score's three make 76px, 24 apiece with 2px
  // between), and the 90px this used to drop left 14px of margin under a
  // three-button rail, so the next button added would have put the probe on
  // the rail itself.
  const under = await h.page.evaluate(() => {
    const r = document.querySelector("#app .mdm-score .mdm-chrome").getBoundingClientRect();
    return { y: r.bottom + 14, rail: Math.round(r.height * 100) / 100 };
  });
  await h.page.mouse.move(button.x, under.y);
  await sleep(250);
  assert.deepEqual(await top(), [], "a rail stayed on top with the pointer in the margin under it, " + under.rail + "px of rail above it");

  const code = await box("#app .cm-line.mdm-code-line:has(.mdm-chrome--code)");
  await h.page.mouse.move(code.left + 60, code.bottom + 30);
  await sleep(250);
  assert.deepEqual(await top(), ["code"], "pointing at a line of code below the first");
  const equation = await box("#app .mdm-math--block");
  await h.page.mouse.move(equation.left + 40, equation.top + 10);
  await sleep(250);
  assert.deepEqual(await top(), ["equation"], "pointing at an equation");

  // The caret in the score, the pointer on the equation.
  const again = await box("#app .mdm-score");
  await h.page.mouse.click(again.left + 200, again.top + 30);
  await sleep(400);
  const eq2 = await box("#app .mdm-math--block");
  await h.page.mouse.move(eq2.left + 40, eq2.top + 10);
  await sleep(250);
  assert.deepEqual(
    await layers(),
    [["equation", 5], ["score", 4], ["code", 3], ["score", 3], ["score", 3]],
    "the pointer's rail over the caret's, and the caret's over the rest"
  );
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A selection that runs over several blocks marks one rail, where its head is,
// and none when its head is out in the prose: Shift+Arrow from inside a score
// down into the code under it, and Ctrl+A over the whole document. A fence
// written inside a list item or a quote carries its rail like any other, 10px
// off the column and level with the top of its card: the widget comes after
// the indent or the `> ` there, and a rail laid out as a block used to stand
// one row of code lower.
const NESTED = [
  "A score with code right under it.",
  "",
  "```abc",
  "X:1",
  "L:1/4",
  "K:C",
  "C|",
  "```",
  "```python",
  "x = 1",
  "```",
  "",
  "- An item holding code:",
  "",
  "  ```python",
  "  inlist = 1",
  "  more = 2",
  "  ```",
  "",
  "> ```sh",
  "> inquote",
  "> ```",
  "",
  "The end.",
  "",
].join("\n");

test("a selection over several blocks marks one rail, and a nested fence carries its own", { skip }, async () => {
  const h = await open({ text: NESTED, scores: 1 });
  const marked = () =>
    h.page.evaluate(() =>
      Array.from(document.querySelectorAll("#app .mdm-chrome.mdm-chrome--active")).map((r) =>
        r.closest(".mdm-score") ? "score" : r.closest(".cm-line").textContent.trim()
      )
    );
  const score = await caretInBlock(h.page, "#app .mdm-score", 0);
  // From the C of the tune, down through its fence into the python under it.
  await setSelection(h.page, score - "```".length - 2);
  await sleep(200);
  for (let i = 0; i < 3; i++) {
    await h.page.keyboard.down("Shift");
    await h.page.keyboard.press("ArrowDown");
    await h.page.keyboard.up("Shift");
    await sleep(150);
  }
  const span = await h.page.evaluate(() => {
    const sel = window.__mdm.view.state.selection.main;
    const doc = window.__mdm.view.state.doc.toString();
    const fence = doc.indexOf("```python");
    return { from: sel.from, head: sel.head, fence, end: doc.indexOf("```", fence + 3) + 3 };
  });
  assert.ok(span.from < span.fence && span.head >= span.fence && span.head <= span.end, "the selection does not run from the tune into the code: " + JSON.stringify(span));
  assert.equal((await marked()).length, 1, "a selection over two blocks marked " + JSON.stringify(await marked()));
  assert.ok(!(await marked()).includes("score"), "the mark stayed on the block the selection started in");
  await h.page.keyboard.down("Control");
  await h.page.keyboard.press("a");
  await h.page.keyboard.up("Control");
  await sleep(300);
  assert.deepEqual(await marked(), [], "Ctrl+A marked the rails of the blocks it covers");

  for (const [needle, kind] of [["inlist = 1", "list"], ["inquote", "quote"]]) {
    await setSelection(h.page, await posOf(h.page, needle));
    await sleep(300);
    const seen = await h.page.evaluate(() => {
      const up = Array.from(document.querySelectorAll("#app .mdm-chrome.mdm-chrome--active"));
      if (up.length !== 1) return { count: up.length };
      const rail = up[0];
      const column = document.querySelector("#app .cm-content").getBoundingClientRect();
      const r = rail.getBoundingClientRect();
      // The top of the card: the fence line the rail rides while the block
      // is open.
      const line = rail.closest(".cm-line");
      return {
        count: 1,
        fence: line.classList.contains("mdm-fence-line"),
        off: Math.round((r.left - column.right) * 100) / 100,
        level: Math.round((r.top - line.getBoundingClientRect().top) * 100) / 100,
      };
    });
    assert.deepEqual(seen, { count: 1, fence: true, off: 10, level: 0 }, "the rail of the code in the " + kind);
  }
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The buttons are the editor's and not the document's, so they take nothing
// from it: no strip over a score (there was one, 28px, which put air between
// a paragraph and its tune that the exported page does not have), no height
// under a block or inside it, and no width from the column. Read twice: a
// score as the caret leaves it, the drawing's box being the widget's box; and
// every box of the document with every rail of every kind forced up against
// every rail put away, which is the whole of the claim.
test("a block's rail takes no room in the document, shown or hidden", { skip }, async () => {
  const h = await open({});
  const edges = () =>
    h.page.evaluate(() =>
      Array.from(document.querySelectorAll("#app .mdm-score")).map((b) => {
        const s = b.getBoundingClientRect();
        const c = b.querySelector("code.language-abc").getBoundingClientRect();
        return {
          top: Math.abs(c.top - s.top) <= 0.5,
          bottom: Math.abs(c.bottom - s.bottom) <= 0.5,
          width: Math.abs(c.width - s.width) <= 0.5,
        };
      })
    );
  const whole = { top: true, bottom: true, width: true };
  assert.deepEqual(await edges(), [whole, whole, whole], "a score's box is more than its drawing");
  await caretInScore(h.page, 1);
  assert.deepEqual(await edges(), [whole, whole, whole], "the rail of the caret's score takes room");

  const layout = await h.page.evaluate(() => {
    const scroller = document.querySelector("#app .cm-scroller");
    const content = document.querySelector("#app .cm-content");
    const read = () =>
      JSON.stringify({
        content: [content.getBoundingClientRect().width, content.scrollHeight],
        sideways: scroller.scrollWidth - scroller.clientWidth,
        boxes: Array.from(
          content.querySelectorAll(".cm-line, .mdm-score, .mdm-score code.language-abc, .mdm-math--block, .katex-display")
        ).map((el) => {
          const r = el.getBoundingClientRect();
          return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 100) / 100);
        }),
        // And where the words of a card and the maths of an equation start,
        // which a rail standing inline beside them would push along without
        // moving a single box.
        // The first run of text of each, read off the text node and not the
        // element, whose range would take in the rail riding the line.
        ink: Array.from(content.querySelectorAll(".cm-line.mdm-code-line, .katex-display .katex")).map((el) => {
          const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
            acceptNode: (t) =>
              t.textContent.trim() && !t.parentElement.closest(".mdm-chrome")
                ? NodeFilter.FILTER_ACCEPT
                : NodeFilter.FILTER_SKIP,
          });
          const text = walk.nextNode();
          if (!text) return null;
          const range = document.createRange();
          range.selectNodeContents(text);
          const r = range.getBoundingClientRect();
          return [r.left, r.top].map((v) => Math.round(v * 100) / 100);
        }),
      });
    const rails = Array.from(document.querySelectorAll("#app .mdm-chrome"));
    const kinds = {
      score: rails.filter((r) => r.closest(".mdm-score")).length,
      equation: rails.filter((r) => r.closest(".mdm-math--block")).length,
      code: rails.filter((r) => r.classList.contains("mdm-chrome--code")).length,
    };
    const was = rails.map((r) => r.classList.contains("mdm-chrome--active"));
    rails.forEach((r) => r.classList.add("mdm-chrome--active"));
    const up = read();
    rails.forEach((r) => r.classList.remove("mdm-chrome--active"));
    const down = read();
    // And against no rail at all: a hidden rail keeps its box, so the two
    // readings above would agree about a rail that stood in the flow either
    // way.
    rails.forEach((r) => (r.style.display = "none"));
    const gone = read();
    rails.forEach((r) => r.style.removeProperty("display"));
    rails.forEach((r, i) => r.classList.toggle("mdm-chrome--active", was[i]));
    return { up, down, gone, same: up === down && down === gone, sideways: JSON.parse(up).sideways, kinds };
  });
  assert.ok(
    layout.kinds.score > 0 && layout.kinds.equation > 0 && layout.kinds.code > 0,
    "the fixture lacks a kind of rail: " + JSON.stringify(layout.kinds)
  );
  assert.equal(
    layout.same,
    true,
    "the document moves with the rails:\n" + layout.up + "\n" + layout.down + "\n" + layout.gone
  );
  assert.equal(layout.sideways, 0, "the rails scroll the document sideways");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The gap between two paragraphs is the blank line of the Markdown, and it is
// drawn at an em rather than at the height of a line of prose: 16px on a 16px
// body, the space a rendered document leaves between two paragraphs (Vditor's
// `p { margin-bottom: 16px }`, which is what the Office Viewer preview and the
// editor that came before this one draw with). A blank line inside a fence is
// a line of the block and keeps the height of one.
test("a blank line between paragraphs is an em, not a line of prose", { skip }, async () => {
  const text = [
    "First paragraph.",
    "",
    "Second paragraph.",
    "",
    "```python",
    "a = 1",
    "",
    "b = 2",
    "c = 3",
    "```",
    "",
  ].join("\n");
  const h = await open({ text, scores: 0, seed: { settings: { frontMatter: "hidden" } } });
  const seen = await h.page.evaluate(() => {
    const view = window.__mdm.view, doc = view.state.doc;
    const boxOf = (n) => {
      const dom = view.domAtPos(doc.line(n).from).node;
      const el = dom.nodeType === 1 ? dom : dom.parentElement;
      const line = el.closest(".cm-line");
      const r = line.getBoundingClientRect();
      return { cls: line.className, top: r.top, bottom: r.bottom, height: r.height };
    };
    const em = parseFloat(getComputedStyle(document.querySelector("#app .cm-content")).fontSize);
    const prose = [boxOf(1), boxOf(2), boxOf(3)];
    // The blank line of the fence against a line of code beside it. Neither
    // the first line of the block nor the last: those carry the padding that
    // stands the card off its own edges.
    const code = [boxOf(8), boxOf(7)];
    return {
      em,
      blank: { cls: prose[1].cls, height: prose[1].height },
      gap: prose[2].top - prose[0].bottom,
      proseLine: prose[0].height,
      codeBlank: { cls: code[1].cls, height: code[1].height },
      codeLine: code[0].height,
    };
  });
  assert.match(seen.blank.cls, /mdm-blank/, "the blank line of the prose is not marked");
  // To the 1/64 px the engine lays a box out in: an em of the page's 12.96px
  // at 0.81 (at 0.9 an em of 14.4px came out 14.40625).
  assert.ok(Math.abs(seen.blank.height - seen.em) <= 1 / 64, "the blank line is not an em tall: " + seen.blank.height + " for " + seen.em);
  // What separates the paragraphs is that em and nothing else.
  assert.equal(Math.round(seen.gap), Math.round(seen.em), "the paragraphs are not an em apart");
  assert.ok(
    seen.proseLine > seen.em * 1.5,
    "a line of prose is no taller than the gap: " + seen.proseLine
  );
  // The fence keeps its own rhythm.
  assert.doesNotMatch(seen.codeBlank.cls, /mdm-blank/, "a blank line of the fence was marked");
  assert.equal(seen.codeBlank.height, seen.codeLine, "the fence's blank line was shortened");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a setting that touches no colour does not repaint the theme", { skip }, async () => {
  const h = await open({
    seed: { settings: { frontMatter: "hidden" } },
    withFrontMatter: false,
  });
  // Vditor had a setTheme to count calls of; here a repaint would rebuild
  // the view and with it every widget, so the engraved scores and the view
  // itself must come through the message untouched, and the side must not
  // flip.
  const before = await h.page.evaluate(() => {
    window.__view0 = window.__mdm.view;
    document
      .querySelectorAll("#app code.language-abc svg")
      .forEach((svg, i) => svg.setAttribute("data-marked", i));
    return document.querySelectorAll("svg[data-marked]").length;
  });
  assert.ok(before >= 3, "no scores to watch");
  await postSettings(h.page, { followPlayhead: "still" });
  await sleep(400);
  const after = await h.page.evaluate(() => ({
    marked: document.querySelectorAll("svg[data-marked]").length,
    sameView: window.__mdm.view === window.__view0,
    dark: document.getElementById("app").classList.contains("mdm--dark"),
  }));
  assert.deepEqual(after, { marked: before, sameView: true, dark: false });
  await h.close();
});

test("the theme menu lists what the host sent, and a click asks for it", { skip }, async () => {
  const themes = [
    { name: "Monokai", kind: "dark" },
    { name: "Solarized Light", kind: "light" },
  ];
  const h = await open({ seed: { themes: themes } });
  // The themes are a submenu of the Page menu: the word, and then the row.
  await pressBar(h.page, "mdm-theme");
  await sleep(200);
  const menu = await h.page.evaluate(() => {
    const row = document.querySelector('#app button[data-type="mdm-theme"]');
    const group = row.parentNode;
    return {
      under: row.closest(".mdm-toolbar__item").querySelector(":scope > button").textContent,
      open: group.classList.contains("mdm-menu__group--open"),
      shown: getComputedStyle(group.querySelector(":scope > .mdm-menu")).display,
      entries: Array.from(
        group.querySelectorAll('button.mdm-menu__item[data-type^="mdm-theme-"]')
      ).map((b) => b.textContent.trim()),
    };
  });
  assert.equal(menu.under, "Page");
  assert.equal(menu.open, true, "the click did not open the themes");
  assert.equal(menu.shown, "block");
  // The entry in use carries a tick; the harness opens on "light".
  assert.deepEqual(
    menu.entries.map((e) => e.replace("✓", "")),
    ["Follow VS Code", "MDM Light", "MDM Dark", "MDM White", "Monokai", "Solarized Light"]
  );
  assert.deepEqual(menu.entries.filter((e) => e.includes("✓")), ["MDM Light✓"]);
  await h.page.click('#app button[data-type="mdm-theme-4"]');
  await sleep(200);
  assert.deepEqual(await setSettingPosts(h.page), [
    { type: "setSetting", key: "theme", value: "Monokai" },
  ]);
  await h.close();
});

// ---------- The two grounds ----------

// The luminance of a computed colour, enough to say which of two greys is the
// darker. getComputedStyle answers in color(srgb r g b) once a colour comes out
// of color-mix, so both spellings are read.
function luminance(color) {
  const srgb = /color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/.exec(color);
  if (srgb) return (+srgb[1] * 0.2126 + +srgb[2] * 0.7152 + +srgb[3] * 0.0722) * 255;
  const rgb = /rgba?\((\d+), (\d+), (\d+)/.exec(color);
  assert.ok(rgb, "colour not understood: " + color);
  return +rgb[1] * 0.2126 + +rgb[2] * 0.7152 + +rgb[3] * 0.0722;
}

// The page the document is written on (the editor, --mdm-syn-page) and the
// ground under a block of code (its lines, --mdm-syn-card).
function grounds(page) {
  return page.evaluate(() => {
    const bg = (el) => (el ? getComputedStyle(el).backgroundColor : null);
    return {
      page: bg(document.querySelector("#app .cm-editor")),
      code: bg(document.querySelector("#app .cm-line.mdm-code-line")),
      outline: bg(document.querySelector("#app .mdm-outline")),
      header: bg(document.querySelector("#app .cm-line.mdm-fm-line")),
      score: bg(document.querySelector("#app code.language-abc")),
    };
  });
}

test("the code sits on the panel material, a step off the page either side", { skip }, async () => {
  for (const theme of ["dark", "light"]) {
    const h = await open({
      seed: { settings: { theme: theme, scoreFill: "none", outline: "shown" } },
      // One score and not the three the helper waits for by default: with
      // the outline panel open the text column is 579px instead of 800, so
      // CodeMirror keeps fewer line widgets alive and never builds the third
      // block at all. Nothing here needs it.
      scores: 1,
    });
    const g = await grounds(h.page);
    assert.ok(g.code, theme + ": no code line to measure");
    // Both greys are mixes of the theme's own colours, and the step between
    // them is made of ink, which changes ends with the side: on the light one
    // the code keeps the slate it has always had and the page is a shade off
    // white, on the dark one the page rises to the tint and the code sits a
    // step above it, where editor.background would be a hole (a theme like
    // Dark 2026 paints that near black).
    assert.ok(
      Math.abs(luminance(g.code) - luminance(g.page)) > 4,
      theme + ": the two grounds are the same grey"
    );
    assert.equal(
      luminance(g.code) < luminance(g.page),
      theme === "light",
      theme + ": code " + g.code + " against page " + g.page
    );
    // And it is the material the outline panel is drawn in: a block of code
    // and a panel of chrome are the same kind of surface. The dark side takes
    // the panel's own mix, so the two are the same string; the light one
    // reaches it from the other direction (the tint) and lands within a level.
    assert.ok(
      Math.abs(luminance(g.code) - luminance(g.outline)) < 1,
      theme + ": code " + g.code + " against the outline " + g.outline
    );
    // The YAML header reads as a block of code, so it takes the same ground.
    assert.equal(g.header, g.code);
    await h.close();
  }
});

test("light leaves the page a shade off the white the theme gives it", { skip }, async () => {
  const h = await open({ seed: { settings: { theme: "light", scoreFill: "none" } } });
  const g = await grounds(h.page);
  const page = luminance(g.page);
  assert.ok(page < 255, "the page is pure white: " + g.page);
  assert.ok(page > 235, "the page is more than a shade off white: " + g.page);
  await h.close();
});

test("white is a white page with the code keeping its slate", { skip }, async () => {
  const h = await open({ seed: { settings: { theme: "white", scoreFill: "none" } } });
  const g = await grounds(h.page);
  assert.equal(g.page, "rgb(255, 255, 255)");
  assert.ok(luminance(g.code) < 255, "the code has no ground of its own: " + g.code);
  assert.ok(luminance(g.code) > 200, "the code ground is not a light tint: " + g.code);
  // With no fill of its own a score draws straight on the page, so on paper it
  // comes out on white.
  assert.match(g.score, /rgba\(0, 0, 0, 0\)|transparent/);
  assert.equal(
    await h.page.evaluate(() =>
      document.getElementById("app").classList.contains("mdm--dark")
    ),
    false,
    "white must stay on the light side"
  );
  await h.close();
});

// ---------- Scores ----------

// Three blocks, so the wait in open() is satisfied, and the first of them is
// the shape that used to be cropped: a staff narrowed with %%staffwidth under a
// title wider than it.
const NARROW_TITLE = `---
title: "t"
---

\`\`\`abc
%%staffwidth 200pt
X:1
T:E(3,8): the tresillo, 3+3+2
M:4/4
L:1/8
K:C
|: c3 e3 g2 :|
\`\`\`

\`\`\`abc
X:2
T:Wide
M:4/4
L:1/8
K:Am
ABcd ef^ga | a^gfe dcBA |
\`\`\`

\`\`\`abc
X:3
K:C
CDEF|
\`\`\`
`;

// The box each score declares against the box its ink really occupies, and
// where it sits across its widget (the pane the score is laid out in).
function scoreBoxes(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("#app code.language-abc svg")).map((svg) => {
      const ink = svg.getBBox();
      const view = (svg.getAttribute("viewBox") || "").split(/\s+/).map(Number);
      const rect = svg.getBoundingClientRect();
      const pane = svg.closest(".mdm-score").getBoundingClientRect();
      return {
        view: { x: view[0], y: view[1], w: view[2], h: view[3] },
        ink: { x: ink.x, y: ink.y, w: ink.width, h: ink.height },
        left: rect.left - pane.left,
        right: pane.right - rect.right,
        width: rect.width,
        paneWidth: pane.width,
      };
    })
  );
}

test("a title wider than its staff is not cropped", { skip }, async () => {
  const h = await open({ text: NARROW_TITLE });
  const boxes = await scoreBoxes(h.page);
  assert.equal(boxes.length, 3);
  for (const b of boxes) {
    // abcjs 5.10.3 sizes the SVG from the engraved music alone: the centred
    // title of the narrow one ran from -6 to 272 inside a box declared 266
    // wide, and lost its first and last letters. Half a unit of slack for the
    // sub-pixel jitter of text measurement.
    assert.ok(b.view.x <= b.ink.x + 0.5, "left cropped: " + b.view.x + " vs " + b.ink.x);
    assert.ok(
      b.view.x + b.view.w >= b.ink.x + b.ink.w - 0.5,
      "right cropped: " + (b.view.x + b.view.w) + " vs " + (b.ink.x + b.ink.w)
    );
    assert.ok(b.view.y <= b.ink.y + 0.5, "top cropped");
    assert.ok(b.view.y + b.view.h >= b.ink.y + b.ink.h - 0.5, "bottom cropped");
  }
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---------- The rows of a score ended together ----------

// Where every row of every score ends, in the units of its drawing (the
// furthest end of its staves), where it starts, the width of its box, and
// where its title stands.
function rowEnds(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("#app code.language-abc")).map((code) => {
      const svg = code.querySelector("svg");
      const title = svg.querySelector(".abcjs-title");
      const box = title && title.getBBox();
      return {
        rows: Array.from(svg.querySelectorAll(":scope > g.abcjs-staff-wrapper")).map((g) =>
          Math.max(...Array.from(g.querySelectorAll(".abcjs-staff")).map((staff) => staff.getBBox().x + staff.getBBox().width))
        ),
        start: svg.querySelector(".abcjs-staff").getBBox().x,
        title: box && box.x + box.width / 2,
        box: Number(svg.getAttribute("width")),
        scrolls: code.scrollWidth - code.clientWidth,
      };
    })
  );
}

const EIGHTHS = "cdef gabc' | ";
const SIXTEENTHS = "cdefgabc'cdefgabc' | ";
const QUARTERS = "c4 d4 e4 f4 | ";
const ROWS_OF = [
  ["four bars, four and three", "L:1/8\nK:C\n" + EIGHTHS.repeat(4) + "\n" + EIGHTHS.repeat(4) + "\n" + EIGHTHS.repeat(2) + "cdef gabc' |]"],
  ["a last row of one bar", "L:1/8\nK:C\n" + EIGHTHS.repeat(4) + "\ncdef gabc' |]"],
  ["a row that needs more than abcjs's 740", "L:1/16\nK:C\n" + SIXTEENTHS.repeat(4) + "\n" + QUARTERS.repeat(2) + "\nc4 d4 e4 f4 |]\n%%text The end"],
  ["a row longer than the column", "L:1/16\nK:C\n" + SIXTEENTHS.repeat(5) + "\n" + QUARTERS.repeat(2) + "\n" + QUARTERS.repeat(3)],
  ["a last row never drawn out", "%%stretchlast false\nL:1/8\nK:C\n" + EIGHTHS.repeat(4) + "\n" + EIGHTHS.repeat(3) + "cdef ga |]"],
  ["a last row always drawn out", "%%stretchlast true\nL:1/8\nK:C\n" + EIGHTHS.repeat(4) + "\ncdef gabc' |]"],
  ["a row of the same four bars at the end", "L:1/8\nK:C\n" + EIGHTHS.repeat(4) + "\n" + EIGHTHS.repeat(3) + "cdef ga |]"],
  ["one row", "L:1/8\nK:C\n" + EIGHTHS + "cdef gabc' |]"],
  ["a tie into the next row", "L:1/8\nK:C\n" + EIGHTHS.repeat(3) + "cdef gabc'- |\n" + "c'def gabc' | " + EIGHTHS.repeat(3) + "\ncdef gabc' |]"],
];

// The owner's, of a choir whose eight rows ended anywhere between 741 and
// 806 of the 820 the column holds: every row of a score to one end,
// "excepto el último", which may end before (2026-12-17); and which end is
// the reader's, with a switch of the Score menu, Full-width systems: the
// column's edge, "por defecto a la columna", or the longest row's. abcjs
// asks each row for 740 and lets one that needs more run on by itself; the
// rows are evened by media/mdm-rows.js and the change to abcjs of
// vendor-src/abcjs-rows.js, where the rule of the last one is argued. No
// score is drawn smaller for it, nor past the column but for the row that
// does not fit there by itself, which scrolls as it did.
test("the rows of a score end at the column's edge, or with Full-width systems off where its longest ends, and the last one where its music does", { skip }, async () => {
  const text = ROWS_OF.map(([name, abc]) => "```abc\nX:1\nT:" + name + "\nM:4/4\n" + abc + "\n```\n").join("\n");
  const h = await open({ text: "# Rows\n\n" + text, scores: ROWS_OF.length, height: 6000 });
  await h.page.evaluate(() => document.fonts.ready);
  await sleep(400);
  const near = (a, b, why) => assert.ok(Math.abs(a - b) <= 0.5, why + ": " + a.toFixed(1) + " and " + b.toFixed(1));
  const drawn = async () => {
    const scores = await rowEnds(h.page);
    assert.equal(scores.length, ROWS_OF.length);
    scores.forEach((score, i) => {
      if (i !== 3) assert.ok(score.scrolls <= 0, ROWS_OF[i][0] + " scrolls");
    });
    return scores;
  };
  const row = async () => {
    const s = await barState(h.page, "mdm-score-rows");
    return [s.under, s.name, s.on];
  };

  // The column, which the editor opens with.
  assert.deepEqual(await row(), ["menu-score", "Full-width systems", true]);
  const column = await drawn();
  const [three, one, long, wide, never, always, full, single, tie] = column;
  near(three.rows[0], 820, "a full row does not reach the column's edge");
  near(three.rows[1], 820, "a full row does not reach the column's edge");
  // Three bars of four, at the spacing of the rows over them: three
  // quarters of the music, and the clef before it.
  const bar = (three.rows[0] - three.rows[2]) / (three.rows[0] - three.start);
  assert.ok(bar > 0.2 && bar < 0.27, "a last row of three bars under rows of four ends " + bar.toFixed(2) + " of a row early");
  assert.ok(one.rows[1] < 240, "a last bar alone was drawn out to " + one.rows[1].toFixed(1));
  near(long.rows[0], 820, "a row that needs more than 740 does not reach the column's edge");
  near(long.rows[1], 820, "a short row does not reach the column's edge");
  assert.ok(long.rows[2] < long.rows[1] - 100, "the last row was drawn out with a line of text under it");
  near(long.title, (long.rows[0] + long.start) / 2, "the title is not over the middle of the rows");
  assert.ok(wide.rows[0] > 830, "the long row fits the column, so nothing was tested: " + wide.rows[0]);
  near(wide.rows[1], 820, "the other rows went past the column, or short of it, with the one that does not fit");
  near(wide.title, 410 + wide.start / 2, "the title of a score that runs past the column is not over the column");
  assert.ok(wide.scrolls > 0, "a row longer than the column does not scroll");
  assert.ok(never.rows[1] < never.rows[0] - 5, "%%stretchlast false drew the last row out");
  near(always.rows[0], always.rows[1], "%%stretchlast true left the last row short");
  near(full.rows[0], full.rows[1], "a last row all but as full as the one over it ends short of it");
  // A score of one row is a last row: it ends where its music does, at the
  // left of a box as wide as the column, under a title over the column's
  // middle, as a short system stands on a printed page. In a box as wide as
  // its row it was centred anew at every note written under Score
  // navigation, and moved by half a note (SM71).
  assert.ok(single.rows[0] < 700, "a short score of one row was drawn out to " + single.rows[0].toFixed(1));
  near(single.box, 820, "a score of one row is not in a box as wide as the column");
  near(single.title, 410 + single.start / 2, "the title of a score of one row is not over the column");
  near(tie.rows[0], 816, "a score with a tie into the next row does not stop 4 short of the column");
  near(tie.rows[1], 816, "a score with a tie into the next row does not stop 4 short of the column");

  // On a fill the rows end where its ground begins, 12.8 units inside the
  // column on either side, and the ground beside a full row is whole; the
  // scores are drawn again as a fill comes and goes.
  await postSettings(h.page, { scoreFill: "paper" });
  await sleep(400);
  const filled = await drawn();
  near(filled[0].rows[0], 794.4, "a full row on a fill does not end where the ground begins");
  near(filled[8].rows[0], 790.4, "a tie into the next row on a fill does not stop 4 short of the ground");
  const ground = await h.page.evaluate(() => parseFloat(getComputedStyle(document.querySelector("#app .mdm-score code.language-abc")).paddingLeft));
  assert.ok(Math.abs(ground - 0.8 * 16 * PAGE) < 0.05, "the ground beside a full row on a fill is " + ground);
  await postSettings(h.page, { scoreFill: "none" });
  await sleep(400);
  near((await rowEnds(h.page))[0].rows[0], 820, "the rows did not go back to the column's edge as the fill went");

  // Under Score navigation the rows end where the longest does, for the
  // room its chrome stands in past the end of a line (layScoreOut), and at
  // the column again as the mode goes.
  await pressBar(h.page, "mdm-score-navigation");
  await sleep(500);
  const mode = await rowEnds(h.page);
  near(mode[0].rows[0], 740, "under the score mode, a row at the column leaves no room for the chrome");
  near(mode[0].rows[1], 740, "under the score mode, a row at the column leaves no room for the chrome");
  near(mode[2].rows[1], mode[2].rows[0], "under the score mode, a short row does not go to the end of the long one");
  await pressBar(h.page, "mdm-score-navigation");
  await sleep(500);
  (await rowEnds(h.page)).forEach((score, i) => {
    assert.equal(score.rows.length, column[i].rows.length);
    score.rows.forEach((end, r) => near(end, column[i].rows[r], "out of the score mode again, row " + (r + 1) + " of " + ROWS_OF[i][0]));
  });

  // The row asks the host, and the scores are drawn again as the answer
  // comes back, and not before.
  await pressBar(h.page, "mdm-score-rows");
  await sleep(200);
  assert.deepEqual((await setSettingPosts(h.page)).pop(), { type: "setSetting", key: "scoreRows", value: "longest" });
  near((await rowEnds(h.page))[0].rows[0], 820, "the rows moved before the host answered");
  await postSettings(h.page, { scoreRows: "longest" });
  await sleep(400);
  assert.deepEqual(await row(), ["menu-score", "Full-width systems", false]);
  const longest = await drawn();
  near(longest[0].rows[0], 740, "rows that fit abcjs's width were widened");
  near(longest[0].rows[1], 740, "rows that fit abcjs's width were widened");
  assert.ok(longest[0].rows[2] < 600, "the last of four, four and three was drawn out");
  assert.ok(longest[2].rows[0] > 745 && longest[2].rows[0] < 815, "nothing needed more than 740, or it went to the column: " + longest[2].rows[0]);
  near(longest[2].rows[1], longest[2].rows[0], "a short row does not go to the end of the long one");
  near(longest[3].rows[1], 820, "with a row past the column, the others are not at its edge");
  near(longest[8].rows[0], 740, "a tie into the next row moved the end of the rows");
  near(longest[7].box, 740, "a score of one row is not in abcjs's box of 740");
  // And back.
  await postSettings(h.page, { scoreRows: "column" });
  await sleep(400);
  near((await rowEnds(h.page))[0].rows[0], 820, "the rows did not go back to the column");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("an edited score keeps no card behind it, in either theme", { skip }, async () => {
  // Vditor stamped `hljs` on the <code> of every block it re-rendered, a score
  // among them, and the card rule for code blocks then matched it: from the
  // first edit inside a score block the score sat on a card, invisible under a
  // light theme and plainly there under a dark one. Here an edit rebuilds the
  // score widget from the new source, and the rebuilt one must draw on
  // nothing as well.
  for (const theme of ["dark", "light"]) {
    const h = await open({ seed: { settings: { theme: theme, scoreFill: "none" } } });
    const score = () =>
      h.page.evaluate(() => {
        const code = document.querySelector("#app code.language-abc");
        return {
          source: code.closest(".mdm-score").getAttribute("data-mdm-source"),
          background: getComputedStyle(code).backgroundColor,
          engraved: !!code.querySelector("svg"),
        };
      });
    const fresh = await score();
    assert.match(fresh.background, /rgba\(0, 0, 0, 0\)|transparent/, theme + " fresh");
    // The edit, the way the user makes it: the caret into the score's source
    // (the title line of the first block), type, then take the caret out so
    // the block closes again.
    const at = await posOf(h.page, "vibrating string", "vibrating string".length);
    await setSelection(h.page, at);
    await sleep(400);
    const opened = await h.page.evaluate(() => ({
      source: document.querySelectorAll("#app .cm-line.mdm-code-line.mdm-src-line").length,
      widget: !!document.querySelector("#app .mdm-score code.language-abc svg"),
    }));
    assert.ok(opened.source > 0, theme + ": the caret did not open the score's source");
    assert.equal(opened.widget, true, theme + ": the score went away while its source is open");
    await h.page.keyboard.type(" ");
    await sleep(600);
    await setSelection(h.page, await posOf(h.page, "This document"));
    await sleep(900);
    const edited = await score();
    // The widget was rebuilt from the edited source (the new engine's
    // counterpart of the hljs stamp: proof the block went through an edit).
    assert.match(edited.source, /vibrating string \n/, theme + ": the score was not re-engraved");
    assert.equal(edited.engraved, true, theme + ": no score after the edit");
    assert.match(
      edited.background,
      /rgba\(0, 0, 0, 0\)|transparent/,
      theme + " after the edit: " + edited.background
    );
    await h.close();
  }
});

test("the Scores at the left row of the Score menu moves narrow scores to the margin", { skip }, async () => {
  const h = await open({ text: NARROW_TITLE });
  const narrow = async () => (await scoreBoxes(h.page))[0];
  const row = async () => {
    const s = await barState(h.page, "mdm-score-align");
    return [s.under, s.name, s.on];
  };

  const centred = await narrow();
  assert.ok(centred.width < centred.paneWidth - 20, "the fixture is not narrow");
  assert.ok(
    Math.abs(centred.left - centred.right) < 1,
    "not centred: " + centred.left + " vs " + centred.right
  );
  // The row is named for what it turns on, and is not ticked while the
  // scores are centred, which is what the editor opens with.
  assert.deepEqual(await row(), ["menu-score", "Scores at the left", false]);

  await pressBar(h.page, "mdm-score-align");
  await sleep(200);
  assert.deepEqual(await setSettingPosts(h.page), [
    { type: "setSetting", key: "scoreAlign", value: "left" },
  ]);
  // The webview never repaints itself: the value comes back from the host.
  assert.ok((await narrow()).left > 1, "moved before the host answered");

  await postSettings(h.page, { scoreAlign: "left" });
  await h.page.waitForFunction(() =>
    document.getElementById("app").classList.contains("mdm-score--left")
  );
  assert.ok((await narrow()).left < 1, "did not reach the margin");
  assert.deepEqual(await row(), ["menu-score", "Scores at the left", true]);
  // Pressed while it is ticked, it asks for the centre again.
  await pressBar(h.page, "mdm-score-align");
  await sleep(200);
  assert.deepEqual((await setSettingPosts(h.page)).pop(), { type: "setSetting", key: "scoreAlign", value: "center" });
  await h.close();
});

// Two switches align something, the prose and the scores, and they are on one
// bar: the text one draws the justify glyph and the score one a quarter note
// between two lines of text, at the left, which is the owner's pick in
// design-text-align-icon.html. It used to draw the bars of a text-alignment
// glyph; and while it was a button it drew the note where the press would
// put the scores, in the middle while they stood at the left, where the row
// it is now wears the one drawing of what it is named for. So no two
// controls of the bar may draw the same glyph, a button, a row of a menu or
// a legend of one (Rest of given length wears the eighth rest, 2026-10-15),
// but for the outline, which is one switch in two places and wears one
// glyph in both; and the note keeps the
// two corrections the owner asked for: its
// stem on the head's rightmost point and down to the head's centre, where a
// stem stood off the head and stopped short left a notch that read as a gap,
// the stem and the lines of text sharing one weight, a small step heavier than
// the playhead toggle's rules.
test("every button and every row draws a glyph of its own, and the row of the scores' place draws a note", { skip }, async () => {
  const h = await open({ scores: 0 });
  const glyphs = await h.page.$$eval("#app .mdm-toolbar .mdm-btn > svg, #app .mdm-word + .mdm-menu .mdm-menu__icon > svg", (els) =>
    els.map((svg) => ({ name: svg.closest("[data-type]").getAttribute("data-type"), svg: svg.outerHTML.replace(/\s+/g, " ") }))
  );
  const seen = new Map();
  // A control in two places draws one glyph in both: a button of the row of
  // favorites and the row of a menu it is, under the same name, and the
  // levels' button with the first of the levels, and the Alignment button
  // with the first of its sides, whichever of the two comes first in the
  // page (the Heading row of the Paragraph menu has stood before the levels
  // since 2026-12-07); the outline's button and its row of Page below. The
  // row is read put away, as the harness opens.
  const twin = { headings: "heading-1", "heading-1": "headings", alignment: "align-center", "align-center": "alignment" };
  for (const g of glyphs) {
    if (g.name === "page-outline") {
      assert.equal(seen.get(g.svg), "outline", "the outline's row does not draw the outline's glyph");
      continue;
    }
    if (seen.has(g.svg) && (seen.get(g.svg) === g.name || seen.get(g.svg) === twin[g.name])) continue;
    assert.ok(!seen.has(g.svg), g.name + " draws the glyph of " + seen.get(g.svg));
    seen.set(g.svg, g.name);
  }
  assert.ok(glyphs.length > 30 && seen.has(glyphs.find((g) => g.name === "mdm-text-align").svg),
    "the bar was not read: " + glyphs.map((g) => g.name));

  const note = () =>
    h.page.$eval('#app .mdm-toolbar button[data-type="mdm-score-align"] svg', (svg) => {
      const e = svg.querySelector("ellipse");
      const stems = [...svg.querySelectorAll("rect")].filter((r) => +r.getAttribute("height") > +r.getAttribute("width"));
      if (!e || stems.length !== 1) return null;
      const n = (el, a) => +el.getAttribute(a);
      const tilt = /rotate\((-?[\d.]+)/.exec(e.getAttribute("transform"));
      const t = ((tilt ? +tilt[1] : 0) * Math.PI) / 180;
      const rx = n(e, "rx"), ry = n(e, "ry");
      const reach = Math.sqrt(rx * rx * Math.cos(t) ** 2 + ry * ry * Math.sin(t) ** 2);
      const s = stems[0];
      const rules = [...svg.querySelectorAll("rect")].filter((r) => r !== s);
      return {
        rules: rules.map((r) => n(r, "height")),
        stem: n(s, "width"),
        cx: n(e, "cx"),
        edge: +(n(e, "cx") + reach).toFixed(2),
        stemRight: +(n(s, "x") + n(s, "width")).toFixed(2),
        stemFoot: n(s, "y") + n(s, "height"),
        cy: n(e, "cy"),
      };
    });
  const centred = await note();
  assert.ok(centred, "the row of the scores' place does not draw a note with one stem");
  assert.ok(Math.abs(centred.stemRight - centred.edge) <= 0.02, "the stem is off the head's edge: " + JSON.stringify(centred));
  assert.ok(centred.stemFoot >= centred.cy, "the stem stops short of the head's centre: " + JSON.stringify(centred));
  // The stem and the two lines share one weight, one small step heavier than
  // the playhead toggle's rules. At 0.95 the glyph was lighter than the bar;
  // at 1.3 throughout it still wanted a little more presence.
  const follow = await h.page.$$eval('#app button[data-type="mdm-follow"] svg rect', (rs) =>
    rs.filter((r) => +r.getAttribute("width") > +r.getAttribute("height")).map((r) => +r.getAttribute("height"))
  );
  assert.equal(centred.rules.length, 2, "the note is not between two lines: " + JSON.stringify(centred));
  assert.ok(follow.length > 0, "the playhead toggle has no rules to weigh against");
  assert.deepEqual(centred.rules.concat(centred.stem),
    [follow[0] + 0.2, follow[0] + 0.2, follow[0] + 0.2],
    "the lines and stem are not a shade heavier than the playhead toggle's rules: " + JSON.stringify([centred, follow]));
  // The note stands at the left, which is what the row is named for, and is
  // the one drawing whichever way the setting is.
  assert.ok(centred.cx < 4, "the note does not stand at the left: " + JSON.stringify(centred));
  const drawn = () => h.page.$eval('#app .mdm-toolbar button[data-type="mdm-score-align"] svg', (svg) => svg.outerHTML);
  const before = await drawn();
  await postSettings(h.page, { scoreAlign: "left" });
  await h.page.waitForFunction(() => document.getElementById("app").classList.contains("mdm-score--left"));
  assert.equal(await drawn(), before, "the glyph of the row changed with the setting");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The four buttons of the block group are one drawing with four markers.
// Until 2026-09-19 the bulleted and the numbered ones had three thin rows,
// the quote three and a tall rule, and the task one two thick rows, so at
// 15px they did not read as a family; the owner asked for the task glyph's
// construction across all of them. What is held here is that construction:
// the two bars of the task glyph, the same paths at the same rows, with a
// marker of the bars' own weight in front of each. The quote's marker is
// one rule and not one a row, which is the owner's word too: a quote's bar
// is a single line down the whole of it. The figures are 5.8 units tall because the stem of DejaVu Sans
// Bold's 1 is 364/1493 of the glyph's height, which at 5.8 is 1.41, the
// bars' 1.4 (measured in the outline); a taller figure draws a heavier
// stroke than the bar beside it.
test("the four block glyphs are one drawing: the task bars, and a marker of their weight", { skip }, async () => {
  const h = await open({ scores: 0 });
  // The four are rows of the Paragraph menu, and a glyph that is not drawn
  // has no box to measure: the menu is open while they are read, with a
  // caret in the text, the menu being greyed with nobody in (atCaret).
  await setSelection(h.page, 0);
  await h.page.click('#app button[data-type="menu-paragraph"]');
  await sleep(120);
  const read = (name) =>
    h.page.$eval('#app button[data-type="' + name + '"] svg', (svg) => {
      const box = (el) => {
        const b = el.getBBox();
        return { x: +b.x.toFixed(2), y: +b.y.toFixed(2), w: +b.width.toFixed(2), h: +b.height.toFixed(2) };
      };
      return {
        paths: [...svg.querySelectorAll("path")].map((el) => el.getAttribute("d")),
        circles: [...svg.querySelectorAll("circle")].map((el) => ({
          cx: +el.getAttribute("cx"), cy: +el.getAttribute("cy"), r: +el.getAttribute("r"),
        })),
        boxes: [...svg.querySelectorAll("path")].map(box),
      };
    });
  const [task, unordered, ordered, quote] = await Promise.all(
    ["task-list", "unordered-list", "ordered-list", "quote"].map(read)
  );
  // The task glyph's bars are the two full-width paths of its four.
  const bars = task.paths.filter((d) => d.startsWith("M8.2 "));
  assert.equal(bars.length, 2, "the task glyph no longer draws two bars: " + JSON.stringify(task.paths));
  for (const [name, glyph] of [["unordered", unordered], ["ordered", ordered], ["quote", quote]]) {
    assert.deepEqual(glyph.paths.filter((d) => d.startsWith("M8.2 ")), bars,
      "the " + name + " glyph does not carry the task glyph's own bars");
  }
  // Two rows, and nothing in the middle where the third row used to be.
  const rows = task.boxes.filter((b) => b.x > 7).map((b) => +(b.y + b.h / 2).toFixed(1));
  assert.deepEqual(rows, [4, 12], "the task glyph's rows moved: " + JSON.stringify(rows));

  // The bullets: one disc a row, on one vertical, of the box's mass.
  assert.equal(unordered.circles.length, 2, "the unordered glyph does not draw two bullets");
  assert.deepEqual(unordered.circles.map((c) => c.cy), [4, 12], "the bullets are off the rows");
  assert.equal(unordered.circles[0].cx, unordered.circles[1].cx, "the bullets do not share a vertical");
  assert.equal(unordered.circles[0].r, unordered.circles[1].r, "the bullets differ in size");
  assert.ok(Math.abs(unordered.circles[0].r * 2 - 3.8) < 0.01,
    "the bullet is not the 3.8 across that carries the bars' weight: " + JSON.stringify(unordered.circles));

  // The figures: 5.8 tall, centred on the rows, hanging to the right the way
  // a numbered list hangs in the margin the editor draws it in.
  const figures = ordered.boxes.filter((b) => b.x < 7);
  assert.equal(figures.length, 2, "the ordered glyph does not draw two figures: " + JSON.stringify(ordered.boxes));
  for (const [i, f] of figures.entries()) {
    assert.ok(Math.abs(f.h - 5.8) < 0.06, "figure " + (i + 1) + " is not 5.8 tall: " + JSON.stringify(f));
    assert.ok(Math.abs(f.y + f.h / 2 - rows[i]) < 0.06,
      "figure " + (i + 1) + " is off its row: " + JSON.stringify(f));
  }
  assert.ok(Math.abs((figures[0].x + figures[0].w) - (figures[1].x + figures[1].w)) < 0.06,
    "the figures do not hang to the right: " + JSON.stringify(figures));

  // The quote: one rule down both rows, in the same marker column, at the
  // weight of the bars it stands beside. Not two, one to a row: the editor
  // draws a quote as a single line down the whole of it.
  const rules = await h.page.$$eval('#app button[data-type="quote"] svg rect', (rs) =>
    rs.map((r) => ["x", "y", "width", "height"].reduce((o, a) => ((o[a] = +r.getAttribute(a)), o), {}))
  );
  assert.equal(rules.length, 1, "the quote glyph does not draw one rule: " + JSON.stringify(rules));
  const [rule] = rules;
  assert.ok(rule.height > rule.width * 4, "the quote's marker is not a vertical rule: " + JSON.stringify(rule));
  assert.ok(Math.abs(rule.width - 1.6) < 0.01, "the quote's rule is off the bars' weight: " + JSON.stringify(rule));
  assert.ok(rule.y < rows[0] && rule.y + rule.height > rows[1],
    "the quote's rule does not run past both rows: " + JSON.stringify([rule, rows]));
  assert.ok(Math.abs(rule.x + rule.width / 2 - unordered.circles[0].cx) < 0.6,
    "the quote's rule is off the marker column: " + JSON.stringify([rule, unordered.circles[0]]));
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---------- The face of the text ----------

// Everything the face decides, in one round trip: what the document is set in,
// what the toolbar is set in (which must not move), whether the vendored file
// actually arrived, and the size KaTeX gives a formula.
//
// The arrival is measured and not read off getComputedStyle, which reports the
// declared list whether or not the file was fetched: a woff2 that 404s leaves
// the fallback drawing every word and a naive test passes for the wrong
// reason. The canvas measures a real run of glyphs in each family, and Latin
// Modern is narrower than both the fallback serif and the sans.
//
// KaTeX's size is its own 1.21em of the prose's 16px at the page's factor, as
// Chrome writes it: 17.424px at 0.9, 15.6816px at 0.81.
const KATEX_SIZE = +(16 * 1.21 * PAGE).toFixed(4) + "px";
async function faceOf(page) {
  return page.evaluate(async () => {
    await document.fonts.ready;
    const app = document.getElementById("app");
    const width = (family) => {
      const c = document.createElement("canvas").getContext("2d");
      c.font = '16px ' + family;
      return c.measureText("Take a string of length, tension and density").width;
    };
    // KaTeX's own size rule is on `.katex`, so a bare span of that class reads
    // it without needing an equation in the fixture.
    const content = document.querySelector(".cm-content");
    const probe = document.createElement("span");
    probe.className = "katex";
    probe.textContent = "x";
    content.appendChild(probe);
    const katex = getComputedStyle(probe).fontSize;
    probe.remove();
    // The factor font-size-adjust actually applies: the same run of prose
    // measured in place, then again with the adjust switched off. Declaring
    // the property is not applying it, and a computed value of "0.528" is
    // what the sheet said, not what the browser drew.
    const run = document.createElement("span");
    run.textContent = "abcdefghijklmnopqrstuvwxyz";
    run.style.cssText = "position:absolute;visibility:hidden;white-space:pre";
    content.appendChild(run);
    const withAdjust = run.getBoundingClientRect().width;
    run.style.fontSizeAdjust = "none";
    const without = run.getBoundingClientRect().width;
    run.remove();
    // The face is a list now (Page -> Font, and the A of the row of
    // favorites): the row of each face is ticked while the text is set in it.
    const font = app.querySelector('button[data-type="mdm-text-font"]');
    const tick = (id) => !!app.querySelector('button[data-type="font-' + id + '"] .mdm-swatch__tick');
    return {
      roman: app.classList.contains("mdm-text--roman"),
      text: getComputedStyle(document.querySelector(".cm-scroller")).fontFamily,
      chrome: getComputedStyle(app.querySelector(".mdm-toolbar")).fontFamily,
      arrived: document.fonts.check('16px "Latin Modern Roman"'),
      lm: width('"Latin Modern Roman"'),
      georgia: width("Georgia"),
      // Every face, not just the one a paragraph of plain prose happens to
      // ask for. They are fetched by name at start-up so that CodeMirror
      // cannot measure a character against the fallback and draw the caret
      // where the text is not; left to be fetched when layout first wants
      // them, only the roman comes up loaded and the other three arrive
      // whenever a bold or an italic is first drawn.
      faces: [...document.fonts]
        .filter((f) => f.family === "Latin Modern Roman")
        .map((f) => f.style + "/" + f.weight + "=" + f.status)
        .sort(),
      adjust: getComputedStyle(content).fontSizeAdjust,
      factor: +(withAdjust / without).toFixed(3),
      katex,
      ticked: tick("roman"),
      sansTicked: tick("sans"),
      name: Array.from(font.childNodes)
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent)
        .join(""),
    };
  });
}

test("the text is set in the roman, and the Font list hands it back to the sans", { skip }, async () => {
  const h = await open({ text: EXAMPLE });

  const first = await faceOf(h.page);
  // Nothing was clicked: this is what mdm.textFont is worth on a fresh editor.
  assert.ok(first.roman, "the editor did not come up in the roman");
  assert.match(first.text, /Latin Modern Roman/);
  assert.ok(first.arrived, "the face was declared but never loaded");
  assert.deepEqual(
    first.faces,
    [
      "italic/400=loaded",
      "italic/700=loaded",
      "normal/400=loaded",
      "normal/700=loaded",
    ],
    "a face was left to be fetched when something first needs it: " +
      JSON.stringify(first.faces)
  );
  assert.ok(
    Math.abs(first.lm - first.georgia) > 5,
    "the roman measures like its own fallback, so the woff2 did not arrive: " +
      first.lm + " vs " + first.georgia
  );
  // The chrome is the application's and not the page's: the toolbar keeps the
  // interface sans whichever face the words are in.
  assert.match(first.chrome, /-apple-system/);
  assert.ok(!/Latin Modern/.test(first.chrome), "the roman reached the toolbar");
  // The roman is drawn at the reading size the sans had. Its x-height is
  // 0.431 em against the sans's 0.528, so at a bare `font-size: 16px` it reads
  // about a fifth small and takes the page out of proportion: the headings are
  // ems of the same 16px and keep their size, and the text abcjs draws in a
  // score is its own pixels. font-size-adjust leaves the computed size at 16px
  // and scales the glyphs, so every em in the sheet stays where it was.
  assert.equal(first.adjust, "0.528", "the roman is left at its own x-height");
  // Declared is not applied: this is the factor the browser actually drew at,
  // measured, against the 0.528/0.431 = 1.225 the two faces ask for.
  assert.ok(
    first.factor > 1.2 && first.factor < 1.25,
    "the adjust was declared but not applied: factor " + first.factor
  );
  // And KaTeX is left exactly as it ships. Its 1.21 is the compensation a
  // Computer Modern needs beside a sans, and with the words now drawn at the
  // sans's x-height that is the measurement it was made against. The vendored
  // sheet's `font` shorthand keeps the adjust off the maths by itself.
  assert.equal(first.katex, KATEX_SIZE, "the maths was resized under the roman");
  // The face is chosen from a list, Font in the Page menu (and the A of the
  // row of favorites, which opens the same rows), each face by the name a
  // reader would call it, the one the text is set in ticked: from the first
  // opening the roman, since it is what the editor opens in. It was a
  // switch, "LaTeX font", until the row gave it a button (2026-11-16).
  assert.equal(first.name, "Font");
  assert.ok(first.ticked, "the roman is not ticked on the face the editor opens in");
  assert.ok(!first.sansTicked, "the sans is ticked with the text in the roman");

  await pressBar(h.page, "font-sans");
  await sleep(200);
  assert.deepEqual(await setSettingPosts(h.page), [
    { type: "setSetting", key: "textFont", value: "sans" },
  ]);
  // The webview never repaints itself: the value comes back from the host.
  assert.ok((await faceOf(h.page)).roman, "moved before the host answered");

  await postSettings(h.page, { textFont: "sans" });
  await h.page.waitForFunction(
    () => !document.getElementById("app").classList.contains("mdm-text--roman")
  );
  const second = await faceOf(h.page);
  assert.match(second.text, /-apple-system/);
  assert.ok(!/Latin Modern/.test(second.text), "the roman stayed on the text");
  // The sans is drawn at its own size, with no adjust of any kind, and the
  // maths is the 1.21 it always was on both sides of the switch.
  assert.equal(second.adjust, "none", "the sans came out adjusted");
  assert.equal(second.factor, 1, "something is scaling the sans");
  assert.equal(second.katex, KATEX_SIZE, "the maths did not stay at 1.21");
  assert.ok(!second.ticked, "the roman is still ticked with the text in the sans");
  assert.ok(second.sansTicked, "the sans is not ticked with the text in it");
  assert.equal(second.name, "Font");

  assert.deepEqual(h.errors, []);
  await h.close();
});

// The memory of the switch, the other way round: an editor opened on a seeded
// `mdm.textFont` comes up in the sans with nothing clicked, the way a document
// reopens in the face it was left in.
test("an editor left in the sans comes back in the sans", { skip }, async () => {
  const h = await open({ text: EXAMPLE, seed: { settings: { textFont: "sans" } } });
  const face = await faceOf(h.page);
  assert.ok(!face.roman, "the seeded sans did not survive the opening");
  assert.match(face.text, /-apple-system/);
  assert.equal(face.adjust, "none");
  assert.equal(face.katex, KATEX_SIZE);
  assert.ok(!face.ticked, "the roman came up ticked over a text in the sans");
  assert.ok(face.sansTicked, "the sans did not come up ticked");
  assert.equal(face.name, "Font");
  await pressBar(h.page, "font-roman");
  await sleep(200);
  assert.deepEqual(await setSettingPosts(h.page), [
    { type: "setSetting", key: "textFont", value: "roman" },
  ]);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---------- The music's characters ----------

// The notes, rests and accidentals the symbol panel writes are drawn from the
// editor's own faces, the "MDM Music" family of style.css: Noto Music for the
// notes, the rests, the beamed pairs and the double flat and double sharp,
// and KaTeX's roman for the flat, the natural and the sharp (the owner's pick
// of 2026-11-21, C of design/design-music-face.html). Before it they came from
// the computer, and a Mac has no face with the notes and the rests: every one
// of them was a blank cell of the panel and a gap in the text, drawn with the
// blank the roman has for a character it lacks (2026-11-20). Read with
// CSS.getPlatformFontsForNode, which names the face that drew each glyph and
// whether it was a web face: on the Linux the suite was written on Noto Music
// is installed, and the system's copy is not the editor's (MF1).
const MUSIC_LINES = {
  notes: "\u{1D15C}\u{1D15D}\u{1D15E}\u{1D15F}\u{1D160}\u{1D161}\u{1D162}\u{1D163}\u{1D164}",
  rests: "\u{1D13B}\u{1D13C}\u{1D13D}\u{1D13E}\u{1D13F}\u{1D140}\u{1D141}\u{1D142}",
  more: "♫♬\u{1D12B}\u{1D12A}♩♪",
  signs: "♭♮♯",
};
const KATEX_SIGNS = ["symbol-flat", "symbol-natural", "symbol-sharp"];

// The faces that drew the glyphs of every element a selector finds, as
// "Family*" for a web face and "Family" for one of the system's, with how
// many glyphs each drew.
async function drawnBy(page, selector) {
  const s = await page.target().createCDPSession();
  await s.send("DOM.enable");
  await s.send("CSS.enable");
  const doc = await s.send("DOM.getDocument", { depth: -1 });
  const ids = (await s.send("DOM.querySelectorAll", { nodeId: doc.root.nodeId, selector })).nodeIds;
  const out = [];
  for (const id of ids) {
    const { fonts } = await s.send("CSS.getPlatformFontsForNode", { nodeId: id });
    const { attributes } = await s.send("DOM.getAttributes", { nodeId: id });
    const at = attributes.indexOf("data-type");
    out.push({
      type: at >= 0 ? attributes[at + 1] : null,
      faces: Object.fromEntries(fonts.map((f) => [f.familyName + (f.isCustomFont ? "*" : ""), f.glyphCount])),
    });
  }
  await s.detach();
  return out;
}

test("the music symbols are drawn from the editor's own faces, in the panel and in the text, in either face of the prose (MF1)", { skip }, async () => {
  const text = Object.values(MUSIC_LINES).join("\n\n") + "\n\nThe end.\n";
  for (const face of ["roman", "sans"]) {
    const h = await open({ text, scores: 0, seed: { settings: { textFont: face } } });
    try {
      // The caret on the last line, away from the four read here.
      await setSelection(h.page, text.length - 1);
      await h.page.evaluate(() => document.fonts.ready);
      await sleep(200);
      // Both lists in document order, so the n-th text is the n-th line read.
      const texts = await h.page.$$eval("#app .cm-line", (els) => els.map((e) => e.textContent));
      const lines = await drawnBy(h.page, "#app .cm-line");
      for (const [name, chars] of Object.entries(MUSIC_LINES)) {
        const line = lines[texts.indexOf(chars)];
        assert.ok(line, face + ": no line reads the " + name + ": " + JSON.stringify(texts));
        // Every glyph of the line from the one face, the code face aside: a
        // line of CodeMirror's draws one glyph of it, whatever the line holds
        // (Menlo on this Mac, measured on the line of "The end." as well).
        const wanted = name === "signs" ? "KaTeX_Main*" : "Noto Music*";
        const drawn = Object.keys(line.faces).filter((f) => !/mono|menlo|courier|consol/i.test(f));
        assert.deepEqual(drawn, [wanted], face + ": the " + name + " are not drawn from " + wanted + " alone: " + JSON.stringify(line.faces));
        assert.equal(line.faces[wanted], Array.from(chars).length, face + ": a glyph of the " + name + " is missing: " + JSON.stringify(line.faces));
      }
      await pressBar(h.page, "insert-symbol");
      await sleep(200);
      const cells = await drawnBy(h.page, "#app .mdm-menu--glyphs .mdm-menu__glyph");
      assert.equal(cells.length, 29, face + ": the panel does not hold its 29 cells");
      for (const cell of cells) {
        const wanted = KATEX_SIGNS.includes(cell.type) ? "KaTeX_Main*" : "Noto Music*";
        assert.deepEqual(Object.keys(cell.faces), [wanted], face + ": " + cell.type + " is not drawn from " + wanted + " alone: " + JSON.stringify(cell.faces));
      }
      assert.deepEqual(h.errors, []);
    } finally {
      await h.close();
    }
  }
});

// ---------- Justified text ----------

// Each kind of line that wraps, written long enough to take several rows of a
// 500 px column: the three kinds of prose, which justify, and the two that do
// not, a heading and a comment. And the source of a table with a caret in it,
// which is written as long and does not wrap at all: it stands on a card, as
// the source of a block of code does, and keeps its line whole, the end of it
// reached by scrolling the card (2026-09-23).
const JUSTIFY_DOC = [
  "# A heading written long enough to wrap over two rows of the narrow column, which is the point",
  "",
  "A paragraph of prose written long enough to run over several rows of the column, so that the spaces between its words have to be widened on every row but the last one for its lines to reach the right edge of the text.",
  "",
  "- A list item written long enough to run over several rows of the column, so that its rows are set to both edges of the text as a paragraph is.",
  "",
  "> A quotation written long enough to run over several rows of the column, so that its rows are set to both edges of the text as a paragraph is.",
  "",
  "| A table cell written long enough to wrap its source line over two rows of the column | and a second |",
  "| --- | --- |",
  "| one | two |",
  "",
  "<!-- A comment written long enough to wrap its source line over two rows of the column, which is what this one is written to do -->",
  "",
].join("\n");

// The rows of every wrapping line, each as the gap it leaves before the right
// edge of the line's content box and the word it ends on, keyed by how the
// line opens. The last row of a line is left out: justification leaves it
// alone. A row counts as new half a line below the one before, and a space is
// not ink, so a row's right edge is its last visible character's.
function rowsOf(page) {
  return page.evaluate(() => {
    const out = {};
    document.querySelectorAll("#app .cm-line").forEach((el) => {
      const cs = getComputedStyle(el);
      const right = el.getBoundingClientRect().right - parseFloat(cs.paddingRight);
      const half = parseFloat(cs.lineHeight) / 2;
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const rows = [];
      let n;
      while ((n = walk.nextNode())) {
        for (let i = 0; i < n.data.length; i++) {
          const rg = document.createRange();
          rg.setStart(n, i);
          rg.setEnd(n, i + 1);
          const r = rg.getClientRects()[0];
          if (!r || !r.width) continue;
          let row = rows[rows.length - 1];
          if (!row || r.top > row.top + half) {
            row = { top: r.top, right: -Infinity, text: "" };
            rows.push(row);
          }
          row.text += n.data[i];
          if (/\S/.test(n.data[i])) row.right = Math.max(row.right, r.right);
        }
      }
      if (rows.length < 2) return;
      out[el.textContent.replace(/^[#>|•\s-]+/, "").slice(0, 12)] = rows.slice(0, -1).map((row) => ({
        gap: +(right - row.right).toFixed(1),
        end: row.text.trim().split(/\s+/).pop(),
      }));
    });
    return out;
  });
}

const PROSE_KEYS = ["A paragraph ", "A list item ", "A quotation "];

test("the prose is justified to both edges, and the Justified text row sets it ragged on the same breaks", { skip }, async () => {
  const h = await open({ text: JUSTIFY_DOC, scores: 0, height: 900 });
  await h.page.setViewport({ width: 600, height: 900 });
  // The table's source, which is only there with a caret in the table, and
  // the comment, out of sight while you read since 2026-11-26 (it draws
  // nothing on the page), shown by a caret of its own.
  await setSelection(h.page, [{ anchor: JUSTIFY_DOC.indexOf("| one") }, { anchor: JUSTIFY_DOC.indexOf("<!-- A comment") + 5 }]);
  await sleep(300);

  const btn = '#app button[data-type="mdm-text-align"]';
  // The row is named for what it turns on and ticked while the text is
  // justified, and its glyph is the justify one (three rows to both edges and
  // a short last one) whichever way the text is set. As a button it worked
  // as the score alignment toggle does, its glyph and tip naming what the
  // click led to and changing with it; a row has a tick to say the state.
  const state = () =>
    h.page.$eval(btn, (b) => {
      const widths = Array.from(b.querySelectorAll(".mdm-menu__icon svg rect")).map((r) => +r.getAttribute("width"));
      return {
        justify: document.getElementById("app").classList.contains("mdm-text--justify"),
        ticked: !!b.querySelector(".mdm-swatch__tick"),
        name: Array.from(b.childNodes)
          .filter((n) => n.nodeType === 3)
          .map((n) => n.textContent)
          .join(""),
        glyph: widths.slice(0, 3).every((w) => w === 14) ? "justify" : "ragged",
      };
    });

  // Nothing was clicked: justified is what mdm.textAlign is worth on a fresh
  // editor.
  assert.deepEqual(await state(), { justify: true, ticked: true, name: "Justified text", glyph: "justify" });
  const justified = await rowsOf(h.page);
  for (const key of PROSE_KEYS) {
    assert.ok(justified[key] && justified[key].length >= 2, key + "did not wrap: " + JSON.stringify(justified));
    for (const row of justified[key]) {
      assert.ok(Math.abs(row.gap) < 1, key + "has a row " + row.gap + "px short of the edge: " + JSON.stringify(justified[key]));
    }
  }
  // A heading and a comment are set as typed: they wrap, and their rows are
  // the rows they have ragged, read below once the row has been pressed. A
  // first row that ended more than 5 px short of the edge was the sign until
  // the page was set at 0.81, where the comment's ends 2.8 px short, ragged
  // and in the code face, because its next word does not fit the room left
  // (measured 2026-11-26: its spaces 6.65 px wide, as in its last row).
  const TYPED_KEYS = ["A heading wr", "<!-- A comme"];
  for (const key of TYPED_KEYS) {
    assert.ok(justified[key], key + " did not wrap: " + JSON.stringify(Object.keys(justified)));
  }
  // And the source of the table more so: its line is one row, and what does
  // not fit the column is held by the card and not by a second row.
  assert.ok(!justified["A table cell"], "the source of the table wrapped: " + JSON.stringify(justified["A table cell"]));
  const tableRow = await h.page.evaluate(() => {
    const line = Array.from(document.querySelectorAll("#app .cm-line.mdm-table-line")).find((l) => l.textContent.indexOf("A table cell") >= 0);
    return line ? { held: line.scrollWidth - line.clientWidth } : null;
  });
  assert.ok(tableRow && tableRow.held > 0, "the long row of the table is not held by its card: " + JSON.stringify(tableRow));

  // A caret on the first row of the paragraph, three quarters of the way
  // along it, where the spaces before it are widened: the drawn caret has to
  // follow its letter when they close up again. Found on the row as it is
  // drawn: a place counted in characters (60 before "reach the right") fell
  // at the head of a row once the page was set at 0.9, where nothing moves.
  const at = await h.page.evaluate(() => {
    const view = window.__mdm.view;
    const head = view.coordsAtPos(view.state.doc.toString().indexOf("A paragraph of prose"));
    const box = view.contentDOM.getBoundingClientRect();
    return view.posAtCoords({ x: box.left + box.width * 0.75, y: (head.top + head.bottom) / 2 });
  });
  // With a second caret in the comment, which keeps it in sight for the
  // ragged rows read below (it is out of sight while no caret is in it,
  // 2026-11-26).
  await setSelection(h.page, [{ anchor: at }, { anchor: JUSTIFY_DOC.indexOf("<!-- A comment") + 5 }]);
  await sleep(300);
  const caret = () =>
    h.page.evaluate((pos) => {
      const drawn = document.querySelector("#app .cm-cursor-primary, #app .cm-cursor");
      return {
        drawn: drawn ? +drawn.getBoundingClientRect().left.toFixed(1) : null,
        letter: +window.__mdm.view.coordsAtPos(pos).left.toFixed(1),
      };
    }, at);
  const before = await caret();
  assert.ok(before.drawn !== null && Math.abs(before.drawn - before.letter) < 1.5, "the caret is off its letter: " + JSON.stringify(before));

  await pressBar(h.page, "mdm-text-align");
  await sleep(200);
  assert.deepEqual((await setSettingPosts(h.page)).pop(), { type: "setSetting", key: "textAlign", value: "left" });
  // The webview never repaints itself: the value comes back from the host.
  assert.equal((await state()).justify, true, "the text moved before the host answered");

  await postSettings(h.page, { textAlign: "left" });
  await h.page.waitForFunction(() => !document.getElementById("app").classList.contains("mdm-text--justify"));
  await sleep(100);
  assert.deepEqual(await state(), { justify: false, ticked: false, name: "Justified text", glyph: "justify" });
  const ragged = await rowsOf(h.page);
  for (const key of PROSE_KEYS) {
    assert.ok(ragged[key].some((row) => row.gap > 3), key + "stayed justified: " + JSON.stringify(ragged[key]));
    // The same breaks: justification widens the spaces of the rows a line
    // already has and never moves a word from one row to another.
    assert.deepEqual(
      ragged[key].map((row) => row.end),
      justified[key].map((row) => row.end),
      key + "breaks on different words ragged and justified"
    );
  }
  for (const key of TYPED_KEYS) {
    assert.deepEqual(justified[key], ragged[key], key + " was justified: " + JSON.stringify(justified[key]) + " where ragged it is " + JSON.stringify(ragged[key]));
  }
  const after = await caret();
  assert.ok(Math.abs(after.letter - before.letter) > 3, "the letter under the caret did not move; nothing was tested: " + JSON.stringify([before, after]));
  assert.ok(Math.abs(after.drawn - after.letter) < 1.5, "the caret stayed where the justified letter was: " + JSON.stringify(after));

  // And back, a press on the row that is no longer ticked.
  await pressBar(h.page, "mdm-text-align");
  await sleep(200);
  assert.deepEqual((await setSettingPosts(h.page)).pop(), { type: "setSetting", key: "textAlign", value: "justify" });
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The memory of the switch: an editor opened on a ragged `mdm.textAlign`
// comes up ragged, the way a document reopens as it was left.
test("an editor left ragged comes back ragged", { skip }, async () => {
  const h = await open({ text: JUSTIFY_DOC, scores: 0, height: 900, seed: { settings: { textAlign: "left" } } });
  await h.page.setViewport({ width: 600, height: 900 });
  await sleep(300);
  assert.equal(
    await h.page.evaluate(() => document.getElementById("app").classList.contains("mdm-text--justify")),
    false,
    "the seeded ragged right did not survive the opening"
  );
  const rows = await rowsOf(h.page);
  assert.ok(rows["A paragraph "].some((row) => row.gap > 3), "the paragraph came up justified");
  assert.equal((await barState(h.page, "mdm-text-align")).on, false, "the row came up ticked over a ragged text");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---------- The syntax palette ----------

// A palette shaped the way the host sends it (theme.js), with colours nothing
// else in the sheets uses, so a computed value can only have come from here.
function palette(kind) {
  return {
    kind: kind,
    colors: {
      base: "#112233",
      bg: "#445566",
      comment: "#010203",
      string: "#040506",
      number: "#070809",
      keyword: "#0a0b0c",
      attr: "#0d0e0f",
      name: "#101112",
      type: "#131415",
      variable: "#161718",
    },
  };
}

// The custom properties as they stand on #app: "" for a slot the webview left
// to the fallbacks in style.css.
function synVars(page) {
  return page.evaluate(() => {
    const root = document.getElementById("app");
    const out = {};
    ["base", "bg", "comment", "string", "number", "keyword", "attr", "name", "type", "variable"]
      .forEach((slot) => {
        out[slot] = root.style.getPropertyValue("--mdm-syn-" + slot);
      });
    return out;
  });
}

// Where the slots are spent: the colour of a YAML key of the header (the
// `attr` slot) and of a keyword of the python block (the `keyword` slot), as
// the CodeMirror highlight style paints the token spans.
function paintedCode(page) {
  return page.evaluate(() => {
    const token = (lineSel, word) =>
      Array.from(document.querySelectorAll(lineSel + " span")).find(
        (s) => s.textContent === word
      );
    const key = token("#app .cm-line.mdm-fm-line", "title");
    const keyword = token("#app .cm-line.mdm-code-line", "def");
    return {
      attr: key ? getComputedStyle(key).color : null,
      keyword: keyword ? getComputedStyle(keyword).color : null,
    };
  });
}

test("the palette of the theme in use paints the code", { skip }, async () => {
  // A named theme and not one of the three MDM looks: those are the editor's
  // own and no palette is spent on them (the test under this one pins that).
  const h = await open({
    seed: {
      settings: { theme: "Solarized Light" },
      themes: [{ name: "Solarized Light", kind: "light" }],
      palette: palette("light"),
      side: "light",
    },
  });
  const vars = await synVars(h.page);
  assert.deepEqual(vars, palette("light").colors);
  // And they are spent: the YAML keys of the header take the `attr` colour,
  // which is the slot the whole mechanism was built for, and the keywords of
  // the code the `keyword` one.
  assert.deepEqual(await paintedCode(h.page), {
    attr: "rgb(13, 14, 15)",
    keyword: "rgb(10, 11, 12)",
  });
  await h.close();
});

test("the editor's own looks take no palette at all", { skip }, async () => {
  // MDM Light, MDM Dark and MDM White are looks of this editor rather than of
  // a theme, which is what their names say: a palette from a dark VS Code
  // theme, with the editor on the dark side where it would otherwise be
  // usable, is still not spent on MDM Dark.
  const h = await open({
    seed: { settings: { theme: "dark" }, palette: palette("dark") },
  });
  assert.deepEqual(
    await synVars(h.page),
    Object.fromEntries(Object.keys(palette("dark").colors).map((k) => [k, ""])),
    "a theme painted one of the editor's own looks"
  );
  // What paints it instead: Monokai's keyword colour, baked into style.css as
  // the dark fallback, over the ground MDM Dark carries, which is the
  // editor.background of Dark 2026 and not Monokai's own #272822. The grounds
  // the reader sees are mixes of it (the page is that background carried 6%
  // towards the ink, the card the panel material over the page), so what is
  // read here is the value they are all derived from.
  assert.equal((await paintedCode(h.page)).keyword, "rgb(249, 38, 114)");
  assert.equal(
    await h.page.evaluate(() =>
      getComputedStyle(document.getElementById("app"))
        .getPropertyValue("--mdm-syn-bg")
        .trim()
    ),
    "#121314",
    "MDM Dark is not standing on Dark 2026's ground"
  );
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a palette from the other side is dropped, fallbacks stay", { skip }, async () => {
  // The editor held to the light side by a named light theme, with a palette
  // read off a dark one: dark syntax colours on a light ground are
  // unreadable, so it is dropped.
  const h = await open({
    seed: {
      settings: { theme: "Solarized Light" },
      themes: [{ name: "Solarized Light", kind: "light" }],
      palette: palette("dark"),
      side: "light",
    },
  });
  const vars = await synVars(h.page);
  assert.deepEqual(
    vars,
    Object.fromEntries(Object.keys(palette("light").colors).map((k) => [k, ""]))
  );
  // stackoverflow-light, the fallback in style.css for the light side.
  assert.deepEqual(await paintedCode(h.page), {
    attr: "rgb(1, 86, 146)",
    keyword: "rgb(1, 86, 146)",
  });
  await h.close();
});

test("a palette message repaints the code with no document update", { skip }, async () => {
  const h = await open({
    seed: {
      settings: { theme: "Solarized Light" },
      themes: [{ name: "Solarized Light", kind: "light" }],
      side: "light",
    },
  });
  // Nothing seeded: the editor opens on the fallbacks.
  assert.equal((await synVars(h.page)).string, "");
  await h.page.evaluate((p) => {
    window.postMessage({ type: "palette", palette: p, side: "light" }, "*");
  }, palette("light"));
  await sleep(300);
  assert.deepEqual(await synVars(h.page), palette("light").colors);
  assert.equal((await paintedCode(h.page)).keyword, "rgb(10, 11, 12)");
  // And a palette that no longer matches the side is taken back off.
  await h.page.evaluate((p) => {
    window.postMessage({ type: "palette", palette: p, side: "light" }, "*");
  }, palette("dark"));
  await sleep(300);
  assert.equal((await synVars(h.page)).string, "");
  assert.equal((await paintedCode(h.page)).keyword, "rgb(1, 86, 146)");
  await h.close();
});

test("a named theme brings its own side, palette and all", { skip }, async () => {
  // mdm.theme holding the name of a dark VS Code theme: the host says which
  // side it sits on, and the editor follows it without any VS Code theme kind
  // on the body.
  const h = await open({
    seed: {
      settings: { theme: "Monokai" },
      themes: [{ name: "Monokai", kind: "dark" }],
      palette: palette("dark"),
      side: "dark",
    },
  });
  assert.equal(
    await h.page.evaluate(() =>
      document.getElementById("app").classList.contains("mdm--dark")
    ),
    true,
    "the editor did not follow the theme to the dark side"
  );
  assert.deepEqual(await synVars(h.page), palette("dark").colors);
  assert.equal((await paintedCode(h.page)).keyword, "rgb(10, 11, 12)");
  await h.close();
});

// The small caps button and the heading button both say "this letter, and
// another one of it", and they are now in the same arrangement: a row. The
// heading's is the glyph its button wore, on the first of the levels in the
// Paragraph menu since 2026-10-13, and the small caps' is in the Format menu,
// so the two are no longer side by side; they are still the one pair of
// letters each. The
// owner read the stacked pair that shipped before as the heading button
// twice on 2026-09-19 and then picked the row that answers it with the
// letters instead (G of design/design-smallcaps-icon.html, `aA`). So what
// keeps them apart is the heights: the heading is one shape at two heights,
// small caps is two shapes at one, because a small cap IS a capital at the
// x-height. The placement is held too, since it was measured and not
// guessed (design/design-smallcaps-placement.html): the pair sits on the
// heading's baseline and not above it.
test("the small caps glyph sets two shapes at one height, where the heading glyph sets one shape at two", { skip }, async () => {
  const h = await open({ scores: 0 });
  // Measured in the 16x16 the viewBox sets, and through the matrix that
  // takes the path there: `getBBox()` alone reads a path in its own space,
  // so a `transform` on the glyph or on a group inside it moves the drawing
  // and not the numbers, and the placement below would pass on an icon that
  // had visibly floated off the row (seen, mutating this on 2026-09-19).
  // The rows under the words: the row of favorites carries the levels'
  // glyph again (its Heading button's rows, and the »'s), drawn only while
  // their panels are open.
  const read = (name) =>
    // The row's glyph alone: a row that opens rows of its own (Heading) also
    // draws the arrow that says so.
    h.page.$$eval('#app .mdm-word + .mdm-menu button[data-type="' + name + '"] .mdm-menu__icon > svg path', (ps) =>
      ps.map((el) => {
        const b = el.getBBox();
        const m = el.ownerSVGElement.getScreenCTM().inverse().multiply(el.getScreenCTM());
        const xs = [];
        const ys = [];
        for (const [x, y] of [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]]) {
          xs.push(m.a * x + m.c * y + m.e);
          ys.push(m.b * x + m.d * y + m.f);
        }
        const box = { x: Math.min(...xs), y: Math.min(...ys) };
        box.w = Math.max(...xs) - box.x;
        box.h = Math.max(...ys) - box.y;
        for (const k of ["x", "y", "w", "h"]) box[k] = +box[k].toFixed(2);
        return box;
      })
    );
  // Each is read with its menu open: a glyph that is not drawn has no box.
  // A caret in the text: both menus are greyed with nobody in (atCaret).
  await setSelection(h.page, 0);
  await h.page.click('#app button[data-type="menu-format"]');
  await sleep(120);
  const caps = await read("small-caps");
  await h.page.click('#app button[data-type="menu-paragraph"]');
  await sleep(120);
  // The heading glyph is the Heading row's since the levels went under it
  // (2026-12-07); the levels' rows draw it only while its rows are open.
  const heads = await read("headings");
  const overlap = (a, b, axis, size) =>
    Math.min(a[axis] + a[size], b[axis] + b[size]) - Math.max(a[axis], b[axis]);
  const baseline = (pair) => Math.max(pair[0].y + pair[0].h, pair[1].y + pair[1].h);
  assert.equal(caps.length, 2, "the small caps glyph does not draw two letters: " + JSON.stringify(caps));
  assert.equal(heads.length, 2, "the heading glyph does not draw two letters: " + JSON.stringify(heads));

  // Both are rows: side by side, on one baseline.
  for (const [what, pair] of [["small caps", caps], ["the heading", heads]]) {
    assert.ok(overlap(pair[0], pair[1], "x", "w") < 0, what + " is not a row: " + JSON.stringify(pair));
    assert.ok(overlap(pair[0], pair[1], "y", "h") > 0, what + " is not on one baseline: " + JSON.stringify(pair));
  }
  // One height for small caps, two for the heading. The 0.4 of slack is the
  // overshoot of the round letter, which is 0.16 top and bottom as drawn.
  assert.ok(
    Math.abs(caps[0].h - caps[1].h) < 0.4,
    "the small caps pair is not at one height: " + JSON.stringify(caps)
  );
  assert.ok(
    Math.abs(heads[0].h - heads[1].h) > heads[0].h / 3,
    "the heading pair is not one shape at two heights: " + JSON.stringify(heads)
  );
  // And it sits on the row of letters, not above it.
  assert.ok(
    Math.abs(baseline(caps) - baseline(heads)) <= 0.35,
    "the small caps pair is off the heading's baseline: " +
      JSON.stringify({ caps: baseline(caps), heads: baseline(heads) })
  );
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A highlight is the document's own wash and not the browser's. Left to
// `Mark` it was pure #ffff00 with black letters (Chrome, measured, in both
// colour schemes), which on the dark theme cut a hole in the page; the owner
// picked butter, B of four on design-highlight-colour.html. Two things are
// held: the hue and the strength, one a side, and that the words inside keep
// the document's ink instead of `MarkText`. The page and the PDF carry the
// same value (--mdm-highlight from look_css, mdmhighlight from look_tex),
// and html.test.js is where the two surfaces are put side by side.
test("a highlight is the document's own wash, weaker on the dark side, and never black on the words", { skip }, async () => {
  const wash = (page) =>
    page.evaluate(() => {
      const el = document.querySelector("#app .mdm-highlight");
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, ink: cs.color, prose: getComputedStyle(el.closest(".cm-line")).color };
    });
  const text = "A [passage]{.mark} in the line.\n";
  let h = await open({ text, scores: 0 });
  const light = await wash(h.page);
  assert.ok(/0\.34/.test(light.bg), "the light side is not the 34% wash: " + JSON.stringify(light));
  assert.ok(/0\.949|242/.test(light.bg), "the light side is not butter: " + JSON.stringify(light));
  assert.equal(light.ink, light.prose, "the words in a highlight are not the document's ink");
  assert.deepEqual(h.errors, []);
  await h.close();

  h = await open({
    text,
    scores: 0,
    seed: { settings: { theme: "Monokai" }, themes: [{ name: "Monokai", kind: "dark" }], palette: palette("dark"), side: "dark" },
  });
  const dark = await wash(h.page);
  assert.ok(/0\.26/.test(dark.bg), "the dark side is not the 26% wash: " + JSON.stringify(dark));
  assert.equal(dark.ink, dark.prose, "the words in a highlight are not the document's ink on the dark side");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---------- The ABC colours ----------

// The source of a score is painted apart from the code around it: its tags
// are the extension's own (abc.js in the bundle) and the classes take fixed
// colours from style.css, the brass of the icon and the ink beside it, so no
// VS Code palette ever reaches a score. The caret has to open the block
// first: the spans only exist while the source is on show.
function abcPaint(page) {
  return page.evaluate(() => {
    const token = (cls, word) => {
      const span = Array.from(
        document.querySelectorAll("#app .cm-line.mdm-abc-line span." + cls)
      ).find((s) => s.textContent === word);
      return span ? getComputedStyle(span).color : null;
    };
    const lyric = document.querySelector(
      "#app .cm-line.mdm-abc-line span.mdm-abc-lyric"
    );
    // The word the mark decoration wraps, measured where the paint lands:
    // the Markdown highlighting already put a span of its own inside it,
    // and an inner span with a colour rule wins on the text.
    const marked = document.querySelector("#app .cm-line.mdm-fence-line .mdm-fence-info");
    const info = marked ? marked.querySelector("span") || marked : null;
    const line = document.querySelector("#app .cm-line.mdm-abc-line");
    return {
      // The staff ink: the field labels and the bar lines, as on paper.
      field: token("mdm-abc-field", "T:"),
      bar: token("mdm-abc-bar", "|"),
      // The brass: the notes, and the word on the fence that says this
      // block is a score.
      note: token("mdm-abc-note", "C"),
      info: info ? getComputedStyle(info).color : null,
      // The rest of the family.
      setting: token("mdm-abc-fieldval", "C clef=treble"),
      text: token("mdm-abc-fieldtext", "Partials of a vibrating string"),
      comment: token("mdm-abc-comment", "%%stretchlast 1"),
      lyricStyle: lyric ? getComputedStyle(lyric).fontStyle : null,
      // The plumbing between the notes takes no token of its own and must
      // not be left to the theme: the line carries the staff ink.
      plumbing: line ? getComputedStyle(line).color : null,
    };
  });
}

test("the score source is painted in the extension's own brass, palette or none", { skip }, async () => {
  // Light, with a palette seeded: the code around takes the palette, the
  // score does not.
  let h = await open({
    seed: {
      settings: { theme: "Solarized Light" },
      themes: [{ name: "Solarized Light", kind: "light" }],
      palette: palette("light"),
      side: "light",
    },
  });
  await setSelection(h.page, await posOf(h.page, "vibrating string"));
  await sleep(400);
  assert.equal((await paintedCode(h.page)).keyword, "rgb(10, 11, 12)");
  assert.deepEqual(await abcPaint(h.page), {
    field: "rgb(58, 53, 43)",
    bar: "rgb(58, 53, 43)",
    note: "rgb(138, 95, 0)",
    info: "rgb(138, 95, 0)",
    setting: "rgb(141, 104, 22)",
    text: "rgb(90, 82, 71)",
    comment: "rgb(120, 114, 101)",
    lyricStyle: "italic",
    plumbing: "rgb(58, 53, 43)",
  });
  await h.close();

  // Dark: the brass of the sounding note (--mdm-play-accent) and the cream
  // of the icon's lettering, straight from style.css.
  h = await open({ seed: { settings: { theme: "dark" } } });
  await setSelection(h.page, await posOf(h.page, "vibrating string"));
  await sleep(400);
  assert.deepEqual(await abcPaint(h.page), {
    field: "rgb(240, 235, 221)",
    bar: "rgb(240, 235, 221)",
    note: "rgb(217, 169, 79)",
    info: "rgb(217, 169, 79)",
    setting: "rgb(214, 189, 131)",
    text: "rgb(201, 193, 175)",
    comment: "rgb(138, 130, 114)",
    lyricStyle: "italic",
    plumbing: "rgb(240, 235, 221)",
  });
  // The brass of the notes is the same value the note lit while it sounds
  // takes, which is what makes the source and the engraving one colour.
  assert.equal(
    await h.page.evaluate(() =>
      getComputedStyle(document.getElementById("app"))
        .getPropertyValue("--mdm-play-accent").trim()
    ),
    "#d9a94f"
  );
  await h.close();
});

// A run of `code` inside a sentence, which the Vditor content themes washed
// with a colour of their own: 5% black in light, barely visible on a page
// that is already off white, and 36% of a Google blue in dark. It takes the
// ground of the code cards instead, on both sides, and nothing else that is
// drawn as code picks up its hairline edge.
function inlineCodeColours(page) {
  return page.evaluate(() => {
    const chip = document.querySelector("#app .mdm-inline-code");
    const card = document.querySelector("#app .cm-line.mdm-code-line");
    const score = document.querySelector("#app code.language-abc");
    const header = document.querySelector("#app .cm-line.mdm-fm-line");
    const maths = document.querySelector("#app .mdm-math-src");
    const width = (el) => (el ? getComputedStyle(el).borderTopWidth : null);
    return {
      text: chip ? chip.textContent : null,
      chipBg: chip ? getComputedStyle(chip).backgroundColor : null,
      cardBg: card ? getComputedStyle(card).backgroundColor : null,
      chipEdge: width(chip),
      scoreEdge: width(score),
      headerEdge: width(header),
      sourceEdge: width(card),
      mathsEdge: width(maths),
    };
  });
}

test("inline code sits on the code ground, not the theme's own wash", { skip }, async () => {
  for (const side of ["light", "dark"]) {
    const h = await open({ seed: { settings: { theme: side } } });
    // The source of a run of inline maths shows while the caret is in it. The
    // run is found in the syntax tree rather than by its LaTeX: example.mdm is
    // written and rewritten by hand and its wording drifts.
    const inlineMath = await h.page.evaluate(() => {
      const { view, CM } = window.__mdm;
      let at = -1;
      CM.syntaxTree(view.state).iterate({
        enter(n) {
          if (at < 0 && n.name === "InlineMath") at = n.from + 1;
        },
      });
      return at;
    });
    assert.ok(inlineMath > 0, "the example has no inline maths");
    await setSelection(h.page, inlineMath);
    await sleep(200);
    const c = await inlineCodeColours(h.page);
    // The backticks are marks, hidden while no caret is on the run: the chip
    // shows the code alone, and the document holds it between backticks.
    assert.ok(c.text && !c.text.includes("`"), "the chip kept its backticks: " + c.text);
    assert.ok(
      (await docText(h.page)).includes("`" + c.text + "`"),
      "the chip is not a run of the document: " + c.text
    );
    assert.equal(c.chipBg, c.cardBg, "chip and card on different grounds (" + side + ")");
    assert.equal(c.chipEdge, "1px", "the chip lost its edge (" + side + ")");
    // The blue the dark content theme painted it with, gone on both sides.
    assert.notEqual(c.chipBg, "rgba(66, 133, 244, 0.36)");
    // The edge belongs to the chip alone: a score is a <code> as well, and so
    // are the lines of code and of the YAML header, and the source of a run of
    // inline maths, which shows the moment the caret goes into it.
    assert.equal(c.scoreEdge, "0px", "a score took the chip edge (" + side + ")");
    assert.equal(c.headerEdge, "0px", "the header took the chip edge (" + side + ")");
    assert.equal(c.sourceEdge, "0px", "a code line took the chip edge (" + side + ")");
    assert.equal(c.mathsEdge, "0px", "inline maths took the chip edge (" + side + ")");
    await h.close();
  }
});

// ---------- The caret ----------

// What the caret covers, measured against the ink of the letters it stands
// among. CodeMirror draws it at the height of the text's own box, which in
// Latin Modern is far more than the letters (an ascent of 1.127em against a
// descent of 0.29, drawn at 1.225 of its size): the caret stood 12 px over
// the letters in a line of prose, 16 over an `##` and 23 over a `#`.
//
// It is drawn to the face's own ink box instead, accents included, which is
// variant C of design-caret.html (fitCaret in main.js): the top on an
// accented capital and the foot on the deepest descender. The box is the
// face's and not the row's, so the caret does not change height with the
// word that happens to stand beside it, and that is why the accent below is
// measured on a canvas rather than on what the fixture says.
//
// In the roman that is a good deal shorter than the box CodeMirror drew
// (23.1 px against 28 in prose, 43.2 against 54 on a `#`). In the sans, whose
// box is very nearly its ink already, it is within a pixel either way
// (18 against 17 in prose, 35 against 36 on a `#`, 27 against 27 on a `##`):
// covering the accent there asks for a pixel more than CodeMirror gave, so
// the caret is written whichever way the difference falls.
//
// The ink is measured off a canvas in the row's own face:
// actualBoundingBoxAscent and Descent are the letters, fontBoundingBoxDescent
// places the baseline inside the box the browser laid the row out in.
//
// That is the caret of the words. Monospace and the mark of a note have had
// a caret of their own since 2026-10-12, and a test each further down; a
// line of code was one of the rows here until then, 18px against the 19 of
// its box.
const CARETS = `---
title: "Caret"
---

# A big heading Ahgy

## A heading Ahgy

A line of prose Ahgy with a caret in it, set in the face of the day.

\`\`\`python
x = 1  # Ahgy in the code
\`\`\`
`;

// A face as the caret's fit reads it (caretFace in vscode-mdm/media/main.js),
// put on the page for a yardstick to read: a canvas at ten times the size,
// the box the browser gives text in the face at that size, and the descent
// of its box at its own. The canvas and the box both answer in whole pixels,
// and read at the row's size their ratio carried a pixel of rounding into
// what the ink was taken to be: at the page's 0.9, the descenders of a `##`
// in the roman read 4px in "Ahgy" and 5 in "gjpqy" (2026-11-16).
function installFaceAt(page) {
  return page.evaluate(() => {
    window.faceAt = function (cs) {
      const scale = 10;
      const ruler = document.createElement("div");
      ruler.style.cssText = "position:absolute;left:0;top:0;visibility:hidden;white-space:pre";
      const letter = ruler.appendChild(document.createElement("span"));
      letter.textContent = "x";
      ["fontStyle", "fontWeight", "fontSize", "fontFamily", "fontStretch", "fontSizeAdjust"].forEach((p) => {
        letter.style[p] = cs[p];
      });
      const mark = ruler.appendChild(document.createElement("span"));
      mark.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
      document.body.appendChild(ruler);
      const read = () => {
        const range = document.createRange();
        range.selectNodeContents(letter);
        return range.getBoundingClientRect();
      };
      const below = read().bottom - mark.getBoundingClientRect().bottom;
      const size = parseFloat(cs.fontSize) * scale + "px";
      letter.style.fontSize = size;
      const box = read().height;
      ruler.remove();
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.font = cs.fontStyle + " " + cs.fontWeight + " " + size + " " + cs.fontFamily;
      return { ctx, scale, box, below };
    };
  });
}

// `own` is the position of a letter of the row's own face on the caret's
// row, for a row that does not open with one (an equation first) and for a
// caret that does not stand among such letters (in a run of code). Left out,
// the letter is the row's first.
async function caretAgainstInk(page, own) {
  await installFaceAt(page);
  return page.evaluate((own) => {
    const px = (n) => Math.round(n * 100) / 100;
    const caret = document.querySelector("#app .cm-cursor");
    const view = window.__mdm.view;
    const named = own === undefined ? null : view.domAtPos(own);
    const dom = (named || view.domAtPos(view.state.selection.main.head)).node;
    const el = dom.nodeType === 1 ? dom : dom.parentElement;
    const row = el.closest(".cm-line");
    const cs = getComputedStyle(row);
    const face = faceAt(cs);
    const ctx = face.ctx;
    const m = ctx.measureText("Ahgy");
    // The same letters with the capital accented, which is the top of the
    // face's ink box and what the caret is drawn to.
    const accented = ctx.measureText("Áhgy");
    // The row's first letter, for the box the browser gave the text, or the
    // letter the test named.
    const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    let text = named && named.node.nodeType === 3 ? named.node : null;
    const from = text ? Math.min(named.offset, text.length - 1) : 0;
    while (!text && walk.nextNode()) {
      if (walk.currentNode.textContent.trim()) {
        text = walk.currentNode;
        break;
      }
    }
    const range = document.createRange();
    range.setStart(text, from);
    range.setEnd(text, from + 1);
    const box = range.getBoundingClientRect();
    // What font-size-adjust did to the size the sheet names: a canvas asked
    // for the computed size measures Latin Modern 22 per cent small, and the
    // box the browser gives text in the face is what says how big the face
    // really came out. Both at ten times the size (faceAt), and the baseline
    // where the box of the row's text has its own descent over its foot.
    const k = face.box / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) / face.scale;
    const baseline = box.bottom - face.below;
    const rect = caret.getBoundingClientRect();
    return {
      height: px(rect.height),
      // The box the text was laid out in, which is the height CodeMirror
      // gives the caret.
      textBox: px(box.height),
      size: px(parseFloat(cs.fontSize)),
      k: px(k),
      // From the accent of a capital to the deepest descender, which is what
      // the caret is as tall as.
      ink: px((accented.actualBoundingBoxAscent + m.actualBoundingBoxDescent) * k),
      // Over the tallest letters, over the accent above them, and under the
      // deepest.
      over: px(baseline - m.actualBoundingBoxAscent * k - rect.top),
      overAccent: px(baseline - accented.actualBoundingBoxAscent * k - rect.top),
      under: px(rect.bottom - (baseline + m.actualBoundingBoxDescent * k)),
    };
  }, own);
}

test("the caret is the ink of the row it stands in", { skip }, async () => {
  const places = [
    ["a heading", "big heading"],
    ["a subheading", "A heading Ahgy"],
    ["prose", "line of prose"],
  ];
  for (const face of ["roman", "sans"]) {
    const h = await open({
      text: CARETS,
      scores: 0,
      seed: { settings: { textFont: face, frontMatter: "hidden" } },
    });
    for (const [what, needle] of places) {
      const at = await posOf(h.page, needle, 3);
      assert.ok(at > 0, "the fixture lost " + what);
      await setSelection(h.page, at);
      await sleep(200);
      const m = await caretAgainstInk(h.page);
      const which = what + " in the " + face + ": ";
      // The foot on the deepest ink of the face, which is the half of this
      // the owner asked for: the box CodeMirror draws the caret in ends below
      // the letters (0.084em under them in the roman, 0.004 in the sans), and
      // a caret cut from the top alone stayed down there with it.
      assert.ok(
        Math.abs(m.under) <= 0.4,
        which + "the foot of the caret is " + m.under + " px off the descenders"
      );
      // And the top on the accent of a capital, which is the half the owner
      // changed his mind about: the caret used to stop at the ascenders of
      // the plain lowercase (variant G) and an Á stood over it.
      assert.ok(
        Math.abs(m.overAccent) <= 0.4,
        which + "the top of the caret is " + m.overAccent + " px off the accent"
      );
      // Which leaves the unaccented letters covered with the accent's own
      // clearance over them, and nothing of the row outside the caret.
      assert.ok(m.over > 0.3, which + "the caret does not clear the letters, by " + m.over + " px");
      // In the roman that is far shorter than the box it was drawn in: 23.1 px
      // against 28 on a 16px row of prose, 43.2 against 54 on a `#`, 31.8
      // against 40 on a `##` (measured here; the eight variants and their
      // numbers are in design-caret.html).
      if (face === "roman") {
        assert.ok(
          m.height < m.textBox - 0.5,
          which + "the caret is " + m.height + " px in a box of " + m.textBox
        );
      } else {
        // And in the sans it is the box, within a pixel either way.
        assert.ok(
          Math.abs(m.height - m.textBox) <= 2,
          which + "the caret is " + m.height + " px in a box of " + m.textBox
        );
      }
    }
    await h.close();
  }
});

// A caret the fit has already drawn is left alone. The numbers it writes are
// read off the box the caret stands in, and after a pass that box is the
// fitted one, so a second pass over the same caret would measure its own
// work and walk the caret up the row (1.2 px a pass in the roman's prose,
// measured with the record in main.js taken out). Nothing but CodeMirror writes
// the two properties, so what says a caret is untouched is that they are
// still the ones the fit left there.
//
// The fit hangs off the writes drawSelection makes in the cursor layer, so a
// write to the layer is a pass: four of them here, a frame apart, because the
// callback of a MutationObserver coalesces what arrives in one turn.
test("a caret the fit has drawn is not drawn again", { skip }, async () => {
  for (const face of ["roman", "sans"]) {
    const h = await open({
      text: CARETS,
      scores: 0,
      seed: { settings: { textFont: face, frontMatter: "hidden" } },
    });
    const at = await posOf(h.page, "line of prose", 3);
    assert.ok(at > 0, "the fixture lost the line of prose");
    await setSelection(h.page, at);
    await sleep(250);
    const read = () =>
      h.page.evaluate(() => {
        const caret = document.querySelector("#app .cm-cursor");
        return { height: caret.style.height, top: caret.style.top };
      });
    const first = await read();
    assert.ok(parseFloat(first.height) > 0, face + ": the caret was never drawn");
    for (let pass = 0; pass < 4; pass++) {
      await h.page.evaluate((n) => {
        document
          .querySelector("#app .cm-cursorLayer")
          .style.setProperty("--mdm-test-poke", String(n));
      }, pass);
      await sleep(80);
    }
    assert.deepEqual(await read(), first, face + ": the caret moved under a second pass of the fit");
    await h.close();
  }
});

// A blank line takes the prose's caret, whatever the line after it is. The
// box CodeMirror draws a caret in on a blank line is a text row's, 28px in the
// roman, centred on a line of 16, and the fit used to find the caret's row
// under the foot of that box: 6px into the next line, so the caret was cut to
// that line's face. Under a list with a `##` after the blank it came out
// 31.8px, a heading's caret (seen 2026-09-19). The row is found under the
// middle of the box now. Each blank is compared with the caret on a line of
// prose in the same face, and the next line is a `#`, a `##`, a fence and
// prose in turn.
test("a blank line takes the prose's caret, whatever line comes after it", { skip }, async () => {
  const text = [
    "A line of prose.",
    "- an item",
    "",
    "## A section",
    "",
    "# A chapter",
    "",
    "```python",
    "x = 1",
    "```",
    "",
    "Prose again.",
    "",
  ].join("\n");
  for (const face of ["roman", "sans"]) {
    const h = await open({ text, scores: 0, seed: { settings: { textFont: face, frontMatter: "hidden" } } });
    const caretAt = async (pos) => {
      await setSelection(h.page, pos);
      await sleep(200);
      return h.page.evaluate(() => Math.round(document.querySelector("#app .cm-cursor").getBoundingClientRect().height * 10) / 10);
    };
    const prose = await caretAt(3);
    // The blank lines, by what follows each.
    const blanks = [
      ["a `##`", text.indexOf("\n\n## ") + 1],
      ["a `#`", text.indexOf("\n\n# ") + 1],
      ["a fence", text.indexOf("\n\n```python") + 1],
      ["prose", text.indexOf("\n\nProse") + 1],
    ];
    for (const [next, pos] of blanks) {
      const height = await caretAt(pos);
      assert.ok(
        Math.abs(height - prose) <= 0.2,
        `${face}: the caret on the blank line before ${next} is ${height}px, and the prose's is ${prose}px`
      );
    }
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// The caret is the row's whatever the row opens with, the first caret of a
// window included. The size a row's face is drawn at was read off the row's
// first letter, once per face, and kept. A row that opens with an equation,
// with a run of code or with a raised word opens in another face, and the
// first caret of a window to land on one came out 17.3, 15.7 and 17.3px in
// the roman where the prose's is 23.1, as did every caret in the prose after
// it until the window was reloaded (the owner's report of 2026-10-12: a
// caret gone very short after an equation in a line had been edited). The
// size is read off a span of the editor's own now, which holds the face and
// nothing else (faceBox in main.js). A blank line had no letter to read at
// all, so the first caret of a window on a blank line of code stood
// unfitted, 19px against the 18 of a line of code (noted on 2026-09-19);
// the two are the same 19 now that code keeps CodeMirror's caret, and the
// blank line is here so that they stay the same.
//
// The equation is here twice, drawn and open. Open, the row's first letter
// is the `$`, in the code face, and the caret in the source is not the
// words' any more, so the caret goes into the source first and into the
// row's words after it, where the size read off the `$` came out 15.7px.
//
// What the editor measures it keeps for the window, so each row here is made
// a first: the caret is taken off the document and the fonts are said to
// have arrived, which drops what was measured (the last test of this
// section). Without that only the first row of each face would be a first
// caret, and that one is the equation, the case reported.
//
// The ink is read against a letter of the row's own face on the caret's row
// and not against the row's first letter, which on these rows is the very
// thing that is not.
const OPENERS = [
  "$g = 2f$ opens the row, and the words Ahgy go on.",
  "",
  "`code` opens the row, and the words Ahgy go on.",
  "",
  "^raised^ opens the row, and the words Ahgy go on.",
  "",
  "~lowered~ opens the row, and the words Ahgy go on.",
  "",
  "```python",
  "",
  "x = 1  # Ahgy in the code",
  "```",
  "",
].join("\n");

test("the first caret of a window is the row's, whatever the row opens with", { skip }, async () => {
  // [what the row opens with, where the caret goes, the row, where it goes
  // first]
  const rows = [
    ["an equation, drawn", "words Ahgy", 3, 0],
    ["an equation, open before it", "words Ahgy", 3, 0, ["g = 2f", 2]],
    ["a run of code", "words Ahgy", 3, 1],
    ["a raised word", "words Ahgy", 3, 2],
    ["a lowered word", "words Ahgy", 3, 3],
  ];
  for (const face of ["roman", "sans"]) {
    const h = await open({
      text: OPENERS,
      scores: 0,
      seed: { settings: { textFont: face, frontMatter: "hidden" } },
    });
    const firstAgain = async () => {
      await h.page.evaluate(() => document.activeElement && document.activeElement.blur());
      // CodeMirror takes its carets down a moment after the focus goes.
      await sleep(80);
      await h.page.evaluate(() => document.fonts.dispatchEvent(new Event("loadingdone")));
    };
    for (const [what, needle, offset, nth, first] of rows) {
      const at = await posOf(h.page, needle, offset, nth);
      const own = await posOf(h.page, "Ahgy go on", 1, nth);
      assert.ok(at > 0, "the fixture lost the row that opens with " + what);
      await firstAgain();
      if (first) {
        await setSelection(h.page, await posOf(h.page, first[0], first[1]));
        await sleep(250);
      }
      await setSelection(h.page, at);
      await sleep(250);
      const m = await caretAgainstInk(h.page, own);
      const which = face + ", a row that opens with " + what + ": ";
      assert.ok(
        Math.abs(m.height - m.ink) <= 0.3,
        which + "the caret is " + m.height + " px and the ink of the row's face is " + m.ink
      );
      assert.ok(Math.abs(m.under) <= 0.4, which + "the foot of the caret is " + m.under + " px off the descenders");
      assert.ok(
        Math.abs(m.overAccent) <= 0.4,
        which + "the top of the caret is " + m.overAccent + " px off the accent"
      );
    }
    // And the row with nothing on it, against the line of code under it.
    const height = () =>
      h.page.evaluate(() => Math.round(document.querySelector("#app .cm-cursor").getBoundingClientRect().height * 10) / 10);
    await firstAgain();
    await setSelection(h.page, (await posOf(h.page, "```python")) + "```python\n".length);
    await sleep(250);
    const blank = await height();
    await setSelection(h.page, await posOf(h.page, "x = 1", 2));
    await sleep(250);
    const code = await height();
    assert.ok(
      Math.abs(blank - code) <= 0.2,
      `${face}: the first caret on a blank line of code is ${blank}px, and a line of code's is ${code}px`
    );
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// Monospace has the caret every editor gives it. The owner's rule of
// 2026-10-12: inside anything set in monospace, a block of code, the source
// of a table or of a score, the header's YAML, a run of code in a line, the
// source of an equation, the address of a link, the braces after a picture,
// the caret is the usual one for such text, as in VS Code's own editor, and
// once it leaves it is the caret of the words again. The usual one is the
// box of the text, which is what CodeMirror writes: 19px on the 14px of the
// code face. The fit leaves it as written there. It had cut a line of code's
// to its ink, 18px, and inside a line of prose had given code the prose's
// own 23.1, on the row's baseline, for a few hours of that same day.
//
// What CodeMirror writes is read from where it reads it itself, the box
// `coordsAtPos` gives for the caret's place; and that the place is
// monospace is read as the editor reads it, an i as wide as an m.
const MONOSPACE = [
  "---",
  'title: "Caret"',
  "---",
  "",
  "Words Ahgy then `code here` then $f = 440$ then [a link](https://example.org/x) and ![pic](x.png){width=20} end.",
  "",
  "## Ahgy heading with `code there` and $g = 880$ in it",
  "",
  "```python",
  "",
  "x = 1  # Ahgy in the code",
  "```",
  "",
  "| A head | B |",
  "|---|---|",
  "| a cell | 2 |",
  "",
  "```abc",
  "X:1",
  "K:C",
  "CDEF|",
  "```",
  "",
].join("\n");

function caretAgainstItsBox(page) {
  return page.evaluate(() => {
    const px = (n) => Math.round(n * 100) / 100;
    const view = window.__mdm.view;
    const rect = document.querySelector("#app .cm-cursor").getBoundingClientRect();
    const sel = view.state.selection.main;
    const box = view.coordsAtPos(sel.head, sel.assoc || 1);
    const under = document.elementFromPoint(rect.left + 1, (rect.top + rect.bottom) / 2);
    const cs = getComputedStyle(under);
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.font = cs.fontStyle + " " + cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
    return {
      height: px(rect.height),
      box: px(box.bottom - box.top),
      top: px(rect.top - box.top),
      foot: px(rect.bottom - box.bottom),
      mono: Math.abs(ctx.measureText("i").width - ctx.measureText("m").width) < 0.01,
    };
  });
}

test("in monospace the caret is the editor's own, and the words' again beside it", { skip }, async () => {
  // [where, needle, offset]
  const code = [
    ["in a run of code", "code here", 4],
    ["before the tick of a run of code", "`code here`", 0],
    ["in the source of an equation", "f = 440", 3],
    ["before the $ of an equation", "$f = 440$", 0],
    ["in a link's address", "example.org", 4],
    ["in a picture's braces", "width=20", 3],
    ["in a run of code on a ##", "code there", 4],
    ["in the source of an equation on a ##", "g = 880", 3],
    ["in a line of code", "x = 1", 2],
    ["on a blank line of code", "```python\n", "```python\n".length],
    ["in a table's source", "a cell", 3],
    ["in a score's source", "CDEF|", 2],
    ["in the header's YAML", 'title: "Caret"', 3],
  ];
  // [where, needle, offset, a letter of the row's own face]
  const words = [
    ["among the words of the line", "Words Ahgy", 3, ["Words Ahgy", 7]],
    ["after a run of code", "`code here`", 11, ["Words Ahgy", 7]],
    ["after an equation", "$f = 440$", 9, ["Words Ahgy", 7]],
    ["among the words of a ##", "Ahgy heading", 8, ["Ahgy heading", 1]],
  ];
  for (const face of ["roman", "sans"]) {
    const h = await open({
      text: MONOSPACE,
      scores: 1,
      seed: { settings: { textFont: face, frontMatter: "shown" } },
    });
    for (const [where, needle, offset] of code) {
      const at = await posOf(h.page, needle, offset);
      assert.ok(at >= 0, "the fixture lost " + JSON.stringify(needle));
      await setSelection(h.page, at);
      await sleep(220);
      const m = await caretAgainstItsBox(h.page);
      const which = face + ", " + where + ": ";
      assert.ok(m.mono, which + "the fixture's text is not monospace there");
      assert.ok(
        Math.abs(m.top) <= 0.3 && Math.abs(m.foot) <= 0.3,
        which + "the caret is " + m.height + " px, " + m.top + " px from the top of the text's box of " + m.box +
          " and " + m.foot + " from its foot"
      );
    }
    for (const [where, needle, offset, [ownNeedle, ownOffset]] of words) {
      await setSelection(h.page, await posOf(h.page, needle, offset));
      await sleep(220);
      const m = await caretAgainstInk(h.page, await posOf(h.page, ownNeedle, ownOffset));
      const which = face + ", " + where + ": ";
      assert.ok(
        Math.abs(m.height - m.ink) <= 0.3,
        which + "the caret is " + m.height + " px and the ink of the row's face is " + m.ink
      );
      assert.ok(Math.abs(m.under) <= 0.4, which + "the foot of the caret is " + m.under + " px off the descenders");
      assert.ok(
        Math.abs(m.overAccent) <= 0.4,
        which + "the top of the caret is " + m.overAccent + " px off the accent"
      );
    }
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// In the mark of a note the caret is as tall as the mark's brackets. The
// mark, `[^n]` with a caret in it, is set at three quarters of the row's
// size and half an em of its own over the row (6px in prose, 9 on a `##`,
// at the factor 1; 4.86 and 7.29 at the page's 0.81), and the caret there
// was the row's: 23.1px in the roman beside brackets of 14.8, first gone up
// with the mark, its foot 6px over the descenders of the words beside it,
// and then held down on the row. The owner saw both on
// 2026-10-12 and wanted neither: the caret is fitted to the brackets, their
// top and their foot, where the mark stands. It is the row's caret again
// after the mark.
//
// The other small things of a line keep the row's caret on the row's
// baseline, and are here so that they do: an aside written in the line,
// `^[...]`, which is the words' own family at 0.88em and in a box of its own
// (24px ending 5 under the baseline, where the roman's row has 28 and 6); a
// raised word and a lowered one, which are written on the row while a caret
// is in them; and the label of the note itself, which is not raised.
const MARKS = [
  "Words Ahgy with a note[^n] in the line and an aside^[inline note] in it.",
  "",
  "More Ahgy with a ^raised^ word, a ~lowered~ one and H~2~O.",
  "",
  "## Ahgy heading with a note[^m] in it",
  "",
  "[^n]: The note Ahgy.",
  "",
  "[^m]: The other note.",
  "",
].join("\n");

// `pos` is a place between the `[` and the `^` of the mark.
async function caretAgainstBrackets(page, pos) {
  await installFaceAt(page);
  return page.evaluate((pos) => {
    const px = (n) => Math.round(n * 100) / 100;
    const view = window.__mdm.view;
    const rect = document.querySelector("#app .cm-cursor").getBoundingClientRect();
    const at = view.domAtPos(pos);
    const text = at.node;
    const el = text.parentElement;
    const cs = getComputedStyle(el);
    const face = window.faceAt(cs);
    const b = face.ctx.measureText("[]");
    const range = document.createRange();
    range.setStart(text, at.offset - 1);
    range.setEnd(text, at.offset);
    const box = range.getBoundingClientRect();
    const k = face.box / (b.fontBoundingBoxAscent + b.fontBoundingBoxDescent) / face.scale;
    const baseline = box.bottom - face.below;
    return {
      letter: text.nodeType === 3 ? text.textContent.charAt(at.offset - 1) : null,
      raised: -parseFloat(getComputedStyle(el.closest(".mdm-sup") || el).top) || 0,
      height: px(rect.height),
      brackets: px((b.actualBoundingBoxAscent + b.actualBoundingBoxDescent) * k),
      over: px(baseline - b.actualBoundingBoxAscent * k - rect.top),
      under: px(rect.bottom - (baseline + b.actualBoundingBoxDescent * k)),
    };
  }, pos);
}

test("in the mark of a note the caret is as tall as its brackets, and the row's in an aside, a raised word and a lowered one", { skip }, async () => {
  // [the mark, the row's own letter, [where, offset into the mark]...]
  const marks = [
    ["[^n] in", "in prose", [["before the mark", 0], ["after its [", 1], ["in the mark", 2], ["before its ]", 3]]],
    ["[^m] in", "on a ##", [["before the mark", 0], ["in the mark", 2]]],
  ];
  // [where, needle, offset, a letter of the row's own face]
  const rows = [
    ["after the mark of a note", "[^n] in", 4, ["Words Ahgy", 7]],
    ["in an aside written in the line", "inline note", 4, ["Words Ahgy", 7]],
    ["before a raised word", "^raised^", 0, ["More Ahgy", 6]],
    ["in a raised word", "raised", 3, ["More Ahgy", 6]],
    ["in a lowered word", "lowered", 3, ["More Ahgy", 6]],
    ["in a lowered figure", "H~2~O", 2, ["More Ahgy", 6]],
    ["after the mark of a note on a ##", "[^m] in", 4, ["Ahgy heading", 1]],
    ["in the label of the note", "[^n]: The", 2, ["note Ahgy", 6]],
  ];
  for (const face of ["roman", "sans"]) {
    const h = await open({
      text: MARKS,
      scores: 0,
      seed: { settings: { textFont: face, frontMatter: "hidden" } },
    });
    for (const [mark, row, spots] of marks) {
      const open = await posOf(h.page, mark, 1);
      for (const [where, offset] of spots) {
        await setSelection(h.page, open - 1 + offset);
        await sleep(220);
        const m = await caretAgainstBrackets(h.page, open);
        const which = face + ", " + row + ", " + where + ": ";
        assert.equal(m.letter, "[", which + "the fixture's mark does not open with a bracket there");
        // Raised to begin with, or this would be a row like any other: by 5
        // of the 6 px it rises at the factor 1, taken at the page's factor
        // (4.05 of the 4.86 it rises in prose at 0.81).
        assert.ok(m.raised >= 5 * PAGE, which + "the mark is set " + m.raised + " px over the row");
        assert.ok(
          Math.abs(m.over) <= 0.4 && Math.abs(m.under) <= 0.4,
          which + "the caret is " + m.height + " px, " + m.over + " px off the top of the brackets (" +
            m.brackets + " px) and " + m.under + " off their foot"
        );
      }
    }
    for (const [where, needle, offset, [ownNeedle, ownOffset]] of rows) {
      const at = await posOf(h.page, needle, offset);
      assert.ok(at >= 0, "the fixture lost " + needle);
      await setSelection(h.page, at);
      await sleep(220);
      const m = await caretAgainstInk(h.page, await posOf(h.page, ownNeedle, ownOffset));
      const which = face + ", " + where + ": ";
      assert.ok(
        Math.abs(m.height - m.ink) <= 0.3,
        which + "the caret is " + m.height + " px and the ink of the row's face is " + m.ink
      );
      assert.ok(Math.abs(m.under) <= 0.4, which + "the foot of the caret is " + m.under + " px off the descenders");
      assert.ok(
        Math.abs(m.overAccent) <= 0.4,
        which + "the top of the caret is " + m.overAccent + " px off the accent"
      );
    }
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// A caret is fitted when it comes on screen, and not only when CodeMirror
// writes it. CodeMirror shows its carets while the document has the focus
// and at no other time, and the fit is made from the box a caret has on
// screen: one written while the focus was elsewhere had no box, was passed
// over, and came up as CodeMirror drew it when the focus came back with
// nothing moving, 28px in the roman's prose where the fit makes 23.1. That
// is the selection moved from a panel and the focus handed back (8 of 8
// tries), and the two done in one turn (13 of 14), measured 2026-10-12; a
// click in the text was never one of them, because the press brings the
// focus before it moves the selection. The fit watches the class that shows
// the carets now.
test("a caret drawn while the focus was elsewhere is fitted when the focus comes back", { skip }, async () => {
  const text = "A line of prose with nothing in it but words, Ahgy.\n\nAnother line of prose, Ahgy.\n";
  for (const face of ["roman", "sans"]) {
    const h = await open({ text, scores: 0, seed: { settings: { textFont: face, frontMatter: "hidden" } } });
    const away = async () => {
      await h.page.evaluate(() => document.activeElement && document.activeElement.blur());
      // CodeMirror takes its carets down a moment after the focus goes.
      await sleep(120);
    };
    const fitted = async (which) => {
      const m = await caretAgainstInk(h.page);
      assert.ok(
        Math.abs(m.height - m.ink) <= 0.3,
        which + "the caret is " + m.height + " px and the ink of the row's face is " + m.ink
      );
      assert.ok(Math.abs(m.under) <= 0.4, which + "the foot of the caret is " + m.under + " px off the descenders");
      assert.ok(Math.abs(m.overAccent) <= 0.4, which + "the top of the caret is " + m.overAccent + " px off the accent");
    };
    const first = await posOf(h.page, "line of prose", 3);
    const second = await posOf(h.page, "Another line", 3);
    for (let turn = 0; turn < 3; turn++) {
      // The selection first, and the focus after it.
      await away();
      await h.page.evaluate((pos) => window.__mdm.view.dispatch({ selection: { anchor: pos } }), first + turn);
      await sleep(150);
      await h.page.evaluate(() => window.__mdm.view.focus());
      await sleep(250);
      await fitted(face + ", the selection moved and then the focus back, turn " + turn + ": ");
      // The two in one turn, which is what `setSelection` does.
      await away();
      await setSelection(h.page, second + turn);
      await sleep(250);
      await fitted(face + ", the selection and the focus in one turn, turn " + turn + ": ");
    }
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// The caret is drawn again when the face under it changes. CodeMirror draws
// its carets again when the editor's box or the height of a line moves, and
// a change of face moves neither, a row being a line-height in pixels
// whatever is set in it: after the face button the caret kept the box of the
// face it had been drawn in, the roman's 23.1px in the sans's row and the
// sans's 18 among the roman's letters, until it was next moved (measured
// 2026-10-12). remeasureText in main.js asks CodeMirror's layers for their
// drawing again, by a method of CodeMirror's that is not in its documented
// API (docViewUpdate), and this is the test that says a bump of the bundle
// kept it.
test("the caret is drawn again when the face is changed, without being moved", { skip }, async () => {
  const text = "A line of prose with nothing in it but words, Ahgy.\n";
  const h = await open({ text, scores: 0, seed: { settings: { textFont: "roman", frontMatter: "hidden" } } });
  await setSelection(h.page, await posOf(h.page, "line of prose", 3));
  await sleep(250);
  const heights = {};
  for (const face of ["roman", "sans", "roman", "sans"]) {
    await postSettings(h.page, { textFont: face });
    await sleep(400);
    const m = await caretAgainstInk(h.page);
    const which = "changed to the " + face + ": ";
    assert.ok(
      Math.abs(m.height - m.ink) <= 0.3,
      which + "the caret is " + m.height + " px and the ink of the row's face is " + m.ink
    );
    assert.ok(Math.abs(m.under) <= 0.4, which + "the foot of the caret is " + m.under + " px off the descenders");
    assert.ok(Math.abs(m.overAccent) <= 0.4, which + "the top of the caret is " + m.overAccent + " px off the accent");
    heights[face] = m.height;
  }
  // The two faces do not share a caret, or the above would say nothing.
  assert.ok(heights.roman - heights.sans > 3, "the roman's caret is " + heights.roman + " px and the sans's " + heights.sans);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A face is measured once and kept, so it has to be measured on the face
// itself. Until its files are in, the browser lays the prose out in the next
// family of the list and a canvas measures that one too, and a caret put in
// the prose meanwhile was fitted with those numbers for as long as the
// window lived: 22.4px here where the roman's is 23.1, with a stand-in that
// happens to be close (it is whatever the machine has). What was measured
// is dropped when a face arrives, and the carets on screen are fitted again
// (facesArrived in main.js).
//
// The files are held back rather than delayed (`holdFaces`), so that what is
// read before they arrive is read before on a slow machine too. Two windows:
// one that opens in the roman, and one that opens in the sans and is changed
// to the roman, which is the face button pressed for the first time.
//
// The browser says the files are in twice, to the promise the editor asked
// with and by an event, and it is the event that drops what was measured. In
// some runs a frame is painted between the two and in others none (both
// seen on this test), and in that frame CodeMirror draws the caret again, in
// the roman's box, and it is fitted with the stand-in's numbers: 22.4px and
// 2.7px low, until it was moved. So the first window keeps the event back
// until that has happened, which is the order that needs the carets on
// screen fitted again; the second takes the two as they come.
test("a caret drawn before the roman's files are in is the roman's once they are", { skip }, async () => {
  const text = "A line of prose with nothing in it but words, Ahgy.\n\nAnother line of prose, Ahgy.\n";
  const against = async (h, which) => {
    const m = await caretAgainstInk(h.page);
    assert.ok(
      Math.abs(m.height - m.ink) <= 0.3,
      which + "the caret is " + m.height + " px and the ink of the row's face is " + m.ink
    );
    assert.ok(Math.abs(m.under) <= 0.4, which + "the foot of the caret is " + m.under + " px off the descenders");
    assert.ok(Math.abs(m.overAccent) <= 0.4, which + "the top of the caret is " + m.overAccent + " px off the accent");
    return m;
  };
  const loading = (h) =>
    h.page.evaluate(() => {
      const states = [];
      document.fonts.forEach((f) => {
        if (f.family.replace(/"/g, "") === "Latin Modern Roman") states.push(f.status);
      });
      return states.length > 0 && states.every((s) => s === "loading");
    });
  for (const opened of ["roman", "sans"]) {
    const late = opened === "roman";
    const h = await open({
      text,
      scores: 0,
      holdFaces: late ? "unannounced" : true,
      seed: { settings: { textFont: opened, frontMatter: "hidden" } },
    });
    const which = "opened in the " + opened + ", ";
    await setSelection(h.page, await posOf(h.page, "line of prose", 3));
    await sleep(250);
    if (opened === "sans") {
      await against(h, which + "before the change: ");
      await postSettings(h.page, { textFont: "roman" });
      await sleep(400);
    }
    // The caret is on screen and the roman is not: this is the caret that
    // used to keep the stand-in's numbers. It is the stand-in's ink for now,
    // which the canvas of this test measures as the editor's does.
    assert.ok(await loading(h), which + "the roman's files were not held back");
    const before = await against(h, which + "with the files on their way: ");
    assert.equal(await h.releaseFaces(), 4, which + "the roman's four files");
    await h.page.waitForFunction(() => document.fonts.status === "loaded", { timeout: 10000 });
    await sleep(400);
    if (late) {
      await h.announceFaces();
      await sleep(300);
    }
    // Not moved, and the roman's.
    const after = await against(h, which + "with the files in: ");
    // The stand-in and the roman do not share a box, or this would say
    // nothing: the letters under the caret changed size.
    assert.notEqual(after.textBox, before.textBox, which + "the stand-in is as tall as the roman on this machine");
    await setSelection(h.page, await posOf(h.page, "Another line", 3));
    await sleep(250);
    await against(h, which + "on another line: ");
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// ---------- The delimiters of code and of maths ----------

// The backticks of a fence and of a run of inline code, and the $ and $$
// around an equation, are drawn in the brass the numbers in the margin are
// drawn in (--mdm-line-ink): they say the same thing the number says, that
// what follows is not prose. Every other mark Lezer tags as a processing
// instruction keeps the grey it had (.mdm-mark): the # of a heading, the *
// of a bold span, the > of a quote. All of them show only while a caret is
// on their node, which is why the carets below are put in six places at
// once.
const DELIMS = `---
title: "Delimiters"
---

## A heading

A paragraph with \`inline code\`, some **bold words** and $e^{i\\pi} = -1$ in it.

$$
\\int_0^1 x^2\\,dx = \\frac{1}{3}
$$

\`\`\`python
x = 1
\`\`\`

\`\`\`abc
X:1
K:C
CDEF|
\`\`\`
`;

test("the backticks of code and the $ of maths are drawn in the brass of the numbers", { skip }, async () => {
  for (const side of ["light", "dark"]) {
    const h = await open({
      text: DELIMS,
      scores: 1,
      seed: { settings: { theme: side, frontMatter: "hidden" } },
    });
    const marks = await Promise.all([
      posOf(h.page, "inline code", 2),
      posOf(h.page, "bold words", 2),
      posOf(h.page, "e^{i", 2),
      posOf(h.page, "\\int_0", 2),
      posOf(h.page, "x = 1", 2),
      posOf(h.page, "CDEF", 2),
      posOf(h.page, "A heading", 2),
    ]);
    for (const at of marks) assert.ok(at > 0, "the fixture lost a place to put a caret in");
    await setSelection(h.page, marks.map((at) => ({ anchor: at })));
    await sleep(250);
    const seen = await h.page.evaluate(() => {
      const app = document.getElementById("app");
      const number = document.querySelector("#app .cm-line[data-mdm-line]");
      return {
        // The colour a number in the margin is printed in, read off the
        // generated box that prints it.
        numbers: number ? getComputedStyle(number, "::before").color : null,
        // The colour is read off the deepest box that holds the text, not off
        // the marked run: a mark decoration wraps whatever the highlighting
        // put there, and an inner span carries its own colour and paints the
        // glyphs. Read off the outer run, this test passed while every
        // backtick on screen was still grey.
        delims: Array.from(document.querySelectorAll("#app .mdm-delim")).map((el) => {
          let deep = el;
          while (deep.firstElementChild && deep.firstElementChild.textContent === deep.textContent) {
            deep = deep.firstElementChild;
          }
          return { text: deep.textContent, colour: getComputedStyle(deep).color };
        }),
        // The marks that keep the grey: whatever else is showing. A
        // delimiter's own inner span is one of these (the highlighting tags
        // every mark a processing instruction, backticks and dollars
        // included), so the ones inside a marked delimiter are left out.
        marks: Array.from(document.querySelectorAll("#app .mdm-mark"))
          .filter((el) => !el.closest(".mdm-delim"))
          .map((el) => ({ text: el.textContent, colour: getComputedStyle(el).color })),
        ink: getComputedStyle(app).color,
      };
    });
    const which = " (" + side + ")";
    assert.ok(seen.numbers, "the margin printed no number to read a colour off" + which);
    // The six places: two backticks around the inline code, two $ around the
    // inline maths, the two $$ lines of the display equation, and the three
    // backticks opening and closing each of the two fences.
    assert.equal(seen.delims.length, 10, "delimiters found: " + JSON.stringify(seen.delims) + which);
    assert.deepEqual(
      seen.delims.map((d) => d.text).sort(),
      ["$", "$", "$$", "$$", "```", "```", "```", "```", "`", "`"].sort(),
      "the wrong runs were taken for delimiters" + which
    );
    for (const d of seen.delims) {
      assert.equal(d.colour, seen.numbers, "`" + d.text + "` is not in the numbers' brass" + which);
    }
    // And the change is theirs alone: the # of the heading and the ** of the
    // bold span are showing too, in the grey of a mark.
    const others = seen.marks.filter((m) => m.text.trim());
    assert.ok(others.length > 0, "no other mark was showing, so nothing was compared" + which);
    for (const m of others) {
      assert.notEqual(m.colour, seen.numbers, "the mark " + m.text + " took the numbers' brass" + which);
    }
    await h.close();
  }
});

// ---------- Staff lines ----------

// The fill of the five staff lines, which carry the .abcjs-staff class that
// add_classes asks abcjs for, and of a note head, which must not follow them.
function staffColours(page) {
  return page.evaluate(() => {
    const svg = document.querySelector("#app code.language-abc svg");
    // abcjs 6 draws the five staff lines as <path> children of a
    // <g class="abcjs-staff">, each path carrying its own fill="currentColor"
    // attribute. A fill set on the group is not inherited past that attribute,
    // so the visible colour of a line is the path's, not the group's: the
    // measurement has to read the path or it reports gray while the lines
    // stay in ink.
    const staff = svg.querySelector(".abcjs-staff path") || svg.querySelector(".abcjs-staff");
    const note = svg.querySelector(".abcjs-note");
    const row = document.querySelector('#app .mdm-toolbar button[data-type="mdm-staff-lines"]');
    return {
      staff: staff ? getComputedStyle(staff).fill : null,
      note: note ? getComputedStyle(note).fill : null,
      // abcjs 6 engraves in currentColor, so the ink of a score is the ink
      // of the editor (--mdm-ink), not literal black.
      ink: getComputedStyle(document.getElementById("app")).color,
      gray: document.getElementById("app").classList.contains("mdm-staff--gray"),
      // The row of the Score menu: its name, and the tick of a switch.
      name: Array.from(row.childNodes)
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent)
        .join(""),
      ticked: !!row.querySelector(".mdm-swatch__tick"),
    };
  });
}

test("staff lines are gray by default and the Ink staff lines row puts them back in ink", { skip }, async () => {
  const h = await open({ seed: { settings: { theme: "light" } } });
  const before = await staffColours(h.page);
  assert.equal(before.gray, true, "the default is not gray");
  assert.equal(before.staff, "rgb(163, 163, 163)");
  // Notes, clefs and bar lines keep the ink colour: that is the whole point.
  assert.equal(before.note, before.ink);
  assert.equal(before.ink, "rgb(36, 41, 46)", "the light ink");
  // The row is named for what it turns on, and is not ticked while the
  // default holds.
  assert.equal(before.name, "Ink staff lines");
  assert.equal(before.ticked, false);

  await pressBar(h.page, "mdm-staff-lines");
  await sleep(200);
  assert.deepEqual(
    await setSettingPosts(h.page),
    [{ type: "setSetting", key: "staffLines", value: "ink" }],
    "the row did not ask the host for ink"
  );
  // Nothing moves until the host answers.
  assert.equal((await staffColours(h.page)).staff, "rgb(163, 163, 163)");

  await postSettings(h.page, { staffLines: "ink" });
  await sleep(300);
  const after = await staffColours(h.page);
  assert.equal(after.gray, false);
  assert.equal(after.staff, after.ink, "the staff did not go back to ink");
  assert.equal(after.name, "Ink staff lines", "the row changed its name with the setting");
  assert.equal(after.ticked, true, "ink is the state the row is ticked on");
  // Pressed while it is ticked, it asks for the gray again.
  await pressBar(h.page, "mdm-staff-lines");
  await sleep(200);
  assert.deepEqual((await setSettingPosts(h.page)).pop(), { type: "setSetting", key: "staffLines", value: "gray" });
  await h.close();
});

test("gray staff lines are a darker gray on the dark side", { skip }, async () => {
  const h = await open({ seed: { settings: { theme: "dark" } } });
  const out = await staffColours(h.page);
  assert.equal(out.gray, true);
  assert.equal(out.staff, "rgb(111, 111, 111)");
  // The dark repaint takes the notes, and the gray rule outranks it on the
  // staff lines alone.
  assert.equal(out.note, "rgb(212, 212, 212)");
  await h.close();
});

// The ledger lines over and under the staff are its lines carried on, and
// are drawn in its colour: they stood in ink beside a grey staff, which the
// owner pointed out (2026-10-02). In ink they follow the staff into ink.
//
// And they are drawn under the notes, as the staff is. abcjs writes a note's
// ledger lines after its head and its stem, and one voice after another, so
// in the grey the line crossed the head it carries, the stem of a note high
// over the staff, and the head another voice has on the same line, which
// the owner had to point out too (2026-10-03). sinkLedgers in main.js moves
// them to the head of their system. Read here in what is painted: a capture
// at three device pixels a pixel, and in it the middle of every head and
// every place a stem crosses a ledger line (inkPoints and paintedAt in
// webview/helpers.js, which the page's test reads with too), which is ink
// if nothing grey was drawn over it. The tune is LEDGER_FIXTURE, two voices
// on one staff. The accent a sounding note's lines take is in
// webview-player.test.js (LL4), under the real player.
test("the ledger lines are drawn in the staff's colour and under the notes (LL1)", { skip }, async () => {
  const text = "```abc\n" + LEDGER_FIXTURE + "```\n";
  const read = (page) =>
    page.evaluate(() => {
      const svg = document.querySelector("#app code.language-abc svg");
      const fills = (sel) => [...new Set(Array.from(svg.querySelectorAll(sel)).map((p) => getComputedStyle(p).fill))];
      return {
        count: svg.querySelectorAll(".abcjs-ledger").length,
        ledger: fills(".abcjs-ledger"),
        staff: fills(".abcjs-staff path"),
        head: fills(".abcjs-notehead"),
      };
    });
  for (const [theme, grey, ink] of [
    ["light", "rgb(163, 163, 163)", "rgb(36, 41, 46)"],
    ["dark", "rgb(111, 111, 111)", "rgb(212, 212, 212)"],
  ]) {
    const h = await open({ text, scores: 1, height: 700, seed: { settings: { theme } } });
    try {
      const gray = await read(h.page);
      assert.equal(gray.count, 10, theme + ": the tune's ledger lines");
      assert.deepEqual(gray.staff, [grey], theme + ": the staff");
      assert.deepEqual(gray.ledger, [grey], theme + ": the ledger lines are not in the staff's grey");
      assert.deepEqual(gray.head, [ink], theme + ": the note heads left the ink");
      // What is painted: ink at the middle of every head and where a stem
      // crosses a ledger line, the grey nowhere over them.
      await h.page.setViewport({ width: 900, height: 700, deviceScaleFactor: 3 });
      await sleep(200);
      const { clip, points } = await inkPoints(h.page, "#app code.language-abc");
      assert.equal(points.filter((p) => p.what === "head").length, 5, theme + ": the heads");
      assert.ok(points.filter((p) => p.what === "stem").length >= 2, theme + ": no stem crosses a ledger line: " + JSON.stringify(points));
      const want = ink.match(/\d+/g).map(Number);
      const seen = await paintedAt(h.page, clip, points);
      seen.forEach((rgb, i) => {
        const off = Math.max(...rgb.map((v, c) => Math.abs(v - want[c])));
        assert.ok(
          off <= 24,
          theme + ": the " + points[i].what + " at " + Math.round(points[i].x) + "," + Math.round(points[i].y) +
            " is painted " + rgb + " and not the ink " + want + ": a ledger line is drawn over it"
        );
      });
      // Ink staff lines: the ledger lines in ink with them.
      await postSettings(h.page, { staffLines: "ink", theme });
      await sleep(300);
      const inked = await read(h.page);
      assert.deepEqual(inked.staff, [ink], theme + ": the staff in ink");
      assert.deepEqual(inked.ledger, [ink], theme + ": the ledger lines did not follow the staff into ink");
      assert.deepEqual(h.errors, []);
    } finally {
      await h.close();
    }
  }
});

// ---------- Score fill ----------

function fillState(page) {
  return page.evaluate(() => {
    const root = document.getElementById("app");
    const code = document.querySelector("#app code.language-abc");
    return {
      filled: root.classList.contains("mdm-score--filled"),
      variable: root.style.getPropertyValue("--mdm-score-fill"),
      background: getComputedStyle(code).backgroundColor,
      // The pulse a copy plays on this card: both wash the same brass over
      // the block, and differ only in the ground they settle back onto,
      // which a cleared card does not have.
      pulse: (function () {
        code.classList.add("mdm-copy-pulse");
        const name = getComputedStyle(code).animationName;
        code.classList.remove("mdm-copy-pulse");
        return name;
      })(),
    };
  });
}

test("a score is cleared by default and the menu fills it", { skip }, async () => {
  const h = await open({ seed: { settings: { theme: "light" } } });
  const before = await fillState(h.page);
  assert.equal(before.filled, false);
  assert.match(before.background, /rgba\(0, 0, 0, 0\)|transparent/);
  assert.equal(before.pulse, "mdm-copy-pulse");

  // The Score fill row of the Score menu leads to the four fills, with a
  // tick on the one in use.
  await pressBar(h.page, "mdm-score-fill");
  await sleep(200);
  const entries = () =>
    h.page.evaluate(() =>
      Array.from(
        document.querySelectorAll('#app .mdm-toolbar [data-type="mdm-score-fill"] + .mdm-menu > button.mdm-menu__item')
      ).map((b) => b.textContent.trim())
    );
  assert.deepEqual(await entries(), ["None✓", "Paper", "Slate", "Brass"]);
  // The row that leads to them says nothing of which is on, as the row that
  // leads to the languages does not: no tick of its own, whatever the fill.
  const row = async () => {
    const s = await barState(h.page, "mdm-score-fill");
    return [s.under, s.name, s.on];
  };
  assert.deepEqual(await row(), ["menu-score", "Score fill", false]);

  await h.page.click('#app .mdm-toolbar button[data-type="mdm-score-brass"]');
  await sleep(200);
  assert.deepEqual(await setSettingPosts(h.page), [
    { type: "setSetting", key: "scoreFill", value: "brass" },
  ]);

  await postSettings(h.page, { scoreFill: "brass" });
  await sleep(300);
  const after = await fillState(h.page);
  assert.equal(after.filled, true);
  assert.equal(after.variable, "#f7edd8", "the light brass value");
  assert.equal(after.background, "rgb(247, 237, 216)");
  // A card with a colour of its own settles the brass wash back onto that fill.
  assert.equal(after.pulse, "mdm-copy-pulse-filled");
  assert.deepEqual(await entries(), ["None", "Paper", "Slate", "Brass✓"], "the tick did not follow the fill");
  // Read with the menu open, which is when a row is read again: no tick of
  // its own with a fill on either.
  await pressBar(h.page, "menu-score");
  await sleep(150);
  assert.deepEqual(await row(), ["menu-score", "Score fill", false], "the row that leads to the fills says a fill is on");
  await h.page.keyboard.press("Escape");
  await postSettings(h.page, { scoreFill: "none" });
  await sleep(300);
  assert.deepEqual(await entries(), ["None✓", "Paper", "Slate", "Brass"], "the tick did not go back to None");
  await h.close();
});

test("a fill carries a value for each side", { skip }, async () => {
  const h = await open({
    seed: { settings: { theme: "dark", scoreFill: "brass" } },
  });
  const out = await fillState(h.page);
  assert.equal(out.filled, true);
  assert.equal(out.variable, "#332c1c", "the dark brass value");
  assert.equal(out.background, "rgb(51, 44, 28)");
  await h.close();
});

// ---------- Click to edit ----------

test("a click on an equation whose closer carries a label opens its source at the head of the maths", { skip }, async () => {
  // `$$ {#eq-mass}`: the closing line ends in a paragraph of its own (the
  // label, drawn under the equation), and the node at the end of the block
  // is that paragraph, not the maths; the click still lands on the maths.
  const text = "Intro.\n\n$$\nE = mc^2\n$$ {#eq-mass}\n\nAfter.\n";
  const h = await open({ text, withFrontMatter: false, scores: 0 });
  const box = await h.page.evaluate(() => {
    const r = document.querySelector("#app .mdm-math--block").getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await h.page.mouse.click(box.x, box.y);
  await sleep(300);
  const head = await h.page.evaluate(() => window.__mdm.view.state.selection.main.head);
  assert.equal(head, text.indexOf("E = mc^2"), "the caret is not at the head of the maths");
  assert.equal(
    await h.page.evaluate(() => document.querySelectorAll("#app .cm-line.mdm-math-line").length),
    3,
    "the source did not open"
  );
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The words the closing line of a display equation carries after its `$$`
// (G052) are drawn under the equation, and the drawing was kept whole while
// the TeX stayed the same: a tail edited on the closing line went on showing
// its old words under the equation, with the caret there and after it left.
test("the words after an equation's $$ are drawn again as they are edited (G052)", { skip }, async () => {
  const text = "Above.\n\n$$\nx^2\n$$ where it is.\n\nBelow.\n";
  const h = await open({ text, withFrontMatter: false, scores: 0 });
  const tail = () =>
    h.page.evaluate(() => {
      const el = document.querySelector("#app .mdm-math-tail");
      return el ? el.textContent : null;
    });
  assert.equal(await tail(), "where it is.");
  await setSelection(h.page, await posOf(h.page, "it is", 5));
  await sleep(200);
  await h.page.keyboard.type(" and more");
  await sleep(300);
  assert.equal(await tail(), "where it is and more.", "with the caret on the closing line");
  await setSelection(h.page, await posOf(h.page, "Below", 2));
  await sleep(300);
  assert.equal(await tail(), "where it is and more.", "with the caret gone");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("clicking a rendered block opens its source", { skip }, async () => {
  // The YAML header is no longer a rendered block: its lines are always in
  // the text. A click on a display equation or a score puts the caret at
  // the start of its source, which opens above the drawing; the drawing
  // stays as the live preview.
  const h = await open({});
  for (const block of [
    { sel: "#app .mdm-math--block", src: "mdm-math-line" },
    { sel: "#app .mdm-score", src: "mdm-src-line" },
  ]) {
    const box = await h.page.evaluate((sel) => {
      const el = document.querySelector(sel);
      el.scrollIntoView();
      const r = el.getBoundingClientRect();
      return { x: r.x + 30, y: r.y + Math.min(20, r.height / 2) };
    }, block.sel);
    await sleep(150);
    await h.page.mouse.click(box.x, box.y);
    await sleep(300);
    const state = await h.page.evaluate(
      (sel, src) => {
        const lines = Array.from(document.querySelectorAll("#app .cm-line." + src));
        return {
          widget: !!document.querySelector(sel),
          sourceHeight: Math.round(
            lines.reduce((sum, l) => sum + l.getBoundingClientRect().height, 0)
          ),
        };
      },
      block.sel,
      block.src
    );
    const ranges = await selectionRanges(h.page);
    const caret = await lineAt(h.page, ranges[0][0]);
    assert.ok(state.sourceHeight > 10, block.sel + " source stayed collapsed");
    assert.equal(state.widget, true, block.sel + " went away when opened");
    assert.equal(ranges.length, 1);
    assert.equal(ranges[0][0], ranges[0][1], block.sel + ": the click left a selection");
    assert.match(caret.className, new RegExp(block.src), block.sel + ": the caret is not in the source");
  }
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---------- Rendered block edges ----------

// A forward Delete inside a paragraph is the browser's own, and must leave
// the rendered blocks around it as they were.
const EDGES = [
  "---",
  'title: "Edges"',
  "---",
  "",
  "Intro paragraph.",
  "",
  "$$",
  "E = mc^2",
  "$$",
  "",
  "Middle paragraph.",
  "",
  "```js",
  "let a = 1;",
  "```",
  "",
  "After code.",
  "",
  "```abc",
  "X:1",
  "K:C",
  "CDEF|",
  "```",
  "",
  "```abc",
  "X:1",
  "K:C",
  "GABc|",
  "```",
  "",
  "```abc",
  "X:1",
  "K:C",
  "cdef|",
  "```",
  "",
  "Outro paragraph.",
  "",
].join("\n");

// The display equation: rendered, and opened (its source lines showing) or not.
function mathState(page) {
  return page.evaluate(() => {
    const block = document.querySelector("#app .mdm-math--block");
    if (!block) return { present: false };
    return {
      present: true,
      expanded: document.querySelectorAll("#app .cm-line.mdm-math-line").length > 0,
      katex: !!block.querySelector(".katex"),
    };
  });
}

test("an ordinary delete inside a paragraph stays ordinary", { skip }, async () => {
  const h = await open({ text: EDGES });
  await setSelection(h.page, await posOf(h.page, "Intro paragraph.", 6));
  await h.page.keyboard.press("Delete");
  await sleep(400);
  const s = await mathState(h.page);
  assert.equal(s.present, true);
  assert.equal(s.expanded, false, "a mid-paragraph delete opened the equation");
  const disk = fromEditor(await lastEdit(h.page), EDGES, true);
  assert.equal(disk, EDGES.replace("Intro paragraph.", "Intro aragraph."));
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A drop-down panel keeps its contrast even when mdm.theme holds the editor
// to a side the VS Code theme does not share. The panel used the VS Code
// widget background, which under a dark VS Code theme came out dark behind
// the light-side ink of the menu text: dark on dark, unreadable. It now takes
// the editor's own ground, which moves with the same side as the ink.
test("a drop-down keeps its contrast when the editor and VS Code disagree on side", { skip }, async () => {
  const h = await open({ seed: { settings: { theme: "light", frontMatter: "hidden" } } });
  // VS Code on a dark theme: seed the widget/background vars dark, as the host
  // would hand them over.
  await h.page.evaluate(() => {
    const a = document.getElementById("app");
    a.style.setProperty("--vscode-editorWidget-background", "#1e1e1e");
    a.style.setProperty("--vscode-editor-background", "#1e1e1e");
  });
  // The themes are a submenu now, a panel beside the panel of the Page menu:
  // the two are read, the menu and the list hanging from its row.
  await pressBar(h.page, "mdm-theme");
  await sleep(150);
  const outer = await h.page.evaluate(() => {
    const panel = document.querySelector("#app .mdm-toolbar__item--open > .mdm-menu");
    const cs = getComputedStyle(panel);
    return { bg: cs.backgroundColor, shadow: cs.boxShadow };
  });
  const seen = await h.page.evaluate(() => {
    const panel = document.querySelector("#app .mdm-menu__group--open > .mdm-menu");
    const item = document.querySelector('#app button[data-type="mdm-theme-0"]');
    const lum = (c) => {
      // rgb(...) gives 0-255 components; a color-mix result serializes as
      // color(srgb ...) with 0-1 components. Normalize both to 0-1.
      const m = c.match(/[\d.]+/g).map(Number);
      const scale = c.indexOf("color(") === 0 ? 1 : 255;
      return (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) / scale;
    };
    const bg = getComputedStyle(panel).backgroundColor;
    const fg = getComputedStyle(item).color;
    return {
      bgLum: lum(bg),
      fgLum: lum(fg),
      bg,
      fg,
      shadow: getComputedStyle(panel).boxShadow,
    };
  });
  // Light editor: the panel is light (near the page), the text dark, and the
  // two are far apart. The dark VS Code var must not have leaked in.
  assert.ok(seen.bgLum > 0.7, "the panel went dark under the editor's light side: " + seen.bg);
  assert.ok(seen.bgLum - seen.fgLum > 0.4, "panel and text do not contrast: " + seen.bg + " / " + seen.fg);
  // The border lifts the panel off the page on its own; the drop shadow it
  // used to carry read as a hard frame around a tall one.
  assert.equal(seen.shadow, "none", "the panel kept its shadow: " + seen.shadow);
  assert.deepEqual(outer, { bg: seen.bg, shadow: "none" }, "the menu and its submenu are not one ground");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The scrollbars are the editor's own, painted in the ink of the side it is
// showing. They were the browser's, and the browser drew them from what VS
// Code puts on the webview root: its colour scheme, and its own
// scrollbar-color, which is inherited and which disables every
// ::-webkit-scrollbar rule it reaches. So the first two goes at this (a colour
// scheme on #app, then the bars painted with the webkit pseudo-elements) left
// the theme menu with a black track down a white panel under a dark VS Code,
// the third report of the same bar. The colours are set with the standard
// properties now, which is what the host sets and what the editor has to
// outrank; the harness replays the host's sheet so this is tested against it.
const MANY_THEMES = [
  "Abyss", "Dark Modern", "Dark+", "Default High Contrast",
  "Default High Contrast Light", "Kimbie Dark", "Light Modern", "Light+",
  "Monokai", "Monokai Dimmed", "Quiet Light", "Red", "Solarized Dark",
  "Solarized Light", "Tomorrow Night Blue",
].map((name) => ({ name, kind: /light|quiet/i.test(name) ? "light" : "dark" }));

test("the editor paints its own scrollbars, in the ink of the side it shows", { skip }, async () => {
  for (const [side, want] of [["light", "light"], ["dark", "dark"], ["white", "light"]]) {
    // A short pane on purpose: the panel is capped at 60vh, so a tall window
    // would show the whole list and there would be no bar to look at.
    const h = await open({
      height: 600,
      scores: 0,
      seed: { settings: { theme: side, frontMatter: "hidden" }, themes: MANY_THEMES },
    });
    // VS Code on a dark theme marks the root with its scheme.
    await h.page.evaluate(() => {
      document.documentElement.style.colorScheme = "dark";
    });
    await sleep(150);
    // The long list is the themes, a submenu of the Page menu.
    await pressBar(h.page, "mdm-theme");
    await sleep(200);
    const seen = await h.page.evaluate(() => {
      const scheme = (el) => (el ? getComputedStyle(el).colorScheme : null);
      // A colour as three 0-255 components, whether it serializes as rgb()
      // or as color(srgb ...), which is what a color-mix comes back as.
      const rgb = (c) => {
        const parts = (c.match(/[\d.]+/g) || []).map(Number);
        const scale = c.indexOf("color(") === 0 ? 255 : 1;
        return parts.slice(0, 3).map((v) => Math.round(v * scale));
      };
      // scrollbar-color is two colours, the thumb's and the track's. The
      // track's is transparent here, so the panel shows through it, and a
      // transparent colour serializes with its own channels at zero: what is
      // read off the thumb is the first of the two.
      const bar = (el) => {
        const both =
          getComputedStyle(el).scrollbarColor.match(/[a-z-]+\([^()]*\)|[a-z]+/gi) || [];
        return { thumb: rgb(both[0] || ""), track: both[1] || "" };
      };
      const app = document.getElementById("app");
      const menu = document.querySelector("#app .mdm-menu__group--open > .mdm-menu");
      const scroller = document.querySelector("#app .cm-scroller");
      return {
        root: scheme(document.documentElement),
        app: scheme(app),
        scroller: scheme(scroller),
        menu: scheme(menu),
        ink: rgb(getComputedStyle(app).color),
        hostBar: getComputedStyle(document.documentElement).scrollbarColor,
        menuBar: bar(menu),
        pageBar: bar(scroller),
        // The room the bar reserves: what the panel's box holds over what its
        // content is given, less the border, which the first counts and the
        // second does not.
        bar: (() => {
          const cs = getComputedStyle(menu);
          const border =
            parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
          return menu.offsetWidth - menu.clientWidth - border;
        })(),
        width: getComputedStyle(menu).scrollbarWidth,
        scrolls: menu.scrollHeight > menu.clientHeight,
        acrossToo: menu.scrollWidth > menu.clientWidth,
        gutter: getComputedStyle(menu).scrollbarGutter,
      };
    });
    assert.equal(seen.root, "dark", "the harness did not put VS Code on the dark side");
    assert.equal(seen.app, want, "the editor took the root's scheme (" + side + ")");
    assert.equal(seen.scroller, want, "the page's scrollbar took the root's scheme (" + side + ")");
    assert.equal(seen.menu, want, "the drop-down took the root's scheme (" + side + ")");
    // The host is asking for bars of its own, as it does inside VS Code.
    assert.match(seen.hostBar, /^rgba?\(/, "the harness is not replaying the host's bars");
    // The bars are ours all the same, and the same ink as the text of the side
    // in force, over a track left transparent so the panel shows through.
    assert.deepEqual(seen.menuBar.thumb, seen.ink, "the drop-down's bar is not the editor's ink (" + side + ")");
    assert.deepEqual(seen.pageBar.thumb, seen.ink, "the page's bar is not the editor's ink (" + side + ")");
    assert.equal(seen.menuBar.track, "rgba(0, 0, 0, 0)", "the drop-down's bar has a track of its own (" + side + ")");
    // A thin bar, which is the 10px the editor used to ask for and no stepper
    // arrows at either end. Measured off the gutter, which is the room the bar
    // reserves: this browser floats its bars over the content, so the width
    // the stylesheet asks for shows up nowhere else.
    assert.equal(seen.width, "thin", "the bar is not the editor's own (" + side + ")");
    assert.equal(seen.bar, 10, "the bar is not 10px wide (" + side + ")");
    // A list long enough to scroll must not grow a bar across the bottom as
    // well: the panel is as wide as its widest entry, and the room the
    // vertical bar takes is reserved rather than taken out of that width.
    // The reservation is what is asserted: a bar that floats over the content,
    // which is what this browser draws when it is not told otherwise, takes no
    // width to begin with and so cannot push anything out of the panel here.
    assert.equal(seen.scrolls, true, "the theme list is too short to test with");
    assert.equal(seen.gutter, "stable", "the vertical bar's room is not reserved (" + side + ")");
    assert.equal(seen.acrossToo, false, "the drop-down grew a horizontal bar (" + side + ")");
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// A selection inside a code block (or a heading, or the header) shows above
// the opaque card those lines sit on. CodeMirror draws the selection on a
// layer behind the content, so a match Ctrl+D found in a code comment was
// hidden under the card; the layer is lifted above the text (its colours are
// translucent). This checks the selection paints on top where a card is.
test("a selection inside a code block shows above its card", { skip }, async () => {
  const h = await open({ seed: { settings: { theme: "light", frontMatter: "hidden" } } });
  await h.page.evaluate(() => window.__mdm.view.focus());
  const top = await h.page.evaluate(() => {
    const { view, CM } = window.__mdm;
    const doc = view.state.doc.toString();
    const at = doc.indexOf("render the score") + "render the ".length;
    view.dispatch({ selection: CM.EditorSelection.range(at, at + 5) });
    return at;
  });
  await sleep(300);
  const painted = await h.page.evaluate((at) => {
    const { view } = window.__mdm;
    const c = view.coordsAtPos(at + 2);
    const el = document.elementsFromPoint(c.left, (c.top + c.bottom) / 2)[0];
    return el ? el.className : null;
  }, top);
  // The topmost box over the selected code word is the selection, not the code
  // line that would otherwise cover it.
  assert.equal(painted, "cm-selectionBackground");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A colour theme installed in VS Code, as the host describes it: named in
// mdm.theme, listed in the menu, and carrying its own side.
function namedTheme(name, side) {
  return { settings: { theme: name }, themes: [{ name, kind: side }], side };
}

// The selection's colour comes from VS Code under "Follow VS Code" and the
// themes installed in it, and VS Code's own themes give it opaque: #add6ff in
// Light Modern, #264f78 in Dark Modern. Lifted above the text by the rule the
// test before this one guards, an opaque colour hid every letter it selected;
// the four notes Ctrl+D took in a tune came out as four solid boxes. The layer
// is blended into the text instead. The editor's own looks select in a brass
// that is just as opaque (the test after this one pins its value). This
// selects a word in a code block under each look and checks that the ground
// under the word changed (the selection shows) and that its letters still
// stand out of that ground.
test("a word under an opaque selection colour keeps its letters", { skip }, async () => {
  for (const [look, seed, colour] of [
    ["Light Modern", namedTheme("Default Light Modern", "light"), "#add6ff"],
    ["Dark Modern", namedTheme("Default Dark Modern", "dark"), "#264f78"],
    ["MDM Light", { settings: { theme: "light" } }, "#add6ff"],
    ["MDM Dark", { settings: { theme: "dark" } }, "#264f78"],
  ]) {
    seed.settings.frontMatter = "hidden";
    const h = await open({ seed });
    await h.page.evaluate((c) => {
      document.documentElement.style.setProperty("--vscode-editor-selectionBackground", c);
      window.__mdm.view.focus();
    }, colour);
    const card = await h.page.evaluate(() => {
      const { view, CM } = window.__mdm;
      const doc = view.state.doc.toString();
      const from = doc.indexOf("render the score") + "render the ".length;
      view.dispatch({ selection: CM.EditorSelection.range(from, from + 5) });
      const line = view.domAtPos(from).node;
      const el = line.nodeType === 1 ? line : line.parentElement;
      return getComputedStyle(el.closest(".cm-line")).backgroundColor;
    });
    await sleep(300);
    const box = await h.page.evaluate(() => {
      const sel = document.querySelector("#app .cm-focused .cm-selectionBackground");
      if (!sel) return null;
      const b = sel.getBoundingClientRect();
      return {
        clip: { x: b.left + 1, y: b.top + 1, width: b.width - 2, height: b.height - 2 },
        paint: getComputedStyle(sel).backgroundColor,
      };
    });
    assert.ok(box, `no selection drawn (${look})`);
    const png = await h.page.screenshot({ clip: box.clip, encoding: "base64" });
    // The ground is the commonest colour in the box; a letter is a pixel whose
    // lightness is far from it.
    const seen = await h.page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const cv = new OffscreenCanvas(bmp.width, bmp.height);
      const g = cv.getContext("2d");
      g.drawImage(bmp, 0, 0);
      const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
      const lum = (r, gr, b) => 0.2126 * r + 0.7152 * gr + 0.0722 * b;
      const counts = new Map();
      for (let i = 0; i < d.length; i += 4) {
        const k = `${d[i] >> 2},${d[i + 1] >> 2},${d[i + 2] >> 2}`;
        counts.set(k, (counts.get(k) || 0) + 1);
      }
      const ground = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0].split(",").map((v) => v * 4 + 2);
      const at = lum(...ground);
      let letters = 0;
      for (let i = 0; i < d.length; i += 4) if (Math.abs(lum(d[i], d[i + 1], d[i + 2]) - at) > 60) letters++;
      return { ground, letters: letters / (d.length / 4) };
    }, png);
    const unselected = card.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
    const moved = Math.max(...seen.ground.map((v, i) => Math.abs(v - unselected[i])));
    assert.ok(moved > 12, `the selection does not show on the card (${look}): ground ${seen.ground} against ${card}`);
    assert.ok(
      seen.letters > 0.04,
      `the selected letters are hidden under ${box.paint} (${look}): ${(seen.letters * 100).toFixed(1)}% of the box stands out`
    );
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// The commonest colour in each of some boxes of the page as it is painted,
// which is the ground of a box and not its ink.
async function commonestIn(page, boxes) {
  const png = await page.screenshot({ encoding: "base64" });
  return page.evaluate(
    async (b64, boxes) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const cv = new OffscreenCanvas(bmp.width, bmp.height);
      const g = cv.getContext("2d");
      g.drawImage(bmp, 0, 0);
      const k = bmp.width / window.innerWidth;
      const out = {};
      for (const name of Object.keys(boxes)) {
        const b = boxes[name];
        const d = g.getImageData(Math.round(b.x * k), Math.round(b.y * k), Math.max(1, Math.round(b.width * k)), Math.max(1, Math.round(b.height * k))).data;
        const counts = new Map();
        for (let i = 0; i < d.length; i += 4) {
          const key = d[i] + "," + d[i + 1] + "," + d[i + 2];
          counts.set(key, (counts.get(key) || 0) + 1);
        }
        out[name] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
      }
      return out;
    },
    png,
    boxes
  );
}

test("the drawing under an open source is none of the selection: no tint over it and no box behind its letters, while its source is marked", { skip }, async () => {
  // A selection that goes over a block takes its source, and the drawing
  // under the source is no text of the document: tinted with the rows
  // around it, it read as taken (the owner, 2026-10-13). Read in the
  // pixels, as every crossing of two inks is: each drawing is painted as it
  // is with no selection painted at all, the layer put away and the
  // browser's own selection made clear, and each source is not. The boxes
  // of the letters are read apart from the drawings they stand in, since the
  // browser's selection paints behind letters alone.
  const text =
    "Words before, with $r^{12} = 2$ in the line.\n\n" +
    "$$\nf_n = f_0 2^{n/12}\n$$\n\n" +
    "| Note | Name |\n|---|---|\n| A | la |\n\n" +
    "```abc\nX:1\nK:C\nCDEF GABc|\n```\n\n" +
    "Words after.\n";
  for (const theme of ["light", "dark"]) {
    const h = await open({ text: text, scores: 1, height: 1100, seed: { settings: { theme: theme } } });
    try {
      await setSelection(h.page, [{ anchor: text.indexOf("before"), head: text.indexOf("after") }]);
      await sleep(500);
      const boxes = await h.page.evaluate(() => {
        const box = (el) => {
          const b = el.getBoundingClientRect();
          return { x: b.left, y: b.top, width: b.width, height: b.height };
        };
        const within = (b) => ({ x: b.x + 2, y: b.y + 2, width: b.width - 4, height: b.height - 4 });
        const letters = (el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return box(range);
        };
        const one = (s) => document.querySelector("#app " + s);
        const line = (t) => Array.from(document.querySelectorAll("#app .cm-line")).find((l) => l.textContent === t);
        return {
          drawings: {
            "the preview of an equation in a line": within(box(one(".mdm-math--preview"))),
            "a display equation": within(box(one(".mdm-math--block"))),
            "the letters of the display equation": letters(one(".mdm-math--block .katex-html")),
            "a table": within(box(one(".mdm-table"))),
            "the words of a cell of the table": letters(one(".mdm-table th")),
            "a score": within(box(one(".mdm-score"))),
          },
          sources: {
            "the source of the display equation": within(box(line("f_n = f_0 2^{n/12}"))),
            "the source of the table": within(box(line("| Note | Name |"))),
            "the source of the score": within(box(line("CDEF GABc|"))),
          },
        };
      });
      const all = Object.assign({}, boxes.drawings, boxes.sources);
      const marked = await commonestIn(h.page, all);
      await h.page.evaluate(() => {
        const tag = document.createElement("style");
        tag.id = "no-selection";
        tag.textContent =
          "#app .cm-selectionLayer { visibility: hidden !important; } " +
          "#app .cm-content::selection, #app .cm-content ::selection { background: transparent !important; }";
        document.head.appendChild(tag);
      });
      await sleep(100);
      const bare = await commonestIn(h.page, all);
      Object.keys(boxes.sources).forEach((name) => {
        assert.notEqual(marked[name], bare[name], name + " is not marked (" + theme + "), so nothing was under test");
      });
      Object.keys(boxes.drawings).forEach((name) => {
        assert.equal(marked[name], bare[name], name + " is painted as part of the selection (" + theme + ")");
      });
      assert.deepEqual(h.errors, []);
    } finally {
      await h.close();
    }
  }
});

// MDM Light, MDM Dark and MDM White select in the editor's own colour, the
// brass of the accent (--mdm-play-accent-ink, #8a5f00 at 25% on white and
// #d9a94f at 30% on black), and not in the VS Code theme's. An own look is
// the same editor whatever VS Code wears, and the theme's colour belongs to
// the theme's side: MDM Light inside Dark Modern selected in Dark Modern's
// blue on paper. Out of focus the brass is at half strength, where VS Code
// greys its own. The colours VS Code hands over here are the other side's,
// the case that went wrong; a named theme goes on taking them.
test("the editor's own looks select in brass", { skip }, async () => {
  const DARK_MODERN = ["#264f78", "#3a3d41"];
  const LIGHT_MODERN = ["#add6ff", "#e5ebf1"];
  for (const [look, seed, vscode, focused, idle] of [
    ["MDM Light", { settings: { theme: "light" } }, DARK_MODERN, "rgb(226, 215, 191)", "rgb(240, 235, 223)"],
    ["MDM White", { settings: { theme: "white" } }, DARK_MODERN, "rgb(226, 215, 191)", "rgb(240, 235, 223)"],
    ["MDM Dark", { settings: { theme: "dark" } }, LIGHT_MODERN, "rgb(65, 51, 24)", "rgb(33, 25, 12)"],
    ["Light Modern", namedTheme("Default Light Modern", "light"), LIGHT_MODERN, "rgb(173, 214, 255)", "rgb(229, 235, 241)"],
  ]) {
    const h = await open({ seed });
    const painted = await h.page.evaluate(async ([active, inactive]) => {
      const root = document.documentElement.style;
      root.setProperty("--vscode-editor-selectionBackground", active);
      root.setProperty("--vscode-editor-inactiveSelectionBackground", inactive);
      const { view, CM } = window.__mdm;
      const until = async (ok) => {
        for (let i = 0; i < 50 && !ok(); i++) await new Promise((r) => setTimeout(r, 20));
      };
      const colour = () => {
        const sel = document.querySelector("#app .cm-selectionBackground");
        return sel && getComputedStyle(sel).backgroundColor;
      };
      view.focus();
      const from = view.state.doc.toString().indexOf("render the score");
      view.dispatch({ selection: CM.EditorSelection.range(from, from + 6) });
      await until(() => document.querySelector("#app .cm-focused .cm-selectionBackground"));
      const focused = colour();
      view.contentDOM.blur();
      await until(() => !document.querySelector("#app .cm-focused"));
      return { focused, idle: colour(), blurred: !document.querySelector("#app .cm-focused") };
    }, vscode);
    assert.ok(painted.blurred, `the editor kept its focus (${look})`);
    assert.deepEqual([painted.focused, painted.idle], [focused, idle], look);
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// The LaTeX inside inline and block maths is syntax-highlighted while its
// source shows (a stex overlay on the math content, mounted in the Lezer tree
// and coloured by the same palette as code). Regression guard: the content
// used to be one flat monospace colour.
test("the LaTeX of a shown equation is syntax-highlighted", { skip }, async () => {
  const h = await open({
    text: "Inline $\\frac{a}{b} = 3$ and\n\n$$\ny = \\sum_{n=1}^{10} A_n\n$$\n\nend.\n",
    scores: 0,
    seed: { settings: { theme: "light", frontMatter: "hidden" } },
  });
  await h.page.evaluate(() => window.__mdm.view.focus());
  // Caret in the inline maths: its source shows, with the control sequence
  // coloured as a keyword and more than one colour in play.
  await h.page.evaluate(() => {
    const at = window.__mdm.view.state.doc.toString().indexOf("frac");
    window.__mdm.view.dispatch({ selection: { anchor: at } });
  });
  await sleep(200);
  const inline = await h.page.evaluate(() => {
    const src = document.querySelector("#app .mdm-math-src");
    const spans = Array.from(src.querySelectorAll("span"));
    const cmd = spans.find((s) => s.textContent === "\\frac");
    return {
      cmdColor: cmd ? getComputedStyle(cmd).color : null,
      colours: [...new Set(spans.map((s) => getComputedStyle(s).color))].length,
    };
  });
  // #015692, the keyword colour of the light palette.
  assert.equal(inline.cmdColor, "rgb(1, 86, 146)", "\\frac is not coloured as a keyword");
  assert.ok(inline.colours >= 2, "the inline maths has only " + inline.colours + " colour");
  // Caret in the block maths: the same, over its source lines.
  await h.page.evaluate(() => {
    const at = window.__mdm.view.state.doc.toString().indexOf("sum");
    window.__mdm.view.dispatch({ selection: { anchor: at } });
  });
  await sleep(200);
  const block = await h.page.evaluate(() => {
    const lines = Array.from(document.querySelectorAll("#app .cm-line.mdm-math-line"));
    const spans = lines.flatMap((l) => Array.from(l.querySelectorAll("span")));
    const cmd = spans.find((s) => s.textContent.indexOf("\\sum") === 0);
    return {
      cmdColor: cmd ? getComputedStyle(cmd).color : null,
      colours: [...new Set(spans.map((s) => getComputedStyle(s).color))].length,
    };
  });
  assert.equal(block.cmdColor, "rgb(1, 86, 146)", "\\sum is not coloured as a keyword");
  assert.ok(block.colours >= 3, "the block maths has only " + block.colours + " colours");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---------- Tables ----------

// A pipe table with everything a table of a paper carries: maths in the
// cells, the three alignments and a column that asked for none, an inline
// mark and a piece of code.
const TABLE_DOC = [
  "---",
  'title: "Tables"',
  "---",
  "",
  "The fixtures of the chapter.",
  "",
  "| $i$ | $A_i$ | index and type | purpose |",
  "| ---: | :---: | :--- | --- |",
  "| 1 | $\\operatorname{diag}(-0.5)$ | 0, sink | **basic** attractor |",
  "| 2 | $\\mathcal{S}(0.5,1.2)$ | 2, saddle | a `code` cell |",
  "",
  "After the table.",
  "",
].join("\n");

test("a table is drawn, with the alignment of its columns and the maths in its cells", { skip }, async () => {
  const h = await open({ text: TABLE_DOC, scores: 0 });
  const drawn = await h.page.evaluate(() => {
    const cells = (sel) =>
      Array.from(document.querySelectorAll("#app .mdm-table " + sel)).map((c) => ({
        align: c.style.textAlign,
        katex: c.querySelectorAll(".katex").length,
        strong: c.querySelectorAll("strong").length,
        code: c.querySelectorAll("code").length,
      }));
    return {
      tables: document.querySelectorAll("#app .mdm-table table").length,
      head: cells("th"),
      body: cells("tbody td"),
      // The pipes are out of the flow while no caret is in them.
      source: document.querySelectorAll("#app .cm-line.mdm-table-line").length,
    };
  });
  assert.equal(drawn.tables, 1, "the table was not drawn");
  assert.equal(drawn.source, 0, "the source of the table stayed in the flow");
  assert.deepEqual(
    drawn.head.map((c) => c.align),
    ["right", "center", "left", ""],
    "the alignment row was not read"
  );
  assert.deepEqual(
    drawn.body.map((c) => c.align),
    ["right", "center", "left", "", "right", "center", "left", ""],
    "the body does not follow the alignment of its columns"
  );
  // The equations of the head and of the second column are rendered, and the
  // marks of the last column with them.
  assert.equal(drawn.head.filter((c) => c.katex === 1).length, 2);
  assert.equal(drawn.body.filter((c) => c.katex === 1).length, 2);
  assert.equal(drawn.body.filter((c) => c.strong === 1).length, 1);
  assert.equal(drawn.body.filter((c) => c.code === 1).length, 1);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The head of a table is set in the weight of its body, as the PDF sets it,
// and a head cell is bold when it asks for it with `**` (the owner's word of
// 2026-09-27; it was 600 here, and 700 on the page). The page is held to the
// same by html.test.js and the .tex by render.test.js.
test("a table's head is drawn in the weight of its body, and bold where a cell asks for it", { skip }, async () => {
  const h = await open({
    text: "| index and type | **bold head** |\n| --- | --- |\n| 0, sink | basic attractor |\n",
    scores: 0,
  });
  const weights = await h.page.evaluate(() => {
    const weight = (el) => getComputedStyle(el).fontWeight;
    const cells = (sel) => Array.from(document.querySelectorAll("#app .mdm-table " + sel));
    return {
      head: cells("th").map(weight),
      body: cells("tbody td").map(weight),
      strong: cells("th strong").map(weight),
    };
  });
  assert.deepEqual(weights.body, ["400", "400"]);
  assert.deepEqual(weights.head, weights.body, "the head is not in the weight of the body");
  assert.deepEqual(weights.strong, ["700"], "a head cell written in `**` is not bold");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a caret in a table shows the pipes, and the drawing stays as its preview", { skip }, async () => {
  const h = await open({ text: TABLE_DOC, scores: 0 });
  const at = await posOf(h.page, "0, sink");
  await setSelection(h.page, at);
  await sleep(250);
  const open1 = await h.page.evaluate(() => {
    const lines = Array.from(document.querySelectorAll("#app .cm-line.mdm-table-line"));
    return {
      source: lines.map((l) => l.textContent),
      // A monospace grid, so the columns of a row line up under the ones above.
      mono: lines.length ? getComputedStyle(lines[0]).fontFamily : null,
      table: document.querySelectorAll("#app .mdm-table table").length,
    };
  });
  assert.equal(open1.source.length, 4, "the four lines of the table did not show");
  assert.equal(open1.source[0], "| $i$ | $A_i$ | index and type | purpose |");
  assert.match(open1.mono, /mono/i, "the source of the table is not monospaced");
  assert.equal(open1.table, 1, "the drawing went away while its source was open");
  // The caret out again and the source folds back under the drawing.
  await setSelection(h.page, 0);
  await sleep(250);
  const closed = await h.page.evaluate(() => ({
    source: document.querySelectorAll("#app .cm-line.mdm-table-line").length,
    table: document.querySelectorAll("#app .mdm-table table").length,
  }));
  assert.deepEqual(closed, { source: 0, table: 1 });
  assert.equal(await docText(h.page), TABLE_DOC, "the document was changed by looking at it");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("clicking a drawn table opens its source at the cell that was clicked", { skip }, async () => {
  const h = await open({ text: TABLE_DOC, scores: 0 });
  const box = await h.page.evaluate(() => {
    const el = document.querySelector("#app .mdm-table td");
    el.scrollIntoView();
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await sleep(150);
  await h.page.mouse.click(box.x, box.y);
  await sleep(300);
  const ranges = await selectionRanges(h.page);
  const caret = await lineAt(h.page, ranges[0][0]);
  assert.equal(ranges.length, 1);
  assert.equal(ranges[0][0], ranges[0][1], "the click left a selection");
  assert.match(caret.text, /^\| 1 \|/, "the caret did not land on the row that was clicked");
  const cell = await h.page.evaluate(
    (pos) => window.__mdm.view.state.doc.sliceString(pos, pos + 1),
    ranges[0][0]
  );
  assert.equal(cell, "1", "the caret did not land on the first cell of that row");
  assert.equal(
    await h.page.evaluate(() => document.querySelectorAll("#app .cm-line.mdm-table-line").length),
    4,
    "the source did not open"
  );
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The source of a table stands as the source of an equation and of a block
// of code stand, at the owner's request (2026-09-23): on the card of the code
// ground, coloured from the palette of the code on a card (its marks in the
// grey of a comment, the cells of its head in the colour of a keyword; the
// brass of the scores was tried first and turned down), and with a copy
// button in the rail beside it. A block of code in the same
// document is the measure of the card: the same ground, face, size and
// padding, read off one of its lines. A last row too long for the column is
// there for the card's scroll, which the table's lines take in one piece.
const TABLE_CARD_DOC = [
  "A block of code, the measure of a card.",
  "",
  "```python",
  "x = 1",
  "```",
  "",
  "| a | `b` |",
  "| :--- | ---: |",
  "| $x$ | **y** |",
  "| a row too long | for the column of a narrow pane, which it runs on past by a good deal |",
  "",
  "After.",
  "",
].join("\n");

test("an open table stands on a card, coloured as code is, with its copy in the rail", { skip }, async () => {
  const h = await open({ text: TABLE_CARD_DOC, scores: 0, withFrontMatter: false });
  await setSelection(h.page, await posOf(h.page, "y**"));
  await sleep(300);
  const seen = await h.page.evaluate(() => {
    const px = (n) => Math.round(n * 100) / 100;
    const look = (el) => {
      const cs = getComputedStyle(el);
      return { ground: cs.backgroundColor, face: cs.fontFamily, size: cs.fontSize, space: cs.whiteSpace, side: cs.paddingLeft };
    };
    const lines = Array.from(document.querySelectorAll("#app .cm-line.mdm-table-line"));
    const code = document.querySelector("#app .cm-line.mdm-code-line");
    const ink = (token) => {
      const probe = document.createElement("span");
      probe.style.color = "var(" + token + ")";
      document.getElementById("app").appendChild(probe);
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    };
    const deepestInk = (el) => {
      let deepest = el;
      while (deepest.firstElementChild) deepest = deepest.firstElementChild;
      return getComputedStyle(deepest).color;
    };
    const table = document.querySelector("#app .mdm-table");
    const rail = table.querySelector(":scope > .mdm-chrome");
    const copy = rail.querySelector(".mdm-copy");
    const column = document.querySelector("#app .cm-content").getBoundingClientRect();
    return {
      count: lines.length,
      looks: lines.map((l) => JSON.stringify(look(l))),
      code: JSON.stringify(look(code)),
      first: lines[0].classList.contains("mdm-table-first") && parseFloat(getComputedStyle(lines[0]).paddingTop) > 0,
      last: lines[lines.length - 1].classList.contains("mdm-table-last") && parseFloat(getComputedStyle(lines[lines.length - 1]).paddingBottom) > 0,
      // One width of scroll for the whole card, the longest line's.
      widths: Array.from(new Set(lines.map((l) => l.scrollWidth))).length,
      // The marks of the table, line by line, the outermost element of each,
      // and the cells of its head.
      marks: lines.slice(0, 3).map((l) =>
        Array.from(l.querySelectorAll(".mdm-table-mark"))
          .filter((d) => !d.parentElement.closest(".mdm-table-mark"))
          .map((d) => d.textContent)
      ),
      heads: lines.map((l) => Array.from(l.querySelectorAll(".mdm-table-head")).map((d) => d.textContent)),
      markInks: Array.from(new Set(lines.flatMap((l) => Array.from(l.querySelectorAll(".mdm-table-mark"))).map(deepestInk))),
      headInk: getComputedStyle(lines[0].querySelector(".mdm-table-head")).color,
      // Nothing of the table in the brass of the delimiters of a fence.
      brassed: lines.flatMap((l) => Array.from(l.querySelectorAll(".mdm-delim"))).length,
      comment: ink("--mdm-syn-comment"),
      keyword: ink("--mdm-syn-keyword"),
      rail: {
        open: rail.classList.contains("mdm-chrome--open"),
        active: rail.classList.contains("mdm-chrome--active"),
        shown: getComputedStyle(copy).visibility,
        off: px(rail.getBoundingClientRect().left - column.right),
        level: px(rail.getBoundingClientRect().top - lines[0].getBoundingClientRect().top),
      },
    };
  });
  assert.equal(seen.count, 4, "the four lines of the table did not show");
  seen.looks.forEach((l, i) => assert.equal(l, seen.code, "line " + (i + 1) + " of the table is not on the card a block of code is on"));
  assert.ok(seen.first, "the first line of the table does not open the card");
  assert.ok(seen.last, "the last line of the table does not close the card");
  assert.equal(seen.widths, 1, "the lines of the table scroll over different widths");
  assert.deepEqual(seen.marks, [
    ["|", "|", "`", "`", "|"],
    ["| :--- | ---: |"],
    ["|", "$", "$", "|", "|"],
  ], "the pipes, the row of alignment and the marks of code and maths are not the table's marks");
  assert.deepEqual(seen.heads, [["a", "`b`"], [], [], []], "the cells of the head, and only those, are not marked as the head");
  assert.deepEqual(seen.markInks, [seen.comment], "a mark of the table is not drawn in the grey of a comment");
  assert.equal(seen.headInk, seen.keyword, "the head of the table is not drawn in the colour of a keyword");
  assert.equal(seen.brassed, 0, "a mark of the table is drawn in the brass of the delimiters");
  assert.deepEqual(
    seen.rail,
    { open: true, active: true, shown: "visible", off: 10, level: 0 },
    "the copy of an open table is not up in the rail, level with its first line"
  );

  // At a narrow pane the long row runs past the column: the card scrolls in
  // one piece and the document does not, and Home and End go to the ends of
  // the line and not to the ends of the card's window.
  await h.page.setViewport({ width: 480, height: 2400 });
  await sleep(300);
  await setSelection(h.page, await posOf(h.page, "good deal"));
  await sleep(300);
  const scrolled = await h.page.evaluate(() => {
    const lines = Array.from(document.querySelectorAll("#app .cm-line.mdm-table-line"));
    const scroller = document.querySelector("#app .cm-scroller");
    return {
      offsets: Array.from(new Set(lines.map((l) => l.scrollLeft))),
      documentHeld: scroller.scrollWidth - scroller.clientWidth,
    };
  });
  assert.equal(scrolled.offsets.length, 1, "the lines of the table stand at different offsets: " + scrolled.offsets);
  assert.ok(scrolled.offsets[0] > 0, "the card did not scroll to the caret at the end of its long row");
  assert.equal(scrolled.documentHeld, 0, "the document scrolled sideways for a row of the table");
  await h.page.keyboard.press("Home");
  await sleep(300);
  const home = await h.page.evaluate(() => {
    const view = window.__mdm.view;
    const head = view.state.selection.main.head;
    return head - view.state.doc.lineAt(head).from;
  });
  assert.equal(home, 0, "Home stopped short of the start of the row: column " + home);
  assert.equal(await docText(h.page), TABLE_CARD_DOC, "the document was changed by looking at it");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The caption written beside a table is a line of the table's card while
// its source is open, on its side of the rows, and the blank line between
// the two with it (the owner, 2026-11-20: "I want the caption to come into
// the code block, whether it is over the table or under it"); until then
// it stood as a line of prose beside the card. The card's rail stands on
// its first line, the caption's where it is written over the table, and
// the copy copies the card, caption and all, as written.
const TABLE_CAPTION_DOC = [
  "A block of code, the measure of a card.",
  "",
  "```python",
  "x = 1",
  "```",
  "",
  "| a | b |",
  "|---|---|",
  "| 1 | 2 |",
  "",
  ": Under the rows, in words enough to run past the column of the card and to be scrolled with its rows {#tbl-under}",
  "",
  "Between.",
  "",
  ": Over the rows {#tbl-over}",
  "| c | d |",
  "|---|---|",
  "| 3 | 4 |",
  "",
  "After.",
].join("\n");

test("a table's caption is a line of its card, over the rows or under them as it is written, the rail on the card's first line and the copy with the caption in it", { skip }, async () => {
  const h = await open({ text: TABLE_CAPTION_DOC, scores: 0, withFrontMatter: false });
  const card = async function (needle) {
    await setSelection(h.page, await posOf(h.page, needle));
    await sleep(300);
    return h.page.evaluate(() => {
      const look = (el) => {
        const cs = getComputedStyle(el);
        return JSON.stringify({ ground: cs.backgroundColor, face: cs.fontFamily, size: cs.fontSize, side: cs.paddingLeft });
      };
      const lines = Array.from(document.querySelectorAll("#app .cm-line.mdm-table-line"));
      const table = document.querySelector("#app .mdm-table:has(> .mdm-chrome.mdm-chrome--open)");
      const rail = table.querySelector(":scope > .mdm-chrome");
      return {
        lines: lines.map((l) => l.textContent),
        looks: Array.from(new Set(lines.map(look))),
        code: look(document.querySelector("#app .cm-line.mdm-code-line")),
        // One width of scroll for the whole card, the longest line's, which
        // is the caption's under the rows.
        widths: Array.from(new Set(lines.map((l) => l.scrollWidth))).length,
        first: lines[0].classList.contains("mdm-table-first"),
        last: lines[lines.length - 1].classList.contains("mdm-table-last"),
        // The drawing straight under the card, nothing between.
        under: lines[lines.length - 1].nextElementSibling === table,
        level: Math.round((rail.getBoundingClientRect().top - lines[0].getBoundingClientRect().top) * 100) / 100,
        // Marked while the main caret is anywhere on the card, the
        // caption's line included.
        active: rail.classList.contains("mdm-chrome--active"),
        copy: table.getAttribute("data-mdm-source"),
        differ: window.__mdm.checkDecorations(),
      };
    });
  };
  try {
    const under = await card("Under the");
    const long = ": Under the rows, in words enough to run past the column of the card and to be scrolled with its rows {#tbl-under}";
    assert.deepEqual(under.lines, ["| a | b |", "|---|---|", "| 1 | 2 |", "", long]);
    assert.deepEqual(under.looks, [under.code], "a line of the card is not on the card a block of code is on");
    assert.deepEqual([under.widths, under.first, under.last, under.under, under.level, under.active, under.differ], [1, true, true, true, 0, true, null]);
    assert.equal(under.copy, "| a | b |\n|---|---|\n| 1 | 2 |\n\n" + long);
    // From a cell, the same card.
    assert.deepEqual((await card("| 1 |")).lines, under.lines);
    const over = await card("Over the");
    assert.equal(over.active, true, "the rail is not marked with the caret in the caption over the rows");
    assert.deepEqual((await card("| 3 |")).lines, over.lines);
    assert.deepEqual(over.lines, [": Over the rows {#tbl-over}", "| c | d |", "|---|---|", "| 3 | 4 |"]);
    assert.deepEqual(over.looks, [over.code]);
    assert.deepEqual([over.widths, over.first, over.last, over.under, over.level, over.active, over.differ], [1, true, true, true, 0, true, null]);
    assert.equal(over.copy, ": Over the rows {#tbl-over}\n| c | d |\n|---|---|\n| 3 | 4 |");
    assert.equal(await docText(h.page), TABLE_CAPTION_DOC, "the document was changed by looking at it");
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
  // In a quote, a caption of two lines: the > of its second line is put
  // away on the card, as a row's is. And a caption that opens an item of a
  // list: the item's marker is drawn once, by the drawing while the
  // caption's line is put away and by that line while it is on the card.
  const nested = [
    "Before.",
    "",
    "> | e | f |",
    "> |---|---|",
    "> | 5 | 6 |",
    ">",
    "> : In a quote,",
    "> on two lines {#tbl-q}",
    "",
    "- : Opening an item {#tbl-item}",
    "",
    "  | g | h |",
    "  |---|---|",
    "  | 7 | 8 |",
    "",
    "After.",
  ].join("\n");
  const g = await open({ text: nested, scores: 0, withFrontMatter: false });
  const markers = () => g.page.evaluate(() => Array.from(document.querySelectorAll("#app .mdm-li-marker")).filter((m) => m.getBoundingClientRect().width > 0).length);
  try {
    await setSelection(g.page, await posOf(g.page, "| 5 |"));
    await sleep(300);
    const quoted = await g.page.evaluate(() => Array.from(document.querySelectorAll("#app .cm-line.mdm-table-line")).map((l) => l.textContent));
    assert.deepEqual(quoted.slice(3), ["", ": In a quote,", "on two lines {#tbl-q}"]);
    await setSelection(g.page, await posOf(g.page, "After."));
    await sleep(300);
    assert.equal(await markers(), 1, "the marker of the item is not drawn once with the caption put away");
    await setSelection(g.page, await posOf(g.page, "| 7 |"));
    await sleep(300);
    assert.equal(await markers(), 1, "the marker of the item is not drawn once with the caption on the card");
    assert.equal(await g.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(g.errors, []);
  } finally {
    await g.close();
  }
});

// The copy button of a table copies the table as Markdown, its rows as they
// were typed and nothing of the quote or the list it stands in, the way the
// copy of a card of code leaves those out. The rail comes up on a shut table
// under the pointer, as it does on an equation, and its copy leaves the caret
// where it was; on an open one it is up while the caret is in the table.
const TABLES_IN_CONTAINERS = [
  "Prose.",
  "",
  "> | a | b |",
  "> | --- | --- |",
  "> | 1 | $x$ |",
  "",
  "- An item holding a table:",
  "",
  "  | c | d |",
  "  | :-- | --: |",
  "  | 3 | 4 |",
  "",
  "The end.",
  "",
].join("\n");

test("a table's copy button copies it as Markdown, without the quote or the list it stands in", { skip }, async () => {
  const h = await open({ text: TABLES_IN_CONTAINERS, scores: 0, withFrontMatter: false, clipboard: true });
  await setSelection(h.page, 2);
  await sleep(250);
  const tableAt = (i) =>
    h.page.evaluate((i) => {
      const el = document.querySelectorAll("#app .mdm-table")[i];
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.left + 20, y: r.top + 12 };
    }, i);
  const copyAt = (i) =>
    h.page.evaluate((i) => {
      const copy = document.querySelectorAll("#app .mdm-table")[i].querySelector(":scope > .mdm-chrome .mdm-copy");
      const r = copy.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, shown: getComputedStyle(copy).visibility };
    }, i);
  // The quoted one, shut: the pointer on it brings its rail up.
  const quoted = await tableAt(0);
  await h.page.mouse.move(quoted.x, quoted.y);
  await sleep(300);
  const button = await copyAt(0);
  assert.equal(button.shown, "visible", "the pointer on a shut table did not bring its copy up");
  await h.page.mouse.move(button.x, button.y);
  await sleep(200);
  await h.page.mouse.click(button.x, button.y);
  await sleep(100);
  const pulsed = await h.page.evaluate(() => document.querySelectorAll("#app .mdm-table.mdm-copy-pulse").length);
  await sleep(300);
  assert.deepEqual(
    await h.page.evaluate(() => window.__copied),
    ["| a | b |\n| --- | --- |\n| 1 | $x$ |"],
    "the quoted table was not copied as a table"
  );
  assert.equal(pulsed, 1, "the table that was copied gave no pulse");
  assert.equal(
    await h.page.evaluate(() => window.__mdm.view.state.selection.main.head),
    2,
    "the copy moved the caret"
  );
  assert.equal(
    await h.page.evaluate(() => document.querySelectorAll("#app .cm-line.mdm-table-line").length),
    0,
    "the copy opened the table"
  );
  // The one in the list, open: its rail is up with the caret in it.
  await setSelection(h.page, await posOf(h.page, "| 3"));
  await sleep(300);
  const listed = await copyAt(1);
  assert.equal(listed.shown, "visible", "the copy of an open table is not up");
  await h.page.mouse.click(listed.x, listed.y);
  await sleep(300);
  assert.deepEqual(
    (await h.page.evaluate(() => window.__copied))[1],
    "| c | d |\n| :-- | --: |\n| 3 | 4 |",
    "the table in the list was copied with its indent"
  );
  assert.equal(await docText(h.page), TABLES_IN_CONTAINERS, "a copy changed the document");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A table in a quote, open: the `>` of its lines are put away but on the
// line the caret is on, as a fence in a quote does with its own (G033).
// Lezer hangs the `>` of every line but the first under the table, where the
// walk that puts marks away never went, so they stood on the card at the
// head of those lines while the first line's, which is the quote's, was put
// away.
test("a table in a quote shows its > on the caret's line alone, as a fence does", { skip }, async () => {
  const h = await open({ text: TABLES_IN_CONTAINERS, scores: 0, withFrontMatter: false });
  const shown = async (needle) => {
    await setSelection(h.page, await posOf(h.page, needle));
    await sleep(300);
    return h.page.evaluate(() =>
      Array.from(document.querySelectorAll("#app .cm-line.mdm-table-line"))
        .slice(0, 3)
        .map((l) => l.textContent)
    );
  };
  assert.deepEqual(
    await shown("| 1 |"),
    ["| a | b |", "| --- | --- |", "> | 1 | $x$ |"],
    "the > of a line the caret is not on stood on the card"
  );
  assert.deepEqual(
    await shown("| --- |"),
    ["| a | b |", "> | --- | --- |", "| 1 | $x$ |"],
    "the > did not follow the caret to the row of alignment"
  );
  assert.equal(await docText(h.page), TABLES_IN_CONTAINERS, "the document was changed by looking at it");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// Fourteen columns of prose at a 600px pane: the columns squeeze to their
// longest word and the box scrolls the rest, and no word is broken in the
// middle. CodeMirror sets `overflow-wrap: anywhere` on the content, which
// reached the cells and cut "another" into "anot" and "her" (G045); the
// page's cells wrap between words only. Every word of every cell is read as
// a Range and asked how many boxes it takes: one, or it was broken.
test("a wide table squeezes its columns to their longest word and scrolls the rest, breaking no word", { skip }, async () => {
  const cols = Array.from({ length: 14 }, (_, i) => "c" + String(i + 1).padStart(2, "0"));
  const text = [
    "Before.",
    "",
    "| " + cols.join(" | ") + " |",
    "|" + cols.map(() => "-----").join("|") + "|",
    "| a long cell value | another long cell value | yet another | and another | still going | " +
      Array.from({ length: 8 }, () => "more text").join(" | ") +
      " | the end |",
    "",
    "After.",
    "",
  ].join("\n");
  const h = await open({ text, scores: 0, withFrontMatter: false });
  await h.page.setViewport({ width: 600, height: 800 });
  await h.page.evaluate(() => {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  });
  await h.page.mouse.click(2, 2);
  await h.page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res))));
  const out = await h.page.evaluate(() => {
    // The box that scrolls, inside the widget: the widget itself is what the
    // rail of its copy button is placed against, out in the margin.
    const box = document.querySelector("#app .mdm-table .mdm-table-scroll");
    const broken = [];
    for (const cell of box.querySelectorAll("th, td")) {
      for (const node of cell.childNodes) {
        if (node.nodeType !== 3) continue;
        const re = /\S+/g;
        let m;
        while ((m = re.exec(node.textContent))) {
          const range = document.createRange();
          range.setStart(node, m.index);
          range.setEnd(node, m.index + m[0].length);
          if (range.getClientRects().length !== 1) broken.push(m[0]);
        }
      }
    }
    // What the editor itself holds back sideways: a box that does not scroll
    // reports its ink past its width all the same, and it is the document
    // that takes the overflow then.
    const scroller = document.querySelector("#app .cm-scroller");
    return { box: box.clientWidth, ink: box.scrollWidth, documentHeld: scroller.scrollWidth - scroller.clientWidth, broken };
  });
  assert.deepEqual(out.broken, [], "words broken inside a cell");
  assert.ok(out.ink > out.box, "the table did not scroll inside its box: " + JSON.stringify(out));
  assert.equal(out.documentHeld, 0, "the table stretched the document sideways: " + JSON.stringify(out));
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A table too tall for the pane, with prose above and below it, for the
// scroll the reveal used to cause.
const TALL_TABLE = [
  ...Array.from({ length: 20 }, (_, i) => "Paragraph " + (i + 1) + " above.\n"),
  "| $i$ | purpose |",
  "| ---: | :--- |",
  ...Array.from({ length: 14 }, (_, i) => "| " + (i + 1) + " | row " + (i + 1) + " |"),
  "",
  ...Array.from({ length: 20 }, (_, i) => "Paragraph " + (i + 1) + " below.\n"),
].join("\n");

test("opening a table from a click does not scroll the document out from under it", { skip }, async () => {
  const h = await open({ text: TALL_TABLE, withFrontMatter: false, scores: 0, height: 600 });
  // The head of the table off the top of the pane, which is the case the
  // source used to grow into: its lines are added above the drawing, so
  // everything under them moved down by the height they took.
  await h.page.evaluate(() => {
    const { EditorView } = window.__mdm.CM;
    const view = window.__mdm.view;
    const at = view.state.doc.toString().indexOf("| $i$");
    view.dispatch({ effects: EditorView.scrollIntoView(at, { y: "start" }) });
  });
  await sleep(350);
  const click = await h.page.evaluate(() => {
    const scroller = window.__mdm.view.scrollDOM;
    const box = scroller.getBoundingClientRect();
    const table = document.querySelector("#app .mdm-table");
    const r = table.getBoundingClientRect();
    scroller.scrollTop += r.top - box.top + 100; // 100px of the table off the top
    const rows = document.querySelectorAll("#app .mdm-table tbody tr");
    const cell = rows[rows.length - 1].children[1].getBoundingClientRect();
    return { x: cell.x + cell.width / 2, y: cell.y + cell.height / 2 };
  });
  await sleep(250);
  await h.page.mouse.click(click.x, click.y);
  await sleep(350);
  const landed = await h.page.evaluate(() => {
    const view = window.__mdm.view;
    const coords = view.coordsAtPos(view.state.selection.main.head);
    return coords ? (coords.top + coords.bottom) / 2 : null;
  });
  assert.ok(landed !== null, "the caret is not on the screen");
  // The line of the cell that was clicked sits where that cell was.
  assert.ok(
    Math.abs(landed - click.y) <= 4,
    "the source opened " + Math.round(landed - click.y) + "px from the click"
  );
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---------- Images ----------

const IMAGE_DOC = [
  "Two figures.",
  "",
  "![One beside the text.](figures/near.svg)",
  "",
  "![One written by another project.](/data/runs/figures/far.svg)",
  "",
  "![One named by a URL.](file:///data/runs/figures/url.svg)",
  "",
].join("\n");

test("a relative image hangs from the folder of the document, an absolute one from the root", { skip }, async () => {
  // The two bases the host hands over, as it builds them for a document in
  // /home/me/papers: the folder for a relative path, the root of the
  // filesystem for an absolute one.
  const h = await open({
    text: IMAGE_DOC,
    withFrontMatter: false,
    scores: 0,
    seed: { docBase: "https://vsc.test/home/me/papers", fileBase: "https://vsc.test/" },
  });
  const srcs = await h.page.evaluate(() =>
    Array.from(document.querySelectorAll("#app img.mdm-image")).map((i) => i.getAttribute("src"))
  );
  assert.deepEqual(srcs, [
    "https://vsc.test/home/me/papers/figures/near.svg",
    // Not the folder of the document with the absolute path glued behind it.
    "https://vsc.test/data/runs/figures/far.svg",
    // A file URL is an address already (G023).
    "file:///data/runs/figures/url.svg",
  ]);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A figure small enough to write into the document, so the test has one that
// really loads: a 100x70 white PNG.
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGQAAABGCAYAAAAr1V1TAAAAKklEQVR4" +
  "nO3BAQ0AAADCoPdPbQ8HFAAAAAAAAAAAAAAAAAAAAAAAAHwbLcQAAaHYVR0AAAAASUVORK5CYII=";

test("a figure carries the pointer, and a click on it opens its source", { skip }, async () => {
  const text = ["Above.", "", "![A figure.](" + PNG + ")", "", "Below.", ""].join("\n");
  const h = await open({ text, withFrontMatter: false, scores: 0 });
  const cursor = await h.page.evaluate(
    () => getComputedStyle(document.querySelector("#app img.mdm-image")).cursor
  );
  // The caret of the text says "type here", and on a drawing that opens it
  // said the wrong thing: a score, an equation and a table all point.
  assert.equal(cursor, "pointer");
  const box = await h.page.evaluate(() => {
    const r = document.querySelector("#app img.mdm-image").getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await h.page.mouse.click(box.x, box.y);
  await sleep(300);
  const opened = await h.page.evaluate(() => {
    const fig = document.querySelector("#app .mdm-figure--open");
    const source = Array.from(document.querySelectorAll("#app .cm-line")).find((l) => l.textContent.startsWith("![A figure.]("));
    return {
      drawn: !!fig && !!fig.querySelector("img.mdm-image"),
      under: !!fig && !!source && source.getBoundingClientRect().bottom <= fig.getBoundingClientRect().top + 1,
      head: window.__mdm.view.state.selection.main.head,
      line: window.__mdm.view.state.doc
        .lineAt(window.__mdm.view.state.selection.main.head)
        .text.slice(0, 13),
    };
  });
  // The figure stays drawn under its open source, the preview of what is
  // typed, as a table stays under its rows; not in place of the source,
  // which is what the caret is in (the owner, 2026-11-21: a picture does
  // what every drawing does; until then an open figure was not drawn).
  assert.equal(opened.drawn, true, "the figure was not drawn under its open source");
  assert.equal(opened.under, true, "the figure does not stand under its source");
  assert.equal(opened.line, "![A figure.](", "the caret is not in the source of the figure");
  // At the head of the source, the `![`, as a click on a table lands at the
  // head of its source; not at the end of the line the block stands after.
  assert.equal(opened.head, text.indexOf("![A figure."), "the caret is not at the head of the source");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---------- Links ----------

// The blue of a link is the page's, side by side (`link` in SIDES, mdm.lua),
// and a citation and the number of a note are drawn in it too. Those two
// named the light side's value themselves and stood in it on the dark side,
// beside links in the dark side's own blue.
test("a link, a citation and the number of a note are drawn in the page's link blue, on either side", { skip }, async () => {
  const lua = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "_extensions", "mdm", "mdm.lua"), "utf8");
  const start = lua.indexOf("local SIDES = {");
  const sides = lua.slice(start, lua.indexOf("\n}\n", start));
  const page = {};
  for (const m of sides.matchAll(/\n {2}(light|dark) = \{[^}]*?\n {4}link = "#([0-9a-f]{6})"/g)) {
    const n = parseInt(m[2], 16);
    page[m[1]] = "rgb(" + (n >> 16) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ")";
  }
  assert.deepEqual(Object.keys(page).sort(), ["dark", "light"], "the link colours of SIDES were not found in mdm.lua");
  const text = "A [link](https://example.com), a citation [@knuth] and a note.[^1]\n\n[^1]: The note.\n";
  for (const side of ["light", "dark"]) {
    const h = await open({ text, scores: 0, seed: { settings: { theme: side, frontMatter: "hidden" } } });
    const seen = await h.page.evaluate(() => {
      // Off the deepest box that holds the text, which is what paints it.
      const ink = (el) => {
        while (el.firstElementChild && el.firstElementChild.textContent === el.textContent) el = el.firstElementChild;
        return getComputedStyle(el).color;
      };
      const first = (sel) => document.querySelector("#app .cm-line " + sel);
      return { link: ink(first(".mdm-link")), citation: ink(first(".mdm-cite")), note: ink(first(".mdm-note-ref")) };
    });
    assert.deepEqual(seen, { link: page[side], citation: page[side], note: page[side] }, side);
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// A link open for editing, and the twins of one: the marks in the grey of
// every mark, the words in the link's blue, and the address in the code face,
// a little smaller and in the faint ink, as the definition of a link is set.
// The whole of it used to come out in the blue, brackets and address in the
// prose's face (G016's selector reached the marks). The owner's A of
// design/design-links.html.
const OPEN_LINKS = [
  'A **bold** run, and [the words](https://example.com/a/path "A title") of a link.',
  "",
  "A [reference][abc], an address <https://example.com/x>, a picture ![its alt](pic.png) and a note.[^1]",
  "",
  '[abc]: https://example.com/ref "Its title"',
  "",
  "[^1]: The note.",
  "",
].join("\n");
// The code face's 0.88em of the prose's 16px at the page's factor, as Chrome
// writes it: 12.672px at 0.9, 11.4048px at 0.81.
const ADDRESS_SIZE = +(16 * 0.88 * PAGE).toFixed(4) + "px";

test("an open link sets its marks in grey and its address in the code face and the faint ink, and so do its twins", { skip }, async () => {
  for (const side of ["light", "dark"]) {
    const h = await open({ text: OPEN_LINKS, scores: 0, seed: { settings: { theme: side, frontMatter: "hidden" } } });
    const carets = await Promise.all([
      posOf(h.page, "bold", 2),
      posOf(h.page, "the words", 2),
      posOf(h.page, "reference", 2),
      posOf(h.page, "example.com/x", 2),
      posOf(h.page, "its alt", 2),
      posOf(h.page, "[^1]", 2),
      posOf(h.page, "The note", 2),
      // The definition draws nothing on the page and is out of sight while
      // you read (2026-11-26): a caret in it shows it, small and faint.
      posOf(h.page, "example.com/ref", 2),
    ]);
    for (const at of carets) assert.ok(at > 0, "the fixture lost a place to put a caret in");
    await setSelection(h.page, carets.map((at) => ({ anchor: at })));
    await sleep(250);
    const seen = await h.page.evaluate(() => {
      // Every run of text, with what it is and how it is painted: the box a
      // glyph is painted by is its parent element.
      const runs = (root) => {
        const out = [];
        const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
          if (!t.textContent.trim()) continue;
          const box = t.parentElement;
          const s = getComputedStyle(box);
          out.push({
            text: t.textContent,
            kind: box.closest(".mdm-mark") ? "mark" : box.closest(".mdm-link-dest") ? "address" : "words",
            colour: s.color,
            face: s.fontFamily,
            size: s.fontSize,
          });
        }
        return out;
      };
      const bold = Array.from(document.querySelectorAll("#app .mdm-mark")).find((m) => m.textContent === "**");
      const definition = document.querySelector("#app .cm-line.mdm-linkref-line");
      const outer = Array.from(document.querySelectorAll("#app .cm-line .mdm-link")).filter((el) => !el.parentElement.closest(".mdm-link"));
      // The picture's address is the one no link holds.
      const picture = Array.from(document.querySelectorAll("#app .mdm-link-dest")).filter((d) => !d.closest(".mdm-link"));
      const addresses = Array.from(document.querySelectorAll("#app .mdm-link-dest")).map((d) => {
        const s = getComputedStyle(d);
        return { text: d.textContent, lineHeight: s.lineHeight, size: s.fontSize, wordBreak: s.wordBreak };
      });
      return {
        grey: bold ? getComputedStyle(bold).color : null,
        faint: getComputedStyle(definition).color,
        code: getComputedStyle(definition).fontFamily,
        links: outer.map((el) => ({ text: el.textContent, blue: getComputedStyle(el).color, runs: runs(el) })),
        picture: picture.map((d) => runs(d)).flat(),
        notes: Array.from(document.querySelectorAll("#app .mdm-note-ref")).map((el) => runs(el)),
        definition: runs(definition),
        addresses: addresses,
      };
    });
    const which = " (" + side + ")";
    assert.ok(seen.grey, "the ** of the bold run was not showing" + which);
    assert.notEqual(seen.faint, seen.grey, "the faint ink and the grey of a mark are one colour" + which);
    const texts = seen.links.map((l) => l.text);
    assert.deepEqual(
      texts,
      ['[the words](https://example.com/a/path "A title")', "[reference][abc]", "<https://example.com/x>"],
      "the links did not all open" + which
    );
    const [inline, reference, auto] = seen.links;
    const check = (runs, where) => {
      for (const r of runs) {
        const at = where + ", `" + r.text + "`" + which;
        if (r.kind === "mark") assert.equal(r.colour, seen.grey, at + ": a mark out of the marks' grey");
        else if (r.kind === "address") {
          assert.equal(r.colour, seen.faint, at + ": an address out of the faint ink");
          assert.equal(r.face, seen.code, at + ": an address out of the code face");
          assert.equal(r.size, ADDRESS_SIZE, at + ": an address not at 0.88 of the prose");
        }
      }
    };
    // The link: [ ] ( ) in grey, the words blue, the address and its title
    // faint in the code face.
    assert.deepEqual(inline.runs.filter((r) => r.kind === "mark").map((r) => r.text), ["[", "]", "(", ")"], JSON.stringify(inline.runs));
    assert.deepEqual(inline.runs.filter((r) => r.kind === "address").map((r) => r.text).join(" "), 'https://example.com/a/path "A title"');
    for (const r of inline.runs.filter((r) => r.kind === "words")) assert.equal(r.colour, inline.blue, "the words `" + r.text + "` left the link's blue" + which);
    check(inline.runs, "the link");
    // By reference: its label is its address.
    assert.deepEqual(reference.runs.filter((r) => r.kind === "address").map((r) => r.text).join(""), "[abc]", JSON.stringify(reference.runs));
    check(reference.runs, "the reference");
    // In angle brackets: the brackets are marks, and the address is the
    // words the page prints, in the blue.
    assert.deepEqual(auto.runs.filter((r) => r.kind === "mark").map((r) => r.text), ["<", ">"], JSON.stringify(auto.runs));
    for (const r of auto.runs.filter((r) => r.kind === "words")) assert.equal(r.colour, auto.blue, "the address in angle brackets left the blue" + which);
    check(auto.runs, "the address in angle brackets");
    // The picture: its address as a link's.
    assert.deepEqual(seen.picture.filter((r) => r.kind === "address").map((r) => r.text), ["pic.png"], JSON.stringify(seen.picture));
    check(seen.picture, "the picture");
    // The note's call and its definition, open: `[^` and `]` (`]:`) in grey,
    // the label in the blue.
    assert.equal(seen.notes.length, 2, JSON.stringify(seen.notes));
    for (const note of seen.notes) {
      assert.deepEqual(note.filter((r) => r.kind === "mark").map((r) => r.text).length, 2, JSON.stringify(note));
      check(note, "the note");
      for (const r of note.filter((r) => r.kind === "words")) assert.equal(r.colour, inline.blue, "the note's label left the blue" + which);
    }
    // The definition: faint in every part, its colon in the grey of a mark.
    assert.deepEqual(seen.definition.filter((r) => r.kind === "mark").map((r) => r.text), [":"], JSON.stringify(seen.definition));
    for (const r of seen.definition.filter((r) => r.kind !== "mark")) {
      assert.equal(r.colour, seen.faint, "the definition's `" + r.text + "` out of the faint ink" + which);
    }
    // Its own line box inside the row's (a line height of 1), and free to
    // break at any character.
    assert.equal(seen.addresses.length, 3, JSON.stringify(seen.addresses));
    for (const a of seen.addresses) {
      assert.equal(a.lineHeight, a.size, "the address `" + a.text + "` keeps a line box of its own" + which);
      assert.equal(a.wordBreak, "break-all", "the address `" + a.text + "` cannot break" + which);
    }
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// An address is one word to the line breaker, unless it happens to carry a
// hyphen: it went whole to the next row and left the row it came from
// stretched across the column by the justification. It breaks where the
// column ends instead, so the `(` stays on the row of the `]` it follows.
// The address here has no hyphen, which would let it break without that.
test("an open link's long address breaks where the column ends instead of leaving its row stretched", { skip }, async () => {
  const text =
    'The whole edition is scanned at [IMSLP](https://imslp.org/wiki/Category:Bach,_Johann_Sebastian_Bach_Gesellschaft_Ausgabe "Petrucci Music Library"), and the sentence runs on.\n';
  const h = await open({ text, scores: 0, seed: { settings: { textAlign: "justify" } } });
  await setSelection(h.page, await posOf(h.page, "IMSLP", 2));
  await sleep(250);
  const seen = await h.page.evaluate(() => {
    const link = document.querySelector("#app .cm-line .mdm-link");
    const mark = (t) => Array.from(link.querySelectorAll(".mdm-mark")).find((m) => m.textContent === t);
    const address = link.querySelector(".mdm-link-dest");
    return {
      close: mark("]").getBoundingClientRect().bottom,
      open: mark("(").getBoundingClientRect().bottom,
      rows: address ? new Set(Array.from(address.getClientRects()).map((r) => Math.round(r.bottom))).size : 0,
    };
  });
  assert.ok(Math.abs(seen.open - seen.close) < 2, "the ( went to another row than the ]: " + JSON.stringify(seen));
  assert.ok(seen.rows >= 2, "the address did not break across rows: " + JSON.stringify(seen));
  assert.deepEqual(h.errors, []);
  await h.close();
});

// An address printed as it is written is a link whose words are its own
// address: bare, in angle brackets, a mail address or a link written
// `[url](url)`, in the prose, in a heading and in a cell. It is set in the
// code face at the size inline code has, as LaTeX sets a \url, and a link
// written in words keeps the face of the prose: the owner's word of
// 2026-10-13, over a URL of the reference list drawn in the roman (the list
// is held in html.test.js, where the host that draws it is). It has no line
// height of its own and is out of the roman's adjust, so its row is a row of
// words and the address is as wide as the page sets it. What nothing prints
// is no address: where a link goes, a URL among a link's words, stressed or
// not, words that hold anything but text, a `www.` name and a definition. And two faults of a cell, found on the way: an
// address in angle brackets was drawn as nothing, and a `www.` name as a
// link, which the page does not make of it.
const ADDRESSES = [
  "A row of words and nothing else in it.",
  "",
  "## Words of a heading",
  "",
  "## At https://example.org/head",
  "",
  "A bare https://example.org/bare address.",
  "",
  "In angle brackets <https://example.org/angle>, a mail <me@example.org>, its own words [https://example.org/own](https://example.org/own) and a mail for words [you@example.org](mailto:you@example.org).",
  "",
  "A [worded link](https://example.org/words), a [link holding https://example.org/held among its words](https://example.org/dest), one [holding *https://example.org/stressed* too](https://example.org/dest2), `code` and www.example.org.",
  "",
  "| Where | Address |",
  "| --- | --- |",
  "| words | words |",
  "| bare | https://example.org/cell |",
  "| angle | <https://example.org/cell2> |",
  "| worded | [a link](https://example.org/cell3) |",
  "| code | [`https://example.org/em`](https://example.org/em) |",
  "| www | www.example.org |",
  "",
  "[abc]: https://example.org/definition",
  "",
].join("\n");

test("an address printed as it is written is set in the code face at the size of inline code, in a row no taller than a row of words, and a link written in words is not", { skip }, async () => {
  const printed = [
    "https://example.org/head",
    "https://example.org/bare",
    "https://example.org/angle",
    "me@example.org",
    "https://example.org/own",
    "you@example.org",
    "https://example.org/cell",
    "https://example.org/cell2",
  ];
  for (const face of ["roman", "sans"]) {
    const h = await open({ text: ADDRESSES, scores: 0, seed: { settings: { textFont: face, frontMatter: "hidden" } } });
    const read = () =>
      h.page.evaluate(() => {
        const round = (x) => Math.round(x * 100) / 100;
        const row = (start) =>
          Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find((l) => l.textContent.startsWith(start));
        const tall = (el) => (el ? round(el.getBoundingClientRect().height) : null);
        const tr = (first) => Array.from(document.querySelectorAll("#app .mdm-table tr")).find((r) => r.cells[0].textContent === first);
        const around = (el) => getComputedStyle(el.closest(".cm-line, td, th"));
        return {
          code: getComputedStyle(document.querySelector("#app .cm-line .mdm-inline-code")).fontFamily,
          addresses: Array.from(document.querySelectorAll("#app .mdm-address")).map((el) => {
            const s = getComputedStyle(el);
            return {
              text: el.textContent,
              face: s.fontFamily,
              // Of what it stands in: the prose, a heading, a cell.
              size: round(parseFloat(s.fontSize) / parseFloat(getComputedStyle(el.parentElement).fontSize)),
              lineHeight: s.lineHeight,
              adjust: s.fontSizeAdjust,
              blue: s.color,
              pointer: s.cursor,
            };
          }),
          // The links that hold no address of their own: the ones in words.
          worded: Array.from(document.querySelectorAll("#app .mdm-link"))
            .filter((l) => !l.closest(".mdm-address") && !l.querySelector(".mdm-address") && !l.parentElement.closest(".mdm-link"))
            .map((l) => ({ text: l.textContent, prose: getComputedStyle(l).fontFamily === around(l).fontFamily, blue: getComputedStyle(l).color })),
          rows: {
            words: tall(row("A row of words")),
            bare: tall(row("A bare")),
            heading: tall(row("Words of a heading")),
            headingAddress: tall(row("At https")),
          },
          cells: {
            words: tall(tr("words")),
            bare: tall(tr("bare")),
            angle: tall(tr("angle")),
            angleText: tr("angle").cells[1].textContent,
            wwwText: tr("www").cells[1].textContent,
            wwwLinks: tr("www").cells[1].querySelectorAll(".mdm-link").length,
          },
          inDefinition: document.querySelectorAll("#app .mdm-linkref-line .mdm-address").length,
          destinations: Array.from(document.querySelectorAll("#app .mdm-link-dest")).map((d) => ({
            text: d.textContent,
            size: getComputedStyle(d).fontSize,
            addresses: d.querySelectorAll(".mdm-address").length,
          })),
          open: Array.from(document.querySelectorAll("#app .mdm-link--open.mdm-address")).map((el) => el.textContent),
        };
      });
    const which = " (" + face + ")";
    const seen = await read();
    assert.deepEqual(seen.addresses.map((a) => a.text), printed, "the addresses the page prints are not the ones set as addresses" + which);
    assert.deepEqual(
      seen.worded.map((l) => l.text),
      ["worded link", "link holding https://example.org/held among its words", "holding https://example.org/stressed too", "a link", "https://example.org/em"],
      "the links written in words" + which
    );
    for (const a of seen.addresses) {
      const at = "`" + a.text + "`" + which;
      assert.equal(a.face, seen.code, at + ": not in the code face");
      assert.equal(a.size, 0.88, at + ": not at the size of inline code");
      assert.equal(a.lineHeight, "0px", at + ": a line height of its own");
      assert.equal(a.adjust, "none", at + ": inside the roman's adjust, which the page's code face is not");
      assert.equal(a.blue, seen.worded[0].blue, at + ": out of the link's blue");
      assert.equal(a.pointer, "pointer", at + ": without the link's pointer");
    }
    for (const l of seen.worded) assert.equal(l.prose, true, "the link `" + l.text + "` left the face of the prose" + which);
    // A row that holds an address is a row of words, in the prose, on a
    // heading and in a table.
    assert.equal(seen.rows.bare, seen.rows.words, "a row of prose with an address in it" + which + ": " + JSON.stringify(seen.rows));
    assert.equal(seen.rows.headingAddress, seen.rows.heading, "a heading with an address in it" + which + ": " + JSON.stringify(seen.rows));
    assert.equal(seen.cells.bare, seen.cells.words, "a row of the table with an address in it" + which + ": " + JSON.stringify(seen.cells));
    assert.equal(seen.cells.angle, seen.cells.words, "a row of the table with an address in angle brackets" + which + ": " + JSON.stringify(seen.cells));
    assert.equal(seen.cells.angleText, "https://example.org/cell2", "the address in angle brackets is not drawn in its cell" + which);
    assert.equal(seen.cells.wwwText, "www.example.org");
    assert.equal(seen.cells.wwwLinks, 0, "a `www.` name is a link in a cell, and text on the page" + which);
    assert.equal(seen.inDefinition, 0, "the address of a definition is set as a printed one" + which);
    // With the caret in it an address is still the address the page prints,
    // and its row no taller.
    await setSelection(h.page, await posOf(h.page, "example.org/bare", 2));
    await sleep(250);
    const bare = await read();
    assert.deepEqual(bare.open, ["https://example.org/bare"], "the bare address did not open as an address" + which);
    assert.equal(bare.rows.bare, seen.rows.words, "the row of an open address" + which + ": " + JSON.stringify(bare.rows));
    // A link written with its own address, open: the words are the printed
    // address, and where it goes is the address of any open link, at its
    // size and no smaller.
    await setSelection(h.page, await posOf(h.page, "example.org/own", 2));
    await sleep(250);
    const own = await read();
    assert.deepEqual(own.addresses.map((a) => a.text), printed, "the addresses changed as a link opened" + which);
    assert.deepEqual(
      own.destinations,
      [{ text: "https://example.org/own", size: ADDRESS_SIZE, addresses: 0 }],
      "where an open link goes" + which
    );
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// A link carries the pointer, as an equation, a picture, a table and a score
// do, since a click on it opens it; it had the caret of the text. Open, it is
// text again, the address inside it included, and the key that follows a
// link brings the pointer and the underline back over it, as VS Code's own
// editor shows a link under Ctrl.
test("a link carries the pointer until the caret is in it, and the key that follows it brings the pointer and the underline back", { skip }, async () => {
  const text =
    "A [link](https://example.com/a), a [reference][abc], an address <https://example.com/b>, a bare https://example.com/c and a note.[^1]\n\n" +
    "[abc]: https://example.com/ref\n\n[^1]: The note.\n";
  const h = await open({ text, scores: 0 });
  const links = () =>
    h.page.evaluate(() =>
      Array.from(document.querySelectorAll("#app .cm-line .mdm-link"))
        .filter((el) => !el.parentElement.closest(".mdm-link"))
        .map((el) => [el.textContent, getComputedStyle(el).cursor])
    );
  const call = () => h.page.evaluate(() => getComputedStyle(document.querySelector("#app .cm-line .mdm-note-ref")).cursor);
  assert.deepEqual(await links(), [
    ["link", "pointer"],
    ["reference", "pointer"],
    ["https://example.com/b", "pointer"],
    ["https://example.com/c", "pointer"],
  ]);
  assert.equal(await call(), "pointer", "the note's call");

  await setSelection(h.page, await posOf(h.page, "link]", 2));
  await sleep(250);
  const opened = await h.page.evaluate(() => {
    const el = document.querySelector("#app .mdm-link--open");
    const inner = el && el.querySelector(".mdm-link");
    return el && { text: el.textContent, cursor: getComputedStyle(el).cursor, address: inner && getComputedStyle(inner).cursor };
  });
  assert.deepEqual(opened, { text: "[link](https://example.com/a)", cursor: "text", address: "text" });
  const box = await h.page.evaluate(() => {
    const r = document.querySelector("#app .mdm-link--open").getClientRects()[0];
    return { x: r.x + 12, y: r.y + r.height / 2 };
  });
  await h.page.mouse.move(box.x, box.y);
  await sleep(100);
  const hovered = () =>
    h.page.evaluate(() => {
      const s = getComputedStyle(document.querySelector("#app .mdm-link--open"));
      return { cursor: s.cursor, underline: s.textDecorationLine, follow: document.getElementById("app").classList.contains("mdm--follow") };
    });
  assert.deepEqual(await hovered(), { cursor: "text", underline: "none", follow: false }, "open, under the pointer");
  // Ctrl in the harness, whose editor.multiCursorModifier is alt.
  await h.page.keyboard.down("Control");
  await sleep(80);
  assert.deepEqual(await hovered(), { cursor: "pointer", underline: "underline", follow: true }, "with Ctrl down");
  await h.page.keyboard.up("Control");
  await sleep(80);
  assert.deepEqual(await hovered(), { cursor: "text", underline: "none", follow: false }, "with Ctrl up again");
  // A window that loses the focus with the key down lets it go: the key comes
  // up somewhere else and the page never hears it.
  const follow = () => h.page.evaluate(() => document.getElementById("app").classList.contains("mdm--follow"));
  await h.page.keyboard.down("Control");
  await sleep(80);
  assert.equal(await follow(), true, "Ctrl down, before the blur");
  await h.page.evaluate(() => window.dispatchEvent(new Event("blur")));
  assert.equal(await follow(), false, "the key held through the window's blur");
  await h.page.keyboard.up("Control");

  // A bare address and a note's call, with the caret in them.
  await h.page.mouse.move(2, 2);
  await setSelection(h.page, await posOf(h.page, "example.com/c", 4));
  await sleep(250);
  assert.deepEqual((await links())[3], ["https://example.com/c", "text"], "the bare address with the caret in it");
  await setSelection(h.page, await posOf(h.page, "[^1]", 2));
  await sleep(250);
  assert.equal(await call(), "text", "the note's call with the caret in it");

  // With the modifier swapped, Ctrl adds a caret and Alt is the key that
  // follows (G083).
  await postSettings(h.page, { multiCursorModifier: "ctrlCmd" });
  await sleep(100);
  await h.page.keyboard.down("Control");
  await sleep(80);
  assert.equal(await follow(), false, "Ctrl, which adds a caret now");
  await h.page.keyboard.up("Control");
  await h.page.keyboard.down("Alt");
  await sleep(80);
  assert.equal(await follow(), true, "Alt, which follows now");
  await h.page.keyboard.up("Alt");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A link's tooltip names, under its destination, the click that follows it,
// named for the platform and for editor.multiCursorModifier, and an address
// that is its own text names the click alone. A link drawn inside a block (a
// table's cell, a caption, the words after an equation) says the same and
// is drawn again when the modifier changes; the outline, whose rows go to
// their heading and follow no link, keeps the destination alone. The owner's
// T1 of design/design-links.html.
test("a link's tooltip names the click that follows it, for the platform and the modifier in force", { skip }, async () => {
  const text = [
    "A [link](https://example.com/a) and an address <https://example.com/b>.",
    "",
    "| Cell |",
    "| ---- |",
    "| [in a table](https://example.com/c) |",
    "",
    "![A caption with [a link](https://example.com/d)](" + PNG + ")",
    "",
    "$$",
    "x^2",
    "$$ where [it](https://example.com/e) runs on.",
    "",
    "# A [heading](https://example.com/f)",
    "",
  ].join("\n");
  const tips = (page) =>
    page.evaluate(() => {
      const one = (sel) => {
        const el = document.querySelector(sel);
        return el ? el.getAttribute("title") : null;
      };
      return {
        link: one("#app .cm-line .mdm-link[data-mdm-href='https://example.com/a']"),
        address: one("#app .cm-line .mdm-link:not([data-mdm-href])"),
        table: one("#app .mdm-table .mdm-link"),
        caption: one("#app .mdm-figcaption .mdm-link"),
        tail: one("#app .mdm-math-tail .mdm-link"),
        outline: one("#app .mdm-outline .mdm-link"),
      };
    });
  const expect = (click) => ({
    link: "https://example.com/a\n" + click,
    address: click,
    table: "https://example.com/c\n" + click,
    caption: "https://example.com/d\n" + click,
    tail: "https://example.com/e\n" + click,
    outline: "https://example.com/f",
  });
  for (const [platform, first, swapped] of [
    [null, "Ctrl+click to open", "Alt+click to open"],
    ["MacIntel", "Cmd+click to open", "Option+click to open"],
  ]) {
    const h = await open({
      text,
      scores: 0,
      platform: platform || undefined,
      seed: { settings: { frontMatter: "hidden", outline: "shown" } },
    });
    const where = " (" + (platform || "the harness's platform") + ")";
    assert.deepEqual(await tips(h.page), expect(first), "with the modifier at alt" + where);
    await postSettings(h.page, { outline: "shown", multiCursorModifier: "ctrlCmd" });
    await sleep(300);
    assert.deepEqual(await tips(h.page), expect(swapped), "with the modifier at ctrlCmd" + where);
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// ---------- The numbers in the margin ----------

test("the numbers stand in one column beside the text, out of its flow", { skip }, async () => {
  const text = [
    "# A heading",
    "",
    "A line of prose.",
    "",
    "> A quoted line.",
    "",
    "::: {.callout-warning}",
    "Mind the gap.",
    ":::",
    "",
    "$$",
    "a^2 + b^2 = c^2",
    "$$",
    "",
  ].join("\n");
  const h = await open({ text, scores: 0, seed: { settings: { frontMatter: "hidden" } } });
  const seen = await h.page.evaluate(() => {
    // Every number, wherever it rides: the lines, and the cover over the
    // source of the equation, which is drawn instead of it.
    const lines = [...document.querySelectorAll("#app .cm-content [data-mdm-line]")];
    const content = document.querySelector("#app .cm-content").getBoundingClientRect();
    const scroller = document.querySelector("#app .cm-scroller").getBoundingClientRect();
    return {
      content: { left: content.left },
      scroller: { left: scroller.left },
      cover: lines.filter((l) => l.classList.contains("mdm-blockline")).length,
      numbers: lines.map((l) => {
        const before = getComputedStyle(l, "::before");
        // A pseudo-element cannot be measured, so its right edge is computed
        // the way the browser places it: `right: 100%` is the left edge of the
        // padding box, which starts inside whatever border the line draws,
        // less the margin the stylesheet sets. What is pinned is that the
        // edges agree line to line, whatever a line draws to its left.
        const r = l.getBoundingClientRect();
        const border = parseFloat(getComputedStyle(l).borderLeftWidth);
        return {
          n: l.getAttribute("data-mdm-line"),
          cls: l.className,
          content: before.content,
          right: r.left + border - parseFloat(before.marginRight),
          position: before.position,
          events: before.pointerEvents,
          select: before.userSelect,
          // Every number is drawn the same, whatever the line under it is
          // written in: the heading's 600 used to reach the number through
          // the pseudo-element.
          face: [
            before.color,
            before.fontWeight,
            before.fontStyle,
            before.fontSize,
            before.fontFamily,
          ].join(" "),
        };
      }),
      // What four digits would take in the face the numbers are set in, so
      // the room in the margin is measured rather than guessed.
      fourDigits: (() => {
        const before = getComputedStyle(lines[0], "::before");
        const probe = document.createElement("span");
        probe.style.font = before.font;
        probe.style.position = "absolute";
        probe.textContent = "8888";
        document.body.appendChild(probe);
        const w = probe.getBoundingClientRect().width;
        probe.remove();
        return w;
      })(),
    };
  });
  const numbers = seen.numbers;
  assert.equal(seen.cover, 1, "the equation's source is not covered by one number");
  // The number is the line's own, and it carries alt text of nothing so that
  // a screen reader does not read it before every line.
  assert.deepEqual(
    numbers.map((x) => x.content),
    numbers.map((x) => '"' + x.n + '" / ""')
  );
  // One column: the quote and the callout draw a 3px bar of their own inside
  // the box the number is placed against, and their margin gives it back.
  const rights = numbers.map((x) => Math.round(x.right));
  assert.deepEqual(
    rights,
    rights.map(() => rights[0]),
    "the numbers are not in one column: " + JSON.stringify(numbers.map((x) => [x.cls, x.right]))
  );
  // Beside the text and inside the margin the scroller carries, never over
  // the text itself.
  assert.ok(rights[0] < seen.content.left, "a number sits inside the text column");
  assert.ok(
    rights[0] - seen.fourDigits > seen.scroller.left,
    "a four-digit number would fall off the left edge of the pane: " +
      (rights[0] - seen.fourDigits) +
      " against " +
      seen.scroller.left
  );
  // One face for all of them: a title's line is bold, a card's is monospace
  // and smaller, a quote's is paler, and none of that reaches the number.
  assert.deepEqual(
    numbers.map((x) => x.face),
    numbers.map(() => numbers[0].face),
    "the numbers are not all drawn the same: " +
      JSON.stringify(numbers.map((x) => [x.cls, x.face]))
  );
  // Out of the flow and out of the way: nothing about the number can be
  // clicked, selected or measured into a line box.
  for (const x of numbers) {
    assert.equal(x.position, "absolute", "the number of line " + x.n + " is in the flow");
    assert.equal(x.events, "none", "the number of line " + x.n + " takes the pointer");
    assert.equal(x.select, "none", "the number of line " + x.n + " can be selected");
  }
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A number stands in the middle of the row it counts. Its box takes the
// line's own line height (`1lh` in style.css), so a heading's number sits
// halfway down the heading's row and a blank line's halfway down its em. It
// used to say `inherit`, which handed down the line's ratio (1.7, 1.3) for
// the number's 11px to multiply, and every number rode at the top of its row.
// What this holds is the number's place in the row, which is the same in both
// faces. The words sit where their face puts them, so how far the digits are
// from the words' baseline is the face's to decide (the comment over the rule
// gives the measurement) and is not held here.
// Read in the pixels, at two to the CSS pixel: the middle of the digits' ink
// against the middle of the line's first row, for prose, a paragraph that
// wraps, three levels of heading, a blank line, a quote, a line of code and
// the cover over a drawn equation.
test("a number stands in the middle of the row it counts, in either face", { skip }, async () => {
  const text = [
    "# A heading",
    "",
    "A line of prose.",
    "",
    "A paragraph long enough to wrap onto a second row, so that its number has a first row to stand in and a second one to keep out of. ".repeat(4).trim(),
    "",
    "## A section",
    "",
    "#### A smaller one",
    "",
    "> A quoted line.",
    "",
    "```",
    "let a = 1",
    "```",
    "",
    "$$",
    "a^2 + b^2 = c^2",
    "$$",
    "",
  ].join("\n");
  for (const face of ["roman", "sans"]) {
    const h = await open({ text, scores: 0, seed: { settings: { frontMatter: "hidden", textFont: face } } });
    await h.page.setViewport({ width: 900, height: 2400, deviceScaleFactor: 2 });
    await h.page.evaluate(async () => {
      await document.fonts.ready;
      const view = window.__mdm.view;
      view.dispatch({ selection: { anchor: view.state.doc.length } });
    });
    await sleep(400);
    const rows = await h.page.evaluate(() => {
      const content = document.querySelector("#app .cm-content").getBoundingClientRect();
      return [...document.querySelectorAll("#app .cm-content [data-mdm-line]")].map((l) => {
        const r = l.getBoundingClientRect();
        const cs = getComputedStyle(l);
        const top = r.top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop);
        const lh = parseFloat(cs.lineHeight);
        return {
          n: l.getAttribute("data-mdm-line"),
          cls: l.className,
          top,
          lh,
          box: parseFloat(getComputedStyle(l, "::before").lineHeight),
          // The margin beside the first row and a little over it, which holds
          // the ink of this number and of nothing else: the row above ends
          // with its own number well clear of its bottom edge.
          clip: { x: content.left - 48, y: top - 2, width: 44, height: lh + 4 },
        };
      });
    });
    const kinds = rows.map((r) => r.cls).join(" ");
    for (const k of ["mdm-h1", "mdm-h2", "mdm-h4", "mdm-blank", "mdm-quote", "mdm-code-line", "mdm-blockline"]) {
      assert.ok(kinds.includes(k), `no ${k} to measure (${face})`);
    }
    for (const row of rows) {
      const where = `line ${row.n} (${row.cls}, ${face})`;
      assert.ok(Math.abs(row.box - row.lh) < 0.1, `the number of ${where} is ${row.box}px tall in a row of ${row.lh}`);
      const png = await h.page.screenshot({ clip: row.clip, encoding: "base64" });
      const ink = await h.page.evaluate(async (b64) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
        const cv = new OffscreenCanvas(bmp.width, bmp.height);
        const g = cv.getContext("2d");
        g.drawImage(bmp, 0, 0);
        const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
        // The ground is the commonest colour in the box, and ink is whatever
        // stands at least half as far from it as the farthest pixel does.
        const counts = new Map();
        for (let i = 0; i < d.length; i += 4) {
          const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
          counts.set(k, (counts.get(k) || 0) + 1);
        }
        const ground = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
        const far = (i) =>
          Math.abs(d[i] - (ground >> 16)) +
          Math.abs(d[i + 1] - ((ground >> 8) & 255)) +
          Math.abs(d[i + 2] - (ground & 255));
        let max = 0;
        for (let i = 0; i < d.length; i += 4) max = Math.max(max, far(i));
        if (max < 60) return null;
        let first = -1;
        let last = -1;
        for (let y = 0; y < bmp.height; y++) {
          for (let x = 0; x < bmp.width; x++) {
            if (far((y * bmp.width + x) * 4) >= max / 2) {
              if (first < 0) first = y;
              last = y;
              break;
            }
          }
        }
        return { first, last, height: bmp.height };
      }, png);
      assert.ok(ink, `no number drawn beside ${where}`);
      const scale = ink.height / row.clip.height;
      const middle = row.clip.y + (ink.first + ink.last + 1) / 2 / scale;
      const off = middle - (row.top + row.lh / 2);
      assert.ok(
        Math.abs(off) <= 1.5,
        `the number of ${where} stands ${off.toFixed(2)}px from the middle of its ${row.lh}px row`
      );
    }
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// The numbers of a list stand in the prose's column, and stay there as the
// caret comes into an item. Two things used to move them, and neither shows
// in the model the column test above computes, so this reads the digits'
// ink: the first row of an item hangs back by 1.5em (text-indent), which the
// number inherited; and the item's 1.5em inset, handed to the number's margin
// as tokens, was resolved against the number's 11px. Together they put a
// closed item's number 10px left of the prose's and an open one's 7px right,
// so it jumped as the caret came in; each alone is -17.5 and +7.5 (roman). The inset is a
// registered length now (@property --mdm-inset in style.css), computed on
// the line that sets it.
test("the numbers of a list stay in the prose's column, with the caret in an item or not", { skip }, async () => {
  const text = [
    "A line of prose.",
    "",
    "- text, one",
    "- music, two",
    "  - nested, three",
    "- [ ] a task",
    "",
    "1. first",
    "2. second",
    "",
    "> - quoted item",
    "",
    "Prose after.",
    "",
  ].join("\n");
  for (const face of ["roman", "sans"]) {
    const h = await open({ text, scores: 0, seed: { settings: { frontMatter: "hidden", textFont: face } } });
    await h.page.setViewport({ width: 900, height: 1200, deviceScaleFactor: 2 });
    await h.page.evaluate(() => document.fonts.ready);
    // The right edge of the ink of every number, in CSS pixels.
    const edges = async () => {
      await sleep(300);
      const rows = await h.page.evaluate(() => {
        const content = document.querySelector("#app .cm-content").getBoundingClientRect();
        return [...document.querySelectorAll("#app .cm-content .cm-line[data-mdm-line]")]
          .filter((l) => !l.classList.contains("mdm-blank"))
          .map((l) => {
            const r = l.getBoundingClientRect();
            return {
              n: l.getAttribute("data-mdm-line"),
              cls: l.className,
              // The whole margin, from the pane's edge to the text's.
              clip: { x: 0, y: r.top, width: Math.floor(content.left) - 1, height: Math.min(r.height, 30) },
            };
          });
      });
      for (const row of rows) {
        const png = await h.page.screenshot({ clip: row.clip, encoding: "base64" });
        const right = await h.page.evaluate(async (b64, width) => {
          const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
          const cv = new OffscreenCanvas(bmp.width, bmp.height);
          const g = cv.getContext("2d");
          g.drawImage(bmp, 0, 0);
          const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
          const counts = new Map();
          for (let i = 0; i < d.length; i += 4) {
            const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
            counts.set(k, (counts.get(k) || 0) + 1);
          }
          const ground = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
          const far = (i) =>
            Math.abs(d[i] - (ground >> 16)) +
            Math.abs(d[i + 1] - ((ground >> 8) & 255)) +
            Math.abs(d[i + 2] - (ground & 255));
          let right = -1;
          for (let y = 0; y < bmp.height; y++) {
            for (let x = 0; x < bmp.width; x++) if (far((y * bmp.width + x) * 4) >= 60) right = Math.max(right, x);
          }
          return right < 0 ? null : (right + 1) / (bmp.width / width);
        }, png, row.clip.width);
        assert.ok(right !== null, `no number drawn beside line ${row.n} (${face})`);
        row.right = row.clip.x + right;
      }
      return rows;
    };
    const check = (rows, when) => {
      const prose = rows[0].right;
      for (const row of rows) {
        assert.ok(
          Math.abs(row.right - prose) <= 1.5,
          `with the caret ${when}, the number of line ${row.n} (${row.cls}, ${face}) ends ${(row.right - prose).toFixed(1)}px from the prose's: ` +
            JSON.stringify(rows.map((r) => [r.n, +r.right.toFixed(1)]))
        );
      }
    };
    check(await edges(), "outside the lists");
    for (const needle of ["music", "nested", "a task", "second", "quoted"]) {
      await setSelection(h.page, await posOf(h.page, needle, 2));
      const rows = await edges();
      assert.ok(
        rows.some((r) => r.cls.includes("mdm-li") && !r.cls.includes("mdm-li-first")),
        `the caret in "${needle}" opened no item (${face})`
      );
      check(rows, `in "${needle}"`);
    }
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// A rule is a block of its own (RuleWidget) with no line of words in it, and
// its number took its box from the line height like every other: the box
// began halfway down the rule's row and was a line of prose tall, so the
// digits stood under the stroke and over the number of a blank line after
// the rule, 69 drawn on 70 as it was reported. The stroke stood on the bottom
// edge of the row as well, so no place for the number would have worked; it
// is in the middle of the row now, where the page's rule has it, and the
// number beside it. A block in a frame (a rule, an empty card) carries its
// number inside the wrapper the frame sets in, and stood that inset right of
// the column. And the marker of `- ***`, drawn in the wrapper's gap, stands
// in the middle of the row with the number.
// Read in the pixels, each number drawn alone with the others hidden, so
// that two numbers drawn over each other are still told apart.
test("the number of a rule stands level with its stroke and in the column, and no number is drawn over another", { skip }, async () => {
  const text = [
    "A line of prose.",
    "",
    "---",
    "",
    "### A heading",
    "",
    "***",
    "Prose right under a rule.",
    "",
    "> A quote",
    ">",
    "> ---",
    ">",
    "> ```",
    "> ```",
    "",
    "- ***",
    "",
    "The end.",
    "",
  ].join("\n");
  for (const face of ["roman", "sans"]) {
    const h = await open({ text, scores: 0, seed: { settings: { frontMatter: "hidden", textFont: face } } });
    await h.page.setViewport({ width: 900, height: 1200, deviceScaleFactor: 2 });
    await h.page.evaluate(async () => {
      await document.fonts.ready;
      const view = window.__mdm.view;
      view.dispatch({ selection: { anchor: view.state.doc.length } });
      const hide = document.createElement("style");
      hide.id = "mdm-test-hide";
      document.head.appendChild(hide);
    });
    await sleep(400);
    // The ink inside `clip`, in CSS pixels, with `hide` drawn hidden: the
    // ground is the commonest colour, and ink whatever stands at least half
    // as far from it as the farthest pixel does.
    const ink = async (clip, hide) => {
      await h.page.evaluate((css) => {
        document.getElementById("mdm-test-hide").textContent = css;
      }, hide);
      const png = await h.page.screenshot({ clip, encoding: "base64" });
      const box = await h.page.evaluate(async (b64) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
        const cv = new OffscreenCanvas(bmp.width, bmp.height);
        const g = cv.getContext("2d");
        g.drawImage(bmp, 0, 0);
        const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
        const counts = new Map();
        for (let i = 0; i < d.length; i += 4) {
          const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
          counts.set(k, (counts.get(k) || 0) + 1);
        }
        const ground = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
        const far = (i) =>
          Math.abs(d[i] - (ground >> 16)) +
          Math.abs(d[i + 1] - ((ground >> 8) & 255)) +
          Math.abs(d[i + 2] - (ground & 255));
        let max = 0;
        for (let i = 0; i < d.length; i += 4) max = Math.max(max, far(i));
        if (max < 30) return null;
        let t = -1;
        let b = -1;
        let r = -1;
        for (let y = 0; y < bmp.height; y++) {
          for (let x = 0; x < bmp.width; x++) {
            if (far((y * bmp.width + x) * 4) < max / 2) continue;
            if (t < 0) t = y;
            b = y + 1;
            r = Math.max(r, x + 1);
          }
        }
        return { t, b, r, height: bmp.height };
      }, png);
      if (!box) return null;
      const s = box.height / clip.height;
      return {
        top: clip.y + box.t / s,
        bottom: clip.y + box.b / s,
        middle: clip.y + (box.t + box.b) / 2 / s,
        right: clip.x + box.r / s,
      };
    };
    const rows = await h.page.evaluate(() => {
      const content = document.querySelector("#app .cm-content").getBoundingClientRect();
      const pane = document.querySelector("#app .cm-scroller").getBoundingClientRect();
      return [...document.querySelectorAll("#app .cm-content [data-mdm-line]")].map((l) => {
        const r = l.getBoundingClientRect();
        const marker = l.parentElement.querySelector(":scope > .mdm-li-marker--block");
        const m = marker && marker.getBoundingClientRect();
        return {
          n: l.getAttribute("data-mdm-line"),
          cls: l.className,
          framed: l.parentElement.classList.contains("mdm-block-framed"),
          // The whole margin beside the row and a line over and under it,
          // inside the pane: its edge is at 0 and the text starts where the
          // column does. The first row's line over it reached 14px above
          // the pane, into the bar, once the page was set at 0.9 and the
          // column narrower than the pane, and the words of the bar were
          // read for its number (it ended 14.5px right of the others).
          clip: {
            x: 0,
            y: Math.max(r.top - 30, pane.top),
            width: Math.floor(content.left) - 1,
            height: r.bottom + 30 - Math.max(r.top - 30, pane.top),
          },
          // Inside the text column, past any bar of a frame.
          stroke: { x: r.left + 40, y: r.top - 2, width: 200, height: r.height + 4 },
          marker: m && { x: m.left, y: r.top - 10, width: m.width, height: r.height + 20 },
        };
      });
    });
    const rules = rows.filter((r) => r.cls.includes("mdm-hr"));
    assert.equal(rules.length, 4, `not the four rules (${face}): ` + JSON.stringify(rows.map((r) => r.cls)));
    assert.equal(rules.filter((r) => r.framed).length, 2, `not two rules in a frame (${face})`);
    assert.ok(rows.some((r) => r.cls.includes("mdm-empty-card") && r.framed), `no empty card in a frame (${face})`);
    for (const row of rows) {
      row.ink = await ink(
        row.clip,
        `#app [data-mdm-line]::before { visibility: hidden !important; }
         #app [data-mdm-line="${row.n}"]::before { visibility: visible !important; }`
      );
      assert.ok(row.ink, `no number drawn beside line ${row.n} (${row.cls}, ${face})`);
    }
    const seen = JSON.stringify(rows.map((r) => [r.n, +r.ink.top.toFixed(1), +r.ink.bottom.toFixed(1), +r.ink.right.toFixed(1)]));
    // One column, framed blocks included.
    for (const row of rows) {
      const off = row.ink.right - rows[0].ink.right;
      assert.ok(
        Math.abs(off) <= 1.5,
        `the number of line ${row.n} (${row.cls}, ${face}) ends ${off.toFixed(1)}px from the prose's: ${seen}`
      );
    }
    // Clear of each other: the digits of two neighbours used to overlap by
    // 2.9px around a rule, and stand 10px apart or more now.
    for (let i = 1; i < rows.length; i++) {
      const gap = rows[i].ink.top - rows[i - 1].ink.bottom;
      assert.ok(
        gap >= 4,
        `the numbers of lines ${rows[i - 1].n} and ${rows[i].n} stand ${gap.toFixed(1)}px apart (${face}): ${seen}`
      );
    }
    // Level with the stroke, and the marker of `- ***` with them.
    for (const rule of rules) {
      const stroke = await ink(
        rule.stroke,
        "#app [data-mdm-line]::before, #app .mdm-li-marker { visibility: hidden !important; }"
      );
      assert.ok(stroke, `no stroke drawn for the rule of line ${rule.n} (${face})`);
      // Within 2px: at the factor 1 the four numbers stood -1.0, -1.0, -1.0
      // and 0.0px off their strokes, and at the page's 0.9 -1.5, -1.5, -1.0
      // and -1.0 (2026-11-16, read at the screen's 2x): the number is the
      // margin's 11px, which the factor leaves alone, on a row it scales.
      // What this is here for stood 3 to 12px off.
      const off = rule.ink.middle - stroke.middle;
      assert.ok(
        Math.abs(off) <= 2,
        `the number of the rule of line ${rule.n} (${face}) stands ${off.toFixed(1)}px from its stroke`
      );
      if (!rule.marker) continue;
      const marker = await ink(rule.marker, "#app [data-mdm-line]::before, #app .mdm-hr { visibility: hidden !important; }");
      assert.ok(marker, `no marker drawn for the rule of line ${rule.n} (${face})`);
      // The roman sets its bullet low in the line, as it does its words
      // (3.3px under the stroke, measured); the sans puts it level.
      const markerOff = marker.middle - stroke.middle;
      assert.ok(
        Math.abs(markerOff) <= (face === "roman" ? 4 : 1.5),
        `the marker of the rule of line ${rule.n} (${face}) stands ${markerOff.toFixed(1)}px from its stroke`
      );
    }
    assert.equal(rules.filter((r) => r.marker).length, 1, `the item's rule has no marker (${face})`);
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// A task's row is a row of prose. The space after its box (.mdm-li-gap) is
// an inline-block that clips, whose baseline is its bottom edge, and on the
// baseline it stood a whole line over it: every task grew to 33.4px in the
// roman and 35.4 in the sans, its words went down 6 to 8px and its number,
// which stands in the first 27.2 of the row, read above them. The rows are
// read as boxes, since the number's own test measures it against the line
// height and a taller row does not move it there.
test("a task's row is as tall as a line of prose, so its words stand beside its number", { skip }, async () => {
  const text = ["A line of prose.", "", "- [ ] a task", "- [x] a task done", "1. [ ] a numbered task", "- an item", ""].join("\n");
  for (const face of ["roman", "sans"]) {
    const h = await open({ text, scores: 0, seed: { settings: { frontMatter: "hidden", textFont: face } } });
    const rows = await h.page.evaluate(async () => {
      await document.fonts.ready;
      const view = window.__mdm.view;
      view.dispatch({ selection: { anchor: view.state.doc.length } });
      await new Promise((r) => setTimeout(r, 300));
      return [...document.querySelectorAll("#app .cm-content .cm-line[data-mdm-line]")]
        .filter((l) => !l.classList.contains("mdm-blank"))
        .map((l) => ({
          n: l.getAttribute("data-mdm-line"),
          task: !!l.querySelector("input.mdm-task"),
          height: l.getBoundingClientRect().height,
        }));
    });
    assert.equal(rows.filter((r) => r.task).length, 3, `not three tasks drawn (${face}): ` + JSON.stringify(rows));
    for (const row of rows) {
      assert.ok(
        Math.abs(row.height - rows[0].height) < 0.5,
        `line ${row.n} is ${row.height.toFixed(2)}px tall against the prose's ${rows[0].height.toFixed(2)} (${face})`
      );
    }
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// A task's box stands where a capital does, half an em before its text, and
// is the editor's own drawing (style.css, `.mdm-task` and `.mdm-li-gap`;
// picked from design-task-box.html on 2026-10-01, A, 2 and Q).
//
// At the -2px it had, the box's middle was the lowercase's and it read as
// dropped beside a capital, 2.4px short of the head of a P in the roman; at
// 0.28em it stood nearer its word (4.5px) than the roman sets two words
// (6.55). The middle of the box is now the middle of the face's capital, to
// the whole pixel, which is read here as two things: the middles within half
// a pixel, and the foot a whole number of pixels from the baseline in every
// row (the rows are 27.19px, and at a fraction the box came out a pixel
// higher than its words in two rows of eight). The roman's own number is
// pinned as well, since its face is vendored: on the baseline.
//
// The baseline and the capital are read off the line itself, with spans put
// in and taken out in one synchronous pass, before CodeMirror's observer
// sees them. Read against the box's own font the capital is 9px, which is
// what `font: inherit` on the box is there for.
test("a task's box stands on the middle of the capital, half an em before its text (TB1)", { skip }, async () => {
  const text = ["- [ ] Poder a Mariam", "- [x] Hecha", "- [ ] Tanques", "- [ ] Otra tarea", "1. [ ] Una numerada", ""].join("\n");
  for (const face of ["roman", "sans"]) {
    const h = await open({ text, scores: 0, seed: { settings: { frontMatter: "hidden", textFont: face } } });
    const rows = await h.page.evaluate(async () => {
      await document.fonts.ready;
      const view = window.__mdm.view;
      view.dispatch({ selection: { anchor: view.state.doc.length } });
      await new Promise((r) => setTimeout(r, 300));
      const left = view.contentDOM.getBoundingClientRect().left;
      const probe = (line, css) => {
        const s = document.createElement("span");
        s.style.cssText = "display:inline-block;width:1px;text-indent:0;vertical-align:baseline;" + css;
        line.appendChild(s);
        const r = s.getBoundingClientRect();
        s.remove();
        return r;
      };
      return [...document.querySelectorAll("#app .cm-content .cm-line")]
        .filter((line) => line.querySelector("input.mdm-task"))
        .map((line) => {
          const baseline = probe(line, "height:0").top;
          const cap = probe(line, "height:1cap").height;
          const box = line.querySelector("input.mdm-task").getBoundingClientRect();
          const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT, {
            acceptNode: (n) =>
              n.parentElement.closest(".mdm-li-marker") || !n.textContent.trim()
                ? NodeFilter.FILTER_REJECT
                : NodeFilter.FILTER_ACCEPT,
          });
          const range = document.createRange();
          const node = walker.nextNode();
          range.setStart(node, 0);
          range.setEnd(node, 1);
          return {
            em: parseFloat(getComputedStyle(line).fontSize),
            cap,
            width: box.width,
            height: box.height,
            foot: box.bottom - baseline,
            middles: baseline - cap / 2 - (box.top + box.bottom) / 2,
            boxLeft: box.left - left,
            gap: range.getBoundingClientRect().left - box.right,
            textLeft: range.getBoundingClientRect().left - left,
          };
        });
    });
    assert.equal(rows.length, 5, `not five tasks drawn (${face})`);
    for (const [i, row] of rows.entries()) {
      const where = `task ${i + 1}, ${face}: ` + JSON.stringify(row);
      assert.ok(row.cap > 10 * PAGE, "the capital is not the line's, " + where);
      // 13px at the page's factor (10.53 at 0.81), to the 1/64 px the engine
      // lays it out in.
      assert.ok(Math.abs(row.width - 13 * PAGE) <= 1 / 64, "the box's width, " + where);
      assert.ok(Math.abs(row.height - 13 * PAGE) <= 1 / 64, "the box's height, " + where);
      assert.ok(Math.abs(row.middles) <= 0.5, "the box is not on the middle of the capital, " + where);
      assert.ok(Math.abs(row.foot - Math.round(row.foot)) < 0.01, "the box is not on a whole pixel from the baseline, " + where);
      assert.ok(Math.abs(row.gap - row.em / 2) < 0.05, "the gap is not half an em, " + where);
      // A level of the list is 1.5em in whole pixels (LEVEL).
      assert.ok(Math.abs(row.textLeft - LEVEL) < 0.05, "the text has moved, " + where);
      assert.ok(Math.abs(row.boxLeft - (LEVEL - row.em / 2 - 13 * PAGE)) < 0.05, "the box is not a level less itself and the gap into the column, " + where);
    }
    if (face === "roman") {
      assert.ok(rows.every((row) => Math.abs(row.foot) < 0.01), "the roman's box does not stand on the baseline: " + JSON.stringify(rows.map((r) => r.foot)));
    }
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// The box is drawn in the document's own colours and follows the side: a
// line in the ink at 58% with nothing under it, and ticked, the brass with
// the tick in the colour of the page. The browser's own was a grey fill that
// went Chromium's blue when ticked, on either side. The tick is a mask over
// a fill, read as the pseudo-element's two halves.
test("a task's box is a line in the ink, and the brass with the page's colour for a tick when done (TB2)", { skip }, async () => {
  const text = ["- [ ] to do", "- [x] done", ""].join("\n");
  const SIDES = {
    light: { ink: "#24292e", brass: "rgb(160, 116, 15)" },
    dark: { ink: "#d4d4d4", brass: "rgb(217, 169, 79)" },
  };
  for (const [theme, side] of Object.entries(SIDES)) {
    const h = await open({ text, scores: 0, seed: { settings: { frontMatter: "hidden", theme } } });
    const got = await h.page.evaluate(async (ink) => {
      await document.fonts.ready;
      const view = window.__mdm.view;
      view.dispatch({ selection: { anchor: view.state.doc.length } });
      await new Promise((r) => setTimeout(r, 300));
      // What a declaration works out to here, in the form the engine reports it.
      const resolved = (prop, value) => {
        const el = document.createElement("i");
        el.style.setProperty(prop, value);
        document.querySelector("#app .cm-content").appendChild(el);
        const out = getComputedStyle(el).getPropertyValue(prop);
        el.remove();
        return out;
      };
      const read = (box) => {
        const cs = getComputedStyle(box);
        const tick = getComputedStyle(box, "::before");
        return {
          appearance: cs.appearance,
          ground: cs.backgroundColor,
          edge: cs.borderTopColor,
          edgeWidth: cs.borderTopWidth,
          tick: tick.content,
          tickFill: tick.backgroundColor,
          tickMask: /^url\("data:image\/svg\+xml/.test(tick.maskImage || tick.webkitMaskImage || ""),
        };
      };
      const boxes = [...document.querySelectorAll("#app input.mdm-task")];
      return {
        todo: read(boxes[0]),
        done: read(boxes[1]),
        line: resolved("color", `color-mix(in srgb, ${ink} 58%, transparent)`),
        page: resolved("background-color", "var(--mdm-syn-page)"),
      };
    }, side.ink);
    const where = theme + ": " + JSON.stringify(got);
    assert.equal(got.todo.appearance, "none", "the box is the browser's, " + where);
    assert.equal(got.todo.ground, "rgba(0, 0, 0, 0)", "a task to do has a ground, " + where);
    assert.equal(got.todo.edge, got.line, "the line is not the ink at 58%, " + where);
    assert.equal(got.todo.edgeWidth, "1px", where);
    assert.equal(got.todo.tick, "none", "a task to do carries a tick, " + where);
    assert.equal(got.done.ground, side.brass, "a task done is not filled with the brass, " + where);
    assert.equal(got.done.edge, side.brass, "its line is not the brass, " + where);
    assert.notEqual(got.done.tick, "none", "a task done has no tick, " + where);
    assert.equal(got.done.tickFill, got.page, "the tick is not the colour of the page, " + where);
    assert.ok(got.done.tickMask, "the tick is not a mask, " + where);
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

test("with the header hidden the numbers are the file's lines, not the editor's", { skip }, async () => {
  const disk = ["---", "title: x", "author: y", "---", "", "First body line.", ""].join("\n");
  // Hidden is the default of mdm.frontMatter: the host keeps the header and
  // the blank line under it, so the editor's first line is the file's sixth,
  // and the margin must say six, which is what the text editor beside it says.
  const hidden = await open({ text: disk, withFrontMatter: false, scores: 0 });
  assert.equal(await docText(hidden.page), "First body line.\n");
  assert.deepEqual(
    await hidden.page.evaluate(() =>
      [...document.querySelectorAll("#app .cm-content .cm-line")].map((l) =>
        l.getAttribute("data-mdm-line")
      )
    ),
    ["6", "7"]
  );
  assert.deepEqual(hidden.errors, []);
  await hidden.close();
  // Shown, the editor holds the file and counts from one.
  const shown = await open({ text: disk, withFrontMatter: true, scores: 0 });
  assert.deepEqual(
    await shown.page.evaluate(() =>
      [...document.querySelectorAll("#app .cm-content .cm-line")].map((l) =>
        l.getAttribute("data-mdm-line")
      )
    ),
    ["1", "2", "3", "4", "5", "6", "7"]
  );
  assert.deepEqual(shown.errors, []);
  await shown.close();
});

// One colour for everything that can be pressed. Every glyph of the chrome is
// drawn in --mdm-chrome-ink, at rest and under the pointer alike, so a control
// reads as a control before it is read at all, and what a control is doing is
// said by the ground under it: the light wash under a pointer, the state
// weight under a held toggle. The numbers in the margin are chrome too, but
// they are the part of it nobody presses, so they take an ink of their own
// (--mdm-line-ink) that stands a step behind the glyphs. Neither of the two is
// --mdm-play-accent-ink, which is left to what is held or sounding: the disc,
// the played half of the progress, the caret, the outline rail and the cursor
// that walks a score. What this pins is that no part of the chrome is left in
// ink, that the margin is not drawn in the glyph colour, and that no rule
// paints a glyph a second colour on the way: the vendored abcjs sheet claims
// the player's glyphs (#f4f4f4, #cccccc under the pointer) at a specificity
// the editor's own rules have to outrank, and the two round buttons on a block
// used to carry a pair of hard-coded slate greys, one per side.
async function chromeColours(page) {
  return page.evaluate(() => {
    const root = document.getElementById("app");
    // The custom properties turned into the rgb() computed styles are read in.
    const token = (name) => {
      const probe = document.createElement("span");
      root.appendChild(probe);
      probe.style.color = getComputedStyle(root).getPropertyValue(name);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    };
    const fill = (sel) => {
      const el = document.querySelector(sel);
      return el ? getComputedStyle(el).fill : null;
    };
    const colour = (sel) => {
      const el = document.querySelector(sel);
      return el ? getComputedStyle(el).color : null;
    };
    const line = document.querySelector("#app .cm-content [data-mdm-line]");
    return {
      chrome: token("--mdm-chrome-ink"),
      margin: token("--mdm-line-ink"),
      accent: token("--mdm-play-accent-ink"),
      ink: getComputedStyle(root).getPropertyValue("--mdm-ink").trim(),
      glyphs: {
        toolbar: colour("#app .mdm-toolbar .mdm-btn"),
        copy: colour("#app .mdm-chrome .mdm-copy"),
        headphones: colour("#app .mdm-chrome .mdm-audio-toggle"),
        exportAudio: colour("#app .mdm-chrome .mdm-audio-export"),
        play: fill(".mdm-audio .abcjs-midi-start g"),
        hoveredPlay: fill(".mdm-audio .abcjs-midi-start:hover g"),
        repeat: fill(".mdm-audio .abcjs-midi-loop g"),
        close: fill(".mdm-audio .mdm-audio-close g"),
      },
      number: line ? getComputedStyle(line, "::before").color : null,
      // What the two held states are standing on, to tell a ground that
      // changes from a glyph that does not.
      grounds: {
        repeat: getComputedStyle(
          document.querySelector(".mdm-audio .abcjs-midi-loop")
        ).backgroundColor,
        headphones: getComputedStyle(
          document.querySelector("#app .mdm-chrome .mdm-audio-toggle")
        ).backgroundColor,
      },
    };
  });
}

for (const side of ["light", "dark"]) {
  test("every button of the chrome is the chrome ink on the " + side + " side, and the margin its own", { skip }, async () => {
    const h = await open({ seed: { settings: { theme: side } } });
    // A player open, so the transport is there to read, and the pointer on
    // its play button, which is where the vendored sheet would come in.
    await h.page.evaluate(() => {
      document
        .querySelectorAll("#app .mdm-score")[0]
        .querySelector(".mdm-audio-toggle")
        .click();
    });
    await h.page.waitForFunction(
      () => document.querySelector(".mdm-audio .abcjs-inline-audio"),
      { timeout: 20000 }
    );
    const aim = await h.page.evaluate(() => {
      const r = document
        .querySelector(".mdm-audio .abcjs-midi-start")
        .getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
    });
    await h.page.mouse.move(aim.x, aim.y);
    await sleep(250);
    const seen = await chromeColours(h.page);
    assert.notEqual(seen.chrome, "", "the chrome ink resolves to nothing");
    for (const [name, colour] of Object.entries(seen.glyphs)) {
      assert.ok(colour, "there is no " + name + " to read");
      assert.equal(
        colour,
        seen.chrome,
        "the " + name + " glyph is not the chrome ink: " + colour
      );
    }
    // The margin stands a step behind the glyphs, in an ink of its own, and
    // neither of the two is the accent that marks what is held or sounding.
    assert.ok(seen.number, "there is no number in the margin to read");
    assert.equal(seen.number, seen.margin, "the number is not the margin ink: " + seen.number);
    assert.notEqual(seen.number, seen.chrome, "the number is drawn in the glyph colour");
    assert.notEqual(seen.chrome, seen.accent, "the glyphs are drawn in the accent itself");
    // The block's headphones are lit while its player is open, and the repeat
    // is not running: two different grounds under two identical glyphs, which
    // is the whole of the rule.
    assert.notEqual(
      seen.grounds.headphones,
      seen.grounds.repeat,
      "the held state is not drawn as a ground at all"
    );
    assert.equal(seen.grounds.repeat, "rgba(0, 0, 0, 0)", "an idle button carries a disc");
    // Repeat turned on: the ground takes the state, the glyph does not move.
    await h.page.evaluate(() =>
      document.querySelector(".mdm-audio .abcjs-midi-loop").click()
    );
    await sleep(250);
    const looping = await chromeColours(h.page);
    assert.notEqual(
      looping.grounds.repeat,
      seen.grounds.repeat,
      "repeat turned on and its ground did not change"
    );
    assert.equal(
      looping.glyphs.repeat,
      seen.glyphs.repeat,
      "the held glyph changed colour: the state is meant to be the ground alone"
    );
    assert.deepEqual(h.errors, []);
    await h.close();
  });
}

// ---------- The words a score carries ----------

// Every piece of text abcjs draws around a staff keeps the SIZE abcjs gives
// it, on either face. These words were held to a ladder over the prose's
// x-height for a while and that was taken back on 2026-09-10, so what this
// section pins is that no size of ours ever reaches them.
//
// The FACE is the document's, and only when the document is in the roman:
// renderScore hands abcjs a format that names the face for every role it
// draws, the chord symbols with them (asked on 2026-09-19), in two families:
// the plain one for the fourteen roles abcjs sets in a Times and for the
// chord, and the wide one for the annotation, which is the lowercase word a
// player reads off the staff and needs the sans's x-height to be the size it
// was. In the sans nothing is handed over at all and the engraving is
// abcjs's own, word for word, which is what the first test here reads.
//
// The comparison is against abcjs itself, in the same page, rather than
// against a table of sizes: the same tune rendered by the same vendored abcjs
// into a scratch div outside the editor, with the paddings renderScore passes
// and nothing else. A few sizes are asserted by number as well, so that the
// decision reads in the test.
const SCORE_TUNE = [
  "%%stretchlast 1",
  "X:1",
  "T:A tune with every word on it",
  "L:1/4",
  "K:C clef=treble",
  "P:partials",
  'C, C "Am"G "^over"c |',
  "w: one two three four",
].join("\n");

const scoreDoc = (tune) =>
  ["A paragraph of prose, which the words on the staff sit beside.",
   "", "```abc", tune, "```", ""].join("\n");

// Every drawn <text> of the editor's score and of abcjs's own, with the
// attributes that decide how it is drawn; the adjust the page could still
// impose on them; the width of ink the browser actually gives each title; and
// the boxes of the staff and the clef.
const scoreWords = (page, tune) =>
  page.evaluate(async (tune) => {
    await document.fonts.ready;
    const words = (svg) =>
      Array.from(svg.querySelectorAll("text"))
        .filter((t) => t.getAttribute("font-size"))
        .map((t) =>
          [
            (t.getAttribute("class") || "").split(" ")[0],
            t.textContent,
            t.getAttribute("font-size"),
            t.getAttribute("font-family"),
            t.getAttribute("font-weight"),
            t.getAttribute("font-style"),
          ].join(" | ")
        );
    const box = (svg, sel) => {
      const n = svg.querySelector(sel);
      if (!n) return null;
      const b = n.getBBox();
      return [+b.width.toFixed(2), +b.height.toFixed(2)];
    };
    const titleOf = (svg) =>
      Array.from(svg.querySelectorAll(".abcjs-title")).find((e) => e.getAttribute("font-size"));
    const ours = document.querySelector("#app code.language-abc svg");
    // Read at the engraving's own size, the scratch one's: the editor draws
    // its score at the page's factor (drawAtZoom), and Chrome rounds the box
    // of an SVG text at the size it is drawn at, so at 0.9 an annotation
    // abcjs reserved 17 for read 17.78 in the drawing's units (16 pixels of
    // the screen over 0.9), and a title's ink was 0.9 of the scratch one's.
    const drawnAt = [ours.style.width, ours.style.height];
    ours.style.width = ours.getAttribute("width") + "px";
    ours.style.height = ours.getAttribute("height") + "px";
    const scratch = document.createElement("div");
    scratch.style.cssText = "position:absolute;left:-10000px;top:0";
    document.body.appendChild(scratch);
    // Its rows laid out as the editor lays them out, at the column's edge
    // (MDM_ROWS.evenRows): the tune is one row that %%stretchlast 1 draws
    // out to the end, which is abcjs's 740 and the column's 820.
    window.ABCJS.renderAbc(scratch, tune, {
      add_classes: true,
      paddingtop: 2,
      paddingbottom: 2,
      paddingleft: 0,
      paddingright: 0,
      afterParsing: (t) => window.MDM_ROWS.evenRows(t, "column"),
    });
    const stock = scratch.querySelector("svg");
    const out = {
      ours: words(ours),
      stock: words(stock),
      staff: [box(ours, ".abcjs-staff"), box(stock, ".abcjs-staff")],
      clef: [box(ours, ".abcjs-clef"), box(stock, ".abcjs-clef")],
      titleInk: [
        +titleOf(ours).getBoundingClientRect().width.toFixed(1),
        +titleOf(stock).getBoundingClientRect().width.toFixed(1),
      ],
      // The ink of the annotation, which is what the wide family is for and
      // what no attribute shows: "over" is all x-height, so its ink ascent is
      // the x-height of the face it was drawn in. getBBox and
      // getBoundingClientRect both give the line box here, which the metric
      // overrides hold equal on purpose, so this goes through a canvas with
      // the font the browser computed for the drawn word.
      annoInk: [ours, stock].map((svg) => {
        const t = Array.from(svg.querySelectorAll(".abcjs-annotation")).find(
          (e) => e.getAttribute("font-size")
        );
        if (!t) return null;
        const cs = getComputedStyle(t);
        const c = document.createElement("canvas").getContext("2d");
        c.font =
          cs.fontStyle + " " + cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
        const m = c.measureText(t.textContent);
        return [+m.width.toFixed(2), +m.actualBoundingBoxAscent.toFixed(2)];
      }),
      // The box each row of text is reserved by, which is the number abcjs
      // asks the browser for (getTextSize puts a real <text> in the drawing
      // and reads getBBox) and the only place the metric overrides show.
      rowBox: ["abcjs-annotation", "abcjs-chord", "abcjs-title"].reduce(
        (out, cls) => {
          out[cls] = [ours, stock].map((svg) => {
            const t = Array.from(svg.querySelectorAll("." + cls)).find((e) =>
              e.getAttribute("font-size")
            );
            return t ? +t.getBBox().height.toFixed(2) : null;
          });
          return out;
        },
        {}
      ),
      adjust: getComputedStyle(titleOf(ours)).fontSizeAdjust,
      proseAdjust: getComputedStyle(document.querySelector("#app .cm-content")).fontSizeAdjust,
      height: [+ours.getAttribute("height"), +stock.getAttribute("height")],
    };
    scratch.remove();
    ours.style.width = drawnAt[0];
    ours.style.height = drawnAt[1];
    return out;
  }, tune);

// The size abcjs wrote on the first drawn word of a role.
const wordSize = (rows, cls) => {
  const row = rows.find((r) => r.startsWith(cls + " |"));
  return row ? row.split(" | ")[2] : null;
};

test("a score in the sans is abcjs's own, word for word", { skip }, async () => {
  const h = await open({
    text: scoreDoc(SCORE_TUNE),
    scores: 1,
    seed: { settings: { textFont: "sans" } },
  });
  const w = await scoreWords(h.page, SCORE_TUNE);
  assert.ok(w.ours.length >= 5, "too few words drawn to compare: " + JSON.stringify(w.ours));
  // Word for word what abcjs draws when nobody hands it a format: the sans
  // document hands it nothing.
  assert.deepEqual(w.ours, w.stock, "the editor's score text is not abcjs's own");
  // abcjs states these in points and draws them at 4/3: a 20 pt title at
  // 27 px, a 15 pt part label at 20, a 13 pt lyric at 17 and in bold, a
  // 12 pt chord and annotation at 16.
  assert.equal(wordSize(w.ours, "abcjs-title"), "27");
  assert.equal(wordSize(w.ours, "abcjs-part"), "20");
  assert.equal(wordSize(w.ours, "abcjs-lyric"), "17");
  assert.equal(wordSize(w.ours, "abcjs-chord"), "16");
  assert.equal(wordSize(w.ours, "abcjs-annotation"), "16");
  // Within a pixel, which is what sub-pixel placement leaves between the
  // editor's centred score and the scratch one (310.8 against 310.9 measured).
  assert.ok(
    Math.abs(w.titleInk[0] - w.titleInk[1]) <= 1,
    "the title is drawn " + w.titleInk[0] + " px wide where abcjs draws it " + w.titleInk[1]
  );
  // The engraving is abcjs's as well.
  assert.deepEqual(w.staff[0], w.staff[1], "the staff is not abcjs's");
  assert.deepEqual(w.clef[0], w.clef[1], "the clef is not abcjs's");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// And in the roman the words are the document's face at abcjs's sizes. The
// face is named to abcjs and not set in CSS, which is what keeps the staff
// laid out for the words the reader sees: abcjs measures the room a word
// needs with the face that is in when it draws.
test("a score in the roman takes the document's face and keeps abcjs's sizes", { skip }, async () => {
  const h = await open({
    text: scoreDoc(SCORE_TUNE),
    scores: 1,
    seed: { settings: { textFont: "roman" } },
  });
  const w = await scoreWords(h.page, SCORE_TUNE);
  assert.ok(w.ours.length >= 5, "too few words drawn to compare: " + JSON.stringify(w.ours));
  const faces = {};
  w.ours.forEach((row) => {
    const bits = row.split(" | ");
    faces[bits[0]] = bits[3];
  });
  ["abcjs-title", "abcjs-part", "abcjs-lyric", "abcjs-chord"].forEach((cls) => {
    assert.equal(faces[cls], "Latin Modern Roman Score", cls + " is not in the document's face");
  });
  // The annotation is the one role drawn in the other family, and it is the
  // other family because abcjs gives it a sans: a word set at the same
  // nominal size in a face with a smaller x-height reads smaller, and
  // "cresc." came out as fine print beside the notes.
  assert.equal(
    faces["abcjs-annotation"],
    "Latin Modern Roman Score Wide",
    "the annotation is not in the wide face"
  );
  // Every size, weight and style is still abcjs's: the face moved and nothing
  // else did. The rows are `class | text | size | family | weight | style`,
  // so this drops the family, which is the one column that is meant to differ,
  // and keeps the two that carry the shape: a table that lost `bold` off the
  // lyric or `italic` off the composer fails here, where a height check
  // cannot see either.
  const shape = (r) => {
    const bits = r.split(" | ");
    return [bits[0], bits[1], bits[2], bits[4], bits[5]].join(" | ");
  };
  assert.deepEqual(
    w.ours.map(shape),
    w.stock.map(shape),
    "a word is drawn at a size, weight or style abcjs did not give it"
  );
  // And the face is not only named, it is drawn. Every assertion above reads
  // an attribute abcjs writes whether or not the woff2 ever arrived, so with
  // the four files gone they all still pass; the drawn width does not. Latin
  // Modern is the wider face: this title measures 345.9 px against Times'
  // 310.9, and the height cannot tell them apart because the metric overrides
  // hold the roman to Times' line box on purpose.
  assert.ok(
    w.titleInk[0] > w.titleInk[1] * 1.05,
    "the title is drawn " + w.titleInk[0] + " px wide where Times draws it " +
      w.titleInk[1] + ": the face was named but not loaded"
  );
  // And the drawing is the same height it was in the sans. Latin Modern
  // declares a line box of 1.13 + 0.29 em where Times declares 0.89 + 0.22,
  // and abcjs reserves the room for a row of text by that box, so without the
  // metric overrides on the face (style.css) this score comes out a tenth
  // taller for words that have not changed size.
  // A pixel of slack and no more, and this tune spends it: 206.099 against
  // abcjs's 207.099, at the row of its part name. Chrome takes the box of an
  // SVG text as the union of the declared box and the ink in it, and
  // Liberation Serif's "p" descends past its own declared descent where
  // Latin Modern's does not, so "partials" measures 22px where abcjs
  // measures 23. No metric override reaches that. Without the overrides at
  // all this score is 233.099 against 207.099, an eighth taller.
  // The slack is a hair over a pixel because these are floats: the two
  // differ by 1.0000000000000284 here, and a bare `<= 1` reads that as two
  // pixels.
  assert.ok(
    Math.abs(w.height[0] - w.height[1]) <= 1.000001,
    "the roman engraving is " + w.height[0] + " px tall where abcjs draws it " + w.height[1]
  );
  // And the annotation is the size it was, which is the whole of why it has a
  // family to itself. "over" has neither an ascender nor a capital, so what
  // is measured here is the x-height: Helvetica's is 0.528 em and Latin
  // Modern's 0.431, so in the plain family the same word came out a fifth
  // shorter (7 px of ink against 10 at the 16 px abcjs draws a 12 pt
  // annotation at) while every attribute above still passed.
  assert.ok(
    w.annoInk[0] && w.annoInk[1],
    "no annotation was drawn to measure: " + JSON.stringify(w.annoInk)
  );
  assert.ok(
    Math.abs(w.annoInk[0][1] - w.annoInk[1][1]) <= 1,
    "the annotation's ink is " + w.annoInk[0][1] + " px tall where the sans draws it " +
      w.annoInk[1][1]
  );
  // And every row is reserved by the box abcjs reserved it by, which is what
  // the metric overrides are for and the only place they show. The two that
  // matter here are the two roles abcjs sets in a sans: Chrome rounds an SVG
  // text's ascent and its descent to whole pixels separately, so a descent
  // override of 22% of the 16px a 12pt row is drawn at (3.52) rounds up
  // where Helvetica's 3.39 rounds down, and a row of chords and a row of
  // annotations each stood a pixel taller than abcjs draws them. The faces
  // carry Times' own 21.63% for that reason (style.css).
  ["abcjs-annotation", "abcjs-chord", "abcjs-title"].forEach((cls) => {
    assert.deepEqual(
      w.rowBox[cls][0],
      w.rowBox[cls][1],
      cls + " is reserved by a box of " + w.rowBox[cls][0] +
        " where abcjs reserves it by " + w.rowBox[cls][1]
    );
  });
  // The roman prose carries font-size-adjust 0.528, and the engraving is
  // taken out of it (style.css): without that the words would be redrawn at
  // an x-height meant for another face.
  assert.equal(w.proseAdjust, "0.528", "the prose is not adjusted, so this proves nothing");
  assert.equal(w.adjust, "none", "the score's words inherit the prose's adjust");
  // The staff and the clef are paths from abcjs's own units; no face reaches
  // them, on either side of the setting.
  assert.deepEqual(w.staff[0], w.staff[1], "the staff is not abcjs's");
  assert.deepEqual(w.clef[0], w.clef[1], "the clef is not abcjs's");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A change of face is a new engraving and nothing short of one: abcjs writes
// the family onto every <text> as it draws, and lays the staff out around the
// room those words take, so a score already on screen cannot be restyled into
// the new face. applyTextFont draws them all again, both ways, with no reload
// in between.
test("the face the host sends engraves the scores again", { skip }, async () => {
  const h = await open({
    text: scoreDoc(SCORE_TUNE),
    scores: 1,
    seed: { settings: { textFont: "sans" } },
  });
  const drawnTitle = () =>
    h.page.evaluate(() => {
      const t = Array.from(
        document.querySelectorAll("#app code.language-abc svg .abcjs-title")
      ).find((e) => e.getAttribute("font-size"));
      return t ? t.getAttribute("font-family") + " | " + t.getAttribute("font-size") : null;
    });
  // Five seconds and then say what is actually on the staff: a bare wait
  // fails with nothing but a timeout, and what a reader of the failure needs
  // is the face the score was left in.
  const titleIn = async (family) => {
    try {
      await h.page.waitForFunction((want) => {
        const t = Array.from(
          document.querySelectorAll("#app code.language-abc svg .abcjs-title")
        ).find((e) => e.getAttribute("font-size"));
        return !!t && t.getAttribute("font-family") === want;
      }, { timeout: 5000 }, family);
    } catch (e) {
      assert.equal(await drawnTitle(), family + " | 27", "the scores were not engraved again");
      throw e;
    }
  };

  assert.equal(await drawnTitle(), "Times New Roman | 27");
  await postSettings(h.page, { textFont: "roman" });
  await titleIn("Latin Modern Roman Score");
  // The size is abcjs's on both sides of the switch: what moved is the face.
  assert.equal(await drawnTitle(), "Latin Modern Roman Score | 27");
  await postSettings(h.page, { textFont: "sans" });
  await titleIn("Times New Roman");
  assert.equal(await drawnTitle(), "Times New Roman | 27");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// And a settings message that does not move the face leaves the engraving
// alone. applyTextFont runs on every one of them, and the host sends one for
// every change to any mdm.* setting, so an unguarded re-engrave would wipe
// and redraw every score on screen when the reader touched the alignment or
// the outline. A sounding score would lose its playhead line and its timing
// walk each time.
test("a settings message that leaves the face where it was leaves the scores drawn", { skip }, async () => {
  const h = await open({
    text: scoreDoc(SCORE_TUNE),
    scores: 1,
    seed: { settings: { textFont: "roman" } },
  });
  // The drawing is marked, and the mark can only survive an engraving it did
  // not have: renderScore empties the <code> and abcjs builds a new svg.
  await h.page.evaluate(() => {
    document.querySelector("#app code.language-abc svg").dataset.mdmKept = "1";
  });
  await postSettings(h.page, { textFont: "roman", textAlign: "left" });
  await sleep(200);
  const kept = await h.page.evaluate(() => {
    const svg = document.querySelector("#app code.language-abc svg");
    const t = Array.from(svg.querySelectorAll(".abcjs-title")).find((e) => e.getAttribute("font-size"));
    return { mark: svg.dataset.mdmKept || null, face: t && t.getAttribute("font-family") };
  });
  assert.equal(kept.mark, "1", "the score was engraved again for a setting that is not the face");
  assert.equal(kept.face, "Latin Modern Roman Score", "the score lost the document's face");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A document that sets a size of its own gets it: abcjs applies the tune's
// own directives, and the editor hands it nothing to override them with. What
// the document does not name keeps abcjs's own size.
test("a score that names a font of its own keeps it", { skip }, async () => {
  const tune = SCORE_TUNE.replace("X:1", "X:1\n%%titlefont Times-Roman 30");
  const h = await open({
    text: scoreDoc(tune),
    scores: 1,
    seed: { settings: { textFont: "roman" } },
  });
  const w = await scoreWords(h.page, tune);
  // 30 points as abcjs draws them, which is 4/3 of that in pixels.
  assert.equal(wordSize(w.ours, "abcjs-title"), "40", "the document's own title size was overridden");
  assert.equal(wordSize(w.ours, "abcjs-part"), "20", "a size the document did not name moved");
  // And the face it named, over the document's own: abcjs applies a tune's
  // directives after the format it was handed. The roles the tune says
  // nothing about are still the document's.
  const face = (cls) => (w.ours.find((r) => r.startsWith(cls + " |")) || "").split(" | ")[3];
  assert.equal(face("abcjs-title"), "Times New Roman", "the tune's own face was overridden");
  assert.equal(face("abcjs-part"), "Latin Modern Roman Score", "a face the tune did not name moved");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---------- The ladder of headings ----------

const HEADINGS_DOC = [1, 2, 3, 4, 5, 6]
  .map((n) => "#".repeat(n) + " Level " + n + "\n\nA line of prose under it.\n")
  .join("\n");

const headingSizes = (page) =>
  page.evaluate(() => {
    const out = {
      body: parseFloat(getComputedStyle(document.querySelector("#app .cm-content")).fontSize),
    };
    [1, 2, 3, 4, 5, 6].forEach((n) => {
      const el = document.querySelector("#app .cm-line.mdm-h" + n);
      out["h" + n] = el ? +parseFloat(getComputedStyle(el).fontSize).toFixed(3) : null;
    });
    return out;
  });

// One ladder for both faces: Markdown's own sizes at the top, where a
// document written in Markdown is headed (a title in `#`, its sections in
// `##`), and from there each level halving what the one above stands over the
// body, down to h6 at the body itself. Each face had one of its own at first:
// the sans stopped at the body a level early (1.1, then 1 and 1), and the
// roman took article.cls's sizes, which drew a `##` section at \LARGE, 1.728
// of the body.
for (const face of ["roman", "sans"]) {
  test("the " + face + " heads a document the way Markdown does, down to the body", { skip }, async () => {
    const h = await open({
      text: HEADINGS_DOC,
      scores: 0,
      seed: { settings: { textFont: face } },
    });
    const s = await headingSizes(h.page);
    // The sizes the sheet names, at the page's factor.
    const at = (px) => +(px * PAGE).toFixed(3);
    assert.equal(s.body, at(16));
    // Markdown's own three: the title, a section, a subsection.
    assert.deepEqual([s.h1, s.h2, s.h3], [32, 24, 20].map(at), "the " + face + " left Markdown's top three");
    // An eighth of the body over it, then a sixteenth.
    assert.deepEqual([s.h4, s.h5], [18, 17].map(at), "the " + face + " left the halving under them");
    // The anchor: `###### x` and `**x**` draw the same.
    assert.equal(s.h6, s.body, "the " + face + "'s sixth level left the size of the prose");
    assert.deepEqual(h.errors, []);
    await h.close();
  });
}

// A heading's line keeps the height its line-height gives it, with the caret
// away and in it. CodeMirror sets two buffers around the hidden `## ` of a
// heading (img.cm-widgetBuffer, 1em tall, text-top in its base theme), and in
// the roman they stood over the line: Latin Modern's content area at the
// adjusted size is taller than a heading's 1.3 line, so the line grew, 7px at
// h1, 5 at h2 and 4 at the rest, and the heading jumped when a caret came in
// and the buffers went (55.17 to 50.17px for an h2, measured). The exported
// page draws no buffer, so the two disagreed about where every heading sits.
const headingLines = (page) =>
  page.evaluate(() =>
    [1, 2, 3, 4, 5, 6].map((n) => {
      const el = document.querySelector("#app .cm-line.mdm-h" + n);
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const inner =
        r.height -
        parseFloat(cs.paddingTop) -
        parseFloat(cs.paddingBottom) -
        parseFloat(cs.borderTopWidth) -
        parseFloat(cs.borderBottomWidth);
      return { size: parseFloat(cs.fontSize), inner: +inner.toFixed(2) };
    })
  );

test("a quote in a quote and a callout in a quote wear one bar per level, and a drawn block stands inside them", { skip }, async () => {
  // buildDecorations writes the frame of a line (its levels, outermost
  // first) as one gradient of bars and an inset of 17 px a level (STEP at
  // the page's factor, a whole number of pixels, with a bar of BAR), and a
  // block drawn instead of its source takes the frame on a wrapper. Read
  // against the column: the text of a line stands past its bars, a nested
  // quote's second bar starts 17 px in, a callout's bar is in its colour
  // beside the quote's, the number keeps its column, and a rule inside a
  // quote is drawn from the inset and not from the column's edge. The
  // fading of a callout fence is the text's, the row keeps its bar.
  const text =
    "> Level one\n>\n> > Level two\n> > ***\n\n::: {.callout-warning}\n> Quoted in a warning.\n:::\n\nAfter.\n";
  const h = await open({ text, scores: 0 });
  await h.page.evaluate(() => {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  });
  await h.page.mouse.click(2, 2);
  await new Promise((r) => setTimeout(r, 150));
  const got = await h.page.evaluate(() => {
    const view = window.__mdm.view;
    const left = view.contentDOM.getBoundingClientRect().left;
    const doc = view.state.doc.toString();
    const x = (needle) => Math.round(view.coordsAtPos(doc.indexOf(needle)).left - left);
    const lineOf = (needle) => {
      const dom = view.domAtPos(doc.indexOf(needle)).node;
      return (dom.nodeType === 1 ? dom : dom.parentElement).closest(".cm-line");
    };
    const two = lineOf("Level two");
    const warn = lineOf("Quoted in a warning.");
    const fence = lineOf("callout-warning");
    const wrap = document.querySelector("#app .mdm-block-framed");
    const rule = wrap && wrap.querySelector(".mdm-hr");
    return {
      one: x("Level one"),
      two: x("Level two"),
      warn: x("Quoted in a warning."),
      twoBars: getComputedStyle(two).backgroundImage,
      twoNumber: getComputedStyle(two, "::before").marginRight,
      warnBars: getComputedStyle(warn).backgroundImage,
      warnTint: getComputedStyle(warn).backgroundColor,
      wrapInset: wrap ? getComputedStyle(wrap).borderLeftWidth : null,
      ruleX: rule ? Math.round(rule.getBoundingClientRect().left - left) : null,
      ruleNumber: rule ? rule.getAttribute("data-mdm-line") : null,
      fenceRow: getComputedStyle(fence).opacity,
      fenceText: getComputedStyle(fence.querySelector(".mdm-co-fence-text")).opacity,
    };
  });
  assert.equal(got.one, STEP, "one level in: " + JSON.stringify(got));
  assert.equal(got.two, 2 * STEP, "two levels in: " + JSON.stringify(got));
  assert.equal(got.warn, 2 * STEP, "a callout and a quote in: " + JSON.stringify(got));
  // Two bars in the gradient of the nested line, one at 0 and one at STEP,
  // each BAR wide: the stops the browser reports, in order (a stop given as
  // a pair comes back as two).
  const stops = (g) => (g.match(/(\d+)px/g) || []).map((v) => parseInt(v, 10));
  const twoBars = [0, BAR, BAR, STEP, STEP, STEP + BAR, STEP + BAR];
  assert.deepEqual(stops(got.twoBars), twoBars, "two bars: " + got.twoBars);
  assert.equal(got.twoNumber, 14 + 2 * STEP + "px", "the number's margin takes the inset back: " + got.twoNumber);
  // The callout's bar in the warning's colour first, then the quote's bar.
  assert.ok(
    got.warnBars.startsWith("linear-gradient(to right, rgb(207, 146, 54) 0px, rgb(207, 146, 54) " + BAR + "px"),
    "the warning's bar: " + got.warnBars
  );
  assert.deepEqual(stops(got.warnBars), twoBars, "the quote's bar beside it: " + got.warnBars);
  assert.notEqual(got.warnTint, "rgba(0, 0, 0, 0)", "the row keeps the callout's tint");
  assert.equal(got.wrapInset, 2 * STEP + "px", "the rule's wrapper is set in two levels");
  assert.equal(got.ruleX, 2 * STEP, "the rule is drawn from the inset");
  assert.equal(got.ruleNumber, "4", "the rule carries its line's number");
  assert.equal(got.fenceRow, "1", "the fence row itself is not faded");
  // Nor its text since every code is drawn as a comment is, never faded
  // (the owner, 2026-11-27); until then the text was faded to half.
  assert.equal(got.fenceText, "1", "nor its text");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a list hangs under its text, level by level, with the marker drawn in the gap", { skip }, async () => {
  // Every level sets its lines 1.5em in (the frame's inset), the first row
  // of an item comes back by 1.5em and the marker is drawn in that gap, a
  // box of 1.5em ending where the text starts: a bullet, the number the
  // list gives the item (its start and its place, not the digits typed),
  // or a task's box alone. A row that wraps hangs under the text and not
  // under the marker, and a block opening on the item's line takes the
  // marker into its wrapper's gap.
  // Two ordered lists with prose between them: a blank line alone does not
  // end a list, and one numbered on through the blank would be right.
  const text =
    "- level one bullet\n  1. level two number\n     - level three bullet with enough words to wrap onto a second row " +
    "of its own at this width, hanging under its text\n- [ ] a task\n\n8. eight\n9. nine\n10. ten\n\nProse.\n\n1. alpha\n1. beta\n1. gamma\n\n- ***\n";
  const h = await open({ text, scores: 0 });
  await h.page.setViewport({ width: 700, height: 900 });
  await h.page.evaluate(() => {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  });
  await h.page.mouse.click(2, 2);
  await new Promise((r) => setTimeout(r, 200));
  const got = await h.page.evaluate(() => {
    const view = window.__mdm.view;
    const left = view.contentDOM.getBoundingClientRect().left;
    const doc = view.state.doc.toString();
    const x = (needle) => Math.round(view.coordsAtPos(doc.indexOf(needle)).left - left);
    // The start of the second visual row of the line holding `needle`: the
    // first position whose box stands lower than the line's first one.
    const secondRow = (needle) => {
      const line = view.state.doc.lineAt(doc.indexOf(needle));
      const top = view.coordsAtPos(line.from).top;
      for (let pos = line.from + 1; pos <= line.to; pos++) {
        const c = view.coordsAtPos(pos);
        if (c && c.top > top + 4) return Math.round(c.left - left);
      }
      return null;
    };
    const markers = Array.from(document.querySelectorAll("#app .mdm-li-marker"));
    const one = markers[0].getBoundingClientRect();
    const task = document.querySelector("#app .mdm-li-marker.mdm-li-task input.mdm-task");
    const wrap = document.querySelector("#app .mdm-block-framed");
    return {
      levels: ["level one", "level two", "level three", "a task", "eight", "ten", "beta"].map(x),
      hanging: secondRow("level three"),
      markerRight: Math.round(one.right - left),
      markerWidth: Math.round(one.width),
      markerTexts: markers.map((m) => m.textContent),
      taskInGap: !!task,
      blockMarker: wrap ? wrap.querySelector(":scope > .mdm-li-marker--block") !== null : null,
      blockMarkerRight: wrap ? Math.round(wrap.querySelector(":scope > .mdm-li-marker--block").getBoundingClientRect().right - left) : null,
      ruleX: wrap ? Math.round(wrap.querySelector(".mdm-hr").getBoundingClientRect().left - left) : null,
    };
  });
  // A level is 1.5em in whole pixels (LEVEL, 19 at the page's 0.81).
  const L = LEVEL;
  assert.deepEqual(got.levels, [L, 2 * L, 3 * L, L, L, L, L], "text set in " + L + " px a level: " + JSON.stringify(got));
  assert.equal(got.hanging, 3 * L, "the wrapped row hangs under the text: " + JSON.stringify(got));
  assert.equal(got.markerRight, L, "the marker box ends where the text starts");
  assert.equal(got.markerWidth, Math.round(1.5 * 16 * PAGE), "the marker box is 1.5em");
  assert.deepEqual(
    got.markerTexts,
    ["• ", "1. ", "• ", " ", "8. ", "9. ", "10. ", "1. ", "2. ", "3. ", "• "],
    "the markers drawn: " + JSON.stringify(got.markerTexts)
  );
  assert.ok(got.taskInGap, "the task's box stands in the gap");
  assert.equal(got.blockMarker, true, "a rule on the item's line takes the bullet into its wrapper");
  assert.equal(got.blockMarkerRight, L, "in the wrapper's gap");
  assert.equal(got.ruleX, L, "and the rule is drawn from the inset");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a score and a card inside a list or a quote are read whole: engraved, and copied without the marks", { skip }, async () => {
  // Inside a container Lezer gives a fence one CodeText per line, and the
  // editor read the first: a score in a list was engraved from its first
  // line, so nothing was drawn, and Copy copied one line. The parts are
  // joined now (fenceSource), a blank line of the block included.
  const text =
    "- A tune in a list:\n\n  ```abc\n  X:1\n  K:C\n  CDEF GABc|\n  ```\n\n> ```abc\n> X:2\n> K:G\n> GABc dedB|\n> ```\n\n" +
    "> ```py\n> a = 1\n>\n> b = 2\n> ```\n";
  const h = await open({ text, scores: 2, clipboard: true });
  const notes = await h.page.evaluate(() =>
    Array.from(document.querySelectorAll("#app .mdm-score")).map((s) => s.querySelectorAll(".abcjs-note").length)
  );
  assert.deepEqual(notes.map((n) => n > 0), [true, true], "both scores are engraved with notes: " + JSON.stringify(notes));
  const sources = await h.page.evaluate(() =>
    Array.from(document.querySelectorAll("#app .mdm-score")).map((s) => s.getAttribute("data-mdm-source"))
  );
  assert.deepEqual(sources, ["X:1\nK:C\nCDEF GABc|", "X:2\nK:G\nGABc dedB|"]);
  // Copy on the quoted score, from its rail.
  await caretInBlock(h.page, "#app .mdm-score", 1);
  await sleep(500);
  let button = await h.page.evaluate(() => {
    const btn = document.querySelector("#app .mdm-score .mdm-chrome--active .mdm-copy");
    const r = btn.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await h.page.mouse.click(button.x, button.y);
  await sleep(200);
  assert.equal(await h.page.evaluate(() => window.__copied[window.__copied.length - 1]), "X:2\nK:G\nGABc dedB|");
  // And on the quoted card, whose blank line is kept.
  await caretInBlock(h.page, "#app .cm-line.mdm-code-line:has(.mdm-chrome--code)", 0);
  await sleep(500);
  button = await h.page.evaluate(() => {
    const btn = document.querySelector("#app .mdm-chrome--code.mdm-chrome--active .mdm-copy");
    const r = btn.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await h.page.mouse.click(button.x, button.y);
  await sleep(200);
  assert.equal(await h.page.evaluate(() => window.__copied[window.__copied.length - 1]), "a = 1\n\nb = 2");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The air under it is the last line's, and no line draws a rule: the one
// under `#` and `##` came off the editor and the page on 2026-12-05 (the
// owner), and html.test.js reads the six levels on both surfaces.
test("a setext heading of two lines draws its air above the first line and under the last, and no rule under either", { skip }, async () => {
  const h = await open({ text: "First line\nsecond line\n===\n\nAfter.\n", scores: 0 });
  const got = await h.page.evaluate(() => {
    const lines = Array.from(document.querySelectorAll("#app .cm-line.mdm-h"));
    return lines.map((l) => {
      const cs = getComputedStyle(l);
      return { pt: cs.paddingTop, pb: cs.paddingBottom, bb: cs.borderBottomWidth };
    });
  });
  assert.equal(got.length, 2);
  assert.notEqual(got[0].pt, "0px", "air above the first line");
  assert.equal(got[0].bb, "0px", "no rule under the first line");
  assert.equal(got[0].pb, "0px", "no air under the first line");
  assert.equal(got[1].pt, "0px", "no air above the second line");
  assert.notEqual(got[1].pb, "0px", "air under the last line");
  assert.equal(got[1].bb, "0px", "no rule under the last line");
  assert.deepEqual(h.errors, []);
  await h.close();
});

test("a heading's line keeps its height, with the caret away and in it", { skip }, async () => {
  for (const face of ["roman", "sans"]) {
    const h = await open({ text: HEADINGS_DOC, scores: 0, seed: { settings: { textFont: face } } });
    const away = await headingLines(h.page);
    away.forEach((b, i) => {
      assert.ok(
        Math.abs(b.inner - 1.3 * b.size) < 0.5,
        face + ": h" + (i + 1) + "'s line is " + b.inner + "px where 1.3 of its size is " +
          (1.3 * b.size).toFixed(2)
      );
    });
    for (let n = 1; n <= 6; n++) {
      await h.page.evaluate((level) => {
        const { view } = window.__mdm;
        const at = view.state.doc.toString().indexOf("Level " + level);
        view.dispatch({ selection: { anchor: at } });
      }, n);
      await h.page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      );
      const inside = await headingLines(h.page);
      assert.ok(
        Math.abs(inside[n - 1].inner - away[n - 1].inner) < 0.5,
        face + ": h" + n + "'s line went from " + away[n - 1].inner + "px to " +
          inside[n - 1].inner + " with the caret in it"
      );
    }
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// A row of prose keeps the height its line-height gives it whatever is drawn
// in it. CodeMirror sets a buffer beside every widget and every hidden mark
// (img.cm-widgetBuffer, 1em tall, text-top in its base theme), and in the
// roman, whose content area at the adjusted size stands over the line box,
// the buffer's top rose over the row: 28.19px with a hidden `**` where a
// plain row is 27.19, so everything below moved a pixel up when the caret
// entered the row and back down when it left (G103). The punctuation the
// page prints is drawn as widgets (G015), so nearly every row carries one.
test("a row of prose keeps its height with a mark hidden or a glyph drawn in it, the caret away and in it (G103)", { skip }, async () => {
  const text =
    "A plain row of prose.\n\nA row with **bold** in it.\n\nA row with a [link](https://example.com) in it.\n\n" +
    "It's a row with an apostrophe.\n\n\"Quoted\" -- and dashed...\n\nThe last row.\n";
  for (const face of ["roman", "sans"]) {
    const h = await open({ text, scores: 0, seed: { settings: { textFont: face } } });
    const measure = () =>
      h.page.evaluate(() =>
        Array.from(document.querySelectorAll("#app .cm-line:not(.mdm-blank)")).map((el) => {
          const r = el.getBoundingClientRect();
          return { text: el.textContent.slice(0, 14), height: +r.height.toFixed(2), top: +r.top.toFixed(2) };
        })
      );
    const away = await measure();
    assert.equal(away.length, 6, JSON.stringify(away));
    away.forEach((row) => {
      assert.ok(
        Math.abs(row.height - away[0].height) < 0.5,
        face + ": the row \"" + row.text + "\" is " + row.height + "px where a plain row is " + away[0].height
      );
    });
    for (const word of ["bold", "link", "apostrophe", "Quoted"]) {
      await h.page.evaluate((needle) => {
        const { view } = window.__mdm;
        view.focus();
        view.dispatch({ selection: { anchor: view.state.doc.toString().indexOf(needle) } });
      }, word);
      await h.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const inside = await measure();
      assert.ok(
        Math.abs(inside[5].top - away[5].top) < 0.5,
        face + ": the last row went from " + away[5].top + "px to " + inside[5].top + " with the caret in \"" + word + "\""
      );
    }
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// The cuts of the division into syllables are the page's: there `---` is a
// dash that parts two words, and raw TeX and a citation are not printed as
// the words they are written with. `representation---internationalization`
// was one word to the segmenter, left whole, where the page divided both.
test("the words beside a closed dash are divided as the page divides them, and raw TeX and a citation are not (G015, G013)", { skip }, async () => {
  const head = "\nlang: en\n";
  const body = "representation---internationalization and \\representation{x} and [@representation]." + "\n";
  const h = await open({
    text: "---" + head + "---\n\n" + body,
    scores: 0,
    withFrontMatter: false,
    seed: { settings: { frontMatter: "hidden", hyphenation: "auto" } },
    frontMatter: head,
  });
  const marks = await h.page.evaluate(() =>
    Array.from(document.querySelectorAll("#app .mdm-hyphen")).map((el) => ({
      letter: el.textContent,
      raw: !!el.closest(".mdm-rawtex"),
      cite: !!el.closest(".mdm-cite"),
    }))
  );
  // rep|re|sen|ta|tion and inter|na|tion|al|iza|tion: nine cuts, each marked
  // on the letter before it.
  assert.equal(marks.map((m) => m.letter).join(""), "penaranla", JSON.stringify(marks));
  assert.deepEqual(marks.filter((m) => m.raw || m.cite), []);
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---------- What a ticked row means ----------

// The bar had lamps while it had buttons: a button was lit on the setting
// that had been asked for and dark on the one the editor does before anybody
// asks for anything. The switches of the text went into the menus on
// 2026-10-13 and the music's the same day, so the one lamp left is the
// outline's, which has the first test of this file, and the rule of a row is
// another, held here.
//
// A switch that is a row of a menu says its state with a tick, and its rule
// is the plain one a tick has: the row is named for something, and ticked
// while that something is on, whether or not it is what the editor opens
// with. So two of them come up ticked on a fresh editor, the roman and the
// justified text, where their buttons came up dark: a lamp lit from the
// first opening says nothing, and a tick beside a name says the name. The
// roman has left them: the face is a list now, Page's Font, each face ticked
// while the text is set in it, and a press on a face asks for that face
// (the face's own tests, above). The Favorites row has joined them, ticked
// while the row of favorites stands under the words, as on a fresh editor. The
// tick follows the setting the host sends back, with the menu shut, and is
// the same mark the theme in use and the level of the caret's line wear.
// Each is one of several: no row of a menu that is a switch wears a lit
// ground, which is the button's mark and not the row's. The music's are the
// same: the page follows the playhead on a fresh editor and its row is
// ticked, where its button was lit on the other state; the staff lines and
// the place of the scores are ticked once they are asked for, in ink and at
// the left; and the score panel's row is ticked by its setting as the
// outline's is, on a fresh editor as well since Score navigation comes with
// its panel (2026-10-14), though the panel itself is up only under the score
// mode (its own tests, further down, and SM113 in webview-score-mode.test.js).
const SWITCHES = [
  { name: "mdm-match-substring", says: "Match inside words", key: "multicursorMatch", on: "substring", off: "word", fresh: false },
  { name: "page-favorites", says: "Favorites", key: "favorites", on: "shown", off: "hidden", fresh: true },
  { name: "mdm-text-align", says: "Justified text", key: "textAlign", on: "justify", off: "left", fresh: true },
  { name: "page-outline", says: "Outline", key: "outline", on: "shown", off: "hidden", fresh: false },
  { name: "mdm-score-panel", says: "Side panel", key: "scorePanel", on: "shown", off: "hidden", fresh: true },
  { name: "mdm-follow", says: "Follow the playhead", key: "followPlayhead", on: "follow", off: "still", fresh: true },
  { name: "mdm-staff-lines", says: "Ink staff lines", key: "staffLines", on: "ink", off: "gray", fresh: false },
  { name: "mdm-score-align", says: "Scores at the left", key: "scoreAlign", on: "left", off: "center", fresh: false },
  { name: "mdm-score-rows", says: "Full-width systems", key: "scoreRows", on: "column", off: "longest", fresh: true },
];
// The YAML header row is not one of them: its tick is no setting's, it reads
// the document, ticked while the header's source is open by the row's own
// press ("the YAML header row asks the host to open the header's source and
// to put it away", above).

test("a switch in a menu is ticked while what it names is on, from the opening and as the setting comes back", { skip }, async () => {
  // The settings the extension ships: the document comes without its
  // header, Score navigation with its panel and the bar with its row of
  // favorites (the harness opens without the two, for the other tests to
  // measure the editor as they did).
  const fresh = await open({ seed: { settings: { frontMatter: "hidden", scorePanel: "shown", favorites: "shown" } }, withFrontMatter: false });
  for (const s of SWITCHES) {
    const row = await barState(fresh.page, s.name);
    assert.deepEqual([row.kind, row.name, row.on], ["row", s.says, s.fresh], s.name + " on a fresh editor");
  }
  assert.equal((await barState(fresh.page, "mdm-front-matter")).on, false, "the YAML header row is ticked on a header put away");
  assert.deepEqual(fresh.errors, []);
  await fresh.close();

  for (const s of SWITCHES) {
    for (const [value, ticked] of [
      [s.on, true],
      [s.off, false],
    ]) {
      const seed = { frontMatter: "hidden" };
      seed[s.key] = value;
      // The header's row reads the text: shown, the document comes with it.
      // One score is waited for and not the example's three: with a panel
      // open the column is narrower, the page longer, and the last score of
      // the example may be past what CodeMirror draws in this window.
      const h = await open({ seed: { settings: seed }, withFrontMatter: seed.frontMatter === "shown", scores: 1 });
      assert.equal((await barState(h.page, s.name)).on, ticked, s.name + " opened on " + s.key + ": " + value);
      // And the other way as the host answers, with no menu open.
      const other = value === s.on ? s.off : s.on;
      const next = Object.assign({}, seed);
      next[s.key] = other;
      await postSettings(h.page, next);
      await sleep(150);
      const row = await barState(h.page, s.name);
      assert.equal(row.on, !ticked, s.name + " did not follow " + s.key + ": " + other);
      // The tick is the whole of the mark, drawn after the name.
      await pressBar(h.page, row.under);
      await sleep(100);
      const drawn = await h.page.$eval('#app .mdm-toolbar button[data-type="' + s.name + '"]', (b) => {
        const tick = b.querySelector(".mdm-swatch__tick");
        return {
          ground: getComputedStyle(b).backgroundColor,
          pressed: b.getAttribute("aria-pressed"),
          tick: tick ? tick.textContent : null,
          afterName: tick ? tick.previousSibling.nodeType === 3 : null,
        };
      });
      assert.deepEqual(
        drawn,
        { ground: "rgba(0, 0, 0, 0)", pressed: String(!ticked), tick: !ticked ? "\u2713" : null, afterName: !ticked ? true : null },
        s.name + " on " + other
      );
      // And a press on it asks the host for the other way round, which is
      // the one it was opened on.
      await pressBar(h.page, s.name);
      await sleep(100);
      assert.deepEqual((await setSettingPosts(h.page)).pop(), { type: "setSetting", key: s.key, value: value }, s.name + " pressed on " + other);
      assert.deepEqual(h.errors, []);
      await h.close();
    }
  }
});

// ---------- What is wider than the column ----------

const settle = (page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

// A flex item is never narrower than its min-content unless told so, and
// .cm-content is one: the widest thing that could not wrap used to set the
// column. On example.mdm that was the display equation of the string, 579 px,
// so a pane under about 680 px set the prose at 579 while the page set it at
// min(820, pane - 100), and the whole document scrolled sideways. The column
// follows the pane, and the equation scrolls inside its own box.
//
// What this asked for as well, until 2026-09-12, was that the document never
// scrolled sideways at all. That went to webview-narrow.test.js with the rest
// of the rule about what may scroll and what may not, and what is left here is
// the equation: its box is the column, and it scrolls inside itself. (Nothing
// scrolls the editor sideways on this document any more, measured at every
// pane from 900 px down to 360: a line of source too long for the column is
// reached inside its own card now.)
//
// The equation is 469 px at the page's 0.81 (521 at 0.9), so a pane of 600,
// a column of 500, holds it and tests nothing; at 540 and 500 the column is
// 440 and 400, and the equation has 29 and 69 px to scroll (2026-11-26).
test("a narrow pane narrows the column, and a wide equation scrolls in its own box", { skip }, async () => {
  const h = await open({ scores: 0, seed: { settings: { textFont: "roman" } } });
  for (const width of [540, 500]) {
    await h.page.setViewport({ width, height: 1600 });
    await settle(h.page);
    const m = await h.page.evaluate(() => {
      const c = document.querySelector("#app .cm-content");
      const sc = document.querySelector("#app .cm-scroller");
      const eq = document.querySelector("#app .mdm-math--block .katex-display");
      return {
        column: Math.round(c.getBoundingClientRect().width),
        pane: sc.clientWidth,
        eqBox: eq.clientWidth,
        eqContent: eq.scrollWidth,
      };
    });
    assert.equal(m.column, m.pane - 100, width + ": the column is " + m.column + " px in a pane of " + m.pane);
    assert.ok(
      m.eqBox <= m.column + 1,
      width + ": the equation stands out of the column, " + m.eqBox + " against " + m.column
    );
    assert.ok(m.eqContent > m.eqBox + 1, width + ": the equation fits its box, so nothing was tested");
  }
  assert.deepEqual(h.errors, []);
  await h.close();
});

// And the page under the editor does not scroll sideways either, which is the
// same rule one storey up: every block that can outgrow the column carries a
// scroll of its own, so a bar under the whole editor could only uncover blank
// page. One was there, and what it uncovered was blank: a tooltip is an
// absolutely placed ::after laid out at the width of its label whether it is
// showing or not, and the ones near the right edge of a toolbar that has
// wrapped into two rows hang past it. On example.mdm that was 8 px of page at
// a 480 px pane, 15 at 560, 20 at 700 and 68 at 420, with the editor's own
// scroller holding back nothing at any of them; dragging it moved the text
// out from under the reader to show a label nobody was hovering.
//
// The labels are still laid out at their full width, which is what the
// toolbar's own overflow says here: the fix is a clip on #app, not a shorter
// label.
//
// Which widths leave a label hanging depends on which button ends a row of
// the bar, so it moves whenever a button is added: with the justify toggle
// (2026-09-12) nothing hung at 700 or 560 any more, and 29 px did at 720 and
// 24 at 580 (measured). Every width is held to the rule, and the test asks
// only that a label hung past the bar at one of them at least.
test("the page never scrolls sideways, whatever the toolbar hangs over the edge", { skip }, async () => {
  const h = await open({ scores: 3 });
  const hung = [];
  for (const width of [720, 700, 580, 560, 480, 420]) {
    await h.page.setViewport({ width: width, height: 1600 });
    await settle(h.page);
    const m = await h.page.evaluate(() => {
      const px = (n) => Math.round(n * 10) / 10;
      const doc = document.scrollingElement;
      const scroller = document.querySelector("#app .cm-scroller");
      const bar = document.querySelector("#app .mdm-toolbar");
      // Asked to move, and where it went: the width alone would not catch a
      // page that scrolls without reporting it.
      doc.scrollLeft = 500;
      const moved = doc.scrollLeft;
      doc.scrollLeft = 0;
      return {
        pageHeld: px(doc.scrollWidth - doc.clientWidth),
        moved: px(moved),
        documentHeld: px(scroller.scrollWidth - scroller.clientWidth),
        // The labels, still laid out past the bar's right edge.
        tips: px(bar.scrollWidth - bar.clientWidth),
      };
    });
    const where = " at a pane of " + width + ": ";
    assert.equal(m.pageHeld, 0, "the page held something back sideways" + where + m.pageHeld);
    assert.equal(m.moved, 0, "the page scrolled sideways" + where + m.moved);
    // And there was never anything out there to reach: the editor itself
    // holds nothing back at any of these widths, so the bar was uncovering
    // blank page.
    assert.equal(
      m.documentHeld,
      0,
      "the editor held something back sideways" + where + m.documentHeld
    );
    if (m.tips > 0) hung.push(width);
  }
  // Nothing of the bar is laid out past its right edge since its last
  // buttons went under the words (2026-10-13): the one tip left on the row
  // is the outline's, at its left end, and the player's are at the left of
  // theirs (measured at every one of these widths, with a player open and
  // without: 0). So the rule that keeps the page from scrolling to a label
  // has nothing to hold back today. It stays for the next control with a tip
  // at that end, and is read here as it is declared, where it was read off a
  // label that hung; the day one hangs again this says so, and the widths
  // above are once more the test of it.
  assert.deepEqual(hung, [], "a label hangs past the bar again at these widths");
  assert.equal(await h.page.$eval("#app", (el) => getComputedStyle(el).overflowX), "clip", "the editor no longer clips what hangs past its right edge");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The fill spans the column and its side padding gives way before the
// drawing does, so a score is drawn at the same size with a fill as without
// one, at every width. It used to keep its 0.8em and take it out of the
// drawing as soon as the column was narrower than both: 574 px against 600 in
// a 600 px column. 710 is a pane where the padding gives way only in part.
test("a fill under a score never makes the drawing smaller", { skip }, async () => {
  const sizes = {};
  // With Full-width systems off, the drawings at abcjs's 740 the widths
  // below are chosen for: at the column's edge the rows on a fill end where
  // its ground begins, which the test of the rows' ends reads.
  for (const fill of ["none", "paper"]) {
    const h = await open({ scores: 0, seed: { settings: { textFont: "roman", scoreFill: fill, scoreRows: "longest" } } });
    await h.page.waitForFunction(() => document.querySelector("#app .mdm-score code.language-abc svg[data-mdm-fit]"));
    sizes[fill] = [];
    // At 710 the column (610) holds the drawing (599.4, the page's 0.81 of
    // 740) with less than its ground (10.37) to spare on either side: the
    // width between. At the page's 0.9 that was 780, a column of 680 about a
    // drawing of 666, and at 0.81 a pane of 780 sets the whole column (664),
    // which leaves the ground whole (2026-11-26).
    for (const width of [1400, 710, 700, 400]) {
      await h.page.setViewport({ width, height: 1600 });
      await settle(h.page);
      sizes[fill].push(
        await h.page.evaluate(() => {
          const card = document.querySelector("#app .mdm-score code.language-abc");
          return {
            column: Math.round(document.querySelector("#app .cm-content").getBoundingClientRect().width),
            card: Math.round(card.getBoundingClientRect().width),
            drawing: +card.querySelector("svg").getBoundingClientRect().width.toFixed(1),
            pad: parseFloat(getComputedStyle(card).paddingLeft),
          };
        })
      );
    }
    assert.deepEqual(h.errors, []);
    await h.close();
  }
  sizes.paper.forEach((filled, i) => {
    const bare = sizes.none[i];
    assert.equal(
      filled.drawing,
      bare.drawing,
      "in a column of " + filled.column + " px the filled drawing is " + filled.drawing + " and the bare one " + bare.drawing
    );
    assert.equal(filled.card, filled.column, "the fill does not span the column of " + filled.column + " px");
  });
  // The ground beside the drawing: all of it with room to spare, some of it
  // in between, none once the column is narrower than the drawing.
  const pads = sizes.paper.map((s) => s.pad);
  const all = " (the ground at each width: " + JSON.stringify(sizes.paper) + ")";
  // 0.8em of the page's 12.96px, which Chrome holds as 10.359 px once it
  // goes through a clamp() (and 0.8em of 14.4px as 11.516 at the page's 0.9).
  const ground = 0.8 * 16 * PAGE;
  assert.ok(Math.abs(pads[0] - ground) < 0.05, "no ground beside a drawing with room to spare" + all);
  assert.ok(pads[1] > 0 && pads[1] < ground - 0.05, "the ground did not give way in part" + all);
  assert.equal(pads[3], 0, "ground kept beside a drawing the column cannot hold" + all);
});


// ---------- The words of the bar and their menus ----------

// A word of the bar is a control and is drawn as one: in the brass every
// glyph of the chrome is drawn in, and not in the ink of the prose, at the
// weight the search row writes its Aa and ab in and the size of a menu's
// rows, in the face of the chrome whatever face the text is set in, and as
// tall as a button, so that a row of words and of buttons is one height.
test("a word of the bar is drawn in the brass, in the chrome's own face, as tall as a button", { skip }, async () => {
  for (const side of ["light", "dark"]) {
    const h = await open({ scores: 0, seed: { settings: { theme: side, textFont: "roman" } } });
    const seen = await h.page.evaluate(() => {
      const css = (el) => getComputedStyle(el);
      const button = document.querySelector('#app button[data-type="outline"]');
      const prose = document.querySelector("#app .cm-content .cm-line");
      return {
        // Drawn, which at 100 leaves out the reading of the zoom (below).
        words: [...document.querySelectorAll("#app .mdm-word")].filter((w) => w.getClientRects().length).map((w) => {
          const c = css(w);
          return [w.textContent, c.color, c.fontWeight, c.fontSize, c.fontFamily, Math.round(w.getBoundingClientRect().height), c.backgroundColor];
        }),
        brass: css(button).color,
        ink: css(prose).color,
        chrome: css(document.querySelector("#app .mdm-toolbar")).fontFamily,
        text: css(document.querySelector("#app .cm-scroller")).fontFamily,
        tall: Math.round(button.getBoundingClientRect().height),
      };
    });
    assert.notEqual(seen.brass, seen.ink, side + ": the brass and the ink are one colour, so this reads nothing");
    assert.match(seen.text, /Latin Modern Roman/, side + ": the text is not in the roman, so the face reads nothing");
    assert.deepEqual(
      seen.words,
      ["Edit", "Format", "Paragraph", "Insert", "Page", "Score", "Export"].map((w) => [w, seen.brass, "600", "13px", seen.chrome, seen.tall, "rgba(0, 0, 0, 0)"]),
      side
    );
    // The reading of the zoom, at the end of the bar while the zoom is not
    // 100, is a word like the seven, on no ground of its own.
    await postSettings(h.page, { theme: side, textFont: "roman", zoom: 150 });
    await sleep(150);
    const reading = await h.page.evaluate(() => {
      const w = document.querySelector('#app button[data-type="zoom-reading"]');
      const c = getComputedStyle(w);
      return [w.textContent, c.color, c.fontWeight, c.fontSize, c.fontFamily, Math.round(w.getBoundingClientRect().height), c.backgroundColor];
    });
    assert.deepEqual(reading, ["150%", seen.brass, "600", "13px", seen.chrome, seen.tall, "rgba(0, 0, 0, 0)"], side + ": the reading of the zoom");
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// The rows of a menu. A row that was a button wears its glyph, in the brass
// and at the size the bar draws one, in a column of its own: every row of a
// menu in which one row has a glyph keeps the room of one, so the names
// start on one line. The names are in the ink, the keys quieter and smaller
// at the far edge, each ending where the others end however long it is
// (margin-left: auto on .mdm-menu__key), the way VS Code writes a shortcut
// in its own menus. A menu with no glyph in it, the export's, keeps no room
// for one.
test("the names of a menu stand in one column and its keys at one edge, the glyphs in the brass before them", { skip }, async () => {
  const h = await open({ text: "## Title\n\nBody.\n", scores: 0 });
  await setSelection(h.page, 4);
  const read = async (word) => {
    await h.page.click('#app button[data-type="' + word + '"]');
    await sleep(150);
    return h.page.evaluate(() => {
      const panel = document.querySelector("#app .mdm-toolbar__item--open > .mdm-menu");
      const rows = Array.from(panel.querySelectorAll(":scope > .mdm-menu__item, :scope > .mdm-menu__group > .mdm-menu__item"));
      const box = (el) => el.getBoundingClientRect();
      const size = (el) => parseFloat(getComputedStyle(el).fontSize);
      // Where the name of a row starts: its first run of text.
      const nameLeft = (row) => {
        const text = Array.from(row.childNodes).find((n) => n.nodeType === 3);
        const range = document.createRange();
        range.selectNodeContents(text);
        return Math.round(range.getBoundingClientRect().left * 10) / 10;
      };
      const keys = rows.map((r) => r.querySelector(".mdm-menu__key")).filter(Boolean);
      const glyphs = rows.map((r) => r.querySelector(".mdm-menu__icon"));
      const drawn = glyphs.filter((g) => g && g.querySelector("svg"));
      return {
        rows: rows.length,
        names: [...new Set(rows.map(nameLeft))],
        slots: glyphs.filter(Boolean).length,
        glyphs: drawn.map((g) => {
          const svg = g.querySelector("svg");
          const b = box(svg);
          return [Math.round(b.width), Math.round(b.height), getComputedStyle(svg).fill, Math.round(box(g).left * 10) / 10];
        }),
        keys: keys.length,
        keyRights: [...new Set(keys.map((k) => Math.round((box(k.closest(".mdm-menu__item")).right - box(k).right) * 10) / 10))],
        keyAfterName: keys.every((k) => box(k).left > nameLeft(k.closest(".mdm-menu__item"))),
        keySize: keys.length ? size(keys[0]) : null,
        rowSize: size(rows[0]),
        keyInk: keys.length ? getComputedStyle(keys[0]).color : null,
        rowInk: getComputedStyle(rows[0]).color,
        ink: getComputedStyle(document.querySelector("#app .cm-content .cm-line")).color,
        brass: getComputedStyle(document.querySelector('#app button[data-type="outline"]')).color,
      };
    });
  };
  for (const [word, rows, keyed, drawn] of [
    ["menu-edit", 12, 11, 4],
    ["menu-format", 9, 4, 9],
    // Paragraph: the Heading row, the code block and the Quarto block, the
    // lists and the quote, the Alignment row and the Indent row, each
    // opening rows of its own, and the two ways out of a line.
    ["menu-paragraph", 11, 5, 9],
    ["menu-insert", 7, 0, 7],
    // Page: the outline, the row of favorites (no glyph yet), the zoom, the
    // five of the look, Show code, and Wrap code, with no glyph yet either
    // and the one row that names a key (Alt+Z).
    ["menu-page", 10, 1, 8],
    // Score: its eleven rows, the one that names a key (the play), and the
    // eight that wear a glyph (the mode, the side panel, the play, the
    // playhead and the four of the look, Full-width systems the last).
    ["menu-score", 11, 1, 8],
  ]) {
    const seen = await read(word);
    assert.equal(seen.rows, rows, word + ": its rows");
    assert.equal(seen.names.length, 1, word + ": the names do not start on one line: " + JSON.stringify(seen.names));
    assert.equal(seen.slots, rows, word + ": a row keeps no room for a glyph");
    assert.equal(seen.glyphs.length, drawn, word + ": the rows that wear a glyph");
    for (const g of seen.glyphs) {
      assert.deepEqual(g.slice(0, 3), [15, 15, seen.brass], word + ": a glyph is not the bar's, 15px in the brass: " + JSON.stringify(g));
    }
    assert.equal(new Set(seen.glyphs.map((g) => g[3])).size, 1, word + ": the glyphs are not in one column");
    assert.ok(seen.glyphs[0][3] < seen.names[0], word + ": the glyph is not before the name");
    assert.equal(seen.rowInk, seen.ink, word + ": the names are not in the ink");
    assert.equal(seen.keys, keyed, word + ": the rows that name a key");
    if (keyed) {
      assert.equal(seen.keyRights.length, 1, word + ": the keys do not end at one edge: " + JSON.stringify(seen.keyRights));
      assert.ok(seen.keyAfterName, word + ": a key is not to the right of its name");
      assert.ok(seen.keySize < seen.rowSize, word + ": the key is drawn as large as the name: " + seen.keySize);
      assert.notEqual(seen.keyInk, seen.rowInk, word + ": the key is drawn in the ink of the name: " + seen.keyInk);
    }
  }
  // No glyph in the menu, no room kept for one.
  const plain = await read("menu-export");
  assert.deepEqual([plain.rows, plain.slots, plain.keys], [5, 0, 0], "the export menu");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A tick is not in the face of the chrome, and the face it falls back to
// stands taller: the row it was on stood 29px against the 25px of the rows
// around it (measured, 2026-10-13), so a row grew as it was ticked and the
// menu with it. Every row of a menu is one height, ticked or not, and so
// are the rows of the submenus, where the theme in use and the language
// dividing the prose are ticked.
test("a row is as tall ticked as it is not", { skip }, async () => {
  // A header on screen that names Spanish, kept there as the YAML header
  // row keeps it (`pinned`), with word division on: the header's row, the
  // theme in use, the level of the caret's line and the language are all
  // ticked somewhere.
  const text = "---\nlang: es\n---\n\n## Title\n\nBody.\n";
  const h = await open({ text, scores: 0, pinned: true, seed: { settings: { theme: "light", hyphenation: "auto" } } });
  await setSelection(h.page, text.indexOf("Title"));
  const heights = () =>
    h.page.evaluate(() => {
      const shown = [...document.querySelectorAll("#app .mdm-toolbar .mdm-menu")].filter((m) => getComputedStyle(m).display !== "none");
      const rows = shown.flatMap((m) => [...m.querySelectorAll(":scope > .mdm-menu__item, :scope > .mdm-menu__group > .mdm-menu__item")]);
      return {
        ticked: rows.filter((r) => r.querySelector(".mdm-swatch__tick")).map((r) => r.getAttribute("data-type")),
        heights: [...new Set(rows.map((r) => Math.round(r.getBoundingClientRect().height * 10) / 10))],
      };
    });
  for (const [press, ticked] of [
    [["menu-edit"], []],
    [["menu-paragraph"], ["heading-2"]],
    [["mdm-theme"], ["mdm-text-align", "mdm-front-matter", "mdm-theme-1"]],
    [["mdm-text-font"], ["mdm-text-align", "mdm-front-matter", "font-roman"]],
    [["mdm-hyphenation"], ["mdm-text-align", "mdm-front-matter", "mdm-hyphenation-es"]],
  ]) {
    await h.page.keyboard.press("Escape");
    for (const name of press) await pressBar(h.page, name);
    await sleep(150);
    const seen = await heights();
    assert.deepEqual(seen.ticked.slice().sort(), ticked.slice().sort(), press + ": the rows that are ticked");
    assert.deepEqual(seen.heights, [25], press + ": the rows are not one height");
  }
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The menu under a word keeps no room for a scroll bar it will rarely have.
// The room every other panel reserves is for a list long enough to scroll,
// the themes; under a word it was ten pixels of bare panel down the right
// side, the rules between the runs of rows touching the border on the left
// and stopping short of it on the right. And it is as tall as the room
// under the bar lets it be, where every other panel is held to 60% of the
// pane: held to that, the Edit menu scrolled in a pane 494px tall with room
// under it for all of its rows (seen in the real window, 2026-10-13). In a
// pane too short even so the menu scrolls inside itself, down to its last
// row, and the page does not scroll sideways for it.
test("the menu under a word keeps no gutter, takes the room under the bar, and scrolls inside itself past that", { skip }, async () => {
  const h = await open({ text: "Text.\n", scores: 0, bars: true });
  const read = () =>
    h.page.evaluate(() => {
      const panel = document.querySelector("#app .mdm-toolbar__item--open > .mdm-menu");
      const cs = getComputedStyle(panel);
      const border = parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
      const box = panel.getBoundingClientRect();
      const rules = [...panel.querySelectorAll(":scope > .mdm-menu__rule")].map((r) => r.getBoundingClientRect());
      const rows = [...panel.querySelectorAll(":scope > .mdm-menu__item")];
      const last = rows[rows.length - 1].getBoundingClientRect();
      const key = rows[0].querySelector(".mdm-menu__key").getBoundingClientRect();
      return {
        bar: panel.offsetWidth - panel.clientWidth - border,
        rules: rules.map((r) => [Math.round((r.left - box.left) * 10) / 10, Math.round((box.right - r.right) * 10) / 10]),
        scrolls: panel.scrollHeight > panel.clientHeight,
        across: panel.scrollWidth > panel.clientWidth,
        lastInside: last.bottom <= box.bottom && last.top >= box.top,
        tall: Math.round(box.height),
        footInside: box.bottom <= window.innerHeight,
        keyInside: key.right <= box.left + parseFloat(cs.borderLeftWidth) + panel.clientWidth,
        page: document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth,
      };
    });
  await h.page.setViewport({ width: 900, height: 900 });
  await sleep(200);
  await h.page.click('#app button[data-type="menu-edit"]');
  await sleep(150);
  let seen = await read();
  assert.equal(seen.scrolls, false, "at 900px tall the Edit menu scrolls, so the gutter reads nothing");
  assert.equal(seen.bar, 0, "the menu keeps " + seen.bar + "px for a scroll bar it does not have");
  assert.equal(seen.rules.length, 3);
  // A rule runs from one border to the other: 1px in from each edge.
  for (const [left, right] of seen.rules) assert.deepEqual([left, right], [1, 1], "a rule does not run from border to border");
  await h.page.keyboard.press("Escape");

  const whole = seen.tall;
  // A pane 420px tall: 60% of it is 252px and the menu is taller than that,
  // but the room under the bar is enough, and the menu is whole.
  await h.page.setViewport({ width: 900, height: 420 });
  await sleep(250);
  await h.page.click('#app button[data-type="menu-edit"]');
  await sleep(150);
  seen = await read();
  assert.ok(whole > 252 && whole < 420 - 35 - 8, "the Edit menu is " + whole + "px tall, so a pane of 420px reads nothing");
  assert.deepEqual([seen.scrolls, seen.tall, seen.footInside], [false, whole, true], "at 420px tall the Edit menu is not whole");
  await h.page.keyboard.press("Escape");

  // A pane 300px tall, too short for it: the menu ends over the foot of the
  // pane and scrolls.
  await h.page.setViewport({ width: 900, height: 300 });
  await sleep(250);
  await h.page.click('#app button[data-type="menu-edit"]');
  await sleep(150);
  seen = await read();
  assert.equal(seen.scrolls, true, "at 300px tall the Edit menu does not scroll, so this reads nothing");
  assert.equal(seen.footInside, true, "the menu passes the foot of the pane");
  assert.equal(seen.across, false, "the bar took the room of the rows and the menu scrolls sideways");
  assert.equal(seen.keyInside, true, "the bar lies over a key");
  assert.equal(seen.page, 0, "the page scrolls sideways under a menu that scrolls");
  await h.page.$eval("#app .mdm-toolbar__item--open > .mdm-menu", (panel) => {
    panel.scrollTop = panel.scrollHeight;
  });
  await sleep(100);
  assert.equal((await read()).lastInside, true, "the last row of the menu cannot be reached");
  // And with the pane tall again the menu is whole again: nothing of the
  // short one is left on it.
  await h.page.keyboard.press("Escape");
  await h.page.setViewport({ width: 900, height: 900 });
  await sleep(250);
  await h.page.click('#app button[data-type="menu-edit"]');
  await sleep(150);
  seen = await read();
  assert.deepEqual([seen.scrolls, seen.tall], [false, whole], "back in a tall pane the Edit menu is not whole");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A document with one score and prose around it, for the Score menu and the
// score panel to be read over.
const PANEL_DOC = ["# A tune", "", "Some words over it.", "", "```abc", "X:1", "M:4/4", "L:1/4", "K:C", "C D E F | G A B c |]", "```", "", "And under it.", ""].join("\n");

// A submenu of the Score menu holds rows and legends together, and the two
// are laid out as one list: the names in one column, after the room the
// glyphs keep, the keys at one edge, every line one height, and each line as
// tall as a row of any other menu. What tells them apart is the ink: a row
// is written in the ink, a legend in the quiet ink of a key, which is what a
// menu writes what is not to be pressed in (the headers of the export's
// branches, the line under Audio).
test("the rows and the legends of a submenu of the Score menu stand in one column, a legend in the quiet ink", { skip }, async () => {
  for (const side of ["light", "dark"]) {
    const h = await open({ text: PANEL_DOC, scores: 1, seed: { settings: { theme: side } } });
    // With the mode on, so that no row is greyed and the inks are their own.
    await pressBar(h.page, "mdm-score-navigation");
    await sleep(200);
    for (const [sub, lines, legends, drawn] of [
      // The figures, the rest and its legend, the sides, the chord and what
      // takes out, and since 2026-11-16 the dot and the three signs.
      ["score-notes", 16, 2, 15],
      ["score-bars", 2, 0, 2],
      ["score-moves", 11, 6, 0],
    ]) {
      await h.page.keyboard.press("Escape");
      await pressBar(h.page, sub);
      await sleep(150);
      const seen = await h.page.evaluate((sub) => {
        const panel = document.querySelector('#app .mdm-toolbar [data-type="' + sub + '"] + .mdm-menu');
        const css = (el) => getComputedStyle(el);
        const box = (el) => el.getBoundingClientRect();
        const r1 = (n) => Math.round(n * 10) / 10;
        const all = [...panel.querySelectorAll(":scope > .mdm-menu__item, :scope > .mdm-menu__legend")];
        const nameLeft = (row) => {
          const text = Array.from(row.childNodes).find((n) => n.nodeType === 3);
          const range = document.createRange();
          range.selectNodeContents(text);
          return r1(range.getBoundingClientRect().left);
        };
        const keys = all.map((r) => r.querySelector(".mdm-menu__key"));
        const svgs = all.map((r) => r.querySelector(".mdm-menu__icon svg")).filter(Boolean);
        const legends = all.filter((r) => r.classList.contains("mdm-menu__legend"));
        const rows = all.filter((r) => r.classList.contains("mdm-menu__item"));
        return {
          lines: all.length,
          legends: legends.length,
          keyed: keys.filter(Boolean).length,
          names: [...new Set(all.map(nameLeft))],
          keyRights: [...new Set(keys.map((k) => r1(box(panel).right - box(k).right)))],
          heights: [...new Set(all.map((r) => r1(box(r).height)))],
          glyphs: svgs.map((s) => [Math.round(box(s).width), Math.round(box(s).height), css(s).fill]),
          glyphLefts: [...new Set(svgs.map((s) => r1(box(s).left)))],
          legendInk: [...new Set(legends.map((l) => css(l).color))],
          rowInk: [...new Set(rows.map((r) => css(r).color))],
          keyInk: [...new Set(keys.map((k) => css(k).color))],
          keySizes: [...new Set(keys.map((k) => css(k).fontSize))],
          ink: css(document.querySelector("#app .cm-content .cm-line")).color,
          brass: css(document.querySelector('#app button[data-type="outline"]')).color,
          inPane: box(panel).right <= box(document.getElementById("app")).right && box(panel).bottom <= box(document.getElementById("app")).bottom,
        };
      }, sub);
      const where = side + ", " + sub;
      assert.deepEqual([seen.lines, seen.legends, seen.keyed], [lines, legends, lines], where + ": its lines, the legends among them, and every one naming a key");
      assert.equal(seen.names.length, 1, where + ": the names do not start on one line: " + JSON.stringify(seen.names));
      assert.equal(seen.keyRights.length, 1, where + ": the keys do not end at one edge: " + JSON.stringify(seen.keyRights));
      assert.deepEqual(seen.heights, [25], where + ": a line is not as tall as a row of a menu");
      assert.equal(seen.glyphs.length, drawn, where + ": the rows that wear a glyph");
      for (const g of seen.glyphs) assert.deepEqual(g, [15, 15, seen.brass], where + ": a glyph is not the bar's, 15px in the brass");
      if (drawn) assert.equal(seen.glyphLefts.length, 1, where + ": the glyphs are not in one column");
      assert.deepEqual(seen.rowInk, [seen.ink], where + ": a row is not written in the ink");
      assert.deepEqual(seen.keyInk.length, 1, where);
      assert.notEqual(seen.keyInk[0], seen.ink, where + ": the keys are written in the ink of the names");
      assert.deepEqual(seen.keySizes, ["12px"], where);
      if (legends) assert.deepEqual(seen.legendInk, seen.keyInk, where + ": a legend is not in the quiet ink of a key");
      assert.equal(seen.inPane, true, where + ": the submenu passes the pane's edge");
    }
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// ---------- The score panel ----------

// What the score panel is made of, read as it is drawn: where it stands, its
// ground and its rule, the runs it names, its pad, and its rows.
function panelLook(page) {
  return page.evaluate(() => {
    const css = (el) => getComputedStyle(el);
    const box = (el) => el.getBoundingClientRect();
    const r1 = (n) => Math.round(n * 10) / 10;
    const panel = document.querySelector("#app .mdm-score-panel");
    const body = box(document.querySelector("#app .mdm-body"));
    const editor = box(document.querySelector("#app .mdm-editor"));
    const p = box(panel);
    // The face in sight: the one out of sight is laid out too, with no
    // height. The two switches at the head are buttons and no rows, read
    // below (head), and counted with the rows in what is cut.
    const face = panel.querySelector(".mdm-score-panel__face:not(.mdm-score-panel__face--away)");
    const rows = [...face.querySelectorAll(".mdm-menu__item, .mdm-menu__legend")];
    const edge = p.left + panel.clientLeft + panel.clientWidth;
    const nameLeft = (row) => {
      const text = Array.from(row.childNodes).find((n) => n.nodeType === 3);
      const range = document.createRange();
      range.selectNodeContents(text);
      return r1(range.getBoundingClientRect().left);
    };
    const keys = rows.map((r) => r.querySelector(".mdm-menu__key")).filter(Boolean);
    return {
      shown: css(panel).display !== "none",
      // Against the right edge of the row under the bar, the editor to its
      // left, and as tall as the row.
      right: Math.round(body.right - p.right),
      beside: Math.round(p.left - editor.right),
      tall: Math.round(p.height) === Math.round(body.height),
      width: Math.round(p.width),
      editor: Math.round(editor.width),
      ground: css(panel).backgroundColor,
      rule: css(panel).borderLeftColor + " " + css(panel).borderLeftWidth,
      across: panel.scrollWidth > panel.clientWidth,
      scrolls: panel.scrollHeight > panel.clientHeight,
      cut: rows
        .filter((r) => r.scrollWidth > r.clientWidth)
        // A switch of the head by its box alone: its own overflow is its tip,
        // laid out unseen until the pointer comes.
        .concat([...panel.querySelectorAll(".mdm-score-panel__toggle")].filter((b) => box(b).right > edge + 0.5))
        .map((r) => r.getAttribute("data-type")),
      titles: [...face.querySelectorAll(".mdm-score-panel__title")].map((t) => [t.textContent, css(t).fontSize, css(t).fontWeight, css(t).textTransform, css(t).color]),
      pad: [...face.querySelectorAll(".mdm-score-panel__pad")].map((pad) =>
        [...pad.children].map((key) => {
          const svg = key.querySelector("svg");
          const cap = key.querySelector(".mdm-score-panel__cap");
          const k = box(key);
          return {
            name: key.getAttribute("data-type"),
            top: Math.round(k.top),
            w: Math.round(k.width),
            h: Math.round(k.height),
            glyph: [Math.round(box(svg).width), Math.round(box(svg).height), css(svg).fill],
            cap: cap.textContent,
            capUnder: box(cap).top >= box(svg).bottom,
            capInside: box(cap).left >= k.left && box(cap).right <= k.right && box(cap).bottom <= k.bottom,
            capInk: css(cap).color,
            ground: css(key).backgroundColor,
          };
        })
      ),
      names: [...new Set(rows.map(nameLeft))],
      keyRights: [...new Set(keys.map((k) => r1(p.right - box(k).right)))],
      rowHeights: [...new Set(rows.map((r) => r1(box(r).height)))],
      legendInk: [...new Set([...face.querySelectorAll(".mdm-menu__legend")].map((l) => css(l).color))],
      rowInk: css(panel.querySelector(".mdm-menu__item")).color,
      keyInk: css(keys[0]).color,
      brass: css(document.querySelector('#app button[data-type="outline"]')).color,
      caption: panel.querySelector(".mdm-score-panel__caption").textContent,
      // The two switches at its head, and the box of the two words under
      // them with the word of the face in sight.
      head: [...panel.querySelectorAll(".mdm-score-panel__head > .mdm-score-panel__toggle")].map((b) => {
        const svg = b.querySelector("svg");
        const cs = css(b);
        return {
          name: b.getAttribute("data-type"),
          tip: b.getAttribute("aria-label"),
          words: b.textContent,
          pressed: b.getAttribute("aria-pressed"),
          top: Math.round(box(b).top),
          left: r1(box(b).left),
          right: r1(box(b).right),
          size: [Math.round(box(b).width), Math.round(box(b).height)],
          glyph: [Math.round(box(svg).width), Math.round(box(svg).height), css(svg).fill],
          ground: cs.backgroundColor,
          ink: cs.color,
        };
      }),
      words: [r1(box(panel.querySelector(".mdm-score-panel__switch")).left), r1(box(panel.querySelector(".mdm-score-panel__switch")).right)],
      word: [css(panel.querySelector(".mdm-score-panel__tab.mdm-btn--on")).backgroundColor, css(panel.querySelector(".mdm-score-panel__tab.mdm-btn--on")).color],
    };
  });
}

// The score panel is the twin of the outline: down the other edge of the
// editor, on the outline's ground and behind the outline's rule, and hidden
// until it is asked for under the score mode, which is where it is read
// here. It is as wide as its widest row, so no name and no
// key is cut, and takes that width from the text, whose column moves over.
// Its runs are named as the outline is named. The figures are a pad: seven
// keys in a row and three under them, each the glyph of the bar's size in
// the brass over the key that does the same, written in the quiet ink of a
// key. Under the pad the rows of the Score menu that are commands stand as
// they do there: the names in one column, the keys at one edge, every line
// one height. That is the Buttons face, the one the panel comes up on; the
// legends of the menu are on its Keys face (the next test).
test("the score panel stands down the right edge on the outline's ground, its figures a pad of keys and its rows the menu's", { skip }, async () => {
  for (const side of ["light", "dark"]) {
    const h = await open({ text: PANEL_DOC, scores: 1, seed: { settings: { theme: side } } });
    await h.page.setViewport({ width: 1200, height: 900 });
    await sleep(250);
    // The mode on, and the pointer back on the bar.
    await pressBar(h.page, "mdm-score-navigation");
    await h.page.mouse.move(600, 12);
    await sleep(250);
    const hidden = await panelLook(h.page);
    assert.equal(hidden.shown, false, side + ": the panel is up before it is asked for");
    assert.equal(hidden.width, 0, side);
    const column = () => h.page.$eval("#app .cm-content", (c) => [Math.round(c.getBoundingClientRect().left), Math.round(c.getBoundingClientRect().width)]);
    const before = await column();

    await postSettings(h.page, { theme: side, scorePanel: "shown", outline: "shown" });
    await sleep(300);
    const seen = await panelLook(h.page);
    assert.equal(seen.shown, true, side + ": the setting did not bring the panel up under the mode");
    assert.deepEqual([seen.right, seen.beside, seen.tall], [0, 0, true], side + ": the panel is not down the right edge, beside the editor");
    // The outline's ground and rule, which is open at the other edge.
    const outline = await h.page.$eval("#app .mdm-outline", (el) => {
      const cs = getComputedStyle(el);
      return { ground: cs.backgroundColor, rule: cs.borderRightColor + " " + cs.borderRightWidth };
    });
    assert.deepEqual([seen.ground, seen.rule], [outline.ground, outline.rule], side + ": the panel is not on the outline's ground, behind its rule");
    const named = await h.page.$eval("#app .mdm-outline__title", (t) => {
      const cs = getComputedStyle(t);
      return [cs.fontSize, cs.fontWeight, cs.textTransform, cs.color];
    });
    assert.deepEqual(seen.titles, ["Notes", "Bars", "Selection"].map((t) => [t].concat(named)), side + ": the runs are not named as the outline is");
    // Nothing cut, and nothing to scroll to sideways.
    assert.deepEqual([seen.cut, seen.across], [[], false], side + ": a row of the panel is cut");
    await postSettings(h.page, { theme: side, scorePanel: "shown" });
    await sleep(300);
    const after = await column();
    const alone = await panelLook(h.page);
    assert.ok(alone.width > 200 && alone.width < 320, side + ": the panel is " + alone.width + "px wide");
    // The column moves over by half of what the panel took, less half of
    // what it gives up of its own width where what is left is narrower than
    // it was: it is centred in what is left. On this page a panel of 287px
    // (since the line Rest to the left/right, 2026-10-14) leaves the column
    // 7px narrower, where one of 271 left it whole (measured, at 1280px
    // neither narrows it). The narrowing is held to that: else a column that
    // kept its left edge and gave up the panel's whole width would pass for
    // a centred one (found by the second reading of the test, 2026-10-14).
    const narrowed = before[1] - after[1];
    assert.ok(narrowed >= 0 && narrowed <= 8, side + ": the column is " + narrowed + "px narrower with the panel, where 7 were measured");
    assert.ok(Math.abs(before[0] - after[0] - (alone.width - narrowed) / 2) <= 1, side + ": the column moved " + (before[0] - after[0]) + "px over for a panel of " + alone.width + ", " + narrowed + "px narrower");

    // The pad.
    assert.deepEqual(
      alone.pad.map((run) => run.map((k) => k.name)),
      [
        ["score-note-1", "score-note-2", "score-note-3", "score-note-4", "score-note-5", "score-note-6", "score-note-7"],
        ["score-rest", "score-chord", "score-take-out"],
        ["score-dot", "score-sharp", "score-flat", "score-natural"],
        ["score-tie-before", "score-tie-after"],
      ],
      side + ": the pad"
    );
    assert.deepEqual(alone.pad.flat().map((k) => k.cap), ["1", "2", "3", "4", "5", "6", "7", "0", "Enter", "Delete", ".", "Shift+\u2191", "Shift+\u2193", "Shift+\u2191+\u2193", "Ctrl+L", "Alt+L"], side + ": the keys under the glyphs");
    for (const run of alone.pad) assert.equal(new Set(run.map((k) => k.top)).size, 1, side + ": a run of the pad is not one row");
    assert.ok(alone.pad[1][0].top > alone.pad[0][0].top, side + ": the rest is not under the figures");
    assert.ok(alone.pad[2][0].top > alone.pad[1][0].top, side + ": the dot is not under the rest");
    assert.ok(alone.pad[3][0].top > alone.pad[2][0].top, side + ": the ties are not under the dot");
    for (const k of alone.pad.flat()) {
      assert.deepEqual(k.glyph, [15, 15, alone.brass], side + ": " + k.name + " is not a glyph of the bar's, 15px in the brass");
      assert.ok(k.w >= 30 && k.h === 42, side + ": " + k.name + " is " + k.w + " by " + k.h);
      assert.ok(k.capUnder && k.capInside, side + ": the key of " + k.name + " is not under its glyph, inside its button");
      assert.equal(k.capInk, alone.keyInk, side + ": the key of " + k.name + " is not in the ink of a key");
    }
    // The rows.
    assert.equal(alone.names.length, 1, side + ": the names do not start on one line: " + JSON.stringify(alone.names));
    assert.equal(alone.keyRights.length, 1, side + ": the keys do not end at one edge: " + JSON.stringify(alone.keyRights));
    assert.deepEqual(alone.rowHeights, [25], side + ": the rows are not one height");
    // The legends of the menu are not on this face: they are a help and no
    // buttons (the owner, 2026-10-13), and they stand on the Keys face with
    // every key there is.
    assert.deepEqual(alone.legendInk, [], side + ": the Buttons face holds a legend");
    // The head: the two switches that bring the panel, Score navigation at
    // its left edge and Side panel at its right, on one line, each a button
    // of the bar with its glyph alone, 15px in the brass, lit as the word of
    // the face in sight under them, and its name in the bar's tip (the
    // owner's pick of 2026-10-15, variant 2 of design-score-panel-rest.html,
    // with "solo con los iconos. El cartel con el texto debe salir cuando se
    // le posa el cursor encima").
    assert.deepEqual(
      alone.head.map((b) => [b.name, b.tip, b.words, b.pressed]),
      [
        ["mdm-score-navigation", "Score navigation", "", "true"],
        ["mdm-score-panel", "Side panel", "", "true"],
      ],
      side + ": the head of the panel"
    );
    assert.equal(new Set(alone.head.map((b) => b.top)).size, 1, side + ": the two switches are not on one line");
    assert.deepEqual([alone.head[0].left, alone.head[1].right], alone.words, side + ": the switches do not stand at the edges of the words under them");
    for (const b of alone.head) {
      assert.deepEqual(b.glyph, [15, 15, alone.brass], side + ": " + b.name + " at the head is not a glyph of the bar's, 15px in the brass");
      assert.deepEqual(b.size, [28, 28], side + ": " + b.name + " at the head is not a button of the bar's size");
      assert.deepEqual([b.ground, b.ink], alone.word, side + ": " + b.name + " at the head is not lit as the word of the face in sight");
    }
    // Each switch's tip: its name, up under the pointer after the bar's
    // pause, under the switch and whole inside the panel, which cuts what
    // hangs past its edges: from the left switch's left edge, to the right
    // switch's right edge (a tip centred under a switch at an edge hung
    // half past it).
    for (const b of alone.head) {
      await h.page.hover('#app .mdm-score-panel [data-type="' + b.name + '"]');
      await sleep(450);
      const tip = await h.page.evaluate((name) => {
        const el = document.querySelector('#app .mdm-score-panel [data-type="' + name + '"]');
        const panel = el.closest(".mdm-score-panel");
        const cs = getComputedStyle(el, "::after");
        const r = el.getBoundingClientRect();
        const p = panel.getBoundingClientRect();
        // Where it is drawn: its place moved by its transform, which is what
        // centres a tip of the bar under its button (found by a second
        // reading of the test: read without it, a tip centred under the left
        // switch passed for one that stays inside the panel).
        const m = new DOMMatrixReadOnly(cs.transform);
        const left = r.left + parseFloat(cs.left) + m.m41;
        return {
          says: cs.content,
          opacity: cs.opacity,
          left,
          right: left + parseFloat(cs.width) + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight),
          top: r.top + parseFloat(cs.top) + m.m42,
          under: r.bottom,
          inner: [p.left + panel.clientLeft, p.left + panel.clientLeft + panel.clientWidth],
        };
      }, b.name);
      assert.deepEqual([tip.says, tip.opacity], ['"' + b.tip + '"', "1"], side + ": the tip of " + b.name + " is not up with its name");
      assert.ok(tip.left >= tip.inner[0] - 0.5 && tip.right <= tip.inner[1] + 0.5, side + ": the tip of " + b.name + " hangs past the panel's edge: " + JSON.stringify(tip));
      assert.ok(Math.abs(tip.top - tip.under - 6) <= 0.5, side + ": the tip of " + b.name + " is not 6px under its switch, as the bar's are: " + JSON.stringify(tip));
    }
    // And none while a menu of the bar is open, as the bar's own tips: a
    // menu or a submenu may stand over the panel, and a tip would be drawn
    // over it (found by a second reading of the code).
    await h.page.mouse.move(600, 12);
    await pressBar(h.page, "score-notes");
    await sleep(150);
    await h.page.hover('#app .mdm-score-panel [data-type="mdm-score-navigation"]');
    await sleep(450);
    assert.equal(
      await h.page.$eval('#app .mdm-score-panel [data-type="mdm-score-navigation"]', (el) => getComputedStyle(el, "::after").display),
      "none",
      side + ": a tip of the panel's head is up while a menu of the bar is open"
    );
    await h.page.keyboard.press("Escape");
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// The two rests of the score mode wear abcjs's own outlines, the rests the
// score draws: Rest (0) the quarter rest and Rest of given length
// (Shift+1…7) the eighth rest, the owner's picks of 2026-10-15 (A and B of
// design-score-panel-rest.html; the half rest on its line that Rest wore
// read as a hat at 16px). Read wherever each is drawn, the pad, the Keys
// face and the Score menu, against the outlines of the bundle the page
// plays from: the same commands, each length the bundle's times one scale.
test("Rest wears abcjs's quarter rest and Rest of given length its eighth rest, wherever each is drawn", { skip }, async () => {
  const bundle = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "vscode-mdm", "media", "vendor", "abcjs", "abcjs-basic-min.js"), "utf8");
  const outline = (name) => {
    const at = bundle.indexOf('"' + name + '":{d:');
    const end = bundle.indexOf("]],w:", at);
    return JSON.parse(bundle.slice(at + name.length + 6, end + 2).replace(/(?<![0-9])\./g, "0."));
  };
  // Whether a path's `d` is that outline at one scale, moved: its commands
  // in order, the first move anywhere, every other length the outline's
  // times the scale to the thousandth the glyph is written to.
  const differs = (d, cmds) => {
    const segs = [...d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)].map((m) => [m[1], (m[2].match(/-?\d*\.?\d+/g) || []).map(Number)]);
    if (segs.map((s) => s[0]).join("") !== cmds.map((c) => c[0]).join("")) return "its commands are not the outline's";
    let ours = 0;
    let theirs = 0;
    segs.forEach((s, i) => {
      if (s[0] === "M") return;
      s[1].forEach((v, j) => {
        ours += Math.abs(v);
        theirs += Math.abs(cmds[i][j + 1]);
      });
    });
    const k = ours / theirs;
    for (let i = 0; i < segs.length; i++) {
      if (segs[i][0] === "M") continue;
      for (let j = 0; j < segs[i][1].length; j++) {
        if (Math.abs(segs[i][1][j] - k * cmds[i][j + 1]) > 0.003) return "its segment " + i + " is not the outline's at " + k.toFixed(3);
      }
    }
    return null;
  };
  const QUARTER = outline("rests.quarter");
  const EIGHTH = outline("rests.8th");
  assert.ok(QUARTER.length > 20 && EIGHTH.length > 10, "the bundle's rests were not found");
  const h = await open({ text: PANEL_DOC, scores: 1, seed: { settings: { scorePanel: "shown" } } });
  await pressBar(h.page, "mdm-score-navigation");
  await sleep(200);
  const drawn = await h.page.evaluate(() => {
    const d = (sel) => [...document.querySelectorAll(sel)].map((p) => p.getAttribute("d"));
    return {
      rest: d('#app .mdm-score-panel [data-type="score-rest"] svg path, #app .mdm-score-panel [data-line="score-rest"] .mdm-menu__icon svg path, #app .mdm-toolbar [data-type="score-rest"] .mdm-menu__icon svg path'),
      given: d('#app .mdm-score-panel [data-line="score-keys-rest"] .mdm-menu__icon svg path, #app .mdm-toolbar [data-type="score-keys-rest"] .mdm-menu__icon svg path'),
    };
  });
  // The pad's key, the Keys face's line and the menu's row of each.
  assert.deepEqual([drawn.rest.length, drawn.given.length], [3, 2], "a rest is not drawn where it should be, or is drawn as more than one path");
  drawn.rest.forEach((d, i) => assert.equal(differs(d, QUARTER), null, "Rest, the " + ["pad", "Keys face", "menu"][i] + "'s: not the quarter rest"));
  drawn.given.forEach((d, i) => assert.equal(differs(d, EIGHTH), null, "Rest of given length, the " + ["Keys face", "menu"][i] + "'s: not the eighth rest"));
  assert.deepEqual(h.errors, []);
  await h.close();
});

// Sharp, Flat and Natural wear abcjs's own outlines, the signs the score
// draws, as Rest wears its quarter rest; and at the scale of that quarter
// rest, all three, so the four glyphs of the run share one weight (my
// choice of 2026-11-16, with the round). Dot wears the quarter note's glyph
// with a dot past its stem. Read wherever each is drawn: the pad, the Keys
// face and the Score menu.
test("Sharp, Flat and Natural wear abcjs's accidentals at the scale of Rest's quarter rest, and Dot the quarter note with its dot, wherever each is drawn", { skip }, async () => {
  const bundle = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "vscode-mdm", "media", "vendor", "abcjs", "abcjs-basic-min.js"), "utf8");
  const outline = (name) => {
    const at = bundle.indexOf('"' + name + '":{d:');
    const end = bundle.indexOf("]],w:", at);
    return JSON.parse(bundle.slice(at + name.length + 6, end + 2).replace(/(?<![0-9])\./g, "0."));
  };
  // The scale a path's `d` is the outline at, or why it is not the outline
  // at one scale: its commands in order, the first move anywhere, every
  // other length the outline's times that scale to the thousandth.
  const scaleOf = (d, cmds) => {
    const segs = [...d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)].map((m) => [m[1], (m[2].match(/-?\d*\.?\d+/g) || []).map(Number)]);
    if (segs.map((s) => s[0]).join("") !== cmds.map((c) => c[0]).join("")) return "its commands are not the outline's";
    let ours = 0;
    let theirs = 0;
    segs.forEach((s, i) => {
      if (s[0] === "M") return;
      s[1].forEach((v, j) => {
        ours += Math.abs(v);
        theirs += Math.abs(cmds[i][j + 1]);
      });
    });
    const k = ours / theirs;
    for (let i = 0; i < segs.length; i++) {
      if (segs[i][0] === "M") continue;
      for (let j = 0; j < segs[i][1].length; j++) {
        if (Math.abs(segs[i][1][j] - k * cmds[i][j + 1]) > 0.003) return "its segment " + i + " is not the outline's at " + k.toFixed(3);
      }
    }
    return k;
  };
  const h = await open({ text: PANEL_DOC, scores: 1, seed: { settings: { scorePanel: "shown" } } });
  await pressBar(h.page, "mdm-score-navigation");
  await sleep(200);
  const drawn = await h.page.evaluate(() => {
    const d = (name) =>
      [
        `#app .mdm-score-panel [data-type="${name}"] svg`,
        `#app .mdm-score-panel [data-line="${name}"] .mdm-menu__icon svg`,
        `#app .mdm-toolbar [data-type="${name}"] .mdm-menu__icon svg`,
      ].map((sel) => {
        const svg = document.querySelector(sel);
        return svg ? [...svg.children].map((c) => c.outerHTML) : null;
      });
    return { rest: d("score-rest"), sharp: d("score-sharp"), flat: d("score-flat"), natural: d("score-natural"), dot: d("score-dot"), quarter: d("score-note-3") };
  });
  const quarter = scaleOf(/d="([^"]+)"/.exec(drawn.rest[0][0])[1], outline("rests.quarter"));
  assert.equal(typeof quarter, "number", "Rest is not the quarter rest: " + quarter);
  for (const [name, glyph] of [
    ["sharp", "accidentals.sharp"],
    ["flat", "accidentals.flat"],
    ["natural", "accidentals.nat"],
  ]) {
    drawn[name].forEach((paths, i) => {
      const where = ["pad", "Keys face", "menu"][i];
      assert.ok(paths && paths.length === 1, name + ", the " + where + "'s: not one path");
      const k = scaleOf(/d="([^"]+)"/.exec(paths[0])[1], outline(glyph));
      assert.equal(typeof k, "number", name + ", the " + where + "'s: " + k);
      assert.ok(Math.abs(k - quarter) < 0.002, name + ", the " + where + "'s, is at " + k.toFixed(4) + " where Rest's quarter rest is at " + quarter.toFixed(4));
    });
  }
  // The dot: the quarter note's glyph, the very one, and a circle after it.
  drawn.dot.forEach((parts, i) => {
    const where = ["pad", "Keys face", "menu"][i];
    assert.ok(parts, "Dot is not drawn on the " + where);
    assert.deepEqual(parts.slice(0, -1), drawn.quarter[2], "Dot, the " + where + "'s, is not the quarter note's glyph");
    assert.match(parts[parts.length - 1], /^<circle /, "Dot, the " + where + "'s, has no dot");
  });
  assert.deepEqual(h.errors, []);
  await h.close();
});

// What a face of the score panel is made of, read as it is drawn: the face
// in sight, with every line of it (a row or a legend), where its name starts, where its key ends, its height,
// its ink and its key's ink, its glyph, the names over its runs, and the two
// words that choose the face.
function faceLook(page) {
  return page.evaluate(() => {
    const css = (el) => getComputedStyle(el);
    const box = (el) => el.getBoundingClientRect();
    const r1 = (n) => Math.round(n * 10) / 10;
    const panel = document.querySelector("#app .mdm-score-panel");
    const face = panel.querySelector(".mdm-score-panel__face:not(.mdm-score-panel__face--away)");
    const lines = [...face.querySelectorAll(".mdm-menu__item, .mdm-menu__legend")];
    const nameLeft = (row) => {
      const text = Array.from(row.childNodes).find((n) => n.nodeType === 3);
      const range = document.createRange();
      range.selectNodeContents(text);
      return r1(range.getBoundingClientRect().left);
    };
    const keys = lines.map((r) => r.querySelector(".mdm-menu__key")).filter(Boolean);
    const svgs = lines.map((r) => r.querySelector(".mdm-menu__icon svg")).filter(Boolean);
    const p = box(panel);
    return {
      face: face.getAttribute("data-face"),
      lines: lines.length,
      legends: face.querySelectorAll(".mdm-menu__legend").length,
      names: [...new Set(lines.map(nameLeft))],
      keyRights: [...new Set(keys.map((k) => r1(p.right - box(k).right)))],
      heights: [...new Set(lines.map((r) => r1(box(r).height)))],
      inks: [...new Set(lines.map((r) => css(r).color))],
      keyInks: [...new Set(keys.map((k) => css(k).color))],
      keySizes: [...new Set(keys.map((k) => css(k).fontSize))],
      glyphs: [...new Set(svgs.map((s) => [Math.round(box(s).width), Math.round(box(s).height), css(s).fill].join(" ")))],
      glyphLefts: [...new Set(svgs.map((s) => r1(box(s).left)))],
      titles: [...face.querySelectorAll(".mdm-score-panel__title")].map((t) => [t.textContent, css(t).fontSize, css(t).fontWeight, css(t).textTransform, css(t).color]),
      words: [...panel.querySelectorAll(".mdm-score-panel__tab")].map((w) => ({ says: w.textContent, ink: css(w).color, ground: css(w).backgroundColor, font: css(w).fontWeight + " " + css(w).fontSize })),
      ink: css(document.querySelector("#app .cm-content .cm-line")).color,
      brass: css(document.querySelector('#app button[data-type="outline"]')).color,
      scrolls: panel.scrollHeight > panel.clientHeight,
    };
  });
}

// The Keys face is written as the Buttons face is, which is the owner's ask
// of 2026-10-14 ("en buttons aparece text y shortcut al lado, y en keys
// shortcut y luego texto y además el shortcut diferente"): the names in the
// one column after the room of a glyph, the keys at the one edge in the
// quiet ink of a key and at its size, every line a row's height, and a row's
// glyph where the line is a row, in the brass at the bar's size and in the
// glyphs' column; and its runs named as the outline names its own. But every
// line in the ink of a row, a legend among them, since none on that face is
// pressed and none has to be told from a row by being quieter. The two words
// over the faces are in the brass and in the weight of the bar's words, the
// one of the face in sight on the disc a held state wears and the other
// bare, on either face. In a short pane the Keys face scrolls inside the
// panel down to its last line, and the page does not.
test("the Keys face of the score panel is written as its Buttons face is, every line in the ink of a row, and the word of the face in sight is on the disc", { skip }, async () => {
  for (const side of ["light", "dark"]) {
    const h = await open({ text: PANEL_DOC, scores: 1, seed: { settings: { theme: side, scorePanel: "shown" } } });
    await h.page.setViewport({ width: 1200, height: 1100 });
    await sleep(250);
    await pressBar(h.page, "mdm-score-navigation");
    await h.page.mouse.move(600, 12);
    await sleep(250);
    const buttons = await faceLook(h.page);
    await postSettings(h.page, { theme: side, scorePanel: "shown", scorePanelFace: "keys" });
    await sleep(300);
    const keys = await faceLook(h.page);
    const where = side;
    assert.deepEqual([buttons.face, keys.face], ["buttons", "keys"], where + ": the setting did not change the face");
    assert.ok(keys.legends > 20 && buttons.legends === 0, where + ": the lines of the Keys face are not legends, or the Buttons face holds one: " + [keys.legends, buttons.legends]);
    // One column of names and one edge of keys, the Buttons face's.
    assert.equal(keys.names.length, 1, where + ": the names of the Keys face do not start on one line: " + JSON.stringify(keys.names));
    assert.deepEqual(keys.names, buttons.names, where + ": the names of the two faces do not start on one line");
    assert.equal(keys.keyRights.length, 1, where + ": the keys of the Keys face do not end at one edge: " + JSON.stringify(keys.keyRights));
    assert.deepEqual(keys.keyRights, buttons.keyRights, where + ": the keys of the two faces do not end at one edge");
    assert.deepEqual([keys.heights, buttons.heights], [[25], [25]], where + ": a line is not as tall as a row of a menu");
    // Every line in the ink of a row, the keys in the quiet ink of a key, on
    // both faces.
    assert.deepEqual(keys.inks, [keys.ink], where + ": a line of the Keys face is not in the ink of a row");
    assert.deepEqual(buttons.inks, [buttons.ink], where);
    assert.deepEqual(keys.keyInks, buttons.keyInks, where + ": the keys of the two faces are not in one ink");
    assert.equal(keys.keyInks.length, 1, where);
    assert.notEqual(keys.keyInks[0], keys.ink, where + ": the keys are written in the ink of the names");
    assert.deepEqual(keys.keySizes, ["12px"], where);
    // The glyphs: the bar's, in the brass, in the one column of either face.
    assert.deepEqual(keys.glyphs, ["15 15 " + keys.brass], where + ": a glyph of the Keys face is not the bar's, 15px in the brass");
    assert.deepEqual(keys.glyphLefts, buttons.glyphLefts, where + ": the glyphs of the two faces are not in one column");
    // The runs, named as the outline names its own.
    const named = await h.page.$eval("#app .mdm-outline__title", (t) => {
      const cs = getComputedStyle(t);
      return [cs.fontSize, cs.fontWeight, cs.textTransform, cs.color];
    });
    assert.deepEqual(keys.titles, ["Notes", "Bars", "Move", "Selection"].map((t) => [t].concat(named)), where + ": the runs of the Keys face are not named as the outline is");
    // The two words.
    const disc = await h.page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.background = "color-mix(in srgb, var(--mdm-play-accent) 22%, transparent)";
      document.querySelector("#app .mdm-score-panel").appendChild(probe);
      const want = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return want;
    });
    const words = (on) => ["Buttons", "Keys"].map((says) => ({ says, ink: keys.brass, ground: says === on ? disc : "rgba(0, 0, 0, 0)", font: "600 12px" }));
    assert.deepEqual(buttons.words, words("Buttons"), where + ": the words over the Buttons face");
    assert.deepEqual(keys.words, words("Keys"), where + ": the words over the Keys face");
    // Short: the Keys face scrolls inside the panel, down to its last line.
    await h.page.setViewport({ width: 1100, height: 420 });
    await sleep(300);
    assert.equal((await faceLook(h.page)).scrolls, true, where + ": at 420px tall the Keys face does not scroll inside the panel");
    const reached = await h.page.$eval("#app .mdm-score-panel", (panel) => {
      panel.scrollTop = panel.scrollHeight;
      const last = panel.querySelector('[data-line="score-keys-redo"]').getBoundingClientRect();
      const box = panel.getBoundingClientRect();
      return last.bottom <= box.bottom && last.top >= box.top;
    });
    assert.equal(reached, true, where + ": the last line of the Keys face cannot be reached");
    assert.equal(await h.page.evaluate(() => document.scrollingElement.scrollHeight - document.scrollingElement.clientHeight), 0, where + ": the page scrolls under the Keys face");
    assert.deepEqual(h.errors, []);
    await h.close();
  }
});

// The panel waits for the mode. Asked for, it stays out of sight while the
// mode is off, and its row in the Score menu is ticked all the same: that is
// how the row says what the mode will bring (the owner's rule of 2026-10-13;
// SM113 in webview-score-mode.test.js holds the rule case by case). With the
// mode on it is up and awake, every key on it the mode's: the figure in use
// stands on the disc a button of the bar wears while it holds a state, and
// the line under the pad names the key under the pointer, as the panel of the
// music symbols names its cells. The switch at its head is the way out, and
// the panel goes with the mode it turns off.
test("the score panel waits for the mode, then lights the figure in use and names the key under the pointer, and goes with the mode", { skip }, async () => {
  const h = await open({ text: PANEL_DOC, scores: 1, seed: { settings: { theme: "light", scorePanel: "shown" } } });
  const state = async (names) => {
    const out = {};
    for (const name of names) {
      const s = await panelState(h.page, name);
      out[name] = (s.off ? "off" : "live") + (s.on ? " on" : "");
    }
    return out;
  };
  const up = async () => {
    const look = await panelLook(h.page);
    return [look.shown, look.width > 0];
  };
  const asked = async () => (await barState(h.page, "mdm-score-panel")).on;
  assert.deepEqual(await up(), [false, false], "the panel is up out of the mode");
  assert.equal(await asked(), true, "the row is not ticked while the panel waits for the mode");

  // The mode, by its row of the Score menu, and the pointer back on the bar.
  await pressBar(h.page, "mdm-score-navigation");
  await h.page.mouse.move(600, 12);
  await sleep(250);
  assert.equal(await h.page.evaluate(() => document.getElementById("app").classList.contains("mdm--score-mode")), true);
  assert.deepEqual(await up(), [true, true], "the mode did not bring up the panel that was asked for");
  // The fixture counts in quarters and the cursor starts on a quarter: the
  // quarter is the figure in use. Nothing is greyed.
  const NAMES = ["mdm-score-navigation", "score-note-3", "score-rest", "score-bar-after", "score-copy", "score-play", "mdm-follow"];
  assert.deepEqual(await state(NAMES), {
    "mdm-score-navigation": "live on",
    "score-note-3": "live on",
    "score-rest": "live",
    "score-bar-after": "live",
    "score-copy": "live",
    "score-play": "live",
    "mdm-follow": "live on",
  });
  // The disc is the bar's: the 22% of the brass, on the quarter and on no
  // other key.
  const grounds = (await panelLook(h.page)).pad.flat().map((k) => [k.name, k.ground]);
  const disc = await h.page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.background = "color-mix(in srgb, var(--mdm-play-accent) 22%, transparent)";
    document.querySelector("#app .mdm-score-panel").appendChild(probe);
    const want = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return want;
  });
  assert.deepEqual(
    grounds,
    grounds.map(([name]) => [name, name === "score-note-3" ? disc : "rgba(0, 0, 0, 0)"]),
    "the figure in use is not the one key on the disc"
  );
  // The caption: the key under the pointer, and blank when it leaves the pad.
  await h.page.hover('#app .mdm-score-panel [data-type="score-chord"]');
  await sleep(80);
  assert.equal((await panelLook(h.page)).caption, "A note more in the chord");
  await h.page.hover('#app .mdm-score-panel [data-type="score-note-6"]');
  await sleep(80);
  assert.equal((await panelLook(h.page)).caption, "32nd note");
  await h.page.hover('#app .mdm-score-panel [data-type="score-copy"]');
  await sleep(80);
  assert.equal((await panelLook(h.page)).caption, "\u00a0", "the caption kept a name with the pointer gone from the pad");
  // The focus names a key as the pointer does, for whoever walks the pad
  // with the keyboard.
  await h.page.focus('#app .mdm-score-panel [data-type="score-rest"]');
  await sleep(60);
  assert.equal((await panelLook(h.page)).caption, "Rest", "a key of the pad with the focus is not named");
  // Off from the switch at its head: the panel goes with the mode, and its
  // row keeps the tick, the panel being asked for still.
  await pressPanel(h.page, "mdm-score-navigation");
  await sleep(250);
  assert.equal(await h.page.evaluate(() => document.getElementById("app").classList.contains("mdm--score-mode")), false, "the switch at the head of the panel did not turn the mode off");
  assert.deepEqual(await up(), [false, false], "the panel stayed up with the mode off");
  assert.equal(await asked(), true, "the row lost its tick with the mode");
  // And asleep where nobody sees it: what the mode's keys do is greyed, on
  // the pad and in the rows, the keys being the text's again.
  assert.deepEqual(await state(["mdm-score-navigation", "score-note-3", "score-copy"]), { "mdm-score-navigation": "live", "score-note-3": "off", "score-copy": "off" });
  assert.deepEqual(h.errors, []);
  await h.close();
});

// The panel takes its width from the row under the bar, and what gives way
// for it is the outline, down to the outline's own least width: the editor
// keeps the 200px the outline has always left it, between the two. So the
// outline is fitted again as the panel comes up, with the mode or with its
// setting under the mode, and has its width back as the panel goes; its grip
// stops where the editor's column begins. In a pane too narrow for the panel
// and that column the panel is the one cut; in one too short for it, it
// scrolls inside itself down to its last row, and the page does not.
test("the score panel scrolls inside itself in a short pane, and leaves the editor its column in a narrow one", { skip }, async () => {
  // Opened with the outline left wide and the panel asked for, in a pane
  // with no room for the two: out of the mode the panel takes nothing, and
  // the outline is as wide as it was left.
  const WITH = { theme: "light", outline: "shown", outlineWidth: 500, scorePanel: "shown" };
  const h = await open({ text: PANEL_DOC, scores: 1, seed: { settings: WITH } });
  const widths = () =>
    h.page.evaluate(() => {
      const w = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().width);
      return { outline: w("#app .mdm-outline"), editor: w("#app .mdm-editor"), panel: w("#app .mdm-score-panel"), page: document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth };
    });
  // A pixel of slack where the outline is measured: its box carries its
  // border, the width it is given does not.
  const near = (a, b) => Math.abs(a - b) <= 1;
  await h.page.setViewport({ width: 900, height: 900 });
  await sleep(300);
  let seen = await widths();
  assert.ok(near(seen.outline, 500) && seen.panel === 0, "out of the mode the outline is not as wide as it was left: " + JSON.stringify(seen));

  // The mode brings the panel up, and the outline gives way in the same
  // breath.
  await pressBar(h.page, "mdm-score-navigation");
  await h.page.mouse.move(600, 12);
  await sleep(300);
  seen = await widths();
  const full = seen.panel;
  assert.ok(full > 200 && full < 320, "the mode did not bring the panel up: " + JSON.stringify(seen));
  assert.ok(near(seen.outline, 900 - 200 - full), "the outline was not fitted to what the panel leaves: " + JSON.stringify(seen));
  assert.ok(near(seen.editor, 200), "the editor does not keep its column between the two panels: " + JSON.stringify(seen));
  assert.deepEqual(await setSettingPosts(h.page), [], "the fit was written back as if the user had asked for it");

  // The same as the panel's setting comes back under the mode: not asked
  // for, the outline has its width, and asked for again it gives way.
  await postSettings(h.page, Object.assign({}, WITH, { scorePanel: "hidden" }));
  await sleep(300);
  seen = await widths();
  assert.ok(near(seen.outline, 500) && seen.panel === 0, "the panel no longer asked for, the outline did not have its width back: " + JSON.stringify(seen));
  await postSettings(h.page, WITH);
  await sleep(300);
  seen = await widths();
  assert.ok(near(seen.outline, 900 - 200 - full) && seen.panel === full, "the panel asked for again, the outline was not fitted to it: " + JSON.stringify(seen));

  // The grip of the outline, dragged as far as the pointer goes: it stops
  // where the editor's column begins, and the panel is not touched.
  const edge = await h.page.$eval("#app .mdm-outline", (el) => el.getBoundingClientRect().right);
  await h.page.mouse.move(edge, 400);
  await h.page.mouse.down();
  await h.page.mouse.move(890, 400, { steps: 8 });
  seen = await widths();
  await h.page.mouse.up();
  await sleep(150);
  assert.ok(near(seen.editor, 200) && seen.panel === full, "dragged far, the grip took the editor's column or the panel's: " + JSON.stringify(seen));
  // (The drop wrote the width it reached as the setting, as any drag does.)
  assert.deepEqual((await setSettingPosts(h.page)).map((p) => p.key), ["outlineWidth"]);

  // With room for all three the outline is as wide as it was left.
  await postSettings(h.page, WITH);
  await h.page.setViewport({ width: 1400, height: 900 });
  await sleep(300);
  seen = await widths();
  assert.ok(near(seen.outline, 500) && seen.panel === full && seen.page === 0, "with room for all three: " + JSON.stringify(seen));

  // The outline shut, and a pane too narrow for the panel and the column:
  // the panel is cut to what the column leaves.
  await postSettings(h.page, { theme: "light", scorePanel: "shown" });
  await h.page.setViewport({ width: 380, height: 900 });
  await sleep(300);
  seen = await widths();
  assert.deepEqual([seen.editor, seen.panel, seen.page], [200, 180, 0], "at 380px the editor does not keep its 200px beside the panel");
  // Cut, and not given a bar across to reach the rest by.
  assert.equal(await h.page.$eval("#app .mdm-score-panel", (panel) => getComputedStyle(panel).overflowX), "hidden", "the panel scrolls sideways in a narrow pane");

  // Short: it scrolls inside itself.
  await h.page.setViewport({ width: 1100, height: 320 });
  await sleep(300);
  const short = await panelLook(h.page);
  assert.deepEqual([short.scrolls, short.across, short.tall], [true, false, true], "at 320px tall the panel does not scroll inside itself");
  assert.equal(
    await h.page.evaluate(() => document.scrollingElement.scrollHeight - document.scrollingElement.clientHeight),
    0,
    "the page scrolls under a panel that is too tall for it"
  );
  const reached = await h.page.$eval("#app .mdm-score-panel", (panel) => {
    panel.scrollTop = panel.scrollHeight;
    const last = panel.querySelector('[data-type="mdm-follow"]').getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    return last.bottom <= box.bottom && last.top >= box.top;
  });
  assert.equal(reached, true, "the last row of the panel cannot be reached");

  // And the mode left, back in the pane the two had no room in: the panel
  // goes and the outline is as wide as it was left.
  await postSettings(h.page, WITH);
  await h.page.setViewport({ width: 900, height: 900 });
  await sleep(300);
  seen = await widths();
  assert.ok(near(seen.outline, 900 - 200 - full) && seen.panel === full, "back in the first pane, under the mode: " + JSON.stringify(seen));
  await pressBar(h.page, "mdm-score-navigation");
  await sleep(300);
  seen = await widths();
  assert.ok(near(seen.outline, 500) && seen.panel === 0, "the mode left, the outline did not have its width back: " + JSON.stringify(seen));
  assert.deepEqual(h.errors, []);
  await h.close();
});

// Play/pause is one row for the one key that does both, and it wears both of
// the glyphs the player's own button wears one at a time: the triangle and
// the two bars, side by side in the one box a glyph has, so that the names of
// the rows keep their column (the owner's ask of 2026-10-13: "Play/pause, con
// los dos iconos"). Read as a picture and not as a path, by the ink in each
// column of the box, a tenth of a unit apart: three runs of columns with ink
// and a gap after the first two. The first run is a triangle that points
// right, as tall as the run at its left edge, half of that halfway along,
// about its own middle, and next to nothing at its point; the other two are
// bars, one height from edge to edge, as wide as each other, and standing on
// the triangle's own top and foot.
test("the Play/pause row draws the player's triangle and its two bars side by side in one glyph's box, in the menu and on the panel", { skip }, async () => {
  const h = await open({ text: PANEL_DOC, scores: 1, seed: { settings: { scorePanel: "shown" } } });
  // Under the mode, where the panel is up, and with the Score menu open:
  // both glyphs are on screen to be measured.
  await pressBar(h.page, "mdm-score-navigation");
  await sleep(250);
  await pressBar(h.page, "menu-score");
  await sleep(150);
  const read = (within) =>
    h.page.$eval(within + ' [data-type="score-play"] .mdm-menu__icon svg', (svg) => {
      const shapes = [...svg.querySelectorAll("path, rect, polygon, circle, ellipse")];
      const point = svg.createSVGPoint();
      const ink = (x, y) =>
        shapes.some((shape) => {
          point.x = x;
          point.y = y;
          return shape.isPointInFill(point);
        });
      const N = 160;
      const at = (i) => ((i + 0.5) * 16) / N;
      const r1 = (n) => Math.round(n * 10) / 10;
      // The ink of each column: where it begins and ends, or null with none.
      const columns = [];
      for (let i = 0; i < N; i++) {
        let top = null;
        let bottom = null;
        for (let j = 0; j < N; j++) {
          if (!ink(at(i), at(j))) continue;
          if (top === null) top = at(j);
          bottom = at(j);
        }
        columns.push(top === null ? null : [top, bottom]);
      }
      const runs = [];
      columns.forEach((column, i) => {
        if (!column) return;
        if (i === 0 || !columns[i - 1]) runs.push([]);
        runs[runs.length - 1].push({ x: at(i), top: column[0], bottom: column[1] });
      });
      const drawn = svg.getBoundingClientRect();
      return {
        view: svg.getAttribute("viewBox"),
        drawn: [Math.round(drawn.width), Math.round(drawn.height)],
        runs: runs.map((run) => {
          const tall = (c) => r1(c.bottom - c.top + 16 / N);
          const mid = run[Math.floor(run.length / 2)];
          return {
            from: r1(run[0].x),
            wide: r1(run.length * (16 / N)),
            top: r1(run[0].top),
            bottom: r1(run[0].bottom),
            heights: [tall(run[0]), tall(mid), tall(run[run.length - 1])],
            middle: r1((mid.top + mid.bottom) / 2),
          };
        }),
      };
    });
  const menu = await read("#app .mdm-toolbar");
  assert.deepEqual([menu.view, menu.drawn], ["0 0 16 16", [15, 15]], "the glyph is not in the box of a glyph of the bar");
  assert.equal(menu.runs.length, 3, "the glyph is not three runs of ink, a triangle and two bars: " + JSON.stringify(menu.runs));
  const [play, one, two] = menu.runs;
  const near = (a, b) => Math.abs(a - b) <= 0.25;
  // The triangle, first as the name has it, pointing right.
  const full = play.heights[0];
  assert.ok(full > 8, "the first run is not as tall as a glyph at its left edge: " + JSON.stringify(play));
  assert.ok(near(play.heights[1], full / 2) && play.heights[2] < 1, "the first run is not a triangle pointing right: " + JSON.stringify(play));
  assert.ok(near(play.middle, (play.top + play.bottom) / 2), "the triangle does not point at its own middle: " + JSON.stringify(play));
  // The bars: one height from edge to edge, each as wide as the other, on
  // the triangle's top and foot.
  for (const bar of [one, two]) {
    assert.ok(bar.heights.every((height) => near(height, full)), "a bar is not as tall as the triangle from edge to edge: " + JSON.stringify(bar));
    assert.ok(near(bar.top, play.top) && near(bar.bottom, play.bottom), "a bar does not stand on the triangle's top and foot: " + JSON.stringify([play, bar]));
  }
  assert.ok(near(one.wide, two.wide), "the two bars are not one width: " + JSON.stringify([one, two]));
  assert.ok(one.wide < play.wide, "a bar is as wide as the triangle: " + JSON.stringify(menu.runs));
  // And the one drawing on the panel.
  assert.deepEqual(await read("#app .mdm-score-panel"), menu, "the panel's Play/pause is not the menu's");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// A submenu of a known length is laid out as the menu under a word is: it
// keeps no room for a scroll bar, so its rules run from one border to the
// other as its menu's do, and it is as tall as the pane lets it be, where
// the 60% of the stylesheet would have set the notes of the Score menu, 353px
// of them, scrolling in a pane of 480 with the room to show them whole (seen
// in the first captures of the Score menu, 2026-10-13: the rules of Notes
// and of Move and select stopped ten pixels short of the right border). The
// themes are the list that may be any length, and keep both: their test is
// "the editor paints its own scrollbars". In a pane too short even so, the
// submenu scrolls inside itself.
test("a submenu of a known length keeps no gutter and is as tall as the pane lets it be", { skip }, async () => {
  const h = await open({ text: PANEL_DOC, scores: 1, bars: true, seed: { themes: MANY_THEMES } });
  const read = (name) =>
    h.page.evaluate((name) => {
      const sub = document.querySelector('#app .mdm-toolbar [data-type="' + name + '"] + .mdm-menu');
      const cs = getComputedStyle(sub);
      const border = parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
      const box = sub.getBoundingClientRect();
      const pane = document.getElementById("app").getBoundingClientRect();
      const last = sub.lastElementChild.getBoundingClientRect();
      return {
        shown: cs.display !== "none",
        gutter: sub.offsetWidth - sub.clientWidth - border,
        rules: [...sub.querySelectorAll(":scope > .mdm-menu__rule")].map((r) => [Math.round((r.getBoundingClientRect().left - box.left) * 10) / 10, Math.round((box.right - r.getBoundingClientRect().right) * 10) / 10]),
        scrolls: sub.scrollHeight > sub.clientHeight,
        across: sub.scrollWidth > sub.clientWidth,
        tall: Math.round(box.height),
        inPane: box.top >= pane.top && box.bottom <= pane.bottom && box.right <= pane.right,
        lastInside: last.bottom <= box.bottom + 0.5 && last.top >= box.top,
      };
    }, name);
  const opened = async (name) => {
    await h.page.keyboard.press("Escape");
    await pressBar(h.page, name);
    await sleep(150);
    return read(name);
  };
  await h.page.setViewport({ width: 900, height: 900 });
  await sleep(250);
  const notes = await opened("score-notes");
  assert.deepEqual([notes.shown, notes.scrolls, notes.gutter], [true, false, 0], "the notes keep room for a scroll bar they do not have");
  // The third over the dot and the signs (2026-11-16).
  assert.equal(notes.rules.length, 3);
  // A rule runs from one border to the other: 1px in from each edge.
  for (const rule of notes.rules) assert.deepEqual(rule, [1, 1], "a rule of the notes does not run from border to border");
  const moves = await opened("score-moves");
  assert.deepEqual([moves.gutter, moves.rules], [0, [[1, 1]]], "the rule of Move and select does not run from border to border");
  // The list that may be any length keeps its room.
  const themes = await opened("mdm-theme");
  assert.equal(themes.gutter, 10, "the themes lost the room of their scroll bar");

  // A pane of 480px: 60% of it is 288px, less than the notes are tall, and
  // the pane has the room for them whole.
  const whole = notes.tall;
  await h.page.setViewport({ width: 900, height: 480 });
  await sleep(250);
  let seen = await opened("score-notes");
  assert.ok(whole > 288 && whole < 480 - 8, "the notes are " + whole + "px tall, so a pane of 480px reads nothing");
  assert.deepEqual([seen.scrolls, seen.tall, seen.inPane], [false, whole, true], "at 480px tall the notes are not whole, inside the pane");
  // The themes, at the same height, keep to their 60% and scroll.
  seen = await opened("mdm-theme");
  assert.deepEqual([seen.scrolls, seen.tall <= 288 + 12], [true, true], "the themes took the height of a list of a known length");

  // A pane too short for the notes: they scroll inside themselves, down to
  // the last, inside the pane, and not sideways.
  await h.page.setViewport({ width: 900, height: 300 });
  await sleep(250);
  seen = await opened("score-notes");
  assert.deepEqual([seen.scrolls, seen.across, seen.inPane], [true, false, true], "at 300px tall the notes do not scroll inside themselves, in the pane");
  await h.page.$eval('#app .mdm-toolbar [data-type="score-notes"] + .mdm-menu', (sub) => {
    sub.scrollTop = sub.scrollHeight;
  });
  await sleep(100);
  assert.equal((await read("score-notes")).lastInside, true, "the last of the notes cannot be reached");
  // And whole again in a tall pane: nothing of the short one is left on it.
  await h.page.setViewport({ width: 900, height: 900 });
  await sleep(250);
  seen = await opened("score-notes");
  assert.deepEqual([seen.scrolls, seen.tall], [false, whole], "back in a tall pane the notes are not whole");
  assert.deepEqual(h.errors, []);
  await h.close();
});

// ---------- Where a line of prose breaks ----------

// A line of prose breaks where the page breaks it. CodeMirror flanks what it
// draws in place of source inside a line (a hidden mark, a curly quote, an
// entity, a note's number) with two images for the caret, and Chrome breaks a
// line beside an image as it would at a space: a period after bold words
// stood alone at the head of the next row, "(LEI)**." broken between ")" and
// "." (the owner's report of 2026-09-27), and so could a curly apostrophe
// inside a word, the parentheses around italics, the comma after a link, a
// note's number and the second half of `5&nbsp;km`. The page has no images
// there and breaks none of them; style.css takes the images out of the flow.
// Every width from 420 to 1100 px in steps of 6: at none of them do the two
// characters of a pair stand on two rows. Without the rule, 11 of the 12
// pairs parted somewhere in a scan by steps of 3, ")." at 61 widths of 227.
test("a line of prose breaks where the page breaks it, never beside a hidden mark", { skip }, async () => {
  const text = [
    "First line.",
    "",
    "La norma decisiva es el **art. 34 de la Loi fédérale sur les étrangers et l'intégration (LEI)**. " +
      "Y sigue (*una frase*) con [un enlace](https://example.org), luego `código`; una nota[^1]. " +
      "Otra **palabra**-compuesta, 5&nbsp;km y el final.",
    "",
    "[^1]: La nota.",
    "",
  ].join("\n");
  const pairs = [").", "l’", "’i", "(u", "e)", "e,", "o;", "a1", "1.", "a-", "5 ", " k"];
  const h = await open({ text, scores: 0, seed: { settings: { textFont: "roman" } } });
  const parted = {};
  let rows = 0;
  for (let width = 420; width <= 1100; width += 6) {
    await h.page.setViewport({ width, height: 900 });
    const seen = await h.page.evaluate((pairs) => {
      const line = Array.from(document.querySelectorAll("#app .cm-line")).find((l) =>
        l.textContent.startsWith("La norma")
      );
      const chars = [];
      const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        for (let i = 0; i < n.textContent.length; i++) {
          const range = document.createRange();
          range.setStart(n, i);
          range.setEnd(n, i + 1);
          const box = range.getClientRects()[0];
          if (box) chars.push({ c: n.textContent[i], mid: (box.top + box.bottom) / 2 });
        }
      }
      // A row is 27 px apart from the next; a raised note number or a chip
      // of code moves its own box by a few.
      const apart = (a, b) => Math.abs(a.mid - b.mid) > 12;
      const out = [];
      for (let k = 0; k + 1 < chars.length; k++) {
        const pair = chars[k].c + chars[k + 1].c;
        if (pairs.includes(pair) && apart(chars[k], chars[k + 1])) out.push(pair);
      }
      const mids = chars.map((c) => c.mid).sort((a, b) => a - b);
      let count = mids.length ? 1 : 0;
      for (let k = 1; k < mids.length; k++) if (mids[k] - mids[k - 1] > 12) count++;
      return { parted: out, rows: count };
    }, pairs);
    seen.parted.forEach((p) => (parted[p] = (parted[p] || 0) + 1));
    rows = Math.max(rows, seen.rows);
  }
  assert.deepEqual(parted, {}, "pairs that stood on two rows, and at how many widths");
  // The scan crosses widths where the paragraph wraps, into several rows.
  assert.ok(rows >= 4, "the paragraph never took more than " + rows + " rows");
  assert.deepEqual(h.errors, []);
  await h.close();
});
