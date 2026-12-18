// Shared helpers for the webview tests (tests/webview-*.test.js): a real
// browser (puppeteer-core + google-chrome) opens tests/webview/harness.html,
// the page extension.js builds with the host replaced by a shim that records
// what the webview posts in window.__posts, and the document is handed over
// with the host's own update message.
//
// The editor is CodeMirror 6 (window.__mdm.view in the page, exposed by
// main.js for this harness): the text of the document is the file text, and
// what is rendered where depends on where the carets are. The helpers at the
// bottom move the carets and read the document from the test side.

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const { toEditor, hiddenLines } = require("../../vscode-mdm/transforms.js");

// Chrome where it is installed: the Linux package, or the application on a
// Mac; MDM_CHROME names another.
const CHROME =
  process.env.MDM_CHROME ||
  (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/usr/bin/google-chrome");
const HARNESS = "file://" + path.join(__dirname, "harness.html");
const EXAMPLE = fs.readFileSync(path.join(__dirname, "..", "..", "example.mdm"), "utf8");

// The webview types a proof edit at the end of the first body paragraph in a
// few tests; example.mdm is written and rewritten by hand, so the paragraph's
// wording drifts. This inserts a marker at its end whatever it says, instead
// of matching a phrase that no longer exists.
function typedIntoFirstParagraph(text, insert) {
  const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n\r?\n/, "");
  const firstPara = body.split(/\n\n/)[0];
  return text.replace(firstPara, firstPara + insert);
}

// The seek and resume tests measure the player against a tune's exact length
// and note grid, which the third score of example.mdm carried until it was
// re-voiced by hand (mixed note lengths now, and about 28s). They run on this
// fixture instead: three scores so the player mounts as it does in the
// document, the third an even stream of eighth notes at a quarter of 100, so
// four 4/4 bars are about 9.6s and a note falls every ~300ms. A stable grid is
// what the resume test needs to predict where the next note lands.
const TIMING_FIXTURE = [
  "---",
  'title: "Timing fixture"',
  "---",
  "",
  "A tune to seek in, and two more so the player mounts as it does in the document.",
  "",
  "```abc",
  "X:1",
  "K:C",
  "CDEFGABc|",
  "```",
  "",
  "The middle score.",
  "",
  "```abc",
  "X:1",
  "K:C",
  "cBAGFEDC|",
  "```",
  "",
  "Four 4/4 bars of even eighths at a quarter of 100: about 9.6 seconds, a note every 300 ms.",
  "",
  "```{.abc .play}",
  "X:1",
  "M:4/4",
  "L:1/8",
  "Q:1/4=100",
  "K:C",
  "CDEF GABc | cBAG FEDC | CDEF GABc | cBAG FEDC |",
  "```",
  "",
].join("\n");

// A duet on two staves, the second in bass clef, for the highlight: the two
// voices sound together and are engraved on staves of their own, and abcjs
// names only the first of them in the startChar/endChar of the event it
// reports. The clefs differ on purpose, so that a voice left dark is the one
// a reader would notice; the parts run in parallel quarters, so that at every
// moment there is exactly one note to light on each staff.
const DUET_FIXTURE = [
  "---",
  'title: "Duet"',
  "---",
  "",
  "Two parts, one in each clef, sounding together.",
  "",
  "```{.abc .play}",
  "X:1",
  "M:4/4",
  "L:1/4",
  "Q:1/4=120",
  "K:C",
  "V:1 clef=treble",
  "V:2 clef=bass",
  "[V:1] CDEF | GABc |",
  "[V:2] C,D,E,F, | G,A,B,C |",
  "```",
  "",
].join("\n");

// A duet with a written silence in it, for the ink over a rest. The treble
// holds a half note and then a quarter rest while the bass holds a dotted
// half through the whole measure, so the rest is a moment of the tune where
// nothing at all attacks; the measure after it starts with a rest that DOES
// share its moment with a bass chord, which is the case that always worked.
// Three measures at 110 are about 4.9 seconds.
const REST_FIXTURE = [
  "---",
  'title: "Rest"',
  "---",
  "",
  "A rest one hand holds alone.",
  "",
  "```{.abc .play}",
  "X:1",
  "M:3/4",
  "L:1/8",
  "Q:1/4=110",
  "K:Am",
  "V:1 clef=treble",
  "V:2 clef=bass",
  "[V:1] B4 z2 | z2 A G A2 | G4 z2 |",
  "[V:2] [G,,B,,D,]6 | [A,,C,E,]4 [A,,C,E,]2 | [E,G,B,]6 |",
  "```",
  "",
].join("\n");

// A file that opens on a score: no front matter, the fence on the first line.
// The selection an untouched document carries sits at character 0, which is
// inside this block, so anything that wakes that selection shows the ABC of a
// score nobody has put a caret in. A second score further down gives the
// tests a player to open away from the top.
const TOP_SCORE_FIXTURE = [
  "```abc",
  "X:1",
  "K:C",
  "CDEF|",
  "```",
  "",
  "A file that opens on a score, with the prose below it.",
  "",
  "```abc",
  "X:2",
  "K:C",
  "GABc|",
  "```",
  "",
].join("\n");

