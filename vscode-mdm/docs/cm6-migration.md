# Moving the MDM editor to CodeMirror 6

Status: implemented (2026-08-20) and merged into `main`, tagged
`v0.2.0-cm6-editor` (2026-08-24). The twenty
decisions below lean towards Obsidian's live preview and towards what the
MDM editor already did; each says what was chosen, and each is open to
revision. Everything under "Measured" was observed on 2026-08-20 on this
machine (Chrome 151 headless via puppeteer-core, VS Code 1.133.0), not taken
from documentation.

## Why

Two requests that Vditor cannot meet: several carets at once inside the
visual editor (Alt+click mandatory, Ctrl+D too, column selection), and
delimiters (`$$`, backticks) editable as ordinary characters, with the block
rendering as soon as its source compiles. Vditor emulates nothing of the
first (one DOM `Range` in Chromium, one `addRange` in its bundle) and lute
re-derives the delimiters from block structure on every keystroke, so a
"broken fence" state cannot exist while lute serialises. A CM6 document
whose text is the file text gives both directly.

## Measured

A throwaway spike, not kept in the tree (an entry module, a harness page and
two probe scripts), CM6 6.0.2 (`@codemirror/view` 6.43.9, `state`
6.7.1, `lang-markdown` 6.5.2, `search` 6.7.1, `@lezer/markdown` 1.7.2), KaTeX
0.18.4, bundled with esbuild 0.28.2 into one IIFE:

- Bundle: 801 KB minified, 1.7 MB unminified. Loads and injects its
  `<style>` elements under a CSP identical to the webview's (`style-src
  'unsafe-inline'`), so no change to `extension.js` CSP is needed.
- Ctrl+D (`selectNextOccurrence` from `searchKeymap`) on a selected word
  gives three ranges; typing writes into all three.
- Alt+click adds carets once `EditorView.clickAddsSelectionRange.of(e =>
  e.altKey && !e.shiftKey)` is set. CM6's default is Ctrl+click on Linux
  (`addsSelectionRange` in `@codemirror/view` falls back to `ctrlKey`),
  which also works. Three carets, `.cm-cursor` × 3 in the DOM, typing writes
  into all three, Escape collapses to one, Ctrl+Z undoes the three inserts
  at once.
- Shift+Alt+drag gives a column selection once `rectangularSelection({
  eventFilter: e => e.altKey && e.shiftKey })` is set (CM6 default is
  Alt+drag); three ranges, typing writes into all three lines.
- A `StateField` of `Decoration.replace` widgets over `$$…$$`, revealing the
  source when any selection range touches the block or KaTeX throws:
  renders on load; clicking the widget puts the caret inside and shows the
  source; typing `\frac{` and leaving keeps the source (compile error);
  finishing `\frac{1}{2}` and leaving renders; deleting one `$` of the
  closing pair leaves `$$E = …$` as plain text and nothing regenerates it;
  retyping the `$` renders again; with two carets, one inside the block and
  one in prose, typing writes in both and only the touched block reveals.
- `@lezer/markdown` has no math or front matter nodes. Both need a
  `MarkdownConfig` extension (`defineNodes` + `parseInline`/`parseBlock`).
- VS Code: the `mdm.editor` custom editor and the native text editor can be
  open at once on the same `.mdm` (same group or beside), sharing one
  `TextDocument`. Not needed for this design, but it means a "open as text"
  escape hatch is cheap to keep alongside.

Answered since, by use inside a real VS Code window: Ctrl+D, Alt+click and
Ctrl+Alt+Up/Down do reach the webview (the iframe sees the keydown first and
VS Code's own bindings for those keys are gated on `editorTextFocus`). What
the real window added was around the edges: a held Alt read by the workbench
as a menu-bar tap, and the workbench replaying its `undo` into the page as
`execCommand("undo")`; both are handled and recorded in `tests/README.md`
(the parity rounds).

## Prior art (surveyed 2026-08-20)

CM6 live-preview implementations that reveal source where the caret is:
Zettlr (GPL-3.0, KaTeX widgets, all selection ranges reveal), ixora
(Apache-2.0, hides inline marks, all ranges), codemirror-live-markdown (MIT,
all ranges, math only inside backticks/fences), atomic-editor (MIT,
whole-line reveal), codemirror-rich-markdoc (MIT, primary range only), Joplin
core (AGPL, primary range only, no math widget). Obsidian is closed; its
docs confirm CM6 and per-token reveal; its tables are a widget that no longer
reveals source. Licences matter: Zettlr and Joplin are read for ideas only,
nothing is copied from them. ink-mde's KaTeX grammar (MIT) is the closest
MIT reference for the Lezer math extension.

CM6 facts that shape the design (from codemirror.net docs and Marijn's
answers, consistent with the spike): decorations that change vertical
layout (block widgets, replaced line breaks) must come from a `StateField`,
not a `ViewPlugin`; `atomicRanges` makes Backspace swallow a whole hidden
range, so hidden marks are revealed near the caret instead; vertical caret
motion does not enter a block replace widget by default, so Up/Down into a
block need a small command of their own.

## Architecture

One `EditorView` over the markdown text of the document (minus the front
matter when `mdm.frontMatter` is `hidden`, exactly as today). The document
text is the file text: `transforms.js` keeps only the front-matter splice,
the `mdm-abc` token and the fence scanner go away because their two reasons
(lute truncating info strings, Vditor rendering `abc` itself) no longer
exist. The `update`/`edit`/`ready`/`setSetting`/`export`/`settings`/`palette`
protocol with `extension.js` stays as is.

Rendering is decorations over the Lezer syntax tree:

- Block widgets (`StateField`, `Decoration.replace({block: true})`): display
  math, fenced code, ABC scores (SVG + player inside the widget), tables
  (later, see D5), images. Revealed (widget removed, source shown, styled
  as a source card) when a selection range touches the block or when the
  block does not compile (math: KaTeX throws; ABC: abcjs reports errors;
  code: never, it always renders).
- Inline replace widgets: inline math, images in a line.
- Hidden marks (`Decoration.replace({})` on `EmphasisMark`, `CodeMark`,
  `HeaderMark`, `LinkMark`, `QuoteMark` ...), revealed per node when a
  selection range touches the node.
- Line decorations for headings, blockquotes, list items, callout bodies,
  front matter.
- Pandoc callouts: a `parseBlock` extension for `::: {.note}` fences, or a
  line scan; the current `decorateCallouts` semantics (fence line shown
  only where the caret is) map directly to decorations.

Reveal rule, one function used everywhere: `touched(from, to) =
state.selection.ranges.some(r => r.from <= to && r.to >= from)`. All ranges,
not `selection.main`, so every caret reveals what it is editing; this is
what Zettlr and ixora do and what the spike verified.

Vendoring and build: the runtime of `vscode-mdm/` stays plain JS without a
bundler. CM6 + KaTeX + the Lezer extensions we write are built once by an
esbuild script into a single committed file
`vscode-mdm/media/vendor/cm6/cm6.bundle.js` (plus `katex.min.css` and its
fonts), exposing `window.CM`. The script, its `package.json` and lockfile
live in `vscode-mdm/vendor-src/` (or `tools/`); rebuilding needs network
once, the editor never does. `main.js` keeps being an IIFE loaded as a
plain `<script>`, so the test harness and `getHtml` change only the vendor
lines. Vditor's 24 MB directory is removed at the end (its KaTeX 0.16 and
highlight.js are replaced; abcjs 5.10.3 inside it is no longer needed
because abcjs 6 is already vendored for the player and can render too).

Since 2026-12-05 the same script also builds the export's `katex.min.js` in both render trees, from the same KaTeX with the one change D24 describes, and copies KaTeX's stylesheet and fonts beside it.

Multicursor: `EditorState.allowMultipleSelections`, `drawSelection`,
`rectangularSelection`, `crosshairCursor`, `searchKeymap` (Ctrl+D,
Ctrl+Shift+L), `defaultKeymap` (Ctrl+Alt+Up/Down add carets, Escape
collapses). The add-caret modifier mirrors VS Code's
`editor.multiCursorModifier` (read in `extension.js`, sent with settings),
so Alt+click or Ctrl+click follows what the user already uses in text
editors.

What carries over from `main.js` (inventory of 2026-08-20): 1,816 of 2,957
lines portable with DOM re-targeting
(audio player 1,051, theme/palette/settings/toolbar data, score fitting,
copy); 488 rewritten against CM6 (sync, block identity for the player,
callouts, toolbar shape, init and message handler); 653 removed (block
edges, YAML card graft, cut guard, click-to-edit, Vditor-specific
stopPropagation lists). `style.css`: ~500 LOC carry over, ~120 re-scope,
~130 go. Tests: 59 of 72 webview tests keep their intent and are
re-targeted, 13 assert Vditor internals and are dropped; new tests cover
multicursor, reveal, compile-gated rendering and literal delimiter editing.

## Decisions, as taken

D1. Caret inside a block that compiles: **(b)** for display maths, code
  and scores, the source on its card with the render under it as a live
  preview (the score keeps its player under the ABC); **(a)** for inline
  maths and inline marks, source only. A block that does not compile shows
  its source with a red edge while untouched and KaTeX's message under the
  source while touched; the moment it compiles it renders.

D2. Reveal granularity in prose: **per node**. The `**` of one bold span
  show when the caret is in that span, the `#` of a heading when the caret
  is on that line, the `>` of a quote line by line, a callout's fence line
  when the caret is on it.

D3. Code highlighting: **CodeMirror language packages**, highlight.js gone.
  Full parsers for Python, JavaScript/TypeScript/JSX, JSON, YAML, HTML,
  CSS, C++; stream modes for R, Julia, shell, LaTeX, Lua, Ruby, Octave,
  Haskell, C, Java, C#, SQL, TOML, XML, diff (`vendor-src/src/languages.js`).
  The ten `--mdm-syn-*` slots of the palette are spent through one
  HighlightStyle.

D4. Toolbar: **the MDM buttons plus bold, italic, inline code, link,
  heading cycle, bulleted and numbered lists**; export, undo and redo lead.
  Outline, insert-before/after and the table button are gone. A code block
  button joined inline code on 2026-09-19, at the owner's request, its
  glyph the owner's pick of design-code-block.html (B, the chevrons
  between two rules).

  Revisited later: almost none of the shape above survives. The outline
  leads the bar again and export follows it; the heading cycle is a menu of
  Paragraph and the six levels (D19); the table came back inside a group of
  Insert buttons, with the music symbols, the equation, the equation block,
  the picture, the footnote and the rule; strikethrough, superscript, subscript, small
  caps and the highlight joined the word marks, and the task list and the
  quote the blocks. The bar stands in two rows since it grew that far: what
  a reader writes above, what the document is set in below.

  Revisited again on 2026-10-13, on the branch of the score mode: the bar is one row. The outline leads it still, and what were the text's thirty buttons are six words, each over a menu (Edit, Format, Paragraph, Insert, Page, Export): the owner's pick of variant A of design-toolbar.html, and of it the six words alone. A row of a menu names its key at its far edge, which is what the pick was for, the keys having had nowhere to show but a tip and the commands with a key and no button nowhere at all. The buttons of the music stand at the far end of the row as they stood, until the music has a corner of its own (he liked the side panel of variant D for it). It undoes the Insert buttons spelled out and the bar in two rows, both asked for on 2026-09-19; the sheet said so and the pick was made over it.

  And the same day, the music's corner: a seventh word, Score, beside Page where the owner asked for it (the sheet drew it apart at the far end), over the rows variant A drew and without the three it marked as not existing yet (a metronome, a check of the bars, a fill of one with rests); the music symbols a row of Insert, as the sheet had them; and the side panel of variant D for whoever wants the keys of the score mode in sight, asked for by a row of that menu and kept as a setting (mdm.scorePanel), the twin of the outline down the other edge. What the mode's keys do is written once (scoreRoster in main.js) and read by the menu and by the panel, and a row that names one key runs what the key runs, so neither can say what the other does not. Four other ways of having the panel were drawn and left: design/design-score-panel.html.

  And that evening, once he had tried it: the panel is up only while it is asked for and the mode is on, the row ticked by the asking alone, so that out of the mode it says what the mode will bring (kept up out of the mode, all the panel had to give was its switch). It is the first way and the second of that sheet in one. The row is Side panel, and the rows of the mode's keys took his names: left and right for where a thing goes, a slash between the two halves of a pair of keys, no article. Play/pause wears the triangle and the two bars together. Where the rows that only show keys should stand, so that they are not read as buttons that do nothing, is open: design/design-score-key-help.html.

  And the day after, 2026-10-14, that question answered for the panel: it has two faces, chosen by two words under its switch, Buttons and Keys, the owner's pick of the fifth way of that sheet as he asked for it again (design/design-score-key-help-E.html, E1, with the seven keys of the figures in one line). Buttons is the pad and the rows that are commands, and no legend. Keys is every key of the mode, on lines written as the rows are written, the name first and the key at the far edge, which is what he asked of that drawing ("en buttons aparece text y shortcut al lado, y en keys shortcut y luego texto y además el shortcut diferente"); in the ink of a row, every line being one to read, and with nothing to press. The keys that had no row anywhere have their line there. The face is a setting (mdm.scorePanelFace), so the panel comes back on the face it was left on. The two faces are laid out at once and the one out of sight has no height, so the panel is as wide as the wider; and while either face is taller than the pane the panel is wider by the room of a scroll bar on both (fitScorePanelWidth), the bar's on the face that scrolls and the rows' on the other, since in a real window the Keys face, taller than the pane, scrolled where the Buttons face did not, and its bar took 10px more off the editor as the face changed. Not a gutter kept on both faces, which was the second build and left a bare strip down the right of the face that does not scroll, the strip the menus had been rid of. The lists of the Score menu keep their legends: that half of the question is still open. The same afternoon, on trying it: the panel comes with the mode unless the Side panel row is unticked (mdm.scorePanel defaults to shown, where it had been hidden since the panel was made), and the two sides of a note put in beside the cursor are one line, Note to the left/right with Ctrl/Alt+0…7, as his names write a pair of halves; its twin, Rest to the left/right, went the same way in the same pass. The next morning, 2026-10-15, his picks off the sheet that put the rest of it to him (design/design-score-panel-rest.html): the panel has the Side panel switch at its head beside the mode's, both as buttons of the bar, lit while on, with their glyph alone and their name in the bar's tip, which opens inward from the panel's edge (variant 2, with the asymmetry he asked to be put right: the names kept on both was built first, and on seeing it he chose the other way, "solo con los iconos", the name on hover), and the menu's row wears the same glyph; and the two rests wear abcjs's own outlines, the quarter rest for Rest and the eighth rest for Rest of given length, where the half rest on its line had read as a hat; and Note to the left/right runs from 1, Ctrl or Alt with 0 putting in a rest and no note, which he caught.

  And on 2026-11-16, a second row under the words: the row of favorites, the owner's picks from design-favorites.html. The outline leads it, leaving the words for it and going back to their head when the row is put away from Page (`mdm.favorites`, shown by default); then fourteen buttons that were the bar's before the words, the set the sheet called B (undo and redo, the levels, bold, italic and link, the three lists, equation, table, picture and the music symbols), and the font and the zoom as two glyphs more in the run, the A and the magnifier, with nothing set apart at the right end. Each button is the row of a menu it stands for, found by its name, so the row is a list of names, which is what a reader's own choice of them (a Settings button, put off by the owner) would keep. A pane too narrow for the row gathers whole groups into a » from the right, and the bar keeps its two rows. The face became a list for it, Font in Page, the A opening the same rows: a switch could not have been the A's and the list's at once, and a third face (design-text-faces.html) is a row more. On 2026-11-20, his next asks: the A moved to the head of the marks, left of the levels, and the magnifier says the zoom beside its glass (`reading` on the Page row, drawn by `favoriteButton`), the reading at the end of the words put away while the glass is in sight (`markZoomInRow`). And a greyed button keeps the pointer, so that its tip comes ("siempre debería salir cartel"): it was `pointer-events: none`, which :hover never matched; its glyph greys now, and a press does nothing (the button is disabled, or the score mode's guard in `toolbarButton`, which covers a button with a panel since). Then his picks from design/design-row-icons.html, the same day: the outline wears the panel it opens, a window with a column of lines down its left, the twin of the score's Side panel, where a stack of headings with dots had nearly the bulleted list's drawing; Undo and Redo a U-turn, where a thick ring read as reload and outweighed the row; and the magnifier a group of its own after Undo and Redo, where a narrow pane, which gathers the row from its right end, keeps it among the last. That evening the code block joined the lists, right of the task list, and the music symbols left the row for Insert alone, his asks.

