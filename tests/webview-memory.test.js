// The memory of word division, end to end: the editor in Chrome, the real
// extension.js in Node on the other end of the wire (the harness's __toHost
// hook, through open({ toHost })), and VS Code's globalState under both.
//
// The rule, as the owner put it on 2026-09-11: a reader keeps documents in
// several languages, so the division is the one button of the bar each
// document remembers of its own, and every other button is the editor's and
// shared by all of them. So: a file left dividing comes back dividing, the
// file beside it does not start dividing however its header reads, and a
// look pressed in one shows in the other. The host's half on its own is in
// extension-host.test.js.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");
const { open, skip, pressBar } = require("./webview/helpers.js");

// require("vscode") is the mock, as in extension-host.test.js.
const MOCK = path.join(__dirname, "mocks", "vscode.js");
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === "vscode") return MOCK;
  return origResolve.call(this, request, ...rest);
};
const vscode = require("vscode");
const ext = require("../vscode-mdm/extension.js");

// Two files of one shape: a header, a sentence to divide and a score. B names
// its language already, so that its lamp staying dark is B's own division
// speaking and not a header with nothing to divide by; A names none until the
// menu writes one.
const PROSE = "The representation extraordinarily internationalization continues.";
const A = ["---", "title: A", "---", "", PROSE, "", "```abc", "X:1", "K:C", "CDEF|", "```", ""].join("\n");
const B = ["---", "title: B", "lang: en", "---", "", PROSE, "", "```abc", "X:1", "K:C", "GABc|", "```", ""].join("\n");

// What the bar says was asked for, in the order the bar had its buttons in
// while every one of these was a button with a lamp. The outline's button
// says it with its lamp still. A switch that went into a menu says it with
// its tick: the three the editor opens with on, the roman, the justified
// text and the page following the playhead, are asked for when the tick is
// off, and the division of words when the tick of its menu is on a language.
// All of it is read with every menu shut.
const LAMPS = [
  "outline",
  "page-favorites",
  "mdm-match-substring",
  "mdm-text-font",
  "mdm-text-align",
  "mdm-hyphenation",
  "mdm-front-matter",
  "mdm-code",
  "mdm-code-wrap",
  "mdm-staff-lines",
  "mdm-follow",
];

// In the page: the names of LAMPS that are asked for.
const ASKED = (names) => {
  const el = (n) => document.querySelector('#app .mdm-toolbar button[data-type="' + n + '"]');
  const ticked = (n) => {
    if (!el(n)) throw new Error(n + " is not a row of the bar");
    return !!el(n).querySelector(".mdm-swatch__tick");
  };
  const says = {
    "mdm-match-substring": () => ticked("mdm-match-substring"),
    "page-favorites": () => !ticked("page-favorites"),
    "mdm-text-font": () => !ticked("font-roman"),
    "mdm-text-align": () => !ticked("mdm-text-align"),
    "mdm-hyphenation": () =>
      Array.from(document.querySelectorAll('#app button[data-type^="mdm-hyphenation-"]')).some(
        (row) => row.getAttribute("data-type") !== "mdm-hyphenation-none" && row.querySelector(".mdm-swatch__tick")
      ),
    "mdm-front-matter": () => ticked("mdm-front-matter"),
    "mdm-code": () => ticked("mdm-code"),
    "mdm-code-wrap": () => ticked("mdm-code-wrap"),
    "mdm-staff-lines": () => ticked("mdm-staff-lines"),
    "mdm-follow": () => !ticked("mdm-follow"),
  };
  return names.filter((n) => (says[n] ? says[n]() : el(n).classList.contains("mdm-btn--on")));
};

const lit = (page) => page.evaluate("(" + ASKED + ")(" + JSON.stringify(LAMPS) + ")");

// The bar once it reads `want`, or as it is when ten seconds have not
// brought it there, so that a failure shows the bar it found.
async function lampsReach(page, want) {
  try {
    await page.waitForFunction(
      "JSON.stringify((" + ASKED + ")(" + JSON.stringify(LAMPS) + ")) === " + JSON.stringify(JSON.stringify(want)),
      { timeout: 10000 }
    );
  } catch (e) {
    // what it reads is the answer
  }
  return lit(page);
}

// What VS Code does after a write to settings.json and the mock does not: the
// configuration event that carries it to every open editor. A division needs
// none of it, since nothing is written there and the host answers that press
// itself, which is half of what this test is about.
function settingsChanged() {
  vscode._state.configurationListeners.forEach((l) =>
    l({ affectsConfiguration: (s) => s === "mdm" })
  );
}

