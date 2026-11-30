// Code that draws nothing on the page, out of sight in the editor with three
// brass dots in the right margin (main.js: quietCode, QuietCodeWidget,
// showQuietCode; style.css: .mdm-quiet). The owner, 2026-11-26, K1 of
// design/design-hidden-code.html with his changes: one tip for every kind,
// "Show code" (his "Show the code" first, cut the same day); the numbers
// jump over what is out of sight (2 to 6, not
// 2-5); the dots go while the code shows. And "todo tipo de código debe
// ocultarse": every kind the page leaves out. How the rows read is
// webview-markdown.test.js (HC01 to HC07); this file holds the gestures,
// named for every kind, the places of the dots, and the heights the page
// gives. The same day the sign came to name the command where it is one of
// the four written most (design/design-hidden-code-icons.html, the first
// drawing of each), and stays the dots for the rest. And on 2026-11-30 a
// row of the Page menu that keeps all of it in sight (Show code, mdm.code),
// the last two tests.
//
// Run with: node --test --test-concurrency=1 tests/webview-hidden-code.test.js

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { open, skip, rows, postSettings, setSettingPosts, pressBar, barState } = require("./webview/helpers.js");

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// Every kind of code that draws nothing, between a paragraph above and one
// below: where a click on its dots puts the caret (line, column) and the
// lines that come back with it. `gap` for the one written as a row of a
// paragraph, which a click on its gap opens too, `inline` for code inside a
// line.
const KINDS = [
  { name: "an empty div", text: "Above.\n\n::: {.text-center}\n:::\n\nBelow.\n", head: [3, 0], lines: [3, 4] },
  { name: "a page break", text: "Above.\n\n{{< pagebreak >}}\n\nBelow.\n", head: [3, 0], lines: [3] },
  { name: "a comment", text: "Above.\n\n<!-- a note -->\n\nBelow.\n", head: [3, 0], lines: [3] },
  { name: "a processing instruction", text: "Above.\n\n<?php echo 1; ?>\n\nBelow.\n", head: [3, 0], lines: [3] },
  { name: "a link's definition", text: "Above, [a link][r].\n\n[r]: https://example.org\n\nBelow.\n", head: [3, 0], lines: [3] },
  { name: "raw TeX alone", text: "Above.\n\n\\newpage\n\nBelow.\n", head: [3, 0], lines: [3] },
  { name: "a block of raw TeX", text: "Above.\n\n\\begin{center}\nx\n\\end{center}\n\nBelow.\n", head: [3, 0], lines: [3, 4, 5] },
  { name: "a raw block for LaTeX", text: "Above.\n\n```{=latex}\n\\vspace{1cm}\n```\n\nBelow.\n", head: [3, 0], lines: [3, 4, 5] },
  { name: "a page break in a paragraph", text: "Above,\n{{< pagebreak >}}\nbelow.\n", head: [2, 0], lines: [2], gap: true },
  { name: "a comment inside a line", text: "Above <!-- a note --> it.\n\nBelow.\n", head: [1, 6], inline: "Above <!-- a note --> it." },
  // The dots stand for the space before it too: the caret goes past it.
  { name: "a comment at the end of a line", text: "Above <!-- a note -->\n\nBelow.\n", head: [1, 6], inline: "Above <!-- a note -->" },
];

// Some text under the piece, so that the document scrolls.
const FILLER = Array.from({ length: 60 }, (_, i) => "Filler paragraph " + (i + 1) + ".").join("\n\n") + "\n";

async function state(page) {
  const s = await page.evaluate(() => {
    const v = window.__mdm.view;
    const head = v.state.selection.main.head;
    const line = v.state.doc.lineAt(head);
    return {
      caret: [line.number, head - line.from],
      dots: document.querySelectorAll("#app .mdm-quiet__dots").length,
      check: window.__mdm.checkDecorations(),
      inside: document.activeElement !== document.body,
    };
  });
  s.rows = (await rows(page)).map((r) => (r.n === null || r.n === undefined ? null : Number(r.n)));
  s.texts = (await rows(page)).map((r) => r.text);
  return s;
}

async function reading(page) {
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.mouse.click(2, 2);
  await pause(250);
}

function dotsBox(page, i) {
  return page.evaluate((i) => {
    const b = document.querySelectorAll("#app .mdm-quiet__dots")[i || 0].getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }, i);
}

function rowBox(page, text) {
  return page.evaluate((text) => {
    const l = Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find((x) => x.textContent.startsWith(text));
    const b = l.getBoundingClientRect();
    return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, y: b.top + b.height / 2 };
  }, text);
}

const shown = (s, lines) => lines.every((n) => s.rows.includes(n));
const hidden = (s, lines) => lines.every((n) => !s.rows.includes(n));

test("a click on the dots of every kind of code that draws nothing opens it with the caret at its head and the dots gone; a click in the text, the dead margin or the caret leaving puts it away; the arrows open it; scrolling does not put it away", { skip }, async () => {
  for (const k of KINDS) {
    const h = await open({ text: k.text + "\n" + FILLER, scores: 0, height: 700 });
    const p = h.page;
    try {
      await reading(p);
      let s = await state(p);
      assert.equal(s.dots, 1, k.name + ": the dots while reading");
      if (k.inline) assert.ok(!s.texts.includes(k.inline), k.name + ": its code out of sight");
      else assert.ok(hidden(s, k.lines), k.name + ": its lines out of sight " + JSON.stringify(s.rows.slice(0, 8)));
      assert.equal(s.check, null, k.name + ": reading, " + s.check);

      // The dots: the code, the caret at its head, the dots gone.
      let d = await dotsBox(p);
      await p.mouse.click(d.x, d.y);
      await pause(300);
      s = await state(p);
      assert.deepEqual(s.caret, k.head, k.name + ": the caret after a click on the dots");
      assert.ok(s.inside, k.name + ": the text has the focus");
      assert.equal(s.dots, 0, k.name + ": the dots gone with the code shown");
      if (k.inline) assert.ok(s.texts.includes(k.inline), k.name + ": its code shown");
      else assert.ok(shown(s, k.lines), k.name + ": its lines shown " + JSON.stringify(s.rows.slice(0, 8)));
      assert.equal(s.check, null, k.name + ": opened, " + s.check);

      // The wheel leaves it open.
      const above = await rowBox(p, "Above");
      await p.mouse.move(above.left + 30, above.y);
      await p.mouse.wheel({ deltaY: 60 });
      await pause(300);
      s = await state(p);
      assert.equal(s.dots, 0, k.name + ": the wheel puts nothing away");
      await p.evaluate(() => (window.__mdm.view.scrollDOM.scrollTop = 0));
      await pause(200);

      // A click in the paragraph above puts it away.
      const row = await rowBox(p, "Above");
      await p.mouse.click(row.left + 20, row.y);
      await pause(300);
      s = await state(p);
      assert.equal(s.dots, 1, k.name + ": a click in the text puts it away");
      assert.equal(s.check, null, k.name + ": put away, " + s.check);

      // The arrows open it: past the blank row a piece between paragraphs
      // keeps, which opens nothing.
      if (k.inline) {
        await p.keyboard.press("Home");
        for (let i = 0; i < 6; i++) await p.keyboard.press("ArrowRight");
      } else {
        await p.keyboard.press("End");
        await p.keyboard.press("ArrowDown");
        await pause(200);
        if (!k.gap) {
          s = await state(p);
          assert.deepEqual(s.caret, [2, 0], k.name + ": ArrowDown onto the blank row");
          assert.equal(s.dots, 1, k.name + ": the blank row opens nothing");
          await p.keyboard.press("ArrowDown");
        }
      }
      await pause(250);
      s = await state(p);
      assert.equal(s.dots, 0, k.name + ": the arrows open it");
      assert.equal(s.check, null, k.name + ": opened by the arrows, " + s.check);

      // The dead margin puts it away.
      await p.mouse.click(5, row.y);
      await pause(300);
      s = await state(p);
      assert.equal(s.dots, 1, k.name + ": the dead margin puts it away");
      assert.equal(s.inside, false, k.name + ": the dead margin leaves the document");
      assert.equal(s.check, null, k.name + ": the margin, " + s.check);
      assert.deepEqual(h.errors, [], k.name);
    } finally {
      await h.close();
    }
  }
});