D5. Tables: **(a)**, the source as a monospace grid, editable with
  multicursor; no widget. Revisited later: a table is drawn now, a block
  widget under its source lines like a score or a display equation, and the
  monospace grid is what a caret in it reveals. The cells are set with the
  marks and the maths they carry, the columns take the alignment the second
  row asks for, and a click lands on the cell it was on rather than at the
  head of the table.

D6. Gestures: **all of them**. Alt+click (or Ctrl+click, following VS
  Code's `editor.multiCursorModifier`, read by the host and sent with the
  settings, reconfigured live), Shift+Alt+drag column, Ctrl+D, Ctrl+Shift+L,
  Ctrl+Alt+Up/Down, Escape. Plus Ctrl+B/I/E for the inline marks, Ctrl+K
  for a link, Ctrl+Enter to leave a block, Up/Down walking into rendered
  blocks.

D7. Front matter shown: **literal YAML lines at the top, `---` visible and
  editable, on the card look it had**, highlighted through a mounted YAML
  parse. Hidden: the host strips header and the blank lines under it and
  splices them back from the file (`transforms.js`, now that and nothing
  else).

  Revised with the owner on 2026-10-03. The two states stay as they are
  above, and what moved is who chooses between them and what the hidden one
  draws. Hidden was a setting (`mdm.frontMatter`) that every open document
  followed, and it drew nothing, while the export read it to take the title
  block off the page. It is now the state of one editor, held by the host
  and stored nowhere: a document comes up with its header put away, and the
  editor draws in its place the title block the page opens with (the title,
  the subtitle, the names, the date), which a click opens into the YAML as a
  click opens a table into its rows, the drawn title staying under the card.
  A header that prints nothing draws nothing and is opened from the toolbar.
  The owner chose that last part from six proposals
  (`design/design-yaml-header.html`, A). Three things about it that are not
  obvious from the code:

  - The header put away stays out of the text, and is not a range of the
    text covered by a widget as a table's source is. In the text and
    invisible, Ctrl+A and Delete would take it out of the file without it
    ever having been seen, and a Backspace at the head of the body would
    delete it whole (an atomic range goes at once).
  - So it does not close by itself when the caret leaves it, which a table
    does: closing changes the text of the editor, and a header someone
    wants to read while writing stays. It closes by the button and by a
    click on the drawn title.
  - The export says nothing about the header any more. The filter still
    reads `mdm-front-matter` for a render from the command line.
  - One copy button, the owner's the day after: in the rail beside the
    drawn title under the pointer, as beside a table, and on the YAML's card
    for as long as the card is shown. A header that draws nothing has none
    until its card is open. It copies the header as written, fences and
    all, where a code block's copies the code without its fence: the
    fences are the header's own, and what a header is pasted into is
    another document.

  Revised again on 2026-10-04, on two things the owner said after seeing
  it. The setting came back, for the one kind of header that needs it: a
  header that draws nothing has no drawing to stand for it, and a reader may
  want its YAML kept in view, so `mdm.frontMatter` is the word on such a
  header (`shown` brings it up open), the YAML header row of the Page menu
  writes it when it is pressed in such a document, and every editor on such a header follows it.
  A header that draws a block is still this editor's alone and comes up
  drawn whatever the setting says, which is what was asked for it in the
  first place by someone whose setting said `shown`. The host tells the two
  apart with the reader the webview draws from (`titleLook`), and a header
  the hyphenation menu has just made stays put away either way. And the
  block draws all of what the page prints there, not the four parts it
  started with: the affiliations, the envelope and the ORCID mark, the day
  of modification and the DOI, the categories and the description, the
  abstract and the keywords, for which the header is read as the tree it is
  (`readHeader` in `mdm-crossref.js`) and a date in a pattern as dayjs
  reads it. What that reading does not reach is written where it is done.

  Revised a third time the same day, by the owner, on the header that draws
  a block. The second point above is undone: what a click on the drawn
  title opens now goes away when the carets leave it, on a click in the
  text, in the dead margin or on the bar, "exactly as the tables, the
  equations and the scores". The reader who wants the YAML to stay has the
  button, which shows it in place of the drawing, with no block under it,
  until it is pressed again: the same thing the setting does for a header
  that draws nothing. So the host holds two things, whether the source is
  in the text and whether it is there to stay (`pinned` on every update),
  and the webview, which has the carets, asks for the first kind to be
  opened and put away (`peek` on its `header` message). What follows from
  the header not being a range of the text, which the first point above
  keeps:

  - Putting it away is still a change of the editor's text, made by the
    host. It waits for the release of the button that took the caret out,
    as every other block's drawing does, or the text would move under a
    pointer still down and the click would come out as a selection.
  - The history holds what was written in the header after its lines have
    gone, with nowhere to put it: an undo wrote a word deleted in the title
    into the first line of the body (measured). Every step of the history
    now carries where it was made, and one whose place a change from
    outside has deleted is taken out unapplied (`historyStep` in
    `main.js`), which needed `invertedEffects` out of the bundle.
  - The lines going move everything under them, and CodeMirror does not
    hold the page through a change of the text: the line the reader is on
    is noted before the change and put back after it (`readerPlace`), and
    the block says how tall it is while it is not drawn, so that the top of
    the document is where the editor thinks it is.
  - It is entered with a click and not with the arrows: there is no line
    of the text above the first for a caret to go up into.

  Revised a fourth time on 2026-10-05, by the owner, on three of the
  points the round before had left to him. The setting is one for every
  header again, and the button writes it whatever the header draws:
  `shown` keeps the YAML of every header in view in place of the drawing,
  and which buttons keep their state by document is left for later. Under
  a YAML kept in view the block is drawn while a caret is in the header,
  so that a title typed there is seen as it is typed, as a table is seen
  under its rows, and goes when the carets leave. And no block is put away
  by scrolling: the press on the scrollbar's handle that took the carets
  out of an open table does nothing to any of them now, which is the first
  case of the rule he gave with it, that a table, an equation, a score and
  the title block behave the same unless he defines an exception
  (`CLAUDE.md`, "One behaviour for every drawn block"). What the setting
  does not get back is the export: the page opens with its block whatever
  the editor shows.