// VS Code started on `globalState`: the extension activated, and the provider
// it registered for .mdm files.
function start(globalState) {
  ext.activate({ subscriptions: [], extensionUri: vscode.Uri.file("/ext"), globalState });
  const providers = vscode._state.registeredProviders;
  return providers[providers.length - 1].provider;
}

// A file opened in the editor: the host resolves the panel, the page comes up
// on the settings the host wrote into its HTML, and from then on every
// message crosses the wire both ways, the host answering the page's `ready`
// itself. Closing it is the tab closed: the panel's listeners go with it.
async function openFile(provider, uri) {
  let page = null;
  let receive = null;
  let dispose = null;
  const panel = {
    webview: {
      asWebviewUri: (u) => u,
      cspSource: "vscode-resource:",
      // Nothing waits on this, as nothing waits on it in VS Code: a message
      // posted to a page already closed is dropped rather than thrown.
      postMessage(msg) {
        if (!page) return Promise.resolve(false);
        return page.evaluate((m) => window.postMessage(m, "*"), msg).then(
          () => true,
          () => false
        );
      },
      onDidReceiveMessage(handler) {
        receive = handler;
      },
    },
    onDidDispose(handler) {
      dispose = handler;
    },
  };
  provider.resolveCustomTextEditor(vscode._makeDocument(uri), panel);
  const settings = JSON.parse(/window\.MDM_SETTINGS = (\{.*?\});/.exec(panel.webview.html)[1]);
  const h = await open({
    seed: { settings },
    scores: 1,
    toHost: (msg, p) => {
      page = p;
      return receive(msg);
    },
  });
  return {
    page: h.page,
    errors: h.errors,
    close: async () => {
      dispose();
      await h.close();
    },
  };
}

test("the division is each file's own, and the rest of the bar is the editor's", { skip }, async () => {
  vscode._reset();
  vscode._state.documents.set("file:///a.mdm", A);
  vscode._state.documents.set("file:///b.mdm", B);
  const globalState = vscode._memento();
  let provider = start(globalState);

  // A: the staff lines in ink, which is the editor's, and Spanish dividing
  // its words, which is A's own.
  const BOTH = ["mdm-hyphenation", "mdm-staff-lines"];
  let a = await openFile(provider, "file:///a.mdm");
  assert.deepEqual(await lit(a.page), [], "a file opened for the first time came up with a lamp lit");
  await pressBar(a.page, "mdm-staff-lines");
  await new Promise((r) => setTimeout(r, 200));
  settingsChanged();
  assert.deepEqual(await lampsReach(a.page, ["mdm-staff-lines"]), ["mdm-staff-lines"]);
  await pressBar(a.page, "mdm-hyphenation-es");
  assert.deepEqual(await lampsReach(a.page, BOTH), BOTH);
  assert.deepEqual(a.errors, []);
  await a.close();

  // B: the ink is there, since that one is the editor's; the division is not,
  // though B's header names a language of its own.
  let b = await openFile(provider, "file:///b.mdm");
  assert.deepEqual(
    await lampsReach(b.page, ["mdm-staff-lines"]),
    ["mdm-staff-lines"],
    "B took A's division, or did not take the editor's ink"
  );
  assert.equal(
    await b.page.evaluate(() => document.querySelectorAll("#app .mdm-hyphen").length),
    0,
    "B divided its words"
  );
  assert.deepEqual(b.errors, []);
  await b.close();

  // VS Code closed and opened again: a new activation on the same globalState.
  provider = start(globalState);
  a = await openFile(provider, "file:///a.mdm");
  assert.deepEqual(await lampsReach(a.page, BOTH), BOTH, "A did not come back dividing");
  assert.deepEqual(a.errors, []);
  await a.close();
  b = await openFile(provider, "file:///b.mdm");
  assert.deepEqual(
    await lampsReach(b.page, ["mdm-staff-lines"]),
    ["mdm-staff-lines"],
    "B came back on a division nobody chose in it"
  );
  assert.deepEqual(b.errors, []);
  await b.close();

  // The ink went to settings.json, as every look does, and the division
  // never did.
  assert.deepEqual(
    vscode._state.updates.map((u) => [u.key, u.value]),
    [["mdm.staffLines", "ink"]]
  );
});

// ---- A pasted picture, end to end ----
//
// The page pastes, the real host writes the file beside the document and
// answers, the page writes the link, and the save and the undo after it go
// through the host's own listeners (sweepPictures, restorePictures). The
// halves on their own are in webview-editing.test.js and
// extension-host.test.js; this is the wire between them.

const fsE2E = require("node:fs");
const osE2E = require("node:os");
const { setSelection: selectAt } = require("./webview/helpers.js");

