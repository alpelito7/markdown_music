# Changelog

## 0.8.2

- In Score navigation, Ctrl+L ties the cursor's note to the note before it
  and Alt+L to the one after it (Control and Option on a Mac), across
  barlines and lines, or takes the tie off; Delete takes a tied note out
  with its tie.
- Every key of Score navigation now writes only what it names: a sign, a
  tie, a figure, the dot, 0, Delete, a note put in or pasted and the bar
  keys leave the other notes as they are written, and a verse stays as it
  is. A bar emptied in one part stays empty where another part has music
  in it, instead of bringing that part's later bars up a bar early.
- The lit notes, the progress bar and the playing cursor follow the turns
  of a repeat as they sound, endings for turns 1 and 3 included, in the
  editor and on the exported page.
- The rows of a score end at the edge of the column, as the prose does,
  and the last row where its music ends unless that is close to the edge.
  Full-width systems in the Score menu is ticked for that; unticked, the
  rows end where the longest one ends (`mdm.scoreRows`). Nothing is scaled:
  a row that needs more than the column runs past it. A bar emptied in one
  part is drawn and played on the exported page as in the editor, and the
  bar numbers count it.
- The `:::` lines of a div are out of sight while no caret is in the div,
  with a brass bar beside its lines; a click or the arrows bring them back.
  Code the page prints nothing for (an empty div, a page break, a comment,
  a link's definition, raw TeX) is out of sight as well, behind a sign in
  the right margin, and is drawn in the face and size of a comment wherever
  it shows. Show code, a row of the Page menu, keeps all of it in view
  (`mdm.code`).
- Text takes the colour the document gives it, by `style="color: …"` or by
  a class its own `<style>` colours; a span, a link or a code span the size
  its style writes (`[text]{style="font-size: 0.85em"}`); and a div the
  left margin its style writes (`::: {style="margin-left: 2em"}`). In the
  editor as on the exported page.
- The Paragraph menu has one Heading row, one Alignment row (left, centred
  and right) and one Indent row (Increase and Decrease indent), each
  opening its own rows, and they work in a list too. Quarto block, after
  Code block, writes a `::: {}` div with the caret between the braces
  (Ctrl+Shift+Q, Cmd+Option+Q on a Mac), and is a button of the row of
  favorites. A `- `, `1. ` or `> ` typed at the head of a line leaves its
  words where they stand until the caret leaves the line.
- Alt+Z (Option+Z on a Mac) wraps the lines of every card at the column: a
  block of code and the open source of a score, an equation, a table and
  the header, in the editor and on the exported page (Wrap code in the Page
  menu, `mdm.codeWrap`).
- No heading draws a rule under it, and neither does the title.
- The rows of `aligned` and the other formulas of several lines stand as
  far apart as LaTeX sets them.
- Quarto's `{{< meta key >}}` is drawn as the page prints the header's
  value, and the other shortcodes as code.
- The page's 100% is what 90% drew in 0.8.1, in the editor and on the
  exported page.
- The arrow keys stop on a rule's line and show its source. While nobody
  is in the document, the controls that work where the caret is are
  greyed.

## 0.8.1

- The page has a zoom, from 50% to 300%: the Zoom row of the Page menu and
  its steps, Ctrl with + and - or with the mouse wheel (Cmd on a Mac), and
  Ctrl+NumPad0 for 100% (`mdm.zoom`). The words, the equations, the scores
  and the pictures grow and shrink together, and the toolbar stays. 100% is
  the size an export prints the page at, a little smaller than the editor
  drew it until now: what 90% would have drawn. The exported page is set at
  the same size, and the PDF printed from it lays that page out on the sheet.
- A row of favorite buttons stands under the words of the bar: the outline,
  undo and redo, the zoom with its figure beside the magnifier, the font,
  the heading levels, bold, italic and link, the three lists and the code
  block, equation, table and picture. Each is a row of a menu, its key in
  its tip, and a pane too narrow for the row gathers the last of them into a
  ». The Favorites row of the Page menu puts it away (`mdm.favorites`). The
  font is a list under the Page menu, Latin Modern Roman or the system's
  sans.
- In Score navigation, Ctrl+B puts a barline in before the cursor's note and
  Alt+B after it; at the edge of a bar they add an empty bar beside it, and
  with a selection a bar before it or after it, in its parts. Ctrl with Left
  and Right go back to VS Code. The + under a barline adds an empty bar, two
  barlines with no rest, which the cursor walks into and a figure's key
  writes in, drawn as a double barline while the cursor is out of it. An
  empty bar in one part beside music in the others is a place of its own,
  and a paste fills each part's.
- `.` puts a dot on the cursor's note, rest or chord, Shift+Up a sharp on its
  note, Shift+Down a flat and both arrows together a natural; the same key
  again takes each off.
- On a Mac, Control is the key for the left and Option the one for the right
  in Score navigation, with the figures' keys, 0 and B, and the keys are
  named as a Mac keyboard prints them: Delete, fn Delete, Return and Esc.
- A note put in beside another under a verse goes in with nothing under it,
  and every other note keeps its syllable, where it was refused before.
- Shift+click on a drawing opens every drawing from the one the caret is in
  to the one clicked, and Ctrl+click (Cmd+click on a Mac) opens one more or
  puts one away: scores, tables, equations, pictures and the title block,
  each with a caret, so that what is typed goes into all of them. A picture
  open is drawn under its source.
- A figure stands where Quarto's `fig-align` asks, in the middle by default,
  its caption under it on the same side, or over it with
  `fig-cap-location: top`. A table's caption is drawn where it is written,
  over the table or under it, and MDM's `tbl-align` places a table at the
  left or the right. A score or a block of code takes a label, a caption and
  a place from lines at its head, `%|` in a score and `#|` in Python, as a
  Quarto cell takes its options: a score with a `fig-` label is a numbered
  figure, and a block of code with an `lst-` label and an `lst-cap` a
  listing. In the editor, on the exported page and in the printed PDF alike.
- A copy from a block's button pulses its source while the source is open:
  the card of the code, the equation, the table, the score or the header.
- The notes, rests and accidentals of the text are drawn in Noto Music, which
  comes with the extension, in the editor, on the exported page and in the
  PDF printed from it, whatever fonts the machine has.
- A press on the toolbar no longer opens the block at the top of a document
  nobody has clicked in yet.

## 0.8.0

- Score navigation, the first row of the new Score menu, freezes the text
  and gives the keyboard to the scores, as a tablature editor does. A click
  on a staff puts a cursor there, on a place of one voice and a step of the
  staff: the arrows walk it along its part and up and down, Ctrl with Up and
  Down goes to the staff above or below, and Ctrl+Shift, with nothing
  selected, to the same part a line away. The digits write a note where the
  cursor stands, from 1, a whole note, down to 7, a sixty-fourth, and 0 a
  rest; with Ctrl or Alt the note goes in before the cursor's or after it.
  Enter adds a note to a chord, Delete and Backspace take a note or a rest
  out, and Backspace steps back. Shift with the arrows selects in the
  cursor's part, and with Ctrl in every part; a selection plays alone, is
  copied, cut and pasted, and takes a bar beside it with Ctrl and Left or
  Right, as the cursor's bar does. Space plays from the cursor. With the
  pointer on a score, two arrows at the end of each line send its last bar
  down or bring the next one up, the end goes to any barline it is dragged
  to, and a + under a barline adds a bar. Every change is written into the
  score's ABC as an edit of the text, which Ctrl+Z takes back, and the row
  turned off gives the text back.
- A side panel keeps Score navigation in sight down the right edge while it
  is on: on its Buttons face the note lengths and what the keys do, as
  buttons, and on its Keys face every key of the mode. It comes with the
  mode unless the Side panel row of the Score menu is unticked
  (`mdm.scorePanel`), and it opens on the face it was left on
  (`mdm.scorePanelFace`).
- The toolbar is one row: the outline and seven words, Edit, Format,
  Paragraph, Insert, Page, Score and Export, each over a menu, where a row
  names its key if it has one and a switch is ticked while it is on. What
  the two rows of buttons did is in the menus: undo, find and the
  multicursor's switch under Edit, the marks on words under Format, the
  headings, the lists, the quote and the code block under Paragraph, what a
  document holds beside its words under Insert, the theme, the font, the
  justification, the hyphenation and the YAML header under Page, and the
  music under Score.
- A selection dragged with the mouse opens what it passes over as the
  pointer moves, as the keyboard's selection does: an equation, a citation,
  a link, a table, a score, a picture, the title block. They stayed shut
  until the button came up. A press that has not moved five pixels is still
  a click, and nothing moves under it until it is released.
- The drawing under an open source is no longer tinted by a selection that
  runs over it: only the source is text, and what is marked is what is
  copied.
- An address printed as it is written is set in the code face at the size of
  inline code, in the editor, on the exported page and on paper, as LaTeX
  sets a `\url`: a bare URL, one in angle brackets, a mail address, a link
  whose words are its own address, and the URL or the DOI of an entry of the
  reference list. A link written in words keeps the face of the prose. On
  the page a link takes the weight of what it stands in, where one in a
  heading was regular, and in a table's cell an address in angle brackets is
  no longer drawn empty.
- Ctrl+click follows a link when the click is let go. Followed on the press,
  a link to a website brought up VS Code's dialog while the window still
  held the pointer, which stayed a hand, and Open took no click. A
  Ctrl+click on a link in a table's cell no longer opens the table's source
  as well.
- A citation edited and put back is drawn again. One typed into and restored
  before the editor had asked about it, one written over with the same text,
  and one answered while a letter more stood in it stayed as written until
  the editor was opened again.
- Backspace after the marker of an empty item takes the marker and leaves
  the caret on its line. It left a blank line where the item had been and
  put the caret on a new line under it.
- The README the Marketplace shows has a third clip, of Score navigation
  writing an organ score from the keys, and the tour and the Markdown clip
  are recorded again on the toolbar of words.

## 0.7.3

- A figure with a label, `{#fig-circle}` in braces straight after its image,
  is numbered in the editor as it is on the page: its caption opens with
  "Figure 1: " and `@fig-circle` reads "Figure 1" and leads to the figure
  (`Ctrl+click` in the editor), with every form an equation's reference has
  and beside one (`[@fig-circle; @eq-mass]`). The page numbered them
  already, Quarto's way, and the editor drew the caption with no number and
  the reference as written. The count is Quarto's: an image alone in its
  paragraph, and a fenced div that carries the label, which is how a score
  is made a figure, captioned by its last paragraph (`::: {#fig-tune}`, the
  score, its caption, `:::`). A figure inside such a div is lettered, "(a)",
  and read "Figure 2 (a)". The words are the language's ("Figura" under
  `lang: es`) or the header's, where `crossref: fig-title` renames the
  captions and `fig-prefix` the references. On the exported page the picture
  of a numbered figure stands flush left, as every figure does in the
  editor, where Quarto centred it. Still drawn otherwise in the editor: a
  figure in a list, in a quote or in a link is a picture in its line with no
  caption, and a div with no paragraph to caption it shows no number.
- A table is captioned by the paragraph beside it that opens with a colon,
  under the table or over it (`: The shapes of a note`, or `Table: The
  shapes of a note`), and the caption is drawn over the table, centred on
  the column, in the editor as on the page. Where the caption ends on a
  label (`: The shapes of a note {#tbl-shapes}`) the table is numbered,
  "Table 1: The shapes of a note", and `@tbl-shapes` reads "Table 1" and
  leads to it, beside a figure or an equation too. The editor drew the
  caption as the line of text it is and the reference as written. The
  caption's own line is put away with the table's source and comes back with
  it, a caret in either showing both, and a click on the drawn caption goes
  to its words. A fenced div with the label is a table too (`:::
  {#tbl-pair}`), the tables inside one are lettered, and the words are the
  language's ("Tabla" under `lang: es`) or the header's (`crossref:
  tbl-title`, `tbl-prefix`, `tbl-labels`). Not followed in the editor:
  `tbl-cap-location`, which the page obeys, and the caption of a div that
  holds several tables.
