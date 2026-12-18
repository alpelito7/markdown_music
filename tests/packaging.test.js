// Tests for what the published package carries and claims: the licence of
// the project, the notices of the work it vendors, and the copies that have
// to stay identical between the repository and the extension directory.
// These are the ones that cannot be caught by using the editor: nothing here
// changes what it does, only what may lawfully be handed to someone else, and
// what the README shown on the Marketplace page points at.
// Run with: node --test tests/packaging.test.js

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const ROOT = path.join(__dirname, "..");
const EXT = path.join(ROOT, "vscode-mdm");
const read = (...p) => fs.readFileSync(path.join(...p), "utf8");

test("the extension carries the same licence as the repository", () => {
  // vsce looks for a LICENSE in the package root, so the file has to exist
  // twice; a copy that drifts would put two licences on one piece of work.
  const root = read(ROOT, "LICENSE");
  assert.equal(read(EXT, "LICENSE"), root, "the two LICENSE copies drifted apart");
  assert.match(root, /^MIT License/);
  assert.match(root, /Copyright \(c\) \d{4}/);
  // The manifest says MIT; if the file ever says otherwise the two disagree
  // in public, on the Marketplace page.
  const manifest = JSON.parse(read(EXT, "package.json"));
  assert.equal(manifest.license, "MIT");
});

test("every package inside the bundle is credited in both notices", () => {
  // The bundle is rebuilt with `npm run vendor`, which rewrites VERSIONS.json.
  // A new dependency that arrives that way is one nobody has credited yet.
  const versions = JSON.parse(read(EXT, "media", "vendor", "cm6", "VERSIONS.json"));
  const names = Object.keys(versions);
  assert.ok(names.length > 20, "VERSIONS.json looks empty");
  for (const file of [
    path.join(ROOT, "THIRD-PARTY-NOTICES.md"),
    path.join(EXT, "THIRD-PARTY-NOTICES.md"),
  ]) {
    const notices = fs.readFileSync(file, "utf8");
    for (const name of names) {
      if (name === "katex") {
        assert.ok(notices.includes("KaTeX " + versions[name]), "KaTeX is not credited in " + file);
        continue;
      }
      assert.ok(
        notices.includes(name + " " + versions[name]),
        name + " " + versions[name] + " is in the bundle but not in " + path.basename(file)
      );
    }
  }
});

