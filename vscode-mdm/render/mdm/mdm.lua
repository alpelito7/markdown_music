-- mdm.lua: Quarto filter for music blocks (ABC notation).
-- HTML: rendered by abcjs in the browser (SVG, playback optional), on a page
-- dressed as the VS Code editor (see the look section below).
-- PDF (LaTeX): engraved by the same abcjs, loaded into a headless Chrome and
-- printed to a vector PDF (see the engraver section); a machine without a
-- Chrome falls back to abcm2ps -> EPS -> epstopdf. Either way the engraving
-- is inserted as an image, cached by a hash of the source.
-- That PDF is bin/mdm's, and the VS Code extension's when mdm.pdfEngine asks
-- for LaTeX. The extension's own default prints the HTML page instead
-- (printPage in vscode-mdm/extension.js), and nothing of the PDF branch here
-- runs for it.

local CACHE_DIR = "mdm_cache"

local deps_added = false
local look_added = false

-- ---------- The look of the editor ----------
--
-- The exported HTML is meant to read as the editor does: the same ground and
-- the same ink, the same syntax colours over the same code cards, the same
-- scores and the same player bar. The rules live in resources/mdm-look.css,
-- which is a port of the editor's own stylesheet (vscode-mdm/media/style.css)
-- and spends the custom properties below; what varies from one document to
-- the next, the side the editor is on and the colours it read from the VS
-- Code theme, travels as plain metadata and is written out here.
--
-- The VS Code extension passes those keys when it renders from the toolbar
-- (extension.js, exportLook). A plain `bin/mdm render` passes none, and the
-- fallbacks in the stylesheet take over: they are the editor's own, the ones
-- it shows when it cannot read a theme.
--
-- These values are interpolated into a <style> block, and metadata is
-- whatever the command line carried, so only what is listed gets through: one
-- of the words named here, or a six-digit hex colour written WITHOUT its `#`
-- (a `#` inside a -M value opens a YAML comment and would take the rest of
-- the argument with it).

-- The two grounds, the ink and the accents, per side. `card` and `page` are
-- the arrangement the editor makes of its two mixes: on the light side the
-- code sits on the tint and the page takes the wash, on the dark one the code
-- drops to the theme's own background and the page rises to the tint, and
-- white is the light arrangement on a sheet of paper.
-- `highlight` is the wash a `[word]{.mark}` is laid on, butter over whatever
-- ground the side gives: the editor's own value (style.css, where the pick is
-- written down), carried here so the page and the paper mark a word as the
-- screen does. 34% on a light ground, 26% on the dark one, where the same
-- strength glares. In TeX the mix is written against mdmpage, which is
-- defined before this one.
local HIGHLIGHT_HUE = "#f2c94c"
local SIDES = {
  light = {
    ink = "#24292e",
    link = "#0969da",
    accent = "#a0740f",
    accent_ink = "#8a5f00",
    svg_ink = "#000000",
    staff = "#a3a3a3",
    card = "var(--mdm-syn-tint)",
    page = "var(--mdm-syn-wash)",
    card_tex = "mdmtint",
    page_tex = "mdmwash",
    highlight = "color-mix(in srgb, " .. HIGHLIGHT_HUE .. " 34%, transparent)",
    highlight_tex = "mdmbutter!34!mdmpage",
  },
  dark = {
    ink = "#d4d4d4",
    link = "#58a6ff",
    accent = "#d9a94f",
    accent_ink = "#d9a94f",
    svg_ink = "#d4d4d4",
    staff = "#6f6f6f",
    -- The card is lifted off the page and not sunk into it: a theme that
    -- draws its editor near black (Dark 2026 is #121314) leaves a block of
    -- code looking like a hole in the sheet, which is not what it is. The
    -- editor changed to this and the filter was left behind (style.css,
    -- `#app.mdm--dark`). In TeX the mix is written against mdmtint rather
    -- than mdmpage because mdmcard is defined first.
    card = "color-mix(in srgb, var(--mdm-ink) 4%, var(--mdm-syn-page))",
    page = "var(--mdm-syn-tint)",
    card_tex = "mdmink!4!mdmtint",
    page_tex = "mdmtint",
    highlight = "color-mix(in srgb, " .. HIGHLIGHT_HUE .. " 26%, transparent)",
    highlight_tex = "mdmbutter!26!mdmpage",
  },
  white = {
    ink = "#24292e",
    link = "#0969da",
    accent = "#a0740f",
    accent_ink = "#8a5f00",
    svg_ink = "#000000",
    staff = "#a3a3a3",
    card = "var(--mdm-syn-tint)",
    page = "#fff",
    card_tex = "mdmtint",
    page_tex = "white",
    highlight = "color-mix(in srgb, " .. HIGHLIGHT_HUE .. " 34%, transparent)",
    highlight_tex = "mdmbutter!34!mdmpage",
  },
}

-- mdm.scoreFill: the background a score can be given, one value per side.
local SCORE_FILLS = {
  none = nil,
  paper = { light = "#f4efe2", dark = "#2a2723" },
  slate = { light = "#eceef1", dark = "#2c3138" },
  brass = { light = "#f7edd8", dark = "#332c1c" },
}

-- What the stylesheet leaves to its own `:root` block, the fallback palette a
-- render with no editor behind it gets (stackoverflow-light, the editor's own
-- when it cannot read a theme). LaTeX has no cascade to fall back through, so
-- the ten slots and the error colour are written out whether they arrived or
-- not.
-- One set per side, which is what the editor's stylesheet carries (style.css,
-- `#app` and `#app.mdm--dark`): stackoverflow-light on the light side and
-- Monokai on the dark one, over the ground of VS Code's Dark 2026. The dark
-- set used to be missing here, and a dark render that carried no palette came
-- out with the dark side's ink, #d4d4d4, over a ground mixed from the LIGHT
-- side's #f6f6f6: light grey on near-white, a page with nothing readable on
-- it. That is not a rare corner, it is every export made from an editor held
-- to dark while VS Code is on a light theme, and every `bin/mdm render -M
-- mdm-look:dark` from a terminal.
local FALLBACK_COLORS = {
  light = {
    base = "#2f3337",
    bg = "#f6f6f6",
    comment = "#656e77",
    string = "#54790d",
    number = "#b75501",
    keyword = "#015692",
    attr = "#015692",
    name = "#b75501",
    type = "#b75501",
    variable = "#54790d",
  },
  dark = {
    base = "#f8f8f2",
    bg = "#121314",
    comment = "#88846f",
    string = "#e6db74",
    number = "#ae81ff",
    keyword = "#f92672",
    attr = "#f92672",
    name = "#a6e22e",
    type = "#66d9ef",
    variable = "#f8f8f2",
  },
}

-- Which of the two a side reads. White is a light look on a sheet of paper,
-- so it takes the light palette and only the ground changes.
local PALETTE_SIDES = { light = "light", white = "light", dark = "dark" }

-- The ten slots the editor paints code with (theme.js), in the order they are
-- written out.
local SYNTAX_SLOTS = {
  "base", "bg", "comment", "string", "number",
  "keyword", "attr", "name", "type", "variable",
}

local look = nil -- the metadata that arrived, once Meta has read it

local function meta_string(meta, key)
  local value = meta[key]
  if value == nil then return nil end
  local ok, text = pcall(function() return pandoc.utils.stringify(value) end)
  if not ok or type(text) ~= "string" or text == "" then return nil end
  return text
end

-- A word from a fixed list, or nil. `default` is what an unknown value falls
-- back to, which is also what a document rendered from the command line gets.
local function meta_word(meta, key, allowed, default)
  local text = meta_string(meta, key)
  if text and allowed[text] ~= nil then return text end
  return default
end

-- A six-digit hex colour written without its `#`, given one back.
local function meta_color(meta, key)
  local text = meta_string(meta, key)
  if text and text:match("^%x%x%x%x%x%x$") then return "#" .. text end
  return nil
end