- Every table stands in the middle of the column, with a caption or without,
  in the editor and on the exported page, and so in a printed PDF. It stood
  at the left.
- The label of a figure, of an equation and of a table is drawn alike while
  its source is open: small and faint, in the code face, at one size. The
  braces after a picture showed only once the caret came onto them and now
  stand wherever the caret is in the picture, its label and its width alike;
  a table's label stood in its caption as words of the prose; and the label
  on the closing line of an equation was smaller than a picture's.
- A caret in the braces after a picture keeps the picture's source open. A
  click on `{#fig-circle}` brought the picture back in place of its line,
  and the label could not be edited.
- The caret is the height of its row where it used to come out short. On a
  row that opens with an equation, with a run of code or with a raised word,
  the first caret of a window was 17.3 px tall in the roman, or 15.7, where
  the prose's is 23.1, and so was every caret in the prose after it until
  the window was reloaded. Set right with it: a caret moved while the editor
  did not have the focus was not fitted when the focus came back, and after
  the face button, or when the roman's files arrived late, the caret kept
  the box of the face before.
- In monospace the caret is the one an editor draws for such text, as tall
  as the box of the text: in a block of code, in the source of a table, a
  score, an equation and the header, in a run of code, in a link's address
  and in a picture's braces. In the mark of a note, `[^n]`, it is as tall as
  the brackets.
- In a printed PDF the roman is embedded as the font it is. Chrome wrote
  Latin Modern into a PDF as drawings, one for each letter, and a viewer
  filled them thinner than it sets text: the prose read weaker than in the
  editor, and weaker than the equations beside it. The page that is printed
  now comes with the same four faces in TrueType outlines, which go in as
  fonts. An export of HTML + PDF in the roman renders the page twice for it,
  once for the screen and once for the paper, and takes two to four seconds
  longer.
- A table on the exported page, and so in a printed PDF, is the table the
  editor draws: as wide as what it holds and in the middle of the column,
  with a rule under its head, a fainter one between its rows and no frame,
  its columns as wide as their words ask. The page used to stretch every
  table over the whole column, rule it over, under and at every row in a
  grey that glared on the dark side, set the head at the foot of its row,
  and size the columns of a table with a long source line by the dashes
  under its head.
- A printed PDF breaks every line where the editor breaks it. The sheet was
  the page laid out a second time at a smaller size, where a line that
  fitted by a hair on screen did not on paper, about one row in four
  hundred; a hairline came out a fifth thicker, the `***` rule at little
  over half its thickness and a quotation's bar thinner; a subtitle was
  smaller than the editor draws it and the title block closer to the text;
  and one block too wide for the sheet, a very long word or a table of many
  columns, shrank the type of the whole document. The page is laid out once
  now, as on screen, and scaled as it is printed.
- On the exported page and in a printed PDF, where the editor draws them: a
  quotation runs to the edge of the column, where it stopped 25 px short and
  broke on other words; a block of code starts at the edge of its card and
  stands a blank line from its neighbours, and an empty one is a card of one
  row; a display equation has the air the editor gives it; a score stands a
  blank line from the text and not half a line more; and the text on either
  side of a `***` is as far from it as in the editor, where the page set it
  25 px nearer.
- On the exported page and in a printed PDF, in the editor's inks: headings
  of the third level and under are no longer paler than the rest; a tune's
  title is in the document's ink on the light looks, where it was black;
  code inside a link is in the link's blue and code inside bold text is
  bold; a highlight has square corners.
- Nothing of a document is left off its paper. What the editor scrolls
  sideways, a sheet used to cut: the end of a very long word or address,
  the end of a long line of code, the right-hand side of a wide equation,
  the last columns of a wide table. In a printed PDF the word and the line
  of code now go on in the next row, and the table and the equation are
  drawn smaller, whole, as a wide score already was. On the exported page a
  word too long for the column breaks where the editor breaks it, and the
  page no longer scrolls sideways for it.
- In a printed PDF a picture and its caption stay on the same sheet.
- A callout on the exported page and in a printed PDF has the editor's
  colours: the bar of its kind, its tinted ground and no frame, with its
  text in the document's ink at the size of the prose. On MDM Dark its
  title could not be read.
- `Ctrl+Z` after the YAML header had been put away no longer writes into the
  text what was undone in the header. A word deleted in the title, the
  header hidden, and the undo put that word at the head of the first line of
  the document. The editor now drops an undo whose text it no longer holds,
  and the file's own undo, which `Ctrl+Z` also runs in VS Code, is what
  takes the header back, the title following it. The Undo button of the
  toolbar does nothing on such a step.
- The scrollbar no longer puts away the source of a table, an equation, a
  code block or a score that is open for editing. A drag of its handle took
  the caret out of the block and left the keyboard with nothing to type
  into; the block now stays open, and the text has the keyboard back when
  the handle is let go.

## 0.7.2

