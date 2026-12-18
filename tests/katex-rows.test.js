// The rows of amsmath's line environments (aligned, align, gathered,
// gather, alignedat, alignat, split) as LaTeX stacks them, in both of the
// KaTeX that MDM runs: the editor's, inside
// vscode-mdm/media/vendor/cm6/cm6.bundle.js, and the export's, katex.min.js
// in both render trees, which the page and the PDF printed from it load.
// KaTeX 0.18.4 leaves out TeX's \lineskip, and stacked two rows that reach
// past their struts a point closer than LaTeX does, and it took a `\\[len]`
// in those environments the way an array takes it; MDM builds both copies
// from KaTeX with that changed (vscode-mdm/vendor-src/katex-rows.js, which
// argues the rule).
//
// The numbers are TeX's. Each formula was set by pdflatex (TeX Live 2026,
// amsmath, the article class at 10pt) in `\hbox{$\displaystyle ...$}`, or in
// a \vbox for the display environments (split inside equation*), and the
// distance from a row's baseline to the next read off \showbox as the
// row's depth, the glue and kerns between the two boxes, and the next
// row's height. KaTeX's em is TeX's 10pt, so 16.23323pt is 1.623323em. The
// sizes of a box are TeX's \ht and \dp of the same \hbox (2026-12-05).
//
// A line environment inside another formula takes its skips from where it
// stands: inside a \sqrt or a fraction they are the paragraph's, and inside
// an aligned the outer one's, already opened up; inside an array, a matrix
// or `cases` they are the array's nothing opened up by \jot, which leaves
// the struts and the \jot alone; and amsmath opens them up only once, so an
// aligned in a pmatrix in an align* has no \jot at all. Those are held to
// TeX too, each on the table it names.
//
// The arrays, the matrices and `cases` are LaTeX's own on their struts,
// which KaTeX already matched: they are held to TeX too, so that the change
// stays out of them. `CD` and a pair of rows with an \hline between them
// are left as KaTeX draws them (TeX stacks neither like the rest): those
// two are held to KaTeX 0.18.4's own numbers, read off it unchanged.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");

// A copy of KaTeX in a context of its own, with no window and no module:
// the editor's bundle declares `CM`, and the export's file sets `katex`.
function load(file, global) {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, file), "utf8") + "\n;globalThis.__katex = " + global + ";", ctx);
  return ctx.__katex;
}

const COPIES = [
  ["the editor's KaTeX (cm6.bundle.js)", "vscode-mdm/media/vendor/cm6/cm6.bundle.js", "CM.katex"],
  ["the export's KaTeX (_extensions/mdm)", "_extensions/mdm/resources/katex/katex.min.js", "katex"],
  ["the export's KaTeX (vscode-mdm/render/mdm)", "vscode-mdm/render/mdm/resources/katex/katex.min.js", "katex"],
];

function find(node, pick) {
  if (pick(node)) return node;
  for (const child of node.children || []) {
    const found = find(child, pick);
    if (found) return found;
  }
  return null;
}

function findAll(node, pick, out = []) {
  if (pick(node)) out.push(node);
  for (const child of node.children || []) findAll(child, pick, out);
  return out;
}

// A table KaTeX built for the formula, the outermost first (`which` counts
// them as they open in the source), and the box that holds it.
function table(katex, tex, which = 0) {
  const tree = katex.__renderToHTMLTree(tex, { displayMode: true, throwOnError: true });
  const mtable = findAll(tree, (n) => n.classes && n.classes.includes("mtable"))[which];
  assert.ok(mtable, "no table " + which + " in " + tex);
  return { tree, mtable, box: find(tree, (n) => n.children && n.children.includes(mtable)) };
}

// From one row's baseline to the next, in em, read off the first column:
// a row of a KaTeX vlist is a span at `top` holding a pstrut and the cell,
// and its baseline lies `top + pstrut` below the vlist's own.
function pitches(katex, tex, which = 0) {
  const { mtable } = table(katex, tex, which);
  const col = mtable.children.find((n) => n.classes.some((c) => c.startsWith("col-align-")));
  const vlist = col && col.children[0] && col.children[0].children[0] && col.children[0].children[0].children[0];
  assert.ok(vlist && vlist.classes.includes("vlist"), "KaTeX no longer builds a column as col-align > vlist-t > vlist-r > vlist: " + tex);
  const base = vlist.children.map((row) => {
    assert.ok(row.style.top && row.children[0].classes.includes("pstrut"), "a row of the column is not a span at `top` over a pstrut: " + tex);
    return parseFloat(row.style.top) + parseFloat(row.children[0].style.height);
  });
  return base.slice(1).map((b, i) => b - base[i]);
}