let puppeteer = null;
try {
  puppeteer = require("puppeteer-core");
} catch (e) {
  // Reported as a skip below.
}

const available = puppeteer && fs.existsSync(CHROME);

// Opens the harness, hands it a document and waits for the first render.
// `seed` goes into the page before it loads (settings, palette, themes).
//
// A tall window on purpose: CodeMirror renders only the lines in view (plus
// a margin), and the scores and code of example.mdm must all be on screen
// for the counts the tests make. A test that wants a short pane passes
// `height`. 2600 since the editor draws the title block (2026-10-03): the
// example opens here with its header's source open and its title drawn
// under the card, 162px that pushed the Python block of the example under
// the foot of the 2400 it had been ("render the score" stood at 2483).
async function open(options) {
  const opts = options || {};
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    args: [
      "--no-sandbox",
      "--allow-file-access-from-files",
      // The player tests press play from a synthetic click; headless autoplay
      // policy must not hold the AudioContext suspended for it.
      "--autoplay-policy=no-user-gesture-required",
    ],
    // `bars`: draw the scrollbars, which puppeteer hides in every headless
    // browser it launches (--hide-scrollbars is one of its default arguments).
    // Hidden, a bar takes no room: every box in the page measured the same
    // whether it scrolled or not, and the bar that covered the bottom 15px of
    // a score inside VS Code could not be seen here at all. Only the tests
    // about what a bar takes ask for this, because with the bars drawn the
    // pane loses 15px to the vertical one and every column measurement in the
    // other files moves with it.
    ignoreDefaultArgs: opts.bars ? ["--hide-scrollbars"] : [],
    defaultViewport: { width: 900, height: opts.height || 2600 },
  });
  OPEN_BROWSERS.add(browser);
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.evaluateOnNewDocument((seed) => {
    window.__settings = seed.settings || {};
    window.__palette = seed.palette || null;
    window.__side = seed.side || null;
    window.__themes = seed.themes || [];
    window.__docBase = seed.docBase || null;
    window.__fileBase = seed.fileBase || null;
  }, opts.seed || {});
  // `platform`: what navigator.platform says, read before the page's scripts
  // run, for what CodeMirror and main.js decide per platform (Cmd for `Mod`
  // on a Mac). Linux unless a test names another: the suite's keys and the
  // names its tips give them were written there, and run on a Mac the page
  // took the Mac's (Option+Cmd+0 for Ctrl+0, 2026-11-20).
  await page.evaluateOnNewDocument((platform) => {
    Object.defineProperty(Navigator.prototype, "platform", { get: () => platform });
  }, opts.platform || "Linux x86_64");
  if (opts.clipboard) {
    // Headless has no clipboard to write to; what was copied is recorded,
    // and is what a paste reads back (a test puts a text of its own there
    // through window.__clipboard).
    await page.evaluateOnNewDocument(() => {
      window.__copied = [];
      window.__clipboard = "";
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: (text) => {
            window.__copied.push(text);
            window.__clipboard = text;
            return Promise.resolve();
          },
          readText: () => Promise.resolve(window.__clipboard),
        },
        configurable: true,
      });
    });
  }
  if (opts.gainSpy) {
    // Every realtime gain the webview builds, in the order it builds them:
    // the master volume first (ensureAudioGraph), then the stage the resume
    // silence uses. The audioSpy above catches the second one, which is what
    // the source connects to; the mute is set on the first.
    await page.evaluateOnNewDocument(() => {
      window.__gains = [];
      const make = AudioContext.prototype.createGain;
      AudioContext.prototype.createGain = function () {
        const node = make.apply(this, arguments);
        window.__gains.push(node);
        return node;
      };
    });
  }
  if (opts.audioLife) {
    // The life of the realtime graph: how many contexts the page makes, the
    // oscillators it starts (the pilot that keeps the output awake) with the
    // gain each feeds and where that gain goes, and the idle timer the
    // editor sets after the last player closes, caught so that a test can
    // fire it without waiting the minute out.
    await page.evaluateOnNewDocument(() => {
      window.__contexts = [];
      const Orig = window.AudioContext;
      window.AudioContext = function () {
        const ctx = new Orig();
        window.__contexts.push(ctx);
        return ctx;
      };
      window.AudioContext.prototype = Orig.prototype;
      window.__pilots = [];
      const oscConnect = OscillatorNode.prototype.connect;
      OscillatorNode.prototype.connect = function (target) {
        window.__pilots.push({ osc: this, gain: target, stopped: false, sink: null });
        return oscConnect.apply(this, arguments);
      };
      const oscStop = OscillatorNode.prototype.stop;
      OscillatorNode.prototype.stop = function () {
        const p = window.__pilots.find((x) => x.osc === this);
        if (p) p.stopped = true;
        return oscStop.apply(this, arguments);
      };
      const gainConnect = GainNode.prototype.connect;
      GainNode.prototype.connect = function (target) {
        const p = window.__pilots.find((x) => x.gain === this);
        if (p) p.sink = target.constructor.name;
        return gainConnect.apply(this, arguments);
      };
      window.__idle = [];
      const realSetTimeout = window.setTimeout;
      window.setTimeout = function (fn, ms) {
        if (ms >= 30000) {
          window.__idle.push({ fn: fn, ms: ms });
          return realSetTimeout.call(window, function () {}, ms);
        }
        return realSetTimeout.apply(window, arguments);
      };
    });
  }
  if (opts.audioSpy) {
    // Records what every buffer source connects to, and keeps the realtime
    // gain node if one shows up in that path: abcjs stock connects the
    // playback source straight to the destination, so a realtime GainNode
    // here is proof the volume reroute is in force.
    await page.evaluateOnNewDocument(() => {
      window.__connects = [];
      const orig = AudioBufferSourceNode.prototype.connect;
      AudioBufferSourceNode.prototype.connect = function (target) {
        try {
          window.__connects.push(
            target.constructor.name + "@" + target.context.constructor.name
          );
          if (target instanceof GainNode && target.context instanceof AudioContext) {
            window.__gain = target; // the first stage: the resume mute
          }
        } catch (e) {
          // never break playback from the spy
        }
        return orig.apply(this, arguments);
      };
      // The chain is mute -> volume -> destination; the volume stage, the one
      // the slider drives, is the gain another gain connects into.
      const gainConnect = GainNode.prototype.connect;
      GainNode.prototype.connect = function (target) {
        try {
          if (target instanceof GainNode && target.context instanceof AudioContext) {
            window.__volGain = target;
          }
        } catch (e) {
          // same
        }
        return gainConnect.apply(this, arguments);
      };
    });
  }
  // `holdFaces`: the roman's files do not arrive until the test lets them
  // (`releaseFaces` on what this returns), which is a window whose document
  // is on screen before its face is: the browser lays the prose out in the
  // next family of the list meanwhile, and a canvas measures that one too.
  // Held rather than delayed, so that what a test reads "before" is before
  // on a slow machine as well.
  // `holdFaces: "unannounced"` holds back the browser's word for it as well,
  // the `loadingdone` of document.fonts, until `announceFaces`. The browser
  // says a file is in twice, to the promise that asked for it and by that
  // event, with a frame between the two in some runs and none in others
  // (both seen here, on the same test), and what the editor does in that
  // frame is the part a test has to be able to ask for: the event is kept
  // from the page's listeners by one registered ahead of them.
  let heldFaces = null;
  if (opts.holdFaces) {
    heldFaces = [];
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      if (heldFaces && /LatinModernRoman[^/]*\.woff2$/.test(request.url())) heldFaces.push(request);
      else request.continue();
    });
    if (opts.holdFaces === "unannounced") {
      await page.evaluateOnNewDocument(() => {
        window.__facesUnannounced = true;
        document.fonts.addEventListener("loadingdone", (event) => {
          if (window.__facesUnannounced) event.stopImmediatePropagation();
        });
      });
    }
  }
  // `keepsMusic`: the page with the score mode's keys looking after the rest
  // of the music (SCORE_KEEPS_MUSIC in main.js), which is off since
  // 2026-12-17 and is to be a mode of its own: the tests of what it does are
  // run on main.js with it on, so that it is there to come back to.
  if (opts.keepsMusic) {
    const off = "const SCORE_KEEPS_MUSIC = false;";
    const script = fs.readFileSync(path.join(__dirname, "../../vscode-mdm/media/main.js"), "utf8");
    if (script.split(off).length !== 2) throw new Error("main.js does not say once: " + off);
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      if (/\/media\/main\.js$/.test(request.url())) request.respond({ contentType: "text/javascript; charset=utf-8", body: script.replace(off, off.replace("false", "true")) });
      else request.continue();
    });
  }
  // A test that runs the real extension.js on the other end of the wire
  // passes `toHost`, which is handed every message the page posts, together
  // with the page to answer on (the harness calls window.__toHost). The host
  // then answers the page's `ready` itself, and no update is made up here.
  if (opts.toHost) {
    await page.exposeFunction("__toHost", (msg) => opts.toHost(msg, page));
  }
  await page.goto(HARNESS);
  // The editor is only built once the first document arrives, so what says
  // the webview is up is the `ready` it posts to the host.
  await page.waitForFunction(
    () => window.__posts.some((m) => m.type === "ready"),
    { timeout: 20000 }
  );
  if (opts.toHost) {
    await rendered(page, opts.scores);
  } else {
    const withFrontMatter = opts.withFrontMatter !== false;
    await update(page, opts.text || EXAMPLE, withFrontMatter, opts.scores, opts.frontMatter, opts.pinned);
  }
  return {
    page,
    browser,
    errors,
    // How many files were let through, so a test can tell it held any.
    releaseFaces: async () => {
      const held = heldFaces || [];
      heldFaces = null;
      await Promise.all(held.map((request) => request.continue()));
      return held.length;
    },
    announceFaces: () =>
      page.evaluate(() => {
        window.__facesUnannounced = false;
        document.fonts.dispatchEvent(new Event("loadingdone"));
      }),
    close: async () => {
      OPEN_BROWSERS.delete(browser);
      await browser.close();
    },
  };
}

