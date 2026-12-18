// Markdown conformance of the editor (vscode-mdm/media/main.js), row by row:
// a snippet of Markdown goes in, the document is left unfocused (the reading
// state, where nothing is revealed), and every row the editor draws is
// compared with what a reader of the exported page sees. The expected rows
// are written by hand from the CommonMark spec and from what Pandoc 3.8.3
// makes of the same snippet with the reader the export uses
// (markdown-blank_before_header-blank_before_blockquote), never computed here:
// this suite must run without pandoc.
//
// Each case names the case of the Markdown torture bench it came from
// (md-torture/markdown-torture.md, which is not shipped) so that a failure
// can be looked up there. A case the editor does not pass yet is marked
// `todo` with the package that owes it; the runner reports it without
// failing the run, and the package that fixes it takes the mark off in the
// same commit as the fix.
//
// Run with: node --test --test-concurrency=1 tests/webview-markdown.test.js

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { open, skip, rows, setSelection, postSettings, update } = require("./webview/helpers.js");

// Puts the document in the reading state: the focus leaves the editor the
// way a click on a bare stretch of the page takes it, which is what makes
// every mark hidden and every block drawn.
async function reading(page) {
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active && active.blur) active.blur();
  });
  await page.mouse.click(2, 2);
  await new Promise((r) => setTimeout(r, 150));
}

// A row as the tests write it: [line number, roles, text]. The number is
// the file line the margin shows (null for a drawn block that carries none),
// the roles are the mdm-* classes the row must wear (a subset; a row may wear
// more), and the text is exact. `h` is left out: heights are the look's,
// measured in webview-look.test.js.
function expectRows(actual, expected, id) {
  const shown = actual.map((r) => [r.n, r.roles, r.text, r.h]);
  assert.equal(
    actual.length,
    expected.length,
    id + ": " + expected.length + " rows expected, " + actual.length + " drawn:\n" + JSON.stringify(shown, null, 1)
  );
  expected.forEach((e, i) => {
    const r = actual[i];
    const where = id + " row " + (i + 1) + " " + JSON.stringify(shown[i]);
    assert.equal(String(r.n), String(e[0]), where + ": line number");
    for (const role of e[1].split(" ").filter(Boolean)) {
      assert.ok(r.roles.split(" ").includes(role), where + ": role " + role + " missing");
    }
    assert.equal(r.text, e[2], where + ": text");
  });
}

// ---- The cases ----
//
// `text` is the file; `rows` what the reading state draws. Blank lines are
// rows too (an em-tall gap, class mdm-blank), so every file line is accounted
// for in order, and a drawn block is a row of its own between them.

// A picture small enough to write into a case, so that it really loads: a
// 100x70 white PNG (the one webview-look.test.js draws).
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGQAAABGCAYAAAAr1V1TAAAAKklEQVR4" +
  "nO3BAQ0AAADCoPdPbQ8HFAAAAAAAAAAAAAAAAAAAAAAAAHwbLcQAAaHYVR0AAAAASUVORK5CYII=";

// What each link of the document says on hover: its destination (the
// `title` of its span) and the Markdown title beside it (`data-mdm-title`),
// one entry per Link node of the syntax tree, read off the span drawn over
// the first character of its text. Walking the tree rather than the spans
// keeps one entry per link whatever the marks inside it split its span
// into, and leaves out the address a GFM autolink finds inside a label.
async function linkTips(page) {
  return page.evaluate(() => {
    const view = window.__mdm.view;
    const out = [];
    window.CM.syntaxTree(view.state).iterate({
      enter(n) {
        if (n.name !== "Link") return;
        const marks = n.node.getChildren("LinkMark");
        const at = view.domAtPos(marks.length ? marks[0].to : n.from);
        // The outermost span of the link: an address inside the label is a
        // link of its own, drawn inside it, and says nothing about where the
        // link goes (K03).
        let el = (at.node.nodeType === 3 ? at.node.parentElement : at.node).closest(".mdm-link");
        while (el && el.parentElement.closest(".mdm-link")) el = el.parentElement.closest(".mdm-link");
        // The destination is the tooltip's first line; the second, the click
        // that follows the link, is held in webview-look.test.js.
        out.push(el ? [(el.getAttribute("title") || "").split("\n")[0] || null, el.getAttribute("data-mdm-title")] : null);
        return false;
      },
    });
    return out;
  });
}

// The colour the glyphs of each link are drawn in: the computed colour of
// the innermost element holding its text, one per link.
async function linkInk(page) {
  return page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll("#app .cm-line .mdm-link")) {
      if (el.parentElement.closest(".mdm-link")) continue; // an inner span of the same link
      let deepest = el;
      while (deepest.firstElementChild) deepest = deepest.firstElementChild;
      out.push(getComputedStyle(deepest).color);
    }
    return out;
  });
}

// The text of every body cell of the drawn table, row by row.
async function tableCells(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("#app .mdm-table tbody tr")).map((tr) =>
      Array.from(tr.children).map((td) => td.textContent)
    )
  );
}