test("the notices name a licence for everything the extension ships", () => {
  const notices = read(EXT, "THIRD-PARTY-NOTICES.md");
  // abcjs, CodeMirror and KaTeX are MIT and the text is reproduced once.
  assert.match(notices, /abcjs 6\.7\.0/);
  assert.match(notices, /Paul\s+Rosen/);
  assert.match(notices, /Marijn\s+Haverbeke/);
  assert.match(notices, /Khan\s+Academy/);
  assert.match(notices, /Permission is hereby granted, free of charge/);
  // The soundfont is the one piece that is not MIT: share-alike, so the
  // attribution is an obligation and not a courtesy.
  assert.match(notices, /Musyng Kite/);
  assert.match(notices, /Attribution-ShareAlike\s+3\.0/);
  assert.match(notices, /creativecommons\.org\/licenses\/by-sa\/3\.0/);
  // Latin Modern is neither MIT nor shared alike: the licence asks that a
  // derived work say what it changed and where the whole Work can be had, and
  // four faces out of a distribution of a thousand files is already a derived
  // work by its own clause 2. Both halves are pinned here, and so is the copy
  // of the licence text the package carries.
  assert.match(notices, /Latin\s+Modern\s+Roman/);
  assert.match(notices, /Jackowski/);
  assert.match(notices, /GUST\s+Font\s+License/);
  assert.match(notices, /LaTeX\s+Project\s+Public\s+License\s+1\.3c/);
  assert.match(notices, /ctan\.org\/pkg\/lm/);
  assert.ok(
    fs.existsSync(path.join(EXT, "licenses", "GUST-FONT-LICENSE.txt")),
    "the extension ships the faces without the licence they came under"
  );
  // Noto Music is under the SIL Open Font License, which asks that the
  // licence travel with the font, and names no Reserved Font Name, so the
  // file may be carried as it is under its own name.
  for (const file of [path.join(ROOT, "THIRD-PARTY-NOTICES.md"), path.join(EXT, "THIRD-PARTY-NOTICES.md")]) {
    const text = fs.readFileSync(file, "utf8");
    assert.match(text, /Noto\s+Music\s+2\.004/, "Noto Music is not credited in " + file);
    assert.match(text, /SIL\s+Open\s+Font\s+License\s+1\.1/, "Noto Music's licence is not named in " + file);
    assert.match(text, /aeb2998c380f5807cda77e1d94e4ac596429cb74d4fffb8da279d4f3144c0eae/, "the file's hash is not in " + file);
  }
  for (const dir of [ROOT, EXT]) {
    assert.match(read(dir, "licenses", "SIL-OPEN-FONT-LICENSE.txt"), /SIL OPEN FONT LICENSE Version 1\.1/, "the OFL does not travel in " + dir);
  }
  // The file credited is the one carried, in the three places it is.
  for (const p of [["vscode-mdm", "media", "fonts"], ["_extensions", "mdm", "resources", "music"], ["vscode-mdm", "render", "mdm", "resources", "music"]]) {
    const bytes = fs.readFileSync(path.join(ROOT, ...p, "NotoMusic-Regular.ttf"));
    assert.equal(
      crypto.createHash("sha256").update(bytes).digest("hex"),
      "aeb2998c380f5807cda77e1d94e4ac596429cb74d4fffb8da279d4f3144c0eae",
      p.join("/") + " carries another Noto Music than the one credited"
    );
  }
  // And the tools the export asks of the machine are named as not shipped.
  assert.match(notices, /Lesser\s+General\s+Public\s+License/);
  assert.ok(
    !fs.existsSync(path.join(EXT, "tools", "bin", "abcm2ps")),
    "abcm2ps is inside the extension: the notices say it is not"
  );
});

test("the notices cover a local abcm2ps build when one is present", () => {
  // The binary is not tracked (LGPL object code stays out of the repo), but
  // a local build may sit in tools/bin/ for the render tests; while one is
  // there, the notices naming it have to hold.
  const notices = read(ROOT, "THIRD-PARTY-NOTICES.md");
  const binary = path.join(ROOT, "tools", "bin", "abcm2ps");
  if (!fs.existsSync(binary)) return; // no local build: nothing to cover
  assert.match(notices, /abcm2ps 8\.14\.15/);
  assert.match(notices, /Jean-Francois\s+Moine/);
  assert.match(notices, /Lesser\s+General\s+Public\s+License/);
  // The LGPL is only met if the text travels with the binary, and the LGPL
  // leans on the GPL text for most of its terms.
  assert.match(notices, /licenses\/LGPL-3\.0\.txt/);
  assert.match(read(ROOT, "licenses", "LGPL-3.0.txt"), /GNU LESSER GENERAL PUBLIC LICENSE/);
  assert.match(read(ROOT, "licenses", "GPL-3.0.txt"), /GNU GENERAL PUBLIC LICENSE/);
  // And the corresponding source has to be findable.
  assert.match(notices, /github\.com\/lewdlime\/abcm2ps/);
});

test("the soundfont's own note agrees with the notices", () => {
  // The note beside the files is what a reader finds first; if it and the
  // notices ever say different licences, one of them is wrong.
  const note = read(EXT, "media", "vendor", "soundfont", "README.md");
  assert.match(note, /Attribution\s+Share-Alike\s+3\.0/);
  assert.match(note, /gleitz\/midi-js-soundfonts/);
  assert.match(note, /unmodified/);
});

// The README ships in the package and is what the Marketplace page shows, and
// every picture in it is fetched by its address on GitHub: vscode-mdm/docs/
// stays out of the package (.vscodeignore) and the page reads the files from
// main. A name that folder does not have is a broken picture on the
// extension's page, seen only after a release. Each needs its alt text too:
// one is an animation and the other a picture of code.
const DOCS_URL = "https://raw.githubusercontent.com/alpelito7/markdown_music/main/vscode-mdm/docs/";

