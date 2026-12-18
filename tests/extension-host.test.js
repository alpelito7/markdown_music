// Tests for the host side of the VS Code extension (vscode-mdm/extension.js):
// the settings allowlist that guards the webview HTML against injection from a
// workspace settings.json, the write-target choice, and the update/edit/echo
// message protocol. The vscode API is replaced by tests/mocks/vscode.js.
// Run with: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const Module = require("node:module");

// Route require("vscode") to the mock before the extension is loaded.
const MOCK = path.join(__dirname, "mocks", "vscode.js");
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === "vscode") return MOCK;
  return origResolve.call(this, request, ...rest);
};

const vscode = require("vscode");
const ext = require("../vscode-mdm/extension.js");

// Boot the provider against a fake document and webview, returning handles to
// drive it: the messages it posted, a way to deliver webview messages, and
// the mock state. `globalState` is what VS Code keeps for the extension from
// one run to the next (vscode._memento()): a test that hands the same one to
// two boots has closed VS Code and opened it again in between, and one that
// hands none starts on a machine where nothing was ever kept.
function boot(initialText, settings, extensions, uriString, globalState) {
  vscode._reset();
  Object.assign(vscode._state.settings, settings || {});
  if (extensions) vscode._state.extensions = extensions;
  const context = {
    subscriptions: [],
    extensionUri: vscode.Uri.file("/ext"),
    globalState: globalState || vscode._memento(),
  };
  ext.activate(context);
  const provider = vscode._state.registeredProviders[0].provider;
  const h = openPanel(provider, initialText, uriString || "file:///doc.mdm");
  return Object.assign(h, { provider, globalState: context.globalState, context });
}

// A document opened in an editor of the extension already running, with the
// handles boot returns. A second document beside the first is another call
// on the provider boot hands back.
function openPanel(provider, initialText, uri) {
  vscode._state.documents.set(uri, initialText);
  const document = vscode._makeDocument(uri);

  const posted = [];
  let receive = null;
  let disposed = null;
  const webviewPanel = {
    webview: {
      set options(v) {
        this._options = v;
      },
      get options() {
        return this._options;
      },
      set html(v) {
        this._html = v;
      },
      get html() {
        return this._html;
      },
      asWebviewUri: (u) => u,
      cspSource: "vscode-resource:",
      postMessage(msg) {
        posted.push(msg);
        return Promise.resolve(true);
      },
      onDidReceiveMessage(handler) {
        receive = handler;
      },
    },
    // The first group, where a document opens in a window of one.
    viewColumn: 1,
    onDidDispose(handler) {
      disposed = handler;
    },
  };
  provider.resolveCustomTextEditor(document, webviewPanel);
  return {
    document,
    posted,
    receive: (msg) => receive(msg),
    dispose: () => disposed(),
    html: webviewPanel.webview.html,
    options: webviewPanel.webview.options,
  };
}

// The settings the host wrote into a panel's page, which is what the editor
// comes up showing.
function settingsOf(h) {
  return JSON.parse(/window\.MDM_SETTINGS = (\{.*?\});/.exec(h.html)[1]);
}

// The word division the host keeps of its own for the document of a panel,
// read the way VS Code hands it back.
function keptDivision(h) {
  const all = h.globalState.get(ext.DOCUMENT_HYPHENATION) || {};
  return all[h.document.uri.toString()];
}
// ---------- Settings allowlist ----------

test("hostile setting values never reach the webview HTML", () => {
  const h = boot("Body\n", {
    "mdm.theme": '</script><script>alert(1)</script>',
    "mdm.scoreFill": "x y",
    "mdm.staffLines": 42,
    "mdm.scoreAlign": "left; drop",
    "mdm.scoreRows": "longest; drop",
    "mdm.frontMatter": null,
    "mdm.code": "shown; drop",
    "mdm.codeWrap": "wrap; drop",
    "mdm.outline": { shown: true },
    "mdm.outlineWidth": "</script>",
    "mdm.zoom": "</script>",
    // Not its fallback with junk after it, which would come to the
    // fallback whether the allowlist read the value whole or by its head.
    "mdm.scorePanel": "hidden</script>",
    "mdm.favorites": "hidden</script>",
    "mdm.scorePanelFace": "keys; drop",
    "mdm.multicursorMatch": ["substring"],
    "mdm.followPlayhead": 0,
    "mdm.textFont": "roman; drop",
    "mdm.textAlign": "justify; drop",
    "mdm.hyphenation": "auto; drop",
  });
  assert.ok(!h.html.includes("alert(1)"));
  const m = /window\.MDM_SETTINGS = (\{.*?\});/.exec(h.html);
  assert.ok(m, "MDM_SETTINGS must be present");
  assert.deepEqual(JSON.parse(m[1]), {
    theme: "auto",
    scoreFill: "none",
    staffLines: "gray",
    scoreAlign: "center",
    scoreRows: "column",
    frontMatter: "hidden",
    code: "hidden",
    codeWrap: "scroll",
    outline: "hidden",
    favorites: "shown",
    scorePanel: "shown",
    scorePanelFace: "buttons",
    multicursorMatch: "word",
    followPlayhead: "follow",
    textFont: "roman",
    textAlign: "justify",
    hyphenation: "none",
    outlineWidth: 250,
    zoom: 100,
    multiCursorModifier: "alt",
  });
});

test("valid setting values pass through to the webview HTML", () => {
  const h = boot("Body\n", {
    "mdm.theme": "dark",
    "mdm.scoreFill": "brass",
    "mdm.staffLines": "ink",
    "mdm.scoreAlign": "left",
    "mdm.scoreRows": "longest",
    "mdm.frontMatter": "shown",
    "mdm.code": "shown",
    "mdm.codeWrap": "wrap",
    "mdm.outline": "shown",
    "mdm.outlineWidth": 480,
    "mdm.zoom": 125,
    "mdm.scorePanel": "shown",
    "mdm.favorites": "hidden",
    "mdm.scorePanelFace": "keys",
    "mdm.multicursorMatch": "substring",
    "mdm.followPlayhead": "still",
    "mdm.textFont": "sans",
    "mdm.textAlign": "left",
    "mdm.hyphenation": "auto",
  });
  const m = /window\.MDM_SETTINGS = (\{.*?\});/.exec(h.html);
  assert.deepEqual(JSON.parse(m[1]), {
    theme: "dark",
    scoreFill: "brass",
    staffLines: "ink",
    scoreAlign: "left",
    scoreRows: "longest",
    frontMatter: "shown",
    code: "shown",
    codeWrap: "wrap",
    outline: "shown",
    favorites: "hidden",
    scorePanel: "shown",
    scorePanelFace: "keys",
    multicursorMatch: "substring",
    followPlayhead: "still",
    textFont: "sans",
    textAlign: "left",
    hyphenation: "auto",
    outlineWidth: 480,
    zoom: 125,
    multiCursorModifier: "alt",
  });
});

// What a setting comes to with nothing set is the manifest's default in VS
// Code and the allowlist's first word here (readSettings), and the two are one:
// else a settings.json that carries junk (above) would bring up another editor
// than one that carries nothing. Score navigation comes with its side panel
// unless the Side panel row has turned it off (the owner's ask of 2026-10-14),
// and the bar with its row of favorites unless the Favorites row has put it
// away (his picks of 2026-11-16).
test("a setting left unset comes to the default the manifest declares, and the score panel's and the row of favorites' are shown", () => {
  const props = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "vscode-mdm", "package.json"), "utf8")).contributes.configuration.properties;
  const unset = settingsOf(boot("Body\n", {}));
  let read = 0;
  for (const [key, spec] of Object.entries(props)) {
    const name = key.replace(/^mdm\./, "");
    if (!(name in unset)) continue;
    read++;
    assert.equal(unset[name], spec.default, key + " comes to another value than its default");
  }
  assert.equal(read, Object.keys(unset).length - 1, "a setting the page is given is not in the manifest");
  assert.equal(props["mdm.scorePanel"].default, "shown");
  assert.equal(unset.scorePanel, "shown");
  assert.equal(props["mdm.favorites"].default, "shown");
  assert.equal(unset.favorites, "shown");
});

// The width of the outline panel is the one setting that is a number, so it is
// held to a band instead of to a list of words: the two jobs the allowlist does
// (a settings.json carries anything, and these values are written into the
// webview HTML) are done here by a clamp.
test("the outline width is clamped to the band the grip can reach", () => {
  const width = (value) => {
    const h = boot("Body\n", { "mdm.outlineWidth": value });
    return JSON.parse(/window\.MDM_SETTINGS = (\{.*?\});/.exec(h.html)[1]).outlineWidth;
  };
  assert.equal(width(320), 320);
  assert.equal(width(320.6), 321, "a fractional width is rounded");
  assert.equal(width(10), 140, "under the floor");
  assert.equal(width(9000), 1200, "over the ceiling");
  assert.equal(width(undefined), 250, "unset");
  assert.equal(width("320"), 250, "a string is not a width");
  assert.equal(width(NaN), 250);
  assert.equal(width(Infinity), 250);
});

test("setSetting stores a width, clamped, and refuses what is not a number", async () => {
  const h = boot("Body\n", {});
  await h.receive({ type: "setSetting", key: "outlineWidth", value: 3000 });
  await h.receive({ type: "setSetting", key: "outlineWidth", value: 317.4 });
  await h.receive({ type: "setSetting", key: "outlineWidth", value: "320" });
  await h.receive({ type: "setSetting", key: "outlineWidth", value: null });
  assert.deepEqual(
    vscode._state.updates.map((u) => [u.key, u.value]),
    [
      ["mdm.outlineWidth", 1200],
      ["mdm.outlineWidth", 317],
    ]
  );
});

// The zoom is the other number, held to the band of its steps in per cent
// (ZOOM_STEPS in media/main.js): the first and the last of them, a whole per
// cent, and 100 for anything that is not a number, which is the page an
// export prints.
test("the zoom is clamped to the band of its steps, and is 100 unset", () => {
  const zoom = (value) => settingsOf(boot("Body\n", { "mdm.zoom": value })).zoom;
  assert.equal(zoom(125), 125);
  assert.equal(zoom(137), 137, "a zoom between two steps is kept as it is");
  assert.equal(zoom(112.6), 113, "a fractional zoom is rounded");
  assert.equal(zoom(10), 50, "under the floor");
  assert.equal(zoom(1000), 300, "over the ceiling");
  assert.equal(zoom(undefined), 100, "unset");
  assert.equal(zoom("150"), 100, "a string is not a zoom");
  assert.equal(zoom(NaN), 100);
  assert.equal(zoom(-Infinity), 100);
});

test("setSetting stores a zoom, clamped, and refuses what is not a number", async () => {
  const h = boot("Body\n", {});
  await h.receive({ type: "setSetting", key: "zoom", value: 150 });
  await h.receive({ type: "setSetting", key: "zoom", value: 20 });
  await h.receive({ type: "setSetting", key: "zoom", value: "125" });
  await h.receive({ type: "setSetting", key: "zoom", value: {} });
  assert.deepEqual(
    vscode._state.updates.map((u) => [u.key, u.value]),
    [
      ["mdm.zoom", 150],
      ["mdm.zoom", 50],
    ]
  );
});

test("setSetting writes the outline, the row of favorites, the score panel, its face and the Ctrl+D toggle, and no other word", async () => {
  const h = boot("Body\n", {});
  await h.receive({ type: "setSetting", key: "favorites", value: "hidden" });
  await h.receive({ type: "setSetting", key: "favorites", value: "pinned" });
  await h.receive({ type: "setSetting", key: "outline", value: "shown" });
  await h.receive({ type: "setSetting", key: "multicursorMatch", value: "substring" });
  await h.receive({ type: "setSetting", key: "scorePanel", value: "shown" });
  await h.receive({ type: "setSetting", key: "scorePanelFace", value: "keys" });
  await h.receive({ type: "setSetting", key: "outline", value: "peek" });
  await h.receive({ type: "setSetting", key: "multicursorMatch", value: "regex" });
  await h.receive({ type: "setSetting", key: "scorePanel", value: "pinned" });
  await h.receive({ type: "setSetting", key: "scorePanelFace", value: "both" });
  assert.deepEqual(
    vscode._state.updates.map((u) => [u.key, u.value]),
    [
      ["mdm.favorites", "hidden"],
      ["mdm.outline", "shown"],
      ["mdm.multicursorMatch", "substring"],
      ["mdm.scorePanel", "shown"],
      ["mdm.scorePanelFace", "keys"],
    ]
  );
});
test("the webview HTML carries a CSP without eval, and the editor bundle", () => {
  const h = boot("Body\n", {});
  assert.ok(h.html.includes("Content-Security-Policy"));
  assert.ok(h.html.includes("default-src 'none'"));
  const csp = /Content-Security-Policy" content="([^"]*)"/.exec(h.html)[1];
  // CodeMirror, KaTeX and abcjs run without eval; the grant is gone.
  assert.doesNotMatch(csp, /unsafe-eval/);
  // The bundle and KaTeX's stylesheet come from the vendor folder; nothing
  // of the old engine is left in the page.
  assert.ok(h.html.includes("/vendor/cm6/cm6.bundle.js"));
  assert.ok(h.html.includes("/vendor/cm6/katex.min.css"));
  assert.ok(!/vditor/i.test(h.html));
  // The folder of the document is handed over for relative images.
  assert.match(h.html, /window\.MDM_DOC_BASE = "[^"]+"/);
});

test("both image bases are handed over, and the disk root is a resource root", () => {
  const h = boot("Body\n", {}, undefined, "file:///home/me/papers/note.mdm");
  // The folder for a relative path, the root of the filesystem for an
  // absolute one: a figure written by another project is not under the
  // folder of the document, and used to come out as that folder with the
  // absolute path glued behind it.
  const doc = /window\.MDM_DOC_BASE = "([^"]*)"/.exec(h.html)[1];
  const root = /window\.MDM_FILE_BASE = "([^"]*)"/.exec(h.html)[1];
  assert.equal(doc, "/home/me/papers");
  assert.equal(root, "file:///");
  // And the webview is allowed to load from that root, or the URI would be
  // right and the picture still refused.
  const roots = h.options.localResourceRoots.map((u) => u.toString());
  assert.ok(roots.some((r) => /\/media$/.test(r)), "the media folder");
  assert.ok(roots.includes("/home/me/papers"), "the folder of the document");
  assert.ok(roots.includes("file:///"), "the root of the filesystem");
});

test("a document that is not a file on disk gets no filesystem root", () => {
  const h = boot("Body\n", {}, undefined, "untitled:Untitled-1");
  assert.match(h.html, /window\.MDM_FILE_BASE = ""/);
  const roots = h.options.localResourceRoots.map((u) => u.toString());
  assert.ok(!roots.includes("file:///"));
});

test("VS Code's multiCursorModifier is passed along, ctrlCmd or alt", () => {
  const h = boot("Body\n", { "editor.multiCursorModifier": "ctrlCmd" });
  const m = /window\.MDM_SETTINGS = (\{.*?\});/.exec(h.html);
  assert.equal(JSON.parse(m[1]).multiCursorModifier, "ctrlCmd");
  const h2 = boot("Body\n", { "editor.multiCursorModifier": "bogus" });
  const m2 = /window\.MDM_SETTINGS = (\{.*?\});/.exec(h2.html);
  assert.equal(JSON.parse(m2[1]).multiCursorModifier, "alt");
});

// ---------- setSetting ----------

test("setSetting writes an allowed value and picks the Global target", async () => {
  const h = boot("Body\n", {});
  await h.receive({ type: "setSetting", key: "theme", value: "dark" });
  assert.deepEqual(vscode._state.updates, [
    {
      key: "mdm.theme",
      value: "dark",
      target: vscode.ConfigurationTarget.Global,
    },
  ]);
});

test("setSetting keeps writing at Workspace level when pinned there", async () => {
  const h = boot("Body\n", {});
  vscode._state.settingsWorkspace["mdm.theme"] = "light";
  await h.receive({ type: "setSetting", key: "theme", value: "dark" });
  assert.equal(
    vscode._state.updates[0].target,
    vscode.ConfigurationTarget.Workspace
  );
});

test("white is a theme value of its own, not a name to look up", async () => {
  const h = boot("Body\n", { "mdm.theme": "white" });
  const m = /window\.MDM_SETTINGS = (\{.*?\});/.exec(h.html);
  assert.equal(JSON.parse(m[1]).theme, "white");
  await h.receive({ type: "setSetting", key: "theme", value: "white" });
  assert.equal(vscode._state.updates[0].value, "white");
});

test("setSetting drops unknown keys and disallowed values", async () => {
  const h = boot("Body\n", {});
  await h.receive({ type: "setSetting", key: "evil", value: "dark" });
  await h.receive({ type: "setSetting", key: "theme", value: "neon" });
  await h.receive({ type: "setSetting", key: "__proto__", value: "dark" });
  assert.deepEqual(vscode._state.updates, []);
});
// ---------- ready / update ----------

const DOC = "---\ntitle: t\n---\n\nIntro\n\n```{.abc .play}\nX:1\nK:C\nC\n```\n";

// An editor with the source of the header in view, as the setting keeps it
// there (`mdm.frontMatter: shown`, which the YAML button writes): the first
// lines of the text, there to stay. The setting opened every header until
// 2026-10-03, spoke for a day only for a header that draws nothing, and is
// the word on every header again since 2026-10-05 ("mdm.frontMatter: the
// YAML in view", below). A click on the drawn title of a header that is put
// away is the other way in, and what it opens is put away by the carets
// leaving it ("The two ways a titled header is opened").
async function bootOpen(text, settings) {
  const h = boot(text, Object.assign({ "mdm.frontMatter": "shown" }, settings || {}));
  await h.receive({ type: "ready" });
  return h;
}

test("ready is answered with the text as written and the header kept aside", async () => {
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  assert.equal(h.posted.length, 1);
  const msg = h.posted[0];
  assert.equal(msg.type, "update");
  assert.equal(msg.withFrontMatter, false);
  assert.equal(msg.frontMatter, "---\ntitle: t\n---\n");
  // The fence info string is the file's own: nothing is tokenized.
  assert.ok(msg.text.includes("```{.abc .play}\n"));
  assert.ok(!msg.text.includes("title:"));
});

test("the update says how many lines of the file the editor is not being sent", async () => {
  // The editor draws the file's line numbers in its margin, and only the host
  // holds both texts: with the header hidden, DOC's editor text starts at the
  // file's fifth line (three of header, one blank), so the count is four.
  const hidden = boot(DOC, {});
  await hidden.receive({ type: "ready" });
  assert.equal(hidden.posted[0].hiddenLines, 4);
  assert.ok(hidden.posted[0].text.startsWith("Intro\n"));
  // Open, the editor holds the file and there is nothing to count.
  const shown = await bootOpen(DOC);
  assert.equal(shown.posted[shown.posted.length - 1].hiddenLines, 0);
  // A file with no header: the two modes agree and both count nothing.
  const bare = boot("Intro\n", {});
  await bare.receive({ type: "ready" });
  assert.equal(bare.posted[0].hiddenLines, 0);
});

test("the header message opens the header's source and puts it away, and the press is the setting", async () => {
  // A document comes up with the header put away where the setting says
  // nothing (the test above), and the answer to the message is the text in
  // the state asked for.
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  await h.receive({ type: "header", open: true });
  assert.equal(h.posted.length, 2, "one update answers the message");
  let msg = h.posted[1];
  assert.equal(msg.type, "update");
  assert.equal(msg.withFrontMatter, true);
  assert.equal(msg.pinned, true);
  assert.ok(msg.text.startsWith("---\ntitle: t\n---\n"));
  assert.equal(msg.frontMatter, "---\ntitle: t\n---\n");
  // Remembered, where every other button of the bar is, though this header
  // draws a title: one setting for every header (the owner, 2026-10-05).
  assert.deepEqual(vscode._state.updates, [
    { key: "mdm.frontMatter", value: "shown", target: vscode.ConfigurationTarget.Global },
  ]);
  await h.receive({ type: "header", open: false });
  msg = h.posted[2];
  assert.equal(msg.withFrontMatter, false);
  assert.ok(msg.text.startsWith("Intro\n"));
  assert.equal(msg.hiddenLines, 4);
  assert.deepEqual(vscode._state.updates.map((u) => u.value), ["shown", "hidden"]);
  // Anything but `true` puts it away: the value comes off the wire.
  await h.receive({ type: "header", open: true });
  await h.receive({ type: "header", open: "yes" });
  assert.equal(h.posted[h.posted.length - 1].withFrontMatter, false);
  assert.deepEqual(vscode._state.updates.map((u) => u.value), ["shown", "hidden", "shown", "hidden"]);
  // A file with no header has nothing to open and nothing to remember: the
  // button is greyed out there, and a message that comes all the same is
  // answered with the text as it is.
  // Where the reader keeps headers in view it would have turned that off
  // for every document.
  const none = boot("Intro\n", { "mdm.frontMatter": "shown" });
  await none.receive({ type: "ready" });
  await none.receive({ type: "header", open: true });
  assert.equal(last(none).withFrontMatter, false);
  assert.deepEqual(vscode._state.updates, [], "a file with no header wrote the setting");
});

// ---------- The two ways a titled header is opened ----------

// Asked for by the owner on 2026-10-04. A click on the drawn title opens the
// source over the drawing and it goes away when the carets leave it, as a
// table's does; the YAML button shows the source in place of the drawing and
// it stays until the button is pressed again. The webview has the carets,
// so it asks for both, and says which with `peek`; the host answers with
// the text and with `pinned`, which is what the webview draws by (no title
// under a source that is there to stay) and what tells it whether to ask
// for the source to be put away at all.
test("a click on the drawn title opens a source that the carets leaving it put away", async () => {
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  assert.equal(h.posted[0].pinned, false);
  await h.receive({ type: "header", open: true, peek: true });
  assert.equal(h.posted.length, 2, "one update answers the click");
  assert.equal(last(h).withFrontMatter, true);
  assert.equal(last(h).pinned, false, "a source opened by a click came up as one that stays");
  assert.ok(last(h).text.startsWith("---\ntitle: t\n---\n"));
  await h.receive({ type: "header", open: false, peek: true });
  assert.equal(h.posted.length, 3);
  assert.equal(last(h).withFrontMatter, false);
  assert.equal(last(h).pinned, false);
  assert.ok(last(h).text.startsWith("Intro\n"));
  assert.deepEqual(vscode._state.updates, [], "a click on the title wrote a setting");
  // Asked again with nothing open: answered, and nothing changes.
  await h.receive({ type: "header", open: false, peek: true });
  assert.equal(h.posted.length, 4, "the webview waits for an answer either way");
  assert.equal(last(h).withFrontMatter, false);
  // Anything but `true` is not the click's word: the value comes off the
  // wire, and the message is then read as the button's.
  await h.receive({ type: "header", open: true, peek: "yes" });
  assert.equal(last(h).withFrontMatter, true);
  assert.equal(last(h).pinned, true);
});

test("the YAML button shows a source that stays, and the carets leaving it change nothing", async () => {
  const h = boot(DOC, { "mdm.frontMatter": "hidden" });
  await h.receive({ type: "ready" });
  await h.receive({ type: "header", open: true });
  assert.equal(last(h).withFrontMatter, true);
  assert.equal(last(h).pinned, true, "the button's source is not said to stay");
  const from = h.posted.length;
  await h.receive({ type: "header", open: false, peek: true });
  assert.equal(h.posted.length, from + 1, "the webview waits for an answer either way");
  assert.equal(last(h).withFrontMatter, true, "the carets leaving put away what the button shows");
  assert.equal(last(h).pinned, true);
  // A click on the title cannot reach it either: there is no title drawn
  // under a source that stays, and a message that says otherwise is late.
  await h.receive({ type: "header", open: true, peek: true });
  assert.equal(last(h).pinned, true, "a late click took the button's source for its own");
  // The button puts it away.
  await h.receive({ type: "header", open: false });
  assert.equal(last(h).withFrontMatter, false);
  assert.equal(last(h).pinned, false);
  // And pressed over a source a click had opened, it keeps that source.
  await h.receive({ type: "header", open: true, peek: true });
  assert.equal(last(h).pinned, false);
  await h.receive({ type: "header", open: true });
  assert.equal(last(h).withFrontMatter, true);
  assert.equal(last(h).pinned, true);
  await h.receive({ type: "header", open: false, peek: true });
  assert.equal(last(h).withFrontMatter, true);
  // The button's presses are the setting's, and the clicks' are not: one
  // write for each of the three presses, and none for anything asked with
  // `peek`.
  assert.deepEqual(vscode._state.updates.map((u) => u.value), ["shown", "hidden", "shown"]);
});

test("a click opens nothing where there is no title to click on", async () => {
  // A message that names a title the document no longer draws: the header
  // was rewritten beside the editor between the click and its arrival.
  const bare = boot("---\nlang: en\n---\n\nIntro\n", {});
  await bare.receive({ type: "ready" });
  await bare.receive({ type: "header", open: true, peek: true });
  assert.equal(bare.posted.length, 2);
  assert.equal(last(bare).withFrontMatter, false, "a header that draws nothing was opened by a click on its title");
  assert.deepEqual(vscode._state.updates, [], "and the setting was written for it");
  const none = boot("Intro\n", {});
  await none.receive({ type: "ready" });
  await none.receive({ type: "header", open: true, peek: true });
  assert.equal(last(none).withFrontMatter, false);
});

// ---------- mdm.frontMatter: the YAML in view ----------

// One setting for every header, which the YAML button writes (the owner,
// 2026-10-05): `shown` keeps the YAML of a header in view at the head of the
// document, there to stay, and `hidden`, the default, puts it away, where the
// editor draws the title block in its place if the header has one. For a day
// before that it spoke only for a header that draws nothing, and a titled
// one was drawn whatever it said.
const BARE = "---\nlang: en\n---\n\nIntro\n";
const last = (h) => h.posted[h.posted.length - 1];
const settingTouched = () =>
  vscode._state.configurationListeners.forEach((l) =>
    l({ affectsConfiguration: (s) => s === "mdm" || s === "mdm.frontMatter" })
  );

test("mdm.frontMatter keeps a header's YAML in view, whatever the header draws", async () => {
  // A header that draws nothing, a title, a name on its own, an abstract
  // with nothing over it.
  for (const text of [BARE, DOC, "---\nauthor: A\n---\n\nIntro\n", "---\nlang: en\nabstract: Short.\n---\n\nIntro\n"]) {
    const kept = boot(text, { "mdm.frontMatter": "shown" });
    await kept.receive({ type: "ready" });
    assert.equal(kept.posted[0].withFrontMatter, true, text);
    assert.ok(kept.posted[0].text.startsWith("---\n"), text);
    assert.equal(kept.posted[0].hiddenLines, 0);
    assert.equal(settingsOf(kept).frontMatter, "shown");
    // There to stay: the carets leaving it do not put it away.
    assert.equal(kept.posted[0].pinned, true, text);
    await kept.receive({ type: "header", open: false, peek: true });
    assert.equal(last(kept).withFrontMatter, true, "the carets leaving put away a header the setting keeps in view");
    // Put away by default, and for a value that is neither of the two.
    for (const settings of [{}, { "mdm.frontMatter": "hidden" }, { "mdm.frontMatter": "always" }]) {
      const away = boot(text, settings);
      await away.receive({ type: "ready" });
      assert.equal(away.posted[0].withFrontMatter, false, JSON.stringify(settings));
      assert.equal(away.posted[0].pinned, false);
      assert.ok(away.posted[0].text.startsWith("Intro\n"), text);
      assert.equal(settingsOf(away).frontMatter, "hidden");
    }
  }
  // A file with no header has none to keep, and says so.
  const none = boot("Intro\n", { "mdm.frontMatter": "shown" });
  await none.receive({ type: "ready" });
  assert.equal(none.posted[0].withFrontMatter, false);
  assert.equal(none.posted[0].pinned, false);
});

test("the YAML button writes the setting, and every editor follows it", async () => {
  const h = boot(BARE, {});
  await h.receive({ type: "ready" });
  const other = openPanel(h.provider, "---\nlang: es\n---\n\nOtro\n", "file:///other.mdm");
  await other.receive({ type: "ready" });
  const titled = openPanel(h.provider, DOC, "file:///titled.mdm");
  await titled.receive({ type: "ready" });
  const from = h.posted.length;
  await h.receive({ type: "header", open: true });
  // The press is answered at once, before the setting has gone anywhere.
  assert.deepEqual(h.posted.slice(from).map((m) => m.type), ["update"]);
  assert.equal(h.posted[from].withFrontMatter, true);
  assert.equal(h.posted[from].pinned, true);
  assert.ok(h.posted[from].text.startsWith("---\nlang: en\n---\n"));
  // And remembered, where every other button of the bar is.
  assert.deepEqual(vscode._state.updates, [
    { key: "mdm.frontMatter", value: "shown", target: vscode.ConfigurationTarget.Global },
  ]);
  // VS Code then tells every editor (the mock fires nothing by itself).
  settingTouched();
  assert.equal(last(other).withFrontMatter, true, "the other editor did not follow");
  assert.equal(last(other).pinned, true, "and what the setting opened there is not said to stay");
  assert.ok(last(other).text.startsWith("---\nlang: es\n---\n"));
  assert.equal(last(titled).withFrontMatter, true, "a header with a title was left out of the setting");
  assert.equal(last(titled).pinned, true);
  assert.ok(last(titled).text.startsWith("---\ntitle: t\n---\n"));
  assert.equal(last(h).withFrontMatter, true);
  // The same press from the titled document puts them all away, and that is
  // remembered too.
  await titled.receive({ type: "header", open: false });
  assert.equal(last(titled).withFrontMatter, false);
  assert.deepEqual(vscode._state.updates[1], {
    key: "mdm.frontMatter", value: "hidden", target: vscode.ConfigurationTarget.Global,
  });
  settingTouched();
  assert.equal(last(other).withFrontMatter, false);
  assert.equal(last(other).text, "Otro\n");
  assert.equal(last(h).withFrontMatter, false);
  assert.equal(last(h).text, "Intro\n");
});

test("a press that asks for what the setting already says writes nothing", async () => {
  for (const text of [BARE, DOC]) {
    const h = boot(text, { "mdm.frontMatter": "shown" });
    await h.receive({ type: "ready" });
    await h.receive({ type: "header", open: true });
    assert.deepEqual(vscode._state.updates, [], text);
  }
  // A header that the editor typed stays open over a setting that hides
  // them, and the press that puts it away has nothing to change either.
  const typed = boot("Body\n", {});
  await typed.receive({ type: "ready" });
  await typed.receive({ type: "edit", text: "---\nlang: en\n---\n\nBody\n", withFrontMatter: false, seq: 1, base: 1 });
  assert.equal(last(typed).withFrontMatter, true);
  // It has no drawing to go to, so it stays as typed when the carets leave.
  assert.equal(last(typed).pinned, true);
  await typed.receive({ type: "header", open: false, peek: true });
  assert.equal(last(typed).withFrontMatter, true, "a typed header that draws nothing went when the carets left it");
  await typed.receive({ type: "header", open: false });
  assert.equal(last(typed).withFrontMatter, false);
  assert.deepEqual(vscode._state.updates, []);
});

test("the setting, once touched, speaks for every header, and leaves alone what a click has open", async () => {
  // Written in settings.json by hand, or by the button of another editor.
  for (const text of [BARE, DOC]) {
    const h = boot(text, {});
    await h.receive({ type: "ready" });
    vscode._state.settings["mdm.frontMatter"] = "shown";
    settingTouched();
    assert.equal(last(h).type, "update");
    assert.equal(last(h).withFrontMatter, true, text);
    assert.equal(last(h).pinned, true, text);
    vscode._state.settings["mdm.frontMatter"] = "hidden";
    settingTouched();
    assert.equal(last(h).withFrontMatter, false, text);
  }
  // A source a click on the drawn title has open is the carets' to put
  // away: the setting touched to `hidden`, which is what it said, leaves it
  // open, and touched to `shown` it makes it one that stays.
  const clicked = boot(DOC, { "mdm.frontMatter": "hidden" });
  await clicked.receive({ type: "ready" });
  await clicked.receive({ type: "header", open: true, peek: true });
  settingTouched();
  assert.equal(last(clicked).withFrontMatter, true, "the setting closed a source a click had open");
  assert.equal(last(clicked).pinned, false);
  vscode._state.settings["mdm.frontMatter"] = "shown";
  settingTouched();
  assert.equal(last(clicked).withFrontMatter, true);
  assert.equal(last(clicked).pinned, true, "a source a click had open was not made to stay by the setting");
  await clicked.receive({ type: "header", open: false, peek: true });
  assert.equal(last(clicked).withFrontMatter, true);
  // Another setting changing is not this one touched: a typed header kept
  // open over `hidden` stays where it is.
  const typed = boot("Body\n", {});
  await typed.receive({ type: "ready" });
  await typed.receive({ type: "edit", text: "---\nlang: en\n---\n\nBody\n", withFrontMatter: false, seq: 1, base: 1 });
  vscode._state.settings["mdm.outline"] = "shown";
  vscode._state.configurationListeners.forEach((l) => l({ affectsConfiguration: (s) => s === "mdm" }));
  assert.equal(last(typed).withFrontMatter, true);
  // And this one touched puts it away, as it does any header that stays.
  settingTouched();
  assert.equal(last(typed).withFrontMatter, false);
});

test("a header written into a file beside the editor comes into view where headers are kept, and not otherwise", async () => {
  for (const [setting, open] of [["shown", true], ["hidden", false]]) {
    for (const header of ["---\nlang: en\n---\n", "---\ntitle: t\n---\n"]) {
      const h = boot("Intro\n", { "mdm.frontMatter": setting });
      await h.receive({ type: "ready" });
      assert.equal(h.posted[0].withFrontMatter, false);
      vscode._state.documents.set("file:///doc.mdm", header + "\nIntro\n");
      vscode._state.textDocumentListeners.forEach((l) => l({ document: h.document }));
      assert.equal(last(h).withFrontMatter, open, setting + " " + header);
      assert.equal(last(h).pinned, open, setting + " " + header);
      assert.equal(last(h).text.startsWith("---\n"), open, setting + " " + header);
      // Brought out when it is written, not at every change of a document
      // that has one: put away by the button, it stays put away through
      // what is written next.
      if (open) {
        await h.receive({ type: "header", open: false });
        vscode._state.documents.set("file:///doc.mdm", header + "\nIntro, and more\n");
        vscode._state.textDocumentListeners.forEach((l) => l({ document: h.document }));
        assert.equal(last(h).withFrontMatter, false, "the header came out again at the next change");
      }
    }
  }
  // A title taken out of a header a click has open, in the text editor
  // beside this one: it is still the carets' to put away, with no patch of
  // the file's lines sent across a change that opened or closed nothing.
  const untitled = DOC.replace("title: t\n", "lang: en\n");
  const change = { range: { start: { line: 1, character: 0 }, end: { line: 1, character: 8 } }, text: "lang: en" };
  const peeked = boot(DOC, {});
  await peeked.receive({ type: "ready" });
  await peeked.receive({ type: "header", open: true, peek: true });
  vscode._state.documents.set("file:///doc.mdm", untitled);
  vscode._state.textDocumentListeners.forEach((l) => l({ document: peeked.document, contentChanges: [change] }));
  assert.equal(last(peeked).withFrontMatter, true);
  assert.equal(last(peeked).pinned, false);
  await peeked.receive({ type: "header", open: false, peek: true });
  assert.equal(last(peeked).withFrontMatter, false);
  // And a header taken out of the file altogether leaves none open, so the
  // one written there next comes up as any other does: put away where a
  // click had the first one open, and in view where headers are kept.
  for (const [setting, back] of [["hidden", false], ["shown", true]]) {
    const h = boot(DOC, { "mdm.frontMatter": setting });
    await h.receive({ type: "ready" });
    if (setting === "hidden") await h.receive({ type: "header", open: true, peek: true });
    assert.equal(last(h).withFrontMatter, true, setting);
    vscode._state.documents.set("file:///doc.mdm", "Intro\n");
    vscode._state.textDocumentListeners.forEach((l) => l({ document: h.document }));
    // Nor is it said to stay, the header that did having gone.
    assert.equal(last(h).withFrontMatter, false, setting);
    assert.equal(last(h).pinned, false, setting);
    vscode._state.documents.set("file:///doc.mdm", DOC);
    vscode._state.textDocumentListeners.forEach((l) => l({ document: h.document }));
    assert.equal(last(h).withFrontMatter, back, setting);
    assert.equal(last(h).pinned, back, setting);
  }
});

test("a header typed after the open one was deleted stays on screen", async () => {
  // The editor still writes as though its text held a header, the file has
  // none, and the one typed next used to be lifted off the screen by the
  // echo once a document with no header counted as having none open.
  const h = await bootOpen(DOC);
  await h.receive({ type: "edit", text: "Intro\n", withFrontMatter: true, seq: 1, base: 1 });
  assert.equal(h.document.getText(), "Intro\n");
  const typed = "---\ntitle: again\n---\n\nIntro\n";
  const from = h.posted.length;
  await h.receive({ type: "edit", text: typed, withFrontMatter: true, seq: 2, base: 2 });
  assert.equal(h.document.getText(), typed);
  const update = h.posted.slice(from).filter((m) => m.type === "update");
  assert.equal(update.length, 1, "the editor was not told of the header it now has");
  assert.equal(update[0].withFrontMatter, true);
  assert.equal(update[0].text, typed);
  assert.equal(update[0].frontMatter, "---\ntitle: again\n---\n");
});