local function read_look(meta)
  local side = meta_word(meta, "mdm-look", SIDES, "light")
  local out = {
    side = side,
    staff_lines = meta_word(meta, "mdm-staff-lines", { gray = true, ink = true }, "gray"),
    score_fill = meta_word(meta, "mdm-score-fill", SCORE_FILLS, "none"),
    score_align = meta_word(meta, "mdm-score-align", { center = true, left = true }, "center"),
    -- Where the rows of a score end: at the edge of the column, which is the
    -- editor's default (mdm.scoreRows) and so the fallback here too, or where
    -- the longest row ends. resources/mdm-rows.js does it, on the page.
    score_rows = meta_word(meta, "mdm-score-rows", { column = true, longest = true }, "column"),
    -- The face the words are set in: the roman is Latin Modern, carried by
    -- this extension, and the sans is what the page and the paper have always
    -- been set in, which is why it is the fallback here. The editor names it
    -- on every render it makes (exportLook), so a document exported from the
    -- toolbar comes out in the face it was being read in; a plain
    -- `bin/mdm render`, which passes no look at all, keeps the sans.
    text_font = meta_word(meta, "mdm-text-font", { roman = true, sans = true }, "sans"),
    -- How the prose meets the right edge. Ragged is what the page and the
    -- paper have always been, and so the fallback, as the sans is above; the
    -- editor justifies by default and names it on every render it makes.
    text_align = meta_word(meta, "mdm-text-align", { justify = true, left = true }, "left"),
    -- Off unless the editor names it. The editor divides only a document
    -- whose header names a language it has patterns for, and it is the host
    -- that tells (exportHyphenation in extension.js): by the time this filter
    -- reads the metadata, Quarto has given a document without a `lang` its
    -- default `en` (measured on Quarto 1.9.37), so from here a language that
    -- was written and one that was assumed look the same.
    hyphenation = meta_word(meta, "mdm-hyphenation", { none = true, auto = true }, "none"),
    -- Whether a line of code too long for the column goes on in the rows
    -- under it (the editor's Wrap code, mdm.codeWrap) or keeps its line and
    -- its block scrolls, which is what the page has always done, and so the
    -- fallback, as the ragged right is above.
    code_wrap = meta_word(meta, "mdm-code-wrap", { scroll = true, wrap = true }, "scroll"),
    -- Which engraver draws the PDF: the editor's own abcjs through Chrome,
    -- unless the document asks for abcm2ps (or no Chrome is found).
    engraver = meta_word(meta, "mdm-engraver", { abcjs = true, abcm2ps = true }, "abcjs"),
    -- Not a look of the editor's: whether the document names a maths font of
    -- its own, which the scale below leaves alone.
    mathfont = meta_string(meta, "mathfont") ~= nil,
    mainfont = meta_string(meta, "mainfont") ~= nil,
    -- Not one either: where the header stands every table (`tbl-align`,
    -- MDM's own word; table_place has the rules). Quarto keeps a key it
    -- does not know in the metadata, from the top level or from under
    -- `format: html:`, where it is taken over the top level's (measured on
    -- 1.11.9, 2026-11-21).
    table_align = meta_word(meta, "tbl-align", { left = true, center = true, right = true, default = true }, "center"),
    -- Nor this: where the header puts every figure's caption, Quarto's
    -- `fig-cap-location` (`format: html:` over the top level, as Quarto
    -- hands it to a filter, measured on 1.11.9), or nil for none; a score
    -- takes it where its own options name none (score_cap).
    figure_cap = meta_word(meta, "fig-cap-location", { top = true, bottom = true }, nil),
    colors = {},
  }
  for _, slot in ipairs(SYNTAX_SLOTS) do
    out.colors[slot] = meta_color(meta, "mdm-syn-" .. slot)
  end
  return out
end

-- The custom properties the stylesheet spends, as the look in force sets
-- them. Written on `html:root` and not on `:root`: the stylesheet carries the
-- same properties as its fallbacks, and where in the head this block lands
-- with respect to it is Quarto's business, so the two are told apart by
-- weight instead of by order (a selector with an element in it outranks the
-- bare pseudo-class, whichever is read first).
local function look_css(l)
  local side = SIDES[l.side] or SIDES.light
  local dark = l.side == "dark"
  local lines = {}
  local function put(name, value)
    lines[#lines + 1] = "  --mdm-" .. name .. ": " .. value .. ";"
  end
  -- A slot the palette carried, and on the dark side every slot it did not.
  -- The stylesheet's own `:root` block holds the light set alone, so on the
  -- light side there is a cascade to leave the rest to and nothing is written
  -- (a render with no editor behind it says nothing about colours, which is
  -- what the tests read); on the dark side there is nothing under it to fall
  -- to, and leaving a slot out is what put the dark ink on the light ground.
  local fallback = FALLBACK_COLORS[PALETTE_SIDES[l.side] or "light"]
  for _, slot in ipairs(SYNTAX_SLOTS) do
    local value = l.colors[slot] or (dark and fallback[slot] or nil)
    if value then put("syn-" .. slot, value) end
  end
  put("ink", side.ink)
  put("link", side.link)
  -- What the browser paints itself (the scrollbars above all) follows the
  -- side the document is on, not the one the reader's system is set to.
  if dark then put("scheme", "dark") end
  put("play-accent", side.accent)
  -- The deep form of the accent, which the chrome writes its held states in.
  -- On the dark side it is the accent itself: it already reads there.
  put("play-accent-ink", side.accent_ink)
  put("svg-ink", side.svg_ink)
  -- And the root of the drawing, which the editor repaints on the dark side
  -- alone (mdm-look.css, `.mdm-paper svg`): on a light one it keeps the
  -- colour of the text, which is what abcjs gives it.
  if dark then put("svg-root", side.svg_ink) end
  put("syn-card", side.card)
  put("syn-page", side.page)
  put("highlight", side.highlight)

  -- Gray staff lines are drawn in a gray of their own; in ink they are left
  -- to the colour the score is drawn in, which is what the editor does by
  -- letting its rule miss them.
  put("staff-fill", l.staff_lines == "gray" and side.staff or "currentColor")
  -- Read by mdm.js as each score is drawn, and spent by no rule.
  put("score-rows", l.score_rows or "column")
  local fill = SCORE_FILLS[l.score_fill]
  if fill then
    put("score-fill", dark and fill.dark or fill.light)
    -- The side padding is the most the fill leaves beside a drawing: it
    -- gives way as the column narrows (.mdm-card in mdm-look.css).
    put("score-pad-block", "0.6em")
    put("score-pad-inline", "0.8em")
    put("score-radius", "4px")
  end
  -- Every table stands where the header's `tbl-align` says, unless it says
  -- otherwise itself (table_place): the middle, which the stylesheet holds,
  -- or a side.
  if l.table_align == "left" then
    put("table-left", "0")
    put("table-right", "auto")
    put("table-caption-align", "left")
  elseif l.table_align == "right" then
    put("table-left", "auto")
    put("table-right", "0")
    put("table-caption-align", "right")
  end
  -- A score sits centred like a display equation, unless the editor was set
  -- to line them up with the text.
  if l.score_align == "left" then
    put("score-margin", "0")
    put("score-caption-align", "left")
  end
  -- The roman, when the editor was in it. The faces themselves ride with the
  -- page as their own dependency (ensure_look), and this is the line that
  -- spends them: mdm-look.css sets --mdm-text to the sans and reads it on the
  -- body and the headings, so the words move and the chrome does not. The
  -- music's characters first, from faces of their own (music_face), as the
  -- editor's stack names them.
  if l.text_font == "roman" then
    put("text", '"MDM Music", "Latin Modern Roman", Georgia, "Times New Roman", serif')
  end
  put("hyphenation", l.hyphenation)
  -- Spent on the paragraphs and list items (mdm-look.css), whose fallback is
  -- the ragged `left`.
  put("text-align", l.text_align)
  -- A block of code wrapped at the column (mdm-look.css), and on paper the
  -- rows a line goes on in set flush under its first, as the editor sets
  -- them, where Pandoc's own print rule hangs them 5em in.
  if l.code_wrap == "wrap" then
    put("code-wrap", "pre-wrap")
    put("code-hang", "0px")
  end
  return "<style>\nhtml:root {\n" .. table.concat(lines, "\n") .. "\n}\n</style>"
end


-- ---------- The same look, on paper ----------

local ERROR_COLOR = "#c94f4f"

-- Every token class Pandoc paints code with, on the slot the stylesheet gives
-- it (the `body code span.xx` rules of mdm-look.css, class for class). What is
-- not named here Pandoc leaves to \NormalTok, which is the base slot.
local TOKENS = {
  { "AlertTok", "error" }, { "AnnotationTok", "comment" },
  { "AttributeTok", "attr" }, { "BaseNTok", "number" },
  { "BuiltInTok", "name" }, { "CharTok", "string" },
  { "CommentTok", "comment" }, { "CommentVarTok", "comment" },
  { "ConstantTok", "number" }, { "ControlFlowTok", "keyword" },
  { "DataTypeTok", "type" }, { "DecValTok", "number" },
  { "DocumentationTok", "comment" }, { "ErrorTok", "error" },
  { "ExtensionTok", "base" }, { "FloatTok", "number" },
  { "FunctionTok", "name" }, { "ImportTok", "keyword" },
  { "InformationTok", "comment" }, { "KeywordTok", "keyword" },
  { "NormalTok", "base" }, { "OperatorTok", "base" },
  { "OtherTok", "base" }, { "PreprocessorTok", "keyword" },
  { "RegionMarkerTok", "comment" }, { "SpecialCharTok", "string" },
  { "SpecialStringTok", "string" }, { "StringTok", "string" },
  { "VariableTok", "variable" }, { "VerbatimStringTok", "string" },
  { "WarningTok", "error" },
}

-- A colour on its way into \definecolor: the six hex digits, no `#`.
local function tex_hex(value)
  return (value or "#000000"):gsub("^#", ""):upper()
end

-- The preamble the PDF is dressed with: the LaTeX half of mdm-look.css, and
-- the same look travels to both. The page takes the ground of the side the
-- editor is on, the text its ink, code the card with the ten slots over it,
-- and the headings the sizes, the weight and the hairlines of the editor.
--
-- What the browser computes from the custom properties, the two mixes of the
-- palette, is computed here by xcolor, which mixes the same way (`A!6!B` is
-- six parts of A in a hundred, as `color-mix(in srgb, A 6%, B)` is).
--
-- The measure travels as well, in ems: the editor's column is 820 px of text
-- set at 16 px, which is 51.25 of its own ems whatever the body size turns out
-- to be. What the paper cannot hold it clamps (see the geometry block below).
--
-- One thing of the editor does not travel: the card behind inline code, which
-- would take a \colorbox and stop the line from breaking inside it. The fill
-- and the alignment a score can be given are the score's and not the page's,
-- and are written around the engraving instead (the \mdmscore below).
--
-- The colours of an engraving are not written here but into the EPS itself,
-- since what the page says has no bearing on a graphic that carries its own
-- (paint_eps, further down).
-- Where the rule under h1 and h2 stands: a fixed distance under the baseline
-- of the heading's last line, whatever its letters, in ems of the body, as
-- the editor draws it. There the rule is the line's border, under its padding
-- (0.2 and 0.15 of the heading's own size) and the part of its 1.3 line that
-- falls under the baseline, which depends on the face: 0.749 and 0.486 em in
-- the roman, 1.062 and 0.674 in the sans (measured in the editor twice over;
-- the sans there is Noto Sans, the face this machine gives system-ui, and
-- another platform's interface face puts it elsewhere).
-- On paper the rule used to hang from the depth of the last line, with the
-- class's own spacing over it, so it stood at a different distance in each
-- class and went down under a last line with descenders (1.05 em under an h1
-- in the roman against 0.58 with none, measured). \mdmheadrule takes the
-- depth back out, and the distance is the one named here in either class.
local HEAD_RULE_AIR = { roman = { "0.749", "0.486" }, sans = { "1.062", "0.674" } }

-- How much larger than its size the paper draws the roman: the x-height the
-- editor holds the roman to (0.528 em, `font-size-adjust` in style.css and in
-- mdm-roman.css) over the one Latin Modern has of its own (0.431 em, read off
-- lmroman10-regular.otf with fontTools). 1.2251.
local ROMAN_SCALE = string.format("%.4f", 0.528 / 0.431)
-- And the bold's, which is not the same number: font-size-adjust holds each
-- face of the family to 0.528 by that face's own OS/2 sxHeight, and the two
-- bold files carry 0.444 where the regular and the italic carry 0.431 (read
-- with fontTools off the four woff2 and the four lmroman10 .otf alike, and
-- Chrome's `ex` reads the same four in the editor). Under the one Scale the
-- four files used to share, the bold stood 3% taller on paper than on
-- screen: its lowercase at 0.5439 of \mdmem against the regular's 0.528,
-- measured with txtwrite and off the page's pixels, article and KOMA alike.
-- The italic keeps the regular's Scale, its sxHeight being the regular's.
-- 1.1892.
local ROMAN_BOLD_SCALE = string.format("%.4f", 0.528 / 0.444)

-- The LaTeX command each level of Markdown heading is written as, which is
-- the writer's to decide and not the class's alone. Measured with Pandoc 3.8.3
-- through Quarto 1.9.37 (keep-tex): `#` is \section under article, scrartcl,
-- amsart and amsbook, \chapter under report, book, memoir, scrreprt and
-- scrbook, \part under `top-level-division: part`, and \section again on a
-- book given `top-level-division: section`. The levels under it follow one
-- step at a time down to \subparagraph, and a level past that is written as a
-- plain paragraph (`######` in an article).
--
-- So the writer is asked, with a document of one heading that carries this
-- document's metadata and the two options the choice reads (the
-- `documentclass` variable first, then the metadata, then the division, in
-- Writers/LaTeX.hs), and the rule is not copied here. A copy would have to
-- keep Pandoc's list of chapter classes, which leaves amsbook out, and one of
-- its quirks besides: a class given on the command line
-- (`-M documentclass:report`) arrives as a plain string, which Pandoc's own
-- stringify reads as empty, so the page is \documentclass{report} and `#` is
-- still \section (measured), where pandoc.utils.stringify reads "report".
-- The probe carries the document's own metadata for the same reason: a
-- pandoc.Meta rebuilt around a stringified class answers \section under
-- report as well (measured). The template is left out of the options: the
-- choice does not read it, and without it the answer is one line and not a
-- whole preamble (0.3 to 0.7 ms of CPU against 0.9 to 2.9 with it, measured
-- over eighteen renders). PANDOC_WRITER_OPTIONS reaches Quarto's filters
-- (measured in Meta); without it the article's commands are the answer.
--
-- What it cannot see is `shift-heading-level-by`, which Pandoc applies after
-- the filters and which reaches neither the metadata nor the options a filter
-- is handed: with a shift of 1, `#` is written \subsection and this still
-- answers \section, so every level is drawn at the size of the one under it.
-- Open.
local DIVISIONS = { "part", "chapter", "section", "subsection",
  "subsubsection", "paragraph", "subparagraph" }

local function heading_commands(meta)
  local top = "section"
  if PANDOC_WRITER_OPTIONS then
    local probe = pandoc.Pandoc({ pandoc.Header(1, "mdmprobe") }, meta)
    local ok, tex = pcall(pandoc.write, probe, "latex", pandoc.WriterOptions{
      top_level_division = PANDOC_WRITER_OPTIONS.top_level_division,
      variables = PANDOC_WRITER_OPTIONS.variables,
    })
    top = ok and tex:match("\\(%a+)%*?{mdmprobe}") or "section"
  end
  local first = 3
  for i, name in ipairs(DIVISIONS) do
    if name == top then first = i end
  end
  local heads = {}
  for level = 1, 6 do heads[level] = DIVISIONS[first + level - 1] end
  return heads
end

local function look_tex(l)
  local side = SIDES[l.side] or SIDES.light
  local out = {}
  local function put(line) out[#out + 1] = line end
  local function color(name, value)
    put("\\definecolor{" .. name .. "}{HTML}{" .. tex_hex(value) .. "}")
  end

  put("%% ---------- MDM: the page dressed as the editor ----------")
  -- TeX chooses its own page breaks. The toolbar's choice still decides
  -- whether words may divide, with the same minimum fragments as the screen.
  if l.hyphenation == "none" then
    put("\\hyphenpenalty=10000\\relax")
  elseif l.hyphenation == "auto" then
    put("\\hyphenpenalty=50\\relax")
    put("\\AtBeginDocument{\\lefthyphenmin=3\\righthyphenmin=3}")
  end
  local fallback = FALLBACK_COLORS[PALETTE_SIDES[l.side] or "light"]
  for _, slot in ipairs(SYNTAX_SLOTS) do
    color("mdmsyn" .. slot, l.colors[slot] or fallback[slot])
  end
  color("mdmerror", ERROR_COLOR)
  color("mdmink", side.ink)
  color("mdmlink", side.link)
  put("\\colorlet{mdmtint}{mdmsynbase!6!mdmsynbg}")
  put("\\colorlet{mdmwash}{mdmsynbase!2!mdmsynbg}")
  put("\\colorlet{mdmcard}{" .. side.card_tex .. "}")
  put("\\colorlet{mdmpage}{" .. side.page_tex .. "}")
  -- The highlight, and the one colour here that another package owns. Pandoc
  -- writes `[word]{.mark}` as `\\hl`, which Quarto's template only has when
  -- the document carries a strikeout, an underline or a highlight (the
  -- `$if(strikeout)$` branch of pandoc.tex loads lua-ul under LuaTeX, soul
  -- otherwise), so the setter is asked for and not assumed. It also wants a
  -- colour with a name: `\\LuaULSetHighLightColor[HTML]{F2C94C}` stops the
  -- render with "Undefined color" (measured, a real render, 2026-09-19).
  color("mdmbutter", HIGHLIGHT_HUE)
  put("\\colorlet{mdmhighlight}{" .. side.highlight_tex .. "}")
  put("\\makeatletter")
  put("\\@ifundefined{LuaULSetHighLightColor}{}{\\LuaULSetHighLightColor{mdmhighlight}}")
  put("\\makeatother")
  put("\\colorlet{mdmrule}{mdmink!14!mdmpage}")
  put("\\colorlet{mdmquiet}{mdmink!72!mdmpage}")

  -- The face of the words, and the whole of what mdm-text-font decides on
  -- paper. In the sans the editor asks the platform for its own interface font
  -- and falls back to Helvetica, which is what TeX Gyre Heros is: under pdfTeX
  -- it comes as an NFSS family, under XeTeX and LuaTeX through fontspec, since
  -- the Unicode engines look for a font by name and would otherwise fall back
  -- to the roman. A distribution without it keeps whatever it has.
  --
  -- In the roman the face is LaTeX's own already, Latin Modern, and what the
  -- paper was missing is the size it is drawn at. The editor does not draw
  -- the roman at its own proportions: it holds its lowercase to 0.528 of the
  -- em (`font-size-adjust`, style.css and mdm-roman.css), the x-height of the
  -- sans it replaced, because every other size on the page was designed
  -- against that one, the equations first. KaTeX sets them at 1.21 of the
  -- text in Computer Modern shapes, whose lowercase is 0.431 to 0.442 of an
  -- em, so beside the adjusted words they land within 2%. Left at its own
  -- 0.431, the paper's roman read a fifth smaller than the maths set into it:
  -- measured on example.pdf, the words at 9.96 pt and the formulas at 12.06.
  --
  -- fontspec's Scale is the same lever as font-size-adjust. \\f@size, and so
  -- \\mdmem and every length hung from it, stays where it was, and only the
  -- glyphs grow, by ROMAN_SCALE, and the two bold files by ROMAN_BOLD_SCALE,
  -- since the editor weighs each face by its own x-height (over look_tex).
  -- The four files are the ones the editor
  -- carries (lmroman10, the 10 pt optical size), named one by one so the
  -- paper is set in the drawing the screen is: asked for by family name,
  -- luaotfload picks the optical size by the scaled size, which is Latin
  -- Modern 12 for the body and 17 for the title, narrower drawings than the
  -- one the editor breaks its lines with. A document that names a `mainfont`
  -- of its own keeps it as it asked.
  --
  -- Under pdfTeX there is no fontspec to scale with and the roman keeps its
  -- own x-height, so the maths comes out about a fifth larger than the words
  -- there. It is the one engine this does not reach, and not the one Quarto
  -- renders with. The sans is still declared either way, so a \\textsf in
  -- the document has Helvetica to reach for.
  local roman = l.text_font == "roman"
  put("\\ifPDFTeX")
  if not roman then
    put("  \\IfFileExists{tgheros.sty}{\\usepackage{tgheros}}{\\usepackage{helvet}}")
    put("  \\renewcommand{\\familydefault}{\\sfdefault}")
  end
  put("  \\IfFileExists{DejaVuSansMono.sty}{\\usepackage[scaled=0.88]{DejaVuSansMono}}{}")
  put("\\else")
  put("  \\usepackage{fontspec}")
  if roman then
    if not l.mainfont then
      put("  \\IfFontExistsTF{lmroman10-regular.otf}{%")
      put("    \\setmainfont{lmroman10-regular.otf}[Scale=" .. ROMAN_SCALE .. ",")
      put("      ItalicFont=lmroman10-italic.otf, BoldFont=lmroman10-bold.otf,")
      put("      BoldItalicFont=lmroman10-bolditalic.otf,")
      put("      BoldFeatures={Scale=" .. ROMAN_BOLD_SCALE .. "},")
      put("      BoldItalicFeatures={Scale=" .. ROMAN_BOLD_SCALE .. "},")
      put("      SmallCapsFont=lmromancaps10-regular.otf,")
      put("      SlantedFont=lmromanslant10-regular.otf]}{}")
    end
    put("  \\IfFontExistsTF{TeX Gyre Heros}{\\setsansfont{TeX Gyre Heros}}{}")
  else
    put("  \\IfFontExistsTF{TeX Gyre Heros}{\\setmainfont{TeX Gyre Heros}\\setsansfont{TeX Gyre Heros}}{}")
  end
  -- Code at 0.88 of the text, which is the size the stylesheet gives it.
  put("  \\IfFontExistsTF{DejaVu Sans Mono}{\\setmonofont{DejaVu Sans Mono}[Scale=0.88]}{}")
  -- The maths at 1.21 of the text, which is what KaTeX sets its own at
  -- (`.katex{font: normal 1.21em KaTeX_Main}`): it draws with Computer Modern
  -- shapes as LaTeX does, and 1.21 is the compensation both need beside a sans
  -- with the x-height of Helvetica. Without it the maths came out visibly
  -- smaller than the words around it and a \\sqrt over a fraction came out
  -- cramped. A document that names a `mathfont` of its own is left alone:
  -- Quarto writes that into the preamble before this block is read.
  --
  -- The face is New Computer Modern in its Book weight, not Latin Modern:
  -- KaTeX's fonts are Computer Modern thickened for the screen, and NewCM
  -- Book is the same correction cut for paper, where Latin Modern beside a
  -- sans with the weight of Helvetica came out starved of ink, and its
  -- radical sign met the vinculum with a visible gap at this scale (measured
  -- on the \\sqrt of example.mdm). Latin Modern stays as the fallback for a
  -- distribution without NewCM.
  --
  -- \\setmathrm besides: unicode-math takes the words of an operator (\\sin,
  -- \\cos, \\mathrm) from the text font, which here is the sans, where KaTeX
  -- sets them in its upright serif; the roman of the same family puts them
  -- back.
  --
  -- In the roman the face changes and the reason for the scale does not. The
  -- words are Latin Modern held to the sans's x-height (above), so the maths
  -- standing in for KaTeX's grows by the same ROMAN_SCALE to stay the size of
  -- the words: the same drawing scaled the same, Latin Modern Math's
  -- lowercase being Latin Modern's, 0.431 em on both (read off the files).
  -- Pandoc's template reaches the same size by another road, which is worth
  -- knowing before this Scale is taken for dead weight: it sets
  -- `\\defaultfontfeatures{Scale=MatchLowercase}` before this block is read,
  -- and that scales a maths face asked for with no Scale of its own to the
  -- lowercase of the main font, landing it at 12.21 pt beside words at 12.21
  -- either way. The explicit Scale is what holds under a template without
  -- that default: in a plain document an unscaled Latin Modern Math came out
  -- at 9.96 pt beside the same words.
  -- The face goes to Latin
  -- Modern Math rather than NewCM Book: Book is Computer Modern thickened, and
  -- it was picked to hold its own beside Helvetica's weight, which is not what
  -- stands beside it here. NewCM stays as the fallback for a distribution
  -- without the Latin Modern maths. No \\setmathrm either: unicode-math takes
  -- the words of an operator from the text font, and here that is already the
  -- roman KaTeX sets them in.
  if not l.mathfont then
    if roman then
      put("  \\IfFontExistsTF{Latin Modern Math}" ..
          "{\\setmathfont{Latin Modern Math}[Scale=" .. ROMAN_SCALE .. "]}{%")
      put("    \\IfFontExistsTF{NewCMMath-Book.otf}" ..
          "{\\setmathfont{NewCMMath-Book.otf}[Scale=" .. ROMAN_SCALE .. "]}{}%")
      put("  }")
    else
      put("  \\IfFontExistsTF{NewCMMath-Book.otf}{%")
      put("    \\setmathfont{NewCMMath-Book.otf}[Scale=1.21]%")
      put("    \\IfFontExistsTF{NewCM10-Book.otf}" ..
          "{\\setmathrm{NewCM10-Book.otf}[Scale=1.21]}{}%")
      put("  }{%")
      put("    \\IfFontExistsTF{Latin Modern Math}{%")
      put("      \\setmathfont{Latin Modern Math}[Scale=1.21]%")
      put("      \\setmathrm{Latin Modern Roman}[Scale=1.21]}{}%")
      put("  }")
    end
  end
  -- Inline code sits on a chip of the card material, as in the editor. A
  -- \\colorbox would refuse to break at the end of a line, which is why the
  -- chip did not travel at first; lua-ul paints the ground under the glyphs
  -- without boxing them, so a long piece of code wraps as it does in the
  -- browser. LuaTeX only, which is the engine Quarto renders with unless the
  -- document names another; under XeTeX the code keeps its bare mono, as
  -- before. The \\hspace on either side is the 0.3em padding of the chip.
  put("  \\ifLuaTeX")
  put("    \\usepackage{luacolor}\\usepackage{lua-ul}")
  put("    \\NewCommandCopy{\\mdmtexttt}{\\texttt}")
  put("    \\renewcommand{\\texttt}[1]{\\highLight[mdmcard]" ..
      "{\\textcolor{mdmsynbase}{\\mdmtexttt{\\hspace{0.3em}#1\\hspace{0.3em}}}}}")
  put("  \\fi")
  put("\\fi")

  -- The editor sets its text at 1.7 line heights, LaTeX at 1.2 of its own.
  put("\\linespread{1.417}")
  put("\\pagecolor{mdmpage}")
  put("\\colorlet{shadecolor}{mdmcard}")
  put("\\AtBeginDocument{\\color{mdmink}}")
  -- The colour a float goes back to. The colour package takes LaTeX's
  -- default at the start of the document, before the ink above is set, and
  -- every float resets to it: a figure's caption came out pure black on both
  -- looks, on the dark page too, and so did a table's caption and the rule
  -- over the footnotes (sampled at 600 dpi, 2026-09-27). Taken again once the
  -- ink is set, the default is the ink, which is the colour the editor and
  -- the page give a caption (B on design/design-caption-colour.html, the
  -- owner's pick of 2026-09-27).
  put("\\makeatletter")
  put("\\AtBeginDocument{\\let\\default@color\\current@color}")
  put("\\makeatother")
  put("\\AtBeginDocument{\\hypersetup{colorlinks=true,linkcolor=mdmlink," ..
      "urlcolor=mdmlink,citecolor=mdmlink,filecolor=mdmlink}}")
  -- The list of works cited, set as the editor and the page set it
  -- (style.css and mdm-look.css, where the reasons are). The template's
  -- CSLReferences is written again, the template having defined it above
  -- these lines (citations.tex comes before header-includes in Quarto
  -- 1.9.37's pandoc.tex), and only for a document that has a list:
  -- - between two entries a quarter of a line where the style asks for
  --   space and none where it asks for none, where the template set the
  --   style's count of lines (`#2\baselineskip`, a whole line for Pandoc's
  --   default style);
  -- - a numbered style's numbers in a column as wide as the widest of them,
  --   each flush right and half an em before its text, where the template
  --   gave them 3em whatever they were (\csllabelwidth). The list is taken
  --   whole (a `b` argument) and its numbers measured in a box that is
  --   thrown away before it is set, the entries' text and their \bibitem
  --   left out of the measuring, so the column is known before the first
  --   entry is set. A list with no numbers measures nothing and keeps the
  --   template's width, which nothing then reads.
  put("\\ifcsname CSLReferences\\endcsname")
  put("  \\newlength{\\mdmcslnumber}")
  put("  \\newlength{\\mdmcslwidest}")
  put("  \\renewcommand{\\CSLLeftMargin}[1]{\\makebox[\\csllabelwidth][r]{#1\\unskip\\hspace{0.5em}}}")
  put("  \\RenewDocumentEnvironment{CSLReferences}{m m +b}{%")
  put("    \\global\\mdmcslwidest=0pt")
  put("    \\begingroup")
  put("      \\renewcommand{\\CSLLeftMargin}[1]{\\settowidth{\\mdmcslnumber}{##1\\unskip}%")
  put("        \\ifdim\\mdmcslnumber>\\mdmcslwidest \\global\\mdmcslwidest=\\mdmcslnumber\\fi}%")
  put("      \\renewcommand{\\CSLRightInline}[1]{}%")
  put("      \\renewcommand{\\bibitem}[2][]{}%")
  put("      \\setbox0=\\vbox{#3}%")
  put("    \\endgroup")
  put("    \\ifdim\\mdmcslwidest>0pt \\setlength{\\csllabelwidth}{\\dimexpr\\mdmcslwidest+0.5em\\relax}\\fi")
  put("    \\begin{list}{}{%")
  put("      \\setlength{\\itemindent}{0pt}%")
  put("      \\setlength{\\leftmargin}{0pt}%")
  put("      \\setlength{\\parsep}{0pt}%")
  put("      \\ifodd #1 \\setlength{\\leftmargin}{\\cslhangindent}\\setlength{\\itemindent}{-1\\cslhangindent}\\fi")
  put("      \\ifnum #2>0 \\setlength{\\itemsep}{0.25\\baselineskip}\\else\\setlength{\\itemsep}{0pt}\\fi}%")
  put("    #3%")
  put("    \\end{list}}{}")
  put("\\fi")

  put("\\makeatletter")
  -- The heading sizes are the editor's, which are multiples of the body size:
  -- it is read off the class once, at the start of the document, since inside
  -- a heading the size in force is already the heading's own.
  put("\\newlength{\\mdmem}")
  put("\\newlength{\\mdmmeasure}")
  put("\\AtBeginDocument{\\setlength{\\mdmem}{\\f@size pt}}")
  -- The measure of the editor: its column is 820 px wide with the text at
  -- 16 px, which is 51.25 of its own ems, and that is what the page is given,
  -- centred on the sheet. The clamp is what keeps a narrow paper from losing
  -- its margins to it. A document that sets a `geometry` of its own keeps the
  -- page it asked for, which is why the whole block is asked first.
  put("\\@ifpackageloaded{geometry}{}{%")
  put("  \\RequirePackage{geometry}%")
  put("  \\AtBeginDocument{%")
  put("    \\setlength{\\mdmmeasure}{51.25\\mdmem}%")
  put("    \\ifdim\\mdmmeasure>\\dimexpr\\paperwidth-3cm\\relax")
  put("      \\setlength{\\mdmmeasure}{\\dimexpr\\paperwidth-3cm\\relax}%")
  put("    \\fi")
  put("    \\newgeometry{textwidth=\\mdmmeasure,vmargin=2.5cm,includefoot,centering}%")
  put("  }%")
  put("}")
  -- The code font is already 0.88 of the text (above), so the blocks take the
  -- body size and land where the editor puts them; \\small on top of that
  -- would shrink them twice.
  put("\\@ifundefined{fvset}{}{\\fvset{fontsize=\\normalsize}}")
  -- The air inside a card of code, above its first line and under its last.
  -- Pandoc's Shaded is framed's snugshade, which leaves \\fboxsep all round,
  -- 3 pt, and the first line's ink stood 3.0 pt under the card's top edge,
  -- where the printed page leaves 7.7 pt at a 12 pt body, 0.64 of its em
  -- (example.mdm, both measured off a 216 dpi raster, 2026-09-19). This is
  -- snugshade with the difference added above and below the text and nowhere
  -- else, so the card keeps its width and the text its column. It is added
  -- inside \\FrameCommand, which framed draws around every piece of a card it
  -- breaks between pages, so a card that goes on to the next page opens there
  -- with the same air, as box-decoration-break: clone makes the page do
  -- (mdm-look.css); framed measures the frame with it, so the page break
  -- still falls where the card fits.
  put("\\@ifundefined{Shaded}{}{%")
  put("  \\renewenvironment{Shaded}{%")
  put("    \\def\\FrameCommand##1{\\hskip\\@totalleftmargin\\hskip-\\fboxsep")
  put("      \\colorbox{shadecolor}{\\vbox{\\kern\\dimexpr0.64\\mdmem-\\fboxsep\\relax")
  put("        ##1\\kern\\dimexpr0.64\\mdmem-\\fboxsep\\relax}}\\hskip-\\fboxsep")
  put("      \\hskip-\\linewidth\\hskip-\\@totalleftmargin\\hskip\\columnwidth}%")
  put("    \\MakeFramed{\\advance\\hsize-\\width")
  put("      \\@totalleftmargin\\z@\\linewidth\\hsize\\@setminipage}%")
  put("  }{\\par\\unskip\\@minipagefalse\\endMakeFramed}%")
  put("}")
  -- The editor squeezes no glyph to fit one more word into a line. With
  -- microtype expanding the font, the same paragraph at the same measure took
  -- a word more per line than the editor showed (measured on the opening
  -- paragraph of example.mdm: `source code` where the editor breaks after
  -- `source`).
  put("\\@ifpackageloaded{microtype}{\\microtypesetup{expansion=false}}{}")
  -- How a line meets the right edge is the editor's to say (mdm.textAlign).
  -- Justified, which is the editor's default, is what LaTeX does left to
  -- itself, with the one thing put back that the ragged right used to see to:
  -- no paragraph indent, which the editor never draws and which \\raggedright
  -- set to zero. A column too narrow for its words is already answered by the
  -- template, whose \\emergencystretch of 3em lets TeX widen the spaces of a
  -- line rather than let it run past the margin, as a browser would: the
  -- prose of a justified 200 pt column comes out inside it, and set to 0pt
  -- the same column ran two lines 11 and 28 pt over (measured, in the roman;
  -- render.test.js holds the column to that).
  -- The breaks are TeX's and not the browser's. A browser fills each line in
  -- turn at the natural width of its spaces, and TeX weighs the whole
  -- paragraph and may shrink them, so a justified line on paper can take a
  -- word the editor sends down. On example.mdm two lines do, and they are the
  -- only two where the justified paper and the ragged one differ: the string's
  -- second line ends on `integer` for the editor's `an`, and the partials'
  -- fourth on `the` for `over`; the ragged paper ends both where the editor
  -- does (measured in the roman, with the words kept whole and divided alike).
  -- Taking the shrink out of the spaces made it worse, not better: TeX then
  -- balances the lines, and the partials' first line ended a word short, on
  -- `name` for `acoustics`. Open.
  if l.text_align == "justify" then
    put("\\AtBeginDocument{\\setlength{\\parindent}{0pt}}")
  elseif l.hyphenation == "auto" then
    -- Infinite right stretch in raggedright makes a short line cost nothing,
    -- so TeX never needs a discretionary hyphen. Finite stretch enables word
    -- division while retaining a ragged edge and fixed interword spaces.
    put("\\AtBeginDocument{\\raggedright\\rightskip=0pt plus 2em\\relax}")
  else
    put("\\AtBeginDocument{\\raggedright}")
  end
  -- The rule under a heading, #1 ems of the body under the baseline of its
  -- last line (HEAD_RULE_AIR has the distances and where they come from). The
  -- skip is taken from the baseline and not from the bottom of the line:
  -- \prevdepth is the last line's depth, so it comes off, and a line with
  -- descenders no longer pushes the rule down, as in the editor, where the
  -- rule is the border of a line box of a fixed height (measured with an air
  -- of 0.57: the rule stood 0.571 em under a one-line h1 and 0.573 under a
  -- wrapped one whose last line had descenders, where the depth had put it at
  -- 0.58 and 1.05).
  put("\\newcommand*{\\mdmheadrule}[1]{\\par\\nobreak" ..
      "\\vskip\\dimexpr #1\\mdmem-\\prevdepth\\relax" ..
      "{\\color{mdmrule}\\hrule height 0.8pt}}")
  -- A display formula, numbered or not, in a cell of a table set as `l`,
  -- which LaTeX builds as a box of one line (LR mode), where there is no
  -- paragraph to end and no space to add: the \par of the band stopped
  -- the PDF with "Not allowed in LR mode" (a display formula in a pipe
  -- table's cell, seen on 2026-09-30 and there before the numbers came).
  -- There the drawing goes down lowered until the formula's own baseline is
  -- the row's (the drawing's line is a line under the display block, see
  -- \mdmequation), so that the words of the other cells stand level with
  -- it, and a number half an em after it on that baseline, which is how the
  -- page's cell sets them side by side.
  put("\\newif\\ifmdm@lr")
  put("\\newcommand{\\mdm@lrtest}{\\mdm@lrfalse\\ifinner\\ifhmode\\mdm@lrtrue\\fi\\fi}")
  -- A display formula with no number, in the band insert_math sets it in.
  -- #1 how far the formula's baseline stands above the drawing's, in
  -- \mdmem, #2 the drawing.
  put("\\newcommand{\\mdmdisplay}[2]{\\mdm@lrtest\\ifmdm@lr\\lower#1\\mdmem\\hbox{#2}\\else")
  put("  \\par\\addvspace{0.25\\mdmem}{\\centering#2\\par}\\addvspace{0.25\\mdmem}\\fi}")
  -- A numbered equation (the equations pass): the drawing on a line of its
  -- own and its number in parentheses at the right edge of the column, in
  -- the face of the text and on the formula's baseline, where amsmath sets
  -- a \tag; the band of air around it is a display equation's (insert_math).
  -- The drawing stands centred on the line while half of what it leaves,
  -- less the half em the page and the editor keep on either side of a
  -- formula, is as wide as the number and the half em before it; nearer
  -- than that it moves left to clear the number, which is what their grid
  -- does with the same widths (.mdm-eq in mdm-look.css, .mdm-math--numbered
  -- in style.css), and one too wide to stand beside the number is scaled
  -- down into what the number leaves, the shrink the other two's sideways
  -- scroll stands in for. The label takes the number for its text, so a
  -- \ref prints what the page prints, and \phantomsection gives the link to
  -- it somewhere to land. The drawing and the number are held in boxes of
  -- their own and not in TeX's scratch boxes: \phantomsection sets its anchor
  -- through \smash, which writes box 0, and the formulas of every numbered
  -- equation went missing from the page, their numbers left standing alone
  -- (seen 2026-09-30). The drawing's line is not the formula's: for a display
  -- formula the baseline the engraving measures is a line under the display
  -- block (katex_page), so the number is raised by #3, how far the formula's
  -- own baseline stands above it (scaled with a drawing that is scaled), and
  -- smashed so that it adds no height the band of air does not already
  -- have. A list item that opens on the equation has its bullet raised the
  -- same way, since the item's label goes onto this line on its baseline
  -- (it stood under the formula, level with nothing). Lowering the drawing
  -- instead would have moved the line after it: TeX spaces the next line
  -- by this one's depth. The lengths are dimens and not \newlength's skips: a skip being
  -- assigned reads on for a `plus`, expanded the \ifdim on the next line
  -- before the value was in, and compared the width of the equation before;
  -- every formula after the first came out scaled to the whole line (seen
  -- 2026-09-30). In a cell set as `l` (\ifmdm@lr, above) the drawing and
  -- the number go down side by side instead. #1 the label, #2 the number,
  -- #3 that rise in \mdmem, #4 the drawing.
  put("\\newdimen\\mdmeqfree")
  put("\\newdimen\\mdmeqnum")
  put("\\newdimen\\mdmeqlift")
  put("\\newbox\\mdmeqdrawing")
  put("\\newbox\\mdmeqtag")
  put("\\newcommand{\\mdmequation}[4]{%")
  put("  \\mdm@lrtest")
  put("  \\ifmdm@lr")
  put("  {\\setbox\\mdmeqdrawing=\\hbox{#4}\\mdmeqlift=#3\\mdmem")
  put("   \\phantomsection\\def\\@currentlabel{#2}\\label{#1}%")
  put("   \\lower\\mdmeqlift\\box\\mdmeqdrawing\\hspace{0.5\\mdmem}\\hbox{\\normalfont(#2)}}%")
  put("  \\else")
  put("  \\par\\addvspace{0.25\\mdmem}%")
  put("  {\\setbox\\mdmeqdrawing=\\hbox{#4}\\setbox\\mdmeqtag=\\hbox{\\normalfont(#2)}%")
  put("   \\mdmeqlift=#3\\mdmem")
  put("   \\mdmeqnum=\\dimexpr\\wd\\mdmeqtag+0.5\\mdmem\\relax")
  put("   \\mdmeqfree=\\dimexpr\\linewidth-\\wd\\mdmeqdrawing-\\mdmem\\relax")
  put("   \\ifdim\\mdmeqfree<\\mdmeqnum")
  put("     \\mdmeqlift=\\dimexpr\\mdmeqlift*\\numexpr\\dimexpr\\linewidth-\\mdmeqnum-\\mdmem\\relax\\relax")
  put("       /\\numexpr\\wd\\mdmeqdrawing\\relax\\relax")
  put("     \\setbox\\mdmeqdrawing=\\hbox{\\resizebox{\\dimexpr\\linewidth-\\mdmeqnum-\\mdmem\\relax}{!}{\\box\\mdmeqdrawing}}%")
  put("     \\mdmeqfree=\\mdmeqnum")
  put("   \\fi")
  put("   \\ifdim\\dimexpr2\\mdmeqnum\\relax>\\mdmeqfree")
  put("     \\advance\\mdmeqfree by -\\mdmeqnum")
  put("   \\else")
  put("     \\divide\\mdmeqfree by 2")
  put("   \\fi")
  put("   \\if@inlabel\\global\\setbox\\@labels=\\hbox{\\smash{\\raise\\mdmeqlift\\box\\@labels}}\\fi")
  put("   \\noindent\\phantomsection\\def\\@currentlabel{#2}\\label{#1}%")
  put("   \\makebox[\\linewidth][l]{\\hspace*{\\dimexpr\\mdmeqfree+0.5\\mdmem\\relax}\\box\\mdmeqdrawing")
  put("     \\hfill\\smash{\\raise\\mdmeqlift\\box\\mdmeqtag}}\\par}%")
  put("  \\addvspace{0.25\\mdmem}\\fi}")
  -- Two ways in, since the class is the document's to choose: KOMA, which is
  -- what Quarto gives a document that names none, restyles through its own
  -- hooks, and a standard class through titlesec, which KOMA is not on
  -- speaking terms with.
  -- The folio is set by the output routine, which the \AtBeginDocument ink
  -- above does not reach: on the dark side the page number came out black
  -- on the dark ground (measured, article and KOMA alike). The standard
  -- classes get their \ps@plain rebuilt with the ink in it (redefining
  -- \@oddfoot alone would not last: \maketitle's \thispagestyle{plain}
  -- runs \ps@plain again and puts the black one back); KOMA fonts its
  -- footer through an element of its own.
  -- The air over the author. Pandoc hangs the subtitle off \@title, so the
  -- \vskip 1.5em that article.cls puts between the title and the author is
  -- spent under the subtitle instead: 23.6 pt of it, against the 7.1 pt
  -- between the title and the subtitle (measured on example.pdf), which read
  -- as the name having come loose from the block it belongs to. Patched, not
  -- redefined, so a class whose \@maketitle is shaped otherwise (KOMA's, for
  -- one) is left with the spacing it has: the failure branch is deliberately
  -- empty, and the patch is a no-op there rather than an error.
  put("\\RequirePackage{etoolbox}")
  put("\\patchcmd{\\@maketitle}{\\vskip 1.5em}{\\vskip 0.5em}{}{}")
  -- The title at the size and weight the page gives it, 2 ems of the body at
  -- a 1.3 leading and bold (`body .title` in mdm-look.css draws it as an h1:
  -- 32px and 600 on the 16px body, measured), where the class drew it at its
  -- own \LARGE in an article, 1.728 of the body, and \huge under KOMA, 1.894
  -- (measured). Patched in both shapes of \@maketitle; a class that has
  -- neither keeps its own, the failure branches being empty. The subtitle
  -- Pandoc hangs off \@title in \large would take the title's bold with it,
  -- where the page sets it at 300, so it goes back to the medium weight. Its
  -- size and the author's stay the class's, \large, against the page's 1.33
  -- and 0.9 of the body, and the block stays centred where the page sets it
  -- flush left (measured). Open.
  local title = "\\fontsize{2\\mdmem}{2.6\\mdmem}\\linespread{1}\\selectfont\\bfseries"
  put("\\patchcmd{\\@maketitle}{\\LARGE \\@title}{" .. title .. " \\@title}{}{}")
  put("\\patchcmd{\\@maketitle}{\\huge \\@title}{" .. title .. " \\@title}{}{}")
  put("\\AtBeginDocument{\\patchcmd{\\@title}{\\large}{\\mdseries\\large}{}{}}")
  -- The heading sizes, in ems of the body text and by the level of the
  -- Markdown heading, not by what LaTeX calls the command that draws it. One
  -- ladder for both faces, the editor's (style.css, after
  -- `#app .cm-line.mdm-h6`): Markdown's 2 / 1.5 / 1.25 at the top, then each
  -- level halving what the one above stands over the body, 1.125 and 1.0625,
  -- down to the body at h6. Leading is 1.3 of the size, the editor's, written
  -- to the last digit: rounded to two places it set a wrapped h3's lines
  -- 1.304 of its size apart (measured).
  local HEAD = {
    { "2", "2.6" }, { "1.5", "1.95" }, { "1.25", "1.625" },
    { "1.125", "1.4625" }, { "1.0625", "1.38125" }, { "1", "1.3" },
  }
  -- The command each level is drawn with (heading_commands, over look_tex):
  -- `#` is \section in an article and \chapter in a class with chapters, and
  -- every level under it one command further down. Sized by the command's
  -- name, as this used to be, a class with chapters drew `#` at its own size
  -- (2.488 under report and book, 1.894 under scrreprt and scrbook, 2.074
  -- under memoir) and every level from `##` down at the size of the level
  -- above it (measured). A sixth level has a command only under chapters,
  -- where it is \subparagraph; in an article Pandoc has none for it and
  -- writes a plain paragraph, so the Header filter (sixth_heading) sends it
  -- to \mdmheadsix below, bold at the body's size as the editor draws it.
  -- Every level has a format of its own, so Quarto's block-headings wrapper
  -- decides nothing any more. It rewraps \paragraph and \subparagraph to
  -- stand free of the text, titlesec then had no format for the rewrapped
  -- \subparagraph, and a `#####` under `documentclass: article`, or a `######`
  -- under report or book, stopped the PDF with "titlesec Error: No format for
  -- this command" (reproduced with the filter as it stood).
  -- \linespread{1} goes before \selectfont in every heading's font, so that
  -- the leading written in HEAD is the one drawn: the \linespread{1.417} of
  -- the prose was multiplied into it, and a heading that wrapped was measured
  -- at 1.84 of its size from one line to the next. Now 1.300 at every level,
  -- in both faces, under article, report, book, scrartcl, scrreprt and
  -- scrbook (measured). The heading's strut comes from the same leading, so
  -- the air over a heading shrank with it: an h2 stood 4.48 em under the
  -- prose over it in an article and 5.10 under KOMA, and stands 3.67 and 4.29
  -- now, where the editor leaves 3.91 (baseline to baseline, measured).
  local heads = l.heads or { "section", "subsection", "subsubsection", "paragraph", "subparagraph" }
  local LEAD = "\\linespread{1}"
  put("\\@ifundefined{sectionlinesformat}{%")
  put("  \\def\\ps@plain{\\let\\@mkboth\\@gobbletwo")
  put("    \\let\\@oddhead\\@empty\\let\\@evenhead\\@empty")
  put("    \\def\\@oddfoot{{\\color{mdmink}\\reset@font\\hfil\\thepage\\hfil}}%")
  put("    \\let\\@evenfoot\\@oddfoot}%")
  put("  \\pagestyle{plain}%")
  put("  \\RequirePackage{titlesec}%")
  -- Under a standard class the air around a heading goes by its level too,
  -- so that a level has the same air whichever command draws it: left to its
  -- command, a `##` under report is a \section and took the air of an
  -- article's `#`. These are article.cls's own skips for \section,
  -- \subsection and \subsubsection, and for the levels under them the 3ex
  -- and 2ex titlesec falls back to, which is what an article has drawn them
  -- with so far. An ex is the body's here, titlesec reading these before it
  -- sets the heading's own size. The 0pt on the left takes out the
  -- \parindent article.cls indents a \subparagraph by.
  -- Against the editor the paper stands 0.18 to 0.26 em short over h2 to h6,
  -- and from 0.74 em short to 0.20 over under them (in the sans, which the
  -- editor's roman matches once its heading lines keep their height;
  -- baseline to baseline, measured). Open.
  local AIR = {
    { "3.5ex plus 1ex minus .2ex", "2.3ex plus .2ex" },
    { "3.25ex plus 1ex minus .2ex", "1.5ex plus .2ex" },
    { "3.25ex plus 1ex minus .2ex", "1.5ex plus .2ex" },
    { "3ex plus .9ex minus .18ex", "2ex plus .2ex" },
    { "3ex plus .9ex minus .18ex", "2ex plus .2ex" },
    { "3ex plus .9ex minus .18ex", "2ex plus .2ex" },
  }
  -- A chapter is drawn the way an article draws its `#`, which takes
  -- titlesec's straight class. In the top class titlesec keeps \chapter in,
  -- the air over it goes in through a \vspace* that stays at the top of the
  -- page, and Quarto's \parskip goes in over and under it besides: the
  -- chapter's baseline stood 6.05 em under the top of the text where an
  -- article's `#` stands 1.82 (measured in the roman; the sans within 0.02
  -- em), and in the straight class it stands where the article's does, to
  -- the thousandth of an em in both faces (pdftotext's word boxes, measured
  -- under report and book). The page break is the class's own, the first
  -- three things report.cls and book.cls do in \chapter: a fresh page (a
  -- right-hand one where the class opens chapters there), the plain style on
  -- it, and no float over the heading. The straight class leaves out the
  -- break under a heading that has just been set, and a `#` straight under
  -- another `#` came out on the same page as it (measured under report); the
  -- \@nobreakfalse puts the class's behaviour back. A number, when the
  -- document asks for them, hangs before the title as a section's does, `1
  -- Introduction` on one line, where report.cls sets `Chapter 1` on a line
  -- of its own over it.
  if heads[1] == "chapter" then
    put("  \\titleclass{\\chapter}{straight}%")
    put("  \\providecommand*{\\chapterbreak}{\\if@openright\\cleardoublepage\\else\\clearpage\\fi")
    put("    \\thispagestyle{plain}\\global\\@topnum\\z@}%")
    put("  \\preto\\chapter{\\global\\@nobreakfalse}%")
  end
  -- \\filright in every format: a heading is ragged in the editor, where
  -- justification is for prose (style.css), and it never divides there. Under
  -- a standard class titlesec sets a heading in the paragraph shape of the
  -- text, so with the prose justified a heading that wrapped reached both
  -- margins (measured: the two lines of a wrapped `##` in an article both
  -- ended at 561.3 bp), and with the prose ragged and divided it took the
  -- finite stretch that lets TeX divide a word. KOMA's own \\raggedsection
  -- already does this for its classes; the sixth level, which is ours under
  -- both, says \\raggedright for itself.
  for level = 1, 6 do
    local cmd = heads[level]
    if cmd then
      put("  \\titleformat{\\" .. cmd .. "}[hang]{\\filright\\color{mdmink}\\bfseries" .. LEAD ..
          "\\fontsize{" .. HEAD[level][1] .. "\\mdmem}{" .. HEAD[level][2] ..
          "\\mdmem}\\selectfont}{\\the" .. cmd .. "}{1em}{}" ..
          (level <= 2 and "[\\mdmheadrule{" .. HEAD_RULE_AIR[roman and "roman" or "sans"][level] ..
            "}]" or "") .. "%")
      put("  \\titlespacing*{\\" .. cmd .. "}{0pt}{" .. AIR[level][1] .. "}{" ..
          AIR[level][2] .. "}%")
    end
  end
  -- The sixth level in an article, where Pandoc has no command for it and
  -- writes it as a plain paragraph (the Header filter, further down, hands it
  -- here instead): bold, at the body's size and leading, flush, with the air
  -- the levels over it have, and the paragraph after it neither indented nor
  -- parted from it by a page.
  put("  \\newcommand*{\\mdmheadsix}[1]{\\par\\addvspace{" .. AIR[6][1] .. "}" ..
      "{\\noindent\\raggedright\\color{mdmink}\\bfseries" .. LEAD .. "\\fontsize{" .. HEAD[6][1] ..
      "\\mdmem}{" .. HEAD[6][2] .. "\\mdmem}\\selectfont #1\\par}" ..
      "\\nobreak\\vskip " .. AIR[6][2] .. "\\relax\\@afterheading}%")
  put("}{%")
  put("  \\setkomafont{disposition}{\\bfseries\\color{mdmink}}%")
  -- pagenumber and not pageheadfoot alone: KOMA's pagenumber element opens
  -- with \normalcolor, which threw away any ink the head-and-foot element
  -- set before it (measured: the folio stayed black on the dark side).
  put("  \\setkomafont{pageheadfoot}{\\color{mdmink}}%")
  put("  \\addtokomafont{pagenumber}{\\color{mdmink}}%")
  -- KOMA sets a subtitle with an element of its own, which takes the title's
  -- font and with it the bold of the disposition above; the page sets the
  -- subtitle at 300 (measured), so it goes back to the medium weight here as
  -- it does under a standard class (the \@title patch over the headings).
  put("  \\addtokomafont{subtitle}{\\mdseries}%")
  for level = 1, 6 do
    local cmd = heads[level]
    if cmd then
      put("  \\addtokomafont{" .. cmd .. "}{\\fontsize{" .. HEAD[level][1] .. "\\mdmem}{" ..
          HEAD[level][2] .. "\\mdmem}" .. LEAD .. "\\selectfont}%")
    end
  end
  -- Under KOMA every level under the first stands on a line of its own,
  -- flush with the text, with the skips KOMA gives a \subsection, whatever
  -- command draws it; under chapters that is what gives \section the air of
  -- the h2 it is (with its own skips it stood 0.13 em further from the prose
  -- over it and 0.42 em further from the prose under it than the same `##`
  -- in an article). KOMA runs \paragraph and \subparagraph in, the text going
  -- on after them on the same line; Quarto's template stands them apart by
  -- closing each with an empty \mbox, but the heading is then the start of a
  -- paragraph that ends after its font has closed, so a wrapped one took the
  -- body's leading, 1.564 and 1.656 of its size (measured). Redeclared with a
  -- positive afterskip they are displayed headings as \subsubsection is, and
  -- the redeclaration defines the command anew, so Quarto's wrapper goes with
  -- it. indent=\z@: KOMA indents a \subparagraph by the paragraph indent it
  -- keeps aside, which under `indent: true` set `#####` 14.2 bp in from the
  -- text in the roman and 11.6 in the sans (measured; the prose itself is
  -- never indented here, the \raggedright above setting \parindent to zero).
  -- The air under h3 to h6 is left open: 3.17 em from a heading's baseline to
  -- the prose's on paper, 2.5 to 2.6 in the editor (measured, both faces).
  local below = {}
  for level = 2, 6 do
    local cmd = heads[level]
    if cmd and cmd ~= "chapter" and cmd ~= "part" then below[#below + 1] = cmd end
  end
  put("  \\RedeclareSectionCommands[beforeskip=-3.25ex\\@plus -1ex \\@minus -.2ex," ..
      "afterskip=1.5ex \\@plus .2ex,indent=\\z@]{" .. table.concat(below, ",") .. "}%")
  -- The sixth level in an article (the Header filter, further down), with
  -- the skips every level under the first has here.
  put("  \\newcommand*{\\mdmheadsix}[1]{\\par\\addvspace{3.25ex\\@plus 1ex\\@minus .2ex}" ..
      "{\\noindent\\raggedright\\color{mdmink}\\bfseries" .. LEAD .. "\\fontsize{" .. HEAD[6][1] ..
      "\\mdmem}{" .. HEAD[6][2] .. "\\mdmem}\\selectfont #1\\par}" ..
      "\\nobreak\\vskip 1.5ex\\@plus .2ex\\relax\\@afterheading}%")
  -- The rule goes under h1 and h2, whichever commands draw them, at the
  -- distance the editor draws it at in this face (HEAD_RULE_AIR).
  local air = HEAD_RULE_AIR[roman and "roman" or "sans"]
  local ruled = "\\Ifstr{#1}{" .. heads[1] .. "}{\\mdmheadrule{" .. air[1] ..
    "}}{\\Ifstr{#1}{" .. heads[2] .. "}{\\mdmheadrule{" .. air[2] .. "}}{}}"
  put("  \\renewcommand*{\\sectionlinesformat}[4]{%")
  put("    \\@hangfrom{\\hskip #2#3}{#4}" .. ruled .. "%")
  put("  }%")
  -- A \chapter, where there are chapters, is the h1 the editor draws: the
  -- size, the rule and the afterskip of the \section it stands for in an
  -- article, the class's page break kept (a new page, and a right-hand one
  -- under scrbook's open=right). beforeskip is nothing, since a chapter
  -- always opens a page and a section that opens one loses its skip there:
  -- with KOMA's default the title stood 7.2 em lower than an article's first
  -- \section, and with nothing it is 0.187 em lower than KOMA's article sets
  -- its `#` in the roman and 0.363 in the sans, KOMA hanging a chapter's first
  -- line from \topskip and the heading's leading where the top of a page
  -- hangs a section's from the height of its letters (pdftotext's word boxes,
  -- measured under scrreprt and scrbook); that much is left. afterindent=false
  -- says what the sign of a negative beforeskip used to, that the paragraph
  -- after it is not indented. Under `chapterprefix=true`, where "Chapter 1"
  -- stands on a line of its own over the title, the prefix format puts the
  -- same rule under the title.
  if heads[1] == "chapter" then
    put("  \\@ifundefined{chapterlinesformat}{}{%")
    put("    \\RedeclareSectionCommand[beforeskip=\\z@,afterindent=false," ..
        "afterskip=2.3ex \\@plus .2ex]{chapter}%")
    put("    \\renewcommand*{\\chapterlinesformat}[3]{\\@hangfrom{#2}{#3}" .. ruled .. "}%")
    put("    \\renewcommand*{\\chapterlineswithprefixformat}[3]{#2#3" .. ruled .. "}%")
    put("  }%")
  end
  put("}")
  put("\\makeatother")

  -- A document with no code block at all is written with none of these
  -- commands defined, so the whole group is asked for first.
  put("\\makeatletter")
  put("\\@ifundefined{KeywordTok}{}{%")
  for _, token in ipairs(TOKENS) do
    -- Weight and slant go with the colour: the editor paints its code with
    -- ten colours and nothing else, where Pandoc bolds a keyword and slants a
    -- comment (the `font-weight: inherit` of the stylesheet). The error slot
    -- is not one of the ten and carries its own name.
    local slot = token[2] == "error" and "mdmerror" or ("mdmsyn" .. token[2])
    put("  \\renewcommand{\\" .. token[1] .. "}[1]{\\textcolor{" .. slot .. "}{#1}}%")
  end
  put("}")
  put("\\makeatother")
  -- A quote carries the editor's left border as well as its quieter ink: 3px
  -- of the rule colour at 22% (0.19em at a 16px text), 14px of air after it
  -- (0.88em), and the 40px the browser indents a blockquote by on either side
  -- (2.5em). framed draws the rule, so a long quote still breaks across
  -- pages; without framed the colour travels alone, as it did before.
  put("\\colorlet{mdmquoterule}{mdmink!22!mdmpage}")
  put("\\usepackage{etoolbox}")
  put("\\IfFileExists{framed.sty}{%")
  put("  \\usepackage{framed}%")
  put("  \\renewenvironment{quote}{%")
  put("    \\def\\FrameCommand{\\hspace{2.5\\mdmem}" ..
      "{\\color{mdmquoterule}\\vrule width 0.19\\mdmem}\\hspace{0.88\\mdmem}}%")
  put("    \\MakeFramed{\\advance\\hsize-\\width" ..
      "\\advance\\hsize-2.5\\mdmem\\FrameRestore}\\color{mdmquiet}}%")
  put("  {\\endMakeFramed}%")
  put("}{\\AtBeginEnvironment{quote}{\\color{mdmquiet}}}")
  -- A thematic break the way the editor draws it: a hairline of the ink at
  -- 16%, the full measure wide, 0.6em of air on either side (the 2px and the
  -- margins of `body hr` in mdm-look.css), where LaTeX's own is a black rule
  -- half the line long. The HorizontalRule filter below spends it.
  put("\\colorlet{mdmhrrule}{mdmink!16!mdmpage}")
  put("\\newcommand{\\mdmthematicbreak}{\\par\\vspace{0.6\\mdmem}" ..
      "{\\color{mdmhrrule}\\hrule height 0.125\\mdmem}\\vspace{0.6\\mdmem}}")
  -- A caption the way the editor draws one (`#app .mdm-figcaption`) and the
  -- page with it: at 0.956 of the text (15.3 px on the 16 px body), its lines
  -- 1.7 of its own size apart, and a figure's flush left and ragged even where
  -- the prose is justified. The class set every caption at the size of the
  -- text, centred when it fitted on one line and justified when it did not
  -- (pdftotext gave a word of the caption the box of a word of the prose). A
  -- table's caption keeps the class's centring, which is where the page sets
  -- it (Quarto centres a table's caption, on screen and printed; the editor
  -- draws none). The leading is written
  -- as drawn, \\linespread{1} ahead of it as in the headings; the colour is
  -- the default one above. Under a picture the editor leaves the 0.53em of
  -- its margin and the half leading of the caption's line, which puts the
  -- caption's baseline 1.883 ems of the text under the picture in the roman
  -- and 1.680 in the sans; the class's 10 pt put it at 2.136 in an article,
  -- and 0.747 of the text puts it at 1.884 in the roman, 1.896 in the sans
  -- and 1.898 under KOMA (baselines off the pixels, 2026-09-27). Quarto
  -- loads the caption package for every PDF, figure or no figure; a
  -- template that does not keeps its own captions.
  put("\\makeatletter")
  put("\\@ifpackageloaded{caption}{%")
  put("  \\DeclareCaptionFont{mdmcaption}{\\linespread{1}\\fontsize{0.956\\mdmem}{1.6252\\mdmem}\\selectfont}%")
  put("  \\captionsetup{font+=mdmcaption}%")
  put("  \\captionsetup[figure]{justification=raggedright,singlelinecheck=false,skip=0.747\\mdmem}%")
  put("}{}")
  put("\\makeatother")

  -- The fill a score can be given (mdm.scoreFill), one colour per side, as a
  -- box the block below puts the engraving in. With no fill the box is the
  -- engraving and nothing else, so the two cases read the same further down.
  -- The corner the browser rounds by 4 px is not rounded here, which would
  -- take a package for the sake of two pixels on paper.
  local fill = SCORE_FILLS[l.score_fill]
  if fill then
    color("mdmscorefill", (l.side == "dark") and fill.dark or fill.light)
    put("\\newcommand{\\mdmscore}[1]{{\\setlength{\\fboxsep}{0.7em}" ..
        "\\colorbox{mdmscorefill}{#1}}}")
    -- A score at the text width has to give the padding back, or the box it
    -- sits in would hang 0.7 em over either margin.
    put("\\newcommand{\\mdmscorewidth}{\\dimexpr\\linewidth-1.4em\\relax}")
    -- The same fill under a score that goes down in slices: the box hugs
    -- each slice, with the 0.7 em of side padding written out instead of
    -- left to \fboxsep, which would open a gap between one slice and the
    -- next; the air above the first and below the last is a rule of the
    -- fill. So the ground runs unbroken behind the whole score, and stops
    -- at the foot of the page when the score is broken there.
    put("\\newcommand{\\mdmslice}[1]{{\\setlength{\\fboxsep}{0pt}" ..
        "\\colorbox{mdmscorefill}{\\hspace{0.7em}#1\\hspace{0.7em}}}}")
    put("\\newcommand{\\mdmslicepad}[1]{\\noindent{\\color{mdmscorefill}" ..
        "\\rule{#1}{0.7em}}\\par}")
  else
    put("\\newcommand{\\mdmscore}[1]{#1}")
    put("\\newcommand{\\mdmscorewidth}{\\linewidth}")
    put("\\newcommand{\\mdmslice}[1]{#1}")
    put("\\newcommand{\\mdmslicepad}[1]{}")
  end
  -- The width an abcjs engraving is set at, which insert_score hands over in
  -- ems: its own, one CSS pixel to a sixteenth of the em, unless that is
  -- wider than the box a score may take, which a wide %%staffwidth or a
  -- narrow sheet can ask for; then the box, the shrink the editor's sideways
  -- scroll stands in for.
  put("\\newlength{\\mdmscorew}")
  put("\\newcommand{\\mdmscoreat}[1]{\\setlength{\\mdmscorew}{#1\\mdmem}%")
  put("  \\ifdim\\mdmscorew>\\mdmscorewidth\\setlength{\\mdmscorew}{\\mdmscorewidth}\\fi}")
  -- The band of air around a score: the editor gives every block 1.5em of
  -- vertical margin (`.mdm-block` in mdm.css), where the PDF set one down
  -- with no more than the gap of a paragraph. The page already puts its
  -- \\parskip in front of the engraving (KOMA's parskip=half, about 0.85em
  -- here), and the \\addvspace tops it up to the editor's 1.5; being
  -- \\addvspace and not \\vspace, it does not pile onto the skip of a heading
  -- just above. The group keeps a \\centering to the engraving it centres.
  put("\\newcommand{\\mdmscoreband}[1]{\\par\\addvspace{0.65\\mdmem}" ..
      "{#1\\par}\\addvspace{0.65\\mdmem}}")
  -- What holds the slices of a score together: every skip TeX would put
  -- between two paragraphs and between two lines, zeroed. \parskip is half
  -- a line here (KOMA's parskip=half) and \baselineskip a whole one, and
  -- either would open a seam across the staff. What is left between two
  -- slices is a legal breakpoint with no glue in it, which is the whole
  -- point: the page may break there, and if it does not, the slices tile
  -- into one drawing.
  put("\\newcommand{\\mdmslicestack}[1]{{\\parskip=0pt\\parindent=0pt" ..
      "\\baselineskip=0pt\\lineskip=0pt\\lineskiplimit=0pt\\relax#1\\par}}")
  return table.concat(out, "\n")
end


local function is_abc_block(el)
  return el.classes:includes("abc")
end

local function sha1(s)
  local ok, digest = pcall(function() return pandoc.utils.sha1(s) end)
  if ok then return digest end
  return pandoc.sha1(s)
end

local function file_exists(path)
  local f = io.open(path, "r")
  if f then f:close() return true end
  return false
end

local function find_abcm2ps(meta_path)
  if meta_path and file_exists(meta_path) then return meta_path end
  if file_exists("tools/bin/abcm2ps") then return "tools/bin/abcm2ps" end
  if quarto.project and quarto.project.directory then
    local p = quarto.project.directory .. "/tools/bin/abcm2ps"
    if file_exists(p) then return p end
  end
  return "abcm2ps" -- trust the PATH
end

local abcm2ps_path = nil

local function html_escape(s)
  s = s:gsub("&", "&amp;"):gsub("<", "&lt;"):gsub(">", "&gt;")
  return s
end

-- The look goes on every HTML render, music or no music: the ground, the ink
-- and the code cards are the document's, not the scores'. The stylesheet is
-- the port of the editor's own; the block written beside it carries the
-- values of the look in force.
-- The sheet the header asks for, under the name a printed page gives it. A
-- PDF typeset with LaTeX already takes `papersize` (Pandoc's template turns
-- `a4` into the class's `a4paper`), while the page the extension prints its
-- PDF from had no sheet of its own: Chrome printed every document on Letter,
-- `papersize: a4` or not (measured on Chrome 151, 2026-10-02). The page is
-- given the size in its print rules, so a reader's Ctrl+P lands on it too.
-- It is read where the typeset PDF reads it: `format.pdf.papersize` over a
-- top-level `papersize`, which is how Quarto merges the two for LaTeX. The
-- first is missing from the metadata of a render to HTML, which carries the
-- `format.html` options alone (measured on Quarto 1.9.37), and example.mdm
-- keeps its PDF options under `format: pdf:`, so the header of the copy is
-- read once more here, by Pandoc's own reader and not by a pattern.
-- The values are CSS's names for the class options LaTeX takes. The measure
-- is the editor's 820 px on any of them: an A4 sheet printed every line of
-- the Letter one with the same breaks (2026-10-02).
local PAPER_SIZES = {
  a3 = "A3", a4 = "A4", a5 = "A5", b4 = "B4", b5 = "B5",
  letter = "letter", legal = "legal",
  -- CSS has no name for it: 7.25 by 10.5 inches, as LaTeX's executivepaper.
  executive = "7.25in 10.5in",
}

local function header_meta()
  local file = quarto.doc.input_file
  local f = file and io.open(file, "r")
  if not f then return nil end
  local text = f:read("a") or ""
  f:close()
  local fm = text:match("^%-%-%-[ \t]*\r?\n(.-\r?\n)%-%-%-[ \t]*\r?\n")
    or text:match("^%-%-%-[ \t]*\r?\n(.-\r?\n)%.%.%.[ \t]*\r?\n")
  if not fm then return nil end
  local ok, doc = pcall(pandoc.read, "---\n" .. fm .. "---\n", "markdown")
  return ok and doc.meta or nil
end

local function paper_size(meta)
  local named = meta.papersize
  local header = header_meta()
  local formats = header and header.format
  local pdf = pandoc.utils.type(formats) == "table" and formats.pdf or nil
  if pandoc.utils.type(pdf) == "table" and pdf.papersize then named = pdf.papersize end
  if not named then return nil end
  local key = (pandoc.utils.stringify(named):lower():gsub("%s+", "")):gsub("paper$", "")
  if PAPER_SIZES[key] then return PAPER_SIZES[key] end
  quarto.log.warning("mdm: papersize " .. key .. " is not a sheet the printed page " ..
    "knows (a3, a4, a5, b4, b5, letter, legal, executive); the browser prints " ..
    "it on its own.")
  return nil
end

local function ensure_look()
  if look_added then return end
  look_added = true
  if quarto.doc.is_format("latex") then
    quarto.doc.include_text("in-header", look_tex(look))
    return
  end
  -- With the script that measures, when the page is about to be printed,
  -- what a table and a display equation need (resources/mdm-paper.js): the
  -- sheet's rules draw one the measure cannot hold smaller, and whole. And
  -- the one that names the links whose words are their own address
  -- (resources/mdm-address.js), which the stylesheet sets in the code face:
  -- the ones in the reference list are citeproc's, written after this
  -- filter and after mdm-after.lua where the extension hands that one in.
  quarto.doc.add_html_dependency({
    name = "mdm-look",
    version = "0.1.0",
    stylesheets = { "resources/mdm-look.css" },
    scripts = { "resources/mdm-paper.js", "resources/mdm-address.js" },
  })
  -- The roman travels only for a page set in it: four faces are 191 KB, and a
  -- self-contained export takes every dependency inside the file, so a page in
  -- the sans would carry a face it never draws a letter with.
  if look.text_font == "roman" then
    -- Which outlines the four faces come with. A page read on a screen takes
    -- the ones the editor draws with, whose outlines are CFF: FreeType hints
    -- them to the pixel, and the page has to be drawn as the editor is. A
    -- page the extension renders to print it (look.print_faces, set in Meta)
    -- takes the same four with TrueType outlines, resources/lm/print/, under
    -- the names the stylesheet already asks for, so the sheet is one and the
    -- page does not know the difference. Chrome's PDF writer embeds a face
    -- with CFF outlines as a Type 3 font, a drawing for each glyph, and a
    -- viewer fills those as shapes: the prose came out 9 % lighter than the
    -- editor draws it in pdf.js and 8 % in Chrome's own viewer, and lighter
    -- than the equations beside it, whose faces are embedded as fonts; with
    -- TrueType outlines it is 1 % and 6 % (one row of prose, MDM Dark,
    -- measured 2026-10-04). On a screen the TrueType ones are not hinted and
    -- stand a pixel softer, so they are for paper alone
    -- (tools/lm-print-faces/make.py makes them and says the rest).
    local faces = look.print_faces == "truetype" and "resources/lm/print/" or "resources/lm/fonts/"
    quarto.doc.add_html_dependency({
      name = "mdm-roman",
      version = "2.004",
      stylesheets = { "resources/lm/mdm-roman.css" },
      resources = {
        { name = "fonts/LatinModernRoman-Regular.woff2", path = faces .. "LatinModernRoman-Regular.woff2" },
        { name = "fonts/LatinModernRoman-Italic.woff2", path = faces .. "LatinModernRoman-Italic.woff2" },
        { name = "fonts/LatinModernRoman-Bold.woff2", path = faces .. "LatinModernRoman-Bold.woff2" },
        { name = "fonts/LatinModernRoman-BoldItalic.woff2", path = faces .. "LatinModernRoman-BoldItalic.woff2" },
      },
    })
  end
  quarto.doc.include_text("in-header", look_css(look))
  -- The sheet (paper_size), after the look's stylesheet, whose @page sets
  -- `size: auto`: of two @page rules the later one wins, which the test that
  -- prints an A4 and an A5 holds.
  if look.paper then
    quarto.doc.include_text("in-header",
      "<style>@media print { @page { size: " .. look.paper .. "; } }</style>")
  end
  -- The contents once more, for paper (resources/mdm-toc.js), on a page the
  -- writer is making contents for and on no other, and not where the header
  -- asks them of the page and not of the PDF (look.print_toc, set in Meta).
  if PANDOC_WRITER_OPTIONS.table_of_contents and look.print_toc ~= "hidden" then
    quarto.doc.add_html_dependency({
      name = "mdm-toc",
      version = "1.0.0",
      scripts = { "resources/mdm-toc.js" },
    })
  end
  if look.hyphenation == "auto" then
    quarto.doc.add_html_dependency({
      name = "mdm-hyphenation",
      version = "1.0.0",
      scripts = { "resources/hyphenation-patterns.js", "resources/mdm-hyphenation.js" },
    })
  end
end

local function ensure_html_deps()
  if deps_added then return end
  deps_added = true
  quarto.doc.add_html_dependency({
    name = "mdm-abcjs",
    version = "6.7.0",
    scripts = { "resources/abcjs-basic-min.js", "resources/mdm-repeats.js", "resources/mdm-rows.js", "resources/mdm.js" },
    stylesheets = { "resources/abcjs-audio.css", "resources/mdm.css" },
  })
end

-- The engine the formulas are set with, riding with the page: KaTeX, the one
-- the editor draws with and the one the PDF is set in, the script that reads
-- the formulas back out of the page (resources/mdm-math.js) and the faces the
-- stylesheet names. A dependency and not a folder beside the output, because
-- that is what a self-contained export knows how to take inside the file:
-- `embed-resources: true` inlines a dependency and rewrites the faces into it,
-- while a folder of our own it only leaves where it is, and a page moved away
-- from it showed its formulas as LaTeX source.
local katex_added = false
local function ensure_katex_dep()
  if katex_added then return end
  katex_added = true
  quarto.doc.add_html_dependency({
    name = "mdm-katex",
    version = "0.18.4",
    scripts = { "resources/katex/katex.min.js", "resources/mdm-math.js" },
    stylesheets = { "resources/katex/katex.min.css" },
    resources = {
      { name = "fonts/KaTeX_AMS-Regular.woff2", path = "resources/katex/fonts/KaTeX_AMS-Regular.woff2" },
      { name = "fonts/KaTeX_Caligraphic-Bold.woff2", path = "resources/katex/fonts/KaTeX_Caligraphic-Bold.woff2" },
      { name = "fonts/KaTeX_Caligraphic-Regular.woff2", path = "resources/katex/fonts/KaTeX_Caligraphic-Regular.woff2" },
      { name = "fonts/KaTeX_Fraktur-Bold.woff2", path = "resources/katex/fonts/KaTeX_Fraktur-Bold.woff2" },
      { name = "fonts/KaTeX_Fraktur-Regular.woff2", path = "resources/katex/fonts/KaTeX_Fraktur-Regular.woff2" },
      { name = "fonts/KaTeX_Main-Bold.woff2", path = "resources/katex/fonts/KaTeX_Main-Bold.woff2" },
      { name = "fonts/KaTeX_Main-BoldItalic.woff2", path = "resources/katex/fonts/KaTeX_Main-BoldItalic.woff2" },
      { name = "fonts/KaTeX_Main-Italic.woff2", path = "resources/katex/fonts/KaTeX_Main-Italic.woff2" },
      { name = "fonts/KaTeX_Main-Regular.woff2", path = "resources/katex/fonts/KaTeX_Main-Regular.woff2" },
      { name = "fonts/KaTeX_Math-BoldItalic.woff2", path = "resources/katex/fonts/KaTeX_Math-BoldItalic.woff2" },
      { name = "fonts/KaTeX_Math-Italic.woff2", path = "resources/katex/fonts/KaTeX_Math-Italic.woff2" },
      { name = "fonts/KaTeX_SansSerif-Bold.woff2", path = "resources/katex/fonts/KaTeX_SansSerif-Bold.woff2" },
      { name = "fonts/KaTeX_SansSerif-Italic.woff2", path = "resources/katex/fonts/KaTeX_SansSerif-Italic.woff2" },
      { name = "fonts/KaTeX_SansSerif-Regular.woff2", path = "resources/katex/fonts/KaTeX_SansSerif-Regular.woff2" },
      { name = "fonts/KaTeX_Script-Regular.woff2", path = "resources/katex/fonts/KaTeX_Script-Regular.woff2" },
      { name = "fonts/KaTeX_Size1-Regular.woff2", path = "resources/katex/fonts/KaTeX_Size1-Regular.woff2" },
      { name = "fonts/KaTeX_Size2-Regular.woff2", path = "resources/katex/fonts/KaTeX_Size2-Regular.woff2" },
      { name = "fonts/KaTeX_Size3-Regular.woff2", path = "resources/katex/fonts/KaTeX_Size3-Regular.woff2" },
      { name = "fonts/KaTeX_Size4-Regular.woff2", path = "resources/katex/fonts/KaTeX_Size4-Regular.woff2" },
      { name = "fonts/KaTeX_Typewriter-Regular.woff2", path = "resources/katex/fonts/KaTeX_Typewriter-Regular.woff2" }
    },
  })
end

-- `place` is where the block's own `fig-align` stands it (block_options),
-- or nil for where every score stands: a class of its own, which
-- mdm-look.css reads into the margins of the drawing and of its player and
-- into the side of a caption over it.
local function render_html(el, place)
  ensure_html_deps()
  local playable = el.classes:includes("play")
  local html = string.format(
    '<figure class="mdm-block%s%s">' ..
    '<pre class="mdm-src" style="display:none">%s</pre>' ..
    '<div class="mdm-paper"></div>' ..
    '<div class="mdm-audio"></div>' ..
    '</figure>',
    playable and " mdm-play" or "",
    place and (" mdm-score-" .. place) or "",
    html_escape(el.text))
  return pandoc.RawBlock("html", html)
end

local function run(cmd)
  local ok, _, code = os.execute(cmd)
  return ok == true or code == 0
end

-- The folder the filter keeps its drawings in, made by Pandoc rather than by
-- a shell: `mkdir -p` goes to cmd.exe on Windows, which has no `-p` and makes
-- a folder of that name beside the document as well as the cache, and a PDF
-- asked of LaTeX runs it on a machine with no TeX too, when a document holds an
-- equation and no score (read in the code, 2026-09-28). Like `mkdir -p`, it
-- makes what is missing and is quiet about what is there.
local function make_cache()
  pcall(pandoc.system.make_directory, CACHE_DIR, true)
end

-- abcjs engraves a tune that names neither its number nor its key; abcm2ps,
-- which goes by the standard, engraves nothing at all from one, and it says so
-- by leaving with a status of 0 and no EPS behind it. The same block would
-- then be a staff in the editor and in the HTML and a paragraph of ABC source
-- in the PDF, so what the engraver insists on is supplied here when the block
-- has not got it: `X:1` for the reference number, and `K:C` for the key, which
-- draws the empty key signature and the treble clef abcjs falls back to
-- (measured on abcjs 6.7.0: clef treble, no accidentals). A block that names
-- either of them itself is passed through untouched.
--
-- The key is the field that closes the header, so it goes in front of the
-- first line that is none of them: not a comment or a directive (both open
-- with a `%`), not blank, and not a field of its own (a letter and a colon).
local function with_engraver_header(source)
  local has_x, has_k = false, false
  for line in source:gmatch("(.-)\n") do
    if line:match("^X%s*:") then has_x = true end
    if line:match("^K%s*:") then has_k = true end
  end
  if has_x and has_k then return source end
  local out = {}
  if not has_x then out[#out + 1] = "X:1" end
  local keyed = has_k
  for line in source:gmatch("(.-)\n") do
    if not keyed
      and not line:match("^%%")
      and not line:match("^%s*$")
      and not line:match("^%a%s*:")
    then
      out[#out + 1] = "K:C"
      keyed = true
    end
    out[#out + 1] = line
  end
  if not keyed then out[#out + 1] = "K:C" end
  return table.concat(out, "\n") .. "\n"
end

-- The two colours an engraving is drawn in, read off the look the way the
-- stylesheet reads them: the score takes the ink of the side (black on paper,
-- the editor's own light ink on the dark side), and the staff lines take the
-- grey of the side unless the editor was set to draw them in ink, where they
-- take the colour of the score itself (`currentColor` in the browser).
local function engraving_colors()
  local l = look or { side = "light", staff_lines = "gray" }
  local side = SIDES[l.side] or SIDES.light
  local ink = side.svg_ink
  if l.staff_lines == "gray" then return ink, side.staff end
  return ink, ink
end

-- The colours painted into the EPS, before it is turned into a PDF.
--
-- abcm2ps writes no colour of its own, and Ghostscript, which is what makes
-- the PDF of it, bakes the default black into everything it converts. So the
-- engraving arrived black whatever the page under it was: on the dark side the
-- score came out a shadow while the words abcm2ps sets around it, which are
-- shown and not stroked, came out in the ink like the rest of the text.
--
-- The ink goes in once, at the head of the page. The staff lines are the only
-- thing the engraver draws as a run of horizontals opened by `dlw` and closed
-- by `stroke`, and that run is what the grey wraps. The ledger lines over and
-- under the staff take the grey too, as the editor draws them (style.css,
-- `.abcjs-ledger`): they stood in the ink beside a grey staff, which the owner
-- pointed out (2026-10-02). abcm2ps draws them with four procedures of its
-- prolog, `hl`, `hl1`, `hl2` and the grace note's `ghl` (8.14.15), each
-- taking the point it starts from.
--
-- And they go under the notes, as the staff does and as the editor moves
-- them (sinkLedgers in main.js). abcm2ps draws a note's ledger lines before
-- its head, but one voice after another, so in two voices on a staff the
-- grey line of the second crossed the head the first has on that line, and
-- the slur under a grace note (seen in the raster, 2026-10-03). PostScript
-- paints over what is there, so the lines have to be drawn first, and the
-- page is drawn twice for it: once with nothing let through but the ledger
-- lines, in the grey, and once more with everything but them. The first
-- pass runs under an empty clip, which every gsave inside it inherits, and
-- a ledger procedure lifts it for its own stroke (initclip: the EPS is a
-- page of its own here, turned into a PDF before anything embeds it). In
-- the second each one runs under an empty clip of its own and hands on the
-- line width it leaves, so what follows it strokes as it always did. Drawn
-- in place, the two passes need nothing of where abcm2ps scales or moves a
-- voice. A prolog without one of the four is left as it is, and an EPS
-- that does not end on a `showpage` of its own keeps its ledger lines in
-- the ink.
--
-- The same run also has its width rewritten. abcm2ps strokes the staff at
-- `dlw`, 0.7 pt, which on a 96 dpi screen is 0.93 of a pixel: a viewer that
-- snaps thin strokes instead of anti-aliasing them then keeps or drops each
-- line by where it lands on the pixel grid, and whole staves came out with
-- one line left (reproduced with poppler at 96 dpi with anti-aliasing off:
-- the lower staff of the piano score in example.mdm lost four of its five).
-- The editor never shows this, since the browser gives an SVG stroke its
-- pixel whatever its width. 0.9 pt is 1.2 px at 96 dpi, a row of pixels at
-- any landing; against the 6 pt between lines it is a little heavier than
-- the editor's own ratio (0.7 over 7.75 SVG units, measured on abcjs 6.7.0),
-- which is the price of a line that cannot vanish. It goes into the cache
-- key below, so a width change re-engraves.
local STAFF_LINE_WIDTH = "0.9"

local function ps_color(hex)
  local r, g, b = hex:match("^#(%x%x)(%x%x)(%x%x)$")
  if not r then return "0 0 0 setrgbcolor" end
  return string.format(
    "%.3f %.3f %.3f setrgbcolor",
    tonumber(r, 16) / 255, tonumber(g, 16) / 255, tonumber(b, 16) / 255)
end

local LEDGER_PROCS = { "hl", "hl1", "hl2", "ghl" }

-- A line of PostScript for each ledger procedure, its name wherever the
-- line says NAME.
local function ledger_lines(line)
  local out = {}
  for _, name in ipairs(LEDGER_PROCS) do
    out[#out + 1] = (line:gsub("NAME", name))
  end
  return table.concat(out, "\n") .. "\n"
end

local function paint_eps(text, ink, staff)
  local painted = text:gsub("(%%%%EndSetup\n)", "%1" .. ps_color(ink) .. "\n", 1)
  local open, close = "", ""
  if staff ~= ink then
    open = ps_color(staff) .. " "
    close = " " .. ps_color(ink)
  end
  -- The run keeps everything but its `dlw`, whose width is replaced by the
  -- one above; the procedures that draw after it set their own before they
  -- stroke, so nothing needs putting back.
  painted = painted:gsub(
    "\ndlw ([^\n]-stroke)",
    "\n" .. open .. STAFF_LINE_WIDTH .. " SLW %1" .. close)
  if staff == ink then return painted end
  -- The page between the prolog (and the ink after it) and its showpage,
  -- drawn twice: the ledger lines, then everything but them.
  local prolog, page, tail = painted:match("^(.-%%%%EndSetup\n[^\n]*\n)(.*\n)(showpage\n.*)$")
  if not prolog then return painted end
  return prolog
    .. ledger_lines("/NAME where {pop /mdm_NAME /NAME load def} if")
    .. "gsave 0 0 0 0 rectclip\n"
    .. ledger_lines("/mdm_NAME where {pop /NAME {gsave initclip " .. ps_color(staff)
      .. " mdm_NAME grestore} def} if")
    .. page
    .. "grestore\n"
    .. ledger_lines("/mdm_NAME where {pop /NAME {gsave 0 0 0 0 rectclip mdm_NAME"
      .. " currentlinewidth grestore setlinewidth} def} if")
    .. page
    .. tail
end

-- The four corners of the ink of a graphic, EPS or PDF alike, measured by
-- ghostscript. What is read is text: the bbox device reports on stderr.
local function ink_bbox(path)
  local gs = io.popen(string.format(
    "gs -q -dBATCH -dNOPAUSE -sDEVICE=bbox %s 2>&1", path))
  local bbox_out = gs and gs:read("*a") or ""
  if gs then gs:close() end
  return bbox_out:match(
    "%%%%BoundingBox:%s+(%-?%d+)%s+(%-?%d+)%s+(%-?%d+)%s+(%-?%d+)")
end

-- ---------- The editor's engraver, on paper ----------
--
-- What engraves the editor and the HTML is abcjs, and abcm2ps is another
-- engraver with glyphs of its own: the figures of its time signatures, its
-- clefs, every sign drawn by its own PostScript procedures, so however the
-- page around it was dressed, a score in the PDF did not read as the one in
-- the editor. So the PDF is engraved by the same abcjs: the bundled script
-- the HTML ships is loaded into a page in a headless Chrome, the page is
-- printed to PDF (vector, with the fonts of the browser embedded, which are
-- the faces the editor resolves), and the sheet is trimmed to the ink with
-- pdfcrop. A machine without a Chrome, or a document that asks for it
-- (mdm-engraver: abcm2ps), keeps the abcm2ps engraving: the render degrades
-- rather than dying, and says so in the log.

-- Chrome by any of its common names, where its installer puts it, or wherever
-- the document points (mdm.chrome in the YAML header). macOS and Windows keep
-- a normal installation out of the PATH.
-- Microsoft Edge after Chrome, in the order the extension looks for them
-- (chromeInstalls in extension.js): it is Chromium and prints a page with the
-- same flags, and the export takes it where there is no Chrome, so the filter
-- has to find the same one.
local CHROME_NAMES = {
  "google-chrome", "google-chrome-stable", "chromium", "chromium-browser",
  "chrome", "microsoft-edge", "microsoft-edge-stable",
}
local CHROME_INSTALLS = {}
local home = os.getenv("HOME")
for _, app in ipairs({ { "Google Chrome.app", "Google Chrome" }, { "Microsoft Edge.app", "Microsoft Edge" } }) do
  table.insert(CHROME_INSTALLS, "/Applications/" .. app[1] .. "/Contents/MacOS/" .. app[2])
  if home then
    table.insert(CHROME_INSTALLS, home .. "/Applications/" .. app[1] .. "/Contents/MacOS/" .. app[2])
  end
end
if package.config:sub(1, 1) == "\\" then
  CHROME_INSTALLS = {}
  local roots, seen = {}, {}
  -- One at a time: a variable that is not set is nil, and ipairs over a
  -- list of them stops at the first.
  local function add_root(root)
    if root and not seen[root] then
      seen[root] = true
      table.insert(roots, root)
    end
  end
  add_root(os.getenv("LOCALAPPDATA"))
  add_root(os.getenv("ProgramFiles") or "C:\\Program Files")
  add_root(os.getenv("ProgramFiles(x86)"))
  for _, exe in ipairs({ "\\Google\\Chrome\\Application\\chrome.exe", "\\Microsoft\\Edge\\Application\\msedge.exe" }) do
    for _, root in ipairs(roots) do table.insert(CHROME_INSTALLS, root .. exe) end
  end
end

local function command_exists(name)
  local command = package.config:sub(1, 1) == "\\"
    and ("where " .. name .. " 2>NUL")
    or ("command -v " .. name .. " 2>/dev/null")
  local p = io.popen(command)
  if not p then return false end
  local out = p:read("*a") or ""
  p:close()
  return out ~= ""
end

-- mdm.chrome names a file, and only an existing file is taken: the value
-- comes from the document's YAML and is never handed to a shell to resolve
-- (quoting a name for `command -v` is how a crafted header would smuggle a
-- command of its own into the render).
local function find_chrome(meta_path)
  if meta_path and file_exists(meta_path) then return meta_path end
  for _, name in ipairs(CHROME_NAMES) do
    if command_exists(name) then return name end
  end
  for _, install in ipairs(CHROME_INSTALLS) do
    if file_exists(install) then return install end
  end
  return nil
end

local chrome_path = nil
local has_pdfcrop = nil

-- The engraving is drawn at the size the editor draws it, in the editor's
-- own units. abcjs is asked for no width, which it draws at its own 740 px,
-- as the editor and the exported page do (resources/mdm.js, renderBlock), so
-- the three break a tune's lines in the same places; and the drawing goes
-- onto the paper at one CSS pixel to a sixteenth of the body's em
-- (insert_score), which is what a pixel is beside the editor's 16 px text.
-- It used to be engraved 703 px wide and stretched to the measure: on
-- example.pdf the staff lines stood 5.61 bp apart under a 9.96 bp em, 0.563
-- of it, where the editor draws them 7.75 px apart under 16, 0.484, so every
-- staff on paper was 16% larger beside the words than the editor draws it.

-- The sheet the engraving is printed on, and the scale it is printed at. A
-- CSS pixel is 0.75 pt, so this page is 900 x 4500 pt. Both numbers are
-- spent twice: in the page below, and in the arithmetic that turns a
-- position measured in the browser into a position in the printed PDF.
local CHROME_PAGE_PX = { w = 1200, h = 6000 }
local PX_TO_PT = 0.75

-- The bundle rides inside the page rather than beside it, so nothing depends
-- on where Chrome resolves a relative src from. What closes a <script> is
-- the literal tag, so a build that ever carried one cannot be embedded and
-- says so by failing over to abcm2ps.
local FILTER_DIR = (debug.getinfo(1, "S").source or ""):match("^@(.*)[/\\]") or "."

-- A font is named to Chrome by absolute URL, and the filter's own directory
-- is absolute only when Quarto handed it so: rooted here otherwise, on the
-- working directory the render runs in. Both pages Chrome prints, the score's
-- and the formulas', spend this.
local function abs_path(p)
  if p:sub(1, 1) == "/" then return p end
  return pandoc.system.get_working_directory() .. "/" .. p
end
local abcjs_bundle = nil
local function read_abcjs()
  if abcjs_bundle ~= nil then return abcjs_bundle end
  abcjs_bundle = false
  local f = io.open(FILTER_DIR .. "/resources/abcjs-basic-min.js", "r")
  if f then
    local text = f:read("*a")
    f:close()
    if text and text ~= "" and not text:find("</script>", 1, true) then
      abcjs_bundle = text
    end
  end
  return abcjs_bundle
end

-- The ABC source on its way into a <script>: a JS string literal, with the
-- sequences the HTML parser would act on inside it broken up: `</` (which
-- could close the script) and `<!` (which can open the script-data escaped
-- state and carry the real closer past the parser). A NUL is dropped
-- outright: the tokenizer would turn it into U+FFFD and corrupt the source.
local function js_string(s)
  s = s:gsub("%z", "")
  s = s:gsub("\\", "\\\\"):gsub('"', '\\"')
  s = s:gsub("\r", "\\r"):gsub("\n", "\\n")
  s = s:gsub("</", "<\\/")
  s = s:gsub("<!", "<\\!")
  return '"' .. s .. '"'
end

-- Chrome refuses to start as root without --no-sandbox, which is the normal
-- state of a container. The flag is added there and only there: the print
-- is a local, throwaway page of the user's own document.
local sandbox_flag = nil
local function chrome_sandbox_flag()
  if sandbox_flag ~= nil then return sandbox_flag end
  sandbox_flag = ""
  local p = io.popen("id -u 2>/dev/null")
  if p then
    local uid = p:read("*a") or ""
    p:close()
    if uid:match("^0%s*$") then sandbox_flag = " --no-sandbox" end
  end
  return sandbox_flag
end

-- Every role abcjs draws words with, at the size and the shape abcjs gives
-- it: the point size is abcjs 6.7.0's own default, which it draws at 4/3 (a
-- title at 20 pt comes out at 27 px). What the table changes is the face and
-- nothing else, so a title stays at 27 px, a part label at 20, the lyric at
-- 17 in bold. The editor carries the same table (renderScore in
-- vscode-mdm/media/main.js) and so does the page the browser draws
-- (renderBlock in resources/mdm.js), which is what keeps the three surfaces
-- drawing one document.
--
-- The fourth field is the family. Two roles reach this table out of a sans
-- and not out of a Times, and they want opposite things from the swap: an
-- annotation is a lowercase word whose apparent size is its x-height, and
-- Latin Modern's is a fifth shorter than Helvetica's, so it is drawn in the
-- wide family; a chord symbol is read off its capital and its figures, which
-- the two faces already agree on, so it takes the plain family at abcjs's own
-- size. The editor's copy of this table carries the measurements.
--
-- Three roles are still missing, the three a tablature staff spends. Here a
-- missing role costs more than a look: a face this table does not name is
-- resolved against the exporting machine's fonts, so it comes out of two
-- machines as two drawings and the digest cannot see the difference. Nothing
-- in this project draws a tablature staff.
local SCORE_TEXT_ROLES = {
  { "titlefont", 20, "" },
  { "subtitlefont", 16, "" },
  { "composerfont", 14, "italic" },
  { "partsfont", 15, "" },
  { "tempofont", 15, "bold" },
  { "vocalfont", 13, "bold" },
  { "voicefont", 13, "bold" },
  { "wordsfont", 16, "" },
  { "textfont", 16, "" },
  { "historyfont", 16, "" },
  { "infofont", 14, "italic" },
  { "measurefont", 14, "italic" },
  { "repeatfont", 13, "" },
  { "tripletfont", 11, "italic" },
  { "annotationfont", 12, "", "wide" },
  { "gchordfont", 12, "" },
  -- These two draw nothing here and are named for completeness: abcjs writes
  -- a %%header or a %%footer only in the print mode it keeps for its own
  -- tunebooks, which this page does not ask for.
  { "headerfont", 12, "" },
  { "footerfont", 12, "" },
}

-- The two families the words on a staff are set in when the document is in
-- the roman, and the four faces that carry each. They are families of their
-- own and not the `"Latin Modern Roman"` the prose is set in, because that one
-- is drawn at two different sizes on the two surfaces a score has to match
-- across: scaled by `size-adjust` on the page, left as it comes in the editor
-- with a `font-size-adjust` over it. A score naming it would come out 22.5%
-- larger here than in the editor it was written in.
--
-- The metric overrides of the first are Times New Roman's own line box (hhea
-- 1825/2048 and 443/2048), which is what abcjs reserved the vertical room by
-- before: Latin Modern declares 1.13 + 0.29 em against Times' 0.89 + 0.22, and
-- without them the first score of example.mdm grew a tenth taller for words
-- that had not changed size. The second is the same files scaled to the
-- x-height of the sans abcjs gives an annotation (0.528 em against Latin
-- Modern's 0.431), with the same overrides divided by that scale so the line
-- box comes back to where it was.
--
-- resources/lm/mdm-roman.css declares both families on the same terms for the
-- page, and vscode-mdm/media/style.css for the editor, and those two carry the
-- measurements behind every number here.
local SCORE_FACE = '"Latin Modern Roman Score"'
local SCORE_FACE_WIDE = '"Latin Modern Roman Score Wide"'
local SCORE_FACE_FILES = {
  { "normal", 400, "LatinModernRoman-Regular.woff2" },
  { "italic", 400, "LatinModernRoman-Italic.woff2" },
  { "normal", 700, "LatinModernRoman-Bold.woff2" },
  { "italic", 700, "LatinModernRoman-BoldItalic.woff2" },
}

-- The four files have to be on disk before the page names them, and the answer
-- is needed before the digest is taken, not after: the digest records which
-- face was ASKED for, so a sans drawing cached under the roman's name would go
-- on being served once the files came back. read_abcjs and read_katex guard
-- their own assets the same way, by reading them and giving up the page.
local score_faces_here = nil
local function score_faces_in_place()
  if score_faces_here ~= nil then return score_faces_here end
  local dir = abs_path(FILTER_DIR) .. "/resources/lm/fonts"
  score_faces_here = true
  for _, f in ipairs(SCORE_FACE_FILES) do
    if not file_exists(dir .. "/" .. f[3]) then score_faces_here = false end
  end
  return score_faces_here
end

-- The faces by absolute URL (quoted, for a path with spaces in it), so the
-- page can live in the cache directory and still find them, which is what the
-- formula page does with KaTeX's own.
local function score_face_css()
  local dir = abs_path(FILTER_DIR) .. "/resources/lm/fonts"
  local out = {}
  for _, fam in ipairs({
    { SCORE_FACE, "", "89.11%", "21.63%" },
    { SCORE_FACE_WIDE, " size-adjust: 122.51%;", "72.73%", "17.66%" },
  }) do
    for _, f in ipairs(SCORE_FACE_FILES) do
      out[#out + 1] = "  @font-face { font-family: " .. fam[1] .. ";" ..
        " font-style: " .. f[1] .. "; font-weight: " .. f[2] .. ";" ..
        " font-display: block;" .. fam[2] ..
        " ascent-override: " .. fam[3] .. "; descent-override: " .. fam[4] ..
        "; line-gap-override: 0%;" ..
        ' src: url("file://' .. dir .. "/" .. f[3] .. '") format("woff2"); }'
    end
  end
  return table.concat(out, "\n")
end

-- The same four, as the shapes document.fonts.load is asked for: the face has
-- to be in before the first word is drawn, because abcjs measures the room a
-- word needs with the face that is in when it draws.
local function score_face_shapes_js()
  local out = {}
  for _, fam in ipairs({ SCORE_FACE, SCORE_FACE_WIDE }) do
    for _, f in ipairs(SCORE_FACE_FILES) do
      local shape = (f[1] == "italic" and "italic " or "") ..
        (f[2] == 700 and "bold " or "") .. "16px " .. fam
      out[#out + 1] = js_string(shape)
    end
  end
  return "[" .. table.concat(out, ", ") .. "]"
end

local function score_format_js()
  local out = {}
  for _, r in ipairs(SCORE_TEXT_ROLES) do
    local face = r[4] == "wide" and SCORE_FACE_WIDE or SCORE_FACE
    local spec = face .. (r[3] ~= "" and (" " .. r[3]) or "") ..
      " " .. r[2]
    out[#out + 1] = "  " .. r[1] .. ": " .. js_string(spec) .. ","
  end
  return "{\n" .. table.concat(out, "\n") .. "\n}"
end

-- The page Chrome prints: the engraving alone, on a sheet big enough for any
-- score and trimmed to the ink afterwards.
--
-- It draws what the browser draws (mdm.js, renderBlock) and on the same
-- terms: the same paddings, the same table of faces, no size named anywhere.
-- A pixel of this page goes onto the paper as a sixteenth of the em, as it
-- does beside the editor's text, so the screen's own numbers are the right
-- ones here. The faces it needs are mostly not the machine's any more: they
-- are named by absolute URL out of this filter's own directory. Before this
-- every word on a staff was left to whatever the exporting machine
-- substituted for Times New Roman and Helvetica (Liberation Serif and
-- Liberation Sans on the owner's, measured off the cache), so two machines
-- printed two documents from one .mdm. What is left of that is the roles the
-- table below leaves out: a tune carrying chord symbols still embeds the
-- machine's sans for them (measured: LMRoman10 and LiberationSans in one
-- engraving), and the digest cannot see which sans it was.
--
-- The stylesheet is the svg slice of mdm-look.css, rule for rule. The staff
-- lines are abcjs's own 0.7 px, which is what the editor draws, 0.44 pt
-- beside a 10 pt body. This page used to give them a 0.5 px stroke besides,
-- to meet the 0.9 pt the abcm2ps engraving is guarded to, and that drew them
-- at 0.87 bp on example.pdf: twice the editor's weight beside the words,
-- which is how a staff came out heavy on paper and light on screen. The body
-- is left transparent and Chrome is not asked to print backgrounds, so the
-- page colour of the document shows through, as it does under an EPS.
local function chrome_page(source, ink, staff, roman)
  local abcjs = read_abcjs()
  if not abcjs then return nil end
  return table.concat({
    '<!doctype html><meta charset="utf-8">',
    "<style>",
    roman and score_face_css() or "",
    "  html, body { margin: 0; padding: 0; background: transparent; }",
    "  @page { margin: 0; size: " .. CHROME_PAGE_PX.w .. "px " ..
      CHROME_PAGE_PX.h .. "px; }",
    -- `color` besides `fill`: abcjs fills a good part of the drawing with
    -- currentColor, which reads the CSS colour, not the fill. The editor
    -- gets it from the body ink; here there is no body ink to inherit.
    "  .mdm-paper { color: " .. ink .. "; }",
    "  .mdm-paper svg { fill: " .. ink .. "; }",
    '  .mdm-paper svg [fill="#000000"] { fill: ' .. ink .. "; }",
    '  .mdm-paper svg [stroke="#000000"] { stroke: ' .. ink .. "; }",
    '  .mdm-paper svg [fill="none"],',
    '  .mdm-paper svg [fill="transparent"],',
    '  .mdm-paper svg [fill="rgba(0,0,0,0)"] { fill: none; }',
    "  .mdm-paper svg .abcjs-staff,",
    "  .mdm-paper svg .abcjs-staff path,",
    "  .mdm-paper svg .abcjs-ledger { fill: " .. staff .. "; }",
    "</style>",
    '<div class="mdm-paper" id="paper"></div>',
    "<script>",
    abcjs,
    "</script>",
    "<script>",
    "var MDM_FACES = " .. (roman and score_face_shapes_js() or "null") .. ";",
    "var MDM_FORMAT = " .. (roman and score_format_js() or "null") .. ";",
    -- The face reaches the engraving only once its files are really in.
    -- abcjs keeps the room it measured for a word in a cache keyed by the
    -- string and the attributes it drew with (strings under twenty
    -- characters, which is most of what a staff carries), so engraving against the
    -- fallback under this family's name would lay the staff out by the
    -- fallback's metrics and keep that layout. A print that cannot get the
    -- face comes out as a sans one, which is the honest degrade.
    "function draw(withFace) {",
    "  var params = {",
    "    add_classes: true,",
    "    paddingtop: 2, paddingbottom: 2, paddingleft: 0, paddingright: 0,",
    "  };",
    "  if (withFace && MDM_FORMAT) params.format = MDM_FORMAT;",
    '  ABCJS.renderAbc(document.getElementById("paper"), ' ..
      js_string(source) .. ", params);",
    -- The ledger lines under the notes of their system, as the editor and
    -- the page move them (sinkLedgers in main.js, where the reasons are):
    -- abcjs draws them after the head and the stem of their note, and one
    -- voice after another, so a grey line crossed the note it carries.
    '  document.querySelectorAll("#paper svg .abcjs-ledger").forEach(function (line) {',
    "    var note = line.parentNode;",
    "    var system = note.parentNode;",
    '    if (!note.matches("g.abcjs-note") || note.hasAttribute("transform")) return;',
    '    if (!system || !system.matches("svg > g.abcjs-staff-wrapper")) return;',
    "    system.insertBefore(line, system.firstChild);",
    "  });",
    -- Where one staff system ends and the next begins: the gaps the
    -- engraving itself leaves, which is where the page may break the
    -- drawing (insert_score cuts it there). abcjs wraps each system in a
    -- <g> of its own directly under the svg, lyrics, part label and all,
    -- so the boxes of those wrappers are the systems.
    --
    -- Measured once the faces are in, as the formulas are: the lyrics and
    -- the annotations inside a wrapper are text, and before the fonts
    -- arrive they are measured in fallback metrics. Nothing waits on this
    -- attribute; a run that never writes it engraves a score in one piece,
    -- which is what every score was until now.
    "  document.fonts.ready.then(function () {",
    '    var svg = document.querySelector("#paper svg");',
    "    var lines = [];",
    "    if (svg) {",
    '      svg.querySelectorAll(":scope > g.abcjs-staff-wrapper").forEach(',
    "        function (g) {",
    "          var r = g.getBoundingClientRect();",
    "          lines.push([+r.top.toFixed(2), +r.bottom.toFixed(2)]);",
    "        });",
    "    }",
    '    document.documentElement.setAttribute(',
    '      "data-mdm-lines", JSON.stringify(lines));',
    "  });",
    "}",
    -- The face goes in before the first word is drawn and not after, or the
    -- print would go out with the roman's glyphs in the fallback's spacing.
    -- document.fonts.check() is no use as the test: it answers false for a
    -- face whose own load() has just resolved while others are still loading.
    "if (MDM_FACES && document.fonts && document.fonts.load) {",
    "  Promise.all(MDM_FACES.map(function (f) {",
    "    return document.fonts.load(f);",
    "  })).then(function () { draw(true); }, function () { draw(false); });",
    "} else { draw(!!MDM_FORMAT); }",
    "</script>",
  }, "\n")
end

-- The staff systems out of the dumped DOM: a JSON array of [top, bottom]
-- pairs, in CSS pixels from the top of the printed page. Numbers alone, so
-- nothing the serialiser escapes inside an attribute can reach this.
local function parse_lines(dom_line)
  local raw = dom_line and dom_line:match('data%-mdm%-lines="([^"]*)"')
  if not raw then return nil end
  local out = {}
  for t, b in raw:gmatch("%[(%-?[%d%.]+),(%-?[%d%.]+)%]") do
    out[#out + 1] = { t = tonumber(t), b = tonumber(b) }
  end
  return out
end

-- Where the drawing can be cut, from the systems measured in the page and
-- the box the sheet was cropped to: one position per gap between two
-- systems, in points from the bottom edge of the cropped drawing, top to
-- bottom. The page is printed downwards and PDF coordinates count up from
-- the bottom, hence the subtraction; `bottom` is the foot of the ink box
-- pdfcrop cut to, which is where the cropped drawing's own coordinates
-- start (it crops to the integer bounding box, measured).
--
-- The cut goes down the middle of a gap, so neither system loses ink to
-- it. A pair that overlaps (a note hanging below the staff above a title,
-- say) leaves no clean gap and is offered no break at all: the drawing is
-- broken only where it is already blank.
local function score_cuts(lines, bottom, height)
  if not lines or #lines < 2 then return nil end
  local cuts = {}
  for i = 1, #lines - 1 do
    local above, below = lines[i].b, lines[i + 1].t
    if above and below and below > above then
      local middle = (above + below) / 2
      local pt = (CHROME_PAGE_PX.h - middle) * PX_TO_PT - bottom
      -- Inside the drawing and below the cut before it: a position the
      -- crop left outside would slice off a piece with no ink in it.
      if pt > 0 and pt < height and (not cuts[#cuts] or pt < cuts[#cuts]) then
        cuts[#cuts + 1] = pt
      end
    end
  end
  if #cuts == 0 then return nil end
  return cuts
end

-- One engraving through Chrome: the page written into the cache, printed,
-- trimmed, measured. True when the cached PDF and its width sidecar are in
-- place; the run also reports where the staff systems fell, which goes
-- beside them in a .cuts sidecar and is what lets a long score break
-- across a page. Printing and measuring are the one run: Chrome honours
-- --print-to-pdf and --dump-dom together. The sheet is 6000 px tall and
-- Chrome paginates what will not fit one sheet, of which only the first is
-- inserted, exactly the one page abcm2ps -E writes; a score that long has
-- outgrown a paragraph anyway.
local function engrave_abcjs(source, ink, staff, roman, digest)
  local page = chrome_page(source, ink, staff, roman)
  if not page or not chrome_path or not has_pdfcrop then return false end
  local html = CACHE_DIR .. "/" .. digest .. ".html"
  local raw = CACHE_DIR .. "/" .. digest .. ".chrome.pdf"
  local pdf = CACHE_DIR .. "/" .. digest .. ".pdf"
  local f = io.open(html, "w")
  if not f then return false end
  f:write(page)
  f:close()
  -- The virtual time budget is what lets the render script run to its end
  -- before the print. The bundle is inline, so nothing waits on the network
  -- for it; a page in the roman does fetch four local faces and holds the
  -- engraving behind them, which is still a budget and not a wait, virtual
  -- time standing still while a load is pending.
  local pipe = io.popen(string.format(
    '"%s" --headless=new --disable-gpu --no-pdf-header-footer%s' ..
    " --virtual-time-budget=4000 --print-to-pdf=%s --dump-dom %s 2>/dev/null" ..
    ' | grep -o \'data-mdm-lines="[^"]*"\'',
    chrome_path, chrome_sandbox_flag(), raw, html))
  local dom_line = pipe and pipe:read("*a") or ""
  if pipe then pipe:close() end
  local ok = file_exists(raw)
    and run(string.format("pdfcrop --margins 0 %s %s >/dev/null 2>&1", raw, pdf))
    and file_exists(pdf)
  if ok then
    -- A block abcjs drew nothing from (empty, or directives alone) still
    -- prints a page, which pdfcrop cannot trim ("Empty Bounding Box", the
    -- sheet kept whole): a degenerate box is refused here, or a blank
    -- 900 x 4500 pt page would be cached and inserted at natural size.
    local x0, _, x1 = ink_bbox(pdf)
    if x0 and tonumber(x1) > tonumber(x0) then
      local wf = io.open(CACHE_DIR .. "/" .. digest .. ".w", "w")
      if wf then
        wf:write(tostring(tonumber(x1) - tonumber(x0)))
        wf:close()
      end
      -- The cuts want the box on the sheet, not the cropped drawing: the
      -- systems were measured on the sheet, and the foot of that box is
      -- where the two coordinate systems meet.
      local _, ry0, _, ry1 = ink_bbox(raw)
      local cuts = ry0 and score_cuts(
        parse_lines(dom_line), tonumber(ry0), tonumber(ry1) - tonumber(ry0))
      if cuts then
        local cf = io.open(CACHE_DIR .. "/" .. digest .. ".cuts", "w")
        if cf then
          local out = { string.format("%.3f", tonumber(ry1) - tonumber(ry0)) }
          for _, c in ipairs(cuts) do
            out[#out + 1] = string.format("%.3f", c)
          end
          cf:write(table.concat(out, " "))
          cf:close()
        end
      end
    else
      os.remove(pdf)
      ok = false
    end
  end
  os.remove(html)
  os.remove(raw)
  return ok
end

-- ---------- The editor's equations, on paper ----------
--
-- The same argument as the scores, for the maths: the editor and the HTML
-- set every formula with KaTeX, and KaTeX draws things no TeX font carries,
-- the radical above all, which it builds from paths of its own past a
-- certain height. However close a Computer Modern came (NewCM Book, below),
-- a \sqrt in the PDF was visibly another drawing. So the PDF sets its
-- formulas with the same vendored KaTeX: every formula of the document goes
-- into one page in the same headless Chrome, each on a named @page cut to
-- its exact size, the whole batch is printed in one run, and the pages are
-- split into one cached PDF per formula. The run also reports each
-- formula's width, height and depth below the baseline (measured in the
-- page, from a zero-size inline marker that sits on the very baseline), and
-- an inline formula is put back into the line lowered by that depth, so it
-- sits on the text's own baseline. Everything is measured in the editor's
-- CSS pixels at its 16 px body and inserted in ems of the body (\mdmem),
-- which is what keeps the proportion whatever size the document is set at.
--
-- A formula KaTeX refuses (throwOnError, as the editor calls it) makes no
-- page and keeps LaTeX's own setting, as does the whole document when there
-- is no Chrome or when the document asked for abcm2ps: NewCM Book below is
-- that fallback's face.

-- Bumped whenever the page below changes shape: a warm cache would
-- otherwise keep serving formulas measured under the old recipe. And
-- whenever KaTeX draws differently: 4 is the rows of amsmath's line
-- environments set by TeX's \lineskip (vscode-mdm/vendor-src/katex-rows.js).
local KATEX_RECIPE = "katex 4"

local katex_assets = nil
local function read_katex()
  if katex_assets ~= nil then return katex_assets end
  katex_assets = false
  local dir = abs_path(FILTER_DIR) .. "/resources/katex"
  local jsf = io.open(dir .. "/katex.min.js", "r")
  local cssf = io.open(dir .. "/katex.min.css", "r")
  local js = jsf and jsf:read("*a") or nil
  local css = cssf and cssf:read("*a") or nil
  if jsf then jsf:close() end
  if cssf then cssf:close() end
  if js and css and js ~= "" and not js:find("</script>", 1, true) then
    -- The fonts by absolute URL (quoted, for a path with spaces in it), so
    -- the page can live in the cache directory and still find them.
    css = css:gsub('url%(fonts/([^%)]+)%)', 'url("file://' .. dir .. '/fonts/%1")')
    katex_assets = { js = js, css = css }
  end
  return katex_assets
end

local function math_digest(mode, tex, ink)
  return sha1(KATEX_RECIPE .. " " .. mode .. "\n" .. tex .. "\n" .. ink)
end

-- The one page the whole batch renders in. Each formula lands in a flex
-- div of its own, put on a named @page: flex is what anchors the drawing
-- to the very top-left of its pagelet, and the nowrap on the span keeps an
-- inline formula from folding into two lines of it (which fragmented it
-- across two pages). The pagelet is padded out to a multiple of 8 px:
-- Chrome quantises a page size to 1/300 in, and a page that came out a
-- hair SMALLER than its content was shrunk whole to fit, notes, letters
-- and baseline alike; every multiple of 8 px is a whole number of 300ths
-- (8 px = 25/300 in), so the printed page is exactly the asked-for one and
-- the drawing goes down at scale 1. The slack the padding leaves is blank,
-- and the insertion below hides it behind the true measures.
--
-- Everything is measured only once document.fonts is ready: before the
-- KaTeX faces arrive the line is set in fallback metrics, and the height
-- and depth read then were about 2 px off the printed truth (measured on
-- the `L` of example.mdm). The print fires after load, so the styles the
-- callback injects are in force by then. A formula KaTeX refuses takes its
-- div away and reports null: the printed pages are exactly the rendered
-- formulas, in order.
local function katex_page(formulas, ink)
  local assets = read_katex()
  if not assets then return nil end
  local list = {}
  for _, f in ipairs(formulas) do
    list[#list + 1] = "[" .. js_string(f.mode) .. "," .. js_string(f.tex) .. "]"
  end
  return table.concat({
    '<!doctype html><meta charset="utf-8">',
    "<style>",
    "html, body { margin: 0; padding: 0; background: transparent; }",
    "body { font-size: 16px; color: " .. ink .. "; }",
    assets.css,
    -- The display margin is the band's to give, not the graphic's; the
    -- band below spends it in \mdmem, as the scores do.
    ".katex-display { margin: 0; }",
    ".mdm-math { display: flex; align-items: flex-start; }",
    ".mdm-math > span { white-space: nowrap; }",
    "</style>",
    '<div id="mdm-root"></div>',
    "<script>",
    assets.js,
    "</script>",
    "<script>",
    "var FORMULAS = [" .. table.concat(list, ",") .. "];",
    'var root = document.getElementById("mdm-root");',
    "var CELLS = [];",
    "function pad8(x) { return Math.ceil((x + 2) / 8) * 8; }",
    "FORMULAS.forEach(function (f, i) {",
    '  var div = document.createElement("div");',
    '  div.className = "mdm-math";',
    '  div.style.setProperty("page", "m" + i);',
    '  var span = document.createElement("span");',
    "  div.appendChild(span);",
    "  root.appendChild(div);",
    "  var ok = true;",
    "  try {",
    '    katex.render(f[1], span, { displayMode: f[0] === "D", throwOnError: true });',
    "  } catch (e) { ok = false; }",
    "  if (!ok) { CELLS.push(null); root.removeChild(div); return; }",
    '  var mark = document.createElement("span");',
    '  mark.style.display = "inline-block";',
    '  mark.style.width = "0";',
    '  mark.style.height = "0";',
    "  span.appendChild(mark);",
    -- A display formula's own baseline, for the number beside it (the
    -- equations pass): the marker above lands on a line of its own under
    -- the display block, so a second one goes at the end of the formula's
    -- last base, where KaTeX's baseline is (the axis of an aligned block).
    "  var line = null;",
    '  if (f[0] === "D") {',
    '    var bases = span.querySelectorAll(".katex-html > .katex-base, .katex-html > .base");',
    "    if (bases.length) {",
    '      line = document.createElement("span");',
    '      line.style.display = "inline-block";',
    '      line.style.width = "0";',
    '      line.style.height = "0";',
    "      bases[bases.length - 1].appendChild(line);",
    "    }",
    "  }",
    "  CELLS.push({ div: div, span: span, mark: mark, line: line, i: i });",
    "});",
    "document.fonts.ready.then(function () {",
    "  var dims = [];",
    "  var rules = [];",
    "  CELLS.forEach(function (c) {",
    "    if (!c) { dims.push(null); return; }",
    "    var r = c.span.getBoundingClientRect();",
    "    if (r.width < 1 || r.height < 1) { dims.push(null); root.removeChild(c.div); return; }",
    "    var m = c.mark.getBoundingClientRect();",
    "    var pw = pad8(r.width);",
    "    var ph = pad8(r.height);",
    "    var b = c.line ? c.line.getBoundingClientRect().top - r.top : m.top - r.top;",
    "    dims.push({ w: r.width, h: r.height, d: r.bottom - m.top, pw: pw, ph: ph, b: b });",
    '    c.div.style.width = pw + "px";',
    '    c.div.style.height = ph + "px";',
    '    rules.push("@page m" + c.i + "{size:" + pw + "px " + ph + "px;margin:0}");',
    "  });",
    '  var style = document.createElement("style");',
    '  style.textContent = rules.join(" ");',
    "  document.head.appendChild(style);",
    '  document.documentElement.setAttribute("data-mdm-dims", JSON.stringify(dims));',
    "});",
    "</script>",
  }, "\n")
end

-- The dims attribute out of the dumped DOM: a JSON array of {w,h,d} and
-- null, parsed positionally (a null is turned into an empty object first,
-- so the balanced-braces walk keeps the order). Nothing of the document's
-- own text is in it, only numbers, so the one entity the serialiser writes
-- into an attribute that matters here is the quote.
local function parse_dims(dom_line)
  local raw = dom_line and dom_line:match('data%-mdm%-dims="([^"]*)"')
  if not raw then return nil end
  raw = raw:gsub("&quot;", '"'):gsub("&amp;", "&")
  local out = {}
  for token in raw:gsub("null", "{}"):gmatch("%b{}") do
    local w, h, d, pw, ph, b = token:match(
      '"w":([%d%.]+),"h":([%d%.]+),"d":(%-?[%d%.]+),"pw":(%d+),"ph":(%d+),"b":(%-?[%d%.]+)')
    out[#out + 1] = w and {
      w = tonumber(w), h = tonumber(h), d = tonumber(d),
      pw = tonumber(pw), ph = tonumber(ph), b = tonumber(b),
    } or false
  end
  return out
end

-- One batch through Chrome: print and measure in the same run (Chrome
-- honours --print-to-pdf and --dump-dom together), then split the pages
-- with ghostscript into one cached PDF per formula, each beside a .dim
-- sidecar carrying "w h d" in the editor's pixels.
local function engrave_math(formulas, ink)
  local page = katex_page(formulas, ink)
  if not page or not chrome_path then return end
  -- The batch files are named after the batch, so two renders sharing one
  -- cache do not print over each other's page.
  local names = {}
  for _, f in ipairs(formulas) do names[#names + 1] = f.digest end
  local bid = sha1(table.concat(names, " "))
  local html = CACHE_DIR .. "/" .. bid .. ".batch.html"
  local batch = CACHE_DIR .. "/" .. bid .. ".batch.pdf"
  local f = io.open(html, "w")
  if not f then return end
  f:write(page)
  f:close()
  local pipe = io.popen(string.format(
    '"%s" --headless=new --disable-gpu --no-pdf-header-footer%s' ..
    " --allow-file-access-from-files --virtual-time-budget=6000" ..
    " --print-to-pdf=%s --dump-dom %s 2>/dev/null" ..
    ' | grep -o \'data-mdm-dims="[^"]*"\'',
    chrome_path, chrome_sandbox_flag(), batch, html))
  local dom_line = pipe and pipe:read("*a") or ""
  if pipe then pipe:close() end
  local dims = parse_dims(dom_line)
  if dims and #dims == #formulas and file_exists(batch) then
    local at = 0
    for i, f in ipairs(formulas) do
      local dim = dims[i]
      if dim then
        at = at + 1
        local pdf = CACHE_DIR .. "/" .. f.digest .. ".pdf"
        if run(string.format(
          "gs -q -dBATCH -dNOPAUSE -sDEVICE=pdfwrite" ..
          " -dFirstPage=%d -dLastPage=%d -o %s %s", at, at, pdf, batch))
          and file_exists(pdf)
        then
          local df = io.open(CACHE_DIR .. "/" .. f.digest .. ".dim", "w")
          if df then
            df:write(string.format(
              "%.6g %.6g %.6g %d %d %.6g", dim.w, dim.h, dim.d, dim.pw, dim.ph, dim.b))
            df:close()
          end
        end
      end
    end
  else
    quarto.log.warning(
      "mdm: Chrome could not set the equations with KaTeX;" ..
      " they keep LaTeX's own faces.")
  end
  os.remove(html)
  os.remove(batch)
end

-- A formula from the cache, into the line or onto one of its own. The
-- widths and the drop below the baseline travel in ems of the body: what
-- was w pixels beside the editor's 16 px text is w/16 of an em beside any
-- text. A display formula goes down centred inside a small band, as the
-- editor gives its block a breath of padding; one wider than the measure
-- takes the text width instead, the shrink the editor's sideways scroll
-- stands in for.
-- The drawing of a formula from the cache as the line takes it, its width
-- in the editor's pixels, its file, and how far above the line's baseline
-- the formula's own baseline stands, in ems (for a display formula the line
-- sits under the display block; see katex_page); nil when the cache has
-- not got it.
local function math_graphic(digest)
  local df = io.open(CACHE_DIR .. "/" .. digest .. ".dim", "r")
  if not df then return nil end
  local w, h, d, pw, ph, b = df:read("*a"):match(
    "([%d%.]+) ([%d%.]+) (%-?[%d%.]+) (%d+) (%d+) (%-?[%d%.]+)")
  df:close()
  if not w then return nil end
  local pdf = CACHE_DIR .. "/" .. digest .. ".pdf"
  w, h, d, pw, ph, b = tonumber(w), tonumber(h), tonumber(d), tonumber(pw), tonumber(ph), tonumber(b)
  -- The graphic is the padded pagelet; the line is told the truth. The
  -- \makebox takes the formula's own width, so the pagelet's blank slack
  -- overhangs to the right where there is no ink to show; the \raisebox
  -- drops the graphic until the drawing's baseline (h - d below its top)
  -- meets the line's, and its optional arguments report the formula's real
  -- ascent and depth, so the leading is what the formula would take, not
  -- what the padding would.
  local ascent = (h - d) / 16
  local drop = (ph - (h - d)) / 16
  local graphic = string.format(
    "\\makebox[%.4f\\mdmem][l]{\\raisebox{-%.4f\\mdmem}[%.4f\\mdmem][%.4f\\mdmem]" ..
    "{\\includegraphics[width=%.4f\\mdmem]{%s}}}",
    w / 16, drop, ascent, d / 16, pw / 16, pdf)
  return graphic, w, pdf, (h - d - b) / 16
end

local function insert_math(mathtype, digest)
  local graphic, w, pdf, lift = math_graphic(digest)
  if not graphic then return nil end
  if mathtype == "DisplayMath" then
    -- A display wider than the measure takes the text width instead, the
    -- shrink the editor's sideways scroll stands in for; scaled, and with no
    -- \raisebox of its own, it keeps its bottom on the line.
    if w / 16 > 51 then
      graphic = string.format("\\includegraphics[width=\\linewidth]{%s}", pdf)
      lift = 0
    end
    return pandoc.RawInline("latex", string.format("\\mdmdisplay{%.4f}{%s}", lift, graphic))
  end
  return pandoc.RawInline("latex", graphic)
end

-- The name a numbered equation's anchor goes by on paper, spelt as Pandoc's
-- writer spells the target of a link to it (toLabel in its LaTeX writer):
-- ASCII letters and digits and `_-+=:;.` as they are, anything else as `ux`
-- and its code point in hex, so that `\hyperref[eq-cafuxe9]` finds the
-- `\label` of `{#eq-café}` (measured on the Pandoc of Quarto 1.9.37).
local function tex_label(id)
  local out = {}
  for _, cp in utf8.codes(id) do
    local ch = utf8.char(cp)
    if cp < 128 and ch:match("[%w_%-+=:;.]") then
      out[#out + 1] = ch
    else
      out[#out + 1] = string.format("ux%x", cp)
    end
  end
  return table.concat(out)
end

-- A number written into TeX as text: an arabic, roman or alphabetic one
-- needs nothing, but `labels:` may name any word.
local function tex_text(s)
  return (s:gsub("[\\{}#$%%&_^~]", function(ch)
    if ch == "\\" then return "\\textbackslash{}" end
    if ch == "^" then return "\\^{}" end
    if ch == "~" then return "\\~{}" end
    return "\\" .. ch
  end))
end

-- A numbered equation (the equations pass, below) set by LaTeX itself,
-- where the formula has no drawing of Chrome's to go down as: amsmath's
-- equation with the number as its tag, which is where the tag stands in
-- every paper, and the label a link to it lands on.
local function equation_in_tex(span)
  return pandoc.RawInline("latex",
    "\\begin{equation}" .. span.attributes["mdm-tex"] ..
    "\\tag{" .. tex_text(span.attributes["mdm-number"]) .. "}" ..
    "\\label{" .. tex_label(span.identifier) .. "}\\end{equation}")
end

-- A numbered equation from the cache: the drawing and its number on the
-- line \mdmequation of the preamble sets (look_tex), where the reasons are.
local function insert_equation(span, digest)
  local graphic, _, _, lift = math_graphic(digest)
  if not graphic then return nil end
  return pandoc.RawInline("latex", string.format(
    "\\mdmequation{%s}{%s}{%.4f}{%s}",
    tex_label(span.identifier), tex_text(span.attributes["mdm-number"]), lift, graphic))
end

local function is_equation(span)
  return span.classes:includes("mdm-eq") and span.attributes["mdm-tex"] ~= nil
end

-- The maths pass over the whole document: collect what is not yet in the
-- cache, engrave it all in the one Chrome run, then put every formula the
-- cache now holds into the page. What the cache has not got (a formula
-- KaTeX refused, a batch that failed) stays a Math element, and LaTeX sets
-- it as before; a numbered equation is LaTeX's equation then. A numbered
-- one comes to this pass as the Span the equations pass left, which holds
-- its formula in an attribute and no Math, so the Math of the walk below
-- never sees it.
local function render_math_pass(doc)
  local side = SIDES[(look and look.side)] or SIDES.light
  local ink = side.ink
  local jobs, seen = {}, {}
  local function job(mode, tex)
    local digest = math_digest(mode, tex, ink)
    if not seen[digest] and not file_exists(CACHE_DIR .. "/" .. digest .. ".pdf") then
      seen[digest] = true
      jobs[#jobs + 1] = { mode = mode, tex = tex, digest = digest }
    end
  end
  doc:walk({
    Math = function(m)
      job(m.mathtype == "DisplayMath" and "D" or "I", m.text)
    end,
    Span = function(span)
      if is_equation(span) then job("D", span.attributes["mdm-tex"]) end
    end,
  })
  if #jobs > 0 then
    make_cache()
    engrave_math(jobs, ink)
  end
  return doc:walk({
    Math = function(m)
      local mode = m.mathtype == "DisplayMath" and "D" or "I"
      local digest = math_digest(mode, m.text, ink)
      if file_exists(CACHE_DIR .. "/" .. digest .. ".pdf") then
        return insert_math(m.mathtype, digest)
      end
      return nil
    end,
    Span = function(span)
      if not is_equation(span) then return nil end
      local digest = math_digest("D", span.attributes["mdm-tex"], ink)
      if file_exists(CACHE_DIR .. "/" .. digest .. ".pdf") then
        local drawn = insert_equation(span, digest)
        if drawn then return drawn end
      end
      return equation_in_tex(span)
    end,
  })
end

-- The positions the drawing may be broken at, from the sidecar the
-- engraver wrote: the height of the cropped drawing first, then one
-- position per gap between two staff systems. A score of one system, and
-- one abcm2ps engraved (no browser measured it), has no sidecar and goes
-- down whole.
local function read_cuts(digest)
  local f = io.open(CACHE_DIR .. "/" .. digest .. ".cuts", "r")
  if not f then return nil end
  local text = f:read("*a") or ""
  f:close()
  local nums = {}
  for n in text:gmatch("[%d%.]+") do nums[#nums + 1] = tonumber(n) end
  local height = table.remove(nums, 1)
  if not height or height <= 0 or #nums == 0 then return nil end
  return height, nums
end

-- The engraving inserted into the page, from the cache: a narrow score
-- (%%staffwidth, say) is set at its natural size and centred, the way a
-- display equation is, and a wide one takes the text width. Centred like a
-- display equation, unless the editor was set to line the scores up with
-- the text (mdm.scoreAlign). Every score goes down inside the band
-- (\mdmscoreband, in the preamble), which is what gives it the editor's
-- 1.5em of air above and below; the centred one takes a plain \centering
-- rather than the center environment, whose own topsep would stack a
-- second gap onto the band's.
--
-- A score of several staff systems goes down as one image per system, the
-- one drawing clipped to each of them (trim + clip, at the cuts the
-- engraver measured) and the pieces stacked with no glue between them, so
-- they tile into the engraving they were cut from and the page can break
-- between two systems. A picture is atomic to LaTeX: whole, a score longer
-- than the space left on the page jumps to the next one entire and leaves
-- the rest of the page blank, and a score longer than a page has nowhere
-- to go at all. Music is written to be read across a page turn, so the
-- break belongs where the engraving already leaves a gap.
-- Where the score being engraved stands, when its block says so itself
-- (`%| fig-align: left`, block_options): `left`, `center` or `right`, or nil
-- for where every score stands (mdm.scoreAlign, look.score_align). Set by
-- CodeBlock around the one block it draws.
local score_place_now = nil

-- What sets a narrow score in its place on paper: \noindent at the left,
-- \centering in the middle, and \raggedleft at the right, which is
-- \centering with the left glue alone, the indent zeroed as both zero it
-- (LaTeX2e's definitions). The right is unmeasured: no TeX on the machine it
-- was written on (2026-11-21, tests/README.md).
local function score_set(place)
  if place == "left" then return "\\noindent" end
  if place == "right" then return "\\raggedleft" end
  return "\\centering"
end

-- An abcjs engraving on paper, at the size the editor draws it: one CSS
-- pixel of it, which Chrome printed at 0.75 bp, to a sixteenth of the body's
-- em, clamped to the box a score may take (\mdmscoreat, in the preamble).
-- Every such score is narrower than the measure, as it is narrower than the
-- editor's column, so every one is placed the way the editor places a score
-- that does not fill the line: centred, lined up left, or right where its
-- own `fig-align` says (score_set).
local function abcjs_score_tex(pdf, width_pt, place, height, cuts)
  local left = place == "left"
  local at = string.format("\\mdmscoreat{%.4f}", width_pt / PX_TO_PT / 16)
  local align = score_set(place)
  if not height then
    return string.format(
      "\\mdmscoreband{%s%s\\mdmscore{\\includegraphics[width=\\mdmscorew]{%s}}}",
      align, at, pdf)
  end
  local pad = "\\dimexpr\\mdmscorew+1.4em\\relax"
  local indent = left and "\\noindent" or ""
  local out = { "\\mdmscoreband{\\mdmslicestack{%", at }
  if not left then out[#out + 1] = align end
  out[#out + 1] = "\\mdmslicepad{" .. pad .. "}"
  for i = 1, #cuts + 1 do
    out[#out + 1] = string.format(
      "%s\\mdmslice{\\includegraphics[trim=0bp %.3fbp 0bp %.3fbp,clip," ..
      "width=\\mdmscorew]{%s}}\\par",
      indent, cuts[i] or 0, i == 1 and 0 or (height - cuts[i - 1]), pdf)
  end
  out[#out + 1] = "\\mdmslicepad{" .. pad .. "}"
  out[#out + 1] = "}}"
  return table.concat(out, "\n")
end

-- `px` says the drawing is abcjs's, in the CSS pixels Chrome printed it in.
-- An abcm2ps engraving has no pixels, and keeps the older rule below: a
-- narrow one at its natural size, anything else at the text width.
local function insert_score(digest, px)
  local place = score_place_now or (look and look.score_align) or "center"
  local pdf = CACHE_DIR .. "/" .. digest .. ".pdf"
  local width_pt = nil
  local wf = io.open(CACHE_DIR .. "/" .. digest .. ".w", "r")
  if wf then
    width_pt = tonumber(wf:read("*a"))
    wf:close()
  end
  local left = place == "left"
  local narrow = width_pt and width_pt < 330
  local height, cuts = read_cuts(digest)
  if px and width_pt then
    return pandoc.RawBlock("latex", abcjs_score_tex(pdf, width_pt, place, height, cuts))
  end
  if not height then
    if narrow then
      return pandoc.RawBlock("latex", string.format(
        "\\mdmscoreband{%s\\mdmscore{\\includegraphics{%s}}}", score_set(place), pdf))
    end
    return pandoc.RawBlock("latex", string.format(
      "\\mdmscoreband{\\noindent\\mdmscore{\\includegraphics[width=\\mdmscorewidth]{%s}}}", pdf))
  end
  -- Centred, or at the right, the paragraphs need no \noindent: \centering
  -- and \raggedleft zero the indent themselves. The fill under the slices
  -- is padded out to the same width the one-piece box has, the drawing plus
  -- its 0.7em on either side, which is the measure when the score is set at
  -- the text width.
  local centred = narrow and not left
  local indent = centred and "" or "\\noindent"
  local pad = narrow
    and string.format("\\dimexpr %.3fbp+1.4em\\relax", width_pt)
    or "\\linewidth"
  local out = { "\\mdmscoreband{\\mdmslicestack{%" }
  if centred then out[#out + 1] = score_set(place) end
  out[#out + 1] = "\\mdmslicepad{" .. pad .. "}"
  for i = 1, #cuts + 1 do
    local trim = string.format("trim=0bp %.3fbp 0bp %.3fbp,clip",
      cuts[i] or 0, i == 1 and 0 or (height - cuts[i - 1]))
    out[#out + 1] = string.format("%s\\mdmslice{\\includegraphics[%s]{%s}}\\par",
      indent, narrow and trim or (trim .. ",width=\\mdmscorewidth"), pdf)
  end
  out[#out + 1] = "\\mdmslicepad{" .. pad .. "}"
  out[#out + 1] = "}}"
  return pandoc.RawBlock("latex", table.concat(out, "\n"))
end

-- The abcm2ps engraving, EPS to PDF, painted on the way. True when the
-- cached PDF is in place.
local function engrave_abcm2ps(source, ink, staff, digest)
  local pdf = CACHE_DIR .. "/" .. digest .. ".pdf"
  local abc = CACHE_DIR .. "/" .. digest .. ".abc"
  local f = assert(io.open(abc, "w"))
  f:write(with_engraver_header(source))
  f:close()
  local prefix = CACHE_DIR .. "/" .. digest .. "_"
  local eps = prefix .. "001.eps"
  -- A tune abcm2ps will not have is refused with a status of 0 and no EPS
  -- written, so the file is what says whether it engraved anything.
  if not run(string.format("%s -E -q -O %s %s", abcm2ps_path, prefix, abc))
    or not file_exists(eps)
  then
    quarto.log.warning("mdm: abcm2ps engraved nothing from a music block; its source is left as it is.")
    return false
  end
  local ef = assert(io.open(eps, "r"))
  local engraved = ef:read("*a")
  ef:close()
  ef = assert(io.open(eps, "w"))
  ef:write(paint_eps(engraved, ink, staff))
  ef:close()
  -- abcm2ps writes the EPS at the full page width even when the staff is
  -- shorter than that (%%staffwidth, say). The BoundingBox is trimmed to
  -- the real ink with ghostscript, and the width that comes out is kept in
  -- a sidecar file, so the inserted size can be decided from the cache.
  local x0, y0, x1, y1 = ink_bbox(eps)
  -- A tune with a header but nothing to draw (the injected X:/K: over an
  -- empty body, say) comes back as an EPS with no ink in it: writing its
  -- zero box into the header sent ghostscript a [0 0] page and epstopdf
  -- died of it. It is the same refusal as no EPS at all.
  if not x0 or tonumber(x1) <= tonumber(x0) then
    quarto.log.warning("mdm: abcm2ps engraved nothing from a music block; its source is left as it is.")
    return false
  end
  if x0 then
    local ef = assert(io.open(eps, "r"))
    local content = ef:read("*a")
    ef:close()
    -- Replaced through a function: a replacement string would have its %%
    -- read again, and "%%BoundingBox" would come out as "%BoundingBox",
    -- which breaks the DSC header.
    local bbox_line = "%%BoundingBox: " .. x0 .. " " .. y0 .. " " .. x1 .. " " .. y1
    content = content:gsub("%%%%BoundingBox:[^\n]*", function()
      return bbox_line
    end, 1)
    content = content:gsub("%%%%HiResBoundingBox:[^\n]*", function()
      return "%%HiRes" .. bbox_line:sub(3)
    end, 1)
    ef = assert(io.open(eps, "w"))
    ef:write(content)
    ef:close()
    local wf = io.open(CACHE_DIR .. "/" .. digest .. ".w", "w")
    if wf then
      wf:write(tostring(tonumber(x1) - tonumber(x0)))
      wf:close()
    end
  end
  if not run(string.format("epstopdf %s --outfile=%s", eps, pdf)) then
    quarto.log.warning("mdm: epstopdf failed on a music block; its source is left as it is.")
    return false
  end
  return true
end

local chrome_warned = false

local function render_latex(el)
  local source = el.text
  if not source:match("\n$") then source = source .. "\n" end
  -- What names a cache entry is the engraver, its parameters, the block, the
  -- two colours it was drawn in and the face its words are set in: the same
  -- score on the two sides of the look is two engravings and cannot share one
  -- file, the same score in the roman and in the sans is two more, and the two
  -- engravers cannot share one either. What with_engraver_header adds for
  -- abcm2ps is not part of the name, so a block that needed it keeps the name
  -- it would have had without it.
  local ink, staff = engraving_colors()
  local roman = look and look.text_font == "roman" and score_faces_in_place()
  local wants_abcjs = not (look and look.engraver == "abcm2ps")

  if wants_abcjs and chrome_path and has_pdfcrop then
    -- The leading `abcjs 8` is the engraver and the recipe: a change to the
    -- page it prints from (chrome_page) has to bump it, or a warm cache would
    -- keep serving the old drawing, and SCORE_TEXT_ROLES is part of that page
    -- though it is not in the string. 3 was the page with no staffwidth and
    -- no stroke on the staff lines; 4 set the words in the face the document
    -- is set in; 5 is 4 with headerfont and footerfont named as well; 6 takes
    -- the chord symbols into the face too, draws the annotation in the wide
    -- family and unrounds the two metric overrides; 7 drew the ledger lines
    -- in the colour of the staff, over their notes (a day, never released),
    -- and 8 draws them under the notes.
    local digest = sha1(
      "abcjs 8\n" .. source .. "\n" .. ink .. " " .. staff ..
      (roman and " roman" or " sans"))
    if file_exists(CACHE_DIR .. "/" .. digest .. ".pdf") then
      return insert_score(digest, true)
    end
    make_cache()
    if engrave_abcjs(source, ink, staff, roman, digest) then
      return insert_score(digest, true)
    end
    quarto.log.warning(
      "mdm: Chrome could not print a music block; it falls back to abcm2ps.")
  elseif wants_abcjs and not chrome_warned then
    chrome_warned = true
    -- What is missing is named: pdfcrop can be the absent one on a machine
    -- with a perfectly good Chrome, and "no Chrome found" then sent its
    -- reader hunting the wrong tool.
    if chrome_path then
      quarto.log.warning(
        "mdm: pdfcrop was not found (it ships with TeX Live), so the scores" ..
        " cannot be engraved with the editor's abcjs; they fall back to abcm2ps.")
    else
      quarto.log.warning(
        "mdm: no Chrome found to engrave the scores with the editor's abcjs;" ..
        " they fall back to abcm2ps. Point mdm.chrome at a Chrome, or set" ..
        " mdm-engraver: abcm2ps to quiet this.")
    end
  end

  -- The leading `abcm2ps 3` is what paint_eps paints: 2 greyed the ledger
  -- lines with the staff, in place (a day, never released), and 3 draws them
  -- under the notes. A change to it has to bump the number, or a warm cache
  -- keeps serving the drawing painted the old way.
  local digest = sha1(
    "abcm2ps 3\n" .. source .. "\n" .. ink .. " " .. staff .. " " .. STAFF_LINE_WIDTH)
  if file_exists(CACHE_DIR .. "/" .. digest .. ".pdf") then
    return insert_score(digest)
  end
  make_cache()
  if engrave_abcm2ps(source, ink, staff, digest) then
    return insert_score(digest)
  end
  return nil
end

-- A thematic break (`---`), drawn as the editor draws its <hr>: the hairline
-- the preamble defines. HTML keeps Quarto's own <hr>, which mdm-look.css
-- already paints; any other format keeps Pandoc's.
local function horizontal_rule()
  if quarto.doc.is_format("latex") then
    return pandoc.RawBlock("latex", "\\mdmthematicbreak")
  end
  return nil
end

-- The block Quarto draws at the top of a rendered document from the YAML: the
-- title, the subtitle, whoever wrote it and when. `mdm-front-matter: hidden`
-- takes it off the page, and anything else, nothing included, keeps what the
-- document declares. The key was the editor's to send while it could hide
-- the header and showed none of the block (the setting mdm.frontMatter):
-- an export from an editor that was hiding it came out without it. Since
-- 2026-10-03 the editor draws the block itself, whether the header's source
-- is open or put away, and sends nothing, so the key is left to a render
-- from the command line that wants a page without the block.
-- Quarto normalises whoever wrote the document into three keys of its own
-- before a filter sees the metadata, so taking `author` away and leaving the
-- other two behind still draws the block, with the name under it (measured).
-- The keys are the ones Quarto's template asks about before it writes the
-- block (the `$if$` chain of its template.html, read on 1.9.37): two of them,
-- the categories and the day a document was modified, were not listed here
-- until 2026-10-04, and a document that had either kept its block.
local TITLE_BLOCK = {
  "title", "subtitle", "author", "authors", "by-author",
  "date", "date-modified", "categories", "abstract", "doi", "keywords",
}

-- The name the page goes by: the browser's tab, and the Title a PDF printed
-- from that page carries, since Chrome copies <title> into it. Pandoc writes
-- `$pagetitle$` there and Quarto fills it from the document's title. A
-- document whose header the editor is hiding lost it below, where the title
-- block goes, and came out called `quarto-inputdae4994f30dfed2f`, a temporary
-- of Quarto's own (measured on Quarto 1.9.37 and Chrome 151, 2026-09-13).
-- Since the editor hides the header by default, that was the name of nearly
-- every page it exported.
--
-- The title is copied here, before the block goes, and `pagetitle` is not in
-- TITLE_BLOCK, so the page keeps its name and still opens without the block.
-- A document with no title at all is named by the export instead, which
-- writes a `pagetitle` into the copy it renders (withPageTitle in
-- vscode-mdm/extension.js); it cannot be done from here, because the copy's
-- own stem is what Quarto falls back to and it settles that after the
-- filters, and `-M pagetitle:` is worse than nothing (it came out
-- `quarto-inputd921f1d56f4c3069`, measured the same day).
local function page_name(meta)
  if not quarto.doc.is_format("html") then return false end
  if meta.title == nil then return false end
  meta.pagetitle = meta.title
  return true
end

-- Whether the bibliography can bring a formula to the page. Citeproc runs
-- after every filter, whatever the document's `filters` say (resolveFilters
-- in Quarto 1.9.37 puts it behind the main filter), so a formula it writes
-- out of a BibTeX title (`$3/2$`) never reaches Math below and goes to the
-- writer as it is. The export asks the writer for GladTeX's markup
-- (withPageKeys in extension.js, and bin/mdm), which keeps the formula's own
-- LaTeX in an `<eq>` and brings no engine with it, and mdm-math.js sets it
-- with KaTeX like the rest. KaTeX has to ride on the page for that even when
-- the prose has no formula, and only the bibliography can say so. A BibTeX
-- file is read for a `$`, which is what its reader makes a formula of (CSL
-- JSON has no maths); references written in the header are Markdown and are
-- walked for a Math element.
local function bibliography_has_math(meta)
  local found = false
  local function walk(v)
    if found or type(v) ~= "table" then return end
    local kind = pandoc.utils.type(v)
    if kind == "Inlines" or kind == "Blocks" then
      v:walk({ Math = function() found = true end })
    else
      for _, item in pairs(v) do walk(item) end
    end
  end
  walk(meta.references)
  if found then return true end
  local bib = meta.bibliography
  if bib == nil then return false end
  local paths = {}
  if pandoc.utils.type(bib) == "List" then
    for _, item in ipairs(bib) do paths[#paths + 1] = pandoc.utils.stringify(item) end
  else
    paths[1] = pandoc.utils.stringify(bib)
  end
  local dir = quarto.doc.input_file and pandoc.path.directory(quarto.doc.input_file) or "."
  for _, p in ipairs(paths) do
    if p:match("%.bib$") or p:match("%.bibtex$") then
      local full = pandoc.path.is_absolute(p) and p or pandoc.path.join({ dir, p })
      local f = io.open(full, "r")
      if f then
        local text = f:read("a") or ""
        f:close()
        if text:find("$", 1, true) then return true end
      end
    end
  end
  return false
end

function Meta(meta)
  local opt = meta.mdm
  if opt and opt.abcm2ps then
    abcm2ps_path = find_abcm2ps(pandoc.utils.stringify(opt.abcm2ps))
  else
    abcm2ps_path = find_abcm2ps(nil)
  end
  -- The engraver's browser and its trimmer, looked for once and only where
  -- they could be spent: a render to HTML engraves in the reader's browser
  -- and needs neither.
  if quarto.doc.is_format("latex") then
    chrome_path = find_chrome(opt and opt.chrome and
      pandoc.utils.stringify(opt.chrome) or nil)
    has_pdfcrop = command_exists("pdfcrop")
  end
  look = read_look(meta)
  -- The sheet of a page that is printed (paper_size). A typeset PDF has its
  -- class take it.
  if quarto.doc.is_format("html") then look.paper = paper_size(meta) end
  -- Whether the page's contents go on paper as well. They do, unless the
  -- extension says the header asks them of the page alone: it has Quarto
  -- work out what the header comes to for each format, which a filter
  -- cannot see from inside one render (pdfAsks in vscode-mdm/extension.js).
  look.print_toc = meta_word(meta, "mdm-print-toc", { shown = true, hidden = true }, "shown")
  -- The outlines of the roman on a page the extension renders to print
  -- (printPage in vscode-mdm/extension.js), which ensure_look spends. Any
  -- other render, the page a reader keeps among them, has the faces the
  -- screen draws with.
  look.print_faces = meta_word(meta, "mdm-print-faces", { cff = true, truetype = true }, "cff")
  local changed = false
  if meta.bibliography or meta.references then
    -- Citations linked to their entries on paper as they are on the page.
    -- Quarto asks citeproc for the links only when it writes HTML (it is in
    -- the HTML format's defaults and not in the PDF's, measured on 1.9.37),
    -- so the PDF set every citation in ink with nothing to follow, beside a
    -- page whose years are links in the link blue, and the `citecolor` of
    -- the preamble (look_tex) had no citation to colour. Citeproc runs after
    -- this filter and reads the metadata as it leaves here. A document that
    -- says `link-citations: false` keeps it.
    if quarto.doc.is_format("latex") and meta["link-citations"] == nil then
      meta["link-citations"] = true
      changed = true
    end
    if quarto.doc.is_format("html") and bibliography_has_math(meta) then
      ensure_katex_dep()
    end
  end
  -- An address printed as it is written, in the code face on paper as in
  -- the editor and on the page (`.mdm-address` in style.css, `a.uri` in
  -- mdm-look.css). Pandoc writes every link whose words are its own address
  -- as a \url, and a mail address as a \nolinkurl, and the template sets
  -- both in the face of the words around them (`\urlstyle{same}`) unless
  -- the header names a style. Quarto's template writes that line after the
  -- header's includes (after-header-includes.latex, read on 1.9.37), so a
  -- \urlstyle in the preamble (look_tex) would be undone by it, and the
  -- variable is the way in. `tt` is the face of inline code, at its scale
  -- (look_tex), without the chip: the chip is on \texttt, and url.sty sets
  -- its face with \ttfamily. A document that names a style keeps it.
  if quarto.doc.is_format("latex") and meta.urlstyle == nil then
    meta.urlstyle = pandoc.MetaString("tt")
    changed = true
  end
  -- Which command each level of heading is written as, for the paper to size
  -- the headings by level (heading_commands, over look_tex). A page has h1 to
  -- h6 and nothing to ask.
  if quarto.doc.is_format("latex") then look.heads = heading_commands(meta) end
  -- The look rides on every render, HTML or PDF, music in the document or
  -- none: the ground, the ink and the code cards are the document's.
  if quarto.doc.is_format("html") or quarto.doc.is_format("latex") then
    ensure_look()
  end
  local header = meta_word(
    meta, "mdm-front-matter", { shown = true, hidden = true }, "shown")
  -- Before the title block goes, since the page's name is taken out of it.
  -- TITLE_BLOCK does not hold `pagetitle`, so the hidden branch below does not
  -- undo the naming.
  local named = page_name(meta)
  if header == "hidden" then
    for _, key in ipairs(TITLE_BLOCK) do meta[key] = nil end
    return meta
  end
  if named or changed then return meta end
  return nil
end

-- ---------- An SVG figure on paper ----------

-- LaTeX cannot read an SVG. Quarto converts one with rsvg-convert, a program
-- it does not ship and does not look for until it is too late to do without:
-- the render dies there ("Could not convert a SVG to a PDF for output",
-- measured on Quarto 1.9.37), so a document with a drawn figure in it had no
-- PDF at all on a machine carrying everything the editor itself needs. The
-- headless Chrome that engraves the scores prints the figure instead, and the
-- PDF goes in the cache beside them.
--
-- The page is the size of the drawing, so what comes out is the drawing and
-- nothing around it, and it is not trimmed to its ink: the white an author
-- left around a figure is part of the figure, unlike the sheet a score is
-- engraved on. `<base>` points at the folder the SVG came from, so anything
-- it names relatively (another image, a font) is found where it would be.
local function svg_size(text)
  local w = tonumber((text:match('%swidth%s*=%s*"([%d%.]+)') or ""))
  local h = tonumber((text:match('%sheight%s*=%s*"([%d%.]+)') or ""))
  if w and h and w > 0 and h > 0 then return w, h end
  local vb = text:match('viewBox%s*=%s*"([^"]+)"')
  if vb then
    local nums = {}
    for n in vb:gmatch("[-%d%.]+") do nums[#nums + 1] = tonumber(n) end
    if #nums >= 4 and nums[3] > 0 and nums[4] > 0 then return nums[3], nums[4] end
  end
  return nil
end

local function svg_page(svg, dir, w, h)
  return table.concat({
    '<!doctype html><meta charset="utf-8">',
    '<base href="file://' .. dir .. '/">',
    "<style>",
    "  html, body { margin: 0; padding: 0; background: transparent; }",
    "  @page { margin: 0; size: " .. w .. "px " .. h .. "px; }",
    "  svg { display: block; width: " .. w .. "px; height: " .. h .. "px; }",
    "</style>",
    svg,
  }, "\n")
end

-- The printed figure, or nil when there is nothing to print with, when the
-- file is not an SVG, or when it does not say how big it is. The caller then
-- leaves the image as it was and Quarto tries its own converter.
local function svg_as_pdf(src)
  if not src:lower():match("%.svg$") then return nil end
  if not chrome_path then return nil end
  local f = io.open(src, "rb")
  if not f then return nil end
  local svg = f:read("a")
  f:close()
  local w, h = svg_size(svg)
  if not w then return nil end
  local digest = sha1(svg)
  local pdf = CACHE_DIR .. "/" .. digest .. ".pdf"
  if file_exists(pdf) then return pdf end
  make_cache()
  local html = CACHE_DIR .. "/" .. digest .. ".svg.html"
  local page = io.open(html, "w")
  if not page then return nil end
  page:write(svg_page(svg, abs_path(src):match("^(.*)/[^/]*$") or ".", w, h))
  page:close()
  run(string.format(
    '"%s" --headless=new --disable-gpu --no-pdf-header-footer%s' ..
    " --virtual-time-budget=4000 --print-to-pdf=%s %s >/dev/null 2>&1",
    chrome_path, chrome_sandbox_flag(), pdf, html))
  os.remove(html)
  if file_exists(pdf) then return pdf end
  return nil
end

-- ---------- Figures named by an absolute path ----------

-- Quarto rewrites the src of an image that sits outside the render directory
-- into a relative one by dropping its leading slash: `/home/me/fig.svg` comes
-- out of the HTML as `./home/me/fig.svg`, which points at nothing (measured on
-- Quarto 1.9.37 through Pandoc 3.8.3, with no filter of ours in the way). The
-- figure was missing from the page, and the PDF died in LaTeX looking for a
-- file of that name in the render directory.
--
-- The file is copied into the cache the filter keeps its own drawings in, and
-- the image is pointed at the copy: a path inside the render directory, which
-- both formats carry the way they carry a figure written beside the document.
-- The copy is named after the digest of its contents, so a figure that has
-- been redrawn is copied again and one that has not is not.
local function copy_figure(el)
  local src = el.src
  if src:match("^%a[%w+.-]*:") then return nil end -- a URL, or a data: image
  if not src:match("^/") and not src:match("^%a:[/\\]") then return nil end
  local from = io.open(src, "rb")
  if not from then return nil end -- named but not there: left as it was
  local bytes = from:read("a")
  from:close()
  local ext = src:match("(%.[%w]+)$") or ""
  local copy = CACHE_DIR .. "/" .. sha1(bytes) .. ext
  if not file_exists(copy) then
    make_cache()
    local to = io.open(copy, "wb")
    if not to then return nil end
    to:write(bytes)
    to:close()
  end
  el.src = copy
  return el
end

function Image(el)
  if not quarto.doc.is_format("html") and not quarto.doc.is_format("latex") then
    return nil
  end
  -- The figure first, since what is printed on paper is the file itself and
  -- the cache is where the print lands anyway.
  if quarto.doc.is_format("latex") then
    local pdf = svg_as_pdf(el.src)
    if pdf then
      el.src = pdf
      return el
    end
  end
  return copy_figure(el)
end

-- ---------- Equations by number, and the references to them ----------
--
-- A display equation with a label straight after its closing `$$`
-- (`$$ {#eq-mass}`) is numbered, and `@eq-mass` prints "Equation 1" and
-- leads to it, the number standing at the right of the column on the
-- baseline of the formula, where a paper set by LaTeX puts it (the owner's
-- A, 2026-09-30). Quarto numbers them itself, but it looks for them after
-- the filters have run, and this filter writes every formula out before
-- that (Math below, and the maths pass on paper): the label came out as
-- text beside the equation and every reference as "?@eq-mass" in bold, on
-- the page and on paper alike (measured on Quarto 1.9.37, 2026-09-30). So
-- the numbering and the references are done here, by Quarto's own rules
-- (process_equations and resolveRefs among its filters), and the editor
-- draws them by the same rules (media/mdm-crossref.js, which lists them
-- and what each was measured against). The numbers are the text the
-- document's style gives them on the page and on paper alike; LaTeX's own
-- counter is not used, so that a label names one number on the three
-- surfaces. Not followed: `crossref: chapters`, which numbers the
-- equations of a book by chapter.

-- The kinds of cross-reference Quarto resolves (its valid_ref_types), by
-- what an identifier starts with before a hyphen.
local CROSSREF_KINDS = {}
for kind in ("fig tbl lst eq sec thm lem cor prp cnj def exm exr sol rem alg prf nte wrn cau tip imp"):gmatch("%a+") do
  CROSSREF_KINDS[kind] = true
end

local function ref_kind(id)
  local kind = id:match("^(%a+)%-")
  return kind and kind:lower() or nil
end

local function crossref_option(meta, name)
  local options = meta.crossref
  if type(options) ~= "table" then return nil end
  return options[name]
end

-- The n-th equation's number in the style `crossref:` names (`eq-labels`,
-- else `labels`), as Quarto's formatNumberOption reads it: arabic, `roman`
-- (lower case when it ends in an `i`), `alpha x` from the letter x on, and
-- any other text the words and spaces it is made of, counted through.
local function eq_number(meta, n)
  local style = crossref_option(meta, "eq-labels")
  if style == nil then style = crossref_option(meta, "labels") end
  if style == nil then return tostring(n) end
  local text = pandoc.utils.stringify(style)
  if text == "arabic" then return tostring(n) end
  if text:match("^alpha ") then
    local start = text:match("^alpha ([^ ]+)") or "a"
    return utf8.char(utf8.codepoint(start) + n - 1)
  end
  if text:match("^roman") then
    local r = pandoc.utils.to_roman_numeral(n)
    if text:sub(-1) == "i" then r = r:lower() end
    return r
  end
  local tokens, rest = {}, text
  while #rest > 0 do
    local token = rest:match("^%S+") or rest:match("^%s+")
    tokens[#tokens + 1] = token:match("^%s+$") and " " or token
    rest = rest:sub(#token + 1)
  end
  if #tokens == 0 then return tostring(n) end
  return tokens[(n - 1) % #tokens + 1]
end

-- The word before an equation's number: the header's `crossref: eq-prefix`,
-- else the one the document's language gives it ("Equation", "Ecuación"),
-- which Quarto hands a filter with the header's `language:` over it. With
-- its first letter upper-cased for a key written so (`@Eq-mass`).
local function eq_prefix(meta, upper)
  local own = crossref_option(meta, "eq-prefix")
  local prefix
  if own ~= nil and type(own) ~= "boolean" then
    prefix = pandoc.Inlines(own)
  else
    local language = quarto.doc.language
    prefix = pandoc.Inlines(language and language["crossref-eq-prefix"] or "Equation")
  end
  if upper then
    local done = false
    prefix = prefix:walk({
      Str = function(s)
        if done then return nil end
        done = true
        return pandoc.Str(pandoc.text.upper(pandoc.text.sub(s.text, 1, 1)) ..
          pandoc.text.sub(s.text, 2))
      end,
    })
  end
  return prefix
end

-- The text of a label after a display equation, gathered across the words
-- Pandoc split it into (`{#eq-a alt="x"}` is five of them) up to the one
-- that ends in `}`, and how many words it took; nil when it is no label.
-- Quarto's collectAttrBlock, which is why `{#eq-a}.` is none: the period is
-- in the word with the brace.
local function label_text(inlines, at)
  local first = inlines[at]
  if not first or first.t ~= "Str" or not first.text:match("^{#eq%-") then return nil end
  local text, used = first.text, 1
  local j = at + 1
  while not text:match("}$") and j <= #inlines do
    local el = inlines[j]
    if el.t == "Str" then
      text = text .. el.text
    elseif el.t == "Space" then
      text = text .. " "
    elseif el.t == "Quoted" then
      local q = el.quotetype == "DoubleQuote" and '"' or "'"
      text = text .. q .. pandoc.utils.stringify(el.content) .. q
    else
      break
    end
    used = used + 1
    j = j + 1
  end
  if text:match("^{#eq%-[^}]+}$") then return text, used end
  return nil
end

-- Every labelled equation of the document in its order, numbered, as
-- Quarto's process_equations finds them: display maths in a paragraph (a
-- quote's, a list's, a callout's as well), spaces after it and nothing
-- else, then the label. On the page the equation becomes a span with the
-- label for its identifier, holding the formula (which Math below writes
-- out) and its number; on paper a span with the formula and the number in
-- its attributes and no Math inside, for the maths pass (render_math_pass)
-- to set, and for LaTeX to set where there is none (document).
local function number_equations(doc, html)
  local meta = doc.meta
  local numbers = {}
  local count = 0
  local function mark(math, label, number)
    if html then
      return pandoc.Span({
        math,
        pandoc.Span({ pandoc.Str("(" .. number .. ")") }, pandoc.Attr("", { "mdm-eq-number" })),
      }, pandoc.Attr(label, { "mdm-eq" }))
    end
    return pandoc.Span({}, pandoc.Attr(label, { "mdm-eq" },
      { ["mdm-number"] = number, ["mdm-tex"] = math.text }))
  end
  local function block(el)
    local inlines = el.content
    local out = pandoc.Inlines({})
    local changed = false
    local i = 1
    while i <= #inlines do
      local x = inlines[i]
      local taken = false
      if x.t == "Math" and x.mathtype == "DisplayMath" then
        local j = i + 1
        while j <= #inlines and inlines[j].t == "Space" do j = j + 1 end
        local text, used = label_text(inlines, j)
        if text then
          local label = text:match("^{#([^%s}]+)")
          count = count + 1
          local number = eq_number(meta, count)
          -- A label given twice names the later equation, as in Quarto's
          -- index; both keep their numbers.
          numbers[label] = number
          out:insert(mark(x, label, number))
          i = j + used
          taken = true
          changed = true
        end
      end
      if not taken then
        out:insert(x)
        i = i + 1
      end
    end
    if not changed then return nil end
    el.content = out
    return el
  end
  return doc:walk({ Para = block, Plain = block }), numbers
end

-- A citation that names an equation, as Quarto's resolveRefs prints it: for
-- each key of an equation the prefix written in the brackets (`[Eq. @eq-a]`)
-- or else the document's, a no-break space and the number, the number alone
-- for `-@eq-a`, all of it a link unless `crossref: ref-hyperlink` is false;
-- after a comma and a space unless it is the first citation of the
-- brackets. A key of the bibliography beside it prints nothing, as Quarto
-- drops it, and a figure's or a table's goes on as a citation of its own
-- for Quarto to resolve. A label no equation carries prints "?@eq-a" in
-- bold, with the warning Quarto gives, which the export's notice reads
-- (citationWarnings in extension.js).
local function eq_references(doc, numbers)
  local meta = doc.meta
  local link = crossref_option(meta, "ref-hyperlink") ~= false
  return doc:walk({
    Cite = function(cite)
      local named = false
      for _, c in ipairs(cite.citations) do
        if ref_kind(c.id) == "eq" then
          named = true
          break
        end
      end
      if not named then return nil end
      local out = pandoc.Inlines({})
      for i, c in ipairs(cite.citations) do
        local kind = ref_kind(c.id)
        if kind == "eq" then
          local label = c.id:sub(1, 1):lower() .. c.id:sub(2)
          local number = numbers[label]
          if number then
            if i > 1 then out:extend({ pandoc.Str(","), pandoc.Space() }) end
            local ref = pandoc.Inlines({})
            if #c.prefix > 0 then
              ref:extend(c.prefix)
              ref:insert(pandoc.Str("\u{a0}"))
            elseif c.mode ~= pandoc.SuppressAuthor then
              local prefix = eq_prefix(meta, c.id:match("^%u") ~= nil)
              if #prefix > 0 then
                ref:extend(prefix)
                ref:insert(pandoc.Str("\u{a0}"))
              end
            end
            ref:insert(pandoc.Str(number))
            if link then
              ref = pandoc.Inlines({
                pandoc.Link(ref, "#" .. label, "", pandoc.Attr("", { "quarto-xref" })),
              })
            end
            out:extend(ref)
          else
            quarto.log.warning("Unable to resolve crossref @" .. label)
            out:insert(pandoc.Strong({ pandoc.Str("?@" .. label) }))
          end
        elseif kind and CROSSREF_KINDS[kind] then
          if i > 1 then out:extend({ pandoc.Str(","), pandoc.Space() }) end
          out:insert(pandoc.Cite({ pandoc.Str("@" .. c.id) }, { c }))
        end
      end
      return out
    end,
  })
end

local function equations(doc)
  local html = quarto.doc.is_format("html")
  if not html and not quarto.doc.is_format("latex") then return nil end
  local numbered, numbers = number_equations(doc, html)
  return eq_references(numbered, numbers)
end

-- The formula as the page carries it: its own LaTeX inside a `span.math`,
-- which is what mdm-math.js reads and KaTeX sets. Written out here rather
-- than left to Quarto, whose engines are MathJax from a CDN (the default) and
-- a KaTeX loaded by a path beside the output, which a page moved away from
-- that folder could not follow. With no Math left in the document Pandoc
-- writes no engine of its own into the page.
function Math(m)
  if not quarto.doc.is_format("html") then return nil end
  ensure_katex_dep()
  local kind = m.mathtype == "DisplayMath" and "display" or "inline"
  return pandoc.RawInline(
    "html",
    '<span class="math ' .. kind .. '">' .. html_escape(m.text) .. "</span>"
  )
end

-- ---------- Options at the head of a block ----------
--
-- A score and a piece of code take a label, a caption and a place the one
-- way, in lines at the head of the block that open with the language's
-- comment mark and a `|`, as a cell of Quarto's does (the owner,
-- 2026-11-21: "both are called with ```"; blockOptions and blockFloat in
-- vscode-mdm/media/mdm-crossref.js, which the editor reads them by, say the
-- rules at length):
--
--     ```abc                          ```python
--     %| label: fig-scale             #| label: lst-scale
--     %| fig-cap: "The scale."        #| lst-cap: "The scale, step by step."
--     %| fig-align: left              print(1)
--
-- A score with a `fig-` label is a figure, numbered with the pictures, and
-- one with a caption and no label a figure with no number; a code block
-- with an `lst-` label and an `lst-cap` is a listing, as Quarto makes one of
-- `{#lst-x .python lst-cap="..."}`, and with only one of the two it is code,
-- as Quarto has it. Quarto reads such lines only in a cell it runs, and
-- turns a div into a figure before any filter of the document's but a
-- `pre-ast` one sees it; what it numbers, though, is its own float
-- (FloatRefTarget), and one built here at `pre-quarto` is numbered among the
-- pictures, cited and captioned as Quarto's own (measured on 1.11.9,
-- 2026-11-21: "Figure 2" after a picture, "Listing 1", `@lst-x` resolved).
-- The lines are no part of what is drawn, here or in the editor.

-- The comment mark of each language (COMMENT_MARKS in mdm-crossref.js,
-- where it says whose table it is); a language it does not name takes `#`.
local COMMENT_MARKS = {
  abc = "%", apl = "\u{235d}", asy = "//", awk = "#", bash = "#", c = { "/*", "*/" }, cc = "//",
  coffee = "#", cpp = "//", csharp = "//", css = { "/*", "*/" }, d3 = "//", dockerfile = "#",
  dot = "//", elm = "#", fortran = "!", fortran95 = "!", fsharp = "//", gap = "#", gawk = "#",
  go = "//", groovy = "//", haskell = "--", html = { "<!--", "-->" }, java = "//",
  javascript = "//", js = "//", json = "//", julia = "#", kotlin = "//", latex = "%", lua = "--",
  markdown = { "<!--", "-->" }, matlab = "%", mermaid = "%%", mysql = "--", node = "//",
  ocaml = { "(*", "*)" }, octave = "#", ojs = "//", perl = "#", powershell = "#", prql = "#",
  psql = "--", python = "#", q = "/", r = "#", ruby = "#", rust = "//", sas = { "*", ";" },
  sass = "//", scala = "//", scss = "//", sed = "#", sql = "--", stan = "#", stata = "*",
  swift = "//", tikz = "%", typescript = "//", typst = "//", vhdl = "--", yaml = "#",
}

-- The options at the head of a block, read as YAML, with their lines taken
-- out of the block's text; nil for a block with none, or that names no
-- language. A score is the language of `abc` wherever the class stands
-- (is_abc_block). Lines that are not YAML are left in the block, and said.
local function block_options(el)
  local lang = is_abc_block(el) and "abc" or (el.classes[1] and el.classes[1]:lower())
  if not lang then return nil end
  local mark = COMMENT_MARKS[lang] or "#"
  local open, close = mark, nil
  if type(mark) == "table" then open, close = mark[1], mark[2] end
  local lines = {}
  for line in (el.text .. "\n"):gmatch("([^\n]*)\n") do lines[#lines + 1] = line end
  local yaml, count = {}, 0
  for i, line in ipairs(lines) do
    local after = line:match("^" .. open:gsub("%p", "%%%0") .. "%s*|(.*)$")
    if not after then break end
    after = after:gsub("^ ", "", 1)
    if close then
      local trimmed = after:gsub("%s+$", "")
      if trimmed:sub(-#close) ~= close then break end
      after = trimmed:sub(1, #trimmed - #close):gsub("%s+$", "")
    end
    yaml[#yaml + 1] = after
    count = i
  end
  if count == 0 then return nil end
  local ok, read = pcall(pandoc.read, "---\n" .. table.concat(yaml, "\n") .. "\n---\n", "markdown")
  if not ok then
    quarto.log.warning("mdm: the options at the head of a " .. lang ..
      " block are not YAML, and are left in it: " .. tostring(read))
    return nil
  end
  local body = {}
  for i = count + 1, #lines do body[#body + 1] = lines[i] end
  el.text = table.concat(body, "\n")
  return read.meta
end

-- An option as one line of text, or "".
local function option_word(meta, key)
  local value = meta[key]
  if value == nil then return "" end
  return pandoc.utils.stringify(value)
end

-- An option as the inlines of a caption, Markdown read as Markdown, or nil
-- for none.
local function option_inlines(meta, key)
  local value = meta[key]
  if value == nil then return nil end
  local kind = pandoc.utils.type(value)
  local inlines
  if kind == "Inlines" then
    inlines = value
  elseif kind == "Blocks" then
    inlines = pandoc.utils.blocks_to_inlines(value)
  elseif kind == "string" then
    inlines = pandoc.Inlines({ pandoc.Str(value) })
  else
    return nil
  end
  if pandoc.utils.stringify(inlines):match("^%s*$") then return nil end
  return inlines
end

-- Where a score's caption stands: its own `fig-cap-location`, else the
-- header's, else over it (the owner, 2026-11-21: a score is, as a table
-- is, often long in the vertical), where Quarto's figures have theirs
-- under them. The editor reads it the same way (blockFloat and the score's
-- branch in main.js).
local function score_cap(meta)
  local word = option_word(meta, "fig-cap-location")
  if word == "top" or word == "bottom" then return word end
  return (look and look.figure_cap) or "top"
end

-- Where a score's own `fig-align` stands it, by Quarto's words (a word it
-- does not know is the middle), or nil for where the scores stand.
local function score_place(meta)
  local word = option_word(meta, "fig-align")
  if word == "" or word == "default" then return nil end
  if word == "left" or word == "center" or word == "right" then return word end
  return "center"
end

-- The score as a figure, when its options make one of it: Quarto's float
-- for a `fig-` label, which Quarto numbers, and Pandoc's figure for a
-- caption with no label, held in the frame Quarto gives a picture's
-- (`quarto-figure`) on a page, and both carry `mdm-score-figure`, which
-- mdm-look.css sets the caption's distance by. On paper Quarto is told to leave the place
-- alone (`fig-align: left` on the float, which writes no \centering around
-- it): the engraving sets its own (score_set). A figure with no label is
-- written out here on paper, as figure_on_paper has Quarto write a
-- picture's, held in place and captioned with no number: Quarto's renderer
-- takes a figure only with a picture in it and leaves any other to Pandoc,
-- whose \caption LaTeX numbers, and every labelled figure after it came out
-- one on (measured in the .tex of 1.11.9, 2026-11-21).
local function score_figure(drawn, meta, place)
  local blocks = pandoc.utils.type(drawn) == "Blocks" and drawn or pandoc.Blocks({ drawn })
  local label = option_word(meta, "label")
  local caption = option_inlines(meta, "fig-cap")
  local side = score_cap(meta)
  if label:match("^fig%-") then
    local attributes = { ["fig-cap-location"] = side }
    if quarto.doc.is_format("latex") then attributes["fig-align"] = "left" end
    return quarto.FloatRefTarget({
      identifier = label,
      type = "Figure",
      classes = { "mdm-score-figure" },
      content = blocks,
      caption_long = pandoc.Plain(caption or {}),
      attributes = attributes,
    })
  end
  if not caption then return drawn end
  if quarto.doc.is_format("latex") then
    local out = pandoc.Blocks({ pandoc.RawBlock("latex", "\\begin{figure}[H]") })
    local words = pandoc.Inlines({ pandoc.RawInline("latex", "\\caption*{") })
    words:extend(caption)
    words:insert(pandoc.RawInline("latex", "}"))
    if side == "top" then out:insert(pandoc.Plain(words)) end
    out:extend(blocks)
    if side ~= "top" then out:insert(pandoc.Plain(words)) end
    out:insert(pandoc.RawBlock("latex", "\\end{figure}"))
    out:insert(pandoc.RawBlock("latex", "\\vspace{-\\intextsep}"))
    return out
  end
  -- On a page the figure is written out too, as Quarto writes a picture's
  -- with no label, since neither its own `fig-cap-location` nor the
  -- header's moves the caption of a figure Quarto did not make (measured
  -- on 1.11.9, 2026-11-21: a Pandoc figure built here keeps its caption
  -- under it whatever either says).
  local frame = pandoc.Blocks({ pandoc.RawBlock("html", '<figure class="figure">') })
  local words = pandoc.Blocks({
    pandoc.RawBlock("html", "<figcaption>"),
    pandoc.Plain(caption),
    pandoc.RawBlock("html", "</figcaption>"),
  })
  if side == "top" then
    frame:extend(words)
    frame:extend(blocks)
  else
    frame:extend(blocks)
    frame:extend(words)
  end
  frame:insert(pandoc.RawBlock("html", "</figure>"))
  return pandoc.Div(frame, pandoc.Attr("", { "mdm-score-figure", "quarto-figure", "quarto-figure-" .. (place or "center") }))
end

-- A code block as Quarto's listing, when it carries both an `lst-` label
-- and an `lst-cap`; as the code it is otherwise.
local function listing(el, meta)
  local label = option_word(meta, "label")
  local caption = option_inlines(meta, "lst-cap")
  if not label:match("^lst%-") or not caption then return el end
  return quarto.FloatRefTarget({
    identifier = label,
    type = "Listing",
    content = pandoc.Blocks({ el }),
    caption_long = pandoc.Plain(caption),
  })
end

function CodeBlock(el)
  local meta = block_options(el)
  if not is_abc_block(el) then
    return meta and listing(el, meta) or nil
  end
  local place = meta and score_place(meta) or nil
  local drawn = nil
  score_place_now = place
  if quarto.doc.is_format("html") then
    drawn = render_html(el, place)
  elseif quarto.doc.is_format("latex") then
    drawn = render_latex(el)
  end
  score_place_now = nil
  -- Any other format leaves the block alone, as it always did, but for
  -- its options.
  if not meta then return drawn end
  return score_figure(drawn or el, meta, place)
end

-- The maths pass, over the whole document at once so the batch is one
-- Chrome run. It rides the same switch as the scores: the editor's engines
-- through Chrome unless the document asked for abcm2ps or there is no
-- Chrome to run, where every Math element stays LaTeX's.
local function document(doc)
  if not quarto.doc.is_format("latex") then return nil end
  if (look and look.engraver == "abcm2ps") or not chrome_path then
    -- The numbered equations still have to become equations: the Span the
    -- equations pass left them in is no LaTeX of its own.
    return doc:walk({
      Span = function(span)
        if is_equation(span) then return equation_in_tex(span) end
      end,
    })
  end
  return render_math_pass(doc)
end

-- The sections under a title, on paper. A document that opens on
-- `# Title {-}` and writes its sections from `##` down has them 1, 1.1, 2 in
-- the editor and on the page (mdm-after.lua tells the whole of it; the
-- owner's word of 2026-10-03). LaTeX counts for itself: the `#` is a
-- \section* and the `##` under it a \subsection, numbered 0.1 with the
-- section's counter in front, and under the KOMA classes, Quarto's default,
-- counted again from 1 after every \section* of the document, since
-- KOMA-Script 3.31 sets the counters under a heading back at a starred one
-- too (0.1, 0.2, then 0.1 once more under a second unnumbered `#`, where
-- article goes on to 0.3 and the page to 3; all of it measured).
--
-- \counterwithout is the kernel's word for both: the second level's counter
-- leaves the first level's list of counters to set back, and its number is
-- written without the first level's in front. 1, 1.1, 2, 3 under article,
-- scrartcl, report and scrreprt, in the headings, the contents and a \ref
-- alike (measured on TeX Live 2025). The two commands are the ones the
-- writer gives the first two levels (look.heads), so a class of chapters
-- takes its \section out of its \chapter. A kernel older than 2018 has no
-- such command and a class may lack one of the counters: the document then
-- keeps LaTeX's own numbers and is typeset all the same.
--
-- Only where no `#` of the document carries a number, read here as the editor
-- reads it: the title of a callout is no heading by the time this runs
-- (measured), and `crossref: chapters: true` keeps the first level.
local function title_sections(doc)
  if not quarto.doc.is_format("latex") or not (look and look.heads) then return nil end
  local crossref = doc.meta.crossref
  if pandoc.utils.type(crossref) == "table" and crossref.chapters then return nil end
  local first, counted = false, false
  doc:walk({
    Header = function(h)
      if h.level ~= 1 then return nil end
      first = true
      if not h.classes:includes("unnumbered") then counted = true end
    end,
  })
  if not first or counted then return nil end
  local over, under = look.heads[1], look.heads[2]
  quarto.doc.include_text("in-header",
    "\\makeatletter\\@ifundefined{counterwithout}{}{\\@ifundefined{c@" .. over ..
    "}{}{\\@ifundefined{c@" .. under .. "}{}{\\counterwithout{" .. under .. "}{" ..
    over .. "}}}}\\makeatother")
  return nil
end

-- A sixth-level heading on paper. Pandoc writes a level past \subparagraph
-- as a plain paragraph, which in an article is `######`, and on paper it read
-- as a line of prose: the regular face, with no more air over it than two
-- paragraphs leave (measured). Where the class has no command for the sixth
-- level (look.heads, from heading_commands) it goes out as the preamble's
-- \mdmheadsix with its label, so that a link to it still lands; under a class
-- with chapters it is \subparagraph, a heading already, and is left to it.
-- A figure on paper as the editor and the page set it. A figure that is not
-- a cross-reference (no `fig-` label) has no number on either of them, which
-- print its alt and nothing else, and LaTeX numbered it: "Figure 1: Figure
-- 1. Construction of..." for a caption that carried its number already, and
-- the first labelled figure came out as Figure 2 where the page says Figure 1
-- (measured, Quarto 1.9.37). `quarto-caption-env` is the attribute Quarto's
-- renderer reads for the command it writes a caption with, and \caption* is
-- the caption package's caption with no number, no step of the counter and
-- no line in a list of figures. The picture stands where it is written,
-- unless the figure or its picture asks for a place of its own, and across
-- the column where Quarto stands it, by its own `fig-align`, the
-- document's or the middle, as the editor and the page stand it since
-- 2026-11-21 (the owner's "centre by default"; until then this held every
-- figure flush left, the place the editor and the page had then). A
-- `fig-align` for the whole document never reaches a filter, since Quarto
-- keeps it out of the metadata (measured), but its renderer reads it.
-- Quarto holds only the figure with no label at all in place, so one with
-- a plain anchor (`{#name}`) floated off to the top of a page.
--
-- A figure held in place leaves \intextsep under it as well as over it, and
-- the paragraph after it adds its \parskip to that: 3.972 ems of the text
-- from the caption's baseline to the next line's in an article, where the
-- editor, which leaves the blank line and nothing more, has 2.609 in the
-- roman and 2.688 in the sans. Without the second \intextsep that is 2.772
-- in the roman, 2.760 in the sans and 2.815 under KOMA (measured on the
-- pixels, 2026-09-27). It is taken back with \vspace rather than \vskip,
-- which ends on a skip of nothing, so a heading after the figure still
-- adds its own skip whole, as it did before.
local function figure_on_paper(el)
  if not quarto.doc.is_format("latex") or el.identifier:match("^fig%-") then
    return nil
  end
  el.attributes["quarto-caption-env"] = "caption*"
  local own = {}
  for key in pairs(el.attributes) do own[key] = true end
  el:walk({
    Image = function(img)
      for key in pairs(img.attributes) do own[key] = true end
    end,
  })
  if not own["fig-pos"] then el.attributes["fig-pos"] = "H" end
  -- Where it ends up: the figure's own word, or its picture's, except that
  -- Quarto holds a figure with no label in place whatever its picture asks.
  local pos = el.attributes["fig-pos"]
  if not pos and el.identifier == "" then pos = "H" end
  if not pos then
    el:walk({
      Image = function(img) pos = pos or img.attributes["fig-pos"] end,
    })
  end
  if pos ~= "H" then return el end
  return { el, pandoc.RawBlock("latex", "\\vspace{-\\intextsep}") }
end

local function sixth_heading(el)
  if el.level ~= 6 or not quarto.doc.is_format("latex") then return nil end
  if look and look.heads and look.heads[6] then return nil end
  local inlines = pandoc.Inlines({ pandoc.RawInline("latex", "\\mdmheadsix{") })
  inlines:extend(el.content)
  local label = el.identifier:match("^[%w%-_.:]+$") and ("\\label{" .. el.identifier .. "}") or ""
  inlines:insert(pandoc.RawInline("latex", "}" .. label))
  return pandoc.Plain(inlines)
end

-- A cell of a table written as a list (`| - [ ] Tune the A string |`), set
-- as the editor draws it (cellItems in vscode-mdm/media/main.js). This is
-- MDM's reading and not Markdown's, taken on the owner's word of 2026-10-02:
-- a cell of a pipe table holds one line of inline text, and Pandoc prints
-- `- [ ] task` in it as the characters it is. A line of the cell starts at
-- its head and past every `<br>` in it. One that opens on a bullet (`-`,
-- `+`, `*`) and a space is an item and gets the bullet a list has, and a
-- box after the bullet or after a number (`[ ]`, `[x]`) and a space is a
-- task and gets the box a task has in place of the marker: on the page the
-- input Pandoc writes for one, which mdm-look.css draws as the editor's
-- box, and on paper Pandoc's $\square$ and $\boxtimes$. A number with no box
-- stays the text it is.
--
-- Pandoc's tokens keep neither a backslash nor the width of a space, so
-- `\- word` comes here as a bullet where the editor draws the text, and
-- `[  ]` with two spaces as a box where the editor draws the text.
--
-- On paper a `<br>` in a cell is the line break the editor and the page
-- draw. Pandoc's LaTeX writer leaves raw HTML out, so `first<br>second`
-- came out as "firstsecond", and two tasks in a cell would have stood on
-- one line (measured 2026-10-02); a LineBreak in a cell of a table with no
-- widths it sets as a \vtop of one \hbox a line.
local function cell_break(el)
  return el.t == "LineBreak"
    or (el.t == "RawInline" and el.format == "html" and el.text:lower():match("^<br%s*/?>$") ~= nil)
end

-- The item a line of a cell opens with, read from inlines[i]: the index past
-- its marker, its box and the spaces before them, and whether the box is
-- ticked (nil for a bullet); nil when the line is no item.
local function cell_item(inlines, i)
  local function is(el, t, text)
    return el ~= nil and el.t == t and (text == nil or el.text == text)
  end
  while is(inlines[i], "Space") do i = i + 1 end
  local mark = inlines[i]
  if not (is(mark, "Str") and is(inlines[i + 1], "Space")) then return nil end
  local bullet = mark.text == "-" or mark.text == "+" or mark.text == "*"
  if not bullet and not (mark.text:match("^%d+[.)]$") and #mark.text <= 10) then return nil end
  local k = i + 2
  local a, b, c, d = inlines[k], inlines[k + 1], inlines[k + 2], inlines[k + 3]
  if is(a, "Str") and (a.text == "[x]" or a.text == "[X]") and is(b, "Space") then
    return k + 2, true
  end
  if is(a, "Str", "[") and is(b, "Space") and is(c, "Str", "]") and is(d, "Space") then
    return k + 4, false
  end
  if bullet then return k, nil end
  return nil
end

local function cell_lines(inlines)
  local latex = quarto.doc.is_format("latex")
  local out = pandoc.Inlines({})
  local head = true
  local i = 1
  while i <= #inlines do
    local past, ticked
    if head then past, ticked = cell_item(inlines, i) end
    head = false
    if past and ticked == nil then
      out:insert(latex and pandoc.RawInline("latex", "\\textbullet{}")
        or pandoc.Span({ pandoc.Str("•") }, { class = "mdm-bullet" }))
      out:insert(pandoc.Space())
      i = past
    elseif past then
      out:insert(latex
        and pandoc.RawInline("latex", (ticked and "$\\boxtimes$" or "$\\square$") .. "\\hspace{0.5em}")
        or pandoc.RawInline("html", '<input type="checkbox" class="mdm-task"' .. (ticked and ' checked=""' or "") .. " />"))
      i = past
    else
      local el = inlines[i]
      if cell_break(el) then
        head = true
        if latex then el = pandoc.LineBreak() end
      end
      out:insert(el)
      i = i + 1
    end
  end
  return out
end

local function table_lists(el)
  if not quarto.doc.is_format("html") and not quarto.doc.is_format("latex") then
    return nil
  end
  local function rows(list)
    for _, row in ipairs(list) do
      for _, cell in ipairs(row.cells) do
        for _, block in ipairs(cell.contents) do
          if block.t == "Plain" or block.t == "Para" then block.content = cell_lines(block.content) end
        end
      end
    end
  end
  rows(el.head.rows)
  for _, body in ipairs(el.bodies) do
    rows(body.head)
    rows(body.body)
  end
  rows(el.foot.rows)
  return el
end

-- ---------- The side a table's caption is written on ----------
--
-- The editor draws a table's caption where it is written, under the table
-- when it comes after it and over it when it comes before (the owner,
-- 2026-11-20; tableTops in vscode-mdm/media/main.js), and the page sets it
-- there too. Pandoc keeps no trace of the side, the caption being the
-- table's whichever paragraph it came from, so it is read here off the
-- source, as header_meta reads the header, by the rules the editor reads it
-- by: a table's caption is the paragraph before it that opens with `:` (no
-- punctuation after it) or `Table:`, else such a paragraph after it, with a
-- blank line between or none, and a paragraph the table before took is no
-- caption of the next. A div that is a table (`::: {#tbl-x}`) holding one
-- table and nothing else but a caption is captioned by that table's own
-- caption, on its side, or by the div's last paragraph, under it; one that
-- holds more is captioned by its last paragraph, under its tables, which
-- the editor draws where it is written; one with no caption has its number
-- over the table. A labelled table is a float to Quarto and is told its
-- side by `tbl-cap-location` on the float, which Quarto reads before the
-- header's (cap_location); one with no label carries the class
-- `mdm-caption-below` when its caption goes under it, which mdm-after.lua
-- reads as it takes the caption out of the table (both measured on 1.11.9,
-- 2026-11-21). A table this reading does not find keeps Quarto's place,
-- over it; a header's `tbl-cap-location` no longer moves the ones it finds,
-- as the editor follows none. On paper a table with no label keeps its
-- caption over it, where Pandoc's longtable sets it.

-- A line with the marks of the quotes and the indent of the lists it stands
-- in taken off, and the marker of an item it opens.
local function line_body(line)
  local s = line
  while true do
    local t = s:gsub("^[ \t]*>[ \t]?", "", 1)
    if t == s then break end
    s = t
  end
  s = s:gsub("^[ \t]+", "")
  s = s:gsub("^[-*+][ \t]+", "", 1)
  s = s:gsub("^%d+[.)][ \t]+", "", 1)
  return s
end

-- The row under a pipe table's head: cells of dashes with a colon at
-- either end, between pipes.
local function is_rule(s)
  local t = s:gsub("%s", "")
  if not t:find("-", 1, true) then return false end
  t = t:gsub("^|", "")
  t = t:gsub("|$", "")
  for cell in (t .. "|"):gmatch("([^|]*)|") do
    if not cell:match("^:?%-+:?$") then return false end
  end
  return true
end

-- What a caption says after its mark, or nil for a line that is none:
-- Pandoc's tableCaption, `:` with no punctuation after it, or `Table:`.
local function caption_words(s)
  local rest = s:match("^[Tt]able:(.*)$")
  if rest then return rest end
  if s:sub(1, 1) == ":" then
    local after = s:sub(2, 2)
    if after == "" or not after:match("%p") then return s:sub(2) end
  end
  return nil
end

-- The label of the braces a caption ends on, where they open with an
-- identifier, the last of them, and it is a table's.
local function caption_label(words)
  local braces = words:match("(%b{})%s*$")
  if not braces or not braces:match("^{%s*#") then return nil end
  local id = nil
  for x in braces:gmatch("#([^%s}#.]+)") do id = x end
  return id and id:match("^tbl%-") and id or nil
end

-- A caption as plain words, the braces it ends on left off, to know a
-- table with no label by.
local function plain_words(text)
  text = text:gsub("%s*%b{}%s*$", "")
  text = text:gsub("%s+", " ")
  text = text:gsub("^ ", "")
  text = text:gsub(" $", "")
  return text
end
local function markdown_words(md)
  local ok, doc = pcall(pandoc.read, md, "markdown")
  return plain_words(ok and pandoc.utils.stringify(doc.blocks) or md)
end

local SIDES = nil
local function caption_sides()
  if SIDES then return SIDES end
  SIDES = { labels = {}, plain = {}, figures = {} }
  local file = quarto.doc.input_file
  local f = file and io.open(file, "r")
  if not f then return SIDES end
  local text = (f:read("a") or ""):gsub("\r\n", "\n")
  f:close()
  local lines = {}
  for l in (text .. "\n"):gmatch("([^\n]*)\n") do lines[#lines + 1] = l end
  local n = #lines
  local first = 1
  if lines[1] and lines[1]:match("^%-%-%-%s*$") then
    for k = 2, n do
      if lines[k]:match("^%-%-%-%s*$") or lines[k]:match("^%.%.%.%s*$") then
        first = k + 1
        break
      end
    end
  end
  -- What each line is: blank, code (a fenced block with its fences), a
  -- fence of a div, a row of a table, or text.
  local body, kind = {}, {}
  local fence = nil
  for k = first, n do
    local b = line_body(lines[k])
    body[k] = b
    if fence then
      kind[k] = "code"
      local close = b:match("^([`~]+)%s*$")
      if close and close:sub(1, 1) == fence:sub(1, 1) and #close >= #fence then fence = nil end
    elseif b:match("^```") or b:match("^~~~") then
      fence = b:match("^([`~]+)")
      kind[k] = "code"
    elseif b:match("^%s*$") then
      kind[k] = "blank"
    elseif b:match("^:::") then
      kind[k] = "div"
    else
      kind[k] = "text"
    end
  end
  local tables = {}
  local k = first
  while k <= n do
    if kind[k] == "text" and body[k]:find("|", 1, true) and k < n and kind[k + 1] == "text" and is_rule(body[k + 1]) then
      local j = k + 2
      while j <= n and kind[j] == "text" and body[j]:find("|", 1, true) do j = j + 1 end
      for r = k, j - 1 do kind[r] = "row" end
      tables[#tables + 1] = { from = k, to = j - 1 }
      k = j
    else
      k = k + 1
    end
  end
  local function para_from(j)
    while j - 1 >= first and kind[j - 1] == "text" do j = j - 1 end
    return j
  end
  local function para_to(j)
    while j + 1 <= n and kind[j + 1] == "text" do j = j + 1 end
    return j
  end
  local function words_of(from, to)
    local parts = {}
    for j = from, to do parts[#parts + 1] = body[j] end
    return caption_words(table.concat(parts, "\n"))
  end
  local taken = {}
  for _, t in ipairs(tables) do
    local j = t.from - 1
    while j >= first and kind[j] == "blank" do j = j - 1 end
    if j >= first and kind[j] == "text" then
      local from = para_from(j)
      if not taken[from] and caption_words(body[from]) then
        t.caption = { from = from, to = j, side = "top" }
      end
    end
    if not t.caption then
      j = t.to + 1
      while j <= n and kind[j] == "blank" do j = j + 1 end
      if j <= n and kind[j] == "text" and caption_words(body[j]) then
        t.caption = { from = j, to = para_to(j), side = "bottom" }
      end
    end
    if t.caption then
      taken[t.caption.from] = true
      local words = words_of(t.caption.from, t.caption.to)
      local label = caption_label(words)
      t.caption.label = label
      if label then
        SIDES.labels[label] = t.caption.side
      else
        SIDES.plain[#SIDES.plain + 1] = { words = markdown_words(words), side = t.caption.side }
      end
    end
  end
  -- The divs that are figures (`::: {#fig-x}`): captioned by their last
  -- paragraph, which the editor draws where it is written, under what the
  -- div holds; told so, a header's `fig-cap-location: top` does not lift
  -- it on the page alone (table_side_float).
  for k = first, n do
    local label = kind[k] == "div" and body[k]:match("^:::+%s*{%s*#(fig%-[^%s}#.]+)")
    if label then SIDES.figures[label] = "bottom" end
  end
  -- The divs that are tables: the side of what captions each.
  for open = first, n do
    local label = kind[open] == "div" and body[open]:match("^:::+%s*{%s*#(tbl%-[^%s}#.]+)")
    if label then
      local depth, close = 0, nil
      for j = open, n do
        if kind[j] == "div" then
          if body[j]:match("^:::+%s*$") then
            depth = depth - 1
            if depth == 0 then
              close = j
              break
            end
          else
            depth = depth + 1
          end
        end
      end
      if close then
        local inside = {}
        for _, t in ipairs(tables) do
          if t.from > open and t.to < close then inside[#inside + 1] = t end
        end
        local last = close - 1
        while last > open and kind[last] == "blank" do last = last - 1 end
        local para = nil
        if kind[last] == "text" then
          local from = para_from(last)
          if from > open + 1 or #inside > 0 then
            if not caption_words(body[from]) then para = from end
          end
        end
        local own = #inside == 1 and inside[1].caption or nil
        local side = "top"
        if para then
          side = "bottom"
        elseif #inside == 1 and own and not own.label then
          side = own.side
        end
        SIDES.labels[label] = side
      end
    end
  end
  return SIDES
end

-- ---------- Where a table stands ----------
--
-- Across the column, by MDM's `tbl-align`, which Quarto has no word for
-- (1.11.9 aligns no table, measured 2026-11-21) and which reads as Quarto
-- reads `fig-align`: a table's own, in the braces its caption ends on,
-- labelled (`{#tbl-x tbl-align="left"}`) or not (`{tbl-align="left"}`), or
-- on a div around it (`::: {#tbl-x tbl-align=left}`, `::: {tbl-align=left}`
-- for a table with no caption), else the header's (look.table_align), else
-- the middle; `default` is no word of its own, and a word Quarto would not
-- know for a figure is the middle (tableAlign in mdm-crossref.js, which the
-- editor reads it by). The caption stands as its table does. A word of the
-- table's or its div's is a class (`mdm-table-left`), which mdm-look.css
-- reads into the margins of what is inside and the side of the caption; the
-- header's is the same three properties on the root (look_css).
--
-- Quarto takes the word of a labelled table onto its float with the rest of
-- the braces, and the word of a div onto the div; the braces of a caption
-- with no label it reads for their classes alone and prints the rest
-- (`Plain {tbl-align='left'}`, measured on 1.11.9), so the word is taken
-- out of them here, before Quarto reads them. On paper nothing moves yet: a
-- longtable takes its place in an argument of its own that the writer
-- leaves empty (tests/README.md, Pending).
local function table_place(word)
  if word == nil then return nil end
  word = pandoc.utils.stringify(word)
  if word == "" or word == "default" then return nil end
  if word == "left" or word == "center" or word == "right" then return word end
  return "center"
end

-- An inline as the text it was written as, straight quotes and all.
local function written_text(inline)
  if inline.t == "Str" then return inline.text end
  if inline.t == "Space" or inline.t == "SoftBreak" then return " " end
  if inline.t == "Quoted" then
    local q = inline.quotetype == "SingleQuote" and "'" or '"'
    local inner = {}
    for _, i in ipairs(inline.content) do inner[#inner + 1] = written_text(i) end
    return q .. table.concat(inner) .. q
  end
  return pandoc.utils.stringify(inline)
end

-- The word in the braces a caption with no label ends on, taken out of
-- them, and the braces with it when nothing else is left in them.
local function caption_place(el)
  if not el.caption or #el.caption.long == 0 then return nil end
  local block = el.caption.long[#el.caption.long]
  if block.t ~= "Plain" and block.t ~= "Para" then return nil end
  local inlines = block.content
  local text, from = "", nil
  for i = #inlines, 1, -1 do
    text = written_text(inlines[i]) .. text
    if inlines[i].t == "Str" and inlines[i].text:find("{", 1, true) then
      from = i
      break
    end
  end
  if not from then return nil end
  local head, inside = text:match("^([^{]*){(.*)}%s*$")
  if not inside then return nil end
  local key = "tbl%-align%s*=%s*[\"']?([%w]*)[\"']?"
  local word = inside:match(key)
  if not word then return nil end
  local rest = inside:gsub(key, ""):gsub("^%s+", ""):gsub("%s+$", "")
  local out = pandoc.List()
  for i = 1, from - 1 do out:insert(inlines[i]) end
  if head ~= "" then out:insert(pandoc.Str(head)) end
  if rest ~= "" then
    out:insert(pandoc.Str("{" .. rest .. "}"))
  else
    while #out > 0 and (out[#out].t == "Space" or out[#out].t == "SoftBreak") do out:remove() end
  end
  block.content = out
  return table_place(word) or "default"
end

-- A labelled table, Quarto's float: its caption on the side it is written,
-- and the table where its braces or its div stand it. And a div that is a
-- figure: its caption under it, where it is written.
local function table_side_float(float)
  if float.type == "Figure" and float.identifier and caption_sides().figures[float.identifier] then
    float.attributes["fig-cap-location"] = "bottom"
    return float
  end
  if float.type ~= "Table" then return nil end
  local changed = false
  local side = float.identifier and caption_sides().labels[float.identifier]
  if side then
    float.attributes["tbl-cap-location"] = side
    changed = true
  end
  local place = table_place(float.attributes["tbl-align"])
  if place then
    if not float.classes then float.classes = pandoc.List() end
    table.insert(float.classes, "mdm-table-" .. place)
    changed = true
  end
  return changed and float or nil
end

-- A div that stands the tables in it (`::: {tbl-align=left}`).
local function table_place_div(div)
  local place = table_place(div.attributes["tbl-align"])
  if not place then return nil end
  div.classes:insert("mdm-table-" .. place)
  return div
end

-- A table with no label whose caption is written under it, known by its
-- words, each caption of the source taken once and in its order.
local function table_side(el)
  if not el.caption or #el.caption.long == 0 then return false end
  local words = plain_words(pandoc.utils.stringify(el.caption.long))
  for _, entry in ipairs(caption_sides().plain) do
    if not entry.used and entry.words == words then
      entry.used = true
      if entry.side == "bottom" then
        el.classes:insert("mdm-caption-below")
        return true
      end
      return false
    end
  end
  return false
end

-- A table: the lists in its cells, and the side of a caption with no label
-- and the place its braces ask.
local function table_element(el)
  local sided = table_side(el)
  local place = caption_place(el)
  if place and place ~= "default" then el.classes:insert("mdm-table-" .. place) end
  return table_lists(el) or ((sided or place) and el) or nil
end

-- ---------- The music's characters ----------
--
-- The notes, rests and accidentals Unicode has a character for, which the
-- editor's symbol panel writes into the text (SYMBOLS in media/main.js), are
-- in no face the prose is set in, and a page that left them to the reader's
-- computer drew them with whatever it had: on a Mac nothing at all for the
-- notes and the rests, since macOS has no face with them (measured on
-- 2026-11-20). They come from a family of their own, "MDM Music", named first
-- in both stacks of the prose (mdm-look.css for the sans, look_css for the
-- roman) and drawn from Noto Music and from KaTeX's roman by unicode-range;
-- vscode-mdm/media/style.css says why those two.
--
-- The faces travel only with a page that holds one of the characters, as the
-- roman travels only with a page set in it: a self-contained export takes
-- every dependency inside the file, and Noto Music is 124 KB. Every Str of
-- the document is read, the metadata's too (doc:walk reaches the title of the
-- YAML header, measured on Pandoc 3.10), and code is not: neither stack of
-- the code face names the family. The patterns are the UTF-8 of U+1D100 to
-- U+1D1FF (F0 9D 84 80 to F0 9D 87 BF) and of U+2669 to U+266F (E2 99 A9 to
-- E2 99 AF).
--
-- The sheet is the face's: a page in the roman takes the one that carries the
-- size the editor draws them at beside it (mdm-music-roman.css says how it was
-- measured), any other the one that draws them as they come.
--
-- The typeset PDF does not draw them yet: LuaLaTeX leaves each one out with
-- no more than a "Missing character" in its log (bin/mdm, 2026-09-23). The
-- TrueType file is the one it could load (luaotfload reads no woff2), and
-- doing so is the next step, written under Pending in tests/README.md.
local MUSIC_CHARS = { "\240\157[\132-\135]", "\226\153[\169-\175]" }

local function has_music(text)
  for _, p in ipairs(MUSIC_CHARS) do
    if text:find(p) then return true end
  end
  return false
end

local function music_face(doc)
  if not quarto.doc.is_format("html") then return nil end
  local found = false
  doc:walk({
    Str = function(s)
      if not found and has_music(s.text) then found = true end
    end,
  })
  if not found then return nil end
  local roman = look and look.text_font == "roman"
  quarto.doc.add_html_dependency({
    name = "mdm-music",
    version = "2.004",
    stylesheets = { roman and "resources/music/mdm-music-roman.css" or "resources/music/mdm-music.css" },
    resources = {
      { name = "fonts/NotoMusic-Regular.ttf", path = "resources/music/NotoMusic-Regular.ttf" },
      { name = "fonts/KaTeX_Main-Regular.woff2", path = "resources/katex/fonts/KaTeX_Main-Regular.woff2" },
    },
  })
  return nil
end

-- Meta has to run before the CodeBlocks, since it settles the abcm2ps path,
-- and before the headings, since it settles which command each level of them
-- is written as (look.heads), which title_sections reads too. The equations
-- are numbered next, before Math writes any formula out and the maths pass
-- sets them on paper. Within the last table the Pandoc function runs after
-- the element ones. The music's faces are settled after Meta, which reads the
-- face the page is set in (look.text_font).
return {
  { Meta = Meta },
  { Pandoc = music_face },
  { Pandoc = equations },
  { Pandoc = title_sections },
  { CodeBlock = CodeBlock, Header = sixth_heading, HorizontalRule = horizontal_rule,
    Figure = figure_on_paper, Image = Image, Math = Math, Table = table_element,
    FloatRefTarget = table_side_float, Div = table_place_div, Pandoc = document },
}