function readmePictures() {
  const md = read(EXT, "README.md");
  const pics = [];
  for (const m of md.matchAll(/!\[([^\]]*)\]\(([^)\s]+)\)/g)) pics.push({ alt: m[1], src: m[2] });
  for (const m of md.matchAll(/<(?:img|video)\b[^>]*>/g)) {
    const at = (name) => (m[0].match(new RegExp(`\\b${name}="([^"]*)"`)) || [])[1] || "";
    pics.push({ alt: at("alt") || at("title"), src: at("src") });
  }
  return pics;
}

test("every picture the README shows is in its docs folder, with alt text", () => {
  const pics = readmePictures();
  const names = pics.map((p) => p.src.slice(DOCS_URL.length));
  for (const p of pics) {
    assert.ok(p.src.startsWith(DOCS_URL), `a picture not fetched from the docs folder on main: ${p.src}`);
    const name = p.src.slice(DOCS_URL.length);
    assert.ok(fs.existsSync(path.join(EXT, "docs", name)), `the README shows docs/${name}, which is not there`);
    assert.ok(p.alt.trim().length >= 40, `docs/${name} has no alt text to speak of`);
  }
  // The score block is a picture of the editor (tools/demo-clips/abc-card.js)
  // so that its ABC reads in the extension's colours; the Marketplace would
  // set a fenced block in its own.
  assert.ok(names.includes("abc-card.png"), "the README no longer shows the score block in the editor's colours");
});

// The docs folder is where the Marketplace page fetches the README's pictures
// from, so a picture in it that the README no longer names is a file nothing
// reads. Two screenshots and the documents they were taken from stayed there
// after the tour clip replaced them. The notes in Markdown are the folder's
// own; anything else has to be named by the README, as a source or a poster.
test("the docs folder holds nothing the README does not show", () => {
  const md = read(EXT, "README.md");
  const shown = new Set();
  for (const m of md.matchAll(new RegExp(DOCS_URL.replace(/[.]/g, "\\.") + '([^)"\\s]+)', "g"))) shown.add(m[1]);
  const loose = fs.readdirSync(path.join(EXT, "docs")).filter((f) => !f.endsWith(".md") && !shown.has(f));
  assert.deepEqual(loose, [], "files in vscode-mdm/docs/ that the README does not show");
});

// A clip goes into the README as a GIF, on the line after its
// <!-- clip: id --> marker (tools/demo-clips/apply.js writes it). A <video>
// would be lighter, but the Marketplace page strips muted from it, and Chrome
// then shows a reader who arrives from outside the poster and nothing else.
test("every clip the README marks is shown as its GIF", () => {
  const lines = read(EXT, "README.md").split("\n");
  const base = DOCS_URL.replace(/[.]/g, "\\.");
  let marks = 0;
  lines.forEach((line, i) => {
    const m = line.match(/^<!-- clip: ([a-z0-9-]+) -->\s*$/);
    if (!m) return;
    marks++;
    const next = lines[i + 1] || "";
    assert.match(next, new RegExp(`^!\\[[^\\]]+\\]\\(${base}clip-${m[1]}\\.gif\\)\\s*$`), `clip ${m[1]} is not followed by its GIF: ${next.slice(0, 80)}`);
  });
  assert.ok(marks > 0, "the README marks no clip");
});

// ABC in the README is shown in the extension's colours, and a code block on
// the Marketplace page is drawn by the page's own stylesheet: the ABC is the
// picture above and nothing else. A header line of a tune at the start of a
// line (X:, T:, M:, L:, Q:, K:) is ABC written as plain code.
test("the README writes no ABC as plain code", () => {
  const lines = read(EXT, "README.md").split("\n");
  const plain = lines.filter((l) => /^\s*[XTMLQK]:\S/.test(l));
  assert.deepEqual(plain, [], "ABC written as plain code in the README");
});


