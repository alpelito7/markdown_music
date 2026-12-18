// The one place MDM changes KaTeX: how the rows of amsmath's line
// environments (aligned, align, gathered, gather, alignedat, alignat and
// split) are stacked, so that a formula of several lines comes out as far
// apart as LaTeX sets it.
//
// amsmath sets those rows as the lines of a paragraph, after \openup\jot: a
// strut in every row (8.4 + 3.6 pt at 10 pt), \baselineskip 12 + 3 pt,
// \lineskip 1 + 3 pt, \lineskiplimit 0 + 3 pt. When the depth of a row and
// the height of the next fit in the 12 pt the struts take, the rows are
// 15 pt apart; when they do not, TeX lets go of \baselineskip and puts
// \lineskip between the two boxes, 4 pt. KaTeX 0.18.4 has the struts and the
// \jot but not that rule, so it puts 3 pt where TeX puts 4: one point less at
// every pair of rows that reaches past its struts, which a subscript under
// a prime already does. Measured with pdflatex (TeX Live 2026, amsmath) on
// an equation of four such rows (x'_{0,n}(t) = ... over x'_{1,0}(t) = ...):
// 16.233 pt from row to row in TeX, 1.5231 em in KaTeX; the air between
// the rows' ink about 4.4 pt in TeX and 3.4 pt in KaTeX (2026-12-05).
//
// Those three skips are not always 12, 1 and 0 before the \openup. LaTeX's
// array (and so every matrix and `cases`) sets \baselineskip and \lineskip
// to nothing for its cells, so an aligned inside a pmatrix has all three at
// 3 pt and its rows are always the struts and a \jot apart, which is what
// KaTeX did; and amsmath opens up only once (\spread@equation empties
// itself), so an aligned inside a pmatrix inside an align* has no \jot at
// all, and its rows touch. So the skips travel down the formula with
// KaTeX's options (`mdmLines`): an array hands its cells \baselineskip and
// \lineskip of nothing, a line environment opens them up by \jot unless an
// outer one already has, and stacks its own rows by TeX's rule from what it
// was handed. `equation`, which KaTeX builds as an array of one cell and
// TeX does not, hands on what it was handed. Measured in TeX in each of
// those nestings, and in an aligned inside an aligned, a \frac, a \sqrt
// and \left( \right), where nothing resets them, and in a split inside an
// equation*.
//
// And `\\[len]` in those environments is amsmath's \vskip under the row:
// added to the row's depth whatever that depth is, and kept inside the box
// after the last row of an aligned, gathered or alignedat. KaTeX took a
// positive one as an array takes it, the row made at least that deep under
// its strut. TeX: 18.23 pt for `\\[2pt]` between two rows that reach past
// their struts; KaTeX 1.70 em. A negative one KaTeX already added under the
// row, and is left to it: the rows sit where TeX sets them, and the box is
// KaTeX's, which follows the ink, deeper than TeX's by that length after
// the last row (measured at -2 pt) and taller and deeper where it pulls two
// rows over each other (at -20 pt; at -8 pt the box is TeX's).
//
// What is left alone, on purpose, measured against TeX (2026-12-05):
// - the arrays, matrices and `cases` themselves: LaTeX stacks their rows on
//   the struts alone, and KaTeX already did what TeX does;
// - `CD`, which KaTeX stacks with a \baselineskip of its own (its cells are
//   handed the array's nothing, not measured in TeX);
// - mathtools' dcases, rcases and drcases, which TeX builds as amsmath
//   builds aligned and KaTeX as `cases`, at an \arraystretch of 1.2 (14.4 pt
//   between two plain rows, against TeX's 15), and smallmatrix and
//   subarray, which have skips of their own in TeX: they stay KaTeX's, and
//   their cells are handed the array's nothing, which leaves an aligned
//   inside them as KaTeX drew it;
// - a pair of rows with an \hline between them, left at KaTeX's struts and
//   \jot, and a `\\[len]` before the rule as KaTeX takes it, where TeX puts
//   no glue and no \jot after a rule;
// - \arraystretch, which KaTeX applies to these environments and LaTeX
//   does not (15 pt between two plain rows of aligned at 1.5 in TeX); the
//   rule takes KaTeX's struts as they are, so at the default of 1 it is
//   TeX's to the point;
// - script and scriptscript style, where KaTeX sizes the struts and skips
//   in the smaller em and the rows of an aligned at the text size (aligned
//   sets its cells in display style), where TeX keeps all of it at the text
//   size: a formula of several lines inside a subscript or an inline
//   fraction is closer than TeX's, before this change and after (two rows
//   of a \scriptstyle aligned, one with a square in it: 13.3 pt apart in
//   KaTeX before, 14.0 after, 16.2 in TeX);
// - KaTeX's glyphs where they are not TeX's size: the row of an
//   \overrightarrow{AB} is 1.55 pt taller than TeX's, and is stacked by TeX's
//   rule from that taller box (18.10 pt from the row above in TeX, 19.65
//   here, 18.65 before);
// - align* and gather* take a `\\` after their last row as one more, empty,
//   row in TeX, which KaTeX does not draw;
// - the MathML KaTeX writes beside the drawing, which is not drawn.
//
// The edits are applied to KaTeX's readable source as esbuild loads it, by
// exact text: an edit that does not find its text exactly once stops the
// build, so a KaTeX whose code has moved is a build error, never a silently
// unpatched editor. build.js also checks that the edits ran at all.
// tests/katex-rows.test.js holds every copy to TeX's numbers, and what is
// left alone to KaTeX 0.18.4's own where TeX's differ.

import { readFile } from "node:fs/promises";