D8. Vendor build: **`vscode-mdm/vendor-src/`** (esbuild, lockfile, `npm run
  vendor`); the bundle, KaTeX's stylesheet and fonts are committed under
  `media/vendor/cm6/`, the runtime stays plain JS. Since 2026-12-05 the same build writes the export's `katex.min.js`, with KaTeX's stylesheet and fonts, into both render trees (D24).

D9. Migration: **in place on the branch**, Vditor removed, the suite
  rebuilt (`tests/webview-editing`, `-look`, `-player`).

The decisions below were taken on `feat/markdown-editor` (September 2026),
after a bench of 215 Markdown cases was run against the editor and each
finding verified on a minimal case. The mutations that pin them are in
`tests/README.md`.

D10. The drawing does not change under a pressed button. While a mouse
  button is down the render field neither rebuilds for the selection nor for
  the focus, only follows the text; the release rebuilds. Revealing a block
  at the press moved the text under the pointer, so a click into an unfocused
  document selected a range, three pixels of wobble selected a line, and a
  double click chose the wrong word.

D11. Enter, Backspace, Delete, Tab and Shift+Tab are the editor's own.
  `markdown({addKeymap: false})`: lang-markdown's keymap was installed twice,
  the second time at high precedence, and CodeMirror's newline takes
  whitespace with `\s`, which deleted no-break spaces. The editor's commands
  call lang-markdown's where those do what a Markdown editor does, and decide
  per range, so two carets are answered each on its own. Backspace after the
  `## ` of a heading takes the whole mark, as it does after a list marker;
  the bench had this as a change of D2's spirit to be made with the owner
  watching, and it was made as the plan had it, open to being taken back.

D12. A link is a link when its label is defined. `links.js` replaces
  Lezer's LinkEnd alone: a shortcut, collapsed or full reference is a link
  only if the document defines its label, the definitions read off the whole
  input once per parse. The language sits in a Compartment and is taken up
  again when the set of definitions changes, since a reused fragment is never
  reparsed and a definition typed at the bottom makes links at the top.
  Emoji shortcodes are out of the parser: the export has no such extension.

D13. Containers are a frame on the line, not a class. The walk gathers, per
  line, the levels it stands in (quotes and callouts a bar and 17 px each,
  list items 1.5em of hanging indent), and emits one gradient of bars and one
  inset; a block drawn instead of its source takes the frame on a wrapper.
  The marker of an item is a widget in the hanging gap, its number computed.
  The same measures are in the page's stylesheet.

D14. The dialect: where Pandoc has a switch, or the copy that is rendered
  can be normalized, the export follows the editor; where not, the editor
  follows Pandoc. `commonmark_x` was ruled out as the export's reader: it has
  no citations, inline notes, grid tables or raw TeX. So the copy is given
  its blank lines and margins (`withBreaks`, with a twin in the awk of
  `bin/mdm`, tested on the same cases), the reader gains
  `autolink_bare_uris`, and the editor's parser gains Pandoc's footnotes,
  citations, attributes, spans and raw TeX (`pandoc.js`, `footnote.js`).