- What a document's YAML header puts at the head of the page is drawn at
  the head of the document, as the exported page sets it and at the page's
  sizes and places: the title and the subtitle, the categories and the
  description, whoever wrote it, beside their affiliations when there are
  any and with an envelope for an email and the ORCID mark, the date, the
  day it was modified and the DOI, the abstract and the keywords. A click on
  it opens the YAML on a card over it, with the caret at the end of what was
  clicked, and the drawn block under the card follows what is typed; the
  YAML goes away when the caret leaves it, on a click in the text, in the
  margin or on the block again, as with a table. The YAML button of the
  toolbar shows the YAML in place of the drawing, and what it shows stays
  until the button is pressed again; while the caret is in a YAML shown
  that way, the block is drawn under it as it is typed. The links in it (an
  author's address, the DOI) are followed with `Ctrl+click`. A copy button
  stands in the margin beside the drawn block while the pointer is on it,
  and beside the YAML for as long as it is shown; it copies the header as
  written, its `---` fences with it.
  The date is printed in the language of the document, in the style or the
  pattern `date-format` names (`long`, `D [de] MMMM [de] YYYY`), as the page
  prints it. Where the editor does not have the words the page has, it
  leaves the date as written: a language its browser carries no words for
  (Basque, Galician, Welsh and others), a short month or weekday outside
  English, a month in Russian, Polish or Ukrainian.
  The editor used to show either nothing of the header or its YAML, never
  the block, and an export from an editor that was hiding the header came
  out without its title block: every export opens with it now.
- `mdm.frontMatter` is what the editor shows of the YAML header, in every
  document: `hidden`, the default, puts the YAML away and draws what it
  prints at the head of the page, and `shown` keeps the YAML in view in
  place of the drawing. The YAML button of the toolbar switches between the
  two, and the choice is remembered. The setting no longer reaches the
  export: it used to take the title off the exported page when it hid the
  header.
- The YAML header coming into view or going while the page is scrolled down
  leaves the line being read where it is. It used to move by the height of
  the header.
- The YAML button leaves the caret where it was when it brings the header
  into view. In a document nobody had clicked in yet, the caret ended up in
  the header's first line.
- On the exported page, a title written as a block of YAML (`title: >`) no
  longer stands 32 px above its rule.
- A PDF is the exported page printed by Chrome, Chromium or Microsoft Edge,
  whether or not the computer has TeX: the document as the editor shows it,
  in its faces and with its scores and equations as they are drawn on
  screen. Until now a PDF was typeset with LaTeX wherever TeX was installed,
  and printed only where it was not, under a warning. To have LaTeX typeset
  it, with TeX's line breaking and page layout and the raw LaTeX a document
  holds, set `mdm.pdfEngine` to `latex` in the Settings. Whichever is set,
  where what it needs is not installed the other makes the PDF and a notice
  says so: with no browser the PDF is typeset, with no TeX it is printed.
  `mdm.showPdfFallbackNotice` turns that notice off, in both directions. A
  browser that is there and does not print is a failed export, with what it
  said in the log, and the tooltip of raw TeX in the editor says that only a
  PDF typeset with LaTeX sets it.
- A printed PDF has what a typeset one had: the number of each sheet at its
  foot, in the face and at the size of the prose, the document's headings
  as bookmarks, and the table of contents of a document that asks for one
  (`toc: true`), under the title or at the head of the document, set as the
  typeset PDF sets its own and with every entry a link, though without the
  number of its page, which a browser cannot write. It is printed on the
  sheet the header names with `papersize`, at the top of the header or under
  `format: pdf:` as LaTeX reads it, and on Letter when it names none. On a
  sheet narrower than the text, A5 or B5, the lines are set to the sheet
  less 3 cm, as LaTeX sets them, with the type at its size. Its notes still
  come at the end of the document, since a browser cannot put a note at the
  foot of the page that calls it.
- A printed PDF follows what the header asks of the PDF. Contents, their
  depth and numbered sections written under `format: pdf:` are in it, as
  they are in a typeset one, where a PDF printed from the page had only
  what the header asks of the page; and contents asked of the page alone,
  under `format: html:`, stay in the page's margin and are not printed.
  Exporting HTML + PDF, the page beside the document is still the one the
  header asks for.
- The sections of a document whose header says `number-sections: true` are
  numbered in the editor as they are on the page, 1, 1.1, 1.2 before the
  text of each heading, in the heading's face and ink, and in the rows of
  the outline. The key numbered the exported page and the PDF and drew
  nothing in the editor. The numbers are the page's own, counted as Quarto
  counts them: a document written from `##` down reads 1, 1.1, a heading
  with `{.unnumbered}` or `{-}` has no number, the heading a callout opens
  with is its title and no section, and `number-depth` and `number-offset`
  are followed, what the header says under `format: html:` going over what
  it says for the document. A heading that is open shows its number past
  its `#`s, since the number is no part of what is written. On the page the
  number is in the ink of its heading, where Quarto's theme greyed it.
- Under a title whose number is turned off, `# Title {-}`, the numbered
  sections count from the second level: 1, 1.1, 2 in the editor, on the
  exported page and in both PDFs, in the headings, the contents and the
  references. Quarto alone prints them 0.1, 0.1.1, 0.2, since an unnumbered
  `#` is still its first level. A `#` that carries a number, or `crossref:
  chapters: true`, keeps the first level in every number.
- The keys of the heading levels are `Ctrl+0` to `Ctrl+6`, where they were
  `Ctrl+Shift+0` to `Ctrl+Shift+6`: `Ctrl+2` makes the line a heading of the
  second level, the level a line already has takes its heading off, and
  `Ctrl+0` makes a paragraph of it. They are the editor's while the caret
  is in the text, and VS Code's again after a click in the margin, where
  `Ctrl+0` is Focus Side Bar and `Ctrl+1` to `Ctrl+8` go to its editor
  groups. Only the digits of the row over the letters: one pressed on the
  number pad is left to VS Code, which resets its zoom on `Ctrl+Numpad0`.
  `Ctrl+Shift` and a digit is no longer the editor's. On a Mac the levels
  stay on `Cmd+Option` and a digit, and `Ctrl+Shift+C` and `Ctrl+Shift+T`
  are where they were.
- A field of a tune (`K:G`, `M:6/8`, `X:1`) or a Windows path (`C:\Music`)
  pasted over selected words is pasted as the text it is, where it made
  the words a link to it: an address is a scheme of two letters or more
  (`https:`, `mailto:`) or `www.`. `Ctrl+K` over one takes it for the
  link's words, as it takes any other text.
- A mark typed over a selection inside code, maths or an address in a line
  types over it, as it does in a code block, instead of writing the mark
  into the code or breaking the equation. The mark keys and buttons
  (`Ctrl+B`, `Ctrl+I`, highlight and the rest) leave code and maths in a
  line alone, and a caret in a code block no longer has its word wrapped
  in marks; `Ctrl+E` inside code still takes the code off.
- `Ctrl+click` on a link to a heading of the document (`#intro`) finds the
  heading the page gives that name: one written with `{.unnumbered}` or
  `{-}`, a second heading of the same name (`#intro-1`), and one whose
  text holds a link, code, maths or a note. It went nowhere, or to another
  heading, for all of these. The name is matched as the browser matches
  it, capitals and all, so `#Intro` no longer reaches `# Intro` in the
  editor, as it never did on the page.
- Citations read as the page prints them. In a document with a
  bibliography, on a computer with Quarto, `@knuth1984` is drawn
  "Knuth (1984)" and the list of works cited stands where the page sets it,
  at the end or in a `::: {#refs}` div, with the style's hanging indent:
  the editor asks the Pandoc that comes with Quarto, the one the export
  runs, so a paragraph that cites breaks on the same words in the editor
  and on the page (it broke on other words on every line). A numbered
  style (`csl: ieee.csl`) numbers the citations in the order they come and
  lists the works in that order, each number flush right in a column as
  wide as the widest and half an em before its text, as LaTeX sets a
  bibliography (it stood in a column of 3em whatever the numbers, in the
  editor, on the page and on paper). A citation carries the pointer a link
  carries, a click opens it to its source, as a link's does, its tooltip
  shows the entry it cites, and `Ctrl+click` goes to that entry in the
  list, as the page's link does. A click on that entry opens the `.bib`
  beside the document at it, in the tab it already has if it is open; an
  entry that opens turns blue under the pointer, and its tooltip names the
  file. One in a table, a caption or a
  note is drawn the same way; a key the bibliography has not got prints as
  "(key?)" and is underlined. A `.bib` saved beside the document is read
  again without a keystroke in it. Without Quarto, or without a
  bibliography, citations are drawn as written, as before, and a
  cross-reference (`@fig-x`) is drawn as written still.
- Two entries of the list of works cited are a quarter of a line apart
  where the style asks for a line, in the editor, on the page and on
  paper. Pandoc's own style, Chicago's 18th edition, asks for a line, and
  set whole it left the list looking like a column of separate
  paragraphs. A style that asks for none (IEEE) keeps its entries
  together.
- An export that went through with citations it could not resolve says so:
  a key the bibliography has not got, a word written with an `@` in front of
  it, a cross-reference that points at nothing. The notice names them and
  the log says what to do, where it said "exported" over them. An export
  stopped by a bibliography or a style that is not in the document's folder,
  by a bibliography that cannot be read or by a header that is not YAML says
  which and where, and an error in the header names the line of the
  document it is on (it was two lines off).
- The page keeps its notes and its list of works cited in the flow of the
  text, in the face, the size and the colours of the prose. They were in a
  white card at nine tenths of the size, which could not be read under the
  dark look, on screen or printed without TeX. The box that opens over a
  citation takes the look's colours and shows its entry whole. A formula in
  a title of the bibliography is set by KaTeX, and the page no longer
  fetches MathJax from the internet for it (it drew the formula in red). A
  failed export no longer leaves an empty `_files` folder beside the
  document.
- On paper a citation is a link to its entry in the link blue, as on the
  page, where it was ink with nothing to follow.
- The tooltip of a citation drawn as written calls a cross-reference a
  cross-reference and a citation a citation, whatever the brackets.
- The editor reads a citation where Pandoc reads one: `@knuth1984 [p. 33]`
  is one citation with its page, a key with accents (`@núñez2020`) is
  whole, a citation broken over two lines of the source is one, `@{...}`
  and `@*` are citations, `[see @knuth1984](url)` is a link and
  `[@knuth1984]{.mark}` a highlight with the citation inside them, and
  `café@knuth1984` is no citation. A line holding a `[` that nothing closes
  no longer takes seconds to read on every keystroke (a line of 60,000
  characters took 3.4 s, and takes 16 ms).
- A display equation with a label after its closing `$$`
  (`$$ {#eq-mass}`) is numbered, its number in parentheses at the right of
  the column on the formula's baseline, where LaTeX sets one, in the
  editor, on the page and on paper, and `@eq-mass` reads "Equation 1" and
  leads to it (`Ctrl+click` in the editor). The page and the paper printed
  the label as text beside the equation and every reference as
  "?@eq-mass", and the editor drew the equation with no number.
  `-@eq-mass`, `[Eq. @eq-mass]`, `@Eq-mass`, the document's language
  ("Ecuación" under `lang: es`) and the header's `crossref:` settings
  print what Quarto prints for them. The label shows, small and grey, on
  the closing line while the equation's source is open, wherever the caret
  is in it. A formula too wide for the column scrolls in its own box with
  its number whole and still at the right. Anything else after a `$$` that
  is no equation's label is drawn as the text the page prints.
- A display equation in a table's cell no longer stops the PDF with "Not
  allowed in LR mode": it goes down in its cell, level with the row, its
  number beside it if it has one.
- A cell of a table can hold a short list. Written `- [ ] Tune the A`, it
  shows the box of a task, which a click ticks; written `- Rosin`, a
  bullet; and a `<br>` (`Shift+Enter` in a row) starts the next item in
  the same cell. So it is in the editor, on the page and on paper.
  Markdown itself has no list in a table's cell, so on GitHub and in other
  editors these cells still read as they are written. A click anywhere
  else on the table opens its source, as before. With the caret in a cell,
  the list buttons and `Ctrl+Shift+T` put their marker in that cell: they
  wrote it in front of the row, and the row fell out of the table. On
  paper a `<br>` in any cell is a line break, as in the editor and on the
  page; it was left out, and the two lines ran together.
- The page stays on the line being read when the text gets its width
  back near the end of the document: an editor closed beside it, the
  window made wider, the outline shut, the font changed from the toolbar.
  It jumped to the end of the document, several lines further on.
- With grey staff lines, the short lines over and under the staff for a
  high or a low note (ledger lines) are grey too, in the editor, on the
  page and on paper, and they are drawn under the notes, as the staff is:
  a head or a stem covers the line it stands on, in two voices on one
  staff as well. They stood in black beside a grey staff. While their
  note sounds they light up with it, as before, and with the staff lines
  in ink they are in ink.
- The box of a task stands level with the capital beside it and half an
  em before its text, in the editor and on the exported page. It hung two
  pixels under the line, set on the small letters, and stood closer to its
  word than two words stand to each other. The box is drawn in the
  document's own ink now, and a task done fills it with the brass and a
  tick, where the browser's own box turned blue.
- On the exported page, a task in a list with blank lines between its
  items has its box in the margin, as the editor draws it. It stood in the
  text, behind a bullet.
- A document opened with a double click while VS Code is shut opens in the
  MDM editor. VS Code opened it as plain text, which is a fault of VS
  Code's own ([microsoft/vscode#325506](https://github.com/microsoft/vscode/issues/325506))
  and not a setting: until it is mended there, the extension moves the
  document to the MDM editor once the window has started, so the text
  shows for a moment first. A document you reopen yourself with
  `Reopen Editor With...` > `Text Editor` stays in the text editor, and is
  still there when VS Code is opened again.
- A click on the drawing of a table, an equation or a score whose source
  is open puts the source away, as a click outside the text does: the hand
  that opened it shuts it, and the drawing stays under the pointer while
  the lines above it go. Until now that click sent the caret back to the
  head of the source, which stayed open. The preview beside an equation
  being edited in a line does the same. With the key that adds a caret
  held (`Alt`, or `Ctrl` where the setting says so) the click still adds
  one.
- A click on a formula in a table's cell opens the table with the caret at
  that cell, as a click on the rest of the cell does. It left the caret at
  the end of the table.

## 0.7.1

- A picture pasted from the clipboard (a screenshot) or dropped on the text
  with `Shift` held is written beside the document, in a folder named after
  it (`songbook-images` beside `songbook.mdm`), and `![](path)` is written
  where the caret is, with the words that were selected as its label and
  the caret in the label; a picture already there is never written over,
  and a name taken is numbered on. The kinds written are PNG, JPEG, GIF,
  WebP, SVG and BMP; a document that is not saved yet, and a file that is
  not the picture it claims to be, are told so. Text on the clipboard
  beside a picture is pasted as text, as a spreadsheet's cells are. A
  picture taken out of the text stays in its folder until the document is
  saved without it; then the file goes to the system's trash, and its
  folder is removed once nothing is left in it. An undo that brings the
  picture back into the text puts the file back beside it. Only the
  pictures the editor wrote are ever moved: a file put in the folder by
  hand is left alone, and so is its folder.
- An address pasted over selected words makes them a link to it,
  `[words](address)`, as GitHub pastes one, over every selection at once
  and with the caret after the link. The editor did this before for one
  selection alone, and wrote what came: an address copied with its line
  ending, which broke the link, and a link around words holding a bracket,
  which is no link. Pasted over an address, inside a link, code or maths,
  or with nothing selected, it is pasted as text; a `www.` address is
  written with the `https://` the page needs to follow it.
- A mark typed over selected words wraps them instead of replacing them,
  the way VS Code's own Markdown editor surrounds a selection: `*`, `_`, a
  backtick, `~`, `^`, `$`, a quote or a bracket, the words staying selected
  for the next mark. In a code block or a score, in an equation on lines of
  its own and in the header the key types over the selection as before.
- `Shift+Enter` breaks a line inside its paragraph: Pandoc's backslash at
  the end of the line (the form Pandoc itself writes a line break in), with
  the next line carrying the `>` of the quote or the indentation of the
  item the paragraph is in, and `<br>` in a table cell, where a line cannot
  break. Where a break would not be one, on a blank line, in a heading
  written with `#`, in code or maths, or at the head of a line's text, the
  key is Enter.
- `Tab` in a table walks to the next cell, its text selected to be typed
  over, and `Shift+Tab` to the one before; from the last cell of a row to
  the first of the row under it, past the alignment row, and from the last
  cell of the last row into a new row as wide as the header, inside the
  quote or the item the table stands in. A tab typed into a cell was only
  whitespace to the table.
- `Ctrl+H` (`Cmd+Option+F` on a Mac) opens the search row with the replace
  field taking the keyboard, from the text and from the find field alike.
- A figure's caption is drawn in the ink of the prose, in the editor, on
  the exported page and in the PDF, and so is a table's caption on the page
  and in the PDF. It was a grey chosen for a white page, faint on the dark
  theme, and it came out black in the PDF on either look. A PDF printed
  without TeX sets both at the size the editor gives a figure's caption,
  where they came out smaller than on screen. In a PDF typeset with TeX the
  rule over the footnotes takes the ink too, where it was black, unseen on
  the dark look.
- In a PDF typeset with TeX, a figure that is not a cross-reference is set
  as the editor draws it: its caption at the editor's size and flush left,
  under a picture that stands flush left; with no number, where LaTeX
  numbered every figure, so that a caption carrying its own number read
  "Figure 1: Figure 1." and a cross-referenced figure (`{#fig-name}`) was
  counted after the figures before it; in place, where one with a plain
  anchor floated to the top of a page; and with the editor's air around it,
  where more than an em too much stood under its caption. A
  cross-referenced figure keeps its number and floats where LaTeX puts it,
  its caption at the same size and flush left.
- A line of prose breaks where the exported page breaks it, never beside
  the hidden marks of bold, italics, code or a link, and never at a curly
  apostrophe, a note's number or a no-break space: a period after bold
  words could go down to the next row alone.
- A PDF typeset with TeX keeps the name of its document when the name has
  a space, a parenthesis, an apostrophe or one of `& # ; ? * : | < >` in it:
  `my song (draft).mdm` came out as `my-song--draft-.pdf`, and the notice's
  Open PDF opened nothing. A PDF made without TeX leaves nothing beside such
  a document, where the LaTeX of the attempt stayed, and a file of the
  reader's under that LaTeX's name is no longer written over.
- A document saved with Windows line endings exports: when its list of
  filters was followed by another key (the language menu writes `lang:`
  there), the export failed. A file that opens with a byte order mark (an
  invisible character some Windows programs write first) keeps its header,
  which came out on the page as a paragraph of text.
- On Windows, Quarto and Chrome are started without a console window, and
  an export leaves neither Chrome's `debug.log` nor a folder named `-p`
  beside the document. A PDF printed without TeX that a viewer holds open,
  as Acrobat does, is said to be held open, where the notice said TeX or
  Chrome was missing.
- Where Chrome is not installed, Microsoft Edge prints the PDF: every
  Windows 10 and 11 has it. It has not been tried on Windows yet.
- A music symbol button leads the buttons that close the toolbar's first
  row, before the equation. Its panel holds the notes from the breve to the
  128th, the dotted notes from the whole to the sixteenth, the two beamed
  pairs, the rests from the whole to the 128th, and the double flat, the
  flat, the natural, the sharp and the double sharp, each named at the foot
  of the panel as the pointer rests on it. The one picked is written at the
  caret as Unicode text, so a figure stands in a sentence or a table cell as
  a letter does and reads as text in any other editor. Until a music face
  travels with the extension they are drawn in whatever face the machine
  has, and a PDF typeset with TeX leaves them out, as it already left out a
  flat or a sharp typed into the prose.
- A drop-down of the toolbar that would pass the right edge of the pane
  opens moved in, where it used to be cut off at the edge.
- A table opened for editing stands on a card, as the source of a code
  block or of an equation does, coloured as code is (its pipes and its row
  of alignment in grey, its head in the colour code gives its keywords),
  with a copy button in the rail beside it, which copies the table as
  Markdown without the `>` or the indentation of a quote or a list it is
  in. The button comes up under the pointer on a drawn table too. A row too
  long for the column is kept whole and the card scrolls to its end, where
  it used to wrap. In a quote, the `>` marks of its lines show on the
  caret's line alone, as a code block's do.
- On a dark theme, citations and the numbers of footnotes take the dark
  side's link blue, which the links beside them and the exported page's
  links already had; they stood in the light side's darker blue.
- A link opened for editing no longer comes out blue from end to end. Its
  brackets and parentheses take the grey of every other mark, its words
  keep the link's blue, and its address is set small and faint in the code
  face, as a link's definition is, so the words keep the eye. An address too
  long for the rest of its row breaks where the column ends, where it used
  to go whole to the next row and, in justified text, leave the row above
  stretched across the column. The label of a link written by reference
  and a picture's address are set as an address is, the `<` and `>` around
  an address and the marks of a footnote take the grey of the other marks,
  and a link's definition is faint in every part, where the colours of the
  code were painted over it.
- A link shows the pointer, as an equation, a picture, a table and a score
  do, since a click on it opens it for editing; with the caret in it, it
  shows the caret of the text and is not underlined under the pointer.
  Holding `Ctrl` (`Cmd` on a Mac, `Alt` or `Option` when
  `editor.multiCursorModifier` is `ctrlCmd`) shows the pointer and the
  underline over any link, open or not, since that click follows it. A
  footnote's number shows the pointer too.
- The words a display equation's closing line carries after its `$$`, a
  sentence that runs on from it, are drawn again under the equation as they
  are edited; they went on reading as they had until the equation itself
  changed.
- A link's tooltip names the click that follows it under its destination,
  `Ctrl+click to open` (`Cmd+click` on a Mac, `Alt+click` or `Option+click`
  when `editor.multiCursorModifier` is `ctrlCmd`, and it follows the setting
  when it changes); an address that is its own text is named the click
  alone. A link in a table, in a caption or after an equation says the same.
- A click on the player's progress bar leaves the arrow keys, `Page Up`,
  `Page Down`, `Home` and `End` to it, as a click on the volume leaves them
  to the slider: the toolbar the player's row stands in kept the focus from
  it.
- A table's head is set in the weight of its rows, as a PDF typeset with
  TeX has always set it, with the stronger rule under it to set it apart; a
  head cell written in `**` is bold. The editor, the exported page and a PDF
  printed without TeX drew the whole head in bold.
- A link in a paragraph whose words are divided is underlined whole under
  the pointer. It was underlined in pieces, from one point where a word
  could be divided to the next.

## 0.7.0

- The editor reads Markdown the way the page prints it. Lists, quotes and
  callouts are drawn as the page draws them: an item's text hangs under
  itself with its marker in the gap and the number the list counts; a quote
  in a quote and a callout in a quote wear one bar per level; a table, an
  equation, a rule, a score or a code block inside any of them stands inside
  the frame, its source read without the `>` and the indentation of the
  container, so a score in a list is engraved whole. A block that stood for
  nothing, an empty item or an empty quote line, is drawn where it is
  instead of disappearing under the block above it.
- Links and images written by reference (`[text][label]`, `[label]`) know
  their definition, and a `[text]` with none is text, as Pandoc reads it; a
  link whose text holds brackets is a link again. The tooltip is the
  destination, `<...>` and `file:` addresses included. Entities are drawn as
  their character, an escape without its backslash, sub and superscript
  raised and lowered, a hard line break marked at the end of its row, and an
  image alone in its paragraph is a figure with its caption.
- Tables keep their empty cells, fit every row to the header's columns, read
  `<br>` as a line break, and do not part a cell at a `|` inside maths or
  code. A cell is read as the prose is read, down to a link by its
  definition, an address in angle brackets, an entity, a footnote, a
  citation and raw TeX; a figure's caption is read the same way, where it
  drew its own marks and entities under the picture.
- The keys of a Markdown editor. `Enter` ends a list at an empty item,
  unnests an empty nested one, continues a task unchecked, opens a line above
  a heading from the head of its text and keeps the `>` inside a fence in a
  quote; `Backspace` after `## ` or a list marker takes the whole mark, and
  beside a rendered block opens it; `Tab` and `Shift+Tab` nest and unnest an
  item with its children. `Ctrl+B`, `Ctrl+I`, `Ctrl+E` and `Ctrl+K` read what
  the caret is in: they take a mark off from inside it, wrap the word at a
  bare caret, step out of a pair just typed and edit the link the caret is in.
  The heading and list buttons convert instead of stacking marks, and leave
  the caret in the block it was in. `Enter` is the editor's own key now, so a
  no-break space beside the caret survives it, where the host's own handling
  turned it into a plain space.
- A click on a bullet or a number puts the caret after the marker, a task's
  box is ticked wherever the task stands, and `Ctrl+click` follows a link
  (`Alt+click` where `Ctrl+click` adds a caret): an address opens outside, a
  relative path in VS Code, and `#heading` moves the caret to the heading. A
  paste that carries no text leaves the selection alone, where it wiped it,
  and a rule no longer shields the block drawn beside it from the pointer.
- What Pandoc reads and CommonMark does not is drawn: footnotes, citations
  and Quarto's cross-references, attributes (`{#id .class}`, an image's
  `width` applied), bracketed spans, raw TeX as the source it is, and the
  punctuation of `smart`, curly quotes, dashes and the ellipsis, by the rules
  of Pandoc's own reader, in prose, headings, table cells, captions and the
  outline, the source coming back under the caret. A maths block closes at
  its own closer and not at the next one in the file, a fenced div with no
  class is left bare instead of being drawn as a callout, and a heading
  written with a tab after its hashes is a heading.
