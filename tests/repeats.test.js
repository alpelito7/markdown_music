// The repeats as the playing cursor walks them (vscode-mdm/media/
// mdm-repeats.js): the order of the walk against the order abcjs's synth
// sounds the notes in, for every form of tests/repeat-forms.js, and the one
// file the editor and both render trees carry. Here in node, on the parsed
// tune, which is laid out as the engraved one is, voice by voice with every
// line in a row; webview-player.test.js holds the whole timing of an
// engraving, its moments and the line's walk, to its sound in the page.
// Run with: node --test tests/repeats.test.js

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { REPEAT_FORMS } = require("./repeat-forms.js");

const ROOT = path.join(__dirname, "..");
const MEDIA = path.join(ROOT, "vscode-mdm", "media");
const REPEATS = require(path.join(MEDIA, "mdm-repeats.js"));
const ABCJS = (function () {
  const code = fs.readFileSync(path.join(MEDIA, "vendor", "abcjs", "abcjs-basic-min.js"), "utf8");
  const module = { exports: {} };
  new Function("module", "exports", code)(module, module.exports);
  return module.exports;
})();

test("the walk of the repeats is one file in the editor and in both render trees", () => {
  const editor = fs.readFileSync(path.join(MEDIA, "mdm-repeats.js"));
  for (const tree of [["_extensions", "mdm"], ["vscode-mdm", "render", "mdm"]]) {
    const copy = fs.readFileSync(path.join(ROOT, ...tree, "resources", "mdm-repeats.js"));
    assert.ok(copy.equals(editor), "mdm-repeats.js drifted in " + tree.join("/"));
  }
});

// The voices of a parsed tune as makeVoicesArray lays out the engraved ones
// (the items playOrder reads: an element under `elem`, a bar by its type),
// numbered as the synth numbers its tracks: a line's staves from the top and
// each staff's voices in turn.
function voicesOf(tune) {
  const voices = [];
  tune.lines.forEach(function (line) {
    let n = 0;
    (line.staff || []).forEach(function (staff) {
      staff.voices.forEach(function (voice) {
        if (!voices[n]) voices[n] = [];
        voice.forEach(function (el) {
          voices[n].push({ elem: { type: el.el_type, abcelem: el } });
        });
        n++;
      });
    });
  });
  return voices;
}

// The attacks of each voice in the order the walk takes them, by the char of
// source each comes from: no rest (the synth makes no sound of one) and no
// note a tie carries on, which the synth holds rather than strikes again.
// Carries on in the order played and not as written: the parser marks the
// end of a tie on whatever note follows it, and after `B2- |1 B2 :|2 c2` the
// c of the second ending is marked too, where the synth, coming to it from
// the B, strikes it.
function walked(tune) {
  const key = (p) => p.pitch + "/" + (p.accidental || "");
  return voicesOf(tune).map(function (items) {
    const out = [];
    let tied = [];
    REPEATS.playOrder(items).forEach(function (span) {
      for (let i = span[0]; i <= span[1]; i++) {
        const el = items[i].elem.abcelem;
        if (el.el_type !== "note" || !el.pitches) continue;
        const held = el.pitches.every((p) => p.endTie && tied.indexOf(key(p)) >= 0);
        tied = el.pitches.filter((p) => p.startTie).map(key);
        if (el.rest || held) continue;
        out.push(el.startChar);
      }
    });
    return out;
  });
}

// The attacks of each track of the synth, in the order they sound: one for
// the notes of a chord, which start together.
function sounded(tune) {
  return tune.setUpAudio({ chordsOff: true }).tracks.map(function (track) {
    const notes = track.filter((e) => e.cmd === "note").sort((a, b) => a.start - b.start);
    const out = [];
    let last = null;
    notes.forEach(function (e) {
      if (e.start === last) return;
      last = e.start;
      out.push(e.startChar);
    });
    return out;
  });
}

test("the cursor's walk takes the turns of every repeat in the order the synth sounds them", () => {
  assert.ok(REPEAT_FORMS.length > 30, "the forms are missing");
  for (const form of REPEAT_FORMS) {
    const tune = ABCJS.parseOnly(form.abc)[0];
    const sound = sounded(tune);
    assert.ok(sound.length && sound[0].length, form.name + ": the synth sounds nothing");
    assert.deepEqual(walked(tune), sound, form.name);
  }
});

// The endings as abcjs's synth reads their numbers, which is what decides
// the turns: a list, a range, a plain number, and a label with no number,
// which is no ending at all.
test("an ending is played on the turns its number names", () => {
  const order = (abc) => {
    const tune = ABCJS.parseOnly("X:1\nM:4/4\nL:1/4\nK:C\n" + abc)[0];
    const items = voicesOf(tune)[0];
    const bars = [];
    REPEATS.playOrder(items).forEach(function (span) {
      for (let i = span[0]; i <= span[1]; i++) {
        const el = items[i].elem.abcelem;
        if (el.el_type === "note" && !el.rest) bars.push(el.pitches[0].name);
      }
    });
    return bars.join(" ");
  };
  assert.equal(order("|: C |1,3 D :|2 E :|4 F |]"), "C D C E C D C F");
  assert.equal(order("|: C |1-3 D :|4 F |]"), "C D C D C D C F");
  assert.equal(order("|: C |1 D :|2 E :|3 F |]"), "C D C E C F");
  assert.equal(order("|: C |1 D :|2 F |]"), "C D C F");
});