// A failing assertion skips the close() at the end of its test, and a browser
// left running keeps the whole run from exiting.
const OPEN_BROWSERS = new Set();
test.after(async () => {
  for (const browser of OPEN_BROWSERS) {
    try {
      await browser.close();
    } catch (e) {
      // Already gone.
    }
  }
});

// The host's update message, with the text mapped the way the host maps it,
// and with the count of the lines that mapping kept back, which is what the
// numbers in the margin count from.
// `header` is the header itself, which the webview only uses to know whether
// there is one: the button greys out on a file without one. Any non-empty
// string will do for a test that is not about that, which is why it defaults
// to the "x" every caller but that one has always sent.
// `pinned` says the open header is there to stay, as the YAML button and the
// setting leave it: no title block is drawn under it. Left out, the header
// is open as a click on its drawn title leaves it, with the title under the
// card, which is the document most tests here were measured on (`open`
// above). Inside VS Code that state lasts while a caret is in the header:
// the editor asks the host to put the source away when the carets leave it,
// and a test that plays no host sees that as one more `header` message.
async function update(page, disk, withFrontMatter, scores, header, pinned) {
  await page.evaluate(
    (text, fm, hidden, head, stays) =>
      window.postMessage(
        {
          type: "update",
          text: text,
          frontMatter: head,
          withFrontMatter: fm,
          pinned: fm && stays,
          hiddenLines: hidden,
        },
        "*"
      ),
    toEditor(disk, withFrontMatter),
    withFrontMatter,
    hiddenLines(disk, withFrontMatter),
    header === undefined ? "x" : header,
    !!pinned
  );
  await rendered(page, scores);
}