const CASES = [
  {
    id: "H01",
    name: "ATX headings one to six, hashes hidden",
    text: "# Level one\n## Level two\n### Level three\n#### Level four\n##### Level five\n###### Level six\n",
    rows: [
      [1, "mdm-h mdm-h1", "Level one"],
      [2, "mdm-h mdm-h2", "Level two"],
      [3, "mdm-h mdm-h3", "Level three"],
      [4, "mdm-h mdm-h4", "Level four"],
      [5, "mdm-h mdm-h5", "Level five"],
      [6, "mdm-h mdm-h6", "Level six"],
      [7, "mdm-blank", ""],
    ],
  },
  {
    id: "H02",
    name: "seven hashes and a hash without a space are paragraphs (CM ex. 63-64)",
    text: "####### Seven\n\n#5 bolt\n",
    rows: [
      [1, "", "####### Seven"],
      [2, "mdm-blank", ""],
      [3, "", "#5 bolt"],
      [4, "mdm-blank", ""],
    ],
  },
  {
    id: "H09",
    name: "setext headings, underline hidden",
    text: "Setext one\n==========\n\nSetext two\n----------\n",
    rows: [
      [1, "mdm-h mdm-h1", "Setext one"],
      [3, "mdm-blank", ""],
      [4, "mdm-h mdm-h2", "Setext two"],
      [6, "mdm-blank", ""],
    ],
  },
  {
    id: "H03",
    name: "a tab after the hashes makes a heading too, and the text starts past it (CM 4.2, G042)",
    text: "#\tTab heading\n\n##\tSecond tab heading\n\n### \tSpace then tab\n\nAfter.\n",
    rows: [
      [1, "mdm-h mdm-h1", "Tab heading"],
      [2, "mdm-blank", ""],
      [3, "mdm-h mdm-h2", "Second tab heading"],
      [4, "mdm-blank", ""],
      [5, "mdm-h mdm-h3", "Space then tab"],
      [6, "mdm-blank", ""],
      [7, "", "After."],
      [8, "mdm-blank", ""],
    ],
  },
  {
    id: "E01",
    name: "the four forms of emphasis, marks hidden",
    text: "*star* _underscore_ **double star** __double underscore__ ***triple star*** ___triple underscore___\n",
    rows: [
      [1, "", "star underscore double star double underscore triple star triple underscore"],
      [2, "mdm-blank", ""],
    ],
  },
  {
    id: "E04",
    name: "unbalanced runs keep their literal star (CM ex. 442-443)",
    text: "**foo*\n\n*foo**\n",
    rows: [
      [1, "", "*foo"],
      [2, "mdm-blank", ""],
      [3, "", "foo*"],
      [4, "mdm-blank", ""],
    ],
  },
  {
    id: "S01",
    name: "strikethrough hides its tildes",
    text: "~~two tildes~~ here\n",
    rows: [
      [1, "", "two tildes here"],
      [2, "mdm-blank", ""],
    ],
  },
  {
    id: "S02",
    name: "Pandoc subscript and superscript are lowered and raised, marks hidden",
    text: "H~2~O and E = mc^2^ and 2^10^ = 1024\n",
    rows: [
      [1, "", "H2O and E = mc2 and 210 = 1024"],
      [2, "mdm-blank", ""],
    ],
    // The '2' of H~2~O stands in a <sub> and the '2' of mc^2^ in a <sup>
    // (the first of each): the measures are the page's, held by
    // html.test.js.
    dom: async (page) =>
      page.evaluate(() => {
        const line = document.querySelector("#app .cm-line");
        return [
          line.querySelector("sub") && line.querySelector("sub").textContent,
          line.querySelector("sup") && line.querySelector("sup").textContent,
        ];
      }),
    domExpected: ["2", "2"],
  },
  {
    id: "C01",
    name: "code spans, backticks hidden, doubled backticks holding a backtick, one space stripped (CM ex. 329)",
    text: "`foo` and `` foo ` bar ``\n",
    rows: [
      [1, "", "foo and foo ` bar"],
      [2, "mdm-blank", ""],
    ],
  },
  {
    id: "X01",
    name: "backslash escapes draw the character without its backslash (CM ex. 12)",
    text: "\\* not a list and \\# not a heading\n",
    rows: [
      [1, "", "* not a list and # not a heading"],
      [2, "mdm-blank", ""],
    ],
  },
  {
    id: "X04",
    name: "entities are decoded (CM ex. 25-26)",
    text: "&copy; &amp; &#35; and &bogus; stays\n",
    rows: [
      [1, "", "© & # and &bogus; stays"],
      [2, "mdm-blank", ""],
    ],
  },
  {
    id: "B01",
    name: "a hard break, two spaces or a backslash, is marked at the end of its row; a soft break is a row",
    text: "two spaces  \nbackslash\\\nsoft\nend\n",
    rows: [
      [1, "", "two spaces↵"],
      [2, "", "backslash↵"],
      [3, "", "soft"],
      [4, "", "end"],
      [5, "mdm-blank", ""],
    ],
    // The page writes <br> for the first two and runs the last two on: the
    // soft break drawn as a row is by design (tests/README.md).
  },
  {
    id: "K01",
    name: "inline links show their label alone",
    text: "[plain](https://example.com) and [double title](https://example.com \"Double\")\n",
    rows: [
      [1, "", "plain and double title"],
      [2, "mdm-blank", ""],
    ],
  },
  {
    id: "K05",
    // The page prints no definition, and the editor no longer draws it small
    // and faint while you read: it is code that draws nothing, out of sight
    // with dots in the margin (the owner, 2026-11-26).
    name: "reference links show their label alone and the definition is out of sight",
    text: "[full][ref] and [Ref][] and [Ref]\n\n[ref]: https://example.com/ref \"The reference title\"\n",
    rows: [
      [1, "", "full and Ref and Ref"],
      [2, "mdm-blank", ""],
      [4, "mdm-blank", ""],
    ],
    // Each of the three resolves to the definition: the tooltip is its
    // destination and the title rides beside it (G004, G007).
    dom: linkTips,
    domExpected: [
      ["https://example.com/ref", "The reference title"],
      ["https://example.com/ref", "The reference title"],
      ["https://example.com/ref", "The reference title"],
    ],
  },
  {
    id: "K02",
    name: "the tail of a link folds whole, spaces, title and angle brackets included, and the tooltip is the destination",
    text:
      "[spaced](   https://example.com/a   ) and [angled](<https://example.com/a b>) and " +
      "[titled](https://example.com \"The title\") and [file](file:///home/me/score.pdf)\n",
    rows: [
      [1, "", "spaced and angled and titled and file"],
      [2, "mdm-blank", ""],
    ],
    // The spaces typed inside the parentheses fold with them (G024), the
    // angle brackets are not part of the address (G006), the Markdown title
    // rides beside the destination and a file URL is kept whole (G023).
    dom: linkTips,
    domExpected: [
      ["https://example.com/a", null],
      ["https://example.com/a b", null],
      ["https://example.com", "The title"],
      ["file:///home/me/score.pdf", null],
    ],
  },
  {
    id: "K03",
    name: "a link whose label is itself an address goes where its parentheses say (CM 6.7, G005)",
    text: "[https://a.example](https://b.example)\n",
    rows: [
      [1, "", "https://a.example"],
      [2, "mdm-blank", ""],
    ],
    dom: linkTips,
    domExpected: [["https://b.example", null]],
  },
  {
    id: "K11",
    name: "brackets with no definition are text, not links (CM 6.3)",
    text: "He wrote [sic] and press [Ctrl] then [x].\n",
    rows: [
      [1, "", "He wrote [sic] and press [Ctrl] then [x]."],
      [2, "mdm-blank", ""],
    ],
    dom: linkTips,
    domExpected: [],
  },
  {
    id: "K12",
    name: "balanced brackets inside a link's text stay in the link (CM 6.3, G003)",
    text: "Three [Sonata [K. 331]](https://en.wikipedia.org/wiki/X_(Y)) end.\n",
    rows: [
      [1, "", "Three Sonata [K. 331] end."],
      [2, "mdm-blank", ""],
    ],
    dom: linkTips,
    domExpected: [["https://en.wikipedia.org/wiki/X_(Y)", null]],
  },
  {
    id: "K13",
    name: "a reference with no definition is text, brackets and all, beside one that has it",
    text: "[nope][missing] and [real] and ![lone] here.\n\n[real]: https://example.com/real\n",
    // The definition is out of sight, as the page leaves it out (HC06).
    rows: [
      [1, "", "[nope][missing] and real and ![lone] here."],
      [2, "mdm-blank", ""],
      [4, "mdm-blank", ""],
    ],
    dom: linkTips,
    domExpected: [["https://example.com/real", null]],
  },
  {
    id: "I01",
    name: "an image alone in its paragraph is a figure, the alt text its caption, in place of the paragraph (G018)",
    text: "Above.\n\n![A figure.](" + PNG + ")\n\nBelow.\n",
    rows: [
      [1, "", "Above."],
      [2, "mdm-blank", ""],
      [3, "mdm-figure", "⟦img:A figure.⟧A figure."],
      [4, "mdm-blank", ""],
      [5, "", "Below."],
      [6, "mdm-blank", ""],
    ],
  },
  {
    id: "I01b",
    name: "a caption is inline content, read as a cell is read, and the alt attribute its words alone (G018, G009)",
    text: "![A *fine* photo &copy; 1741](" + PNG + ")\n",
    rows: [
      [1, "mdm-figure", "⟦img:A fine photo © 1741⟧A fine photo © 1741"],
      [2, "mdm-blank", ""],
    ],
    // Pandoc, same reader:
    //   <figure><img src="…" alt="A fine photo © 1741" />
    //   <figcaption aria-hidden="true">A <em>fine</em> photo ©
    //   1741</figcaption></figure>
    // The caption carries the marks read, the alt attribute the words
    // without them; `rows()` names the picture by its alt.
    dom: async (page) =>
      page.evaluate(() => {
        const fig = document.querySelector("#app .mdm-figure");
        return {
          caption: fig.querySelector(".mdm-figcaption").innerHTML,
          alt: fig.querySelector("img").alt,
        };
      }),
    domExpected: { caption: "A <em>fine</em> photo © 1741", alt: "A fine photo © 1741" },
  },
  {
    id: "I02",
    name: "an image beside text stays in its line",
    text: "See ![inline](" + PNG + ") here.\n",
    rows: [
      [1, "", "See ⟦img:inline⟧ here."],
      [2, "mdm-blank", ""],
    ],
  },
  {
    id: "I06",
    name: "an image written by reference is drawn from its definition, as a figure when alone",
    text: "![By reference.][pic]\n\nAnd ![inline][pic] too.\n\n[pic]: <" + PNG + ">\n",
    rows: [
      [1, "mdm-figure", "⟦img:By reference.⟧By reference."],
      [2, "mdm-blank", ""],
      [3, "", "And ⟦img:inline⟧ too."],
      [4, "mdm-blank", ""],
      // The definition is out of sight, as the page leaves it out (HC06).
      [6, "mdm-blank", ""],
    ],
    // The pictures are the definition's, with the angle brackets off it.
    dom: async (page) =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll("#app img.mdm-image")).map((i) => i.getAttribute("src").slice(0, 22))
      ),
    domExpected: ["data:image/png;base64,", "data:image/png;base64,"],
  },
  {
    id: "A01",
    name: "angle-bracket autolinks show the address without the brackets",
    text: "<https://commonmark.org> and <someone@example.com>\n",
    rows: [
      [1, "", "https://commonmark.org and someone@example.com"],
      [2, "mdm-blank", ""],
    ],
    // Down to the glyphs: the highlighter wraps the address in a span of its
    // own, and the link's colour on the outer span stopped there (G016).
    dom: linkInk,
    domExpected: ["rgb(9, 105, 218)", "rgb(9, 105, 218)"],
  },
  {
    id: "A03",
    name: "a bare URL is a link, drawn in the link colour down to its glyphs (GFM autolink, G016)",
    text: "See https://example.com/path?q=1 here.\n",
    rows: [
      [1, "", "See https://example.com/path?q=1 here."],
      [2, "mdm-blank", ""],
    ],
    dom: linkInk,
    domExpected: ["rgb(9, 105, 218)"],
  },
  {
    id: "A04",
    name: "a bare address is a link when it has a scheme or is mail; a www. address is text, as on the page (G017)",
    // The page links what Pandoc's autolink_bare_uris links, an absolute
    // address and a mail address, and the export's reader asks for that;
    // the `www.` link GFM makes beyond it has no switch on the page, so the
    // editor draws it as text too. An address in angle brackets is a link
    // either way.
    text: "Visit www.example.com. Or https://example.com/path. Mail someone@example.org, or <someone@example.org>.\n",
    rows: [
      [1, "", "Visit www.example.com. Or https://example.com/path. Mail someone@example.org, or someone@example.org."],
      [2, "mdm-blank", ""],
    ],
    // The spans drawn in the link colour, outermost only, since a bare
    // address is no Link node for linkTips to walk.
    dom: (page) =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll("#app .cm-line .mdm-link"))
          .filter((e) => !e.parentElement.closest(".mdm-link"))
          .map((e) => e.textContent)
      ),
    domExpected: ["https://example.com/path", "someone@example.org", "someone@example.org"],
  },
  {
    id: "F03",
    name: "a `---` over a blank line is a rule and not the opening of a header, as Pandoc reads it (G040)",
    text: "---\n\nFirst para.\n\n---\n\nAfter.\n",
    withFrontMatter: true,
    rows: [
      [1, "mdm-hr", "⟦hr⟧"],
      [2, "mdm-blank", ""],
      [3, "", "First para."],
      [4, "mdm-blank", ""],
      [5, "mdm-hr", "⟦hr⟧"],
      [6, "mdm-blank", ""],
      [7, "", "After."],
      [8, "mdm-blank", ""],
    ],
  },
  {
    id: "RT01",
    // The page leaves raw TeX out, and so does the PDF printed from it, which
    // is the default since 2026-10-02 (mdm.pdfEngine): only LaTeX sets it.
    // So while you read it is out of sight, with the spaces the page drops
    // beside it: TeX takes the ones after a control word, which is why
    // `C:\Users\bach too` reads `C:too` on the page (Quarto 1.11.9,
    // measured). Drawn as the source it is, with the tooltip, under the caret
    // (webview-hidden-code.test.js).
    name: "raw TeX is out of sight while you read, inline and as a block, as the page leaves it out (G013)",
    text: "A \\textbf{bold} word and \\alpha here, C:\\Users\\bach too.\n\n\\begin{center}\nx\n\\end{center}\n",
    rows: [
      [1, "", "A word and here, C:too."],
      [2, "mdm-blank", ""],
      [6, "mdm-blank", ""],
    ],
    // `\Users\bach` is one piece, two side by side going together.
    dom: (page) => quietPlaces(page),
    domExpected: ["inline", "inline", "inline", "seam"],
  },
  {
    id: "AT01",
    name: "attributes are hidden and take effect: a heading's, an image's width, a span's small caps, mark and underline, a code span's format (G014)",
    text:
      "## Attributed {#sec-attr .unnumbered}\n\n![Sized brass](" +
      PNG +
      "){#fig-brass width=30%}\n\nThis is [small caps]{.smallcaps} and [highlighted]{.mark} and [underlined]{.underline} and `raw`{=html}.\n",
    rows: [
      [1, "mdm-h mdm-h2", "Attributed"],
      [2, "mdm-blank", ""],
      // The picture's identifier is a figure's, so its caption opens with
      // its number, as the page's does (Figures by number, 2026-10-12).
      [3, "mdm-figure", "⟦img:Sized brass⟧Figure\u00a01: Sized brass"],
      [4, "mdm-blank", ""],
      [5, "", "This is small caps and highlighted and underlined and raw."],
      [6, "mdm-blank", ""],
    ],
    dom: (page) =>
      page.evaluate(() => ({
        smallcaps: document.querySelectorAll("#app .mdm-smallcaps").length,
        mark: document.querySelectorAll("#app .mdm-highlight").length,
        // Drawn and not only classed: the page writes `<u>`, which the
        // browser underlines, so an editor that did not draw the line was a
        // difference between the two surfaces (Pandoc 3.8.3).
        underline: getComputedStyle(document.querySelector("#app .mdm-underline")).textDecorationLine,
        width: document.querySelector("#app .mdm-figure img").style.width,
        shown: document.querySelectorAll("#app .mdm-attr").length,
      })),
    domExpected: { smallcaps: 1, mark: 1, underline: "underline", width: "30%", shown: 0 },
  },
  {
    id: "CT01",
    // Named by what it cites and not by its brackets: the bare `@knuth1984`
    // was called a "Reference" and `[@fig-x]` a "Citation" (isCrossref in
    // main.js, the kinds Quarto numbers; 2026-09-29). The cross-reference is
    // a section's, a kind the editor does not number: a figure's and a
    // table's are drawn as the page prints them since 2026-10-12 (Figures
    // by number and Tables by number, below), and a listing's since
    // 2026-11-21 (Options at the head of a block), where this was one.
    name: "a citation and a cross-reference are drawn as written, in the link colour, with what they are in the tooltip (PX04)",
    text: "As shown by [@knuth1984, p. 33], by @knuth1984 and in @sec-brass, mail me@example.org.\n",
    rows: [
      [1, "", "As shown by [@knuth1984, p. 33], by @knuth1984 and in @sec-brass, mail me@example.org."],
      [2, "mdm-blank", ""],
    ],
    dom: (page) =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll("#app .mdm-cite"))
          .filter((e) => !e.parentElement.closest(".mdm-cite"))
          .map((e) => e.textContent + "|" + e.title)
      ),
    domExpected: [
      "[@knuth1984, p. 33]|Citation [@knuth1984, p. 33]",
      "@knuth1984|Citation @knuth1984",
      "@sec-brass|Cross-reference @sec-brass",
    ],
  },
  {
    id: "FN01",
    name: "a footnote reference is raised, an inline note stands in a card, and the note itself is a faint block with its label raised and its indentation hidden (PX01)",
    text:
      "A claim.[^1] Another with an inline note.^[This note is *inline*.]\n\n" +
      "[^1]: The footnote text, with *emphasis* and $x$.\n\n    A second paragraph of the same footnote, indented.\n\nAfter.\n",
    rows: [
      [1, "", "A claim.1 Another with an inline note.This note is inline."],
      [2, "mdm-blank", ""],
      [3, "mdm-note-line", "1 The footnote text, with emphasis and ⟦math:x⟧."],
      [4, "mdm-blank", ""],
      [5, "mdm-note-line", "A second paragraph of the same footnote, indented."],
      [6, "mdm-blank", ""],
      [7, "", "After."],
      [8, "mdm-blank", ""],
    ],
    dom: (page) =>
      page.evaluate(() => ({
        refs: Array.from(document.querySelectorAll("#app .mdm-note-ref"))
          .filter((e) => !e.parentElement.closest(".mdm-note-ref"))
          .map((e) => e.textContent + "|" + (e.classList.contains("mdm-sup") ? "sup" : "")),
        inline: document.querySelectorAll("#app .mdm-note-inline").length > 0,
        card: getComputedStyle(document.querySelector("#app .mdm-note-inline")).borderStyle,
      })),
    domExpected: { refs: ["1|sup", "1|sup"], inline: true, card: "solid" },
  },
  {
    id: "SP01",
    name: "quotes, dashes and an ellipsis are drawn as the page prints them, the source kept, and never inside code or maths (G015)",
    text:
      "\"Double quotes\", 'single quotes', pages 3--5, a pause --- here, and so on...\n\n" +
      "It's the *\"quoted\"* word, `\"code\"` and $a--b$ untouched.\n",
    rows: [
      [1, "", "\u201cDouble quotes\u201d, \u2018single quotes\u2019, pages 3\u20135, a pause \u2014 here, and so on\u2026"],
      [2, "mdm-blank", ""],
      [3, "", "It\u2019s the \u201cquoted\u201d word, \"code\" and \u27e6math:a--b\u27e7 untouched."],
      [4, "mdm-blank", ""],
    ],
    // The caret on the line shows the source as typed.
    dom: async (page) => {
      await page.evaluate(() => {
        window.__mdm.view.focus();
        window.__mdm.view.dispatch({ selection: { anchor: 3 } });
      });
      await new Promise((r) => setTimeout(r, 150));
      return page.evaluate(() => document.querySelector("#app .cm-line").textContent.slice(0, 15));
    },
    domExpected: '"Double quotes"',
  },
  {
    id: "SP02",
    name: "a quote that cannot open closes, a single one that never closes is an apostrophe, a pair nests in a pair, runs past a line end and a code span, stops at an emphasis and is stepped over whole, as Pandoc reads them (G015)",
    text:
      "the '90s weren't great\n\n'tis the season\n\nHe said \"hello\n\n5\" wide and F\", he said\n\nrock 'n' roll\n\n" +
      "\"nested 'single' inside\"\n\n'nested \"double\" inside'\n\nword' end and \" quoted\"\n\nit's 'quoted's' thing\n\n" +
      "\"unclosed *em\"* here\n\nLine one 'open\ncontinues' here\n\n''\n\n" +
      "'see `code`' here\n\n\"a 'b\" c' d\"\n\n'a *b' c* d\n\n'a \"b' c\"\n",
    rows: [
      [1, "", "the \u201990s weren\u2019t great"],
      [2, "mdm-blank", ""],
      [3, "", "\u2019tis the season"],
      [4, "mdm-blank", ""],
      [5, "", "He said \u201chello"],
      [6, "mdm-blank", ""],
      [7, "", "5\u201d wide and F\u201d, he said"],
      [8, "mdm-blank", ""],
      [9, "", "rock \u2018n\u2019 roll"],
      [10, "mdm-blank", ""],
      [11, "", "\u201cnested \u2018single\u2019 inside\u201d"],
      [12, "mdm-blank", ""],
      [13, "", "\u2018nested \u201cdouble\u201d inside\u2019"],
      [14, "mdm-blank", ""],
      [15, "", "word\u2019 end and \u201d quoted\u201d"],
      [16, "mdm-blank", ""],
      [17, "", "it\u2019s \u2018quoted\u2019s\u2019 thing"],
      [18, "mdm-blank", ""],
      [19, "", "\u201cunclosed em\u201d here"],
      [20, "mdm-blank", ""],
      [21, "", "Line one \u2018open"],
      [22, "", "continues\u2019 here"],
      [23, "mdm-blank", ""],
      [24, "", "\u2019\u2019"],
      [25, "mdm-blank", ""],
      [26, "", "\u2018see code\u2019 here"],
      [27, "mdm-blank", ""],
      [28, "", "\u201ca \u2018b\u201d c\u2019 d\u201d"],
      [29, "mdm-blank", ""],
      [30, "", "\u2019a b\u2019 c d"],
      [31, "mdm-blank", ""],
      [32, "", "\u2019a \u201cb\u2019 c\u201d"],
      [33, "mdm-blank", ""],
    ],
  },
  {
    id: "SP03",
    name: "the punctuation is left alone in an escape, a tag, a comment, an entity and a link's tail, and drawn in a heading, an item, a task, a quote and a note (G015)",
    text:
      "escaped \\\"quote\\\" and \\'single\\' and \\-\\-\\-\n\n" +
      "<span class=\"x\">\"in tag\"</span> and <!-- \"c\" --> and &quot;ent&quot;\n\n" +
      "[the '90s \"text\"](http://a--b.com \"it' s\") and <http://x--y.z>\n\n" +
      "# \"Heading\" --- 'ok'\n\n- \"item\" -- 'x'\n- [ ] \"task\" ... done\n\n> \"quote\" --- here\n\n[^1]: \"note\" -- 'x'\n",
    rows: [
      [1, "", "escaped \"quote\" and 'single' and ---"],
      [2, "mdm-blank", ""],
      // The comment is out of sight, with the space the page drops (HC05).
      [3, "", "<span class=\"x\">\u201cin tag\u201d</span> and and \"ent\""],
      [4, "mdm-blank", ""],
      // The quote in the title is no closer for the one in the text: a title is not prose.
      [5, "", "the \u201990s \u201ctext\u201d and http://x--y.z"],
      [6, "mdm-blank", ""],
      [7, "mdm-h mdm-h1 mdm-h-first mdm-h-last", "\u201cHeading\u201d \u2014 \u2018ok\u2019"],
      [8, "mdm-blank", ""],
      [9, "mdm-li", "\u2022 \u201citem\u201d \u2013 \u2018x\u2019"],
      [10, "mdm-li", "\u2610 \u201ctask\u201d \u2026 done"],
      [11, "mdm-blank", ""],
      [12, "mdm-quote-1", "\u201cquote\u201d \u2014 here"],
      [13, "mdm-blank", ""],
      [14, "mdm-note-line", "1 \u201cnote\u201d \u2013 \u2018x\u2019"],
      [15, "mdm-blank", ""],
    ],
  },
  {
    id: "SP04",
    name: "a table's cell, a figure's caption, the prose after an equation and an outline row print the same punctuation (G015)",
    seed: { settings: { outline: "shown" } },
    text:
      "# The \"Well-Tempered\" Clavier -- Book I\n\n| \"cell\" | a--b |\n|---|---|\n| 'x' | ... |\n\n" +
      "![A \"quoted\" caption -- here](" + PNG + ")\n\n$$\nE = mc^2\n$$ the \"label\" -- here\n",
    rows: [
      [1, "mdm-h1", "The \u201cWell-Tempered\u201d Clavier \u2013 Book I"],
      [2, "mdm-blank", ""],
      [3, "mdm-table", "\u201ccell\u201da\u2013b\u2018x\u2019\u2026"],
      [6, "mdm-blank", ""],
      [7, "mdm-figure", "\u27e6img:A \u201cquoted\u201d caption \u2013 here\u27e7A \u201cquoted\u201d caption \u2013 here"],
      [8, "mdm-blank", ""],
      [9, "mdm-math mdm-math--block", "\u27e6math:E = mc^2\u27e7the \u201clabel\u201d \u2013 here"],
      [12, "mdm-blank", ""],
    ],
    dom: async (page) => {
      await page.waitForFunction(() => document.querySelectorAll("#app .mdm-outline__row").length > 0, { timeout: 5000 });
      return page.evaluate(() =>
        Array.from(document.querySelectorAll("#app .mdm-outline__row")).map((r) => r.textContent)
      );
    },
    domExpected: ["The \u201cWell-Tempered\u201d Clavier \u2013 Book I"],
  },
  {
    id: "HB01",
    // An element is drawn as the source it is; a comment and a processing
    // instruction draw nothing on the page, and are out of sight while you
    // read, each with its own dots, the blank lines round them kept as rows
    // (the owner, 2026-11-26 and 2026-11-27).
    name: "an element is raw HTML, drawn as the source it is, and a comment and a processing instruction are out of sight (G048)",
    text:
      "<div class=\"x\">\n<p>raw \"kept\"</p>\n</div>\n\n<!-- a comment\nover \"two\" lines -->\n\n" +
      "<?php echo \"pi\"; ?>\n\nProse \"after\".\n",
    rows: [
      [1, "mdm-html-line", "<div class=\"x\">"],
      [2, "mdm-html-line", "<p>raw \"kept\"</p>"],
      [3, "mdm-html-line", "</div>"],
      [4, "mdm-blank", ""],
      [7, "mdm-blank", ""],
      [9, "mdm-blank", ""],
      [10, "", "Prose \u201cafter\u201d."],
      [11, "mdm-blank", ""],
    ],
    dom: (page) => quietPlaces(page),
    domExpected: ["seam", "seam"],
  },
  {
    id: "NB01",
    name: "a line of one no-break space is a paragraph and keeps its row, where a line of spaces is the gap (G046)",
    text: "Above.\n\n\u00a0\n\nBelow.\n  \nEnd.\n",
    rows: [
      [1, "", "Above."],
      [2, "mdm-blank", ""],
      [3, "", "\u00a0"],
      [4, "mdm-blank", ""],
      [5, "", "Below."],
      [6, "mdm-blank", "  "],
      [7, "", "End."],
      [8, "mdm-blank", ""],
    ],
    dom: (page) => page.evaluate(() => document.querySelectorAll("#app .cm-line.mdm-blank").length),
    domExpected: 4,
  },
  {
    id: "WS01",
    name: "the whitespace a reader drops is not drawn: before a paragraph's lines and a heading, the tab after a >, the columns of indented code and the indent a fence shares with its body (G041)",
    text:
      "Plain paragraph.\n   and its second line.\n\n   Indented by three.\n\n   # Three spaces\n\n" +
      "  Setext\n  heading\n  =======\n\n> Space quote\n\n>\tTab quote\n\n" +
      "  ```\n  aaa\n    aaa\n  aaa\n  ```\n\n    indented code\n\tindented by a tab\n\n- item\n     continued far in\n",
    rows: [
      [1, "", "Plain paragraph."],
      [2, "", "and its second line."],
      [3, "mdm-blank", ""],
      [4, "", "Indented by three."],
      [5, "mdm-blank", ""],
      [6, "mdm-h1", "Three spaces"],
      [7, "mdm-blank", ""],
      [8, "mdm-h1 mdm-h-first", "Setext"],
      // The rule of the heading under its last line of text, the underline
      // set in two spaces notwithstanding.
      [9, "mdm-h1 mdm-h-last", "heading"],
      [11, "mdm-blank", ""],
      [12, "mdm-quote-1", "Space quote"],
      [13, "mdm-blank", ""],
      [14, "mdm-quote-1", "Tab quote"],
      [15, "mdm-blank", ""],
      [17, "mdm-code-line mdm-code-first", "aaa"],
      [18, "mdm-code-line", "  aaa"],
      [19, "mdm-code-line mdm-code-last", "aaa"],
      [21, "mdm-blank", ""],
      [22, "mdm-code-line mdm-code-first", "indented code"],
      [23, "mdm-code-line mdm-code-last", "indented by a tab"],
      [24, "mdm-blank", ""],
      [25, "mdm-li", "\u2022 item"],
      [26, "mdm-li", "continued far in"],
      [27, "mdm-blank", ""],
    ],
    // Under the caret the whitespace is back: a line of prose by itself, the
    // lines of indented code all at once, so the code never stands at two
    // insets.
    dom: async (page) => {
      const line = (n) =>
        page.evaluate((k) => {
          const { view } = window.__mdm;
          const at = view.state.doc.line(k);
          const dom = view.domAtPos(at.from).node;
          return (dom.nodeType === 1 ? dom : dom.parentElement).closest(".cm-line").textContent;
        }, n);
      const caret = (n) =>
        page.evaluate((k) => {
          const { view } = window.__mdm;
          view.focus();
          view.dispatch({ selection: { anchor: view.state.doc.line(k).to } });
        }, n);
      await caret(4);
      await new Promise((r) => setTimeout(r, 150));
      const prose = [await line(2), await line(4)];
      await caret(22);
      await new Promise((r) => setTimeout(r, 150));
      return { prose, code: [await line(22), await line(23)], proseAfter: await line(4) };
    },
    domExpected: {
      prose: ["and its second line.", "   Indented by three."],
      code: ["    indented code", "\tindented by a tab"],
      proseAfter: "Indented by three.",
    },
  },
  {
    id: "SC01",
    name: "a bidi override, a soft hyphen and a zero-width space are drawn as the page draws them, and named under the caret (G058)",
    text: "A\u202eb c\n\nsoft\u00adhyphen and zero\u200bwidth\n",
    rows: [
      [1, "", "A\u202eb c"],
      [2, "mdm-blank", ""],
      [3, "", "soft\u00adhyphen and zero\u200bwidth"],
      [4, "mdm-blank", ""],
    ],
    dom: async (page) => {
      const marks = () =>
        page.evaluate(() =>
          Array.from(document.querySelectorAll("#app .mdm-special")).map((el) => el.textContent + " " + el.title)
        );
      const reading = await marks();
      await page.evaluate(() => {
        const { view } = window.__mdm;
        view.focus();
        view.dispatch({ selection: { anchor: view.state.doc.line(3).to } });
      });
      await new Promise((r) => setTimeout(r, 150));
      // In the brass the marks of a line are drawn in.
      const brass = await page.evaluate(() => {
        const probe = document.createElement("span");
        probe.style.color = "var(--mdm-line-ink)";
        document.getElementById("app").appendChild(probe);
        const same =
          getComputedStyle(probe).color === getComputedStyle(document.querySelector("#app .mdm-special")).color;
        probe.remove();
        return same;
      });
      return { reading, caret: await marks(), brass };
    },
    domExpected: {
      brass: true,
      reading: [],
      caret: ["\u2022 U+00AD soft hyphen", "\u2022 U+200B zero-width space"],
    },
  },
  {
    id: "T01",
    name: "the three thematic breaks are rules, numbered in the margin",
    text: "***\n\n---\n\n___\n",
    rows: [
      [1, "mdm-hr", "⟦hr⟧"],
      [2, "mdm-blank", ""],
      [3, "mdm-hr", "⟦hr⟧"],
      [4, "mdm-blank", ""],
      [5, "mdm-hr", "⟦hr⟧"],
      [6, "mdm-blank", ""],
    ],
  },
  {
    id: "Q01",
    name: "a quote of two paragraphs keeps its bar and hides the marks",
    text: "> First paragraph of the quote.\n>\n> Second paragraph of the quote.\n",
    rows: [
      [1, "mdm-quote", "First paragraph of the quote."],
      [2, "mdm-quote", ""],
      [3, "mdm-quote", "Second paragraph of the quote."],
      [4, "mdm-blank", ""],
    ],
  },
  {
    id: "Q03",
    name: "nested quotes wear one bar per level, in and out again",
    text: "> Level one\n>\n> > Level two\n> >\n> > > Level three\n> >\n> > Back to two\n>\n> Back to one\n",
    rows: [
      [1, "mdm-quote mdm-quote-1", "Level one"],
      [2, "mdm-quote mdm-quote-1 mdm-blank", ""],
      [3, "mdm-quote mdm-quote-2", "Level two"],
      [4, "mdm-quote mdm-quote-2 mdm-blank", ""],
      [5, "mdm-quote mdm-quote-3", "Level three"],
      [6, "mdm-quote mdm-quote-2 mdm-blank", ""],
      [7, "mdm-quote mdm-quote-2", "Back to two"],
      [8, "mdm-quote mdm-quote-1 mdm-blank", ""],
      [9, "mdm-quote mdm-quote-1", "Back to one"],
      [10, "mdm-blank", ""],
    ],
  },
  {
    id: "Q05",
    name: "a quote holds every block inside its bar",
    text:
      "> ## Heading in a quote\n>\n> - item one\n> - item two\n>\n> ```python\n> print(\"code in a quote\")\n> ```\n>\n" +
      "> | a | b |\n> |---|---|\n> | 1 | 2 |\n>\n> $$\n> \\int_0^1 x\\,dx = \\tfrac12\n> $$\n>\n> - [ ] a task in a quote\n>\n> ---\n",
    rows: [
      [1, "mdm-quote mdm-quote-1 mdm-h mdm-h2", "Heading in a quote"],
      [2, "mdm-quote mdm-quote-1 mdm-blank", ""],
      [3, "mdm-quote mdm-quote-1 mdm-li", "• item one"],
      [4, "mdm-quote mdm-quote-1 mdm-li", "• item two"],
      [5, "mdm-quote mdm-quote-1 mdm-blank", ""],
      [7, "mdm-quote mdm-quote-1 mdm-code-line mdm-code-first mdm-code-last", "print(\"code in a quote\")"],
      [9, "mdm-quote mdm-quote-1 mdm-blank", ""],
      [10, "mdm-quote mdm-quote-1 mdm-table", "ab12"],
      [13, "mdm-quote mdm-quote-1 mdm-blank", ""],
      [14, "mdm-quote mdm-quote-1 mdm-math", "⟦math:\\int_0^1 x\\,dx = \\tfrac12⟧"],
      [17, "mdm-quote mdm-quote-1 mdm-blank", ""],
      [18, "mdm-quote mdm-quote-1 mdm-li", "☐ a task in a quote"],
      [19, "mdm-quote mdm-quote-1 mdm-blank", ""],
      [20, "mdm-quote mdm-quote-1 mdm-hr", "⟦hr⟧"],
      [21, "mdm-blank", ""],
    ],
  },
  {
    id: "Q08",
    name: "a quote inside a callout and a callout inside a quote wear both bars",
    text: "::: {.callout-note}\n> A quote inside a note.\n:::\n\n> ::: {.callout-warning}\n> A warning inside a quote.\n> :::\n",
    rows: [
      [1, "mdm-co-line mdm-co--note mdm-co-fence", "::: {.callout-note}"],
      [2, "mdm-co-line mdm-co--note mdm-quote mdm-quote-1", "A quote inside a note."],
      [3, "mdm-co-line mdm-co--note mdm-co-fence", ":::"],
      [4, "mdm-blank", ""],
      [5, "mdm-quote mdm-quote-1 mdm-co-line mdm-co--warning mdm-co-fence", "::: {.callout-warning}"],
      [6, "mdm-quote mdm-quote-1 mdm-co-line mdm-co--warning", "A warning inside a quote."],
      [7, "mdm-quote mdm-quote-1 mdm-co-line mdm-co--warning mdm-co-fence", ":::"],
      [8, "mdm-blank", ""],
    ],
  },
  {
    id: "D03",
    name: "a callout inside a callout takes its own kind and both bars",
    text: ":::: {.callout-warning}\nOuter warning.\n\n::: {.callout-note}\nInner note.\n:::\n\nBack in the warning.\n::::\n",
    rows: [
      [1, "mdm-co-line mdm-co--warning mdm-co-fence", ":::: {.callout-warning}"],
      [2, "mdm-co-line mdm-co--warning", "Outer warning."],
      [3, "mdm-co-line mdm-co--warning mdm-blank", ""],
      [4, "mdm-co-line mdm-co--note mdm-co-fence", "::: {.callout-note}"],
      [5, "mdm-co-line mdm-co--note", "Inner note."],
      [6, "mdm-co-line mdm-co--note mdm-co-fence", ":::"],
      [7, "mdm-co-line mdm-co--warning mdm-blank", ""],
      [8, "mdm-co-line mdm-co--warning", "Back in the warning."],
      [9, "mdm-co-line mdm-co--warning mdm-co-fence", "::::"],
      [10, "mdm-blank", ""],
    ],
  },
  {
    id: "D04",
    name: "a callout holds a list, a card, an equation and a table inside its bar",
    text: "::: {.callout-note}\n- one\n- two\n\n```python\nprint(\"inside a callout\")\n```\n\n$$\n\\sum_{i=1}^n i\n$$\n\n| a | b |\n|---|---|\n| 1 | 2 |\n:::\n",
    rows: [
      [1, "mdm-co-line mdm-co--note mdm-co-fence", "::: {.callout-note}"],
      [2, "mdm-co-line mdm-co--note mdm-li", "• one"],
      [3, "mdm-co-line mdm-co--note mdm-li", "• two"],
      [4, "mdm-co-line mdm-co--note mdm-blank", ""],
      [6, "mdm-co-line mdm-co--note mdm-code-line mdm-code-first mdm-code-last", "print(\"inside a callout\")"],
      [8, "mdm-co-line mdm-co--note mdm-blank", ""],
      [9, "mdm-co-line mdm-co--note mdm-math", "⟦math:\\sum_{i=1}^n i⟧"],
      [12, "mdm-co-line mdm-co--note mdm-blank", ""],
      [13, "mdm-co-line mdm-co--note mdm-table", "ab12"],
      [16, "mdm-co-line mdm-co--note mdm-co-fence", ":::"],
      [17, "mdm-blank", ""],
    ],
  },
  {
    id: "M10",
    name: "a display equation in a list item and in a quote is drawn, the quote's inside its bar",
    text: "- An item with a block:\n\n  $$\n  a^2 + b^2 = c^2\n  $$\n\n> $$\n> \\oint_C \\mathbf{F} \\cdot d\\mathbf{r} = 0\n> $$\n",
    rows: [
      [1, "mdm-li", "• An item with a block:"],
      [2, "mdm-li mdm-blank", ""],
      [3, "mdm-math", "⟦math:a^2 + b^2 = c^2⟧"],
      [6, "mdm-blank", ""],
      [7, "mdm-quote mdm-quote-1 mdm-math", "⟦math:\\oint_C \\mathbf{F} \\cdot d\\mathbf{r} = 0⟧"],
      [10, "mdm-blank", ""],
    ],
  },
  {
    id: "L01",
    name: "bullet items draw a bullet for any marker",
    text: "- dash\n* star\n+ plus\n",
    rows: [
      [1, "mdm-li", "• dash"],
      [2, "mdm-li", "• star"],
      [3, "mdm-li", "• plus"],
      [4, "mdm-blank", ""],
    ],
  },
  {
    id: "L02",
    name: "ordered items show the number the list gives them, not the one typed",
    text: "1. first\n1. second\n1. third\n",
    rows: [
      [1, "mdm-li", "1. first"],
      [2, "mdm-li", "2. second"],
      [3, "mdm-li", "3. third"],
      [4, "mdm-blank", ""],
    ],
  },
  {
    id: "L14",
    name: "an item whose first line opens a rule or an equation keeps its bullet",
    text: "- ***\n- $$\n  x^2\n  $$\n- the last item\n",
    rows: [
      [1, "mdm-hr mdm-li", "• ⟦hr⟧"],
      [2, "mdm-math mdm-li", "• ⟦math:x^2⟧"],
      [5, "mdm-li", "• the last item"],
      [6, "mdm-blank", ""],
    ],
  },
  {
    id: "L14b",
    name: "an item whose first line opens a fence keeps its bullet, beside the card",
    text: "- ```js\n  let first = 1;\n  ```\n- the last item\n",
    rows: [
      [2, "mdm-li mdm-code-line mdm-code-first mdm-code-last", "• let first = 1;"],
      [4, "mdm-li", "• the last item"],
      [5, "mdm-blank", ""],
    ],
  },
  {
    id: "L06",
    name: "five levels of mixed lists, each set in one more step",
    text:
      "- level one bullet\n  1. level two number\n     - level three bullet\n       1. level four number\n" +
      "          - level five bullet with a long line of text that must wrap in a narrow pane and hang under its own marker rather than under the bullet of level one\n",
    rows: [
      [1, "mdm-li", "• level one bullet"],
      [2, "mdm-li", "1. level two number"],
      [3, "mdm-li", "• level three bullet"],
      [4, "mdm-li", "1. level four number"],
      [5, "mdm-li", "• level five bullet with a long line of text that must wrap in a narrow pane and hang under its own marker rather than under the bullet of level one"],
      [6, "mdm-blank", ""],
    ],
  },
  {
    id: "L07",
    name: "an item holding paragraphs, a card, a quote and a table, all set in with it",
    text:
      "1. The first paragraph of the item.\n\n   The second paragraph of the same item.\n\n   ```js\n   console.log(\"code inside a list item\");\n   ```\n\n" +
      "   > A quote inside the item.\n\n   | x | y |\n   |---|---|\n   | 1 | 2 |\n\n2. The next item.\n",
    rows: [
      [1, "mdm-li", "1. The first paragraph of the item."],
      [2, "mdm-li mdm-blank", ""],
      [3, "mdm-li", "The second paragraph of the same item."],
      [4, "mdm-li mdm-blank", ""],
      [6, "mdm-li mdm-code-line mdm-code-first mdm-code-last", "console.log(\"code inside a list item\");"],
      [8, "mdm-li mdm-blank", ""],
      [9, "mdm-li mdm-quote mdm-quote-1", "A quote inside the item."],
      [10, "mdm-li mdm-blank", ""],
      [11, "mdm-li mdm-table", "xy12"],
      [14, "mdm-blank", ""],
      [15, "mdm-li", "2. The next item."],
      [16, "mdm-blank", ""],
    ],
  },
  {
    id: "L15",
    name: "a blank line inside an item is the gap a blank line is",
    text: "- First paragraph of the item.\n\n  Second paragraph of the same item.\n- Next item\n",
    rows: [
      [1, "mdm-li", "• First paragraph of the item."],
      [2, "mdm-li mdm-blank", ""],
      [3, "mdm-li", "Second paragraph of the same item."],
      [4, "mdm-li", "• Next item"],
      [5, "mdm-blank", ""],
    ],
  },
  {
    id: "MU01",
    name: "a score in a list item and in a quote is engraved from its whole source, inside the frame",
    text: "- A tune in a list:\n\n  ```abc\n  X:1\n  K:C\n  CDEF GABc|\n  ```\n\n> ```abc\n> X:2\n> K:G\n> GABc dedB|\n> ```\n",
    scores: 2,
    rows: [
      [1, "mdm-li", "• A tune in a list:"],
      [2, "mdm-li mdm-blank", ""],
      [3, "mdm-li mdm-score score", "⟦score⟧"],
      [8, "mdm-blank", ""],
      [9, "mdm-quote mdm-quote-1 mdm-score score", "⟦score⟧"],
      [14, "mdm-blank", ""],
    ],
  },
  {
    id: "F06",
    name: "an empty fence is drawn as an empty card, numbered by its first line",
    text: "Before\n\n```\n```\n\nAfter\n",
    rows: [
      [1, "", "Before"],
      [2, "mdm-blank", ""],
      [3, "mdm-empty-card", ""],
      [5, "mdm-blank", ""],
      [6, "", "After"],
      [7, "mdm-blank", ""],
    ],
  },
  {
    id: "F07",
    name: "a fence of three lines in a quote is one card of three, its marks hidden",
    text: "> ```\n> one\n>\n> three\n> ```\n",
    rows: [
      [2, "mdm-quote mdm-quote-1 mdm-code-line mdm-code-first", "one"],
      [3, "mdm-quote mdm-quote-1 mdm-code-line", ""],
      [4, "mdm-quote mdm-quote-1 mdm-code-line mdm-code-last", "three"],
      [6, "mdm-blank", ""],
    ],
  },
  {
    id: "M10b",
    name: "a display equation of two lines in a quote and in an item is typeset without the marks",
    text: "> $$\n> x^2\n> y^2\n> $$\n\n- item\n\n  $$\n  a^2\n  b^2\n  $$\n",
    rows: [
      [1, "mdm-quote mdm-quote-1 mdm-math", "⟦math:x^2\ny^2⟧"],
      [5, "mdm-blank", ""],
      [6, "mdm-li", "• item"],
      [7, "mdm-li mdm-blank", ""],
      [8, "mdm-li mdm-math", "⟦math:a^2\nb^2⟧"],
      [12, "mdm-blank", ""],
    ],
  },
  {
    id: "H09b",
    name: "a setext heading of two lines is one heading, the air above the first and the rule under the last",
    text: "First line\nsecond line\n===\n\nAfter.\n",
    rows: [
      [1, "mdm-h mdm-h1 mdm-h-first", "First line"],
      [2, "mdm-h mdm-h1 mdm-h-last", "second line"],
      [4, "mdm-blank", ""],
      [5, "", "After."],
      [6, "mdm-blank", ""],
    ],
  },
  {
    id: "TB09",
    name: "a table inside an item is drawn inside the item",
    text: "- Item with a table:\n\n  | k | v |\n  |---|---|\n  | 1 | 2 |\n",
    rows: [
      [1, "mdm-li", "• Item with a table:"],
      [2, "mdm-li mdm-blank", ""],
      [3, "mdm-li mdm-table", "kv12"],
      [6, "mdm-blank", ""],
    ],
  },
  {
    id: "TL01",
    name: "task items draw their boxes, checked by x or X",
    text: "- [ ] to do\n- [x] done\n- [X] done with a capital\n",
    rows: [
      [1, "mdm-li", "☐ to do"],
      [2, "mdm-li", "☑ done"],
      [3, "mdm-li", "☑ done with a capital"],
      [4, "mdm-blank", ""],
    ],
  },
  {
    id: "F01",
    name: "a fenced code block is a card of its lines with the fences hidden",
    text: "```python\ndef f(x):\n    return x ** 2\n```\n",
    rows: [
      [2, "mdm-code-line mdm-code-first", "def f(x):"],
      [3, "mdm-code-line mdm-code-last", "    return x ** 2"],
      [5, "mdm-blank", ""],
    ],
  },
  {
    id: "TB01",
    name: "a pipe table is drawn as a table, numbered by its first line",
    text: "| Left | Right |\n|:-----|------:|\n| a    | 1     |\n",
    rows: [
      [1, "mdm-table", "LeftRighta1"],
      [4, "mdm-blank", ""],
    ],
  },
  {
    id: "TB10",
    name: "empty cells keep their column",
    text: "| a | b | c |\n|---|---|---|\n|   |   |   |\n| x |   | z |\n",
    rows: [
      [1, "mdm-table", "abcxz"],
      [5, "mdm-blank", ""],
    ],
    dom: async (page) =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll("#app .mdm-table tbody tr")).map((tr) =>
          Array.from(tr.children).map((td) => td.textContent)
        )
      ),
    domExpected: [["", "", ""], ["x", "", "z"]],
  },
  {
    id: "TB05",
    name: "a row is fitted to the header: a short one given empty cells, a long one losing the excess (GFM ex. 204)",
    text: "| one | two | three |\n|-----|-----|-------|\n| a | b |\n| a | b | c | d | e |\n",
    rows: [
      [1, "mdm-table", "onetwothreeababc"],
      [5, "mdm-blank", ""],
    ],
    dom: tableCells,
    domExpected: [["a", "b", ""], ["a", "b", "c"]],
  },
  {
    id: "TB02",
    name: "a table without its outer pipes is the same table (GFM ex. 199)",
    text: "Name | Value\n-|-\nalpha | 1\nbeta | 2\n",
    rows: [
      [1, "mdm-table", "NameValuealpha1beta2"],
      [5, "mdm-blank", ""],
    ],
    dom: tableCells,
    domExpected: [["alpha", "1"], ["beta", "2"]],
  },
  {
    id: "TB04",
    name: "a <br> in a cell is a line break, as the page writes it (G020)",
    text: "| a | b |\n|---|---|\n| break | first<br>second |\n| tag | <b>kept</b> |\n",
    rows: [
      [1, "mdm-table", "abbreakfirstsecondtag<b>kept</b>"],
      [5, "mdm-blank", ""],
    ],
    // The break is a real <br>; another raw tag stays as written, as in the
    // prose.
    dom: async (page) =>
      page.evaluate(() => Array.from(document.querySelectorAll("#app .mdm-table td")).map((td) => td.innerHTML)),
    domExpected: ["break", "first<br>second", "tag", "&lt;b&gt;kept&lt;/b&gt;"],
  },
  {
    id: "TB11",
    name: "a pipe inside inline maths does not split the cell: the formula is the cell's, as Pandoc reads it (G011)",
    text: "| name | formula |\n|------|---------|\n| magnitude | $|x|$ |\n| norm | $\\lVert v \\rVert$ |\n",
    rows: [
      [1, "mdm-table", "nameformulamagnitude⟦math:|x|⟧norm⟦math:\\lVert v \\rVert⟧"],
      [5, "mdm-blank", ""],
    ],
    // A cell holding maths answers with the formula's source (KaTeX's own
    // annotation), the way rows() names an equation.
    dom: async (page) =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll("#app .mdm-table tbody tr")).map((tr) =>
          Array.from(tr.children).map((td) => {
            const ann = td.querySelector(".mdm-math annotation");
            return ann ? "⟦math:" + ann.textContent + "⟧" : td.textContent;
          })
        )
      ),
    domExpected: [["magnitude", "⟦math:|x|⟧"], ["norm", "⟦math:\\lVert v \\rVert⟧"]],
  },
  {
    id: "TB12",
    name: "a cell reads its entities, its raw HTML, its escapes and its references as the prose does (G002, G004, G009)",
    text:
      "| entity | html | escape | reference |\n|--------|------|--------|-----------|\n" +
      "| &copy; 1741 | line<br>two | \\*literal\\* | [the reference][ref] |\n\n" +
      '[ref]: https://example.com/ref "The reference title"\n',
    rows: [
      [1, "mdm-table", "entityhtmlescapereference© 1741linetwo*literal*the reference"],
      [4, "mdm-blank", ""],
      // The definition at the foot is out of sight with the blank line
      // before it, as the page leaves it out (HC06).
      [6, "mdm-blank", ""],
    ],
    // What Pandoc gives for this row, read from `pandoc -f
    // markdown-blank_before_header-blank_before_blockquote+autolink_bare_uris
    // -t html` (3.8.3):
    //   <td>© 1741</td>
    //   <td>line<br>two</td>
    //   <td>*literal*</td>
    //   <td><a href="https://example.com/ref" title="The reference
    //   title">the reference</a></td>
    // The editor puts the destination in the tooltip and the Markdown title
    // beside it (data-mdm-title), which is the pair a link in the prose
    // carries.
    dom: async (page) =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll("#app .mdm-table tbody tr")).map((tr) =>
          Array.from(tr.children).map((td) => {
            const link = td.querySelector(".mdm-link");
            if (link) {
              return (
                td.textContent +
                " → " +
                link.title.split("\n")[0] +
                (link.getAttribute("data-mdm-title") ? ' "' + link.getAttribute("data-mdm-title") + '"' : "")
              );
            }
            return td.innerHTML;
          })
        )
      ),
    domExpected: [
      ["© 1741", "line<br>two", "*literal*", 'the reference → https://example.com/ref "The reference title"'],
    ],
  },
  {
    id: "TB12c",
    name: "a note, a citation and raw TeX in a cell are drawn as the prose draws them (PX01, PX04, G013)",
    text: "| note | cite | tex |\n|---|---|---|\n| A claim[^1] | [@knuth, p. 3] | \\emph{x} |\n\n[^1]: The note.\n",
    rows: [
      [1, "mdm-table", "notecitetexA claim1[@knuth, p. 3]\\emph{x}"],
      [4, "mdm-blank", ""],
      [5, "mdm-note-line", "1 The note."],
      [6, "mdm-blank", ""],
    ],
    // Pandoc, same reader: <td>A claim<a href="#fn1" class="footnote-ref"
    // ...><sup>1</sup></a></td>, <td><span class="citation"
    // data-cites="knuth">[@knuth, p. 3]</span></td>, and <td></td> for the
    // raw TeX, which the HTML writer leaves out altogether. The cell says
    // what the TeX is rather than drawing it as words, as the prose does.
    dom: async (page) =>
      page.evaluate(() => Array.from(document.querySelectorAll("#app .mdm-table tbody td")).map((td) => td.innerHTML)),
    domExpected: [
      'A claim<span class="mdm-note-ref mdm-sup" title="Footnote 1">1</span>',
      '<span class="mdm-cite" title="Citation [@knuth, p. 3]">[@knuth, p. 3]</span>',
      '<span class="mdm-rawtex" title="Raw TeX: set only in a PDF typeset with LaTeX">\\emph{x}</span>',
    ],
  },
  {
    id: "TB12b",
    name: "a destination in angle brackets is the address inside them in a cell as well (G006)",
    text: "| picture | link |\n|---|---|\n| ![Cell](<img/brass.png>) | [cell link](<my page.html>) |\n",
    seed: { docBase: "https://vsc.test/home/me/papers" },
    rows: [
      [1, "mdm-table", "picturelink⟦img:Cell⟧cell link"],
      [4, "mdm-blank", ""],
    ],
    // Pandoc, same reader: <td><img src="img/brass.png" alt="Cell" /></td>
    // and <td><a href="my%20page.html">cell link</a></td>. The address is
    // kept as written here, the percent-encoding being the writer's.
    dom: async (page) =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll("#app .mdm-table tbody td")).map((td) => {
          const img = td.querySelector("img");
          if (img) return "img src=" + img.getAttribute("src") + " alt=" + img.alt;
          const link = td.querySelector(".mdm-link");
          return link ? td.textContent + " → " + link.title.split("\n")[0] : td.textContent;
        })
      ),
    domExpected: [
      "img src=https://vsc.test/home/me/papers/img/brass.png alt=Cell",
      "cell link → my page.html",
    ],
  },
  {
    id: "TB03",
    name: "an escaped pipe is text, and a pipe inside a code span is the code's (Pandoc), escaped or not",
    text:
      "| Expression | Meaning |\n|------------|---------|\n| a \\| b | escaped pipe |\n" +
      "| `a \\| b` | pipe in code, escaped |\n| `x || y` | unescaped pipes in code |\n",
    rows: [
      [1, "mdm-table", "ExpressionMeaninga | bescaped pipea \\| bpipe in code, escapedx || yunescaped pipes in code"],
      [6, "mdm-blank", ""],
    ],
    dom: tableCells,
    domExpected: [["a | b", "escaped pipe"], ["a \\| b", "pipe in code, escaped"], ["x || y", "unescaped pipes in code"]],
  },
  {
    id: "TB13",
    name: "a cell written as a list draws the prose's box and bullet, a line at a time past a <br>, and a number with no box as written",
    // MDM's reading and not Markdown's (cellItems in main.js), taken on the
    // owner's word of 2026-10-02: Pandoc 3.8.3 prints every one of these
    // cells as the characters it is, with the export's reader and with
    // `-f gfm`, and mdm.lua sets them as drawn here (html.test.js and
    // render.test.js hold the page and the paper to it). The escaped bullet
    // is text here and a bullet on the page, which cannot tell `\-` from
    // `-` (noted beside cellItems).
    text:
      "| tasks | bullets |\n|---|---|\n| - [ ] task1 | - bullet1 |\n" +
      "| - [x] task2<br>1. [ ] three | * b2<br> + b3 |\n| \\- escaped | 1. plain |\n",
    rows: [
      [1, "mdm-table", "tasksbullets☐ task1• bullet1☑ task2☐ three• b2• b3- escaped1. plain"],
      [6, "mdm-blank", ""],
    ],
    // Each cell as its pieces: a box as [ ] or [x], the half em after it as
    // _, a bullet, a line break as ⏎, and the text.
    dom: async (page) =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll("#app .mdm-table tbody td")).map((td) =>
          Array.from(td.childNodes)
            .map((n) =>
              n.nodeType === 3
                ? n.textContent
                : n.matches("input.mdm-task")
                  ? n.checked ? "[x]" : "[ ]"
                  : n.matches(".mdm-li-gap")
                    ? "_"
                    : n.matches(".mdm-bullet")
                      ? "•"
                      : n.tagName === "BR"
                        ? "⏎"
                        : n.outerHTML
            )
            .join("")
        )
      ),
    domExpected: ["[ ]_task1", "• bullet1", "[x]_task2⏎[ ]_three", "• b2⏎• b3", "- escaped", "1. plain"],
  },
  {
    id: "M01",
    name: "inline maths is typeset, dollars hidden",
    text: "Euler: $e^{i\\pi} + 1 = 0$, a fraction $\\frac{a}{b}$.\n",
    rows: [
      [1, "", "Euler: ⟦math:e^{i\\pi} + 1 = 0⟧, a fraction ⟦math:\\frac{a}{b}⟧."],
      [2, "mdm-blank", ""],
    ],
  },
  {
    id: "M04",
    name: "a display block is drawn under its hidden source, numbered by its first line",
    text: "$$\na^2 + b^2 = c^2\n$$\n",
    rows: [
      [1, "mdm-math mdm-math--block", "⟦math:a^2 + b^2 = c^2⟧"],
      [4, "mdm-blank", ""],
    ],
  },
  {
    id: "M11",
    name: "a closer with a label after it closes the block, the equation numbered in the label's place, and the next block is its own (G052)",
    text: "$$\nE = mc^2\n$$ {#eq-mass}\n$$\nF = ma\n$$\n",
    // The label is the equation's number on the page and none of its text
    // (the equations pass in mdm.lua), so the number is drawn beside the
    // equation and nothing under it. Until 2026-09-30 the label was drawn as
    // nothing and the equation had no number, on the belief that the page
    // printed none of it; it printed the label as text and "?@eq-mass" for
    // the references.
    rows: [
      [1, "mdm-math mdm-math--block mdm-math--numbered", "⟦math:E = mc^2⟧(1)"],
      [4, "mdm-math mdm-math--block", "⟦math:F = ma⟧"],
      [7, "mdm-blank", ""],
    ],
  },
  {
    id: "M12",
    name: "prose after the closer is drawn under the equation, its marks read",
    text: "$$\na^2 + b^2 = c^2\n$$ where *c* is the hypotenuse.\n",
    rows: [
      [1, "mdm-math mdm-math--block", "⟦math:a^2 + b^2 = c^2⟧where c is the hypotenuse."],
      [4, "mdm-blank", ""],
    ],
    dom: async (page) => page.evaluate(() => document.querySelector("#app .mdm-math-tail em").textContent),
    domExpected: "c",
  },
  {
    id: "D01",
    name: "a callout wears its kind, its fences small",
    text: "::: {.callout-warning title=\"Careful\"}\nA warning with a title.\n:::\n",
    rows: [
      [1, "mdm-co-line mdm-co--warning mdm-co-first mdm-co-fence", "::: {.callout-warning title=\"Careful\"}"],
      [2, "mdm-co-line mdm-co--warning", "A warning with a title."],
      [3, "mdm-co-line mdm-co--warning mdm-co-last mdm-co-fence", ":::"],
      [4, "mdm-blank", ""],
    ],
  },
  {
    id: "D05",
    // The page prints none of a div's code, so neither does the editor while
    // you read (the owner, 2026-11-26): its ::: lines are no rows at all,
    // where they were small pale rows until then.
    name: "a fenced div that is no callout is drawn bare, its code out of sight while you read (G051)",
    text: "::: {.column width=\"50%\"}\nA generic div.\n:::\n\n::: {#refs}\nA div with an id.\n:::\n",
    rows: [
      [2, "", "A generic div."],
      [4, "mdm-blank", ""],
      [6, "", "A div with an id."],
      [8, "mdm-blank", ""],
    ],
    // No bar, no tint: not a callout line among them.
    dom: async (page) => page.evaluate(() => document.querySelectorAll("#app .cm-line.mdm-co-line").length),
    domExpected: 0,
  },
  {
    id: "D08",
    // Bootstrap's alignment classes, which the page carries on the div: its
    // paragraphs and headings take the side, in braces or as Pandoc's single
    // bare word, and a class written inside a quoted value names nothing.
    name: "a fenced div of .text-center or .text-end aligns its paragraphs and headings, as the page does",
    text:
      "::: {.text-center}\nCentered.\n\n## A heading\n:::\n\n::: text-end\nAt the right.\n:::\n\n" +
      "::: {title=\".text-end\"}\nNamed in a value.\n:::\n",
    rows: [
      [2, "mdm-div--center", "Centered."],
      [3, "mdm-blank", ""],
      [4, "mdm-h mdm-div--center", "A heading"],
      [6, "mdm-blank", ""],
      [8, "mdm-div--right", "At the right."],
      [10, "mdm-blank", ""],
      [12, "", "Named in a value."],
      [14, "mdm-blank", ""],
    ],
    dom: async (page) =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll("#app .cm-content > .cm-line"))
          .filter((l) => l.textContent.trim())
          .map((l) => [l.textContent, getComputedStyle(l).textAlign])
      ),
    domExpected: [
      ["Centered.", "center"],
      ["A heading", "center"],
      ["At the right.", "right"],
      ["Named in a value.", "justify"],
    ],
  },
  {
    id: "D06",
    name: "an opener with colons after its attributes, or a brace inside a quoted value, is a callout (Pandoc, G053)",
    text: "::: {.callout-tip} :::\nTrailing colons.\n:::\n\n::: {.callout-important title=\"Braces {inside}\"}\nBraces.\n:::\n",
    rows: [
      [1, "mdm-co-line mdm-co--tip mdm-co-first mdm-co-fence", "::: {.callout-tip} :::"],
      [2, "mdm-co-line mdm-co--tip", "Trailing colons."],
      [3, "mdm-co-line mdm-co--tip mdm-co-last mdm-co-fence", ":::"],
      [4, "mdm-blank", ""],
      [5, "mdm-co-line mdm-co--important mdm-co-first mdm-co-fence", "::: {.callout-important title=\"Braces {inside}\"}"],
      [6, "mdm-co-line mdm-co--important", "Braces."],
      [7, "mdm-co-line mdm-co--important mdm-co-last mdm-co-fence", ":::"],
      [8, "mdm-blank", ""],
    ],
  },
  {
    id: "D07",
    name: "an opener straight under a paragraph line is prose: a fenced div needs a blank line before it (Pandoc, G053)",
    text: "A paragraph line\n::: {.callout-note}\nUnder a paragraph.\n:::\n",
    rows: [
      [1, "", "A paragraph line"],
      [2, "", "::: {.callout-note}"],
      [3, "", "Under a paragraph."],
      [4, "", ":::"],
      [5, "mdm-blank", ""],
    ],
    dom: async (page) => page.evaluate(() => document.querySelectorAll("#app .cm-line.mdm-co-fence, #app .cm-line.mdm-co-line").length),
    domExpected: 0,
  },

  // ---- Code that draws nothing (2026-11-26) ----
  //
  // What the page leaves out altogether is out of sight while you read, and
  // three brass dots in the right margin say it is there (the owner, K1 of
  // design/design-hidden-code.html with his changes). Every row here is the
  // row the page has, measured on Quarto 1.11.9 (tests/tmp/hidden-code/),
  // but for the blank lines: a piece between two blocks leaves the gap two
  // paragraphs leave, one blank row, and one at the head or the foot of a
  // container leaves nothing, where the editor takes out the piece's own
  // lines and nothing more, and keeps every blank line written round it as
  // a row with its number, as it keeps every blank line written anywhere
  // (the owner, 2026-11-27, of `a`, a blank line, a page break, a blank
  // line, `b`: "debe verse como 1 a, 2, 4, 5 b"; CTP9). So the text under a
  // piece set off by a blank line each side stands a row lower than on the
  // page. An empty div with a blank line inside is room for its text
  // (HC15). A page break in the middle of a
  // paragraph splits it with a paragraph's gap, a line with no number and
  // its text out of sight, kept as a line so that it keeps its frame. The
  // numbers jump over what is out of sight (his word: from 2 to 6). The
  // dots are read by where they stand (quietPlaces): on the seam the code
  // leaves, between the row over it and the row under it (his, 2026-11-27:
  // "el icono debería aparecer en el medio entre la línea 2 y la 4"), in a
  // paragraph's gap, beside a row with code inside it.
  {
    id: "HC01",
    name: "an empty div between two paragraphs is out of sight, the blank lines round it kept as rows and the dots beside it",
    text: "Text on line 1\n\n::: {.text-center}\n:::\n\nText on line 6\n",
    rows: [
      [1, "", "Text on line 1"],
      [2, "mdm-blank", ""],
      [5, "mdm-blank", ""],
      [6, "", "Text on line 6"],
      [7, "mdm-blank", ""],
    ],
    dom: (page) =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll("#app .mdm-quiet__dots")).map((d) => d.getAttribute("aria-label") + "|" + d.getAttribute("role"))
      ),
    domExpected: ["Show code|button"],
  },
  {
    id: "HC02",
    name: "a page break is out of sight: between paragraphs, in the middle of one as a paragraph's gap, and at its head as nothing",
    text: "One.\n\n{{< pagebreak >}}\n\nTwo,\nits second row\n{{<pagebreak>}}\nand its third.\n\n{{< pagebreak >}}\nThree.\n",
    rows: [
      [1, "", "One."],
      [2, "mdm-blank", ""],
      [4, "mdm-blank", ""],
      [5, "", "Two,"],
      [6, "", "its second row"],
      [null, "mdm-quiet-gap", ""],
      [8, "", "and its third."],
      [9, "mdm-blank", ""],
      [11, "", "Three."],
      [12, "mdm-blank", ""],
    ],
    dom: (page) => quietPlaces(page),
    domExpected: ["seam", "gap", "seam"],
  },
  {
    id: "HC03",
    name: "a comment, a processing instruction, a definition, raw TeX alone and in a block and a raw block for LaTeX are out of sight",
    text:
      "A.\n\n<!-- a comment\nover two lines -->\n\nB.\n\n<?php echo 1; ?>\n\nC.\n\n[ref]: https://example.org\n\nD.\n\n" +
      "\\newpage\n\nE.\n\n\\begin{center}\nx\n\\end{center}\n\nF.\n\n```{=latex}\n\\vspace{1cm}\n```\n\nG.\n",
    rows: [
      [1, "", "A."],
      [2, "mdm-blank", ""],
      [5, "mdm-blank", ""],
      [6, "", "B."],
      [7, "mdm-blank", ""],
      [9, "mdm-blank", ""],
      [10, "", "C."],
      [11, "mdm-blank", ""],
      [13, "mdm-blank", ""],
      [14, "", "D."],
      [15, "mdm-blank", ""],
      [17, "mdm-blank", ""],
      [18, "", "E."],
      [19, "mdm-blank", ""],
      [23, "mdm-blank", ""],
      [24, "", "F."],
      [25, "mdm-blank", ""],
      [29, "mdm-blank", ""],
      [30, "", "G."],
      [31, "mdm-blank", ""],
    ],
    dom: (page) => quietPlaces(page),
    domExpected: ["seam", "seam", "seam", "seam", "seam", "seam"],
  },
  {
    id: "HC04",
    // An item's own first line carries its marker, and the code on it stays:
    // taking the line would take the bullet (Pending HCP2).
    name: "code that draws nothing is out of sight inside a div, a quote and an item, but not on the line an item opens on",
    text:
      "::: {.text-center}\nCentered.\n\n<!-- in a div -->\n\nStill centered.\n:::\n\n> Quoted one.\n>\n> <!-- in a quote -->\n>\n> Quoted two.\n\n" +
      "- Item\n\n  <!-- in an item -->\n\n  The item again.\n- <!-- on an item's own line -->\n  kept\n",
    rows: [
      [2, "mdm-div--center", "Centered."],
      [3, "mdm-blank", ""],
      [5, "mdm-blank mdm-div-mark", ""],
      [6, "mdm-div--center", "Still centered."],
      [8, "mdm-blank", ""],
      [9, "mdm-quote", "Quoted one."],
      [10, "mdm-blank mdm-quote", ""],
      [12, "mdm-blank mdm-framed mdm-quote", ""],
      [13, "mdm-quote", "Quoted two."],
      [14, "mdm-blank", ""],
      [15, "mdm-li", "\u2022 Item"],
      [16, "mdm-blank mdm-li", ""],
      [18, "mdm-blank mdm-framed mdm-li", ""],
      [19, "mdm-li", "The item again."],
      [20, "mdm-html-line mdm-li", "\u2022 <!-- on an item's own line -->"],
      [21, "mdm-li", "kept"],
      [22, "mdm-blank", ""],
    ],
    dom: (page) => quietPlaces(page),
    domExpected: ["seam", "seam", "seam"],
  },
  {
    id: "HC05",
    // The page's own line, read off it: `An word, and here, C:too.`.
    name: "a comment, a processing instruction and raw TeX inside a line go with the spaces the page drops beside them",
    text: "An <!-- inline --> word, <?pi?> and \\alpha here, C:\\Users\\bach too.\n",
    rows: [
      [1, "", "An word, and here, C:too."],
      [2, "mdm-blank", ""],
    ],
    dom: (page) => quietPlaces(page),
    domExpected: ["inline", "inline", "inline", "inline"],
  },
  {
    id: "HC06",
    // The empty line the file ends on stays, so a click under the text
    // puts the caret there and not into the definitions.
    name: "code at the head or the foot of the document is out of sight, the blank lines beside it kept as rows, and the line the file ends on stays",
    text: "<!-- at the head -->\n\nFirst.\n\nLast.\n\n[a]: https://a.org\n[b]: https://b.org\n",
    rows: [
      [2, "mdm-blank", ""],
      [3, "", "First."],
      [4, "mdm-blank", ""],
      [5, "", "Last."],
      [6, "mdm-blank", ""],
      [9, "mdm-blank", ""],
    ],
    dom: (page) => quietPlaces(page),
    domExpected: ["seam", "seam"],
  },
  {
    id: "HC07",
    // An empty callout draws its box, a raw block for HTML draws its HTML,
    // a comment with markup after it draws the markup, a note is printed at
    // the foot of the page, `#refs` is where the list of works cited goes,
    // and a comment never closed would take the rest of the page with it.
    name: "what the page does draw stays as it is drawn, and has no dots",
    text:
      "::: {.callout-note}\n:::\n\n```{=html}\n<b>raw</b>\n```\n\n<!-- a comment --> <b>and markup</b>\n\n" +
      "A note.[^1]\n\n[^1]: Its text.\n\n::: {#refs}\n:::\n\nLast.\n\n<!-- never closed\n",
    rows: [
      [1, "mdm-co--note mdm-co-fence mdm-co-first", "::: {.callout-note}"],
      [2, "mdm-co--note mdm-co-fence mdm-co-last", ":::"],
      [3, "mdm-blank", ""],
      [5, "mdm-code-line", "<b>raw</b>"],
      [7, "mdm-blank", ""],
      [8, "mdm-html-line", "<!-- a comment --> <b>and markup</b>"],
      [9, "mdm-blank", ""],
      [10, "", "A note.1"],
      [11, "mdm-blank", ""],
      [12, "mdm-note-line", "1 Its text."],
      [13, "mdm-blank", ""],
      [16, "mdm-blank", ""],
      [17, "", "Last."],
      [18, "mdm-blank", ""],
      [19, "mdm-html-line", "<!-- never closed"],
      [20, "mdm-html-line", ""],
    ],
    dom: (page) => quietPlaces(page),
    domExpected: [],
  },
  {
    id: "HC08",
    // Measured: an empty div of a style draws its box, one of a theorem its
    // "Theorem 1", one of a proof its "Proof.", a bare `.callout` a box and
    // `.border` Bootstrap's line; a language, an id that numbers nothing and
    // a side draw nothing. Only what is known to draw nothing goes; the rest
    // is drawn as before, its code out of sight and its blank lines kept.
    name: "an empty div whose attributes may draw is left as it is drawn, and one whose attributes draw nothing is out of sight",
    text:
      "A.\n\n::: {style=\"height: 3em\"}\n:::\n\nB.\n\n::: {#thm-a}\n:::\n\nC.\n\n::: {.proof}\n:::\n\nD.\n\n::: {.callout}\n:::\n\n" +
      "E.\n\n::: {.border}\n:::\n\nF.\n\n::: {#intro lang=en .text-end}\n:::\n\nG.\n",
    rows: [
      [1, "", "A."],
      [2, "mdm-blank", ""],
      [5, "mdm-blank", ""],
      [6, "", "B."],
      [7, "mdm-blank", ""],
      [10, "mdm-blank", ""],
      [11, "", "C."],
      [12, "mdm-blank", ""],
      [15, "mdm-blank", ""],
      [16, "", "D."],
      [17, "mdm-blank", ""],
      [20, "mdm-blank", ""],
      [21, "", "E."],
      [22, "mdm-blank", ""],
      [25, "mdm-blank", ""],
      [26, "", "F."],
      [27, "mdm-blank", ""],
      [30, "mdm-blank", ""],
      [31, "", "G."],
      [32, "mdm-blank", ""],
    ],
    dom: (page) => quietPlaces(page),
    domExpected: ["seam"],
  },
  {
    id: "HC09",
    // The page draws an empty quote as nothing, and an empty div inside a
    // quote as nothing too.
    name: "a quote of nothing but such code is out of sight, and so is an empty div inside a quote",
    text: "Above.\n\n> <!-- a quote of nothing else -->\n\nMiddle.\n\n> Quoted.\n>\n> ::: {.text-center}\n> :::\n\nAfter.\n",
    rows: [
      [1, "", "Above."],
      [2, "mdm-blank", ""],
      [4, "mdm-blank", ""],
      [5, "", "Middle."],
      [6, "mdm-blank", ""],
      [7, "mdm-quote", "Quoted."],
      [8, "mdm-blank mdm-framed mdm-quote", ""],
      [11, "mdm-blank", ""],
      [12, "", "After."],
      [13, "mdm-blank", ""],
    ],
    dom: (page) => quietPlaces(page),
    domExpected: ["seam", "seam"],
  },
  {
    id: "HC10",
    // A blank line at the foot of an item makes the list loose, and the page
    // sets a paragraph's gap between the items; an item of a tight list sets
    // its text bare, and a page break in it leaves no gap (measured).
    name: "code at the foot of an item keeps the gap of a loose list, and a page break in an item of a tight one leaves none",
    text: "Para.\n\n- Two\n\n  [r]: https://x.org\n- Three\n\nTight:\n\n- Text of the item\n  {{< pagebreak >}}\n  more of it\n- Next item\n",
    rows: [
      [1, "", "Para."],
      [2, "mdm-blank", ""],
      [3, "mdm-li", "• Two"],
      [4, "mdm-blank mdm-li", ""],
      [6, "mdm-li", "• Three"],
      [7, "mdm-blank", ""],
      [8, "", "Tight:"],
      [9, "mdm-blank", ""],
      [10, "mdm-li", "• Text of the item"],
      [12, "mdm-li", "more of it"],
      [13, "mdm-li", "• Next item"],
      [14, "mdm-blank", ""],
    ],
    dom: (page) => quietPlaces(page),
    domExpected: ["seam", "seam"],
  },
  {
    id: "HC11",
    // The browser reads `<?` up to the first `>` as a comment: what follows
    // is printed, and so the instruction is drawn as written.
    name: "a processing instruction with a > inside or text after it is drawn, as the page prints part of it",
    text: "A.\n\n<?php if ($a > 1) echo 2; ?>\n\nB.\n\n<?php echo 1; ?> trailing text\n\nC <?pi x > y ?> D.\n",
    rows: [
      [1, "", "A."],
      [2, "mdm-blank", ""],
      [3, "mdm-html-line", "<?php if ($a > 1) echo 2; ?>"],
      [4, "mdm-blank", ""],
      [5, "", "B."],
      [6, "mdm-blank", ""],
      [7, "mdm-html-line", "<?php echo 1; ?> trailing text"],
      [8, "mdm-blank", ""],
      [9, "", "C <?pi x > y ?> D."],
      [10, "mdm-blank", ""],
    ],
    dom: (page) => quietPlaces(page),
    domExpected: [],
  },
  {
    id: "HC12",
    // One space between words where the page collapses the spaces round
    // the code into one, whatever pieces stand together.
    name: "pieces of code inside a line next to each other go together, and leave one space between words, at the end of a line none, in a quote and an item",
    text: "a <!-- c --><?pi?> b\n\nText  <!-- c -->  more.\n\nTail of a row <!-- c -->\n\n> Quoted <!-- c --> line.\n\n- Item <!-- c --> line.\n",
    rows: [
      [1, "", "a b"],
      [2, "mdm-blank", ""],
      [3, "", "Text more."],
      [4, "mdm-blank", ""],
      [5, "", "Tail of a row"],
      [6, "mdm-blank", ""],
      [7, "mdm-quote", "Quoted line."],
      [8, "mdm-blank", ""],
      [9, "mdm-li", "• Item line."],
      [10, "mdm-blank", ""],
    ],
    dom: (page) => quietPlaces(page),
    domExpected: ["inline", "inline", "inline", "inline", "inline"],
  },
  {
    id: "HC13",
    // The owner's own file, 2026-11-26: "el editor no debería ocultar todos
    // los saltos de línea del 2 al 7". The page sets one gap for all of
    // them (measured: `<p>a</p><div style="page-break-after: always;">`
    // `</div><p>b</p>`, Quarto 1.11.9, the shortcode with no spaces read as
    // with them); the editor a row for every blank line, the one under the
    // page break too (the owner, 2026-11-27).
    name: "a piece takes out its own line and no blank line, and every blank line stays a row",
    text: "a\n\n\n\n\n\n\n{{<pagebreak>}}\n\nb\n",
    rows: [
      [1, "", "a"],
      [2, "mdm-blank", ""],
      [3, "mdm-blank", ""],
      [4, "mdm-blank", ""],
      [5, "mdm-blank", ""],
      [6, "mdm-blank", ""],
      [7, "mdm-blank", ""],
      [9, "mdm-blank", ""],
      [10, "", "b"],
      [11, "mdm-blank", ""],
    ],
    dom: (page) => quietPlaces(page),
    domExpected: ["seam"],
  },
  {
    id: "HC14",
    // Each piece goes with its own lines alone: two pieces two blank lines
    // apart are two stretches with the rows between, each with its dots; at
    // the head the dots stand beside the row under what goes.
    name: "pieces apart go each with their own dots, and the blank lines round them, at the head and the foot too, stay rows",
    text: "<!-- head -->\n\n\nFirst.\n\n<!-- one -->\n\n\n<!-- two -->\n\nLast.\n\n\n[a]: https://a.org\n",
    rows: [
      [2, "mdm-blank", ""],
      [3, "mdm-blank", ""],
      [4, "", "First."],
      [5, "mdm-blank", ""],
      [7, "mdm-blank", ""],
      [8, "mdm-blank", ""],
      [10, "mdm-blank", ""],
      [11, "", "Last."],
      [12, "mdm-blank", ""],
      [13, "mdm-blank", ""],
      [15, "mdm-blank", ""],
    ],
    dom: (page) => quietPlaces(page),
    domExpected: ["seam", "seam", "seam", "seam"],
  },
  {
    id: "HC15",
    // The owner, 2026-11-26: "la línea 2 debería aparecer en el editor con
    // la barra vertical pintada, lista para que el usuario ponga el cursor
    // ahí y empiece a textear algo que se va a centrar". The page draws
    // nothing for either div.
    name: "an empty div with a blank line inside is room for its text, the line kept with the div's bar beside it and no dots; one with none goes",
    // A blank line inside what the div holds (a comment over three lines)
    // is the comment's and no room: that div goes whole.
    text: "A.\n\n::: {.text-center}\n\n:::\n\nB.\n\n::: {.text-center}\n:::\n\nC.\n\n::: {.text-center}\n<!-- one\n\ntwo -->\n:::\n\nD.\n",
    rows: [
      [1, "", "A."],
      [2, "mdm-blank", ""],
      [4, "mdm-blank mdm-div-mark mdm-div-mark--first mdm-div-mark--last", ""],
      [6, "mdm-blank", ""],
      [7, "", "B."],
      [8, "mdm-blank", ""],
      [11, "mdm-blank", ""],
      [12, "", "C."],
      [13, "mdm-blank", ""],
      [19, "mdm-blank", ""],
      [20, "", "D."],
      [21, "mdm-blank", ""],
    ],
    dom: (page) => quietPlaces(page),
    domExpected: ["seam", "seam"],
  },
  {
    id: "HC16",
    // The owner, 2026-11-26: "el símbolo > sin más nada debería lucir como
    // en img [a quote's bar], pero solo se ve así cuando el cursor está en
    // la línea de abajo, debería lucir así siempre". A quote of a comment
    // and nothing else still goes. And the bar of a div whose room has a
    // comment under it ends on the room's row, which it was cut short of
    // with its end on the comment's line (HCP11 as it was).
    name: "a > alone is a quote's room and stays, a quote of nothing but a comment goes, and a div's bar ends on the rows that show",
    text: ">\n\nA.\n\n> <!-- only a comment -->\n\nB.\n\n::: {.text-center}\n\n<!-- a note -->\n\n:::\n\nC.\n",
    rows: [
      [1, "mdm-quote", ""],
      [2, "mdm-blank", ""],
      [3, "", "A."],
      [4, "mdm-blank", ""],
      [6, "mdm-blank", ""],
      [7, "", "B."],
      [8, "mdm-blank", ""],
      [10, "mdm-blank mdm-div-mark mdm-div-mark--first", ""],
      [12, "mdm-blank mdm-div-mark mdm-div-mark--last", ""],
      [14, "mdm-blank", ""],
      [15, "", "C."],
      [16, "mdm-blank", ""],
    ],
    dom: (page) => quietPlaces(page),
    domExpected: ["seam", "seam"],
  },
];