// [what, formula, TeX's pitches in pt, which table (the outermost if none)]
const PAST = "x'_{0,n}(t) &= -(a+nb)\\,x_{0,n}(t)+c\\,x_{1,n}(t)\\\\ x'_{1,0}(t) &= -(c+d)\\,x_{1,0}(t)+b\\,x_{1,1}(t)\\\\ x'_{1,n}(t) &= -(c+d+nb)\\,x_{1,n}(t)+(n+1)\\,b\\,x_{1,n+1}(t)\\\\ &\\qquad +d\\,x_{1,n-1}(t).";
const NESTED = "\\begin{aligned}a &= \\begin{aligned}b &= c\\\\ x^2 &= d\\end{aligned}\\\\ e &= f\\end{aligned}";
const NESTED_ARRAY = "\\begin{aligned}a &= \\begin{pmatrix}\\begin{aligned}a &= b\\\\ c &= d\\end{aligned}\\end{pmatrix}\\\\ e &= f\\end{aligned}";
const AMS = [
  ["four rows that reach past their struts (a subscript with a comma under a prime)", `\\begin{aligned}${PAST}\\end{aligned}`, [16.23323, 16.23323, 16.23323]],
  ["rows within their struts", "\\begin{aligned}a &= b\\\\ c &= d\\\\ e &= f\\end{aligned}", [15, 15]],
  ["a pair within and a pair past, each by its own pair", "\\begin{aligned}a &= b\\\\ x'_{0,n} &= c\\\\ e &= f\\end{aligned}", [15, 16.23323]],
  ["two rows of display fractions", "\\begin{aligned}x &= \\frac{a}{b}\\\\ y &= \\frac{c}{d}\\end{aligned}", [21.93013]],
  ["\\\\[2pt] between rows past their struts, added", "\\begin{aligned}x'_{0,n} &= a\\\\[2pt] x'_{1,n} &= b\\end{aligned}", [18.23323]],
  ["\\\\[2pt] between rows within their struts", "\\begin{aligned}a &= b\\\\[2pt] c &= d\\end{aligned}", [17]],
  ["\\\\[-2pt] between rows past their struts", "\\begin{aligned}x'_{0,n} &= a\\\\[-2pt] x'_{1,n} &= b\\end{aligned}", [14.23323]],
  ["\\\\[-2pt] between rows within their struts", "\\begin{aligned}a &= b\\\\[-2pt] c &= d\\end{aligned}", [13]],
  ["gathered", "\\begin{gathered}x'_{0,n} = a\\\\ x'_{1,n} = b\\end{gathered}", [16.23323]],
  ["alignedat", "\\begin{alignedat}{2}x'_{0,n} &= a &\\quad q &= c\\\\ x'_{1,n} &= b & r &= d\\end{alignedat}", [16.23323]],
  ["split", "\\begin{split}x'_{0,n} &= a\\\\ x'_{1,n} &= b\\end{split}", [16.23323]],
  ["align*", "\\begin{align*}x'_{0,n} &= a\\\\ x'_{1,n} &= b\\end{align*}", [16.23323]],
  ["gather*", "\\begin{gather*}x'_{0,n} = a\\\\ x'_{1,n} = b\\end{gather*}", [16.23323]],
  ["alignat*", "\\begin{alignat*}{1}x'_{0,n} &= a\\\\ x'_{1,n} &= b\\end{alignat*}", [16.23323]],
  ["split inside equation*", "\\begin{equation*}\\begin{split}x'_{0,n} &= a\\\\ x'_{1,n} &= b\\end{split}\\end{equation*}", [16.23323], 1],
  ["an aligned inside an aligned, the outer", NESTED, [24.01999]],
  ["an aligned inside an aligned, the inner, opened up once", NESTED, [16.24007], 1],
  ["an aligned inside a \\sqrt", "\\sqrt{\\begin{aligned}a &= b\\\\ x^2 &= c\\end{aligned}}", [16.24007]],
  ["an aligned inside a pmatrix, on the struts and the \\jot", "\\begin{pmatrix}\\begin{aligned}a &= b\\\\ x^2 &= c\\end{aligned} & 1\\\\ 2 & 3\\end{pmatrix}", [15.24007], 1],
  ["an aligned inside cases, on the struts and the \\jot", "\\begin{cases}\\begin{aligned}a &= b\\\\ x^2 &= c\\end{aligned} & x>0\\\\ 0 & x\\le 0\\end{cases}", [15.24007], 1],
  ["an aligned inside a pmatrix inside an align*, with no \\jot", "\\begin{align*}M &= \\begin{pmatrix}\\begin{aligned}a &= b\\\\ x^2 &= c\\end{aligned}\\end{pmatrix}\\end{align*}", [12.24007], 2],
  // Rows within their struts there too: the array's \baselineskip of nothing
  // is what keeps them on their struts, where any other would leave them a
  // \baselineskip apart.
  ["the same with rows within their struts", "\\begin{align*}M &= \\begin{pmatrix}\\begin{aligned}a &= b\\\\ c &= d\\end{aligned}\\end{pmatrix}\\end{align*}", [12], 2],
  ["an aligned inside a pmatrix inside an aligned, the outer", NESTED_ARRAY, [21.90008]],
  ["an aligned inside a pmatrix inside an aligned, the inner", NESTED_ARRAY, [12], 2],
];