// The scores are engraved as their widgets are built, and fitted on an
// animation frame after; settle before measuring. A document with no score
// of its own (`scores: 0`) waits for the first line instead.
async function rendered(page, scores) {
  const want = scores === undefined ? 3 : scores;
  if (want > 0) {
    await page.waitForFunction(
      (n) => document.querySelectorAll("#app code.language-abc svg").length >= n,
      { timeout: 20000 },
      want
    );
  } else {
    await page.waitForFunction(
      () => document.querySelectorAll("#app .cm-content .cm-line").length > 0,
      { timeout: 20000 }
    );
  }
  await new Promise((r) => setTimeout(r, 300));
}

// The webview debounces an edit for 300 ms before posting it. Waiting a fixed
// stretch instead made the round-trip tests flaky on a loaded machine: the
// edit had simply not been posted yet and the assertion read `undefined`.
async function lastEdit(page) {
  await page.waitForFunction(
    () => window.__posts.some((m) => m.type === "edit"),
    { timeout: 15000 }
  );
  return page.evaluate(
    () => (window.__posts.filter((m) => m.type === "edit").pop() || {}).text
  );
}

const skip = available
  ? false
  : "needs puppeteer-core (npm install) and " + CHROME;

// ---- The editor from the test side ----

// The text in the editor.
function docText(page) {
  return page.evaluate(() => window.__mdm.view.state.doc.toString());
}

// Position of the nth occurrence of `needle` (0-based), plus `offset`.
function posOf(page, needle, offset, nth) {
  return page.evaluate(
    (needle, offset, nth) => {
      const text = window.__mdm.view.state.doc.toString();
      let at = -1;
      for (let i = 0; i <= (nth || 0); i++) at = text.indexOf(needle, at + 1);
      return at < 0 ? -1 : at + (offset || 0);
    },
    needle,
    offset || 0,
    nth || 0
  );
}

// Puts the carets. `ranges` is a list of {anchor, head?}; a single number is
// one caret. Dispatches through the view, as the arrow keys would, so the
// rendering follows.
function setSelection(page, ranges) {
  const list = Array.isArray(ranges) ? ranges : [{ anchor: ranges }];
  return page.evaluate((list) => {
    const { EditorSelection } = window.__mdm.CM;
    const view = window.__mdm.view;
    view.dispatch({
      selection: EditorSelection.create(
        list.map((r) =>
          EditorSelection.range(r.anchor, r.head === undefined ? r.anchor : r.head)
        ),
        0
      ),
      scrollIntoView: true,
    });
    view.focus();
  }, list);
}

// Puts the caret in the nth block matched by `selector` (0-based, in document
// order), which opens its source and makes it the block that wears the rail
// of buttons: at the element's own position, which for a score or a display
// equation is the end of its closing fence and for a line of code the start
// of the line, both of them inside the block. Waits for exactly one rail to
// have faded in, so a box read afterwards is the one a pointer meets.
async function caretInBlock(page, selector, index) {
  const at = await page.evaluate(
    (sel, i) => window.__mdm.view.posAtDOM(document.querySelectorAll(sel)[i]),
    selector,
    index
  );
  await setSelection(page, at);
  await page.waitForFunction(
    () => {
      const up = document.querySelectorAll("#app .mdm-chrome.mdm-chrome--active");
      return up.length === 1 && getComputedStyle(up[0]).opacity === "1";
    },
    { timeout: 5000 }
  );
  return at;
}

