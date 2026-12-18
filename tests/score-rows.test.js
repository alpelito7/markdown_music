// What a score is given between abcjs's reading of it and its drawing
// (vscode-mdm/media/mdm-rows.js, the same file in the editor and in both
// render trees), and the change to abcjs that its rows need
// (vscode-mdm/vendor-src/abcjs-rows.js, which argues it). Here in node: that
// the copies are one file, that abcjs is the one released but for the edits
// written down there, the width each score is told to lay its rows out to,
// and the numbers over the bars of a voice with an empty one. Where the rows end is measured on the drawings: in the editor by
// webview-look.test.js, on the exported page by html.test.js. The bars that
// are short in one voice are score-bars.test.js's.
// Run with: node --test tests/score-rows.test.js

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const MEDIA = path.join(ROOT, "vscode-mdm", "media");
const TREES = [path.join(ROOT, "_extensions", "mdm"), path.join(ROOT, "vscode-mdm", "render", "mdm")];
const EDITOR_ABCJS = path.join(MEDIA, "vendor", "abcjs", "abcjs-basic-min.js");

const ABCJS = (function () {
  const module = { exports: {} };
  new Function("module", "exports", fs.readFileSync(EDITOR_ABCJS, "utf8"))(module, module.exports);
  return module.exports;
})();

test("the rows of a score are laid out by one file in the editor and in both render trees", () => {
  const editor = fs.readFileSync(path.join(MEDIA, "mdm-rows.js"));
  for (const tree of TREES) {
    const copy = fs.readFileSync(path.join(tree, "resources", "mdm-rows.js"));
    assert.ok(copy.equals(editor), "mdm-rows.js drifted in " + path.relative(ROOT, tree));
  }
});

// The page runs its scripts in the order the filter names them, and mdm.js
// asks window.MDM_ROWS for each score as it draws it.
test("both render trees load the rows before the script that draws with them", () => {
  for (const tree of TREES) {
    const lua = fs.readFileSync(path.join(tree, "mdm.lua"), "utf8");
    const scripts = /scripts = \{([^}]*abcjs-basic-min\.js[^}]*)\}/.exec(lua);
    assert.ok(scripts, "no list of scripts with abcjs in it");
    const rows = scripts[1].indexOf("resources/mdm-rows.js");
    assert.ok(rows >= 0, "mdm-rows.js is not on the page of " + path.relative(ROOT, tree));
    assert.ok(rows < scripts[1].indexOf("resources/mdm.js"), "mdm.js runs before it");
  }
});

// abcjs comes as one built file, so what MDM changes in it is a list of exact
// replacements. Taken back out, what is left is the file abcjs 6.7.0 was
// released as: nothing else of it has been touched, and a new version
// vendored without the edits fails here and not on a reader's score.
test("abcjs is the one released but for the edits of vendor-src/abcjs-rows.js, in the three copies", async () => {
  const { RELEASED, COPIES, edited } = await import("../vscode-mdm/vendor-src/abcjs-rows.js");
  assert.deepEqual(
    COPIES.map((file) => path.relative(ROOT, file)).sort(),
    [EDITOR_ABCJS].concat(TREES.map((tree) => path.join(tree, "resources", "abcjs-basic-min.js"))).map((file) => path.relative(ROOT, file)).sort()
  );
  for (const file of COPIES) {
    const stock = edited(fs.readFileSync(file, "utf8"), true);
    assert.equal(crypto.createHash("sha256").update(stock).digest("hex"), RELEASED, path.relative(ROOT, file));
    assert.equal(edited(stock), fs.readFileSync(file, "utf8"));
  }
});

// The number over each barline of the first voice, row by row, with the one
// at the head of the row before a colon: "-" and "." where there is none.
function numbers(tune) {
  return tune.lines
    .filter((line) => line.staff)
    .map((line) => {
      const staff = line.staff[0];
      const bars = staff.voices[0].filter((el) => el.el_type === "bar");
      return (staff.barNumber || "-") + ":" + bars.map((el) => el.barNumber || ".").join(" ");
    });
}

function read(source, drawn) {
  const ROWS = require(path.join(MEDIA, "mdm-rows.js"));
  return numbers(ROWS.numberBars(ABCJS, ABCJS.parseOnly(drawn || source)[0], source));
}