// Where the dots of code that draws nothing stand, in the order of the
// document: "row" beside a blank row kept, "seam" where nothing is left,
// "gap" in a paragraph's gap, "inline" beside a row with code inside it.
function quietPlaces(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("#app .mdm-quiet")).map((q) => q.className.replace(/^mdm-quiet mdm-quiet--/, ""))
  );
}

for (const c of CASES) {
  const options = { skip };
  if (c.todo) options.todo = "owed by " + c.todo;
  test(c.id + ": " + c.name, options, async () => {
    const h = await open({
      text: c.text,
      scores: c.scores === undefined ? 0 : c.scores,
      height: 1200,
      seed: c.seed,
      withFrontMatter: c.withFrontMatter,
    });
    try {
      await reading(h.page);
      expectRows(await rows(h.page), c.rows, c.id);
      if (c.dom) assert.deepEqual(await c.dom(h.page), c.domExpected, c.id + ": DOM");
      assert.deepEqual(h.errors, []);
    } finally {
      await h.close();
    }
  });
}

// ---------- Quarto's shortcodes ----------
//
// The owner, 2026-11-26, of `{{< meta >}}` and `{{< video >}}`: "si son
// código quarto que el editor puede usar, deberían lucir como código", and
// of the three ways put to him, B: a meta drawn as the page prints it, its
// code under the caret as a citation's, and every other one drawn as code,
// as the `:::` of a div is. What the page prints is Quarto 1.11.9's, read
// off the export of the same text (tests/tmp/pagebreak-rows/quarto/).

const META_HEADER =
  "---\ntitle: \"A *study* in thirds\"\nsubtitle: Plain words\nauthor:\n  - name: Ana Ruiz\ncomposer:\n  name: \"J. S. Bach\"\n  born: 1685\ntempo: 120\ndraft: true\nkeys: [C, G, D]\ninstrument: piano\n---\n\n";
const META_LINE =
  "T: {{< meta title >}}. S: {{< meta subtitle >}}. N: {{< meta composer.name >}}. B: {{< meta composer.born >}}. Q: {{< meta tempo >}}. " +
  "D: {{< meta draft >}}. K: {{< meta keys >}}. A: {{< meta author >}}. Q2: {{< meta \"subtitle\" >}}. M: {{< meta composer >}}. X: {{< meta missing >}}.";