// The same for the nth score.
function caretInScore(page, index) {
  return caretInBlock(page, "#app .mdm-score", index);
}

// The selection ranges, as [from, to] pairs.
function selectionRanges(page) {
  return page.evaluate(() =>
    window.__mdm.view.state.selection.ranges.map((r) => [r.from, r.to])
  );
}

// Screen coordinates of a document position (centre of the line box).
function coordsAt(page, pos) {
  return page.evaluate((pos) => {
    const r = window.__mdm.view.coordsAtPos(pos);
    return r ? { x: r.left + 1, y: (r.top + r.bottom) / 2 } : null;
  }, pos);
}

// The .cm-line element holding a position, from the test side: its classes
// and text.
function lineAt(page, pos) {
  return page.evaluate((pos) => {
    const view = window.__mdm.view;
    const dom = view.domAtPos(pos).node;
    const el = dom.nodeType === 1 ? dom : dom.parentElement;
    const line = el && el.closest ? el.closest(".cm-line") : null;
    return line ? { className: line.className, text: line.textContent } : null;
  }, pos);
}

// The settings message the host sends back after a button press. The webview
// never repaints itself: every toolbar button that holds a state asks the host
// (setSetting) and waits for the value to come back, so a test that presses one
// posts this behind it. Every key travels, with the harness defaults unless
// overridden, which is what the real readSettings does.
function settingsMessage(overrides) {
  return {
    type: "settings",
    settings: Object.assign(
      {
        theme: "light",
        scoreFill: "none",
        staffLines: "gray",
        scoreAlign: "center",
        scoreRows: "column",
        outline: "hidden",
        outlineWidth: 250,
        scorePanel: "hidden",
        scorePanelFace: "buttons",
        favorites: "hidden",
        multicursorMatch: "word",
        followPlayhead: "follow",
        textFont: "roman",
        textAlign: "justify",
        hyphenation: "none",
        zoom: 100,
      },
      overrides || {}
    ),
  };
}

function postSettings(page, overrides) {
  return page.evaluate(
    (msg) => window.postMessage(msg, "*"),
    settingsMessage(overrides)
  );
}

// What the webview asked the host to store, in the order it asked.
function setSettingPosts(page) {
  return page.evaluate(() =>
    window.__posts.filter((m) => m.type === "setSetting")
  );
}

// ---- The bar ----

// A control of the bar pressed by its name (its data-type), the way a hand
// reaches it. A button of the bar is pressed where it stands. A row of a menu
// is under a word, and a few are under a row of that menu besides: the word
// is pressed first, then the row that leads to the submenu, then the row
// itself, each with the real pointer, so that every press goes through what
// a press goes through in the editor (the mousedown that must not take the
// focus off the text, the press outside the text that puts a block away).
// A menu already open at the row is left open and only the row is pressed.
// Of the bar only: a name may stand on the score panel as well (pressPanel).
async function pressBar(page, name) {
  const selector = '#app .mdm-toolbar button[data-type="' + name + '"]';
  const way = await page.evaluate((selector) => {
    const el = document.querySelector(selector);
    if (!el) return null;
    const steps = [];
    const item = el.closest(".mdm-toolbar__item");
    const top = item && item.querySelector(":scope > button");
    if (top && top !== el && !item.classList.contains("mdm-toolbar__item--open")) steps.push(top.getAttribute("data-type"));
    const groups = [];
    for (let g = el.parentNode.closest(".mdm-menu__group"); g; g = g.parentNode.closest(".mdm-menu__group")) groups.unshift(g);
    groups.forEach((g) => {
      const row = g.querySelector(":scope > button");
      if (row !== el && !g.classList.contains("mdm-menu__group--open")) steps.push(row.getAttribute("data-type"));
    });
    return steps;
  }, selector);
  if (!way) throw new Error("pressBar: nothing on the bar is named " + name);
  for (const step of way) await page.click('#app .mdm-toolbar button[data-type="' + step + '"]');
  await page.click(selector);
}

// What a control of the bar says of itself, open or not: where it stands (a
// button or a word of the bar, or a row of a menu, with the word it is
// under), its name as written, the key it names, and its state. A button is
// lit (mdm-btn--on) and a row ticked while what it stands for is on, and
// either is greyed while it has nothing to do, by its own state or by the
// score mode freezing the text it writes into. A legend is a row that only
// shows keys: it is no button, names no one key to whoever reads the bar
// without seeing it (`keys`), and its `key` is the pair or the run as
// written.
function barState(page, name) {
  return page.evaluate((name) => {
    const el = document.querySelector('#app .mdm-toolbar [data-type="' + name + '"]');
    if (!el) return null;
    const legend = el.classList.contains("mdm-menu__legend");
    const row = legend || el.classList.contains("mdm-menu__item");
    const key = el.querySelector(".mdm-menu__key");
    const text = Array.from(el.childNodes)
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent)
      .join("");
    const item = el.closest(".mdm-toolbar__item");
    const style = getComputedStyle(el);
    // Greyed: a row or a word at the weight of a control with nothing to
    // do, the pointer kept off it; a button, which keeps the pointer for
    // its tip since 2026-11-20 (style.css), by its glyph at that weight.
    const greyed = (el, style) => {
      if (style.pointerEvents === "none" && Number(style.opacity) < 1) return true;
      const glyph = el.classList.contains("mdm-btn") && el.querySelector(":scope > svg");
      return !!glyph && Number(getComputedStyle(glyph).opacity) < 1;
    };
    return {
      kind: legend ? "legend" : row ? "row" : el.classList.contains("mdm-word") ? "word" : "button",
      under: row ? item.querySelector(":scope > button").getAttribute("data-type") : null,
      name: row || el.classList.contains("mdm-word") ? text : el.getAttribute("aria-label"),
      key: key ? key.textContent : null,
      keys: el.getAttribute("aria-keyshortcuts"),
      on: row ? !!el.querySelector(".mdm-swatch__tick") : el.classList.contains("mdm-btn--on"),
      off: greyed(el, style),
      glyph: ((row ? el.querySelector(".mdm-menu__icon svg") : el.querySelector("svg")) || { outerHTML: "" }).outerHTML,
    };
  }, name);
}