- The export follows the editor in more places. The copy Quarto renders gets
  a blank line before a table or a rule written straight under text and after
  a line of dashes under an item, a heading or a setext underline set in a
  space or three is brought to the margin, a heading's closing `#` with no
  space before it is kept, a bare address is a link, and the YAML header is
  read as Pandoc reads it (`...` closes it, and a `---` over a blank line is
  a rule).
- Whitespace a reader drops is no longer drawn: spaces before a paragraph or
  a heading, the tab after a `>`, the columns of indented code, the indent a
  fence shares with its body. A `<?...?>` block is raw HTML like the others.
- Words beside a closed `---` are divided as the page divides them.
- Characters that draw nothing (a bidi override, a zero-width space, a soft
  hyphen) are named by a mark on the line the caret is on.
- Long documents. A caret move or a keystroke rebuilds the drawing of the
  blocks it reaches and keeps the rest: about 25 ms on a file of 22 800 lines
  where it was over 100. A document of callouts that never close no longer
  stalls the parse. The rendered equations kept in memory are bounded. A
  paragraph of twenty-four thousand asterisks opens: a run of twenty or more
  `*` or `_` is text, where the parser nested an emphasis per character and
  ran out of stack.

- A score's music can be handed over, as MIDI or as WAV, with nothing
  installed. Under the headphones in a score's rail a button writes that one
  score beside the document, named after the document, the score's place in
  it and its `T:` (`example 1 - Cooley's Reel.wav`, `example 2.mid`); the
  export button has grown two branches, Document for the HTML and the PDF
  as before and Audio for every score of the file at once, one file each.
  With the player open the rail keeps the headphones alone, and in a
  document with no score the audio rows are dim.
- The MIDI is the tune as the player sounds it. abcjs's own writer converts
  a tempo into quarter notes only when the metre's denominator is 8, so the
  file came out at twice the speed in 2/2 and 3/2, at four and six times in
  6/2 and at a quarter in 3/16; it subtracts the gap a staccato or a slur
  asks for without the cap the synth applies, so above about 95 beats to the
  minute, and 180 is what a tune with no `Q:` is given, a note ended before
  it began and hung for the rest of the file; and it sent every voice's
  instrument to channel 0, so a piece for two voices came out in one colour.
  All three are corrected here. The WAV is written from the same buffer the
  player sounds, through the piano the extension ships, so a file plays back
  as the editor plays it.

- Three Markdown buttons the toolbar was missing: strikethrough (Pandoc's
  `~~`, after italic), a task list and a quote (after the ordered list). The
  task button boxes the items a line already is, numbered ones included, and
  takes only the box off; the quote button quotes whole paragraphs, fences
  and scores, never half of one, and takes one level off a quote.
- Small caps, superscript and subscript buttons: `[word]{.smallcaps}`,
  `x^2^` and `H~2~O`, the three annotations the editor drew and no button
  wrote. Small caps works like the highlight, being the same bracketed span;
  the pair work like bold and italic, on the selection or the word at the
  caret and off again at a second press. They write what the readers read: a
  space inside a superscript goes in escaped (`x^a\ b^`, which is a no-break
  space on the page), because Pandoc raises nothing over a bare space, and so
  does a bracket at the head of the content, since `x^[b]^` is a footnote
  there. Two tildes are the strikethrough and one is the subscript, so the
  subscript button never writes a pair: over part of a struck word it writes
  its tilde, and over the whole of one, where Pandoc would keep the subscript
  and drop the strikeout, it leaves the word as it stands. The button draws
  what it does to the words: a lowercase a and the small cap it becomes.
- A highlight button, Pandoc's bracketed span `[word]{.mark}`, which the page
  writes as `<mark>`. It works on the selection or on the word at the caret,
  writes an empty span to type into where there is no word, and takes its
  class off again at a second press; where the words are in a span already
  the class joins that span's attribute instead of wrapping a second one
  round it, and the span goes with its last class. GitHub's `==word==` is a
  different spelling that Pandoc does not read, so neither surface here does.
- The word group is in the order the marks belong to: bold, italic,
  strikethrough, then superscript and subscript, then small caps and the
  highlight, so the pairs of punctuation stand together and the two
  bracketed spans after them, and the link and the inline code close the
  group as before.
- The toolbar stands in two rows, and six buttons for the six things a
  document holds that the bar had no button for: an equation, an equation
  block, a table, a picture, a footnote and a horizontal rule. They close
  the first row, after the quote, and the second row begins under the
  outline button with everything that switches the document as a whole:
  what a reader writes is above, what the document is set in is below. The
  equation button wraps the selection in `$…$` and takes the dollars off
  again at a second press; the equation block, the table and the rule are
  written on lines of their own, where the code block button writes its
  block: under the whole of the paragraph, score or table the caret is in
  and never through it, on the caret's line when that line is blank, and
  inside the quote or the list item around it, with the blank line the page
  needs. The table comes as two columns and three rows with the caret in the
  first cell, and the rule as `***`, the one form that may stand under a
  line of text. The picture button is the link gesture with a `!` in front,
  so a selected file name goes where the address goes and anything else
  becomes the text under the figure. The footnote button writes the
  reference after the words the caret is in, numbered with the lowest number
  the document has not used, and opens its note at the end of the document
  with the caret in it, since that is the only place Pandoc reads a note
  from.