test("a meta shortcode is drawn as the page prints the header's value, with its Markdown, a dotted key, a number, a list and a missing key; its code under the caret; and drawn again as the header is typed over", { skip }, async () => {
  // Paragraphs under it, so that a keystroke in the header rebuilds a few
  // blocks and not the document, as it does in a document of some length.
  const filler = Array.from({ length: 80 }, (_, i) => "Filler paragraph " + (i + 1) + ".").join("\n\n") + "\n";
  const h = await open({ text: META_HEADER + META_LINE + "\n\n{{<meta subtitle>}}\n\n" + filler, scores: 0, height: 900 });
  const p = h.page;
  try {
    await reading(p);
    const row = (start) =>
      p.evaluate((start) => {
        const l = Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find((x) => x.textContent.startsWith(start));
        if (!l) return null;
        return {
          text: l.textContent,
          em: Array.from(l.querySelectorAll(".mdm-meta em")).map((e) => e.textContent),
          strong: Array.from(l.querySelectorAll(".mdm-meta strong")).map((e) => e.textContent),
          size: getComputedStyle(l).fontSize,
          code: Array.from(l.querySelectorAll(".mdm-shortcode")).map((e) => [e.textContent, getComputedStyle(e).fontSize, e.className]),
        };
      }, start);
    // The page's own paragraph, word for word (`<p>` of the export).
    let r = await row("T: ");
    assert.equal(r.text, "T: A study in thirds. S: Plain words. N: J. S. Bach. B: 1685. Q: 120. D: true. K: ?invalid meta type:keys. A: Ana Ruiz. Q2: Plain words. M: . X: ?meta:missing.");
    assert.deepEqual(r.em, ["study"]);
    assert.deepEqual(r.strong, ["?invalid meta type:keys", "?meta:missing"]);
    assert.ok(await row("Plain words"), "one alone in its paragraph, written without spaces");
    // Under the caret, its code, drawn as every code is, as a comment
    // (the owner, 2026-11-26 and 2026-11-27).
    await p.evaluate((at) => {
      const v = window.__mdm.view;
      v.focus();
      v.dispatch({ selection: { anchor: at } });
    }, (META_HEADER + "T: {{").length);
    await new Promise((res) => setTimeout(res, 300));
    r = await row("T: ");
    assert.ok(r.text.startsWith("T: {{< meta title >}}. S: Plain words."), r.text);
    assert.equal(r.code.length, 1, JSON.stringify(r.code));
    assert.deepEqual([r.code[0][0], r.code[0][2]], ["{{< meta title >}}", "mdm-co-fence-text mdm-mark mdm-shortcode mdm-shortcode--inline"]);
    assert.equal(parseFloat(r.code[0][1]).toFixed(3), (parseFloat(r.size) * 0.88).toFixed(3), "a comment's size, 0.88em of the line's");
    // A value typed over in the header, the caret there: every place that
    // prints it drawn again, as a whole rebuild draws it, though the blocks
    // the change and the caret reach are the header's alone (metaIndex).
    await p.evaluate((at) => {
      const v = window.__mdm.view;
      v.dispatch({ selection: { anchor: at } });
    }, META_HEADER.indexOf("Plain words"));
    await new Promise((res) => setTimeout(res, 300));
    const before = await p.evaluate(() => window.__mdm.rebuilds.whole);
    await p.evaluate((at) => {
      const v = window.__mdm.view;
      v.dispatch({ changes: { from: at + "Plain words".length, insert: "!" } });
    }, META_HEADER.indexOf("Plain words"));
    await new Promise((res) => setTimeout(res, 300));
    assert.equal(await p.evaluate(() => window.__mdm.rebuilds.whole), before + 1, "a value changed: the whole drawn again");
    await p.evaluate((at) => {
      const v = window.__mdm.view;
      v.dispatch({ changes: { from: at, to: at + "Plain words!".length, insert: "Other words" } });
    }, META_HEADER.indexOf("Plain words"));
    await new Promise((res) => setTimeout(res, 300));
    r = await row("T: ");
    assert.ok(/S: Other words\..*Q2: Other words\./.test(r.text), r.text);
    assert.ok(await row("Other words"), "the one alone drawn again");
    // A keystroke in the header that changes no value printed draws a few
    // blocks (`instrument`, which no shortcode reads).
    const whole = await p.evaluate(() => window.__mdm.rebuilds.whole);
    await p.evaluate((at) => {
      const v = window.__mdm.view;
      v.dispatch({ changes: { from: at, insert: "x" }, selection: { anchor: at + 1 } });
    }, META_HEADER.indexOf("piano") + "piano".length);
    await new Promise((res) => setTimeout(res, 300));
    assert.equal(await p.evaluate(() => window.__mdm.rebuilds.whole), whole, "no value changed: a few blocks drawn again");
    assert.equal(await p.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("every other shortcode is drawn as code: alone on its line as the ::: of a div, inside a line in its face and size, under the caret as off it; its quotes straight; in code and with its braces tripled as written", { skip }, async () => {
  const text =
    "Press {{< kbd Ctrl-C >}} or {{<kbd Ctrl-V>}}.\n\n{{< video clip.mp4 title=\"A clip\" >}}\n\n> {{< pagebreak >}}\n\n" +
    "::: {.text-center}\nCentred.\n:::\n\n`{{< kbd X >}}` and {{{< kbd Y >}}}.\n";
  const h = await open({ text, scores: 0, height: 700 });
  const p = h.page;
  try {
    const look = async (carets) => {
      await p.evaluate((carets) => {
        const v = window.__mdm.view;
        const S = window.__mdm.CM.EditorSelection;
        v.focus();
        v.dispatch({ selection: S.create(carets.map((n) => S.cursor(v.state.doc.line(n).from))) });
      }, carets);
      await new Promise((res) => setTimeout(res, 300));
      return p.evaluate(() => {
        const out = {};
        for (const l of document.querySelectorAll("#app .cm-content > .cm-line")) {
          const n = l.getAttribute("data-mdm-line");
          const cs = getComputedStyle(l);
          out[n] = {
            text: l.textContent,
            face: cs.fontFamily,
            size: cs.fontSize,
            codes: Array.from(l.querySelectorAll(".mdm-shortcode")).map((e) => {
              const c = getComputedStyle(e);
              return { text: e.textContent, face: c.fontFamily, size: c.fontSize, color: c.color, opacity: c.opacity, inks: Array.from(new Set(Array.from(e.querySelectorAll("*")).map((x) => getComputedStyle(x).color))) };
            }),
          };
        }
        return out;
      });
    };
    // The caret in the div, its closer drawn as a fence off the caret.
    let got = await look([8]);
    const fence = got[9];
    const fenceText = await p.evaluate(() => {
      const e = document.querySelector('#app .cm-content > .cm-line[data-mdm-line="9"] .mdm-co-fence-text');
      const c = getComputedStyle(e);
      return { color: getComputedStyle(e.querySelector(".mdm-mark") || e).color, opacity: c.opacity };
    });
    for (const n of ["3", "5"]) {
      assert.deepEqual({ face: got[n].face, size: got[n].size }, { face: fence.face, size: fence.size }, "line " + n + " as a fence");
      assert.equal(got[n].codes.length, 1);
      assert.equal(got[n].codes[0].color, fenceText.color);
      assert.equal(got[n].codes[0].opacity, fenceText.opacity);
    }
    assert.equal(got[3].text, "{{< video clip.mp4 title=\"A clip\" >}}", "its quotes straight");
    assert.deepEqual(got[1].codes.map((c) => c.text), ["{{< kbd Ctrl-C >}}", "{{<kbd Ctrl-V>}}"]);
    for (const c of got[1].codes) {
      assert.deepEqual({ face: c.face, size: c.size, color: c.color, opacity: c.opacity }, { face: fence.face, size: fence.size, color: fenceText.color, opacity: fenceText.opacity }, c.text + " in the fence's face, size and ink");
      assert.ok(c.inks.every((x) => x === c.color), c.text + " in one ink: " + c.inks.join(", "));
    }
    assert.equal(got[11].text, "{{< kbd X >}} and {{{< kbd Y >}}}.");
    assert.deepEqual(got[11].codes, [], "in code and tripled, as written");
    // Under the caret: the same face and size, not faded, as code keeps the
    // look of code under the caret (the owner, 2026-11-26).
    got = await look([1, 3]);
    assert.deepEqual({ face: got[3].face, size: got[3].size }, { face: fence.face, size: fence.size }, "alone on its line, as a fence under the caret too");
    assert.equal(got[3].codes[0].size, fence.size);
    assert.equal(got[3].codes[0].color, fenceText.color, "in the fence's ink");
    assert.equal(got[3].codes[0].opacity, "1", "not faded");
    // One inside a line under the caret: in its face and size too.
    await p.evaluate((at) => {
      const v = window.__mdm.view;
      v.dispatch({ selection: { anchor: at } });
    }, text.indexOf("kbd Ctrl-C"));
    await new Promise((res) => setTimeout(res, 300));
    const under = await p.evaluate(() => {
      const l = document.querySelector('#app .cm-content > .cm-line[data-mdm-line="1"]');
      const e = l.querySelector(".mdm-shortcode");
      return { size: getComputedStyle(e).fontSize, opacity: getComputedStyle(e).opacity, cls: e.className, text: e.textContent };
    });
    assert.deepEqual(under, { size: fence.size, opacity: "1", cls: "mdm-co-fence-text mdm-mark mdm-shortcode mdm-shortcode--inline", text: "{{< kbd Ctrl-C >}}" });
    assert.equal(await p.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// ---------- Citations, as the page prints them ----------
//
// The host runs the export's own Pandoc over the citations of the document
// (citationService in extension.js); here it is played by an answer written
// out in the shape Pandoc 3.8.3 gives it (read off a real run, 2026-09-29),
// so that what is tested is the editor's side: what it asks, and what it
// draws of the answer.

const CITED =
  "As @knuth1984 says, and [@shannon1948, p. 380] too, with a note.[^1] And a key it has not got [@nokey2020].\n\n" +
  "[^1]: A note citing [@rameau1722].\n\n" +
  "| Work | Cited |\n|---|---|\n| TeXbook | [@knuth1984, p. 3] |\n\n" +
  "::: {#refs}\n:::\n\nAfter the list.\n";

// In the order the page prints them, a note's where it is called from, each
// in a span that names it; the table's last.
const CITED_BODY =
  "[@knuth1984]{#mdmcite-0}\n\n[[@shannon1948, p. 380]]{#mdmcite-1}\n\n^[[[@rameau1722]]{#mdmcite-2}]\n\n" +
  "[[@nokey2020]]{#mdmcite-3}\n\n[[@knuth1984, p. 3]]{#mdmcite-4}\n";

const link = (key, text) => '<a href="#ref-' + key + '" role="doc-biblioref">' + text + "</a>";
const CITED_HTML =
  '<p><span id="mdmcite-0"><span class="citation" data-cites="knuth1984">Knuth (' + link("knuth1984", "1984") + ")</span></span></p>\n" +
  // What a prefix may carry into the answer, and must not reach the page:
  // raw HTML with a handler on it.
  '<p><span id="mdmcite-1"><span class="citation" data-cites="shannon1948">(<img src="x" onerror="window.__ran = 1">' +
  link("shannon1948", "Shannon 1948, 380") + ")</span></span></p>\n" +
  '<p><a href="#fn1" class="footnote-ref" id="fnref1" role="doc-noteref"><sup>1</sup></a></p>\n' +
  '<p><span id="mdmcite-3"><span class="citation" data-cites="nokey2020">(' + link("nokey2020", "<strong>nokey2020?</strong>") + ")</span></span></p>\n" +
  '<p><span id="mdmcite-4"><span class="citation" data-cites="knuth1984">(' + link("knuth1984", "Knuth 1984, 3") + ")</span></span></p>\n" +
  '<div id="refs" class="references csl-bib-body hanging-indent" role="list">\n' +
  '<div id="ref-knuth1984" class="csl-entry" role="listitem">\nKnuth, Donald E. 1984. <em>The <span>TeX</span>book</em>. Addison-Wesley.\n</div>\n' +
  '<div id="ref-partch1949" class="csl-entry" role="listitem">\nPartch, Harry. 1949. <span>“Tuning by the Ratio <span class="math inline">3/2</span>.”</span> <em>Journal of Tuning</em>.\n</div>\n' +
  '<div id="ref-rameau1722" class="csl-entry" role="listitem">\nRameau, Jean-Philippe. 1722. <em>Traité de l’harmonie</em>. Ballard.\n</div>\n' +
  "</div>\n" +
  '<section id="footnotes" class="footnotes footnotes-end-of-document" role="doc-endnotes">\n<hr />\n<ol>\n' +
  '<li id="fn1"><p><span id="mdmcite-2"><span class="citation" data-cites="rameau1722">(' + link("rameau1722", "Rameau 1722") +
  ')</span></span><a href="#fnref1" class="footnote-back" role="doc-backlink">↩︎</a></p></li>\n</ol>\n</section>\n';

async function citesAsked(page, count) {
  await page.waitForFunction(
    (n) => window.__posts.filter((m) => m.type === "cites").length >= n,
    { timeout: 10000 },
    count || 1
  );
  return page.evaluate(() => window.__posts.filter((m) => m.type === "cites").pop());
}

function answerCites(page, msg) {
  return page.evaluate((m) => window.postMessage(m, "*"), Object.assign({ type: "cites" }, msg));
}

async function citedNow(page) {
  await new Promise((r) => setTimeout(r, 200));
  return page.evaluate(() => ({
    cited: Array.from(document.querySelectorAll("#app .mdm-cited")).map(
      (e) => e.textContent + (e.classList.contains("mdm-cited--missing") ? " !" : "")
    ),
    raw: Array.from(document.querySelectorAll("#app .mdm-cite")).map((e) => e.textContent),
  }));
}

test("the host is asked about the citations in their order and in their notes, and each is drawn as the page prints it, the list where the page sets it", { skip }, async () => {
  const h = await open({ text: CITED, scores: 0, height: 1200 });
  try {
    const asked = await citesAsked(h.page);
    assert.equal(asked.body, CITED_BODY);
    await answerCites(h.page, { seq: asked.seq, state: "ok", html: CITED_HTML, missing: ["nokey2020"] });
    await reading(h.page);
    const seen = await citedNow(h.page);
    assert.deepEqual(seen.cited, [
      "Knuth (1984)",
      "(Shannon 1948, 380)",
      "(nokey2020?) !",
      "(Rameau 1722)",
      "(Knuth 1984, 3)",
    ]);
    assert.deepEqual(seen.raw, []);
    const drawn = await h.page.evaluate(() => {
      const first = document.querySelector("#app .mdm-cited");
      const year = first.querySelector(".mdm-cite-link");
      const fences = Array.from(document.querySelectorAll("#app .cm-line")).filter((l) => /^:::/.test(l.textContent));
      const list = document.querySelector("#app .mdm-refs");
      // The rows round the document's `::: {#refs}`, whose code is out of
      // sight while it is read (the owner, 2026-11-26): the blank line over
      // its opener (8) and the one under its closer (11).
      const row = (n) => document.querySelector('#app .cm-line[data-mdm-line="' + n + '"]');
      return {
        // In the ink of the prose, the part the page links in the link blue.
        ink: getComputedStyle(first).color === getComputedStyle(document.querySelector("#app .cm-line")).color,
        blue: getComputedStyle(year).color !== getComputedStyle(first).color,
        // The pointer a link and the number of a note carry, since a click
        // opens it; it had the caret of the text (the owner, 2026-09-29).
        pointer: Array.from(document.querySelectorAll("#app .mdm-cited"))
          .map((e) => getComputedStyle(e).cursor)
          .filter((c, i, all) => all.indexOf(c) === i),
        entries: Array.from(list.querySelectorAll(".csl-entry")).map((e) => e.textContent.trim().slice(0, 12)),
        // Where the document's `::: {#refs}` stands, its code out of sight.
        inside:
          list.getBoundingClientRect().top >= row(8).getBoundingClientRect().bottom - 1 &&
          list.getBoundingClientRect().bottom <= row(11).getBoundingClientRect().top + 1,
        fences: fences.length,
        maths: list.querySelectorAll(".katex").length,
        // Nothing of the raw HTML came across, and nothing of it ran.
        images: document.querySelectorAll("#app .mdm-cited img").length,
        ran: window.__ran === 1,
        same: window.__mdm.checkDecorations(),
        // The buffers CodeMirror sets beside a widget, out of the flow: in
        // it, one was a place to break the line, and a period went down to
        // a row of its own after "Partch (1949, 5)" (2026-09-29).
        buffers: Array.from(document.querySelectorAll("#app .cm-line img.cm-widgetBuffer"))
          .filter((b) => [b.previousElementSibling, b.nextElementSibling].some((e) => e && e.classList.contains("mdm-cited")))
          .map((b) => getComputedStyle(b).position)
          .filter((p, i, all) => all.indexOf(p) === i),
      };
    });
    assert.deepEqual(drawn, {
      ink: true,
      blue: true,
      pointer: ["pointer"],
      entries: ["Knuth, Donal", "Partch, Harr", "Rameau, Jean"],
      inside: true,
      fences: 0,
      maths: 1,
      images: 0,
      ran: false,
      same: null,
      buffers: ["absolute"],
    });
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// The list's title is a heading on the page: `reference-section-title` is
// Pandoc's `# References {.unnumbered}`, an h1 on Quarto 1.11.9. So it draws
// no rule under it in the editor, as no heading does since the owner had the
// hairline taken off on 2026-12-05 (html.test.js reads the page's headings).
test("the title over the list of works cited draws no rule under it, as no heading does", { skip }, async () => {
  const h = await open({ text: CITED, scores: 0, height: 1200 });
  try {
    const asked = await citesAsked(h.page);
    const html = CITED_HTML.replace(
      '<div id="refs"',
      '<h1 class="unnumbered" id="bibliography">References</h1>\n<div id="refs"'
    );
    assert.notEqual(html, CITED_HTML, "the answer carries no title over the list");
    await answerCites(h.page, { seq: asked.seq, state: "ok", html, missing: ["nokey2020"] });
    await reading(h.page);
    const got = await h.page.evaluate(() => {
      const title = document.querySelector("#app .mdm-refs-title");
      if (!title) return null;
      const cs = getComputedStyle(title);
      return { text: title.textContent, rule: cs.borderBottomWidth + " " + cs.borderBottomStyle };
    });
    assert.deepEqual(got, { text: "References", rule: "0px none" });
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a citation under the caret is its source, one being typed is drawn as written until its own answer, and an answer about another text is not taken", { skip }, async () => {
  const h = await open({ text: CITED, scores: 0, height: 1200 });
  try {
    const asked = await citesAsked(h.page);
    await answerCites(h.page, { seq: asked.seq, state: "ok", html: CITED_HTML, missing: ["nokey2020"] });
    await reading(h.page);
    // The caret in `[@shannon1948, p. 380]`.
    const at = CITED.indexOf("[@shannon1948") + 3;
    await setSelection(h.page, at);
    let seen = await citedNow(h.page);
    assert.deepEqual(seen.raw, ["[@shannon1948, p. 380]"]);
    assert.equal(seen.cited.length, 4);
    // Open, it is text being written, and has the text's caret back.
    assert.equal(await h.page.evaluate(() => getComputedStyle(document.querySelector("#app .mdm-cite")).cursor), "text");
    // Typed into: its answer is let go of, the rest stand. Read with the
    // caret moved on to another paragraph, where the citation is untouched
    // and an answer kept for it would be drawn (a click on the corner lands
    // on the toolbar, which keeps the document's caret where it was).
    await h.page.keyboard.type("x");
    seen = await citedNow(h.page);
    assert.deepEqual(seen.raw, ["[@sxhannon1948, p. 380]"]);
    await setSelection(h.page, CITED.length - 2);
    seen = await citedNow(h.page);
    assert.deepEqual(seen.raw, ["[@sxhannon1948, p. 380]"]);
    assert.equal(seen.cited.length, 4);
    // Asked again, for the new text; the answer to the old request is not
    // taken for it.
    const again = await citesAsked(h.page, 2);
    assert.ok(again.body.includes("[[@sxhannon1948, p. 380]]{#mdmcite-1}"), again.body);
    await answerCites(h.page, { seq: asked.seq, state: "ok", html: CITED_HTML, missing: [] });
    seen = await citedNow(h.page);
    assert.deepEqual(seen.raw, ["[@sxhannon1948, p. 380]"]);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("without a bibliography, or without Quarto, the citations stay as written", { skip }, async () => {
  const h = await open({ text: CITED, scores: 0, height: 1200 });
  try {
    for (const state of ["none", "noquarto", "error"]) {
      const asked = await citesAsked(h.page);
      await answerCites(h.page, { seq: asked.seq, state: state });
      await reading(h.page);
      const seen = await citedNow(h.page);
      assert.deepEqual(seen.cited, [], state);
      assert.equal(seen.raw.length, 5, state);
      assert.equal(await h.page.evaluate(() => document.querySelectorAll("#app .mdm-refs").length), 0, state);
    }
  } finally {
    await h.close();
  }
});

// The list is set as the page sets it (mdm-look.css): the prose's size and
// leading, the style's hang at the PDF's 1.5em, a quarter of a line between
// two entries unless the style says none (the style's whole line was too far
// apart, 2026-09-29), justified when the prose is.
test("the list of works cited is set as the prose is, with the style's hang and the style's space between entries", { skip }, async () => {
  const h = await open({ text: "As [@knuth1984].\n\nProse after it.\n", scores: 0, height: 1200 });
  try {
    for (const spacing of ["", ' data-entry-spacing="0"']) {
      const asked = await citesAsked(h.page);
      const html =
        '<p><span id="mdmcite-0"><span class="citation" data-cites="knuth1984">(' + link("knuth1984", "Knuth 1984") + ")</span></span></p>\n" +
        '<div id="refs" class="references csl-bib-body hanging-indent"' + spacing + ' role="list">\n' +
        '<div id="ref-a" class="csl-entry" role="listitem">\nAaa, A. 2001. <em>A title long enough to be set on two lines of the column of the editor, and a few words more to be sure of it</em>. Press.\n</div>\n' +
        '<div id="ref-b" class="csl-entry" role="listitem">\nBbb, B. 2002. A title. Press.\n</div>\n</div>\n';
      await answerCites(h.page, { seq: asked.seq, state: "ok", html: html, missing: [] });
      await reading(h.page);
      await new Promise((r) => setTimeout(r, 200));
      const set = await h.page.evaluate(() => {
        const prose = getComputedStyle(document.querySelector("#app .cm-line"));
        const entries = document.querySelectorAll("#app .mdm-refs .csl-entry");
        const a = getComputedStyle(entries[0]);
        const b = getComputedStyle(entries[1]);
        return {
          size: a.fontSize === prose.fontSize,
          leading: a.lineHeight === prose.lineHeight,
          face: a.fontFamily === prose.fontFamily,
          hang: [parseFloat(a.paddingLeft) / parseFloat(a.fontSize), parseFloat(a.textIndent) / parseFloat(a.fontSize)],
          gap: parseFloat(b.marginTop) / parseFloat(b.lineHeight),
          align: a.textAlign,
        };
      });
      // A margin in lh reads a hair under the line height (27.1875 against
      // 27.2 px at 16px): the gap is a quarter of a line to a thousandth.
      assert.ok(Math.abs(set.gap - (spacing ? 0 : 0.25)) < 0.001, spacing + ": gap " + set.gap);
      delete set.gap;
      assert.deepEqual(set, { size: true, leading: true, face: true, hang: [1.5, -1.5], align: "justify" }, spacing);
      // The second answer goes to the same request, as the host's answer
      // does when a .bib it watches changes.
    }
  } finally {
    await h.close();
  }
});

// A numbered style (IEEE, Vancouver) prints each entry as its number and its
// text in two boxes, which stand in two columns: the numbers' as wide as the
// widest number, each flush right, and the text half an em after it on every
// line, as LaTeX sets its own bibliography (C on
// design/design-bib-numbers.html, the owner's pick of 2026-09-30). Pandoc's
// stylesheet set the text at 3em whatever the numbers, and "[1]" stood
// 1.71em from it. Ten entries, for a number of two figures; written in the
// shape Pandoc 3.8.3 gives a list whose style aligns its second field (read
// off a real run), with no space between entries, which such a style asks.
test("a numbered list sets its numbers flush right in a column as wide as the widest, and the text half an em after it", { skip }, async () => {
  const keys = Array.from({ length: 10 }, (_, i) => "k" + (i + 1));
  const h = await open({ text: "As " + keys.map((k) => "[@" + k + "]").join(" ") + ".\n\nProse after it.\n", scores: 0, height: 1200 });
  try {
    const asked = await citesAsked(h.page);
    const entry = (key, n, title) =>
      '<div id="ref-' + key + '" class="csl-entry" role="listitem">\n<div class="csl-left-margin">[' + n +
      '] </div><div class="csl-right-inline">' + title + "</div>\n</div>\n";
    const html =
      keys.map((k, i) => '<p><span id="mdmcite-' + i + '"><span class="citation" data-cites="' + k + '">[' + link(k, String(i + 1)) + "]</span></span></p>\n").join("") +
      '<div id="refs" class="references csl-bib-body" data-entry-spacing="0" role="list">\n' +
      keys
        .map((k, i) =>
          entry(k, i + 1, i ? "Title " + (i + 1) : "A title long enough to be set on two lines of the column of the editor, and a few words more to be sure of it")
        )
        .join("") +
      "</div>\n";
    await answerCites(h.page, { seq: asked.seq, state: "ok", html, missing: [] });
    await reading(h.page);
    await new Promise((r) => setTimeout(r, 200));
    const set = await h.page.evaluate(() => {
      const list = document.querySelector("#app .mdm-refs-list").getBoundingClientRect();
      const entries = Array.from(document.querySelectorAll("#app .mdm-refs .csl-entry"));
      const em = parseFloat(getComputedStyle(entries[0]).fontSize);
      const at = (x) => Math.round(((x - list.left) / em) * 100) / 100;
      // The ink of a number, and of every row of an entry's text.
      const ink = (el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return Array.from(range.getClientRects()).filter((r) => r.width > 0);
      };
      const number = (e) => ink(e.querySelector(".csl-left-margin"))[0];
      const rows = ink(entries[0].querySelector(".csl-right-inline"));
      const widest = number(entries[9]);
      return {
        numbers: entries.map((e) => e.querySelector(".csl-left-margin").textContent.trim()),
        // Every number ends where the widest does, and the widest starts at
        // the list's edge.
        ends: Array.from(new Set(entries.map((e) => at(number(e).right)))).length,
        widestAt: at(widest.left),
        // Every row of the text, of every entry, starts half an em after the
        // widest number.
        text: Array.from(new Set(rows.concat(entries.map((e) => ink(e.querySelector(".csl-right-inline"))[0])).map((r) => at(r.left)))),
        column: Math.round((at(widest.right) + 0.5) * 100) / 100,
        rows: new Set(rows.map((r) => Math.round(r.top))).size,
        gap: Math.round(entries[1].getBoundingClientRect().top - entries[0].getBoundingClientRect().bottom),
      };
    });
    assert.deepEqual(set.numbers, ["[1]", "[2]", "[3]", "[4]", "[5]", "[6]", "[7]", "[8]", "[9]", "[10]"]);
    assert.equal(set.ends, 1, "the numbers do not end in one line");
    assert.equal(set.widestAt, 0, "the widest number does not start at the list's edge");
    assert.equal(set.text.length, 1, "the text starts at more than one place: " + set.text);
    assert.ok(Math.abs(set.text[0] - set.column) < 0.02, "the text at " + set.text[0] + "em, not half an em after the numbers (" + set.column + "em)");
    assert.equal(set.rows, 2);
    assert.equal(set.gap, 0);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// A citation says in its tooltip what it cites, the entry as the box the
// page opens over it shows it, and the click that goes there; Ctrl+click
// goes, as the page's link does, leaving the caret where it was. An entry
// the host found in a file opens there on a plain click, and says so, and
// Ctrl+click on it does not (one click for one thing, the owner said); one
// it did not find is words; a link inside an entry is followed with
// Ctrl+click (the owner, 2026-09-29).
test("a citation names its entries and Ctrl+click goes to them in the list, and a click on an entry opens it where it is written", { skip }, async () => {
  // Far enough for the list not to be drawn at all until it is gone to:
  // CodeMirror draws a margin past the pane, and a list inside it was found
  // at once, which left the second look of showEntry untried.
  const filler = Array.from({ length: 300 }, (_, i) => "Paragraph " + i + " standing between the citations and the list.").join("\n\n");
  const text = CITED.replace("::: {#refs}", filler + "\n\n::: {#refs}");
  // A list long enough that the place it stands at, brought into the pane,
  // does not bring its first entry with it: the entry is looked for again
  // once the list is drawn.
  const more = Array.from({ length: 60 }, (_, i) => '<div id="ref-zz' + i + '" class="csl-entry" role="listitem">\nZzz, Z. ' + (1900 + i) + ". A title. Press.\n</div>\n").join("");
  const html = CITED_HTML.replace(
    "Rameau, Jean-Philippe. 1722. <em>Traité de l’harmonie</em>. Ballard.",
    'Rameau, Jean-Philippe. 1722. <em>Traité de l’harmonie</em>. Ballard. <a href="https://doi.org/10.1/x">https://doi.org/10.1/x</a>.'
  ).replace("</div>\n</div>\n<section", "</div>\n" + more + "</div>\n<section");
  const h = await open({ text, scores: 0, height: 600 });
  try {
    const asked = await citesAsked(h.page);
    await answerCites(h.page, {
      seq: asked.seq,
      state: "ok",
      html,
      missing: ["nokey2020"],
      sources: { knuth1984: "refs.bib", rameau1722: "refs.bib" },
    });
    await reading(h.page);
    await new Promise((r) => setTimeout(r, 200));
    const titles = await h.page.evaluate(() => Array.from(document.querySelectorAll("#app .mdm-cited")).map((e) => e.title));
    assert.deepEqual(titles, [
      "Knuth, Donald E. 1984. The TeXbook. Addison-Wesley.\nCtrl+click to open",
      // Answered, but not in the list the answer carries: nothing to say.
      "",
      "@nokey2020: not in the bibliography",
      "Rameau, Jean-Philippe. 1722. Traité de l’harmonie. Ballard. https://doi.org/10.1/x.\nCtrl+click to open",
      "Knuth, Donald E. 1984. The TeXbook. Addison-Wesley.\nCtrl+click to open",
    ]);
    // An entry corrected in its file, the citations printing the same as
    // before: the tooltips follow it, the table's with them, which is told
    // apart from its last drawing by what its citations print (citedSignature).
    await answerCites(h.page, {
      seq: asked.seq,
      state: "ok",
      html: html.replace("Addison-Wesley.\n</div>", "Addison-Wesley, 1986.\n</div>"),
      missing: ["nokey2020"],
      sources: { knuth1984: "refs.bib", rameau1722: "refs.bib" },
    });
    await new Promise((r) => setTimeout(r, 200));
    const again = await h.page.evaluate(() => Array.from(document.querySelectorAll("#app .mdm-cited")).map((e) => e.title));
    assert.equal(again[0], "Knuth, Donald E. 1984. The TeXbook. Addison-Wesley, 1986.\nCtrl+click to open");
    assert.equal(again[4], again[0], "the table's citation kept the tooltip it was first drawn with");

    // Ctrl+click on a citation whose key the list has not got: nothing to
    // go to, and the view stays. Then on the first citation: its entry, far
    // below and not yet drawn, comes into the pane, and the caret has not
    // moved. The caret stands after the first citation, outside it, which
    // would otherwise be its source.
    await setSelection(h.page, CITED.indexOf(" says") + 2);
    const before = await h.page.evaluate(() => window.__mdm.view.state.selection.main.head);
    const entryShown = () =>
      h.page.evaluate(() => {
        const e = document.querySelector('#app .mdm-refs .csl-entry[data-mdm-ref="knuth1984"]');
        if (!e) return false;
        const b = e.getBoundingClientRect();
        return b.top >= 0 && b.bottom <= window.innerHeight;
      });
    const scrolled = () => h.page.evaluate(() => window.__mdm.view.scrollDOM.scrollTop);
    const ctrlClick = async (index) => {
      const at = await h.page.evaluate((i) => {
        const b = document.querySelectorAll("#app .mdm-cited")[i].querySelector(".mdm-cite-link").getBoundingClientRect();
        return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      }, index);
      await h.page.keyboard.down("Control");
      // Gone to on the release and not on the press (webview-editing.test.js,
      // "a link is followed when the click is let go").
      const still = await scrolled();
      await h.page.mouse.move(at.x, at.y);
      await h.page.mouse.down();
      await new Promise((r) => setTimeout(r, 150));
      assert.equal(await scrolled(), still, "a citation was gone to on the press");
      await h.page.mouse.up();
      await h.page.keyboard.up("Control");
      await new Promise((r) => setTimeout(r, 300));
    };
    assert.equal(await entryShown(), false, "the entry was in sight already");
    assert.equal(
      await h.page.evaluate(() => document.querySelectorAll("#app .mdm-refs").length),
      0,
      "the list was drawn before it was gone to"
    );
    const top = await scrolled();
    await ctrlClick(1);
    assert.equal(await scrolled(), top, "a key the list has not got moved the view");
    await ctrlClick(0);
    assert.equal(await entryShown(), true, "Ctrl+click did not bring the entry into sight");
    assert.equal(await h.page.evaluate(() => window.__mdm.view.state.selection.main.head), before);

    // The entries: which open, what they say, and what a click posts.
    const entries = await h.page.evaluate(() =>
      Array.from(document.querySelectorAll("#app .mdm-refs .csl-entry")).slice(0, 3).map((e) => [
        e.getAttribute("data-mdm-ref"),
        e.title,
        getComputedStyle(e).cursor,
      ])
    );
    assert.deepEqual(entries, [
      ["knuth1984", "refs.bib\nClick to open", "pointer"],
      ["partch1949", "", "text"],
      ["rameau1722", "refs.bib\nClick to open", "pointer"],
    ]);
    // Under the pointer an entry that opens takes the link blue; one that
    // does not keeps the ink.
    const hovered = async (key) => {
      const b = await h.page.evaluate((k) => {
        const e = document.querySelector('#app .mdm-refs .csl-entry[data-mdm-ref="' + k + '"]');
        e.scrollIntoView({ block: "center" });
        const r = e.getBoundingClientRect();
        return { x: r.left + 20, y: r.top + r.height / 2 };
      }, key);
      await h.page.mouse.move(b.x, b.y);
      await new Promise((r) => setTimeout(r, 100));
      return h.page.evaluate((k) => {
        const e = document.querySelector('#app .mdm-refs .csl-entry[data-mdm-ref="' + k + '"]');
        const link = getComputedStyle(document.querySelector("#app .mdm-cited .mdm-cite-link")).color;
        const ink = getComputedStyle(document.querySelector("#app .cm-line")).color;
        const c = getComputedStyle(e).color;
        return c === link ? "blue" : c === ink ? "ink" : c;
      }, key);
    };
    assert.equal(await hovered("knuth1984"), "blue");
    assert.equal(await hovered("partch1949"), "ink");
    const clickOn = async (selector, ctrl) => {
      const b = await h.page.evaluate((sel) => {
        const e = document.querySelector(sel);
        e.scrollIntoView({ block: "center" });
        const r = e.getBoundingClientRect();
        return { x: r.left + 4, y: r.top + r.height / 2 };
      }, selector);
      if (ctrl) await h.page.keyboard.down("Control");
      // Followed and opened on the release, not on the press
      // (webview-editing.test.js, "a link is followed when the click is let go").
      const sent = (await posted()).length;
      await h.page.mouse.move(b.x, b.y);
      await h.page.mouse.down();
      await new Promise((r) => setTimeout(r, 100));
      assert.equal((await posted()).length, sent, selector + ": answered on the press");
      await h.page.mouse.up();
      if (ctrl) await h.page.keyboard.up("Control");
      await new Promise((r) => setTimeout(r, 100));
    };
    const posted = () =>
      h.page.evaluate(() =>
        window.__posts.filter((m) => m.type === "openEntry" || m.type === "openLink").map((m) => m.type + " " + (m.key || m.href))
      );
    // A plain click opens an entry the host found, and Ctrl+click on it
    // does nothing, but on the DOI inside it follows the DOI.
    await clickOn('#app .mdm-refs .csl-entry[data-mdm-ref="knuth1984"]');
    await clickOn('#app .mdm-refs .csl-entry[data-mdm-ref="partch1949"]');
    await clickOn("#app .mdm-refs .mdm-cite-link[data-mdm-href]", true);
    await clickOn('#app .mdm-refs .csl-entry[data-mdm-ref="rameau1722"]', true);
    await clickOn('#app .mdm-refs .csl-entry[data-mdm-ref="partch1949"]', true);
    assert.deepEqual(await posted(), ["openEntry knuth1984", "openLink https://doi.org/10.1/x"]);
    // Nothing of the list became a caret in the document.
    assert.equal(await h.page.evaluate(() => window.__mdm.view.state.selection.main.head), before);
    // With Ctrl+click adding a caret (editor.multiCursorModifier ctrlCmd),
    // Alt+click is the one that follows, and a citation's tooltip says so;
    // an entry's names the plain click that opens it either way.
    await postSettings(h.page, { multiCursorModifier: "ctrlCmd" });
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(
      await h.page.evaluate(() => [
        document.querySelector("#app .mdm-cited").title.split("\n").pop(),
        document.querySelector('#app .mdm-refs .csl-entry[data-mdm-ref="knuth1984"]').title,
      ]),
      ["Alt+click to open", "refs.bib\nClick to open"]
    );
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// The host played for whatever it is asked: each citation drawn as its own
// source said in parentheses, so that a citation that was edited wears the
// answer to what it says now and to nothing else.
function citesFor(asked) {
  const html = [];
  const re = /\[(.*?)\]\{#mdmcite-(\d+)\}/g;
  let m;
  while ((m = re.exec(asked.body))) {
    html.push('<p><span id="mdmcite-' + m[2] + '"><span class="citation">(drawn ' + m[1].replace(/[\[\]@]/g, "") + ")</span></span></p>");
  }
  return { seq: asked.seq, state: "ok", html: html.join("\n"), missing: [] };
}

test("a citation whose text comes back to what the host was asked about is drawn again and the host not asked twice: typed into and put back, written over with itself, and answered while a letter more stood in it", { skip }, async () => {
  // An edited citation stayed as written until the editor was shut and
  // opened again (the owner, 2026-10-13, `[@piston1998, pp. 526, 529]` in
  // the lesson). An answer was read once, at the moment it landed, or
  // dropped, and a body the host had been asked about was not asked about
  // again: so a citation that lost its answer while the body stayed, or
  // came back to, the one last asked about had nothing left to be drawn
  // from. Three roads to it, one editor.
  const text = "As @knuth1984 says, and [@shannon1948, p. 380] too.\n\nMore prose, [@rameau1722].\n";
  const h = await open({ text: text, scores: 0, height: 900 });
  try {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const asks = () => h.page.evaluate(() => window.__posts.filter((m) => m.type === "cites").length);
    // The caret inside the brackets, after the page number.
    const inside = async () => {
      await setSelection(h.page, (await h.page.evaluate(() => window.__mdm.view.state.doc.toString().indexOf("p. 380"))) + 6);
      await wait(100);
    };
    // The caret out of every citation, at the head of the text: one in a
    // citation is in its source, whatever the host has said of it.
    const drawn = async () => {
      await setSelection(h.page, 0);
      return citedNow(h.page);
    };
    await answerCites(h.page, citesFor(await citesAsked(h.page)));
    assert.deepEqual(await drawn(), { cited: ["(drawn knuth1984)", "(drawn shannon1948, p. 380)", "(drawn rameau1722)"], raw: [] });

    // A letter typed into it and taken back before the request goes out
    // (400 ms after the last key): the body is the one already asked about.
    await inside();
    await h.page.keyboard.type("9");
    await h.page.keyboard.press("Backspace");
    await wait(900);
    assert.deepEqual(await drawn(), { cited: ["(drawn knuth1984)", "(drawn shannon1948, p. 380)", "(drawn rameau1722)"], raw: [] }, "typed into and put back");
    assert.equal(await asks(), 1, "the host was asked again about a body it had answered");

    // Its text written over with the same text, as a paste over itself is.
    await h.page.evaluate(() => {
      const view = window.__mdm.view;
      const doc = view.state.doc.toString();
      const from = doc.indexOf("[@shannon");
      const to = doc.indexOf("]", from) + 1;
      view.dispatch({ changes: { from: from, to: to, insert: doc.slice(from, to) } });
    });
    await wait(900);
    assert.deepEqual(await drawn(), { cited: ["(drawn knuth1984)", "(drawn shannon1948, p. 380)", "(drawn rameau1722)"], raw: [] }, "written over with itself");
    assert.equal(await asks(), 1);

    // A page number changed and asked about; the answer lands while one
    // letter more stands in the citation, and the letter is then taken
    // back: the answer was dropped as another text's, and its body never
    // asked about again.
    await inside();
    await h.page.keyboard.type("1");
    const second = await citesAsked(h.page, 2);
    await h.page.keyboard.type("x");
    await answerCites(h.page, citesFor(second));
    await wait(100);
    await h.page.keyboard.press("Backspace");
    await wait(900);
    assert.deepEqual(await drawn(), { cited: ["(drawn knuth1984)", "(drawn shannon1948, p. 3801)", "(drawn rameau1722)"], raw: [] }, "answered while a letter more stood in it");
    assert.equal(await asks(), 2);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// ---------- Equations by number ----------
//
// A display equation with a label straight after its closing `$$` is
// numbered at the right of the column on the formula's baseline, and a
// reference to it reads as the page prints it (the equations pass in
// mdm.lua). The rules are media/mdm-crossref.js's, held against what Quarto
// printed in crossref.test.js; the page is held against the same document
// in html.test.js, and the paper in render.test.js.

const NUMBERED =
  "Before one, a line of prose.\n\n$$\nE = mc^2\n$$\n\nAfter one, a line of prose.\n\n" +
  "Before two, a line of prose.\n\n$$\nE = mc^2\n$$ {#eq-mass}\n\nAfter two, a line of prose.\n\n" +
  "$$\n\\frac{a}{b} = \\sum_{i=1}^{n} x_i\n$$ {#eq-sum}\n\n" +
  "$$\n\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}\n$$ {#eq-pair}\n\n" +
  "Inline display $$c = d$$ {#eq-inline} inside a paragraph.\n\n" +
  "> $$\n> e = f\n> $$ {#eq-quote}\n\n" +
  "| Work | Law |\n|---|---|\n| Newton | $$F = ma$$ {#eq-cell} |\n\n" +
  "Refs: @eq-mass; -@eq-sum; [Eq. @eq-pair]; @Eq-inline; [@eq-quote; @eq-cell]; [@eq-mass; @eq-zz]; [see @eq-mass, p. 3].\n";

// Each numbered equation as it is drawn: its number, how far the number's
// baseline stands from the formula's, how far it stands in from the right of
// the equation's box, how far the formula is off the box's centre, and
// whether the number is in the prose's face at its size.
async function numberedNow(page) {
  return page.evaluate(() => {
    const prose = getComputedStyle(document.querySelector("#app .cm-content"));
    return Array.from(document.querySelectorAll("#app .mdm-math--numbered")).map((eq) => {
      const num = eq.querySelector(":scope > .mdm-eq-number");
      const disp = eq.querySelector(":scope > .katex-display");
      const bases = disp.querySelectorAll(".katex-html > *");
      const probe = () => {
        const s = document.createElement("span");
        s.style.cssText = "display:inline-block;width:0;height:0";
        return s;
      };
      const m = probe();
      const n = probe();
      bases[bases.length - 1].appendChild(m);
      num.appendChild(n);
      const box = eq.getBoundingClientRect();
      const nb = num.getBoundingClientRect();
      const k = disp.querySelector(".katex-html").getBoundingClientRect();
      const out = {
        number: num.textContent,
        baseline: +(n.getBoundingClientRect().top - m.getBoundingClientRect().top).toFixed(2),
        right: +(box.right - nb.right).toFixed(2),
        centre: +((k.left + k.right) / 2 - (box.left + box.right) / 2).toFixed(2),
        face: getComputedStyle(num).fontFamily === prose.fontFamily,
        size: getComputedStyle(num).fontSize,
        cell: !!eq.closest(".mdm-table"),
        scrolls: disp.scrollWidth > disp.clientWidth,
      };
      m.remove();
      n.remove();
      return out;
    });
  });
}

function eqRefs(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("#app .mdm-eqref")).map((e) => ({
      text: e.textContent,
      links: Array.from(e.querySelectorAll(".mdm-eqref-link")).map((l) => l.getAttribute("data-mdm-eq")),
      missing: Array.from(e.querySelectorAll(".mdm-eqref-missing")).map((l) => l.textContent),
      title: e.title,
    }))
  );
}

test("a labelled equation is numbered in the order of the document at the right of the column, on the formula's baseline and in the prose's face, and nothing of its label is drawn", { skip }, async () => {
  const h = await open({ text: NUMBERED, scores: 0, height: 1400 });
  try {
    await reading(h.page);
    const seen = await numberedNow(h.page);
    // In a block, a fraction, an aligned pair (whose baseline is its axis,
    // where LaTeX stands the tag of an aligned block too), inside a
    // paragraph, in a quote and in a table's cell, in that order.
    assert.deepEqual(seen.map((s) => s.number), ["(1)", "(2)", "(3)", "(4)", "(5)", "(6)"]);
    for (const s of seen) {
      assert.ok(Math.abs(s.baseline) < 0.5, s.number + " stands " + s.baseline + " px off the formula's baseline");
      assert.ok(Math.abs(s.right) < 0.5, s.number + " stands " + s.right + " px in from the right of its equation");
      assert.ok(s.face, s.number + " is not in the prose's face");
      // The prose's 16px at the page's 0.81 (14.4px at 0.9).
      assert.equal(s.size, "12.96px", s.number);
      if (!s.cell) assert.ok(Math.abs(s.centre) < 1, s.number + "'s formula stands " + s.centre + " px off the centre");
      // A formula that fits does not scroll: what KaTeX draws past its box
      // (the bar of a fraction, the limits of a sum) is inside the half em.
      assert.equal(s.scrolls, false, s.number + " scrolls");
    }
    // A block's and a paragraph's equation span the column, as the page's do.
    const widths = await h.page.evaluate(() => {
      const col = document.querySelector("#app .cm-content").getBoundingClientRect().width;
      return Array.from(document.querySelectorAll("#app .mdm-math--numbered"))
        .filter((e) => !e.closest(".mdm-table, .mdm-block-framed"))
        .map((e) => Math.round(col - e.getBoundingClientRect().width));
    });
    assert.deepEqual(widths, [0, 0, 0, 0]);
    // Nothing of a label is on screen, and the unlabelled equation has no
    // number.
    const shown = await h.page.evaluate(() => document.querySelector("#app .cm-content").innerText);
    assert.ok(!/\{#eq-/.test(shown), shown);
    assert.equal(await h.page.evaluate(() => document.querySelectorAll("#app .mdm-math--block:not(.mdm-math--numbered)").length), 1);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a reference to an equation reads as the page prints it, in the link blue, its tooltip the equation, and its source under the caret", { skip }, async () => {
  const h = await open({ text: NUMBERED, scores: 0, height: 1400 });
  try {
    await reading(h.page);
    const refs = await eqRefs(h.page);
    assert.deepEqual(refs.map((r) => r.text), [
      "Equation\u00a01",
      "2",
      "Eq.\u00a03",
      "Equation\u00a04",
      "Equation\u00a05, Equation\u00a06",
      "Equation\u00a01?@eq-zz",
      "see\u00a01",
    ]);
    assert.deepEqual(refs[4].links, ["eq-quote", "eq-cell"]);
    assert.deepEqual(refs[5].missing, ["?@eq-zz"]);
    assert.equal(refs[0].title, "(1) E = mc^2\nCtrl+click to open");
    assert.equal(refs[5].title, "(1) E = mc^2\n@eq-zz: no equation carries this label\nCtrl+click to open");
    // The link blue on what the page links, the ink on the rest, and the
    // missing label in bold, underlined as a missing citation is.
    const look = await h.page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.color = "var(--mdm-link)";
      document.querySelector("#app").appendChild(probe);
      const blue = getComputedStyle(probe).color;
      probe.remove();
      const ref = document.querySelectorAll("#app .mdm-eqref")[5];
      return {
        blue: blue,
        link: getComputedStyle(ref.querySelector(".mdm-eqref-link")).color,
        missingWeight: getComputedStyle(ref.querySelector(".mdm-eqref-missing")).fontWeight,
        missingLine: getComputedStyle(ref.querySelector(".mdm-eqref-missing")).textDecorationStyle,
        cursor: getComputedStyle(ref).cursor,
      };
    });
    assert.equal(look.link, look.blue);
    assert.ok(Number(look.missingWeight) >= 600, look.missingWeight);
    assert.equal(look.missingLine, "wavy");
    assert.equal(look.cursor, "pointer");
    // Under the caret, the source.
    await setSelection(h.page, NUMBERED.indexOf("@eq-mass;") + 3);
    const open1 = await eqRefs(h.page);
    assert.equal(open1.length, 6);
    assert.equal(open1[0].text, "2");
    const raw = await h.page.evaluate(() => Array.from(document.querySelectorAll("#app .mdm-cite")).map((e) => e.textContent));
    assert.deepEqual(raw, ["@eq-mass"]);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("an open equation shows its label wherever the caret stands in it", { skip }, async () => {
  // The label is the equation's number on the page and none of its text, so
  // shut it is not drawn; open, it stands small and faint on the closer's
  // line with the caret anywhere in the equation. It showed only once the
  // caret came onto it, at the end of the `$$` (the owner, 2026-09-30).
  const h = await open({ text: NUMBERED, scores: 0, height: 1400 });
  try {
    await reading(h.page);
    const at = NUMBERED.indexOf("$$ {#eq-mass}");
    // The caret in the formula's own line, two lines above the label.
    await setSelection(h.page, NUMBERED.lastIndexOf("E = mc^2", at) + 2);
    await new Promise((r) => setTimeout(r, 150));
    const label = await h.page.evaluate(() => {
      const el = Array.from(document.querySelectorAll("#app .mdm-attr")).find((e) => e.textContent === "{#eq-mass}");
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { shown: b.width > 0 && b.height > 0, line: el.closest(".cm-line").textContent };
    });
    assert.ok(label, "the label is not drawn with the equation open");
    assert.equal(label.shown, true);
    assert.equal(label.line, "$$ {#eq-mass}");
    // A caret in the paragraph after it shuts the equation again, and the
    // label goes with its source.
    await setSelection(h.page, NUMBERED.indexOf("After two") + 2);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(await h.page.evaluate(() => /\{#eq-mass\}/.test(document.querySelector("#app .cm-content").innerText)), false);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a numbered equation too wide for the column scrolls in its own box, its number whole at the right and still", { skip }, async () => {
  // The owner's ask (2026-09-30): the number always in view, the scroll
  // bar working, the number not moving with it. The editor's text may be
  // cut between any two letters, and "(4)" stood as three rows beside a
  // formula that could not fit, the grid having given the number the width
  // of one character.
  // Thirty terms: twenty-four left 288px to scroll at the page's 0.9, short
  // of the 300 asked for below (2026-11-16).
  const sum = Array.from({ length: 30 }, (_, i) => "x_{" + (i + 1) + "}").join(" + ");
  const text = "Before.\n\n$$\n" + sum + "\n$$ {#eq-long}\n\nAfter.\n";
  const h = await open({ text, scores: 0, height: 900 });
  try {
    await reading(h.page);
    const read = () =>
      h.page.evaluate(() => {
        const eq = document.querySelector("#app .mdm-math--numbered");
        const disp = eq.querySelector(":scope > .katex-display");
        const num = eq.querySelector(":scope > .mdm-eq-number");
        const col = document.querySelector("#app .cm-content").getBoundingClientRect();
        const n = num.getBoundingClientRect();
        return {
          scrolls: disp.scrollWidth > disp.clientWidth,
          scrollLeft: disp.scrollLeft,
          whole: n.width >= num.scrollWidth - 0.5 && n.height < parseFloat(getComputedStyle(num).fontSize) * 1.5,
          right: Math.round((col.right - n.right) * 10) / 10,
          left: Math.round(n.left * 10) / 10,
          clear: n.left >= disp.getBoundingClientRect().right,
        };
      });
    const before = await read();
    assert.equal(before.scrolls, true, "the formula does not scroll");
    assert.equal(before.whole, true, "the number is not whole on one row");
    assert.equal(before.right, 0, "the number is not at the right of the column");
    assert.equal(before.clear, true, "the formula's box runs under the number");
    await h.page.evaluate(() => {
      document.querySelector("#app .mdm-math--numbered > .katex-display").scrollLeft = 300;
    });
    await new Promise((r) => setTimeout(r, 100));
    const after = await read();
    assert.equal(after.scrollLeft, 300);
    assert.equal(after.left, before.left, "the number moved with the scroll");
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("an equation leaves the same air above and below with a number as without one", { skip }, async () => {
  const h = await open({ text: NUMBERED, scores: 0, height: 1400 });
  try {
    await reading(h.page);
    const gaps = await h.page.evaluate(() => {
      const line = (t) => Array.from(document.querySelectorAll("#app .cm-line")).find((l) => l.textContent.startsWith(t));
      return ["one", "two"].map((k) => line("After " + k).getBoundingClientRect().top - line("Before " + k).getBoundingClientRect().bottom);
    });
    assert.ok(Math.abs(gaps[0] - gaps[1]) < 0.5, "the gaps are " + gaps.join(" and "));
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a label added renumbers the equations after it and every reference to them, as does the header's language, hidden or shown", { skip }, async () => {
  const h = await open({ text: NUMBERED, scores: 0, height: 1400 });
  try {
    await reading(h.page);
    // A labelled equation put in at the head of the document, far above the
    // references: every number moves, and the references with them, though
    // nothing near them changed.
    await h.page.evaluate(() => window.__mdm.view.dispatch({ changes: { from: 0, insert: "$$\nx = y\n$$ {#eq-first}\n\n" } }));
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual((await numberedNow(h.page)).map((s) => s.number), ["(1)", "(2)", "(3)", "(4)", "(5)", "(6)", "(7)"]);
    assert.deepEqual((await eqRefs(h.page)).map((r) => r.text).slice(0, 2), ["Equation\u00a02", "3"]);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    // Its label taken off again: the old numbers come back.
    await h.page.evaluate(() => {
      const text = window.__mdm.view.state.doc.toString();
      const at = text.indexOf(" {#eq-first}");
      window.__mdm.view.dispatch({ changes: { from: at, to: at + " {#eq-first}".length } });
    });
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual((await eqRefs(h.page)).map((r) => r.text).slice(0, 2), ["Equation\u00a01", "2"]);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    // A header the host keeps out of the text, naming the language and the
    // numbering: the text does not change, and the references follow it.
    const text = await h.page.evaluate(() => window.__mdm.view.state.doc.toString());
    const header = "---\nlang: es\ncrossref:\n  eq-labels: roman i\n---\n";
    await update(h.page, header + "\n" + text, false, 0, header);
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual((await eqRefs(h.page)).map((r) => r.text).slice(0, 2), ["Ecuación\u00a0i", "ii"]);
    assert.deepEqual((await numberedNow(h.page)).map((s) => s.number).slice(0, 2), ["(i)", "(ii)"]);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    // The language changed in that header and nothing else: the lines kept
    // back are as many as before, and no other change redraws the document.
    const french = header.replace("lang: es", "lang: fr");
    await update(h.page, french + "\n" + text, false, 0, french);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal((await eqRefs(h.page))[0].text, "Équation\u00a0i");
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a header shown in the text names the equations as it is typed", { skip }, async () => {
  const header = "---\ntitle: T\n---\n\n";
  const h = await open({ text: header + NUMBERED, scores: 0, height: 1400, withFrontMatter: true });
  try {
    await reading(h.page);
    assert.equal((await eqRefs(h.page))[0].text, "Equation\u00a01");
    await h.page.evaluate(() => {
      const text = window.__mdm.view.state.doc.toString();
      const at = text.indexOf("title: T\n") + "title: T\n".length;
      window.__mdm.view.dispatch({ changes: { from: at, insert: "crossref:\n  eq-prefix: \"eq.\"\n" } });
    });
    await new Promise((r) => setTimeout(r, 150));
    const refs = await eqRefs(h.page);
    assert.equal(refs[0].text, "eq.\u00a01");
    assert.equal(refs[3].text, "Eq.\u00a04");
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("what a closer carries that is no equation's label is drawn as the page prints it", { skip }, async () => {
  // `{#fig-x}` after a closer, a label with a period after it, and a label
  // on the line under the closer: Pandoc reads none of them as an attribute
  // and Quarto numbers none of them, so the page prints them as written,
  // beside an equation with no number (measured on Quarto 1.9.37); and a
  // reference to the last prints "?@eq-next".
  const text = "$$\nk = l\n$$ {#fig-x}\n\n$$\nm = n\n$$ {#eq-dot}.\n\n$$\ni = j\n$$\n{#eq-next}\n\nSee @eq-next.\n";
  const h = await open({ text, scores: 0, height: 900 });
  try {
    await reading(h.page);
    const drawn = (await rows(h.page)).map((r) => r.text).filter((t) => t);
    assert.deepEqual(drawn, ["⟦math:k = l⟧{#fig-x}", "⟦math:m = n⟧{#eq-dot}.", "⟦math:i = j⟧", "{#eq-next}", "See ?@eq-next."]);
    assert.equal(await h.page.evaluate(() => document.querySelectorAll("#app .mdm-math--numbered").length), 0);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a citation that names a cross-reference is Quarto's, and Pandoc is not asked about it", { skip }, async () => {
  // Quarto takes the whole of `[@knuth1984; @eq-mass]` and drops the key of
  // the bibliography unprinted, keeping the comma that came before the
  // equation (", Equation 1", measured), so citeproc, which runs after it,
  // never counts it; neither is it in what the editor asks about. The same
  // of `[@shannon1948; @fig-x]`, whose label no figure carries: "?@fig-x",
  // with no comma before it.
  const text = "$$\nE = mc^2\n$$ {#eq-mass}\n\nSee [@knuth1984; @eq-mass], [@shannon1948; @fig-x] and @knuth1984.\n";
  const h = await open({ text, scores: 0, height: 900 });
  try {
    const asked = await citesAsked(h.page);
    assert.equal(asked.body, "[@knuth1984]{#mdmcite-0}\n");
    await reading(h.page);
    assert.deepEqual((await eqRefs(h.page)).map((r) => r.text), [", Equation\u00a01", "?@fig-x"]);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// ---------- Figures by number ----------
//
// A figure with a label is numbered and `@fig-x` reads "Figure 1", as the
// page prints them, where Quarto does both with no help from the filter
// (the owner, 2026-10-12: the lesson's text was to cite its figure as it
// cites its equation, and the editor drew `@fig-circle` as written). The
// words are held against Quarto in crossref.test.js; what is held here is
// which images and which divs the editor takes for figures, what it draws
// with the count, and that the count follows the document. The numbers
// below are the ones `quarto render` printed for this document on 1.9.37
// that day, through the extension's export, and html.test.js sets the two
// surfaces side by side on one like it.
const FIGURES =
  "![Caption A *with* emphasis](a.svg){#fig-a}\n\n" +
  "![Unlabelled](a.svg)\n\n" +
  "![](a.svg){#fig-empty}\n\n" +
  "Text with an inline ![inline cap](a.svg){#fig-inline} image.\n\n" +
  "- ![In a list](a.svg){#fig-list}\n\n" +
  "> ![In a quote](a.svg){#fig-quote}\n\n" +
  "::: {#fig-div}\n![inner alt](a.svg)\n\nDiv caption here.\n:::\n\n" +
  "::: {#fig-subs}\n![Sub one](a.svg){#fig-sub1}\n\n![Sub two](a.svg){#fig-sub2}\n\nSubs caption.\n:::\n\n" +
  "::: {#fig-nocap}\n![only an image](a.svg)\n:::\n\n" +
  "::: {#tbl-x}\n![In a table](a.svg){#fig-intbl}\n\nTable caption.\n:::\n\n" +
  ":::: {#fig-nested}\n::: {.inner}\n![Deep](a.svg){#fig-deep}\n:::\n\nNested caption.\n::::\n\n" +
  "::: {.column}\n![In a plain div](a.svg){#fig-col}\n:::\n\n" +
  "![Plain anchor](a.svg){#plain}\n\n" +
  "[![Linked](a.svg){#fig-link}](https://example.com)\n\n" +
  "![Upper](a.svg){.x #fig-B}\n\n" +
  "| a |\n|---|\n| ![In a cell](a.svg){#fig-cell} |\n\n" +
  "![Dup](a.svg){#fig-a}\n\n" +
  "![Space](a.svg) {#fig-space}\n\n" +
  "![Two ids](a.svg){#fig-one #fig-two}\n\n" +
  "![Last](a.svg){#fig-last}\n\n" +
  "$$\na = b\n$$ {#eq-x}\n\n" +
  "Refs: @fig-a; -@fig-a; [Fig. @fig-empty]; @Fig-list; [@fig-quote; @fig-div]; [@fig-a; @fig-zz]; [see @fig-subs, p. 3]; " +
  "@fig-sub1; @fig-sub2; @fig-deep; [@fig-last; @eq-x]; @fig-B; @fig-col; @fig-link; @fig-nocap; @fig-nested; @fig-two.\n\n" +
  "As written: @fig-intbl; @tbl-x; [@fig-a; @tbl-x]. Nothing carries: @fig-inline; @fig-cell; @fig-space; @fig-b; @fig-one.\n";

// The folder the document is in, which a picture named beside it hangs
// from: with none the editor draws no picture and so no figure.
const FIGURES_SEED = { docBase: "https://vsc.test/home/me/papers" };

// The captions the editor draws under its pictures, and the numbers it
// puts before the paragraph a div is captioned by, each with that
// paragraph's text.
function figuresNow(page) {
  return page.evaluate(() => ({
    captions: Array.from(document.querySelectorAll("#app .mdm-figcaption")).map((e) => e.textContent),
    leads: Array.from(document.querySelectorAll("#app .mdm-figure-lead")).map((e) => e.closest(".cm-line").textContent),
  }));
}
// A reference to a figure is the widget an equation's is (eqRefs), with the
// figure it leads to named on its link.
function figRefs(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("#app .mdm-eqref")).map((e) => ({
      text: e.textContent,
      figures: Array.from(e.querySelectorAll(".mdm-eqref-link[data-mdm-fig]")).map((l) => l.getAttribute("data-mdm-fig")),
      tables: Array.from(e.querySelectorAll(".mdm-eqref-link[data-mdm-tbl]")).map((l) => l.getAttribute("data-mdm-tbl")),
      equations: Array.from(e.querySelectorAll(".mdm-eqref-link[data-mdm-eq]")).map((l) => l.getAttribute("data-mdm-eq")),
      missing: Array.from(e.querySelectorAll(".mdm-eqref-missing")).map((l) => l.textContent),
      title: e.title,
    }))
  );
}

test("a labelled figure is numbered in the order of the document, its caption opening as the page's does, and nothing of its label is drawn", { skip }, async () => {
  const h = await open({ text: FIGURES, scores: 0, height: 3600, seed: FIGURES_SEED });
  try {
    await reading(h.page);
    const drawn = await figuresNow(h.page);
    // One figure with a label and a caption, one with a label and none, and
    // the picture with no label or with a plain anchor left as it was. A
    // label given twice: each keeps its number, 1 and 12. A figure inside a
    // figure, or inside a table, has its letter and no number. The third,
    // the fourth and the tenth (in a list, in a quote, in a link) are
    // counted and are pictures in their line here, with no caption.
    assert.deepEqual(drawn.captions, [
      "Figure\u00a01: Caption A with emphasis",
      "Unlabelled",
      "Figure\u00a02",
      "inner alt",
      "(a) Sub one",
      "(b) Sub two",
      "only an image",
      "(a) In a table",
      "(a) Deep",
      "Figure\u00a09: In a plain div",
      "Plain anchor",
      "Figure\u00a011: Upper",
      "Figure\u00a012: Dup",
      "Figure\u00a013: Two ids",
      "Figure\u00a014: Last",
    ]);
    // A div that is a figure opens the paragraph it is captioned by with
    // its number; the one with no such paragraph, the seventh, shows none.
    assert.deepEqual(drawn.leads, [
      "Figure\u00a05: Div caption here.",
      "Figure\u00a06: Subs caption.",
      "Figure\u00a08: Nested caption.",
    ]);
    // The emphasis of a caption is still read after its number.
    assert.equal(
      await h.page.evaluate(() => document.querySelector("#app .mdm-figcaption").innerHTML),
      "Figure&nbsp;1: Caption A <em>with</em> emphasis"
    );
    // Nothing of a label that made a figure is on screen, a div's on its
    // opener among them, which is out of sight while the div is read (the
    // owner, 2026-11-26). The one written after a space is no attribute of
    // its picture and is printed, as on the page.
    const shown = await h.page.evaluate(() => document.querySelector("#app .cm-content").innerText);
    assert.deepEqual(shown.match(/\{[^}]*#fig-[^}]*\}/g), ["{#fig-space}"]);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a reference to a figure reads as the page prints it, in the link blue, its tooltip the caption, and its source under the caret", { skip }, async () => {
  const h = await open({ text: FIGURES, scores: 0, height: 3600, seed: FIGURES_SEED });
  try {
    await reading(h.page);
    const refs = await figRefs(h.page);
    assert.deepEqual(refs.map((r) => r.text), [
      "Figure\u00a012",
      "12",
      "Fig.\u00a02",
      "Figure\u00a03",
      "Figure\u00a04, Figure\u00a05",
      "Figure\u00a012?@fig-zz",
      "see\u00a06",
      "Figure\u00a06 (a)",
      "Figure\u00a06 (b)",
      "Figure\u00a08 (a)",
      "Figure\u00a014, Equation\u00a01",
      "Figure\u00a011",
      "Figure\u00a09",
      "Figure\u00a010",
      "Figure\u00a07",
      "Figure\u00a08",
      "Figure\u00a013",
      "Figure\u00a01 (a)",
      "Table\u00a01",
      "Figure\u00a012, Table\u00a01",
      "?@fig-inline",
      "?@fig-cell",
      "?@fig-space",
      "?@fig-b",
      "?@fig-one",
    ]);
    assert.deepEqual(refs[4].figures, ["fig-quote", "fig-div"]);
    assert.deepEqual([refs[10].figures, refs[10].equations], [["fig-last"], ["eq-x"]]);
    assert.deepEqual(refs[5].missing, ["?@fig-zz"]);
    // The caption as the page opens it, for the figure the label names now
    // (the later of the two `fig-a`), and the equation beside it as before.
    assert.equal(refs[0].title, "Figure\u00a012: Dup\nCtrl+click to open");
    assert.equal(refs[2].title, "Figure\u00a02\nCtrl+click to open");
    assert.equal(refs[7].title, "(a) Sub one\nCtrl+click to open");
    assert.equal(refs[10].title, "Figure\u00a014: Last\n(1) a = b\nCtrl+click to open");
    assert.equal(refs[5].title, "Figure\u00a012: Dup\n@fig-zz: no figure carries this label\nCtrl+click to open");
    assert.equal(refs[20].title, "@fig-inline: no figure carries this label");
    // A figure inside a div that is a table reads with the table's number
    // after a figure's word, and the table and a figure beside it as the
    // page prints them: the tables are counted since 2026-10-12 (Tables by
    // number, below), and nothing of the three is left as written.
    assert.deepEqual(refs[17].figures, ["fig-intbl"]);
    assert.deepEqual([refs[19].figures, refs[19].tables], [["fig-a"], ["tbl-x"]]);
    assert.equal(refs[18].title, "Table\u00a01: Table caption.\nCtrl+click to open");
    assert.equal(await h.page.evaluate(() => document.querySelectorAll("#app .mdm-cite").length), 0);
    // The link blue on what the page links, and the missing label in bold.
    const look = await h.page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.color = "var(--mdm-link)";
      document.querySelector("#app").appendChild(probe);
      const blue = getComputedStyle(probe).color;
      probe.remove();
      const ref = document.querySelectorAll("#app .mdm-eqref")[5];
      return {
        blue: blue,
        link: getComputedStyle(ref.querySelector(".mdm-eqref-link")).color,
        missingWeight: getComputedStyle(ref.querySelector(".mdm-eqref-missing")).fontWeight,
      };
    });
    assert.equal(look.link, look.blue);
    assert.ok(Number(look.missingWeight) >= 600, look.missingWeight);
    // Under the caret, the source.
    await setSelection(h.page, FIGURES.indexOf("@fig-a; -@fig-a") + 3);
    const open1 = await figRefs(h.page);
    assert.equal(open1.length, 24);
    assert.equal(open1[0].text, "12");
    const source = await h.page.evaluate(() => Array.from(document.querySelectorAll("#app .mdm-cite")).map((e) => e.textContent));
    assert.equal(source[0], "@fig-a");
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a div that is a figure is captioned by its last paragraph and by nothing else, and a reference in a cell or in a caption reads as in the prose", { skip }, async () => {
  // As the page printed each: a paragraph alone in its div is what the div
  // holds and no caption ("Figure 1" under it), and neither is a list, a
  // block of code or a picture that ends one; and the cell reads "see
  // Figure 2 and 1", the caption "Figure 6: A caption that cites Figure 2".
  const text =
    "::: {#fig-alone}\nOnly a paragraph.\n:::\n\n" +
    "::: {#fig-two}\nFirst paragraph.\n\nSecond paragraph.\n:::\n\n" +
    "::: {#fig-list}\n- an item\n\n- another\n:::\n\n" +
    "::: {#fig-code}\nSome text.\n\n```\ncode last\n```\n:::\n\n" +
    "::: {#fig-pic}\nSome text first.\n\n![A picture last](a.svg)\n:::\n\n" +
    "| Work | Picture |\n|------|---------|\n| Cell | see @fig-two and -@fig-alone |\n\n" +
    "![A caption that cites @fig-two](a.svg){#fig-cap}\n\n" +
    "![Another identifier last](a.svg){#fig-not #other}\n\n" +
    "Refs: @fig-alone; @fig-two; @fig-list; @fig-code; @fig-pic; @fig-not.\n";
  const h = await open({ text, scores: 0, height: 1400, seed: FIGURES_SEED });
  try {
    await reading(h.page);
    const drawn = await figuresNow(h.page);
    assert.deepEqual(drawn.leads, ["Figure\u00a02: Second paragraph."]);
    // The last picture carries `fig-not` and then `other`, and Pandoc keeps
    // the identifier written last: it is no figure, and has no number.
    assert.deepEqual(drawn.captions, [
      "A picture last", "Figure\u00a06: A caption that cites Figure\u00a02", "Another identifier last",
    ]);
    const refs = await figRefs(h.page);
    assert.deepEqual(refs.map((r) => r.text), [
      "Figure\u00a02", "1", "Figure\u00a02", "Figure\u00a01", "Figure\u00a02", "Figure\u00a03", "Figure\u00a04", "Figure\u00a05",
      "?@fig-not",
    ]);
    // In the cell and in the caption they are the widget of the prose, with
    // the figure they lead to and its caption in the tooltip.
    const inside = await h.page.evaluate(() => ({
      cell: Array.from(document.querySelectorAll("#app .mdm-table .mdm-eqref-link")).map((l) => l.getAttribute("data-mdm-fig")),
      caption: Array.from(document.querySelectorAll("#app .mdm-figcaption .mdm-eqref")).map((e) => e.title),
    }));
    // A div with no caption says so where its reference tells of it: the
    // number alone, as the page prints under it, and not the picture it
    // ends on taken for a caption.
    assert.equal(refs[7].title, "Figure\u00a05\nCtrl+click to open");
    assert.equal(refs[3].title, "Figure\u00a01\nCtrl+click to open");
    assert.deepEqual(inside.cell, ["fig-two", "fig-alone"]);
    assert.deepEqual(inside.caption, ["Figure\u00a02: Second paragraph.\nCtrl+click to open"]);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a figure added renumbers the figures after it and every reference to them, as does the header's language and its words, hidden or shown", { skip }, async () => {
  const h = await open({ text: FIGURES, scores: 0, height: 3600, seed: FIGURES_SEED });
  try {
    await reading(h.page);
    // A labelled figure put in at the head of the document, far above the
    // references: every number moves, and the references with them, though
    // nothing near them changed.
    await h.page.evaluate(() => window.__mdm.view.dispatch({ changes: { from: 0, insert: "![First](a.svg){#fig-first}\n\n" } }));
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual((await figuresNow(h.page)).captions.slice(0, 2), ["Figure\u00a01: First", "Figure\u00a02: Caption A with emphasis"]);
    assert.deepEqual((await figuresNow(h.page)).leads[0], "Figure\u00a06: Div caption here.");
    assert.deepEqual((await figRefs(h.page)).map((r) => r.text).slice(0, 3), ["Figure\u00a013", "13", "Fig.\u00a03"]);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    // Its label taken off again: the old numbers come back.
    await h.page.evaluate(() => {
      const text = window.__mdm.view.state.doc.toString();
      const at = text.indexOf("{#fig-first}");
      window.__mdm.view.dispatch({ changes: { from: at, to: at + "{#fig-first}".length } });
    });
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual((await figuresNow(h.page)).captions.slice(0, 2), ["First", "Figure\u00a01: Caption A with emphasis"]);
    assert.deepEqual((await figRefs(h.page)).map((r) => r.text).slice(0, 3), ["Figure\u00a012", "12", "Fig.\u00a02"]);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    // A header the host keeps out of the text, naming the language, the
    // numbering and the delimiter: the text does not change, and the
    // captions and the references follow it.
    const text = await h.page.evaluate(() => window.__mdm.view.state.doc.toString());
    const header = "---\nlang: es\ncrossref:\n  fig-labels: roman i\n  title-delim: \".\"\n---\n";
    await update(h.page, header + "\n" + text, false, 0, header);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal((await figuresNow(h.page)).captions[1], "Figura\u00a0i. Caption A with emphasis");
    assert.equal((await figuresNow(h.page)).leads[0], "Figura\u00a0v. Div caption here.");
    assert.deepEqual((await figRefs(h.page)).map((r) => r.text).slice(0, 2), ["Figura\u00a0xii", "xii"]);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    // The caption's word changed in that header and nothing else, which no
    // reference shows (`fig-title` renames the captions alone): the
    // captions are drawn again all the same.
    const titled = header.replace("crossref:\n", "crossref:\n  fig-title: \"Lámina\"\n");
    await update(h.page, titled + "\n" + text, false, 0, titled);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal((await figuresNow(h.page)).captions[1], "Lámina\u00a0i. Caption A with emphasis");
    assert.equal((await figRefs(h.page))[0].text, "Figura\u00a0xii");
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    // That word changed again and nothing else: the header has the lines it
    // had, the text is the text it was and no equation reads otherwise, so
    // nothing but the figures' own count says the document is to be drawn
    // again.
    const renamed = titled.replace("Lámina", "Estampa");
    await update(h.page, renamed + "\n" + text, false, 0, renamed);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal((await figuresNow(h.page)).captions[1], "Estampa\u00a0i. Caption A with emphasis");
    assert.equal((await figuresNow(h.page)).leads[0], "Estampa\u00a0v. Div caption here.");
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a header shown in the text names the figures as it is typed", { skip }, async () => {
  const header = "---\ntitle: T\n---\n\n";
  const text = header + "![A caption](a.svg){#fig-a}\n\nSee @fig-a.\n";
  const h = await open({ text, scores: 0, height: 900, withFrontMatter: true, seed: FIGURES_SEED });
  try {
    await reading(h.page);
    assert.equal((await figuresNow(h.page)).captions[0], "Figure\u00a01: A caption");
    await h.page.evaluate(() => {
      const text = window.__mdm.view.state.doc.toString();
      const at = text.indexOf("title: T\n") + "title: T\n".length;
      window.__mdm.view.dispatch({ changes: { from: at, insert: "lang: de\n" } });
    });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal((await figuresNow(h.page)).captions[0], "Abbildung\u00a01: A caption");
    assert.equal((await figRefs(h.page))[0].text, "Abbildung\u00a01");
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// A picture that loads, 100 by 70 and empty: PNG above does not decode
// (its chunks fail their checks), so it is drawn as a broken image across
// the column, which no place across it can be read off.
const BOX = "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22100%22%20height%3D%2270%22%2F%3E";

// Where each drawn picture stands across the column, by its caption: the
// room it leaves at its left and at its right, and where its caption's
// words start.
async function figuresAcross(page) {
  await page.waitForFunction(() => Array.from(document.querySelectorAll("#app .mdm-figure img")).every((i) => i.complete && i.naturalWidth > 0), { timeout: 5000 });
  return page.evaluate(() => {
    const col = document.querySelector("#app .cm-content .cm-line").getBoundingClientRect();
    return Array.from(document.querySelectorAll("#app .mdm-figure")).map((f) => {
      const img = f.querySelector("img").getBoundingClientRect();
      const words = document.createRange();
      words.selectNodeContents(f.querySelector(".mdm-figcaption"));
      return {
        caption: f.querySelector(".mdm-figcaption").textContent,
        left: Math.round(img.left - col.left),
        right: Math.round(col.right - img.right),
        captionLeft: Math.round(words.getBoundingClientRect().left - col.left),
        captionRight: Math.round(col.right - words.getBoundingClientRect().right),
      };
    });
  });
}

test("a figure stands across the column where its fig-align or the header's asks, in the middle where neither does, its caption at the left under it", { skip }, async () => {
  // Quarto's `fig-align` (the owner, 2026-11-20: "make the editor respect
  // the fig-align of the figures"): on a figure's own braces, or in the
  // header for every figure, under `format: html:` before the top level as
  // the page reads it. `default` and nothing at all stand the figure where
  // the header says, and in the middle where it says nothing, and a word
  // Quarto does not know in the middle, as Quarto does (the owner,
  // 2026-11-21: "centre by default"; until then MDM stood it at the left).
  // Only a figure is placed so, a picture with a caption or a label: one
  // with neither is a picture in its paragraph on the page, at the left.
  // The caption stands under the picture the same way, in the middle under
  // one in the middle and at the right under one at the right (the owner,
  // 2026-11-21: "every caption centred where what it captions is
  // centred"; Quarto's page leaves it at the left).
  const body =
    "![Plain](" + BOX + ")\n\n" +
    "![Left](" + BOX + "){fig-align=\"left\"}\n\n" +
    "![Center](" + BOX + "){fig-align=\"center\"}\n\n" +
    "![Right](" + BOX + "){fig-align=right}\n\n" +
    "![Default](" + BOX + "){fig-align=\"default\"}\n\n" +
    "![Unknown](" + BOX + "){fig-align=\"middle\"}\n\n" +
    "![Labelled](" + BOX + "){#fig-l fig-align=\"right\"}\n\n" +
    "![](" + BOX + "){#fig-bare fig-align=\"center\"}\n\n" +
    "![](" + BOX + "){fig-align=\"center\"}\n\n" +
    "After.\n";
  const h = await open({ text: body, scores: 0, height: 2600 });
  // Each figure by its caption, and where it and its caption stand: left,
  // center or right, the caption's said only where it is not the picture's.
  const where = async function () {
    await new Promise((r) => setTimeout(r, 200));
    const side = (left, right) => (left === 0 ? "left" : right === 0 ? "right" : Math.abs(left - right) <= 1 ? "center" : "astray");
    return (await figuresAcross(h.page)).map((f) => {
      const picture = side(f.left, f.right);
      const caption = f.caption ? side(f.captionLeft, f.captionRight) : picture;
      return (f.caption || "(none)") + " " + picture + (caption !== picture ? ", its caption " + caption : "");
    });
  };
  try {
    await reading(h.page);
    assert.deepEqual(await where(), [
      "Plain center",
      "Left left",
      "Center center",
      "Right right",
      "Default center",
      "Unknown center",
      "Figure\u00a01: Labelled right",
      "Figure\u00a02 center",
      "(none) left",
    ]);
    // The header's, which every figure takes that names none of its own.
    const header = "---\nfig-align: right\n---\n";
    await update(h.page, header + "\n" + body, false, 0, header);
    assert.deepEqual(await where(), [
      "Plain right",
      "Left left",
      "Center center",
      "Right right",
      "Default right",
      "Unknown center",
      "Figure\u00a01: Labelled right",
      "Figure\u00a02 center",
      "(none) left",
    ]);
    // What the header says for the page is taken over what it says for the
    // document.
    const page = "---\nfig-align: right\nformat:\n  html:\n    fig-align: center\n---\n";
    await update(h.page, page + "\n" + body, false, 0, page);
    assert.deepEqual((await where()).slice(0, 2), ["Plain center", "Left left"]);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
  // A header typed in the text moves the figures as it is typed, though
  // nothing near them changes: a word changed in place, so that the
  // document keeps its count of lines, which redraws it whole on its own.
  const shown = "---\ntitle: T\nfig-align: left\n---\n\n![A caption](" + BOX + ")\n\nAfter.\n";
  const g = await open({ text: shown, scores: 0, height: 900, withFrontMatter: true });
  try {
    await reading(g.page);
    assert.deepEqual((await figuresAcross(g.page)).map((f) => f.left), [0]);
    await g.page.evaluate(() => {
      const text = window.__mdm.view.state.doc.toString();
      const at = text.indexOf("fig-align: left") + "fig-align: ".length;
      window.__mdm.view.dispatch({ changes: { from: at, to: at + "left".length, insert: "center" } });
    });
    await new Promise((r) => setTimeout(r, 200));
    const [f] = await figuresAcross(g.page);
    assert.ok(f.left > 100 && Math.abs(f.left - f.right) <= 1, JSON.stringify(f));
    assert.equal(await g.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(g.errors, []);
  } finally {
    await g.close();
  }
});

test("an open picture shows its attributes wherever the caret stands in it, a figure's label among them", { skip }, async () => {
  // The label is the figure's number on the page and none of its text, and
  // the width is the picture's size, so shut neither is drawn; open, the
  // block stands small and faint after the address with the caret anywhere
  // in the image, as an equation's label does. It showed only once the caret
  // came onto it, at the end of the line: `{#fig-circle}` was not to be
  // seen from the caption it numbers (the owner, 2026-10-12).
  const text =
    "![Brass](a.svg){#fig-brass width=30%}\n\n" +
    "![Sized](a.svg){width=40%}\n\n" +
    "A sentence with ![inline](a.svg){width=2em} in it and [a link](https://example.com){.external} after.\n\n" +
    "Far ![far](a.svg) from (its braces){.far} here.\n\n" +
    "After.\n";
  const h = await open({ text, scores: 0, height: 1400, seed: FIGURES_SEED });
  const attrs = async function (at) {
    await setSelection(h.page, at);
    await new Promise((r) => setTimeout(r, 150));
    return h.page.evaluate(() =>
      Array.from(document.querySelectorAll("#app .mdm-attr")).map((e) => {
        const b = e.getBoundingClientRect();
        return { text: e.textContent, shown: b.width > 0 && b.height > 0, line: e.closest(".cm-line").textContent };
      })
    );
  };
  try {
    await reading(h.page);
    // Shut, nothing of them: the caret is in the last paragraph.
    assert.deepEqual(await attrs(text.indexOf("After.") + 2), []);
    assert.equal(await h.page.evaluate(() => /\{[^}]*(?:width|fig-)[^}]*\}/.test(document.querySelector("#app .cm-content").innerText)), false);
    // The caret in the caption of a figure, and then in its address.
    const brass = [{ text: "{#fig-brass width=30%}", shown: true, line: "![Brass](a.svg){#fig-brass width=30%}" }];
    assert.deepEqual(await attrs(text.indexOf("Brass") + 2), brass);
    assert.deepEqual(await attrs(text.indexOf("a.svg") + 2), brass);
    // And in the braces themselves, which are the image's own source: the
    // image stays open around them, its address set as an open one's is.
    // It was drawn again as soon as the caret was past the address, which
    // put the picture where the line had been, under a click meant for the
    // label (the owner, 2026-10-12: "I cannot edit it, the image comes
    // back").
    assert.deepEqual(await attrs(text.indexOf("#fig-brass") + 3), brass);
    assert.deepEqual(await attrs(text.indexOf("width=30%") + 3), brass);
    assert.deepEqual(
      await h.page.evaluate(() => Array.from(document.querySelectorAll("#app .mdm-link-dest")).map((e) => e.textContent)),
      ["a.svg"]
    );
    // A picture with no label has its width in view the same way, and so
    // has one in a sentence.
    assert.deepEqual(await attrs(text.indexOf("Sized") + 2), [
      { text: "{width=40%}", shown: true, line: "![Sized](a.svg){width=40%}" },
    ]);
    const sentence = "A sentence with ![inline](a.svg){width=2em} in it and a link after.";
    assert.deepEqual(await attrs(text.indexOf("inline") + 2), [{ text: "{width=2em}", shown: true, line: sentence }]);
    assert.deepEqual(await attrs(text.indexOf("width=2em") + 3), [{ text: "{width=2em}", shown: true, line: sentence }]);
    // The caret in the sentence and outside the picture opens neither.
    assert.deepEqual(await attrs(text.indexOf("A sentence") + 2), []);
    // The braces have to stand straight after the image to be its own: a
    // block further on in the paragraph is not opened by it.
    assert.deepEqual(await attrs(text.indexOf("far](") + 1), []);
    // Nor do they open it: under the caret they are shown, as any are, and
    // the picture stays drawn.
    assert.deepEqual(await attrs(text.indexOf("{.far}") + 3), [{ text: "{.far}", shown: true, line: "Far  from (its braces){.far} here." }]);
    // A link's attributes are still the caret's to find (G014): its text
    // open, they are not drawn, and under the caret they are.
    assert.deepEqual(await attrs(text.indexOf("a link") + 2), []);
    assert.deepEqual((await attrs(text.indexOf("{.external}") + 3)).map((a) => a.text), ["{.external}"]);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("the label of a figure, of an equation and of a table is drawn alike while its source is open: the code face, one size and one ink, in a line of prose or on a card", { skip }, async () => {
  // `{#fig-x}`, `{#eq-x}` and `{#tbl-x}` are one thing to the reader, the
  // name a block is cited by, and one behaviour is owed to the three: each
  // in view with its source open, small and faint, and none of it drawn
  // with the source shut. They were three looks (the owner, 2026-10-12):
  // the table's stood in its caption as words of the prose, at the size and
  // in the ink of the prose, and the one on the closer of an equation, which
  // is a line of a card, took 0.88em of the card's 0.88em, 12.39px beside
  // the 14.08px of a picture's at a prose of 16px.
  const text =
    "Prose.\n\n" +
    "![Brass](a.svg){#fig-brass}\n\n" +
    "$$\na = b\n$$ {#eq-block}\n\n" +
    "Inline $$c = d$$ {#eq-inline} here.\n\n" +
    TABLE("T1") + "\n: Beside {#tbl-beside}\n\n" +
    TABLE("T2") + ": Under {#tbl-under}\n\n" +
    TABLE("T3") + "\n: Classes {.striped}\n\n" +
    TABLE("T4") + "\n: Another kind {#other}\n\n" +
    "After.\n";
  // The braces that hold `name`, as drawn with the caret at `at`: whether
  // they are set as a label and what is set so with them, their size, face
  // and ink, and whether their line is a card's.
  const braces = async function (page, name, at) {
    await setSelection(page, at);
    await new Promise((r) => setTimeout(r, 150));
    return page.evaluate((name) => {
      const walk = document.createTreeWalker(document.querySelector("#app .cm-content"), NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walk.nextNode())) {
        if (node.textContent.indexOf(name) < 0 || node.textContent.indexOf("{") < 0) continue;
        const el = node.parentElement;
        const cs = getComputedStyle(el);
        // In the source, and not in the caption drawn over a table.
        const line = el.closest(".cm-line");
        if (!line) continue;
        return {
          label: !!el.closest(".mdm-attr"),
          text: (el.closest(".mdm-attr") || el).textContent,
          px: Math.round(parseFloat(cs.fontSize) * 100) / 100,
          face: cs.fontFamily,
          ink: cs.color,
          card: !!line && line.classList.contains("mdm-src-line"),
          differ: window.__mdm.checkDecorations(),
        };
      }
      return null;
    }, name);
  };
  const cases = [
    ["#fig-brass", text.indexOf("Brass") + 2, false],
    ["#eq-block", text.indexOf("a = b") + 1, true],
    ["#eq-inline", text.indexOf("c = d") + 1, false],
    // A caption written beside its table is a line of the table's card
    // while the two are open, as the one written straight under the last
    // row is (the owner, 2026-11-20: until then it stood as prose).
    ["#tbl-beside", text.indexOf("| T1 |") + 3, true],
    ["#tbl-beside", text.indexOf("Beside") + 2, true],
    ["#tbl-under", text.indexOf("| T2 |") + 3, true],
    [".striped", text.indexOf("Classes") + 2, true],
  ];
  for (const face of ["roman", "sans"]) {
    const h = await open({ text, scores: 0, height: 1600, seed: FIGURES_SEED });
    try {
      await postSettings(h.page, { textFont: face });
      await new Promise((r) => setTimeout(r, 300));
      await reading(h.page);
      // Shut, none of them is drawn.
      assert.equal(await h.page.evaluate(() => /\{[#.](?:fig|eq|tbl|striped)/.test(document.querySelector("#app .cm-content").innerText)), false, face);
      const prose = await h.page.evaluate(() => parseFloat(getComputedStyle(document.querySelector("#app .cm-content .cm-line")).fontSize));
      const figure = await braces(h.page, cases[0][0], cases[0][1]);
      assert.equal(figure.label, true, face);
      assert.ok(Math.abs(figure.px - 0.88 * prose) < 0.01, face + ": a picture's label at " + figure.px + "px beside a prose of " + prose + "px");
      assert.ok(/monospace/.test(figure.face), figure.face);
      for (const [name, at, card] of cases) {
        const seen = await braces(h.page, name, at);
        assert.ok(seen, face + " " + name + ": not on screen with its source open");
        // The braces and nothing beside them: the words of a caption are
        // the caption's, set as the rest of its line.
        assert.deepEqual(
          { label: seen.label, text: seen.text, px: seen.px, face: seen.face, ink: seen.ink, card: seen.card, differ: seen.differ },
          { label: true, text: "{" + name + "}", px: figure.px, face: figure.face, ink: figure.ink, card: card, differ: null },
          face + " " + name
        );
      }
      // Braces a caption ends on that name another kind of thing are words
      // of the caption, printed with it, and are set as its words, on the
      // card in the card's size.
      const other = await braces(h.page, "#other", text.indexOf("Another kind") + 2);
      const cardPx = await h.page.evaluate(() =>
        Math.round(parseFloat(getComputedStyle(document.querySelector("#app .cm-line.mdm-table-line")).fontSize) * 100) / 100
      );
      assert.deepEqual([other.label, other.card, other.px], [false, true, cardPx], face);
      assert.deepEqual(h.errors, []);
    } finally {
      await h.close();
    }
  }
});

// ---------- Tables by number ----------
//
// A table is captioned by the paragraph beside it that opens with a colon,
// and numbered where that caption ends on a label: "Table 1: ..." over the
// table and "Table 1" for `@tbl-x`, as the page prints them, where Quarto
// does both (the owner, 2026-10-12: tables centred, captioned and cited,
// with the caption over the table, B on design/design-table-caption.html).
// The words are held against Quarto in crossref.test.js; what is held here
// is which paragraph the editor takes for a table's caption, what it draws
// of it and where, and that the count follows the document. Every caption
// and every reference below is what `quarto render` printed for this
// document on 1.9.37 that day, through the extension's export
// (tests/tmp/tbl-crossref/fixture), and html.test.js sets the two surfaces
// side by side on one like it.
const TABLE = (name) => "| " + name + " | x |\n|---|---|\n| r | y |\n";
const TABLES =
  "Opening.\n\n" +
  TABLE("T1") + "\n: The first, *after* its table {#tbl-one}\n\n" +
  "Between.\n\n" +
  ": The second, before {#tbl-two}\n\n" + TABLE("T2") + "\n" +
  "Table: The third {#tbl-three}\n\n" + TABLE("T3") + "\n: A second caption {#tbl-lost}\n\n" +
  "Prose.\n\n" +
  TABLE("T4") + "\n: Between two {#tbl-four}\n\n" + TABLE("T5") + "\n" +
  "Prose.\n\n" +
  TABLE("T6") + ": No blank line {#tbl-six}\n\n" +
  TABLE("T7") + "\n: No label\n\n" +
  TABLE("T8") + "\n: Another kind {#other}\n\n" +
  TABLE("T9") + "\n: Classes only {.striped}\n\n" +
  TABLE("T10") + "\n: {#tbl-only}\n\n" +
  TABLE("T11") + "\nTABLE: Not a caption {#tbl-upper}\n\n" +
  "> " + TABLE("T12").replace(/\n(?=.)/g, "\n> ") + ">\n> : In a quote {#tbl-quote}\n\n" +
  "::: {#tbl-div}\n" + TABLE("T13") + "\nThe div's paragraph.\n:::\n\n" +
  "::: {#tbl-bare}\n" + TABLE("T14") + ":::\n\n" +
  "::: {#tbl-panel}\n" + TABLE("T15") + "\n: Sub one {#tbl-suba}\n\n" + TABLE("T16") + "\n: Sub two {#tbl-subb}\n\nPanel caption.\n:::\n\n" +
  "::: {#fig-holder}\n" + TABLE("T17") + "\n: In a figure {#tbl-infig}\n\nFigure caption.\n:::\n\n" +
  TABLE("T18") + "\nLast.\n\n" +
  ": Straight over it, no blank line {#tbl-over}\n" + TABLE("T19") + "\n" +
  TABLE("T20") + "\n: Class first {.striped #tbl-late}\n\n" +
  "$$\na = b\n$$ {#eq-x}\n\n" +
  "Refs: @tbl-one; -@tbl-one; [Tab. @tbl-two]; @Tbl-three; [@tbl-four; @tbl-six]; [@tbl-one; @tbl-zz]; @tbl-only; @tbl-quote; " +
  "@tbl-div; @tbl-bare; @tbl-panel; @tbl-suba; @tbl-subb; @tbl-infig; @fig-holder; [@tbl-one; @eq-x]; @tbl-over.\n\n" +
  "Nothing carries: @tbl-lost; @tbl-upper; @tbl-five; @tbl-late.\n";

// Every drawn table by the first cell of its head, with the caption drawn
// by it (null for a table with none) and the side of the table it is drawn
// on, how many rows its body has, and how far its middle and its caption's
// stand from the middle of the block they are drawn in.
function tablesNow(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("#app .mdm-table")).map((w) => {
      const box = w.getBoundingClientRect();
      const table = w.querySelector("table").getBoundingClientRect();
      const cap = w.querySelector(".mdm-table-caption");
      const words = cap ? document.createRange() : null;
      if (words) words.selectNodeContents(cap);
      const ink = words ? words.getBoundingClientRect() : null;
      const middle = box.left + box.width / 2;
      return {
        head: w.querySelector("th").textContent,
        caption: cap ? cap.textContent : null,
        rows: w.querySelectorAll("tbody tr").length,
        off: Math.round((table.left + table.width / 2 - middle) * 10) / 10,
        captionOff: ink ? Math.round((ink.left + ink.width / 2 - middle) * 10) / 10 : null,
        side: !cap ? null : cap.getBoundingClientRect().bottom <= table.top + 0.5 ? "over" : cap.getBoundingClientRect().top >= table.bottom - 0.5 ? "under" : "across",
      };
    })
  );
}
// A reference to a table is the widget an equation's is (eqRefs), with the
// table it leads to named on its link.
function tblRefs(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("#app .mdm-eqref")).map((e) => ({
      text: e.textContent,
      tables: Array.from(e.querySelectorAll(".mdm-eqref-link[data-mdm-tbl]")).map((l) => l.getAttribute("data-mdm-tbl")),
      figures: Array.from(e.querySelectorAll(".mdm-eqref-link[data-mdm-fig]")).map((l) => l.getAttribute("data-mdm-fig")),
      equations: Array.from(e.querySelectorAll(".mdm-eqref-link[data-mdm-eq]")).map((l) => l.getAttribute("data-mdm-eq")),
      missing: Array.from(e.querySelectorAll(".mdm-eqref-missing")).map((l) => l.textContent),
      title: e.title,
    }))
  );
}
// The lines of source on screen, the blank ones aside.
function sourceLines(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).map((l) => l.textContent).filter((t) => t.trim())
  );
}

// ---------- Options at the head of a block ----------
//
// A score and a piece of code take a label, a caption and a place the one
// way, in lines at their head that open with the language's comment mark
// and a `|`, as a cell of Quarto's does (the owner, 2026-11-21: "both are
// called with ```"; blockOptionsOf in main.js, blockOptions in
// mdm-crossref.js). A score with a `fig-` label is a figure, numbered with
// the pictures, its caption under it; a code block with an `lst-` label and
// an `lst-cap` a listing, numbered apart, its caption over its card, and so
// is one in Quarto's own braces on the fence, and in braces only. The
// lines are put away while the block is shut and are on its card, in the
// ink of a comment, while it is open. html.test.js holds the page to it.
const SCORE_OPTIONS = [
  "![A picture first.](" + BOX + "){#fig-pic}",
  "",
  "```abc",
  "%| label: fig-tune",
  '%| fig-cap: "A *short* tune."',
  "X:1",
  "K:C",
  "CDEF|",
  "```",
  "",
  "```abc",
  '%| fig-cap: "No label."',
  "%| fig-align: left",
  "%| fig-cap-location: bottom",
  "X:1",
  "K:C",
  "GABc|",
  "```",
  "",
  "```abc",
  "%| fig-align: right",
  "X:1",
  "K:C",
  "cBAG|",
  "```",
  "",
  "```abc",
  "%| label: fig-bare",
  "X:1",
  "K:C",
  "C4|",
  "```",
  "",
  "See @fig-tune, @fig-bare and @fig-pic.",
  "",
].join("\n");

// Each score's widget: its classes, its caption's words and how they are
// set, and whether a line of options is on screen.
function scoresNow(page) {
  return page.evaluate(() => ({
    scores: Array.from(document.querySelectorAll("#app .mdm-score")).map((b) => {
      const cap = b.querySelector(".mdm-score-caption");
      const svg = b.querySelector("code.language-abc svg");
      const side = !cap || !svg ? null : cap.getBoundingClientRect().bottom <= svg.getBoundingClientRect().top + 1 ? "over" : "under";
      return { cls: b.className, caption: cap ? cap.textContent : null, align: cap ? getComputedStyle(cap).textAlign : null, side: side };
    }),
    options: Array.from(document.querySelectorAll("#app .cm-line")).filter((l) => /^[%#/]+\| /.test(l.textContent)).map((l) => l.textContent),
    marked: Array.from(document.querySelectorAll("#app .mdm-block-option")).map((m) => m.textContent),
  }));
}

test("a score whose options give it a label is a figure numbered among the pictures, captioned under it as it stands, and its options are put away while it is shut", { skip }, async () => {
  const h = await open({ text: SCORE_OPTIONS, scores: 4, height: 2400 });
  try {
    await reading(h.page);
    await h.page.waitForFunction(() => document.querySelectorAll("#app code.language-abc svg").length >= 4);
    const shut = await scoresNow(h.page);
    // The picture is Figure 1 and the scores count on from it; the one with
    // a caption and no label has its caption and no number, the one with a
    // label and no caption its number alone, and the one with a place and
    // nothing else no caption.
    assert.deepEqual(shut.scores.map((s) => s.caption), ["Figure\u00a02: A short tune.", "No label.", null, "Figure\u00a03"]);
    assert.equal(await h.page.evaluate(() => document.querySelector("#app .mdm-score-caption").innerHTML), "Figure&nbsp;2: A <em>short</em> tune.");
    assert.deepEqual(shut.scores.map((s) => s.cls), [
      "mdm-score mdm-score--cap-top",
      "mdm-score mdm-score--at-left mdm-score--captioned",
      "mdm-score mdm-score--at-right",
      "mdm-score mdm-score--cap-top",
    ]);
    // A score's caption over it, unless its own `fig-cap-location` says
    // under (the owner, 2026-11-21: a score is, as a table is, often long
    // in the vertical), and the header's word for those that say none.
    assert.deepEqual(shut.scores.map((s) => s.side), ["over", "under", null, "over"]);
    const text = await h.page.evaluate(() => window.__mdm.view.state.doc.toString());
    const under = "---\nfig-cap-location: bottom\n---\n";
    await update(h.page, under + "\n" + text, false, 0, under);
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual((await scoresNow(h.page)).scores.map((s) => s.side), ["under", "under", null, "under"]);
    const over = "---\nfig-cap-location: bottom\nformat:\n  html:\n    fig-cap-location: top\n---\n";
    await update(h.page, over + "\n" + text, false, 0, over);
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual((await scoresNow(h.page)).scores.map((s) => s.side), ["over", "under", null, "over"]);
    // The header moves the picture's caption too, which stands under it
    // where nothing says otherwise, as Quarto has it.
    const picture = () =>
      h.page.evaluate(() => {
        const f = document.querySelector("#app .mdm-figure");
        return f.querySelector(".mdm-figcaption").getBoundingClientRect().bottom <= f.querySelector("img").getBoundingClientRect().top + 1 ? "over" : "under";
      });
    assert.equal(await picture(), "over");
    await update(h.page, text, false, 0, "");
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(await picture(), "under");
    assert.deepEqual((await scoresNow(h.page)).scores.map((s) => s.side), ["over", "under", null, "over"]);

    // Where the scores stand, in the middle here, or where its own word says.
    assert.deepEqual(shut.scores.map((s) => s.align), ["center", "left", null, "center"]);
    const across = await h.page.evaluate(() => {
      const col = document.querySelector("#app .cm-content").getBoundingClientRect();
      return Array.from(document.querySelectorAll("#app code.language-abc svg")).map((svg) => {
        const b = svg.getBoundingClientRect();
        return [Math.round(b.left - col.left), Math.round(col.right - b.right)];
      });
    });
    assert.equal(across[1][0], 0, "the score at its own left");
    assert.equal(across[2][1], 0, "the score at its own right");
    assert.ok(Math.abs(across[0][0] - across[0][1]) <= 1, "the score in the middle: " + across[0]);
    // Set at the left, the scores and the captions that follow them move;
    // the ones that name a place stay.
    await postSettings(h.page, { scoreAlign: "left" });
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual((await scoresNow(h.page)).scores.map((s) => s.align), ["left", "left", null, "left"]);
    await postSettings(h.page, { scoreAlign: "center" });
    await new Promise((r) => setTimeout(r, 200));
    // The references read the numbers the captions carry.
    assert.deepEqual((await figRefs(h.page)).map((r) => [r.text, r.figures]), [
      ["Figure\u00a02", ["fig-tune"]],
      ["Figure\u00a03", ["fig-bare"]],
      ["Figure\u00a01", ["fig-pic"]],
    ]);
    // Shut, no line of options is on screen.
    assert.deepEqual(shut.options, []);
    // Open, the first score's options are on its card in a comment's ink,
    // and its caption still stands under the drawing.
    await setSelection(h.page, SCORE_OPTIONS.indexOf("CDEF"));
    await new Promise((r) => setTimeout(r, 200));
    const open = await scoresNow(h.page);
    assert.deepEqual(open.options, ["%| label: fig-tune", '%| fig-cap: "A *short* tune."']);
    assert.deepEqual(open.marked.join("\n"), '%| label: fig-tune\n%| fig-cap: "A *short* tune."');
    assert.equal(open.scores[0].caption, "Figure\u00a02: A short tune.");
    // The caption typed changes under the drawing as it is typed.
    await h.page.evaluate((at) => window.__mdm.view.dispatch({ changes: { from: at, to: at + 5, insert: "long" } }), SCORE_OPTIONS.indexOf("short"));
    await new Promise((r) => setTimeout(r, 200));
    assert.equal((await scoresNow(h.page)).scores[0].caption, "Figure\u00a02: A long tune.");
    // A label taken out of the options leaves the score a picture's
    // number short, and the references after it with it.
    await h.page.evaluate(() => {
      const text = window.__mdm.view.state.doc.toString();
      const at = text.indexOf("%| label: fig-tune\n");
      window.__mdm.view.dispatch({ changes: { from: at, to: at + "%| label: fig-tune\n".length } });
    });
    await reading(h.page);
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual((await scoresNow(h.page)).scores.map((s) => s.caption), ["A long tune.", "No label.", null, "Figure\u00a02"]);
    assert.deepEqual((await figRefs(h.page)).map((r) => r.text), ["?@fig-tune", "Figure\u00a02", "Figure\u00a01"]);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
  // A header shown in the text, its word changed in place: nothing else of
  // the document changes, and the captions move all the same.
  const shown = "---\ntitle: T\nfig-cap-location: top\n---\n\n";
  const h2 = await open({ text: shown + SCORE_OPTIONS, scores: 4, height: 2400, withFrontMatter: true });
  try {
    await reading(h2.page);
    await h2.page.waitForFunction(() => document.querySelectorAll("#app code.language-abc svg").length >= 4);
    assert.deepEqual((await scoresNow(h2.page)).scores.map((s) => s.side), ["over", "under", null, "over"]);
    await h2.page.evaluate(() => {
      const at = window.__mdm.view.state.doc.toString().indexOf("fig-cap-location: top") + "fig-cap-location: ".length;
      window.__mdm.view.dispatch({ changes: { from: at, to: at + 3, insert: "bottom" } });
    });
    await reading(h2.page);
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual((await scoresNow(h2.page)).scores.map((s) => s.side), ["under", "under", null, "under"]);
    assert.equal(await h2.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h2.errors, []);
  } finally {
    await h2.close();
  }
});

const CODE_OPTIONS = [
  "```python",
  "#| label: lst-scale",
  '#| lst-cap: "The scale, *step* by step."',
  "for step in [2, 1, 2]:",
  "    print(step)",
  "```",
  "",
  "```python",
  '#| lst-cap: "A caption with no label."',
  "print(2)",
  "```",
  "",
  "```python",
  "#| label: lst-nocap",
  "print(3)",
  "```",
  "",
  '```{#lst-native .python lst-cap="In the braces."}',
  "print(4)",
  "```",
  "",
  "```js",
  "//| label: lst-js",
  '//| lst-cap: "Another language, another mark."',
  "let x = 1;",
  "```",
  "",
  "```",
  "#| label: lst-plain",
  '#| lst-cap: "No language, no options."',
  "plain",
  "```",
  "",
  '```python #lst-bare lst-cap="Not in braces."',
  "print(5)",
  "```",
  "",
  "See @lst-scale, @lst-native, @lst-js, [@lst-scale; @lst-zz], @lst-nocap and @lst-bare.",
  "",
].join("\n");

function listingsNow(page) {
  return page.evaluate(() => ({
    captions: Array.from(document.querySelectorAll("#app .mdm-listing-caption")).map((c) => c.textContent),
    first: Array.from(document.querySelectorAll("#app .cm-line.mdm-code-first")).map((l) => l.textContent),
    options: Array.from(document.querySelectorAll("#app .cm-line")).filter((l) => /^[%#/]+\| /.test(l.textContent)).map((l) => l.textContent),
    marked: Array.from(document.querySelectorAll("#app .mdm-block-option")).map((m) => m.textContent),
  }));
}

test("a code block whose options give it an lst- label and a caption is a listing, numbered apart with its caption over its card, and its options are put away while it is shut", { skip }, async () => {
  const h = await open({ text: CODE_OPTIONS, scores: 0, height: 2400, clipboard: true });
  try {
    await reading(h.page);
    const shut = await listingsNow(h.page);
    // A listing with both, in the options or in Quarto's own braces, and in
    // either language's mark; a caption with no label, or a label with no
    // caption, makes none, as on Quarto's page.
    assert.deepEqual(shut.captions, [
      "Listing\u00a01: The scale, step by step.",
      "Listing\u00a02: In the braces.",
      "Listing\u00a03: Another language, another mark.",
    ]);
    assert.equal(await h.page.evaluate(() => document.querySelector("#app .mdm-listing-caption").innerHTML), "Listing&nbsp;1: The scale, <em>step</em> by step.");
    // Every card opens on its code; a block that names no language has no
    // options, and its lines are code.
    assert.deepEqual(shut.first, ["for step in [2, 1, 2]:", "print(2)", "print(3)", "print(4)", "let x = 1;", "#| label: lst-plain", "print(5)"]);
    assert.deepEqual(shut.options, ["#| label: lst-plain", '#| lst-cap: "No language, no options."']);
    // The caption stands over the card, at the left of the column.
    const placed = await h.page.evaluate(() => {
      const cap = document.querySelector("#app .mdm-listing-caption");
      const first = document.querySelector("#app .cm-line.mdm-code-first");
      return { over: cap.getBoundingClientRect().bottom <= first.getBoundingClientRect().top + 1, align: getComputedStyle(cap).textAlign };
    });
    assert.deepEqual(placed, { over: true, align: "left" });
    // The references read "Listing 1", and a label nothing carries, or one
    // on no listing, is what the page prints for it.
    const refs = await h.page.evaluate(() =>
      Array.from(document.querySelectorAll("#app .mdm-eqref")).map((e) => [
        e.textContent,
        Array.from(e.querySelectorAll(".mdm-eqref-link[data-mdm-lst]")).map((l) => l.getAttribute("data-mdm-lst")),
      ])
    );
    assert.deepEqual(refs, [
      ["Listing\u00a01", ["lst-scale"]],
      ["Listing\u00a02", ["lst-native"]],
      ["Listing\u00a03", ["lst-js"]],
      ["Listing\u00a01?@lst-zz", ["lst-scale"]],
      ["?@lst-nocap", []],
      // A label written on the fence out of braces is no attribute to
      // Pandoc, which reads no listing there (the page prints "?@lst-bare").
      ["?@lst-bare", []],
    ]);
    // Copied shut, a card gives the code it shows, without its options.
    const line = await h.page.evaluate(() => {
      const b = document.querySelector("#app .cm-line.mdm-code-first").getBoundingClientRect();
      return [b.left + 40, b.top + b.height / 2];
    });
    await h.page.mouse.move(line[0], line[1]);
    await new Promise((r) => setTimeout(r, 400));
    const button = await h.page.evaluate(() => {
      const b = document.querySelector("#app .mdm-chrome--code .mdm-copy").getBoundingClientRect();
      return [b.left + b.width / 2, b.top + b.height / 2];
    });
    await h.page.mouse.click(button[0], button[1]);
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(await h.page.evaluate(() => window.__copied.slice()), ["for step in [2, 1, 2]:\n    print(step)"]);
    // Open, the options are on the card in a comment's ink, the fence over
    // them, and the caption still over the card.
    await setSelection(h.page, CODE_OPTIONS.indexOf("print(step)"));
    await new Promise((r) => setTimeout(r, 200));
    const open = await listingsNow(h.page);
    assert.deepEqual(open.options, ["#| label: lst-scale", '#| lst-cap: "The scale, *step* by step."', "#| label: lst-plain", '#| lst-cap: "No language, no options."']);
    assert.equal(open.marked.join("\n"), '#| label: lst-scale\n#| lst-cap: "The scale, *step* by step."');
    assert.equal(open.first[0], "```python");
    assert.equal(open.captions.length, 3);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    // The header names them as it names the figures.
    const text = await h.page.evaluate(() => window.__mdm.view.state.doc.toString());
    const header = "---\nlang: es\n---\n";
    await update(h.page, header + "\n" + text, false, 0, header);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal((await listingsNow(h.page)).captions[0], "Listado\u00a01: The scale, step by step.");
    assert.equal(await h.page.evaluate(() => document.querySelector("#app .mdm-eqref").textContent), "Listado\u00a01");
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// Where a table stands, MDM's `tbl-align` read as Quarto reads `fig-align`
// (tableAlignOf in main.js): the braces of its caption, then the divs
// around it, then the header, then the middle. html.test.js holds the page
// to the editor; here, what moves them as the document is written.
const TABLE_PLACES = [
  "| P1 | own |",
  "|---|---|",
  "| x | y |",
  "",
  ': Its own {tbl-align="left"}',
  "",
  "| P2 | none |",
  "|---|---|",
  "| x | y |",
  "",
  "::: {#tbl-pair tbl-align=right}",
  "| P3 | in a pair |",
  "|---|---|",
  "| x | y |",
  "",
  "| P4 | in a pair |",
  "|---|---|",
  "| x | y |",
  "",
  "The pair, captioned by the div.",
  ":::",
  "",
].join("\n");

function placesNow(page) {
  return page.evaluate(() => ({
    tables: Array.from(document.querySelectorAll("#app .mdm-table")).map((w) => w.querySelector("th").textContent + " " + (/mdm-table--(\w+)/.exec(w.className) || [, "center"])[1]),
    divCaption: getComputedStyle(document.querySelector("#app .mdm-table-lead").closest(".cm-line")).textAlign,
    shown: Array.from(document.querySelectorAll("#app .mdm-table-caption")).map((c) => c.textContent),
  }));
}

test("a table stands where its caption's braces, a div around it or the header ask, and moves as they are written", { skip }, async () => {
  const h = await open({ text: TABLE_PLACES, scores: 0, height: 1800 });
  try {
    await reading(h.page);
    const first = await placesNow(h.page);
    assert.deepEqual(first.tables, ["P1 left", "P2 center", "P3 right", "P4 right"]);
    // The div's own caption stands with its tables.
    assert.equal(first.divCaption, "right");
    // The word is no part of a caption drawn: braces with no label are put
    // away as a class is.
    assert.deepEqual(first.shown, ["Its own"]);
    // A header that names a side moves the tables with no word of their
    // own and leaves the others where they stand.
    const header = "---\ntbl-align: left\n---\n";
    await update(h.page, header + "\n" + TABLE_PLACES, false, 0, header);
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual((await placesNow(h.page)).tables, ["P1 left", "P2 left", "P3 right", "P4 right"]);
    const html = "---\ntbl-align: left\nformat:\n  html:\n    tbl-align: right\n---\n";
    await update(h.page, html + "\n" + TABLE_PLACES, false, 0, html);
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual((await placesNow(h.page)).tables, ["P1 left", "P2 right", "P3 right", "P4 right"]);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    // A word typed into a table's braces moves that table alone.
    await update(h.page, TABLE_PLACES.replace("tbl-align=right", "tbl-align=default"), false, 0, "");
    await new Promise((r) => setTimeout(r, 200));
    const plain = await placesNow(h.page);
    assert.deepEqual(plain.tables, ["P1 left", "P2 center", "P3 center", "P4 center"]);
    assert.equal(plain.divCaption, "center");
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
  // A header shown in the text, its word changed in place: nothing else of
  // the document changes, and the tables move all the same.
  const shown = "---\ntitle: T\ntbl-align: left\n---\n\n";
  const h2 = await open({ text: shown + TABLE_PLACES, scores: 0, height: 1800, withFrontMatter: true });
  try {
    await reading(h2.page);
    assert.deepEqual((await placesNow(h2.page)).tables, ["P1 left", "P2 left", "P3 right", "P4 right"]);
    await h2.page.evaluate(() => {
      const at = window.__mdm.view.state.doc.toString().indexOf("tbl-align: left") + "tbl-align: ".length;
      window.__mdm.view.dispatch({ changes: { from: at, to: at + 4, insert: "right" } });
    });
    await reading(h2.page);
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual((await placesNow(h2.page)).tables, ["P1 left", "P2 right", "P3 right", "P4 right"]);
    assert.equal(await h2.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h2.errors, []);
  } finally {
    await h2.close();
  }
});

test("a table is captioned by the paragraph beside it and numbered where that carries a label, the caption over it or under it as it is written and every table in the middle of the column", { skip }, async () => {
  const h = await open({ text: TABLES, scores: 0, height: 5200 });
  try {
    await reading(h.page);
    const drawn = await tablesNow(h.page);
    // Table by table, as the page: a caption after its table, one before,
    // one that opens with "Table:", and a second caption, after a table
    // that had one before it, which is prose. A caption between two tables
    // is the first one's. One with no blank line over it, which the parser
    // hands over as a last row of the table. One with no label has no
    // number, one whose label is of another kind keeps its braces, one with
    // classes alone loses them, and a label alone is the number alone.
    // "TABLE:" is no caption. Then in a quote; a div that is a table, by
    // its last paragraph and with none; two tables in such a div, lettered;
    // and one in a figure. Last, a caption straight over its table with no
    // blank line between, and one whose braces open with a class, which
    // name nothing: the label has to come first in them.
    assert.deepEqual(drawn.map((t) => [t.head, t.caption]), [
      ["T1", "Table\u00a01: The first, after its table"],
      ["T2", "Table\u00a02: The second, before"],
      ["T3", "Table\u00a03: The third"],
      ["T4", "Table\u00a04: Between two"],
      ["T5", null],
      ["T6", "Table\u00a05: No blank line"],
      ["T7", "No label"],
      ["T8", "Another kind {#other}"],
      ["T9", "Classes only"],
      ["T10", "Table\u00a06"],
      ["T11", null],
      ["T12", "Table\u00a07: In a quote"],
      ["T13", "Table\u00a08: The div\u2019s paragraph."],
      ["T14", "Table\u00a09"],
      ["T15", "(a) Sub one"],
      ["T16", "(b) Sub two"],
      ["T17", "(a) In a figure"],
      ["T18", null],
      ["T19", "Table\u00a011: Straight over it, no blank line"],
      ["T20", "Class first"],
    ]);
    // The caption written under a table with no blank line is no row of it.
    assert.deepEqual(drawn.map((t) => t.rows), new Array(20).fill(1));
    // On the side of its table it is written on (the owner, 2026-11-20:
    // until then every caption stood over its table, as B of 2026-10-12
    // had it): under it after it, as the line straight under the last row
    // (T6) and as the last paragraph of a div (T13, T15 to T17), and over
    // it before it (T2, T3, T19). A div that is a table with no caption
    // (T14) has its number alone over the table, where Quarto puts a
    // table's caption.
    assert.deepEqual(drawn.map((t) => t.head + " " + t.side), [
      "T1 under", "T2 over", "T3 over", "T4 under", "T5 null", "T6 under", "T7 under", "T8 under", "T9 under", "T10 under",
      "T11 null", "T12 under", "T13 under", "T14 over", "T15 under", "T16 under", "T17 under", "T18 null", "T19 over", "T20 under",
    ]);
    // Both in the middle of the block they are drawn in, which is the
    // column or what a quote leaves of it.
    for (const t of drawn) {
      assert.ok(Math.abs(t.off) <= 0.5, t.head + " stands " + t.off + "px off the middle");
      if (t.caption === null) continue;
      assert.ok(Math.abs(t.captionOff) <= 0.5, t.head + ": the caption stands " + t.captionOff + "px off the middle");
    }
    // The emphasis of a caption is still read after its number.
    assert.equal(
      await h.page.evaluate(() => document.querySelector("#app .mdm-table-caption").innerHTML),
      "Table&nbsp;1: The first, <em>after</em> its table"
    );
    // A div that holds more than its one table opens its last paragraph
    // with its number, as a figure's div does.
    const leads = await h.page.evaluate(() =>
      Array.from(document.querySelectorAll("#app .mdm-table-lead, #app .mdm-figure-lead")).map((e) => e.className + "|" + e.closest(".cm-line").textContent)
    );
    assert.deepEqual(leads, ["mdm-table-lead|Table\u00a010: Panel caption.", "mdm-figure-lead|Figure\u00a01: Figure caption."]);
    // Nothing of a caption that was taken is left in the text: what stands
    // there is the prose and the two paragraphs that are no captions, the
    // code of the divs being out of sight while they are read (the owner,
    // 2026-11-26).
    assert.deepEqual(await sourceLines(h.page), [
      "Opening.",
      "Between.",
      ": A second caption {#tbl-lost}",
      "Prose.",
      "Prose.",
      "TABLE: Not a caption {#tbl-upper}",
      "Table\u00a010: Panel caption.",
      "Figure\u00a01: Figure caption.",
      "Last.",
      "Refs: Table\u00a01; 1; Tab.\u00a02; Table\u00a03; Table\u00a04, Table\u00a05; Table\u00a01?@tbl-zz; Table\u00a06; Table\u00a07; Table\u00a08; Table\u00a09; Table\u00a010; Table\u00a010 (a); Table\u00a010 (b); Table\u00a01 (a); Figure\u00a01; Table\u00a01, Equation\u00a01; Table\u00a011.",
      "Nothing carries: ?@tbl-lost; ?@tbl-upper; ?@tbl-five; ?@tbl-late.",
    ]);
    // The blank lines between a caption and its table went with the caption:
    // a captioned table stands one blank line from the prose around it, as
    // a bare one does. Left in, they were a second blank line there, 16px
    // more over a table captioned from above and under one captioned from
    // below (measured, tests/tmp/tbl-crossref/probe-tc13.test.js).
    const doubled = await h.page.evaluate(() => {
      const kids = Array.from(document.querySelector("#app .cm-content").children).filter((k) => k.getBoundingClientRect().height > 0);
      const blank = (k) => !!k && k.classList.contains("mdm-blank");
      return kids.map((k, i) => (blank(k) && blank(kids[i - 1]) ? "two blank lines after " + JSON.stringify(((kids[i - 2] || k).textContent || "").slice(0, 24)) : null)).filter(Boolean);
    });
    assert.deepEqual(doubled, []);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a reference to a table reads as the page prints it, in the link blue, its tooltip the caption, beside a figure and an equation, and its source under the caret", { skip }, async () => {
  const h = await open({ text: TABLES, scores: 0, height: 5200 });
  try {
    await reading(h.page);
    const refs = await tblRefs(h.page);
    assert.deepEqual(refs.map((r) => r.text), [
      "Table\u00a01",
      "1",
      "Tab.\u00a02",
      "Table\u00a03",
      "Table\u00a04, Table\u00a05",
      "Table\u00a01?@tbl-zz",
      "Table\u00a06",
      "Table\u00a07",
      "Table\u00a08",
      "Table\u00a09",
      "Table\u00a010",
      "Table\u00a010 (a)",
      "Table\u00a010 (b)",
      "Table\u00a01 (a)",
      "Figure\u00a01",
      "Table\u00a01, Equation\u00a01",
      "Table\u00a011",
      "?@tbl-lost",
      "?@tbl-upper",
      "?@tbl-five",
      "?@tbl-late",
    ]);
    assert.deepEqual(refs[4].tables, ["tbl-four", "tbl-six"]);
    assert.deepEqual(refs[5].missing, ["?@tbl-zz"]);
    // A table inside a figure reads with the figure's number.
    assert.deepEqual([refs[13].tables, refs[14].figures], [["tbl-infig"], ["fig-holder"]]);
    assert.deepEqual([refs[15].tables, refs[15].equations], [["tbl-one"], ["eq-x"]]);
    // The caption as the page opens it, the number alone for a label alone
    // and for a div with no caption, the letter for a table inside a table.
    assert.equal(refs[0].title, "Table\u00a01: The first, *after* its table\nCtrl+click to open");
    assert.equal(refs[6].title, "Table\u00a06\nCtrl+click to open");
    assert.equal(refs[8].title, "Table\u00a08: The div's paragraph.\nCtrl+click to open");
    assert.equal(refs[9].title, "Table\u00a09\nCtrl+click to open");
    assert.equal(refs[10].title, "Table\u00a010: Panel caption.\nCtrl+click to open");
    assert.equal(refs[11].title, "(a) Sub one\nCtrl+click to open");
    assert.equal(refs[15].title, "Table\u00a01: The first, *after* its table\n(1) a = b\nCtrl+click to open");
    assert.equal(refs[5].title, "Table\u00a01: The first, *after* its table\n@tbl-zz: no table carries this label\nCtrl+click to open");
    assert.equal(refs[17].title, "@tbl-lost: no table carries this label");
    // Nothing of them is left as written.
    assert.equal(await h.page.evaluate(() => document.querySelectorAll("#app .mdm-cite").length), 0);
    // The link blue on what the page links, and the missing label in bold.
    const look = await h.page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.color = "var(--mdm-link)";
      document.querySelector("#app").appendChild(probe);
      const blue = getComputedStyle(probe).color;
      probe.remove();
      const ref = document.querySelectorAll("#app .mdm-eqref")[5];
      return {
        blue: blue,
        link: getComputedStyle(ref.querySelector(".mdm-eqref-link")).color,
        missingWeight: getComputedStyle(ref.querySelector(".mdm-eqref-missing")).fontWeight,
      };
    });
    assert.equal(look.link, look.blue);
    assert.ok(Number(look.missingWeight) >= 600, look.missingWeight);
    // Under the caret, the source.
    await setSelection(h.page, TABLES.indexOf("@tbl-one; -@tbl-one") + 3);
    const open1 = await tblRefs(h.page);
    assert.equal(open1.length, 20);
    assert.equal(open1[0].text, "1");
    assert.deepEqual(await h.page.evaluate(() => Array.from(document.querySelectorAll("#app .mdm-cite")).map((e) => e.textContent)), ["@tbl-one"]);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a reference to a table reads in a cell and in a caption as it does in the prose", { skip }, async () => {
  // A cell and a caption are drawn by the table's widget and not by the
  // prose, with a reading of their own for what stands in them, and that
  // one has to know the tables as it knows the equations and the figures.
  // What is expected is what `quarto render` printed for this document on
  // 1.9.37 through the extension's export (tests/tmp/tbl-crossref/rules/r8,
  // 2026-10-12).
  const text =
    "Opening.\n\n" +
    "| Work | Where |\n|------|-------|\n| Cell | see @tbl-two and -@tbl-two |\n\n" +
    ": The first, which cites @tbl-two and @eq-x {#tbl-one}\n\n" +
    "| A | B |\n|---|---|\n| c | [@tbl-one; @tbl-zz] |\n\n" +
    ": The second {#tbl-two}\n\n" +
    "$$\na = b\n$$ {#eq-x}\n";
  const h = await open({ text, scores: 0, height: 1400 });
  try {
    await reading(h.page);
    const seen = await h.page.evaluate(() => ({
      cells: Array.from(document.querySelectorAll("#app .mdm-table td")).map((c) => c.textContent),
      captions: Array.from(document.querySelectorAll("#app .mdm-table-caption")).map((c) => c.textContent),
      links: Array.from(document.querySelectorAll("#app .mdm-table .mdm-eqref-link")).map(
        (l) => l.getAttribute("data-mdm-tbl") || l.getAttribute("data-mdm-eq")
      ),
      missing: Array.from(document.querySelectorAll("#app .mdm-table .mdm-eqref-missing")).map((l) => l.textContent),
      titles: Array.from(document.querySelectorAll("#app .mdm-table td .mdm-eqref")).map((e) => e.title),
    }));
    assert.deepEqual(seen.cells, ["Cell", "see Table\u00a02 and 2", "c", "Table\u00a01?@tbl-zz"]);
    assert.deepEqual(seen.captions, [
      "Table\u00a01: The first, which cites Table\u00a02 and Equation\u00a01",
      "Table\u00a02: The second",
    ]);
    // Each a link to the table it names, the caption's after the cells'
    // since the caption is written under the table and drawn there.
    assert.deepEqual(seen.links, ["tbl-two", "tbl-two", "tbl-two", "eq-x", "tbl-one"]);
    assert.deepEqual(seen.missing, ["?@tbl-zz"]);
    assert.equal(seen.titles[0], "Table\u00a02: The second\nCtrl+click to open");
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a table and its caption open together and are put away together, the label in view for as long as they are open", { skip }, async () => {
  const h = await open({ text: TABLES, scores: 0, height: 5200 });
  // What is on screen with the caret at a place: the lines of the table's
  // source, the lines of source that are no table's, and the captions drawn.
  const at = async function (pos) {
    await setSelection(h.page, pos);
    await new Promise((r) => setTimeout(r, 150));
    const seen = await h.page.evaluate(() => ({
      card: Array.from(document.querySelectorAll("#app .cm-line.mdm-table-line")).map((l) => l.textContent),
      differ: window.__mdm.checkDecorations(),
    }));
    seen.lines = await sourceLines(h.page);
    seen.drawn = (await tablesNow(h.page)).map((t) => t.caption);
    return seen;
  };
  try {
    await reading(h.page);
    const shut = await sourceLines(h.page);
    // The caret in the words of a caption written after its table: the
    // caption is a line of the table's card, label and all, under the rows
    // and the blank line between, and the drawing keeps its caption (the
    // owner, 2026-11-20: until then the caption stood as a line of prose
    // beside the card). On the card it is the source it is, its stars and
    // all, as a row's cells are.
    const after = ": The first, *after* its table {#tbl-one}";
    const first = ["| T1 | x |", "|---|---|", "| r | y |", "", after];
    let seen = await at(TABLES.indexOf("The first") + 3);
    assert.deepEqual(seen.card, first);
    assert.equal(seen.drawn[0], "Table\u00a01: The first, after its table");
    assert.equal(seen.differ, null);
    // And in a cell of the table: the caption's line with it, so the label
    // is in view whenever the table's source is.
    seen = await at(TABLES.indexOf("| T1 |") + 3);
    assert.deepEqual(seen.card, first);
    assert.equal(seen.differ, null);
    // In the blank line between the two, the same.
    seen = await at(TABLES.indexOf("\n\n: The first") + 1);
    assert.deepEqual(seen.card, first);
    assert.equal(seen.differ, null);
    // A caption written before its table, from the table: over the rows on
    // the card.
    seen = await at(TABLES.indexOf("| T2 |") + 3);
    assert.deepEqual(seen.card, [": The second, before {#tbl-two}", "", "| T2 | x |", "|---|---|", "| r | y |"]);
    assert.ok(!seen.lines.includes(after), "the first table's caption stayed open");
    assert.equal(seen.drawn[1], "Table\u00a02: The second, before");
    assert.equal(seen.differ, null);
    // One written with no blank line is a line of the table's own source.
    seen = await at(TABLES.indexOf("| T6 |") + 3);
    assert.deepEqual(seen.card, ["| T6 | x |", "|---|---|", "| r | y |", ": No blank line {#tbl-six}"]);
    assert.equal(seen.drawn[5], "Table\u00a05: No blank line");
    assert.equal(seen.differ, null);
    // The paragraph a div is captioned by, from the div's one table, and
    // the table from the paragraph: the paragraph on the card under the
    // rows, the fences of the div outside it.
    const div = ["| T13 | x |", "|---|---|", "| r | y |", "", "The div's paragraph."];
    seen = await at(TABLES.indexOf("| T13 |") + 3);
    assert.deepEqual(seen.card, div);
    seen = await at(TABLES.indexOf("The div's paragraph.") + 3);
    assert.deepEqual(seen.card, div);
    assert.equal(seen.drawn[12], "Table\u00a08: The div\u2019s paragraph.");
    assert.equal(seen.differ, null);
    // A paragraph that is no caption opens no table.
    seen = await at(TABLES.indexOf("A second caption") + 3);
    assert.deepEqual(seen.card, []);
    // The caret back in the prose: everything as it was.
    seen = await at(TABLES.indexOf("Opening.") + 2);
    assert.deepEqual(seen.card, []);
    assert.deepEqual(seen.lines, shut);
    assert.equal(seen.differ, null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a caption typed under a table is drawn over it, a label numbers it and the tables after it, a caption taken away leaves the table bare, and the header names them", { skip }, async () => {
  const text = "Intro.\n\n" + TABLE("A") + "\nProse.\n\n" + TABLE("B") + "\n: Second {#tbl-b}\n\nSee @tbl-b and @tbl-a.\n";
  const h = await open({ text, scores: 0, height: 1600 });
  const change = async function (spec) {
    await h.page.evaluate((s) => {
      const doc = window.__mdm.view.state.doc.toString();
      const from = s.after ? doc.indexOf(s.after) + s.after.length : doc.indexOf(s.cut);
      window.__mdm.view.dispatch({ changes: { from: from, to: s.cut ? from + s.cut.length : from, insert: s.insert || "" } });
    }, spec);
    await new Promise((r) => setTimeout(r, 150));
    return {
      captions: (await tablesNow(h.page)).map((t) => t.caption),
      refs: (await tblRefs(h.page)).map((r) => r.text),
      differ: await h.page.evaluate(() => window.__mdm.checkDecorations()),
    };
  };
  try {
    await reading(h.page);
    assert.deepEqual((await tablesNow(h.page)).map((t) => t.caption), [null, "Table\u00a01: Second"]);
    assert.deepEqual((await tblRefs(h.page)).map((r) => r.text), ["Table\u00a01", "?@tbl-a"]);
    // A caption with no label typed under the first table: drawn over it,
    // and no number moves.
    let now = await change({ after: "| A | x |\n|---|---|\n| r | y |\n", insert: "\n: First\n" });
    assert.deepEqual(now, { captions: ["First", "Table\u00a01: Second"], refs: ["Table\u00a01", "?@tbl-a"], differ: null });
    // Taken away again, where no number moves either: the table is bare.
    // Nothing in the text that is left says the table had a caption, so it
    // is the text before the change that names the table to draw again.
    const bare = { captions: [null, "Table\u00a01: Second"], refs: ["Table\u00a01", "?@tbl-a"], differ: null };
    now = await change({ cut: "\n: First\n" });
    assert.deepEqual(now, bare);
    // And one whose colon is taken off is the prose it reads as, and a
    // caption again with the colon back.
    await change({ after: "| A | x |\n|---|---|\n| r | y |\n", insert: "\n: First\n" });
    now = await change({ cut: ": First", insert: "First" });
    assert.deepEqual(now, bare);
    assert.ok((await sourceLines(h.page)).includes("First"), "the paragraph that was a caption is not on screen");
    now = await change({ cut: "\nFirst\n", insert: "\n: First\n" });
    assert.deepEqual(now, { captions: ["First", "Table\u00a01: Second"], refs: ["Table\u00a01", "?@tbl-a"], differ: null });
    // Its label: it is the first table now, and the one after it and both
    // references follow, though nothing near them changed.
    now = await change({ after: ": First", insert: " {#tbl-a}" });
    assert.deepEqual(now, { captions: ["Table\u00a01: First", "Table\u00a02: Second"], refs: ["Table\u00a02", "Table\u00a01"], differ: null });
    // A word typed into the caption is drawn over the table as it is typed.
    now = await change({ after: ": First", insert: " of all" });
    assert.equal(now.captions[0], "Table\u00a01: First of all");
    assert.equal(now.differ, null);
    // The caption taken away, its line and all: the table is bare again
    // and the numbers are the ones they were.
    now = await change({ cut: "\n: First of all {#tbl-a}\n" });
    assert.deepEqual(now, { captions: [null, "Table\u00a01: Second"], refs: ["Table\u00a01", "?@tbl-a"], differ: null });
    // A header the host keeps out of the text: the language's word, then
    // the header's own, on the caption and on the reference apart.
    const body = await h.page.evaluate(() => window.__mdm.view.state.doc.toString());
    const spanish = "---\nlang: es\n---\n";
    await update(h.page, spanish + "\n" + body, false, 0, spanish);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal((await tablesNow(h.page))[1].caption, "Tabla\u00a01: Second");
    assert.equal((await tblRefs(h.page))[0].text, "Tabla\u00a01");
    const own = "---\nlang: es\ncrossref:\n  tbl-title: Cuadro\n  tbl-labels: roman\n  title-delim: \".\"\n---\n";
    await update(h.page, own + "\n" + body, false, 0, own);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal((await tablesNow(h.page))[1].caption, "Cuadro\u00a0I. Second");
    assert.equal((await tblRefs(h.page))[0].text, "Tabla\u00a0I");
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// ---------- Sections by number ----------
//
// `number-sections: true` in the header numbers the headings of the page, and
// the editor draws the same numbers (the owner, 2026-10-03: the key in the
// header drew nothing in the editor). The count is Quarto's, held against
// what it printed in crossref.test.js; what is held here is what the editor
// hands that count, which lines are headings and what each says of itself,
// and what it draws with the answer. The numbers below are the ones
// `quarto render` printed for this document on 1.9.37 that day, and
// html.test.js sets the page beside the editor on a copy of it.

const SECTIONS_HEADER = "---\ntitle: \"Numbered\"\nnumber-sections: true\n---\n";
const SECTIONS_BODY =
  "\n# Strings\n\nText.\n\n" +
  "## Modes {#sec-modes}\n\n" +
  "### Fifths ###\n\n" +
  "> ## Quoted heading\n\n" +
  "- ## Listed heading\n\n" +
  "1. Item\n\n   ### Itemed heading\n\n" +
  "::: {.callout-note}\n## Titled callout\n\nBody.\n\n## Second in a callout\n:::\n\n" +
  "::: {.callout-tip title=\"Given\"}\n## Given a title\n:::\n\n" +
  "::: {.callout-custom}\n## Boxed in a div\n:::\n\n" +
  "::: {.callout}\n# Bare callout\n:::\n\n" +
  "# Winds {-}\n\n" +
  "## Reeds {.unnumbered}\n\n" +
  "## Flutes {#flutes -}\n\n" +
  "## Horns {.Unnumbered}\n\n" +
  "## Bells {unnumbered}\n\n" +
  "Drums\n=====\n\n" +
  "Gongs {-}\n---------\n\n" +
  "##### Deep\n\n" +
  "#\n\n" +
  "## *Emphasis* and `code`\n";
const SECTIONS = SECTIONS_HEADER + SECTIONS_BODY;
// Each heading by its first word, with the number the page prints on it:
// none on the title of a callout (which the callout that names its own
// title, and the div that is no callout, leave a heading), none on a
// heading that says `{-}` or `{.unnumbered}` as Pandoc reads them, a 0 for
// every level stepped over, and a number on a heading with no text.
const SECTIONS_PRINTED = [
  "1 Strings", "1.1 Modes", "1.1.1 Fifths", "1.2 Quoted", "1.3 Listed", "1.3.1 Itemed",
  "- Titled", "1.4 Second", "1.5 Given", "1.6 Boxed", "- Bare",
  "- Winds", "- Reeds", "- Flutes", "1.7 Horns", "1.8 Bells",
  "2 Drums", "- Gongs", "2.0.0.0.1 Deep", "3 ", "3.1 Emphasis",
];

// Every heading line as it is drawn: its number, or `-`, and the first word
// of its text, the number and what stands before it (the bullet of an item,
// the #s of an open heading) left out.
function sectionLines(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("#app .cm-line.mdm-h")).map((line) => {
      const number = line.querySelector(".mdm-section-number");
      let text = "";
      let past = !number;
      const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (number && number.contains(n)) past = true;
        else if (past) text += n.textContent;
      }
      const word = text.replace(/^[^\p{L}]+/u, "").split(/\s+/)[0] || "";
      return (number ? number.textContent.trim() : "-") + " " + word;
    })
  );
}

test("with number-sections in the header every heading carries the number the page prints, in its own face and ink, and past its marks while it is open", { skip }, async () => {
  const h = await open({ text: SECTIONS, scores: 0, height: 2600 });
  try {
    await reading(h.page);
    assert.deepEqual(await sectionLines(h.page), SECTIONS_PRINTED);
    // The number is the heading's own text to the eye: its face, its size,
    // its weight and its ink, with one space after it, and it stands first
    // on the line.
    const look = await h.page.evaluate(() => {
      const line = Array.from(document.querySelectorAll("#app .cm-line.mdm-h")).find((l) => /Modes/.test(l.textContent));
      const number = line.querySelector(".mdm-section-number");
      const of = (el) => {
        const cs = getComputedStyle(el);
        return [cs.fontFamily, cs.fontSize, cs.fontWeight, cs.color].join(" | ");
      };
      return { line: of(line), number: of(number), raw: number.textContent, text: line.textContent };
    });
    assert.equal(look.number, look.line);
    assert.equal(look.raw, "1.1 ");
    assert.equal(look.text, "1.1 Modes");
    // Open, the heading shows its source, and the number stands past the
    // #s, before the text: it is no part of what is written.
    await setSelection(h.page, SECTIONS.indexOf("Modes") + 2);
    await new Promise((r) => setTimeout(r, 150));
    const opened = await h.page.evaluate(() =>
      Array.from(document.querySelectorAll("#app .cm-line.mdm-h")).find((l) => /Modes/.test(l.textContent)).textContent
    );
    assert.equal(opened, "## 1.1 Modes {#sec-modes}");
    assert.equal(await h.page.evaluate(() => window.__mdm.view.state.doc.toString()), SECTIONS);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a header that does not ask for numbered sections draws none, and neither does one that asks the PDF alone", { skip }, async () => {
  for (const header of [
    "---\ntitle: \"Numbered\"\n---\n",
    "---\nnumber-sections: false\n---\n",
    "---\nformat:\n  pdf:\n    number-sections: true\n---\n",
    "---\nnumber-sections: true\nformat:\n  html:\n    number-sections: false\n---\n",
  ]) {
    const h = await open({ text: header + SECTIONS_BODY, scores: 0, height: 2600 });
    try {
      await reading(h.page);
      assert.equal(await h.page.evaluate(() => document.querySelectorAll("#app .mdm-section-number").length), 0, header);
      assert.equal(await h.page.evaluate(() => document.querySelectorAll("#app .cm-line.mdm-h").length), SECTIONS_PRINTED.length, header);
      assert.deepEqual(h.errors, []);
    } finally {
      await h.close();
    }
  }
});

test("the numbers follow the document and the header as they change, a header kept out of the text included", { skip }, async () => {
  // The header hidden, which is the editor's default: it is the host's copy
  // that says the sections are numbered, and it changes with no change to
  // the text. On the same count of lines, so that the header's say is all
  // that changes: a header a line shorter moves the count of the lines kept
  // back, which draws the document again by itself.
  const off = "---\ntitle: \"Numbered\"\nnumber-sections: false\n---\n";
  const h = await open({ text: SECTIONS, scores: 0, height: 2600, withFrontMatter: false, frontMatter: SECTIONS_HEADER });
  try {
    await reading(h.page);
    assert.deepEqual(await sectionLines(h.page), SECTIONS_PRINTED);
    await update(h.page, off + SECTIONS_BODY, false, 0, off);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(await h.page.evaluate(() => document.querySelectorAll("#app .mdm-section-number").length), 0);
    await update(h.page, SECTIONS, false, 0, SECTIONS_HEADER);
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(await sectionLines(h.page), SECTIONS_PRINTED);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);

    // A letter typed into a paragraph renumbers nothing, and only its block
    // is drawn again.
    const typed = await h.page.evaluate(() => {
      const { view } = window.__mdm;
      window.__mdm.rebuilds.whole = 0;
      window.__mdm.rebuilds.part = 0;
      const at = view.state.doc.toString().indexOf("Text.") + 4;
      view.dispatch({ changes: { from: at, insert: "s" } });
      return { whole: window.__mdm.rebuilds.whole, part: window.__mdm.rebuilds.part, differs: window.__mdm.checkDecorations() };
    });
    assert.deepEqual(typed, { whole: 0, part: 1, differs: null });

    // A `#` taken off `## Modes` makes it a section of the first level, and
    // every heading under it is numbered again, in blocks the change did
    // not fall in and on the same count of lines.
    const raised = await h.page.evaluate(() => {
      const { view } = window.__mdm;
      const at = view.state.doc.toString().indexOf("## Modes");
      view.dispatch({ changes: { from: at, to: at + 1 } });
      return window.__mdm.checkDecorations();
    });
    assert.equal(raised, null);
    await reading(h.page);
    assert.deepEqual(await sectionLines(h.page), [
      "1 Strings", "2 Modes", "2.0.1 Fifths", "2.1 Quoted", "2.2 Listed", "2.2.1 Itemed",
      "- Titled", "2.3 Second", "2.4 Given", "2.5 Boxed", "- Bare",
      "- Winds", "- Reeds", "- Flutes", "2.6 Horns", "2.7 Bells",
      "3 Drums", "- Gongs", "3.0.0.0.1 Deep", "4 ", "4.1 Emphasis",
    ]);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("the rows of the outline carry the numbers of the sections, and lose them with the header's say", { skip }, async () => {
  const off = "---\ntitle: \"Numbered\"\nnumber-sections: false\n---\n";
  const outline = (page) =>
    page.evaluate(() => Array.from(document.querySelectorAll("#app .mdm-outline__row")).map((r) => r.textContent));
  const h = await open({
    text: SECTIONS,
    scores: 0,
    height: 2600,
    withFrontMatter: false,
    frontMatter: SECTIONS_HEADER,
    seed: { settings: { outline: "shown" } },
  });
  try {
    await new Promise((r) => setTimeout(r, 300));
    const rows = await outline(h.page);
    assert.deepEqual(rows.slice(0, 7), [
      "1 Strings", "1.1 Modes", "1.1.1 Fifths", "1.2 Quoted heading", "1.3 Listed heading", "1.3.1 Itemed heading", "Titled callout",
    ]);
    assert.equal(rows[rows.length - 1], "3.1 Emphasis and code");
    assert.equal(rows.length, SECTIONS_PRINTED.length);
    // The tooltip, which is what a row cut short is read by, has it too.
    assert.equal(
      await h.page.evaluate(() => document.querySelectorAll("#app .mdm-outline__row")[1].title),
      "1.1 Modes"
    );
    // The header alone changing, with the text as it was.
    await update(h.page, off + SECTIONS_BODY, false, 0, off);
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual((await outline(h.page)).slice(0, 3), ["Strings", "Modes", "Fifths"]);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// The one rule of the count that is the owner's and not Quarto's
// (2026-10-03): a title written `# Title {-}` is not a level to count from,
// so the sections under it read 1, 1.1, 2 where Quarto prints 0.1, 0.1.1,
// 0.2. A second title goes on with the count, and the first level is back in
// every number with the first `#` that carries one.
const TITLED =
  "---\nnumber-sections: true\n---\n" +
  "\n# Scales {-}\n\nText.\n\n## Major\n\n### Thirds\n\n## Minor\n\n" +
  "# Chords {.unnumbered}\n\n## Triads\n\n## Sources {-}\n";

test("under a title with its number off the sections count from the second level, in the text and in the outline, and from the first again once the title is numbered", { skip }, async () => {
  const outline = (page) =>
    page.evaluate(() => Array.from(document.querySelectorAll("#app .mdm-outline__row")).map((r) => r.textContent));
  const h = await open({ text: TITLED, scores: 0, height: 1600, seed: { settings: { outline: "shown" } } });
  try {
    await reading(h.page);
    const counted = ["- Scales", "1 Major", "1.1 Thirds", "2 Minor", "- Chords", "3 Triads", "- Sources"];
    assert.deepEqual(await sectionLines(h.page), counted);
    assert.deepEqual(await outline(h.page), ["Scales", "1 Major", "1.1 Thirds", "2 Minor", "Chords", "3 Triads", "Sources"]);

    // The mark taken off the title makes it section 1, and every heading
    // under it is numbered again though the change fell in none of them.
    const numbered = await h.page.evaluate(() => {
      const { view } = window.__mdm;
      const at = view.state.doc.toString().indexOf(" {-}");
      view.dispatch({ changes: { from: at, to: at + 4 } });
      return window.__mdm.checkDecorations();
    });
    assert.equal(numbered, null);
    await reading(h.page);
    assert.deepEqual(await sectionLines(h.page), ["1 Scales", "1.1 Major", "1.1.1 Thirds", "1.2 Minor", "- Chords", "1.3 Triads", "- Sources"]);
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(await outline(h.page), ["1 Scales", "1.1 Major", "1.1.1 Thirds", "1.2 Minor", "Chords", "1.3 Triads", "Sources"]);

    // And written back, they count from the second level again.
    const back = await h.page.evaluate(() => {
      const { view } = window.__mdm;
      const at = view.state.doc.toString().indexOf("# Scales") + "# Scales".length;
      view.dispatch({ changes: { from: at, insert: " {-}" } });
      return window.__mdm.checkDecorations();
    });
    assert.equal(back, null);
    await reading(h.page);
    assert.deepEqual(await sectionLines(h.page), counted);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// ---------- Coloured text ----------
//
// `{style="color: ..."}` on a div, a heading, a span, a link and a code span
// is drawn in its colour (option A, the owner, 2026-11-26), and follows what
// is typed: a block drawn in a coloured div (a table, an equation, a score)
// is drawn again in the new colour,
// an open block's source keeps the colours of a card of source, and a value
// that is no colour leaves everything as it is with no style at all. That
// the editor colours what the page colours, part by part, is html.test.js
// ("a colour a style writes is drawn in the editor as on the page").
const INK_TYPED =
  '::: {style="color: teal"}\nA line in the div.\n\n| a cell in it |\n|---|\n| x |\n\n$$\na = b\n$$\n\n```abc\nX:1\nK:C\nCDEF|\n```\n:::\n\n' +
  'A [teal span words]{style="color: teal"}, a [teal link words](https://example.org){style="color: teal"}, ' +
  "`teal code words`{style=\"color: teal\"}, a [plain link](https://example.org) and `plain code`.\n\n" +
  '## A teal heading {style="color: teal"}\n\nUnder the heading.\n\nStill in the section.\n\n## The next heading\n\nAfter it.\n\n' +
  '::: {#inner}\n### A purple heading in a div {style="color: purple"}\n\nPurple text in the div.\n:::\n\n' +
  '$$\nc = d\n$$\n';

async function inksNow(page) {
  return page.evaluate(() => {
    const root = document.querySelector("#app .cm-content");
    const held = (needle) => {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n; (n = walk.nextNode()); ) if (n.data.indexOf(needle) >= 0) return n.parentElement;
      return null;
    };
    const ink = (el) => (el ? getComputedStyle(el).color : "missing");
    return {
      ink: getComputedStyle(root).color,
      line: ink(held("A line in the div")),
      cell: ink(held("a cell in it")),
      maths: ink(root.querySelector(".mdm-math--block .katex")),
      score: (() => {
        const note = root.querySelector("svg .abcjs-note");
        return note ? getComputedStyle(note).fill : "missing";
      })(),
      span: ink(held("teal span words")),
      link: ink(held("teal link words")),
      code: ink(held("teal code words")),
      plainLink: ink(held("plain link")),
      plainCode: ink(held("plain code")),
      heading: ink(held("A teal heading")),
      under: ink(held("Under the")),
      still: ink(held("Still in the section")),
      next: ink(held("The next heading")),
      after: ink(held("After it")),
    };
  });
}

async function writeInk(page, from, to) {
  await page.evaluate(
    (from, to) => {
      const view = window.__mdm.view;
      const doc = view.state.doc.toString();
      const changes = [];
      for (let at = doc.indexOf(from); at >= 0; at = doc.indexOf(from, at + from.length)) {
        changes.push({ from: at, to: at + from.length, insert: to });
      }
      view.dispatch({ changes });
    },
    from,
    to
  );
}

test("a colour a style writes is drawn as it is typed, on the lines of a div and the blocks drawn in it, a heading's section as it is typed into, recoloured or cut short, a span, a link and a code span, and a value that is no colour draws none", { skip }, async () => {
  const TEAL = "rgb(0, 128, 128)";
  const RED = "rgb(200, 0, 0)";
  const h = await open({ text: INK_TYPED, scores: 1, height: 1800 });
  try {
    await reading(h.page);
    let now = await inksNow(h.page);
    for (const what of ["line", "cell", "maths", "score", "span", "link", "code", "heading", "under", "still"]) {
      assert.equal(now[what], TEAL, what + " " + JSON.stringify(now));
    }
    assert.equal(now.next, now.ink);
    assert.equal(now.after, now.ink);
    assert.notEqual(now.plainLink, TEAL);
    // Typed over, every one of them takes the new colour, the table drawn
    // again in it, and the equation and the score kept as drawn, the colour
    // taken where they stand: neither typeset nor engraved again, and a
    // score that sounds would go on sounding.
    await h.page.evaluate(() => {
      document.querySelector("#app .cm-content .mdm-score svg").__inkKept = 1;
      document.querySelector("#app .cm-content .mdm-math--block .katex").__inkKept = 1;
    });
    await writeInk(h.page, "color: teal", "color: rgb(200, 0, 0)");
    await reading(h.page);
    now = await inksNow(h.page);
    for (const what of ["line", "cell", "maths", "score", "span", "link", "code", "heading", "under", "still"]) {
      assert.equal(now[what], RED, what + " " + JSON.stringify(now));
    }
    assert.deepEqual(
      await h.page.evaluate(() => [
        document.querySelector("#app .cm-content .mdm-score svg").__inkKept,
        document.querySelector("#app .cm-content .mdm-math--block .katex").__inkKept,
      ]),
      [1, 1],
      "the score or the equation was drawn again for a colour"
    );
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    // With the caret in the div its code is on screen and its lines keep
    // the colour; an open table's source is a card of source in a card's
    // colours, as code in a coloured div is on the page.
    await setSelection(h.page, await h.page.evaluate(() => window.__mdm.view.state.doc.toString().indexOf("| x |") + 2));
    await new Promise((r) => setTimeout(r, 300));
    const open_ = await h.page.evaluate(() => {
      const lines = Array.from(document.querySelectorAll("#app .cm-content > .cm-line"));
      const line = (t) => lines.find((l) => l.textContent.indexOf(t) >= 0);
      return {
        line: getComputedStyle(line("A line in the div")).color,
        fence: !!line("::: {style"),
        source: getComputedStyle(line("| x |")).color,
      };
    });
    assert.equal(open_.fence, true, "the div's code is not on screen with the caret in it");
    assert.equal(open_.line, RED);
    assert.notEqual(open_.source, RED);
    // A value that is no colour: as though no style were written.
    await reading(h.page);
    await writeInk(h.page, "color: rgb(200, 0, 0)", "color: notacolour");
    await reading(h.page);
    now = await inksNow(h.page);
    for (const what of ["line", "cell", "maths", "score", "span", "heading", "under", "still"]) {
      assert.equal(now[what], now.ink, what + " " + JSON.stringify(now));
    }
    assert.equal(now.link, now.plainLink);
    assert.equal(now.code, now.plainCode);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    // A heading's section runs over blocks the editor rebuilds one by one:
    // typed into, a paragraph of it keeps the colour; the heading's colour
    // typed over alone recolours the whole section; and a paragraph made a
    // heading of its level ends it there. Each time the drawing is what a
    // drawing of the whole document gives (checkDecorations).
    await writeInk(h.page, "color: notacolour", "color: teal");
    await reading(h.page);
    const typeAt = async (needle, insert) => {
      await h.page.evaluate(
        (needle, insert) => {
          const at = window.__mdm.view.state.doc.toString().indexOf(needle);
          window.__mdm.view.dispatch({ changes: { from: at, insert } });
        },
        needle,
        insert
      );
      await reading(h.page);
    };
    await typeAt("heading.", "teal ");
    now = await inksNow(h.page);
    assert.equal(now.under, TEAL, JSON.stringify(now));
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    await h.page.evaluate(() => {
      const doc = window.__mdm.view.state.doc.toString();
      const at = doc.indexOf("color: teal", doc.indexOf("## A teal heading {")) + "color: ".length;
      window.__mdm.view.dispatch({ changes: { from: at, to: at + 4, insert: "olive" } });
    });
    await reading(h.page);
    now = await inksNow(h.page);
    assert.equal(now.heading, "rgb(128, 128, 0)", JSON.stringify(now));
    assert.equal(now.under, "rgb(128, 128, 0)", JSON.stringify(now));
    assert.equal(now.still, "rgb(128, 128, 0)", JSON.stringify(now));
    assert.equal(now.line, TEAL);
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    await typeAt("Under the", "## ");
    now = await inksNow(h.page);
    assert.equal(now.heading, "rgb(128, 128, 0)", JSON.stringify(now));
    assert.equal(now.still, now.ink, JSON.stringify(now));
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    // A heading's section in a div ends with the div's text: with the caret
    // in it, the closing fence is drawn as the opening one, and not in the
    // colour, as a coloured div's own fences are not.
    await setSelection(h.page, await h.page.evaluate(() => window.__mdm.view.state.doc.toString().indexOf("Purple text in the div") + 3));
    await new Promise((r) => setTimeout(r, 300));
    const fences = await h.page.evaluate(() => {
      const lines = Array.from(document.querySelectorAll("#app .cm-content > .cm-line"));
      const at = lines.findIndex((l) => l.textContent.indexOf("Purple text in the div") >= 0);
      const closer = lines.slice(at).find((l) => /^:::\s*$/.test(l.textContent));
      const opener = lines.find((l) => l.textContent.indexOf("::: {#inner}") >= 0);
      return {
        text: getComputedStyle(lines[at]).color,
        opener: opener ? getComputedStyle(opener).color : "missing",
        closer: closer ? getComputedStyle(closer).color : "missing",
      };
    });
    assert.equal(fences.text, "rgb(128, 0, 128)", JSON.stringify(fences));
    assert.notEqual(fences.opener, "missing", JSON.stringify(fences));
    assert.equal(fences.closer, fences.opener, JSON.stringify(fences));
    // An equation taken into a quote is drawn again, inside the quote's frame,
    // where the colour alone is taken where the drawing stands.
    await reading(h.page);
    await h.page.evaluate(() => {
      const view = window.__mdm.view;
      const at = view.state.doc.toString().lastIndexOf("$$\nc = d\n$$");
      const first = view.state.doc.lineAt(at).number;
      view.dispatch({ changes: [0, 1, 2].map((k) => ({ from: view.state.doc.line(first + k).from, insert: "> " })) });
    });
    await reading(h.page);
    assert.equal(
      await h.page.evaluate(() =>
        Array.from(document.querySelectorAll("#app .cm-content > .mdm-block-framed.mdm-quote > .mdm-math--block")).some((m) => /c\s*=\s*d/.test(m.textContent))
      ),
      true,
      "the equation is not in the quote's frame"
    );
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// A class's colour comes from a rule written somewhere else than the block
// it colours, the header's `<style>` or one in the body, so typing over the
// rule draws again every block a class colours: a div's lines and what is
// drawn in it (a table, an equation, a score, which keep their drawing and
// take the colour where they stand), a span, a link, a heading's section,
// inline code reached by an important rule only, and a span in a table's
// cell, whose table is drawn again for it. A `<style>` typed at the end of
// the body colours a div above it, and a header the host sends with other
// rules, the header kept out of the text, recolours as one typed does. That
// the editor colours what the page colours is html.test.js ("a colour a
// class is given in the document's own CSS is drawn in the editor as on the
// page").
const CLASS_TYPED =
  "---\ntitle: \"A [teal title words]{.ink}\"\ninclude-in-header:\n  text: |\n    <style>.ink { color: teal; } .loud { color: teal !important; }</style>\n---\n\n" +
  "::: late\nA div a later style colours.\n:::\n\n" +
  "::: ink\nA line in the div.\n\n| a cell in it |\n|---|\n| x |\n\n$$\na = b\n$$\n\n```abc\nX:1\nK:C\nCDEF|\n```\n:::\n\n" +
  "A [teal span words]{.ink}, a [teal link words](https://example.org){.ink}, `teal code words`{.loud}, " +
  "`plain code`{.ink} and a [plain link](https://example.org).\n\n" +
  "| [a classed cell span]{.ink} |\n|---|\n| y |\n\n" +
  "## A teal heading {.ink}\n\nUnder the heading.\n\n## The next heading\n\nAfter it.\n";

async function classInksNow(page) {
  return page.evaluate(() => {
    const root = document.querySelector("#app .cm-content");
    const held = (needle) => {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n; (n = walk.nextNode()); ) if (n.data.indexOf(needle) >= 0) return n.parentElement;
      return null;
    };
    const ink = (el) => (el ? getComputedStyle(el).color : "missing");
    const note = root.querySelector("svg .abcjs-note");
    return {
      ink: getComputedStyle(root).color,
      // The title's span, and not the words in the header's source.
      title: ink(root.querySelector(".mdm-title-block .mdm-title span")),
      late: ink(held("A div a later style")),
      line: ink(held("A line in the div")),
      cell: ink(held("a cell in it")),
      maths: ink(root.querySelector(".mdm-math--block .katex")),
      score: note ? getComputedStyle(note).fill : "missing",
      span: ink(held("teal span words")),
      link: ink(held("teal link words")),
      code: ink(held("teal code words")),
      plainCode: ink(held("plain code")),
      cellSpan: ink(held("a classed cell span")),
      heading: ink(held("A teal heading")),
      under: ink(held("Under the heading")),
      next: ink(held("The next heading")),
    };
  });
}

test("a colour a class is given is drawn again as its rule is typed over in the header or in a style of the body, and as the host sends a header kept out of the text, on every block the class colours, a table's cell among them", { skip }, async () => {
  const TEAL = "rgb(0, 128, 128)";
  const RED = "rgb(200, 0, 0)";
  const COLOURED = ["title", "line", "cell", "maths", "score", "span", "link", "code", "cellSpan", "heading", "under"];
  const swapAll = (page, from, to) =>
    page.evaluate(
      (from, to) => {
        const view = window.__mdm.view;
        const doc = view.state.doc.toString();
        const changes = [];
        for (let at = doc.indexOf(from); at >= 0; at = doc.indexOf(from, at + from.length)) {
          changes.push({ from: at, to: at + from.length, insert: to });
        }
        view.dispatch({ changes });
      },
      from,
      to
    );
  let h = await open({ text: CLASS_TYPED, scores: 1, height: 1800 });
  try {
    await reading(h.page);
    let now = await classInksNow(h.page);
    for (const what of COLOURED) assert.equal(now[what], TEAL, what + " " + JSON.stringify(now));
    assert.equal(now.late, now.ink);
    assert.equal(now.next, now.ink);
    assert.notEqual(now.plainCode, TEAL, "a class not marked important reached inline code");
    await h.page.evaluate(() => {
      document.querySelector("#app .cm-content .mdm-score svg").__inkKept = 1;
      document.querySelector("#app .cm-content .mdm-math--block .katex").__inkKept = 1;
    });
    // The rules typed over in the header: every block they colour is drawn
    // in the new colour, the score and the equation neither engraved nor
    // typeset again.
    await swapAll(h.page, "color: teal", "color: rgb(200, 0, 0)");
    await reading(h.page);
    now = await classInksNow(h.page);
    for (const what of COLOURED) assert.equal(now[what], RED, what + " " + JSON.stringify(now));
    assert.deepEqual(
      await h.page.evaluate(() => [
        document.querySelector("#app .cm-content .mdm-score svg").__inkKept,
        document.querySelector("#app .cm-content .mdm-math--block .katex").__inkKept,
      ]),
      [1, 1],
      "the score or the equation was drawn again for a colour"
    );
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    // A rule named for another class colours nothing it used to.
    await swapAll(h.page, ".ink {", ".gone {");
    await reading(h.page);
    now = await classInksNow(h.page);
    for (const what of ["title", "line", "cell", "maths", "score", "span", "cellSpan", "heading", "under"]) {
      assert.equal(now[what], now.ink, what + " " + JSON.stringify(now));
    }
    assert.equal(now.code, RED, "the important rule went with the other");
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    // A style typed at the end of the body colours a div at its head.
    await h.page.evaluate(() => {
      const view = window.__mdm.view;
      view.dispatch({ changes: { from: view.state.doc.length, insert: "\n<style>.late { color: olive; }</style>\n" } });
    });
    await reading(h.page);
    now = await classInksNow(h.page);
    assert.equal(now.late, "rgb(128, 128, 0)", JSON.stringify(now));
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    // And typed over where it stands, on its own line: no line comes or
    // goes and no section changes colour, and the div is drawn again all
    // the same.
    await swapAll(h.page, "color: olive", "color: maroon");
    await reading(h.page);
    now = await classInksNow(h.page);
    assert.equal(now.late, "rgb(128, 0, 0)", JSON.stringify(now));
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
  // The header kept out of the text: what the host sends is what is read,
  // and another header from it draws the classes again.
  const { frontMatter } = require("../vscode-mdm/transforms.js");
  h = await open({ text: CLASS_TYPED, scores: 1, height: 1800, withFrontMatter: false, frontMatter: frontMatter(CLASS_TYPED) });
  try {
    await reading(h.page);
    let now = await classInksNow(h.page);
    for (const what of COLOURED) assert.equal(now[what], TEAL, what + " " + JSON.stringify(now));
    const redder = CLASS_TYPED.replace(/color: teal/g, "color: rgb(200, 0, 0)");
    await update(h.page, redder, false, 1, frontMatter(redder));
    await reading(h.page);
    now = await classInksNow(h.page);
    for (const what of COLOURED) assert.equal(now[what], RED, what + " " + JSON.stringify(now));
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// A citation takes the colour around it on the page, its link part in the
// link's blue, and the list of works cited the colour of where Pandoc puts
// it: the `::: {#refs}` div's own, or the last section's (measured on the
// export, `tests/tmp/ink-color/cite/`: teal in a teal div and a teal span,
// the quote's grey in a quote, the entries purple and red).
const INK_CITES =
  "In plain prose @knuth1984 says.\n\n::: {style=\"color: teal\"}\nIn a teal div @knuth1984 says.\n:::\n\n" +
  "> In a quote @knuth1984 says.\n\nIn a [teal span with @knuth1984 in it]{style=\"color: teal\"}.\n\n" +
  "## Last section {style=\"color: purple\"}\n\nText in the last section.\n";
const INK_CITE_HTML = function (count) {
  let html = "";
  for (let i = 0; i < count; i++) {
    html += '<p><span id="mdmcite-' + i + '"><span class="citation" data-cites="knuth1984">Knuth (' +
      '<a href="#ref-knuth1984" role="doc-biblioref">1984</a>)</span></span></p>\n';
  }
  return html + '<div id="refs" class="references csl-bib-body hanging-indent" role="list">\n' +
    '<div id="ref-knuth1984" class="csl-entry" role="listitem">\nKnuth, Donald E. 1984. <em>The TeXbook</em>. Addison-Wesley.\n</div>\n</div>\n';
};

async function citedInks(page) {
  await new Promise((r) => setTimeout(r, 200));
  return page.evaluate(() => {
    const lines = Array.from(document.querySelectorAll("#app .cm-content > .cm-line"));
    const cited = (start) => {
      const line = lines.find((l) => l.textContent.indexOf(start) >= 0);
      const c = line && line.querySelector(".mdm-cited");
      const link = c && c.querySelector(".mdm-cite-link");
      return c ? getComputedStyle(c).color + " / " + (link ? getComputedStyle(link).color : "-") : "missing";
    };
    const entry = document.querySelector("#app .mdm-refs .csl-entry");
    return {
      ink: getComputedStyle(document.querySelector("#app .cm-content")).color,
      plain: cited("In plain prose"),
      div: cited("In a teal div"),
      quote: cited("In a quote"),
      span: cited("In a teal span"),
      quoteLine: (() => {
        const line = lines.find((l) => l.textContent.indexOf("In a quote") >= 0);
        return line ? getComputedStyle(line).color : "missing";
      })(),
      entry: entry ? getComputedStyle(entry).color : "missing",
    };
  });
}

test("a citation is in the colour a style writes around it, its link part in the link's blue, and the works cited in the colour of the div or the section the page sets them in", { skip }, async () => {
  const BLUE = "rgb(9, 105, 218)";
  const h = await open({ text: INK_CITES, scores: 0, height: 1200 });
  try {
    const asked = await citesAsked(h.page);
    await answerCites(h.page, { seq: asked.seq, state: "ok", html: INK_CITE_HTML(4), missing: [] });
    await reading(h.page);
    const now = await citedInks(h.page);
    assert.equal(now.plain, now.ink + " / " + BLUE, JSON.stringify(now));
    assert.equal(now.div, "rgb(0, 128, 128) / " + BLUE, JSON.stringify(now));
    assert.equal(now.span, "rgb(0, 128, 128) / " + BLUE, JSON.stringify(now));
    assert.equal(now.quote, now.quoteLine + " / " + BLUE, JSON.stringify(now));
    assert.notEqual(now.quoteLine, now.ink);
    assert.equal(now.entry, "rgb(128, 0, 128)", JSON.stringify(now));
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
  const text = "In plain prose @knuth1984 says.\n\n::: {#refs style=\"color: red\"}\n:::\n\nAfter the list.\n";
  const h2 = await open({ text, scores: 0, height: 1200 });
  try {
    const asked = await citesAsked(h2.page);
    await answerCites(h2.page, { seq: asked.seq, state: "ok", html: INK_CITE_HTML(1), missing: [] });
    await reading(h2.page);
    assert.equal((await citedInks(h2.page)).entry, "rgb(255, 0, 0)");
    assert.deepEqual(h2.errors, []);
  } finally {
    await h2.close();
  }
});

// ---------- The indent a style writes ----------
//
// `::: {style="margin-left: 2em"}` sets the div's lines in as the page
// sets the div in (styleMargin in main.js; html.test.js holds the two
// surfaces to each other). Here the editor alone: as it is typed, with the
// caret in the div, at another zoom and in a narrower column, and what it
// leaves to the page.
const INDENT_TYPED =
  "Not set in.\n\n" +
  "::: {style=\"margin-left: 2em\"}\nSet in by the div.\n\n> A quotation in it.\n\n- An item in it.\n:::\n\n" +
  "::: {style=\"margin-left: 10%\"}\nSet in by a tenth.\n:::\n\n" +
  "::: {style=\"margin-left: 30px\"}\nSet in by thirty pixels.\n:::\n\n" +
  "::: {.callout-note}\nIn a callout of none.\n:::\n\n" +
  "::: {.callout-note style=\"margin-left: 2em\"}\nIn a callout that names one.\n:::\n\n" +
  "::: {style=\"padding-left: 2em\"}\nIn a div of padding.\n:::\n\n" +
  "::: {style=\"margin-left: 20px\"}\nOuter of two.\n\n::: {style=\"margin-left: 20px\"}\nInner of two.\n:::\n\nOuter again.\n:::\n\n" +
  "> ::: {style=\"margin-left: 20px\"}\n> In a div in a quote.\n> :::\n\n" +
  "- An item.\n\n  ::: {style=\"margin-left: 20px\"}\n  In a div in an item.\n  :::\n\n" +
  "::: {style=\"margin-left: 20px\"}\n::: {lang=\"en\"}\nOpened by a div.\n:::\n:::\n";

async function indentsNow(page) {
  return page.evaluate(() => {
    const col = document.querySelector("#app .cm-content").getBoundingClientRect();
    const lines = Array.from(document.querySelectorAll("#app .cm-content > .cm-line"));
    const line = (t) => lines.find((l) => l.textContent.indexOf(t) >= 0);
    const left = (t) => {
      const l = line(t);
      if (!l) return null;
      const walk = document.createTreeWalker(l, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walk.nextNode())) {
        const i = n.data.indexOf(t);
        if (i < 0) continue;
        const rg = document.createRange();
        rg.setStart(n, i);
        rg.setEnd(n, i + 1);
        return Math.round((rg.getBoundingClientRect().left - col.left) * 100) / 100;
      }
      return null;
    };
    // Where the quote's bar starts: the first stop of the line's gradient
    // that is not transparent, as the browser computed it.
    const bar = (() => {
      const g = getComputedStyle(line("A quotation in it")).backgroundImage;
      const m = /(?:color\([^)]*\)|rgba?\([^)]*\))\s+([\d.]+)px/g;
      let s;
      while ((s = m.exec(g))) if (!/rgba\(0, 0, 0, 0\)/.test(s[0])) return +s[1];
      return null;
    })();
    // Where the bar beside a div whose code is out of sight stands, from
    // the column's left edge: the line's ::after, placed from inside its
    // inset; null on a line that has none.
    const barAt = (t) => {
      const l = line(t);
      if (!l || !l.classList.contains("mdm-div-mark")) return null;
      const box = l.getBoundingClientRect().left - col.left + parseFloat(getComputedStyle(l).borderLeftWidth);
      return Math.round((box + parseFloat(getComputedStyle(l, "::after").left)) * 100) / 100;
    };
    return {
      column: col.width,
      plain: left("Not set in"),
      div: left("Set in by the div"),
      quote: left("A quotation in it"),
      bar: bar,
      item: left("An item in it"),
      tenth: left("Set in by a tenth"),
      px: left("Set in by thirty"),
      calloutNone: left("In a callout of none"),
      callout: left("In a callout that names"),
      padding: left("In a div of padding"),
      opener: left("::: {style=\"margin"),
      divBar: barAt("Set in by the div"),
      quoteBar: barAt("A quotation in it"),
      itemBar: barAt("An item in it"),
      bareBar: barAt("In a div of padding"),
      outerBar: barAt("Outer of two"),
      inner: left("Inner of two"),
      innerBar: barAt("Inner of two"),
      innerEnds: ["--first", "--last"].filter((e) => line("Inner of two").classList.contains("mdm-div-mark" + e)),
      againBar: barAt("Outer again"),
      quoteDiv: left("In a div in a quote"),
      quoteDivBar: barAt("In a div in a quote"),
      itemDiv: left("In a div in an item"),
      itemDivBar: barAt("In a div in an item"),
      openedEnds: ["--first", "--last"].filter((e) => line("Opened by a div").classList.contains("mdm-div-mark" + e)),
    };
  });
}

test("a div's margin-left sets its lines in as it is typed, a quote's bar and an item with them, its fences where it is written and its own bar where it stood and straight on every row, by the page's lengths at any zoom and column, and nothing it cannot draw", { skip }, async () => {
  const h = await open({ text: INDENT_TYPED, scores: 0, height: 1400 });
  try {
    await reading(h.page);
    // At the 100, an em is 16px at the page's 0.81 and in whole pixels: 26.
    let now = await indentsNow(h.page);
    assert.equal(now.plain, 0);
    assert.equal(now.div, 26, JSON.stringify(now));
    assert.equal(now.bar, 26, "the quotation's bar is not at the indent: " + JSON.stringify(now));
    assert.equal(now.quote, 26 + 14, JSON.stringify(now));
    assert.equal(now.item, 26 + 19, JSON.stringify(now));
    assert.equal(now.tenth, Math.round(now.column / 10), JSON.stringify(now));
    assert.equal(now.px, 30);
    // Left to the page: a callout's div, which Quarto draws in a box of its
    // own, and a padding.
    assert.equal(now.callout, now.calloutNone, JSON.stringify(now));
    assert.equal(now.padding, 0);
    assert.equal(now.opener, null, "the div's code is on screen while it is read");
    assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null);
    // The bar beside the div stays where it stood before the div was set
    // in (the owner, 2026-12-05): where a div that sets nothing in has it,
    // 11px at the page's 0.81 out of the column. And it stands straight
    // there on every row of the div (the owner, the same day): on a
    // quote's and an item's rows, which set the words further in, and on
    // the rows of a div inside it, with no ends of the inner one's cutting
    // a notch in it. A div written inside a quote or an item stands its bar
    // at the quote's or the item's edge, where it is written.
    const near = (a, b) => typeof a === "number" && Math.abs(a - b) < 0.02;
    assert.ok(near(now.bareBar, -8.91), "the bar of a div that sets nothing in: " + JSON.stringify(now));
    assert.ok(near(now.divBar, now.bareBar), "the bar went in with the words: " + JSON.stringify(now));
    assert.ok(near(now.quoteBar, now.bareBar), "the bar went in on a quote's row: " + JSON.stringify(now));
    assert.ok(near(now.itemBar, now.bareBar), "the bar went in on an item's row: " + JSON.stringify(now));
    assert.equal(now.inner, 40, "a div in a div sets in by both: " + JSON.stringify(now));
    assert.ok(near(now.outerBar, now.bareBar) && near(now.innerBar, now.bareBar) && near(now.againBar, now.bareBar), "the bar went in beside a div inside: " + JSON.stringify(now));
    assert.deepEqual(now.innerEnds, [], "a div inside cuts a notch in the bar: " + JSON.stringify(now));
    assert.equal(now.quoteDiv, 14 + 20, JSON.stringify(now));
    assert.ok(near(now.quoteDivBar, now.bareBar + 14), "a div in a quote: " + JSON.stringify(now));
    assert.equal(now.itemDiv, 19 + 20, JSON.stringify(now));
    assert.ok(near(now.itemDivBar, now.bareBar + 19), "a div in an item: " + JSON.stringify(now));
    // Its ends on the first and the last row that shows: past the ::: of a
    // div inside it that opens and closes it.
    assert.deepEqual(now.openedEnds, ["--first", "--last"], "the ends of a bar past the code that went: " + JSON.stringify(now));
    // Typed over: wider, then what is drawn on the page alone or nowhere
    // (Pending DIP1), then the shorthand that says none, then the one that
    // says three em.
    const steps = [
      ["margin-left: 2em", "margin-left: 4em", 52],
      ["margin-left: 4em", "margin-left: -1em", 0],
      ["margin-left: -1em", "margin-left: 2ex", 0],
      ["margin-left: 2ex", "margin-left: 2em; margin: 0", 0],
      ["margin-left: 2em; margin: 0", "margin: 0 0 0 3em", 39],
    ];
    for (const [from, to, inset] of steps) {
      await writeInk(h.page, from, to);
      await reading(h.page);
      now = await indentsNow(h.page);
      assert.equal(now.div, inset, to + " " + JSON.stringify(now));
      assert.equal(now.quote, inset + 14, to + " " + JSON.stringify(now));
      assert.ok(near(now.divBar, now.bareBar), to + ": the bar moved " + JSON.stringify(now));
      assert.ok(near(now.quoteBar, now.bareBar) && near(now.itemBar, now.bareBar), to + ": the bar broke " + JSON.stringify(now));
      assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null, to);
    }
    // With the caret in the div its code is on screen where it is written,
    // and its lines stay set in.
    await setSelection(h.page, await h.page.evaluate(() => window.__mdm.view.state.doc.toString().indexOf("Set in by the div") + 3));
    await new Promise((r) => setTimeout(r, 300));
    now = await indentsNow(h.page);
    assert.equal(now.opener, 0, "the div's code: " + JSON.stringify(now));
    assert.equal(now.div, 39);
    // At the zoom's 150 an em and a pixel grow as the page's words do:
    // 3em is 3 x 16 x 0.81 x 1.5 = 58.32, and 30px 45.
    await reading(h.page);
    await postSettings(h.page, { zoom: 150 });
    await new Promise((r) => setTimeout(r, 300));
    now = await indentsNow(h.page);
    assert.equal(now.div, 58, JSON.stringify(now));
    assert.ok(near(now.divBar, now.bareBar), "at 150 the bar moved " + JSON.stringify(now));
    assert.ok(near(now.quoteBar, now.bareBar) && near(now.itemBar, now.bareBar) && near(now.innerBar, now.bareBar), "at 150 the bar broke " + JSON.stringify(now));
    assert.ok(near(now.quoteDivBar, now.bareBar + (now.quote - now.div)), "at 150, a div in a quote: " + JSON.stringify(now));
    assert.equal(now.px, 45, JSON.stringify(now));
    assert.equal(now.tenth, Math.round(now.column / 10), JSON.stringify(now));
    // A tenth is of the column, which a narrower pane narrows.
    await postSettings(h.page, { zoom: 100 });
    const wide = (await indentsNow(h.page)).column;
    await h.page.setViewport({ width: 560, height: 1400 });
    await new Promise((r) => setTimeout(r, 300));
    now = await indentsNow(h.page);
    assert.ok(now.column < wide - 50, "the column did not narrow: " + now.column + " against " + wide);
    assert.equal(now.tenth, Math.round(now.column / 10), JSON.stringify(now));
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// ---------- The size a style writes ----------
//
// `[words]{style="font-size: 0.85em"}` sets the words at that size (styleSize
// in main.js; html.test.js holds the two surfaces to each other). Here the
// editor alone: with the caret in the span and on its attribute, as a size is
// typed over, at another zoom, and what it leaves to the page (Pending SZP1).
const SIZE_TYPED =
  "Words [SIZEW words]{style=\"font-size: 0.85em\"} after.\n\n" +
  "A `CODEW`{style=\"font-size: 0.85em\"} chip and `PLAINC` and [PXW]{style=\"font-size: 11px\"} pixels.\n\n" +
  "[CALCW]{style=\"font-size: calc(0.85em)\"} [EXW]{style=\"font-size: 2ex\"} [ZEROW]{style=\"font-size: 0\"} [FONTW]{style=\"font: 0.85em serif\"} [CLASSW]{.small}\n";

function sizesNow(page) {
  return page.evaluate(() => {
    const walk = document.createTreeWalker(document.querySelector("#app .cm-content"), NodeFilter.SHOW_TEXT);
    const out = {};
    let n;
    while ((n = walk.nextNode())) {
      const size = parseFloat(getComputedStyle(n.parentElement).fontSize);
      const word = /[A-Z]{2,}W|PLAINC|^\{style|^\[$|^\]$/.exec(n.data);
      if (word && !(word[0] in out)) out[word[0]] = size;
    }
    return out;
  });
}

test("a span's style that sets its size sets its words at it, and its brackets and attribute at their own, as typed, at the zoom, and leaves to the page what it cannot read", { skip }, async () => {
  const h = await open({ text: SIZE_TYPED, scores: 0, withFrontMatter: false, frontMatter: "", seed: { settings: { textFont: "roman" } } });
  try {
    const at = (needle) => h.page.evaluate((needle) => window.__mdm.view.state.doc.toString().indexOf(needle), needle);
    await reading(h.page);
    let now = await sizesNow(h.page);
    // The prose is 16 x 0.81 = 12.96 at the zoom's 100; 0.85em of it 11.016,
    // and a code span's size takes the place of its own 0.88em (11.4048).
    assert.equal(now.SIZEW, 11.016, JSON.stringify(now));
    assert.equal(now.CODEW, 11.016, JSON.stringify(now));
    assert.equal(now.PLAINC, 11.4048, JSON.stringify(now));
    assert.equal(now.PXW, 11, JSON.stringify(now));
    // Left to the page (Pending SZP1), and a class such as `.small` waits on
    // the owner: all at the prose's size.
    for (const word of ["CALCW", "EXW", "ZEROW", "FONTW", "CLASSW"]) assert.equal(now[word], 12.96, word + " " + JSON.stringify(now));
    // With the caret in the span its brackets come back at the prose's size
    // and its words keep theirs; with the caret on its attribute, the
    // attribute is a code at 0.88em of the line, and not of the words.
    await setSelection(h.page, (await at("SIZEW")) + 2);
    await new Promise((r) => setTimeout(r, 300));
    now = await sizesNow(h.page);
    assert.equal(now["["], 12.96, JSON.stringify(now));
    assert.equal(now["]"], 12.96, JSON.stringify(now));
    assert.equal(now.SIZEW, 11.016, JSON.stringify(now));
    await setSelection(h.page, (await at("{style")) + 3);
    await new Promise((r) => setTimeout(r, 300));
    now = await sizesNow(h.page);
    assert.equal(now["{style"], 11.4048, JSON.stringify(now));
    assert.equal(now.SIZEW, 11.016, JSON.stringify(now));
    // Typed over: larger, the important one of two, the last valid one.
    const steps = [
      ["font-size: 0.85em\"} after", "font-size: 1.5em\"} after", 19.44],
      ["font-size: 1.5em\"} after", "font-size: 0.85em !important; font-size: 2em\"} after", 11.016],
      ["font-size: 0.85em !important; font-size: 2em\"} after", "font-size: 2em; font-size: bogus\"} after", 25.92],
      ["font-size: 2em; font-size: bogus\"} after", "font-size: inherit\"} after", 12.96],
      ["font-size: inherit\"} after", "font-size: 0.85em\"} after", 11.016],
    ];
    await reading(h.page);
    for (const [from, to, size] of steps) {
      await writeInk(h.page, from, to);
      await reading(h.page);
      now = await sizesNow(h.page);
      assert.equal(now.SIZEW, size, to + " " + JSON.stringify(now));
      assert.equal(await h.page.evaluate(() => window.__mdm.checkDecorations()), null, to);
    }
    // At the zoom's 150 an em grows with the prose and a pixel as the
    // page's do: 0.85 x 16 x 0.81 x 1.5 = 16.524, and 11px 16.5.
    await postSettings(h.page, { zoom: 150 });
    await new Promise((r) => setTimeout(r, 300));
    now = await sizesNow(h.page);
    assert.ok(Math.abs(now.SIZEW - 16.524) < 0.001, JSON.stringify(now));
    assert.ok(Math.abs(now.PXW - 16.5) < 0.001, JSON.stringify(now));
    assert.ok(Math.abs(now.CODEW - 16.524) < 0.001, JSON.stringify(now));
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});