// abcjs counts the bars of the first voice that hold something, so a bar
// deleted in it (`| |`, as the score mode leaves one) put every number after
// it one bar too low, and took "4" off the fourth bar of its own row to the
// head of the next one.
test("a bar of nothing in the first voice is counted in the numbers over the bars", () => {
  const H = "X:1\nM:4/4\nL:1/4\n%%barnumbers 4\nK:C\n";
  const cases = [
    ["none empty, as abcjs counts them", H + "c4 | c4 | c4 | c4 |\nc4 | c4 | c4 | c4 |\nc4 |]", ["-:. . 4 .", "-:. . 8 .", "-:."]],
    ["the third of a row", H + "c4 | c4 | | c4 |\nc4 | c4 | c4 | c4 |\nc4 |]", ["-:. . 4 .", "-:. . 8 .", "-:."]],
    ["the last of a row", H + "c4 | c4 | c4 | |\nc4 | c4 |]", ["-:. . 4 .", "-:. ."]],
    ["two together", H + "c4 | | | c4 | c4 |\nc4 |]", ["-:. . 4 . .", "-:."]],
    ["under %%setbarnb", H.replace("K:", "%%setbarnb 20\nK:") + "c4 | | c4 | c4 | c4 |]", ["-:. . . 24 ."]],
    ["at the head of every row", H.replace("rs 4", "rs 0") + "c4 | | c4 |\nc4 | c4 |]", ["-:. . .", "4:. ."]],
    ["two repeats back to back, which are no bar", H + "|: c4 | c4 :| |: c4 | c4 :| c4 |]", null],
    ["no numbers asked for", H.replace("%%barnumbers 4\n", "") + "c4 | | c4 |\nc4 |]", ["-:. . .", "-:."]],
  ];
  for (const [name, source, want] of cases) {
    assert.deepEqual(read(source), want || numbers(ABCJS.parseOnly(source)[0]), name);
  }
});

// Under the score mode the two barlines of an empty bar are drawn from a text
// with the space between them closed (tightBars in mdm-bars.js), one double
// barline for the two, and the number stands on it.
test("the numbers count a bar of nothing in the text the score mode draws as well", () => {
  const BARS = require(path.join(MEDIA, "mdm-bars.js"));
  const source = "X:1\nM:4/4\nL:1/4\n%%barnumbers 4\nK:C\nc4 | c4 | | c4 |\nc4 | c4 | c4 | c4 |\nc4 |]";
  const tight = BARS.tightBars(ABCJS, source, null);
  assert.notEqual(tight.text, source, "nothing was closed, so nothing was tested");
  assert.deepEqual(read(source, tight.text), ["-:. 4 .", "-:. . 8 .", "-:."]);
});

// The width a score is told (evenRows): the column's, 820 units, and 4 less
// where a tie or a slur of some voice runs on past the end of a row, as abcjs
// draws it 3 units past its staff and it would scroll a score that fits; and
// whether its rows go to the end of the longest instead (the Full-width
// systems row of the Score menu turned off); on a fill, 12.8 less on either
// side, where its ground begins.
test("a score is told the column's width, 4 units less for a tie or a slur that runs on into the next row, and whether it goes to its longest row instead", () => {
  const ROWS = require(path.join(MEDIA, "mdm-rows.js"));
  const told = (abc, mode, filled) => {
    const tune = ROWS.evenRows(ABCJS.parseOnly("X:1\nM:4/4\nL:1/4\nK:C\n" + abc)[0], mode, filled);
    return [tune.formatting.mdmRows, tune.formatting.mdmLongest];
  };
  const cases = [
    ["two rows", "c4 | d4 |\ne4 |]", 820],
    ["a tie into the next row", "c4 | d4- |\nd4 |]", 816],
    ["a chord's tie", "c4 | [ce]4- |\n[ce]4 |]", 816],
    ["a slur into the next row", "c4 | (d4 |\ne4) |]", 816],
    ["a chord's slur", "c4 | ([ce]4 |\n[df]4) |]", 816],
    ["slurs closed on their rows, the label used again", "(c4 | d4) |\n(e4 | f4) |]", 820],
    ["a tie inside a row", "c4 | d4 |\ne4- | e4 |]", 820],
    ["a tie at the end of the last row, a line of text under it", "c4 | d4 |\ne4- |]\n%%text The end", 820],
    ["a tie in the second voice", "%%score A B\nV:A\nc4 | d4 |\nV:B\nC4 | D4- |\nV:A\ne4 |]\nV:B\nD4 |]", 816],
    ["one row", "c4 | d4- | d4 |]", 820],
  ];
  for (const [name, abc, width] of cases) {
    assert.deepEqual(told(abc), [width, false], name);
    assert.deepEqual(told(abc, "column"), [width, false], name + ", the column asked for");
    assert.deepEqual(told(abc, "longest"), [width, true], name + ", the longest row asked for");
    const [ground, longest] = told(abc, "column", true);
    assert.ok(Math.abs(ground - (width - 25.6)) < 1e-9 && longest === false, name + ", on a fill: " + ground);
  }
});