// Where the two clips stand, as the owner placed them (2026-09-28): the tour
// under the introduction, and the Markdown one at the head of "Writing
// Markdown", after "Writing a score", as the picture of what that section
// says. The section's text was halved round it the same day, from 377 words to
// 139, and held under 188. Under that cap it grew back to 184 in a week, a
// clause for each feature and a key for each clause, and the owner had it
// halved again (2026-10-05), to 90: the keys worth a line there are a few,
// and a tooltip names the rest. The cap is half of what it had grown to, so
// a sentence added is a sentence taken out: a README that grows a sentence
// per feature is what the owner has asked three times to be undone.
function readmeSection(md, heading) {
  const from = md.indexOf(`\n## ${heading}\n`);
  if (from < 0) return null;
  const next = md.indexOf("\n## ", from + 1);
  return { from, to: next < 0 ? md.length : next, text: md.slice(from, next < 0 ? md.length : next) };
}

test("the README shows the tour first and the Markdown clip under Writing Markdown", () => {
  const md = read(EXT, "README.md");
  const ids = [...md.matchAll(/^<!-- clip: ([a-z0-9-]+) -->[ \t]*$/gm)].map((m) => m[1]);
  assert.deepEqual(ids, ["tour", "markdown", "score-navigation"], "the README's clips are not the tour, the Markdown one and the score mode's, in that order");
  const score = readmeSection(md, "Writing a score");
  const markdown = readmeSection(md, "Writing Markdown");
  assert.ok(score && markdown && score.from < markdown.from, "Writing Markdown no longer follows Writing a score");
  assert.ok(md.indexOf("<!-- clip: tour -->") < score.from, "the tour is not above Writing a score");
  const clip = md.indexOf("<!-- clip: markdown -->");
  assert.ok(clip > markdown.from && clip < markdown.to, "the Markdown clip is not in Writing Markdown");
  // At the head of the section: nothing but the heading before it.
  const before = md.slice(markdown.from, clip).replace(/^\s*## Writing Markdown\s*/, "");
  assert.equal(before, "", "the Markdown clip is not the first thing under its heading");
});

test("Writing Markdown is kept under half the words it had before its clip", () => {
  const markdown = readmeSection(read(EXT, "README.md"), "Writing Markdown");
  const words = markdown.text
    .split("\n")
    .filter((l) => !/^(## |<!-- |!\[)/.test(l))
    .join(" ")
    .split(/\s+/)
    .filter(Boolean).length;
  assert.ok(words <= 92, `Writing Markdown has ${words} words; it was cut from 377 to 139 on 2026-09-28 and from 184 to 90 on 2026-10-05`);
});

// The two other passages that grew a clause per feature in the same week,
// cut in the same pass (2026-10-05). The line of the YAML button in the list
// of the toolbar (the YAML header row under Page since the bar became words
// over menus) went from 6 words to 93 as the title block was built, and
// Export from 68 to 152 as the printed PDF got its sheet, its contents and
// the keys of its header. They are 49 and 102: what a header is drawn as and
// what the button does with it, and what a PDF needs, what it has and where
// it falls short. The rest is in the README of the repository, which is
// where a reader who wants every key goes. Each cap is the passage and two
// words, as Writing Markdown's is.
test("the YAML button's line and Export are kept at the words they were cut to", () => {
  const md = read(EXT, "README.md");
  const count = (text) => text.split(/\s+/).filter(Boolean).length;
  const yaml = md.split("\n").filter((l) => /^\s*- \*\*YAML header\*\*:/.test(l));
  assert.equal(yaml.length, 1, "the toolbar's list does not have one line for the YAML header row");
  const y = count(yaml[0].replace(/^\s*- /, ""));
  assert.ok(y <= 51, `the YAML button's line has ${y} words; it was cut from 93 to 49 on 2026-10-05`);
  const from = md.indexOf("\n### Export\n");
  assert.ok(from > 0, "the README has no Export under its toolbar");
  const to = md.indexOf("\n## ", from + 1);
  const e = count(md.slice(from, to < 0 ? md.length : to).replace(/^\s*### Export\s*/, ""));
  assert.ok(e <= 104, `Export has ${e} words; it was cut from 152 to 102 on 2026-10-05`);
});

// A clip's alt text is two or three sentences (owner, 2026-09-28): the
// first ones walked through every beat of the take in ten or more, and on
// the page that is a paragraph nobody reads, where the clip already shows it.
test("every clip's alt text in the README is at most three sentences", () => {
  const lines = read(EXT, "README.md").split("\n");
  lines.forEach((line, i) => {
    const m = line.match(/^<!-- clip: ([a-z0-9-]+) -->\s*$/);
    if (!m) return;
    const alt = ((lines[i + 1] || "").match(/^!\[([^\]]*)\]/) || [])[1] || "";
    const sentences = (alt.match(/[.!?](?=\s|$)/g) || []).length;
    assert.ok(sentences >= 1 && sentences <= 3, `clip ${m[1]}'s alt text has ${sentences} sentences`);
  });
});

// The Markdown clip ends as a paper does, asked for on 2026-09-30 to show
// that the editor handles citations: after the picture, an equation numbered
// at the margin and named by its number in the prose, and a citation typed
// on camera that the editor draws from a bibliography beside the document.
// The take needs the whole chain, the header naming the file, the file
// copied beside the copy of the document and the key it types being in it,
// and a break anywhere in it shows only when the clip is shot again, as a
// wait that times out halfway through a take.
test("the Markdown clip ends on a numbered equation and a citation its bibliography holds", () => {
  const RIG = path.join(ROOT, "tools", "demo-clips");
  const clip = require(path.join(RIG, "clips.js")).clips.find((c) => c.id === "markdown");
  const doc = read(RIG, clip.doc);
  const header = (/^---\n([\s\S]*?)\n---\n/.exec(doc) || [])[1] || "";
  const bib = (/^bibliography:[ \t]*(\S+)[ \t]*$/m.exec(header) || [])[1];
  assert.ok(bib, `${clip.doc} names no bibliography in its header`);
  assert.ok((clip.files || []).includes(bib), `the clip does not copy ${bib} beside its document`);
  const key = (/^\[@([\w:.-]+)\]$/.exec(clip.cite || "") || [])[1];
  assert.ok(key, `the clip types no citation: ${clip.cite}`);
  assert.match(read(RIG, bib), new RegExp(`^@\\w+\\{${key},`, "m"), `${bib} has no entry ${key}`);
  // The take ends by opening the file at its entry, so it is on camera, and
  // a note written above the entry is read by everyone who watches the clip.
  assert.match(read(RIG, bib), /^@/, `${bib} opens on something else than its entry, and the clip shows it`);
  assert.ok(!doc.includes(`@${key}`), `${clip.doc} already cites ${key}, which the take types`);
  const body = doc.trimEnd();
  const label = (/\n\$\$[ \t]*\{#(eq-[\w-]+)\}$/.exec(body) || [])[1];
  assert.ok(label, `${clip.doc} does not end on a labelled equation`);
  const picture = body.indexOf("A picture pasted");
  const cited = body.indexOf(`@${label}`);
  assert.ok(picture > 0 && cited > picture, `the equation is not named by @${label} after the picture's paragraph`);
  assert.ok(body.indexOf("$$", picture) > cited, "the equation does not come after the prose that names it");
});

// The tour opens on the top of its document, and since the editor draws the
// header as the page's title block that top is the block: the title, and
// whoever wrote it. The document used to say its title twice, once in the
// header, which the editor did not draw, and once as the heading under it,
// which was what the take opened on; drawn, the two stood one over the other.
// The owner's call (2026-10-05): the title stays in the YAML and the heading
// goes, so the first thing the README shows of the editor is a header drawn.
test("the tour's document opens on the title its header names, and says it once", () => {
  const RIG = path.join(ROOT, "tools", "demo-clips");
  const clip = require(path.join(RIG, "clips.js")).clips.find((c) => c.id === "tour");
  const doc = read(RIG, clip.doc || "demo.mdm");
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(doc);
  assert.ok(m, "the tour's document has no YAML header");
  const title = (/^title:[ \t]*"?(.*?)"?[ \t]*$/m.exec(m[1]) || [])[1];
  assert.ok(title, "the header names no title, so the editor draws no title block");
  const first = m[2].split("\n").find((l) => l.trim());
  assert.ok(!/^#{1,6}\s/.test(first), `the text opens on a heading under the title block: ${first}`);
  const again = m[2].split("\n").filter((l) => /^#{1,6}\s/.test(l) && l.replace(/^#+\s*/, "").trim() === title);
  assert.deepEqual(again, [], "the title is written again as a heading");
});

// The third clip, where the owner asked for it in the README: the take of
// the score mode at the head of a section of its own (2026-10-05), and that
// section after "Writing Markdown", so the clip comes after the Markdown
// one (2026-10-06, "el video de score navigation debe estar en el readme
// despues del de markdown"; it was first put between the two Writing
// sections, with what the README says about scores). Before "The toolbar",
// which is where the README stops showing and starts listing. Under the
// clip, the keys as a table and two sentences round it; held to the words
// it was written with, for the reason "Writing Markdown" is held to its
// own.
test("the README shows the score mode's clip at the head of Score navigation, after Writing Markdown and before The toolbar", () => {
  const md = read(EXT, "README.md");
  const mode = readmeSection(md, "Score navigation");
  const markdown = readmeSection(md, "Writing Markdown");
  const toolbar = readmeSection(md, "The toolbar");
  assert.ok(mode, "the README has no Score navigation section");
  assert.ok(markdown && toolbar && markdown.to === mode.from && mode.to === toolbar.from, "Score navigation does not stand between Writing Markdown and The toolbar");
  assert.ok(md.indexOf("<!-- clip: markdown -->") < md.indexOf("<!-- clip: score-navigation -->"), "the clip of the score mode is not after the Markdown one");
  const clip = md.indexOf("<!-- clip: score-navigation -->");
  assert.ok(clip > mode.from && clip < mode.to, "the clip of the score mode is not in Score navigation");
  const before = md.slice(mode.from, clip).replace(/^\s*## Score navigation\s*/, "");
  assert.equal(before, "", "the clip is not the first thing under its heading");
  // The row's name as the Score menu says it, and where it is, which is
  // what a reader looks for. It was a button at the far end of the bar until
  // the music went under its word (2026-10-13).
  assert.match(mode.text, /\*\*Score navigation\*\*, the first row of the \*\*Score\*\* menu/);
  const words = mode.text
    .split("\n")
    .filter((l) => !/^(## |<!-- |!\[|\|---)/.test(l))
    .join(" ")
    .split(/\s+/)
    .filter((w) => /[A-Za-z0-9]/.test(w)).length;
  assert.ok(words <= 319, `Score navigation has ${words} words; it was written with 230 on 2026-10-05, the keys of its table among them, had 235 once the drag of a line's end was named, 250 with Ctrl+B and Alt+B, a barline and a bar beside a selection (2026-11-08 and 2026-11-22), 277 with the dot and the signs (2026-11-16), 294 with the Mac's keys for the left and the right (2026-11-21), and has 319 since the ties (2026-11-24)`);
});

// The table under the clip names the keys the mode answers to, and is not
// read off the roster as the score panel and the Score menu are, so nothing
// else holds it to them. Ctrl+B and Alt+B put a barline in before the
// cursor's note and after it (the owner's keys of 2026-11-08), and Ctrl with
// Left and Right, which added a bar of rest until that day, is no key of
// the mode's.
test("the README's table of Score navigation names Ctrl+B and Alt+B for a barline, and not Ctrl with Left and Right", () => {
  const mode = readmeSection(read(EXT, "README.md"), "Score navigation");
  assert.ok(mode, "the README has no Score navigation section");
  const rows = mode.text.split("\n").filter((l) => /^\| `/.test(l));
  const bar = rows.filter((l) => /barline/.test(l));
  assert.equal(bar.length, 1, "no one row of the table puts a barline in");
  assert.match(bar[0], /^\| `Ctrl\+B` `Alt\+B` \| Put a barline in /);
  const across = [String.fromCharCode(0x2190), String.fromCharCode(0x2192)].map((arrow) => "`Ctrl+" + arrow + "`");
  assert.deepEqual(rows.filter((l) => across.some((key) => l.indexOf(key) >= 0)), [], "a row names Ctrl with Left or Right");
});

// The dot and the signs, the owner's keys of 2026-11-16: `.`, and Shift
// with Up for a sharp, with Down for a flat and with the two held together
// for a natural, each taken off by the same key again. One row of the
// table, which nothing else holds to the keys (above).
test("the README's table of Score navigation names the dot's key and the signs', and that the same key takes each off", () => {
  const mode = readmeSection(read(EXT, "README.md"), "Score navigation");
  assert.ok(mode, "the README has no Score navigation section");
  const rows = mode.text.split("\n").filter((l) => /^\| `/.test(l));
  const signs = rows.filter((l) => /sharp/.test(l));
  assert.equal(signs.length, 1, "no one row of the table writes a sign");
  const [up, down] = [String.fromCharCode(0x2191), String.fromCharCode(0x2193)];
  assert.ok(signs[0].indexOf("| `.`, `Shift+" + up + "` `" + down + "` |") === 0, "the row does not name `.` and Shift with Up and Down: " + signs[0]);
  assert.match(signs[0], /A dot .*a sharp or a flat .*a natural with both arrows held\. Pressed again, taken off\. \|$/);
});

// The keys of the barline, the owner's asks of 2026-11-08 and 2026-11-22:
// Ctrl+B and Alt+B put a barline in before the cursor's note or after it,
// and with a selection a bar beside it in the parts it is drawn out over.
// And on a Mac, Control for the left and Option for the right (2026-11-21).
test("the README names B with a selection for a bar beside it, in the row of the barline, and the Mac's keys for the left and the right", () => {
  const mode = readmeSection(read(EXT, "README.md"), "Score navigation");
  assert.ok(mode, "the README has no Score navigation section");
  const bar = mode.text.split("\n").filter((l) => /^\| `Ctrl\+B` `Alt\+B` \|/.test(l));
  assert.equal(bar.length, 1);
  assert.match(bar[0], /, or after it\. With a selection, a bar before it or after it, in its parts\. \|$/);
  assert.match(mode.text, /On a Mac, `Control` is the key for the left and `Option` the one for the right\./);
});

// The ties, the owner's keys of 2026-11-22: Ctrl+L and Alt+L, the note
// tied to the one before it or after it, a chord selected tied whole, and
// the same key taking the tie off. One row of the table, under the signs'.
test("the README's table of Score navigation names Ctrl+L and Alt+L for a tie, a chord selected tied whole, and the same key taking it off", () => {
  const mode = readmeSection(read(EXT, "README.md"), "Score navigation");
  assert.ok(mode, "the README has no Score navigation section");
  const rows = mode.text.split("\n").filter((l) => /^\| `/.test(l));
  const ties = rows.filter((l) => /\bTie\b/.test(l));
  assert.equal(ties.length, 1, "no one row of the table ties");
  assert.match(ties[0], /^\| `Ctrl\+L` `Alt\+L` \| Tie the cursor's note to the one before it, or after it; with a chord selected, the whole chord\. Pressed again, taken off\. \|$/);
  assert.equal(rows.indexOf(ties[0]), rows.findIndex((l) => /sharp/.test(l)) + 1, "the row of the ties is not under the signs'");
});

// The takes, as tools/demo-clips/clips.js holds them, whether the README
// shows them or not: the test above reads only the alt texts the README
// carries, and a take is written before the README marks it.
test("every take's alt text is at most three sentences", () => {
  const { clips } = require(path.join(ROOT, "tools", "demo-clips", "clips.js"));
  assert.ok(clips.length >= 3, "clips.js holds fewer takes than the three recorded");
  for (const clip of clips) {
    const sentences = (clip.alt.match(/[.!?](?=\s|$)/g) || []).length;
    assert.ok(sentences >= 1 && sentences <= 3, `the take ${clip.id} has ${sentences} sentences of alt text`);
  }
});

// What the take of the score mode is recorded on, where its document was
// decided and not only written. An organ score, the owner's choice, for the
// three staves the keys that work across parts need: two manuals in a brace
// over a pedal, as organ music is engraved (asked about and kept on
// 2026-11-22). Its one line set to the full measure, or the system grows to
// the right as the take writes in it. Nothing written in it: two bars of
// rests on each staff, since the take begins from nothing and writes every
// note (the owner, 2026-10-06, "empieza el pentagrama desde cero"). Two
// bars, since the take adds the third (2026-11-22; until then four, two of
// them for a copy of the first two to go into).
test("the take of the score mode is recorded on an organ score of two empty bars, adds a third in every part, and fills it", () => {
  const { clips } = require(path.join(ROOT, "tools", "demo-clips", "clips.js"));
  const take = clips.find((c) => c.id === "score-navigation");
  assert.ok(take, "clips.js has no take of the score mode");
  const doc = read(ROOT, "tools", "demo-clips", take.doc);
  const fence = /```\{\.abc[^}]*\}\n([\s\S]*?)\n```/.exec(doc);
  assert.ok(fence, "the take's document has no score");
  const abc = fence[1].split("\n");
  assert.ok(abc.includes("%%score {RH LH} Ped"), "the score is not two manuals in a brace over a pedal");
  assert.ok(abc.includes("%%stretchlast true"), "the score's one line is not set to the full measure");
  assert.deepEqual(abc.filter((l) => /^V:/.test(l)), ["V:RH", "V:LH clef=bass", "V:Ped clef=bass"]);
  const music = abc.filter((l) => /\|/.test(l));
  assert.deepEqual(music, take.before, "the document and the script disagree on the score the take begins on");
  const bars = (line) => line.replace(/\s*\|\]?$/, "").split(" | ");
  for (const part of music) assert.deepEqual(bars(part), ["z4", "z4"], "a staff does not wait as two whole rests: " + part);
  // What the keys write: the two bars in every part, with no rest left
  // among the notes, and the pedal tied over the barline.
  for (const part of [take.right, take.left, take.pedal]) {
    assert.equal(bars(part).length, 2, "the take writes past its second bar: " + part);
    assert.ok(bars(part).every((bar) => !/z/.test(bar)), "the take leaves a rest in what it writes: " + part);
  }
  assert.match(take.pedal, /-\s*\|/, "the pedal is not tied over the barline");
  // A third bar in every part, the same in the two lower ones as their
  // second (the copy), and one of its own written in the right hand.
  assert.deepEqual(take.added.map((l) => l.endsWith("| |]")), [true, true, true], "the bar is not added in every part");
  assert.deepEqual(take.pasted.slice(1).map((l) => /\| (\S+) \| \1 \|\]$/.test(l)), [true, true], "the two lower parts' third bar is not their second");
  // At the end, the right hand's third bar written in, with no rest.
  const third = bars(take.third);
  assert.deepEqual(third.slice(0, 2), bars(take.right), "the right hand's first two bars are not the ones the keys wrote: " + take.third);
  assert.ok(third.length === 3 && !/z/.test(third[2]), "the right hand's third bar is not written in: " + take.third);
  // A frame of its own: the side panel the mode brings up leaves the score
  // too narrow a column in the pane the other takes are recorded in.
  assert.ok(take.settings["window.zoomLevel"] < 2, "the take is framed as the others, where the side panel leaves its bars no room");
  // The side panel on its Keys face, the keys of the mode to read beside
  // the score as they are pressed (the owner, 2026-11-24).
  assert.equal(take.settings["mdm.scorePanelFace"], "keys", "the take does not show the side panel on its Keys face");
});