test("a typed header that draws a title goes to its drawing when the carets leave it, where headers are put away", async () => {
  // As a table just typed does: it is open as a click on its title would
  // have left it. Into a file that had no header, and into one whose header
  // a click had open and the edit before took out.
  for (const had of [false, true]) {
    const h = boot(had ? DOC : "Intro\n", {});
    await h.receive({ type: "ready" });
    if (had) await h.receive({ type: "header", open: true, peek: true });
    await h.receive({ type: "edit", text: "Intro\n", withFrontMatter: true, seq: 1, base: 1 });
    const typed = "---\ntitle: again\n---\n\nIntro\n";
    await h.receive({ type: "edit", text: typed, withFrontMatter: true, seq: 2, base: 2 });
    const update = h.posted.filter((m) => m.type === "update").pop();
    assert.equal(update.withFrontMatter, true);
    assert.equal(update.pinned, false, "a typed header with a title came up as one that stays");
    await h.receive({ type: "header", open: false, peek: true });
    assert.equal(last(h).withFrontMatter, false);
    assert.equal(last(h).text, "Intro\n");
    assert.equal(h.document.getText(), typed, "putting the header away changed the file");
    assert.deepEqual(vscode._state.updates, [], "a typed header wrote the setting");
  }
  // Where headers are kept in view it stays, as any header does there.
  const kept = boot("Intro\n", { "mdm.frontMatter": "shown" });
  await kept.receive({ type: "ready" });
  const typed = "---\ntitle: again\n---\n\nIntro\n";
  await kept.receive({ type: "edit", text: typed, withFrontMatter: false, seq: 1, base: 1 });
  assert.equal(last(kept).withFrontMatter, true);
  assert.equal(last(kept).pinned, true, "a typed header was not kept in view where headers are");
  await kept.receive({ type: "header", open: false, peek: true });
  assert.equal(last(kept).withFrontMatter, true);
});

// ---------- edit / echo ----------

test("an edit is written to the document with fences and header restored", async () => {
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  const editorText = h.posted[0].text.replace("Intro", "Edited");
  await h.receive({ type: "edit", text: editorText, withFrontMatter: false });
  assert.equal(h.document.getText(), DOC.replace("Intro", "Edited"));
});

test("a converged edit gets no echo (the first-Enter regression)", async () => {
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  const before = h.posted.length;
  const editorText = h.posted[0].text.replace("Intro", "Edited");
  await h.receive({ type: "edit", text: editorText, withFrontMatter: false });
  // No update message may follow the edit: an unconditional echo is what used
  // to destroy the fresh empty paragraph a first Enter creates.
  assert.equal(h.posted.length, before);
});

test("an identical edit does not touch the document at all", async () => {
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  const changes = [];
  vscode._state.textDocumentListeners.push((e) => changes.push(e));
  await h.receive({
    type: "edit",
    text: h.posted[0].text,
    withFrontMatter: false,
  });
  assert.equal(changes.length, 0);
});

test("blank lines typed at the head of the body stay in the editor, with no echo", async () => {
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  const before = h.posted.length;
  // With the header hidden the host keeps one blank line under it and no
  // more, so the two typed at the very top of the body are the editor's and
  // the file carries them past its own. They used to join the gap on disk,
  // and the host echoed back the body without them, so the editor went on
  // showing the body from its first line of text whatever was typed.
  await h.receive({
    type: "edit",
    text: "\n\nBody\n",
    withFrontMatter: false,
  });
  assert.equal(h.document.getText(), "---\ntitle: t\n---\n\n\n\nBody\n");
  assert.equal(h.posted.length, before, "the host answered an edit it holds as sent");
});

test("an edit carrying its seq is acknowledged with the version it produced", async () => {
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  assert.equal(h.posted[0].version, 1, "the update names the document's version");
  const editorText = h.posted[0].text.replace("Intro", "Edited");
  await h.receive({ type: "edit", text: editorText, withFrontMatter: false, seq: 5, base: 1 });
  assert.equal(h.document.getText(), DOC.replace("Intro", "Edited"));
  const ack = h.posted[h.posted.length - 1];
  assert.deepEqual(ack, { type: "applied", seq: 5, version: 2 });
  // The next edit is based on the version its own edit made: applied.
  await h.receive({ type: "edit", text: editorText + "More\n", withFrontMatter: false, seq: 6, base: 2 });
  assert.equal(h.document.getText(), DOC.replace("Intro", "Edited") + "More\n");
  assert.deepEqual(h.posted[h.posted.length - 1], { type: "applied", seq: 6, version: 3 });
});

test("an edit is written over the stretch that changed and not over the whole document (G092)", async () => {
  for (const eol of ["\n", "\r\n"]) {
    const disk = DOC.replace(/\n/g, eol);
    const h = boot(disk, {});
    await h.receive({ type: "ready" });
    const editorText = h.posted[0].text.replace("Intro", "Edited");
    await h.receive({ type: "edit", text: editorText, withFrontMatter: false, seq: 1, base: 1 });
    assert.equal(h.document.getText(), disk.replace("Intro", "Edited"));
    const written = vscode._state.appliedEdits;
    assert.equal(written.length, 1);
    // "Intro" and "Edited" share no head and no tail but the word's place.
    assert.deepEqual([written[0].replaced, written[0].newText], ["Intro", "Edited"], JSON.stringify(eol));
    // A line added at the end goes in with the file's own line ending.
    await h.receive({ type: "edit", text: editorText + "Last\n", withFrontMatter: false, seq: 2, base: 2 });
    assert.equal(h.document.getText(), disk.replace("Intro", "Edited") + "Last" + eol);
    assert.equal(vscode._state.appliedEdits[1].newText, "Last" + eol);
  }
});

test("the stretch two texts differ over never parts a CR from its LF nor a surrogate pair", () => {
  const span = ext.changedSpan;
  assert.deepEqual(span("abc", "abc"), { from: 3, to: 3, insert: "" });
  assert.deepEqual(span("one two", "one 2 two"), { from: 4, to: 4, insert: "2 " });
  assert.deepEqual(span("a\r\nb", "a\r\n\r\nb"), { from: 3, to: 3, insert: "\r\n" });
  assert.deepEqual(span("a\r\nb", "a\rb"), { from: 1, to: 3, insert: "\r" });
  assert.deepEqual(span("x\ud83c\udfb5y", "x\ud83c\udfb6y"), { from: 1, to: 3, insert: "\ud83c\udfb6" });
  // Rows alike: the change is one row, wherever in the run it is read.
  assert.deepEqual(span("row\nrow\n", "row\nrow\nrow\n"), { from: 8, to: 8, insert: "row\n" });
});

test("an outside change is told to the webview with its range, in the editor's own lines (G090)", async () => {
  // DOC keeps four lines back: the header and the blank line under it.
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  assert.equal(h.posted[0].hiddenLines, 4);
  // A line put in above "Intro", which is line 4 of the file and line 0 of
  // the editor. The range is the one VS Code names: in the file as it was.
  const range = { start: { line: 4, character: 0 }, end: { line: 4, character: 0 } };
  vscode._setText("file:///doc.mdm", DOC.replace("Intro", "Intro\nIntro"), [{ range, text: "Intro\r\n" }]);
  let update = h.posted[h.posted.length - 1];
  assert.equal(update.type, "update");
  assert.deepEqual(update.changes, [{ from: { line: 0, ch: 0 }, to: { line: 0, ch: 0 }, text: "Intro\n" }]);
  // One that reaches into the lines the editor does not hold names no
  // range, and neither does an event without any: the texts are compared.
  const inHeader = { start: { line: 1, character: 7 }, end: { line: 1, character: 8 } };
  vscode._setText("file:///doc.mdm", DOC.replace("title: t", "title: T"), [{ range: inHeader, text: "T" }]);
  update = h.posted[h.posted.length - 1];
  assert.equal(update.changes, undefined);
  vscode._setText("file:///doc.mdm", DOC + "Outside.\n");
  assert.equal(h.posted[h.posted.length - 1].changes, undefined);
  assert.equal(ext.editorChanges([], 0), undefined);
});

test("an edit based on a version an outside change has moved past is not written", async () => {
  // The text editor beside this one changed the file; an edit the webview
  // wrote without knowing would put the file back the way the webview saw
  // it. The document goes back instead, and the merge the webview sends on
  // that version lands.
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  vscode._setText("file:///doc.mdm", DOC + "Outside.\n");
  const update = h.posted[h.posted.length - 1];
  assert.equal(update.type, "update");
  assert.equal(update.version, 2);
  const before = h.posted.length;
  const stale = h.posted[0].text.replace("Intro", "Edited");
  await h.receive({ type: "edit", text: stale, withFrontMatter: false, seq: 1, base: 1 });
  assert.equal(h.document.getText(), DOC + "Outside.\n", "the stale text is not written");
  assert.equal(h.posted.length, before + 1);
  assert.equal(h.posted[before].type, "update");
  assert.equal(h.posted[before].version, 2);
  assert.ok(h.posted[before].text.includes("Outside."));
  const merged = update.text.replace("Intro", "Edited");
  await h.receive({ type: "edit", text: merged, withFrontMatter: false, seq: 2, base: 2 });
  assert.equal(h.document.getText(), DOC.replace("Intro", "Edited") + "Outside.\n");
  assert.deepEqual(h.posted[h.posted.length - 1], { type: "applied", seq: 2, version: 3 });
});

test("an edit with no base, as an older editor sends it, is written as before", async () => {
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  vscode._setText("file:///doc.mdm", DOC + "Outside.\n");
  const before = h.posted.length;
  await h.receive({ type: "edit", text: "Body\n", withFrontMatter: false });
  assert.equal(h.document.getText(), "---\ntitle: t\n---\n\nBody\n");
  assert.equal(h.posted.length, before, "no acknowledgement for an edit that carries no seq");
});

test("a save waits for the edit the webview was holding back", async () => {
  // The webview posts a keystroke 300 ms after it is made; a save inside
  // that window used to write the file without it. The host asks for what
  // is held, the webview posts the edit and then says it is done, and the
  // save goes on once the edit is in the document.
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  const before = h.posted.length;
  let saved = false;
  const saving = vscode._willSave("file:///doc.mdm").then(() => {
    saved = true;
  });
  const ask = h.posted[before];
  assert.equal(ask.type, "flush");
  assert.equal(typeof ask.id, "number");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(saved, false, "the save is held while nothing has answered");
  const editorText = h.posted[0].text.replace("Intro", "Late");
  const edit = h.receive({ type: "edit", text: editorText, withFrontMatter: false, seq: 1, base: 1 });
  const answer = h.receive({ type: "flushed", id: ask.id });
  await Promise.all([edit, answer]);
  await saving;
  assert.equal(h.document.getText(), DOC.replace("Intro", "Late"));
});

test("a save is held no longer than a moment for a webview that never answers", async () => {
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  const started = Date.now();
  await vscode._willSave("file:///doc.mdm");
  const held = Date.now() - started;
  assert.ok(held >= 900 && held < 3000, "held for " + held + " ms");
});

test("a save of another document asks this webview for nothing", async () => {
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  const before = h.posted.length;
  vscode._state.documents.set("file:///other.mdm", "Other\n");
  await vscode._willSave("file:///other.mdm");
  assert.equal(h.posted.length, before);
});

test("a header typed into a header-less file while headers are hidden stays on screen and in the file", async () => {
  // The edit is written as it came, and the file has a header now. Mapping
  // the text back under the setting would strip it and the echo would take
  // the typed lines off the screen: instead the editor is told its text
  // carries the header from here, until the setting is touched.
  const h = boot("Body\n", {});
  await h.receive({ type: "ready" });
  assert.equal(h.posted[0].withFrontMatter, false);
  const typed = "---\ntitle: typed\n---\n\nBody\n";
  const before = h.posted.length;
  await h.receive({ type: "edit", text: typed, withFrontMatter: false, seq: 1, base: 1 });
  assert.equal(h.document.getText(), typed);
  const after = h.posted.slice(before);
  assert.deepEqual(after.map((m) => m.type), ["applied", "update"]);
  assert.equal(after[1].text, typed, "the header stays in the editor's text");
  assert.equal(after[1].withFrontMatter, true);
  // With a title to draw, it is open as a click on that title leaves it.
  assert.equal(after[1].pinned, false);
  assert.equal(after[1].hiddenLines, 0);
  // An edit made on that text is read as carrying the header, not doubled.
  await h.receive({ type: "edit", text: typed + "More\n", withFrontMatter: true, seq: 2, base: 2 });
  assert.equal(h.document.getText(), typed + "More\n");
  // The button offers to hide it, and a press does.
  const pressed = h.posted.length;
  await h.receive({ type: "header", open: false });
  const back = h.posted.slice(pressed);
  assert.deepEqual(back.map((m) => m.type), ["update"]);
  assert.equal(back[0].withFrontMatter, false);
  assert.equal(back[0].text, "Body\nMore\n");
  assert.equal(back[0].hiddenLines, 4);
});

// ---------- CRLF (the caret jump on Windows) ----------

// A .mdm written on Windows has CRLF endings, and the editor is CodeMirror,
// which holds no CR. Handed the file as it was, it sent LF back, and the
// host's own view of the document (getText is the lines joined with the
// document's EOL) came back CRLF: the edit never matched what was sent, so
// every keystroke was echoed and the editor rewrote itself from the first CR
// on. The caret landed at the end of line 1 and the document gained a blank
// line per echo, which is what the user saw as "the cursor goes mad and types
// Enter by itself".
const CRLF_DOC = DOC.replace(/\n/g, "\r\n");

test("a CRLF document reaches the editor in LF, header and all", async () => {
  const h = boot(CRLF_DOC, {});
  await h.receive({ type: "ready" });
  assert.ok(!h.posted[0].text.includes("\r"));
  assert.ok(!h.posted[0].frontMatter.includes("\r"));
  const shown = await bootOpen(CRLF_DOC);
  const open = shown.posted[shown.posted.length - 1];
  assert.equal(open.withFrontMatter, true);
  assert.ok(!open.text.includes("\r"));
});

test("an edit on a CRLF document is written back with its CRLFs", async () => {
  const h = boot(CRLF_DOC, {});
  await h.receive({ type: "ready" });
  const editorText = h.posted[0].text.replace("Intro", "Edited");
  await h.receive({ type: "edit", text: editorText, withFrontMatter: false });
  assert.equal(h.document.getText(), CRLF_DOC.replace("Intro", "Edited"));
  // Read raw, out of the mock's store rather than through the document:
  // getText() is the mirror, which glues the document's EOL back on and so
  // says nothing about what the host actually wrote.
  const written = vscode._state.documents.get(h.document.uri.toString());
  assert.equal(written, CRLF_DOC.replace("Intro", "Edited"));
  assert.ok(!/[^\r]\n/.test(written), "an LF was written into a CRLF file");
});

test("a converged edit on a CRLF document gets no echo", async () => {
  const h = boot(CRLF_DOC, {});
  await h.receive({ type: "ready" });
  const before = h.posted.length;
  const editorText = h.posted[0].text.replace("Intro", "Edited");
  await h.receive({ type: "edit", text: editorText, withFrontMatter: false });
  assert.equal(h.posted.length, before);
});

test("an identical edit does not touch a CRLF document either", async () => {
  const h = boot(CRLF_DOC, {});
  await h.receive({ type: "ready" });
  const changes = [];
  vscode._state.textDocumentListeners.push((e) => changes.push(e));
  await h.receive({
    type: "edit",
    text: h.posted[0].text,
    withFrontMatter: false,
  });
  assert.equal(changes.length, 0);
});

test("a CRLF document typed into over and over neither grows nor echoes", async () => {
  const h = boot(CRLF_DOC, {});
  await h.receive({ type: "ready" });
  let text = h.posted[0].text;
  const before = h.posted.length;
  for (let i = 0; i < 5; i++) {
    text = text + "x\n";
    await h.receive({ type: "edit", text: text, withFrontMatter: false });
  }
  assert.equal(h.posted.length, before, "the host echoed");
  assert.equal(h.document.getText(), CRLF_DOC + "x\r\n".repeat(5));
});

test("an edit made with the header open is honoured after the header is put away", async () => {
  // The withFrontMatter flag travels with the text: an edit written while the
  // header was open must not be read as a text without one.
  const h = await bootOpen(DOC);
  const editorText = h.posted[h.posted.length - 1].text.replace("Intro", "Edited");
  await h.receive({ type: "header", open: false });
  await h.receive({ type: "edit", text: editorText, withFrontMatter: true });
  assert.equal(h.document.getText(), DOC.replace("Intro", "Edited"));
});

// ---------- external changes and configuration ----------

test("an external document change is forwarded to the webview", async () => {
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  const before = h.posted.length;
  const newText = DOC.replace("Intro", "External");
  vscode._state.documents.set("file:///doc.mdm", newText);
  vscode._state.textDocumentListeners.forEach((l) =>
    l({ document: h.document })
  );
  assert.equal(h.posted.length, before + 1);
  assert.ok(h.posted[h.posted.length - 1].text.includes("External"));
});

test("changes to other documents are ignored", async () => {
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  const before = h.posted.length;
  const other = vscode._makeDocument("file:///other.mdm");
  vscode._state.textDocumentListeners.forEach((l) => l({ document: other }));
  assert.equal(h.posted.length, before);
});

test("an mdm configuration change posts settings and the document behind them", async () => {
  const h = await bootOpen(DOC);
  const before = h.posted.length;
  vscode._state.settings["mdm.outline"] = "shown";
  vscode._state.configurationListeners.forEach((l) =>
    l({ affectsConfiguration: (s) => s === "mdm" })
  );
  assert.equal(h.posted.length, before + 2);
  const settingsMsg = h.posted[before];
  assert.equal(settingsMsg.type, "settings");
  assert.equal(settingsMsg.settings.outline, "shown");
  // The update still says what this editor is showing of the header, which
  // no setting decides: open here, and left open.
  const update = h.posted[before + 1];
  assert.equal(update.type, "update");
  assert.equal(update.withFrontMatter, true);
  assert.ok(update.text.startsWith("---\ntitle: t\n---\n"));
});

test("non-mdm configuration changes are ignored", async () => {
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  const before = h.posted.length;
  vscode._state.configurationListeners.forEach((l) =>
    l({ affectsConfiguration: () => false })
  );
  assert.equal(h.posted.length, before);
});

test("disposing the panel unsubscribes every listener", async () => {
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  // One text listener and the save listener are the extension's own, for
  // the pictures a document was given (restorePictures, sweepPictures): they
  // live as long as the extension, in its subscriptions, and the panel's
  // text listener is the second.
  assert.equal(vscode._state.textDocumentListeners.length, 2);
  assert.equal(vscode._state.didSaveListeners.length, 1);
  assert.equal(vscode._state.configurationListeners.length, 1);
  assert.equal(vscode._state.colorThemeListeners.length, 1);
  h.dispose();
  assert.equal(vscode._state.textDocumentListeners.length, 1);
  assert.equal(vscode._state.configurationListeners.length, 0);
  assert.equal(vscode._state.colorThemeListeners.length, 0);
  h.context.subscriptions.forEach((s) => s && s.dispose && s.dispose());
  assert.equal(vscode._state.textDocumentListeners.length, 0);
  assert.equal(vscode._state.didSaveListeners.length, 0);
});

// ---------- Word division is the document's own ----------

// Every other button of the bar is the editor's, one value in settings.json
// for all the documents at once. Word division is the document's, because a
// reader keeps documents in several languages (the owner, 2026-09-11), so
// mdm.hyphenation is where a document starts and what it was left on is kept
// in globalState under the document's URI. Two boots on one globalState are
// VS Code closed and opened again between them; the same case with the
// editor in Chrome is webview-memory.test.js.
test("the division of one document is not another's, and comes back with it", async () => {
  const memory = vscode._memento();
  const a = boot(DOC, {}, undefined, "file:///a.mdm", memory);
  await a.receive({ type: "setSetting", key: "hyphenation", value: "auto" });
  assert.equal(keptDivision(a), "auto");
  assert.deepEqual(vscode._state.updates, [], "the division went into settings.json");
  // The editor that pressed it is told, since no setting changed for the
  // configuration listener to carry.
  const told = a.posted.filter((m) => m.type === "settings").pop();
  assert.equal(told.settings.hyphenation, "auto");
  a.dispose();

  const b = boot(DOC, {}, undefined, "file:///b.mdm", memory);
  assert.equal(settingsOf(b).hyphenation, "none", "another document took its division");
  b.dispose();

  const again = boot(DOC, {}, undefined, "file:///a.mdm", memory);
  assert.equal(settingsOf(again).hyphenation, "auto", "the document came back whole");
});

test("a division pressed in one document leaves the document beside it alone", async () => {
  const a = boot(DOC, {}, undefined, "file:///a.mdm");
  const b = openPanel(a.provider, DOC, "file:///b.mdm");
  await a.receive({ type: "ready" });
  await b.receive({ type: "ready" });
  a.posted.length = 0;
  b.posted.length = 0;
  await a.receive({ type: "setSetting", key: "hyphenation", value: "auto" });
  assert.deepEqual(b.posted, [], "the document beside was told of a press it did not have");
  assert.equal(a.posted.filter((m) => m.type === "settings").pop().settings.hyphenation, "auto");
  // A look, on the other hand, is the editor's: it goes to settings.json and
  // reaches both editors, each with its own division over it.
  await a.receive({ type: "setSetting", key: "staffLines", value: "ink" });
  assert.deepEqual(
    vscode._state.updates.map((u) => [u.key, u.value]),
    [["mdm.staffLines", "ink"]]
  );
  a.posted.length = 0;
  b.posted.length = 0;
  vscode._state.configurationListeners.forEach((l) =>
    l({ affectsConfiguration: (s) => s === "mdm" })
  );
  const toldA = a.posted.find((m) => m.type === "settings").settings;
  const toldB = b.posted.find((m) => m.type === "settings").settings;
  assert.deepEqual([toldA.staffLines, toldB.staffLines], ["ink", "ink"]);
  assert.deepEqual([toldA.hyphenation, toldB.hyphenation], ["auto", "none"]);
  a.dispose();
  b.dispose();
});

test("mdm.hyphenation is where a document starts, and what it was left on outranks it", async () => {
  const memory = vscode._memento();
  const on = { "mdm.hyphenation": "auto" };
  const a = boot(DOC, on, undefined, "file:///a.mdm", memory);
  assert.equal(settingsOf(a).hyphenation, "auto", "the setting was not where the document started");
  await a.receive({ type: "setSetting", key: "hyphenation", value: "none" });
  a.posted.length = 0;
  vscode._state.configurationListeners.forEach((l) =>
    l({ affectsConfiguration: (s) => s === "mdm" })
  );
  assert.equal(
    a.posted.find((m) => m.type === "settings").settings.hyphenation,
    "none",
    "the setting outranked what the document was left on"
  );
  a.dispose();
  const again = boot(DOC, on, undefined, "file:///a.mdm", memory);
  assert.equal(settingsOf(again).hyphenation, "none");
});

test("a division kept for a document meets the allowlist on its way into the HTML", async () => {
  // Kept by an older version, or by a hand in the storage: whatever it holds,
  // the page is only ever given a value on the list, and one that is not
  // falls back to the setting under it.
  const memory = vscode._memento();
  for (const junk of ["auto; drop", 42, null, { auto: true }]) {
    await memory.update(ext.DOCUMENT_HYPHENATION, { "file:///doc.mdm": junk });
    const h = boot("Body\n", { "mdm.hyphenation": "auto" }, undefined, undefined, memory);
    assert.equal(settingsOf(h).hyphenation, "auto", JSON.stringify(junk) + " reached the page");
    assert.ok(!h.html.includes("drop"));
  }
  // And a memory that is not an object of URIs reads as nothing kept, with
  // the next press starting it again.
  for (const junk of ["junk", 7, ["file:///doc.mdm"], null]) {
    await memory.update(ext.DOCUMENT_HYPHENATION, junk);
    const h = boot("Body\n", {}, undefined, undefined, memory);
    assert.equal(settingsOf(h).hyphenation, "none", JSON.stringify(junk) + " was read as a division");
    await h.receive({ type: "setSetting", key: "hyphenation", value: "auto" });
    assert.equal(keptDivision(h), "auto");
  }
});

test("the documents whose division was used longest ago are the ones forgotten", async () => {
  const memory = vscode._memento();
  const old = {};
  for (let i = 0; i < ext.DOCUMENTS_KEPT; i++) old["file:///old/" + i + ".mdm"] = "auto";
  await memory.update(ext.DOCUMENT_HYPHENATION, old);
  // Opening one that keeps a division counts as using it, and opening one
  // that keeps none adds nothing.
  boot("Body\n", {}, undefined, "file:///old/0.mdm", memory).dispose();
  boot("Body\n", {}, undefined, "file:///never-pressed.mdm", memory).dispose();
  await settle();
  const fresh = boot("Body\n", {}, undefined, "file:///new.mdm", memory);
  await fresh.receive({ type: "setSetting", key: "hyphenation", value: "auto" });
  const uris = Object.keys(memory.get(ext.DOCUMENT_HYPHENATION));
  assert.equal(uris.length, ext.DOCUMENTS_KEPT);
  assert.ok(uris.includes("file:///old/0.mdm"), "a document just opened was forgotten");
  assert.ok(!uris.includes("file:///old/1.mdm"), "the one used longest ago was kept");
  assert.ok(!uris.includes("file:///never-pressed.mdm"), "a document with nothing to keep was kept");
  assert.equal(uris[uris.length - 1], "file:///new.mdm");
  // And the one forgotten opens on the setting again.
  const gone = boot("Body\n", {}, undefined, "file:///old/1.mdm", memory);
  assert.equal(settingsOf(gone).hyphenation, "none");
});
// ---------- Syntax palette ----------

// A theme contributed the way the built-in ones are, with its file on the
// real disk so that the extension reads it as it would in VS Code. The
// folders go when the file's tests are done: left behind, each run of the
// suite added about fifteen mdm-theme-* folders to the system's temp
// directory, and 562 had piled up there by 2026-09-11.
const THEME_DIRS = [];
test.after(() => {
  for (const dir of THEME_DIRS) fs.rmSync(dir, { recursive: true, force: true });
});
function seedTheme(stringColor) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-theme-"));
  THEME_DIRS.push(dir);
  fs.mkdirSync(path.join(dir, "themes"));
  fs.writeFileSync(
    path.join(dir, "themes", "t.json"),
    JSON.stringify({
      type: "dark",
      colors: { "editor.foreground": "#f8f8f2", "editor.background": "#272822" },
      tokenColors: [{ scope: "string", settings: { foreground: stringColor } }],
    })
  );
  return [
    {
      extensionPath: dir,
      packageJSON: {
        contributes: {
          themes: [
            { id: "Test Theme", uiTheme: "vs-dark", path: "./themes/t.json" },
          ],
        },
      },
    },
  ];
}

const THEME_IN_USE = { "workbench.colorTheme": "Test Theme" };