- A code block button, and `Ctrl+Shift+C` (`⌥⌘C` on a Mac) for it. It stands
  first of the block buttons, across the toolbar's separator from inline
  code, so the two chevrons meet on the cut that separator makes: one marks
  words inside a line and the other makes the line a block. On an empty line
  it opens a block and leaves the caret after the opening backticks, where
  the language is typed (`abc` for a score, `python`), and `Enter` goes on
  into the block; with the caret in text the block opens under that
  paragraph; lines selected go into the block, under a longer fence when a
  fence is among them; from inside a block it takes the fences off. In a
  quote or a list the block keeps the `>` or the indentation, and in a task
  it stands at the item's column, where Pandoc reads it as the item's.
  `Enter` in a fence inside a task stands there too, where it set the new
  line four spaces past the box.
- The heading button opens a menu of Paragraph and the six levels, the one
  the caret's line is on ticked, and the ticked level picked again makes the
  lines a paragraph, where it used to step each line one level up and back
  to a paragraph after six. On an empty line it writes the hashes for the
  caret to type after. Every row names its key.
- A key for the block gestures that are worth one, all on one modifier:
  `Ctrl+Shift+0` to `Ctrl+Shift+6` for a paragraph and the six heading
  levels, the digit being the level, and `Ctrl+Shift+C` and `Ctrl+Shift+T`
  for the code block and the task list. The level a line already is takes
  its heading off, as its row does, and `Ctrl+Shift+0` makes a paragraph of
  whatever the line was. On a Mac they are `Cmd+Option`, where the system
  keeps `Cmd+Shift+3`, `4` and `5` for its screenshots. Each key is written
  in its button's tip and beside its row in the heading menu, as the tips of
  the bold, italic, inline code and link buttons name theirs. The bullets,
  the numbers, the quote and strikethrough have none, and their buttons name
  none: `- `, `1. ` and `> ` are so little to type at the head of a line
  that a chord buys nothing, and on Linux `Ctrl+Shift+U` is spoken for
  before any editor sees it, where the desktop's input method opens its `U+`
  prompt on that key.
- `Ctrl+B`, `Ctrl+I`, `Ctrl+E`, `Ctrl+K` and the block keys are the text's
  while the caret is in it and no longer reach VS Code as well: `Ctrl+B`
  set bold and hid the side bar at once. With the focus out of the text (a
  click in the margin) they are VS Code's again, `Ctrl+Shift+T` reopening a
  closed editor as it always did.
- A press on a toolbar button no longer blinks the line the caret is on. The
  source that line shows, the `##` of a heading or the stars of a bold word,
  went away while the button was held down and came back when it was let go:
  the button took the focus, and a document without the focus draws itself
  with nobody in it. No button of the bar takes the focus now.
- The list buttons do something on an empty line: they write the marker for
  the caret to type after, as the two new ones do, and under a paragraph
  they leave the blank line Pandoc needs before a list or a quote, where
  the editor would have drawn a list the page runs into the paragraph.
- The three list buttons are one drawing at last. The bulleted and the
  numbered ones had three thin rows where the task one had two thick ones,
  so at the size the toolbar draws they did not read as a family; all three
  now carry the task glyph's two bars, with a bullet, a 1 and a 2, and a
  box, in front of them. The two are called Unordered list and Ordered list,
  the words the format uses, where they were Bulleted and Numbered. The
  quote button joins them: two rows of text with the quote's rule down them,
  where it had three rows and a taller rule.
- The editor underlines what the page underlines. `[word]{.underline}` was
  drawn as plain text here while the page wrote `<u>`, which is a difference
  between the two surfaces and not a gap. There is no button for it: a
  bracketed span shows its own class as text in a reader that is not Pandoc,
  and an underline is the typewriter's italic, which this editor's Latin
  Modern has no use for. What a document carries is read all the same.