export const EDITS = [
  // The options carry the skips down the formula.
  [
    `    this.minRuleThickness = data.minRuleThickness;
    this._fontMetrics = undefined;
  }`,
    `    this.minRuleThickness = data.minRuleThickness;
    this.mdmLines = data.mdmLines; // [MDM] katex-rows.js
    this._fontMetrics = undefined;
  }`,
  ],
  [
    `      minRuleThickness: this.minRuleThickness
    };
    Object.assign(data, extension);`,
    `      minRuleThickness: this.minRuleThickness,
      mdmLines: this.mdmLines // [MDM] katex-rows.js
    };
    Object.assign(data, extension);`,
  ],
  // `equation` is not an array in TeX: its cell is handed what it was.
  [
    `    return parseArray(context.parser, res, "display");
  },
  htmlBuilder: htmlBuilder$6,
  mathmlBuilder: mathmlBuilder$5
});
defineEnvironment({
  type: "array",
  names: ["CD"],`,
    `    var equation = parseArray(context.parser, res, "display");
    equation.mdmEquation = true; // [MDM] katex-rows.js
    return equation;
  },
  htmlBuilder: htmlBuilder$6,
  mathmlBuilder: mathmlBuilder$5
});
defineEnvironment({
  type: "array",
  names: ["CD"],`,
  ],
  // What this array was handed, what its rows are stacked by, and what it
  // hands its cells.
  [
    `  setHLinePos(hLinesBeforeRow[0]);
  for (r = 0; r < group.body.length; ++r) {`,
    `  setHLinePos(hLinesBeforeRow[0]);
  // [MDM] katex-rows.js. A baselineskip of null is the paragraph's, which
  // the struts of this environment fill.
  var amsLines = group.addJot && group.colSeparationType !== "CD";
  var outerLines = options.mdmLines || { baselineskip: null, lineskip: pt, lineskiplimit: 0, spent: false };
  var lines = !amsLines || outerLines.spent ? outerLines : {
    baselineskip: (outerLines.baselineskip === null ? arrayskip : outerLines.baselineskip) + jot,
    lineskip: outerLines.lineskip + jot,
    lineskiplimit: outerLines.lineskiplimit + jot,
    spent: true
  };
  var cellOptions = amsLines ? options.extend({ mdmLines: lines }) : group.mdmEquation ? options : options.extend({ mdmLines: {
    baselineskip: 0,
    lineskip: 0,
    lineskiplimit: outerLines.lineskiplimit,
    spent: outerLines.spent
  } });
  var prevDepth = 0;
  for (r = 0; r < group.body.length; ++r) {`,
  ],
  [
    `      var elt = buildGroup$1(inrow[c], options);`,
    `      var elt = buildGroup$1(inrow[c], cellOptions); // [MDM] katex-rows.js`,
  ],
  // TeX's interline glue between a row and the one above, and `\\[len]`.
  [
    `    var rowGap = group.rowGaps[r];
    var gap = 0;
    if (rowGap) {
      gap = calculateSize(rowGap, options);
      if (gap > 0) {
        // \\@argarraycr`,
    `    // [MDM] katex-rows.js. TeX's interline glue, read off the row's own
    // depth (\\prevdepth, which a \\vskip does not change): \\baselineskip
    // less the two, or \\lineskip when that leaves less than
    // \\lineskiplimit. The \\jot is in these skips. The tolerance takes
    // floating point's noise for equality: two bare struts leave
    // \\lineskiplimit to the bit in TeX, and a hair under it here at some
    // \\arraystretch (2, for one).
    if (amsLines && r > 0 && hLinesBeforeRow[r].length === 0) {
      var glue = lines.baselineskip - prevDepth - height;
      totalHeight += glue < lines.lineskiplimit - 1e-9 ? lines.lineskip : glue;
    }
    prevDepth = depth;
    var rowGap = group.rowGaps[r];
    var gap = 0;
    if (rowGap) {
      gap = calculateSize(rowGap, options);
      if (gap > 0 && amsLines && hLinesBeforeRow[r + 1].length === 0) {
        // [MDM] amsmath's \\vskip under the row. (A negative one is
        // KaTeX's already: added below the row, out of its depth. One
        // before an \\hline is left as KaTeX takes it, as the rule is.)
        depth += gap;
        gap = 0;
      } else if (gap > 0) {
        // \\@argarraycr`,
  ],
  [
    `    if (group.addJot && r < group.body.length - 1) {
      depth += jot;
    }`,
    `    // [MDM] katex-rows.js: in amsmath's environments the \\jot is in the
    // glue above, but across an \\hline, which is left as it was.
    if (group.addJot && r < group.body.length - 1 && (!amsLines || hLinesBeforeRow[r + 1].length > 0)) {
      depth += jot;
    }`,
  ],
];

export function patchKatexRows(source) {
  let out = source;
  for (const [from, to] of EDITS) {
    const at = out.indexOf(from);
    if (at < 0 || out.indexOf(from, at + 1) >= 0) {
      throw new Error(
        "katex-rows.js: KaTeX's source no longer holds, exactly once, the text this edit replaces:\n" + from
      );
    }
    out = out.slice(0, at) + to + out.slice(at + from.length);
  }
  return out;
}

// An esbuild plugin that hands esbuild the patched KaTeX, and a count of
// the loads it patched, for build.js to refuse a bundle in which none
// happened (esbuild takes no keys on a plugin but its own).
export function katexRowsPlugin() {
  const state = { applied: 0 };
  const plugin = {
    name: "mdm-katex-rows",
    setup(b) {
      b.onLoad({ filter: /[\\/]node_modules[\\/]katex[\\/]dist[\\/]katex\.mjs$/ }, async (args) => {
        state.applied++;
        return { contents: patchKatexRows(await readFile(args.path, "utf8")), loader: "js" };
      });
    },
  };
  return { plugin, state };
}