test("the webview HTML carries the palette of the theme in use", async () => {
  const h = boot(DOC, THEME_IN_USE, seedTheme("#e6db74"));
  assert.match(h.html, /window\.MDM_PALETTE = \{"palette":\{"kind":"dark"/);
  assert.match(h.html, /"string":"#e6db74"/);
  h.dispose();
});

test("the installed themes travel to the webview for the toolbar menu", async () => {
  const h = boot(DOC, {}, seedTheme("#e6db74"));
  const m = /window\.MDM_THEMES = (\[.*?\]);/.exec(h.html);
  assert.ok(m, "MDM_THEMES must be present");
  assert.deepEqual(JSON.parse(m[1]), [{ name: "Test Theme", kind: "dark" }]);
  h.dispose();
});

test("mdm.theme accepts the name of an installed theme, and its palette wins", async () => {
  const installed = seedTheme("#e6db74");
  const h = boot(
    DOC,
    { "mdm.theme": "Test Theme", "workbench.colorTheme": "Something Else" },
    installed
  );
  const m = /window\.MDM_SETTINGS = (\{.*?\});/.exec(h.html);
  assert.equal(JSON.parse(m[1]).theme, "Test Theme");
  // The palette is the chosen theme's, not the one VS Code is showing, and it
  // carries the side the editor has to follow.
  const p = /window\.MDM_PALETTE = (\{.*\});/.exec(h.html);
  const payload = JSON.parse(p[1]);
  assert.equal(payload.side, "dark");
  assert.equal(payload.palette.colors.string, "#e6db74");
  h.dispose();
});

test("a theme name nobody contributes falls back to auto", async () => {
  const h = boot(DOC, { "mdm.theme": "Neon Dreams" }, seedTheme("#e6db74"));
  const m = /window\.MDM_SETTINGS = (\{.*?\});/.exec(h.html);
  assert.equal(JSON.parse(m[1]).theme, "auto");
  h.dispose();
});

test("setSetting writes a theme name and refuses one that is not installed", async () => {
  const h = boot(DOC, {}, seedTheme("#e6db74"));
  await h.receive({ type: "setSetting", key: "theme", value: "Test Theme" });
  await h.receive({ type: "setSetting", key: "theme", value: "Neon Dreams" });
  assert.deepEqual(
    vscode._state.updates.map((u) => u.value),
    ["Test Theme"]
  );
  h.dispose();
});
test("a theme name cannot close the script block it is written into", async () => {
  const installed = seedTheme("#e6db74");
  installed[0].packageJSON.contributes.themes[0].id =
    "</script><script>alert(1)</script>";
  const h = boot(DOC, {}, installed);
  assert.ok(!h.html.includes("alert(1)</script>"));
  assert.ok(h.html.includes("\\u003c/script>"));
  h.dispose();
});

test("an unknown theme leaves the palette null, and the webview falls back", async () => {
  const h = boot(DOC, { "workbench.colorTheme": "Nobody's Theme" });
  assert.match(h.html, /window\.MDM_PALETTE = \{"palette":null,"side":null\};/);
  h.dispose();
});

test("switching the VS Code theme sends a new palette", async () => {
  const h = boot(DOC, THEME_IN_USE, seedTheme("#010203"));
  await h.receive({ type: "ready" });
  h.posted.length = 0;
  vscode._state.colorThemeListeners.forEach((l) => l({ kind: 2 }));
  const msg = h.posted.find((m) => m.type === "palette");
  assert.ok(msg, "no palette message was posted");
  assert.equal(msg.palette.colors.string, "#010203");
  h.dispose();
});

test("a change to mdm.theme sends a palette, other mdm changes do not", async () => {
  const h = boot(DOC, THEME_IN_USE, seedTheme("#070809"));
  await h.receive({ type: "ready" });
  h.posted.length = 0;
  vscode._state.configurationListeners.forEach((l) =>
    l({ affectsConfiguration: (s) => s === "mdm" || s === "mdm.outline" })
  );
  assert.equal(h.posted.filter((m) => m.type === "palette").length, 0);
  h.posted.length = 0;
  vscode._state.configurationListeners.forEach((l) =>
    l({ affectsConfiguration: (s) => s === "mdm" || s === "mdm.theme" })
  );
  assert.equal(h.posted.filter((m) => m.type === "palette").length, 1);
  h.dispose();
});

test("editing workbench.colorTheme by hand sends a new palette too", async () => {
  const h = boot(DOC, THEME_IN_USE, seedTheme("#040506"));
  await h.receive({ type: "ready" });
  h.posted.length = 0;
  vscode._state.configurationListeners.forEach((l) =>
    l({ affectsConfiguration: (s) => s === "workbench.colorTheme" })
  );
  const msg = h.posted.find((m) => m.type === "palette");
  assert.ok(msg, "no palette message was posted");
  assert.equal(msg.palette.colors.string, "#040506");
  h.dispose();
});

test("a failing settings write surfaces as an error message", async () => {
  const h = boot("Body\n", {});
  const config = vscode.workspace.getConfiguration;
  vscode.workspace.getConfiguration = () => ({
    get: () => undefined,
    inspect: () => ({}),
    update: async () => {
      throw new Error("boom");
    },
  });
  try {
    await h.receive({ type: "setSetting", key: "theme", value: "dark" });
  } finally {
    vscode.workspace.getConfiguration = config;
  }
  assert.equal(vscode._state.errorMessages.length, 1);
  assert.ok(vscode._state.errorMessages[0].message.includes("mdm.theme"));
});
// ---------- Audio wiring ----------

test("the webview HTML wires the synth engine, the soundfont and the widget stylesheet", () => {
  const h = boot("Body\n");
  // abcjs is a plain script of the page now (it engraves and plays).
  assert.match(
    h.html,
    /<script src="[^"]*\/vendor\/abcjs\/abcjs-basic-min\.js"><\/script>/
  );
  assert.match(
    h.html,
    /window\.MDM_SOUNDFONT = "[^"]*\/vendor\/soundfont\/"/
  );
  assert.ok(h.html.includes("/vendor/abcjs/abcjs-audio.css"));
  // The soundfont arrives over XHR: it dies without this CSP grant.
  const csp = /Content-Security-Policy" content="([^"]*)"/.exec(h.html)[1];
  assert.match(csp, /connect-src [^;]*vscode-resource:/);
});

// ---------- Export ----------

// A fake Quarto on the PATH. The extension looks the real one up there first
// (findQuarto), so a directory holding this one, and a PATH holding only that
// directory, is the whole of the substitution and leaves nothing of the real
// machine in the way; the folders Quarto and Chrome's installers write are
// controlled as well, and a test about them says which machine it runs on
// (useMachine). Shell builtins only, for the same reason: under that PATH
// there is no cat and no cp. It writes down its arguments and its working
// directory, and keeps a copy of the file it was handed, which is the one
// whose header the extension has just rewritten and deletes afterwards. The
// other tools a PDF with scores looks for are empty stand-ins, by the names
// the export searches the PATH for.
const STAND_INS = {
  abcm2ps: "abcm2ps",
  chrome: "google-chrome",
  pdfcrop: "pdfcrop",
  gs: "gs",
  epstopdf: "epstopdf",
};

// What a stand-in Quarto answers to `quarto inspect`, which an export of a
// PDF asks before it renders anything (pdfAsks in extension.js): what a test
// left in inspect.json, or nothing at all, which the export takes for a
// header that asks no more of the PDF than of the page. Kept out of
// calls.txt and args.txt, which are the renders, and in the stand-ins' own
// folder, since the tests list the document's. Builtins only, for the PATH
// the stand-ins run under.
function inspectStandIn(tmp) {
  return (
    'if [ "$1" = inspect ]; then\n' +
    '  echo "$@" >> "' + tmp + '/bin/inspect-calls.txt"\n' +
    '  if [ -f "' + tmp + '/bin/inspect.json" ]; then\n' +
    '    while IFS= read -r l || [ -n "$l" ]; do printf "%s\\n" "$l"; done < "' + tmp + '/bin/inspect.json"\n' +
    "  fi\n" +
    // A Quarto that fails after it has said something: what it said is not
    // an answer.
    '  [ -f "' + tmp + '/bin/inspect.fails" ] && exit 1\n' +
    "  exit 0\n" +
    "fi\n"
  );
}

function inspectCalls(tmp) {
  try {
    return fs.readFileSync(path.join(tmp, "bin", "inspect-calls.txt"), "utf8").trim().split("\n");
  } catch (e) {
    return [];
  }
}

// What Quarto's inspect says of a header, cut down to what the export reads.
function inspected(tmp, html, pdf) {
  const formats = { html: { pandoc: html, metadata: {} } };
  if (pdf) formats.pdf = { pandoc: pdf, metadata: {} };
  fs.writeFileSync(path.join(tmp, "bin", "inspect.json"), JSON.stringify({ quarto: { version: "1.9.37" }, formats: formats }) + "\n");
}

function fakeBin(tmp, opts) {
  const options = opts || {};
  const bin = path.join(tmp, "bin");
  fs.mkdirSync(bin, { recursive: true });
  const quarto = path.join(bin, "quarto");
  fs.writeFileSync(
    quarto,
    "#!/bin/sh\n" +
      inspectStandIn(tmp) +
      'echo "$@" > "' + tmp + '/args.txt"\n' +
      'pwd >> "' + tmp + '/args.txt"\n' +
      ': > "' + tmp + '/copy.qmd"\n' +
      'while IFS= read -r line; do echo "$line" >> "' + tmp + '/copy.qmd"; done < "$2"\n' +
      (options.say ? 'echo "' + options.say + '" >&2\n' : "") +
      "exit " + (options.code || 0) + "\n"
  );
  fs.chmodSync(quarto, 0o755);
  Object.keys(STAND_INS).forEach((key) => {
    if (!options[key]) return;
    const tool = path.join(bin, STAND_INS[key]);
    fs.writeFileSync(tool, "#!/bin/sh\nexit 0\n");
    fs.chmodSync(tool, 0o755);
  });
  return bin;
}

// The PATH the export searches, put back when the test is done with it.
function usePath(dir) {
  const before = process.env.PATH;
  const chromeEnv = ["LOCALAPPDATA", "ProgramFiles", "ProgramFiles(x86)"];
  const chromeBefore = {};
  process.env.PATH = dir;
  // A controlled PATH must not accidentally find Chrome in the installation
  // folders of the machine running the tests. Point those roots into the same
  // temporary tree, where a test can deliberately put one if it needs it.
  chromeEnv.forEach((key) => {
    chromeBefore[key] = process.env[key];
    process.env[key] = dir;
  });
  return function () {
    process.env.PATH = before;
    chromeEnv.forEach((key) => {
      if (chromeBefore[key] === undefined) delete process.env[key];
      else process.env[key] = chromeBefore[key];
    });
  };
}

// Chrome refuses --no-sandbox only when the extension host runs as root.
// Both sides of that platform branch are exercised without depending on the
// account that launched the tests, and the real process function is restored
// before the next test sees it.
function useUid(uid) {
  const before = Object.getOwnPropertyDescriptor(process, "getuid");
  Object.defineProperty(process, "getuid", {
    configurable: true,
    writable: true,
    value: function () {
      return uid;
    },
  });
  return function () {
    if (before) Object.defineProperty(process, "getuid", before);
    else delete process.getuid;
  };
}

// The machine the export believes it runs on: process.platform, and the
// variables the folders it looks in are built from, put back when the test is
// done with them. It matters for Quarto, which is looked for where its
// installer writes when the PATH has none, and those folders are fixed on
// Linux: the machine these tests were written on has a Quarto at
// /opt/quarto/bin, which a test that meant "no Quarto anywhere" would find and
// run. A Mac's second folder is under HOME, which a test can point at a folder
// of its own.
function useMachine(platform, env) {
  const platformBefore = Object.getOwnPropertyDescriptor(process, "platform");
  const envBefore = {};
  Object.defineProperty(
    process,
    "platform",
    Object.assign({}, platformBefore, { value: platform })
  );
  Object.keys(env || {}).forEach((key) => {
    envBefore[key] = process.env[key];
    process.env[key] = env[key];
  });
  return function () {
    Object.defineProperty(process, "platform", platformBefore);
    Object.keys(envBefore).forEach((key) => {
      if (envBefore[key] === undefined) delete process.env[key];
      else process.env[key] = envBefore[key];
    });
  };
}

// A real Mac with Quarto installed has it in the one folder a test cannot
// point elsewhere, and a test that needs no Quarto there is skipped on it.
const MAC_QUARTO = "/Applications/quarto/bin/quarto";

// The MDM channel as the extension left it.
function exportLog() {
  const channel = vscode._state.outputChannels.find((c) => c.name === "MDM");
  return channel ? channel : { lines: [], shown: 0 };
}

// The buttons of a notification are answered on a microtask; let it run.
function settle() {
  return new Promise((resolve) => setImmediate(resolve));
}

const SOURCE = "---\ntitle: T\nfilters:\n  - mdm\n---\n\nBody\n";

test("export saves a dirty document and runs Quarto on a copy of it", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const restore = usePath(fakeBin(tmp));
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;
  vscode._state.dirtyDocuments.add("file://" + doc);

  await h.receive({ type: "export", to: "html" });
  restore();

  assert.deepEqual(vscode._state.savedUris, ["file://" + doc], "the document was not saved first");
  const log = fs.readFileSync(path.join(tmp, "args.txt"), "utf8").trim().split("\n");
  const args = log[0].split(" ");
  assert.equal(args[0], "render");
  assert.equal(args[1], path.join(tmp, "doc.qmd"), "Quarto renders the copy, not the .mdm itself");
  assert.ok(log[0].includes("-M format-links:false"), "the format links were left on");
  assert.ok(log[0].includes("--to html"));
  assert.equal(log[1], tmp, "the render did not run in the document's folder");
  assert.ok(!fs.existsSync(path.join(tmp, "doc.qmd")), "the copy was left behind");
  assert.equal(vscode._state.progressTitles.length, 1);
  assert.match(vscode._state.progressTitles[0], /doc\.mdm/);
  assert.equal(vscode._state.infoMessages.length, 1);
  assert.match(vscode._state.infoMessages[0].message, /doc\.html/);
  assert.deepEqual(vscode._state.infoMessages[0].buttons, ["Open HTML"]);
  assert.deepEqual(vscode._state.errorMessages, []);
  assert.deepEqual(vscode._state.warningMessages, []);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("the export is named after the document, whatever its extension", async () => {
  // A document opened through "Open With" need not be a .mdm, and the name of
  // the copy and of everything the render leaves behind used to keep the
  // extension it did have: notes.md came out as notes.md.qmd, notes.md.html.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const restore = usePath(fakeBin(tmp));
  const doc = path.join(tmp, "notes.md");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  await h.receive({ type: "export", to: "html" });
  restore();

  const log = fs.readFileSync(path.join(tmp, "args.txt"), "utf8").trim().split("\n");
  assert.equal(
    log[0].split(" ")[1],
    path.join(tmp, "notes.qmd"),
    "the copy kept the document's own extension in its name"
  );
  assert.equal(vscode._state.infoMessages.length, 1);
  assert.match(
    vscode._state.infoMessages[0].message,
    /notes\.html/,
    "the file the export offers to open is not notes.html"
  );
  assert.ok(!/notes\.md\.html/.test(vscode._state.infoMessages[0].message));
  assert.deepEqual(vscode._state.errorMessages, []);
  assert.deepEqual(vscode._state.warningMessages, []);
  fs.rmSync(tmp, { recursive: true, force: true });
});

// The name the page goes by: the browser's tab, and the Title a PDF printed
// from that page carries, since Chrome copies <title> into it. Quarto falls
// back to the stem of the file it was handed, which is the copy, and on the
// print road the copy has a private stem of its own: an untitled document
// came out of it called `doc.mdm-print-17284-1789330020713-1`. It goes in the
// copy's header because Quarto settles the page title after the filters, and
// a `-M pagetitle:` came out `quarto-inputd921f1d56f4c3069`, its own
// temporary (both measured on Quarto 1.9.37, 2026-09-13).
test("the copy is named after the document, and says so where Quarto reads it", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const restore = usePath(fakeBin(tmp));
  const doc = path.join(tmp, "song notes.mdm");
  fs.writeFileSync(doc, "Body only, and no header at all.\n");
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  await h.receive({ type: "export", to: "html" });
  restore();

  const copy = fs.readFileSync(path.join(tmp, "copy.qmd"), "utf8");
  assert.match(copy, /^pagetitle: 'song notes'$/m, "the copy carries no name for the page");
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("a document that names its own page keeps it, and one with a title needs none", () => {
  // The extension in front of it, so that a name of the reader's is not
  // overwritten and a title is left to the filter, which copies it over.
  assert.match(
    ext.withPageTitle("---\ntitle: T\n---\n\nBody\n", "doc"),
    /^pagetitle: 'doc'$/m
  );
  assert.equal(
    ext.withPageTitle("---\npagetitle: mine\n---\n\nBody\n", "doc"),
    "---\npagetitle: mine\n---\n\nBody\n",
    "a page the document named itself was renamed"
  );
  // No header at all: one is made, as withReader and withFilter do.
  assert.equal(
    ext.withPageTitle("Body\n", "doc"),
    "---\npagetitle: 'doc'\n---\n\nBody\n"
  );
  // A quote in the name is doubled, the way a single-quoted YAML scalar
  // carries one: a file may be called anything.
  assert.match(ext.withPageTitle("Body\n", "it's mine"), /^pagetitle: 'it''s mine'$/m);
});

test("the copy names the filter by absolute path, and the .mdm is left alone", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const restore = usePath(fakeBin(tmp));
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  await h.receive({ type: "export", to: "html" });
  restore();

  const copy = fs.readFileSync(path.join(tmp, "copy.qmd"), "utf8");
  assert.ok(
    copy.includes("- '" + ext.FILTER + "'"),
    "the copy does not point at the filter this extension ships"
  );
  assert.ok(
    !/^\s*-\s*mdm\s*$/m.test(copy),
    "the bare mdm entry is still there, so Quarto would go looking for an _extensions folder"
  );
  assert.ok(copy.includes("title: T"), "the rest of the header did not survive");
  assert.ok(
    copy.includes("from: " + ext.READER),
    "the copy is read in Pandoc's own dialect, not the editor's"
  );
  assert.equal(fs.readFileSync(doc, "utf8"), SOURCE, "the document itself was rewritten");
  fs.rmSync(tmp, { recursive: true, force: true });
});

// The printed twin of this, the page rendered once and printed, is under "The
// PDF, printed unless LaTeX is asked for" below.
test("both formats asked of LaTeX are the page and then the PDF, and both files are offered", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const restore = usePath(fakeBin(tmp, { abcm2ps: true }));
  const doc = path.join(tmp, "doc.mdm");
  // A header that declares no format at all, which is what the button used to
  // come back from with the HTML alone: Quarto renders the formats the header
  // names, and a header that names none is HTML.
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", { "mdm.pdfEngine": "latex" }, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  await h.receive({ type: "export", to: "both" });
  restore();

  assert.deepEqual(vscode._state.savedUris, []); // a clean document skips the save
  // Both formats named, and each in a render of its own, the page first: one
  // render of the two leaves the page unfinished when the PDF fails (see
  // EXPORT_TARGETS and fakeQuartoTexFallback below).
  const renders = exportLog().lines.filter((l) => /\brender\b.* --to /.test(l));
  assert.deepEqual(
    renders.map((l) => / --to (\S+)/.exec(l)[1]),
    ["html", "pdf"],
    "both was not the page and then the PDF"
  );
  assert.deepEqual(vscode._state.infoMessages[0].buttons, ["Open HTML", "Open PDF"]);
  fs.rmSync(tmp, { recursive: true, force: true });
});

// A file that opens with a byte order mark keeps its header in the copy.
// VS Code hands the editor the text without the mark and the export read it
// with it: no header at the head of the file, so the copy got a header of its
// own and the document's came out on the page as a paragraph of text.
test("a file that opens with a byte order mark keeps its header in the copy", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const restore = usePath(fakeBin(tmp, { abcm2ps: true }));
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, "﻿---\ntitle: T\n---\n\nBody.\n");
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;
  await h.receive({ type: "export", to: "html" });
  restore();
  const copy = fs.readFileSync(path.join(tmp, "copy.qmd"), "utf8");
  const header = /^---\n([\s\S]*?)\n---\n/.exec(copy);
  assert.ok(header, "the copy does not open with a header: " + JSON.stringify(copy.slice(0, 80)));
  assert.ok(header[1].includes("title: T"), "the document's own header is not the copy's: " + JSON.stringify(copy));
  assert.equal((copy.match(/^---$/gm) || []).length, 2, "the copy holds more than one header: " + JSON.stringify(copy));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("the copy is read in the dialect of the editor, and a document that names one keeps it", () => {
  const from = "markdown-x";

  // No header: one is written, with the dialect and nothing else in it.
  const none = ext.withReader("plain body\n", from);
  assert.equal(none, "---\nfrom: markdown-x\n---\n\nplain body\n");

  // A header: the dialect joins it at its foot and the rest of it is left
  // alone, every line of the author's on the line it is on in the file,
  // where an error in the header names it (withHeaderLines).
  const some = ext.withReader("---\ntitle: T\n---\n\nb\n", from);
  assert.equal(some, "---\ntitle: T\nfrom: markdown-x\n---\n\nb\n");

  // A document that names a dialect itself is obeyed, at the top level and
  // under a format, and is not given a second `from`.
  const own = "---\nfrom: gfm\n---\nb\n";
  assert.equal(ext.withReader(own, from), own);
  const nested = "---\nformat:\n  html:\n    from: gfm\n---\nb\n";
  assert.equal(ext.withReader(nested, from), nested);

  // Only the header is read: a body line that opens with `from:` is prose.
  const prose = "---\ntitle: T\n---\n\nfrom: the top\n";
  assert.ok(ext.withReader(prose, from).startsWith("---\ntitle: T\nfrom: markdown-x\n"));

  // What the export actually asks for: Pandoc's Markdown without the two
  // rules that make it disagree with the CommonMark the editor reads, and
  // with the bare addresses the editor draws as links (G017).
  assert.match(ext.READER, /^markdown-blank_before_header-blank_before_blockquote\+autolink_bare_uris$/);

  // The header as Pandoc reads it (G040): a `...` closer and an empty header
  // are the header, and a `---` over a blank line is a rule, over which the
  // copy gets a header of its own.
  assert.equal(ext.withReader("---\ntitle: T\n...\nb\n", from), "---\ntitle: T\nfrom: markdown-x\n---\nb\n");
  assert.equal(ext.withReader("---\n---\nb\n", from), "---\nfrom: markdown-x\n---\nb\n");
  assert.equal(ext.withReader("---\n\nb\n", from), "---\nfrom: markdown-x\n---\n\n---\n\nb\n");
});

// ---------- Bibliographies through the export ----------

// Every key the copy gains goes at the foot of its header, so that a YAML
// error names the line of the file it is on. With `from:` and `pagetitle:`
// at the top, `nocite: @k` on line 3 of the file was reported at line 5
// (Quarto's own excerpt, measured 2026-09-29).
test("the copy's own keys go at the foot of its header, where every line of the author's keeps its number", () => {
  const text = "---\ntitle: T\nnocite: @k\nlang: es\n---\n\nBody\n";
  const copy = ext.withPageKeys(ext.withPageTitle(ext.withReader(text, "markdown-x"), "doc"));
  assert.deepEqual(copy.split("\n").slice(0, 4), text.split("\n").slice(0, 4));
  assert.match(
    copy,
    /\nlang: es\nfrom: markdown-x\npagetitle: 'doc'\nappendix-style: none\nhtml-math-method: gladtex\n---\n\nBody\n$/
  );
});

// The notes and the reference list in the flow of the page, where the editor
// keeps them, and not in Quarto's appendix, a white card that stayed white
// under the dark look (1.42:1); and a formula citeproc writes from a .bib as
// its own LaTeX in an <eq>, which mdm-math.js sets, where the page fetched
// MathJax from a CDN and KaTeX drew it in red (both measured 2026-09-29).
test("the page keeps its notes and its references in the flow and citeproc's formulas as LaTeX, unless the document says otherwise", () => {
  assert.equal(
    ext.withPageKeys("Body\n"),
    "---\nappendix-style: none\nhtml-math-method: gladtex\n---\n\nBody\n"
  );
  // Named anywhere in the header, under a format as well: kept, and only
  // the other key added.
  const own = "---\nformat:\n  html:\n    appendix-style: default\n---\nb\n";
  assert.equal(
    ext.withPageKeys(own),
    "---\nformat:\n  html:\n    appendix-style: default\nhtml-math-method: gladtex\n---\nb\n"
  );
  const both = "---\nappendix-style: plain\nhtml-math-method: mathjax\n---\nb\n";
  assert.equal(ext.withPageKeys(both), both);
  // Only the header is read.
  assert.match(ext.withPageKeys("---\ntitle: T\n---\n\nappendix-style: prose\n"), /^---\ntitle: T\nappendix-style: none\n/);
});

test("the copy the export renders carries the page's two keys", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const restore = usePath(fakeBin(tmp));
  const doc = path.join(tmp, "doc.mdm");
  const text = "---\ntitle: T\nbibliography: refs.bib\n---\n\nAs [@knuth1984].\n";
  fs.writeFileSync(doc, text);
  const h = boot(text, {}, null, "file://" + doc);
  await h.receive({ type: "export", to: "html" });
  restore();
  const copy = fs.readFileSync(path.join(tmp, "copy.qmd"), "utf8");
  assert.match(copy, /^appendix-style: none$/m);
  assert.match(copy, /^html-math-method: gladtex$/m);
  assert.equal(copy.split("\n")[2], "bibliography: refs.bib", "the author's line moved");
  fs.rmSync(tmp, { recursive: true, force: true });
});

// A key citeproc did not find prints as "(nokey2020?)" in bold and a
// cross-reference Quarto could not resolve as "?@fig-x", and neither stops
// the render: the notice said "exported" and the reader found them by
// reading the page (2026-09-29).
test("the citations a render went through without are named, with what to do about them", () => {
  assert.equal(ext.citationWarnings("Output created: doc.html\n"), null);
  const one = ext.citationWarnings("\u001b[33m[WARNING] Citeproc: citation nokey2020 not found\u001b[39m\n");
  assert.equal(one.summary, "@nokey2020 is not in the bibliography and came out as \u201c(nokey2020?)\u201d");
  assert.match(one.detail, /^Not in the bibliography: @nokey2020\. .*backslash in front: \\@nokey2020\.$/);
  const log =
    "[WARNING] Citeproc: citation b not found\n[WARNING] Citeproc: citation a not found\n" +
    "[WARNING] Citeproc: citation b not found\n[WARNING] Citeproc: citation c not found\n" +
    "[WARNING] Citeproc: citation d not found\n" +
    "WARNING (/opt/quarto/share/filters/main.lua:14920) Unable to resolve crossref @fig-missing\n";
  const many = ext.citationWarnings(log);
  assert.equal(
    many.summary,
    "@b, @a, @c and 1 more are not in the bibliography and came out as \u201c(b?)\u201d, and " +
      "@fig-missing points at nothing in the document and came out as \u201c?@fig-missing\u201d"
  );
  assert.match(many.detail, /Not in the bibliography: @b, @a, @c, @d\./);
  assert.match(many.detail, /Cross-references that point at nothing: @fig-missing\./);
});

test("a reference to an equation that nothing labels is named, in the words the filter warns with", () => {
  // The equations pass in mdm.lua resolves the references to equations
  // itself and warns of a label no equation carries through quarto.log,
  // whose line is not Quarto's own "WARNING (...)" (read off a render on
  // 2026-09-30); the notice names it all the same.
  const warned = ext.citationWarnings("(W) Unable to resolve crossref @eq-zz\n(W) Unable to resolve crossref @eq-zz\n");
  assert.equal(warned.summary, "@eq-zz points at nothing in the document and came out as “?@eq-zz”");
  assert.match(warned.detail, /Cross-references that point at nothing: @eq-zz\./);
});

test("an export that went through without some citations says which in its notice, and the log says more", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const restore = usePath(fakeBin(tmp, { say: "[WARNING] Citeproc: citation nokey2020 not found" }));
  const doc = path.join(tmp, "doc.mdm");
  const text = "---\nbibliography: refs.bib\n---\n\nAs [@nokey2020].\n";
  fs.writeFileSync(doc, text);
  const h = boot(text, {}, null, "file://" + doc);
  await h.receive({ type: "export", to: "html" });
  restore();
  assert.deepEqual(vscode._state.infoMessages, []);
  assert.equal(vscode._state.warningMessages.length, 1);
  assert.equal(
    vscode._state.warningMessages[0].message,
    "MDM: exported doc.html, but @nokey2020 is not in the bibliography and came out as \u201c(nokey2020?)\u201d."
  );
  assert.deepEqual(vscode._state.warningMessages[0].buttons, ["Open HTML", "Show log"]);
  const ch = vscode._state.outputChannels.find((c) => c.name === "MDM");
  assert.ok(ch.lines.some((l) => /^Not in the bibliography: @nokey2020\./.test(l)), ch.lines.join("\n"));
  fs.rmSync(tmp, { recursive: true, force: true });
});

// What stopped a render, named when it is something of the document's own.
// The notice was "the export of doc.mdm failed" for all of these, over a log
// that spoke of a "resource path", about a header the editor hides.
test("a render stopped by the bibliography, its style or the header says which, and where", () => {
  const dir = "/home/me/songs";
  const missing = ext.exportTrouble("File missing.bib not found in resource path\n", "doc.mdm", dir, "");
  assert.equal(missing.summary, "the export of doc.mdm failed: the bibliography missing.bib is not in its folder.");
  assert.match(missing.detail, /names missing\.bib, and there is no such file in \/home\/me\/songs\. .*Show YAML header/);
  const style = ext.exportTrouble("File nostyle.csl not found in resource path\n", "doc.mdm", dir, "");
  assert.match(style.summary, /the citation style nostyle\.csl is not in its folder\.$/);
  // Pandoc places the fault where it gave up reading, which is past it: an
  // unclosed brace on line 3 was reported at line 7, the next entry.
  const broken = ext.exportTrouble(
    "Error reading bibliography file refs.bib:\n(line 7, column 1):\nunexpected '@'\n",
    "doc.mdm", dir, ""
  );
  assert.equal(broken.summary, "the export of doc.mdm failed: refs.bib could not be read, near its line 7.");
  assert.match(broken.detail, /line 7, column 1 \(unexpected '@'\)\. The fault is usually in the entry above that line/);
  // A header that is not YAML: the line is the file's (withHeaderLines), and
  // a value that starts with @ is the usual cause, named when it is.
  const text = "---\ntitle: T\nnocite: @shannon1948\n---\n\nb\n";
  const yaml = ext.exportTrouble("ERROR: YAMLException: bad indentation of a mapping entry (3:9)\n", "doc.mdm", dir, text);
  assert.equal(yaml.summary, "the export of doc.mdm failed: its header could not be read, at line 3.");
  assert.match(yaml.detail, /line 3, column 9: bad indentation of a mapping entry\. A value that starts with @/);
  assert.equal(ext.exportTrouble("ERROR: something else\n", "doc.mdm", dir, text), null);
});