- `Ctrl+F` opens the search as a row under the toolbar, in the editor's type
  and brass: a click in its field types there, it counts the matches ("3 of
  12"), keeps case, whole word and regular expression as buttons, replaces
  one or all, and closes with `Escape` or its button. The field typed into
  nothing before, nothing closed it, and it did not open at all unless the
  text had the focus. A drop-down of the toolbar opens over it.
- The outline lists the whole of a long document, reads each heading as the
  editor draws it (a closing sharp kept, attributes left out, maths set), and
  is painted when the typing rests instead of at every key.

- A highlight is the document's own colour now and not the browser's. It
  was pure yellow with black letters, which is what `<mark>` is left to
  itself, and on the dark theme that cut a hole in the page; it is a wash of
  butter over whatever ground the document has, lighter on the dark side,
  with the words in the ink the rest of the line is in. The editor, the
  exported page and the PDF all mark a word the same colour.

- With the LaTeX font on, every word a score carries is set in it too: the
  title, the part labels, the composer, the tempo, the lyrics, the chord
  symbols, the annotations, the bar numbers and the triplet figures come out
  in Latin Modern, in the editor, on the exported page and on paper alike.
  They keep the sizes abcjs gives them and the staff keeps the height it had,
  so a score is the drawing it was in the face the document is read in; the
  roman being the wider face, a title that hangs past its staff hangs a little
  further. A document set in the usual Markdown font is unchanged.
- The words a player reads off the staff (cresc., dolce, poco a poco) are
  drawn a little larger than the point size abcjs gives them, which is what
  keeps them the size they look now: they are the one thing on a staff abcjs
  sets in a sans, and a serif put in its place at the same size reads a fifth
  smaller because its lowercase is shorter. Chord symbols are read off their
  capitals and keep the size they had.
- On paper this settles which fonts a score's words are printed with. With
  none named they were left to whatever the exporting machine had in place of
  Times New Roman and Helvetica, so the same .mdm printed on two machines gave
  two documents. What goes on the page now is the face this extension ships,
  and nothing else.

- A PDF printed without TeX has the page's ground to the edges of the sheet,
  where the margins came out white, and a score breaks between two of its
  staff systems where the sheet runs out, as the typeset PDF breaks it,
  instead of going on to the next sheet whole and leaving the foot blank.
- A typeset card of code leaves the page's air above its first line and
  under its last, on every page it runs across, where the first line stood
  against the card's edge.

- Nothing typed is lost to the other side of the file. `Ctrl+Z` no longer
  undoes what the host wrote (the header button's header, the language the
  hyphenation menu writes); a change made by the text editor beside this one
  while a keystroke was still held back is merged with it instead of being
  written over, and lands where it was made, the carets staying on their
  rows; `Ctrl+S` waits for the keystrokes not yet sent; a header typed into a
  file that had none stays on screen with the headers hidden; and the file is
  written over the stretch that changed instead of being rewritten whole. A
  file that is nothing but a header keeps its own bytes, where opening it
  rewrote it and left it dirty. `Ctrl+Z` after a line put in among blank
  lines (`Enter` on an empty line, the code block button there) no longer
  takes one line more with it, on screen and in the file: inside VS Code the
  editor and the workbench both undo, and each put the change at its own end
  of the run. `Ctrl+Y` no longer writes it twice.
- With the YAML header hidden, blank lines typed at the top of the text
  stay there: the header kept every blank line under it, so an `Enter`
  there went into the file and never showed.
- A click into a document that did not have the focus places a caret and
  selects nothing, a small wobble of the hand between press and release
  selects nothing either, and a double click selects the word: the drawing
  no longer changes under a pressed button.

- The numbers in the margin stay in one column beside a list, and no longer
  move when the caret goes into an item. A rule's number stands beside its
  stroke, which is drawn in the middle of its row as the page draws it,
  where it fell onto the number of the line under the rule; a task's number
  stands beside its words, where the row of a task grew and left the number
  above them; and a rule or an empty block in a quote or a list keeps its
  number in the column.
- The caret on a blank line is the size of the prose's, where one above a
  heading stood as tall as the heading.
- A row of prose in the roman face keeps its height with a mark hidden in
  it, where it stood a pixel taller and the text below moved as the caret
  came and went.
- The arrow keys step over a blank row instead of skipping it, and the view
  no longer jumps when the caret passes a heading: the row heights the
  editor works from are measured on the prose alone, where a heading in the
  sample made every row read taller than it is.
- A click lands on the line it was aimed at in a document with pictures,
  where the rows above an image that had not loaded yet were measured short
  and the click fell a line or two low. A line is measured again when its
  picture arrives.
- The description of `mdm.frontMatter` said the header was spliced back "on
  every save"; it is on every edit.
## 0.6.0

- The prose is justified, and a toggle in the toolbar sets it back to a ragged
  right. Every line of a paragraph but its last reaches both edges, the way a
  printed page is set; headings, code, equations, tables and scores are not
  touched. It is the same line breaking either way, since the spaces are
  widened after the line is filled and not before. `mdm.textAlign` holds it,
  and an export carries it to the page and to the paper.
- An export that cannot find what it needs now says what to install and
  carries a button to the page it is installed from, instead of naming a
  program and leaving the address in the log. There is one for Quarto, one for
  TeX and one for the programs a PDF draws its scores with. Quarto is also
  looked for in the folders its own installers write, so a Quarto installed
  while the editor was open is found without restarting it.
- A normal Chrome installation on Windows is found in the per-user and system
  application folders. It used to be searched only by the command names used
  on Linux, but Chrome's Windows installer does not put one of those on the
  `PATH`, so PDF export incorrectly said that Chrome was not installed.
- A PDF asked of a computer with no TeX is printed from the exported page
  instead of refused. It is a real PDF with the document's own look, scores
  and equations included, and the notice says it was printed rather than
  typeset and how to get the typeset one. Nothing is installed for it: the
  same headless Chrome the filter already engraves scores with does the
  printing.
- Printing a PDF through Chrome uses a fresh temporary browser profile, so it
  still works while the reader's normal Chrome is open. On Windows the first
  print could work and a later one exit with code 21 without writing a byte,
  because the headless process tried to take over a profile another Chrome
  already held. The private profile is removed after either success or failure.
- The notice that explains a PDF was printed from HTML because TeX is missing
  offers **Don't show again**. It disables `mdm.showPdfFallbackNotice`, a new
  setting that can be turned back on at any time; only the notice is hidden,
  while the PDF is still made and the route is still written to the MDM log.
- A list written straight under a line of text is a list on the exported page
  and in the PDF, as it is in the editor. Pandoc's Markdown wants a blank line
  before a list and read the text and the items as one paragraph with the
  dashes written into it; the export now gives the copy it renders that blank
  line wherever the editor starts a list, and the document is not changed.
- A PDF export that fails no longer leaves an empty `<name>_files` folder and
  an `mdm_cache` folder beside the document. Only the folders that export made
  are removed: one that was there before stays, and so do the LaTeX files that
  say what went wrong.
- Exporting HTML + PDF renders the page first and the PDF after it, each on
  its own. Quarto gives up a render of the two formats at the first one that
  fails and leaves the page it had begun without its equations set and without
  the editor's look, and that page was printed into the PDF when there was no
  TeX, and kept as the HTML whenever the PDF failed. The page is finished now
  before the PDF is tried, whatever becomes of the PDF.
- The exported page is set for paper when it is printed, which is a reader's
  Ctrl+P as much as it is that PDF. The page is scaled onto the sheet rather
  than re-flowed into it, so the prose, the engravings and the cards keep the
  proportions they have on screen and the text block is the one TeX sets. A
  score wider than the measure is fitted to it instead of being cut at the
  edge of the paper, and the audio transport, the scrollbars and the copy
  button are not drawn.
- Consecutive sheets of a PDF printed through Chrome leave 2.5 cm above and
  below their text. The padding formerly put on the document body reached the
  first and last edges but Chrome dropped it at automatic page breaks, where
  one line could end 15 pt from the foot and the next begin 13 pt from the
  head. The margin now belongs to the physical page, which Chrome repeats.
- A block of code that runs on past the foot of a printed sheet opens the next
  sheet with the same room above its first line as where it begins. Chrome
  gave a box broken across two sheets its padding only once, so the code went
  on with its first line against the edge of its card: 1.0 pt from it, where
  the card leaves 7.2 pt above its first line.
- A PDF exported through Chrome, when TeX is unavailable, keeps Latin Modern
  prose at the same reading size as an inline equation. Chrome kept the
  adjustment in the HTML but discarded its inherited `font-size-adjust` while
  writing the PDF, leaving words at 9.96 pt beside maths at 12.05 pt. The same
  x-height adjustment now belongs to each embedded font face, which Chrome
  preserves on paper: 12.20 pt beside 12.05 pt in the regression document.
- A page carries the document's own name, in the browser's tab and in the
  properties of a PDF printed from it. A document whose header the editor is
  hiding used to lose its title there and come out named after a temporary
  file of Quarto's.
- The buttons of a block stand in the margin right of the text, beside every
  score, display equation and block of code: the copy over the headphones on a
  score, the copy alone on a block of code, and a copy button on a display
  equation, which had none and copies the formula written between its `$$`.
  They show while the pointer is on the block and while its source is open,
  and a score's headphones stay up for as long as its player is open. A
  block's buttons stay where they stood when its source opens, beside the top
  of the block, instead of going down with the drawing under the source. A
  score's two used to sit in a strip of 28 px over every score, which put air
  between a paragraph and its tune that the exported page does not have, and
  the copy of a code block rode the top corner of its card. Nothing of them is
  part of the document now: a block is as tall as what it draws and the column
  as wide. Where the buttons of a short block reach down beside the next
  block's, the ones of the block under the pointer are drawn on top, then the
  ones of the block the caret is in.
- The toggle that sets the prose ragged works as the one that aligns the
  scores: it is never lit, and its drawing names what a click does, rows flush
  left while the text is justified and the justified rows while it is ragged.
  The score fill menu is lit while a fill is on, as the hyphenation menu is
  while a language divides the words.
- The link on a heading of an exported page stands in the margin. In the flow
  it was an invisible box 24 px wide at the end of the last line, enough to
  send a heading that filled its line onto a second one where the editor keeps
  it on one.

## 0.5.6

- Prose words are kept whole at a line ending until a language is chosen from
  the hyphenation menu in the toolbar. Choosing one turns division on and
  writes that language into the `lang` field of the document's YAML header,
  adding a header when the file has none, which comes up hidden: the button
  beside the menu is what shows it. What divides the words is Liang's pattern
  algorithm over the tables hyph-utf8 publishes, ten of them carried with the
  extension: German, English, Spanish, French, Italian, Dutch, Polish,
  Portuguese, Russian and Ukrainian. A document in another language, or one
  whose header names none, keeps its words whole. Nothing is installed and
  nothing is fetched.
- The hyphens are visual. Only the opportunities are marked, with a soft
  hyphen that paints at a wrap, never enters the text and goes as soon as the
  word fits again, so editing, copying and saving give back the document that
  was written.
- The division belongs to the document. A reader keeps documents in several
  languages, so `mdm.hyphenation` is where a document starts and each document
  then remembers what it was left on, kept by the extension under the
  document's URI rather than in the file or in `settings.json`. The five
  hundred used most recently are kept, and the memory goes by path, so a file
  renamed or moved starts again on the setting.
- An export divides the words the document it came from divides, in HTML and
  in PDF. On paper the work is TeX's own: asked for division, the preamble
  gives raggedright a finite right stretch, since infinite stretch makes a
  short line cost nothing and TeX then never needs a discretionary hyphen.
- Every block keeps itself whole as the editor is made narrow, and what no
  longer fits is reached by scrolling that block instead of being made smaller
  or broken. A score is drawn at the size it is engraved at whatever the width
  of the pane: it used to be scaled down with no floor, to a staff of 2.8 px a
  space at a 260 px column while the prose beside it stayed at 16. A line of
  code, of ABC, of TeX or of YAML keeps the line it is written on, and the
  block scrolls sideways to the end of it, which is what the exported page has
  always done with a block of code. The prose goes on rewrapping, because that
  is what prose does.
- The scrollbar of a score is drawn under the music and not over it. abcjs
  states a height on the box it engraves into, and a bar inside a box of a
  stated height is taken out of the content: it covered the bottom 9.6 px of
  the drawing at a 520 px pane, which is the space under the staff and, on a
  score with words or a second voice, the words or the voice.
- The caret is drawn to the letters of the row it stands in, accents included,
  and no more. It used to be the height of the row's text box, which in Latin
  Modern is a good deal more than the letters: 12 px over them in a line of
  prose and nearly 2 under their descenders.
- The three backticks of a fence, the pair around a run of inline code and the
  $ and $$ of an equation are drawn in the brass of the numbers in the margin.
  They say what the number says, that what follows is not prose.
- The editor no longer slides sideways under a scrollbar with nothing to show.
  The labels of the toolbar buttons are laid out whether they are showing or
  not, and on a narrow pane the ones near the right edge hung past it, which
  was enough to make the whole page scrollable: 68 px of blank page beside the
  text at a 420 px pane.

## 0.5.5

- A score on paper is engraved at the size the editor engraves it: one CSS
  pixel of the drawing, which Chrome prints at 0.75 bp, to a sixteenth of the
  body's em. The filter used to ask Chrome for a staff 703 px wide and then
  scale the drawing into the measure, a second scale over the first, so the
  notes on paper stood at neither the editor's size nor any size the document
  had asked for. The staff lines lose the half-pixel stroke drawn under them,
  and the printed engraving carries no `%%staffwidth` of the filter's own, so
  what the source asks for still decides.
- The exported page engraves at the width the editor engraves at. It used to
  ask for a staff the width of the column, 820 px against the editor's 740,
  and a responsive SVG scales its whole drawing, so every note and every word
  on a page came out 11% larger than in the editor. A `%%staffwidth` in the
  source still decides, and a narrow score is still not stretched.
- The column follows the pane, whatever the document holds. `.cm-content` is a
  flex item, and a flex item is never narrower than its min-content, so the
  widest thing that could not wrap set the column: on example.mdm the display
  equation of the string, 579 px, so under about 680 px of pane the prose was
  set at 579 while the page set it at min(820, pane - 100), and the whole
  document scrolled sideways. What is wider than the column is its own box
  now, and a display equation on the page scrolls sideways inside it the way
  the editor already draws one.
- The fill under a score gives way before the drawing does. A filled score
  sits on a card the width of the column whose side padding is spent first, so
  a score is drawn at the same size with a fill as without one. The fill used
  to keep its 0.8em and take it out of the drawing as soon as the column was
  narrower than both, 574 px against 600 in a 600 px column, and on the page
  it hugged the drawing and took its padding out of it, 714 px against the
  editor's 740.
- The words a score carries keep the sizes abcjs gives them, and the prose's
  `font-size-adjust` no longer reaches them. The adjust is inherited and
  abcjs's faces are not the prose's, so the staff's words were being redrawn
  at an x-height meant for another face.
- The README the Marketplace shows opens on a clip of the editor at work and
  carries a picture of a score block as the editor draws it, in place of the
  two screenshots it had. A still picture says little about an editor whose
  point is what happens while you type.

## 0.5.4

- The document is set in Latin Modern Roman, the face TeX sets a document in.
  The extension carries it, four woff2 files of 191 KB: nothing is installed
  for it and no LaTeX is involved. It is the drawing the equations were
  already in, KaTeX's own faces being Computer Modern and Latin Modern being
  Computer Modern redrawn as OpenType, so the words and the maths of a page
  read as one design instead of two. A toolbar button hands the text back to
  the interface sans of the system, and the choice persists as `mdm.textFont`.
- It is drawn at the reading size the sans had. What a reader sees as the size
  of a text is its x-height, and Latin Modern's is 0.431 em against the sans's
  0.528, so at the same nominal size it reads about a fifth small and leaves
  the headings, the maths and the words on a staff looking oversized beside
  it. The page is set at the sans's x-height instead, which keeps the
  proportions it was designed with and leaves KaTeX's 1.21, made for exactly
  that measurement, landing within 2% of the prose.
- On paper the roman is drawn at that same x-height. fontspec's Scale is the
  lever font-size-adjust is on screen: `\f@size`, and every length hung from
  it, stays where it was and only the glyphs grow. Left at Latin Modern's own
  0.431 the paper's roman read a fifth smaller than the maths set into it, the
  words at 9.96 pt against formulas at 12.06, measured on example.pdf. The two
  bold files take a Scale of their own, since the editor weighs each face by
  its own x-height and under one Scale for the four the bold stood 3% taller
  on paper than on screen. Under pdfTeX there is no fontspec to scale with and
  the maths still comes out about a fifth larger than the words: that is the
  one engine this does not reach, and not the one Quarto renders with.
- The headings take one ladder, the same in either face and on the three
  surfaces: 2, 1.5 and 1.25 at the top, which are the sizes VS Code's own
  Markdown preview gives h1 to h3 and the levels a document written in
  Markdown is headed with, and from there each level halves what the one above
  stands over the body, so `###### Heading` and `**Heading**` draw the same.
  The rule under h1 and h2 hangs from the baseline of the heading's last line
  rather than from its depth, so a heading with descenders no longer pushes it
  down. And the air the page leaves around a heading is the air the editor
  leaves: six levels, each over a line of prose, measured 458 px from the
  first heading to the last line on the page against 573 in the editor.
- The level a heading is written as is read off the class instead of assumed,
  so a `#` is a \chapter under report, book, memoir, scrreprt and scrbook, a
  \part under `top-level-division: part`, and a \section elsewhere. A sixth
  level reaches the paper as a heading with its label instead of stopping the
  PDF with titlesec's "No format for this command", and a chapter stands where
  an article's `#` stands, where the class's own shape had put its baseline
  6.05 em under the top of the text against 1.82.
- Only the text moves. The toolbar, the menus and the outline panel keep the
  interface sans, and code, the numbers in the margin and the source of an
  open block keep their monospace.
- An export carries the face to the page and to the paper. The four faces ride
  with a page only when that page is set in them, and on paper the preamble
  stops pushing LaTeX to the sans and leaves it in the Computer Modern it
  already is, where the maths needs no compensation and loses the 1.21 it
  carries beside a sans.
- The toolbar is cut into groups by what a button touches: the page it is
  painted and set on, the score, and the playing.
- `mdm.followMusic` is now `mdm.followPlayhead`. The playhead is the thing
  that moves and the thing the page is chasing, and the tooltip is one verb
  and its negation. Anyone who had set the old id goes back to following:
  nothing migrates it. Its lamp lights while the page is NOT following, which
  is the convention of every other toggle on the bar, the setting that was
  asked for rather than the one that came with the editor.

## 0.5.3

- A page exported on the dark side carries the dark side's own fallback
  palette. The ten slots the editor paints code with had one fallback set for
  both sides, stackoverflow-light's, so a dark page with no palette behind it
  came out with the dark side's ink, #d4d4d4, over a ground mixed from the
  light side's #f6f6f6: light grey on near-white, with nothing readable on it.
  That was every export made from an editor held to dark while VS Code was on
  a light theme, and every `bin/mdm render -M mdm-look:dark` from a terminal.
- The code card on the dark side is lifted 4% of the ink off the page instead
  of sunk into the theme's own background, which is the step the editor draws.
  Under a theme whose editor is near black, and Dark 2026 is #121314, a block
  of code read as a hole in the sheet.
- An export made while the editor is showing MDM Light, MDM Dark or MDM White
  is dressed in that look. The editor refuses VS Code's palette outright while
  one of its own is on and the export did not, so a document read in MDM Dark
  came out wearing whatever theme VS Code happened to have on: the ground, the
  code card and all ten syntax colours differing between the screen and the
  page.
- The text column of the exported page is the editor's measure. `width: 100%`
  inside Quarto's grid resolved against a track of 802 px and never reached
  the 820 the maximum allowed, and eighteen pixels is a word: example.mdm's
  first paragraph reached "LaTeX" in the editor and only "emphasis" on the
  page. They break in the same place now, and a test walks the paragraph
  character by character to say so.
- A quotation on the page is indented from its bar by the editor's 14 px.
  Quarto stamps `.blockquote` on it, Bootstrap gives that class a padding of
  its own, and its 1rem is Quarto's 17 px rather than the body's 16.

- A line of the page ends on the word the editor ends it on. CodeMirror
  wraps with `break-spaces`, in which the space after the last word of a line
  takes room and has to fit, while a page lets that space hang past the edge:
  a word ending within a space of the margin stayed on the page's line and
  went down one in the editor. Measured on example.mdm with the column at
  820 px, "The boundary" ended 1.05 px inside it. The editor wraps with
  `pre-wrap` now, which keeps every space the source has and lets the last
  one of a line hang, and the test walks every paragraph of the two surfaces
  line by line.

## 0.5.2

- The caret keeps its place in its line while the outline panel opens and
  shuts. The panel is a flex sibling of the text, so opening it, closing it or
  dragging its sash moves the whole column sideways without touching a line of
  the document, and CodeMirror draws the caret as a box of its own placed from
  coordinates it measured against the geometry that was there before. For four
  painted frames after the panel moved, the caret stood where the column used
  to be, which coming back from an open panel is 93px left of its line, out in
  the dead margin past the number. The measure is asked for where the width is
  written now, and spent in the same frame, so the wrong position is never
  painted at all.
- A toolbar toggle says whether the page follows a sounding tune. A score can
  be longer than the pane and worth listening to while the document around it
  is read, and there was no way to ask for that: the page went with the music
  and that was the whole of it. On by default, so nothing changes for a reader
  who never touches it; off, the music never moves the page, not when the
  sounding system leaves it, not at a play made with the score under the fold,
  and not at a scrub of the progress bar. It sits with the other things that
  are set once and left, after the alignment toggle, since it says what the
  editor does with a tune rather than what this tune is doing, and it is worth
  setting before a player is open at all. Turning it back on brings a sounding
  tune under the pane at once. The setting is `mdm.followMusic`.
- The page moves only when the staff system that is sounding would leave it.
  Two things used to keep a reader waiting for a page they could not read. The
  first was that the page turned at the crossing from one system to the next
  and nowhere else, so a reader who could not see the head had a line of music
  to wait through; that rule was paying for the one case it protected, and the
  toggle pays for it now, so the follow is asked every frame instead. The
  second was the guard that decides whether the page is already where it
  should be, which wanted the head clear of both edges by 24px and so took a
  system resting a dozen pixels off an edge, whole on the pane and perfectly
  readable, and threw the page half a pane to centre it. What it asks now is
  that the band the cursor stands in, the reach of the whole staff group,
  shows top to bottom: a system showing whole is one the reader can follow,
  wherever on the pane it happens to sit. A score that fits the pane is still
  never scrolled, the page is still while a line of music is played, since the
  head does not go down the page inside a system, and a pause hands the page
  back for good.

## 0.5.1

- Every glyph of the chrome is drawn in brass: a button of the toolbar, the
  copy and the headphones in the corner of a block, the whole transport of the
  player row. One colour for everything that can be pressed, at rest and under
  the pointer alike, so a control reads as a control before it is read at all,
  and what a control is doing is said by the ground under it: the light wash
  under whatever is pointed at, the state weight under what is held or
  sounding. Hover no longer brightens a glyph and a held state no longer
  repaints one, since the ground has already said both. It is not the accent
  itself, which reads loud on a near-white page and yellow on a dark one, but
  that accent with two fifths of its chroma taken out at the same lightness,
  which leaves the accent to mean what it means. The numbers in the margin are
  the part of the chrome nobody presses, so they take an ink of their own, the
  same idea carried to the 4.5:1 that governs text at 11px with a third of its
  chroma out again: grey enough to read as furniture, and still the amber the
  rest of the chrome is written in. Neither colour is written by the theme, so
  a palette cannot take the chrome with it. The copy in the corner of a block
  is drawn a little larger, since two thin rectangles carry less ink than the
  solid band of the headphones beside it at the same box, and the headphones
  in the player row are drawn at the size of the pair on the block they echo.
  The player's glyphs are filled and no longer stroked: every shape abcjs
  draws there is a filled one, so the stroke added half its width all the way
  round the outline and made the transport read heavier than the row above it.
  The exported page is drawn the same way.
- The first three entries of the theme menu are MDM Light, MDM Dark and MDM
  White, and they are the editor's own looks. What sits under them is the list
  of colour themes installed in VS Code, by their own names, so "Dark" read as
  one of those rather than as this editor's dark. They are painted as their
  names say now: a palette read off the VS Code theme was still spent on them
  whenever that theme happened to sit on the same side, which made MDM Dark
  under Monokai a different editor from MDM Dark under Tomorrow Night, and
  picking one of the three takes the palettes the extension bakes in, whatever
  VS Code is wearing. Follow VS Code and the named themes under it are the
  entries that bring colours from outside. The ground of the dark one is no
  longer Monokai's either: its syntax colours are Monokai's own, taken from
  the theme VS Code ships, but its #272822 is a warm olive, and MDM Dark
  stands on the editor.background of Dark 2026, #121314, which is what the
  text editor beside it stands on. The setting is unchanged, so a
  `"mdm.theme": "dark"` already written down still means what it meant. They
  select in a colour of their own as well, the brass of the accent at a
  quarter strength on the light side and a third on the dark one, half that
  out of focus: a theme's selection belongs to that theme's side, and MDM
  Light inside Dark Modern selected in Dark Modern's blue on paper.
- A selected letter keeps its contrast, whatever colour it is taken in. The
  selection layer is drawn above the text, since a card is opaque and a
  selection behind one is hidden under it, and laid over the words it counted
  on the theme's selection colour being translucent, which VS Code's own
  themes do not give it (#add6ff in Light Modern, #264f78 in Dark Modern).
  Every letter a selection took came out as a solid box, the four notes
  Ctrl+D picks in a tune among them. The layer is blended into what is under
  it instead, multiply on a light page and screen on a dark one, which tints
  the ground and leaves each letter readable whatever the alpha.
- A dark block of code sits on the material the outline panel is drawn in
  instead of in a hole. The card took `editor.background` itself on that side,
  the colour VS Code paints behind the same code, which put it a step darker
  than the page the way a notebook draws its cells; under a theme that draws
  its editor near black there is nothing under that to be darker than, and the
  block read as a hole at the bottom of the page. It is the ink carried 4%
  over the page now, the mix the outline panel is already drawn with, so the
  code sits a step lighter than the prose on the dark side and a step darker
  on the light one: the step is made of ink, and the ink changes ends.
- The word that names the language of a fence is drawn in the brass of the
  notes, on every fence and not only on the score fences. It is the one thing
  on that line that says what the block is, and it took the theme's name
  colour, which said as much about it as the grey of the backticks around it
  did.

## 0.5.0

- The player opens in the toolbar, as a row of its own under the buttons,
  instead of under the score it plays. A score can be a page long, and on one
  of those the bar was off the bottom of the pane while the music was on
  screen: playing meant scrolling to the foot of the engraving, pressing play
  and scrolling back up to read what was sounding. The row is there whatever
  the reader is looking at, the score scrolled clean out of the viewport
  included, and it is as wide as the pane, so the progress is worth scrubbing
  on a long tune. Which score is playing is still said where it can be seen:
  the headphones of that block stay lit. The row is drawn flush on the
  toolbar's own ground rather than as the card-coloured pill it was, since
  card material means source in this editor and the player is chrome; its
  tooltips point south with the toolbar's; and its quiet ink comes off the
  chrome's --mdm-ink rather than the code palette, which on a dark theme had
  been drawing the player's glyphs brighter than the buttons a row above
  them. The row follows the pane as it is dragged, and past the widths where
  everything no longer fits it gives up the volume slider first (the mute
  stays), then the clock, then the volume altogether; play, stop, repeat and
  the progress never go. The row is chrome, so it takes its height off the
  top of the pane and the text moves down with it and back up when the player
  closes; what does not move is the reader's place in the document, since a
  row that held the page still would be paying for its own height out of the
  line and a half at the top of the pane. Beside repeat sit the same
  headphones the corner of the score carries, lit the way that one is lit
  while its player is open, and they do the same thing: the player can be shut
  from the bar without going to look for the block again. Dragging the
  progress head brings the pane to the part that is sounding, so a scrub
  through a page-long score is something you can watch, and a tune left to
  play is followed the same way: the page turns at the crossing from one staff
  system to the next, and only there, so a score that fits the pane is never
  scrolled, the page is still while a line of music is played, and a pause
  hands it straight back. What the music never does is take a page the reader
  has gone to: the system a tune starts on is taken as read rather than
  revealed, and a score scrolled clean out of the viewport is one the reader
  has left, so it plays on unfollowed until it comes back within the pane's
  reach. The exported page is unchanged: it has no toolbar, and its bar stays
  under the score.
- The lines of the source are numbered in the margin. The number rides on the
  line itself, in an attribute the stylesheet prints, and not in a gutter: a
  gutter of CodeMirror's is a column at the head of the scroller, and the text
  of this editor is a centred column, so the two would stand as far apart as
  the pane is wide. A paragraph that wraps carries one number for all its
  rows, the way a line of a text editor does, and a block that is drawn
  instead of its source is numbered by the line it starts at, on the cover
  over that source, until a caret opens the block and every line of it comes
  back numbered. What the numbers count is the file's lines and not the
  editor's: with the YAML header hidden the editor's first line is not the
  file's first, so the host says how many lines it kept back and the numbering
  starts from there, which is what makes a line read the same here as in the
  text editor beside it on the same file. The number stands in the middle of
  the row it counts, its box taking the line's own line height: handed the
  line's ratio to inherit instead, the number's 11px multiplied it into an
  18.7px box in a row of 27.2 and 14.3 in a heading's row of 41.6, and every
  number rode at the top of its row.
- A file with CRLF line endings is edited like any other. That is what a .mdm
  written on Windows has, and the editor is CodeMirror, which splits an
  incoming text on any of the three line breaks and holds no CR at all, so a
  CRLF file handed over as it was came back LF, while the host's own view of
  the document came back CRLF (VS Code gives an extension the lines joined
  with the document's ending, whatever was written into it). The two texts
  never agreed again: every keystroke was read as a change and echoed back,
  and the echo rewrote the document from the first CR on, which threw the
  caret to the end of line 1 and left one blank line more behind each time.
  The text that travels between the host and the editor is LF now, and the
  ending of the file, which only the host knows, is put back on whatever is
  written to it.

## 0.4.2

- The formulas of an exported page are set by the vendored KaTeX, the same
  engine the editor draws them with. Quarto's default for the HTML is
  MathJax, fetched from a CDN: the page needed the network to show a formula
  at all, and the formulas it did show were not the editor's, since MathJax
  sets them to other widths and the same paragraph broke at a different word
  on the page than on screen, which is the one thing the export is supposed
  not to do. The filter leaves each formula as its own LaTeX inside a
  `span.math` and sends KaTeX, the faces its stylesheet names and a script
  that reads the formulas back and sets them, along with the page as an HTML
  dependency, which is what `embed-resources` takes into the file.
- An SVG figure is printed to the PDF by the headless Chrome that engraves
  the scores. LaTeX cannot read an SVG, and Quarto converts one with
  rsvg-convert, a program it does not ship and does not look for until the
  render is under way: without it the render died there, so a document with a
  drawn figure in it had no PDF at all on a machine carrying everything the
  editor itself needs. The page Chrome prints is the size of the drawing, so
  what comes out is the drawing and nothing around it, and it is not trimmed
  to its ink the way a score is: the white an author left around a figure is
  part of the figure. Without a Chrome the image is left as it was and Quarto
  tries its own converter, as it did before.
- A heading on paper gets the air the page leaves over its rule. The rule sat
  0.19 em under the ink of a 2 em heading in the PDF against the 0.625 em of
  the HTML, measured on the pixels of both, and read as stuck to the text.
  The page spends the padding of the heading plus the half of its leading
  that falls under the text; paper has no leading under a last line, so the
  whole gap is skipped now. Only under KOMA, the class a document that names
  none is given: a standard class rules its headings through titlesec, whose
  own spacing already leaves as much.

## 0.4.1

- The export is named after the document, whatever its extension. The copy
  the render works from, and everything it leaves behind, were named by
  taking `.mdm` off the end of the document, which takes nothing off
  anything else: a `.md` opened through "Open With" came out as
  `notes.md.qmd`, `notes.md.html` and `notes.md.pdf`, its own extension in
  the middle of every name. What comes off now is the extension that is
  there, and a `.mdm` is named as it always was.
- A figure named by an absolute path reaches the exported page. Quarto
  rewrites the src of an image that sits outside the render directory into a
  relative one by dropping its leading slash, so `/home/me/fig.svg` came out
  of the HTML as `./home/me/fig.svg`, which points at nothing: the figure was
  missing from the page and the PDF died in LaTeX looking for a file of that
  name beside the document. That is what a figure drawn by another project
  looks like from here. The filter copies the file into the cache it keeps
  its own drawings in, under the digest of its contents, and points the image
  at the copy, a path inside the render directory that both formats carry the
  way they carry a figure written beside the document.

## 0.4.0

- Tables are drawn. A pipe table was the one block the editor still showed
  as its source; it is a block widget now, under its source lines the way a
  score or a display equation is. The cells are set with the marks and the
  maths they carry, each column takes the alignment the second row asks for,
  and a caret in the table brings the pipes back, in the monospace grid the
  columns line up in, with the drawing left below as the live preview. A
  click lands on the cell it was on.
- An image named by an absolute path is shown. A figure drawn by the code of
  another project lives wherever that project keeps it, and every path that
  was not a URL used to hang from the folder of the document, so an absolute
  one came out as that folder with the path glued behind it. The webview is
  handed the root of the document's filesystem as a second base, and is
  allowed to read from it, whenever the document is a file on disk.
- A figure carries the pointer, since a click on it opens its source, as it
  does on a score or an equation.
- Opening a drawing no longer scrolls the document out from under the click.
  The source that opens is line after line of text the drawing did not take,
  so everything under it moved down: on a table of eight rows whose head was
  off the top of the pane, the line the click landed on opened 182 px from
  where the cell had been. The height of the click is held instead.
- A copy is answered in the brass the chrome is drawn in. The pulse was a
  blue of its own, the last colour left in the editor that came from
  somewhere else; it is the top step of the same ladder now, at the weight
  the old tint carried, so a copy speaks the colour of the button that asked
  for it.
- A thematic break with a line of text straight under it no longer breaks
  the export. The editor draws a rule there and Pandoc read the opening
  fence of a YAML metadata block, which ran to the next `---` and took a
  score into it; the render died in Quarto's reader. The copy that is
  rendered gets the blank line the two dialects need, and the document never
  does.
- A long score goes down the page as one clipped image per staff system,
  stacked into the drawing it was cut from, so a page break can fall between
  two systems instead of throwing the whole engraving onto the next page. A
  score taller than the page used to have nowhere to go at all.
- The word AUTHOR that Quarto sets over the name is gone from the HTML.
  LaTeX's title block writes no such word, so the two exports disagreed
  about what the page says, and its height was most of what left the author
  adrift under the subtitle.

## 0.3.0

- A PDF export is engraved by the engines the editor itself draws with. The
  scores used to go through abcm2ps and the equations through LaTeX, both
  somebody else's shapes, so the paper and the screen disagreed about what
  the same source looks like: different figures on a time signature,
  different weight on a radical. The filter now loads the vendored abcjs and
  KaTeX into a headless Chrome and prints, so the score in the PDF is the
  drawing the editor shows and the formula is KaTeX's own, radical for
  radical. Vector throughout, with the fonts embedded.
- An inline formula takes the width the browser measured for it and sits on
  the text's baseline, lowered by the depth KaTeX reports, so it no longer
  pushes a line break somewhere the editor does not break.
- Neither Chrome nor anything else is required to keep working. Without a
  Chrome, or without `pdfcrop`, the render says in the log which tool it
  missed and falls back to what it did before: abcm2ps for the scores, LaTeX
  for the maths. `mdm-engraver: abcm2ps` in the YAML picks that path
  outright, and `mdm.chrome` points at a browser the PATH does not carry.
  The export's pre-flight stops a PDF with scores in it only when the
  machine has neither engraver.
- The page number came out black on the dark side, on the dark ground. The
  folio is set by the output routine, which the ink of the look did not
  reach; it takes the ink of the side now, under both the standard classes
  and KOMA.
- The staff lines were stroked at 0.7 pt, which is 0.93 of a pixel at 96 dpi:
  a viewer that snaps thin strokes kept or dropped each line by where it
  landed, and whole staves came out of the PDF with a line or two missing.
  They are 0.9 pt now, past that grid, and the width is part of the cache key.
- The rest of the page moved closer to the editor as well: the maths in New
  Computer Modern Book at KaTeX's 1.21 scale, with operators in the upright
  serif of the family; inline code on a breakable chip of the card material;
  every score inside a band with the editor's 1.5 em of air; the quote with
  the editor's left border; and the thematic break as its full-measure
  hairline.

## 0.2.4

- The editor spends its own brass on what is held or sounding. It used to
  draw its chrome in four weights of the theme's ink, on the argument that
  the accent belongs to the score, which left it with no way of saying
  "this is on": a heavier grey disc is not a statement. There is one
  ladder now, two steps of the same brass: a light wash under whatever the
  pointer is on, and a heavier disc, with the glyph in brass, for what is
  held. Play wears it while the tune sounds, repeat while it loops, the
  headphones while their player is open, the toolbar toggles while they
  are on. The played half of the progress, its head and the volume take
  the deep form of the brass, so the two sliders say where they stand in
  one voice, and so do the caret and the section of the outline the caret
  is in. The exported HTML is drawn from the same ladder: the page and the
  editor are one bar.
- A rest stayed in ink under the playing cursor when the tune was reached
  by dragging the head or by pressing play from inside a note, while a
  rest sounding against a note on another staff lit as it always had. On a
  two-hand score that read as the highlight losing its place. The silence
  a seek opens runs to the next note that sounds, which is right for the
  sound and was carrying the ink with it; a written silence is lit on its
  own beat now, and a head dropped on a rest lights it where it lands.
- Picking a heading in the outline pulls it to the top of the pane instead
  of merely bringing it into view, so the section starts where the eye
  already is. Near the foot of a document the heading lands as high as
  what is left below it allows.

## 0.2.3

- An export comes out as the editor reads it. The editor reads CommonMark,
  where nothing has to stand above a heading, and Quarto reads Pandoc's
  Markdown, which asks for a blank line there and another one over a block
  quote: a `### Title` written straight under a paragraph, or under the
  closing fence of a score, showed as a heading on screen and came out of
  the HTML and the PDF as a line of text with three hashes on it. The copy
  the render is handed now names a dialect with those two rules off, and a
  document that declares a `from:` of its own keeps it. Pandoc wants the
  `#` in the first column all the same, and no option governs that: a
  heading written with a space in front of it is a heading in the editor
  and a paragraph in the output.
- HTML + PDF exported the HTML alone unless the document declared both
  formats in its header. Quarto renders the formats the header names, and a header
  that names none, or a document with no header at all, is HTML and nothing
  else; the entry asks for both by name now.
- A score naming neither its reference number (`X:`) nor its key (`K:`)
  came out of the PDF as a paragraph of ABC source while the editor and the
  HTML drew a staff. abcjs falls back to the empty key signature on a treble
  staff; abcm2ps goes by the standard, which makes both compulsory, and
  refuses the tune by leaving with a status of 0 and nothing engraved, which
  the filter read as success. It hands the engraver the `X:1` and the `K:C`
  that draw what abcjs draws, and a tune it really cannot engrave names
  abcm2ps in the warning instead of epstopdf.
- The PDF came out a stock Quarto article while the HTML came out dressed as
  the editor. It is dressed from the same metadata now: the ground of the
  side the editor is on, its ink, its sans, the heading sizes with the
  hairline under the first two levels, and code on the card with the ten
  colours of the palette over it, and the measure of its column, which is
  51.25 ems of whatever size the body is set at, clamped to what the sheet
  can hold. A score is engraved in the colours of the look as well: the ink
  of the side and, unless the editor asks for them in ink, the grey of the
  staff lines, painted into the drawing itself, since abcm2ps writes no
  colour and ghostscript bakes black into everything it converts. The fill
  and the alignment a score can be given travel too, as a box around the
  engraving. One thing stays on screen: the card behind inline code.
- The page reads as the editor's does, line for line. It is set ragged right
  and with no font expansion, as a browser sets text, so a paragraph of prose
  breaks where the editor breaks it instead of carrying a word more; code is
  at the 0.88 of the text the editor gives it, and mathematics at the 1.21
  KaTeX sets its own at, which is what the inline letters and the cramped
  square roots were missing.
- The title block, the one Quarto draws at the top from the YAML, now
  belongs to the YAML: it comes out of an export only if the header is on
  screen when the export is asked for, and a document exported with the
  header hidden opens on its first line, as the editor does.

## 0.2.2

- A playing cursor: while a tune sounds, a brass line walks the engraving
  the way sequencers draw their playhead, gliding between attacks so each
  note reads as drawn the moment the line reaches it. It freezes where a
  pause leaves the music, stands where a seek drops the head (played yet
  or not), follows the progress head live while it is dragged, and leaves
  with stop, with the end of the tune, and with the player. Grabbing the
  head silences a sounding tune for as long as the drag lasts and puts the
  lit note back in ink; the release lands the sound under the new head.

## 0.2.1

- Search terms on the listing: `notation` on its own, `staff`, `music
  notation` and `partitura` join the keywords. Measured against the
  Marketplace's own search before and after: a reader typing `notation`
  or `staff`, both of them natural words for this, found nothing of this
  extension, while `abc notation` and `sheet music` already placed it
  seventh and fourth. Nothing else changes; the editor is the 0.2.0 one.
- Both images on the listing are remade, each from a document kept beside
  it (`docs/eq_staff.mdm` and `docs/staff_sound.mdm`). The first is an
  equation with the score that draws it underneath; the second shows a
  score block as it is while somebody writes it: the ABC source open above
  the engraving it produces, both voices of a duet lit in brass as they
  sound, and the player bar under them. The one it replaces was the
  engraving alone, and its crop stopped short of the bar.

## 0.2.0

First public release.

- Editor rebuilt on CodeMirror 6: the text in the editor is the file text,
  rendering follows the carets, and delimiters are ordinary characters that
  can be deleted and retyped.
- Full multicursor (Alt+click, column selection, Ctrl+D, Ctrl+Shift+L,
  Ctrl+Alt+Up/Down), mirroring `editor.multiCursorModifier`.
- ABC syntax highlighting in the source of a score, painted like the
  engraving it becomes: staff, bar lines and field labels in ink, notes in
  the brass of the extension's icon, and accidentals, lengths, ornaments,
  lyrics and comments in the family around it. One pair of palettes, light
  and dark, untouched by the colour theme the rest of the code follows.
- Score playback with a player bar per score: play, pause, stop, repeat, a
  draggable progress bar, volume and mute, sounding from the vendored piano
  with no network. Notes light up as they sound; resuming after a pause
  lands on the beat.
- Themes: follow VS Code, light, dark, white paper, or any installed colour
  theme, with the syntax palette read from the theme itself. Staff line
  colour, score fill and score alignment as settings.
- Outline panel, YAML header shown or hidden and spliced back on save, and
  toolbar states persisted as `mdm.*` settings.
- Export to HTML and PDF through Quarto from the toolbar, the HTML dressed
  as the editor it was exported from. The filter travels with the
  extension, so exporting needs no clone of the repository.

## 0.1.0

Prototype on Vditor: rendered Markdown with ABC scores, first version of
the Quarto export.