// ---- The score panel ----

// A control of the score panel pressed by its name, with the real pointer:
// a key of its pad or one of its rows.
async function pressPanel(page, name) {
  await page.click('#app .mdm-score-panel [data-type="' + name + '"]');
}

// What a control of the score panel says of itself: a key of the pad (its
// name is the one the caption line shows, its `key` the one written under its
// glyph, and it is lit while it is the figure in use), a switch of its head
// (a button with its glyph, its name in its tip, lit while on), a row (ticked while
// what it stands for is on) or a legend, each as barState reads the same
// thing on the bar.
function panelState(page, name) {
  return page.evaluate((name) => {
    const el = document.querySelector('#app .mdm-score-panel [data-type="' + name + '"]');
    if (!el) return null;
    const pad = el.classList.contains("mdm-score-panel__key");
    const lit = pad || el.classList.contains("mdm-score-panel__toggle");
    const key = el.querySelector(pad ? ".mdm-score-panel__cap" : ".mdm-menu__key");
    const text = Array.from(el.childNodes)
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent)
      .join("");
    const style = getComputedStyle(el);
    // As barState reads it: a key or a switch by its glyph, which is what
    // greys while the button keeps the pointer (style.css).
    const greyed = (el, style) => {
      if (style.pointerEvents === "none" && Number(style.opacity) < 1) return true;
      const glyph = el.classList.contains("mdm-btn") && el.querySelector(":scope > svg");
      return !!glyph && Number(getComputedStyle(glyph).opacity) < 1;
    };
    return {
      kind: pad ? "key" : lit ? "switch" : el.classList.contains("mdm-menu__legend") ? "legend" : "row",
      name: lit ? el.getAttribute("aria-label") : text,
      key: key ? key.textContent : null,
      keys: el.getAttribute("aria-keyshortcuts"),
      on: lit ? el.classList.contains("mdm-btn--on") : !!el.querySelector(".mdm-swatch__tick"),
      off: greyed(el, style),
      glyph: ((lit ? el.querySelector("svg") : el.querySelector(".mdm-menu__icon svg")) || { outerHTML: "" }).outerHTML,
    };
  }, name);
}

// The score panel's Keys face as it is written, top to bottom, whether it is
// in sight or not (the face out of sight is laid out all the same): the name
// of a run as "# Notes", a rule as "|", and a line as what it says, read as
// panelState reads a row: its name (data-line, the name of the row it is
// where it is one), its words, its key, and its glyph.
function keyLines(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('#app .mdm-score-panel [data-face="keys"] > *')].map((el) => {
      if (el.classList.contains("mdm-score-panel__title")) return "# " + el.textContent;
      if (el.classList.contains("mdm-menu__rule")) return "|";
      const key = el.querySelector(".mdm-menu__key");
      return {
        line: el.getAttribute("data-line"),
        name: Array.from(el.childNodes)
          .filter((n) => n.nodeType === 3)
          .map((n) => n.textContent)
          .join(""),
        key: key ? key.textContent : null,
        glyph: (el.querySelector(".mdm-menu__icon svg") || { outerHTML: "" }).outerHTML,
      };
    })
  );
}

// Which face of the score panel is in sight (`shown`: the faces with a height
// and seen, which is one) and which is away (`away`: with no height, and
// hidden, so that nothing in it is reached by the focus or read out), and
// what the two words over them say: on the disc, and pressed for whoever
// reads the bar without seeing it.
function panelFace(page) {
  return page.evaluate(() => {
    const panel = document.querySelector("#app .mdm-score-panel");
    const faces = [...panel.querySelectorAll(".mdm-score-panel__face")];
    const named = (fs) => fs.map((f) => f.getAttribute("data-face"));
    const word = (which) => {
      const w = panel.querySelector('[data-type="score-face-' + which + '"]');
      return { on: w.classList.contains("mdm-btn--on"), pressed: w.getAttribute("aria-pressed") };
    };
    return {
      shown: named(faces.filter((f) => f.getBoundingClientRect().height > 0 && getComputedStyle(f).visibility === "visible")),
      away: named(faces.filter((f) => f.getBoundingClientRect().height === 0 && getComputedStyle(f).visibility === "hidden")),
      buttons: word("buttons"),
      keys: word("keys"),
    };
  });
}