// A file opened in the editor with the host on the wire, as openFile opens
// one, for a document with no score. The bytes of a message are rebuilt on
// the way over: puppeteer's bridge hands a Uint8Array across as an object
// keyed by index, where VS Code's structured clone keeps it the typed array
// it was (webview-audio-export.test.js rebuilds them the same way).
async function openWithBytes(provider, uri) {
  let page = null;
  let receive = null;
  let dispose = null;
  const panel = {
    webview: {
      asWebviewUri: (u) => u,
      cspSource: "vscode-resource:",
      postMessage(msg) {
        if (!page) return Promise.resolve(false);
        return page.evaluate((m) => window.postMessage(m, "*"), msg).then(
          () => true,
          () => false
        );
      },
      onDidReceiveMessage(handler) {
        receive = handler;
      },
    },
    onDidDispose(handler) {
      dispose = handler;
    },
  };
  provider.resolveCustomTextEditor(vscode._makeDocument(uri), panel);
  const settings = JSON.parse(/window\.MDM_SETTINGS = (\{.*?\});/.exec(panel.webview.html)[1]);
  const h = await open({
    seed: { settings },
    scores: 0,
    toHost: (msg, p) => {
      page = p;
      if (msg && msg.bytes && !(msg.bytes instanceof Uint8Array)) {
        const keys = Object.keys(msg.bytes);
        const bytes = new Uint8Array(keys.length);
        keys.forEach((k) => {
          bytes[Number(k)] = msg.bytes[k];
        });
        msg = Object.assign({}, msg, { bytes: bytes });
      }
      return receive(msg);
    },
  });
  return {
    page: h.page,
    errors: h.errors,
    close: async () => {
      dispose();
      await h.close();
    },
  };
}

// The host's copy of the text once it holds, or stops holding, `needle`.
async function hostText(uri, needle, present) {
  for (let i = 0; i < 100; i++) {
    const text = vscode._state.documents.get(uri) || "";
    if (text.includes(needle) === present) return text;
    await new Promise((r) => setTimeout(r, 100));
  }
  return vscode._state.documents.get(uri) || "";
}

test("a pasted picture is written beside the document, and a save without it takes it back", { skip }, async () => {
  const tmp = fsE2E.mkdtempSync(path.join(osE2E.tmpdir(), "mdm-picture-e2e-"));
  const doc = path.join(tmp, "notes.mdm");
  const uri = "file://" + doc;
  fsE2E.writeFileSync(doc, "Body.\n");
  vscode._reset();
  vscode._state.documents.set(uri, "Body.\n");
  const provider = start(vscode._memento());
  const h = await openWithBytes(provider, uri);
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7];
  await selectAt(h.page, 5);
  await h.page.evaluate((png) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(png)], "image.png", { type: "image/png" }));
    window.__mdm.view.contentDOM.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, png);
  const link = "![](notes-images/image.png)";
  const file = path.join(tmp, "notes-images", "image.png");
  assert.equal(await hostText(uri, link, true), "Body." + link + "\n");
  assert.deepEqual(Array.from(fsE2E.readFileSync(file)), png);
  // Saved with it: kept.
  await vscode._didSave(uri);
  assert.ok(fsE2E.existsSync(file));
  // Taken out in the page, the edit reaches the host, and the save takes the
  // file and its folder to the trash. Past the history's join delay first
  // (newGroupDelay, 500 ms): a deletion that close to the paste is one undo
  // event with it, and the undo below would take the picture out instead.
  await new Promise((r) => setTimeout(r, 600));
  await h.page.evaluate((link) => {
    const v = window.__mdm.view;
    const at = v.state.doc.toString().indexOf(link);
    v.dispatch({ changes: { from: at, to: at + link.length } });
  }, link);
  assert.equal(await hostText(uri, link, false), "Body.\n");
  await vscode._didSave(uri);
  assert.ok(!fsE2E.existsSync(file), "the picture outlived the save");
  assert.ok(!fsE2E.existsSync(path.join(tmp, "notes-images")), "its empty folder was left");
  assert.equal(vscode._state.trashed.length, 1);
  // Undone in the page: the link is back in the file, and the picture with it.
  await h.page.evaluate(() => window.__mdm.CM.undo(window.__mdm.view));
  assert.equal(await hostText(uri, link, true), "Body." + link + "\n");
  assert.deepEqual(Array.from(fsE2E.readFileSync(file)), png);
  assert.deepEqual(h.errors, []);
  await h.close();
  fsE2E.rmSync(tmp, { recursive: true, force: true });
});