// [what, formula, TeX's \ht and \dp in pt]
const BOXES = [
  ["one row past its struts", "\\begin{aligned}x'_{0,n} &= b\\end{aligned}", [8.61662, 3.61661]],
  ["the same row with \\\\[5pt] after it, all of it in the box", "\\begin{aligned}x'_{0,n} &= b\\\\[5pt]\\end{aligned}", [11.11662, 6.11661]],
  ["two rows with \\\\[2pt] after each", "\\begin{aligned}a &= b\\\\[2pt] c &= d\\\\[2pt]\\end{aligned}", [18, 13]],
];

// [what, formula, pitches in pt, whose]
const OTHERS = [
  ["pmatrix of fractions", "\\begin{pmatrix}\\frac{a}{b} & 1\\\\ \\frac{c}{d} & 2\\end{pmatrix}", [12], "TeX"],
  ["pmatrix past its struts", "\\begin{pmatrix}x'_{0,n} & 1\\\\ x'_{1,n} & 2\\end{pmatrix}", [12.24316], "TeX"],
  ["cases of display fractions, past its struts", "\\begin{cases}\\dfrac{a}{b} & x\\\\ \\dfrac{c}{d} & y\\end{cases}", [17.93013], "TeX"],
  ["array with \\\\[2pt], at least that deep and no more", "\\begin{array}{c}x'_{0,n}\\\\[2pt] x'_{1,n}\\end{array}", [14], "TeX"],
  ["CD", "\\begin{CD} A @>>> B \\\\ @VVV @VVV \\\\ C @>>> D \\end{CD}", [18.389, 18.551], "KaTeX"],
  ["aligned with an \\hline between rows past their struts", "\\begin{aligned}x'_{0,n} &= a\\\\ \\hline x'_{1,n} &= b\\end{aligned}", [15.231], "KaTeX"],
  ["aligned with \\\\[2pt] before an \\hline, under a row deeper than its strut", "\\begin{aligned}\\dfrac{a}{b} &= a\\\\[2pt] \\hline c &= b\\end{aligned}", [18.26], "KaTeX"],
  // KaTeX stretches the struts and skips of aligned by \arraystretch, LaTeX
  // does not; at 2 two bare rows leave \lineskiplimit to the bit in TeX's
  // arithmetic and a hair under it in floating point, and must still be
  // stacked on their struts.
  ["aligned at an \\arraystretch of 2", "\\def\\arraystretch{2}\\begin{aligned}a &= b\\\\ c &= d\\end{aligned}", [27], "KaTeX"],
];

// TeX's numbers are to the 1/65536 pt and KaTeX's metrics to the 1/10000
// em; they part by 0.0006 em at most here (the display fractions). A point
// is 0.1 em.
const CLOSE = 0.001;

function near(got, want, what) {
  assert.equal(got.length, want.length, what + ": " + got.length + " row gaps for " + want.length);
  got.forEach((g, i) => {
    assert.ok(
      Math.abs(g - want[i] / 10) < CLOSE,
      `${what}, rows ${i + 1} and ${i + 2}: ${g.toFixed(4)} em from baseline to baseline, held to ${(want[i] / 10).toFixed(4)}`
    );
  });
}

for (const [where, file, global] of COPIES) {
  test(`${where} stacks the rows of amsmath's line environments as far apart as LaTeX does`, () => {
    const katex = load(file, global);
    for (const [what, tex, want, which] of AMS) near(pitches(katex, tex, which), want, what);
  });

  test(`${where} keeps a \\\\[len] after the last row of aligned inside the formula's box, as LaTeX does`, () => {
    const katex = load(file, global);
    for (const [what, tex, [ht, dp]] of BOXES) {
      const { box } = table(katex, tex);
      assert.ok(Math.abs(box.height - ht / 10) < CLOSE, `${what}: height ${box.height.toFixed(4)} em, TeX ${(ht / 10).toFixed(4)}`);
      assert.ok(Math.abs(box.depth - dp / 10) < CLOSE, `${what}: depth ${box.depth.toFixed(4)} em, TeX ${(dp / 10).toFixed(4)}`);
    }
  });

  test(`${where} leaves the arrays, the matrices, cases, CD, a ruled pair of rows and \\arraystretch as they were`, () => {
    const katex = load(file, global);
    for (const [what, tex, want, whose] of OTHERS) near(pitches(katex, tex), want, `${what} (${whose}'s numbers)`);
  });
}

// One KaTeX in two places: the export's file is the same in both render
// trees, and it draws every formula above as the editor's bundle does, to
// the byte. A dist file copied over one tree, or a bundle built from
// another KaTeX, shows here before anywhere else.
test("the editor and the export run one KaTeX, the same in both render trees", () => {
  const [a, b] = COPIES.slice(1).map(([, file]) => fs.readFileSync(path.join(ROOT, file)));
  assert.ok(a.equals(b), "the two katex.min.js differ");
  const [editor, page] = COPIES.slice(0, 2).map(([, file, global]) => load(file, global));
  assert.equal(page.version, editor.version);
  for (const [what, tex] of [...AMS, ...BOXES, ...OTHERS]) {
    assert.equal(page.renderToString(tex, { displayMode: true }), editor.renderToString(tex, { displayMode: true }), what);
  }
});