// ---- What the editor draws, row by row ----

// The rows of the editor, top to bottom, as a reader sees them: the lines of
// the document that are in the flow and the blocks drawn instead of their
// source (a table, a display equation, a score, a rule), each with the file
// line it carries in the margin (`n`, from data-mdm-line; a drawn block
// carries the number of its first source line on its cover, which is the
// row before it and has no height, so the number is read off that cover
// here), the mdm-* classes it wears (`roles`), its visible text and its
// height. The text is what the row shows and not what the file holds: the
// widgets are named in it, so an equation reads ⟦math:tex⟧ (the TeX from
// KaTeX's annotation), a checkbox ☐ or ☑ by its state, a picture ⟦img:alt⟧,
// a rule ⟦hr⟧, and CodeMirror's zero-width widget buffers and the buttons
// of a block's rail are left out. This is what the conformance tests
// compare against the page, row for row.
function rows(page) {
  return page.evaluate(() => {
    const out = [];
    let cover = null; // the number a zero-height cover left for the block after it
    const content = document.querySelector("#app .cm-content");
    for (const el of content.children) {
      const rect = el.getBoundingClientRect();
      const line = el.classList.contains("cm-line");
      if (!line && rect.height === 0) {
        if (el.hasAttribute("data-mdm-line")) cover = el.getAttribute("data-mdm-line");
        continue;
      }
      // A drawn block is the widget itself, so the row is wrapped for the
      // walk below to find the widget as a child like any inline one.
      const clone = document.createElement("div");
      clone.appendChild(el.cloneNode(true));
      clone.querySelectorAll(".cm-widgetBuffer, .mdm-chrome").forEach((x) => x.remove());
      clone.querySelectorAll(".mdm-math").forEach((x) => {
        const ann = x.querySelector("annotation");
        // The number of a labelled equation (`$$ {#eq-mass}`), then the
        // tail a block draws under its equation, are text of the row, after
        // the equation.
        const number = x.querySelector(":scope > .mdm-eq-number");
        const tail = x.querySelector(".mdm-math-tail");
        x.replaceWith(
          "⟦math:" + (ann ? ann.textContent : x.textContent) + "⟧" +
            (number ? number.textContent : "") + (tail ? tail.textContent : "")
        );
      });
      const boxes = Array.from(el.querySelectorAll("input.mdm-task"));
      clone.querySelectorAll("input.mdm-task").forEach((x, i) => {
        x.replaceWith(boxes[i] && boxes[i].checked ? "☑" : "☐");
      });
      clone.querySelectorAll("img.mdm-image").forEach((x) => {
        x.replaceWith("⟦img:" + (x.getAttribute("alt") || "") + "⟧");
      });
      clone.querySelectorAll(".mdm-hr").forEach((x) => x.replaceWith("⟦hr⟧"));
      clone.querySelectorAll(".mdm-score").forEach((x) => x.replaceWith("⟦score⟧"));
      // A drawn block inside a quote or a callout is wrapped in its frame
      // (mdm-block-framed): the row wears the wrapper's roles and the
      // block's, and carries the number the block carries (a rule).
      const inner = el.classList.contains("mdm-block-framed") ? el.lastElementChild : el;
      const roles = Array.from(el.classList)
        .concat(inner === el ? [] : Array.from(inner.classList))
        .filter((c) => c.indexOf("mdm-") === 0)
        .sort();
      if (!line) {
        // A drawn block: its kind is its class.
        if (el.querySelector("code.language-abc")) roles.push("score");
      }
      out.push({
        kind: line ? "line" : "block",
        n: line ? el.getAttribute("data-mdm-line") : inner.getAttribute("data-mdm-line") || cover,
        roles: roles.join(" "),
        text: clone.textContent,
        h: Math.round(rect.height),
      });
      if (!line) cover = null;
    }
    return out;
  });
}

// Puppeteer counts two clicks less than ~500 ms apart at nearby points as a
// double click, whatever they were meant as. Every click made through here
// keeps 600 ms from the one before it on the same page, so a test can click
// twice in a row and get two clicks, and asks for a double click by name.
const LAST_CLICK = new WeakMap();
async function spacedClick(page, x, y, options) {
  const last = LAST_CLICK.get(page) || 0;
  const wait = 600 - (Date.now() - last);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  await page.mouse.click(x, y, options || {});
  LAST_CLICK.set(page, Date.now());
}