D15. Smart punctuation is drawn, not written. Widgets over the ASCII while
  a line is untouched, the source back under the caret, and the glyphs taken
  into the string for what is drawn from a string (a cell, a caption, an
  outline row). The rules of the quotes are those of Pandoc's reader, read
  off pandoc 3.8.3 on the test texts and not supposed: a tree-aware matcher,
  since an emphasis, a link's text, a span and a note are each one inline to
  Pandoc and a pair does not close across their edge.

D16. Two writers of one document are reconciled, not raced. Updates carry
  the document's version and edits the version they were based on; the host
  does not write an edit based on a version an outside change has moved past,
  it sends the document back, and the webview maps what is unconfirmed over
  the host's change and sends again. What the host writes is kept out of the
  webview's undo history. A save waits for the edit held back. The host
  writes the stretch that changed, never the whole document, and tells the
  webview where an outside change was made, which the two texts alone cannot
  say when a line goes in among lines like it.

D17. The decorations are rebuilt in part. They are a function of each
  top-level block's own text and nodes, the carets that touch it, the count
  of lines the host keeps back and the link definitions; so the set is kept,
  mapped through the changes, and only the blocks are rebuilt that a caret
  left or entered, that a change fell in, or over which the two trees
  differ. The whole is rebuilt when the number of lines changes (drawn rules,
  tables and empty cards carry their line's number), when the hidden count
  changes, when a definition is in what changed or the language is taken up
  again, and when the stretch is over half the document. A decoration belongs
  to a region by where it starts: the marker of an item whose text starts on
  the next line ends on that next line. `window.__mdm.checkDecorations`
  compares the set on screen with a whole rebuild, and
  `tests/webview-scale.test.js` asks it after every step.

D18. Characters that draw nothing are named under the caret only. Not
  CodeMirror's highlightSpecialChars, which marks the reading state too: a
  soft hyphen put in a word on purpose would stand as a dot in the prose and
  the row would part from the page's.

D19. **The digit is the level, and a letter names the block that has none**
  (2026-09-19, the owner's call, after a day with none). The rule: a letter
  changes words inside a line (`Ctrl+B`, `Ctrl+I`, `Ctrl+E`, `Ctrl+K`), and
  the second modifier of the code block changes what a line is. The digit is
  the heading's level, `Ctrl+1` to `6`, with `Ctrl+0` for the paragraph
  (on `Ctrl+Shift` until 2026-10-03, see the foot of this decision); a
  letter names the block that has no level. What is bound at
  the end of the day is `Ctrl+Shift+C` for the code block and `Ctrl+Shift+T`
  for the task list: the bulleted and numbered lists and the quote held `U`,
  `O` and `Q` for a day and gave them back, for the reason at the foot of
  this decision. Strikethrough keeps none, as in Word and Obsidian. `Cmd+Option` on a Mac,
  as the code block already was: macOS takes `Cmd+Shift+3`, `4` and `5` for
  its screenshots and `Cmd+Shift+Q` logs the account out. Notion's row was
  the other candidate and is where the 0 comes from; it spends 4 to 7 on the
  blocks because its headings stop at 3, and the six levels of a .mdm want
  the whole row. The bullets are on U and not L because `Ctrl+Shift+L` is
  `selectSelectionMatches` in CodeMirror's own search keymap.

  The code block held Notion's `Ctrl+Shift+8` for a day and lost it the same
  day, at the owner's word, for the symmetry: with C there is no exception
  left, every digit is a level and every block without one is a letter. Not
  E, the letter of its inline twin, because `Ctrl+Shift+E` is Show Explorer
  and is wanted far more often than the external terminal C takes; it never
  shipped on the digit, so nothing had to be migrated. Its button moved with
  it, out of the marks and to the head of the blocks, so that inline code
  and the code block stand on either side of the toolbar's separator: the
  cut the separator makes is the cut between a mark on words inside a line
  and what makes the line a block, which is the cut the keys make too. Weighed and not taken that day: `Ctrl+1`..`6`
  (Typora's, which is go to editor group N; taken on 2026-10-03), a `Ctrl+M` prefix for
  everything (VS Code's own idiom, two strokes each), and the four classics
  alone. `Ctrl+Alt+<digit>` is out on any layout where AltGr is Ctrl+Alt: on
  the Spanish one `Ctrl+Alt+2` is the at sign, and brackets go the same way.

  **They are bound in the page's keymap, not as contributed commands**, and
  that is the whole mechanism. VS Code's webview host (its `pre/index.html`
  in 1.133.0) listens for keydown on the page's window in the bubble phase,
  does not look at `defaultPrevented`, and posts every key to the workbench
  as `did-keydown`, which is why `Ctrl+B` set bold and hid the Explorer at
  once. Each of these bindings carries CodeMirror's `stopPropagation`, so a
  key answered in the text never reaches that listener, and with the focus
  out of the text CodeMirror does not hear it and VS Code does. That is the
  owner's own proposal (a key is the editor's while the caret shows, VS
  Code's after a click in the dead margin) with nothing to keep in step: the
  command road would put the same rule in a `when` over a context key the
  page posts to the host, and a key pressed right after a click could be
  resolved against the old value. What that road still buys, if it is ever
  wanted: the commands in the Command Palette, and keys the reader can
  rebind. A second switch to disarm the whole set while a score is being
  edited (the Guitar Pro plan) is an `if` in the page here, and every one of
  these already leaves a score alone, since `setHeading` and the list
  commands skip the lines no mark belongs on.

  What the set takes from the workbench, read in 1.133.0's
  `workbench.desktop.main.js` and only while the caret is in the text: of
  the digits, `Ctrl+0` is Focus Side Bar, `Ctrl+1` Focus First Editor
  Group, and `Ctrl+2` to `8` go to that group (one loop, `primary: 2048 |
  o(e)`), `Ctrl+2` adding a second group where there is one; of the
  letters, `Ctrl+Shift+T` is Reopen Closed Editor and `Ctrl+Shift+C` opens
  an external terminal. While the digits were on `Ctrl+Shift` they took
  nothing: of `Ctrl+Shift+0` to `9` the workbench binds 1 (replace, inside
  the search view) and 5 (split, with the terminal focused), neither of
  which a .mdm can be in, and no built-in extension binds
  `ctrl+shift+<digit>`.

  The Paragraph row is back in the heading menu with the keys, after a day
  without it: at the keyboard there is no tick to read, so a hand that
  cannot see what level the line is needs one key that says paragraph
  whatever it was. The toggle a row and a key share (the level a line
  already is takes the heading off) is `applyHeading`, written once, and the
  name of a key is `shortcutLabel`, written once for the tip of a button and
  the right-hand column of a menu row.

  The highlight button that came after them (Pandoc's `[x]{.mark}`) takes
  no key: the letters that read as its own are spent or taken and the owner
  has not asked for one. An underline button stood beside it for a day,
  written the same way, and was taken off on the owner's call: a bracketed
  span leaks its class into any reader that is not Pandoc, and an underline
  is the typewriter's italic, which this editor does not need. The reading
  stayed (`.mdm-underline`), because the page underlines the span whether or
  not a button writes it. That also settles the one key either of them had a
  claim to: `Ctrl+U`, which Word, Docs and Notion spend on underline and
  CodeMirror's history keymap spends on `undoSelection`.

  The four that came in with the Insert menu take no key either: small
  caps, superscript, subscript and the menu itself. The pair has the one
  claim to a standard among them, and it is a divided one: Google Docs
  spends `Ctrl+.` and `Ctrl+,` on the two and Word spends `Ctrl+Shift+=`
  and `Ctrl+=`, both remembered and neither checked against a running copy,
  so nothing was spent on them. Neither do the seven of the Insert group: six
  stood in a menu for a day and are buttons of the first row since the bar
  went to two, and the music symbols joined them on 2026-09-23.

  U, O and Q lasted a day. The owner took them off on 2026-09-19, and the
  reason he gave is that `- `, `1. ` and `> ` are so little to type at the
  head of a line that the chord bought nothing; what raised it is that
  `Ctrl+Shift+U` opened a `U+` prompt on his own desktop instead of the
  bullets. What was read out of the running copies while deciding: fcitx5's
  `libunicode.so` carries `Control+Shift+U` as the default of its "Type
  unicode in Hex number", beside `Control+Alt+Shift+U` for the search by
  character name, and no override sits in `~/.config/fcitx5/conf/`; and VS
  Code 1.133.0 binds that chord to nothing on Linux (Toggle Output is
  `primary: 3123` with a `linux` override to the chord `Ctrl+K Ctrl+H`),
  binds nothing anywhere to `Ctrl+Shift+Q` (3119), and keeps `Ctrl+Shift+O`
  for Go to Symbol in Editor (3117). So the three go to VS Code from the
  text now like any chord the page does not bind, which is what the tests
  press them for, and their buttons name no key: a tip that names a key the
  editor no longer answers is a tip that lies.

  Still open: a key has not been pressed on the owner's own keyboard inside
  a real VS Code window. The harness presses the letters on the Spanish
  layout through CDP, and the digits on a French one, which is where it
  matters now that they carry no Shift (`Ctrl+2` arrives as an e with an
  accent there and not as a 2; CodeMirror falls back to the key's base
  name by keyCode, so the binding is the digit and not the character).

  **The digits on Ctrl alone (2026-10-03, the owner's call).** Two keys in
  place of three for the block gesture a writer makes most, asked for after
  the numbered sections. It was weighed on 2026-09-19 and left, because VS
  Code binds the chord (above), and it is taken now with that known. What
  makes it possible is the mechanism of this decision and the layers of
  D20, and the owner put it as three meanings of one chord: VS Code's while
  the document is nobody's, after a click in the dead margin; a heading's
  level while the caret is in the text; and, once the score navigation mode
  is in the editor, that mode's own while it holds the keyboard. Seen in a
  real VS Code 1.133.0 the same day, in a window off the owner's screen and
  pressed through CDP: with the caret in a paragraph `Ctrl+2`, `Ctrl+1`,
  `Ctrl+3` and `Ctrl+0` wrote `## `, `# `, `### ` and took them off, the
  window keeping its one editor group and the focus staying in the text
  (the side bar did not take it on `Ctrl+0`); after a click in the dead
  margin `Ctrl+2` left the line alone and VS Code opened its second group.
  What it costs: from the text there is no jumping to the group beside it
  with `Ctrl+2`, which now writes a heading there.
  Three things decided with it. The number pad is left out (`levelKey` in
  main.js): CodeMirror names a pad's digit as the row's, and VS Code tells
  them apart and resets its zoom on `Ctrl+Numpad0` (primary 2146), which a
  paragraph's key would have taken. A Mac keeps `Cmd+Option` and a digit:
  `Cmd` and a digit is VS Code's there too, and whether the page hears it
  before the menu does has not been tried on one. And the old chord is
  given back with no alias, the extension having three users: `Ctrl+Shift`
  and a digit goes to VS Code from the text like any key the page does not
  bind.

  **Q for the Quarto block (2026-12-17, the owner's call).** The code
  block's twin for a fenced div, `::: {}` over `:::`, takes the code
  block's chord with a Q: `Ctrl+Shift+Q`, `Cmd+Option+Q` on a Mac. Q is one
  of the three letters given back on 2026-09-19, for reasons that were the
  bullets' and the quote's (a mark too short to be worth a chord, and U the
  desktop's on Linux) and are not the Quarto block's. VS Code 1.151.0 binds
  neither chord (no keybinding of 3119 or 2607 in `workbench.desktop.main.js`,
  and none in the extensions installed on the owner's Mac). What stands
  beside it: `Ctrl+Q` and `Cmd+Q` quit VS Code on Linux and on a Mac
  (`workbench.action.quit`, primary 2095 on both), so a hand that misses
  the second modifier quits. Not tried in a real window on a Mac: whether
  the application menu answers `Cmd+Option+Q` after a click in the dead
  margin, where the page does not hear it (AppKit gives `Quit` an Option
  alternate, Quit and Keep Windows, in applications whose Quit item it
  recognises, which was not read for VS Code).

D20. **The keyboard works in layers** (2026-09-27, the owner's model). A key
  is answered by the innermost layer that is active and binds it, and falls
  outward through the layers that do not, out of the page to VS Code last.
  From the outside in: VS Code, whose webview host hears every key of the
  page (D19), so a layer that answers a key the workbench also binds stops
  it there and a key no layer stops is the workbench's; the text, while the
  caret shows, which is the page's keymap (`mdmKeymap` in main.js) and
  CodeMirror's own after it, with the bindings of the block the caret is
  in ahead of them (Home and End over a card) returning false anywhere else
  so the key falls through to the text's own; the player, while its bar
  holds the keyboard, where Space plays and pauses and the arrows and Home
  and End walk the progress bar, and a caret in the text keeps Space for
  the text, player open or not; a panel of the toolbar while it is open,
  which Escape closes. Being active is holding the focus, or being open,
  never where in the page the element sits: the player's bar hangs inside
  the text's own content, and a rule read off what an element hangs from
  took Space from every key typed. The layers still to come, the score's
  editing keys once its edit mode exists, go inside the text the way the
  card's bindings do, a keymap ahead of the text's whose commands decline
  outside the layer. Pinned in `webview-editing.test.js` (the formatting
  keys stop at the text and reach VS Code from anywhere else; Ctrl+H stops
  at the text) and `webview-player.test.js` (the bar takes the keyboard,
  the keys of the workbench leave the page with the bar focused, a caret
  keeps Space).

D21. **The score mode: a frozen text, and a layer of the keyboard over it**
  (2026-09-28, the owner's request: a button that freezes the editor and
  makes the staff navigable "como Guitar Pro", and turned off gives the
  editor back with the ABC brought up to date; for now only a click on a
  staff and a cursor walked sideways and up and down). A switch in the
  toolbar, Score navigation by the owner's name for it (2026-09-29;
  `mdm-score-navigation`, in a group of its own before the playhead's),
  makes the text neither editable nor writable (`frozen`, a Compartment
  over CodeMirror's `editable` and `readOnly`), draws every block as it
  reads (`somebodyInside` answers no one while the mode lasts), greys the
  buttons that write into the text (`.mdm-btn--edit`: every button that
  works on the selection, undo and redo, and the hyphenation menu, which
  writes a `lang:`), and puts a cursor on the scores. The cursor is a place
  of one voice (a note, a chord or a rest; not `x` nor `y`, which draw
  nothing) and a step of the staff; Left and Right walk the voice across
  bars and systems, Up and Down move a step, three ledger lines past the
  staff at most. The owner chose the step among three readings of Up and
  Down offered (the step, the system above or below, the staff of another
  voice): it is the tablature editor's string, the height a note would be
  written at, and it is kept as the cursor goes across while it is on the
  staff (between the outer lines or in the space just past either, where a
  note needs no ledger line). Off the staff the cursor goes across to the
  head of the next place nearest its height instead, the owner's rule of
  2026-09-29: kept, the height left the cursor walking a blank two ledger
  lines under the partials after their low C, and from a high c it would
  not come down to the octave beside it. Over the scores, and over every
  drawing of the frozen text, the pointer is the arrow and not the hand
  (the owner's call the same day); the rail keeps its hand.

  The layer is not where D20 said it would go. A keymap ahead of the
  text's only hears a key while the text holds the focus, and a text that
  cannot be edited cannot hold it (measured: `contenteditable="false"`, no
  tabindex, `view.focus()` leaves the focus on the body). So the layer is a
  listener on the window in the capture phase, ahead of the page and of
  VS Code's bubble listener (D19), active while the mode is on and its own
  holder has the focus (`takeScoreKeys`), or nothing has. The holder is
  what hands the page the keyboard at all: VS Code's webview is a frame,
  and the presses the mode prevents so that the frozen text takes no caret
  leave the focus wherever it was in the workbench. With the harness in a
  frame beside a field holding the focus, neither the button nor a click on
  a head gave the frame the focus, and the arrows went to the field
  (measured 2026-09-29, emulated and not in VS Code itself); that, and the
  blank above, are the two causes found for the owner's "sometimes it walks
  and sometimes it does not". So the holder is focused on entering and on
  every click on a score. It takes the four arrows,
  and stops Ctrl+Z and Ctrl+Y without doing anything with them yet: inside
  VS Code the workbench's own undo of the text model would come back
  through the host into the frozen text (inferred, as in D20's note on it).
  The player's bar keeps its arrows while it holds the focus, and a click
  on a score takes them back. The formatting keys need no switch to disarm
  them (D19's `if`): with no focus in the text CodeMirror does not hear
  them, and they go on to VS Code as from anywhere outside the text.

  What the mode changes in a score is staged (`stageScoreEdit`) and goes
  into the text when the mode is turned off, as one change and one step of
  the history (`commitScoreEdits`), written as the stretch that differs so
  a score in a list or a quote keeps its leads; a score the host rewrote
  in the meantime keeps the host's text. Nothing stages yet: the first
  thing that changes a note is the next round. The button enters with the
  caret where it is (`readsCaret`, exempt from `dismissFromOutside` like
  the buttons that work on the selection), starts the cursor on the score
  the caret was in, and gives the caret back there. Not a setting, and
  nothing of it reaches the export. Pinned in `webview-score-mode.test.js`
  (SM01 to SM22).

D22. **The zoom's keys are the page's wherever the focus is in it**
  (2026-11-16; the owner asked for a zoom with 100% where the page stands
  and left every decision of it to the implementer, so this is the
  implementer's, to be confirmed). The keys are the ones VS Code zooms its
  window with, `Ctrl+=` and `Ctrl+-` (`Ctrl++` and the number pad's too)
  and `Ctrl+NumPad0` for 100 (with `Ctrl+Shift+-` out as well on Windows and
  a Mac, where VS Code binds it; on Linux that is its Go Forward), `Cmd` for
  `Ctrl` on a Mac, read off VS Code's own bindings, and they zoom the
  page and not the window: in the editor the page is what a reader means to
  magnify, and the window is still zoomed from anywhere else in VS Code. Not
  a layer of D20's: a zoom is no more the text's than the player's, and a
  document opens with nobody in it, where the text's keymap hears nothing.
  So it is a listener on the window in the capture phase, as the score
  mode's is (D21), registered after the mode's so that a key the mode takes
  is left to it (the pad's digits are figures there, and `Ctrl+NumPad0`
  writes a rest), and it stops what it takes, which keeps the key from
  VS Code's bubble listener (D19). `Ctrl+0` stays a paragraph's (D19) and
  `Cmd+0` VS Code's Focus Side Bar, which is why 100 is the pad's 0, as it
  is VS Code's own; on a PC an unshifted key of the row of digits is never
  the zoom's (a French board writes - on its 6, a level there). `Ctrl`
  with the wheel steps it too, on the same listener. Pinned in
  `webview-zoom.test.js` (ZM04, ZM05, ZM09).

  And the same day, the owner's own word on its size: what 90 drew is the size a document opens at, and is called 100. The page is set at 0.9 of the lengths the sheets name (`PAGE_AT` in `media/main.js`, the factor on `#app` the zoom's of that) and the exported page at the same factor (`--mdm-zoom` in `mdm-look.css`, which sets the prose, the column, the strokes, the drawings and Quarto's root by it), so 100 is still the page an export shows. Asked whether the export should follow, he said it should. The print rules divide their scale by the factor, so a sheet lays out the page the screen shows, line for line, at the size paper has always had. Paper set at 1 instead (tried the same evening) is not the same page: a paragraph broke on other words on paper than in the editor, and the print's own measures, taken on the screen, cut a score and fit a table onto the wrong sheets. And the clip on a printed heading is at the top of its box now, since half a pixel over it doubled the bookmark of every heading that opened a sheet at the new scale. Three things the factor brought out were mended with it: a border is drawn in whole pixels, so each level of a frame (a quote's 17px with its bar of 3, a list's 1.5em) is a whole number of them at the zoom, on the page as in the editor (`--mdm-frame-step`, `--mdm-frame-bar`, `--mdm-list-step`), where a list's levels had stood at 21, 43 and 64 against the page's 21.6, 43.2 and 64.8; the caret's fit reads a face at ten times its size, since the canvas and the box of the text both answer in whole pixels (a `##` in the roman read its descenders 4px deep in one string and 5 in another at 21.6px, and the caret stood 1.22px under the letters, already so at a zoom of 90 before); and the copy button of the title block stands at its offsets at the zoom. Pinned in `webview-zoom.test.js` (ZM01), `webview-look.test.js`, `webview-title.test.js` and `html.test.js`.

D23. **Alt+Z wraps the cards of source, with the focus anywhere in the
  page** (2026-12-04; the owner asked for word wrap inside the blocks of
  code on its usual key, and chose with it a setting kept for every
  document, every card of source alike and the row's name, Wrap code). The
  key is VS Code's own for View: Toggle Word Wrap, `Alt+Z` on every
  platform (`⌥Z` on a Mac), bound there with no condition (read in the
  bundle of 1.149.0). Not a layer of D20's, for the reason D22 gives for the
  zoom: how the page is drawn is no more the text's than the player's, and
  a document opens with nobody in it. So it is a listener on the window in
  the capture phase, registered after the zoom's, and it stops what it
  takes: VS Code has no text of its own to wrap behind a custom editor, and
  on a Mac Option with the key writes Ω into whatever holds the focus. The
  key is read by its keyCode, as CodeMirror reads a key held with Alt, so
  that it is the Z on a Mac too, and held down it switches once. VS Code
  keeps its wrap for the one file and until it is closed (its
  `transientWordWrapState`); this one is the setting `mdm.codeWrap`, as
  every switch of the Page menu is, which is what the owner chose. An
  export carries it, so the page and the paper wrap where the editor does.
  Pinned in `webview-narrow.test.js`, `extension-host.test.js` and
  `html.test.js`.

D24. **KaTeX stacks amsmath's rows as TeX does** (2026-12-05). KaTeX 0.18.4 sets the rows of aligned, align, gathered, gather, alignedat, alignat and split on their struts and `\jot` but without TeX's `\lineskip`, so two rows that reach past their struts (a subscript with a comma under a prime is enough) came out a point closer than LaTeX sets them, and it took a `\\[len]` there as an array takes it, where amsmath adds it under the row. Both are changed in KaTeX's own source as the vendor build loads it (`vendor-src/katex-rows.js`, exact-text edits that stop the build if KaTeX's code has moved), with the skips each environment stacks its rows by carried in KaTeX's options, since TeX's depend on where the environment stands: an array's cells have none, and amsmath opens them up by `\jot` once. The export's `katex.min.js` in both render trees is built by `build.js` from that same source instead of being copied from KaTeX's dist, so the editor and the page run one KaTeX. The arrays, the matrices, `cases`, `CD`, rows ruled by `\hline`, `\arraystretch` and script style are left as KaTeX draws them; the first three already matched TeX, and what the rest differ by is in `katex-rows.js` and in `tests/README.md` (KRP1 to KRP7). A new KaTeX goes in through `npm run vendor` and nothing else: a dist file copied over the render trees would undo the change, which `tests/katex-rows.test.js`, holding every copy to TeX's numbers, is there to catch.

Found on the way and settled:
inside VS Code the workbench replays Ctrl+Z into the page as
`document.execCommand("undo")` after the keystroke already reached the
editor, which would run the browser's native undo over CodeMirror's DOM on
top of CodeMirror's own (measured in Chrome by emulating the replay: it ate
the end of the line), so undo and redo are taken off `execCommand` in the
page; Ctrl+Z is answered in the text model under the custom editor as
well, and the host sends the text that undo left: the two undos agree on
the text but not always on where the change stood (the host writes an edit
over the stretch a comparison of the texts finds, and a line put in among
blank lines is found at the end of the run, where CodeMirror put it at the
head), and merging one over the other as two writers' changes took a line
more, on screen and in the file, so a text from the host that is the one
on screen is taken as agreement (2026-09-19, reported from VS Code with
the code block button on a blank line; the workbench's side is inferred
from that report and not read in its code, and emulating it in the harness
reproduces the lost line exactly); CodeMirror renders only the lines in
view, so the player is carried across its widget being rebuilt (by source, and by document position while
the block is off screen); widgets carry no CSS margin, since CodeMirror's
height map does not see it and vertical caret motion landed a line off; the
`$`-deleted state of a `$$` block is a plain paragraph (the Lezer extension
makes no node for an unterminated pair), which is what shows it as source.

## Phases (as executed)

1. Vendor build: `vendor-src/` with esbuild, committed `cm6.bundle.js`,
   KaTeX CSS and fonts, a `npm run vendor` script. Remove nothing yet.
2. Core editor in the webview: CM6 view over the document, sync with the
   host (300 ms debounce, `withFrontMatter` flag, convergence echo), undo,
   multicursor gestures, theme side. Dev-host probe that Ctrl+D/Alt+click
   reach the webview. Tests: sync round trip, multicursor.
3. Lezer extensions: math (inline, display), front matter, callouts; the
   reveal function; hidden marks and line decorations for prose. Tests:
   reveal per node, all ranges.
4. Block widgets: math (compile-gated), fenced code with highlighting,
   ABC scores with the player moved into the widget (block identity by
   position, player survives redraws through widget `eq`/`updateDOM`),
   images. Tests: the 33 player tests re-targeted, compile gate, literal
   `$` deletion.
5. Toolbar, settings buttons, palette, copy buttons, front matter mode,
   export. Tests: the settings/theme/copy groups re-targeted.
6. Remove Vditor and `transforms.js` fence mapping; byte-identical
   round trip of `example.mdm`; README and journal updated; mutation
   checks recorded in `tests/README.md`.