// Only the code's own lines go: every blank line written round it stays a
// row with its number (the owner, 2026-11-27, of `a`, a blank line, a page
// break, a blank line, `b`: "debe verse como 1 a, 2, 4, 5 b"), a caret on
// one opens nothing and leaves the text where it stood (his of the night
// before: "si el cursor cuando está en la línea 7 no se muestra el código,
// tampoco debería mostrarse estando en la 9"), and a caret on the code
// shows it. A comment over a page break is one stretch of two kinds, with
// the dots ("se unieron dos tipos, comentario y pagebreak"). His file, six
// blank lines over a page break and one under it, keeps all seven.
test("only the code's own lines go: the blank lines round it stay rows with their numbers, a caret on one opens nothing and the text stays where it stood, a caret on the code shows it", { skip }, async () => {
  const belowTop = (page) => page.evaluate(() => Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find((l) => /^(Below|b$)/.test(l.textContent)).getBoundingClientRect().top);
  const glyph = (page) => page.evaluate(() => document.querySelector("#app .mdm-quiet__dots").innerHTML);
  const cases = KINDS.filter((k) => !k.gap && !k.inline).map((k) => ({ name: k.name, text: k.text, lines: k.lines }));
  cases.push({ name: "his page break", text: "a\n\n{{<pagebreak>}}\n\nb\n", lines: [3], rows: [1, 2, 4, 5, 6] });
  cases.push({ name: "his comment over a page break", text: "a\n\n<!-- aasdfsdf -->\n{{<pagebreak>}}\n\nb\n", lines: [3, 4], rows: [1, 2, 5, 6, 7], dots: true });
  for (const k of cases) {
    const h = await open({ text: k.text, scores: 0, height: 700 });
    const p = h.page;
    const first = k.lines[0];
    const last = k.lines[k.lines.length - 1];
    const below = last + 2;
    const rest = k.rows || [1, 2, last + 1, below, below + 1];
    try {
      await reading(p);
      let s = await state(p);
      assert.deepEqual(s.rows, rest, k.name + ": reading, the blank lines kept with their numbers");
      assert.equal(s.dots, 1, k.name + ": the sign");
      if (k.dots) assert.equal(await glyph(p), await p.evaluate(() => { const t = document.createElement("span"); t.innerHTML = '<svg viewBox="0 0 16 16"><circle cx="3" cy="8" r="1.35"/><circle cx="8" cy="8" r="1.35"/><circle cx="13" cy="8" r="1.35"/></svg>'; return t.innerHTML; }), k.name + ": the dots, two kinds");
      const top = await belowTop(p);
      await p.evaluate((n) => {
        const v = window.__mdm.view;
        v.focus();
        v.dispatch({ selection: { anchor: v.state.doc.line(n).from } });
      }, below);
      await pause(200);
      await p.keyboard.press("ArrowUp");
      await pause(250);
      s = await state(p);
      assert.deepEqual(s.caret, [last + 1, 0], k.name + ": ArrowUp onto the blank line under the code");
      assert.deepEqual(s.rows, rest, k.name + ": nothing more shown");
      assert.equal(s.dots, 1, k.name + ": the code out of sight with its sign");
      assert.equal(await belowTop(p), top, k.name + ": the text below where it stood");
      assert.equal(s.check, null, k.name + ": under the code, " + s.check);
      await p.keyboard.press("ArrowUp");
      await pause(250);
      s = await state(p);
      assert.deepEqual(s.caret[0], last, k.name + ": ArrowUp onto the code");
      assert.equal(s.dots, 0, k.name + ": the code shows");
      assert.ok(shown(s, k.lines), k.name + ": its lines " + JSON.stringify(s.rows));
      assert.equal(s.check, null, k.name + ": on the code, " + s.check);
      for (let n = last; n > first; n--) await p.keyboard.press("ArrowUp");
      await p.keyboard.press("ArrowUp");
      await pause(250);
      s = await state(p);
      assert.deepEqual(s.caret, [first - 1, 0], k.name + ": ArrowUp onto the blank line over the code");
      assert.deepEqual(s.rows, rest, k.name + ": the code out of sight again");
      assert.equal(s.dots, 1, k.name + ": its sign again");
      assert.equal(await belowTop(p), top, k.name + ": the text below where it stood, again");
      assert.equal(s.check, null, k.name + ": over the code, " + s.check);
      assert.deepEqual(h.errors, [], k.name);
    } finally {
      await h.close();
    }
  }
  const h = await open({ text: "a\n\n\n\n\n\n\n{{<pagebreak>}}\n\nb\n", scores: 0, height: 700 });
  const p = h.page;
  try {
    await reading(p);
    let s = await state(p);
    assert.deepEqual(s.rows, [1, 2, 3, 4, 5, 6, 7, 9, 10, 11], "his file, every blank line a row");
    await p.evaluate(() => {
      const v = window.__mdm.view;
      v.focus();
      v.dispatch({ selection: { anchor: v.state.doc.line(9).from } });
    });
    await pause(250);
    s = await state(p);
    assert.equal(s.dots, 1, "a caret on line 9 opens nothing");
    await p.keyboard.press("ArrowUp");
    await pause(250);
    s = await state(p);
    assert.equal(s.dots, 0, "on the page break, it shows");
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("a click on the blank row beside the dots puts the caret on that row and opens nothing; a click on a paragraph's gap opens the page break", { skip }, async () => {
  const h = await open({ text: "Above.\n\n<!-- a note -->\n\nBelow,\n{{< pagebreak >}}\nits end.\n", scores: 0, height: 700 });
  const p = h.page;
  try {
    await reading(p);
    let s = await state(p);
    assert.equal(s.rows[1], 2, "the blank row with its number");
    const blank = await p.evaluate(() => {
      const v = window.__mdm.view;
      const b = v.lineBlockAt(v.state.doc.line(2).from);
      const c = document.querySelector("#app .cm-content").getBoundingClientRect();
      return { x: c.left + 40, y: v.documentTop + b.top + b.height / 2 };
    });
    await p.mouse.click(blank.x, blank.y);
    await pause(300);
    s = await state(p);
    assert.deepEqual(s.caret, [2, 0]);
    assert.equal(s.dots, 2, "the blank row opens nothing");
    assert.equal(s.rows[1], 2, "its number with the caret on it too");
    await reading(p);
    const gap = await p.evaluate(() => {
      const g = document.querySelector("#app .cm-line.mdm-quiet-gap").getBoundingClientRect();
      return { x: g.left + 40, y: g.top + g.height / 2 };
    });
    await p.mouse.click(gap.x, gap.y);
    await pause(300);
    s = await state(p);
    assert.equal(s.caret[0], 6, "the caret in the page break");
    assert.ok(s.rows.includes(6), "the page break shown");
    assert.equal(s.dots, 1, "its dots gone, the comment's kept");
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// The text with the code in it stands where the same text stands with the
// code's lines deleted and its blank lines kept (the owner, 2026-11-27: "1
// a, 2, 4, 5 b"), and a paragraph split by a page break among its rows
// stands as two paragraphs. The page leaves the gap of two paragraphs for
// code between them and nothing for code at the head or the foot (measured
// on Quarto 1.11.9, tests/tmp/hidden-code/), so every paragraph here after
// P1 stands lower than on the page, by a row for each blank line round a
// piece beyond the one its gap stands for (CTP9), his to have.
test("the paragraphs stand where they stand with the code's own lines deleted and the blank lines kept, and a paragraph with a page break among its rows as two", { skip }, async () => {
  const WITH =
    "<!-- at the head -->\n\nP1.\n\n::: {.text-center}\n:::\n\nP2.\n\n{{< pagebreak >}}\n\n\nP3.\n\n<!-- a note\nover two lines -->\n\n" +
    "<?pi?>\n\nP4.\n\n[r]: https://example.org\n\nP5,\n{{<pagebreak>}}\nP6.\n\n\\newpage\n\n```{=latex}\n\\vspace{1cm}\n```\n\nP7.\n\n[s]: https://example.org\n";
  // WITH with every line of code deleted, the page break among P5's rows
  // left as the blank line its gap stands for.
  const WITHOUT = "\nP1.\n\n\nP2.\n\n\n\nP3.\n\n\n\nP4.\n\n\nP5,\n\nP6.\n\n\n\nP7.\n\n";
  const tops = async (text) => {
    const h = await open({ text, scores: 0, height: 1200, seed: { settings: { textFont: "roman" } } });
    try {
      await reading(h.page);
      assert.deepEqual(h.errors, []);
      return await h.page.evaluate(() =>
        Array.from(document.querySelectorAll("#app .cm-content > .cm-line"))
          .filter((l) => /^P\d/.test(l.textContent))
          .map((l) => [l.textContent, l.getBoundingClientRect().top])
      );
    } finally {
      await h.close();
    }
  };
  const a = await tops(WITH);
  const b = await tops(WITHOUT);
  assert.deepEqual(a.map((x) => x[0]), b.map((x) => x[0]));
  for (let i = 0; i < a.length; i++) {
    assert.ok(Math.abs(a[i][1] - b[i][1]) < 0.5, a[i][0] + " stands at " + a[i][1] + ", " + b[i][1] + " without the code");
  }
});

// On the seam the code leaves, in the middle between the row over it and
// the row under it (the owner, 2026-11-27: "el icono debería aparecer en el
// medio entre la línea 2 y la 4"), at the head of the document as between
// two blank rows; they stood halfway down the blank row over the code.
test("the dots stand in the right margin 10px off the column, a button of the rail in the chrome's brass: on the seam the code leaves, between the rows over it and under it, in the middle of a paragraph's gap and beside the row of code inside a line, in a quote and an item too", { skip }, async () => {
  const text =
    "<!-- at the head -->\nFirst.\n\n<!-- between -->\n\nSecond,\n{{< pagebreak >}}\nits end <!-- inside --> here.\n\n" +
    "> Quoted <!-- in a quote --> line.\n\n- Item <!-- in an item --> line.\n";
  for (const theme of ["light", "dark"]) {
    const h = await open({ text, scores: 0, height: 700, seed: { settings: { theme } } });
    try {
      await reading(h.page);
      const got = await h.page.evaluate(() => {
        const column = document.querySelector("#app .cm-content").getBoundingClientRect();
        const v = window.__mdm.view;
        const line = (n) => {
          const b = v.lineBlockAt(v.state.doc.line(n).from);
          return { top: v.documentTop + b.top, bottom: v.documentTop + b.bottom };
        };
        const ink = getComputedStyle(document.querySelector("#app")).getPropertyValue("--mdm-chrome-ink").trim();
        const probe = document.createElement("span");
        probe.style.color = ink;
        document.body.appendChild(probe);
        const brass = getComputedStyle(probe).color;
        probe.remove();
        const out = {};
        for (const q of document.querySelectorAll("#app .mdm-quiet")) {
          const d = q.querySelector(".mdm-quiet__dots");
          const b = d.getBoundingClientRect();
          const svg = d.querySelector("svg").getBoundingClientRect();
          const place = q.className.replace(/^mdm-quiet mdm-quiet--/, "");
          let key = place;
          for (let i = 2; out[key]; i++) key = place + i;
          out[key] = {
            off: Math.round((b.left - column.right) * 10) / 10,
            size: [b.width, b.height, svg.width, svg.height],
            mid: b.top + b.height / 2,
            ink: getComputedStyle(d).color === brass,
          };
        }
        const gap = document.querySelector("#app .cm-line.mdm-quiet-gap").getBoundingClientRect();
        return { out, first: line(2), blank: line(3), under: line(5), second: line(6), last: line(8), quote: line(10), item: line(12), gap: { top: gap.top, height: gap.height } };
      });
      const o = got.out;
      for (const [place, d] of Object.entries(o)) {
        assert.equal(d.off, 10, theme + " " + place + ": 10px off the column");
        assert.deepEqual(d.size, [24, 24, 17, 17], theme + " " + place + ": the rail's button and glyph");
        assert.ok(d.ink, theme + " " + place + ": the chrome's brass");
      }
      const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1, theme + " " + what + ": " + a + " against " + b);
      near(o.seam.mid, got.first.top, "the head's dots on the seam over the first row");
      near(o.seam2.mid, got.blank.bottom, "the dots between two blank rows on the seam between them");
      near(got.blank.bottom, got.under.top, "the code between them of no height");
      near(o.gap.mid, got.gap.top + got.gap.height / 2, "the gap's dots in the middle of the gap");
      near(got.gap.height, got.blank.bottom - got.blank.top, "the gap a blank row high");
      near(o.inline.mid, (got.last.top + got.last.bottom) / 2, "the inline dots beside their row");
      // In a quote and an item the line is set in by its frame's border,
      // which the dots take back: 10 px off the column there too.
      near(o.inline2.mid, (got.quote.top + got.quote.bottom) / 2, "the inline dots beside a quote's row");
      near(o.inline3.mid, (got.item.top + got.item.bottom) / 2, "the inline dots beside an item's row");
      assert.deepEqual(h.errors, []);
    } finally {
      await h.close();
    }
  }
});

test("the dots wear the wash of a hovered button and one tip for every kind, Show code, and a press on them is held", { skip }, async () => {
  const h = await open({ text: "Above.\n\n{{< pagebreak >}}\n\nMiddle.\n\n<!-- a note -->\n\nBelow, [a][r].\n\n[r]: https://example.org\n\nEnd.\n", scores: 0, height: 700 });
  const p = h.page;
  try {
    await reading(p);
    await p.addStyleTag({ content: "#app .mdm-tip::after { transition: none !important; }" });
    const labels = await p.evaluate(() => Array.from(document.querySelectorAll("#app .mdm-quiet__dots")).map((d) => d.getAttribute("aria-label")));
    assert.deepEqual(labels, ["Show code", "Show code", "Show code"]);
    const d = await dotsBox(p, 1);
    await p.mouse.move(d.x, d.y);
    await pause(300);
    const hover = await p.evaluate(() => {
      const e = document.querySelectorAll("#app .mdm-quiet__dots")[1];
      const after = getComputedStyle(e, "::after");
      return { tip: after.content, shown: after.opacity, wash: getComputedStyle(e).backgroundColor };
    });
    assert.equal(hover.tip, '"Show code"');
    assert.equal(hover.shown, "1");
    assert.notEqual(hover.wash, "rgba(0, 0, 0, 0)", "the wash under the pointer");
    // A press on the dots is held, as one on a button of the rail is
    // (handleMouseDown): left to the browser, a press on a drawing carried
    // the native selection out of the text in VS Code, which the harness
    // does not show; what is read here is that the press is held.
    await p.evaluate(() => document.addEventListener("mousedown", (e) => (window.__held = e.defaultPrevented)));
    await p.mouse.down();
    await p.mouse.up();
    assert.equal(await p.evaluate(() => window.__held), true, "the press on the dots held");
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// The glyphs as main.js declares them: the toolbar's own for the sides of a
// div and for the link, since an icon in two places is the same in both.
const MAIN = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "vscode-mdm", "media", "main.js"), "utf8");
function glyph(name) {
  const m = new RegExp("const " + name + " =\\s*([\\s\\S]*?);\\n").exec(MAIN);
  assert.ok(m, "main.js declares " + name);
  return new Function("return " + m[1])();
}
const GLYPHS = {
  dots: glyph("QUIET_ICON"),
  pagebreak: glyph("PAGEBREAK_ICON"),
  comment: glyph("COMMENT_ICON"),
  link: glyph("LINK_ICON"),
  left: glyph("DIV_LEFT_ICON"),
  center: glyph("DIV_CENTER_ICON"),
  right: glyph("DIV_RIGHT_ICON"),
};

// Every kind of code that draws nothing, with the sign it wears, in the
// order its signs stand on the screen; a paragraph between each.
const SIGNS = [
  ["a page break", "{{< pagebreak >}}", "pagebreak"],
  ["a comment", "<!-- a note -->", "comment"],
  ["an empty centered div", "::: {.text-center}\n:::", "center"],
  ["an empty right-aligned div", "::: {.text-end}\n:::", "right"],
  ["an empty left-aligned div, its class bare", "::: text-start\n:::", "left"],
  ["an empty div with a side and a language", '::: {.text-center lang="fr"}\n:::', "center"],
  ["an empty div of no side", '::: {lang="fr"}\n:::', "dots"],
  ["a link's definition", "[r]: https://example.org", "link"],
  ["two comments together", "<!-- one -->\n<!-- two -->", "comment"],
  ["two definitions together", "[s]: https://example.org/s\n[t]: https://example.org/t", "link"],
  ["a comment over a page break", "<!-- a note -->\n{{< pagebreak >}}", "dots"],
  ["an empty div holding a page break", "::: {.text-center}\n{{< pagebreak >}}\n:::", "dots"],
  ["raw TeX alone", "\\newpage", "dots"],
  ["a raw block for LaTeX", "```{=latex}\n\\vspace{1cm}\n```", "dots"],
  ["a processing instruction", "<?php echo 1; ?>", "dots"],
  ["a quote of nothing but a comment", "> <!-- a note -->", "dots"],
  ["a page break among the rows of a paragraph", "Rows over it,\n{{< pagebreak >}}\nand rows under it.", "pagebreak"],
  ["a page break as a paragraph's first row", "{{< pagebreak >}}\nRows under it.", "pagebreak"],
  ["a comment inside a line", "A line <!-- a note --> goes on.", "comment"],
  ["raw TeX inside a line", "A line \\hfill goes on.", "dots"],
  ["a comment and raw TeX inside a line", "A line <!-- a note --> \\hfill goes on.", "dots"],
];

async function signs(page) {
  return page.evaluate((GLYPHS) => {
    const as = {};
    for (const [k, svg] of Object.entries(GLYPHS)) {
      const t = document.createElement("span");
      t.innerHTML = svg;
      as[k] = t.innerHTML;
    }
    return Array.from(document.querySelectorAll("#app .mdm-quiet__dots"))
      .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
      .map((d) => ({ glyph: Object.keys(as).find((k) => as[k] === d.innerHTML) || d.innerHTML, tip: d.getAttribute("aria-label") }));
  }, GLYPHS);
}

test("the sign names the command: a page break, a comment, an empty div by its side and a link's definition wear their glyph, the toolbar's own for the div and the link; the rest and a stretch of two kinds wear the dots; every sign says Show code", { skip }, async () => {
  const text = SIGNS.map((c, i) => "Paragraph " + i + ".\n\n" + c[1] + "\n\n").join("") + "The end.\n";
  const h = await open({ text, scores: 0, height: 2400 });
  const p = h.page;
  try {
    await reading(p);
    const got = await signs(p);
    assert.equal(got.length, SIGNS.length, "a sign for each kind: " + JSON.stringify(got.map((g) => g.glyph)));
    SIGNS.forEach((c, i) => {
      assert.equal(got[i].glyph, c[2], c[0]);
      assert.equal(got[i].tip, "Show code", c[0] + ": the tip");
    });
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// The sign follows the code as it changes, as the widget of a kind is its
// own (QuietCodeWidget's eq reads the kind).
test("the sign changes with the code: a page break written under a comment turns the balloon into the dots, and the side of an empty div changes its glyph", { skip }, async () => {
  const text = "Above.\n\n<!-- a note -->\n\nMiddle.\n\n::: {.text-center}\n:::\n\nBelow.\n";
  const h = await open({ text, scores: 0, height: 700 });
  const p = h.page;
  try {
    await reading(p);
    const edit = (find, insert) =>
      p.evaluate(
        (find, insert) => {
          const v = window.__mdm.view;
          const at = v.state.doc.toString().indexOf(find);
          v.dispatch({ changes: { from: at, to: at + find.length, insert } });
        },
        find,
        insert
      );
    const now = async () => (await signs(p)).map((g) => g.glyph);
    assert.deepEqual(await now(), ["comment", "center"]);
    await edit("<!-- a note -->", "<!-- a note -->\n{{< pagebreak >}}");
    await pause(200);
    assert.deepEqual(await now(), ["dots", "center"], "a comment over a page break");
    await edit("\n{{< pagebreak >}}", "");
    await edit(".text-center", ".text-end");
    await pause(200);
    assert.deepEqual(await now(), ["comment", "right"], "the comment again, and the div to the right");
    assert.equal(await p.evaluate(() => window.__mdm.checkDecorations()), null, "the decorations a rebuild of the whole document gives");
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

test("under the caret the code is drawn as it was before it went out of sight: a comment as raw HTML, a definition small and faint, raw TeX with its tooltip", { skip }, async () => {
  const text = "Above.\n\n<!-- a note -->\n\n[r]: https://example.org\n\n\\begin{center}\nx\n\\end{center}\n\nAnd \\alpha inline.\n";
  const h = await open({ text, scores: 0, height: 700 });
  const p = h.page;
  try {
    const look = async (pos) => {
      await p.evaluate((pos) => {
        const v = window.__mdm.view;
        v.focus();
        v.dispatch({ selection: { anchor: pos } });
      }, pos);
      await pause(250);
      return p.evaluate(() => ({
        html: !!document.querySelector("#app .cm-line.mdm-html-line"),
        linkref: !!document.querySelector("#app .cm-line.mdm-linkref-line"),
        tex: Array.from(document.querySelectorAll("#app .mdm-rawtex")).map((e) => e.title)[0] || null,
        check: window.__mdm.checkDecorations(),
      }));
    };
    let got = await look(text.indexOf("<!--") + 2);
    assert.equal(got.html, true, "the comment as raw HTML");
    got = await look(text.indexOf("[r]") + 1);
    assert.equal(got.linkref, true, "the definition small and faint");
    got = await look(text.indexOf("\\begin") + 2);
    assert.equal(got.tex, "Raw TeX: set only in a PDF typeset with LaTeX");
    got = await look(text.indexOf("\\alpha") + 1);
    assert.equal(got.tex, "Raw TeX: set only in a PDF typeset with LaTeX");
    assert.equal(got.check, null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// Every code the page does not print as written is drawn as a comment is
// (the owner, 2026-11-27: "Quiero que todos los códigos luzcan como los
// comentarios, el mismo tamaño y el mismo color de los comentarios"): in the
// code's face, at the comment's size and in its ink, never faded, and the
// same on the caret's line as off it, so the row keeps its height as the
// caret comes and goes (code keeps the look of code under the caret, his of
// 2026-11-26). Every kind, each against the comment of line 3: a div's
// `:::` and a callout's, a page break that shows (with a comment, in a
// paragraph's gap, in an empty div), a shortcode alone on its line and
// inside a line, an address inside one, a meta under the caret, a link's
// definition, a processing instruction, raw TeX alone, in a block and
// inside a line, and the address and the attribute block of a picture open
// for editing. Until then the `:::` family was at 0.72em in a mark's faint
// ink, faded to half off the caret, and the rest at 60% of the text's ink.
test("every code the page does not print is drawn as a comment is, in its face, size and ink, never faded, the same on the caret's line as off it: the ::: of a div and of a callout, a page break, a shortcode alone or inside a line, a definition, a processing instruction, raw TeX, an attribute and an address", { skip }, async () => {
  const text = [
    "Above.",
    "",
    "<!-- a note -->",
    "{{<pagebreak>}}",
    "",
    "Middle,",
    "{{< pagebreak >}}",
    "its end.",
    "",
    "::: {.text-end}",
    "{{< pagebreak >}}",
    ":::",
    "",
    "::: {.text-center}",
    "Centred.",
    ":::",
    "",
    "::: {.callout-note}",
    "A note.",
    ":::",
    "",
    "{{< video https://example.org/v.mp4 >}}",
    "",
    "A line with {{< kbd Ctrl-C >}} inside, and {{< meta title >}} too.",
    "",
    "[r]: https://example.org",
    "",
    "<?php echo 1; ?>",
    "",
    "\\newpage",
    "",
    "\\begin{center}",
    "x",
    "\\end{center}",
    "",
    "A line with \\hfill raw TeX.",
    "",
    "![A picture](p.png){#fig-a}",
    "",
    "Below.",
    "",
  ].join("\n");
  const h = await open({ text, scores: 0, height: 1200 });
  const p = h.page;
  try {
    // The carets, at the head of their lines or at a column; each line's
    // runs of the code's face, every letter with its size, its colour and
    // the opacities of the spans it stands in, multiplied.
    const look = async (carets) => {
      await p.evaluate((carets) => {
        const v = window.__mdm.view;
        const S = window.__mdm.CM.EditorSelection;
        v.focus();
        v.dispatch({ selection: S.create(carets.map((c) => S.cursor(v.state.doc.line(Array.isArray(c) ? c[0] : c).from + (Array.isArray(c) ? c[1] : 0)))) });
      }, carets);
      await pause(300);
      return p.evaluate(() => {
        const out = {};
        document.querySelectorAll("#app .cm-content > .cm-line[data-mdm-line]").forEach((l) => {
          const runs = [];
          const walk = (el, alpha) => {
            for (const c of el.childNodes) {
              if (c.nodeType === 3 && c.textContent.trim()) {
                const cs = getComputedStyle(el);
                if (/mono/i.test(cs.fontFamily)) runs.push({ text: c.textContent, look: cs.fontFamily + " " + cs.fontSize + " " + cs.color + " @" + Math.round(alpha * 100) / 100 });
              }
              if (c.nodeType === 1) walk(c, alpha * Number(getComputedStyle(c).opacity));
            }
          };
          walk(l, 1);
          out[l.getAttribute("data-mdm-line")] = { h: Math.round(l.getBoundingClientRect().height * 10) / 10, runs, text: l.textContent };
        });
        return out;
      });
    };
    const line24 = text.split("\n")[23];
    const kbdAt = line24.indexOf("{{< kbd") + 4;
    const metaAt = line24.indexOf("{{< meta") + 4;
    // Off the caret's line: a page break opened by a caret on the comment
    // over it and one by a caret on the opener of its div, that div's
    // closer, the fences of a div and of a callout a caret is inside, the
    // shortcode alone and the one inside a line, and a raw TeX block's
    // lines under its first.
    const off = await look([3, 10, 15, 19, 32]);
    const comment = off["3"];
    assert.equal(comment.runs.length, 1, "the comment in one run: " + JSON.stringify(comment.runs));
    const like = comment.runs[0].look;
    assert.match(like, / @1$/, "the comment not faded");
    const asComment = (got, n, where) => {
      assert.ok(got[n], "line " + n + " shown " + where);
      assert.ok(got[n].runs.length > 0, "line " + n + " has code: " + got[n].text);
      for (const r of got[n].runs) assert.equal(r.look, like, "line " + n + " (" + got[n].text + "), " + JSON.stringify(r.text) + ", " + where + ": as the comment");
    };
    for (const n of ["4", "11", "12", "14", "16", "18", "20", "22", "33", "34"]) asComment(off, n, "off the caret");
    asComment(off, "24", "off the caret, the kbd");
    // On it: the same lines, the page break of a paragraph's gap, and the
    // kinds that show only with a caret on them.
    const on = await look([4, 7, 11, 14, 18, 22, [24, kbdAt], [24, metaAt], 26, 28, 30, 32, [36, 13], [38, 18]]);
    const on2 = await look([12, 16, 20]);
    for (const n of ["12", "16", "20"]) on[n] = on2[n];
    for (const n of ["4", "7", "11", "12", "14", "16", "18", "20", "22", "24", "26", "28", "30", "32", "36", "38"]) asComment(on, n, "on the caret");
    assert.ok(on["24"].runs.some((r) => r.text.includes("meta")), "the meta under the caret: " + JSON.stringify(on["24"].runs));
    assert.ok(on["38"].runs.map((r) => r.text).join("").includes("{#fig-a}"), "the attribute block of the picture: " + JSON.stringify(on["38"].runs));
    for (const n of ["4", "11", "12", "14", "16", "18", "20", "22"]) {
      assert.equal(on[n].h, off[n].h, "line " + n + ": the row as high on the caret's line as off it");
    }
    assert.equal(await p.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// An empty div with a blank line inside is room for its text, drawn as a
// div with text in it is (the owner, 2026-11-26: "la línea 2 debería
// aparecer en el editor con la barra vertical pintada, lista para que el
// usuario ponga el cursor ahí y empiece a textear algo que se va a
// centrar"): the blank row with the div's bar beside it, the row's height
// (the insets of the ends took it to 4px of 13), a click on it the caret
// there and the code back, what is typed there centred, and the code away
// again with the caret.
test("an empty div with a blank line inside keeps the line with the div's bar the row's height; a click there puts the caret in it with the code back, and what is typed is centred", { skip }, async () => {
  const h = await open({ text: "Above.\n\n::: {.text-center}\n\n:::\n\nBelow.\n", scores: 0, height: 700 });
  const p = h.page;
  try {
    await reading(p);
    const room = () =>
      p.evaluate(() => {
        const l = document.querySelector('#app .cm-content > .cm-line[data-mdm-line="4"]');
        const b = l.getBoundingClientRect();
        const bar = getComputedStyle(l, "::after");
        return {
          x: b.left + 40,
          y: b.top + b.height / 2,
          h: b.height,
          bar: bar.content === "none" || bar.content === "normal" ? null : b.height - parseFloat(bar.top) - parseFloat(bar.bottom),
          side: getComputedStyle(l).textAlign,
          text: l.textContent,
        };
      });
    let s = await state(p);
    assert.deepEqual(s.rows, [1, 2, 4, 6, 7, 8], "the room kept, the code out of sight");
    assert.equal(s.dots, 0, "no dots: nothing out of sight but the div's code");
    let r = await room();
    assert.ok(r.bar !== null && Math.abs(r.bar - r.h) < 0.5, "the bar the row's height: " + JSON.stringify(r));
    await p.mouse.click(r.x, r.y);
    await pause(300);
    s = await state(p);
    assert.deepEqual(s.caret, [4, 0]);
    assert.deepEqual(s.rows, [1, 2, 3, 4, 5, 6, 7, 8], "the code back with the caret");
    // At the left of the column on the blank row, and at the side the div
    // names with the first letter typed (the owner, 2026-11-26: "déjalo como
    // está a la izquierda y que luego al escribir salte al centro").
    const caretLeft = await p.evaluate(() => {
      const c = document.querySelector("#app .cm-cursor").getBoundingClientRect();
      const col = document.querySelector("#app .cm-content").getBoundingClientRect();
      return c.left - col.left;
    });
    assert.ok(caretLeft < 30, "the caret at the left of the blank row: " + caretLeft);
    await p.keyboard.type("A title");
    await pause(300);
    r = await room();
    assert.equal(r.text, "A title");
    assert.equal(r.side, "center", "what is typed there centred");
    const above = await rowBox(p, "Above.");
    await p.mouse.click(above.left + 4, above.y);
    await pause(300);
    s = await state(p);
    assert.deepEqual(s.rows, [1, 2, 4, 6, 7, 8], "the code away with the caret");
    r = await room();
    assert.ok(r.bar !== null, "the bar beside the title");
    assert.equal(s.check, null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// ArrowUp from the text under an empty div lands on the blank line under
// it, a row of its own, which opens nothing (the owner, 2026-11-26 and
// 2026-11-27); ArrowUp again lands on its closer and shows the div's code
// with it, which a run opened from a blank line it took once left out
// (found 2026-11-26).
test("ArrowUp from the text under an empty div lands on the blank row under it, and again opens it with its code", { skip }, async () => {
  const h = await open({ text: "Above.\n\n::: {.text-center}\n:::\n\nBelow.\n", scores: 0, height: 700 });
  const p = h.page;
  try {
    await reading(p);
    const below = await rowBox(p, "Below.");
    await p.mouse.click(below.left + 4, below.y);
    await pause(250);
    await p.keyboard.press("ArrowUp");
    await pause(300);
    let s = await state(p);
    assert.deepEqual(s.caret, [5, 0]);
    assert.deepEqual(s.rows, [1, 2, 5, 6, 7], "the blank rows, nothing more");
    assert.equal(s.dots, 1);
    assert.equal(s.check, null);
    await p.keyboard.press("ArrowUp");
    await pause(300);
    s = await state(p);
    assert.deepEqual(s.caret, [4, 0]);
    assert.deepEqual(s.rows, [1, 2, 3, 4, 5, 6, 7], "the div's two lines shown");
    assert.deepEqual(s.texts.slice(2, 4), ["::: {.text-center}", ":::"]);
    assert.equal(s.dots, 0);
    assert.equal(s.check, null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// A run's look hangs on the blocks beside it (a row between two, a seam at
// an end) and a caret in one piece opens all of it, so a rebuild of a few
// blocks has to take the run and its neighbours together (wholeBlocks, the
// groups of quietCode): checked against a rebuild of the whole document at
// every step.
test("the rebuild of a few blocks gives what a rebuild of the whole document gives, as code that draws nothing is typed, opened, joined and taken away", { skip }, async () => {
  const text = "One.\n\nTwo.\n\nThree.\n\nFour.\n";
  const h = await open({ text, scores: 0, height: 700 });
  const p = h.page;
  try {
    const check = async (what) => {
      await pause(120);
      const c = await p.evaluate(() => window.__mdm.checkDecorations());
      assert.equal(c, null, what + ": " + c);
    };
    const put = async (pos) => {
      await p.evaluate((pos) => {
        const v = window.__mdm.view;
        v.focus();
        v.dispatch({ selection: { anchor: pos } });
      }, pos);
    };
    // A comment typed letter by letter on the blank line under One.
    await put(text.indexOf("\n\nTwo") + 1);
    await p.keyboard.press("Enter");
    await p.keyboard.press("Enter");
    for (const ch of "<!-- typed -->") {
      await p.keyboard.type(ch);
      await check("typing " + ch);
    }
    // Out of it, and into Three., and back up into it.
    await put((await p.evaluate(() => window.__mdm.view.state.doc.toString())).indexOf("Three"));
    await check("the caret in Three.");
    await p.keyboard.press("ArrowUp");
    await p.keyboard.press("ArrowUp");
    await check("ArrowUp towards it");
    await p.keyboard.press("ArrowUp");
    await check("ArrowUp into it");
    // Two. taken away: the comment and an empty div next to each other.
    let doc = await p.evaluate(() => window.__mdm.view.state.doc.toString());
    await p.evaluate((d) => {
      const v = window.__mdm.view;
      const at = d.indexOf("Two.");
      v.dispatch({ changes: { from: at, to: at + 4, insert: "::: {.x}\n:::" } });
    }, doc);
    await check("Two. made an empty div");
    await put(0);
    await check("the caret back in One.");
    // The paragraph under the run taken away, then put back by Ctrl+Z.
    doc = await p.evaluate(() => window.__mdm.view.state.doc.toString());
    await p.evaluate((d) => {
      const v = window.__mdm.view;
      const at = d.indexOf("Three.");
      v.dispatch({ changes: { from: at, to: at + 8 } });
    }, doc);
    await check("Three. taken away");
    await p.keyboard.down("Control");
    await p.keyboard.press("z");
    await p.keyboard.up("Control");
    await check("Ctrl+Z");
    // A page break typed into the middle of Four.'s paragraph.
    doc = await p.evaluate(() => window.__mdm.view.state.doc.toString());
    await put(doc.indexOf("Four.") + 5);
    for (const ch of "\n{{< pagebreak >}}\nmore") {
      if (ch === "\n") await p.keyboard.press("Enter");
      else await p.keyboard.type(ch);
    }
    await check("a page break typed into Four.");
    await put(0);
    await check("out of it");
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// Every run of a document of paragraphs and definitions touches the next
// paragraph, and rebuilt with the blocks either side, run after run took the
// whole document at every keystroke (the second reading of 2026-11-26: 18 ms
// a key against 6, all of them whole rebuilds).
test("typing beside code that draws nothing rebuilds a few blocks and not the document", { skip }, async () => {
  let text = "";
  for (let i = 1; i <= 200; i++) text += "Paragraph " + i + " of some words.\n\n" + (i % 2 ? "[r" + i + "]: https://example.org/" + i : "<!-- note " + i + " -->") + "\n\n";
  const h = await open({ text, scores: 0, height: 700 });
  const p = h.page;
  try {
    await p.evaluate(() => {
      const v = window.__mdm.view;
      window.__mdm.CM.ensureSyntaxTree(v.state, v.state.doc.length, 10000);
      v.focus();
      v.dispatch({ selection: { anchor: v.state.doc.line(201).from + 3 }, scrollIntoView: true });
    });
    await pause(300);
    const before = await p.evaluate(() => Object.assign({}, window.__mdm.rebuilds));
    for (const ch of "typed") await p.keyboard.type(ch);
    await pause(200);
    const after = await p.evaluate(() => Object.assign({}, window.__mdm.rebuilds));
    assert.equal(after.whole, before.whole, "no whole rebuild");
    assert.ok(after.part >= before.part + 5, "a part rebuild a key");
    assert.equal(await p.evaluate(() => window.__mdm.checkDecorations()), null);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// A long document is parsed a part at a time: the first tree of one stopped
// on a comment, and a run that ran to the end of its container then took
// the 7,809 lines after it, which were text not yet read (the second
// reading of 2026-11-26). A run is its pieces and the blank lines next to
// them.
test("a long document whose first parse stops inside a run of code loses nothing after it", { skip }, async () => {
  let text = "";
  for (let i = 1; text.length < 90000; i++) text += "Paragraph number " + i + " with some words to make it a little longer than usual.\n\n";
  for (let k = 1; text.length < 120000; k++) text += "<!-- note " + k + " -->\n\n";
  for (let t = 1; text.length < 300000; t++) text += "Tail paragraph " + t + " with words enough to fill a row of the editor at least.\n\n";
  const h = await open({ text, scores: 0, height: 900 });
  try {
    const hidden = await h.page.evaluate(() => {
      const v = window.__mdm.view;
      const st = v.state;
      const sets = st.facet(window.__mdm.CM.EditorView.decorations).map((d) => (typeof d === "function" ? d(v) : d));
      let tail = 0;
      sets.forEach((set) => {
        for (const it = set.iter(); it.value; it.next()) {
          if (!it.value.spec || !it.value.spec.block || it.to <= it.from) continue;
          if (st.doc.sliceString(it.from, it.to).indexOf("Tail paragraph") >= 0) tail++;
        }
      });
      return { tail, parsed: window.__mdm.CM.syntaxTree(st).length < st.doc.length };
    });
    assert.ok(hidden.parsed, "the first tree stops short of the end, which is the case this is about");
    assert.equal(hidden.tail, 0, "no prose under a cover");
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});

// ---- Show code (mdm.code) ----
//
// The owner, 2026-11-30, over a picture of the rail with four signs down it:
// "Hay que hacer un botón para que muestre todos los codes del documento y
// desaparezcan todos estos íconos de la derecha". The Show code row of the
// Page menu writes mdm.code for every document, as the YAML header row writes
// mdm.frontMatter: shown, every code the editor puts out of sight is in
// sight, drawn as a caret on it draws it, with no sign in the margin, and the
// `:::` of a div that holds text with no bar beside it, whether anybody is in
// the document or not and as text is typed. The rows of each are read
// against the same code opened by a caret with the switch off, so that the
// two cannot part.

// Each row as a reader sees it: its text, its height, its classes, and the
// face, size, ink and fade of what it holds. Not the class that says a card
// holds the main caret, which no card the switch opens does.
function looks(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).map((l) => {
      const spans = Array.from(l.querySelectorAll("span")).map((s) => {
        const c = getComputedStyle(s);
        return [s.className.replace(/\s*mdm-chrome--active\b/, ""), s.textContent, c.fontFamily, c.fontSize, c.color, c.opacity].join("|");
      });
      return [l.textContent, Math.round(l.getBoundingClientRect().height * 10) / 10, l.className].concat(spans).join(" / ");
    })
  );
}

const bars = (page) => page.evaluate(() => document.querySelectorAll("#app .mdm-div-mark").length);

// A div that holds text has no sign: its `:::` go behind the bar beside its
// lines (text-centering), and come back with the rest.
const WITH_TEXT = { name: "a div that holds text", text: "Above.\n\n::: {.text-center}\nMiddle.\n:::\n\nBelow.\n", head: [3, 0], lines: [3, 5], div: true };

test("Show code shows every kind of code the editor puts out of sight as a caret on it shows it, with no sign in the margin, and the ::: of a div that holds text with no bar; with nobody in the document and as text is typed; unticked, all of it goes back", { skip }, async () => {
  for (const k of KINDS.concat([WITH_TEXT])) {
    const h = await open({ text: k.text, scores: 0, height: 700, seed: { settings: { code: "shown" } } });
    const p = h.page;
    try {
      await reading(p);
      let s = await state(p);
      assert.equal(s.inside, false, k.name + ": nobody in the document");
      assert.equal(s.dots, 0, k.name + ": no sign while every code shows");
      assert.equal(await bars(p), 0, k.name + ": no bar beside a div");
      if (k.inline) assert.ok(s.texts.includes(k.inline), k.name + ": its code in sight");
      else assert.ok(shown(s, k.lines), k.name + ": its lines in sight " + JSON.stringify(s.rows));
      assert.equal(s.check, null, k.name + ": shown, " + s.check);
      const on = await looks(p);

      // Unticked: the host's word puts it all away again.
      await postSettings(p, { code: "hidden" });
      await pause(300);
      s = await state(p);
      assert.equal(s.dots, k.div ? 0 : 1, k.name + ": the sign back");
      assert.equal(await bars(p), k.div ? 1 : 0, k.name + ": the bar back");
      if (k.inline) assert.ok(!s.texts.includes(k.inline), k.name + ": its code out of sight");
      else assert.ok(hidden(s, k.lines), k.name + ": its lines out of sight " + JSON.stringify(s.rows));
      assert.equal(s.check, null, k.name + ": put away, " + s.check);

      // A caret on it shows it as the switch did, row for row.
      await p.evaluate((at) => {
        const v = window.__mdm.view;
        v.focus();
        v.dispatch({ selection: { anchor: v.state.doc.line(at[0]).from + at[1] } });
      }, k.head);
      await pause(300);
      assert.deepEqual(await looks(p), on, k.name + ": the switch shows it as a caret on it does");

      // Ticked again, with text typed at the foot: a rebuild of a few blocks
      // gives what the whole gives, and nothing goes out of sight.
      await postSettings(p, { code: "shown" });
      await pause(300);
      await p.evaluate(() => {
        const v = window.__mdm.view;
        v.dispatch({ selection: { anchor: v.state.doc.length } });
      });
      await p.keyboard.type("More.");
      await pause(300);
      await reading(p);
      s = await state(p);
      assert.equal(s.dots, 0, k.name + ": typed, no sign");
      assert.equal(await bars(p), 0, k.name + ": typed, no bar");
      if (k.inline) assert.ok(s.texts.includes(k.inline), k.name + ": typed, its code in sight");
      else assert.ok(shown(s, k.lines), k.name + ": typed, its lines in sight " + JSON.stringify(s.rows));
      assert.equal(s.check, null, k.name + ": typed, " + s.check);
      assert.deepEqual(h.errors, [], k.name);
    } finally {
      await h.close();
    }
  }
});

// The row: after YAML header, the other row that keeps code in view, and
// greyed as that one is where there is nothing for it to show; its glyph
// the dots, the sign of a stretch of several kinds, since it shows them
// all, and its name the tip of every sign. The setting is the host's to
// store (askSetting), and the rows come and go under the reader's eyes, so
// the line at the top of the pane holds as a change of zoom holds it: it
// was the 52nd paragraph and the 36th once the code over it showed.
test("the Show code row stands in the Page menu after YAML header with the dots, greyed where the document holds no such code; pressed it asks the host for mdm.code, and is ticked while that is shown; the line at the top of the pane holds as the code comes and goes", { skip }, async () => {
  let h = await open({ text: "Above.\n\nBelow.\n", scores: 0, height: 700 });
  try {
    const row = await barState(h.page, "mdm-code");
    assert.equal(row.under, "menu-page");
    assert.equal(row.name, "Show code");
    assert.equal(row.off, true, "greyed with no code to show");
    await pressBar(h.page, "mdm-code");
    await pause(200);
    assert.deepEqual(await setSettingPosts(h.page), [], "a greyed row asks nothing");
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }

  // A document opens with the row live where it holds such code, before
  // any menu is opened.
  h = await open({ text: "Above.\n\n\\newpage\n\nBelow.\n", scores: 0, height: 700 });
  try {
    const p = h.page;
    let row = await barState(p, "mdm-code");
    assert.equal(row.off, false, "live in a document with code to show");
    assert.equal(row.on, false);
    const order = await p.evaluate(() => {
      const word = document.querySelector('#app .mdm-toolbar button[data-type="menu-page"]');
      return Array.from(word.parentNode.querySelectorAll("button.mdm-menu__item[data-type]")).map((b) => b.getAttribute("data-type"));
    });
    assert.equal(order[order.indexOf("mdm-front-matter") + 1], "mdm-code", "after YAML header: " + order.join(", "));
    const dots = await p.evaluate(() => document.querySelector("#app .mdm-quiet__dots svg").outerHTML);
    assert.equal(row.glyph, dots, "the sign's own dots");
    await pressBar(p, "mdm-code");
    await pause(200);
    assert.deepEqual((await setSettingPosts(p)).map((m) => [m.key, m.value]), [["code", "shown"]]);
    await postSettings(p, { code: "shown" });
    await pause(300);
    row = await barState(p, "mdm-code");
    assert.equal(row.on, true, "ticked while shown");
    await pressBar(p, "mdm-code");
    await pause(200);
    assert.deepEqual((await setSettingPosts(p)).map((m) => [m.key, m.value]), [["code", "shown"], ["code", "hidden"]]);
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }

  // Live as well where the only such code is the `:::` of a div that holds
  // text, which has no sign, or a piece inside a line.
  for (const text of ["::: {.text-center}\nMiddle.\n:::\n", "Above <!-- a note --> it.\n"]) {
    h = await open({ text, scores: 0, height: 700 });
    try {
      assert.equal((await barState(h.page, "mdm-code")).off, false, "live: " + JSON.stringify(text));
    } finally {
      await h.close();
    }
  }

  // And in a long document whose first parse stops short of its one
  // comment, at the foot: the row reads the tree parsed so far, and what is
  // not read yet may hold such code.
  let long = "";
  for (let i = 1; long.length < 300000; i++) long += "Paragraph number " + i + " with some words to make it a little longer than usual.\n\n";
  h = await open({ text: long + "<!-- the one note -->\n", scores: 0, height: 700 });
  try {
    const short = await h.page.evaluate(() => window.__mdm.CM.syntaxTree(window.__mdm.view.state).length < window.__mdm.view.state.doc.length);
    assert.ok(short, "the first tree stops short of the end, which is the case this is about");
    assert.equal((await barState(h.page, "mdm-code")).off, false, "live while the foot is not read yet");
  } finally {
    await h.close();
  }

  // The reader's place, scrolled past a stretch of every kind.
  const pieces = ["<!-- a note -->", "{{< pagebreak >}}", "::: {.text-center}\n:::", "[r]: https://example.org", "\\newpage"];
  const text = Array.from({ length: 80 }, (_, i) => "Paragraph " + (i + 1) + " with a few words in it.\n\n" + pieces[i % pieces.length] + "\n").join("\n");
  h = await open({ text, scores: 0, height: 700 });
  try {
    const p = h.page;
    const top = () =>
      p.evaluate(() => {
        const box = window.__mdm.view.scrollDOM.getBoundingClientRect();
        const l = Array.from(document.querySelectorAll("#app .cm-content > .cm-line")).find(
          (x) => x.getBoundingClientRect().top >= box.top && x.textContent.startsWith("Paragraph")
        );
        return [l.textContent, Math.round(l.getBoundingClientRect().top - box.top)];
      });
    await reading(p);
    await p.evaluate(() => (window.__mdm.view.scrollDOM.scrollTop = 3000));
    await pause(400);
    const before = await top();
    await postSettings(p, { code: "shown" });
    await pause(500);
    assert.deepEqual(await top(), before, "the line at the top as the code comes");
    assert.equal(await p.evaluate(() => document.querySelectorAll("#app .mdm-quiet__dots").length), 0);
    await postSettings(p, { code: "hidden" });
    await pause(500);
    assert.deepEqual(await top(), before, "and as it goes");
    assert.deepEqual(h.errors, []);
  } finally {
    await h.close();
  }
});