// A real click at a document position, at the middle of the character's
// box, the way a pointer lands on a word: the editor's own mouse handling
// answers it, reveal and all, which `setSelection` never exercises.
// `opts.modifiers` holds keys (["Control"]) down around it, `opts.dx` shifts
// the point sideways in pixels, `opts.move` drags the pointer that many
// pixels between press and release, the wobble a hand makes on a click, and
// `opts.count` makes it a double (2) or triple (3) click: every press of it
// is sent, the second and third labelled as such (detail 2, 3), which is
// what the editor reads. The option is puppeteer's `count`; its `clickCount`
// is overwritten inside `mouse.click` and a press sent with it comes out as
// a first press (seen with puppeteer-core 25.8).
async function clickAt(page, pos, opts) {
  const o = opts || {};
  const at = await coordsAt(page, pos);
  if (!at) throw new Error("clickAt: position " + pos + " is not on screen");
  const x = at.x + (o.dx || 0);
  const y = at.y;
  for (const m of o.modifiers || []) await page.keyboard.down(m);
  if (o.move) {
    const last = LAST_CLICK.get(page) || 0;
    const wait = 600 - (Date.now() - last);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + o.move, y, { steps: 2 });
    await page.mouse.up();
    LAST_CLICK.set(page, Date.now());
  } else {
    await spacedClick(page, x, y, { count: o.count || 1 });
  }
  for (const m of (o.modifiers || []).slice().reverse()) await page.keyboard.up(m);
  await new Promise((r) => setTimeout(r, 120));
  return { x: x, y: y };
}

// A double click at a document position: both presses, the second one
// labelled as the second.
function dblClickAt(page, pos, opts) {
  return clickAt(page, pos, Object.assign({}, opts || {}, { count: 2 }));
}

// A tune for the ledger lines, which are drawn under the notes: two voices
// on one staff. On the first beat the second voice's low A has a ledger line
// through the middle C of the first; then a low A whose stem goes up through
// its ledger line, a high C whose stem comes down through one, and a high E
// on its third. Ten ledger lines, five heads, all of them filled.
const LEDGER_FIXTURE =
  "X:1\n%%score (1 2)\nM:4/4\nL:1/4\nK:C\nV:1\nC A, x e'|\nV:2\nA, x c' x|\n";

// The colour painted at each point, off one capture of the box holding
// them. The points and the box are in CSS pixels; the capture is at the
// device scale of the page, which a test that reads a hairline sets to 3.
async function paintedAt(page, clip, points) {
  const png = await page.screenshot({ clip, encoding: "base64" });
  return page.evaluate(
    async (b64, clip, points) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const cv = new OffscreenCanvas(bmp.width, bmp.height);
      const g = cv.getContext("2d");
      g.drawImage(bmp, 0, 0);
      // The pixel a point falls in, counted from the box's own left and top
      // at the page's device scale. Puppeteer captures the clip rounded to
      // whole CSS pixels (roundRectangle), and a drawing that stands at a
      // fraction of one is painted on that whole pixel, so the bitmap's
      // width over the clip's is not the scale (3.003 for a clip of 599.39)
      // and a point is in the pixel under it, not the nearest one: rounded,
      // the middle of a stem 2.43 device pixels wide, once the page was set
      // at 0.81, was read off its edge (91,94,97 for the ink 36,41,46,
      // LL1 and LL2, 2026-11-26).
      const k = window.devicePixelRatio;
      return points.map((p) => {
        const d = g.getImageData(Math.floor((p.x - clip.x) * k), Math.floor((p.y - clip.y) * k), 1, 1).data;
        return [d[0], d[1], d[2]];
      });
    },
    png,
    clip,
    points
  );
}

// Where the ink of a score must show through its ledger lines: the middle of
// every note head, and every place a stem crosses a ledger line. `root` is
// the box the score is drawn in (the editor's code.language-abc, the page's
// .mdm-paper); its first svg is the drawing. Answers with the points and the
// box to capture them in.
function inkPoints(page, root) {
  return page.evaluate((root) => {
    const svg = document.querySelector(root + " svg");
    const box = (el) => el.getBoundingClientRect();
    const points = [];
    svg.querySelectorAll(".abcjs-notehead").forEach((head) => {
      const b = box(head);
      points.push({ what: "head", x: b.left + b.width / 2, y: b.top + b.height / 2 });
    });
    const ledgers = Array.from(svg.querySelectorAll(".abcjs-ledger")).map(box);
    svg.querySelectorAll(".abcjs-stem").forEach((stem) => {
      const s = box(stem);
      ledgers.forEach((l) => {
        const y = l.top + l.height / 2;
        const x = s.left + s.width / 2;
        if (y > s.top + 1 && y < s.bottom - 1 && x > l.left && x < l.right) points.push({ what: "stem", x, y });
      });
    });
    const b = box(svg);
    return { clip: { x: b.left, y: b.top, width: b.width, height: b.height }, points };
  }, root);
}

module.exports = {
  CHROME,
  HARNESS,
  EXAMPLE,
  TIMING_FIXTURE,
  DUET_FIXTURE,
  REST_FIXTURE,
  TOP_SCORE_FIXTURE,
  LEDGER_FIXTURE,
  typedIntoFirstParagraph,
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
  coordsAt,
  lineAt,
  settingsMessage,
  postSettings,
  setSettingPosts,
  pressBar,
  barState,
  pressPanel,
  panelState,
  keyLines,
  panelFace,
  rows,
  clickAt,
  dblClickAt,
  paintedAt,
  inkPoints,
};