// And a failed page takes away the empty `_files/mediabag` Quarto made before
// it gave up, as a failed PDF does: an export stopped by a missing .bib left
// one beside the document (measured on Quarto 1.9.37, 2026-09-29).
test("an export stopped by a bibliography that is not there says so in its notice, and leaves nothing beside the document", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const bin = fakeBin(tmp, { say: "File missing.bib not found in resource path", code: 1 });
  // What Quarto makes before it reads the bibliography: the page's folder,
  // with its empty mediabag. mkdir by its full path, the PATH being the
  // fake's folder alone (usePath).
  const quarto = path.join(bin, "quarto");
  const mkdir = ["/bin/mkdir", "/usr/bin/mkdir"].find((p) => fs.existsSync(p));
  fs.writeFileSync(
    quarto,
    fs.readFileSync(quarto, "utf8").replace("#!/bin/sh\n", '#!/bin/sh\n' + mkdir + ' -p "' + path.join(tmp, "doc_files", "mediabag") + '"\n')
  );
  const restore = usePath(bin);
  const doc = path.join(tmp, "doc.mdm");
  const text = "---\nbibliography: missing.bib\n---\n\nAs [@knuth1984].\n";
  fs.writeFileSync(doc, text);
  const h = boot(text, {}, null, "file://" + doc);
  await h.receive({ type: "export", to: "html" });
  restore();
  assert.equal(vscode._state.errorMessages.length, 1);
  assert.equal(
    vscode._state.errorMessages[0].message,
    "MDM: the export of doc.mdm failed: the bibliography missing.bib is not in its folder."
  );
  assert.ok(!fs.existsSync(path.join(tmp, "doc_files")), "the failed page left its folder beside the document");
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ---------- Citations, as the page will print them ----------

test("the files a header names for citeproc are read as YAML writes them", () => {
  assert.deepEqual(ext.citationFiles("---\nbibliography: refs.bib\ncsl: 'ieee.csl'\n---\n"), ["refs.bib", "ieee.csl"]);
  assert.deepEqual(ext.citationFiles("---\nbibliography: [a.bib, \"b c.bib\"]\n---\n"), ["a.bib", "b c.bib"]);
  assert.deepEqual(ext.citationFiles("---\nbibliography:\n  - a.bib\n  - 'b.json'\nlang: es\n---\n"), ["a.bib", "b.json"]);
  // Under a format it is not the document's: only the top level is read.
  assert.deepEqual(ext.citationFiles("---\nformat:\n  html:\n    csl: x.csl\n---\n"), []);
});

// A Quarto whose Pandoc, beside it in tools/ as Quarto carries it, answers
// with what it was given, which says which body an answer is for. `slow`
// holds it back, so that a second request comes in while it works. Shell
// builtins only, but for the sleep: the PATH of these tests is the fake's
// own folder (usePath).
function fakePandoc(tmp, slow) {
  const bin = path.join(tmp, "bin");
  fs.mkdirSync(path.join(bin, "tools"), { recursive: true });
  fs.writeFileSync(path.join(bin, "quarto"), "#!/bin/sh\nexit 0\n");
  fs.chmodSync(path.join(bin, "quarto"), 0o755);
  const sleep = ["/bin/sleep", "/usr/bin/sleep"].find((p) => fs.existsSync(p));
  fs.writeFileSync(
    path.join(bin, "tools", "pandoc"),
    "#!/bin/sh\n" +
      'printf "%s\\n" "$*" > "' + tmp + '/pandoc-args.txt"\n' +
      (slow ? sleep + " 0.4\n" : "") +
      'while IFS= read -r line; do printf "%s\\n" "$line"; done\n' +
      'printf "%s\\n" "[WARNING] Citeproc: citation nokey2020 not found" >&2\n'
  );
  fs.chmodSync(path.join(bin, "tools", "pandoc"), 0o755);
  return bin;
}

function waitFor(check, ms) {
  const until = Date.now() + (ms || 5000);
  return new Promise(function (resolve, reject) {
    (function poll() {
      if (check()) resolve();
      else if (Date.now() > until) reject(new Error("waited in vain"));
      else setTimeout(poll, 20);
    })();
  });
}

test("the editor is told what the page will print for its citations, by the export's own Pandoc under the document's header", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-cites-"));
  const restore = usePath(fakePandoc(tmp));
  t.after(restore);
  const doc = path.join(tmp, "doc.mdm");
  const text = "---\nlang: es\nbibliography: refs.bib\n---\n\nAs [@knuth1984].\n";
  fs.writeFileSync(doc, text);
  const h = boot(text, {}, null, "file://" + doc);
  const answers = () => h.posted.filter((m) => m.type === "cites");
  await h.receive({ type: "cites", seq: 1, body: "[[@knuth1984]]{#mdmcite-0}\n" });
  await waitFor(() => answers().length === 1);
  const a = answers()[0];
  assert.equal(a.seq, 1);
  assert.equal(a.state, "ok");
  // The header first, the body under it, as the export has them.
  assert.equal(a.html, "---\nlang: es\nbibliography: refs.bib\n---\n\n[[@knuth1984]]{#mdmcite-0}\n");
  assert.deepEqual(a.missing, ["nokey2020"]);
  const args = fs.readFileSync(path.join(tmp, "pandoc-args.txt"), "utf8").trim();
  assert.equal(
    args,
    "-f " + ext.READER + " -t html --citeproc --katex --wrap=none -M link-citations=true"
  );
  // The same body again is answered out of what was kept.
  await h.receive({ type: "cites", seq: 2, body: "[[@knuth1984]]{#mdmcite-0}\n" });
  await waitFor(() => answers().length === 2);
  assert.equal(answers()[1].seq, 2);
  assert.equal(answers()[1].html, a.html);
  h.dispose();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("an answer goes out under the number of the request it answers", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-cites-"));
  t.after(usePath(fakePandoc(tmp, true)));
  const doc = path.join(tmp, "doc.mdm");
  const text = "---\nbibliography: refs.bib\n---\n\nAs [@a] and [@b].\n";
  fs.writeFileSync(doc, text);
  const h = boot(text, {}, null, "file://" + doc);
  const answers = () => h.posted.filter((m) => m.type === "cites");
  await h.receive({ type: "cites", seq: 1, body: "one\n" });
  await h.receive({ type: "cites", seq: 2, body: "two\n" });
  await waitFor(() => answers().length === 2, 8000);
  assert.deepEqual(
    answers().map((m) => [m.seq, /one|two/.exec(m.html)[0]]),
    [[1, "one"], [2, "two"]]
  );
  h.dispose();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("citations are left as written with no bibliography, no Quarto, or a bibliography named by an address", async (t) => {
  if (fs.existsSync(MAC_QUARTO)) {
    t.skip("this machine has a Quarto at " + MAC_QUARTO);
    return;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-cites-"));
  const doc = path.join(tmp, "doc.mdm");
  // Where no Quarto can be: the PATH of the fake's folder or of none, on a
  // Mac whose home has none (the Linux install folder is this machine's).
  const ask = async (text, bin) => {
    const restorePath = usePath(bin || path.join(tmp, "nothing"));
    const restoreMachine = useMachine("darwin", { HOME: tmp });
    try {
      fs.writeFileSync(doc, text);
      const h = boot(text, {}, null, "file://" + doc);
      await h.receive({ type: "cites", seq: 1, body: "[[@k]]{#mdmcite-0}\n" });
      await waitFor(() => h.posted.some((m) => m.type === "cites"));
      const answer = h.posted.find((m) => m.type === "cites");
      h.dispose();
      return answer;
    } finally {
      restoreMachine();
      restorePath();
    }
  };
  assert.equal((await ask("---\ntitle: T\n---\n\nAs [@k].\n")).state, "none");
  assert.equal((await ask("---\nbibliography: refs.bib\n---\n\nAs [@k].\n")).state, "noquarto");
  const ch = vscode._state.outputChannels.find((c) => c.name === "MDM");
  assert.ok(ch.lines.some((l) => /^Citations are drawn as written: .* Quarto was not found/.test(l)));
  const remote = await ask("---\nbibliography: https://example.org/refs.bib\n---\n\nAs [@k].\n", fakePandoc(tmp));
  assert.equal(remote.state, "remote");
  assert.ok(!fs.existsSync(path.join(tmp, "pandoc-args.txt")), "Pandoc ran for an address");
  fs.rmSync(tmp, { recursive: true, force: true });
});

// A click on an entry of the editor's list opens the file it is written in,
// beside the document and at its key, and one written in the header opens
// the header; the editor is told, with the list, which entries it can open
// and where each is (the owner, 2026-09-29). The fake Pandoc hands back the
// body it is given, so a body of entries is the list it answers.
test("an entry of the list is found where it is written, and a click on it opens it there", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-cites-"));
  t.after(usePath(fakePandoc(tmp)));
  fs.writeFileSync(
    path.join(tmp, "refs.bib"),
    "@comment{Keys below.}\n\n@book{knuth1984,\n  title = {T}\n}\n@article{ shannon1948 ,\n}\n"
  );
  fs.writeFileSync(path.join(tmp, "more.json"), '[{"id": "partch1949", "type": "book"}]\n');
  const header =
    "---\nbibliography: [refs.bib, more.json]\nreferences:\n  - id: doe99\n    title: X\nlang: es\n---\n";
  assert.deepEqual(ext.entryPlaces(tmp, header), {
    knuth1984: { file: path.join(tmp, "refs.bib"), line: 2, character: 6 },
    shannon1948: { file: path.join(tmp, "refs.bib"), line: 5, character: 10 },
    partch1949: { file: path.join(tmp, "more.json"), line: 0, character: 9 },
    doe99: { file: null, line: 3, character: 8 },
  });
  // An `id:` of the header outside `references:` is no entry's, and a
  // header written with CRLF is read the same (a multiline `$` stops before
  // a \r as before a \n).
  assert.deepEqual(Object.keys(ext.entryPlaces(tmp, "---\r\nreferences:\r\n  - id: doe99\r\nid: other\r\n---\r\n")), ["doe99"]);

  const doc = path.join(tmp, "doc.mdm");
  const text = header + "\nAs [@knuth1984].\n";
  fs.writeFileSync(doc, text);
  const h = boot(text, {}, null, "file://" + doc);
  const entry = (key) => '<div id="ref-' + key + '" class="csl-entry" role="listitem">' + key + "</div>";
  await h.receive({
    type: "cites",
    seq: 1,
    body: ["knuth1984", "partch1949", "doe99", "nowhere"].map(entry).join("\n") + "\n",
  });
  await waitFor(() => h.posted.some((m) => m.type === "cites"));
  assert.deepEqual(h.posted.find((m) => m.type === "cites").sources, {
    knuth1984: "refs.bib",
    partch1949: "more.json",
    doe99: "The header of this document",
  });

  // The document in the first group, the file open nowhere: the group to
  // the right of the document's.
  await h.receive({ type: "openEntry", key: "knuth1984" });
  await h.receive({ type: "openEntry", key: "doe99" });
  const shown = vscode._state.shownDocuments.map((d) => [d.uri, d.options.viewColumn, d.options.selection.start]);
  assert.deepEqual(shown, [
    [path.join(tmp, "refs.bib"), 2, { line: 2, character: 6 }],
    [doc, 2, { line: 3, character: 8 }],
  ]);
  // Gone from its file since the list was drawn: said, and nothing opened.
  await h.receive({ type: "openEntry", key: "nowhere" });
  assert.equal(vscode._state.shownDocuments.length, 2);
  assert.deepEqual(vscode._state.infoMessages.map((m) => m.message), [
    "The entry @nowhere was not found in the bibliography files the header names.",
  ]);
  h.dispose();
  fs.rmSync(tmp, { recursive: true, force: true });
});

// A second entry opens in the tab the first one opened (the owner,
// 2026-09-30): the click on the list leaves the file's group the active one,
// and "beside" it was a new group on every click, three clicks and three
// groups in VS Code. The tab it has in any group but the document's is the
// one; one behind the document, in its own group, would hide the list if it
// were shown there; the document's own tab is the MDM editor's and not the
// text the header is written in.
test("an entry opens in the tab its file has already, and beside the document otherwise", () => {
  vscode._reset();
  const bib = vscode.Uri.file("/w/refs.bib");
  const doc = vscode.Uri.file("/w/doc.mdm");
  const text = (uri) => ({ input: { uri } });
  const mdm = { input: { uri: doc, viewType: "mdm.editor" } };
  const other = { input: { uri: vscode.Uri.file("/w/notes.txt") } };
  // Open nowhere: the group to the right of the document's, wherever that is.
  vscode._state.tabGroups = [{ viewColumn: 1, tabs: [mdm] }];
  assert.equal(ext.entryColumn(bib, 1), 2);
  assert.equal(ext.entryColumn(bib, 2), 3);
  // Open in another group, active or not, to the left or to the right.
  vscode._state.tabGroups = [
    { viewColumn: 1, tabs: [mdm] },
    { viewColumn: 2, tabs: [other] },
    { viewColumn: 3, tabs: [other, text(bib)] },
  ];
  assert.equal(ext.entryColumn(bib, 1), 3);
  vscode._state.tabGroups = [{ viewColumn: 1, tabs: [text(bib)] }, { viewColumn: 2, tabs: [mdm] }];
  assert.equal(ext.entryColumn(bib, 2), 1);
  // Only behind the document, in its own group: beside it instead.
  vscode._state.tabGroups = [{ viewColumn: 1, tabs: [mdm, text(bib)] }];
  assert.equal(ext.entryColumn(bib, 1), 2);
  // The header's entry: the document's MDM tab is not its text.
  vscode._state.tabGroups = [{ viewColumn: 1, tabs: [mdm] }, { viewColumn: 2, tabs: [other] }];
  assert.equal(ext.entryColumn(doc, 1), 2);
  vscode._state.tabGroups = [{ viewColumn: 1, tabs: [mdm] }, { viewColumn: 3, tabs: [text(doc)] }];
  assert.equal(ext.entryColumn(doc, 1), 3);
  // A document whose group is not known: beside the active one, and its
  // own MDM tab is not taken for the header's text there either.
  vscode._state.tabGroups = [];
  assert.equal(ext.entryColumn(bib, undefined), vscode.ViewColumn.Beside);
  vscode._state.tabGroups = [{ viewColumn: 1, tabs: [mdm] }];
  assert.equal(ext.entryColumn(doc, undefined), vscode.ViewColumn.Beside);
});

test("a rule with a line straight under it gets the blank line the copy needs", () => {
  // The bug this settles: the editor draws a rule, Pandoc reads the fence of a
  // YAML metadata block that runs to the next `---` and takes the score with
  // it, and Quarto dies in its own reader with "Error parsing YAML metadata".
  assert.equal(
    ext.withBreaks("Intro\n\n---\n```abc\nX:1\n```\n"),
    "Intro\n\n---\n\n```abc\nX:1\n```\n"
  );
  // A rule that already has its blank line, and one at the end of the file,
  // are left exactly as they are.
  const clean = "a\n\n---\n\nb\n";
  assert.equal(ext.withBreaks(clean), clean);
  assert.equal(ext.withBreaks("a\n\n---\n"), "a\n\n---\n");

  // Two rules running into each other: the second one is served as well.
  assert.equal(ext.withBreaks("a\n\n---\n---\nb\n"), "a\n\n---\n\n---\n\nb\n");

  // Inside a fence the dashes are code, and a blank line in an ABC block would
  // end the tune. Backticks and tildes both, and the fence that closes is the
  // one of the same character.
  const fenced = "```md\nA\n---\nB\n```\n";
  assert.equal(ext.withBreaks(fenced), fenced);
  const tilde = "~~~md\n```\n---\nB\n~~~\n";
  assert.equal(ext.withBreaks(tilde), tilde);

  // Only an unbroken run of dashes: a spaced rule is how Pandoc rules the
  // columns of a simple table, and `***` is a rule to Pandoc whatever follows.
  const spaced = "a\n\n- - -\nb\n";
  assert.equal(ext.withBreaks(spaced), spaced);
  const stars = "a\n\n***\nb\n";
  assert.equal(ext.withBreaks(stars), stars);
  // Four spaces in is an indented code block, not a rule.
  const code = "a\n\n    ---\n    b\n";
  assert.equal(ext.withBreaks(code), code);

  // The header is not the body: its own fences are left where they are, and
  // the first line under it counts as the start of the document.
  assert.equal(
    ext.withBreaks("---\ntitle: T\n---\n---\nb\n"),
    "---\ntitle: T\n---\n---\n\nb\n"
  );

  // A CRLF document comes back CRLF, blank line included.
  assert.equal(
    ext.withBreaks("a\r\n\r\n---\r\nb\r\n"),
    "a\r\n\r\n---\r\n\r\nb\r\n"
  );
});

// The blank lines the copy is given, as input and what Quarto is handed. Read
// by withBreaks here and by the awk of bin/mdm below, so the export and the
// command line render the same document.
const COPY_BREAKS = [
  // A list straight under a line of text: a list to CommonMark, which the
  // editor reads, and one paragraph with the dashes in it to Pandoc. The
  // opening of example.mdm, as it was seen on the page (2026-09-14).
  ["Intro at once: \n- a\n- b\n", "Intro at once: \n\n- a\n- b\n"],
  ["Intro\n1. a\n2. b\n", "Intro\n\n1. a\n2. b\n"],
  ["Intro\n1) a\n", "Intro\n\n1) a\n"],
  ["**Bold:**\n+ x\n", "**Bold:**\n\n+ x\n"],
  ["> quote\n- item\n", "> quote\n\n- item\n"],
  ["# H\ntext\n- item\n", "# H\ntext\n\n- item\n"],
  ["$$\na\n$$\n- item\n", "$$\na\n$$\n\n- item\n"],
  ["~~~\n- x\n~~~\n- y\n", "~~~\n- x\n~~~\n\n- y\n"],
  ["---\ntitle: T\n---\ntext\n- item\n", "---\ntitle: T\n---\ntext\n\n- item\n"],
  // Where CommonMark does not start a list either, or the two already agree,
  // nothing goes in. An ordered item numbered other than 1 does not interrupt
  // a paragraph, which is why Pandoc's lists_without_preceding_blankline was
  // not taken: it made this line of wrapped prose a list numbered from 2026.
  ["The year was\n2026. Then\n", "The year was\n2026. Then\n"],
  ["Intro\n2. a\n", "Intro\n2. a\n"],
  ["- a\n- b\n", "- a\n- b\n"],
  ["- a\n  cont\n  - sub\n", "- a\n  cont\n  - sub\n"],
  ["- a\ncont lazy\n- b\n", "- a\ncont lazy\n- b\n"],
  ["1. a\n2. b\ntext\n- c\n", "1. a\n2. b\ntext\n- c\n"],
  ["# H\n- item\n", "# H\n- item\n"],
  ["text\n-\n", "text\n-\n"],
  ["text\n- \n", "text\n- \n"],
  ["text\n    - item\n", "text\n    - item\n"],
  ["text\n\t- item\n", "text\n\t- item\n"],
  ["---\ntitle: T\n---\n- item\n", "---\ntitle: T\n---\n- item\n"],
  // A line that looks like an item inside a fence is code, and inside a `$$`
  // block it is LaTeX, where a blank line would end the formula.
  ["```\ntext\n- x\n```\n", "```\ntext\n- x\n```\n"],
  ["$$\na\n- b\n$$\n", "$$\na\n- b\n$$\n"],
  ["$$\na\n\n- b\n", "$$\na\n\n- b\n"],
  // And the rule, which came first: a line of dashes with text under it.
  ["Intro\n\n---\n```abc\nX:1\n```\n", "Intro\n\n---\n\n```abc\nX:1\n```\n"],
  ["a\n---\n- item\n", "a\n---\n\n- item\n"],
  ["a\n\n---\n---\nb\n", "a\n\n---\n\n---\n\nb\n"],
  // The header of the copy, as Pandoc reads it: closed by `...` too, or
  // empty, and a `---` over a blank line is the rule it is anywhere else.
  ["---\ntitle: T\n...\ntext\n- item\n", "---\ntitle: T\n...\ntext\n\n- item\n"],
  ["---\n---\n- item\n", "---\n---\n- item\n"],
  ["---\n\nrule\n- item\n", "---\n\nrule\n\n- item\n"],
  // A table whose header row stands straight under a line of text: a table
  // to CommonMark and to GitHub, one paragraph with the pipes in it to
  // Pandoc (G039). Not a line with a pipe over a dash underline of another
  // width, which is a setext heading to both, and not under an item.
  ["Text above.\n| a | b |\n|---|---|\n| 1 | 2 |\n", "Text above.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n"],
  ["Text\na | b\n--|--\n", "Text\n\na | b\n--|--\n"],
  ["a | b\n---\n", "a | b\n---\n"],
  ["Text\na | b | c\n--|--\n", "Text\na | b | c\n--|--\n"],
  ["- item\n| a |\n|---|\n", "- item\n| a |\n|---|\n"],
  // A `***`, `___` or spaced rule under a line of text, or under an item,
  // is a rule to CommonMark and more of the paragraph to Pandoc (G039).
  ["Text above.\n***\n", "Text above.\n\n***\n"],
  ["Text\n_ _ _\n", "Text\n\n_ _ _\n"],
  ["Text\n- - -\n", "Text\n\n- - -\n"],
  // Once held as a line no list rule touches (which is still true: the
  // blank line is the rule's, not the list's).
  ["a\n* * *\n", "a\n\n* * *\n"],
  ["- foo\n* * *\n- bar\n", "- foo\n\n* * *\n- bar\n"],
  // A line of dashes under an item is a rule to CommonMark and a heading
  // inside the item to Pandoc; under a paragraph outside a list it is the
  // setext underline it is to both (G039).
  ["- item\n---\n\nSep end.\n", "- item\n\n---\n\nSep end.\n"],
  ["- item\n  more\n---\n", "- item\n  more\n\n---\n"],
  ["text\n---\n", "text\n---\n"],
  // A heading indented up to three spaces comes to the margin, unless it
  // stands inside a list, where the indent is the item's (G027).
  ["   # Indented\n", "# Indented\n"],
  ["text\n  ## Two\n", "text\n## Two\n"],
  ["- a\n   # h\n", "- a\n   # h\n"],
  ["- a\n\n   # h\n", "- a\n\n   # h\n"],
  ["    # code\n", "    # code\n"],
  // A setext underline set in one to three spaces comes to the margin, where
  // Pandoc reads it (the text's own indentation it takes as it is); in a
  // list, under a quote's line or under code it is no underline (G041).
  ["Title\n  =====\n", "Title\n=====\n"],
  ["  Title\n   ---\n\nText\n", "  Title\n---\n\nText\n"],
  ["- item\n  ===\n", "- item\n  ===\n"],
  ["> quote\n  ===\n", "> quote\n  ===\n"],
  ["    code\n  ===\n", "    code\n  ===\n"],
  ["Title\n\t=====\n", "Title\n\t=====\n"],
  // A `#` ending a heading with no space before it is escaped, so that
  // Pandoc keeps the sharp CommonMark keeps (G027, G112); a closing run
  // with a space before it, or one escaped already, is left alone.
  ["## Sonata in F#\n", "## Sonata in F\\#\n"],
  ["# foo#\n", "# foo\\#\n"],
  ["## Title ##\n", "## Title ##\n"],
  ["### foo \\###\n", "### foo \\###\n"],
  ["Key of C#\n", "Key of C#\n"],
];

test("a list straight under a line of text gets the blank line the copy needs", () => {
  for (const [input, copy] of COPY_BREAKS) {
    assert.equal(ext.withBreaks(input), copy, "for " + JSON.stringify(input));
  }
  // A CRLF document comes back CRLF, blank line included.
  assert.equal(ext.withBreaks("a\r\n- b\r\n"), "a\r\n\r\n- b\r\n");
});

// bin/mdm cannot run the extension's JavaScript, so it draws the same blank
// lines in awk, and a rule added to one of them and not the other is a
// document that renders one way from the editor and another from a terminal.
// Its breaks() is read out of the script and run on every case above.
test("the command line's copy is given the same blank lines as the export's", {
  skip: process.platform === "win32" && "bin/mdm is a bash script",
}, () => {
  const { execFileSync } = require("node:child_process");
  const script = fs.readFileSync(path.join(__dirname, "..", "bin", "mdm"), "utf8");
  const fn = /^breaks\(\) \{[\s\S]*?^\}$/m.exec(script);
  assert.ok(fn, "no breaks() in bin/mdm");
  for (const [input, copy] of COPY_BREAKS) {
    const out = execFileSync("bash", ["-c", fn[0] + "\nbreaks"], { input, encoding: "utf8" });
    assert.equal(out, copy, "bin/mdm, for " + JSON.stringify(input));
    assert.equal(out, ext.withBreaks(input), "the two copies part, for " + JSON.stringify(input));
  }
});

test("the blank line a rule needs goes into the copy and not into the document", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const restore = usePath(fakeBin(tmp));
  const doc = path.join(tmp, "doc.mdm");
  const source = "---\ntitle: T\nfilters:\n  - mdm\n---\n\nIntro\n\n---\n```abc\nX:1\nK:C\nCDEF|\n```\n";
  fs.writeFileSync(doc, source);
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  await h.receive({ type: "export", to: "html" });
  restore();

  const copy = fs.readFileSync(path.join(tmp, "copy.qmd"), "utf8");
  assert.ok(
    copy.includes("Intro\n\n---\n\n```abc\n"),
    "Quarto was handed the rule with the score still glued under it"
  );
  assert.equal(fs.readFileSync(doc, "utf8"), source, "the document itself was rewritten");
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("a document that asks for the format links keeps them", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const restore = usePath(fakeBin(tmp));
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, "---\nformat-links: true\nfilters:\n  - mdm\n---\n\nBody\n");
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  await h.receive({ type: "export", to: "html" });
  restore();

  const args = fs.readFileSync(path.join(tmp, "args.txt"), "utf8").trim().split("\n")[0];
  assert.ok(!args.includes("format-links:false"), "the document's own choice was overruled");
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ---------- The export as the light half of the extension ----------
//
// None of these tools is looked for when the extension starts: the editor
// draws and plays scores knowing nothing about Quarto. An export is the only
// thing that asks, and what it has to do when the answer is no is say which
// tool is missing, where to get it, and where the whole story is. The reader
// is a musician: a notice of a missing tool is a warning with a button to the
// page that fixes it, and its log opens on the steps. Settled on 2026-09-12,
// after a Mac reported the old notice, which named Quarto and kept the page to
// get it from in the log, behind a PATH of 33 folders.

test("without Quarto the export names it, offers its page and logs where it looked", async (t) => {
  if (fs.existsSync(MAC_QUARTO)) {
    t.skip("this machine has a Quarto at " + MAC_QUARTO);
    return;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const empty = path.join(tmp, "empty");
  fs.mkdirSync(empty);
  const home = path.join(tmp, "home");
  fs.mkdirSync(home);
  const restorePath = usePath(empty);
  const restoreMachine = useMachine("darwin", { HOME: home });
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  vscode._state.warningChoices["needs Quarto"] = "Download Quarto";
  await h.receive({ type: "export", to: "html" });
  await settle();
  vscode._state.warningChoices["needs Quarto"] = "Show log";
  await h.receive({ type: "export", to: "html" });
  await settle();
  restoreMachine();
  restorePath();

  assert.deepEqual(vscode._state.errorMessages, [], "a missing program was reported as a failure");
  assert.equal(vscode._state.warningMessages.length, 2);
  const notice = vscode._state.warningMessages[0];
  assert.match(notice.message, /^MDM: exporting needs Quarto, a free program/);
  assert.match(notice.message, /Install it and export again\./);
  assert.match(notice.message, /The editor works without it\.$/);
  assert.deepEqual(notice.buttons, ["Download Quarto", "Show log"]);
  assert.deepEqual(
    vscode._state.openedExternal,
    ["https://quarto.org/docs/get-started/"],
    "Download Quarto did not open the page Quarto is installed from"
  );
  const channel = exportLog();
  assert.equal(channel.shown, 1, "the Show log button did not open the channel");
  const log = channel.lines.join("\n");
  assert.match(log, /^Exporting needs Quarto/, "the log does not open on what to do");
  assert.match(log, /1\. Download Quarto from https:\/\/quarto\.org\/docs\/get-started\/ and install it\./);
  assert.match(log, /quit Visual Studio Code completely and open it again/);
  assert.ok(log.includes("  " + MAC_QUARTO + "\n"), "the installer's folder was not named");
  assert.ok(
    log.includes("  " + path.join(home, "Applications", "quarto", "bin", "quarto") + "\n"),
    "the installer's folder under HOME was not named"
  );
  assert.ok(
    log.indexOf("Download Quarto from") < log.indexOf("PATH: " + empty),
    "the PATH comes before the way out"
  );
  assert.equal(vscode._state.progressTitles.length, 0, "a render was started with no Quarto");
  fs.rmSync(tmp, { recursive: true, force: true });
});

// The PATH the editor runs with is the one it started with (VS Code reads the
// shell's environment once), so a Quarto installed while it was open is on
// disk and not on it, and the macOS installer's link into /usr/local/bin fails
// where that folder does not exist. The notice asks the reader to install
// Quarto and export again; this is what makes the second half true.
test("a Quarto installed while the editor was open is found where its installer put it", async (t) => {
  if (fs.existsSync(MAC_QUARTO)) {
    t.skip("this machine has a Quarto at " + MAC_QUARTO + ", which is looked in first");
    return;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const empty = path.join(tmp, "empty");
  fs.mkdirSync(empty);
  const installed = path.join(tmp, "Applications", "quarto", "bin");
  fs.mkdirSync(installed, { recursive: true });
  fs.renameSync(path.join(fakeBin(tmp), "quarto"), path.join(installed, "quarto"));
  const restorePath = usePath(empty);
  const restoreMachine = useMachine("darwin", { HOME: tmp });
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  await h.receive({ type: "export", to: "html" });
  restoreMachine();
  restorePath();

  assert.deepEqual(vscode._state.warningMessages, [], "the export said Quarto is not installed");
  assert.equal(vscode._state.progressTitles.length, 1, "the export did not start");
  assert.ok(
    fs.existsSync(path.join(tmp, "args.txt")),
    "the Quarto in the installer's folder was not the one that ran"
  );
  assert.ok(
    exportLog().lines.join("\n").includes(path.join(installed, "quarto") + " render"),
    "the log does not say which Quarto ran"
  );
  fs.rmSync(tmp, { recursive: true, force: true });
});

// The folders of the systems a test cannot run on. The list is the one
// Quarto's own VS Code extension scans (context.ts in quarto-dev/quarto)
// less the RStudio bundles, and the macOS and Windows paths are the install
// locations of Quarto's .pkg (installer.ts) and .msi (quarto.wxs).
test("Quarto and Chrome are looked for in their installer folders", () => {
  assert.deepEqual(ext.quartoInstalls("darwin", { HOME: "/Users/u" }), [
    "/Applications/quarto/bin/quarto",
    "/Users/u/Applications/quarto/bin/quarto",
  ]);
  assert.deepEqual(
    ext.quartoInstalls("win32", {
      ProgramFiles: "D:\\Programs",
      LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local",
    }),
    [
      "D:\\Programs\\Quarto\\bin\\quarto.exe",
      "C:\\Users\\u\\AppData\\Local\\Programs\\Quarto\\bin\\quarto.exe",
    ]
  );
  // Without the variables: the folder Windows puts programs in by default,
  // and no folder of the user's.
  assert.deepEqual(ext.quartoInstalls("win32", {}), [
    "C:\\Program Files\\Quarto\\bin\\quarto.exe",
  ]);
  assert.deepEqual(ext.quartoInstalls("linux", { HOME: "/home/u" }), [
    "/opt/quarto/bin/quarto",
  ]);
  // A system Quarto ships no installer for has nowhere to look but the PATH.
  assert.deepEqual(ext.quartoInstalls("freebsd", { HOME: "/home/u" }), []);

  // Microsoft Edge after Chrome: it prints a page with the same flags, and
  // every Windows 10 and 11 has it, where a machine with no Chrome and no TeX
  // made no PDF at all (2026-09-28).
  assert.deepEqual(ext.chromeInstalls("darwin", { HOME: "/Users/u" }), [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Users/u/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Users/u/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ]);
  assert.deepEqual(
    ext.chromeInstalls("win32", {
      LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local",
      ProgramFiles: "D:\\Programs",
      "ProgramFiles(x86)": "E:\\Programs (x86)",
    }),
    [
      "C:\\Users\\u\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe",
      "D:\\Programs\\Google\\Chrome\\Application\\chrome.exe",
      "E:\\Programs (x86)\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Users\\u\\AppData\\Local\\Microsoft\\Edge\\Application\\msedge.exe",
      "D:\\Programs\\Microsoft\\Edge\\Application\\msedge.exe",
      "E:\\Programs (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    ]
  );
  assert.deepEqual(ext.chromeInstalls("win32", {}), [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ]);
  assert.deepEqual(ext.chromeInstalls("linux", { HOME: "/home/u" }), []);

  // And Edge is what a machine with no Chrome prints with. A Mac user's own
  // Applications folder is the one place of the list a test can write to;
  // on a Mac with Chrome in /Applications that Chrome is taken first.
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-home-"));
  const edge = path.join(home, "Applications", "Microsoft Edge.app", "Contents", "MacOS", "Microsoft Edge");
  fs.mkdirSync(path.dirname(edge), { recursive: true });
  fs.writeFileSync(edge, "#!/bin/sh\nexit 0\n");
  fs.chmodSync(edge, 0o755);
  const restoreMachine = useMachine("darwin", { HOME: home });
  const restorePath = usePath(path.join(home, "no-bin"));
  try {
    const system = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    assert.equal(ext.findChrome(), fs.existsSync(system) ? system : edge);
  } finally {
    restorePath();
    restoreMachine();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// What the filter needs to draw the scores of a PDF that LaTeX typesets, and
// what the notice asks for when the machine lacks it. The filter's first road
// is Chrome, trimmed by pdfcrop, and its second abcm2ps through epstopdf; both
// run Ghostscript. The check used to ask for Chrome or abcm2ps and nothing
// else, and let a machine with Chrome and no pdfcrop through to a PDF with its
// scores left as text. The notice always asks for Chrome's road, the one that
// draws the scores the editor draws, and its log names the setting that asked
// for LaTeX, which is the reader's way back to a PDF that needs none of it.
test("a PDF with scores asked of LaTeX names what it lacks when no Chrome can print it", async () => {
  const cases = [
    {
      what: "nothing but Quarto",
      tools: {},
      message: /^MDM: a PDF typeset with LaTeX needs Google Chrome and a complete TeX to draw its scores, and this computer does not have them\. Install both, then quit Visual Studio Code, open it again and export\.$/,
      buttons: ["Download Chrome", "Download TeX", "Show log"],
      missing: "Not found on this computer: Google Chrome, pdfcrop, Ghostscript (gs).",
    },
    {
      what: "TeX, and no Chrome",
      tools: { pdfcrop: true, gs: true },
      message: /^MDM: a PDF typeset with LaTeX needs Google Chrome to draw its scores, and it is not installed on this computer\. Install it and export again\.$/,
      buttons: ["Download Chrome", "Show log"],
      missing: "Not found on this computer: Google Chrome.",
      press: "Download Chrome",
      opens: ["https://www.google.com/chrome/"],
    },
  ];
  for (const c of cases) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
    const restore = usePath(fakeBin(tmp, c.tools));
    const doc = path.join(tmp, "doc.mdm");
    fs.writeFileSync(doc, SOURCE + "\n```{.abc}\nX:1\nK:C\nCDEF|\n```\n");
    const h = boot("Body\n", { "mdm.pdfEngine": "latex" }, null, "file://" + doc);
    vscode._state.workspaceFolder = tmp;
    if (c.press) vscode._state.warningChoices["to draw its scores"] = c.press;

    await h.receive({ type: "export", to: "pdf" });
    await settle();
    restore();

    assert.deepEqual(vscode._state.errorMessages, [], c.what + ": reported as a failure");
    assert.equal(vscode._state.warningMessages.length, 1, c.what + ": no notice");
    assert.match(vscode._state.warningMessages[0].message, c.message, c.what);
    assert.deepEqual(vscode._state.warningMessages[0].buttons, c.buttons, c.what);
    const log = exportLog().lines.join("\n");
    assert.ok(log.includes(c.missing), c.what + ": the log does not name what is missing");
    assert.match(log, /sudo apt install abcm2ps/, c.what + ": the other road is not offered");
    assert.match(log, /mdm\.pdfEngine is set to latex in the Settings/, c.what + ": the log does not say what asked for LaTeX");
    if (c.opens) assert.deepEqual(vscode._state.openedExternal, c.opens, c.what);
    // The fake Quarto writes its arguments down when it is called at all.
    assert.ok(
      !fs.existsSync(path.join(tmp, "args.txt")),
      c.what + ": the PDF was rendered with scores it cannot draw"
    );
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// A document that points mdm.chrome somewhere is waved through even when
// the pre-flight sees neither engraver: the filter is the one that resolves
// that path (and degrades with a log line if it is wrong), and the
// pre-flight used to refuse the export for a Chrome it could not see.
test("a document that names mdm.chrome is left to the filter", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const restore = usePath(fakeBin(tmp));
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(
    doc,
    "---\ntitle: T\nmdm:\n  chrome: /opt/somewhere/chrome\nfilters:\n  - mdm\n---\n\n" +
      "```{.abc}\nX:1\nK:C\nCDEF|\n```\n"
  );
  const h = boot("Body\n", { "mdm.pdfEngine": "latex" }, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  await h.receive({ type: "export", to: "pdf" });
  restore();

  assert.deepEqual(vscode._state.errorMessages, []);
  assert.deepEqual(vscode._state.warningMessages, []);
  assert.equal(vscode._state.progressTitles.length, 1, "the export did not start");
  fs.rmSync(tmp, { recursive: true, force: true });
});

// Either road of the filter carries a typeset PDF when it is whole: Chrome
// with pdfcrop and Ghostscript, the one that draws the editor's own scores,
// or abcm2ps with epstopdf and Ghostscript, without a Chrome.
test("a PDF with scores asked of LaTeX exports when one of the filter's roads is whole", async () => {
  const roads = [
    { what: "Chrome's", tools: { chrome: true, pdfcrop: true, gs: true } },
    { what: "abcm2ps's", tools: { abcm2ps: true, epstopdf: true, gs: true } },
  ];
  for (const road of roads) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
    const restore = usePath(fakeBin(tmp, road.tools));
    const doc = path.join(tmp, "doc.mdm");
    fs.writeFileSync(doc, SOURCE + "\n```{.abc}\nX:1\nK:C\nCDEF|\n```\n");
    const h = boot("Body\n", { "mdm.pdfEngine": "latex" }, null, "file://" + doc);
    vscode._state.workspaceFolder = tmp;

    await h.receive({ type: "export", to: "pdf" });
    restore();

    assert.deepEqual(vscode._state.errorMessages, [], road.what + " road");
    assert.deepEqual(vscode._state.warningMessages, [], road.what + " road was refused");
    assert.equal(vscode._state.progressTitles.length, 1, road.what + " road: the export did not start");
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("a document with no scores is typeset without abcm2ps", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const restore = usePath(fakeBin(tmp));
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", { "mdm.pdfEngine": "latex" }, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  await h.receive({ type: "export", to: "pdf" });
  restore();

  assert.deepEqual(vscode._state.errorMessages, []);
  assert.deepEqual(vscode._state.warningMessages, []);
  assert.equal(vscode._state.progressTitles.length, 1);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("a render that fails keeps its whole log and offers to show it", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const noise = "line of quarto output";
  const restore = usePath(fakeBin(tmp, { code: 1, say: noise }));
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  await h.receive({ type: "export", to: "html" });
  await settle();
  restore();

  assert.equal(vscode._state.errorMessages.length, 1);
  assert.match(vscode._state.errorMessages[0].message, /export of doc\.mdm failed/);
  assert.deepEqual(vscode._state.errorMessages[0].buttons, ["Show log"]);
  const lines = exportLog().lines.join("\n");
  assert.ok(lines.includes(noise), "Quarto's own output is not in the channel");
  assert.match(lines, /exited with 1/);
  assert.ok(lines.includes(path.join(tmp, "doc.qmd")), "the call itself was not written down");
  assert.ok(!fs.existsSync(path.join(tmp, "doc.qmd")), "a failed render left the copy behind");
  assert.deepEqual(vscode._state.infoMessages, [], "a failed export announced a file");
  assert.deepEqual(vscode._state.warningMessages, [], "a failed render was taken for a missing tool");
  fs.rmSync(tmp, { recursive: true, force: true });
});

// A PDF asked of LaTeX that Quarto finds no TeX for, on a computer with no
// browser to print it instead, is a missing tool and not a failure: the
// notice names TeX and sends its reader to the TeX for the system in hand.
// On a Mac that is MacTeX, which brings the pdfcrop and the Ghostscript the
// scores need; TinyTeX, the one Quarto's own words suggest, holds no pdfcrop
// in either of its package lists (rstudio/tinytex, tools/pkgs-custom.txt and
// tools/pkgs-yihui.txt). The words are Quarto's (latex.ts in
// quarto-dev/quarto-cli), the same in 1.9.37 and on main.
test("a PDF asked of LaTeX that Quarto finds no TeX for names TeX and offers the page for the system in hand", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const quartoSays =
    "No TeX installation was detected. Please run 'quarto install tinytex' to install TinyTex.";
  const restorePath = usePath(fakeBin(tmp, { code: 1, say: quartoSays }));
  const restoreMachine = useMachine("darwin", {});
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", { "mdm.pdfEngine": "latex" }, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;
  vscode._state.warningChoices["needs TeX"] = "Download TeX";

  await h.receive({ type: "export", to: "pdf" });
  await settle();
  restoreMachine();
  restorePath();

  assert.deepEqual(vscode._state.errorMessages, [], "a machine without TeX was told the export failed");
  assert.equal(vscode._state.warningMessages.length, 1);
  assert.match(
    vscode._state.warningMessages[0].message,
    /^MDM: a PDF typeset with LaTeX needs TeX, a free program that lays out the pages, and it is not installed on this computer\. Install it, then quit Visual Studio Code, open it again and export\.$/
  );
  assert.deepEqual(vscode._state.warningMessages[0].buttons, ["Download TeX", "Show log"]);
  assert.deepEqual(vscode._state.openedExternal, ["https://www.tug.org/mactex/"]);
  const log = exportLog().lines.join("\n");
  assert.ok(
    log.indexOf(quartoSays) !== -1 && log.indexOf(quartoSays) < log.indexOf("A PDF typeset with LaTeX needs TeX"),
    "Quarto's own words are not above the way out"
  );
  assert.match(log, /1\. Install MacTeX from https:\/\/www\.tug\.org\/mactex\/ \(it brings pdfcrop and Ghostscript as well\)\./);
  assert.match(log, /2\. Quit Visual Studio Code completely and open it again/);
  assert.match(log, /Left at browser, its default, the PDF is the HTML page printed by Chrome/, "the log does not say how to do without TeX");
  assert.ok(!fs.existsSync(path.join(tmp, "doc.qmd")), "the copy was left behind");
  assert.deepEqual(vscode._state.infoMessages, [], "an export with no PDF announced one");
  // The other systems, which a test cannot run on.
  assert.equal(ext.texPage("win32"), "https://www.tug.org/texlive/windows.html");
  assert.equal(ext.texPage("linux"), "https://www.tug.org/texlive/");
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ---------- The two roads to a PDF, and each standing in for the other ----------
//
// A PDF is printed from the page unless mdm.pdfEngine asks LaTeX for it, with
// TeX on the computer or without (2026-10-02). The tests of this section that
// set the engine to latex are the ones that held the export before that day,
// when LaTeX was asked first and the print stood in where there was no TeX;
// the ones that do not set it are the default.
//
// A quarto stand-in whose behaviour depends on --to, matching a real 1.9.37
// measured on 2026-09-12: it fails on a lone --to pdf with Quarto's own
// words and writes nothing; --to html alone writes the .html and succeeds.
// --to html,pdf fails the same way as a lone pdf and leaves an .html behind,
// and that page is not the one --to html writes: Quarto gives up at the
// failing format before the page's resources are put in, 49,682 bytes with
// no KaTeX and no look against 1,876,897 for the same copy rendered alone
// (measured 2026-09-14). This stand-in used to write the finished page there,
// and the export printed Quarto's unfinished one into the PDF with the suite
// green. `latexError` fails the PDF with LaTeX's words instead of Quarto's
// for a missing TeX, which leaves the same unfinished page (17,103 bytes
// against 1,843,445). And a chrome stand-in that writes real bytes to
// whatever --print-to-pdf names, standing in for the filter's own Chrome
// invocation for a score.
const FINISHED_PAGE = "<!doctype html><title>printed</title><p>hi</p>";
const UNFINISHED_PAGE = "<!doctype html><title>left by a failed render</title>";
// By absolute path, as the stand-ins' PATH holds no mkdir and no sleep.
const MKDIR = ["/bin/mkdir", "/usr/bin/mkdir"].find((p) => fs.existsSync(p)) || "mkdir";
const SLEEP = ["/bin/sleep", "/usr/bin/sleep"].find((p) => fs.existsSync(p)) || "sleep";

// What a PDF that fails leaves of its own besides the .tex, as a real Quarto
// 1.9.37 leaves it with no TeX and after a LaTeX error alike (measured
// 2026-09-14): an empty mediabag under the files folder, and the filter's
// cache of engravings.
function failedPdfFolders() {
  return (
    "    " + MKDIR + ' -p "${base}_files/mediabag" mdm_cache\n' +
    "    printf 'engraved\\n' > mdm_cache/cached.pdf\n"
  );
}

// `pageLibs` has the page's render write resources of its own into the files
// folder, which is a page whose header does not embed them. `slowPage` holds
// the page of the document of that stem back for as many seconds.
function fakeQuartoTexFallback(tmp, opts) {
  const options = opts || {};
  const bin = path.join(tmp, "bin");
  fs.mkdirSync(bin, { recursive: true });
  const quarto = path.join(bin, "quarto");
  const noTex = options.latexError
    ? "ERROR: compilation failed- error. Undefined control sequence."
    : "No TeX installation was detected. Please run quarto install tinytex.";
  fs.writeFileSync(
    quarto,
    "#!/bin/sh\n" +
      inspectStandIn(tmp) +
      'echo "$@" >> "' + tmp + '/calls.txt"\n' +
      'file=${2##*/}\n' +
      'base=${file%.qmd}\n' +
      // The .tex goes down the way Quarto's own does: named after the copy's
      // stem and left there when the engine fails. Without it the test that
      // says the reader's .tex survives cannot fail, and it did not: an
      // 11-byte file of the reader's came back 14,160 bytes of preamble from
      // a real Quarto 1.9.37 while the suite stayed green (2026-09-13).
      'case " $* " in\n' +
      '  *" --to pdf "*)\n' +
      "    printf 'quarto wrote this\\n' > \"$base.tex\"\n" +
      failedPdfFolders() +
      '    echo "' + noTex + '" >&2\n' +
      "    exit 1 ;;\n" +
      '  *" --to html,pdf "*)\n' +
      "    printf '" + UNFINISHED_PAGE + "' > \"$base.html\"\n" +
      "    printf 'quarto wrote this\\n' > \"$base.tex\"\n" +
      failedPdfFolders() +
      '    echo "' + noTex + '" >&2\n' +
      "    exit 1 ;;\n" +
      '  *" --to html "*)\n' +
      (options.slowPage
        ? '    [ "$base" = "' + options.slowPage.stem + '" ] && ' + SLEEP + " " + options.slowPage.seconds + "\n"
        : "") +
      (options.pageLibs
        ? "    " + MKDIR + ' -p "${base}_files/libs"\n' +
          "    printf 'body{}\\n' > \"${base}_files/libs/page.css\"\n"
        : "") +
      "    printf '" + FINISHED_PAGE + "' > \"$base.html\"\n" +
      "    exit 0 ;;\n" +
      "esac\n" +
      "exit 0\n"
  );
  fs.chmodSync(quarto, 0o755);
  return bin;
}

// A Quarto that names what it writes as Quarto 1.9.37 does: the LaTeX of a
// PDF under the copy's stem with each character TeX cannot take in a file
// name made a hyphen (texSafeFilename in its core/tex.ts), the PDF under that
// same stem unless --output names it, and the page under the stem as it is.
// With `noTex` the PDF render leaves its LaTeX and stops, as it does on a
// machine with no TeX; with TeX it writes the PDF and takes the LaTeX away.
// In Node, by the absolute path of the one running the tests, since the PATH
// a test runs under holds the stand-ins and nothing else.
function fakeQuartoNames(tmp, opts) {
  const options = opts || {};
  const bin = path.join(tmp, "bin");
  fs.mkdirSync(bin, { recursive: true });
  const quarto = path.join(bin, "quarto");
  const script = [
    "#!" + process.execPath,
    "const fs = require('fs');",
    "const path = require('path');",
    "const args = process.argv.slice(2);",
    // `quarto inspect`, as inspectStandIn answers it for the shell stand-ins.
    "if (args[0] === 'inspect') {",
    "  fs.appendFileSync(" + JSON.stringify(path.join(tmp, "bin", "inspect-calls.txt")) + ", args.join(' ') + '\\n');",
    "  try { fs.writeSync(1, fs.readFileSync(" + JSON.stringify(path.join(tmp, "bin", "inspect.json")) + ", 'utf8')); } catch (e) {}",
    "  process.exit(fs.existsSync(" + JSON.stringify(path.join(tmp, "bin", "inspect.fails")) + ") ? 1 : 0);",
    "}",
    "fs.appendFileSync(" + JSON.stringify(path.join(tmp, "calls.txt")) + ", JSON.stringify(args) + '\\n');",
    "const at = (flag) => { const i = args.indexOf(flag); return i === -1 ? null : args[i + 1]; };",
    "const stem = path.basename(args[1], '.qmd');",
    "const safe = stem.replace(/[ <>()|:&;#?*'\\\\/]/g, '-');",
    "const to = at('--to');",
    "if (to === 'html') { fs.writeFileSync(at('--output') || stem + '.html', '" + FINISHED_PAGE + "'); process.exit(0); }",
    "if (to === 'pdf') {",
    "  fs.writeFileSync(safe + '.tex', 'quarto wrote this\\n');",
    options.noTex
      ? "  process.stderr.write('No TeX installation was detected. Please run quarto install tinytex.\\n'); process.exit(1);"
      : "  fs.writeFileSync(at('--output') || safe + '.pdf', '%PDF-1.4 fake\\n'); fs.unlinkSync(safe + '.tex'); process.exit(0);",
    "}",
    "process.exit(0);",
  ].join("\n");
  fs.writeFileSync(quarto, script + "\n");
  fs.chmodSync(quarto, 0o755);
  return bin;
}

function fakeChromePrint(bin, opts) {
  const options = opts || {};
  const chrome = path.join(bin, "google-chrome");
  fs.writeFileSync(
    chrome,
    "#!/bin/sh\n" +
      'echo "$@" >> "' + path.dirname(bin) + '/chrome-calls.txt"\n' +
      "pdf=\"\"\nprofile=\"\"\n" +
      'for a in "$@"; do case "$a" in\n' +
      '  --print-to-pdf=*) pdf="${a#--print-to-pdf=}";;\n' +
      '  --user-data-dir=*) profile="${a#--user-data-dir=}";;\n' +
      "esac; done\n" +
      '[ -n "$profile" ] && [ -d "$profile" ] || exit 22\n' +
      'printf "%s\\n" "$profile" > "' + path.dirname(bin) + '/chrome-profile.txt"\n' +
      // The page it was handed, which is the last argument, kept so a test can
      // say which page went into the PDF. Builtins only, for the PATH above.
      'page=""; for a in "$@"; do page="$a"; done\n' +
      ': > "' + path.dirname(bin) + '/chrome-page.txt"\n' +
      'while IFS= read -r l || [ -n "$l" ]; do printf "%s" "$l" >> "' +
      path.dirname(bin) + '/chrome-page.txt"; done < "$page"\n' +
      (options.hang
        ? // By absolute path: the PATH a test runs under holds the stand-ins
          // and nothing else, so a bare `sleep` is not found and the
          // stand-in exits at once, which is the opposite of the case.
          (["/bin/sleep", "/usr/bin/sleep"].find((p) => fs.existsSync(p)) ||
            "sleep") + " 30\n"
        : options.fail
          ? "exit 1\n"
          : "printf '%s\\n' '%PDF-1.4 fake' > \"$pdf\"\nexit 0\n")
  );
  fs.chmodSync(chrome, 0o755);
}

// A document named with a space and brackets, as a musician names one. Quarto
// names a PDF after the stem of its LaTeX, with those characters made
// hyphens, so "my song (draft).mdm" came out as "my-song--draft-.pdf" while the
// notice named "my song (draft).pdf" and its button opened nothing; and the
// LaTeX a PDF made without TeX leaves behind, "my-song--draft-.tex", was
// looked for under the document's own name, so it stayed beside the document
// after every such export, and a reader's own file of that name was written
// over (found by the review of the export without TeX, 2026-09-28). Printed,
// the PDF is put at the document's name by the export itself, and is held to
// the same.
test("a PDF keeps its document's name, spaces and brackets and all", async () => {
  for (const engine of ["latex", "browser"]) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
    const bin = fakeQuartoNames(tmp);
    if (engine === "browser") fakeChromePrint(bin);
    const restore = usePath(bin);
    const doc = path.join(tmp, "my song (draft).mdm");
    fs.writeFileSync(doc, "---\ntitle: T\n---\n\nBody.\n");
    const h = boot("Body\n", { "mdm.pdfEngine": engine }, null, "file://" + doc);
    vscode._state.workspaceFolder = tmp;
    await h.receive({ type: "export", to: "pdf" });
    restore();
    const left = fs.readdirSync(tmp).filter((n) => !/^chrome-.*\.txt$/.test(n)).sort();
    assert.deepEqual(left, ["bin", "calls.txt", "my song (draft).mdm", "my song (draft).pdf"], engine + ": the folder holds " + left);
    assert.equal(vscode._state.infoMessages[0].message, "MDM: exported my song (draft).pdf", engine);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("a PDF asked of LaTeX with no TeX leaves no LaTeX under the name Quarto spells, and spares a reader's file of it", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const bin = fakeQuartoNames(tmp, { noTex: true });
  fakeChromePrint(bin);
  const restore = usePath(bin);
  const doc = path.join(tmp, "my song (draft).mdm");
  fs.writeFileSync(doc, "---\ntitle: T\n---\n\nBody.\n");
  const h = boot("Body\n", { "mdm.pdfEngine": "latex" }, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;
  await h.receive({ type: "export", to: "pdf" });
  const left = fs.readdirSync(tmp).filter((n) => !/^(bin|calls\.txt|chrome-.*\.txt)$/.test(n)).sort();
  assert.deepEqual(left, ["my song (draft).mdm", "my song (draft).pdf"], "the folder holds " + left);
  // A reader's own file under the name Quarto writes its LaTeX to.
  const mine = path.join(tmp, "my-song--draft-.tex");
  fs.writeFileSync(mine, "my own LaTeX\n");
  await h.receive({ type: "export", to: "pdf" });
  restore();
  assert.equal(fs.readFileSync(mine, "utf8"), "my own LaTeX\n", "the reader's .tex was written over");
  fs.rmSync(tmp, { recursive: true, force: true });
});

// Quarto and Chrome are started with no console window, which Windows opens
// for a console program started from one that has none, as the extension
// host has none; and Chrome in its own profile, where the debug.log it writes
// into its working folder on Windows goes away with the profile (one was
// found in a document's folder, 0.5.7 on Windows). Neither shows here, so
// what is read is how each was started: printed, a render of the page and a
// print of it; asked of LaTeX with no TeX, the PDF's render as well. And
// before either, the question of what the header asks of the PDF (pdfAsks),
// which is a Quarto started like the renders.
test("Quarto and Chrome start with no console window, and Chrome in its own profile", async () => {
  for (const [engine, renders] of [["browser", 1], ["latex", 2]]) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
    const bin = fakeQuartoNames(tmp, { noTex: true });
    fakeChromePrint(bin);
    const restore = usePath(bin);
    const doc = path.join(tmp, "doc.mdm");
    fs.writeFileSync(doc, "---\ntitle: T\n---\n\nBody.\n");
    const h = boot("Body\n", { "mdm.pdfEngine": engine }, null, "file://" + doc);
    vscode._state.workspaceFolder = tmp;
    const cp = require("node:child_process");
    const spawn = cp.spawn;
    const seen = [];
    cp.spawn = function (cmd, args, opts) {
      seen.push({ cmd: path.basename(cmd), does: args[0], opts: opts || {} });
      return spawn.apply(this, arguments);
    };
    try {
      await h.receive({ type: "export", to: "pdf" });
    } finally {
      cp.spawn = spawn;
      restore();
    }
    const quarto = seen.filter((c) => c.cmd === "quarto");
    const chrome = seen.filter((c) => c.cmd === "google-chrome");
    assert.deepEqual(
      quarto.map((c) => c.does),
      ["inspect"].concat(Array(renders).fill("render")),
      engine + ": not the question and the renders it takes: " + JSON.stringify(seen)
    );
    assert.ok(quarto.every((c) => c.opts.windowsHide === true), engine + ": Quarto opens a console window: " + JSON.stringify(quarto));
    assert.equal(chrome.length, 1, engine + ": Chrome did not print once: " + JSON.stringify(seen));
    assert.equal(chrome[0].opts.windowsHide, true, engine + ": Chrome opens a console window");
    const profile = fs.readFileSync(path.join(tmp, "chrome-profile.txt"), "utf8").trim();
    assert.equal(chrome[0].opts.cwd, profile, engine + ": Chrome does not run in its own profile");
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// A PDF open in a viewer that holds it, as Acrobat holds one on Windows: the
// print was made and could not take its place, and the notice said that a
// program was missing, "a PDF needs TeX" without a score and Chrome's print
// "did not work either" with one, where the answer is to close the viewer.
// The lock is played by the rename throwing what Windows throws. A printed
// PDF takes its place the same way on either road.
test("a PDF held open by a viewer is said to be held, and not a program missing", async () => {
  for (const [engine, scores] of [["browser", false], ["browser", true], ["latex", false], ["latex", true]]) {
    vscode._reset();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
    const bin = fakeQuartoNames(tmp, { noTex: true });
    fakeChromePrint(bin);
    const restore = usePath(bin);
    const doc = path.join(tmp, "held.mdm");
    fs.writeFileSync(doc, "---\ntitle: T\n---\n\nBody.\n" + (scores ? "\n```abc\nX:1\nK:C\nC|\n```\n" : ""));
    const h = boot("Body\n", { "mdm.pdfEngine": engine }, null, "file://" + doc);
    vscode._state.workspaceFolder = tmp;
    const rename = fs.renameSync;
    fs.renameSync = function (from, to) {
      if (String(to).endsWith("held.pdf")) {
        const e = new Error("EBUSY: resource busy or locked, rename");
        e.code = "EBUSY";
        throw e;
      }
      return rename.apply(this, arguments);
    };
    try {
      await h.receive({ type: "export", to: "pdf" });
    } finally {
      fs.renameSync = rename;
      restore();
    }
    const said = vscode._state.errorMessages.map((m) => m.message);
    const which = " (" + engine + ", scores: " + scores + ")";
    assert.deepEqual(vscode._state.warningMessages.map((m) => m.message), [], "a program was said to be missing" + which);
    assert.ok(
      said.some((m) => m.includes("could not be written over held.pdf. Close held.pdf in the program that has it open, and export again.")),
      "the notice does not say the PDF is held" + which + ": " + JSON.stringify(said)
    );
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// A Quarto whose HTML render fails, which is what a print meets when the
// document itself is what Quarto cannot read.
function fakeQuartoHtmlFails(tmp) {
  const bin = path.join(tmp, "bin");
  fs.mkdirSync(bin, { recursive: true });
  const quarto = path.join(bin, "quarto");
  fs.writeFileSync(
    quarto,
    "#!/bin/sh\n" +
      inspectStandIn(tmp) +
      'echo "$@" >> "' + tmp + '/calls.txt"\n' +
      'echo "ERROR: could not parse YAML" >&2\n' +
      "exit 1\n"
  );
  fs.chmodSync(quarto, 0o755);
  return bin;
}

function chromeCalls(tmp) {
  try {
    return fs.readFileSync(path.join(tmp, "chrome-calls.txt"), "utf8").trim().split("\n");
  } catch (e) {
    return [];
  }
}

function chromePage(tmp) {
  try {
    return fs.readFileSync(path.join(tmp, "chrome-page.txt"), "utf8");
  } catch (e) {
    return "";
  }
}

function chromeProfile(tmp) {
  try {
    return fs.readFileSync(path.join(tmp, "chrome-profile.txt"), "utf8").trim();
  } catch (e) {
    return "";
  }
}

// ---------- The PDF, printed unless LaTeX is asked for ----------

// The default, on a computer that has TeX: the stand-in Quarto here would
// typeset a PDF if asked, and is never asked. What is printed is a page
// rendered for the print alone, under a private name, so an earlier export's
// page beside the document stays what it was, and so do a .tex and a files
// folder of the reader's: nothing of LaTeX runs, and the .tex is not even
// moved aside for a render that never comes (setTexAside).
test("a PDF is printed from the page by default, with TeX on the computer, and nothing of LaTeX runs", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const bin = fakeQuartoNames(tmp);
  fakeChromePrint(bin);
  const restorePath = usePath(bin);
  const restoreUid = useUid(0);
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  fs.writeFileSync(path.join(tmp, "doc.html"), "an earlier HTML export\n");
  fs.writeFileSync(path.join(tmp, "doc.tex"), "a file that was already here\n");
  fs.mkdirSync(path.join(tmp, "doc_files"));
  fs.writeFileSync(path.join(tmp, "doc_files", "keep.txt"), "keep\n");
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;
  vscode._state.infoChoices["exported doc.pdf"] = "Open PDF";
  const rename = fs.renameSync;
  const renamed = [];
  fs.renameSync = function (from) {
    renamed.push(String(from));
    return rename.apply(this, arguments);
  };
  try {
    await h.receive({ type: "export", to: "pdf" });
    await settle();
  } finally {
    fs.renameSync = rename;
    restoreUid();
    restorePath();
  }

  assert.deepEqual(vscode._state.errorMessages, []);
  assert.deepEqual(vscode._state.warningMessages, [], "a PDF printed as asked came with a warning");
  assert.equal(vscode._state.infoMessages.length, 1);
  assert.equal(vscode._state.infoMessages[0].message, "MDM: exported doc.pdf");
  assert.deepEqual(vscode._state.infoMessages[0].buttons, ["Open PDF"]);
  assert.deepEqual(vscode._state.openedExternal, ["file://" + path.join(tmp, "doc.pdf")]);
  assert.equal(fs.readFileSync(path.join(tmp, "doc.pdf"), "utf8"), "%PDF-1.4 fake\n");
  // One render, of the page, under the private name; no PDF asked of Quarto.
  const calls = fs.readFileSync(path.join(tmp, "calls.txt"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(calls.length, 1, "not the one render of the page: " + JSON.stringify(calls));
  assert.equal(calls[0][calls[0].indexOf("--to") + 1], "html");
  assert.match(calls[0][1], /\.mdm-print-\d+-\d+-\d+\.qmd$/, "the page was not rendered under a private name");
  assert.equal(chromeCalls(tmp).length, 1, "Chrome did not print once");
  assert.match(chromeCalls(tmp)[0], /--no-sandbox/);
  // The bookmarks the typeset PDF has always had (printHtmlToPdf); that each
  // heading is in them once is read in a real print, in html.test.js.
  assert.match(
    chromeCalls(tmp)[0],
    /(^| )--generate-pdf-document-outline( |$)/,
    "the print does not ask Chrome for the outline"
  );
  assert.deepEqual(
    renamed.filter((from) => from === path.join(tmp, "doc.tex")),
    [],
    "the reader's .tex was moved aside for a LaTeX that never ran"
  );
  // The reader's files, byte for byte, and nothing of the run left behind.
  assert.equal(fs.readFileSync(path.join(tmp, "doc.html"), "utf8"), "an earlier HTML export\n");
  assert.equal(fs.readFileSync(path.join(tmp, "doc.tex"), "utf8"), "a file that was already here\n");
  assert.equal(fs.readFileSync(path.join(tmp, "doc_files", "keep.txt"), "utf8"), "keep\n");
  const left = fs.readdirSync(tmp).filter((n) => !/^(bin|calls\.txt|chrome-.*\.txt)$/.test(n)).sort();
  assert.deepEqual(left, ["doc.html", "doc.mdm", "doc.pdf", "doc.tex", "doc_files"], "the folder holds " + left);
  assert.ok(!fs.existsSync(chromeProfile(tmp)), "Chrome's temporary profile was left behind");
  assert.match(exportLog().lines.join("\n"), /doc\.mdm → pdf \(mdm\.pdfEngine: browser\)/, "the log does not say which road the PDF was asked of");
  fs.rmSync(tmp, { recursive: true, force: true });
});

// mdm.pdfEngine is read through its own allowlist: a settings.json carries
// whatever it carries, and anything but latex is the default.
test("a value of mdm.pdfEngine that is not one of its two prints the PDF", async () => {
  for (const value of ["LaTeX", "tex", "", 1, null]) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
    const bin = fakeQuartoNames(tmp);
    fakeChromePrint(bin);
    const restorePath = usePath(bin);
    const doc = path.join(tmp, "doc.mdm");
    fs.writeFileSync(doc, SOURCE);
    const h = boot("Body\n", { "mdm.pdfEngine": value }, null, "file://" + doc);
    vscode._state.workspaceFolder = tmp;
    await h.receive({ type: "export", to: "pdf" });
    restorePath();
    const calls = fs.readFileSync(path.join(tmp, "calls.txt"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(calls.map((c) => c[c.indexOf("--to") + 1]), ["html"], JSON.stringify(value) + " asked LaTeX for the PDF");
    assert.equal(chromeCalls(tmp).length, 1, JSON.stringify(value) + ": the page was not printed");
    // And what it is read as is the default, which is what the log says the
    // PDF was asked of: a value that is no engine never reaches the reader.
    assert.match(
      exportLog().lines.join("\n"),
      /doc\.mdm → pdf \(mdm\.pdfEngine: browser\)/,
      JSON.stringify(value) + " was not read as the default"
    );
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  // The two values, as the manifest offers them, and the first the default.
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "vscode-mdm", "package.json"), "utf8"));
  const setting = manifest.contributes.configuration.properties["mdm.pdfEngine"];
  assert.deepEqual(setting.enum, ext.PDF_ENGINES, "the manifest offers other engines than the host reads");
  assert.equal(setting.default, "browser");
  assert.equal(ext.PDF_ENGINES[0], "browser", "the host's fallback is not the default");
});

// Both, printed, in the sans: the page is rendered once, beside the document,
// and that page is the one printed, so the HTML and the PDF are one document
// twice. The sans names the reader's own fonts, which go into a PDF as fonts.
test("both formats printed in the sans are one render of the page, and the page printed is the one kept", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const bin = fakeQuartoNames(tmp);
  fakeChromePrint(bin);
  const restorePath = usePath(bin);
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", { "mdm.textFont": "sans" }, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  await h.receive({ type: "export", to: "both" });
  await settle();
  restorePath();

  assert.deepEqual(vscode._state.warningMessages, []);
  assert.equal(vscode._state.infoMessages[0].message, "MDM: exported doc.html and doc.pdf");
  assert.deepEqual(vscode._state.infoMessages[0].buttons, ["Open HTML", "Open PDF"]);
  const calls = fs.readFileSync(path.join(tmp, "calls.txt"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(calls.length, 1, "the page was rendered more than once: " + JSON.stringify(calls));
  assert.equal(calls[0][1], path.join(tmp, "doc.qmd"), "the page printed is not the one beside the document");
  assert.equal(calls[0][calls[0].indexOf("--to") + 1], "html");
  assert.equal(calls[0].indexOf("mdm-print-faces:truetype"), -1, "the page a reader keeps was asked for the print's faces");
  assert.match(chromeCalls(tmp)[0], new RegExp(path.join(tmp, "doc.html").replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"));
  assert.equal(chromePage(tmp), FINISHED_PAGE);
  assert.equal(fs.readFileSync(path.join(tmp, "doc.html"), "utf8"), FINISHED_PAGE);
  assert.ok(fs.existsSync(path.join(tmp, "doc.pdf")));
  fs.rmSync(tmp, { recursive: true, force: true });
});

// The roman on paper. Chrome's PDF writer embeds a face with CFF outlines as
// a Type 3 font, a drawing for each glyph, and a viewer fills those thinner
// than it sets a letter: the owner's printed PDF read weaker than his editor
// (2026-10-04). So the page that is printed is rendered with the roman's
// faces in TrueType outlines (PRINT_FACES in extension.js, read by ensure_look
// in mdm.lua), which a screen draws a pixel softer than the CFF ones and so
// the page a reader keeps must not have. A PDF asked alone is printed from a
// page of its own already and that render carries the flag; a "both" set in
// the roman gets a page of its own for the print, and the page beside the
// document is rendered without it. That the faces then go into the PDF as
// fonts is read in a real print, in html.test.js.
test("a page set in the roman is printed from a render of its own that asks for the print's faces, and the page kept is the screen's", async () => {
  for (const to of ["pdf", "both"]) {
    vscode._reset();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
    const bin = fakeQuartoNames(tmp);
    fakeChromePrint(bin);
    const restorePath = usePath(bin);
    const doc = path.join(tmp, "doc.mdm");
    fs.writeFileSync(doc, SOURCE);
    // The roman is the editor's default, and is named here all the same.
    const h = boot("Body\n", { "mdm.textFont": "roman" }, null, "file://" + doc);
    vscode._state.workspaceFolder = tmp;

    await h.receive({ type: "export", to: to });
    await settle();
    restorePath();

    assert.deepEqual(vscode._state.warningMessages, [], to);
    assert.deepEqual(vscode._state.errorMessages, [], to);
    assert.equal(
      vscode._state.infoMessages[0].message,
      to === "pdf" ? "MDM: exported doc.pdf" : "MDM: exported doc.html and doc.pdf"
    );
    const calls = fs.readFileSync(path.join(tmp, "calls.txt"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(calls.length, to === "pdf" ? 1 : 2, to + ": " + JSON.stringify(calls));
    const faces = (call) => {
      const at = call.indexOf("mdm-print-faces:truetype");
      return at > 0 && call[at - 1] === "-M";
    };
    const printed = calls[calls.length - 1];
    assert.match(printed[1], /\.mdm-print-\d+-\d+-\d+\.qmd$/, to + ": the print's page was not rendered under a private name");
    assert.equal(printed[printed.indexOf("--to") + 1], "html", to);
    assert.ok(faces(printed), to + ": the page that is printed was not asked for the print's faces: " + JSON.stringify(printed));
    assert.ok(printed.indexOf("mdm-text-font:roman") !== -1, to + ": the print's page lost the look");
    assert.match(chromeCalls(tmp)[0], /\.mdm-print-\d+-\d+-\d+\.html$/, to + ": the page printed is not the one rendered for the print");
    if (to === "both") {
      assert.equal(calls[0][1], path.join(tmp, "doc.qmd"));
      assert.ok(!faces(calls[0]), "the page a reader keeps was asked for the print's faces: " + JSON.stringify(calls[0]));
      assert.equal(fs.readFileSync(path.join(tmp, "doc.html"), "utf8"), FINISHED_PAGE);
    }
    assert.deepEqual(
      fs.readdirSync(tmp).sort(),
      (to === "pdf" ? ["bin", "calls.txt", "chrome-calls.txt", "chrome-page.txt", "chrome-profile.txt", "doc.mdm", "doc.pdf"]
        : ["bin", "calls.txt", "chrome-calls.txt", "chrome-page.txt", "chrome-profile.txt", "doc.html", "doc.mdm", "doc.pdf"]),
      to + ": something of the print's own page was left beside the document"
    );
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ---------- What the header asks of the PDF and not of the page ----------

// A printed PDF is the page, and a render to HTML takes the options of
// `format: html:` alone, so contents and numbered sections written under
// `format: pdf:` were in the typeset PDF and not in the printed one. The
// export asks Quarto what the header comes to for each format (`quarto
// inspect`) and reads the difference: what the page that is printed has to be
// rendered with (`page`, Pandoc's flags) and what only the paper leaves out
// (`paper`, the page's contents where the PDF asks for none).
test("what the header asks of the PDF and not of the page is read out of Quarto's inspect", () => {
  const says = (html, pdf) => {
    const formats = { html: { pandoc: html } };
    if (pdf) formats.pdf = { pandoc: pdf };
    return ext.asksFrom(JSON.stringify({ formats: formats }));
  };
  const none = { page: [], paper: [] };
  assert.deepEqual(
    says({}, { toc: true, "toc-depth": 2, "number-sections": true }),
    { page: ["--toc", "--toc-depth=2", "--number-sections"], paper: [] }
  );
  assert.deepEqual(says({ toc: true }, { toc: true }), none, "the same contents on both");
  assert.deepEqual(says({ toc: true }, { toc: true, "toc-depth": 1 }), { page: ["--toc-depth=1"], paper: [] });
  // Three levels is what either format has when the header names none.
  assert.deepEqual(says({ toc: true, "toc-depth": 3 }, { toc: true }), none);
  assert.deepEqual(says({ "toc-depth": 2 }, { toc: true }), { page: ["--toc", "--toc-depth=3"], paper: [] });
  // Contents asked of the page alone are kept off the paper, and no flag is
  // needed for the page itself.
  assert.deepEqual(says({ toc: true }, {}), { page: [], paper: ["-M", "mdm-print-toc:hidden"] });
  assert.deepEqual(
    says({ toc: true }, { "number-sections": true }),
    { page: ["--number-sections"], paper: ["-M", "mdm-print-toc:hidden"] }
  );
  // Numbers the page has and the PDF does not ask for: nothing takes them off.
  assert.deepEqual(says({ "number-sections": true }, {}), none);
  // A header with no PDF format, and anything that is not an answer.
  assert.deepEqual(says({ toc: true }, null), none);
  assert.deepEqual(ext.asksFrom(""), none);
  assert.deepEqual(ext.asksFrom("ERROR: could not parse YAML"), none);
  assert.deepEqual(ext.asksFrom("{}"), none);
  // A depth is a whole number of levels, or it is not passed on: the value
  // is the document's and goes onto a command line.
  assert.deepEqual(says({ toc: true }, { toc: true, "toc-depth": "2 --lua-filter=x.lua" }), none);
  assert.deepEqual(says({ toc: true }, { toc: true, "toc-depth": 9 }), none);
  // Quarto's own words before the answer do not hide it.
  assert.deepEqual(
    ext.asksFrom('WARN: something\n{"formats":{"html":{"pandoc":{}},"pdf":{"pandoc":{"toc":true}}}}\n'),
    { page: ["--toc"], paper: [] }
  );
});

// Asked alone, the PDF is printed from a page rendered just for it, and that
// render carries what the header asks of the PDF. Asked with the page, the
// page beside the document is the one the header asks for and the PDF is
// printed from another, since the two are no longer one page; the export still
// says it made both, and leaves nothing of the second page behind.
test("a printed PDF has the contents and the numbers the header asks of the PDF, and the page kept is the page's", async () => {
  for (const to of ["pdf", "both"]) {
    vscode._reset();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
    const bin = fakeQuartoNames(tmp);
    fakeChromePrint(bin);
    inspected(tmp, {}, { toc: true, "toc-depth": 2, "number-sections": true });
    const restorePath = usePath(bin);
    const doc = path.join(tmp, "doc.mdm");
    fs.writeFileSync(doc, SOURCE);
    const h = boot("Body\n", {}, null, "file://" + doc);
    vscode._state.workspaceFolder = tmp;

    await h.receive({ type: "export", to: to });
    await settle();
    restorePath();

    assert.deepEqual(vscode._state.warningMessages, [], to);
    assert.deepEqual(vscode._state.errorMessages, [], to);
    assert.equal(
      vscode._state.infoMessages[0].message,
      to === "pdf" ? "MDM: exported doc.pdf" : "MDM: exported doc.html and doc.pdf"
    );
    assert.deepEqual(inspectCalls(tmp), ["inspect " + path.join(tmp, "doc.qmd")], to + ": Quarto was not asked once, of the copy");
    const calls = fs.readFileSync(path.join(tmp, "calls.txt"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const asked = (call) => ["--toc", "--toc-depth=2", "--number-sections"].filter((flag) => call.indexOf(flag) !== -1);
    const printed = calls[calls.length - 1];
    assert.equal(calls.length, to === "pdf" ? 1 : 2, to + ": " + JSON.stringify(calls));
    assert.match(printed[1], /\.mdm-print-\d+-\d+-\d+\.qmd$/, to + ": the PDF's page was not rendered under a private name");
    assert.equal(printed[printed.indexOf("--to") + 1], "html");
    assert.deepEqual(asked(printed), ["--toc", "--toc-depth=2", "--number-sections"], to + ": " + JSON.stringify(printed));
    assert.match(chromeCalls(tmp)[0], /\.mdm-print-\d+-\d+-\d+\.html$/, to + ": the page printed is not the one rendered for the PDF");
    if (to === "both") {
      assert.equal(calls[0][1], path.join(tmp, "doc.qmd"));
      assert.deepEqual(asked(calls[0]), [], "the page beside the document was rendered with what the PDF asks");
      assert.equal(fs.readFileSync(path.join(tmp, "doc.html"), "utf8"), FINISHED_PAGE);
    }
    assert.match(exportLog().lines.join("\n"), /asks the PDF for what it does not ask the page \(--toc --toc-depth=2 --number-sections\)/);
    assert.deepEqual(
      fs.readdirSync(tmp).sort(),
      (to === "pdf" ? ["bin", "calls.txt", "chrome-calls.txt", "chrome-page.txt", "chrome-profile.txt", "doc.mdm", "doc.pdf"]
        : ["bin", "calls.txt", "chrome-calls.txt", "chrome-page.txt", "chrome-profile.txt", "doc.html", "doc.mdm", "doc.pdf"]),
      to + ": something of the PDF's own page was left beside the document"
    );
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// Contents the header asks of the page and not of the PDF stay in the page's
// margin: the page is told to keep them off its paper (mdm-print-toc, which
// the filter reads), and since nothing of the page itself changes, both
// formats are still one render and the page printed is the one kept. In the
// sans, that is: a page set in the roman is printed from a render of its own
// whatever the header asks (the test of the print's faces, above).
test("contents the header asks of the page alone are kept off the paper, in the one render", async () => {
  for (const to of ["pdf", "both"]) {
    vscode._reset();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
    const bin = fakeQuartoNames(tmp);
    fakeChromePrint(bin);
    inspected(tmp, { toc: true }, { documentclass: "article" });
    const restorePath = usePath(bin);
    const doc = path.join(tmp, "doc.mdm");
    fs.writeFileSync(doc, SOURCE);
    const h = boot("Body\n", { "mdm.textFont": "sans" }, null, "file://" + doc);
    vscode._state.workspaceFolder = tmp;

    await h.receive({ type: "export", to: to });
    await settle();
    restorePath();

    assert.deepEqual(vscode._state.warningMessages, [], to);
    const calls = fs.readFileSync(path.join(tmp, "calls.txt"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(calls.length, 1, to + ": " + JSON.stringify(calls));
    const at = calls[0].indexOf("mdm-print-toc:hidden");
    assert.ok(at > 0 && calls[0][at - 1] === "-M", to + ": the page was not told to keep its contents off the paper: " + JSON.stringify(calls[0]));
    assert.equal(calls[0].indexOf("--toc"), -1, to);
    if (to === "both") {
      assert.equal(calls[0][1], path.join(tmp, "doc.qmd"), "both formats are no longer one render");
      assert.match(chromeCalls(tmp)[0], new RegExp(path.join(tmp, "doc.html").replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"));
    }
    assert.match(exportLog().lines.join("\n"), /asks the page for contents and not the PDF/);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// A Quarto that does not answer the question, or a header that asks no more
// of the PDF than of the page, leaves the export what it was: the PDF is the
// page as it is.
test("a Quarto that does not say what the header asks of the PDF changes nothing of the export", async () => {
  for (const answer of ["fails", "nothing", "same"]) {
    vscode._reset();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
    const bin = fakeQuartoNames(tmp);
    fakeChromePrint(bin);
    // The Quarto that fails has said, before failing, that the PDF asks for
    // contents: said by a Quarto that failed, it is not taken.
    if (answer === "fails") {
      fs.writeFileSync(path.join(bin, "inspect.fails"), "");
      inspected(tmp, {}, { toc: true, "number-sections": true });
    }
    if (answer === "same") inspected(tmp, { toc: true, "number-sections": true }, { toc: true, "number-sections": true });
    const restorePath = usePath(bin);
    const doc = path.join(tmp, "doc.mdm");
    fs.writeFileSync(doc, SOURCE);
    // In the sans, where a "both" with nothing asked of the PDF is one render
    // (the roman's print has a page of its own either way).
    const h = boot("Body\n", { "mdm.textFont": "sans" }, null, "file://" + doc);
    vscode._state.workspaceFolder = tmp;

    await h.receive({ type: "export", to: "both" });
    await settle();
    restorePath();

    assert.deepEqual(vscode._state.warningMessages, [], answer);
    assert.deepEqual(vscode._state.errorMessages, [], answer);
    assert.equal(vscode._state.infoMessages[0].message, "MDM: exported doc.html and doc.pdf", answer);
    assert.equal(inspectCalls(tmp).length, 1, answer);
    const calls = fs.readFileSync(path.join(tmp, "calls.txt"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(calls.length, 1, answer + ": " + JSON.stringify(calls));
    assert.equal(calls[0][1], path.join(tmp, "doc.qmd"), answer);
    for (const word of ["--toc", "--number-sections", "mdm-print-toc:hidden"]) {
      assert.equal(calls[0].indexOf(word), -1, answer + ": the render was given " + word);
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// With no browser on the computer, a PDF asked of the browser is typeset by
// LaTeX in its place, and the notice says so, with the way to the printed one
// and the button that turns the notice off; turned off, the PDF still comes
// out the same way. "Both" offers its page as well.
test("without a browser, the PDF is typeset by LaTeX, and the notice says so", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const restorePath = usePath(fakeQuartoNames(tmp));
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;
  vscode._state.warningChoices["was typeset with LaTeX"] = "Download Chrome";

  await h.receive({ type: "export", to: "pdf" });
  await settle();

  assert.deepEqual(vscode._state.errorMessages, []);
  assert.deepEqual(vscode._state.infoMessages, [], "the plain success toast fired instead");
  assert.equal(vscode._state.warningMessages.length, 1);
  assert.equal(
    vscode._state.warningMessages[0].message,
    "MDM: no Chrome or Edge was found, so doc.pdf was typeset with LaTeX instead of printed from the HTML page. Install Chrome for the printed PDF."
  );
  assert.deepEqual(vscode._state.warningMessages[0].buttons, [
    "Open PDF", "Download Chrome", "Show log", "Don't show again",
  ]);
  assert.deepEqual(vscode._state.openedExternal, ["https://www.google.com/chrome/"]);
  assert.equal(fs.readFileSync(path.join(tmp, "doc.pdf"), "utf8"), "%PDF-1.4 fake\n");
  let calls = fs.readFileSync(path.join(tmp, "calls.txt"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(calls.map((c) => c[c.indexOf("--to") + 1]), ["pdf"], "the PDF was not asked of LaTeX");
  const log = exportLog().lines.join("\n");
  assert.match(log, /No Google Chrome, Chromium or Microsoft Edge was found on this computer, so doc\.mdm could not be printed from its HTML page\./);
  assert.match(log, /set mdm\.pdfEngine to latex in the Settings/, "the log does not say how to ask for LaTeX outright");
  assert.match(log, /Looked for Chrome, or Microsoft Edge, as google-chrome/);

  // Turned off, and the next export still typesets, with no notice.
  vscode._state.warningMessages = [];
  vscode._state.warningChoices["was typeset with LaTeX"] = "Don't show again";
  await h.receive({ type: "export", to: "both" });
  await settle();
  assert.deepEqual(vscode._state.warningMessages[0].buttons, [
    "Open PDF", "Open HTML", "Download Chrome", "Show log", "Don't show again",
  ], "both wanted the page too, and it is there");
  assert.deepEqual(vscode._state.updates, [
    { key: "mdm.showPdfFallbackNotice", value: false, target: vscode.ConfigurationTarget.Global },
  ]);
  vscode._state.warningMessages = [];
  fs.unlinkSync(path.join(tmp, "doc.pdf"));
  await h.receive({ type: "export", to: "pdf" });
  await settle();
  restorePath();
  assert.deepEqual(vscode._state.warningMessages, [], "the notice came back");
  assert.ok(fs.existsSync(path.join(tmp, "doc.pdf")), "turning the notice off turned the PDF off");
  calls = fs.readFileSync(path.join(tmp, "calls.txt"), "utf8").trim().split("\n");
  assert.equal(calls.length, 4, "the quiet export did not run: " + calls.length);
  fs.rmSync(tmp, { recursive: true, force: true });
});

// With no browser and no TeX, the PDF cannot be made, and the notice asks for
// the browser: it is the road that was asked for, and the one program that
// brings the PDF by itself. Nothing of the attempt is left beside the
// document; the page of a "both" is, and is offered.
test("without a browser or TeX, the notice asks for a browser, and offers the page that landed", async () => {
  for (const to of ["pdf", "both"]) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
    const restorePath = usePath(fakeQuartoTexFallback(tmp));
    const doc = path.join(tmp, "doc.mdm");
    fs.writeFileSync(doc, SOURCE);
    const h = boot("Body\n", {}, null, "file://" + doc);
    vscode._state.workspaceFolder = tmp;
    vscode._state.warningChoices["none of them is installed"] = "Download Chrome";

    await h.receive({ type: "export", to: to });
    await settle();
    restorePath();

    assert.deepEqual(vscode._state.errorMessages, [], to + ": a missing program was reported as a failure");
    assert.equal(vscode._state.warningMessages.length, 1, to);
    assert.equal(
      vscode._state.warningMessages[0].message,
      "MDM: a PDF is printed by Google Chrome, Chromium or Microsoft Edge, and none of them is installed on this computer. Install one and export again." +
        (to === "both" ? " doc.html was exported." : "")
    );
    assert.deepEqual(
      vscode._state.warningMessages[0].buttons,
      (to === "both" ? ["Open HTML"] : []).concat(["Download Chrome", "Show log"]),
      to
    );
    assert.deepEqual(vscode._state.openedExternal, ["https://www.google.com/chrome/"], to);
    const log = exportLog().lines.join("\n");
    assert.match(log, /1\. Install Google Chrome from https:\/\/www\.google\.com\/chrome\/ \(Chromium and Microsoft Edge print it as well\)\./, to);
    assert.match(log, /Quarto found no TeX on this computer either/, to);
    assert.ok(!fs.existsSync(path.join(tmp, "doc.pdf")), to + ": a PDF was left");
    assert.ok(!fs.existsSync(path.join(tmp, "doc.tex")), to + ": the LaTeX of the attempt was left");
    assert.ok(!fs.existsSync(path.join(tmp, "mdm_cache")), to + ": the cache of the attempt was left");
    assert.ok(!fs.existsSync(path.join(tmp, "doc_files")), to + ": the files folder of the attempt was left");
    if (to === "both") assert.equal(fs.readFileSync(path.join(tmp, "doc.html"), "utf8"), FINISHED_PAGE);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// With no browser, a document with scores that LaTeX cannot draw on this
// computer either (no pdfcrop, no Ghostscript, no abcm2ps) starts no LaTeX at
// all: the filter would only warn and leave the scores in the PDF as text.
test("without a browser, scores LaTeX cannot draw start no render, and the notice asks for a browser", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const restorePath = usePath(fakeBin(tmp));
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE + "\n```abc\nX:1\nK:C\nCDEF|\n```\n");
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  await h.receive({ type: "export", to: "pdf" });
  await settle();
  restorePath();

  assert.equal(vscode._state.warningMessages.length, 1);
  assert.match(vscode._state.warningMessages[0].message, /^MDM: a PDF is printed by Google Chrome, Chromium or Microsoft Edge, and none of them is installed/);
  assert.ok(!fs.existsSync(path.join(tmp, "args.txt")), "a render was started for scores it cannot draw");
  assert.match(exportLog().lines.join("\n"), /LaTeX cannot draw the scores of this document on this computer/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

// With no browser, a LaTeX that runs and fails is said to have been tried,
// since the reader has just waited for it; but a render stopped by something
// of the document's own, a bibliography that is not in its folder, is told as
// that, as it would be on any road.
test("without a browser, a LaTeX that fails is said to have been tried, and a document's own trouble is told as it is", async () => {
  let tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  let restorePath = usePath(fakeQuartoTexFallback(tmp, { latexError: true }));
  let doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  let h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;
  await h.receive({ type: "export", to: "pdf" });
  await settle();
  restorePath();
  assert.deepEqual(vscode._state.errorMessages, []);
  assert.equal(
    vscode._state.warningMessages[0].message,
    "MDM: the PDF could not be made. It is printed by Google Chrome, Chromium or Microsoft Edge, and none of them is installed on this computer; typesetting it with LaTeX instead did not work either. Install one of them and export again."
  );
  assert.match(exportLog().lines.join("\n"), /With no browser the PDF was typeset with LaTeX instead, and that failed/);
  assert.ok(!fs.existsSync(path.join(tmp, "doc_files")), "the failed LaTeX left its folder");
  fs.rmSync(tmp, { recursive: true, force: true });

  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  restorePath = usePath(fakeBin(tmp, { code: 1, say: "File missing.bib not found in resource path" }));
  doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, "---\nbibliography: missing.bib\n---\n\nAs [@knuth1984].\n");
  h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;
  await h.receive({ type: "export", to: "pdf" });
  await settle();
  restorePath();
  assert.deepEqual(vscode._state.warningMessages, [], "the document's own trouble was taken for a missing browser");
  assert.equal(
    vscode._state.errorMessages[0].message,
    "MDM: the export of doc.mdm failed: the bibliography missing.bib is not in its folder."
  );
  fs.rmSync(tmp, { recursive: true, force: true });
});

// A browser that is there and does not print: a failed export, with the
// browser's words in the log and the setting that asks LaTeX for the PDF
// named there, and not a LaTeX tried behind the reader's back. The page of a
// "both" landed and is offered.
test("a browser that does not print fails the export, offers the page that landed, and tries no LaTeX", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const bin = fakeQuartoNames(tmp);
  fakeChromePrint(bin, { fail: true });
  const restorePath = usePath(bin);
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;
  vscode._state.errorChoices["could not be printed"] = "Open HTML";

  await h.receive({ type: "export", to: "both" });
  await settle();
  restorePath();

  assert.deepEqual(vscode._state.warningMessages, [], "a browser that failed was taken for a missing one");
  assert.equal(vscode._state.errorMessages.length, 1);
  assert.equal(
    vscode._state.errorMessages[0].message,
    "MDM: the PDF of doc.mdm could not be printed. The log says what the browser said. doc.html was exported."
  );
  assert.deepEqual(vscode._state.errorMessages[0].buttons, ["Open HTML", "Show log"]);
  assert.deepEqual(vscode._state.openedExternal, ["file://" + path.join(tmp, "doc.html")]);
  const calls = fs.readFileSync(path.join(tmp, "calls.txt"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  // The page, and the page of its own the roman's print is rendered from.
  assert.deepEqual(calls.map((c) => c[c.indexOf("--to") + 1]), ["html", "html"], "LaTeX was tried behind a print that failed");
  const log = exportLog().lines.join("\n");
  assert.match(log, /Chrome exited with 1\./);
  assert.match(log, /set mdm\.pdfEngine to latex in the Settings/);
  assert.ok(!fs.existsSync(path.join(tmp, "doc.pdf")), "a PDF was left at the path the browser failed to write");
  assert.ok(!fs.existsSync(chromeProfile(tmp)), "a failed Chrome left its profile behind");
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("asked of LaTeX with Chrome but no TeX, a PDF asked alone is printed from a page rendered just for it", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const bin = fakeQuartoTexFallback(tmp);
  fakeChromePrint(bin);
  const restorePath = usePath(bin);
  const restoreUid = useUid(0);
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  fs.writeFileSync(path.join(tmp, "doc.html"), "an earlier HTML export\n");
  fs.writeFileSync(path.join(tmp, "doc.tex"), "a file that was already here\n");
  fs.mkdirSync(path.join(tmp, "doc_files"));
  fs.writeFileSync(path.join(tmp, "doc_files", "keep.txt"), "keep\n");
  const h = boot("Body\n", { "mdm.pdfEngine": "latex" }, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;
  vscode._state.warningChoices["was printed from the HTML page"] = "Open PDF";

  await h.receive({ type: "export", to: "pdf" });
  await settle();
  restoreUid();
  restorePath();

  assert.deepEqual(vscode._state.errorMessages, []);
  assert.deepEqual(vscode._state.infoMessages, [], "the plain success toast fired instead");
  assert.equal(vscode._state.warningMessages.length, 1);
  assert.equal(
    vscode._state.warningMessages[0].message,
    "MDM: no TeX was found, so doc.pdf was printed from the HTML page instead of typeset with LaTeX. Install TeX for a typeset PDF."
  );
  // "pdf" alone never asked for an HTML, so there is no "Open HTML" to offer.
  assert.deepEqual(vscode._state.warningMessages[0].buttons, [
    "Open PDF", "Download TeX", "Show log", "Don't show again",
  ]);
  assert.ok(fs.existsSync(path.join(tmp, "doc.pdf")), "no PDF was left at the requested path");
  assert.equal(fs.readFileSync(path.join(tmp, "doc.pdf"), "utf8"), "%PDF-1.4 fake\n");
  assert.deepEqual(
    vscode._state.openedExternal,
    ["file://" + path.join(tmp, "doc.pdf")],
    "Open PDF did not open the file that was printed"
  );
  // The page rendered only to be printed has a private name and leaves no
  // debris. Files already beside the document belong to the reader and stay
  // byte for byte as they were.
  assert.equal(fs.readFileSync(path.join(tmp, "doc.html"), "utf8"), "an earlier HTML export\n");
  assert.equal(fs.readFileSync(path.join(tmp, "doc.tex"), "utf8"), "a file that was already here\n");
  assert.equal(fs.readFileSync(path.join(tmp, "doc_files", "keep.txt"), "utf8"), "keep\n");
  assert.deepEqual(
    fs.readdirSync(tmp).filter((name) => name.includes(".mdm-print-")),
    [],
    "the private page or staged PDF was left behind"
  );
  assert.ok(!fs.existsSync(path.join(tmp, "doc.qmd")), "the copy was left behind");
  const calls = fs.readFileSync(path.join(tmp, "calls.txt"), "utf8").trim().split("\n");
  assert.equal(calls.length, 2, "one call for the PDF that failed, one for the page to print");
  assert.match(calls[0], /--to pdf/);
  assert.match(calls[1], /--to html(?! ?,)/, "the fallback did not ask for exactly the HTML");
  assert.match(exportLog().lines.join("\n"), /mdm\.pdfEngine is set to latex in the Settings/, "the log does not say what asked for LaTeX");
  // Root is the one case a container runs this as; Chrome refuses to start
  // without being told so.
  assert.match(chromeCalls(tmp)[0], /--no-sandbox/);
  const profile = chromeProfile(tmp);
  assert.ok(profile, "Chrome was not given a private profile");
  assert.ok(!fs.existsSync(profile), "Chrome's temporary profile was left behind");
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("asked of LaTeX with Chrome but incomplete TeX, a PDF with scores is printed from HTML", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const bin = fakeQuartoTexFallback(tmp);
  fakeChromePrint(bin);
  const restorePath = usePath(bin);
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE + "\n```abc\nX:1\nK:C\nCDEF|\n```\n");
  const h = boot("Body\n", { "mdm.pdfEngine": "latex" }, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;
  vscode._state.warningChoices["was printed from the HTML page"] = "Don't show again";

  await h.receive({ type: "export", to: "pdf" });
  await settle();

  assert.deepEqual(vscode._state.errorMessages, []);
  assert.equal(vscode._state.warningMessages.length, 1);
  assert.match(
    vscode._state.warningMessages[0].message,
    /^MDM: a complete TeX was not found, so doc\.pdf was printed from the HTML page/
  );
  assert.deepEqual(
    vscode._state.warningMessages[0].buttons,
    ["Open PDF", "Download TeX", "Show log", "Don't show again"]
  );
  assert.deepEqual(vscode._state.updates, [
    {
      key: "mdm.showPdfFallbackNotice",
      value: false,
      target: vscode.ConfigurationTarget.Global,
    },
  ]);
  assert.ok(fs.existsSync(path.join(tmp, "doc.pdf")), "the score PDF was not printed");
  const calls = fs.readFileSync(path.join(tmp, "calls.txt"), "utf8").trim().split("\n");
  assert.equal(calls.length, 1, "the LaTeX render ran even though its score tools were missing");
  assert.match(calls[0], /--to html(?! ?,)/);
  assert.match(
    exportLog().lines.join("\n"),
    /lacks pdfcrop and Ghostscript \(gs\)/,
    "the warning log did not name the missing score tools"
  );
  // The setting hides only the notice: the next export still makes its PDF
  // through exactly the same fallback and records the road in the MDM log.
  vscode._state.warningMessages = [];
  fs.unlinkSync(path.join(tmp, "doc.pdf"));
  await h.receive({ type: "export", to: "pdf" });
  await settle();
  assert.deepEqual(vscode._state.warningMessages, [], "the fallback notice came back");
  assert.ok(fs.existsSync(path.join(tmp, "doc.pdf")), "hiding the notice hid the export");
  assert.equal(
    fs.readFileSync(path.join(tmp, "calls.txt"), "utf8").trim().split("\n").length,
    2,
    "the silent export did not run"
  );
  restorePath();
  fs.rmSync(tmp, { recursive: true, force: true });
});

// In the sans: set in the roman, the print stands in from a page of its own,
// as it does when it is the road asked for.
test("asked of LaTeX with Chrome but no TeX, both formats print the PDF from the HTML already made and keep it", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const bin = fakeQuartoTexFallback(tmp);
  fakeChromePrint(bin);
  const restorePath = usePath(bin);
  const restoreUid = useUid(1000); // not root: no --no-sandbox
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", { "mdm.pdfEngine": "latex", "mdm.textFont": "sans" }, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  await h.receive({ type: "export", to: "both" });
  await settle();
  restoreUid();
  restorePath();

  assert.equal(vscode._state.warningMessages.length, 1);
  assert.deepEqual(
    vscode._state.warningMessages[0].buttons,
    ["Open PDF", "Open HTML", "Download TeX", "Show log", "Don't show again"],
    "both wanted the HTML too, and it is real"
  );
  assert.ok(fs.existsSync(path.join(tmp, "doc.html")), "both asked for the HTML and it was thrown away");
  assert.ok(fs.existsSync(path.join(tmp, "doc.pdf")));
  assert.ok(!fs.existsSync(path.join(tmp, "doc.tex")), "the stray .tex was left behind");
  // The page went into the PDF and stayed as the HTML finished, which is what
  // Quarto's render of the two formats at once does not leave behind: seen on
  // 2026-09-14 as a PDF in Liberation Serif with every equation in its LaTeX
  // source, printed from that page.
  assert.equal(chromePage(tmp), FINISHED_PAGE, "the PDF was printed from a page Quarto had not finished");
  assert.equal(fs.readFileSync(path.join(tmp, "doc.html"), "utf8"), FINISHED_PAGE, "the HTML kept is a page Quarto had not finished");
  const calls = fs.readFileSync(path.join(tmp, "calls.txt"), "utf8").trim().split("\n");
  assert.deepEqual(
    calls.map((c) => / --to (\S+)/.exec(c)[1]),
    ["html", "pdf"],
    "both renders its page and then its PDF, and prints the page it made without rendering it again"
  );
  assert.doesNotMatch(chromeCalls(tmp)[0], /--no-sandbox/, "a non-root call carried the flag anyway");
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("asked of LaTeX with Chrome but no TeX, a print that itself fails falls back to naming TeX", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const bin = fakeQuartoTexFallback(tmp);
  fakeChromePrint(bin, { fail: true });
  const restorePath = usePath(bin);
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", { "mdm.pdfEngine": "latex" }, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  await h.receive({ type: "export", to: "pdf" });
  await settle();
  restorePath();

  assert.deepEqual(vscode._state.errorMessages, []);
  assert.equal(vscode._state.warningMessages.length, 1);
  assert.match(vscode._state.warningMessages[0].message, /^MDM: a PDF typeset with LaTeX needs TeX/, "the print's own failure was not folded back into the TeX notice");
  assert.match(exportLog().lines.join("\n"), /Chrome exited with 1\./);
  assert.ok(!fs.existsSync(path.join(tmp, "doc.pdf")), "a PDF was left at the path Chrome failed to write");
  assert.ok(!fs.existsSync(path.join(tmp, "doc.html")), "the page rendered to print from was left behind");
  assert.ok(!fs.existsSync(chromeProfile(tmp)), "a failed Chrome left its profile behind");
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("a Chrome that never finishes printing is stopped, and the export says so", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const bin = fakeQuartoTexFallback(tmp);
  fakeChromePrint(bin, { hang: true });
  const restorePath = usePath(bin);
  // Without a wall clock the export never came back at all: the progress
  // notification stayed up, no notice was ever shown, and the copy stayed
  // beside the document, where it refuses every later export of it.
  const before = process.env.MDM_PRINT_TIMEOUT;
  process.env.MDM_PRINT_TIMEOUT = "400";
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  await h.receive({ type: "export", to: "pdf" });
  await settle();
  if (before === undefined) delete process.env.MDM_PRINT_TIMEOUT;
  else process.env.MDM_PRINT_TIMEOUT = before;
  restorePath();

  assert.equal(vscode._state.errorMessages.length, 1, "the export did not come back");
  assert.match(vscode._state.errorMessages[0].message, /^MDM: the PDF of doc\.mdm could not be printed\./);
  assert.match(
    exportLog().lines.join("\n"),
    /Chrome did not finish printing within 0\.4 seconds, and was stopped\./
  );
  // And nothing of the run is left to refuse the next one.
  assert.ok(!fs.existsSync(path.join(tmp, "doc.qmd")), "the copy was left behind");
  assert.deepEqual(
    fs.readdirSync(tmp).filter((name) => name.includes(".mdm-print-")),
    [],
    "the private page was left behind"
  );
  assert.ok(!fs.existsSync(chromeProfile(tmp)), "a stopped Chrome left its profile behind");
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("a document whose .tex the reader wrote comes back untouched from a failed render", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const bin = fakeQuartoTexFallback(tmp);
  fakeChromePrint(bin, { fail: true }); // no PDF either way: the .tex is the point
  const restorePath = usePath(bin);
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  fs.writeFileSync(path.join(tmp, "doc.tex"), "the reader's own LaTeX\n");
  const h = boot("Body\n", { "mdm.pdfEngine": "latex" }, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  await h.receive({ type: "export", to: "pdf" });
  await settle();
  restorePath();

  // Quarto names its LaTeX after the copy's stem and writes it before
  // anything here can decline to delete it, so the only guard is to move the
  // reader's out of the way for the length of the render.
  assert.equal(
    fs.readFileSync(path.join(tmp, "doc.tex"), "utf8"),
    "the reader's own LaTeX\n",
    "the render wrote over a .tex of the reader's"
  );
  assert.deepEqual(
    fs.readdirSync(tmp).filter((name) => name.includes(".mdm-kept-")),
    [],
    "the file put aside was not put back"
  );
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("a folder the export cannot write to names the folder, and not Quarto", {
  // Root writes into a read-only folder all the same, so the case cannot be
  // built there.
  skip: typeof process.getuid === "function" && process.getuid() === 0
    ? "runs as root"
    : false,
}, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const bin = fakeBin(tmp);
  const restorePath = usePath(bin);
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;
  fs.chmodSync(tmp, 0o555);

  await h.receive({ type: "export", to: "html" });
  await settle();
  fs.chmodSync(tmp, 0o755);
  restorePath();

  // It used to end in "Quarto exited with -1", naming a program that was
  // never started and leaving the reader nothing to act on.
  assert.equal(vscode._state.errorMessages.length, 1);
  assert.match(
    vscode._state.errorMessages[0].message,
    /^MDM: the export could not write beside doc\.mdm\./
  );
  const log = exportLog().lines.join("\n");
  assert.match(log, /Writing the copy the export renders, .*doc\.qmd, failed: /);
  assert.doesNotMatch(log, /Quarto exited with/, "it blamed a Quarto that never ran");
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("a second export of one document while the first runs is turned away, and says so", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const bin = fakeQuartoTexFallback(tmp);
  fakeChromePrint(bin);
  const restorePath = usePath(bin);
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  const first = h.receive({ type: "export", to: "html" });
  const second = h.receive({ type: "export", to: "html" });
  await Promise.all([first, second]);
  await settle();
  restorePath();

  // The second run used to find the first run's copy and tell the reader
  // that a file of their own was in the way of the export.
  assert.deepEqual(vscode._state.warningMessages, []);
  assert.equal(vscode._state.infoMessages.length, 2);
  const said = vscode._state.infoMessages.map((m) => m.message).sort();
  assert.match(said[0], /^MDM: doc\.mdm is already being exported\./);
  assert.match(said[1], /^MDM: exported doc\.html$/);
  const calls = fs.readFileSync(path.join(tmp, "calls.txt"), "utf8").trim().split("\n");
  assert.equal(calls.length, 1, "the export ran twice over the same copy");
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("a page the print cannot render is not reported as a missing program", async () => {
  // Printed, the page is the whole of the PDF; asked of LaTeX, a document
  // with scores and none of the programs LaTeX draws them with goes straight
  // to printing the page. Either way Quarto cannot render that page here.
  for (const engine of ["browser", "latex"]) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
    const bin = fakeQuartoHtmlFails(tmp);
    fakeChromePrint(bin);
    const restorePath = usePath(bin);
    const doc = path.join(tmp, "doc.mdm");
    fs.writeFileSync(doc, SOURCE + "\n```abc\nX:1\nK:C\nCDEF|\n```\n");
    const h = boot("Body\n", { "mdm.pdfEngine": engine }, null, "file://" + doc);
    vscode._state.workspaceFolder = tmp;

    await h.receive({ type: "export", to: "pdf" });
    await settle();
    restorePath();

    // A reader told to install TeX here would install it and get the same
    // failure back: what stopped this was the document, and Quarto said so.
    assert.deepEqual(vscode._state.warningMessages, [], engine);
    assert.equal(vscode._state.errorMessages.length, 1, engine);
    assert.match(vscode._state.errorMessages[0].message, /^MDM: the export of doc\.mdm failed\.$/, engine);
    assert.match(exportLog().lines.join("\n"), /Quarto exited with 1\./, engine);
    assert.deepEqual(chromeCalls(tmp), [], engine + ": a page Quarto did not render was printed");
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("asked of LaTeX, when both were asked and only the page landed, the notice offers the page", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const bin = fakeQuartoTexFallback(tmp);
  fakeChromePrint(bin, { fail: true });
  const restorePath = usePath(bin);
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", { "mdm.pdfEngine": "latex" }, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;
  vscode._state.warningChoices["needs TeX"] = "Open HTML";

  await h.receive({ type: "export", to: "both" });
  await settle();
  restorePath();

  // The page is rendered before the PDF is tried, so this run did produce
  // something and the notice has to say where it is.
  assert.equal(vscode._state.warningMessages.length, 1);
  assert.match(
    vscode._state.warningMessages[0].message,
    /^MDM: a PDF typeset with LaTeX needs TeX.*doc\.html was exported\.$/
  );
  assert.deepEqual(
    vscode._state.warningMessages[0].buttons,
    ["Open HTML", "Download TeX", "Show log"]
  );
  assert.deepEqual(
    vscode._state.openedExternal,
    ["file://" + path.join(tmp, "doc.html")],
    "Open HTML did not open the page that landed"
  );
  assert.equal(
    fs.readFileSync(path.join(tmp, "doc.html"), "utf8"),
    FINISHED_PAGE,
    "the page offered is one Quarto had not finished"
  );
  fs.rmSync(tmp, { recursive: true, force: true });
});

// A PDF that fails for a reason other than a missing TeX, a LaTeX error in
// the document, with TeX installed. It was an export failure before and it
// still is one; what changes is the page it leaves, which was the unfinished
// one of a render of both formats, written over the reader's earlier export.
test("asked of LaTeX, when both were asked and LaTeX failed, the page left is a finished one", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const bin = fakeQuartoTexFallback(tmp, { latexError: true });
  fakeChromePrint(bin);
  const restorePath = usePath(bin);
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", { "mdm.pdfEngine": "latex" }, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  await h.receive({ type: "export", to: "both" });
  await settle();
  restorePath();

  assert.equal(vscode._state.errorMessages.length, 1, "a LaTeX failure was not reported as a failed export");
  assert.match(vscode._state.errorMessages[0].message, /^MDM: the export of doc\.mdm failed\./);
  assert.deepEqual(chromeCalls(tmp), [], "a LaTeX error was taken for a missing TeX and printed");
  assert.equal(
    fs.readFileSync(path.join(tmp, "doc.html"), "utf8"),
    FINISHED_PAGE,
    "the page left beside the document is one Quarto had not finished"
  );
  fs.rmSync(tmp, { recursive: true, force: true });
});

// The folders a failed PDF leaves are taken away with it, and only the ones
// it made (removeFailedFolders in extension.js). A reader with no TeX found
// an empty doc_files/mediabag and an mdm_cache beside the document after
// every export, and a LaTeX error leaves the same two. LaTeX stood in for a
// browser that is not there is held to the same.
test("a PDF that fails takes away the folders it made, whatever it failed on", async () => {
  const cases = [
    { to: "pdf", opts: {}, chrome: true, engine: "latex" },
    { to: "both", opts: {}, chrome: true, engine: "latex" },
    { to: "pdf", opts: { latexError: true }, chrome: false, engine: "latex" },
    { to: "both", opts: { latexError: true }, chrome: false, engine: "latex" },
    { to: "pdf", opts: { latexError: true }, chrome: false, engine: "browser" },
    { to: "both", opts: {}, chrome: false, engine: "browser" },
  ];
  for (const c of cases) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
    const bin = fakeQuartoTexFallback(tmp, c.opts);
    if (c.chrome) fakeChromePrint(bin);
    const restorePath = usePath(bin);
    const doc = path.join(tmp, "doc.mdm");
    fs.writeFileSync(doc, SOURCE);
    const h = boot("Body\n", { "mdm.pdfEngine": c.engine }, null, "file://" + doc);
    vscode._state.workspaceFolder = tmp;

    await h.receive({ type: "export", to: c.to });
    await settle();
    restorePath();

    const label =
      c.to + (c.opts.latexError ? " after a LaTeX error" : " with no TeX") +
      (c.engine === "browser" ? ", typeset for want of a browser" : "");
    assert.ok(!fs.existsSync(path.join(tmp, "doc_files")), label + ": the files folder was left behind");
    assert.ok(!fs.existsSync(path.join(tmp, "mdm_cache")), label + ": the cache was left behind");
    // What each asked for and did land is still there.
    if (c.chrome) assert.ok(fs.existsSync(path.join(tmp, "doc.pdf")), label + ": the printed PDF went with them");
    if (c.to === "both") assert.equal(fs.readFileSync(path.join(tmp, "doc.html"), "utf8"), FINISHED_PAGE, label + ": the page went with them");
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("a PDF that fails leaves the folders the reader had, and a page's own resources", async () => {
  // The reader's: a cache and a mediabag that were there before the export.
  let tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  let bin = fakeQuartoTexFallback(tmp, { latexError: true });
  let restorePath = usePath(bin);
  let doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  fs.mkdirSync(path.join(tmp, "mdm_cache"));
  fs.writeFileSync(path.join(tmp, "mdm_cache", "earlier.pdf"), "an earlier engraving\n");
  fs.mkdirSync(path.join(tmp, "doc_files", "mediabag"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "doc_files", "mediabag", "figure.png"), "the reader's\n");
  let h = boot("Body\n", { "mdm.pdfEngine": "latex" }, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;
  await h.receive({ type: "export", to: "pdf" });
  await settle();
  restorePath();
  assert.equal(fs.readFileSync(path.join(tmp, "mdm_cache", "earlier.pdf"), "utf8"), "an earlier engraving\n");
  assert.equal(fs.readFileSync(path.join(tmp, "doc_files", "mediabag", "figure.png"), "utf8"), "the reader's\n");
  fs.rmSync(tmp, { recursive: true, force: true });

  // A page that keeps its resources beside it: the mediabag goes and they stay.
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  bin = fakeQuartoTexFallback(tmp, { latexError: true, pageLibs: true });
  restorePath = usePath(bin);
  doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  h = boot("Body\n", { "mdm.pdfEngine": "latex" }, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;
  await h.receive({ type: "export", to: "both" });
  await settle();
  restorePath();
  assert.equal(fs.readFileSync(path.join(tmp, "doc_files", "libs", "page.css"), "utf8"), "body{}\n", "the page lost its own resources");
  assert.ok(!fs.existsSync(path.join(tmp, "doc_files", "mediabag")), "the mediabag the PDF made was left behind");
  assert.ok(!fs.existsSync(path.join(tmp, "mdm_cache")), "the cache the PDF made was left behind");
  fs.rmSync(tmp, { recursive: true, force: true });
});

// The cache is every document's of the folder, so a failed PDF leaves it to a
// document beside it that is still exporting and may be writing into it.
test("a PDF that fails leaves the cache to another document of its folder still exporting", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const bin = fakeQuartoTexFallback(tmp, { latexError: true, slowPage: { stem: "slow", seconds: 2 } });
  const restorePath = usePath(bin);
  const doc = path.join(tmp, "doc.mdm");
  const slow = path.join(tmp, "slow.mdm");
  fs.writeFileSync(doc, SOURCE);
  fs.writeFileSync(slow, SOURCE);
  const h = boot("Body\n", { "mdm.pdfEngine": "latex" }, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;
  const other = openPanel(h.provider, "Body\n", "file://" + slow);

  const slowExport = other.receive({ type: "export", to: "html" });
  // Let the slow export reach its render before this one fails.
  await new Promise((resolve) => setTimeout(resolve, 300));
  await h.receive({ type: "export", to: "pdf" });
  const kept = fs.existsSync(path.join(tmp, "mdm_cache"));
  await slowExport;
  await settle();
  restorePath();

  assert.ok(kept, "the cache was taken from under an export still running beside it");
  assert.ok(!fs.existsSync(path.join(tmp, "doc_files")), "the files folder of the failed PDF was left behind");
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("a .qmd already in the way stops the export instead of overwriting it", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const restore = usePath(fakeBin(tmp));
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  fs.writeFileSync(path.join(tmp, "doc.qmd"), "someone else's file\n");
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  await h.receive({ type: "export", to: "html" });
  restore();

  // Something the reader moves out of the way, like a tool the reader
  // installs: a warning that says what to do, and not a failure.
  assert.deepEqual(vscode._state.errorMessages, []);
  assert.match(
    vscode._state.warningMessages[0].message,
    /^MDM: a file named doc\.qmd is in the way of the export\. Rename it or move it, and export again\.$/
  );
  assert.deepEqual(vscode._state.warningMessages[0].buttons, ["Show log"]);
  assert.equal(
    fs.readFileSync(path.join(tmp, "doc.qmd"), "utf8"),
    "someone else's file\n",
    "the file in the way was overwritten"
  );
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ---------- The header the copy carries ----------

test("the filter entry is put in whatever shape the header has", () => {
  const lua = "/x/mdm.lua";
  const block = ext.withFilter("---\ntitle: T\nfilters:\n  - mdm\n---\n\nb\n", lua);
  assert.ok(block.includes("  - '/x/mdm.lua'"));
  assert.ok(!/-\s*mdm\s*$/m.test(block));
  assert.ok(block.includes("title: T"));

  // A flow list keeps the filters the document names beside ours.
  const flow = ext.withFilter("---\nfilters: [mdm, other]\n---\nb\n", lua);
  assert.ok(flow.includes("filters: ['/x/mdm.lua', other]"));

  // No filters key: one is added, and the rest of the header is untouched.
  const bare = ext.withFilter("---\ntitle: T\n---\nb\n", lua);
  assert.ok(bare.includes("title: T") && bare.includes("filters:\n  - '/x/mdm.lua'"));

  // No header at all: one is written, and the body follows it.
  const none = ext.withFilter("plain body\n", lua);
  assert.ok(none.startsWith("---\nfilters:\n  - '/x/mdm.lua'\n---\n"));
  assert.ok(none.endsWith("plain body\n"));

  // A path with a quote in it cannot break out of the YAML scalar.
  assert.ok(ext.withFilter("plain\n", "/a'b/mdm.lua").includes("'/a''b/mdm.lua'"));

  // A header saved with Windows line endings, its list followed by another
  // key (the language menu writes `lang:` after it): the entry is ours all
  // the same, and the lines keep their endings.
  const crlf = ext.withFilter("---\r\ntitle: T\r\nfilters:\r\n  - mdm\r\nlang: es\r\n---\r\n\r\nb\r\n", lua);
  assert.ok(crlf.includes("  - '/x/mdm.lua'\r\nlang: es"), JSON.stringify(crlf));
  assert.ok(!/-\s*mdm\s*$/m.test(crlf), "the bare entry is left: " + JSON.stringify(crlf));
});

test("a score is recognised in both fence forms, and nothing else is", () => {
  assert.equal(ext.hasScores("```{.abc}\nX:1\n```\n"), true);
  assert.equal(ext.hasScores("```abc\nX:1\n```\n"), true);
  assert.equal(ext.hasScores("```{.abc .play}\nX:1\n```\n"), true);
  assert.equal(ext.hasScores("```python\nabc = 1\n```\n"), false);
  assert.equal(ext.hasScores("```{.abcd}\n```\n"), false);
  assert.equal(ext.hasScores("An abc in a paragraph.\n"), false);
});

// ---------- The renderer the extension ships ----------

test("the Quarto filter inside the extension is the one the repository renders with", () => {
  const shipped = path.join(__dirname, "..", "vscode-mdm", "render", "mdm");
  const source = path.join(__dirname, "..", "_extensions", "mdm");
  const walk = (root, base) =>
    fs.readdirSync(root, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? walk(path.join(root, e.name), path.join(base, e.name))
        : [path.join(base, e.name)]
    );
  const names = walk(source, "").sort();
  assert.deepEqual(walk(shipped, "").sort(), names, "the two filter copies hold different files");
  assert.ok(names.includes("mdm.lua"), "the filter itself is not there");
  for (const name of names) {
    const a = fs.readFileSync(path.join(shipped, name));
    const b = fs.readFileSync(path.join(source, name));
    assert.ok(a.equals(b), name + " drifted between the extension and _extensions");
  }
  // And it is the file the export actually points at.
  assert.equal(ext.FILTER, path.join(__dirname, "..", "vscode-mdm", "render", "mdm", "mdm.lua"));
  // With the part of it that runs after Quarto's own filters, which the
  // extension in a repository hands in from its _extension.yml.
  assert.ok(names.includes("mdm-after.lua"), "the part of the filter that reads what Quarto wrote is not there");
  assert.equal(ext.FILTER_AFTER, path.join(shipped, "mdm-after.lua"));
  assert.match(
    fs.readFileSync(path.join(source, "_extension.yml"), "utf8"),
    /^ {4}- mdm\.lua\n(?: {4}#.*\n)* {4}- path: mdm-after\.lua\n {6}at: post-quarto\n/m,
    "the extension does not hand the second filter in after Quarto's"
  );
});

// The copy names mdm.lua by its path, which leaves out what the extension's
// _extension.yml says beside it: that mdm-after.lua runs once Quarto has
// numbered the document. It goes on the command line, where Pandoc runs it
// after every filter of Quarto's, and not into the header's list, which
// would be a line more in the copy and every line of the author's under it
// one off in an error about the header (withHeaderLines).
test("an export hands Quarto the second half of the filter on the command line, and the copy's header gains no line for it", async () => {
  assert.deepEqual(
    ext.renderArgs("---\nformat-links: true\n---\n\nBody\n", "copy.qmd", ["--to", "html"]),
    ["render", "copy.qmd", "--lua-filter", ext.FILTER_AFTER, "--to", "html"]
  );
  const args = (await exportWith("html", {}, seedTheme("#e6db74"))).split(/\s+/);
  const at = args.indexOf("--lua-filter");
  assert.ok(at > 0, "the export does not name the second filter: " + args.join(" "));
  assert.equal(args[at + 1], ext.FILTER_AFTER);
  const block = "---\ntitle: T\nfilters:\n  - mdm\nlang: es\n---\n\nBody\n";
  assert.equal(ext.withFilter(block, ext.FILTER).split("\n").length, block.split("\n").length);
});

// ---------- The look the export carries ----------

// One export against a fake Quarto that writes down its arguments, and what
// it was called with. `themeKind` is what VS Code itself is showing
// (vscode.ColorThemeKind), which mdm.theme = "auto" follows.
async function exportWith(to, settings, extensions, themeKind, source, division) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const restore = usePath(fakeBin(tmp));
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, source === undefined ? SOURCE : source);
  // `division` is the word division the document keeps of its own, as its
  // hyphenation menu left it.
  const memory = vscode._memento();
  if (division) {
    await memory.update(ext.DOCUMENT_HYPHENATION, { ["file://" + doc]: division });
  }
  const h = boot("Body\n", settings, extensions, "file://" + doc, memory);  vscode._state.workspaceFolder = tmp;
  if (themeKind !== undefined) vscode._state.activeColorThemeKind = themeKind;
  await h.receive({ type: "export", to });
  restore();
  const args = fs.readFileSync(path.join(tmp, "args.txt"), "utf8").trim().split("\n")[0];
  fs.rmSync(tmp, { recursive: true, force: true });
  return args;
}

// The -M key:value pairs of a call, as the Lua filter will read them.
function lookOf(args) {
  const parts = args.split(/\s+/);
  const out = {};
  parts.forEach((part, i) => {
    if (parts[i - 1] !== "-M") return;
    const at = part.indexOf(":");
    out[part.slice(0, at)] = part.slice(at + 1);
  });
  return out;
}

test("the export divides the words the editor divides, and no others", async () => {
  // Division on, and the header naming a language there are patterns for:
  // the two together are what lights the button. Quarto gives a document
  // without a `lang` its default `en` before the filter reads it, so a look
  // that sent the setting alone would divide as English a page the editor
  // keeps whole.
  const on = { "mdm.hyphenation": "auto" };
  const named = (lang) => SOURCE.replace("title: T\n", "title: T\nlang: " + lang + "\n");
  const sent = async (settings, source) =>
    lookOf(await exportWith("html", settings, seedTheme("#e6db74"), undefined, source))["mdm-hyphenation"];
  assert.equal(await sent(on, named("es")), "auto");
  assert.equal(await sent(on, named("es-CU")), "auto", "a regional tag is not its base language");
  assert.equal(await sent(on, named("es").replace(/\n/g, "\r\n")), "auto", "CRLF hid the language");
  assert.equal(await sent(on, SOURCE), "none", "a header naming no language was divided");
  assert.equal(await sent(on, "Body\n"), "none", "a file without a header was divided");
  assert.equal(await sent(on, named("ca")), "none", "a language without patterns was divided");
  assert.equal(await sent({}, named("es")), "none", "division off was divided");
});

test("the export carries the look the editor is showing", async () => {
  const args = await exportWith(
    "html",
    {
      "mdm.theme": "Test Theme",
      "mdm.scoreFill": "brass",
      "mdm.staffLines": "ink",
      "mdm.scoreAlign": "left",
      "mdm.scoreRows": "longest",
    },
    seedTheme("#e6db74")
  );
  const look = lookOf(args);
  assert.equal(look["mdm-look"], "dark", "the named theme's side did not travel");
  assert.equal(look["mdm-score-fill"], "brass");
  assert.equal(look["mdm-staff-lines"], "ink");
  assert.equal(look["mdm-score-align"], "left");
  assert.equal(look["mdm-score-rows"], "longest");
  // Nothing travels about the header: the editor draws the title block the
  // YAML asks for whether the header's source is open or put away, so the
  // page opens with it, which is what the filter does when it is told
  // nothing. `mdm-front-matter: hidden` used to travel from an editor that
  // was hiding the header, and took the block off the page.
  assert.ok(!("mdm-front-matter" in look), "the export still says what the editor shows of the header");
  const plain = lookOf(await exportWith("html", {}, seedTheme("#e6db74")));
  assert.ok(!("mdm-front-matter" in plain), "the export took the title block off the page");
  // And the face the words are in. It is named on every render, the default
  // included, because the filter's own fallback is the other one: `bin/mdm
  // render` passes no look at all and keeps the sans page it always had, so
  // an export that said nothing would come out in a face the editor is not
  // showing.
  assert.equal(look["mdm-text-font"], "roman", "the default face did not travel");
  // Where the rows of a score end, on every render for the same reason,
  // though the column is the editor's default and the filter's fallback
  // alike: the look says what the editor shows.
  assert.equal(plain["mdm-score-rows"], "column", "the default end of the rows did not travel");
  const sans = lookOf(
    await exportWith("html", { "mdm.textFont": "sans" }, seedTheme("#e6db74"))
  );
  assert.equal(sans["mdm-text-font"], "sans");
  // How the prose meets the right edge, on every render for the same reason:
  // the editor justifies by default and the filter falls back to the ragged
  // right a page from the command line has always had.
  assert.equal(look["mdm-text-align"], "justify", "the default justification did not travel");
  const ragged = lookOf(
    await exportWith("html", { "mdm.textAlign": "left" }, seedTheme("#e6db74"))
  );
  assert.equal(ragged["mdm-text-align"], "left");
  // And whether code wraps (mdm.codeWrap), on every render for the same
  // reason: scroll is the editor's default and the filter's fallback alike,
  // and the look says what the editor shows rather than trusting the two to
  // stay equal.
  assert.equal(look["mdm-code-wrap"], "scroll", "the default code wrapping did not travel");
  const wrapped = lookOf(
    await exportWith("html", { "mdm.codeWrap": "wrap" }, seedTheme("#e6db74"))
  );
  assert.equal(wrapped["mdm-code-wrap"], "wrap");
  // Word division is named on every render as well, off included. Off is
  // both the editor's default and the filter's fallback, but the look says
  // what the editor shows rather than trusting the two to stay equal.
  // Division on is pinned beside this test, since what it sends depends on
  // the document's language as well.
  assert.equal(look["mdm-hyphenation"], "none", "the default word division did not travel");
  // The palette of that same theme, spelt without the `#` a -M value cannot
  // carry (it would open a YAML comment).
  assert.equal(look["mdm-syn-string"], "e6db74");
  assert.equal(look["mdm-syn-base"], "f8f8f2");
  assert.equal(look["mdm-syn-bg"], "272822");
});

// The zoom is the reader's magnifying glass and no part of the look: an
// export from an editor at 175% is the export from one at 100%, and nothing
// it is handed names a zoom (exportLook, NUMBER_SETTINGS in extension.js).
test("an export from a zoomed editor is the export at 100%: the zoom does not travel", async () => {
  const zoomed = await exportWith("html", { "mdm.zoom": 175 }, seedTheme("#e6db74"));
  const plain = await exportWith("html", {}, seedTheme("#e6db74"));
  assert.deepEqual(lookOf(zoomed), lookOf(plain));
  // Read off the metadata, the one part of the call the filter reads a look
  // from (the paths around it may hold any word, this bench's own included).
  const said = Object.entries(lookOf(zoomed)).map((pair) => pair.join(":"));
  assert.ok(!said.some((p) => /zoom|175/i.test(p)), "the look names the zoom: " + said.join(" "));
});

// The look of an export is the editor's, and its word division the
// document's: a file left dividing is divided on the page and on paper
// whatever settings.json says, and one left whole is left whole.
test("the export divides as the document it is exported from", async () => {
  const spanish = SOURCE.replace("title: T\n", "title: T\nlang: es\n");
  const mine = lookOf(await exportWith("html", {}, null, undefined, spanish, "auto"));
  assert.equal(mine["mdm-hyphenation"], "auto", "the document's own division did not travel");
  const other = lookOf(
    await exportWith("html", { "mdm.hyphenation": "auto" }, null, undefined, spanish, "none")
  );
  assert.equal(other["mdm-hyphenation"], "none", "a document left whole was divided by the setting");
});
test("the editor's own looks export with their own colours, not VS Code's", async () => {
  // MDM Light, MDM Dark and MDM White carry palettes of their own and the
  // webview refuses VS Code's outright while one of them is chosen
  // (applyPalette and OWN_LOOKS in media/main.js). The export used to send it
  // anyway whenever the sides happened to agree, so an editor showing MDM Dark
  // exported a page dressed in whatever theme VS Code was wearing: another
  // ground, another code card and ten other syntax colours.
  //
  // The side must still travel, or the page comes out light.
  for (const own of ["light", "dark", "white"]) {
    const args = await exportWith(
      "html",
      { "mdm.theme": own, "workbench.colorTheme": "Test Theme" },
      seedTheme("#e6db74"),
      own === "dark" ? 2 : 1
    );
    const look = lookOf(args);
    assert.equal(look["mdm-look"], own, "the side of " + own + " did not travel");
    assert.deepEqual(
      Object.keys(look).filter((k) => k.startsWith("mdm-syn-")),
      [],
      "VS Code's colours were sent for MDM " + own
    );
  }
});

test("a palette from the other side is left out of the export", async () => {
  // The editor held to light while VS Code is on a dark theme: the side
  // travels, its colours do not, and the render falls back to the palette the
  // editor itself falls back to.
  const args = await exportWith(
    "html",
    { "mdm.theme": "light", "workbench.colorTheme": "Test Theme" },
    seedTheme("#e6db74")
  );
  const look = lookOf(args);
  assert.equal(look["mdm-look"], "light");
  assert.deepEqual(
    Object.keys(look).filter((k) => k.startsWith("mdm-syn-")),
    [],
    "dark syntax colours were sent for a light page"
  );
});

test("the white page look travels as itself", async () => {
  const args = await exportWith("html", { "mdm.theme": "white" }, null);
  assert.equal(lookOf(args)["mdm-look"], "white");
});

test("on auto the export follows the side VS Code is on", async () => {
  const dark = await exportWith("html", {}, null, vscode.ColorThemeKind.Dark);
  assert.equal(lookOf(dark)["mdm-look"], "dark");
  const light = await exportWith(
    "html",
    {},
    null,
    vscode.ColorThemeKind.HighContrastLight
  );
  assert.equal(lookOf(light)["mdm-look"], "light");
});

test("a format the webview made up is refused before anything runs", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const restore = usePath(fakeBin(tmp));
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", {}, null, "file://" + doc);
  vscode._state.workspaceFolder = tmp;

  // The wire value comes from the webview, which a compromised document could
  // script: an unknown format is dropped before a process is started.
  await h.receive({ type: "export", to: "html; rm -rf /" });
  restore();

  assert.equal(vscode._state.progressTitles.length, 0, "a bogus format started a render");
  assert.deepEqual(vscode._state.errorMessages, []);
  assert.deepEqual(vscode._state.warningMessages, []);
  assert.deepEqual(vscode._state.infoMessages, []);
  assert.ok(!fs.existsSync(path.join(tmp, "args.txt")), "a bogus format reached Quarto");
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ---------- The hyphenation menu writes the document's language ----------

// A language chosen from the menu turns word division on, which the document
// keeps of its own (above), and goes into the YAML header as `lang:`, which is
// the document's and travels with it. The host writes the line, header shown or
// hidden, and the update that change sends back is how the editor learns the
// header it now has.

test("a language from the menu goes into the header, and the editor is told", async () => {
  const written = DOC.replace("title: t\n", "title: t\nlang: es\n");
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  await h.receive({ type: "setLanguage", lang: "es" });
  assert.equal(h.document.getText(), written);
  const msg = h.posted[h.posted.length - 1];
  assert.equal(msg.type, "update");
  assert.equal(msg.frontMatter, "---\ntitle: t\nlang: es\n---\n");
  assert.ok(msg.text.startsWith("Intro\n"), "the hidden header reached the editor's text");
  // Open, the same line lands, and the editor's text carries it.
  const shown = await bootOpen(DOC);
  await shown.receive({ type: "setLanguage", lang: "es" });
  assert.equal(shown.document.getText(), written);
  assert.ok(shown.posted[shown.posted.length - 1].text.startsWith("---\ntitle: t\nlang: es\n---\n"));
});

test("a file with no header gains one, and the margin numbers move with it", async () => {
  const h = boot("Intro\n", {});
  await h.receive({ type: "ready" });
  await h.receive({ type: "setLanguage", lang: "fr" });
  assert.equal(h.document.getText(), "---\nlang: fr\n---\n\nIntro\n");
  const msg = h.posted[h.posted.length - 1];
  assert.equal(msg.text, "Intro\n");
  assert.equal(msg.hiddenLines, 4);
  assert.equal(msg.frontMatter, "---\nlang: fr\n---\n");
  // Nothing is stored and no setting is spoken of: whether the header's
  // source is open is this editor's own state.
  assert.deepEqual(h.posted.filter((m) => m.type === "settings"), []);
  assert.deepEqual(vscode._state.updates, []);
});

// A reader who picks a language for a file with no header asked for word
// division and not for three lines of YAML over the document. The header is
// written all the same, since that is where the language of a document goes,
// and it comes up put away, so it never appears on screen; the button beside
// the menu, greyed while the file had no header, is what opens it from then
// on. An editor can be holding the header open over a file that has none (a
// header typed there and deleted again leaves it so), and that is the case
// that would show the new one.
test("a header the menu creates comes up put away, and the button can open it", async () => {
  const h = boot("Intro\n", {});
  await h.receive({ type: "ready" });
  const typed = "---\ntitle: typed\n---\n\nIntro\n";
  await h.receive({ type: "edit", text: typed, withFrontMatter: false, seq: 1, base: 1 });
  await h.receive({ type: "edit", text: "Intro\n", withFrontMatter: true, seq: 2, base: 2 });
  assert.equal(h.document.getText(), "Intro\n");
  const from = h.posted.length;
  await h.receive({ type: "setLanguage", lang: "en" });
  assert.equal(h.document.getText(), "---\nlang: en\n---\n\nIntro\n");
  assert.deepEqual(vscode._state.updates, [], "something was stored");
  const msg = h.posted[h.posted.length - 1];
  assert.equal(msg.type, "update");
  assert.equal(msg.text, "Intro\n");
  assert.equal(msg.withFrontMatter, false);
  // What greys the button out is a file with no header at all, so this one
  // can be opened by it now, and the margin counts the lines it cannot see.
  assert.equal(msg.frontMatter, "---\nlang: en\n---\n");
  assert.equal(msg.hiddenLines, 4);
  // No frame of the document is ever drawn with the header in it.
  assert.ok(
    h.posted
      .slice(from)
      .filter((m) => m.type === "update")
      .every((m) => !m.text.includes("lang: en")),
    "the header was on screen for a moment"
  );
  await h.receive({ type: "header", open: true });
  assert.ok(h.posted[h.posted.length - 1].text.startsWith("---\nlang: en\n---\n"));
});

// The same where the reader keeps headers that draw nothing in view: the one
// the menu has just made is such a header, and it still comes up put away.
// The setting is not touched for it, where it used to be switched to
// `hidden`, which put the header of every other open document away as well.
test("a header the menu creates comes up put away even where such headers are kept in view", async () => {
  const h = boot("Intro\n", { "mdm.frontMatter": "shown" });
  await h.receive({ type: "ready" });
  const from = h.posted.length;
  await h.receive({ type: "setLanguage", lang: "en" });
  assert.equal(h.document.getText(), "---\nlang: en\n---\n\nIntro\n");
  assert.deepEqual(vscode._state.updates, [], "the setting was written");
  const updates = h.posted.slice(from).filter((m) => m.type === "update");
  assert.ok(updates.length >= 1);
  assert.ok(updates.every((m) => m.withFrontMatter === false && m.text === "Intro\n"), "the header was on screen");
  assert.equal(updates[updates.length - 1].frontMatter, "---\nlang: en\n---\n");
  // And it stays put away through what is written next, in the editor or
  // beside it: it is brought out when it becomes such a header, not at
  // every change of a document that has one.
  await h.receive({ type: "edit", text: "Intro, and more\n", withFrontMatter: false, seq: 1, base: h.document.version });
  assert.equal(h.document.getText(), "---\nlang: en\n---\n\nIntro, and more\n");
  vscode._state.documents.set("file:///doc.mdm", "---\nlang: en\n---\n\nIntro, and more still\n");
  vscode._state.textDocumentListeners.forEach((l) => l({ document: h.document }));
  assert.equal(last(h).type, "update");
  assert.equal(last(h).withFrontMatter, false, "the header came out at the next change");
  assert.equal(last(h).text, "Intro, and more still\n");
});

// A file that has a header is one whose header the reader has seen and may be
// working in: the language goes into it and it is left open.
test("a language written into a header already showing leaves it showing", async () => {
  const h = await bootOpen(DOC);
  await h.receive({ type: "setLanguage", lang: "es" });
  assert.deepEqual(vscode._state.updates, [], "something was stored");
  const msg = h.posted[h.posted.length - 1];
  assert.equal(msg.withFrontMatter, true);
  assert.ok(msg.text.startsWith("---\ntitle: t\nlang: es\n---\n"));
});

test("a language the header already names writes nothing", async () => {
  const h = boot("---\nlang: es-CU\n---\n\nIntro\n", {});
  await h.receive({ type: "ready" });
  const changes = [];
  vscode._state.textDocumentListeners.push((e) => changes.push(e));
  await h.receive({ type: "setLanguage", lang: "es" });
  assert.equal(changes.length, 0);
});

test("a tag the menu does not offer never reaches the file", async () => {
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  for (const lang of ["ja", "es\nevil: 1", "ES", "__proto__", "", null, 42, ["es"]]) {
    await h.receive({ type: "setLanguage", lang });
  }
  assert.equal(h.document.getText(), DOC);
});

test("the menu offers the languages there are patterns for", () => {
  const patterns = require("../vscode-mdm/media/hyphenation-patterns.js");
  assert.deepEqual([...ext.LANGUAGES].sort(), Object.keys(patterns).sort());
});

test("an edit in flight and a language chosen beside it both land", async () => {
  // VS Code applies an edit asynchronously and starts a message's handler
  // without waiting for the one before it, so each write waits its turn.
  // Read too early, the language would be written over the text from before
  // the edit and undo it; and an edit read while the language was landing
  // would splice the header back without it.
  const apply = vscode.workspace.applyEdit;
  const slow = () => {
    vscode.workspace.applyEdit = async function (edit) {
      await new Promise((r) => setTimeout(r, 20));
      return apply.call(this, edit);
    };
  };
  const both = DOC.replace("Intro", "Edited").replace("title: t\n", "title: t\nlang: es\n");
  try {
    const shown = await bootOpen(DOC);
    slow();
    const typed = shown.posted[shown.posted.length - 1].text.replace("Intro", "Edited");
    await Promise.all([
      shown.receive({ type: "edit", text: typed, withFrontMatter: true }),
      shown.receive({ type: "setLanguage", lang: "es" }),
    ]);
    assert.equal(shown.document.getText(), both, "the language undid the edit before it");
    const hidden = boot(DOC, {});
    slow();
    await hidden.receive({ type: "ready" });
    const body = hidden.posted[0].text.replace("Intro", "Edited");
    await Promise.all([
      hidden.receive({ type: "setLanguage", lang: "es" }),
      hidden.receive({ type: "edit", text: body, withFrontMatter: false }),
    ]);
    assert.equal(hidden.document.getText(), both, "the edit took the language back out");
  } finally {
    vscode.workspace.applyEdit = apply;
  }
});

// ---------- The audio of a score, as files beside the document ----------
//
// The bytes are the webview's half (media/mdm-audio.js, tests/audio-export.js):
// what is checked here is everything the host does with them, which is
// everything that touches the disk. The protocol is a conversation, so a test
// plays the webview's side of it message by message.

// A document in a folder of its own. The file:///doc.mdm every other test
// opens would put the audio at the root of the filesystem, which is neither
// writable nor what a reader's document looks like.
function audioBoot(name) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-audio-"));
  const doc = path.join(tmp, name || "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", {}, null, "file://" + doc);
  return Object.assign(h, { tmp: tmp, doc: doc });
}

// The run map is the extension's own and outlives a test, so every test lets
// go of its run and takes its folder away.
function audioDone(h) {
  h.dispose();
  fs.rmSync(h.tmp, { recursive: true, force: true });
}

// The fourteen bytes every standard MIDI file begins with, and a body the test
// can find again. It is all the host reads (midiLooksRight).
function midiFile(tail) {
  const head = Buffer.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 0x60]);
  return new Uint8Array(Buffer.concat([head, Buffer.from(tail || "MTrk", "latin1")]));
}

// A 16-bit PCM WAV of `frames` frames, headed as media/mdm-audio.js heads one
// (wavBytes), which is what the host checks a .wav against.
function wavFile(frames) {
  const data = frames * 2;
  const out = Buffer.alloc(44 + data);
  out.write("RIFF", 0, "latin1");
  out.writeUInt32LE(36 + data, 4);
  out.write("WAVE", 8, "latin1");
  out.write("fmt ", 12, "latin1");
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); // PCM
  out.writeUInt16LE(1, 22); // one channel
  out.writeUInt32LE(44100, 24);
  out.writeUInt32LE(44100 * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34); // sixteen bits
  out.write("data", 36, "latin1");
  out.writeUInt32LE(data, 40);
  for (let i = 0; i < frames; i++) out.writeInt16LE((i % 101) - 50, 44 + i * 2);
  return new Uint8Array(out);
}

// The webview's side of the conversation, as the host reads it.
function audioStart(id, format, count, total) {
  return { type: "exportAudio", step: "start", id: id, format: format, count: count, total: total };
}
function audioFile(id, number, title, bytes) {
  return { type: "exportAudio", step: "file", id: id, number: number, title: title, bytes: bytes };
}

// What the host answered, in order.
function audioAnswers(h) {
  return h.posted.filter((m) => m.type === "exportAudio");
}

// What is in the document's folder besides the document itself.
function audioFiles(h) {
  const own = path.basename(h.doc);
  return fs.readdirSync(h.tmp).filter((n) => n !== own).sort();
}

test("a score's audio is named after the document, its place in it and its title", () => {
  assert.equal(ext.audioFileName("tunes", 3, "The Kesh", "midi"), "tunes 3 - The Kesh.mid");
  assert.equal(ext.audioFileName("tunes", 3, "The Kesh", "wav"), "tunes 3 - The Kesh.wav");
  // No title, and the three that leave none: the number carries the name on
  // its own rather than a file ending in a dash.
  assert.equal(ext.audioFileName("tunes", 1, null, "midi"), "tunes 1.mid");
  assert.equal(ext.audioFileName("tunes", 1, "", "midi"), "tunes 1.mid");
  assert.equal(ext.audioFileName("tunes", 1, "   ", "midi"), "tunes 1.mid");
  assert.equal(ext.audioFileName("tunes", 1, "...", "midi"), "tunes 1.mid");
  assert.equal(ext.audioFileName("tunes", 9999, "Air", "wav"), "tunes 9999 - Air.wav");
});

test("a score's title cannot name a file outside the folder, or one a system would refuse", () => {
  const name = (title) => ext.audioFileName("doc", 1, title, "midi");
  // A path is a name and nothing more: the separators of both systems go, and
  // so does the run of dots and spaces they leave at the front.
  assert.equal(name("../../etc/passwd"), "doc 1 - etc passwd.mid");
  assert.equal(name("a\\b"), "doc 1 - a b.mid");
  assert.equal(name("C:\\x"), "doc 1 - C x.mid");
  // Everything Windows forbids, together, leaves no title at all.
  assert.equal(name('<>:"|?*'), "doc 1.mid");
  assert.equal(name("Air\tand\nGigue"), "doc 1 - Air and Gigue.mid");
  // A lone surrogate: vscode.Uri.toString() runs encodeURIComponent, which
  // throws URIError on one.
  assert.equal(name("Reel\ud800"), "doc 1 - Reel.mid");
  assert.ok(!/[\ud800-\udfff]/.test(name("\ud800Air\udfff")));
  // A bidi override can make a name read as ending in .mid on screen.
  assert.equal(name("Air\u202Edim.wav"), "doc 1 - Airdim.wav.mid");
  // Windows drops a trailing dot without saying so, which would make these
  // two the same file.
  assert.equal(name("Reel..."), "doc 1 - Reel.mid");
  // Eighty code points of title, never a surrogate pair split in half, and
  // never over the 255 bytes a name may weigh.
  assert.equal(Array.from(name("a".repeat(300))).length, "doc 1 - .mid".length + 80);
  const accented = name("\u00e9".repeat(200));
  // Five bytes under, because the file is written as "<name>.part" and moved
  // into place: at 255 exactly it was the part file that could not be written.
  assert.ok(Buffer.byteLength(accented, "utf8") <= 250, accented);
  assert.ok(Buffer.byteLength(accented + ".part", "utf8") <= 255, accented);
  assert.equal(Array.from(accented).length, "doc 1 - .mid".length + 80);
  // A document whose own name is long enough that the title has to give way:
  // this is the case the bound is actually read on, and the part file is what
  // decides where the bound sits.
  const long = ext.audioFileName("d".repeat(200), 7, "\u00e9".repeat(60), "wav");
  assert.ok(long, "no name was made for a long document name");
  assert.ok(
    Buffer.byteLength(long + ".part", "utf8") <= 255,
    "the file written before the rename weighs " + Buffer.byteLength(long + ".part", "utf8") + " bytes"
  );
  assert.ok(Buffer.byteLength(long, "utf8") > 240, "the fixture never reached the bound: " + long.length);
  // CON, PRN and LPT1 are reserved on Windows only as whole names; this one
  // always begins with the document's stem and a number.
  assert.equal(name("CON"), "doc 1 - CON.mid");
});

test("a document whose own name fills a file name is told so instead of hanging", () => {
  // The loop that shortens the title had nothing left to take away and spun
  // for ever on a stem of 251 bytes. It is called in a child of its own
  // because node:test cannot time a loop out: its timeout is checked between
  // ticks, and a loop that never yields never reaches one, so the mutation
  // that takes the guard away hung the whole run rather than failing this
  // test (measured 2026-09-15). A child that has to be killed is a failure.
  const { execFileSync } = require("node:child_process");
  const extPath = path.join(__dirname, "..", "vscode-mdm", "extension.js");
  const script = [
    "const Module = require('node:module');",
    "const origResolve = Module._resolveFilename;",
    "Module._resolveFilename = function (request, ...rest) {",
    "  if (request === 'vscode') return " + JSON.stringify(MOCK) + ";",
    "  return origResolve.call(this, request, ...rest);",
    "};",
    "const ext = require(" + JSON.stringify(extPath) + ");",
    // The bound is 250 and not 255: the file is written as "<name>.part" and
    // moved into place, so the name is held five bytes short of what a name
    // may weigh.
    "const long = 'x'.repeat(246);",
    "const short = 'x'.repeat(244);",
    "console.log(JSON.stringify([",
    "  ext.audioFileName(long, 1, 'The Kesh', 'midi'),",
    "  ext.audioFileName(long, 1, null, 'midi'),",
    // One byte shorter and the name fits, with nothing of the title left.
    "  ext.audioFileName(short, 1, 'The Kesh', 'midi'),",
    "]));",
  ].join("\n");
  const said = execFileSync(process.execPath, ["-e", script], {
    timeout: 10000,
    encoding: "utf8",
  });
  assert.deepEqual(JSON.parse(said), [null, null, "x".repeat(244) + " 1.mid"]);
});

test("a number or a format nobody offers never names a file", () => {
  [0, -1, 1.5, "1", NaN, null, 1e30].forEach((number) => {
    assert.equal(ext.audioFileName("doc", number, "Air", "midi"), null, String(number));
  });
  // The format is a wire value too, and a plain object would answer three of
  // these with something truthy off Object.prototype.
  ["mp3", "constructor", "__proto__", "toString", "valueOf", "", null].forEach((format) => {
    assert.equal(ext.audioFileName("doc", 1, "Air", format), null, String(format));
  });
});

test("the export's format cannot be picked off Object.prototype either", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-export-"));
  const restore = usePath(fakeBin(tmp));
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const h = boot("Body\n", {}, null, "file://" + doc);

  // EXPORT_TARGETS[to] answered "constructor" with the Object function, and
  // the export went on with it: it reached .outputs.indexOf on undefined and
  // told the reader "MDM: export failed (...)" about a format nobody offers,
  // where every other made-up name is dropped in silence.
  for (const to of ["constructor", "__proto__", "toString", "valueOf"]) {
    await h.receive({ type: "export", to: to });
  }
  await settle();
  restore();

  assert.deepEqual(vscode._state.errorMessages, []);
  assert.deepEqual(vscode._state.infoMessages, []);
  assert.equal(vscode._state.progressTitles.length, 0);
  assert.ok(!fs.existsSync(path.join(tmp, "args.txt")), "a made-up format reached Quarto");
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("a run writes every score beside the document, saving nothing and starting nothing", async () => {
  const h = audioBoot();
  // A Quarto on the PATH that writes down that it ran. Nothing about the
  // audio may need Quarto, TeX or Chrome, and a run that started one would
  // say so here. The fake lives in a folder of its own so that what the
  // document's folder holds at the end is only what the audio put there.
  const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-audio-bin-"));
  const restore = usePath(fakeBin(elsewhere));
  vscode._state.dirtyDocuments.add(h.document.uri.toString());
  // Something already at one of the two names. An export writes over what is
  // there without asking, as the HTML and the PDF do.
  fs.writeFileSync(path.join(h.tmp, "doc 2 - Air.mid"), "an older take");

  const first = midiFile("one");
  const second = midiFile("two");
  await h.receive(audioStart("run-1", "midi", 2, 2));
  await h.receive(audioFile("run-1", 1, "The Kesh", first));
  await h.receive(audioFile("run-1", 2, "Air", second));
  await h.receive({ type: "exportAudio", step: "done", id: "run-1" });
  await settle();
  restore();

  assert.deepEqual(audioFiles(h), ["doc 1 - The Kesh.mid", "doc 2 - Air.mid"]);
  assert.deepEqual(
    new Uint8Array(fs.readFileSync(path.join(h.tmp, "doc 1 - The Kesh.mid"))),
    first
  );
  assert.deepEqual(
    new Uint8Array(fs.readFileSync(path.join(h.tmp, "doc 2 - Air.mid"))),
    second,
    "the file that was already there was not written over"
  );
  // The audio is rendered from the text on screen, which is ahead of the file
  // on disk by every unsaved edit, so saving would change nothing about what
  // comes out and would run format-on-save on the way past.
  assert.deepEqual(vscode._state.savedUris, []);
  assert.ok(!fs.existsSync(path.join(elsewhere, "args.txt")), "the audio started Quarto");
  assert.equal(vscode._state.progressTitles.length, 1);
  assert.match(vscode._state.progressTitles[0], /^MDM: exporting the audio of doc\.mdm/);
  assert.ok(vscode._state.progressRuns[0].cancellable, "the notification cannot be cancelled");
  assert.deepEqual(vscode._state.progressReports, [{ message: "1 of 2" }, { message: "2 of 2" }]);
  assert.equal(vscode._state.progressEnded, 1, "the notification was left turning");
  assert.deepEqual(vscode._state.warningMessages, []);
  assert.deepEqual(vscode._state.errorMessages, []);
  assert.deepEqual(audioAnswers(h), [
    { type: "exportAudio", id: "run-1", ok: true },
    { type: "exportAudio", id: "run-1", number: 1, ok: true },
    { type: "exportAudio", id: "run-1", number: 2, ok: true },
  ]);
  const lines = exportLog().lines;
  assert.match(lines[0], /doc\.mdm .* MIDI audio \(2 of 2 scores\)$/);
  assert.equal(lines[1], "  wrote doc 1 - The Kesh.mid (" + first.length + " bytes)");
  assert.equal(lines[2], "  wrote doc 2 - Air.mid (" + second.length + " bytes)");
  assert.equal(lines[3], "  done: 2 written, 0 skipped, of 2.");
  fs.rmSync(elsewhere, { recursive: true, force: true });
  audioDone(h);
});

test("one file offers to open it, several offer the folder they are in", async () => {
  const h = audioBoot();
  vscode._state.infoChoices = {
    "exported doc 1 - The Kesh.mid": "Open MIDI",
    "WAV files beside": "Open folder",
  };

  // One score, from the button of the score itself: the file is named and
  // opened, since the reader knows which one they asked for.
  await h.receive(audioStart("run-1", "midi", 3, 1));
  await h.receive(audioFile("run-1", 1, "The Kesh", midiFile()));
  await h.receive({ type: "exportAudio", step: "done", id: "run-1" });
  await settle();
  assert.equal(vscode._state.infoMessages.length, 1);
  assert.equal(vscode._state.infoMessages[0].message, "MDM: exported doc 1 - The Kesh.mid");
  assert.deepEqual(vscode._state.infoMessages[0].buttons, ["Open MIDI"]);
  assert.deepEqual(vscode._state.openedExternal, ["file://" + path.join(h.tmp, "doc 1 - The Kesh.mid")]);

  // The whole document, from the toolbar: a name for each would be a wall of
  // text, so the folder they are all in is what is offered.
  await h.receive(audioStart("run-2", "wav", 2, 2));
  await h.receive(audioFile("run-2", 1, "The Kesh", wavFile(40)));
  await h.receive(audioFile("run-2", 2, null, wavFile(40)));
  await h.receive({ type: "exportAudio", step: "done", id: "run-2" });
  await settle();
  assert.equal(vscode._state.infoMessages.length, 2);
  assert.equal(vscode._state.infoMessages[1].message, "MDM: exported 2 WAV files beside doc.mdm");
  assert.deepEqual(vscode._state.infoMessages[1].buttons, ["Open folder"]);
  assert.equal(vscode._state.openedExternal[1], "file://" + h.tmp);
  assert.deepEqual(audioFiles(h), [
    "doc 1 - The Kesh.mid",
    "doc 1 - The Kesh.wav",
    "doc 2.wav",
  ]);
  audioDone(h);
});

test("bytes that are not a file of the format asked for are never written", async () => {
  const h = audioBoot();
  const midi = midiFile();
  const refused = [
    // The right bytes in the wrong run: a .wav no player would open.
    { what: "MIDI bytes in a WAV run", format: "wav", bytes: midi },
    { what: "a plain array", format: "midi", bytes: Array.from(midi) },
    // Buffer.from is glad to build a file out of this one.
    { what: "an object with number keys", format: "midi", bytes: Object.assign({ length: midi.length }, midi) },
    { what: "a string", format: "midi", bytes: Buffer.from(midi).toString("latin1") },
    { what: "nothing at all", format: "midi", bytes: undefined },
    // Cut in flight: the length the RIFF header claims is not the length that
    // arrived, which is a .wav that opens and plays silence.
    { what: "a WAV cut short", format: "wav", bytes: wavFile(40).slice(0, 60) },
  ];
  for (let i = 0; i < refused.length; i++) {
    const bad = refused[i];
    const id = "run-" + (i + 1);
    await h.receive(audioStart(id, bad.format, 1, 1));
    await h.receive(audioFile(id, 1, "The Kesh", bad.bytes));
    await settle();
    assert.deepEqual(audioFiles(h), [], bad.what + " was written");
    const answers = audioAnswers(h);
    assert.equal(answers[answers.length - 1].ok, false, bad.what + " was accepted");
    assert.equal(vscode._state.errorMessages.length, i + 1, bad.what);
  }
  assert.equal(vscode._state.progressEnded, refused.length, "a notification was left turning");

  // And the one shape that is not a mistake: a window into a larger buffer,
  // which is what a view of the samples is. Buffer.from(view.buffer) alone
  // would write the whole of the buffer under it.
  const room = new Uint8Array(midi.length + 12);
  room.set(midi, 8);
  const view = new Uint8Array(room.buffer, 8, midi.length);
  await h.receive(audioStart("run-9", "midi", 1, 1));
  await h.receive(audioFile("run-9", 1, "The Kesh", view));
  await h.receive({ type: "exportAudio", step: "done", id: "run-9" });
  await settle();
  assert.deepEqual(audioFiles(h), ["doc 1 - The Kesh.mid"]);
  assert.deepEqual(
    new Uint8Array(fs.readFileSync(path.join(h.tmp, "doc 1 - The Kesh.mid"))),
    midi
  );
  audioDone(h);
});

test("a file of a run that never started is dropped", async () => {
  const h = audioBoot();

  await h.receive(audioFile("run-1", 1, "The Kesh", midiFile()));
  await h.receive({ type: "exportAudio", step: "done", id: "run-1" });
  // And a file of another run than the one that is open.
  await h.receive(audioStart("run-2", "midi", 1, 1));
  await h.receive(audioFile("run-3", 1, "The Kesh", midiFile()));
  // And a number no document of one score could have, which does not end the
  // run: the one file it is waiting for still lands.
  await h.receive(audioFile("run-2", 2, "Air", midiFile()));
  await h.receive(audioFile("run-2", 0, "Air", midiFile()));
  await h.receive(audioFile("run-2", 1.5, "Air", midiFile()));
  await h.receive(audioFile("run-2", "1", "Air", midiFile()));
  await h.receive(audioFile("run-2", 1, "The Kesh", midiFile()));
  // And the same score twice: the second one is not a second file.
  await h.receive(audioFile("run-2", 1, "Another name", midiFile()));
  await h.receive({ type: "exportAudio", step: "done", id: "run-2" });
  await settle();

  assert.deepEqual(audioFiles(h), ["doc 1 - The Kesh.mid"]);
  assert.deepEqual(vscode._state.errorMessages, []);
  assert.deepEqual(vscode._state.warningMessages, []);
  assert.equal(vscode._state.progressTitles.length, 1, "a message outside a run put a notification up");
  audioDone(h);
});

test("a second run of one document is turned away while the first keeps writing", async () => {
  const h = audioBoot();

  await h.receive(audioStart("run-1", "midi", 2, 2));
  await h.receive(audioStart("run-2", "wav", 2, 2));
  await h.receive(audioFile("run-1", 1, "The Kesh", midiFile()));
  // The turned-away run's own files are not its document's to write.
  await h.receive(audioFile("run-2", 2, "Air", wavFile(40)));
  await h.receive(audioFile("run-1", 2, "Air", midiFile()));
  await h.receive({ type: "exportAudio", step: "done", id: "run-1" });
  await settle();

  assert.deepEqual(audioFiles(h), ["doc 1 - The Kesh.mid", "doc 2 - Air.mid"]);
  assert.equal(vscode._state.infoMessages.length, 2);
  const said = vscode._state.infoMessages.map((m) => m.message).sort();
  assert.equal(said[0], "MDM: exported 2 MIDI files beside doc.mdm");
  assert.equal(
    said[1],
    "MDM: the audio of doc.mdm is already being exported. Wait for that one to finish."
  );
  assert.equal(vscode._state.progressTitles.length, 1, "the second run put a notification up");
  assert.deepEqual(audioAnswers(h)[1], { type: "exportAudio", id: "run-2", ok: false });
  audioDone(h);
});

test("the audio of a document and its export to a page run at the same time", async () => {
  const h = audioBoot();
  // The two runs are kept apart by maps of their own: the audio writes no
  // .qmd, no mdm_cache and no _files, so there is nothing of the document
  // export's for it to walk into.
  const bin = path.join(h.tmp, "bin");
  fs.mkdirSync(bin, { recursive: true });
  const quarto = path.join(bin, "quarto");
  fs.writeFileSync(
    quarto,
    "#!/bin/sh\n" + SLEEP + " 1\necho \"$@\" > \"" + h.tmp + "/args.txt\"\nexit 0\n"
  );
  fs.chmodSync(quarto, 0o755);
  const restore = usePath(bin);

  const rendering = h.receive({ type: "export", to: "html" });
  await h.receive(audioStart("run-1", "midi", 1, 1));
  await h.receive(audioFile("run-1", 1, "The Kesh", midiFile()));
  await h.receive({ type: "exportAudio", step: "done", id: "run-1" });
  // Written while Quarto is still running, and not after it.
  assert.ok(fs.existsSync(path.join(h.tmp, "doc 1 - The Kesh.mid")));
  assert.ok(!fs.existsSync(path.join(h.tmp, "args.txt")), "Quarto had already finished");
  await rendering;
  await settle();
  restore();

  const said = vscode._state.infoMessages.map((m) => m.message).sort();
  assert.deepEqual(said, ["MDM: exported doc 1 - The Kesh.mid", "MDM: exported doc.html"]);
  assert.equal(vscode._state.progressTitles.length, 2);
  assert.deepEqual(vscode._state.errorMessages, []);
  audioDone(h);
});

test("a document that is not saved is told where the audio would go", async () => {
  const h = boot("Body\n", {}, null, "untitled:Untitled-1");
  // The folder of a document that is nowhere is the folder the editor happens
  // to be running in, so that is where a file would land. The whole folder is
  // read rather than one name: what the name would be depends on what
  // uri.fsPath answers for a scheme that is not file, which is the mock's
  // business and not the decision under test.
  const before = fs.readdirSync(process.cwd());

  await h.receive(audioStart("run-1", "midi", 1, 1));
  await h.receive(audioFile("run-1", 1, "The Kesh", midiFile()));
  await settle();

  assert.equal(vscode._state.infoMessages.length, 1);
  assert.equal(
    vscode._state.infoMessages[0].message,
    "MDM: save Untitled-1 first. The audio files are written in the folder the document is saved in."
  );
  assert.deepEqual(audioAnswers(h), [{ type: "exportAudio", id: "run-1", ok: false }]);
  assert.equal(vscode._state.progressTitles.length, 0);
  assert.deepEqual(
    fs.readdirSync(process.cwd()).filter((n) => before.indexOf(n) === -1),
    [],
    "a file was written beside a document that is nowhere"
  );
  h.dispose();
});

test("a score that was skipped names the cause and the fix, and no title can carry a command", async () => {
  const h = audioBoot();
  vscode._state.warningChoices = { "asks for an instrument": "Open folder" };

  await h.receive(audioStart("run-1", "wav", 6, 6));
  await h.receive(audioFile("run-1", 1, "The Kesh", wavFile(40)));
  await h.receive({
    type: "exportAudio", step: "skip", id: "run-1", number: 2,
    // A notification renders [text](command:...) as a link VS Code will run,
    // and a T: line reaches the host exactly as it was typed.
    title: "[x](command:workbench.action.terminal.new)",
    reason: "instrument", program: 40, detail: "abcjs asked for violin",
  });
  await h.receive({ type: "exportAudio", step: "skip", id: "run-1", number: 3, title: "Air", reason: "range", pitch: 110 });
  await h.receive({ type: "exportAudio", step: "skip", id: "run-1", number: 4, title: null, reason: "empty" });
  await h.receive({ type: "exportAudio", step: "skip", id: "run-1", number: 5, title: "Gigue", reason: "unsupported" });
  // A reason nobody offers is read as the one that sends the reader to the
  // log, rather than being repeated into a notification.
  await h.receive({ type: "exportAudio", step: "skip", id: "run-1", number: 6, title: "Jig", reason: "</b>boom", detail: "TypeError: x" });
  await h.receive({ type: "exportAudio", step: "done", id: "run-1" });
  await settle();

  assert.equal(vscode._state.warningMessages.length, 1);
  const warning = vscode._state.warningMessages[0];
  assert.equal(
    warning.message,
    "MDM: score 2 ([x](command workbench.action.terminal.new)) asks for an " +
      "instrument the editor does not have (violin). Only the piano comes " +
      "with it: export that score as MIDI, or take its %%MIDI program line " +
      "out. score 3 (Air) has a note above C8, the top key of the piano the " +
      "editor carries. Move it down an octave, or export that score as MIDI. " +
      "score 4 has no notes to play. score 5 (Gigue) could not be sounded: " +
      "this window has no audio. Run Developer: Reload Window and export " +
      "again. score 6 (Jig) could not be rendered. The log says what went " +
      "wrong. The other score was written as WAV beside doc.mdm."
  );
  assert.deepEqual(warning.buttons, ["Open folder", "Show log"]);
  assert.deepEqual(vscode._state.openedExternal, ["file://" + h.tmp]);
  assert.deepEqual(vscode._state.infoMessages, [], "a run with a skip in it also said it went well");
  // Nothing the webview sent reaches a notification as something VS Code
  // would run: the colon that spells a scheme is taken out of a title.
  vscode._state.warningMessages
    .concat(vscode._state.infoMessages, vscode._state.errorMessages)
    .forEach((m) => assert.doesNotMatch(m.message, /\]\(command:/));
  assert.deepEqual(audioFiles(h), ["doc 1 - The Kesh.wav"]);
  assert.deepEqual(vscode._state.progressReports, [
    { message: "1 of 6" }, { message: "2 of 6" }, { message: "3 of 6" },
    { message: "4 of 6" }, { message: "5 of 6" }, { message: "6 of 6" },
  ]);
  const log = exportLog().lines;
  assert.equal(log[2], "  score 2 skipped (instrument): abcjs asked for violin");
  assert.equal(log[3], "  score 3 skipped (range)");
  assert.equal(log[6], "  score 6 skipped (failed): TypeError: x");
  assert.equal(log[7], "  done: 1 written, 5 skipped, of 6.");
  audioDone(h);
});

test("a document with no score is told what a score is", async () => {
  const h = audioBoot();

  await h.receive(audioStart("run-1", "midi", 0, 0));
  await settle();

  assert.deepEqual(vscode._state.infoMessages.map((m) => m.message), [
    "MDM: doc.mdm has no score to export as audio. A score is a block fenced as ```abc.",
  ]);
  assert.deepEqual(audioAnswers(h), [{ type: "exportAudio", id: "run-1", ok: false }]);
  // No notification for a run that has nothing to do: one that came up and
  // went again would be the only sign of a button that did nothing.
  assert.equal(vscode._state.progressTitles.length, 0);
  assert.deepEqual(audioFiles(h), []);
  audioDone(h);
});

test("a document the editor has not finished reading is asked for again, not called empty", async () => {
  const h = audioBoot();

  // `unread` is the editor saying its count is not the document's: the parser
  // had not reached the end when the button was pressed (documentScores in
  // main.js answers null there). A document with no score at all sends the
  // same zeroes without it, and hears something else.
  await h.receive(Object.assign(audioStart("run-1", "wav", 0, 0), { unread: true }));
  await settle();

  assert.deepEqual(vscode._state.infoMessages.map((m) => m.message), [
    "MDM: doc.mdm is still being read. Try the export again in a moment.",
  ]);
  assert.deepEqual(audioAnswers(h), [{ type: "exportAudio", id: "run-1", ok: false }]);
  assert.equal(vscode._state.progressTitles.length, 0);
  assert.deepEqual(audioFiles(h), []);
  audioDone(h);
});

test("a score that is no longer where it was is not read as a document without scores", async () => {
  const h = audioBoot();

  // What a rail press leaves when the score it belonged to has moved or gone:
  // the document has its scores, and this run has no file to write.
  await h.receive(audioStart("run-1", "midi", 30, 0));
  await settle();

  assert.deepEqual(vscode._state.infoMessages.map((m) => m.message), [
    "MDM: that score is not where it was in doc.mdm. Press its button again.",
  ]);
  assert.deepEqual(audioAnswers(h), [{ type: "exportAudio", id: "run-1", ok: false }]);
  assert.deepEqual(audioFiles(h), []);
  audioDone(h);
});

test("the run and its notification end on done, on cancel, on a reload, on a close and on a throw", async () => {
  const h = audioBoot();
  let ended = 0;
  // Every ending is the same test: the run is over, the notification is down,
  // and the lock is free, which is the next run being let in rather than
  // turned away as the second of its document.
  const endsWith = async (id, how) => {
    await h.receive(audioStart(id, "midi", 1, 1));
    assert.equal(audioAnswers(h)[audioAnswers(h).length - 1].ok, true, id + " was turned away");
    await how(id);
    await settle();
    ended++;
    assert.equal(vscode._state.progressEnded, ended, id + " left its notification turning");
  };

  await endsWith("run-1", (id) => h.receive({ type: "exportAudio", step: "done", id: id }));
  await endsWith("run-2", () => {
    // The X of the notification. The webview is told so that it stops
    // rendering what it was about to send.
    vscode._state.progressRuns[1].cancel();
    assert.deepEqual(h.posted[h.posted.length - 1], {
      type: "exportAudio", id: "run-2", cancel: true,
    });
  });
  // The page was built again and the run belonged to the one before it.
  await endsWith("run-3", () => h.receive({ type: "ready" }));
  await endsWith("run-4", () => {
    h.dispose();
    return Promise.resolve();
  });
  await endsWith("run-5", (id) => {
    // Anything at all throwing inside the step, which a field of the message
    // that is a getter is enough for.
    const msg = audioFile(id, 1, null, midiFile());
    Object.defineProperty(msg, "title", { get() { throw new Error("boom"); } });
    return h.receive(msg);
  });
  assert.match(
    vscode._state.errorMessages[0].message,
    /^MDM: the audio of doc\.mdm could not be written\./
  );
  assert.equal(audioAnswers(h)[audioAnswers(h).length - 1].ok, false);
  // The lock is free after all five: a sixth run is let in.
  await h.receive(audioStart("run-6", "midi", 1, 1));
  assert.equal(audioAnswers(h)[audioAnswers(h).length - 1].ok, true);
  assert.deepEqual(
    vscode._state.infoMessages.map((m) => m.message),
    [],
    "an ending that is not done told the reader it went well"
  );
  audioDone(h);
});

test("a write that fails says what to do about it and leaves no half-written file", async () => {
  const h = audioBoot();
  // Windows answers EBUSY when something else holds the file open, which is
  // the case this message is for and the one that cannot be built on Linux:
  // the rename is made to fail with the code the system would give.
  const rename = fs.renameSync;
  fs.renameSync = function () {
    const e = new Error("EBUSY: resource busy or locked");
    e.code = "EBUSY";
    throw e;
  };
  try {
    await h.receive(audioStart("run-1", "midi", 1, 1));
    await h.receive(audioFile("run-1", 1, "The Kesh", midiFile()));
    await settle();
  } finally {
    fs.renameSync = rename;
  }

  assert.equal(vscode._state.errorMessages.length, 1);
  assert.equal(
    vscode._state.errorMessages[0].message,
    "MDM: the audio of doc.mdm could not be written. Close doc 1 - The Kesh.mid " +
      "in the program that has it open, and export again."
  );
  assert.deepEqual(vscode._state.errorMessages[0].buttons, ["Show log"]);
  // The file is written under a name of its own and moved into place, so a
  // reader watching the folder never finds a half-written .mid there.
  assert.deepEqual(audioFiles(h), []);
  assert.equal(audioAnswers(h)[1].ok, false, "the webview was left rendering the rest");
  assert.equal(vscode._state.progressEnded, 1);
  assert.match(exportLog().lines.join("\n"), /Writing .*doc 1 - The Kesh\.mid failed: EBUSY/);
  audioDone(h);
});

test("a document whose own name is not a plain name is not written beside", async () => {
  // Legal on Linux, and read by the Windows rules as the drive a: and a file b
  // on it, so the name the audio would be written under is not a name at all
  // on one of the two systems. The guard under audioFileName is what catches
  // that, and it says what is wrong with the document rather than sending the
  // reader to shorten a name that is already short.
  const h = audioBoot("a:b.mdm");

  await h.receive(audioStart("run-1", "midi", 1, 1));
  await h.receive(audioFile("run-1", 1, "The Kesh", midiFile()));
  await settle();

  assert.deepEqual(audioFiles(h), []);
  assert.equal(vscode._state.errorMessages.length, 1);
  assert.equal(
    vscode._state.errorMessages[0].message,
    "MDM: the audio of a:b.mdm could not be written. The name of the " +
      "document cannot be made part of a file name beside it. Rename it and " +
      "export again."
  );
  audioDone(h);
});

test("a folder the audio cannot write to names the folder", {
  // Root writes into a read-only folder all the same, so the case cannot be
  // built there.
  skip: typeof process.getuid === "function" && process.getuid() === 0
    ? "runs as root"
    : false,
}, async () => {
  const h = audioBoot();
  fs.chmodSync(h.tmp, 0o555);

  await h.receive(audioStart("run-1", "midi", 1, 1));
  await h.receive(audioFile("run-1", 1, "The Kesh", midiFile()));
  await settle();
  fs.chmodSync(h.tmp, 0o755);

  assert.equal(vscode._state.errorMessages.length, 1);
  assert.equal(
    vscode._state.errorMessages[0].message,
    "MDM: the audio of doc.mdm could not be written. The folder " + h.tmp +
      " cannot be written to. Save the document in a folder this computer can " +
      "write to, and export again."
  );
  assert.deepEqual(audioFiles(h), []);
  audioDone(h);
});

test("the page loads the audio module before the editor that calls it", () => {
  const h = boot("Body\n");
  const audio = h.html.indexOf("/mdm-audio.js");
  const main = h.html.indexOf("/main.js");
  assert.ok(audio !== -1, "mdm-audio.js is not on the page");
  assert.ok(main !== -1);
  assert.ok(audio < main, "main.js runs before the module it exports the audio with");
});

// The score mode moves bars from line to line with media/mdm-bars.js
// (score-bars.test.js), which main.js reads off window.MDM_BARS.
test("the page loads the module that moves bars before the editor that calls it", () => {
  const h = boot("Body\n");
  const bars = h.html.indexOf("/mdm-bars.js");
  const main = h.html.indexOf("/main.js");
  assert.ok(bars !== -1, "mdm-bars.js is not on the page");
  assert.ok(bars < main, "main.js runs before the module it moves bars with");
});

// The playing cursor walks the turns of a repeat with media/mdm-repeats.js
// (repeats.test.js), which main.js reads off window.MDM_REPEATS for every
// score it engraves. Missing, abcjs's own walk times the cursor, and a score
// with an ending for turns 1 and 3 is lit in other bars than it sounds.
test("the page loads the walk of the repeats before the editor that engraves with it", () => {
  const h = boot("Body\n");
  const repeats = h.html.indexOf("/mdm-repeats.js");
  const main = h.html.indexOf("/main.js");
  assert.ok(repeats !== -1, "mdm-repeats.js is not on the page");
  assert.ok(repeats < main, "main.js runs before the module it times the cursor with");
});

// media/mdm-rows.js is what main.js gives a score before abcjs draws it
// (score-rows.test.js): a bar short in one voice filled, and the rows ended
// together. mdm-bars.js takes the first of the two from it as it loads, so
// it goes before both; missing, the panel comes up with no score editing.
test("the page loads the rows of a score before the module and the editor that use them", () => {
  const h = boot("Body\n");
  const rows = h.html.indexOf("/mdm-rows.js");
  const bars = h.html.indexOf("/mdm-bars.js");
  const main = h.html.indexOf("/main.js");
  assert.ok(rows !== -1, "mdm-rows.js is not on the page");
  assert.ok(rows < bars, "mdm-bars.js runs before the module it takes evenBars from");
  assert.ok(rows < main, "main.js runs before the module it ends the rows with");
});

// ---------- A link followed from the editor ----------

// Ctrl+click on a link in the editor posts its destination, and the host
// opens it the way VS Code's own Markdown editor does: an address outside,
// a file in VS Code (G083). What it opens is read off the document's own
// text, so a href without a name opens nothing.

test("a link followed from the editor opens an address outside and a file in VS Code", async () => {
  const h = boot(DOC, {});
  await h.receive({ type: "ready" });
  await h.receive({ type: "openLink", href: "https://abcnotation.com/wiki/abc:standard" });
  await h.receive({ type: "openLink", href: "www.example.org/page" });
  await h.receive({ type: "openLink", href: "mailto:someone@example.org" });
  assert.deepEqual(vscode._state.openedExternal, [
    "https://abcnotation.com/wiki/abc:standard",
    "https://www.example.org/page",
    "mailto:someone@example.org",
  ]);
  // A path beside the document, its fragment dropped and its escapes
  // undone, and a file: address, both opened in VS Code.
  await h.receive({ type: "openLink", href: "scores/tune.mdm#intro" });
  await h.receive({ type: "openLink", href: "img/brass%20band.png" });
  await h.receive({ type: "openLink", href: "file:///elsewhere/other.mdm" });
  const dir = path.dirname(h.document.uri.fsPath);
  assert.deepEqual(
    vscode._state.executed.map((e) => [e.command, e.args[0].toString()]),
    [
      ["vscode.open", "file://" + path.join(dir, "scores", "tune.mdm")],
      ["vscode.open", "file://" + path.join(dir, "img", "brass band.png")],
      ["vscode.open", "file:///elsewhere/other.mdm"],
    ]
  );
  // Nothing without a name.
  await h.receive({ type: "openLink", href: "  " });
  await h.receive({ type: "openLink" });
  assert.equal(vscode._state.executed.length, 3);
  assert.equal(vscode._state.openedExternal.length, 3);
});

// ---------- A picture pasted or dropped, as a file beside the document ----------
//
// The bytes come from the webview (pastePictures in media/main.js); what is
// checked here is what the host does with them, which is everything that
// touches the disk: the folder, the name, the answer, and what is said when
// nothing can be written.

// The eight bytes every PNG begins with, and a body the test can find again.
function pngFile(tail) {
  const head = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return new Uint8Array(Buffer.concat([head, Buffer.from(tail || "IHDR", "latin1")]));
}

function picturePaste(id, name, mime, bytes) {
  return { type: "pasteImage", id: id, name: name, mime: mime, bytes: bytes };
}

function pictureAnswers(h) {
  return h.posted.filter((m) => m.type === "pasteImage");
}

test("a pasted picture is written beside the document, in a folder named after it, and never over one there", async () => {
  const h = audioBoot();
  const first = pngFile("one");
  const second = pngFile("two");
  await h.receive(picturePaste("picture-1", "image.png", "image/png", first));
  await h.receive(picturePaste("picture-2", "image.png", "image/png", second));
  // A drop keeps the file's own name, its folder and its extension off; the
  // kind decides the extension and a space is escaped in the path written.
  await h.receive(picturePaste("picture-3", "C:\\shots\\brass band.jpeg", "image/jpeg", new Uint8Array(Buffer.from("\xff\xd8\xffJFIF", "latin1"))));
  await settle();

  const dir = path.join(h.tmp, "doc-images");
  assert.deepEqual(fs.readdirSync(dir).sort(), ["brass band.jpg", "image-2.png", "image.png"]);
  assert.deepEqual(new Uint8Array(fs.readFileSync(path.join(dir, "image.png"))), first);
  assert.deepEqual(new Uint8Array(fs.readFileSync(path.join(dir, "image-2.png"))), second, "the first picture was written over");
  assert.deepEqual(pictureAnswers(h), [
    { type: "pasteImage", id: "picture-1", ok: true, path: "doc-images/image.png" },
    { type: "pasteImage", id: "picture-2", ok: true, path: "doc-images/image-2.png" },
    { type: "pasteImage", id: "picture-3", ok: true, path: "doc-images/brass%20band.jpg" },
  ]);
  // Nothing is saved, started or announced: the path in the text is the
  // whole of the news.
  assert.deepEqual(vscode._state.savedUris, []);
  assert.deepEqual(vscode._state.infoMessages, []);
  assert.deepEqual(vscode._state.warningMessages, []);
  assert.deepEqual(vscode._state.errorMessages, []);
  const lines = exportLog().lines;
  assert.equal(lines[0], "wrote " + path.join(dir, "image.png") + " (" + first.length + " bytes), pasted into doc.mdm");
  audioDone(h);
});

test("the folder of the pictures follows the document's name, escaped in the path written", async () => {
  const h = audioBoot("my song (draft).mdm");
  await h.receive(picturePaste("picture-1", "image.png", "image/png", pngFile()));
  await settle();
  assert.ok(fs.existsSync(path.join(h.tmp, "my song (draft)-images", "image.png")));
  assert.deepEqual(pictureAnswers(h), [
    { type: "pasteImage", id: "picture-1", ok: true, path: "my%20song%20%28draft%29-images/image.png" },
  ]);
  audioDone(h);
});

test("a picture's name is made plain, and a name with nothing left is image", async () => {
  const h = audioBoot();
  await h.receive(picturePaste("picture-1", "../../etc/passwd.png", "image/png", pngFile()));
  await h.receive(picturePaste("picture-2", "..", "image/png", pngFile()));
  await h.receive(picturePaste("picture-3", "con.png", "image/png", pngFile()));
  await h.receive(picturePaste("picture-4", 'a<b>:"c|d?e*f\n.png', "image/png", pngFile()));
  await h.receive(picturePaste("picture-5", "x".repeat(300) + ".png", "image/png", pngFile()));
  await settle();
  const dir = path.join(h.tmp, "doc-images");
  assert.deepEqual(fs.readdirSync(dir).sort(), ["abcdef.png", "image-2.png", "image.png", "passwd.png", "x".repeat(64) + ".png"].sort());
  assert.deepEqual(fs.readdirSync(h.tmp).sort(), ["doc-images", "doc.mdm"], "a name climbed out of the folder");
  audioDone(h);
});

test("a document that is not saved is told where a picture would go", async () => {
  const h = boot("Body\n", {}, null, "untitled:Untitled-1");
  const before = fs.readdirSync(process.cwd());
  await h.receive(picturePaste("picture-1", "image.png", "image/png", pngFile()));
  await settle();
  assert.equal(vscode._state.infoMessages.length, 1);
  assert.equal(
    vscode._state.infoMessages[0].message,
    "MDM: save Untitled-1 first. A pasted picture is written in the folder the document is saved in."
  );
  assert.deepEqual(pictureAnswers(h), [{ type: "pasteImage", id: "picture-1", ok: false, path: null }]);
  assert.deepEqual(
    fs.readdirSync(process.cwd()).filter((n) => before.indexOf(n) === -1),
    [],
    "a file was written where the editor happens to run"
  );
  h.dispose();
});

test("bytes that are not the picture the kind says, and a message out of shape, write nothing", async () => {
  const h = audioBoot();
  // A JPEG sent as a PNG, and an empty file.
  await h.receive(picturePaste("picture-1", "image.png", "image/png", new Uint8Array(Buffer.from("\xff\xd8\xffJFIF", "latin1"))));
  await h.receive(picturePaste("picture-2", "image.png", "image/png", new Uint8Array(0)));
  // The shape: no id, a kind the editor does not send, bytes that are not
  // bytes. Dropped in silence, as the audio's steps drop theirs.
  await h.receive({ type: "pasteImage", name: "image.png", mime: "image/png", bytes: pngFile() });
  await h.receive(picturePaste("picture-4", "image.tiff", "image/tiff", pngFile()));
  await h.receive(picturePaste("picture-5", "image.png", "image/png", Array.from(pngFile())));
  await h.receive(picturePaste("picture-6", "image.png", "image/png", "\x89PNG\r\n\x1a\n"));
  await settle();
  assert.ok(!fs.existsSync(path.join(h.tmp, "doc-images")), "a folder was made for nothing");
  assert.deepEqual(pictureAnswers(h), [
    { type: "pasteImage", id: "picture-1", ok: false, path: null },
    { type: "pasteImage", id: "picture-2", ok: false, path: null },
  ]);
  assert.equal(vscode._state.warningMessages.length, 2);
  assert.match(vscode._state.warningMessages[0].message, /^MDM: what was pasted into doc\.mdm is not a picture the editor writes/);
  assert.deepEqual(vscode._state.errorMessages, []);
  audioDone(h);
});

test("each kind is checked by its own signature", async () => {
  const h = audioBoot();
  const kinds = [
    ["image/gif", "gif", "GIF89a...."],
    ["image/webp", "webp", "RIFF\x00\x00\x00\x00WEBPVP8 "],
    ["image/bmp", "bmp", "BM\x00\x00"],
    ["image/svg+xml", "svg", "<!-- a comment -->\n<svg xmlns='http://www.w3.org/2000/svg'></svg>"],
  ];
  for (let i = 0; i < kinds.length; i++) {
    await h.receive(picturePaste("picture-" + i, "pic", kinds[i][0], new Uint8Array(Buffer.from(kinds[i][2], "latin1"))));
  }
  await h.receive(picturePaste("picture-x", "pic", "image/svg+xml", new Uint8Array(Buffer.from("just words", "latin1"))));
  await settle();
  assert.deepEqual(fs.readdirSync(path.join(h.tmp, "doc-images")).sort(), ["pic.bmp", "pic.gif", "pic.svg", "pic.webp"]);
  assert.deepEqual(pictureAnswers(h).map((a) => a.path), ["doc-images/pic.gif", "doc-images/pic.webp", "doc-images/pic.bmp", "doc-images/pic.svg", null]);
  audioDone(h);
});

test("a folder the picture cannot be written to names the folder", {
  skip: process.platform === "win32" || process.getuid() === 0 ? "needs a folder root cannot write to" : false,
}, async () => {
  const h = audioBoot();
  fs.chmodSync(h.tmp, 0o500);
  try {
    await h.receive(picturePaste("picture-1", "image.png", "image/png", pngFile()));
    await settle();
  } finally {
    fs.chmodSync(h.tmp, 0o700);
  }
  assert.deepEqual(pictureAnswers(h), [{ type: "pasteImage", id: "picture-1", ok: false, path: null }]);
  assert.equal(vscode._state.errorMessages.length, 1);
  assert.equal(
    vscode._state.errorMessages[0].message,
    "MDM: the picture pasted into doc.mdm could not be written. The folder " +
      path.join(h.tmp, "doc-images") +
      " cannot be written to. Save the document in a folder this computer can write to, and paste again."
  );
  assert.deepEqual(vscode._state.errorMessages[0].buttons, ["Show log"]);
  assert.match(exportLog().lines[0], /^Writing a picture beside .* failed: /);
  audioDone(h);
});

// ---------- The pictures a document was given, taken back on a save without them ----------

test("a picture the document is saved without goes to the trash, and its folder once empty", async () => {
  const h = audioBoot();
  const uri = h.document.uri.toString();
  await h.receive(picturePaste("picture-1", "image.png", "image/png", pngFile("one")));
  await settle();
  const file = path.join(h.tmp, "doc-images", "image.png");
  assert.ok(fs.existsSync(file));
  // Written into the text and saved with it: kept.
  vscode._setText(uri, "Body\n\n![](doc-images/image.png)\n");
  await vscode._didSave(uri);
  assert.ok(fs.existsSync(file));
  assert.deepEqual(vscode._state.trashed, []);
  // Taken out of the text and not saved: the file stays, for an undo.
  vscode._setText(uri, "Body\n");
  assert.ok(fs.existsSync(file));
  // Saved without it: to the trash, and the folder, empty now, after it.
  await vscode._didSave(uri);
  assert.ok(!fs.existsSync(file), "the picture outlived the save");
  assert.ok(!fs.existsSync(path.join(h.tmp, "doc-images")), "the empty folder was left");
  assert.deepEqual(vscode._state.trashed, [{ path: file, options: { useTrash: true } }]);
  assert.ok(
    exportLog().lines.includes("moved " + file + " to the trash: doc.mdm was saved without it"),
    exportLog().lines.join("\n")
  );
  // Nothing is left to take: another save asks nothing of the trash.
  await vscode._didSave(uri);
  assert.equal(vscode._state.trashed.length, 1);
  audioDone(h);
});

test("the folder stays while it holds anything else, and a file the editor did not write is never touched", async () => {
  const h = audioBoot();
  const uri = h.document.uri.toString();
  await h.receive(picturePaste("picture-1", "image.png", "image/png", pngFile("one")));
  await h.receive(picturePaste("picture-2", "chart.png", "image/png", pngFile("two")));
  await settle();
  const dir = path.join(h.tmp, "doc-images");
  fs.writeFileSync(path.join(dir, "mine.png"), "the reader's own");
  vscode._setText(uri, "Body\n\n![](doc-images/chart.png)\n");
  await vscode._didSave(uri);
  assert.deepEqual(fs.readdirSync(dir).sort(), ["chart.png", "mine.png"]);
  vscode._setText(uri, "Body\n");
  await vscode._didSave(uri);
  assert.deepEqual(fs.readdirSync(dir), ["mine.png"], "a file the editor did not write went, or its folder");
  audioDone(h);
});

test("an undo after the save puts the picture back, folder and all, and it is the document's again", async () => {
  const h = audioBoot();
  const uri = h.document.uri.toString();
  const bytes = pngFile("kept for an undo");
  await h.receive(picturePaste("picture-1", "image.png", "image/png", bytes));
  await settle();
  const file = path.join(h.tmp, "doc-images", "image.png");
  vscode._setText(uri, "Body\n\n![](doc-images/image.png)\n");
  await vscode._didSave(uri);
  vscode._setText(uri, "Body\n");
  await vscode._didSave(uri);
  assert.ok(!fs.existsSync(file));
  // The undo: the link is in the text again, and the file beside it at once.
  vscode._setText(uri, "Body\n\n![](doc-images/image.png)\n");
  assert.deepEqual(new Uint8Array(fs.readFileSync(file)), bytes);
  assert.ok(exportLog().lines.includes("put back " + file + ": doc.mdm mentions it again"));
  // Saved without it once more, it goes once more.
  vscode._setText(uri, "Body\n");
  await vscode._didSave(uri);
  assert.ok(!fs.existsSync(file));
  assert.equal(vscode._state.trashed.length, 2);
  audioDone(h);
});

test("a picture the trash refuses stays, and the next save asks again", async () => {
  const h = audioBoot();
  const uri = h.document.uri.toString();
  await h.receive(picturePaste("picture-1", "image.png", "image/png", pngFile()));
  await settle();
  const file = path.join(h.tmp, "doc-images", "image.png");
  vscode._state.trashFails = ["image.png"];
  await vscode._didSave(uri);
  assert.ok(fs.existsSync(file), "a picture the trash refused was deleted");
  assert.ok(
    exportLog().lines.includes(file + " is no longer in doc.mdm but could not be moved to the trash (no trash here); it stays."),
    exportLog().lines.join("\n")
  );
  vscode._state.trashFails = [];
  await vscode._didSave(uri);
  assert.ok(!fs.existsSync(file));
  audioDone(h);
});

test("a picture named anywhere in the text is kept", async () => {
  const h = audioBoot();
  const uri = h.document.uri.toString();
  await h.receive(picturePaste("picture-1", "my pic.png", "image/png", pngFile()));
  await settle();
  const file = path.join(h.tmp, "doc-images", "my pic.png");
  const mentions = [
    "[fig]: doc-images/my%20pic.png\n",
    '<img src="doc-images/my pic.png">\n',
    "![](<doc-images/my pic.png>)\n",
    "![](other/my%20pic.png)\n",
    "The file is my pic.png.\n",
  ];
  for (const text of mentions) {
    vscode._setText(uri, text);
    await vscode._didSave(uri);
    assert.ok(fs.existsSync(file), "taken with the text " + JSON.stringify(text));
  }
  assert.deepEqual(vscode._state.trashed, []);
  audioDone(h);
});

test("the pictures a document was given outlive a restart of VS Code", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-pictures-"));
  const doc = path.join(tmp, "doc.mdm");
  fs.writeFileSync(doc, SOURCE);
  const memory = vscode._memento();
  const first = boot("Body\n", {}, null, "file://" + doc, memory);
  await first.receive(picturePaste("picture-1", "image.png", "image/png", pngFile()));
  await settle();
  first.dispose();
  // VS Code closed and opened again: a new extension host, the module loaded
  // afresh, with nothing in hand but what globalState kept. The rest of this
  // file goes on with the module it loaded at the top.
  const id = require.resolve("../vscode-mdm/extension.js");
  delete require.cache[id];
  const reborn = require(id);
  delete require.cache[id];
  vscode._reset();
  vscode._state.documents.set("file://" + doc, "Body\n");
  reborn.activate({ subscriptions: [], extensionUri: vscode.Uri.file("/ext"), globalState: memory });
  await vscode._didSave("file://" + doc);
  assert.ok(!fs.existsSync(path.join(tmp, "doc-images", "image.png")), "the restart forgot the picture");
  assert.ok(!fs.existsSync(path.join(tmp, "doc-images")));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("a path in the kept list that is not one the paste writes is never swept", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdm-pictures-"));
  const doc = path.join(tmp, "work", "doc.mdm");
  fs.mkdirSync(path.dirname(doc));
  fs.writeFileSync(doc, SOURCE);
  const uri = "file://" + doc;
  // A globalState edited by hand, or by anything else that can write it.
  const memory = vscode._memento();
  const bait = [
    "../outside.png",
    "doc-images/../../outside.png",
    "doc-images/..",
    "other/doc.png",
    "/etc/hostname",
    "doc-images/nested/deep.png",
  ];
  await memory.update("documentPictures", { [uri]: bait });
  fs.writeFileSync(path.join(tmp, "outside.png"), "not the editor's");
  fs.mkdirSync(path.join(tmp, "work", "other"));
  fs.writeFileSync(path.join(tmp, "work", "other", "doc.png"), "not the editor's");
  fs.mkdirSync(path.join(tmp, "work", "doc-images", "nested"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "work", "doc-images", "nested", "deep.png"), "not the editor's");
  const h = boot("Body\n", {}, null, uri, memory);
  await vscode._didSave(uri);
  assert.deepEqual(vscode._state.trashed, []);
  assert.ok(fs.existsSync(path.join(tmp, "outside.png")));
  assert.ok(fs.existsSync(path.join(tmp, "work", "other", "doc.png")));
  assert.ok(fs.existsSync(path.join(tmp, "work", "doc-images", "nested", "deep.png")));
  h.dispose();
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ---------- TEMPORARY: a document the start of VS Code left in the text editor ----------
//
// These go when the section of the same name in extension.js goes, which is
// when VS Code opens a file it is started on in the editor of its kind
// (https://github.com/microsoft/vscode/issues/325506; Pending 15 in
// README.md says how to tell). Until then they hold what was seen in VS Code
// 1.133.0 on 2026-10-02 and what the owner asked for that day: a document
// opened by a double click while VS Code is shut ends in the MDM editor, and
// one the reader reopened in the text editor stays there.

// VS Code started, with these tabs and with what this window kept: the
// extension activated on a workspaceState, and the look at the start run to
// its end. `memory` handed again is the same window started again, and
// `openWithFails` is what the mock's vscode.openWith does instead of opening.
async function startWindow(groups, memory, openWithFails) {
  vscode._reset();
  vscode._state.tabGroups = groups;
  vscode._state.openWithFails = openWithFails || null;
  const workspaceState = memory || vscode._memento();
  const written = [];
  const update = workspaceState.update.bind(workspaceState);
  workspaceState.update = (key, value) => {
    written.push({ key, value });
    return update(key, value);
  };
  const context = {
    subscriptions: [],
    extensionUri: vscode.Uri.file("/ext"),
    globalState: vscode._memento(),
    workspaceState,
  };
  ext.activate(context);
  for (let i = 0; i < 20; i++) await settle();
  return { workspaceState, written, context };
}

const textTab = (file, more) => Object.assign({ input: { uri: vscode.Uri.file(file) } }, more);
const mdmTab = (file) => ({ input: { uri: vscode.Uri.file(file), viewType: "mdm.editor" } });
const reopened = () => vscode._state.executed.filter((e) => e.command === "vscode.openWith");
const keptAsText = (w) => w.workspaceState.get(ext.KEPT_AS_TEXT) || [];
// What a group shows, tab by tab: the file and the editor it is in.
const tabsOf = (group) => group.tabs.map((t) => t.input.uri.path + (t.input.viewType ? " in " + t.input.viewType : " as text"));

test("started as text: a document VS Code was started on is reopened in the MDM editor", async () => {
  const stray = textTab("/w/doc.mdm", { isActive: true });
  const group = { viewColumn: 1, isActive: true, tabs: [stray] };
  const w = await startWindow([group]);
  assert.equal(reopened().length, 1);
  const [uri, viewType, options] = reopened()[0].args;
  assert.equal(uri.toString(), "file:///w/doc.mdm");
  assert.equal(viewType, "mdm.editor");
  // In its own group, a tab to stay as the text tab was, and with the focus
  // the text tab had.
  assert.deepEqual(options, { viewColumn: 1, preview: false, preserveFocus: false });
  assert.deepEqual(vscode._state.closedTabs, [stray]);
  assert.deepEqual(tabsOf(group), ["/w/doc.mdm in mdm.editor"]);
  // The tab that was moved is never written down as one the reader chose,
  // not even for the moment both tabs are open.
  assert.deepEqual(w.written, []);
  assert.deepEqual(keptAsText(w), []);
});

test("started as text: only a text tab on an .mdm is moved", async () => {
  const doc = vscode.Uri.file("/w/doc.mdm");
  const tabs = [
    textTab("/w/notes.md"),
    textTab("/w/readme.mdm.txt"),
    mdmTab("/w/open.mdm"),
    { input: { uri: vscode.Uri.file("/w/book.mdm"), notebookType: "some-notebook" } },
    // A diff has two addresses and no `uri`; a terminal or the settings have
    // no input the extension can read at all.
    { input: { original: doc, modified: doc } },
    { input: undefined },
    // The ending is matched as VS Code matches `*.mdm`, whatever its capitals.
    textTab("/w/TUNE.MDM", { isActive: true }),
  ];
  const group = { viewColumn: 2, isActive: true, tabs };
  await startWindow([group]);
  assert.deepEqual(
    reopened().map((e) => e.args[0].toString()),
    ["file:///w/TUNE.MDM"]
  );
  assert.equal(reopened()[0].args[2].viewColumn, 2);
  assert.equal(vscode._state.closedTabs.length, 1);
  assert.equal(group.tabs.length, 7);
});

test("started as text: the tab shown is moved last, and only the tab with the focus takes it", async () => {
  // Three documents selected and opened at once: VS Code shows one of them
  // and the other two are tabs behind it. A second group shows a fourth, and
  // has not got the focus.
  const first = { viewColumn: 1, isActive: true, tabs: [textTab("/w/a.mdm", { isActive: true }), textTab("/w/b.mdm"), textTab("/w/c.mdm", { isPreview: true })] };
  const second = { viewColumn: 2, isActive: false, tabs: [textTab("/w/d.mdm", { isActive: true })] };
  await startWindow([first, second]);
  const calls = reopened().map((e) => [e.args[0].path, e.args[2]]);
  assert.deepEqual(calls.slice(0, 2), [
    ["/w/b.mdm", { viewColumn: 1, preview: false, preserveFocus: true }],
    ["/w/c.mdm", { viewColumn: 1, preview: true, preserveFocus: true }],
  ]);
  assert.deepEqual(calls.slice(2), [
    ["/w/a.mdm", { viewColumn: 1, preview: false, preserveFocus: false }],
    ["/w/d.mdm", { viewColumn: 2, preview: false, preserveFocus: true }],
  ]);
  assert.deepEqual(tabsOf(first), ["/w/b.mdm in mdm.editor", "/w/c.mdm in mdm.editor", "/w/a.mdm in mdm.editor"]);
  assert.deepEqual(tabsOf(second), ["/w/d.mdm in mdm.editor"]);
});

test("started as text: a document the reader reopened in the text editor stays there, across a restart", async () => {
  // A window running, the document in the MDM editor.
  const group = { viewColumn: 1, isActive: true, tabs: [mdmTab("/w/doc.mdm")] };
  const w = await startWindow([group]);
  assert.deepEqual(reopened(), []);
  // "Reopen Editor With... Text Editor": the same tab, now a text one.
  group.tabs = [textTab("/w/doc.mdm", { isActive: true })];
  vscode._changeTabs();
  await settle();
  assert.deepEqual(reopened(), [], "the reader's own text tab was taken back to the MDM editor");
  assert.deepEqual(keptAsText(w), ["file:///w/doc.mdm"]);
  // VS Code closed and opened again, the window restored with that tab.
  const restored = { viewColumn: 1, isActive: true, tabs: [textTab("/w/doc.mdm", { isActive: true })] };
  const again = await startWindow([restored], w.workspaceState);
  assert.deepEqual(reopened(), [], "a restart took the reader's text tab back to the MDM editor");
  assert.deepEqual(tabsOf(restored), ["/w/doc.mdm as text"]);
  assert.deepEqual(keptAsText(again), ["file:///w/doc.mdm"]);
  // Beside it, at that same start, a document VS Code was started on: that
  // one is moved and the reader's is not.
  const both = { viewColumn: 1, isActive: true, tabs: [textTab("/w/doc.mdm"), textTab("/w/other.mdm", { isActive: true })] };
  const third = await startWindow([both], w.workspaceState);
  assert.deepEqual(
    reopened().map((e) => e.args[0].path),
    ["/w/other.mdm"]
  );
  assert.deepEqual(tabsOf(both), ["/w/doc.mdm as text", "/w/other.mdm in mdm.editor"]);
  assert.deepEqual(keptAsText(third), ["file:///w/doc.mdm"]);
});

test("started as text: a text tab closed, or reopened in the MDM editor, is no longer the reader's", async () => {
  const group = { viewColumn: 1, isActive: true, tabs: [mdmTab("/w/a.mdm"), mdmTab("/w/b.mdm")] };
  const w = await startWindow([group]);
  group.tabs = [textTab("/w/a.mdm"), textTab("/w/b.mdm")];
  vscode._changeTabs();
  await settle();
  assert.deepEqual(keptAsText(w), ["file:///w/a.mdm", "file:///w/b.mdm"]);
  // One closed, the other sent back to the MDM editor by the reader.
  group.tabs = [mdmTab("/w/b.mdm")];
  vscode._changeTabs();
  await settle();
  assert.deepEqual(keptAsText(w), []);
  // So a later start that finds either of them as text was VS Code's doing.
  const cold = { viewColumn: 1, isActive: true, tabs: [textTab("/w/a.mdm", { isActive: true })] };
  await startWindow([cold], w.workspaceState);
  assert.deepEqual(tabsOf(cold), ["/w/a.mdm in mdm.editor"]);
  // A change of the tabs that leaves the text ones as they were writes nothing.
  const quiet = { viewColumn: 1, isActive: true, tabs: [mdmTab("/w/a.mdm")] };
  const q = await startWindow([quiet]);
  quiet.tabs.push(textTab("/w/notes.md"));
  vscode._changeTabs();
  await settle();
  assert.deepEqual(q.written, []);
});

test("started as text: a tab with unsaved changes is left where it is", async () => {
  // Closing it would ask the reader about the changes, at a start they did
  // nothing to cause.
  const dirty = textTab("/w/doc.mdm", { isActive: true, isDirty: true });
  const group = { viewColumn: 1, isActive: true, tabs: [dirty] };
  await startWindow([group]);
  assert.deepEqual(reopened(), []);
  assert.deepEqual(vscode._state.closedTabs, []);
  assert.deepEqual(tabsOf(group), ["/w/doc.mdm as text"]);
});

test("started as text: the text tab is closed only once the MDM editor has the document", async () => {
  // The command fails: the document stays where VS Code had put it, and the
  // log says so.
  const group = { viewColumn: 1, isActive: true, tabs: [textTab("/w/doc.mdm", { isActive: true })] };
  await startWindow([group], null, "throw");
  assert.equal(reopened().length, 1);
  assert.deepEqual(vscode._state.closedTabs, []);
  assert.deepEqual(tabsOf(group), ["/w/doc.mdm as text"]);
  assert.match(exportLog().lines.join("\n"), /Could not reopen file:\/\/\/w\/doc\.mdm in the MDM editor: no such editor/);
  assert.deepEqual(vscode._state.errorMessages, []);
  // The command comes back and no tab of the MDM editor is there.
  const silent = { viewColumn: 1, isActive: true, tabs: [textTab("/w/doc.mdm", { isActive: true })] };
  await startWindow([silent], null, "nothing");
  assert.equal(reopened().length, 1);
  assert.deepEqual(vscode._state.closedTabs, []);
  assert.deepEqual(tabsOf(silent), ["/w/doc.mdm as text"]);
});

test("started as text: what the window kept is read as a list or as nothing", async () => {
  // A workspaceState written by hand, or by anything else that can write it.
  for (const bad of ["file:///w/doc.mdm", { "file:///w/doc.mdm": true }, 7, null]) {
    const memory = vscode._memento();
    await memory.update(ext.KEPT_AS_TEXT, bad);
    const group = { viewColumn: 1, isActive: true, tabs: [textTab("/w/doc.mdm", { isActive: true })] };
    await startWindow([group], memory);
    assert.deepEqual(tabsOf(group), ["/w/doc.mdm in mdm.editor"], "kept as " + JSON.stringify(bad));
  }
});

test("started as text: an extension handed no workspaceState starts all the same", async () => {
  vscode._reset();
  vscode._state.tabGroups = [{ viewColumn: 1, isActive: true, tabs: [textTab("/w/doc.mdm", { isActive: true })] }];
  ext.activate({ subscriptions: [], extensionUri: vscode.Uri.file("/ext"), globalState: vscode._memento() });
  for (let i = 0; i < 20; i++) await settle();
  assert.deepEqual(reopened(), []);
  assert.equal(vscode._state.registeredProviders.length, 1);
});

test("started as text: the extension is woken at the start of the window, early and always", () => {
  // With no activation event of its own the extension is loaded only when
  // an MDM editor opens, and at a start that opened the document as text
  // none does. Both events are needed (seen in the logs of VS Code 1.133.0):
  // 'onLanguage:markdown' comes as soon as the extension host is up, since
  // an .mdm in the text editor is a Markdown document, and is what makes the
  // text editor give way quickly (on the owner's machine 'onStartupFinished'
  // came 2.0 and 2.4 s after it); 'onStartupFinished' has the extension
  // running in a window that started with no Markdown open, before the
  // reader can open an .mdm in the text editor there and have that tab
  // taken for a stray.
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "vscode-mdm", "package.json"), "utf8"));
  assert.deepEqual(manifest.activationEvents, ["onLanguage:markdown", "onStartupFinished"]);
});
