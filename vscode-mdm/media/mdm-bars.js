// Moving bars from one line of a score to the next, the way the score mode
// does it (main.js, the score mode). A line of ABC is a system on the page, so
// the text is where the systems are decided: bars go from the head of a line
// to the end of the one above it, or from the end of a line to the head of the
// one below, and the text is rewritten to say so. Shared by the webview and
// the tests, and written against what abcjs hands back from parseOnly, so it
// runs in Node as well (score-bars.test.js).
//
// What it will not do is change the music. A move is rewritten as text and
// then read back by abcjs, and it is only handed out when every voice has the
// same notes, bars, parts and lyrics in the same order as before and the
// synth plays the same events (verify). Anything the rewriting got wrong, or
// a score laid out in a way it does not know, comes back as a refusal with a
// reason, and the score is left as it was.
//
// It also adds a bar: an empty one, two barlines with nothing between them,
// in every voice of a line at once (addBar). That one changes the music on
// purpose, by that bar and by nothing else, and is read back the same way
// (verifyAdd); so are a barline put in (insertBar, verifyBar) and a bar of
// nothing taken out (takeEmptyBar, verifyBarOut). And it writes a note, a
// chord or a rest on a place of a voice (writeNote): that place and nothing
// else (verifyNote); it puts a note or a rest in beside a place
// (insertPlace, verifyInsert); it takes a place out, a head of a chord, a
// note, a rest or the bar it is all of (takeOut, verifyOut); it puts music
// in at a place, takes a stretch out, or puts music in the place of one
// (pasteMusic, verifyPaste); and it makes rests of the notes of a stretch
// (restMusic, verifyRests).
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./mdm-rows.js"));
  } else {
    root.MDM_BARS = factory(root.MDM_ROWS);
  }
})(typeof globalThis === "object" ? globalThis : this, function (rows) {
  "use strict";

  // ---------- Lines of source ----------

  function lineStart(src, pos) {
    return src.lastIndexOf("\n", pos - 1) + 1;
  }

  function lineEnd(src, pos) {
    const at = src.indexOf("\n", pos);
    return at < 0 ? src.length : at;
  }

  // What a line of the tune body is. The fields are the ones a line can
  // stand for on its own (`K:D`), and w: and s: are read against the music
  // line above them, so they travel with its bars.
  function lineKind(text) {
    if (/^\s*$/.test(text)) return "blank";
    if (/^%%/.test(text)) return "directive";
    if (/^%/.test(text)) return "comment";
    if (/^w:/.test(text)) return "words";
    if (/^s:/.test(text)) return "symbols";
    if (/^\+:/.test(text)) return "continued";
    if (/^V:/.test(text)) return "voice";
    if (/^[A-Za-z]:/.test(text)) return "field";
    return "music";
  }

  // The fields that change the music from where they stand, and that ABC
  // lets be written inside a line: the key, the unit length, the meter, a
  // part and the tempo. A bar that crosses one of them carries it with it,
  // written inline (`[K:D]`), so that it goes on starting at the same note.
  const INLINE_FIELD = /^[KLMPQ]:/;

  // The lines between two points of the source, whole, each with its kind.
  function linesBetween(src, from, to) {
    const out = [];
    let at = from;
    while (at < to) {
      const end = lineEnd(src, at);
      if (end > to) break;
      const text = src.slice(at, end);
      out.push({ from: at, to: end, text: text, kind: lineKind(text) });
      at = end + 1;
    }
    return out;
  }

  // An element abcjs made out of a field standing on a line of its own (a
  // `P:` above the music, a `K:` between two lines of it). abcjs files these
  // with the line above or the line below as it pleases (a part with the
  // line it heads, a key with the line it follows), so they are told by
  // their text and never counted as the music of either line.
  function standsAlone(src, el) {
    return (
      lineStart(src, el.startChar) === el.startChar &&
      /^[A-Za-z]:/.test(src.slice(el.startChar, el.startChar + 2))
    );
  }

  // ---------- Bars ----------

  // The music of one voice on one system: its elements with the field lines
  // left out, and where its text begins and ends. An element begins with
  // the space before it (abcjs counts " e" after a barline as the note), so
  // both ends are drawn in to the first and last character that is not one.
  //
  // What is filed with a line and written elsewhere is left out too: abcjs
  // files a field written inline at the head of a line (`[K:D]`) with the
  // line above, and the line's own stretch of text is the lines its notes
  // and barlines stand on, from the head of the first to the end of the
  // last.
  function voiceOn(src, elems) {
    let lo = Infinity;
    let hi = -1;
    elems.forEach(function (el) {
      if (typeof el.startChar !== "number" || typeof el.endChar !== "number") return;
      if (el.el_type !== "note" && el.el_type !== "bar") return;
      lo = Math.min(lo, el.startChar);
      hi = Math.max(hi, el.endChar);
    });
    if (hi < 0) return [];
    const from = lineStart(src, lo);
    const to = lineEnd(src, hi - 1);
    const music = [];
    for (let i = 0; i < elems.length; i++) {
      const el = elems[i];
      // Some elements are abcjs's own and stand nowhere in the text: under
      // %%score the voices of a shared staff get a `stem` with no chars.
      if (typeof el.startChar !== "number" || typeof el.endChar !== "number") continue;
      if (el.startChar < from || el.endChar > to + 1) continue;
      if (!standsAlone(src, el)) music.push(i);
    }
    return music;
  }

  // Where the music of a line begins in its text: past the voice's mark
  // when it is written inline, and before any field written inline at the
  // head, which abcjs files with the line above or with the line itself
  // and not with its first note (an `[M:2/4]` there is the line's meter, and
  // a `[K:D]` a key element at the end of the line above).
  function lineHead(src, from) {
    let at = from;
    for (;;) {
      at = trimStart(src, at, src.length);
      const mark = /^\[V:[^\]]*\]/.exec(src.slice(at, at + 200));
      if (!mark) return at;
      at += mark[0].length;
    }
  }

  function trimStart(src, pos, limit) {
    while (pos < limit && /[ \t]/.test(src.charAt(pos))) pos++;
    return pos;
  }

  function trimEnd(src, pos, limit) {
    while (pos > limit && /[ \t]/.test(src.charAt(pos - 1))) pos--;
    return pos;
  }

  // The same, over the breaks of a line continued with a backslash as well:
  // a cut that takes the bars after one would otherwise leave the backslash
  // continuing a line into nothing, and an empty line ends an ABC tune.
  function gapAfter(src, pos, limit) {
    for (;;) {
      pos = trimStart(src, pos, limit);
      const m = /^\\[ \t]*\n/.exec(src.slice(pos, limit + 1));
      if (!m || pos + m[0].length > limit + 1) return pos;
      pos += m[0].length;
    }
  }

  function gapBefore(src, pos, limit) {
    for (;;) {
      pos = trimEnd(src, pos, limit);
      const m = /\\[ \t]*\n$/.exec(src.slice(limit, pos));
      if (!m) return pos;
      pos -= m[0].length;
    }
  }

  // The bars of a voice on a system, as runs of its element indexes. A bar
  // ends on a barline that has had a note or a rest before it: a barline
  // that opens the line (`|:` at its head) belongs to the bar it opens.
  // What follows the last barline is a bar of its own, closed or not.
  function barsOf(elems, music) {
    const bars = [];
    let run = [];
    let seen = false;
    music.forEach(function (i) {
      const el = elems[i];
      run.push(i);
      if (el.el_type === "note") seen = true;
      if (el.el_type === "bar" && seen) {
        bars.push(run);
        run = [];
        seen = false;
      }
    });
    if (run.length) {
      // A tail with no note in it (an inline field after the last barline)
      // goes with the bar before it rather than being a bar of nothing.
      if (!seen && bars.length) bars[bars.length - 1] = bars[bars.length - 1].concat(run);
      else bars.push(run);
    }
    return bars;
  }

  // The bars of a voice's line with every bar of nothing counted as one:
  // barsOf gives the second barline of `C | | G` to the bar of the G, so a
  // voice with an empty bar has one bar fewer there than the voices it
  // stands beside. A barline closes a bar here once anything stands before
  // it on the line, a barline included, as closedBars counts them (mdm-rows.js).
  function columnsOf(elems, music) {
    const bars = [];
    let run = [];
    let begun = false;
    music.forEach(function (i) {
      const type = elems[i].el_type;
      run.push(i);
      if (type === "bar" && begun) {
        bars.push(run);
        run = [];
      }
      if (type === "bar" || type === "note") begun = true;
    });
    if (run.length) {
      if (bars.length && !hasNote(elems, run)) bars[bars.length - 1] = bars[bars.length - 1].concat(run);
      else bars.push(run);
    }
    return bars;
  }

  function hasNote(elems, run) {
    return (run || []).some(function (i) {
      return elems[i].el_type === "note";
    });
  }

  // Whether a bar holds a note or a rest somebody sees.
  function hasDrawn(elems, run) {
    return (run || []).some(function (i) {
      return drawnPlace(elems[i]);
    });
  }

  function drawnPlace(el) {
    return el.el_type === "note" && (!el.rest || /^(?:rest|whole|multimeasure)$/.test(el.rest.type));
  }

  // How the bars of a line are counted from one of its voices to another,
  // as a function of a voice: barsOf, but where one of them has a bar of
  // nothing and all have as many with those counted, columnsOf. Delete
  // leaves such a bar in one voice beside the music of the others since
  // 2026-12-17, and the third bar of one was the second of the next: the +
  // wrote its barline a bar early in every voice but the one it was asked
  // in, and a bar sent to the next line took another with it. `goes` names
  // the voices that count, every one without it.
  function barsAcross(src, line, goes) {
    const counts = [];
    let empty = false;
    voicesOf(line).forEach(function (voice) {
      if (goes && !goes(voice)) return;
      const music = voiceOn(src, voice.elems);
      if (!music.length) return;
      const columns = columnsOf(voice.elems, music);
      counts.push(columns.length);
      columns.forEach(function (run) {
        if (!hasNote(voice.elems, run)) empty = true;
      });
    });
    const same = counts.every(function (n) {
      return n === counts[0];
    });
    const count = empty && same ? columnsOf : barsOf;
    const across = function (voice) {
      return count(voice.elems, voiceOn(src, voice.elems));
    };
    across.empty = empty;
    across.shared = empty && same;
    return across;
  }

  // The plain barline at the head of a line whose first bar holds nothing
  // (`| | G`), as its element's index, or -1. It closes no bar: it is there
  // for the next one to close an empty one, at the head of a line alone, so
  // it is dropped where the bar goes after another and written where an
  // empty bar comes to a head (moveBars).
  function headBarline(elems, music) {
    const own = music.filter(function (i) {
      return elems[i].el_type === "note" || elems[i].el_type === "bar";
    });
    return own.length > 1 && elems[own[0]].type === "bar_thin" && !elems[own[0]].startEnding && elems[own[1]].el_type === "bar" ? own[0] : -1;
  }

  // The bar of a list that holds an element, or -1.
  function barWith(bars, index) {
    for (let b = 0; b < bars.length; b++) if (bars[b].indexOf(index) >= 0) return b;
    return -1;
  }

  // ---------- Lyrics ----------
  //
  // abcjs reads a w: line against the notes of the line above it (addWords
  // in its abc_parse.js), and this is that reading again, keeping where each
  // piece stands in the text so the line can be cut between two bars. A
  // syllable goes to the next note that is not a rest; `*` and a hyphen
  // standing alone skip one note (a rest counts, since abcjs takes any note
  // element there), `_` holds the syllable over one, and `|` skips to the
  // next barline. A syllable is kept with what divides it from the next,
  // which abcjs draws with it where that is a hyphen or a `_` written
  // against it (`la-`, `la_`); a hyphen standing alone gives itself to the
  // piece before it.

  // The part of a w: line abcjs reads: after `w:`, up to a comment.
  function wordsSpan(text) {
    let end = text.indexOf("%");
    if (end < 0) end = text.length;
    let from = 2;
    while (from < end && /\s/.test(text.charAt(from))) from++;
    while (end > from && /\s/.test(text.charAt(end - 1))) end--;
    return { from: from, to: end };
  }

  function lyricTokens(words) {
    const text = words.charAt(words.length - 1) === "-" ? words : words + " ";
    const tokens = [];
    let last = 0;
    let escaped = false;
    function word(i) {
      const raw = text.slice(last, i);
      const from = last;
      last = i + 1;
      if (!raw.trim()) return false;
      const c = text.charAt(i);
      tokens.push({ skip: null, from: from, to: Math.min(i + 1, words.length), divider: c === "_" || c === "-" ? c : " " });
      return true;
    }
    for (let i = 0; i < text.length; i++) {
      const c = text.charAt(i);
      if (c === " " || c === "\x12") word(i);
      else if (c === "-" && !escaped) {
        if (!word(i) && tokens.length) {
          tokens[tokens.length - 1].divider = "-";
          tokens.push({ skip: "next", from: i, to: i + 1 });
        }
      } else if ((c === "_" || c === "*" || c === "|") && !escaped) {
        word(i);
        tokens.push({ skip: c === "_" ? "slur" : c === "*" ? "next" : "bar", from: i, to: i + 1 });
      }
      escaped = c === "\\";
    }
    return tokens;
  }

  // Which element takes each token, or -1 for one nothing takes.
  function alignLyrics(tokens, elems) {
    const taker = tokens.map(function () {
      return -1;
    });
    let t = 0;
    for (let i = 0; i < elems.length && t < tokens.length; i++) {
      const el = elems[i];
      const tok = tokens[t];
      let takes = false;
      if (tok.skip === "bar") takes = el.el_type === "bar";
      else if (tok.skip) takes = el.el_type === "note" && el.pitches !== null;
      else takes = el.el_type === "note" && el.rest === undefined;
      if (takes) taker[t++] = i;
    }
    return taker;
  }

  // The w: lines under a music line: the ones straight after it.
  function wordsUnder(src, musicLineEnd) {
    const out = [];
    let at = musicLineEnd + 1;
    while (musicLineEnd < src.length && at <= src.length) {
      const end = lineEnd(src, at);
      const text = src.slice(at, end);
      const kind = lineKind(text);
      if (kind !== "words") break;
      const span = wordsSpan(text);
      out.push({ line: { from: at, to: end }, from: at + span.from, to: at + span.to, text: text.slice(span.from, span.to) });
      if (end >= src.length) break;
      at = end + 1;
    }
    return out;
  }

  // One `*` per note element: what a w: line needs to pass over notes that
  // take nothing from it, and leave the next syllable for the note after.
  function stars(count) {
    return new Array(count + 1).join("* ").trim();
  }

  function noteCount(elems, indexes) {
    return indexes.filter(function (i) {
      return elems[i].el_type === "note";
    }).length;
  }

  // Whether a verse leaves a barline of the line with nothing: the next
  // token it is offered is then a `|`'s to take, and words carried on past
  // it that open with a `|` of their own (words that begin a bar late, `w: |
  // la li`) would lose it there. Found by fuzzing the module with random
  // tunes. Such words are given one `|` more, for that barline to take.
  function bareBar(read, elems, index) {
    return !!elems[index] && elems[index].el_type === "bar" && read.taker.indexOf(index) < 0;
  }

  function opensWithSkip(tokens) {
    return tokens.length > 0 && tokens[0].skip === "bar";
  }

  // A verse of a line, read against the line's notes: its tokens, the note
  // each goes to, and whether it ends clean, with every token taken.
  function readVerse(verse, elems) {
    const tokens = verse ? lyricTokens(verse.text) : [];
    const taker = alignLyrics(tokens, elems);
    const loose = taker.indexOf(-1);
    return { verse: verse, tokens: tokens, taker: taker, clean: loose < 0, loose: loose };
  }

  // The notes of a line past the last one a verse gives anything to.
  function untaken(read, elems, indexes) {
    let last = -1;
    read.taker.forEach(function (i) {
      if (i > last) last = i;
    });
    return noteCount(
      elems,
      indexes.filter(function (i) {
        return i > last;
      })
    );
  }

  // ---------- The syllables of what is taken out ----------
  //
  // The owner's call of 2026-10-06 for Delete, on a stretch whose syllables
  // had been left in the score's ink because Delete left them: "el delete
  // debe borrarlo todo por lo que debe marcarse todo lo que se borra".
  // Until then a place taken out from over a verse was refused, every
  // syllable after it having to move along by one, but for the last place
  // of a line, which went and left its syllable written under nothing. Now
  // what a verse gave the elements that go, goes with them: a syllable with
  // its note, a `*` or a `_` with the note or the rest that took it, a `|`
  // with its barline. Every element that stays keeps what it had, which
  // the reading back holds it to.
  //
  // The elements that go stand together on the line and a verse is read in
  // their order, so what goes of a verse is one run of its text. Before
  // them an element that stays may have been passed over while the first
  // piece of that run waited for one of them: the notes after a bar's last
  // syllable, the `|` waiting for the barline; a rest, a word waiting for
  // the next note. It would now be offered the piece after the run, so
  // where it would take it a `*` is written for it to take in its place,
  // or a `|` for a barline, where the run stood. Where the run was the end
  // of the verse, the stars are written that a note needs to keep its row
  // among the verses, when a verse under this one gives it a syllable:
  // abcjs counts a note's verses by the ones that reach it, and a verse
  // that has run out before a note leaves its row to the next.
  //
  // The syllable before the run may be drawn a character shorter: the `_`
  // of `la_` goes with the note it held the syllable over, and `la` is
  // left. That is the one thing the reading back is told to let change
  // (`eased`, the elements it is drawn under). The verses of a line that
  // goes whole go with it, and a verse the cut leaves with no syllable
  // goes as well where no verse under it keeps one (versesLeft). The
  // verses are read as abcjs reads them, past what it passes over, and what
  // cannot be read so is refused (versesOf).
  //
  // `removed` names the elements of the voice's line that go. Returns
  // { edits, eased }, or { failed } with the reason.
  function wordsCut(src, elems, music, removed, whole) {
    if (!wordsBelow(src, elems, music)) return { edits: [], eased: [] };
    const block = versesOf(src, elems, music);
    if (block.failed) return block;
    const verses = block.verses;
    if (whole) {
      // The lines of the verses, and not the lines abcjs passes over between
      // them (linesUnder): the verses that stand together go in one piece.
      const lines = [];
      verses.forEach(function (verse) {
        const to = Math.min(src.length, verse.line.to + 1);
        const last = lines[lines.length - 1];
        if (last && last.to === verse.line.from) last.to = to;
        else lines.push({ from: verse.line.from, to: to, insert: "" });
      });
      return { edits: lines, eased: [] };
    }
    const goes = {};
    removed.forEach(function (i) {
      goes[i] = true;
    });
    const reads = verses.map(function (verse) {
      return readVerse(verse, elems);
    });
    const noteLike = function (i) {
      return elems[i].el_type === "note" && elems[i].pitches !== null;
    };
    const sung = function (i) {
      return elems[i].el_type === "note" && elems[i].rest === undefined;
    };
    // Whether a verse under the verse `v` gives the element a syllable.
    const sungBelow = function (v, i) {
      return reads.slice(v + 1).some(function (read) {
        const t = read.taker.indexOf(i);
        return t >= 0 && read.tokens[t].skip === null;
      });
    };
    const runs = [];
    const eased = [];
    for (let v = 0; v < reads.length; v++) {
      const read = reads[v];
      const tokens = read.tokens;
      const text = read.verse.text;
      runs.push([]);
      // The run that goes: the pieces the elements that go took.
      let a = -1;
      let b = -1;
      read.taker.forEach(function (e, t) {
        if (e < 0 || !goes[e]) return;
        if (a < 0) a = t;
        b = t;
      });
      if (a < 0) continue;
      const next = b + 1 < tokens.length ? tokens[b + 1] : null;
      // The elements that stay and were passed over while its first piece
      // waited, and what is written for them to take.
      const passed = [];
      for (let i = a > 0 ? read.taker[a - 1] + 1 : 0; i < read.taker[a]; i++) if (!goes[i]) passed.push(i);
      const fill = [];
      if (next && next.skip === "bar") {
        passed.forEach(function (i) {
          if (elems[i].el_type === "bar") fill.push("|");
        });
      } else {
        let last = -1;
        passed.forEach(function (i, n) {
          const takes = next ? (next.skip ? noteLike(i) : sung(i)) : sung(i) && sungBelow(v, i);
          if (takes) last = n;
        });
        // A star is taken by the first note or rest it is offered to, so
        // every one of them before the last that needs one has its own.
        for (let n = 0; n <= last; n++) if (noteLike(passed[n])) fill.push("*");
      }
      const run = runText(text, tokens, a, b, fill);
      runs[v].push(run);
      // The syllable before the run, read again in the verse as it now is:
      // whether it is still divided from the next as it was.
      const now = text.slice(0, run.from) + run.insert + text.slice(run.to);
      const before = a > 0 && tokens[a - 1].skip === null ? lyricTokens(now)[a - 1] : null;
      if (before && before.divider !== tokens[a - 1].divider) eased.push(read.taker[a - 1]);
    }
    return { edits: versesLeft(src, verses, runs), eased: eased };
  }

  // The pieces `a` to `b` of a verse (its `text`, read as `tokens`) written
  // as `fill`, the pieces put in their place (none for a run that goes), as
  // { from, to, insert } in the text: a piece written against a `_`, a `*`
  // or a `|` ending where that begins, and the spaces that go with it, the
  // ones after it and the ones before it at the end of the verse. Where it
  // was written against the piece before it, the piece after it is not left
  // written against that one instead: `hel-lo world` keeps `hel- world`,
  // and `la_fa` with its `_` gone is `la fa`, two words; but a hyphen of
  // several stays with the others (`Glo---ri` is `Glo--ri`), a hyphen that
  // divides and not one written with a backslash, which is a letter of its
  // word. Shared by what Delete takes (wordsCut) and what 0 takes
  // (wordsRested).
  function runText(text, tokens, a, b, fill) {
    const next = b + 1 < tokens.length ? tokens[b + 1] : null;
    const blank = function (i) {
      return /\s/.test(text.charAt(i));
    };
    let from = tokens[a].from;
    let to = next && next.from < tokens[b].to ? next.from : tokens[b].to;
    const glued = from > 0 && !blank(from - 1);
    let insert = fill.join(" ");
    if (insert || !glued) while (to < text.length && blank(to)) to++;
    if (insert) insert = (glued ? " " : "") + insert + (to < text.length ? " " : "");
    else if (glued && to < text.length && !blank(to)) {
      if (blank(to - 1)) to--;
      else if (text.charAt(from - 1) !== "-" || text.charAt(from - 2) === "\\") insert = " ";
    }
    if (!insert && to >= text.length) while (from > 0 && blank(from - 1)) from--;
    // A hyphen standing alone at the head of a verse is read as nothing
    // (abcjs skips a note for one only after a piece), so one left there
    // is written as the star it was read as.
    if (!insert && a === 0 && next && next.skip === "next" && text.charAt(next.from) === "-") {
      to = next.to;
      insert = "*" + (to < text.length && !blank(to) ? " " : "");
    }
    return { from: from, to: to, insert: insert };
  }

  // The verses of a block as a change leaves them, as edits of the source:
  // `runs[v]` holds the runs written in the verse `v` (runText, in the order
  // they stand), none for a verse the change leaves as it was. A verse left
  // with nothing goes, line and all. So does one the change leaves with no
  // syllable, only the pieces that give the places they reach a blank row,
  // where no verse under it keeps a syllable: a note's rows are the verses
  // that reach it, in their order, so these blank rows come after every
  // row anything is drawn on and taking them out moves nothing drawn.
  // Under a verse that keeps a syllable they hold the row it is drawn on,
  // and stay. Found by the second reading of 0 under a verse (2026-10-15):
  // `w: la_ _ _` over four notes made rests was left as `w: * _ _ _`, a
  // verse nothing is drawn of, which still refused Enter on those rests.
  // Returns the edits.
  function versesLeft(src, verses, runs) {
    const nows = verses.map(function (verse, v) {
      let now = verse.text;
      for (let r = runs[v].length - 1; r >= 0; r--) now = now.slice(0, runs[v][r].from) + runs[v][r].insert + now.slice(runs[v][r].to);
      return now;
    });
    const sung = nows.map(function (now) {
      return lyricTokens(now).some(function (token) {
        return token.skip === null;
      });
    });
    // In the order of the verses, which is the order the pieces a cut takes
    // are named in (cutTakes).
    const edits = [];
    verses.forEach(function (verse, v) {
      if (runs[v].length && (!nows[v].trim() || (!sung[v] && sung.indexOf(true, v + 1) < 0))) {
        edits.push({ from: verse.line.from, to: Math.min(src.length, verse.line.to + 1), insert: "" });
        return;
      }
      runs[v].forEach(function (run) {
        edits.push({ from: verse.from + run.from, to: verse.from + run.to, insert: run.insert });
      });
    });
    return edits;
  }

  // The verses read against a voice's line, as { verses } (each as
  // wordsUnder gives one), or { failed } where they cannot be read here as
  // abcjs reads them (linesUnder).
  function versesOf(src, elems, music) {
    const lines = linesUnder(src, lineEnd(src, elems[music[music.length - 1]].endChar - 1) + 1);
    return lines.refused || !lines.verses.length ? { failed: "noteLyrics" } : { verses: lines.verses };
  }

  // The lines under a voice's line of music, from `at` (the first after
  // it), read as abcjs's parse reads them for the verses of that music, as
  // { verses, refused, found }: the verses read against it; whether
  // anything there is read here otherwise than abcjs reads it, which refuses
  // whatever the change is, one that reaches no syllable too, since which
  // notes such a verse reaches is not known here either; and whether a line
  // of words or of symbols is there at all (wordsBelow). abcjs reads a
  // verse against the music above it past the lines it reads past (bodyLine)
  // and past what an `H:` or a `%%begintext` takes as their own, so they are
  // read past here: until the second reading of 0 under a verse
  // (2026-10-15) the verses stopped at the first line that was not one, and
  // a note made a rest or taken out at the end of the line left the
  // syllable of a verse past it written under no note. Refused: a line of
  // symbols (abcjs gives its symbols to the notes as it gives syllables, so
  // they would move as syllables do); a `+:` after a verse, which abcjs
  // 6.7.0 reads as a line of music where the verse's writer meant it carried
  // on; and a verse misread. A verse line a change takes out from right
  // under what an `H:` takes would give it the music after the verse, and
  // the reading back refuses that. (A `%%beginps` is not looked for: abcjs
  // 6.7.0 does not come back from parsing one followed by any line but
  // `%%endps`, measured, so no score holding one is drawn or written.)
  function linesUnder(src, at) {
    const verses = [];
    let refused = false;
    let found = false;
    let held = null;
    while (at <= src.length) {
      const end = lineEnd(src, at);
      const text = src.slice(at, end);
      // What an `H:` takes: the lines up to one with a colon second, or an
      // empty one; and what `%%begintext` takes, up to `%%endtext`.
      if (held === "history" && text !== "" && text.charAt(1) !== ":") {
        at = end + 1;
        continue;
      }
      if (held === "text") {
        // An empty line ends the tune inside a text block as well (measured:
        // nothing after it is read against the music above).
        if (text === "") break;
        if (text.indexOf("%%endtext") === 0) held = null;
        at = end + 1;
        continue;
      }
      held = null;
      const kind = bodyLine(text);
      if (kind === "words") {
        found = true;
        if (misread(text)) refused = true;
        const span = wordsSpan(text);
        verses.push({ line: { from: at, to: end }, from: at + span.from, to: at + span.to, text: text.slice(span.from, span.to) });
      } else if (kind === "symbols" || (kind === "continued" && verses.length)) {
        found = true;
        refused = true;
      } else if (kind === "history" || kind === "text") {
        held = kind;
      } else if (kind !== "pass") {
        break;
      }
      if (end >= src.length) break;
      at = end + 1;
    }
    return { verses: verses, refused: refused, found: found };
  }

  // What a line of a tune's body is to abcjs's parse, for the verses of the
  // music above it (its parseLine and its parseHeader, read in the 6.7.0
  // sources and measured on the bundle): "words", "symbols" or "continued"
  // (`+:`, a line of music to it); "pass" for a line it reads past, the
  // verses after it read against the same music (a comment or a directive,
  // with spaces before it too, its parse cutting a line at its first `%`; a
  // line of nothing but spaces, only an empty line ending a tune; a line
  // that starts with a backslash, which its parse makes a line of spaces
  // before anything else, taking it for a LaTeX command (found by the
  // fourth reading of 0 under a verse); the fields
  // it keeps as text, A B C D F G I N O R S W Z, the ones it sets, K L M P Q
  // T U, and the ones it ignores, E m); "history" for `H:` and "text" for
  // `%%begintext`, which take the lines after them (linesUnder); and "stop"
  // for music, a voice, another tune (`X:`), an empty line, and a
  // field of a letter abcjs reads as music (`J:`, `Y:`, a small letter but
  // m, s and w: measured, the verse after `J:x` or `r: a remark` is given to
  // what abcjs made of that line, and not to the music above).
  function bodyLine(text) {
    if (text === "") return "stop";
    if (/^%%begintext/.test(text)) return "text";
    if (/^[ \t]*(?:%|$)/.test(text) || text.charAt(0) === "\\") return "pass";
    const kind = lineKind(text);
    if (kind === "words" || kind === "symbols" || kind === "continued") return kind;
    if (/^H:/.test(text)) return "history";
    if (/^[A-GIK-UWZm]:/.test(text)) return "pass";
    return "stop";
  }

  // Whether a w: line is one abcjs reads otherwise than the engine does:
  // carried on to the next line with a backslash, a comment after it or not.
  // abcjs's parse puts a mark in the backslash's place and blanks the
  // comment, and its addWords then reads the next line on from its third
  // character as the same verse; a backslash inside the comment is the
  // comment's and carries nothing on (measured: `w: a b % note \` over
  // `w: c d` is two verses). A percent sign written after a backslash, which
  // abcjs reads as a percent sign and the engine as the start of a comment
  // (wordsSpan), leaves a backslash at the end of what the engine reads, and
  // is refused with it.
  function misread(line) {
    return /\\[ \t]*$/.test(line.split("%")[0]);
  }

  // ---------- The syllables of notes made rests ----------
  //
  // The owner's call of 2026-10-15 for 0, which until then refused a note
  // under a verse ("Lyrics can't make room"): "Si doy cero las notas dben
  // ponerse en silencio y que se borre todo lo que haya escrito". A rest
  // takes no syllable, so a note made one gives up the syllable each verse
  // gave it, and every other note keeps the one it had: what Delete takes
  // from the verses (wordsCut), with the place left standing.
  //
  // A rest takes what a note takes that is no syllable: a `*`, a `_` or a
  // hyphen standing alone, which abcjs gives to the next note element,
  // rests among them (measured: `C z D` under `a * b` gives the rest the
  // star). So what goes of a verse is the syllables on those notes, each
  // run of them together, and nothing else: a `*` or a `_` a note took is
  // left for its rest to take, and shows nothing under the rest as it
  // showed nothing under the note (abcjs draws a syllable's `_` or `-` as
  // text after it, on its own note: addLyric). What stood after a run is
  // then offered to every element from the one after the last that took a
  // piece before the run: a syllable or the end of the verse passes over
  // them all, rests and barlines, but a `*`, a `_` or a lone hyphen would
  // be taken by the first rest among them, and a `|` by a barline among
  // them, so there the run is written as a `*` for each rest it is offered
  // to, the ones that were rests and the ones made rests, which a rest
  // takes and shows nothing for. A verse left with nothing goes, line and
  // all, and so does one left with no syllable where no verse under it
  // keeps one (versesLeft), as under Delete; and what the verses are read
  // from is versesOf, which refuses what abcjs reads otherwise.
  //
  // `turned` names the elements of the voice's line that are made rests,
  // and words or symbols are read against it (wordsBelow). Returns
  // { edits }, or { failed } with the reason.
  function wordsRested(src, elems, music, turned) {
    const block = versesOf(src, elems, music);
    if (block.failed) return block;
    const verses = block.verses;
    const rests = {};
    turned.forEach(function (i) {
      rests[i] = true;
    });
    const runs = verses.map(function (verse) {
      const read = readVerse(verse, elems);
      const tokens = read.tokens;
      // A syllable a note made a rest took.
      const given = function (t) {
        return t < tokens.length && read.taker[t] >= 0 && !!rests[read.taker[t]] && tokens[t].skip === null;
      };
      const out = [];
      for (let a = 0; a < tokens.length; a++) {
        if (!given(a)) continue;
        let b = a;
        while (given(b + 1)) b++;
        // The elements the piece after the run is offered to before the one
        // that took it: the run's, and the ones the run's syllables passed
        // over, back to the element that took the piece before it.
        const next = b + 1 < tokens.length ? tokens[b + 1] : null;
        const fill = [];
        let barred = false;
        for (let i = a > 0 ? read.taker[a - 1] + 1 : 0; i <= read.taker[b]; i++) {
          if (elems[i].el_type === "bar") barred = true;
          else if (elems[i].el_type === "note" && elems[i].pitches !== null) fill.push("*");
        }
        const taken = !!next && (next.skip === "next" || next.skip === "slur" || (next.skip === "bar" && barred));
        out.push(runText(verse.text, tokens, a, b, taken ? fill : []));
        a = b;
      }
      return out;
    });
    return { edits: versesLeft(src, verses, runs) };
  }

  // ---------- The syllables of what is put in ----------
  //
  // The owner's call of 2026-11-22 on S16 of tests/README.md, after Control
  // with a figure's key beside a note under a verse had said Lyrics can't
  // make room (Option had gone in after the last note of the line, where no
  // syllable is left to move): "la nota nueva se inserta sin nada debajo,
  // habría que ir al código abc para ponérsela". A note put in under a
  // verse is given nothing, and every note after it keeps the syllable it
  // had; until that day it was refused wherever a syllable would have
  // moved along.
  //
  // abcjs gives a verse's pieces out in their order (alignLyrics), so what
  // the music put in would take is the piece the verse holds next when it
  // is reached: the first one the elements before it did not take. Where
  // any element of the music would take that piece, pieces of nothing are
  // written in front of it, one for each element of the music up to the
  // last that would, for each to take one: a `*` for every note and rest,
  // since a rest takes a `*` as a note does (a rest put in before a note
  // would otherwise take the note's star, and the note the syllable), a
  // `_` for a note where the piece is a `_`, which holds the syllable over
  // it as it holds it over the note after; or, where the piece is a `|`, a
  // `|` for every barline. The music after the last element that would
  // take the piece is offered the piece itself and passes over it, as it
  // did. A piece that no element took before, of a verse longer than its
  // line, is no different: the music put in is given nothing there either,
  // as it is everywhere else, and what was written past the last note
  // stays there unseen, for the reader to give a note in the text.
  //
  // `index` is where the music goes in among the voice's elements on its
  // line, `gone` how many of them it takes the place of (a rest made a
  // note, writeNote), and `put` the elements it is, as abcjs reads them
  // with the music put in (only what kind each is counts). Returns
  // { edits }, the verses' text as edits of `src`, or { failed } where the
  // verses are not read as abcjs reads them (versesOf).
  function wordsGiven(src, elems, music, index, gone, put) {
    if (!wordsBelow(src, elems, music)) return { edits: [] };
    const block = versesOf(src, elems, music);
    if (block.failed) return block;
    // What alignLyrics gives an element.
    const takes = function (el, token) {
      if (token.skip === "bar") return el.el_type === "bar";
      if (token.skip) return el.el_type === "note" && el.pitches !== null;
      return el.el_type === "note" && el.rest === undefined;
    };
    const edits = [];
    block.verses.forEach(function (verse) {
      const read = readVerse(verse, elems);
      const tokens = read.tokens;
      let t = 0;
      while (t < tokens.length && read.taker[t] >= 0 && read.taker[t] < index) t++;
      if (t >= tokens.length) return;
      // Taken by what the music takes the place of: a rest's `*` or `_`,
      // which the note written over it takes in its turn.
      if (read.taker[t] >= index && read.taker[t] < index + gone) return;
      const token = tokens[t];
      let last = -1;
      put.forEach(function (el, k) {
        if (takes(el, token)) last = k;
      });
      if (last < 0) return;
      // The rests before the music that a syllable passed over, waiting for
      // the next note: the first piece of nothing would be theirs, and the
      // music's last the syllable, so each has its own, which it takes and
      // shows nothing for, as wordsCut writes them.
      const fill = [];
      if (token.skip === null) {
        for (let i = t > 0 ? read.taker[t - 1] + 1 : 0; i < index; i++) {
          if (elems[i].el_type === "note" && elems[i].pitches !== null) fill.push("*");
        }
      }
      for (let k = 0; k <= last; k++) {
        const el = put[k];
        if (token.skip === "bar") {
          if (el.el_type === "bar") fill.push("|");
        } else if (el.el_type === "note" && el.pitches !== null) {
          fill.push(token.skip === "slur" && el.rest === undefined ? "_" : "*");
        }
      }
      const text = verse.text;
      let at = token.from;
      while (at < token.to && /\s/.test(text.charAt(at))) at++;
      const sign = text.charAt(at);
      const glued = at > 0 && !/\s/.test(text.charAt(at - 1));
      // A hyphen standing alone, and a `_` written against the syllable
      // before it, are part of how the piece before them is drawn: `la -`
      // and `la-` are one syllable with its hyphen, `world_` one held
      // (lyricTokens), and anything written in front of them would take
      // that from it. The pieces of nothing go after them instead, of their
      // own kind, so that the music takes the piece and all of them but the
      // last, which the element after it takes as it took the piece: one
      // hyphen or one hold more, drawn over the music put in, as a word
      // spread over its notes or a syllable held over them is.
      if (token.skip !== null && (sign === "-" || (sign === "_" && glued))) {
        const after = verse.from + at + 1;
        edits.push({ from: after, to: after, insert: new Array(fill.length + 1).join(sign) });
        return;
      }
      // Anywhere else, where the piece begins, apart from a syllable it was
      // written against (`la-ri` is `la- * ri`).
      const lead = token.skip === null && glued ? " " : "";
      edits.push({ from: verse.from + at, to: verse.from + at, insert: lead + fill.join(" ") + " " });
    });
    return { edits: edits };
  }

  // ---------- The move ----------

  // A barline that opens a numbered ending (`|1`, `:|2`, `|[1`) is two
  // things at once: the end of a bar and the start of the ending over the
  // bars after it. A line broken there takes it apart, the barline ending
  // the line and the ending opening the next as `[1`, which is how ABC
  // writes an ending after a break: left whole at the end of a line, abcjs
  // closes the ending there, over nothing (measured on score-annotations.mdm,
  // where the first ending lost its bracket).
  function splitEnding(src, el) {
    if (!el || el.el_type !== "bar" || !el.startEnding) return null;
    const from = trimStart(src, el.startChar, el.endChar);
    const to = trimEnd(src, el.endChar, from);
    const m = /^([:|\]\[]*?[|\]])\s*\[?\s*([0-9][0-9,\-]*)$/.exec(src.slice(from, to));
    if (!m) return null;
    return { from: from, to: to, bar: m[1], ending: "[" + m[2] };
  }

  // Fields written inline at the head of bars that go to the head of a line
  // are written back on lines of their own above it, which is how ABC is
  // usually written, and how they stood before a move up took them inline:
  // a move down undoes a move up to the character.
  function leadingFields(text) {
    const fields = [];
    let rest = text;
    let m;
    while ((m = /^\[([KLMPQ]:[^\]]*)\]\s*/.exec(rest))) {
      fields.push(m[1]);
      rest = rest.slice(m[0].length);
    }
    return { fields: fields, rest: rest };
  }

  function refuse(reason) {
    return { refused: reason };
  }

  // A voice by its staff and its number on the staff, which is how abcjs
  // keeps it from one system to the next.
  function voicesOf(line) {
    const out = [];
    (line.staff || []).forEach(function (staff, st) {
      (staff.voices || []).forEach(function (voice, vi) {
        out.push({ key: st + "/" + vi, elems: voice || [] });
      });
    });
    return out;
  }

  // Whether a voice of the line `upper` stops without a barline while the
  // same voice on the line `lower`, the next, does not open with one: the
  // bar it stops in goes on across the break. Among the voices `goes`
  // names.
  function runsOn(src, upper, lower, goes) {
    return voicesOf(upper).filter(goes).some(function (voice) {
      const next = voiceIn(lower, voice.key);
      if (!next) return false;
      const music = voiceOn(src, voice.elems);
      const nextMusic = voiceOn(src, next.elems);
      return firstOf(voice.elems, music.slice().reverse()) === "note" && firstOf(next.elems, nextMusic) === "note";
    });
  }

  // Whether the last note or barline of a voice's line is a barline.
  function endsOnBar(elems, music) {
    return firstOf(elems, music.slice().reverse()) === "bar";
  }

  // Which of a note and a barline comes first among some of a voice's
  // elements, or null for neither.
  function firstOf(elems, order) {
    for (let i = 0; i < order.length; i++) {
      const type = elems[order[i]].el_type;
      if (type === "note" || type === "bar") return type;
    }
    return null;
  }

  // `at` is a character of the score's source inside the bar the reader is
  // on, and `direction` is "up" or "down". Up takes that bar and every bar
  // before it on its line to the end of the line above; down takes it and
  // every bar after it to the head of the line below, or to a line of their
  // own under the last one. Every voice of the system moves the same bars;
  // or, with `only`, the voices it names by their keys and no other, which
  // is how the bars of a voice come up after a bar taken out of it alone
  // (fillLines).
  // Returns { source } or { refused }.
  function moveBars(A, src, at, direction, only) {
    if (!A || typeof A.parseOnly !== "function") return refuse("engine");
    if (/^(?:%%|I:)\s*linebreak\b/m.test(src)) return refuse("linebreak");
    let tune = null;
    try {
      tune = (A.parseOnly(src) || [])[0];
    } catch (e) {
      tune = null;
    }
    if (!tune) return refuse("parse");
    const systems = tune.lines.filter(function (line) {
      return line.staff;
    });
    // The voice and the bar the reader is on.
    const found = placeAcross(systems, at);
    const s = found ? found.system : -1;
    const ref = found ? found.voice : null;
    const refIndex = found ? found.index : -1;
    if (!ref) return refuse("place");
    const goes = function (voice) {
      return !only || only.indexOf(voice.key) >= 0;
    };
    if (!goes(ref)) return refuse("place");
    const up = direction === "up";
    const t = up ? s - 1 : s + 1;
    if (up && t < 0) return refuse("first");
    const target = t < systems.length ? systems[t] : null;
    // Every voice of the line, and the ones that move.
    const every = voicesOf(systems[s]);
    const here = every.filter(goes);
    const there = target ? voicesOf(target).filter(goes) : null;
    if (there) {
      const shape = function (list) {
        return list
          .map(function (v) {
            return v.key;
          })
          .join(",");
      };
      if (shape(here) !== shape(there)) return refuse("voices");
    }
    // A line that stops without a barline goes on into the next: ABC ends a
    // bar at a barline and not at a line break, and `C D | E F` over `G A |`
    // has the bar E F G A. Bars moved across that break join it, which the
    // lines' bars cannot then be counted to show, and the move was refused
    // as a change of the music though it read the same (verify, given the
    // lines as they came out: measured on that tune, 2026-09-30). Said for
    // what it is, in the owner's words.
    if (target && runsOn(src, up ? target : systems[s], up ? systems[s] : target, goes)) return refuse("runsOn");
    const across = barsAcross(src, systems[s], goes);
    // Bars of nothing on either line: they are counted then, and so are the
    // bars of every voice that moves in the reading back.
    const counted = across.shared || (!across.empty && !!target && barsAcross(src, target, goes).empty);
    const refBars = across(ref);
    const bar = barWith(refBars, refIndex);
    if (bar < 0) return refuse("place");
    // Up to and including bar `bar`, or from it to the end. The whole line
    // when that is every bar of the reader's voice, which is then the whole
    // line of every voice, however each one is barred.
    const whole = up ? bar === refBars.length - 1 : bar === 0;
    if (!up && !target && whole) return refuse("last");

    const edits = [];
    let failed = null;
    const counts = []; // bars of the reader's voice, for verify

    here.forEach(function (voice, n) {
      if (failed) return;
      const other = there ? there[n] : null;
      const elems = voice.elems;
      const music = voiceOn(src, elems);
      const bars = across(voice);
      if (!music.length || !bars.length) {
        failed = "voices";
        return;
      }
      if (!whole && (up ? bars.length <= bar + 1 : bars.length <= bar)) {
        failed = "voices";
        return;
      }
      // The elements that move, as indexes into elems.
      let moving;
      if (whole) moving = music.slice();
      else if (up) moving = [].concat.apply([], bars.slice(0, bar + 1));
      else moving = [].concat.apply([], bars.slice(bar));
      const staying = music.filter(function (i) {
        return moving.indexOf(i) < 0;
      });
      const first = elems[moving[0]];
      const last = elems[moving[moving.length - 1]];
      const lineFrom = lineStart(src, elems[music[0]].startChar);
      const lineTo = lineEnd(src, elems[music[music.length - 1]].endChar - 1);
      // Bars taken from the head of the line take its head with them, the
      // fields written there included; bars from the middle begin at their
      // first element.
      const movedFrom = up || whole ? lineHead(src, lineFrom) : trimStart(src, first.startChar, last.endChar);
      const movedTo = trimEnd(src, last.endChar, movedFrom);
      let moved = src.slice(movedFrom, movedTo);
      if (!moved) {
        failed = "place";
        return;
      }
      // The barline the line is now broken at, when it opens an ending: the
      // barline ends the line and the ending opens the next (splitEnding).
      let opening = null;
      if (up && counted && headBarline(elems, music) === moving[0] && endsOnBar(other.elems, voiceOn(src, other.elems))) moved = moved.replace(/^\|[ \t]*/, "");
      const bare = !whole && !hasNote(elems, bars[up ? bar + 1 : bar]);
      if (!whole && up) {
        const split = splitEnding(src, last);
        if (split && split.to === movedTo) {
          moved = src.slice(movedFrom, split.from) + split.bar;
          opening = split.ending;
        }
      } else if (!whole) {
        const split = splitEnding(src, elems[staying[staying.length - 1]]);
        if (split) {
          edits.push({ from: split.from, to: split.to, insert: split.bar });
          moved = split.ending + " " + moved;
        } else if (counted && bare) {
          moved = "| " + moved;
        }
      }
      // What is cut out of this line: the moved text and the spaces that
      // stood between it and what stays. A line left with nothing but its
      // voice mark goes whole, with the w: lines under it.
      const verses = wordsUnder(src, lineTo);
      const reads = verses.map(function (verse) {
        return readVerse(verse, elems);
      });
      if (!whole) {
        if (up) {
          const next = gapAfter(src, movedTo, lineTo);
          edits.push({ from: movedFrom, to: next, insert: "" });
          if (opening) edits.push({ from: next, to: next, insert: opening + " " });
          else if (counted && bare) edits.push({ from: next, to: next, insert: "| " });
        } else {
          const before = gapBefore(src, movedFrom, lineFrom);
          edits.push({ from: before, to: movedTo, insert: "" });
        }
      } else {
        const rest = src.slice(lineFrom, movedFrom) + src.slice(movedTo, lineTo);
        if (/^\s*(?:\[V:[^\]]*\]\s*)?$/.test(rest)) {
          const blockEnd = verses.length ? verses[verses.length - 1].line.to : lineTo;
          // The line and its break: the one after it, or the one before
          // when it is the last line of the score.
          if (blockEnd < src.length) edits.push({ from: lineFrom, to: blockEnd + 1, insert: "" });
          else edits.push({ from: Math.max(0, lineFrom - 1), to: blockEnd, insert: "" });
        } else {
          edits.push({ from: movedFrom, to: movedTo, insert: "" });
        }
      }

      // The fields between the two lines, in this voice's stretch of the
      // text: written into the moved bars, where they go on taking effect at
      // the same note, and taken off their own lines.
      let fields = [];
      if (other || !up) {
        const otherMusic = other ? voiceOn(src, other.elems) : [];
        let gapFrom;
        let gapTo;
        if (up) {
          gapFrom = lineEnd(src, other.elems[otherMusic[otherMusic.length - 1]].endChar - 1) + 1;
          gapTo = lineFrom;
        } else if (other) {
          gapFrom = (verses.length ? verses[verses.length - 1].line.to : lineTo) + 1;
          gapTo = lineStart(src, other.elems[otherMusic[0]].startChar);
        } else {
          gapFrom = gapTo = 0;
        }
        const between = linesBetween(src, gapFrom, gapTo);
        let lastVoice = -1;
        between.forEach(function (line, i) {
          if (line.kind === "voice") lastVoice = i;
        });
        between.forEach(function (line, i) {
          if (line.kind === "field" && /^T:/.test(line.text)) failed = failed || "title";
          if (line.kind === "continued" || line.kind === "symbols") failed = failed || "lyrics";
          if (line.kind !== "field" || !INLINE_FIELD.test(line.text)) return;
          // Before the first V: of an interleaved stretch the field is the
          // other voices' as much as this one's; past the last it is this
          // voice's own, and the only kind carried.
          if (lastVoice >= 0 && i < lastVoice) {
            failed = failed || "fields";
            return;
          }
          fields.push("[" + line.text.replace(/\s+$/, "") + "]");
          edits.push({ from: line.from, to: Math.min(src.length, line.to + 1), insert: "" });
        });
      }
      if (failed) return;
      const inline = fields.join("");

      // The music, put where it goes.
      let otherVerses = [];
      let otherElems = [];
      let otherIndexes = [];
      if (other) {
        otherElems = other.elems;
        otherIndexes = voiceOn(src, otherElems);
        const otherLineTo = lineEnd(src, otherElems[otherIndexes[otherIndexes.length - 1]].endChar - 1);
        otherVerses = wordsUnder(src, otherLineTo);
      }
      if (up) {
        const endEl = otherElems[otherIndexes[otherIndexes.length - 1]];
        const at = trimEnd(src, endEl.endChar, endEl.startChar);
        edits.push({ from: at, to: at, insert: " " + inline + moved });
      } else if (other) {
        const headLine = lineStart(src, otherElems[otherIndexes[0]].startChar);
        // Before the fields at the head of the line below: they took effect
        // where its music began, which is after the bars coming down now.
        const at = lineHead(src, headLine);
        // An ending the line below opens at its head (`[1`, what splitEnding
        // leaves) is opened again by the barline the moved bars end on, as
        // `|1`: the move that took the two apart, made backwards.
        const head = otherElems[otherIndexes[0]];
        const opened = /^\[([0-9][0-9,\-]*)[ \t]*/.exec(src.slice(at, head.endChar + 8));
        if (
          opened &&
          !inline &&
          head.el_type === "bar" &&
          head.type === "bar_invisible" &&
          head.startEnding &&
          trimStart(src, head.startChar, head.endChar) === at &&
          last.el_type === "bar" &&
          !last.startEnding &&
          /(^|[^:|\]])\|$/.test(moved)
        ) {
          moved += opened[1];
          edits.push({ from: at, to: at + opened[0].length, insert: "" });
        }
        const first = headBarline(otherElems, otherIndexes);
        if (counted && first >= 0 && last.el_type === "bar" && trimStart(src, otherElems[first].startChar, otherElems[first].endChar) === at) {
          edits.push({ from: at, to: trimStart(src, at + 1, src.length), insert: "" });
        }
        // Back on lines of their own only where there is one voice: a field
        // line in the body of a tune with several is read by abcjs for all of
        // them (measured: an [M:2/4] of the first voice taken to its own line
        // put the second voice's opening bars in 2/4).
        const lead = every.length === 1 ? leadingFields(moved) : { fields: [], rest: moved };
        if (lead.fields.length && !src.slice(headLine, at).trim()) {
          const above = lead.fields.join("\n") + "\n";
          if (headLine === at) {
            edits.push({ from: at, to: at, insert: above + lead.rest + " " + inline });
          } else {
            edits.push({ from: headLine, to: headLine, insert: above });
            edits.push({ from: at, to: at, insert: lead.rest + " " + inline });
          }
        } else {
          edits.push({ from: at, to: at, insert: moved + " " + inline });
        }
      }

      // The lyrics, verse by verse. Each verse of this line is cut where
      // the moved bars end or begin, and the piece goes to the same verse of
      // the other line, which is padded with a `*` for each of its own notes
      // it had nothing for, so the piece lands on the moved notes and on
      // nothing before them.
      const verseCount = Math.max(verses.length, otherVerses.length);
      const newVerses = [];
      for (let j = 0; j < verseCount && !failed; j++) {
        const read = reads[j] || readVerse(null, elems);
        // The tokens the moved notes take.
        const mine = [];
        read.taker.forEach(function (i, k) {
          if (moving.indexOf(i) >= 0) mine.push(k);
        });
        if (!read.clean) {
          // Tokens nothing takes: harmless at the end of a verse that stays
          // where it is, and wrong anywhere they would be followed by more.
          const looseMoves = up ? whole : true;
          if (looseMoves || mine.length) {
            failed = "lyrics";
            break;
          }
        }
        let piece = "";
        let cutFrom = -1;
        let cutTo = -1;
        if (mine.length && read.verse) {
          const tokens = read.tokens;
          const a = tokens[mine[0]];
          const b = tokens[mine[mine.length - 1]];
          // A token that shares its character with the one before (a
          // syllable ending in `_`, and the hold it pushes) is cut there by
          // writing the character on both sides.
          piece = read.verse.text.slice(a.from, b.to).trim();
          cutFrom = a.from;
          cutTo = b.to;
          if (mine[0] > 0 && tokens[mine[0] - 1].to > a.from) cutFrom = tokens[mine[0] - 1].to;
        }
        // The moved notes the verse had nothing for, after its last piece.
        const tail = noteCount(
          elems,
          moving.filter(function (i) {
            let taken = false;
            read.taker.forEach(function (k) {
              if (k >= i) taken = true;
            });
            return !taken;
          })
        );
        if (up) {
          // Onto the end of the verse above, padded out to its last note.
          const otherRead = readVerse(otherVerses[j] || null, otherElems);
          if (!otherRead.clean) {
            failed = "lyrics";
            break;
          }
          if (!piece) continue;
          const pad = untaken(otherRead, otherElems, otherIndexes);
          const skip =
            bareBar(otherRead, otherElems, otherIndexes[otherIndexes.length - 1]) &&
            opensWithSkip(read.tokens.slice(mine[0]));
          const add = (pad ? stars(pad) + " " : "") + (skip ? "| " : "") + piece;
          if (otherVerses[j]) {
            const v = otherVerses[j];
            edits.push({ from: v.to, to: v.to, insert: (v.to > v.from ? " " : "") + add });
          } else {
            newVerses.push({ index: j, text: add, under: "other" });
          }
        } else {
          // Onto the head of the verse below, padded over the moved notes
          // this verse gave nothing to, so the verse below starts on its own
          // first note as before.
          const skip =
            otherVerses[j] &&
            bareBar(read, elems, moving[moving.length - 1]) &&
            opensWithSkip(lyricTokens(otherVerses[j].text))
              ? "|"
              : "";
          const lead = (piece ? [piece, tail ? stars(tail) : "", skip] : [stars(noteCount(elems, moving)), skip])
            .filter(function (part) {
              return part;
            })
            .join(" ");
          if (other) {
            if (otherVerses[j]) {
              const v = otherVerses[j];
              if (lead) edits.push({ from: v.from, to: v.from, insert: lead + (v.to > v.from ? " " : "") });
            } else if (piece) {
              newVerses.push({ index: j, text: lead, under: "other" });
            }
          } else if (piece) {
            newVerses.push({ index: j, text: piece, under: "new" });
          }
        }
        // What stays of this verse. A verse left with nothing goes, line and
        // all: abcjs gives an empty w: line to no note, so the verses under it
        // are read the same with or without it.
        if (piece && read.verse && !whole) {
          const v = read.verse;
          const base = v.from;
          let from;
          let to;
          if (up) {
            from = cutFrom;
            to = trimStart(v.text, cutTo, v.text.length);
          } else {
            from = trimEnd(v.text, cutFrom, 0);
            to = cutTo;
          }
          if (!(v.text.slice(0, from) + v.text.slice(to)).trim()) {
            const line = v.line;
            if (line.to < src.length) edits.push({ from: line.from, to: line.to + 1, insert: "" });
            else edits.push({ from: Math.max(0, line.from - 1), to: line.to, insert: "" });
          } else {
            edits.push({ from: base + from, to: base + to, insert: "" });
          }
        }
      }
      if (failed) return;
      // A verse the other line did not have: a line of its own under the
      // last verse it does have (or under its music), numbered by padding the
      // verses before it with stars.
      const underOther = newVerses.filter(function (v) {
        return v.under === "other";
      });
      if (underOther.length) {
        const otherLineTo = lineEnd(src, otherElems[otherIndexes[otherIndexes.length - 1]].endChar - 1);
        const anchor = otherVerses.length ? otherVerses[otherVerses.length - 1].line.to : otherLineTo;
        let text = "";
        for (let j = otherVerses.length; j <= underOther[underOther.length - 1].index; j++) {
          const v = underOther.filter(function (u) {
            return u.index === j;
          })[0];
          const pad = up ? noteCount(otherElems, otherIndexes) : 0;
          text += "\nw: " + (v ? v.text : stars(up ? pad : noteCount(elems, moving)));
        }
        edits.push({ from: anchor, to: anchor, insert: text });
      }
      if (!up && !other) {
        // Under the last line, a line of its own: the voice mark the line
        // opened with, the bars, and what the verses had for them.
        const mark = /^\s*(\[V:[^\]]*\])/.exec(src.slice(lineFrom, movedFrom));
        const lead = mark || every.length > 1 ? { fields: [], rest: moved } : leadingFields(moved);
        let text =
          "\n" +
          (lead.fields.length ? lead.fields.join("\n") + "\n" : "") +
          (mark ? mark[1] + " " : "") +
          lead.rest;
        const underNew = newVerses.filter(function (v) {
          return v.under === "new";
        });
        for (let j = 0; underNew.length && j <= underNew[underNew.length - 1].index; j++) {
          const v = underNew.filter(function (u) {
            return u.index === j;
          })[0];
          text += "\nw: " + (v ? v.text : stars(noteCount(elems, moving)));
        }
        const anchor = verses.length ? verses[verses.length - 1].line.to : lineTo;
        edits.push({ from: anchor, to: anchor, insert: text });
      }
      if (voice === ref) counts.push(bars.length);
    });
    if (failed) return refuse(failed);

    const out = apply(src, edits);
    if (out === null) return refuse("overlap");
    const moves = up ? (whole ? refBars.length : bar + 1) : whole ? refBars.length : refBars.length - bar;
    const layouts = {};
    for (let n = 0; n < here.length; n++) {
      const key = here[n].key;
      if (key !== ref.key && !counted) continue;
      const expect = systemBars(src, A, key, counted);
      if (!expect) return refuse("parse");
      expect[s] -= moves;
      if (target) expect[t] += moves;
      else expect.push(moves);
      layouts[key] = expect.filter(function (n) {
        return n > 0;
      });
    }
    const check = counted ? verify(A, src, out, null, layouts) : verify(A, src, out, ref.key, layouts[ref.key]);
    if (check) return refuse(check);
    return { source: out };
  }

  // The edits into the text, the last first so each lands where it was
  // measured. Two cuts that meet are one cut (a field line taken out just
  // above a line that goes whole); anything else that crosses is a fault of
  // the planning above. Two insertions at one point go in in the order they
  // were planned (the bars at the end of a line, then a verse written under
  // it). A score whose last line went keeps ending where it ended, on its
  // last character and not on a line break.
  function apply(src, edits) {
    edits.forEach(function (e, i) {
      e.seq = i;
    });
    const cuts = edits
      .filter(function (e) {
        return !e.insert && e.to > e.from;
      })
      .sort(function (a, b) {
        return a.from - b.from;
      });
    const merged = [];
    cuts.forEach(function (e) {
      const last = merged[merged.length - 1];
      if (last && e.from <= last.to) last.to = Math.max(last.to, e.to);
      else merged.push({ from: e.from, to: e.to, insert: "" });
    });
    const rest = edits.filter(function (e) {
      return e.insert || e.to === e.from;
    });
    const sorted = merged.concat(rest).sort(function (a, b) {
      return b.from - a.from || b.to - a.to || (b.seq || 0) - (a.seq || 0);
    });
    let out = src;
    let floor = Infinity;
    for (let i = 0; i < sorted.length; i++) {
      const e = sorted[i];
      if (e.to > floor) return null;
      // An insertion inside a cut would be cut with it.
      if (e.insert && merged.some(function (c) {
        return c.from < e.from && e.from < c.to;
      })) return null;
      out = out.slice(0, e.from) + e.insert + out.slice(e.to);
      floor = e.from;
    }
    if (!/\n$/.test(src)) out = out.replace(/\n+$/, "");
    return out;
  }

  // ---------- A bar added ----------
  //
  // The score mode's + (main.js), and the Ctrl+B and Alt+B of a cursor that
  // stands at the edge of its bar (insertBar): an empty bar at a barline, in
  // every voice of the line at once or in one, or at the head of a line. What
  // is written is the barline that closes it and nothing else, so the bar is
  // two barlines with nothing between them (`C | | G`), which is how abcjs
  // draws an empty bar (16 units across, measured 2026-11-08). It lasts
  // nothing and holds no rest: the owner's call of 2026-11-08, "quiero quitar
  // los silencios cuando se use Add bar". Until then it was written with the
  // rest of a bar as long as the bar in each voice (one rest where abcjs
  // knows how long the bar is, one for each group of a meter written as a
  // sum, the longest first where there was no meter to go by), and a bar no
  // meter could measure was refused ("Bar length unknown"). A bar with
  // nothing in it needs none of that, and the cursor stands in it for a note
  // to be written there (an empty stop, scoreTracks in main.js).
  //
  // The barline goes after the barline that closes the bar `at` is in, so
  // that barline keeps whatever it says (a repeat, an ending) and the new bar
  // is the one after it. The barline that ends a voice (`|]` or `||`, with
  // nothing after it in the tune) is the exception, since a bar after the
  // end of a tune is no bar of it: there the new barline goes in before it,
  // and it goes on ending the tune. A bar that no barline closes, the last of
  // a line written open (a tune with no barline in it, `C D E F`, or one that
  // stops without one) is closed by the new barline, and the bar after it is
  // the voice's open end, where a note is written next: `C D E F |`. Such a
  // tune had nowhere to be given a bar but its head (the owner's report,
  // 2026-09-30). At the head of a line the bar is between two barlines
  // written there, `| | C D E F |`, or after the one that opens the line
  // (`|: C` is given `|: | C`).
  //
  // `at` is a character of a note of the bar the barline closes, or that is
  // left open, or, with `where` "head", of the first bar of a line, for a bar
  // before it. With `where` "before" it is of any bar, for a bar before it,
  // past the barlines that open it: the + of a barline that closes no bar,
  // the second of `C | | G`, which is a barline all the same where the reader
  // sees one (the owner's report, 2026-10-02). With `own`, the bar goes into
  // the voice `at` is in and into no other, which no longer makes it longer
  // than the rest of its line, since it lasts nothing: it is how Ctrl+B and
  // Alt+B add one beside the cursor's bar. `own` may be a list of characters
  // as well, one of a note of each voice that is to take the bar on that line
  // beside the one `at` is in (the stretch chosen over voices, which the
  // owner's keys added a bar to from 2026-10-06 until they stopped doing so
  // on 2026-11-08). Returns { source, bar }, with `bar` where, in the new
  // source, the barline that opens the new bar in the voice `at` is in
  // begins: the cursor stands in the empty bar that barline opens, or at the
  // open end past it, and that barline is what names the place (`after` of a
  // stop in main.js). Or { refused }.
  function addBar(A, src, at, where, own) {
    if (!A || typeof A.parseOnly !== "function") return refuse("engine");
    const tune = parsed(A, src);
    if (!tune) return refuse("parse");
    const systems = tune.lines.filter(function (line) {
      return line.staff;
    });
    const found = placeAcross(systems, at);
    if (!found) return refuse("addPlace");
    const s = found.system;
    // The voices that take the bar: every one of the line, or the one `at`
    // is in, alone or with the ones the characters of `own` are in.
    let takers = null;
    if (own) {
      takers = [found.voice.key];
      const others = Array.isArray(own) ? own : [];
      for (let i = 0; i < others.length; i++) {
        const other = placeAcross(systems, others[i]);
        if (!other || other.system !== s) return refuse("addPlace");
        if (takers.indexOf(other.voice.key) < 0) takers.push(other.voice.key);
      }
    }
    const across = barsAcross(src, systems[s], function (voice) {
      return !takers || takers.indexOf(voice.key) >= 0;
    });
    const bar = barWith(across(found.voice), found.index);
    // Before the first bar of a line is at its head.
    const head = where === "head" || (where === "before" && bar === 0);
    const before = where === "before" && bar > 0;
    if (bar < 0 || (where === "head" && bar !== 0)) return refuse("addPlace");

    const plans = [];
    const lyrics = [];
    let failed = null;
    voicesOf(systems[s]).forEach(function (voice) {
      if (failed || (takers && takers.indexOf(voice.key) < 0)) return;
      const elems = voice.elems;
      const music = voiceOn(src, elems);
      const bars = across(voice);
      if (!music.length || bars.length <= bar) {
        failed = "addVoices";
        return;
      }
      const plan = { key: voice.key, run: head ? bars[0] : bars[bar] };
      if (head) {
        // Past a barline that opens the line (`|:`, an ending), or else past
        // the voice's mark and the fields written inline at the head, so the
        // new bar opens the line under the line's own meter and key.
        const opening = openingBar(elems, bars[0]);
        if (opening >= 0) {
          const el = elems[opening];
          plan.kind = "after";
          plan.last = opening;
          plan.pos = trimEnd(src, el.endChar, trimStart(src, el.startChar, el.endChar));
        } else {
          let pos = lineHead(src, lineStart(src, elems[music[0]].startChar));
          let field;
          while ((field = /^\[[KLMPQ]:[^\]]*\][ \t]*/.exec(src.slice(pos, pos + 200)))) pos += field[0].length;
          plan.kind = "head";
          plan.last = -1;
          plan.pos = pos;
        }
      } else if (before) {
        // Past the last barline before the bar's first note: one of its own
        // (`C | | G`, where abcjs gives the G's bar both), or the one that
        // closes the bar before it, where it has none.
        let opening = openingBar(elems, bars[bar]);
        const prev = bars[bar - 1];
        if (opening < 0 && elems[prev[prev.length - 1]].el_type === "bar") opening = prev[prev.length - 1];
        if (opening < 0) {
          failed = "addPlace";
          return;
        }
        const el = elems[opening];
        plan.kind = "after";
        plan.last = opening;
        plan.pos = trimEnd(src, el.endChar, trimStart(src, el.startChar, el.endChar));
      } else {
        // The barline that closes the bar: the first one after a note of it.
        const close = closingBar(elems, plan.run);
        if (close < 0) {
          // Open, and so the last bar of the voice on its line (barsOf): the
          // new barline goes in after the last thing written in it, an
          // inline field included, which stays in the bar it was written in.
          plan.kind = "open";
          plan.last = plan.run[plan.run.length - 1];
          const el = elems[plan.last];
          plan.pos = trimEnd(src, el.endChar, el.startChar);
        } else {
          const el = elems[close];
          const from = trimStart(src, el.startChar, el.endChar);
          if ((el.type === "bar_thin_thick" || el.type === "bar_thin_thin") && lastOfVoice(systems, voice.key, s, close)) {
            plan.kind = "end";
            plan.last = close - 1;
            plan.pos = from;
          } else {
            plan.kind = "after";
            plan.last = close;
            plan.pos = trimEnd(src, el.endChar, from);
          }
        }
      }
      // A tie from the note before into the one after would be cut by it,
      // and so would the voices laid over each other with `&` on this line,
      // which the barline would go into one of and not the other.
      if (tiedAcross(systems, voice.key, s, plan.last)) {
        failed = "addTie";
        return;
      }
      if (/&/.test(musicText(src, elems, music))) {
        failed = "addVoices";
        return;
      }
      // Two barlines at the head of a line that none opens, the one between
      // them being the new bar; one everywhere else.
      plan.bars = plan.kind === "head" ? 2 : 1;
      // The verses under the line make room for the new barlines
      // (lyricRoom). A symbol line is read against the notes as a verse is,
      // and is not rewritten here.
      const lineTo = lineEnd(src, elems[music[music.length - 1]].endChar - 1);
      const verses = wordsUnder(src, lineTo);
      const below = verses.length ? verses[verses.length - 1].line.to : lineTo;
      if (below < src.length && /^(?:s|\+):/.test(src.slice(below + 1, lineEnd(src, below + 1)))) {
        failed = "addLyrics";
        return;
      }
      verses.forEach(function (verse) {
        if (failed) return;
        const room = lyricRoom(readVerse(verse, elems), plan.last, plan.bars);
        if (room === null) failed = "addLyrics";
        else if (room) lyrics.push({ from: verse.from + room.at, to: verse.from + room.at, insert: room.text });
      });
      plans.push(plan);
    });
    if (failed) return refuse(failed);

    const out = written(src, plans, lyrics);
    if (!out) return refuse("addUnsafe");
    const check = verifyAdd(A, src, out.source, s, plans, found.voice.key);
    if (check) return refuse(check);
    const made = parsed(A, out.source);
    let opens = -1;
    plans.forEach(function (plan, n) {
      if (plan.key !== found.voice.key) return;
      const put = barsIn(made, out.source, out.spans[n], plan.key);
      if (!put) return;
      // The barline the new bar follows: the one it was put after, or the
      // first one put in where it goes before another or at a line's head.
      const first = plan.kind === "after" ? put.at[0] - 1 : put.at[0];
      const el = put.elems[first];
      if (el && el.el_type === "bar") opens = el.startChar;
    });
    if (opens < 0) return refuse("addUnsafe");
    return { source: out.source, bar: opens };
  }

  function parsed(A, src) {
    try {
      return (A.parseOnly(src) || [])[0] || null;
    } catch (e) {
      return null;
    }
  }

  // The system, the voice and the note a character of the source is in;
  // with `bars`, a barline as well when nothing follows it but a bar of
  // nothing: the barline that closes a voice, the last of it, which is what
  // the open end of a voice closed by a plain barline names (endStop in
  // main.js), and a barline with another straight after it, which is what
  // the empty bar between the two names (emptyStop there). What is put in
  // there goes in after it. A barline with music after it is no place still.
  function placeOf(systems, at, bars) {
    for (let i = 0; i < systems.length; i++) {
      const voices = voicesOf(systems[i]);
      for (let v = 0; v < voices.length; v++) {
        const elems = voices[v].elems;
        for (let e = 0; e < elems.length; e++) {
          const el = elems[e];
          const kind = el.el_type === "note" || (bars && el.el_type === "bar" && (lastOfVoice(systems, voices[v].key, i, e) || emptyBarAfter(elems, e)));
          if (kind && el.startChar <= at && at < el.endChar) return { system: i, voice: voices[v], index: e };
        }
      }
    }
    return null;
  }

  // placeOf, for a tool asked of a bar by the first note it has: the bar of
  // nothing of a voice, beside the music of the others, is named by the
  // barline that closes it, which is where the rest evenBars fills it with
  // stands in the drawing (barNotes and addSpots in main.js).
  function placeAcross(systems, at) {
    const found = placeOf(systems, at);
    if (found) return found;
    for (let i = 0; i < systems.length; i++) {
      const voices = voicesOf(systems[i]);
      for (let v = 0; v < voices.length; v++) {
        const elems = voices[v].elems;
        for (let e = 1; e < elems.length; e++) {
          if (elems[e].startChar === at && emptyBarAfter(elems, e - 1)) return { system: i, voice: voices[v], index: e };
        }
      }
    }
    return null;
  }

  function voiceIn(line, key) {
    return voicesOf(line).filter(function (v) {
      return v.key === key;
    })[0];
  }

  // Whether nothing of a voice comes after one of its elements in the tune.
  function lastOfVoice(systems, key, s, e) {
    for (let i = s; i < systems.length; i++) {
      const voice = voiceIn(systems[i], key);
      if (!voice) continue;
      for (let j = i === s ? e + 1 : 0; j < voice.elems.length; j++) {
        const type = voice.elems[j].el_type;
        if (type === "note" || type === "bar") return false;
      }
    }
    return true;
  }

  // Whether a barline of a voice has another straight after it on its line,
  // the bar between the two holding nothing. Any two do (`:| |:` written
  // apart as well, which abcjs draws 16 units apart like any other).
  function emptyBarAfter(elems, e) {
    const b = elems[e + 1];
    return !!b && elems[e].el_type === "bar" && b.el_type === "bar";
  }

  // Whether the last note of a voice at or before one of its elements (-1
  // for the head of the line, where it is the last note of the line above)
  // is tied into the next.
  function tiedAcross(systems, key, s, e) {
    for (let i = s; i >= 0; i--) {
      const voice = voiceIn(systems[i], key);
      if (!voice) continue;
      for (let j = i === s ? e : voice.elems.length - 1; j >= 0; j--) {
        const el = voice.elems[j];
        if (el.el_type !== "note" || el.rest) continue;
        return (el.pitches || []).some(function (pitch) {
          return !!pitch.startTie;
        });
      }
    }
    return false;
  }

  // The text a voice's music on a line is written in, its chord symbols,
  // annotations, decorations and comments left out.
  function musicText(src, elems, music) {
    const from = lineStart(src, elems[music[0]].startChar);
    const to = lineEnd(src, elems[music[music.length - 1]].endChar - 1);
    return src
      .slice(from, to)
      .replace(/%.*$/gm, "")
      .replace(/"[^"]*"|![^!]*!/g, "");
  }

  // The meter a voice is in just past one of its elements (-1 for the head
  // of the line): the last one its staff was given at the head of a line,
  // or the voice inline, up to there.
  function meterAt(systems, key, s, e) {
    const staff = Number(key.split("/")[0]);
    let meter = null;
    for (let i = 0; i <= s; i++) {
      const line = systems[i].staff[staff];
      if (line && line.meter) meter = line.meter;
      const voice = voiceIn(systems[i], key);
      if (!voice) continue;
      const last = i === s ? e : voice.elems.length - 1;
      for (let j = 0; j <= last && j < voice.elems.length; j++) {
        if (voice.elems[j].el_type === "meter") meter = voice.elems[j];
      }
    }
    return meter;
  }

  // What follows `z` for a rest `length` whole notes long where the unit is
  // `unit` long: `2`, `3/2`, `/2`, nothing for one unit; null where no power
  // of two up to 64 divides it into whole units.
  function restLength(length, unit) {
    if (!(unit > 0) || !(length > 0)) return null;
    const n = length / unit;
    for (let q = 1; q <= 64; q *= 2) {
      const p = Math.round(n * q);
      if (p > 0 && Math.abs(p - n * q) < 1e-6) return (p === 1 ? "" : String(p)) + (q === 1 ? "" : "/" + q);
    }
    return null;
  }

  // What a verse needs written for the barlines put in just past the element
  // `last` of its line (-1 for the head of the line), `bars` of them. The
  // first piece of the verse not taken before that point is offered to the
  // new barlines before the notes it went to. A syllable passes over them,
  // and so does a `*`, a `_` or a lone `-`, which the next note takes as it
  // did; a `|` would be taken by the first new barline, so pieces of their
  // own are written in front of it for the new barlines to take. { at, text }
  // for that, false for nothing to write, and null where it cannot be
  // written: a `|` sharing its character with the piece before it can have
  // nothing put between the two.
  function lyricRoom(read, last, bars) {
    let k = 0;
    while (k < read.taker.length && read.taker[k] >= 0 && read.taker[k] <= last) k++;
    if (k >= read.tokens.length) return false;
    const token = read.tokens[k];
    if (token.skip !== "bar") return false;
    if (k > 0 && read.tokens[k - 1].to > token.from) return null;
    return { at: token.from, text: new Array(bars + 1).join("| ") };
  }

  // The source with the barlines of each plan written, and the verses' room,
  // as { source, spans }: where the new text of each voice stands in it. Null
  // when the edits cross.
  function written(src, plans, lyrics) {
    const inserts = plans.map(function (plan) {
      if (plan.kind === "end") return "| ";
      if (plan.kind === "head") return "| | ";
      return " |";
    });
    const edits = lyrics.map(function (e) {
      return { from: e.from, to: e.to, insert: e.insert };
    });
    plans.forEach(function (plan, n) {
      edits.push({ from: plan.pos, to: plan.pos, insert: inserts[n] });
    });
    const source = apply(src, edits);
    if (source === null) return null;
    // Every edit is an insertion, so a point moves on by what went in
    // before it.
    const spans = plans.map(function (plan, n) {
      let shift = 0;
      edits.forEach(function (e) {
        if (e.from < plan.pos) shift += e.insert.length;
      });
      return { from: plan.pos + shift, to: plan.pos + shift + inserts[n].length };
    });
    return { source: source, spans: spans };
  }

  // The barlines written inside a span of a source, as abcjs read them: the
  // elements of the voice `key` on the first line to have one there, and the
  // indexes of those barlines among them. abcjs starts an element at the
  // spaces before it, which for a barline written after `[V:1] ` at the head
  // of a line are outside the span.
  function barsIn(tune, source, span, key) {
    let from = span.from;
    while (from > 0 && /[ \t]/.test(source.charAt(from - 1))) from--;
    let found = null;
    (tune ? tune.lines : []).forEach(function (line) {
      if (!line.staff || found) return;
      const voice = voiceIn(line, key);
      if (!voice) return;
      const at = [];
      voice.elems.forEach(function (el, i) {
        if (el.el_type === "bar" && el.startChar >= from && el.startChar < span.to) at.push(i);
      });
      if (at.length) found = { elems: voice.elems, at: at };
    });
    return found;
  }

  // ---------- A note written ----------
  //
  // The score mode's Enter and its figure keys (main.js): a head put on the
  // place the cursor stands on, at a step of the staff, a place being a
  // note, a chord or a rest of one voice. The owner asked for it on
  // 2026-10-02, and the same evening for it to build chords: Enter on a
  // note at another step adds a head to it, at the note's own length, and a
  // key of a figure on a note adds the head and gives the whole place that
  // figure (C a quarter, a G added with the eighth's key: `[CG]` an
  // eighth). On a rest a head asked for with no figure, which is the mode's
  // Enter there, is a note written as long as the rest (the owner's call of
  // 2026-10-03: "si hay un silencio y se da enter, la nota debe salir con la
  // duración del silencio"). A head is taken off by Delete (takeOut, below),
  // which calls this with `off`.
  //
  // A place written on changes itself and nothing beside it (the owner's
  // call of 2026-10-04: "Si se alarga o se encoge, todo lo demás queda igual,
  // el tiempo no se lo debe quitar a nadie. Es responsabilidad del usuario
  // corregir su compás"). A note made shorter leaves no rest and the bar
  // that much shorter (theirs already, 2026-10-02: "no quiero que se añada
  // silencio, el compás deberá quedarse incompleto"); one made longer leaves
  // the bar that much longer than its meter, the notes and the rests after
  // it coming later; and a note written on a rest takes the rest's place
  // whole, whatever the two last: a quarter on the rest of an empty bar
  // leaves a bar of one quarter ("al marcar 3 sale la negra y el compás
  // queda incompleto"), and a half on a quarter's rest a bar a quarter
  // longer. Until that day a place made longer took the room the meter left
  // in its bar and then the rests after it, and a note shorter than the
  // rest it was written on left the rests a musician would write for what
  // was over, so that a bar kept its length where it could; and until
  // 2026-10-03 a figure too long for the bar was refused ("No room in this
  // bar"). What is done with a bar badly filled is still to decide.
  //
  // What is written is the heads and the length. Everything else on the
  // place stays: its chord symbol, its decorations, its grace notes, the
  // slur it opens or closes, and each head kept as it was written, its
  // accidental with it; the heads of a chord are written from the lowest up.
  // Where the length stays the one it had, a head can be put on or taken
  // off a note inside a tuplet or a broken rhythm; a new length there is
  // refused. A note tied to another takes a new length, the tie staying on
  // it, and a note made a rest takes its ties with it, the one into it from
  // the note before taken off as its key takes it off (writeTie) and its
  // own going with its text, as Delete takes them (takeOut): abcjs holds no
  // tie on a rest (`C2- z2 C2` leaves the C's tie open, measured). A head
  // put on or taken off a tied place is refused: the tie would hold the new
  // head too, and abcjs draws a tie that finds no head of its pitch in the
  // next note on to the end of the staff (`[CE]2- C2`, measured). Under a
  // verse the verses are left as they are written, so the syllables after a
  // note made a rest move on by one, and those after a rest made a note
  // move back by one. The owner's call of 2026-12-17, the keys raw ("sí,
  // haz raw también esas teclas", after their "sin pasar la mano" for the
  // signs).
  //
  // With `keep`, as the keys wrote until that day, kept for the mode that
  // will look after the music (SCORE_KEEPS_MUSIC in main.js): a place with
  // a tie on it is refused, as what would be left tying what is no longer
  // the same note; and under a verse a note made a rest takes its syllables
  // with it (wordsRested), and a rest made a note is given none, every
  // other note keeping its own (wordsGiven).
  //
  // A note shorter than a quarter, written on a rest or given a new length,
  // is written against the one beside it, with no space between, when both
  // stand in the same beat: ABC beams the notes written together, and eight
  // eighths typed one by one would come out as eight flags otherwise. Not
  // against a note of a tuplet, whose beam is its own (a `d` made an eighth
  // before `(3efg` came out as `d)(3efg`). The spacing of anything else is
  // left as it was written.
  //
  // How a length is written is abcjs's to say, as for a bar added: the unit
  // in force is read off the note written there with none, and so is the
  // step a pitch is drawn at, which the clef in force decides (a `C` is the
  // ledger line under a treble staff and the second space of a bass one).
  //
  // `at` is a character of the place, and `note` is { step, duration, off }
  // for a head at a step of the staff as abcjs counts them (verticalPos):
  // put on, or with `off` taken off when the place has one there (the last
  // head of a place leaves a rest as long); or { rest: true, duration } for
  // the place made a rest. With no duration, the place keeps its own.
  // Returns { source, at, duration, rest }, with where the place begins in
  // the new source and whether it is a rest now, `same` when the place
  // already read so and nothing was written, or { refused }.
  const EPS = 1e-9;

  function writeNote(A, src, at, note, keep) {
    if (!A || typeof A.parseOnly !== "function") return refuse("engine");
    const tune = parsed(A, src);
    if (!tune) return refuse("parse");
    const systems = tune.lines.filter(function (line) {
      return line.staff;
    });
    const found = placeOf(systems, at);
    if (!found || !note) return refuse("notePlace");
    const s = found.system;
    const key = found.voice.key;
    const elems = found.voice.elems;
    const first = found.index;
    const el = elems[first];
    const music = voiceOn(src, elems);
    let run = null;
    barsOf(elems, music).forEach(function (bar) {
      if (bar.indexOf(first) >= 0) run = bar;
    });
    const parts = noteParts(src, el);
    if (!run || !parts) return refuse("noteUnsafe");
    const length = note.duration > 0 ? note.duration : el.duration;
    // `Z`, the rest of a whole bar: what follows it counts bars and is no
    // length, so it is written over as a new length is, and never when it
    // stands for more bars than one.
    const whole = !!el.rest && el.rest.type === "multimeasure";
    if (whole && (parts.length > parts.body || el.rest.text !== 1)) return refuse("noteUnsafe");
    const same = Math.abs(length - el.duration) < EPS;

    // The heads the place is to have: the ones it has, each as it is
    // written, with the one asked for put on, or taken off.
    const had = el.rest
      ? []
      : (el.pitches || []).map(function (pitch) {
          return { step: pitch.verticalPos, name: pitch.name };
        });
    const there = had.some(function (head) {
      return head.step === note.step;
    });
    let heads = had;
    if (note.rest) heads = [];
    else if (there && note.off) {
      heads = had.filter(function (head) {
        return head.step !== note.step;
      });
    } else if (!there && !note.off) {
      heads = had.concat([{ step: note.step, name: null }]);
    }
    heads = heads.slice().sort(function (x, y) {
      return x.step - y.step;
    });
    const rest = heads.length === 0;
    const kept = rest ? !!el.rest : !el.rest && heads.length === had.length;
    if (same && kept) return { source: src, at: el.startChar, duration: length, rest: rest, same: true };
    const tied = (el.pitches || []).some(function (pitch) {
      return !!pitch.startTie || !!pitch.endTie;
    });
    if (tied && !keep && rest) {
      // The ties into it first, each written and read back on its own
      // (untieInto); its own go with its text, below.
      const loose = untieInto(A, src, at);
      if (loose.refused) return loose;
      if (loose.source !== src) return writeNote(A, loose.source, loose.at, note, keep);
    } else if (tied && (keep || !kept)) {
      return refuse("noteTie");
    }
    // A note made a rest would leave a slur on it with one end: abcjs opens
    // none on a rest (measured: `(z2 D2)` draws no slur, the D keeping the
    // end of it), which the reading back cannot tell from the slur it was.
    if (
      rest &&
      !el.rest &&
      (el.startSlur ||
        el.endSlur ||
        (el.pitches || []).some(function (pitch) {
          return !!pitch.startSlur || !!pitch.endSlur;
        }))
    ) {
      return refuse("noteSlur");
    }
    // The voices laid over each other with `&` share the bar's time between
    // them, which is not counted here.
    if (/&/.test(musicText(src, elems, music))) return refuse("noteUnsafe");
    // A verse gives a syllable to every note and none to a rest. With `keep`,
    // a note made a rest gives up the syllables the verses gave it and every
    // other note keeps its own, the owner's call of 2026-10-15 for 0
    // (wordsRested); until then it was refused. A rest made a note is given
    // nothing, and every other note keeps its own as well, his call of
    // 2026-11-22 (wordsGiven); until then it was refused, also where no
    // syllable after it would have moved. Without `keep` the verses stay as
    // they are written (above).
    const sung = !!keep && !el.rest !== !rest && wordsBelow(src, elems, music);
    let words = { edits: [] };
    if (sung && !rest) words = wordsGiven(src, elems, music, first, 1, [{ el_type: "note", pitches: [] }]);
    else if (sung) words = wordsRested(src, elems, music, [first]);
    if (words.failed) return refuse(words.failed);
    const times = barTimes(elems, run);
    if (!same && times[first].tuplet) return refuse("noteUnsafe");
    // A chord is written again from its heads, which keep their pitch and
    // accidental and nothing else: a fingering or a length written inside
    // its brackets would be lost, or misread.
    const chord = src.charAt(parts.from) === "[";
    // A head's own tie inside the brackets goes with a chord made a rest.
    const inner = src.slice(parts.from + 1, parts.body - 1);
    if (chord && /[^=^_A-Ga-g,'0-9/\s]/.test(tied && rest ? inner.replace(/\.?-/g, "") : inner)) return refuse("noteUnsafe");

    // The text: the place's own, with the heads and the length written
    // anew, and nothing of what stands beside it.
    const meter = meterAt(systems, key, s, first);
    const from = el.startChar;
    const to = el.endChar;
    const own = src.slice(parts.body, parts.length);
    // A rest holds no tie: a tie of the note's own goes with it (above).
    let tail = src.slice(parts.length, trimEnd(src, el.endChar, parts.length));
    if (tied && rest) tail = tail.replace(/\.?-/g, "");
    const space = src.slice(trimEnd(src, to, parts.length), to);
    // With `verses`, the edits of the verses under the line made with it.
    function draft(body, size, join, verses) {
      let a = from;
      let b = to;
      let head = src.slice(from, parts.from);
      let end = space;
      if (join && join.before !== null) {
        a = join.before;
        head = src.slice(trimStart(src, from, parts.from), parts.from);
      }
      if (join && join.after !== null) {
        b = join.after;
        end = "";
      }
      if (verses && verses.length) return apply(src, [{ from: a, to: b, insert: head + body + size + tail + end }].concat(verses));
      return src.slice(0, a) + head + body + size + tail + end + src.slice(b);
    }

    // The note beside it that it is beamed to, on either side.
    const beat = beatOf(meter).length;
    const beatAt = function (time) {
      return Math.floor(time / beat + 1e-6);
    };
    const beamed = function (other) {
      return !!other && other.el_type === "note" && !other.rest && !!other.pitches && other.duration < 1 / 4 - EPS;
    };
    const join = { before: null, after: null };
    if (!rest && (!same || el.rest) && length < 1 / 4 - EPS) {
      const before = elems[first - 1];
      if (beamed(before) && times[first - 1] && !times[first - 1].tuplet && before.endChar === from && beatAt(times[first - 1].at) === beatAt(times[first].at)) {
        join.before = trimEnd(src, before.endChar, before.startChar);
      }
      const after = elems[first + 1];
      if (beamed(after) && times[first + 1] && !times[first + 1].tuplet && after.startChar === to && beatAt(times[first].at) === beatAt(times[first].at + length)) {
        join.after = trimStart(src, after.startChar, after.endChar);
      }
    }

    // A head put on is first written alone and with no length, for abcjs to
    // say at which step it draws the pitch and how long the unit is there.
    // The length a note had is kept as it was written, but on a chord, whose
    // brackets may hold lengths of their own.
    const fresh = heads.some(function (head) {
      return head.name === null;
    });
    const asWritten = same && !chord && !whole;
    let unit = null;
    let offset = 0;
    if (fresh || !asWritten) {
      const probe = parsed(A, draft(fresh ? pitchText(note.step) : "z", "", null));
      const seen = probe ? elementAt(probe, s, key, first) : null;
      if (!seen || seen.el_type !== "note") return refuse("noteUnsafe");
      if (fresh) {
        if (!seen.pitches || seen.pitches.length !== 1) return refuse("noteUnsafe");
        offset = seen.pitches[0].verticalPos - note.step;
      }
      unit = seen.duration;
    }
    const names = heads.map(function (head) {
      return head.name === null ? pitchText(head.step - offset) : head.name;
    });
    const body = rest ? "z" : names.length === 1 ? names[0] : "[" + names.join("") + "]";
    const size = asWritten ? own : restLength(length, unit);
    if (size === null) return refuse("noteUnsafe");
    const out = draft(body, size, join, words.edits);
    if (out === null) return refuse("noteUnsafe");
    const plan = { key: key, s: s, first: first, heads: heads, length: length, free: !keep, loose: tied && rest };
    const check = verifyNote(A, src, out, plan);
    // Under a verse what the reading back finds is said as it was before the
    // syllables went with a rest.
    if (check) return refuse(sung ? "noteLyrics" : check);
    const made = parsed(A, out);
    const now = made ? elementAt(made, s, key, first) : null;
    if (!now) return refuse("noteUnsafe");
    return { source: out, at: now.startChar, duration: length, rest: rest };
  }

  // Whether a line of words or of symbols is read against the music of a
  // voice's line: straight under it, or past the lines abcjs reads past
  // there, as the verses are read (linesUnder). Until the second reading of
  // 0 under a verse (2026-10-15) only a line straight under the music was
  // seen, and a note made a rest or taken out at the end of its line left
  // the syllable of a verse past such a line written under no note.
  function wordsBelow(src, elems, music) {
    const lineTo = lineEnd(src, elems[music[music.length - 1]].endChar - 1);
    return lineTo < src.length && linesUnder(src, lineTo + 1).found;
  }

  // ---------- A place put in ----------
  //
  // The score mode's Ctrl and Alt with a figure's key or 0 (main.js): a new
  // place put in beside the one the cursor stands on, before it (Ctrl) or
  // after it (Alt), in the same bar, which is that much longer. With a
  // figure's key it is a note of that figure at the cursor's step, and with
  // 0 a rest of the figure kept: the owner's asks of 2026-10-02, "Control 0
  // 1 2 inserta un silencio redonda blanca etc a la derecha/izquierda en el
  // mismo compás", and of the day after, "Ctrl/Alt 0...7 inserta silencio
  // ...[notas]... a la izquierda/derecha" (my first reading had every one of
  // the keys put a rest in, which the owner's own try of Alt+4 beside a
  // `[CE]` set right). With Shift as well the figure's key puts a rest of
  // its own figure in, the owner's keys of 2026-10-06 ("ctrl/alt shift
  // [numero] añade silencio a la izquierda/derecha"). The bar may come out
  // longer than its meter: what is put in is time, and a bar left too long,
  // as one left short, is the reader's to settle.
  //
  // It goes in after everything written on the place (the close of a slur,
  // a tie, the mark of a broken rhythm), or before everything written on it
  // (a chord symbol, a decoration, the opening of a slur or of a tuplet),
  // set apart by a space on either side. A note shorter than a quarter is
  // written against the note beside it instead, when both stand in the same
  // beat and nothing is written between them, as a note written on a rest
  // is (writeNote): eighths put in one after the other come out beamed.
  // Between two tied notes it goes in, and the tie written on the first
  // ties it to the new place, which is what the text then says (`C2- E2
  // C2`); under a verse the verses stay as they are written, so it takes
  // the syllable the note after it had, and the syllables after it move on
  // by one. The owner's call of 2026-12-17, the keys raw. A tuplet that
  // would take it in, or a broken rhythm that would pair with it (`C>`
  // before `D` is a dotted C and a short D), the reading back finds, and
  // refuses. With `keep`, as until then (SCORE_KEEPS_MUSIC in main.js): a
  // tie it would cut is refused, and under a verse it is given nothing,
  // every other note keeping its syllable (wordsGiven).
  // How its length is written, and at which step a pitch is drawn, are read
  // off the place put there with no length, as for a note written.
  //
  // `at` is a character of the place, `what` is { step, duration } for a
  // note at a step of the staff or { rest: true, duration } for a rest, and
  // `side` "after" or "before". After, `at` may be a character of the plain
  // barline that closes a voice, where the voice's open end stands since
  // the owner's call of 2026-11-08 (endStop in main.js): the place is the
  // first of a new bar, and is beamed to nothing. Returns { source, at },
  // with where the new place begins in the new source, or { refused }.
  function insertPlace(A, src, at, what, side, keep) {
    if (!A || typeof A.parseOnly !== "function") return refuse("engine");
    const tune = parsed(A, src);
    if (!tune) return refuse("parse");
    const systems = tune.lines.filter(function (line) {
      return line.staff;
    });
    const found = placeOf(systems, at, side !== "before");
    const length = what ? what.duration : 0;
    if (!found || !(length > 0)) return refuse("notePlace");
    const s = found.system;
    const key = found.voice.key;
    const elems = found.voice.elems;
    const first = found.index;
    const el = elems[first];
    const barline = el.el_type === "bar";
    const music = voiceOn(src, elems);
    let run = null;
    barsOf(elems, music).forEach(function (bar) {
      if (bar.indexOf(first) >= 0) run = bar;
    });
    if (!run) return refuse("noteUnsafe");
    if (/&/.test(musicText(src, elems, music))) return refuse("noteUnsafe");
    const after = side !== "before";
    const rest = !!what.rest;
    // Between two tied notes.
    const parted = (el.rest ? [] : el.pitches || []).some(function (pitch) {
      return after ? !!pitch.startTie : !!pitch.endTie;
    });
    if (keep && parted) return refuse("noteTie");
    const from = trimStart(src, el.startChar, el.endChar);
    const pos = after ? trimEnd(src, el.endChar, from) : from;

    // The notes on either side it is beamed to: where each one's text ends,
    // or begins, for the new one to be written against.
    const times = barTimes(elems, run);
    const beat = beatOf(meterAt(systems, key, s, first)).length;
    const beatAt = function (time) {
      return Math.floor(time / beat + 1e-6);
    };
    const begins = barline ? 0 : times[first].at + (after ? times[first].length : 0);
    const beamed = function (i) {
      const other = elems[i];
      return run.indexOf(i) >= 0 && other.el_type === "note" && !other.rest && !!other.pitches && other.duration < 1 / 4 - EPS && !times[i].tuplet;
    };
    let left = null;
    let right = null;
    if (!barline && !rest && length < 1 / 4 - EPS) {
      const p = after ? first : first - 1;
      if (beamed(p) && beatAt(times[p].at) === beatAt(begins)) {
        const parts = noteParts(src, elems[p]);
        const end = trimEnd(src, elems[p].endChar, elems[p].startChar);
        if (parts && parts.length === end) left = end;
      }
      const n = after ? first + 1 : first;
      if (beamed(n) && beatAt(begins) === beatAt(begins + length)) {
        const parts = noteParts(src, elems[n]);
        const head = trimStart(src, elems[n].startChar, elems[n].endChar);
        if (parts && parts.from === head) right = head;
      }
    }
    const spaced = function (i) {
      return i >= 0 && i < src.length && !/\s/.test(src.charAt(i)) ? " " : "";
    };
    const a = !after && left !== null ? left : pos;
    const b = after && right !== null ? right : pos;
    const lead = left !== null ? "" : after ? " " : spaced(pos - 1);
    const tail = right !== null ? "" : after ? spaced(pos) : " ";
    // Under a verse, what the new place is given there, nothing, written
    // with it (wordsGiven). Where the verses cannot be read here, it goes in
    // with them as they are, and the reading back says whether any syllable
    // moved.
    const index = after ? first + 1 : first;
    const words = keep ? wordsGiven(src, elems, music, index, 0, [rest ? { el_type: "note", rest: { type: "rest" } } : { el_type: "note", pitches: [] }]) : { edits: [] };
    const verses = words.failed ? [] : words.edits;
    const draft = function (text) {
      if (verses.length) return apply(src, [{ from: a, to: b, insert: lead + text + tail }].concat(verses.map(function (e) {
        return { from: e.from, to: e.to, insert: e.insert };
      })));
      return src.slice(0, a) + lead + text + tail + src.slice(b);
    };

    const probe = parsed(A, draft(rest ? "z" : pitchText(what.step)));
    const seen = probe ? elementAt(probe, s, key, index) : null;
    if (!seen || seen.el_type !== "note" || !!seen.rest !== rest) return refuse("noteUnsafe");
    // Raw, between two tied notes: the tie of the note before comes off
    // where it cannot end on the new place (untieBroken), with the edits
    // the place goes in with.
    if (!keep && parted) {
      const off = untieBroken(src, after ? el : tieNeighbour(systems, key, s, first, "before").el, seen);
      if (!off) return refuse("noteTie");
      off.forEach(function (e) {
        verses.push(e);
      });
    }
    let offset = 0;
    if (!rest) {
      if (!seen.pitches || seen.pitches.length !== 1) return refuse("noteUnsafe");
      offset = seen.pitches[0].verticalPos - what.step;
    }
    const size = restLength(length, seen.duration);
    if (size === null) return refuse("noteUnsafe");
    const out = draft((rest ? "z" : pitchText(what.step - offset)) + size);
    if (!keep && openTies(A, out, key) > openTies(A, src, key)) return refuse("noteTie");
    const plan = { key: key, s: s, first: first, side: after ? "after" : "before", length: length, step: rest ? null : what.step, opens: barline, free: !keep, loose: parted };
    const check = verifyInsert(A, src, out, plan);
    if (check) return refuse(keep && wordsBelow(src, elems, music) ? "noteLyrics" : check);
    const made = parsed(A, out);
    const put = made ? elementAt(made, s, key, index) : null;
    if (!put) return refuse("noteUnsafe");
    return { source: out, at: put.startChar };
  }

  // ---------- A barline put in ----------
  //
  // The score mode's Ctrl+B and Alt+B (main.js): a plain barline put in just
  // before the place the cursor stands on (Ctrl) or just after it (Alt), in
  // that voice alone. The owner's keys of 2026-11-08, "Ctrl/Alt + b
  // añadirá la barra a la izquierda/derecha de donde el cabezal esté
  // situado", and the example that set my first reading of them right
  // (a bar of rest beside the cursor's bar, which those keys put in for an
  // hour): "Ctrl+B inserte la barra justo a la izquierda de donde está el
  // cabezal: A2 | B2 c2". Nothing else moves: the bar it cuts leaves two,
  // each as long as what it holds, for the reader to settle against the
  // meter, as a place put in leaves its bar longer (insertPlace).
  //
  // It goes where a place would go in (insertPlace): before everything
  // written on the place, or after everything written on it, set apart by
  // a space on either side, which ends a beam across it as well. Read back,
  // the voice has every element it had, each as it was, and one plain
  // barline more just there, and every other voice reads as it did. Inside
  // a tuplet or a broken rhythm it goes in all the same (`(3A | Bc` and
  // `A> | B` read and sound as they did without it, measured on abcjs
  // 6.7.0), and so it does between an accidental and a later note of its
  // bar that read it, which reads it no longer (`^F2 | F2`): the owner's
  // call of 2026-12-17, the keys raw. Under a verse the verses stay as they
  // are written.
  //
  // With `keep`, as until then (SCORE_KEEPS_MUSIC in main.js): a tuplet or
  // a broken rhythm it would cut is refused ("barTuplet", "barRhythm"), and
  // so is a barline that makes the synth play another note, between an
  // accidental and a later note of its bar that it carries to
  // ("barAccidental"; `^F2 F2` would become F sharp and F).
  //
  // Where a barline stands there already, with nothing between it and the
  // place but what is no note, the cursor is at the edge of its bar and the
  // key adds a bar there: an empty one beside the cursor's, on the side the
  // key names, which is what the owner asked for on 2026-11-08 ("si al final
  // de un compás el cabezal está ... C | y se presiona Alt+B, deben aparecer
  // cuantos compases se añadan ... C | | y en cada uno el cabezal debe
  // moverse adentro del compás") and which Ctrl+B does at the head of a bar
  // by the same token (addBar, in the cursor's voice alone). Before the
  // first note of a voice, where no barline can close a bar, it is the empty
  // bar at the head of the line. Until then these were "barThere" and
  // "barHead".
  //
  // `at` is a character of the place, or of the barline the cursor stands
  // after where it has no place: the plain barline that closes the voice
  // (its open end, endStop in main.js) or a barline with another straight
  // after it (the empty bar between the two, emptyStop). There the key puts
  // a plain barline just after that one, which cuts nothing: the bar the
  // cursor stands in is between the two and the new barline falls inside it,
  // and the barline named in the answer is the one that opens the bar the
  // cursor goes to: the one the cursor stood after with Ctrl, the new one
  // with Alt. `side` is "after" or "before". Returns { source }, or with a
  // bar added { source, bar } (addBar's), or { refused }.
  function insertBar(A, src, at, side, keep) {
    if (!A || typeof A.parseOnly !== "function") return refuse("engine");
    const tune = parsed(A, src);
    if (!tune) return refuse("parse");
    const systems = tune.lines.filter(function (line) {
      return line.staff;
    });
    const found = placeOf(systems, at, true);
    if (!found) return refuse("notePlace");
    const s = found.system;
    const key = found.voice.key;
    const elems = found.voice.elems;
    const first = found.index;
    const el = elems[first];
    const music = voiceOn(src, elems);
    if (/&/.test(musicText(src, elems, music))) return refuse("noteUnsafe");
    const after = side !== "before";
    if (el.el_type === "bar") {
      // The barline that ends the tune is no place for a bar after it.
      if ((el.type === "bar_thin_thick" || el.type === "bar_thin_thin") && lastOfVoice(systems, key, s, first)) return refuse("barThere");
      const from = trimStart(src, el.startChar, el.endChar);
      const pos = trimEnd(src, el.endChar, from);
      const out = src.slice(0, pos) + " |" + src.slice(pos);
      const check = verifyBar(A, src, out, { key: key, s: s, first: first, side: "after", free: !keep });
      if (check) return refuse(check);
      // The bar the cursor goes to: the one after the barline it stood
      // after with Ctrl, which is still that barline's, and with Alt the
      // one the new barline opens.
      const made = parsed(A, out);
      const put = made ? elementAt(made, s, key, first + 1) : null;
      if (after && !put) return refuse("noteUnsafe");
      return { source: out, bar: after ? put.startChar : el.startChar };
    }
    const next = besideIn(systems, key, s, first, after);
    // At the edge of its bar, or before the first note of the voice: a bar
    // of nothing is added beside the cursor's, in its voice.
    if (next === "bar" || (!next && !after)) return addBar(A, src, at, after ? "after" : "before", true);
    // With `keep`, a tuplet it would cut and a broken rhythm it would stand
    // inside are refused, though abcjs reads them as they were (`(3A | Bc`,
    // `A> | B`, both read back the same): music no engraver sets, and the
    // export's ABC goes to more readers than abcjs.
    if (keep && cutsTuplet(elems, first, after)) return refuse("barTuplet");
    const from = trimStart(src, el.startChar, el.endChar);
    const pos = after ? trimEnd(src, el.endChar, from) : from;
    if (keep && /[<>]$/.test(src.slice(lineStart(src, pos), pos).replace(/\s+$/, ""))) return refuse("barRhythm");
    const lead = pos > 0 && !/\s/.test(src.charAt(pos - 1)) ? " " : "";
    const tail = pos < src.length && !/\s/.test(src.charAt(pos)) ? " " : "";
    const out = src.slice(0, pos) + lead + "|" + tail + src.slice(pos);
    const check = verifyBar(A, src, out, { key: key, s: s, first: first, side: after ? "after" : "before", free: !keep });
    if (check) return refuse(keep && check === "noteUnsafe" && wordsBelow(src, elems, music) ? "noteLyrics" : check);
    return { source: out };
  }

  // The barline of a bar's own that opens it: the last before its first
  // note, or of a bar of nothing (columnsOf) the last but the one that
  // closes it. -1 for a bar opened by the barline that closes the one
  // before.
  function openingBar(elems, run) {
    const empty = !hasNote(elems, run);
    let opening = -1;
    for (let k = 0; k < run.length && elems[run[k]].el_type !== "note"; k++) {
      if (elems[run[k]].el_type === "bar" && !(empty && run[k] === closingBar(elems, run))) opening = run[k];
    }
    return opening;
  }

  // The barline that closes a bar: the first one after a note of it, or of
  // a bar of nothing its last.
  function closingBar(elems, run) {
    if (!hasNote(elems, run)) {
      const bars = run.filter(function (i) {
        return elems[i].el_type === "bar";
      });
      return bars.length ? bars[bars.length - 1] : -1;
    }
    let seen = false;
    for (let k = 0; k < run.length; k++) {
      const el = elems[run[k]];
      if (el.el_type === "note") seen = true;
      else if (el.el_type === "bar" && seen) return run[k];
    }
    return -1;
  }

  function isRepeat(el, side) {
    if (!el || el.el_type !== "bar") return false;
    return side === "start" ? el.type === "bar_left_repeat" || el.type === "bar_dbl_repeat" : el.type === "bar_right_repeat" || el.type === "bar_dbl_repeat";
  }

  // A repeat put on, or taken off, at one side of the cursor's place:
  // ---------- A tie put on or taken off ----------
  //
  // The score mode's Ctrl+L and Alt+L (main.js), and on a Mac Control+L and
  // Option+L (sideOf there): the owner's keys of 2026-11-22, after the sheet
  // of three ways (design/design-tie-keys.html): "si uno está escribiendo la
  // pieza y está parado en un C de negra, primero el usuario hará option 3
  // y luego, con el cursor, tendrá que ligar hacia atrás. Esto hace que me
  // incline más hacia la opción control y option para ligar hacia los
  // lados", and "me parece más lógico usar L" (the letter Guitar Pro ties
  // with). The cursor's note tied to the note before it (`side` "before")
  // or after it ("after") in its voice, across barlines and lines; the same
  // key where the two are tied already takes the tie off.
  //
  // The head at the cursor's step (`step`), as the signs take it; with
  // `whole`, every head the two have at the same place on the staff, a
  // chord tied whole, which the editor asks for when a stretch is chosen
  // (the owner's "que el acorde se ligue si se marca completo con Shift →").
  //
  // The tie, and no sign on any note, which is all the keys do: the owner's
  // call of 2026-12-17, "que control option L solo pongan o quiten la
  // ligadura, sin modificar ninguna nota". `^F4 | ^F2 F2` tied is
  // `^F4- | ^F2 F2`, and `^F4- | F4` with its tie off `^F4 | F4`, whatever
  // abcjs sounds then. A single note is tied to the note beside it whatever
  // that note is, another pitch or another sign (`F4- G4`, `^F4- | =F4`),
  // and across a repeat's barline, all of which abcjs draws. Refused is the
  // tie that cannot be put: on a place with no note beside it on that side;
  // and from a chord, whose head has to find its own in the next note, at
  // the same place of it where the tie is the head's own (tieOrder), since
  // abcjs draws any other on to the end of the staff (`[DG-]4 G4`, seen on
  // 6.7.0). The note a head's own tie goes into is still written as a chord
  // of one (`[G-Bd]4 [G]4`, below), for the same reason, which is the same
  // note; the key pressed again gives its text back (scoreLastTie in
  // main.js).
  //
  // With `keep`, the tie and what keeps the music sounding as it did, the
  // keys' way from 2026-11-22 to 2026-12-17: kept whole, as writeSign's, for
  // the mode that will look after the music (SCORE_KEEPS_MUSIC in main.js),
  // and in use by Delete on a tied note (untieHead). The rest of this
  // comment is of `keep`, but for where the `-` is written.
  //
  // A tie joins only the same note (ABC 2.1, 4.11): one at the same place
  // on the staff that sounds the same before it is tied, or one with no
  // sign of its own, which the tie gives the sound of the note it is tied
  // from. The owner's call of 2026-11-24, after a musician the owner asked
  // found the sharp on the note tied to redundant: `^F4 | ^F4` and
  // `^F4 | F4` are both tied, "así el usuario tendrá las dos formas", and
  // the second sounds one F sharp, as abcjs carries a sign across a barline
  // to the note tied to, and to it alone (measured on 6.7.0, ligaduras.mdm,
  // section 6). A sign of its own that sounds otherwise makes it another
  // note, refused, though abcjs would hold the first over it (`^F4- | =F4`
  // and `^F4- | _F4` sound one F sharp, measured): the natural too, in the
  // owner's words "si la nota tiene becuadro, que no deje ligar, el usuario
  // tiene que quitárselo y entonces podrá ligar". So is a note a key
  // changed between the two gives another sign (`B4 | [K:F] B4`, on which
  // abcjs would hold a B natural drawn under the flat, measured), and one
  // tied on into a note that wears a sign of its own (`^F4 | F4- | =F4`,
  // where abcjs would sound the natural written as an F sharp). The sound
  // a tie gives goes to that note alone, each time it is played, and abcjs
  // holds a tie into an ending into the first note of each ending after it
  // that opens on the pitch: a head the tie, or the chain it goes on into,
  // would carry into an ending so is left untied, a note nobody tied not
  // to be given a sign (`|: G4 ^F4 |1 F8 :|2 F8 |]`, and
  // `|: G8 | ^F8 | F8- |1 F8 :|2 =F8 |]`, which abcjs would play with the
  // second ending's F sharp, measured), and the check refuses it besides.
  // Refused as well where the note beside it is a rest or there is none,
  // and across a repeat's barline (`:|`, `|:`, `::`), which abcjs plays
  // wrong (ligaduras.mdm, section 14); into an ending it goes, and abcjs
  // holds it into each.
  //
  // What is written is the tie, and a sign only where a note after the one
  // tied to would sound otherwise (`^F4- | ^F2 ^F2`, below): a `-` right
  // after the note's length, where abcjs reads it before a broken rhythm's
  // mark and before a slur's close (`A->B`, `A2-)`; `A2)-` it warns of), or
  // after each head's own in a chord where not every head is to be tied
  // (`[G-Bd]4`), the note it goes into written as a chord of one where it
  // is a single note, which is how abcjs reads that tie. A verse under it
  // is left as it is (the owner's "dejar la
  // letra como está", 2026-11-22), though a note tied to has no syllable
  // sung of its own: ABC gives one to every note, tied or not (5.1). A tie
  // taken off takes its `-`, with the dot of a dotted one (`.-`, which abcjs
  // reads as the second note's text); off a chord tied whole the heads that
  // stay tied are given a `-` of their own. Where the note tied to sounded
  // a sign only by the tie, carried from the other side of a barline, the
  // sign is written on it, so it sounds as it did (writeSign, which keeps
  // the notes after it in its bar at their pitch).
  //
  // With `bare`, a tie taken off a note about to be taken out (untieHead):
  // nothing is written on that note, and what it sounds is not read back,
  // the note going.
  //
  // A tie refused with heads carried is tried again with the heads that
  // sound the same alone, and that tie, where it is not refused, is the
  // one written: the heads tied until this round are tied still where the
  // ones carried cannot be (a chord whose heads would all be tied, and so
  // given the chord's one tie, which abcjs holds by pitch into the second
  // ending's first note, `|: c4 [^F^A]4 |1 [^FA]4 G4 :|2 F4 G4 |]`, where
  // the F alone had been tied: found by the second reading's second look).
  // The first refusal is the one said.
  //
  // With `drop`, where in `src` the signs stand that the tie being taken
  // off had put on the notes after the note it tied to (below), as the
  // editor kept them (scoreTieSigns in main.js): each taken off again where
  // its note reads the same without it. The owner's ask of 2026-11-24, of
  // `^F4 | ^F2 F2` tied and the tie taken off: "debe retornar a como estaba
  // antes a menos que el usuario haya tenido desde el principio el
  // sostenido puesto en la última nota". A sign the editor does not know
  // to be the tie's stays, its note sounding the same.
  //
  // `at` is a character of the cursor's place. Returns { source, at,
  // wrote }, `at` where the place begins in the new source and `wrote`
  // where in it the signs a tie put on stand, or { refused }.
  function writeTie(A, src, at, step, side, whole, bare, drop, keep) {
    const out = tieWith(A, src, at, step, side, whole, bare, true, drop, keep);
    if (!out.refused || !keep) return out;
    const plain = tieWith(A, src, at, step, side, whole, bare, false, drop, keep);
    return plain.refused ? out : plain;
  }

  // writeTie's tie, with `carry` the heads a tie can give the sound of the
  // first to (carryInto) among those it ties.
  function tieWith(A, src, at, step, side, whole, bare, carry, drop, keep) {
    if (!A || typeof A.parseOnly !== "function") return refuse("engine");
    if (side !== "before" && side !== "after") return refuse("notePlace");
    const tune = parsed(A, src);
    if (!tune) return refuse("parse");
    const systems = tune.lines.filter(function (line) {
      return line.staff;
    });
    const found = placeOf(systems, at);
    if (!found) return refuse("notePlace");
    const key = found.voice.key;
    const here = { s: found.system, index: found.index, el: found.voice.elems[found.index] };
    // A rest of any kind has no pitches (`z`, `x`, `y`, `Z`, measured).
    if (!here.el.pitches || !here.el.pitches.length) return refuse("notePlace");
    const near = tieNeighbour(systems, key, here.s, here.index, side);
    if (!near.el || !near.el.pitches || !near.el.pitches.length) return refuse("tieNext");
    if (
      keep &&
      near.bars.some(function (bar) {
        return isRepeat(bar, "start") || isRepeat(bar, "end");
      })
    ) {
      return refuse("tieRepeat");
    }
    const first = side === "after" ? here : near;
    const second = side === "after" ? near : here;
    // The heads asked for, by their pitch (abcjs's: the place on the staff,
    // the voice's octave counted), those the other note has as well.
    const own = whole
      ? here.el.pitches
      : here.el.pitches.filter(function (one) {
          return one.verticalPos === step;
        });
    if (!own.length) return refuse("notePlace");
    const shared = own
      .map(function (one) {
        return one.pitch;
      })
      .filter(function (p, i, list) {
        return (
          list.indexOf(p) === i &&
          near.el.pitches.some(function (other) {
            return other.pitch === p;
          })
        );
      });
    const tied = first.el.pitches
      .filter(function (one) {
        return !!one.startTie;
      })
      .map(function (one) {
        return one.pitch;
      });
    // With no head in common, written alone: a single note's tie, which
    // needs none, and a chord's head's that is there to be taken off.
    if (!shared.length && !keep) {
      if (first.el.pitches.length === 1) shared.push(first.el.pitches[0].pitch);
      else if (first === here) {
        own.forEach(function (one) {
          if (tied.indexOf(one.pitch) >= 0) shared.push(one.pitch);
        });
      }
    }
    if (!shared.length) return refuse("tieSame");
    const marks = tieMarks(src, first.el);
    const into = tieMarks(src, second.el);
    if (!marks || (keep && !into)) return refuse("noteUnsafe");
    // The heads that can be tied: one tied already, one that sounds the
    // same in the two notes now, or one the note tied to wears no sign on,
    // where the key gives its letter the same sign at both, which the tie
    // gives the sound of the first (carryInto; `carried`, with the semitones
    // it moves it by, for the check). The key takes them off where every
    // one of them is tied, and else ties the rest; so a chord whose heads do
    // not all sound the same is tied, and taken off again, by the same key.
    // Where the only heads left out are those the endings would carry the
    // sound on into, the refusal says the music cannot be kept, the notes
    // being the same.
    const carried = [];
    let endings = false;
    const candidates = shared.filter(function (p) {
      if (!keep || tied.indexOf(p) >= 0) return true;
      const a = soundStep(src, systems, key, first, p);
      const b = soundStep(src, systems, key, second, p);
      if (a === null || b === null) return false;
      if (a === b) return true;
      if (!carry) return false;
      if (keyStep(systems, key, first, p) !== keyStep(systems, key, second, p)) return false;
      const into = carryInto(systems, key, second, p, near.bars);
      if (into === "ending") endings = true;
      if (into) return false;
      carried.push({ pitch: p, by: a - b });
      return true;
    });
    if (!candidates.length) return refuse(endings ? "noteUnsafe" : "tieSame");
    const off = candidates.every(function (p) {
      return tied.indexOf(p) >= 0;
    });
    const chosen = off
      ? candidates
      : candidates.filter(function (p) {
          return tied.indexOf(p) < 0;
        });
    // Off a chord chosen whole, every tie it has goes, one that ties a head
    // to nothing among them (`[GBd]4- [GB]4`).
    const want = off
      ? whole
        ? []
        : tied.filter(function (p) {
            return chosen.indexOf(p) < 0;
          })
      : tied.concat(chosen);
    // Where a head is written among its chord's heads: abcjs ends the tie a
    // head of a chord has of its own on the head written at the same place
    // in the next chord, whatever its pitch (`[G-Bd]4 [Bd]4` ties the G to
    // nothing and strikes the B again, measured), where a chord's one tie,
    // or a single note's, is held into the same pitch wherever it stands.
    const order = function (m, p) {
      for (let i = 0; i < m.heads.length; i++) if (m.heads[i].pitch === p) return i;
      return -1;
    };
    // A head tied by a tie of its own, into the head written at its place
    // in the next note, a single note written as a chord of one.
    const lined = function (p) {
      const i = order(marks, p);
      return i >= 0 && !!into && i === order(into, p);
    };
    const edits = [];
    let headTied = false;
    if (marks.single) {
      // One head: the tie after the length.
      if (off) {
        const head = marks.heads[0];
        if (!head.tie) return refuse("noteUnsafe");
        edits.push({ from: head.tie.from, to: head.tie.to + head.tie.tail, insert: "" });
      } else {
        edits.push({ from: marks.length, to: marks.length, insert: "-" });
      }
    } else if (!off && want.length === marks.heads.length) {
      // Every head tied now: the chord's one tie after its length, the
      // heads' own taken off.
      marks.heads.forEach(function (head) {
        if (head.tie) edits.push({ from: head.tie.from, to: head.tie.to, insert: "" });
      });
      if (!marks.chord) edits.push({ from: marks.length, to: marks.length, insert: "-" });
    } else if (marks.chord) {
      // Off a chord tied whole: its tie taken off, and one of the same kind
      // given to each head that stays tied.
      if (!off) return refuse("noteUnsafe");
      edits.push({ from: marks.chord.from, to: marks.chord.to + marks.chord.tail, insert: "" });
      for (let i = 0; i < marks.heads.length; i++) {
        const head = marks.heads[i];
        if (want.indexOf(head.pitch) < 0) continue;
        if (!lined(head.pitch)) return refuse("tieOrder");
        edits.push({ from: head.end, to: head.end, insert: marks.chord.text });
        headTied = true;
      }
    } else {
      for (let i = 0; i < marks.heads.length; i++) {
        const head = marks.heads[i];
        const was = tied.indexOf(head.pitch) >= 0;
        const will = want.indexOf(head.pitch) >= 0;
        if (will) headTied = true;
        if (was === will) continue;
        if (was && !head.tie) return refuse("noteUnsafe");
        // Put on or taken off, only where abcjs ends it on this note's head:
        // one the text ties to another head (`[GB-d-]4 [Bd]4`, the B's tie
        // ended on the d) taken off would leave another note struck again
        // (found by the second reading), which a tie taken off alone does.
        if ((keep || !was) && !lined(head.pitch)) return refuse("tieOrder");
        edits.push(was ? { from: head.tie.from, to: head.tie.to, insert: "" } : { from: head.end, to: head.end, insert: "-" });
      }
    }
    // abcjs reads a head's own tie into a single note only where the note
    // is written as a chord of one (`[G-Bd]4 [G]4`; into `G4` the G is
    // struck again, measured on 6.7.0), which it reads and draws as the
    // note: so written.
    if (headTied && into && into.single && !off) {
      const parts = noteParts(src, second.el);
      if (!parts) return refuse("noteUnsafe");
      if (src.charAt(parts.from) !== "[") {
        edits.push({ from: parts.from, to: parts.from, insert: "[" });
        edits.push({ from: parts.body, to: parts.body, insert: "]" });
      }
    }
    if (!edits.length) return refuse("noteUnsafe");
    let out = apply(src, edits);
    if (out === null) return refuse("noteUnsafe");
    // A tie taken off: the note tied to keeps the sign the tie carried to
    // it, written on it.
    let signed = false;
    if (keep && off && !bare) {
      for (let i = 0; i < chosen.length; i++) {
        const p = chosen[i];
        const was = soundStep(src, systems, key, first, p);
        const now = parsed(A, out);
        const lines = now
          ? now.lines.filter(function (line) {
              return line.staff;
            })
          : null;
        const voice = lines && lines[second.s] ? voiceIn(lines[second.s], key) : null;
        const el = voice ? voice.elems[second.index] : null;
        if (!el || el.el_type !== "note" || !el.pitches) return refuse("noteUnsafe");
        const head = el.pitches.filter(function (one) {
          return one.pitch === p;
        })[0];
        if (!head) return refuse("noteUnsafe");
        const is = soundStep(out, lines, key, { s: second.s, index: second.index, el: el }, p);
        if (was === null || is === null) return refuse("noteUnsafe");
        if (was === is) continue;
        const sign = STEP_SIGN[was];
        if (sign !== "^" && sign !== "_" && sign !== "=") return refuse("noteUnsafe");
        const put = writeSign(A, out, el.startChar, head.verticalPos, sign, true);
        if (put.refused) return refuse("noteUnsafe");
        out = put.source;
        signed = true;
      }
    }
    // A head tied into that wears a sign of its own: abcjs sounds that sign
    // on the note alone, and not on the notes after it in its bar, which
    // read it before the tie, as a reader reads them (`^F4- | ^F2 F2` plays
    // the last F natural, `=F4- | =F2 F2` in G the last F sharp, measured
    // on 6.7.0). The owner's B of 2026-11-24 ("aplica B"), over A
    // (`^F4- | F2 ^F2`, the sign moved off the note tied to) and the
    // refusal it had until then: the sign stays where it was written, and
    // is written as well on the first note after it in its bar at that
    // pitch with none of its own (`^F4- | ^F2 ^F2`), where what that note
    // reads with the tie on is another (nextReader). A bar that runs on into
    // the next line, and the first notes of other endings the tie is held
    // into, are left to the check, which refuses them. Where the signs are
    // written is handed back (`wrote`), for the tie taken off to take them
    // back (`drop`).
    const wrote = [];
    if (keep && off && !bare && drop && drop.length) {
      // Where each stands in the text the tie came off: the one stretch
      // that changed, the tie's mark and a sign the note tied to was
      // given, lies before the notes after it.
      let head = 0;
      while (head < src.length && head < out.length && src.charCodeAt(head) === out.charCodeAt(head)) head++;
      let tail = 0;
      while (tail < src.length - head && tail < out.length - head && src.charCodeAt(src.length - 1 - tail) === out.charCodeAt(out.length - 1 - tail)) tail++;
      const marks = drop
        .map(function (d) {
          return d < head ? d : d >= src.length - tail ? d + out.length - src.length : -1;
        })
        .filter(function (d) {
          return d >= 0;
        })
        .sort(function (x, y) {
          return y - x;
        });
      for (let n = 0; n < marks.length; n++) {
        const now = parsed(A, out);
        const lines = now
          ? now.lines.filter(function (one) {
              return one.staff;
            })
          : null;
        const voice = lines && lines[second.s] ? voiceIn(lines[second.s], key) : null;
        if (!voice) break;
        const elems = voice.elems;
        const run = runOf(out, elems, second.index);
        if (!run) break;
        for (let k = run.indexOf(second.index) + 1; k < run.length; k++) {
          const el = elems[run[k]];
          if (el.el_type !== "note" || el.rest || !el.pitches) continue;
          const one = el.pitches.filter(function (h) {
            const text = chosen.indexOf(h.pitch) >= 0 && h.accidental ? headText(out, el, h.pitch) : null;
            return !!text && text.from === marks[n] && text.sign !== "";
          })[0];
          if (!one) continue;
          const text = headText(out, el, one.pitch);
          if (readsAt(lines, key, second.s, elems, run, run[k], one.pitch, -1) === SIGN_STEP[text.sign]) {
            out = apply(out, [{ from: text.from, to: text.from + text.sign.length, insert: "" }]);
            if (out === null) return refuse("noteUnsafe");
            signed = true;
          }
          break;
        }
      }
    }
    if (keep && !off) {
      const line = voiceIn(systems[second.s], key);
      const elems = line ? line.elems : [];
      const run = runOf(src, elems, second.index);
      for (let i = 0; i < chosen.length && run; i++) {
        const p = chosen[i];
        const own = (second.el.pitches || []).filter(function (one) {
          return one.pitch === p;
        })[0];
        if (!own || !own.accidental) continue;
        const text = SIGN_TEXT[own.accidental];
        if (text === undefined) return refuse("noteUnsafe");
        const next = nextReader(systems, key, second.s, elems, run, second.index, p);
        if (next.later < 0 || next.reads === SIGN_STEP[text]) continue;
        const now = parsed(A, out);
        const lines = now
          ? now.lines.filter(function (one) {
              return one.staff;
            })
          : null;
        const voice = lines && lines[second.s] ? voiceIn(lines[second.s], key) : null;
        const el = voice ? voice.elems[next.later] : null;
        const at = el && el.el_type === "note" ? headText(out, el, p) : null;
        if (!at || at.sign !== "") return refuse("noteUnsafe");
        out = apply(out, [{ from: at.from, to: at.from, insert: text }]);
        if (out === null) return refuse("noteUnsafe");
        for (let w = 0; w < wrote.length; w++) if (wrote[w] >= at.from) wrote[w] += text.length;
        wrote.push(at.from);
        signed = true;
      }
    }
    const check = verifyTie(A, src, out, {
      key: key,
      first: { s: first.s, index: first.index },
      second: { s: second.s, index: second.index },
      tied: want,
      changed: chosen.length,
      on: !off,
      carried: off ? [] : carried,
      signed: signed,
      bare: !!bare,
      alone: !keep,
    });
    if (check) return refuse(check);
    const after = parsed(A, out);
    const lines = after
      ? after.lines.filter(function (line) {
          return line.staff;
        })
      : null;
    const voice = lines && lines[here.s] ? voiceIn(lines[here.s], key) : null;
    const el = voice ? voice.elems[here.index] : null;
    if (!el) return refuse("noteUnsafe");
    return { source: out, at: el.startChar, wrote: wrote };
  }

  // Whether a tie can give the head at the pitch `p` of a note the sound
  // of the note before it, `bars` the barlines between the two: "" where it
  // can; "sign" where the head wears a sign of its own or a note it is tied
  // on into does, or where a tie of the chain ends on nothing, on a rest or
  // on a note without the pitch, which leaves nothing to say the chain is
  // one note; and "ending" where the chain goes into an ending and an
  // ending after it opens on the pitch (endingOn), which abcjs ties into as
  // well.
  function carryInto(systems, key, note, p, bars) {
    const opens = function (list) {
      return (list || []).some(function (bar) {
        return !!bar.startEnding;
      });
    };
    let at = note;
    let opener = opens(bars) ? note : null;
    for (let guard = 0; guard < 4096; guard++) {
      const head = (at.el.pitches || []).filter(function (one) {
        return one.pitch === p;
      })[0];
      if (!head || head.accidental) return "sign";
      if (!head.startTie) return opener && endingOn(systems, key, opener, p) ? "ending" : "";
      const next = tieNeighbour(systems, key, at.s, at.index, "after");
      if (!next.el || !next.el.pitches) return "sign";
      if (!opener && opens(next.bars)) opener = next;
      at = next;
    }
    return "sign";
  }

  // Whether an ending after the one the note `opener` opens begins on a
  // note with a head at the pitch `p`, up to the next start of a repeat:
  // the endings abcjs holds a tie into the first of them on into.
  function endingOn(systems, key, opener, p) {
    let s = opener.s;
    let i = opener.index;
    let ending = false;
    for (;;) {
      const voice = voiceIn(systems[s], key);
      const elems = voice ? voice.elems : [];
      i += 1;
      if (i >= elems.length) {
        s += 1;
        if (s >= systems.length) return false;
        i = -1;
        continue;
      }
      const el = elems[i];
      if (el.el_type === "bar") {
        if (isRepeat(el, "start")) return false;
        if (el.startEnding) ending = true;
      } else if (el.el_type === "note") {
        if (
          ending &&
          (el.pitches || []).some(function (one) {
            return one.pitch === p;
          })
        ) {
          return true;
        }
        ending = false;
      }
    }
  }

  // The step the key in force at a note gives the pitch `p`, whatever its
  // bar wears (carriedIn, read with no bar).
  function keyStep(systems, key, note, p) {
    const voice = voiceIn(systems[note.s], key);
    return carriedIn(systems, key, note.s, voice ? voice.elems : [], [], note.index, p);
  }

  // The note next to the element `index` of a voice on the system `s`,
  // before it or after it, across its barlines and its lines: { s, index,
  // el, bars }, `bars` the barlines between the two, `el` null where the
  // voice ends first. A rest is a note here, for the caller to refuse.
  function tieNeighbour(systems, key, s, index, side) {
    const step = side === "after" ? 1 : -1;
    const bars = [];
    let line = s;
    let i = index;
    for (;;) {
      const voice = voiceIn(systems[line], key);
      const elems = voice ? voice.elems : [];
      i += step;
      if (i < 0 || i >= elems.length) {
        line += step;
        if (line < 0 || line >= systems.length) return { el: null, bars: bars };
        const next = voiceIn(systems[line], key);
        i = step > 0 ? -1 : next ? next.elems.length : 0;
        continue;
      }
      const el = elems[i];
      if (el.el_type === "bar") bars.push(el);
      else if (el.el_type === "note") return { s: line, index: i, el: el, bars: bars };
    }
  }

  // The step from its letter that the head of a note at the pitch `p`
  // sounds with: its own sign; where it is tied from the note before it,
  // that note's, which abcjs carries across the tie (`^F4- | F8` sounds an
  // F sharp, measured); else the one the last head of that pitch wears
  // before it in its bar, the bar read back across a line it runs on from
  // (`c2 ^F2 F4` over `F4 G4 |]` sounds both F's sharp), or else the key's
  // (carriedIn). Null for a sign this does not read (a quarter tone).
  // With `untied`, as the head would sound with no tie into it.
  function soundStep(src, systems, key, note, p, untied) {
    const head = (note.el.pitches || []).filter(function (one) {
      return one.pitch === p;
    })[0];
    if (!head) return null;
    if (head.accidental) {
      const text = SIGN_TEXT[head.accidental];
      return text === undefined ? null : SIGN_STEP[text];
    }
    if (head.endTie && !untied) {
      const from = tieNeighbour(systems, key, note.s, note.index, "before");
      const held =
        from.el &&
        (from.el.pitches || []).some(function (one) {
          return one.pitch === p && !!one.startTie;
        });
      if (held) return soundStep(src, systems, key, from, p);
    }
    let s = note.s;
    let elems = (voiceIn(systems[s], key) || { elems: [] }).elems;
    let run = runOf(src, elems, note.index);
    if (!run) return null;
    let upTo = note.index;
    for (;;) {
      const sign = signIn(elems, run, upTo, p);
      if (sign !== null) return sign;
      // The bar begun on the line above, where this line opens on no
      // barline and that one closed on none.
      if (s === 0 || run[0] !== firstPlace(elems) || elems.some(function (el, i) {
        return i < run[0] && el.el_type === "bar";
      })) break;
      const above = voiceIn(systems[s - 1], key);
      if (!above || !above.elems.length || above.elems[above.elems.length - 1].el_type === "bar") break;
      s -= 1;
      elems = above.elems;
      const runs = barsOf(elems, voiceOn(src, elems));
      if (!runs.length) break;
      run = runs[runs.length - 1];
      upTo = elems.length;
    }
    return carriedIn(systems, key, note.s, (voiceIn(systems[note.s], key) || { elems: [] }).elems, [], note.index, p);
  }

  // The bar of a voice's line the element `index` is in, as barsOf reads
  // them, or null.
  function runOf(src, elems, index) {
    let run = null;
    barsOf(elems, voiceOn(src, elems)).forEach(function (bar) {
      if (bar.indexOf(index) >= 0) run = bar;
    });
    return run;
  }

  // The first note of a voice's line, by its index, or -1.
  function firstPlace(elems) {
    for (let i = 0; i < elems.length; i++) if (elems[i].el_type === "note") return i;
    return -1;
  }

  // The step the last head of the pitch `p` wears before the element
  // `upTo` in the bar `run`, or null where none wears one.
  function signIn(elems, run, upTo, p) {
    let carried = null;
    run.forEach(function (i) {
      const el = elems[i];
      if (i >= upTo || el.el_type !== "note" || el.rest || !el.pitches) return;
      el.pitches.forEach(function (one) {
        if (one.pitch === p && one.accidental && SIGN_TEXT[one.accidental]) carried = SIGN_STEP[SIGN_TEXT[one.accidental]];
      });
    });
    return carried;
  }

  // Where a note's ties are written: { length, single, chord, heads }.
  // `length` is where its length ends, which a tie goes after; `chord` the
  // tie after a chord's length, `{ from, to, text }`, or null; `heads` the
  // heads in the order written, each `{ pitch, end, tie }`, `pitch` as
  // abcjs numbers it, `end` where the head's own length ends inside the
  // chord's brackets, and `tie` its own tie, or null; for a single note,
  // its tie after the length. A tie is `-` or the dotted `.-`, with the
  // spaces abcjs lets stand before it (`A2 -A2`, which ABC does not). Null
  // for a text this does not read, as headText.
  function tieMarks(src, el) {
    let parts = noteParts(src, el);
    // A note a dotted tie is written into: abcjs counts the `.-` as its
    // text, before the note.
    const lead = parts ? null : /^[ \t]*\.?-/.exec(src.slice(el.startChar, el.endChar));
    if (lead) parts = noteParts(src, { startChar: el.startChar + lead[0].length, endChar: el.endChar });
    if (!parts || !el.pitches || !el.pitches.length) return null;
    // `tail`, the space after a tie that stands between two (`A2 - A2`),
    // taken off with it.
    const mark = function (from) {
      const m = /^[ \t]*(\.?-)/.exec(src.slice(from));
      if (!m) return null;
      const to = from + m[0].length;
      const at = to - m[1].length;
      const tail = /[ \t]/.test(src.charAt(at - 1)) && /[ \t]/.test(src.charAt(to)) ? 1 : 0;
      return { from: at, to: to, text: m[1], tail: tail };
    };
    const chord = src.charAt(parts.from) === "[";
    if (!chord) {
      if (el.pitches.length !== 1) return null;
      return { length: parts.length, single: true, chord: null, heads: [{ pitch: el.pitches[0].pitch, end: parts.length, tie: mark(parts.length) }] };
    }
    const base = parts.from + 1;
    const text = src.slice(base, parts.body - 1);
    const pattern = /\s*(?:\^\^|\^|__|_|=)?([A-Ga-g])([,']*)([0-9]*(?:\/[0-9]*)*)(\.?-)?\s*/y;
    const heads = [];
    let i = 0;
    while (i < text.length) {
      pattern.lastIndex = i;
      const m = pattern.exec(text);
      if (!m || !m[0].length) return null;
      let pitch = "CDEFGAB".indexOf(m[1].toUpperCase()) + (m[1] === m[1].toLowerCase() ? 7 : 0);
      for (let k = 0; k < m[2].length; k++) pitch += m[2].charAt(k) === "'" ? 7 : -7;
      const lead = m[0].length - m[0].replace(/^\s+/, "").length;
      const tail = m[0].length - m[0].replace(/\s+$/, "").length;
      const stop = base + i + m[0].length - tail;
      const end = m[4] ? stop - m[4].length : stop;
      heads.push({ pitch: pitch, end: end, tie: m[4] ? { from: end, to: stop, text: m[4], tail: 0 } : null, from: base + i + lead });
      i += m[0].length;
    }
    // The heads written matched to abcjs's pitches by the one shift between
    // the two (the voice's octave), as headText matches them.
    const read = el.pitches
      .map(function (one) {
        return one.pitch;
      })
      .sort(function (a, b) {
        return a - b;
      });
    const written = heads
      .map(function (one) {
        return one.pitch;
      })
      .sort(function (a, b) {
        return a - b;
      });
    if (written.length !== read.length) return null;
    const shift = read[0] - written[0];
    for (let k = 0; k < read.length; k++) if (read[k] - written[k] !== shift) return null;
    for (let k = 1; k < written.length; k++) if (written[k] === written[k - 1]) return null;
    heads.forEach(function (one) {
      one.pitch += shift;
    });
    return { length: parts.length, single: false, chord: mark(parts.length), heads: heads };
  }

  // Every strike the synth plays, track by track, in the order they sound:
  // { pitch, start, duration }, in whole notes. Null where the synth cannot
  // read the tune.
  function strikesOf(A, src) {
    const tune = parsed(A, src);
    if (!tune) return null;
    try {
      const played = tune.setUpAudio({ chordsOff: true });
      return (played.tracks || []).map(function (track) {
        return track
          .filter(function (event) {
            return event.cmd === "note";
          })
          .map(function (event) {
            return { pitch: event.pitch, start: event.start, duration: event.duration };
          });
      });
    } catch (e) {
      return null;
    }
  }

  // A voice's item as it reads with its ties left out: what a tie written
  // changes of it, and nothing else.
  function untied(item) {
    const value = JSON.parse(item);
    (value.pitches || []).forEach(function (one) {
      delete one.startTie;
      delete one.endTie;
    });
    return JSON.stringify(value);
  }

  // Null when a tie went on or came off as it should, or why it did not:
  // every other voice reads as it did; the voice reads as it did but for the
  // ties of the two notes (the element `index` of the system `s` of each,
  // `first` the one the tie goes from), and with `signed`, the signs a tie
  // taken off had written; the first ties exactly the heads `tied` names,
  // by their pitch; every note sounds as it did, but for the strikes the tie
  // takes away (`on`) or gives back, each held by the strike before it at
  // its pitch (the next ending's first note among them, which abcjs ties
  // into as well), and of as many pitches as `changed` heads changed their
  // tie; with `carried`, the heads a tie put on gives the sound of the
  // first ({ pitch, by }), each held instead by a strike `by` semitones
  // from it, at one pitch however many times it is played, and the first
  // note of no other ending newly held into at that pitch (one the endings
  // held into already writeTie keeps out); nothing new is warned of, and
  // every line has the bars it had. Of a tie written `alone` (writeTie
  // without `keep`) what sounds is not asked, and the end of it may be
  // marked on any note of the voice, where abcjs finds it.
  function verifyTie(A, before, after, plan) {
    const was = reading(A, before, true);
    const now = reading(A, after, true);
    if (!was || !now) return "parse";
    const keys = Object.keys(was.voices).sort();
    if (keys.join() !== Object.keys(now.voices).sort().join()) return "noteUnsafe";
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] !== plan.key && was.voices[keys[i]].join("\n") !== now.voices[keys[i]].join("\n")) return "noteUnsafe";
    }
    const a = was.voices[plan.key];
    const b = now.voices[plan.key];
    if (a.length !== b.length) return "noteUnsafe";
    const x = placeIndex(was.at[plan.key], { s: plan.first.s, first: plan.first.index });
    const y = placeIndex(was.at[plan.key], { s: plan.second.s, first: plan.second.index });
    if (x < 0 || y < 0 || x === y) return "noteUnsafe";
    if (placeIndex(now.at[plan.key], { s: plan.first.s, first: plan.first.index }) !== x) return "noteUnsafe";
    // The first note of an ending: abcjs marks the end of a tie on it too,
    // where the tie before the endings is held into each of them.
    const opens = [];
    for (let j = 1; j < a.length; j++) {
      const prev = JSON.parse(a[j - 1]);
      if (prev.el_type === "bar" && prev.startEnding && JSON.parse(a[j]).el_type === "note") opens.push(j);
    }
    const carried = plan.on ? plan.carried || [] : [];
    const moving = carried.map(function (one) {
      return one.pitch;
    });
    for (let j = 0; j < a.length; j++) {
      if (a[j] === b[j]) continue;
      // The first note of another ending that abcjs now holds a head the
      // tie gives a sound into: that note would sound it too, with no sign
      // to say so (`|: G4 ^F4- |1 F8 :|2 F8 |]` plays both endings' F sharp,
      // measured on 6.7.0, and marks the end of a tie on the first note of
      // the second whatever its pitch).
      if (moving.length && j !== y && opens.indexOf(j) >= 0) {
        const had = JSON.parse(a[j]).pitches || [];
        const has = JSON.parse(b[j]).pitches || [];
        const held = has.some(function (one) {
          return (
            !!one.endTie &&
            moving.indexOf(one.pitch) >= 0 &&
            !had.some(function (other) {
              return other.pitch === one.pitch && !!other.endTie;
            })
          );
        });
        if (held) return "noteUnsafe";
      }
      const loose = plan.alone || j === x || j === y || opens.indexOf(j) >= 0;
      const p = loose ? untied(a[j]) : a[j];
      const q = loose ? untied(b[j]) : b[j];
      if (p === q) continue;
      if (!plan.signed || unsigned(p) !== unsigned(q)) return "noteUnsafe";
    }
    const ties = (JSON.parse(b[x]).pitches || [])
      .filter(function (one) {
        return !!one.startTie;
      })
      .map(function (one) {
        return one.pitch;
      })
      .sort();
    if (ties.join() !== plan.tied.slice().sort().join()) return "noteUnsafe";
    // What sounds, strike by strike in each track: the same, but for the
    // strikes the tie takes away (or, taken off, gives back), each of them
    // held instead by the strike of the same pitch that ends as it begins,
    // made that much longer (or shorter), no two by the same one. So a note
    // tied to sounds on at the pitch it is tied to, whatever abcjs carries
    // across the tie (a strike of another pitch held into it would be a sign
    // changed), but for a head the plan names among `carried`: that one is
    // held by a strike `by` semitones from its own, once each time the
    // passage is played (`|: c4 ^F4- | F4 G4 :|]`, twice), as many pitches
    // moved as there are such heads, each by one shift. A tie into the
    // endings is held into each of them, as abcjs plays it.
    // With `bare`, a tie taken off a note that is then taken out: what that
    // note sounds is its own to lose, and what is left is read back as it
    // goes (takeOut).
    if (!plan.bare && !plan.alone) {
      const heard = strikesOf(A, before);
      const heardNow = strikesOf(A, after);
      if (!heard || !heardNow || heard.length !== heardNow.length) return "noteUnsafe";
      let changed = 0;
      const pitches = [];
      const shifts = carried.map(function (one) {
        return one.by;
      });
      // The pitch each strike moved was struck at, and by how much.
      const moved = {};
      for (let t = 0; t < heard.length; t++) {
        // `apart` the strikes with the tie off, `joined` with it on.
        const apart = plan.on ? heard[t] : heardNow[t];
        const joined = plan.on ? heardNow[t] : heard[t];
        const same = function (list, one) {
          return list.filter(function (other) {
            return other.pitch === one.pitch && Math.abs(other.start - one.start) < EPS;
          })[0];
        };
        const gone = [];
        const pairs = [];
        apart.forEach(function (one) {
          const other = same(joined, one);
          if (!other) gone.push(one);
          else pairs.push({ apart: one, joined: other });
        });
        if (pairs.length !== joined.length) return "noteUnsafe";
        const longer = pairs.filter(function (pair) {
          return Math.abs(pair.apart.duration - pair.joined.duration) >= EPS;
        });
        if (longer.length !== gone.length) return "noteUnsafe";
        const used = [];
        for (let i = 0; i < gone.length; i++) {
          const strike = gone[i];
          const by = longer.filter(function (pair) {
            return (
              (pair.apart.pitch === strike.pitch || shifts.indexOf(pair.apart.pitch - strike.pitch) >= 0) &&
              Math.abs(pair.apart.start + pair.apart.duration - strike.start) < EPS &&
              Math.abs(pair.joined.duration - pair.apart.duration - strike.duration) < EPS
            );
          });
          if (by.length !== 1 || used.indexOf(by[0]) >= 0) return "noteUnsafe";
          used.push(by[0]);
          const shift = by[0].apart.pitch - strike.pitch;
          if (shift === 0) continue;
          if (strike.pitch in moved && moved[strike.pitch] !== shift) return "noteUnsafe";
          moved[strike.pitch] = shift;
        }
        changed += gone.length;
        gone.forEach(function (strike) {
          if (pitches.indexOf(strike.pitch) < 0) pitches.push(strike.pitch);
        });
      }
      // Every head whose tie changed, held or struck again, and no other: a
      // tie written that abcjs ends on another head (in a chord, the head at
      // the same place; found by the second reading of 2026-11-22) is one
      // that holds nothing, or the wrong note.
      if (!changed || pitches.length !== plan.changed) return "noteUnsafe";
      if (Object.keys(moved).length !== carried.length) return "noteUnsafe";
    }
    const t0 = parsed(A, before);
    const t1 = parsed(A, after);
    if (!t0 || !t1) return "parse";
    if ((t1.warnings || []).length > (t0.warnings || []).length) return "noteUnsafe";
    const bars = systemBars(before, A, plan.key);
    const next = systemBars(after, A, plan.key);
    if (!bars || !next || bars.join() !== next.join()) return "noteUnsafe";
    return null;
  }

  // ---------- A bar with nothing in it, drawn tight ----------
  //
  // Two plain barlines with nothing between them (`C | | G`) are drawn by
  // abcjs 16 units apart, the room an empty bar is given; written as one
  // double barline (`C || G`) they stand together, 4 across. The owner's ask
  // of 2026-11-08, "cuando el cursor salga del compás vacío, el espacio entre
  // barras se reduzca como mismo sale cuando se hace C || G": the score mode
  // engraves each empty bar as the double barline, except the one the cursor
  // is in, which keeps its room for it to stand in (renderScore in main.js).
  //
  // The text handed to abcjs is the text of the score with each such pair
  // rewritten at its own place and by as many characters as it had: `|`,
  // whatever lay between the two (spaces), `|` become the spaces and then
  // `||`. The double barline ends where the second of the two ended, so
  // that every element after it is read at the characters it has in the
  // score as it is written (the note that follows takes the spaces before
  // it into its range, and those come after the barline in the text as
  // they were; written the other way round the note began a character
  // early, which was a place the module could not find). The note before
  // takes the spaces into its range instead, and the double barline begins
  // after them, which is not where the first of the two began: each pair
  // says where its two barlines began (`after` and `last`, as abcjs reads
  // the score as written), for the places the pair stands for to be named as
  // they are when the two are drawn apart. Only a pair of plain barlines is, with no
  // third barline on either side: three or more in a row are bars each, and
  // draw as they are. `keep` is the barline the cursor's bar opens (`startChar`
  // of the first of its two, as the place the cursor stands in names it),
  // which is left as written.
  //
  // Inside an ending as well, since the owner's report of 2026-11-22 ("después
  // de poner el 1 en el indicador de repetición, se pierde la opción de
  // squeeze la doble barra"). abcjs ends an ending at the first barline
  // after it that is not a plain one, a double one among them, so the pair
  // drawn as one ended it there, and the bracket stopped at it while the
  // ending ran on in the text: the day before, the pairs inside an ending
  // were left open for that (found by the second reading of the drag of an
  // ending's end, 2026-11-21). Now `ends` says where the endings end in the
  // text as written, the startChar of each barline that ends one, which is
  // the same character in the rewriting, and what abcjs reads of the
  // rewriting is given them back before it is drawn (keepEndings).
  //
  // And in a line of several voices, only a bar that has nothing in any of
  // them, and that the cursor is in in none. One drawn tight in one voice is
  // a bar that voice no longer has, so that evenBars, which keeps the
  // barlines of a line together by counting the bars of each voice, had no
  // way to tell which went with which: a bar emptied in the upper voice of a
  // choir (emptiedCut) stood over its own music while the cursor was in it,
  // and the voice's next bar slid over it as the cursor left (2026-12-17).
  // Where the voices do not have as many bars each, one having a bar more
  // put in by Ctrl+B or Alt+B, the bar is drawn tight as before, and the
  // others' bars are the same number then.
  //
  // Returns { text, pairs, ends } with the pairs rewritten as { from, to },
  // or the text as it was when what was read back from the rewriting is not
  // the same music.
  function tightBars(A, src, keep) {
    const out = { text: src, pairs: [], ends: [] };
    if (!A || typeof A.parseOnly !== "function" || src.indexOf("|") < 0) return out;
    const tune = parsed(A, src);
    if (!tune) return out;
    const chars = src.split("");
    const ends = [];
    tune.lines.forEach(function (line) {
      if (!line.staff) return;
      const voices = voicesOf(line);
      const columns = voices.map(function (voice) {
        return columnsOf(voice.elems, voiceOn(src, voice.elems));
      });
      const shared = columns.every(function (bars) {
        return bars.length === columns[0].length;
      });
      const found = [];
      voices.forEach(function (voice, v) {
        const elems = voice.elems;
        elems.forEach(function (el) {
          if (el.el_type === "bar" && el.endEnding) ends.push(el.startChar);
        });
        for (let i = 0; i + 1 < elems.length; i++) {
          const a = elems[i];
          const b = elems[i + 1];
          if (a.el_type !== "bar" || b.el_type !== "bar" || a.type !== "bar_thin" || b.type !== "bar_thin") continue;
          if ((i > 0 && elems[i - 1].el_type === "bar") || (i + 2 < elems.length && elems[i + 2].el_type === "bar")) continue;
          if (keep !== undefined && keep !== null && a.startChar === keep) continue;
          const p = trimStart(src, a.startChar, a.endChar);
          const q = trimStart(src, b.startChar, b.endChar);
          // `|`, spaces or tabs, `|`, and nothing more on either barline.
          if (src.charAt(p) !== "|" || src.charAt(q) !== "|" || p + 1 > q || !/^[ \t]*$/.test(src.slice(p + 1, q))) continue;
          if (trimEnd(src, a.endChar, p) !== p + 1 || trimEnd(src, b.endChar, q) !== q + 1) continue;
          found.push({ voice: v, bar: barWith(columns[v], i + 1), from: p, to: q + 1, after: a.startChar, last: b.startChar });
        }
      });
      // A bar is drawn tight in every voice of the line or in none.
      found
        .filter(function (pair) {
          return (
            !shared ||
            found.filter(function (other) {
              return other.bar === pair.bar;
            }).length === voices.length
          );
        })
        .forEach(function (pair) {
          for (let k = pair.from; k <= pair.to - 3; k++) chars[k] = src.charAt(k + 1);
          chars[pair.to - 2] = "|";
          chars[pair.to - 1] = "|";
          out.pairs.push({ from: pair.from, to: pair.to, after: pair.after, last: pair.last });
        });
    });
    if (!out.pairs.length) return out;
    const text = chars.join("");
    // Read back: the same notes in the same order, and one barline fewer
    // for each pair. Where an ending ends does not reach the sound: abcjs
    // turns at the numbers of the endings and at the repeats, and never
    // reads the end (measured on its bundle, and mdm-repeats.js does not).
    const was = reading(A, src);
    const now = reading(A, text);
    if (!was || !now || was.notes !== now.notes) return out;
    return { text: text, pairs: out.pairs, ends: ends };
  }

  // What abcjs read of a score the mode draws tight (tightBars) given back
  // the endings of the text as it is written: every barline of it ends an
  // ending where one at its character does in the text, `ends`, and no
  // other, the double barline of a pair among them. The bracket an ending is
  // drawn with runs to the barline that ends it (abcjs's engraver), which is
  // what the end is read for. Run on the tune abcjs hands its afterParsing,
  // before it is engraved (renderScore in main.js). Returns the tune.
  function keepEndings(tune, ends) {
    if (!tune || !tune.lines) return tune;
    const at = {};
    (ends || []).forEach(function (c) {
      at[c] = true;
    });
    tune.lines.forEach(function (line) {
      voicesOf(line).forEach(function (voice) {
        voice.elems.forEach(function (el) {
          if (el.el_type !== "bar") return;
          if (at[el.startChar]) el.endEnding = true;
          else delete el.endEnding;
        });
      });
    });
    return tune;
  }

  // ---------- A bar with nothing in it taken out ----------
  //
  // The score mode's Delete and Backspace with the cursor in a bar of nothing
  // (main.js): the bar goes, which is one of its two barlines. The bar the +
  // adds holds no rest since 2026-11-08, and a rest that was a whole bar was
  // what Delete took out together with the bar (takeBarOut), so these keys
  // are what takes the bar back: Ctrl+Z was the only way, with the text
  // frozen. It goes from every voice of the line, as the + put it in every
  // one, where none of them has anything in it; where another has, nothing
  // goes and the source comes back as it was (`same`), the bar being how a
  // voice is silent there (emptiedCut: until 2026-12-17 the bar went from
  // the cursor's voice alone, so that a second Delete on a bar emptied by
  // the first moved the voice's bars a bar early). A voice with more bars
  // than the others, which Ctrl+B and Alt+B make, loses its own and no other
  // does. The plain barline goes, the second of
  // two so that the sign written on the first stays (a repeat, an ending);
  // where the second is the one that is not plain, the first goes; and where
  // neither is, the two stand for something and nothing is taken out. Read
  // back, the voice has every element it had but that barline, the synth
  // plays the same notes, every other voice reads as it did, and every line
  // has the bars it had.
  //
  // `at` is a character of the barline the bar opens (`after` of its place
  // in main.js). Returns { source }, or { refused }.
  function takeEmptyBar(A, src, at) {
    if (!A || typeof A.parseOnly !== "function") return refuse("engine");
    const tune = parsed(A, src);
    if (!tune) return refuse("parse");
    const systems = tune.lines.filter(function (line) {
      return line.staff;
    });
    const found = placeOf(systems, at, true);
    if (!found || !emptyBarAfter(found.voice.elems, found.index)) return refuse("notePlace");
    const s = found.system;
    const key = found.voice.key;
    // The same bar of every voice of the line, where they all have as many
    // with the ones of nothing counted; or the cursor's alone.
    const voices = voicesOf(systems[s]).filter(function (voice) {
      return voiceOn(src, voice.elems).length;
    });
    const columns = voices.map(function (voice) {
      return columnsOf(voice.elems, voiceOn(src, voice.elems));
    });
    const own = voices.findIndex(function (voice) {
      return voice.key === key;
    });
    const bar = own < 0 ? -1 : barWith(columns[own], found.index + 1);
    if (bar < 0) return refuse("notePlace");
    const shared = columns.every(function (bars) {
      return bars.length === columns[own].length;
    });
    const takers = shared ? voices : [voices[own]];
    if (
      takers.some(function (voice) {
        return hasNote(voice.elems, columns[voices.indexOf(voice)][bar]);
      })
    ) {
      return { source: src, same: true };
    }
    const plans = [];
    for (let v = 0; v < takers.length; v++) {
      const goes = gapAt(takers[v].elems, columns[voices.indexOf(takers[v])][bar]);
      if (goes < 0) return refuse("noteUnsafe");
      plans.push({ key: takers[v].key, s: s, first: goes, edit: barlineCut(src, takers[v].elems[goes]) });
    }
    const out = apply(
      src,
      plans.map(function (plan) {
        return plan.edit;
      })
    );
    if (out === null) return refuse("noteUnsafe");
    const check = verifyBarOut(A, src, out, plans);
    if (check) return refuse(check);
    return { source: out };
  }

  // Null when barlines went out as they should, or why they did not: each
  // voice of the plans, { key, s, first }, reads as it did without one plain
  // barline, the element `first` of the system `s`; every other voice reads
  // as it did, the synth plays the notes
  // it played, and every line has the bars it had (takeEmptyBar).
  function verifyBarOut(A, before, after, plans) {
    const was = reading(A, before, true);
    const now = reading(A, after);
    if (!was || !now) return "parse";
    const keys = Object.keys(was.voices).sort();
    if (keys.join() !== Object.keys(now.voices).sort().join()) return "noteUnsafe";
    for (let i = 0; i < keys.length; i++) {
      const a = was.voices[keys[i]];
      const b = now.voices[keys[i]];
      const plan = plans.filter(function (one) {
        return one.key === keys[i];
      })[0];
      if (!plan) {
        if (a.join("\n") !== b.join("\n")) return "noteUnsafe";
        continue;
      }
      const x = placeIndex(was.at[plan.key], plan);
      if (x < 0 || b.length !== a.length - 1) return "noteUnsafe";
      for (let j = 0; j < b.length; j++) if (b[j] !== a[j < x ? j : j + 1]) return "noteUnsafe";
      const gone = JSON.parse(a[x]);
      if (gone.el_type !== "bar" || gone.type !== "bar_thin") return "noteUnsafe";
      const bars = systemBars(before, A, plan.key);
      const next = systemBars(after, A, plan.key);
      if (!bars || !next || bars.join() !== next.join()) return "noteUnsafe";
    }
    if (was.notes !== now.notes) return "noteUnsafe";
    return null;
  }

  // Whether a barline just after a note of a line, or with `after` false
  // just before it, would stand inside a tuplet: the note is in one, and is
  // not its last, or not its first.
  function cutsTuplet(elems, index, after) {
    let open = false;
    for (let i = 0; i < elems.length; i++) {
      const el = elems[i];
      if (el.el_type !== "note") continue;
      if (el.startTriplet) open = true;
      if (i === index) return open && !(after ? el.endTriplet : el.startTriplet);
      if (el.endTriplet) open = false;
    }
    return false;
  }

  // What a voice has next to one of its elements on one side, across its
  // lines: "bar" for a barline, "note" for a note or a rest, or null past
  // either end of the voice. What is neither (a field written inline) is
  // passed over.
  function besideIn(systems, key, s, e, after) {
    const step = after ? 1 : -1;
    for (let i = s; i >= 0 && i < systems.length; i += step) {
      const voice = voiceIn(systems[i], key);
      if (!voice) continue;
      const elems = voice.elems;
      for (let j = i === s ? e + step : after ? 0 : elems.length - 1; j >= 0 && j < elems.length; j += step) {
        const type = elems[j].el_type;
        if (type === "note" || type === "bar") return type;
      }
    }
    return null;
  }

  // ---------- Music pasted, and a stretch taken out ----------
  //
  // The score mode's Ctrl+V (main.js), the owner's ask of 2026-10-04
  // ("implementa el pegar"): music put in at the cursor, as text. What is
  // pasted is what the mode's copy took (a voice's music as it is written,
  // or several voices each under its `V:`), or any music written elsewhere.
  // And its Delete with a stretch chosen, of the same day: the stretch
  // taken out of the text, with the time it held.
  //
  // Nothing beside what goes in, or out, is changed: the bar is that much
  // longer or shorter after it, and left for the reader to settle. The
  // owner's calls of 2026-10-04, one for each way in: "pegar encima de una
  // nota ... agranda el compás", "Copiar sobre un silencio funciona igual
  // que copiar sobre una nota", "Al copiar sobre una selección reemplaza la
  // selección por lo copiado y el compás queda como quede", and for Delete
  // "se borra toda la selección". (For half a day a paste on a rest took
  // the rest's time, counted against the meter: my pick, before they had
  // tried it.) Which side of the place the music goes in on is the
  // caller's to say: the mode asked for the side before it until
  // 2026-10-06, and asks for the side after it since ("ctrl v sobre nota
  // entra detrás", main.js).
  //
  //   `on`           before the place named, a note or a rest, which comes
  //                  later with everything after it: where the music for a
  //                  voice goes in at the moment a place of another begins
  //   `after`        after the element named: the cursor's place, the open
  //                  end of a voice, and a voice whose line has no place
  //                  left to put the music in before
  //   `over`         in the place of a stretch of one voice, named line by
  //                  line as it runs over the voice's lines, each slice from
  //                  a character of its first place to the end of its last:
  //                  those places go, with everything written between them
  //                  (the barlines inside, a chord symbol, a decoration),
  //                  and the text goes in where the first slice began. With
  //                  no text the stretch is taken out and nothing put in.
  //
  // A stretch taken out of some of the voices leaves their bars where they
  // are, the ones it empties with nothing in them, so that what comes after
  // them stays with what the other voices have there (barsStay). One taken
  // out of every voice that has something to see in those bars leaves no
  // bar of nothing behind: whole bars go with one of their barlines, and a
  // line that is all inside it goes whole, as a bar taken out by its only
  // rest does (barCut). The voice keeps something then: a stretch that is
  // all of it is refused. And a line a stretch took bars from takes as many
  // again from the line after it (fillLines).
  //
  // The text goes in set apart by a space on either side, so it is beamed
  // to nothing it was not written against. Read back, the voice is the one
  // it was without what went and with the pasted music at that place; every
  // other voice reads as it did. So music that changes what it is pasted
  // beside is refused: a broken rhythm left open at its end, a tuplet that
  // would take the next note in, a key or a meter written inside it, the
  // syllables of a verse under the line moved along. (A stretch taken out
  // with nothing put in moves none: what the verses gave it goes with it,
  // wordsCut.) A slur or a tie with
  // one end inside what goes, or what comes in, and the other outside it,
  // is refused as well, read off the two runs themselves: abcjs would carry
  // the half left on to the next close it met. And a text abcjs warns about
  // where it had no warning is not music to paste.
  //
  // A stretch is a span of time, and a place of another voice may be in it
  // in part: a whole note begun before it, or one sounding on past its
  // end. Such a place is not taken out. It stays, shorter by the part of it
  // the stretch took, and no rest is put in for that part: the owner's call
  // of 2026-10-06, on a whole note under one quarter chosen in the voice
  // above, "yo lo veo como que hay parte de la redonda que se seleccionó y
  // se le dio delete, por lo que la redonda debe reducirse en la duración
  // que se le quitó (sin agregar silencios)". For an hour that day it went
  // whole, with its bar where it was all of it, and before that it was no
  // part of the stretch. So an `over` may say which of its two ends stays
  // (`keep`, { first, last }): what goes then is what stands between the
  // places that stay, a barline between two of them included, as it goes
  // from the voice the stretch was drawn out in; and music put in goes
  // after the first where that one stays. The length each is left with is
  // asked for by itself ({ at, length }), and is written as a figure's key
  // writes one (writeNote), the place keeping everything else it had. A
  // length no one note has (five eighths) is refused, and with
  // `keepMusic` (below) so is a note tied to another, whose two halves
  // would no longer be the note they were.
  //
  // What is said above of the verses and the ties is with `keepMusic`, as
  // until 2026-12-17. Without it, the keys raw since that day (the owner's
  // "sí, haz raw también esas teclas"): the verses under a line stay as they
  // are written, so the syllables move along with what goes in or out,
  // but for a line that goes whole, which takes its verses with it or they
  // would be read against the line above; a tie with one end in what goes
  // goes with it, its mark taken off the note before the stretch where it
  // is that note's; one with one end in what comes in is what the text then
  // says; and music goes in between two tied notes, the tie going on to
  // it. A slur is refused either way.
  //
  // `pastes` is a list of { at, text, where }, { over, text, keep } or
  // { at, length }, each of the first two for one voice. They are made one
  // after the other, each on the source the
  // one before it left, its places carried along by what that one put in
  // and took out. Returns { source, after }, `after` naming for each where
  // the element after what it put in, or took out, begins in the new source
  // (-1 for none), which is where the cursor goes; or { refused }.
  function pasteMusic(A, src, pastes, keepMusic) {
    if (!A || typeof A.parseOnly !== "function") return refuse("engine");
    if (!pastes || !pastes.length) return refuse("pasteNothing");
    // The place a length is asked of, named by its first character written:
    // abcjs counts the space before a note into the note, and music put in
    // before the note goes in past that space, so that a place named by the
    // space would be found again in the music put in (movedBy).
    const written = function (at) {
      while (at < src.length && /[ \t]/.test(src.charAt(at))) at++;
      return at;
    };
    const todo = pastes.map(function (paste) {
      return {
        at: paste.length > 0 ? written(paste.at) : paste.at,
        where: paste.where,
        text: paste.text,
        length: paste.length,
        keep: paste.keep || null,
        over: paste.over
          ? paste.over.map(function (slice) {
              return { from: slice.from, to: slice.to };
            })
          : null,
      };
    });
    // Whether the bars of what is taken out stay (barsStay), asked once for
    // every voice of the stretch and on the source as it was; and where they
    // go, the voices with nothing to see in them, which have none to choose
    // and lose the same bars (unseenCuts).
    const overs = pastes
      .filter(function (paste) {
        return paste.over && !clipText(paste.text);
      })
      .map(function (paste) {
        return paste.over;
      });
    const asked = todo.length;
    let stay = false;
    if (overs.length) {
      const tune = parsed(A, src);
      if (!tune) return refuse("parse");
      stay = barsStay(tune, src, overs);
      if (!stay) {
        unseenCuts(tune, src, overs).forEach(function (cut) {
          todo.push(cut);
        });
      }
    }
    let out = src;
    const after = [];
    const keys = [];
    const wants = [];
    for (let i = 0; i < todo.length; i++) {
      const paste = todo[i];
      const one = paste.gap !== undefined ? gapOut(A, out, paste.gap) : paste.over ? cutOne(A, out, paste.over, paste.text, paste.keep, stay, false, keepMusic) : paste.length > 0 ? lengthOne(A, out, paste.at, paste.length, keepMusic) : pasteOne(A, out, paste.at, paste.text, paste.where, keepMusic);
      if (one.refused) return one;
      const on = function (pos) {
        return movedBy(pos, one.edits);
      };
      for (let m = 0; m < i; m++) if (after[m] >= 0) after[m] = on(after[m]);
      for (let m = i + 1; m < todo.length; m++) {
        if (todo[m].over) {
          todo[m].over.forEach(function (slice) {
            slice.from = on(slice.from);
            slice.to = on(slice.to);
          });
        } else if (todo[m].gap !== undefined) {
          todo[m].gap = on(todo[m].gap);
        } else {
          todo[m].at = on(todo[m].at);
        }
      }
      after[i] = one.after;
      keys[i] = one.key;
      if (one.want) wants.push(one.want);
      out = one.source;
    }
    // The lines a stretch was taken out of, with nothing put in its place,
    // take their bars again from the lines after them (fillLines), and the
    // place each voice's cursor goes to is found again where its line now
    // is.
    if (wants.length) {
      const filled = fillLines(A, out, wants);
      if (filled !== out) {
        for (let i = 0; i < after.length; i++) after[i] = carried(A, out, filled, keys[i], after[i]);
        out = filled;
      }
    }
    return { source: out, after: after.slice(0, asked) };
  }

  // What goes with whole bars taken out of every voice there is something to
  // see in, from the voices there is not: a rest nobody sees (`x12`) goes as
  // the notes do, { over }, and a bar of nothing by one of its barlines,
  // { gap, to } (gapOut). Such a voice has no place in the bar to choose, so no
  // stretch is ever over it, and it was left with the bar the others had
  // lost, a bar late from there on (found on the choir of barsStay, whose
  // upper voice is silent for most of it, 2026-12-17). Only for bars that
  // go whole from all that are cut, the same ones from each.
  function unseenCuts(tune, src, overs) {
    const systems = tune.lines.filter(function (line) {
      return line.staff;
    });
    const spans = stretchSpans(systems, src, overs);
    const slices = {};
    const gaps = [];
    const seen = {};
    spans.forEach(function (span) {
      if (seen[span.s]) return;
      seen[span.s] = true;
      const same = spans.every(function (one) {
        return one.s !== span.s || (one.whole && one.b0 === span.b0 && one.b1 === span.b1);
      });
      if (!same) return;
      span.others.forEach(function (other) {
        const elems = other.voice.elems;
        const notes = [].concat.apply([], other.runs).filter(function (i) {
          return elems[i].el_type === "note";
        });
        if (notes.length) {
          const list = slices[other.voice.key] || (slices[other.voice.key] = []);
          list.push({ from: elems[notes[0]].startChar, to: elems[notes[notes.length - 1]].endChar });
        }
        other.runs.forEach(function (run) {
          if (hasNote(elems, run)) return;
          const at = gapAt(elems, run);
          if (at >= 0) gaps.push({ gap: elems[at].startChar, to: elems[at].endChar });
        });
      });
    });
    return Object.keys(slices)
      .map(function (key) {
        return { over: slices[key], text: null, keep: null };
      })
      .concat(gaps);
  }

  // The barline a bar of nothing goes by, as its element's index: the one
  // that closes it where that is a plain one, the one before it where that
  // is, or -1 where each of the two stands for something.
  function gapAt(elems, run) {
    const bars = run.filter(function (i) {
      return elems[i].el_type === "bar";
    });
    const close = bars[bars.length - 1];
    if (close === undefined) return -1;
    if (elems[close].type === "bar_thin") return close;
    const open = close - 1;
    return open >= 0 && elems[open].el_type === "bar" && elems[open].type === "bar_thin" ? open : -1;
  }

  // The plain barline at the character `at` taken out with the space that
  // set it apart, which is how a bar of nothing goes: { source, after, edits,
  // key }, as cutOne says it.
  function gapOut(A, src, at) {
    const tune = parsed(A, src);
    if (!tune) return refuse("parse");
    const systems = tune.lines.filter(function (line) {
      return line.staff;
    });
    for (let s = 0; s < systems.length; s++) {
      const voices = voicesOf(systems[s]);
      for (let v = 0; v < voices.length; v++) {
        const elems = voices[v].elems;
        for (let e = 0; e < elems.length; e++) {
          const el = elems[e];
          if (el.el_type !== "bar" || el.startChar > at || at >= el.endChar) continue;
          const edit = barlineCut(src, el);
          const out = src.slice(0, edit.from) + src.slice(edit.to);
          const key = voices[v].key;
          const check = verifyBarOut(A, src, out, [{ key: key, s: s, first: e }]);
          if (check) return refuse(check);
          return { source: out, after: -1, edits: [edit], key: key, want: { key: key, counts: barsHad(src, systems, key, []) } };
        }
      }
    }
    return refuse("notePlace");
  }

  // A barline and the space that set it apart, as an edit: the one before
  // it, or where there is none the one after it.
  function barlineCut(src, el) {
    const bar = trimStart(src, el.startChar, el.endChar);
    let from = bar;
    let to = trimEnd(src, el.endChar, bar);
    if (from > 0 && /[ \t]/.test(src.charAt(from - 1))) from--;
    else if (/[ \t]/.test(src.charAt(to))) to++;
    return { from: from, to: to, insert: "" };
  }

  // Where a character of a source stands once edits were made before it: on
  // by what went in, and back by what went out.
  function movedBy(pos, edits) {
    let shift = 0;
    edits.forEach(function (e) {
      if (e.to <= pos) shift += e.insert.length - (e.to - e.from);
    });
    return pos + shift;
  }

  // The text of a paste as one run of music.
  function clipText(text) {
    return String(text === null || text === undefined ? "" : text)
      .replace(/\s+/g, " ")
      .trim();
  }

  function glued(src, i) {
    return i >= 0 && i < src.length && !/\s/.test(src.charAt(i));
  }

  // What the check of a paste says for itself. Any other refusal of a
  // change made over a verse is the verse's: its syllables moved along, or
  // could not be taken out with what went.
  const OWN_REASONS = /^(?:pasteText|noteSlur|noteTie)$/;

  // Music put in before a place, or after an element, and nothing taken
  // out.
  function pasteOne(A, src, at, text, where, keepMusic) {
    const tune = parsed(A, src);
    if (!tune) return refuse("parse");
    const music = clipText(text);
    if (!music) return refuse("pasteNothing");
    const systems = tune.lines.filter(function (line) {
      return line.staff;
    });
    const found = placeOf(systems, at, where === "after");
    if (!found) return refuse("notePlace");
    const elems = found.voice.elems;
    const el = elems[found.index];
    const onLine = voiceOn(src, elems);
    if (/&/.test(musicText(src, elems, onLine))) return refuse("noteUnsafe");
    const after = where === "after";
    // Between two tied notes.
    const parted = (el.rest ? [] : el.pitches || []).some(function (pitch) {
      return after ? !!pitch.startTie : !!pitch.endTie;
    });
    if (keepMusic && parted) return refuse("noteTie");
    const from = trimStart(src, el.startChar, el.endChar);
    const pos = after ? trimEnd(src, el.endChar, from) : from;
    const insert = (after || glued(src, pos - 1) ? " " : "") + music + (!after || glued(src, pos) ? " " : "");
    const edits = [{ from: pos, to: pos, insert: insert }];
    let out = src.slice(0, pos) + insert + src.slice(pos);
    // Under a verse, with `keepMusic`, what the music is given there,
    // nothing, written with it (wordsGiven): its elements are read where it
    // went in, and the reading back says whether anything else moved.
    const pasted = parsed(A, out);
    const line = pasted
      ? pasted.lines.filter(function (one) {
          return one.staff;
        })[found.system]
      : null;
    const now = line ? voiceIn(line, found.voice.key) : null;
    // Raw, between two tied notes: the tie of the note before comes off
    // where it cannot end on the first note pasted (untieBroken). A tie the
    // pasted text ends on that cannot end where it lands is its own, and
    // the paste is refused (openTies, below), the text not rewritten.
    if (!keepMusic && parted && now && now.elems.length > elems.length) {
      const index = after ? found.index + 1 : found.index;
      let next = null;
      for (let i = index; i < index + now.elems.length - elems.length && !next; i++) {
        if (now.elems[i].el_type === "note") next = now.elems[i];
      }
      const off = next ? untieBroken(src, after ? el : tieNeighbour(systems, found.voice.key, found.system, found.index, "before").el, next) : [];
      if (!off) return refuse("noteTie");
      if (off.length) {
        off.forEach(function (e) {
          edits.push(e);
        });
        out = apply(
          src,
          edits.map(function (e) {
            return { from: e.from, to: e.to, insert: e.insert };
          })
        );
        if (out === null) return refuse("noteUnsafe");
      }
    }
    if (keepMusic && now && now.elems.length > elems.length) {
      const index = after ? found.index + 1 : found.index;
      const words = wordsGiven(src, elems, onLine, index, 0, now.elems.slice(index, index + now.elems.length - elems.length));
      if (!words.failed && words.edits.length) {
        words.edits.forEach(function (e) {
          edits.push(e);
        });
        out = apply(
          src,
          edits.map(function (e) {
            return { from: e.from, to: e.to, insert: e.insert };
          })
        );
        if (out === null) return refuse("noteUnsafe");
      }
    }
    if (!keepMusic && openTies(A, out, found.voice.key) > openTies(A, src, found.voice.key)) return refuse("noteTie");
    const plan = { key: found.voice.key, s: found.system, first: found.index, side: after ? "after" : "before", gone: [], music: true, free: !keepMusic };
    const check = verifyPaste(A, src, out, plan);
    if (check.refused) return OWN_REASONS.test(check.refused) ? check : refuse(keepMusic && wordsBelow(src, elems, onLine) ? "noteLyrics" : check.refused);
    return { source: out, after: check.after, edits: edits, key: found.voice.key };
  }

  // Whether a length is one a single note has: a figure, with a dot or
  // with two. Five eighths is a half tied to an eighth, which is two notes.
  function oneFigure(length) {
    for (let figure = 1; figure >= 1 / 128; figure /= 2) {
      if (
        [1, 3 / 2, 7 / 4].some(function (dots) {
          return Math.abs(length - figure * dots) < EPS;
        })
      ) {
        return true;
      }
    }
    return false;
  }

  // A place left another length, and everything else of it as it was: what
  // a stretch leaves of a note it took a part of (pasteMusic). Written as a
  // figure's key writes a length over a note (writeNote), which reads it
  // back, and refuses a note of a tuplet, and with `keepMusic` one tied to
  // another.
  function lengthOne(A, src, at, length, keepMusic) {
    const tune = parsed(A, src);
    if (!tune) return refuse("parse");
    const found = placeOf(
      tune.lines.filter(function (line) {
        return line.staff;
      }),
      at
    );
    if (!found) return refuse("notePlace");
    const el = found.voice.elems[found.index];
    if (el.rest && !/^(?:rest|whole)$/.test(el.rest.type)) return refuse("notePlace");
    if (!oneFigure(length)) return refuse("noteLength");
    const made = writeNote(A, src, at, el.rest ? { rest: true, duration: length } : { step: el.pitches[0].verticalPos, duration: length }, keepMusic);
    if (made.refused) return made;
    const now = made.source;
    // The one run of the text that changed: the place's own.
    let a = 0;
    while (a < src.length && a < now.length && src.charAt(a) === now.charAt(a)) a++;
    let b = 0;
    while (b < src.length - a && b < now.length - a && src.charAt(src.length - 1 - b) === now.charAt(now.length - 1 - b)) b++;
    const edits = now === src ? [] : [{ from: a, to: src.length - b, insert: now.slice(a, now.length - b) }];
    return { source: now, after: -1, edits: edits, key: found.voice.key };
  }

  // ---------- A dot put on a place, or taken off ----------
  //
  // The score mode's `.` (main.js), the owner's ask of 2026-11-16
  // ("Implementa el dot con ."): the place under the cursor, a note, a chord
  // or a rest, made half as long again, or given back its figure where it
  // has a dot already, or two. Written as a figure's key writes a length
  // (writeNote), so the place changes itself and nothing beside it, and its
  // bar is that much longer or shorter, which is the reader's to settle (the
  // owner's call of 2026-10-04); and refused where a figure's key is: on a
  // note of a tuplet, on one of a broken rhythm, whose dot is the rhythm's
  // (`c>d` reads c as a dotted eighth, and a length written on it reads
  // otherwise, which the reading back finds), and with `keep` on a note
  // tied to another. A length that is no figure, with dots or without (five eighths,
  // a half tied to an eighth written as one note), has no dot to put on or
  // take off.
  //
  // Returns what writeNote returns, or { refused }.
  function dotNote(A, src, at, keep) {
    if (!A || typeof A.parseOnly !== "function") return refuse("engine");
    const tune = parsed(A, src);
    if (!tune) return refuse("parse");
    const found = placeOf(
      tune.lines.filter(function (line) {
        return line.staff;
      }),
      at
    );
    if (!found) return refuse("notePlace");
    const el = found.voice.elems[found.index];
    // A rest of whole bars (`Z`) lasts what its bar does, which is no figure
    // a dot is put on, whatever the meter.
    if (el.rest && el.rest.type === "multimeasure") return refuse("noteDot");
    if (el.rest ? !/^(?:rest|whole)$/.test(el.rest.type) : !el.pitches || !el.pitches.length) return refuse("notePlace");
    const length = dotLength(el.duration);
    if (length === null) return refuse("noteDot");
    // A head the place has already, which keeps every head as it is.
    return writeNote(A, src, at, el.rest ? { rest: true, duration: length } : { step: el.pitches[0].verticalPos, duration: length }, keep);
  }

  // The length a dot gives a place, or takes from it: a figure made half as
  // long again, and a figure with one dot or two given back the figure. From
  // the breve down to the 128th, which is a 64th's dot. Null for a length
  // that is no figure with dots or without.
  function dotLength(length) {
    for (let figure = 2; figure > 1 / 256; figure /= 2) {
      if (Math.abs(length - figure) < EPS) return (figure * 3) / 2;
      if (Math.abs(length - (figure * 3) / 2) < EPS || Math.abs(length - (figure * 7) / 4) < EPS) return figure;
    }
    return null;
  }

  // ---------- A sign put on a head, or taken off ----------
  //
  // The score mode's accidentals (main.js), the owner's keys of 2026-11-16:
  // Shift with Up a sharp, with Down a flat, and with the two together a
  // natural, on the head of the cursor's place at the cursor's step. The
  // sign asked for is written in front of that head, or taken off where the
  // head wears it already; nothing else of the place is touched, its length,
  // its other heads, what is written on it.
  //
  // And nothing else of the score, which is all the keys do: `F2 F2` with a
  // sharp on the first F is `^F2 F2`, and the second F is read with the
  // sharp, as the page says it. The owner's call of 2026-12-17, with the two
  // staves drawn: the sign alone, "sin pasar la mano". So nothing is refused
  // for what the sign does to other notes: a head tied to another takes any
  // sign, the tie left between two pitches (abcjs sounds what the tie
  // carries), and so does one whose bar runs on into the next line or whose
  // pitch a grace note wears. What is refused is a sign that cannot be
  // written, on a head that is not there or not plainly enough written to
  // find (below).
  //
  // With `keep`, the sign and what keeps the rest of the music sounding as
  // it did, which is how the keys wrote from 2026-11-16 to 2026-12-17: kept
  // whole for the mode of the score navigation that will look after the
  // music (the owner's, for later: main.js turns it on with
  // SCORE_KEEPS_MUSIC), and in use by writeTie, which writes with it the
  // sign a tie taken off leaves. The rest of this comment is of `keep`.
  //
  // A sign holds to the end of its bar, for the same note in the same octave
  // (measured on abcjs 6.7.0: after `^F` an `F` sounds F sharp and an `f` F
  // natural), so a sign put on or taken off would change the notes after the
  // head in its bar that wear none. They keep the pitch they had: the first
  // of them is given the sign that says it, and the rest read it from there
  // (`F G F` with a sharp on the first F is `^F G =F`). A sign of their own
  // is theirs and stays, one the change leaves saying nothing too: nothing
  // tells a natural written here from one the reader wrote (found by the
  // second reading of 2026-11-16, `F G ^F A` losing its second sharp), so
  // the same key again leaves `^F` taken off and the natural on the F after
  // it, which says the pitch that F has. The editor gives the text back
  // whole where the key is pressed again with nothing else changed
  // (scoreLastToggle in main.js). The notes past a key changed inside the
  // bar are left to the reading back. My call of
  // 2026-11-16, put to the owner with what the page would read otherwise
  // (tests/README.md); the rule a barline put in keeps, which is refused
  // where it would stop a sign from carrying (insertBar).
  //
  // A head held into by a tie from the note before it at its pitch is the
  // owner's ask of 2026-11-24, of `^F4- | ^F2 ^F2` with the cursor on the
  // note tied to: "debo poder con Shift up quitar la alteración". abcjs
  // sounds what the tie carries to such a head whatever it wears
  // (`^F8- | =F8` plays one F sharp, measured), so a sign that says that
  // sound, or none, is the reader's to choose, the two forms a tie is put
  // on with (writeTie): the key takes off a sign there, and puts on one
  // that says what the tie carries, and refuses any other, which would
  // tie two notes. Its notes after it in the bar read none of it in abcjs:
  // a sign put on is written as well on the first of them that reads
  // another (nextReader), as a tie put on writes it (`^F4- | F2 F2` with
  // the sharp put on the second F is `^F4- | ^F2 =F2`); one taken off
  // leaves them as they are, sounding as they did.
  //
  // Refused on any other head tied to another, which would be left tying two
  // pitches, as writeNote refuses a length there.
  //
  // With `keep` or without, refused where the head is not written plainly
  // enough to find (a chord with two heads at one pitch, a quarter tone),
  // and read back with abcjs: the voice reads as it did but for the signs
  // written, and every other voice as it did; and with `keep` every note
  // sounds as it did but the head's own.
  //
  // `at` is a character of the place, `step` the head's (verticalPos, the
  // step the cursor stands on) and `sign` "^", "_" or "=". Returns
  // { source, at }, with where the place begins in the new source, or
  // { refused }.
  const SIGN_TEXT = { sharp: "^", flat: "_", natural: "=", dblsharp: "^^", dblflat: "__" };
  const SIGN_STEP = { "^^": 2, "^": 1, "=": 0, _: -1, __: -2 };
  const STEP_SIGN = { 2: "^^", 1: "^", 0: "=", "-1": "_", "-2": "__" };

  function writeSign(A, src, at, step, sign, keep) {
    if (!A || typeof A.parseOnly !== "function") return refuse("engine");
    if (sign !== "^" && sign !== "_" && sign !== "=") return refuse("notePlace");
    const tune = parsed(A, src);
    if (!tune) return refuse("parse");
    const systems = tune.lines.filter(function (line) {
      return line.staff;
    });
    const found = placeOf(systems, at);
    if (!found) return refuse("notePlace");
    const s = found.system;
    const key = found.voice.key;
    const elems = found.voice.elems;
    const first = found.index;
    const el = elems[first];
    const pitch = el.rest
      ? null
      : (el.pitches || []).filter(function (one) {
          return one.verticalPos === step;
        })[0];
    if (!pitch) return refuse("notePlace");
    const held = !!keep && heldInto(systems, found.voice.key, found.system, found.index, pitch);
    if (keep && (pitch.startTie || pitch.endTie) && !held) return refuse("noteTie");
    const had = pitch.accidental ? SIGN_TEXT[pitch.accidental] : "";
    if (had === undefined) return refuse("noteUnsafe");
    const own = headText(src, el, pitch.pitch);
    if (!own || own.sign !== had) return refuse("noteUnsafe");
    const now = had === sign ? "" : sign;
    const edits = [{ from: own.from, to: own.from + had.length, insert: now }];
    if (!keep) {
      const bare = apply(src, edits);
      if (bare === null) return refuse("noteUnsafe");
      const wrong = verifySign(A, src, bare, { key: key, s: s, first: first, mended: -1, step: step, sign: now, at: el.startChar, alone: true });
      if (wrong) return refuse(wrong);
      return { source: bare, at: el.startChar };
    }
    if (held) return heldSign(A, src, systems, found, pitch, had, sign, own);

    // The notes after it in its bar that read the sign it leaves: as long
    // as the head sounds as it did, so do they; else the first of them is
    // written with what it sounded.
    const music = voiceOn(src, elems);
    let run = null;
    barsOf(elems, music).forEach(function (bar) {
      if (bar.indexOf(first) >= 0) run = bar;
    });
    if (!run) return refuse("noteUnsafe");
    const bare = carriedIn(systems, key, s, elems, run, first, pitch.pitch);
    const was = had ? SIGN_STEP[had] : bare;
    const will = now ? SIGN_STEP[now] : bare;
    let mended = -1;
    if (was !== will) {
      for (let k = run.indexOf(first) + 1; k < run.length && mended < 0; k++) {
        const later = elems[run[k]];
        // A key changed inside the bar: past it a note reads the sign
        // carried across it or the new key, and what it sounded is not the
        // head's to say; it is left to the reading back, which refuses a
        // change there (the review's `F [K:G] F` with a sharp on the first F
        // was refused for mending the second as if it read the head).
        if (later.el_type === "key") break;
        if (later.el_type !== "note" || later.rest || !later.pitches) continue;
        const same = later.pitches.filter(function (one) {
          return one.pitch === pitch.pitch;
        })[0];
        if (!same) continue;
        // One with a sign of its own reads none from the head, nor does
        // anything after it, and its sign is the reader's.
        if (same.accidental) break;
        const text = headText(src, later, same.pitch);
        if (!text || text.sign !== "") return refuse("noteUnsafe");
        edits.push({ from: text.from, to: text.from, insert: STEP_SIGN[was] });
        mended = run[k];
      }
    }
    const out = apply(src, edits);
    if (out === null) return refuse("noteUnsafe");
    const check = verifySign(A, src, out, { key: key, s: s, first: first, mended: mended, step: step, sign: now, at: el.startChar });
    if (check) return refuse(check);
    return { source: out, at: el.startChar };
  }

  // writeSign's sign on a head held into by a tie, `had` the sign it wears
  // ("" for none), `sign` the key's and `own` where its sign is written. A
  // double sign the tie carries stays: taken off, the tie could not be
  // taken off after it, nor the sign put back, no key writing a double one
  // (`^^F4- | ^^F2`: found by the second reading of 2026-11-24). A sign put
  // on in a bar that runs on into the next line, where nothing after it on
  // this one, a note to write on or a sign of a note's or a grace note's
  // own, says what the notes there read, is refused: the reading back hears
  // the music and not the page, and an F on the next line read with the
  // sharp would sound natural.
  function heldSign(A, src, systems, found, pitch, had, sign, own) {
    const key = found.voice.key;
    const s = found.system;
    const elems = found.voice.elems;
    const first = found.index;
    const el = elems[first];
    const from = tieNeighbour(systems, key, s, first, "before");
    const carried = soundStep(src, systems, key, from, pitch.pitch);
    if (carried === null) return refuse("noteUnsafe");
    const now = had === sign ? "" : sign;
    if (now !== "" && SIGN_STEP[now] !== carried) return refuse("noteTie");
    const edits = [{ from: own.from, to: own.from + had.length, insert: now }];
    let mended = -1;
    if (now !== "") {
      const run = runOf(src, elems, first);
      if (!run) return refuse("noteUnsafe");
      const next = nextReader(systems, key, s, elems, run, first, pitch.pitch);
      const after = s + 1 < systems.length ? voiceIn(systems[s + 1], key) : null;
      const runsOn =
        !!after &&
        after.elems.length > 0 &&
        after.elems[0].el_type !== "bar" &&
        !elems.slice(run[run.length - 1] + 1).some(function (one) {
          return one.el_type === "bar";
        });
      if (next.later < 0 && !next.decided && runsOn) return refuse("noteUnsafe");
      if (next.later >= 0 && next.reads !== SIGN_STEP[now]) {
        const text = headText(src, elems[next.later], pitch.pitch);
        const put = STEP_SIGN[next.reads];
        if (!text || text.sign !== "" || !put) return refuse("noteUnsafe");
        edits.push({ from: text.from, to: text.from, insert: put });
        mended = next.later;
      }
    }
    const out = apply(src, edits);
    if (out === null) return refuse("noteUnsafe");
    const check = verifySign(A, src, out, { key: key, s: s, first: first, mended: mended, step: pitch.verticalPos, sign: now, at: el.startChar });
    if (check) return refuse(check);
    return { source: out, at: el.startChar };
  }

  // The step from its letter a head of the pitch `p` sounds with where it
  // wears no sign of its own, just before the element `first` of `run`, its
  // bar: the sign the last head of that pitch before it in the bar wears,
  // a key changed between them or not (abcjs carries a sign across one:
  // `_F [K:G] F` plays both F flat, measured on 6.7.0), or else the key's
  // for its letter, in any octave, the key being the one in force there
  // (keyAt).
  function carriedIn(systems, key, s, elems, run, first, p) {
    let carried = null;
    run.forEach(function (i) {
      const el = elems[i];
      if (i >= first || el.el_type !== "note" || el.rest || !el.pitches) return;
      el.pitches.forEach(function (one) {
        if (one.pitch === p && one.accidental && SIGN_TEXT[one.accidental]) carried = SIGN_STEP[SIGN_TEXT[one.accidental]];
      });
    });
    if (carried !== null) return carried;
    const letter = "cdefgab".charAt(((p % 7) + 7) % 7);
    let step = 0;
    const k = keyAt(systems, key, s, first);
    ((k && k.accidentals) || []).forEach(function (a) {
      if (String(a.note).toLowerCase() === letter) step = SIGN_STEP[SIGN_TEXT[a.acc]] || 0;
    });
    return step;
  }

  // Whether the head `one` of the element `n` of a voice on the system `s`
  // is held into by a tie from the note before it at its pitch, whose sign
  // abcjs passes over for the rest of the bar (`^F4- | ^F2 F2` plays the
  // last F natural, measured on 6.7.0); one marked so after a tie from
  // another pitch (`f2- ^F2`) keeps its sign for the bar (measured: found
  // by the second reading's sweep of 2026-11-24).
  function heldInto(systems, key, s, n, one) {
    if (!one.endTie) return false;
    const from = tieNeighbour(systems, key, s, n, "before");
    return (
      !!from.el &&
      (from.el.pitches || []).some(function (other) {
        return other.pitch === one.pitch && !!other.startTie;
      })
    );
  }

  // The step a head or a grace note's sign says, or null for none, and for
  // a quarter tone.
  function signStep(one) {
    return one.accidental && SIGN_TEXT[one.accidental] !== undefined ? SIGN_STEP[SIGN_TEXT[one.accidental]] : null;
  }

  // The step a head of the pitch `p` of the element `upTo` of a voice's
  // bar `run` reads, its own sign left aside, as abcjs reads it: the last
  // sign at the pitch before it in the bar, on a grace note (its own among
  // them, which come before it) or on a head no tie from its pitch reaches
  // (heldInto), the element `skip` passed over as well, or else the key in
  // force at it. A sign holds across a key changed in the bar (`_F [K:G] F`
  // plays both F flat, measured), so the key is read only where no sign is.
  function readsAt(systems, key, s, elems, run, upTo, p, skip) {
    let reads = null;
    run.forEach(function (n) {
      const el = elems[n];
      if (n > upTo || el.el_type !== "note" || el.rest) return;
      (el.gracenotes || []).forEach(function (one) {
        if (one.pitch === p && signStep(one) !== null) reads = signStep(one);
      });
      if (n === upTo || n === skip) return;
      (el.pitches || []).forEach(function (one) {
        if (one.pitch === p && !heldInto(systems, key, s, n, one) && signStep(one) !== null) reads = signStep(one);
      });
    });
    return reads !== null ? reads : keyStep(systems, key, { s: s, index: upTo }, p);
  }

  // After a head of the pitch `p` of the element `index` of a voice's bar
  // `run` whose sign abcjs passes over, being held into by a tie: the first
  // note after it in the bar at that pitch with no sign of its own, past a
  // note held into by a tie from its pitch and past a key changed, and what
  // that note reads (readsAt, the head passed over), { later, reads,
  // decided }; `later` -1 where there is none, and `decided` where that is
  // because a grace note or a note before it wears a sign at the pitch,
  // which it reads instead (`{=F}F2`), and the notes after it with it.
  function nextReader(systems, key, s, elems, run, index, p) {
    for (let k = run.indexOf(index) + 1; k < run.length; k++) {
      const el = elems[run[k]];
      if (el.el_type !== "note" || el.rest || !el.pitches) continue;
      if (
        (el.gracenotes || []).some(function (one) {
          return one.pitch === p && signStep(one) !== null;
        })
      ) {
        return { later: -1, reads: null, decided: true };
      }
      const head = el.pitches.filter(function (one) {
        return one.pitch === p;
      })[0];
      if (!head || heldInto(systems, key, s, run[k], head)) continue;
      if (head.accidental) return { later: -1, reads: null, decided: true };
      return { later: run[k], reads: readsAt(systems, key, s, elems, run, run[k], p, index), decided: true };
    }
    return { later: -1, reads: null, decided: false };
  }

  // The key a voice is in at its element `e` of the system `s`: the last one
  // its staff names on a line up to there, or one written inline in the
  // voice before it, as abcjs keeps them (a key written on a line of its own
  // is the staff's of the next line, its naturals listed with it).
  function keyAt(systems, key, s, e) {
    const staff = Number(key.split("/")[0]);
    let found = null;
    for (let i = 0; i <= s; i++) {
      const line = systems[i].staff[staff];
      if (line && line.key) found = line.key;
      const voice = voiceIn(systems[i], key);
      if (!voice) continue;
      const last = i === s ? e : voice.elems.length - 1;
      for (let j = 0; j <= last && j < voice.elems.length; j++) {
        if (voice.elems[j].el_type === "key") found = voice.elems[j];
      }
    }
    return found;
  }

  // Where the head of a place at the pitch `p` is written, as abcjs numbers
  // pitches (0 the C under the treble staff, 7 the `c` over it): { from,
  // sign }, `from` where its sign stands or would stand and `sign` the sign
  // written there, or "". A chord's heads are read one by one, each with
  // the length it may carry and a tie after it. abcjs counts a voice's
  // octave in its pitches (`octave=-1` makes a written F the F below), so
  // the heads written are matched to its pitches by the one shift between
  // the two, read off the place itself (found by the second reading of
  // 2026-11-16: until then a voice with `octave=` refused every sign). Null
  // for a place this does not read: anything else inside a chord's
  // brackets, heads that do not match its pitches by one shift, two heads
  // at that pitch, none, or a quarter tone.
  function headText(src, el, p) {
    const parts = noteParts(src, el);
    if (!parts || !el.pitches) return null;
    const chord = src.charAt(parts.from) === "[";
    const base = chord ? parts.from + 1 : parts.from;
    const text = src.slice(base, chord ? parts.body - 1 : parts.body);
    const head = /\s*(\^\^|\^|__|_|=)?([A-Ga-g])([,']*)[0-9]*(?:\/[0-9]*)*-?\s*/y;
    const heads = [];
    let i = 0;
    while (i < text.length) {
      head.lastIndex = i;
      const m = head.exec(text);
      if (!m || !m[0].length) return null;
      let pitch = "CDEFGAB".indexOf(m[2].toUpperCase()) + (m[2] === m[2].toLowerCase() ? 7 : 0);
      for (let k = 0; k < m[3].length; k++) pitch += m[3].charAt(k) === "'" ? 7 : -7;
      const lead = m[0].length - m[0].replace(/^\s+/, "").length;
      heads.push({ from: base + i + lead, sign: m[1] || "", pitch: pitch });
      i += m[0].length;
    }
    const written = heads.map(function (one) {
      return one.pitch;
    }).sort(function (a, b) {
      return a - b;
    });
    const read = el.pitches.map(function (one) {
      return one.pitch;
    }).sort(function (a, b) {
      return a - b;
    });
    if (!written.length || written.length !== read.length) return null;
    const shift = read[0] - written[0];
    for (let k = 1; k < read.length; k++) if (read[k] - written[k] !== shift) return null;
    const found = heads.filter(function (one) {
      return one.pitch + shift === p;
    });
    return found.length === 1 ? { from: found[0].from, sign: found[0].sign } : null;
  }

  // What the synth plays, track by track, each note with where it was read
  // from: the place it sounds for (startChar), its pitch, and the rest of
  // it (how long, on what, with what gap after it). Null where the synth
  // cannot read the tune.
  function soundsOf(A, src) {
    const tune = parsed(A, src);
    if (!tune) return null;
    try {
      const played = tune.setUpAudio({ chordsOff: true });
      return (played.tracks || []).map(function (track) {
        return track
          .filter(function (event) {
            return event.cmd === "note";
          })
          .map(function (event) {
            return { at: event.startChar, pitch: event.pitch, rest: [event.duration, event.instrument, event.gap].join(",") };
          });
      });
    } catch (e) {
      return null;
    }
  }

  // A voice's item as it reads with the signs of its heads left out: what
  // a sign written changes of it, and nothing else.
  function unsigned(item) {
    const value = JSON.parse(item);
    (value.pitches || []).forEach(function (one) {
      delete one.accidental;
      if (typeof one.name === "string") one.name = one.name.replace(/^(?:\^\^|\^|__|_|=)/, "");
    });
    return JSON.stringify(value);
  }

  // Null when a sign went on as it should, or why it did not: every other
  // voice reads as it did; the voice reads as it did but for the signs of
  // the place (the element `first` of the system `s`) and of the one
  // mended after it, which wear the signs planned; every note sounds as it
  // did but the head's own, which the synth reads at the place (`at`, where
  // the place begins, which a sign written inside it does not move); and
  // every line has the bars it had. What sounds is not asked of a sign
  // written `alone` (writeSign without `keep`), which the notes after it in
  // its bar may read.
  function verifySign(A, before, after, plan) {
    const was = reading(A, before, true);
    const now = reading(A, after);
    if (!was || !now) return "parse";
    const keys = Object.keys(was.voices).sort();
    if (keys.join() !== Object.keys(now.voices).sort().join()) return "noteUnsafe";
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] !== plan.key && was.voices[keys[i]].join("\n") !== now.voices[keys[i]].join("\n")) return "noteUnsafe";
    }
    const a = was.voices[plan.key];
    const b = now.voices[plan.key];
    if (a.length !== b.length) return "noteUnsafe";
    const x = placeIndex(was.at[plan.key], plan);
    const y = plan.mended >= 0 ? placeIndex(was.at[plan.key], { s: plan.s, first: plan.mended }) : -1;
    if (x < 0 || (plan.mended >= 0 && y < 0)) return "noteUnsafe";
    for (let j = 0; j < a.length; j++) {
      if (a[j] === b[j]) continue;
      if ((j !== x && j !== y) || unsigned(a[j]) !== unsigned(b[j])) return "noteUnsafe";
    }
    const head = (JSON.parse(b[x]).pitches || []).filter(function (one) {
      return one.verticalPos === plan.step;
    })[0];
    if (!head || (head.accidental ? SIGN_TEXT[head.accidental] : "") !== plan.sign) return "noteUnsafe";
    const heard = plan.alone ? [] : soundsOf(A, before);
    const heardNow = plan.alone ? [] : soundsOf(A, after);
    if (!heard || !heardNow || heard.length !== heardNow.length) return "noteUnsafe";
    for (let t = 0; t < heard.length; t++) {
      if (heard[t].length !== heardNow[t].length) return "noteUnsafe";
      for (let i = 0; i < heard[t].length; i++) {
        const p = heard[t][i];
        const q = heardNow[t][i];
        if (p.rest !== q.rest) return "noteUnsafe";
        if (p.pitch !== q.pitch && (p.at !== plan.at || q.at !== plan.at)) return "noteUnsafe";
      }
    }
    const bars = systemBars(before, A, plan.key);
    const next = systemBars(after, A, plan.key);
    if (!bars || !next || bars.join() !== next.join()) return "noteUnsafe";
    return null;
  }

  // What a stretch of a voice goes as, before anything is asked of what it
  // leaves behind: the lines it is cut on, the edit of each, and the
  // elements that go with it. `slices` names it line by line, and `music`
  // is what goes in where it began, or nothing. With `keep`, its first
  // place stays, or its last, or both, and what goes is what stands
  // between them. What cutOne makes and then checks, and what cutTakes
  // tells the drawing of.
  // With `stay` the bars stay where they are (barsStay): what goes is what
  // stands in each, and not a barline. Without `keepMusic`, the keys raw
  // (pasteMusic), the verses stay but a line's that goes whole, and the tie
  // into the stretch from the note before it goes too (tieInto).
  function cutPlan(tune, src, slices, music, keep, stay, keepMusic) {
    const systems = tune.lines.filter(function (line) {
      return line.staff;
    });
    if (!slices || !slices.length) return refuse("notePlace");
    let key = null;
    const cuts = [];
    for (let n = 0; n < slices.length; n++) {
      const head = placeOf(systems, slices[n].from);
      const tail = placeOf(systems, slices[n].to - 1);
      if (!head || !tail || head.system !== tail.system || head.voice.key !== tail.voice.key || tail.index < head.index) return refuse("notePlace");
      if (key !== null && head.voice.key !== key) return refuse("notePlace");
      if (cuts.length && head.system <= cuts[cuts.length - 1].s) return refuse("notePlace");
      key = head.voice.key;
      cuts.push({ s: head.system, elems: head.voice.elems, first: head.index, last: tail.index, head: head.index, tail: tail.index });
    }
    // The ends that stay: the cut begins at what is written after the
    // first place, and ends at what is written before the last (some of
    // abcjs's elements stand nowhere in the text, and are no end of it).
    const stays = { first: !!(keep && keep.first), last: !!(keep && keep.last) };
    const inText = function (el) {
      return typeof el.startChar === "number" && typeof el.endChar === "number" && el.endChar > el.startChar;
    };
    if (stays.first) {
      const cut = cuts[0];
      let i = cut.head + 1;
      while (i <= cut.tail && !inText(cut.elems[i])) i++;
      cut.first = i;
    }
    if (stays.last) {
      const cut = cuts[cuts.length - 1];
      let i = cut.tail - 1;
      while (i >= cut.first && !inText(cut.elems[i])) i--;
      cut.last = i;
    }
    // Where the music goes in, for the reading back: before the first
    // thing that goes, or beside the place that stays where nothing goes
    // from the first line.
    let lead = { first: cuts[0].first, side: "before" };
    if (cuts[0].first > cuts[0].last) lead = stays.first ? { first: cuts[0].head, side: "after" } : { first: cuts[0].tail, side: "before" };
    const edits = [];
    const gone = [];
    const eased = [];
    const opens = [];
    let emptied = 0;
    let words = false;
    for (let n = 0; n < cuts.length; n++) {
      const cut = cuts[n];
      const onLine = voiceOn(src, cut.elems);
      if (/&/.test(musicText(src, cut.elems, onLine))) return refuse("noteUnsafe");
      const under = wordsBelow(src, cut.elems, onLine);
      words = words || under;
      if (cut.first > cut.last) {
        // Nothing stands between the places that stay on this line: the
        // music, where there is some, goes in after the first of them, or
        // before the last where the first is not one of them.
        if (n === 0 && music) {
          const el = cut.elems[stays.first ? cut.head : cut.tail];
          const begins = trimStart(src, el.startChar, el.endChar);
          const pos = stays.first ? trimEnd(src, el.endChar, begins) : begins;
          const insert = (stays.first || glued(src, pos - 1) ? " " : "") + music + (!stays.first || glued(src, pos) ? " " : "");
          edits.push({ from: pos, to: pos, insert: insert });
        }
        continue;
      }
      const piece = stay && !music ? emptiedCut(src, cut.elems, onLine, cut.first, cut.last) : stretchCut(src, cut.elems, onLine, cut.first, cut.last, n === 0 ? music : "");
      if (!piece) return refuse("noteUnsafe");
      cut.whole = piece.whole;
      if (piece.edits) {
        piece.edits.forEach(function (e) {
          edits.push(e);
        });
        emptied += piece.emptied;
        if (piece.opened) opens.push(cut.s);
      } else {
        edits.push(piece.edit);
      }
      piece.removed.forEach(function (e) {
        gone.push({ s: cut.s, e: e });
      });
      // With nothing put in, the verses under the line give up what they
      // had for what goes. Music put in has no syllable of its own to take
      // their place, and the reading back refuses it for the verse. That is
      // with `keepMusic`; without, only a line that goes whole takes its
      // verses with it.
      if (under && !music && (keepMusic || piece.whole)) {
        const sung = wordsCut(src, cut.elems, onLine, piece.removed, piece.whole);
        if (sung.failed) return refuse(sung.failed);
        sung.edits.forEach(function (e) {
          edits.push(e);
        });
        sung.eased.forEach(function (e) {
          eased.push({ s: cut.s, e: e });
        });
      }
    }
    if (!keepMusic) {
      const off = tieInto(systems, src, key, cuts[0]);
      if (!off) return refuse("noteTie");
      off.forEach(function (e) {
        edits.push(e);
      });
    }
    return { systems: systems, key: key, cuts: cuts, edits: edits, gone: gone, eased: eased, words: words, lead: lead, opens: opens, emptied: emptied };
  }

  // The marks of the tie into the first note a stretch takes, on the note
  // before it, as edits that take them off (tieOff): what goes with the
  // stretch where Delete is raw, as a single note takes its ties with it
  // (takeOut). Every tie that note has goes, abcjs ending each on the next
  // note. [] where the first note is tied into from no note before it, and
  // null where the ties of that note are not written plainly enough to
  // read (tieMarks).
  function tieInto(systems, src, key, cut) {
    for (let i = cut.first; i <= cut.last; i++) {
      const el = cut.elems[i];
      if (el.el_type !== "note") continue;
      const into = (el.rest ? [] : el.pitches || []).some(function (pitch) {
        return !!pitch.endTie;
      });
      if (!into) return [];
      const near = tieNeighbour(systems, key, cut.s, i, "before").el;
      const from = !!near && (near.rest ? [] : near.pitches || []).some(function (pitch) {
        return !!pitch.startTie;
      });
      return from ? tieOff(src, near) : [];
    }
    return [];
  }

  // The marks of every tie written on a note, as edits that take them off,
  // each with the space a tie written apart had after it (tieMarks); null
  // for a note whose ties are not read here.
  function tieOff(src, el) {
    const marks = tieMarks(src, el);
    if (!marks) return null;
    const edits = [];
    const cut = function (tie) {
      if (tie) edits.push({ from: tie.from, to: tie.to + tie.tail, insert: "" });
    };
    if (!marks.single) cut(marks.chord);
    marks.heads.forEach(function (head) {
      cut(head.tie);
    });
    return edits;
  }

  // How many heads of a note abcjs reads a tie as beginning on, or ending
  // on (`startTie`, `endTie`).
  function tiedHeads(el, key) {
    return el && el.el_type === "note" && !el.rest
      ? (el.pitches || []).filter(function (pitch) {
          return !!pitch[key];
        }).length
      : 0;
  }

  // Whether the ties a note begins all end on the note after it. abcjs
  // marks the heads of that note it ends a tie on, and draws a tie that
  // finds none on to the end of the staff: into a rest or into nothing
  // (`c4- z c4`, `F2- |]`), from a chord into a note of fewer heads
  // (`[CE]2- E2`, the C's), from a head's own tie into a single note
  // (`[C-E]2 C2`), each read with fewer heads ended than begun; into a note
  // of another pitch, or of more heads, it ends them all (`F2- G2`,
  // `F2- [GB]2`, `[CE]2- [EG]2`). Drawn and read on 6.7.0, 2026-12-17
  // (tests/tmp/raw-keys/draw.js).
  function tieEnds(el, next) {
    return tiedHeads(next, "endTie") >= tiedHeads(el, "startTie");
  }

  // How many notes of the voice `key` begin a tie that does not end
  // (tieEnds), -1 where the source is not read: what a key written raw is
  // not to leave more of than it found (insertPlace, pasteOne, cutOne).
  function openTies(A, src, key) {
    const tune = parsed(A, src);
    if (!tune) return -1;
    const systems = tune.lines.filter(function (line) {
      return line.staff;
    });
    let count = 0;
    systems.forEach(function (line, s) {
      const voice = voiceIn(line, key);
      (voice ? voice.elems : []).forEach(function (el, i) {
        if (tiedHeads(el, "startTie") && !tieEnds(el, tieNeighbour(systems, key, s, i, "after").el)) count++;
      });
    });
    return count;
  }

  // Raw, music put in between two tied notes: the ties of the note before
  // it, as edits that take them off, where they cannot end on the note put
  // in first (tieEnds), a rest above all. They come off as a note made a
  // rest takes its ties (writeNote) and as Delete takes those into what it
  // takes (tieInto); a tie that can end goes on to the new note, which is
  // what the text then says. [] where nothing comes off, null where the
  // ties are not written plainly enough to read (tieMarks). Mine, for the
  // owner to confirm (2026-12-17): the other way was to refuse the key.
  function untieBroken(src, near, next) {
    return !near || tieEnds(near, next) ? [] : tieOff(src, near);
  }

  // What Delete would take of each stretch named, `overs` holding for each
  // voice its slices as a paste's `over` names them: the runs of the source
  // that would go, { taken: [{ from, to }] }. The owner's rule for what a
  // stretch chosen wears, 2026-10-06: "que se señale en latón todo lo que
  // de apretar Delete será borrado" (inkScoreSelection in main.js draws it
  // from this). The cut's own reckoning, so the barline that goes with
  // whole bars is the one barCut drops, a line that goes whole goes here
  // too, and the syllables that go with the notes are named in the verses
  // they are written in (wordsCut). And so a place that stays, of which
  // the stretch takes a part, takes nothing with it (`keeps`, for each
  // voice what its `over` would be given as `keep`): the bar it is all of
  // keeps its barline.
  //
  // Nothing is asked of what the cut would leave: this is what Delete
  // reaches for, and it is said as well where Delete would then be refused
  // (half a slur inside the stretch, a note of a tuplet, the whole of a
  // voice), so that a stretch is marked the same whether or not it can
  // go. Not where the verses under a line cannot be read here (versesOf: a
  // line of symbols, a verse carried on with a backslash), which refuses
  // the cut and its naming alike, the places chosen being marked then
  // (main.js). The reading back is also what a cut costs, 58 ms a voice
  // on 64 bars of four voices against 2 ms for the parse (measured
  // 2026-10-06), and the drawing asks at every step of the cursor.
  //
  // Each voice is planned on the source as it is, where pasteMusic makes
  // its cuts one after the other: a cut is reckoned from the voice's own
  // elements on its own lines, which another voice's cut moves along in
  // the text and does not change. { refused } where a stretch is not found
  // in the source or is not one a cut is made of.
  function cutTakes(A, src, overs, keeps, keepMusic) {
    if (!A || typeof A.parseOnly !== "function") return refuse("engine");
    const tune = parsed(A, src);
    if (!tune) return refuse("parse");
    const taken = [];
    const stay = barsStay(tune, src, overs || []);
    for (let i = 0; i < (overs || []).length; i++) {
      const made = cutPlan(tune, src, overs[i], "", keeps ? keeps[i] : null, stay, keepMusic);
      if (made.refused) return made;
      made.edits.forEach(function (e) {
        if (e.to > e.from) taken.push({ from: e.from, to: e.to });
      });
    }
    // And the barlines of the voices there is nothing to see in, which lose
    // the same bars (unseenCuts).
    (stay ? [] : unseenCuts(tune, src, overs || [])).forEach(function (cut) {
      const made = cut.over ? cutPlan(tune, src, cut.over, "", null, false, keepMusic) : { edits: [{ from: cut.gap, to: cut.to }] };
      (made.edits || []).forEach(function (e) {
        if (e.to > e.from) taken.push({ from: e.from, to: e.to });
      });
    });
    return { taken: taken };
  }

  // A stretch of a voice taken out, and music put in where it began, or
  // none. `slices` names it line by line, `keep` which of its ends stays,
  // and `stay` says its bars do (cutPlan). With `loose` a tie on what goes
  // is let go with it (takeOut, which has taken off every tie to a note),
  // as it is without `keepMusic`, where the verses stay as well (cutPlan).
  function cutOne(A, src, slices, text, keep, stay, loose, keepMusic) {
    const tune = parsed(A, src);
    if (!tune) return refuse("parse");
    const music = clipText(text);
    const made = cutPlan(tune, src, slices, music, keep, stay, keepMusic);
    if (made.refused) return made;
    // Nothing between the places that stay, and nothing to put in.
    if (!made.edits.length) return { source: src, after: -1, edits: [], key: made.key };
    const systems = made.systems;
    const key = made.key;
    const cuts = made.cuts;
    const edits = made.edits;
    const gone = made.gone;
    const words = made.words;
    // The voice keeps a place to stand on: with nothing put in, something
    // of it has to stay that is drawn, a note or a rest somebody sees, or
    // a bar with nothing in it, which is a place as well.
    if (!music && !made.emptied) {
      const drawn = drawnPlace;
      let places = 0;
      systems.forEach(function (line) {
        const voice = voiceIn(line, key);
        (voice ? voice.elems : []).forEach(function (el) {
          if (drawn(el)) places++;
        });
      });
      const going = gone.filter(function (g) {
        return drawn(voiceIn(systems[g.s], key).elems[g.e]);
      }).length;
      if (going && going >= places) return refuse("cutAll");
    }
    const out = apply(
      src,
      edits.map(function (e) {
        return { from: e.from, to: e.to, insert: e.insert };
      })
    );
    if (out === null) return refuse("noteUnsafe");
    // Raw, no tie left that abcjs cannot end (openTies): a pasted text's
    // own last one, where it lands.
    if (!keepMusic && openTies(A, out, key) > openTies(A, src, key)) return refuse("noteTie");
    const plan = { key: key, s: cuts[0].s, first: made.lead.first, side: made.lead.side, gone: gone, eased: made.eased, music: !!music, opens: made.opens, loose: !!loose || !keepMusic, free: !keepMusic };
    const check = verifyPaste(A, src, out, plan);
    if (check.refused) return OWN_REASONS.test(check.refused) ? check : refuse(words && keepMusic ? "noteLyrics" : check.refused);
    const result = { source: out, after: check.after, edits: edits, key: key };
    // With nothing put in, what each line of the voice that stays is to
    // have again (fillLines), which pasteMusic sees to once every voice is
    // cut. Where the bars stayed no line is short of any.
    if (!music && !stay) {
      const whole = cuts
        .filter(function (cut) {
          return cut.whole;
        })
        .map(function (cut) {
          return cut.s;
        });
      result.want = { key: key, counts: barsHad(src, systems, key, whole) };
    }
    return result;
  }

  // Whether the bars of a stretch stay where they are when it is taken out,
  // the ones it empties left with nothing in them: where another voice of
  // the line has a note or a rest in one of them, and the stretch is not
  // chosen over that voice. The owner's call of 2026-12-17, on the first bar
  // of the upper voice of a choir chosen and deleted, the bars after it
  // having come a bar early over the other four: "al borrar se tiene que
  // quedar vacío el compás, sin silencio ni nada más". A bar the voice loses
  // alone moves everything after it away from what it is sung with, which is
  // what was done from 2026-10-06 until then, as my reading of their "si
  // elimino un compás entero seleccionado con delete los compases que van
  // delante deben venir a ocupar su lugar". That holds for a bar that goes
  // from the score: chosen over every voice, or with nothing to see in the
  // ones it is not chosen over (a tune of one voice has none).
  function barsStay(tune, src, overs) {
    const systems = tune.lines.filter(function (line) {
      return line.staff;
    });
    const spans = stretchSpans(systems, src, overs);
    return spans.some(function (span) {
      return span.others.some(function (other) {
        return other.runs.some(function (run) {
          return hasDrawn(other.voice.elems, run);
        });
      });
    });
  }

  // The bars a stretch over voices reaches into, line by line and voice by
  // voice: [{ s, b0, b1, whole, others }], from the bar `b0` of the system
  // `s` to the bar `b1`; whether all of the notes of them are in it; and the
  // voices of the line it is not chosen over, { voice, runs }, with the
  // elements each has in those bars. A slice that is not found in the source
  // has none (cutPlan says why).
  function stretchSpans(systems, src, overs) {
    const found = [];
    const chosen = {};
    overs.forEach(function (slices) {
      (slices || []).forEach(function (slice) {
        const head = placeOf(systems, slice.from);
        const tail = placeOf(systems, slice.to - 1);
        if (!head || !tail || head.system !== tail.system || head.voice.key !== tail.voice.key || tail.index < head.index) return;
        chosen[head.system + " " + head.voice.key] = true;
        found.push({ s: head.system, voice: head.voice, first: head.index, last: tail.index });
      });
    });
    return found.map(function (one) {
      const bars = barsAcross(src, systems[one.s]);
      const mine = bars(one.voice);
      const b0 = barWith(mine, one.first);
      const b1 = barWith(mine, one.last);
      const run = [].concat.apply([], mine.slice(b0, b1 + 1));
      return {
        s: one.s,
        b0: b0,
        b1: b1,
        whole: !run.some(function (i) {
          return one.voice.elems[i].el_type === "note" && (i < one.first || i > one.last);
        }),
        others: voicesOf(systems[one.s])
          .filter(function (voice) {
            return !chosen[one.s + " " + voice.key];
          })
          .map(function (voice) {
            return { voice: voice, runs: bars(voice).slice(b0, b1 + 1) };
          }),
      };
    });
  }

  // The text a stretch of a voice's line goes as where its bars stay
  // (barsStay), as { edits, removed, opened, emptied }: one edit for each bar
  // it reaches into, and never a barline. A bar it takes a part of keeps the
  // rest, as stretchCut leaves it. One it takes all of is left as the + adds
  // one, two barlines with nothing between them (`C | | G`, addBar): the
  // barline that opens the bar is written where the line has none, at its
  // head (`opened`; `| | G`), since one barline there opens the line and
  // makes no bar. The last bar of a line that no barline closes goes to the
  // barline before it, past which the voice is open. Null for a bar that
  // holds a field written inline, as for barCut, and for a line with no
  // barline at all, of which nothing would be left.
  function emptiedCut(src, elems, music, first, last) {
    const edits = [];
    const removed = [];
    let opened = false;
    let emptied = 0;
    const bars = columnsOf(elems, music);
    for (let n = 0; n < bars.length; n++) {
      const run = bars[n];
      const notes = run.filter(function (i) {
        return elems[i].el_type === "note";
      });
      const mine = notes.filter(function (i) {
        return i >= first && i <= last;
      });
      if (!mine.length) continue;
      const a = mine[0];
      const b = mine[mine.length - 1];
      if (mine.length < notes.length) {
        const piece = stretchCut(src, elems, music, a, b, "");
        if (!piece) return null;
        edits.push(piece.edit);
        piece.removed.forEach(function (i) {
          removed.push(i);
        });
        continue;
      }
      const barline = function (i) {
        return elems[i].el_type === "bar";
      };
      if (
        run.some(function (i) {
          return !barline(i) && elems[i].el_type !== "note";
        })
      ) {
        return null;
      }
      const open =
        n > 0 ||
        run.some(function (i) {
          return i < a && barline(i);
        });
      const closed = run.some(function (i) {
        return i > b && barline(i);
      });
      if (!open && !closed) return null;
      let from = trimStart(src, elems[a].startChar, elems[a].endChar);
      let to = trimEnd(src, elems[b].endChar, from);
      let insert = "";
      const lineTo = lineEnd(src, to);
      if (closed) {
        to = trimStart(src, to, lineTo);
        insert = (glued(src, from - 1) ? " " : "") + (open ? "" : "| ");
        if (!open) opened = true;
      } else if (/^[ \t]*$/.test(src.slice(to, lineTo))) {
        to = lineTo;
        from = trimEnd(src, from, lineStart(src, from));
      } else {
        to = trimStart(src, to, lineTo);
      }
      edits.push({ from: from, to: to, insert: insert });
      mine.forEach(function (i) {
        removed.push(i);
      });
      emptied++;
    }
    return { edits: edits, removed: removed, opened: opened, emptied: emptied, whole: false };
  }

  // The text a stretch of a voice's line goes as, from its element `first`
  // to its element `last`, both notes or rests, as { edit, removed, whole }:
  // the edit, with `text` put in its place where there is one; the elements
  // of the line it takes; and whether that is the whole line. Whole bars
  // with nothing put in go as bars do (barCut). Anything else is the text
  // from the first place to the last and what is written between them, and
  // the notes on either side are left apart as they were: the space after
  // it goes with it, but where it was written against what comes before
  // it; one stays where it stood against both sides and held a space
  // itself, so that two beams it kept apart are not written as one; and at
  // the end of a line the space before it goes too. Null for whole bars
  // that cannot go (barCut).
  function stretchCut(src, elems, music, first, last, text) {
    const bars = barsOf(elems, music);
    let b0 = -1;
    let b1 = -1;
    bars.forEach(function (run, n) {
      if (run.indexOf(first) >= 0) b0 = n;
      if (run.indexOf(last) >= 0) b1 = n;
    });
    if (b0 < 0 || b1 < 0) return null;
    const note = function (i) {
      return elems[i].el_type === "note";
    };
    const opens = !bars[b0].some(function (i) {
      return i < first && note(i);
    });
    const closes = !bars[b1].some(function (i) {
      return i > last && note(i);
    });
    if (!text && opens && closes) return barCut(src, elems, music, bars, b0, b1);
    const removed = [];
    for (let i = first; i <= last; i++) {
      const type = elems[i].el_type;
      if (type === "note" || type === "bar" || type === "part") removed.push(i);
    }
    let from = trimStart(src, elems[first].startChar, elems[first].endChar);
    let to = trimEnd(src, elems[last].endChar, from);
    let insert = "";
    if (text) {
      insert = (glued(src, from - 1) ? " " : "") + text + (glued(src, to) ? " " : "");
    } else {
      const lineTo = lineEnd(src, to);
      if (/^[ \t]*$/.test(src.slice(to, lineTo))) {
        to = lineTo;
        from = trimEnd(src, from, lineStart(src, from));
      } else if (!glued(src, from - 1)) {
        to = trimStart(src, to, lineTo);
      } else if (glued(src, to) && /\s/.test(src.slice(from, to))) {
        insert = " ";
      }
    }
    return { edit: { from: from, to: to, insert: insert }, removed: removed, whole: false };
  }

  // The unit a length is counted in where a place is written, in whole
  // notes (`L:`, which a voice may have of its own, or the one the meter
  // gives a tune that names none): the length of a rest written with no
  // number at the head of the place's line, read by abcjs. What tells music
  // copied under one unit from the place it is pasted at under another,
  // where the same text would be other lengths (main.js). Null where there
  // is no reading it.
  function unitAt(A, src, at) {
    if (!A || typeof A.parseOnly !== "function") return null;
    const tune = parsed(A, src);
    if (!tune) return null;
    const systems = tune.lines.filter(function (line) {
      return line.staff;
    });
    const found = placeOf(systems, at);
    if (!found) return null;
    const el = found.voice.elems[found.index];
    const head = lineHead(src, lineStart(src, trimStart(src, el.startChar, el.endChar)));
    const probe = parsed(A, src.slice(0, head) + "z " + src.slice(head));
    const lines = probe
      ? probe.lines.filter(function (line) {
          return line.staff;
        })
      : [];
    const voice = lines[found.system] ? voiceIn(lines[found.system], found.voice.key) : null;
    const first = voice
      ? voice.elems.filter(function (e) {
          return e.el_type === "note";
        })[0]
      : null;
    return first && first.rest && first.duration > 0 ? first.duration : null;
  }

  // The parts of a text to paste: [{ voice, text }], a part for each `V:`
  // line with the music under it, as the mode's copy writes several voices,
  // and one of no voice (null) for music with none over it, which is the
  // cursor's. The lines of a part are one run of music: where a copy was cut
  // by the end of a line the music goes on. A text with anything else on a
  // line of its own (a field, a verse, a directive) is no music to put in
  // at a place, and neither is one with no music at all.
  function clipParts(text) {
    const parts = [];
    let part = null;
    const lines = String(text || "")
      .replace(/\r\n?/g, "\n")
      .split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      const kind = lineKind(line);
      if (kind === "blank") continue;
      if (kind === "voice") {
        const id = /^V:[ \t]*([^\s\]%]+)/.exec(line);
        if (!id) return refuse("pasteText");
        part = { voice: id[1], lines: [] };
        parts.push(part);
        continue;
      }
      if (kind !== "music") return refuse("pasteText");
      if (!part) {
        part = { voice: null, lines: [] };
        parts.push(part);
      }
      part.lines.push(line);
    }
    const out = parts
      .filter(function (p) {
        return p.lines.length > 0;
      })
      .map(function (p) {
        return { voice: p.voice, text: p.lines.join(" ") };
      });
    return out.length ? out : refuse("pasteNothing");
  }

  // ---------- A stretch made rests ----------
  //
  // The score mode's 0 with a stretch chosen (main.js), the owner's ask of
  // 2026-10-04, for the reader who wants the stretch silent and not gone:
  // "al marcar 0 todas las notas del tramo elegido se sustituyen por su
  // silencio". Each note or chord among the places named becomes a rest as
  // long as it was, so every bar keeps its length; the rests among them
  // stay as they are. What is written on a note stays on its rest, as it
  // does where one note is made a rest (writeNote): a chord symbol, a
  // decoration, grace notes.
  //
  // A slur or a tie between two of the notes goes with them, a rest having
  // neither. A tie with its other end on a note that stays goes as well,
  // its mark taken off that note where it is the note before (tieOff), as
  // 0 takes the ties of a single note (writeNote); a slur so is refused.
  // The verses under a line stay as they are written, so the syllable a
  // note made a rest had goes on to the next note. Both the owner's call of
  // 2026-12-17, the keys raw. With `keep`, as until then: a tie with its
  // other end on a note that stays is refused, as it was for a single note,
  // and a verse under a line gives its rests no syllable, the ones it gave
  // the notes made rests going with them and every other note keeping its
  // own (wordsRested, the owner's call of 2026-10-15; until then a verse
  // under the line was refused).
  //
  // `ats` is a character of each place, of any voice. Returns { source },
  // with `same` where they hold no note; or { refused }.
  function restMusic(A, src, ats, keep) {
    if (!A || typeof A.parseOnly !== "function") return refuse("engine");
    const tune = parsed(A, src);
    if (!tune) return refuse("parse");
    const systems = tune.lines.filter(function (line) {
      return line.staff;
    });
    // The notes and rests of each voice in the order they are read, which
    // is what a tie runs along.
    const order = {};
    systems.forEach(function (line, s) {
      voicesOf(line).forEach(function (voice) {
        const list = order[voice.key] || (order[voice.key] = []);
        voice.elems.forEach(function (el, e) {
          if (el.el_type === "note") list.push({ key: voice.key, s: s, e: e, el: el, elems: voice.elems });
        });
      });
    });
    const picked = [];
    const chosen = function (item) {
      return (
        !!item &&
        picked.some(function (p) {
          return p.el === item.el;
        })
      );
    };
    for (let n = 0; n < (ats || []).length; n++) {
      const found = placeOf(systems, ats[n]);
      if (!found) return refuse("notePlace");
      const item = order[found.voice.key].filter(function (o) {
        return o.s === found.system && o.e === found.index;
      })[0];
      if (!item.el.rest && !chosen(item)) picked.push(item);
    }
    if (!picked.length) return { source: src, same: true };
    const keys = Object.keys(order);
    // The notes that stay whose tie into a note made a rest goes (raw).
    const untie = [];
    for (let v = 0; v < keys.length; v++) {
      const list = order[keys[v]];
      for (let i = 0; i < list.length; i++) {
        if (!chosen(list[i])) continue;
        const pitches = list[i].el.pitches || [];
        const tied = function (end) {
          return pitches.some(function (pitch) {
            return !!pitch[end];
          });
        };
        if (keep && ((tied("startTie") && !chosen(list[i + 1])) || (tied("endTie") && !chosen(list[i - 1])))) return refuse("noteTie");
        if (!keep && tied("endTie") && list[i - 1] && !chosen(list[i - 1]) && !list[i - 1].el.rest) untie.push(list[i - 1].el);
      }
      const half = heldWhole(
        list.filter(chosen).map(function (item) {
          return item.el;
        })
      );
      if (half && (keep || half !== "noteTie")) return refuse(half);
    }
    const edits = [];
    for (let n = 0; n < untie.length; n++) {
      const off = tieOff(src, untie[n]);
      if (!off) return refuse("noteTie");
      off.forEach(function (e) {
        edits.push(e);
      });
    }
    for (let n = 0; n < picked.length; n++) {
      const p = picked[n];
      const el = p.el;
      const onLine = voiceOn(src, p.elems);
      if (/&/.test(musicText(src, p.elems, onLine))) return refuse("noteUnsafe");
      const parts = noteParts(src, el);
      if (!parts) return refuse("noteUnsafe");
      const end = trimEnd(src, el.endChar, parts.length);
      // The length as it is written after the note; a chord with lengths
      // inside its brackets has none to keep, and its rest's is counted in
      // the unit abcjs reads a rest written there with none in.
      let size = src.slice(parts.body, parts.length);
      if (src.charAt(parts.from) === "[" && /[0-9/]/.test(src.slice(parts.from + 1, parts.body - 1))) {
        const probe = parsed(A, src.slice(0, parts.from) + "z" + src.slice(parts.length));
        const seen = probe ? elementAt(probe, p.s, p.key, p.e) : null;
        if (!seen || seen.el_type !== "note" || !seen.rest) return refuse("noteUnsafe");
        size = restLength(el.duration, seen.duration);
        if (size === null) return refuse("noteUnsafe");
      }
      const head = withoutSlurs(src.slice(el.startChar, parts.from));
      const tail = src.slice(parts.length, end).replace(/[-)]/g, "");
      edits.push({ from: el.startChar, to: end, insert: head + "z" + size + tail });
    }
    // The verses, a voice's line at a time: the notes made rests on one
    // system in one voice share the list of that voice's elements there
    // (`elems`).
    const lines = [];
    picked.forEach(function (p) {
      const line = lines.filter(function (l) {
        return l.elems === p.elems;
      })[0];
      if (line) line.turned.push(p.e);
      else lines.push({ elems: p.elems, turned: [p.e] });
    });
    let sung = false;
    for (let l = 0; l < lines.length; l++) {
      const onLine = voiceOn(src, lines[l].elems);
      if (!keep || !wordsBelow(src, lines[l].elems, onLine)) continue;
      sung = true;
      const words = wordsRested(src, lines[l].elems, onLine, lines[l].turned);
      if (words.failed) return refuse(words.failed);
      words.edits.forEach(function (e) {
        edits.push(e);
      });
    }
    const out = apply(src, edits);
    if (out === null) return refuse("noteUnsafe");
    const check = verifyRests(
      A,
      src,
      out,
      picked.map(function (p) {
        return { key: p.key, s: p.s, e: p.e };
      }),
      !keep
    );
    // Under a verse what the reading back finds is said as it was before the
    // syllables went with the rests.
    if (check) return refuse(sung ? "noteLyrics" : check);
    return { source: out };
  }

  // What is written on a note before it, without the slurs it opens: every
  // `(` that is no tuplet's, outside a chord symbol, a decoration and grace
  // notes, which are read past as noteParts reads them.
  function withoutSlurs(text) {
    let out = "";
    let i = 0;
    while (i < text.length) {
      const c = text.charAt(i);
      const close = c === '"' || c === "!" || c === "+" ? c : c === "{" ? "}" : null;
      if (close) {
        const j = text.indexOf(close, i + 1);
        const to = j < 0 ? text.length : j + 1;
        out += text.slice(i, to);
        i = to;
        continue;
      }
      if (c !== "(" || /[0-9]/.test(text.charAt(i + 1))) out += c;
      i++;
    }
    return out;
  }

  // ---------- A place taken out ----------
  //
  // The score mode's Delete and Backspace (main.js), the one way anything
  // is taken out. What it takes goes with the time it held, a note as a
  // rest does, and the bar is that much shorter: the owner's call of
  // 2026-10-04, when Delete came to take a stretch out whole and 0 to make
  // rests of it, "para que quede la simetría, cambia también el delete
  // sobre una nota, que la borra en vez de poner un silencio". For two days
  // before it a note left a rest as long, and went on a second press (their
  // "cuando la nota se elimine debe aparecer un silencio", 2026-10-02): the
  // key that makes a rest of a note is 0 now, and of nothing else.
  //
  // On a chord the head at the cursor's step goes and the chord stays as
  // long as it was, with the heads it has left (writeNote with `off`). At a
  // step the place has no head at, nothing goes (the owner's call of
  // 2026-10-03: "Delete solo debe funcionar encima de C o G, no en un
  // espacio vacío"). A rest goes from any height.
  //
  // What goes of a place is the place as written, with whatever stands on
  // it (a chord symbol over it, a decoration), and the space after it, or
  // the space before it at the end of a line. The verses under the line
  // stay as they are written, so the syllables after it move back by one:
  // the owner's call of 2026-12-17, the keys raw. With `keep`, as until
  // then, what the verses gave it goes with it (wordsCut). A slur that opens or closes on it is
  // refused; anything else it held together with the music around it (a
  // note of a tuplet, of a broken rhythm) the reading back finds changed,
  // and refuses.
  //
  // A tie into the head or out of it goes with it, the owner's ask of
  // 2026-11-22 ("si doy fn delete quiero que borre la nota y la
  // ligadura", and "borran la nota como si el dibujito de la ligadura no
  // existiera, por lo que sobrevivirá la otra nota"): the tie out of it
  // taken off as its key takes it off (writeTie; with `keep` it writes on
  // the note it tied the sign the tie carried to it, so that the note left
  // sounds as it did, and since 2026-12-17 nothing is written without),
  // the tie into it with nothing written on the head, which
  // goes (`bare`: no courtesy natural left after it), and then the head
  // taken out of what that leaves, the changes checked each on its own and
  // handed back as one.
  // Refused, as a tie was until then ("A tie crosses here"), where the tie
  // cannot be taken off so (writeTie's refusals: a tie across a repeat's
  // barline, a head's own tie in a chord abcjs ends elsewhere), and where a
  // head of a chord goes and another head of it is tied (writeNote).
  //
  // The only place of its bar takes the bar with it (the owner's "si hay un
  // silencio que llena todo el compás y se da delete, el compás se borra"),
  // as a bar is added, in every voice of the line, where no other has
  // anything in it that the place was sung or silent with; where one has,
  // the bar stays, with nothing in it (takeBarOut). Read back as
  // everything else is: the voice reads as it did but for that place, or
  // every voice but for that bar, and every line has the bars it had, but
  // the one a bar went from, which then takes one again from the line
  // after it (fillLines). Returns { source, at }, with where the place
  // that took the index of the one that went begins (-1 for none), or the
  // place's own for a head, `same` with it where there was no head to
  // take, and `emptied` where the bar was left empty; or { refused }.
  function takeOut(A, src, at, step, untied, keep) {
    if (!A || typeof A.parseOnly !== "function") return refuse("engine");
    const tune = parsed(A, src);
    if (!tune) return refuse("parse");
    const systems = tune.lines.filter(function (line) {
      return line.staff;
    });
    const found = placeOf(systems, at);
    if (!found) return refuse("notePlace");
    const s = found.system;
    const key = found.voice.key;
    const elems = found.voice.elems;
    const first = found.index;
    const el = elems[first];
    if (el.rest && !/^(?:rest|whole|multimeasure)$/.test(el.rest.type)) return refuse("notePlace");
    const heads = el.rest ? [] : el.pitches || [];
    if (!el.rest) {
      const head = heads.filter(function (pitch) {
        return pitch.verticalPos === step;
      })[0];
      if (head && (head.startTie || head.endTie) && !untied) {
        const loose = untieHead(A, src, systems, found, head, step, keep);
        if (loose.refused) return loose;
        return takeOut(A, loose.source, loose.at, step, true, keep);
      }
      // No head at the step, which writeNote says as `same`, or a chord,
      // which keeps the heads it has left.
      const there = heads.some(function (pitch) {
        return pitch.verticalPos === step;
      });
      if (!there || heads.length > 1) return writeNote(A, src, at, { step: step, off: true }, keep);
      // A tie would be left tying what is no longer the same note: but the
      // ties taken off above (`untied`), where what is left is one to
      // nothing, which goes with the place's own text.
      if (
        !untied &&
        heads.some(function (pitch) {
          return !!pitch.startTie || !!pitch.endTie;
        })
      ) {
        return refuse("noteTie");
      }
    }
    // A slur that opens or closes on the place would be left with one end:
    // abcjs reads the `)` of `(C D)` with its C gone as the end of nothing,
    // and draws no slur (measured), which the reading back cannot tell from
    // the slur it was.
    if (
      el.startSlur ||
      el.endSlur ||
      heads.some(function (pitch) {
        return !!pitch.startSlur || !!pitch.endSlur;
      })
    ) {
      return refuse("noteSlur");
    }
    const music = voiceOn(src, elems);
    const bars = barsAcross(src, systems[s])(found.voice);
    const b = barWith(bars, first);
    if (b < 0) return refuse("noteUnsafe");
    if (/&/.test(musicText(src, elems, music))) return refuse("noteUnsafe");
    const others = bars[b].filter(function (i) {
      return i !== first && elems[i].el_type === "note";
    });
    if (!others.length) return takeBarOut(A, src, systems, found, b, untied, keep);
    // The place and the space after it; but where it was written against
    // what comes before it, the space stays, or the notes on either side
    // would be written together (`Cz D` is `C D`, not `CD`); and at the end
    // of a line, the space before it too.
    let from = trimStart(src, el.startChar, el.endChar);
    let to = el.endChar;
    if (from > 0 && !/\s/.test(src.charAt(from - 1))) to = trimEnd(src, el.endChar, from);
    const close = lineEnd(src, to);
    if (/^[ \t]*$/.test(src.slice(to, close))) {
      to = close;
      from = trimEnd(src, from, lineStart(src, from));
    }
    const words = keep ? wordsCut(src, elems, music, [first], false) : { edits: [], eased: [] };
    if (words.failed) return refuse(words.failed);
    const out = apply(src, [{ from: from, to: to, insert: "" }].concat(words.edits));
    if (out === null) return refuse("noteUnsafe");
    const check = verifyOut(A, src, out, { s: s, key: key, voices: [{ key: key, removed: [first], eased: words.eased }], bars: 0, free: !keep });
    if (check) return refuse(keep && wordsBelow(src, elems, music) ? "noteLyrics" : check);
    return { source: out, at: placeAfter(A, out, systems, key, s, first) };
  }

  // The ties of the head `head` of the place `found`, at the step `step`,
  // taken off before it is taken out (takeOut): the one into it from the
  // note before, which abcjs marks on whatever note follows a tie and is
  // this head's only where that note ties its pitch; and the one out of it
  // into the note after, where that note has its pitch, a tie to nothing
  // going with the place's own text. The one out of it first where the
  // head wears no sign and the tie into it gives it its sound, so that the
  // sign written on the note after is the one the head sounds while still
  // tied into: the other way round, the middle of `^F8- | F8- | F8` taken
  // out left `^F8 | F8`, the last F natural (found by the second reading
  // of 2026-11-24). Elsewhere the one into it first, as until then, the
  // check of the one out of it reading the text that leaves (a chain of a
  // head's own ties through chords of one, taken off the other way round,
  // was let through with strikes over one another: found by the same
  // reading). Returns { source, at }, `at` where the place begins in it,
  // or { refused }.
  //
  // A tie that cannot come off with the sound kept comes off alone, as its
  // key takes it: since 2026-12-17 the keys tie two different notes
  // (`F4- G4`), one sign into another (`^F4- | _F4`) and across a repeat,
  // and the owner's rule for Delete on either note is that it goes "como si
  // el dibujito de la ligadura no existiera" (2026-11-22). Until then a
  // note tied so, which only typing could write, was refused.
  //
  // All that is with `keep`. Without it, the keys raw since 2026-12-17,
  // each tie comes off alone as its key takes it off, the one into the
  // head first, and nothing is written on the note left (`^F4- | F4` with
  // the F sharp taken out leaves `F4`, an F natural).
  function untieHead(A, src, systems, found, head, step, keep) {
    const key = found.voice.key;
    let now = src;
    let at = found.voice.elems[found.index].startChar;
    const has = function (near, tied) {
      return (
        !!near.el &&
        (near.el.pitches || []).some(function (one) {
          return one.pitch === head.pitch && (!tied || !!one.startTie);
        })
      );
    };
    const into = !!head.endTie && has(tieNeighbour(systems, key, found.system, found.index, "before"), true);
    const outOf = !!head.startTie && has(tieNeighbour(systems, key, found.system, found.index, "after"), false);
    // A tie into the place from a single note of another pitch, taken off
    // alone. None where abcjs marks the end of one the note before it does
    // not have: the first note of a second ending, held into from the note
    // before the first.
    const before = tieNeighbour(systems, key, found.system, found.index, "before").el;
    const other = !!head.endTie && !into && !!before && !!before.pitches && before.pitches.length === 1 && !!before.pitches[0].startTie;
    if (head.endTie && !into && !other) return refuse("noteTie");
    // And its own into a note that has not its pitch, whose end abcjs marks
    // there: gone with the place's text alone, the note after it would read
    // otherwise and the check refuse it.
    const after = tieNeighbour(systems, key, found.system, found.index, "after").el;
    if (!keep) {
      const ways = (head.endTie ? ["before"] : []).concat(head.startTie && !!after && !!after.pitches && after.pitches.length > 0 ? ["after"] : []);
      for (let i = 0; i < ways.length; i++) {
        const off = writeTie(A, now, at, step, ways[i], false);
        if (off.refused) return refuse("noteTie");
        now = off.source;
        at = off.at;
      }
      return { source: now, at: at };
    }
    const onto = !!head.startTie && !outOf && found.voice.elems[found.index].pitches.length === 1 && !!after && !!after.pitches && after.pitches.length > 0;
    // Into a note with a sign of its own the tie comes off alone as well:
    // that sign is what the note says once the tie is gone, and the one the
    // tie carried was written over it (`^F4- | _F4` with the F sharp taken
    // out left `^F4`).
    const signed =
      outOf &&
      after.pitches.some(function (one) {
        return one.pitch === head.pitch && !!one.accidental;
      });
    const place = { s: found.system, index: found.index, el: found.voice.elems[found.index] };
    const given = into && outOf && !head.accidental && soundStep(src, systems, key, place, head.pitch) !== soundStep(src, systems, key, place, head.pitch, true);
    const steps = given ? ["after", "before"] : (into || other ? ["before"] : []).concat(outOf || onto ? ["after"] : []);
    for (let i = 0; i < steps.length; i++) {
      let off = signed && steps[i] === "after" ? null : writeTie(A, now, at, step, steps[i], false, steps[i] === "before", null, true);
      if (!off || off.refused) off = writeTie(A, now, at, step, steps[i], false);
      if (off.refused) return refuse("noteTie");
      now = off.source;
      at = off.at;
    }
    return { source: now, at: at };
  }

  // The ties into a place from the note before it taken off, each as its key
  // takes it off (writeTie, raw) and read back on its own: what 0 does
  // before it makes a tied note a rest (writeNote). Refused where abcjs
  // marks the end of a tie on the place that the note before does not
  // begin (the first note of a second ending, held into from the note
  // before the first), and where a tie does not come off. Returns
  // { source, at }, `at` where the place begins in it.
  function untieInto(A, src, at) {
    let now = src;
    let here = at;
    for (let turn = 0; turn < 8; turn++) {
      const tune = parsed(A, now);
      if (!tune) return refuse("parse");
      const systems = tune.lines.filter(function (line) {
        return line.staff;
      });
      const found = placeOf(systems, here);
      if (!found) return refuse("notePlace");
      const el = found.voice.elems[found.index];
      const head = (el.pitches || []).filter(function (pitch) {
        return !!pitch.endTie;
      })[0];
      if (!head) return { source: now, at: el.startChar };
      const near = tieNeighbour(systems, found.voice.key, found.system, found.index, "before").el;
      const tied = (near && !near.rest ? near.pitches || [] : []).filter(function (pitch) {
        return !!pitch.startTie;
      });
      const into =
        tied.some(function (pitch) {
          return pitch.pitch === head.pitch;
        }) ||
        (tied.length === 1 && near.pitches.length === 1);
      if (!into) return refuse("noteTie");
      const off = writeTie(A, now, el.startChar, head.verticalPos, "before", false);
      if (off.refused) return refuse("noteTie");
      now = off.source;
      here = off.at;
    }
    return refuse("noteTie");
  }

  // The bar that the place `found` is all of, in the bar `b` of its line,
  // taken out. A bar of nothing is no bar abcjs counts (`C2 | | D2` reads
  // as two bars), so the bar goes with one of its barlines: the one that
  // closes it, or where that one says more than a plain barline does (a
  // repeat, the end of the tune), the one before it, so that `C4 | z4 |]`
  // is `C4 |]`. A bar no barline closes goes alone, and a bar that is all
  // of its line takes the line. The score's only bar stays: a score of
  // nothing has no place for the cursor to stand on, nor a barline for a
  // bar to be added at.
  //
  // It goes from every voice of the line where the others have nothing in it
  // to keep, which is how an empty bar is taken out of a score, and one of
  // them that cannot let it go (it has no such bar, verses under it that
  // cannot be read here: versesOf) refuses it for all. With it goes what the
  // verses under each line gave the bar, and the verses of a line that goes
  // whole (wordsCut).
  //
  // Where another voice has something in it the bar stays in them all, and
  // the place's own is left with nothing in it ({ emptied }), the owner's
  // call of 2026-12-17 (barsStay). What the others have to have for that:
  // under a rest, a note, since a bar of rests is taken out by any of them;
  // and under a note, a note or a rest, since a note taken out is a note
  // taken out, and the rests were not asked about. Until 2026-10-04 a rest
  // beside music was refused ("Another voice plays here"), and from then on
  // the bar went from the place's own voice alone, a bar short of the others
  // from there to its end.
  function takeBarOut(A, src, systems, found, b, untied, keep) {
    const s = found.system;
    const key = found.voice.key;
    const across = barsAcross(src, systems[s]);
    const el = found.voice.elems[found.index];
    const stays = voicesOf(systems[s]).some(function (voice) {
      return (
        voice.key !== key &&
        (across(voice)[b] || []).some(function (i) {
          const one = voice.elems[i];
          return el.rest ? one.el_type === "note" && !one.rest : drawnPlace(one);
        })
      );
    });
    if (stays) {
      const left = cutOne(A, src, [{ from: el.startChar, to: el.endChar }], "", null, true, untied, keep);
      return left.refused ? left : { source: left.source, at: left.after, emptied: true };
    }
    const counts = systemBars(src, A, key);
    const total = (counts || []).reduce(function (sum, n) {
      return sum + n;
    }, 0);
    if (total <= 1) return refuse("barOnly");
    const cutOf = function (voice) {
      const elems = voice.elems;
      const music = voiceOn(src, elems);
      const bars = across(voice);
      if (!music.length || bars.length <= b) return { failed: "voices" };
      if (/&/.test(musicText(src, elems, music))) return { failed: "noteUnsafe" };
      if (!hasNote(elems, bars[b])) {
        const gap = gapAt(elems, bars[b]);
        if (gap < 0) return { failed: "noteUnsafe" };
        return { key: voice.key, edits: [barlineCut(src, elems[gap])], removed: [gap], eased: [], had: barsHad(src, systems, voice.key, []) };
      }
      const cut = barCut(src, elems, music, bars, b);
      if (!cut) return { failed: "noteUnsafe" };
      // A line that goes whole takes its verses with it, or they would be
      // read against the line above; with `keep` the bar takes what they
      // gave it as well.
      const words = keep || cut.whole ? wordsCut(src, elems, music, cut.removed, cut.whole) : { edits: [], eased: [] };
      if (words.failed) return { failed: words.failed };
      // The bars its lines are to have again once the bar is out (fillLines).
      const had = barsHad(src, systems, voice.key, cut.whole ? [s] : []);
      return { key: voice.key, edits: [cut.edit].concat(words.edits), removed: cut.removed, eased: words.eased, had: had };
    };
    const own = cutOf(found.voice);
    if (own.failed) return refuse(own.failed);
    const others = voicesOf(systems[s])
      .filter(function (voice) {
        return voice.key !== key;
      })
      .map(cutOf);
    const blocked = others.filter(function (other) {
      return !!other.failed;
    })[0];
    if (blocked) return refuse(blocked.failed);
    const cuts = [own].concat(others);
    const out = apply(
      src,
      [].concat.apply(
        [],
        cuts.map(function (cut) {
          return cut.edits;
        })
      )
    );
    if (out === null) return refuse("noteUnsafe");
    const voices = cuts.map(function (cut) {
      return { key: cut.key, removed: cut.removed, eased: cut.eased };
    });
    const check = verifyOut(A, src, out, { s: s, key: key, voices: voices, bars: 1, free: !keep });
    if (check) return refuse(keep && wordsBelow(src, found.voice.elems, voiceOn(src, found.voice.elems)) ? "noteLyrics" : check);
    // The line takes a bar again from the one after it, in each voice the
    // bar went from.
    const filled = fillLines(
      A,
      out,
      cuts.map(function (cut) {
        return { key: cut.key, counts: cut.had };
      })
    );
    return { source: filled, at: placeAfter(A, filled, systems, key, s, found.index) };
  }

  // The text the bars `b` to `last` of a voice's line go as (takeBarOut, and
  // stretchCut for a stretch that is whole bars), as { edit, removed, whole
  // }: the edit, the elements of the line it takes, and whether that is the
  // whole line. Null for bars that hold more than notes and barlines (a
  // field written inline in one), or whose barlines on either side both say
  // more than a plain one does.
  function barCut(src, elems, music, bars, b, last) {
    if (last === undefined) last = b;
    let run = [];
    for (let n = b; n <= last; n++) run = run.concat(bars[n]);
    if (
      run.some(function (i) {
        return elems[i].el_type !== "note" && elems[i].el_type !== "bar";
      })
    ) {
      return null;
    }
    const notes = run.filter(function (i) {
      return elems[i].el_type === "note";
    });
    const head = notes[0];
    const tail = notes[notes.length - 1];
    // The barline before the bars, on their line, and the one that closes
    // the last of them.
    let open = -1;
    let close = -1;
    run.forEach(function (i) {
      if (elems[i].el_type !== "bar") return;
      if (i < head) open = i;
      else if (i > tail && close < 0) close = i;
    });
    if (open < 0 && b > 0) {
      const before = bars[b - 1][bars[b - 1].length - 1];
      if (elems[before].el_type === "bar") open = before;
    }
    // Every element of the line but barlines in the bars: the line goes.
    const whole = music.every(function (i) {
      return run.indexOf(i) >= 0 || elems[i].el_type === "bar";
    });
    if (whole) {
      const from = lineStart(src, elems[music[0]].startChar);
      const to = lineEnd(src, elems[music[music.length - 1]].endChar - 1);
      const edit = to < src.length ? { from: from, to: to + 1, insert: "" } : { from: Math.max(0, from - 1), to: to, insert: "" };
      return { edit: edit, removed: music.slice(), whole: true };
    }
    const plain = function (i) {
      const el = elems[i];
      return i >= 0 && el.type === "bar_thin" && !el.startEnding && !el.endEnding;
    };
    const lineFrom = lineStart(src, elems[head].startChar);
    let from = trimStart(src, elems[head].startChar, elems[head].endChar);
    let to = trimEnd(src, elems[tail].endChar, from);
    let drop = -1;
    if (close >= 0) {
      if (plain(close)) drop = close;
      else if (plain(open)) drop = open;
      else return null;
    }
    if (drop >= 0 && drop === close) to = trimEnd(src, elems[close].endChar, trimStart(src, elems[close].startChar, elems[close].endChar));
    if (drop >= 0 && drop === open) from = trimStart(src, elems[open].startChar, elems[open].endChar);
    // The spaces after it, or before it where the line ends there or the
    // barline that goes is the one before it.
    const lineTo = lineEnd(src, to);
    if (/^[ \t]*$/.test(src.slice(to, lineTo))) {
      to = lineTo;
      from = trimEnd(src, from, lineFrom);
    } else if (drop >= 0 && drop === open) {
      from = trimEnd(src, from, lineFrom);
    } else {
      to = trimStart(src, to, lineTo);
    }
    // The notes, and the barlines between them.
    const removed = run.filter(function (i) {
      return i >= head && i <= tail;
    });
    if (drop >= 0) removed.push(drop);
    return { edit: { from: from, to: to, insert: "" }, removed: removed, whole: false };
  }

  // Where the place that comes after one of a voice's places begins in the
  // source `out` that place has gone from: the voice's note elements
  // counted across its systems up to it in `systems`, and the one at that
  // count in `out`. -1 for none, past the end of the voice.
  function placeAfter(A, out, systems, key, s, e) {
    let n = 0;
    for (let i = 0; i <= s; i++) {
      const voice = voiceIn(systems[i], key);
      if (!voice) continue;
      for (let j = 0; j < (i === s ? e : voice.elems.length); j++) if (voice.elems[j].el_type === "note") n++;
    }
    const made = parsed(A, out);
    const lines = made
      ? made.lines.filter(function (line) {
          return line.staff;
        })
      : [];
    for (let i = 0; i < lines.length; i++) {
      const voice = voiceIn(lines[i], key);
      if (!voice) continue;
      for (let j = 0; j < voice.elems.length; j++) {
        if (voice.elems[j].el_type !== "note") continue;
        if (n === 0) return voice.elems[j].startChar;
        n--;
      }
    }
    return -1;
  }

  // ---------- The bars after a cut come up ----------
  //
  // The owner's call of 2026-10-06 for Delete: "si elimino un compás entero
  // seleccionado con delete los compases que van delante deben venir a
  // ocupar su lugar". On the line itself they did already, the text closing
  // over what went. But the line was left a bar short for good, drawn out
  // to the width of the page by the bars it kept, and the bars of the lines
  // below stayed where they were (seen on the bench's eighths, the second
  // bar of the first line taken out: one bar across the page over three
  // lines of two). In a voice that lost the bar alone, which none does since
  // 2026-12-17 (barsStay), it was worse: the synth plays a voice's lines one
  // after the other, so every line after that one sounded a bar early, and
  // was drawn as though it did not (measured: the notes of the second line
  // began at 1 where the other voice's began at 2).
  //
  // So a line keeps the number of bars it had. What it is short of comes
  // up from the head of the next line of the voice (moveBars, which carries
  // a verse, a field between the lines, an ending with it), and that line,
  // short in its turn, takes from the one after it, down to the last, which
  // is the one left shorter, or gone where it gave all it had. A line with
  // fewer bars than are wanted of it comes up whole, and the one after it
  // is asked for the rest. Where a move is refused (a title between two
  // lines, a line no barline ends) the bars stop coming there and the line
  // above stays short: nothing is said, the cut having been made.
  //
  // `wants` names each voice that lost bars, with the bars each of its
  // lines had, in order, a line that went whole left out: [{ key, counts }].
  // Voices short in the same way move as one, and every voice of the two
  // lines as the move of the line itself, which is the one the buttons at a
  // line's end make. Returns the source.
  function fillLines(A, src, wants) {
    let out = src;
    const stuck = {};
    // A move fills a line for good or takes one up whole, so a voice has
    // fewer moves to make than it has lines.
    let turns = 0;
    wants.forEach(function (want) {
      turns += want.counts.length;
    });
    for (; turns > 0; turns--) {
      const tune = parsed(A, out);
      if (!tune) break;
      const systems = tune.lines.filter(function (line) {
        return line.staff;
      });
      // The first line each voice is short on that has a line after it.
      const short = [];
      wants.forEach(function (want) {
        if (stuck[want.key]) return;
        const lines = [];
        systems.forEach(function (line, s) {
          const voice = voiceIn(line, want.key);
          const music = voice ? voiceOn(out, voice.elems) : [];
          if (music.length) lines.push({ s: s, elems: voice.elems, bars: columnsOf(voice.elems, music) });
        });
        if (lines.length !== want.counts.length) {
          stuck[want.key] = true;
          return;
        }
        for (let i = 0; i + 1 < lines.length; i++) {
          const need = want.counts[i] - lines[i].bars.length;
          if (need <= 0) continue;
          short.push({ want: want, i: i, s: lines[i].s, next: lines[i + 1], take: Math.min(need, lines[i + 1].bars.length) });
          return;
        }
      });
      if (!short.length) break;
      const lead = short[0];
      const group = short.filter(function (one) {
        return one.s === lead.s && one.next.s === lead.next.s && one.take === lead.take && one.next.bars.length === lead.next.bars.length;
      });
      const keys = group.map(function (one) {
        return one.want.key;
      });
      let moved = null;
      if (lead.next.s === lead.s + 1) {
        // A note of the last bar that goes up.
        let at = -1;
        lead.next.bars[lead.take - 1].forEach(function (i) {
          const el = lead.next.elems[i];
          if (at < 0 && el.el_type === "note") at = el.endChar - 1;
        });
        // A bar of nothing is named by the barline that closes it.
        if (at < 0) {
          const close = closingBar(lead.next.elems, lead.next.bars[lead.take - 1]);
          if (close >= 0) at = lead.next.elems[close].startChar;
        }
        const all = voicesOf(systems[lead.s])
          .concat(voicesOf(systems[lead.next.s]))
          .every(function (voice) {
            return keys.indexOf(voice.key) >= 0;
          });
        if (at >= 0) moved = moveBars(A, out, at, "up", all ? undefined : keys);
      }
      if (!moved || moved.refused) {
        keys.forEach(function (key) {
          stuck[key] = true;
        });
        continue;
      }
      // A line that came up whole is a line less to count.
      if (lead.take === lead.next.bars.length) {
        group.forEach(function (one) {
          one.want.counts.splice(one.i + 1, 1);
        });
      }
      out = moved.source;
    }
    return out;
  }

  // The bars a voice has on each of its lines, in order, the lines of the
  // systems `gone` left out: what fillLines is asked to give them back.
  function barsHad(src, systems, key, gone) {
    const had = [];
    systems.forEach(function (line, s) {
      const voice = voiceIn(line, key);
      const music = voice ? voiceOn(src, voice.elems) : [];
      if (music.length && gone.indexOf(s) < 0) had.push(columnsOf(voice.elems, music).length);
    });
    return had;
  }

  // Where a place of a voice begins in the source `to` that a move of bars
  // made of `from`: the first of the voice's notes and rests at or past the
  // character `pos` of `from`, found again by its count among them, which
  // no move of bars changes. -1 for none.
  function carried(A, from, to, key, pos) {
    if (pos < 0) return -1;
    const notes = function (src) {
      const tune = parsed(A, src);
      const list = [];
      (tune ? tune.lines : []).forEach(function (line) {
        const voice = line.staff ? voiceIn(line, key) : null;
        (voice ? voice.elems : []).forEach(function (el) {
          if (el.el_type === "note" && typeof el.startChar === "number") list.push(el.startChar);
        });
      });
      return list;
    };
    const n = notes(from).filter(function (start) {
      return start < pos;
    }).length;
    const now = notes(to);
    return n < now.length ? now[n] : -1;
  }

  // An element of a voice on a system of a tune, by its index there.
  function elementAt(tune, s, key, index) {
    const systems = tune.lines.filter(function (line) {
      return line.staff;
    });
    const voice = systems[s] ? voiceIn(systems[s], key) : null;
    return (voice && voice.elems[index]) || null;
  }

  // Where the parts of a note's text stand in the source: `from`, where the
  // note itself begins (a pitch, a chord in its brackets, a rest), past the
  // space abcjs counts with it and what is written on it before (a chord
  // symbol or an annotation in quotes, a decoration between `!` or by its
  // letter, grace notes in braces, a slur's or a tuplet's opening); `body`,
  // where its length begins; and `length`, where the length ends and what
  // follows the note begins (a tie, a slur's close, the mark of a broken
  // rhythm, the space after it). Null for a text this does not read.
  function noteParts(src, el) {
    const end = el.endChar;
    let i = el.startChar;
    for (;;) {
      if (i >= end) return null;
      const c = src.charAt(i);
      if (c === " " || c === "\t" || /[.~HLMOPSTuv]/.test(c)) {
        i++;
        continue;
      }
      const close = c === '"' || c === "!" || c === "+" ? c : c === "{" ? "}" : null;
      if (close) {
        const j = src.indexOf(close, i + 1);
        if (j < 0 || j >= end) return null;
        i = j + 1;
        continue;
      }
      if (c !== "(") break;
      i++;
      while (i < end && /[0-9:]/.test(src.charAt(i))) i++;
    }
    const text = src.slice(i, end);
    let body = 0;
    const pitch = /^(?:\^\^|\^|__|_|=)?[A-Ga-g][,']*/.exec(text);
    if (text.charAt(0) === "[") {
      // A chord, and not a field written inline.
      if (/^\[[A-Za-z]:/.test(text)) return null;
      body = text.indexOf("]") + 1;
    } else if (pitch) {
      body = pitch[0].length;
    } else if (/^[zZ]/.test(text)) {
      body = 1;
    }
    if (!body) return null;
    const size = /^[0-9]*(?:\/[0-9]*)*/.exec(text.slice(body))[0].length;
    return { from: i, body: i + body, length: i + body + size };
  }

  // A pitch as ABC writes it, from the number abcjs gives it: 0 is `C`, the
  // C under the treble staff, 7 the `c` above it, 14 `c'`, and -7 `C,`.
  function pitchText(pitch) {
    const octave = Math.floor(pitch / 7);
    const letter = "CDEFGAB".charAt(pitch - 7 * octave);
    if (octave <= 0) return letter + new Array(1 - octave).join(",");
    return letter.toLowerCase() + new Array(octave).join("'");
  }

  // When each note of a bar begins, from the head of the bar, and how long
  // it lasts, in whole notes, the notes of a tuplet by the multiplier abcjs
  // puts on the first of them (barLength), and whether it is one of them.
  function barTimes(elems, run) {
    const out = {};
    let at = 0;
    let factor = 1;
    let tuplet = false;
    run.forEach(function (i) {
      const el = elems[i];
      if (el.el_type !== "note") return;
      if (el.startTriplet) {
        factor = el.tripletMultiplier || 1;
        tuplet = true;
      }
      const length = (el.duration || 0) * factor;
      out[i] = { at: at, length: length, tuplet: tuplet };
      at += length;
      if (el.endTriplet) {
        factor = 1;
        tuplet = false;
      }
    });
    return out;
  }

  // The beat of a meter, in whole notes, and whether it is a dotted one: a
  // quarter in 4/4, 3/4 and where there is no meter to go by, a half in cut
  // time, and the dotted quarter of 6/8, 9/8 and 12/8.
  function beatOf(meter) {
    if (meter && meter.type === "cut_time") return { length: 1 / 2, dotted: false };
    if (meter && meter.type === "specified" && meter.value && meter.value.length === 1) {
      const num = Number(meter.value[0].num);
      const den = Number(meter.value[0].den);
      if (num > 0 && den > 0) {
        const dotted = den >= 8 && num % 3 === 0;
        return { length: (dotted ? 3 : 1) / den, dotted: dotted };
      }
    }
    return { length: 1 / 4, dotted: false };
  }

  // ---------- Reading the result back ----------

  // The bars of one voice on each system, the ones of nothing with them
  // where they are `counted` (columnsOf).
  function systemBars(src, A, key, counted) {
    let tune = null;
    try {
      tune = (A.parseOnly(src) || [])[0];
    } catch (e) {
      return null;
    }
    if (!tune) return null;
    return tune.lines
      .filter(function (line) {
        return line.staff;
      })
      .map(function (line) {
        const voice = voicesOf(line).filter(function (v) {
          return v.key === key;
        })[0];
        return voice ? (counted ? columnsOf : barsOf)(voice.elems, voiceOn(src, voice.elems)).length : 0;
      });
  }

  // What must come through a move unchanged: per voice, every note, rest,
  // barline and part in order, with what is written on them (pitches,
  // lengths, chord symbols, decorations, ties and slurs, the lyrics), and
  // what the synth plays. Where each one stands in the text is left out, and
  // so is what the layout decides: the beaming, which the text's spacing
  // decides, and the number a barline gets under %%measurenb, which abcjs
  // prints at the head of each line and so moves with the lines.
  const SKIP_KEYS = { startChar: 1, endChar: 1, startBeam: 1, endBeam: 1, lyric: 1, abselem: 1, barNumber: 1 };

  // The synth's own reading is compared for its notes, when and how long
  // each sounds, and not for how loud: abcjs weighs a note by where it falls
  // in the bar, and a hairpin by where the line it is written on ends, so the
  // same music on other lines can come out a few steps louder or softer
  // (measured on score-annotations.mdm, 108 against 105). The key, the meter
  // and the clef each note is read under are compared instead (reading).
  const SKIP_AUDIO = { startChar: 1, endChar: 1, volume: 1 };

  function clean(value, skip) {
    skip = skip || SKIP_KEYS;
    if (Array.isArray(value)) {
      return value.map(function (v) {
        return clean(v, skip);
      });
    }
    if (value && typeof value === "object") {
      const out = {};
      Object.keys(value)
        .sort()
        .forEach(function (k) {
          if (!skip[k]) out[k] = clean(value[k], skip);
        });
      return out;
    }
    return value;
  }

  // The key, the meter and the clef a voice is in, as abcjs keeps them: on
  // each line for the staff (the meter only where it changes), and inline
  // wherever a field changes them inside a line. A field line between two
  // lines is filed at the end of the line above, and the same field inline
  // where a move put it is filed where it stands: read note by note, both
  // put every note under the same key.
  // The sharps and flats of a key, and not the naturals or their order: a
  // key changed on a line of its own draws the naturals that cancel the key
  // before it, and the same key written inline where a move put it lists
  // them apart or not at all (measured: K:D after K:F), while every note is
  // read under the same sharps.
  function keyOf(key) {
    return key && key.accidentals
      ? key.accidentals
          .filter(function (a) {
            return a.acc !== "natural";
          })
          .map(function (a) {
            return a.acc + a.note;
          })
          .sort()
          .join("")
      : "";
  }

  // A note's verses as abcjs keeps them, blanks at the end left off: a star
  // written to pad a verse gives a note an empty syllable where it had none.
  function verses(el) {
    const list = (el.lyric || []).map(function (l) {
      return (l.syllable || "") + "\u0001" + (l.syllable ? l.divider : "");
    });
    while (list.length && list[list.length - 1] === "\u0001") list.pop();
    return list;
  }

  // With `where`, what each item was read from as well, voice by voice: the
  // system (counted among the lines with staves) and the element's index in
  // its voice there, which is how verifyAdd finds the place a bar went in.
  // With `free`, a note's verses are left out: a key written raw leaves the
  // syllables to move along with what it puts in or takes out (writeNote).
  function reading(A, src, where, free) {
    let tune = null;
    try {
      tune = (A.parseOnly(src) || [])[0];
    } catch (e) {
      return null;
    }
    if (!tune) return null;
    const voices = {};
    const states = {};
    const at = {};
    let system = -1;
    tune.lines.forEach(function (line) {
      if (!line.staff) return;
      system++;
      voicesOf(line).forEach(function (voice) {
        const list = voices[voice.key] || (voices[voice.key] = []);
        const places = at[voice.key] || (at[voice.key] = []);
        const state = states[voice.key] || (states[voice.key] = { clef: "", key: "", meter: "" });
        const staff = line.staff[Number(voice.key.split("/")[0])];
        if (staff.clef) state.clef = staff.clef.type;
        if (staff.key) state.key = keyOf(staff.key);
        if (staff.meter) state.meter = JSON.stringify(staff.meter.value || staff.meter.type);
        voice.elems.forEach(function (el, i) {
          if (el.el_type === "clef") state.clef = el.type;
          if (el.el_type === "key") state.key = keyOf(el);
          if (el.el_type === "meter") state.meter = JSON.stringify(el.value || el.type);
          if (el.el_type !== "note" && el.el_type !== "bar" && el.el_type !== "part") return;
          const item = clean(el);
          // An ending opened at the head of a line (`[1`, an invisible bar
          // with the ending on it) is the barline that closed the line above
          // opening it, written the way a line break makes ABC write it
          // (splitEnding): one barline, as `|1` is in the middle of a line.
          const last = list[list.length - 1];
          if (
            i === 0 &&
            el.el_type === "bar" &&
            el.type === "bar_invisible" &&
            el.startEnding &&
            last &&
            last.el_type === "bar" &&
            !last.startEnding
          ) {
            last.startEnding = el.startEnding;
            return;
          }
          if (el.el_type === "note") {
            if (!free) item.verses = verses(el);
            item.under = [state.clef, state.key, state.meter].join(" ");
          }
          list.push(item);
          places.push({ system: system, elem: i, type: el.el_type });
        });
      });
    });
    Object.keys(voices).forEach(function (key) {
      const names = new Map();
      voices[key] = voices[key].map(function (item) {
        const cleaned = clean(item);
        relabel(cleaned, names);
        return JSON.stringify(cleaned);
      });
    });
    let audio = "";
    let notes = "";
    try {
      const played = tune.setUpAudio({ chordsOff: true });
      audio = JSON.stringify(clean(played, SKIP_AUDIO));
      notes = notesPlayed(played);
    } catch (e) {
      audio = "";
      notes = "";
    }
    const out = { voices: voices, audio: audio, notes: notes };
    if (where) out.at = at;
    return out;
  }

  // The numbers abcjs gives the slurs of a voice, given again in the order
  // they are met: they are names and not music, and abcjs numbers a slur
  // that opens on a chord from 1 and one that opens on a note from 101, so
  // a head put on the note a slur opens on renumbered the note it closes on
  // (measured: `(c2 d2)` against `([ce]2 d2)`, 101 against 1).
  function relabel(value, names) {
    if (Array.isArray(value)) {
      value.forEach(function (v) {
        relabel(v, names);
      });
      return;
    }
    if (!value || typeof value !== "object") return;
    Object.keys(value).forEach(function (k) {
      const v = value[k];
      if (k === "startSlur" && Array.isArray(v)) {
        v.forEach(function (slur) {
          if (slur && typeof slur.label === "number") slur.label = slurName(slur.label, names);
        });
      } else if (k === "endSlur" && Array.isArray(v)) {
        value[k] = v.map(function (label) {
          return typeof label === "number" ? slurName(label, names) : label;
        });
      } else {
        relabel(v, names);
      }
    });
  }

  function slurName(label, names) {
    if (!names.has(label)) names.set(label, names.size + 1);
    return names.get(label);
  }

  // What the synth plays, note by note in each track, without when: a bar
  // of rest added moves every note after it later and adds none, so this is
  // the part of the synth's reading an added bar leaves as it was.
  function notesPlayed(played) {
    return JSON.stringify(
      (played.tracks || []).map(function (track) {
        return track
          .filter(function (event) {
            return event.cmd === "note";
          })
          .map(function (event) {
            return [event.pitch, event.duration, event.instrument, event.gap].join(",");
          });
      })
    );
  }

  // Null when the move is safe, or why it is not.
  function verify(A, before, after, key, layout) {
    const was = reading(A, before, true);
    const now = reading(A, after, true);
    if (!was || !now) return "parse";
    const keys = Object.keys(was.voices).sort();
    if (keys.join() !== Object.keys(now.voices).sort().join()) return "unsafe";
    const counted = key === null;
    for (let i = 0; i < keys.length; i++) {
      const a = counted ? headless(was, keys[i]) : was.voices[keys[i]];
      const b = counted ? headless(now, keys[i]) : now.voices[keys[i]];
      if (a.length !== b.length) return "unsafe";
      for (let j = 0; j < a.length; j++) if (a[j] !== b[j]) return "unsafe";
    }
    if (was.audio !== now.audio) return "unsafe";
    const layouts = {};
    if (counted) Object.assign(layouts, layout);
    else layouts[key] = layout;
    const moved = Object.keys(layouts);
    for (let i = 0; i < moved.length; i++) {
      const bars = systemBars(after, A, moved[i], counted);
      if (!bars || bars.join() !== layouts[moved[i]].join()) return "unsafe";
    }
    return null;
  }

  // What a voice reads as without the barlines that only open a line for an
  // empty bar (headBarline).
  function headless(read, key) {
    const at = read.at[key];
    const items = read.voices[key].map(function (item) {
      return JSON.parse(item);
    });
    const own = function (j) {
      return !!items[j] && (items[j].el_type === "note" || items[j].el_type === "bar");
    };
    return read.voices[key].filter(function (item, j) {
      if (items[j].type !== "bar_thin" || items[j].startEnding) return true;
      let k = j - 1;
      while (k >= 0 && at[k].system === at[j].system) if (own(k--)) return true;
      k = j + 1;
      while (k < items.length && !own(k)) k++;
      return !(k < items.length && at[k].system === at[j].system && items[k].el_type === "bar");
    });
  }

  // Null when a bar went in as it should, or why it did not. Every voice of
  // the line reads as it did but for the plain barlines of the plan (`bars`
  // of them, one or two) at the one place asked for: just past the element
  // `last` of the plan, the parts that open a line left before them when the
  // bar goes at its head, and before the barline that ends the tune when the
  // bar goes there. Every other voice reads as it did, the synth plays the
  // same notes in the same order, and every line has the bars it had in the
  // voice `key`: a bar with nothing in it is no bar of barsOf, which counts
  // the ones a note is in.
  function verifyAdd(A, before, after, s, plans, key) {
    const was = reading(A, before, true);
    const now = reading(A, after);
    if (!was || !now) return "parse";
    const keys = Object.keys(was.voices).sort();
    if (keys.join() !== Object.keys(now.voices).sort().join()) return "addUnsafe";
    for (let i = 0; i < keys.length; i++) {
      const a = was.voices[keys[i]];
      const b = now.voices[keys[i]];
      const plan = plans.filter(function (p) {
        return p.key === keys[i];
      })[0];
      if (!plan) {
        if (a.join("\n") !== b.join("\n")) return "addUnsafe";
        continue;
      }
      const places = was.at[keys[i]];
      let x = a.length;
      for (let j = 0; j < places.length; j++) {
        const p = places[j];
        const past = p.system > s || (p.system === s && p.elem > plan.last && !(plan.kind === "head" && p.type === "part"));
        if (past) {
          x = j;
          break;
        }
      }
      const k = plan.bars;
      if (b.length !== a.length + k) return "addUnsafe";
      for (let j = 0; j < a.length; j++) if (a[j] !== b[j < x ? j : j + k]) return "addUnsafe";
      for (let r = 0; r < k; r++) {
        const bar = JSON.parse(b[x + r]);
        if (bar.el_type !== "bar" || bar.type !== "bar_thin") return "addUnsafe";
      }
    }
    if (was.notes !== now.notes) return "addUnsafe";
    const bars = systemBars(before, A, key);
    const next = systemBars(after, A, key);
    if (!bars || !next || bars.join() !== next.join()) return "addUnsafe";
    return null;
  }

  // The notes nearest the items `from` to `to` of a voice's reading, one on
  // either side, barlines passed over, by their index: the ones a tie into
  // what changed, or out of it, was held by.
  function beside(items, from, to) {
    const out = {};
    const note = function (j) {
      return JSON.parse(items[j]).el_type === "note";
    };
    for (let j = from - 1; j >= 0; j--) {
      if (note(j)) {
        out[j] = true;
        break;
      }
    }
    for (let j = to + 1; j < items.length; j++) {
      if (note(j)) {
        out[j] = true;
        break;
      }
    }
    return out;
  }

  // Whether two items of a reading are the same, with `loose` their ties
  // apart (untied): a note beside a tie a raw key took off or carried on.
  function alike(p, q, loose) {
    return p === q || (!!loose && untied(p) === untied(q));
  }

  // A rest abcjs draws, as verifyAdd reads one: of either name it gives it.
  function drawnRest(item) {
    return item.el_type === "note" && !!item.rest && /^(?:rest|whole)$/.test(item.rest.type) && !item.pitches;
  }

  // Null when a note went in as it should, or why it did not. The voice
  // reads as it did but for the place of the plan, the element `first` of
  // the system `s`, which is now a place of the plan's length with the
  // plan's heads (by their steps, and each head kept by how it was written
  // too), or a rest of that length where it has none; every other voice
  // reads as it did, and every line has the bars it had. What the synth
  // plays is not compared: a note written is a note more to play. With
  // `free` (a key written raw) the verses are not read, and with `loose`
  // the notes beside the place may differ by a tie (a tied note made a
  // rest).
  function verifyNote(A, before, after, plan) {
    const was = reading(A, before, true, plan.free);
    const now = reading(A, after, false, plan.free);
    if (!was || !now) return "parse";
    const keys = Object.keys(was.voices).sort();
    if (keys.join() !== Object.keys(now.voices).sort().join()) return "noteUnsafe";
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] !== plan.key && was.voices[keys[i]].join("\n") !== now.voices[keys[i]].join("\n")) return "noteUnsafe";
    }
    const a = was.voices[plan.key];
    const b = now.voices[plan.key];
    const x = placeIndex(was.at[plan.key], plan);
    if (x < 0 || b.length !== a.length) return "noteUnsafe";
    const loose = plan.loose ? beside(a, x, x) : {};
    for (let j = 0; j < a.length; j++) if (j !== x && !alike(a[j], b[j], loose[j])) return "noteUnsafe";
    const note = JSON.parse(b[x]);
    if (note.el_type !== "note" || Math.abs(note.duration - plan.length) > 1e-6) return "noteUnsafe";
    if (!plan.heads.length) {
      if (!drawnRest(note)) return "noteUnsafe";
    } else {
      const pitches = (note.pitches || []).slice().sort(function (p, q) {
        return p.verticalPos - q.verticalPos;
      });
      if (note.rest || pitches.length !== plan.heads.length) return "noteUnsafe";
      for (let h = 0; h < pitches.length; h++) {
        const head = plan.heads[h];
        if (pitches[h].verticalPos !== head.step || (head.name !== null && pitches[h].name !== head.name)) return "noteUnsafe";
      }
    }
    const bars = systemBars(before, A, plan.key);
    const next = systemBars(after, A, plan.key);
    if (!bars || !next || bars.join() !== next.join()) return "noteUnsafe";
    return null;
  }

  // Where the element `first` of the system `s` stands among a voice's
  // items (reading), or -1.
  function placeIndex(places, plan) {
    for (let j = 0; j < places.length; j++) {
      if (places[j].system === plan.s && places[j].elem === plan.first) return j;
    }
    return -1;
  }

  // Null when a place went in as it should, or why it did not: the voice
  // reads as it did with one place more, of the plan's length, a note of one
  // head at the plan's `step` or a rest where it names none, just after the
  // element `first` of the system `s` or, with `side` "before", just before
  // it; every other voice reads as it did, and every line has the bars it
  // had. With `free` (a key written raw) the verses are not read, and with
  // `loose` the notes on either side may differ by a tie (one put in
  // between two tied notes).
  function verifyInsert(A, before, after, plan) {
    const was = reading(A, before, true, plan.free);
    const now = reading(A, after, false, plan.free);
    if (!was || !now) return "parse";
    const keys = Object.keys(was.voices).sort();
    if (keys.join() !== Object.keys(now.voices).sort().join()) return "noteUnsafe";
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] !== plan.key && was.voices[keys[i]].join("\n") !== now.voices[keys[i]].join("\n")) return "noteUnsafe";
    }
    const a = was.voices[plan.key];
    const b = now.voices[plan.key];
    const x = placeIndex(was.at[plan.key], plan);
    if (x < 0 || b.length !== a.length + 1) return "noteUnsafe";
    const y = plan.side === "before" ? x : x + 1;
    const loose = plan.loose ? beside(a, y, y - 1) : {};
    for (let j = 0; j < a.length; j++) if (!alike(a[j], b[j < y ? j : j + 1], loose[j])) return "noteUnsafe";
    const put = JSON.parse(b[y]);
    if (put.el_type !== "note" || Math.abs(put.duration - plan.length) > 1e-6) return "noteUnsafe";
    if (typeof plan.step !== "number") {
      if (!drawnRest(put)) return "noteUnsafe";
    } else if (put.rest || !put.pitches || put.pitches.length !== 1 || put.pitches[0].verticalPos !== plan.step) {
      return "noteUnsafe";
    }
    const bars = systemBars(before, A, plan.key);
    const next = systemBars(after, A, plan.key);
    if (!bars || !next) return "noteUnsafe";
    // A place put in after the barline that closes a voice opens a bar of
    // its own on that line (insertPlace).
    if (plan.opens) bars[plan.s] += 1;
    if (bars.join() !== next.join()) return "noteUnsafe";
    return null;
  }

  // Null when a barline went in as it should, or why it did not: the voice
  // reads as it did with one plain barline more, just after the element
  // `first` of the system `s` or, with `side` "before", just before it;
  // every other voice reads as it did; and the synth plays the notes it
  // played, which a barline between an accidental and a note it carried to
  // would change (insertBar). With `free` (a barline written raw) neither
  // the verses nor what the synth plays are asked.
  function verifyBar(A, before, after, plan) {
    const was = reading(A, before, true, plan.free);
    const now = reading(A, after, false, plan.free);
    if (!was || !now) return "parse";
    const keys = Object.keys(was.voices).sort();
    if (keys.join() !== Object.keys(now.voices).sort().join()) return "noteUnsafe";
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] !== plan.key && was.voices[keys[i]].join("\n") !== now.voices[keys[i]].join("\n")) return "noteUnsafe";
    }
    const a = was.voices[plan.key];
    const b = now.voices[plan.key];
    const x = placeIndex(was.at[plan.key], plan);
    if (x < 0 || b.length !== a.length + 1) return "noteUnsafe";
    const y = plan.side === "before" ? x : x + 1;
    for (let j = 0; j < a.length; j++) if (a[j] !== b[j < y ? j : j + 1]) return "noteUnsafe";
    const put = JSON.parse(b[y]);
    if (put.el_type !== "bar" || put.type !== "bar_thin") return "noteUnsafe";
    if (!plan.free && was.notes !== now.notes) return "barAccidental";
    return null;
  }

  // An item of a reading with what divides each of its syllables from the
  // next left out, `la_` and `la-` as `la`: what a note reads as where the
  // syllable under it lost the note it was held over (wordsCut).
  function undivided(item) {
    const value = JSON.parse(item);
    if (Array.isArray(value.verses)) {
      value.verses = value.verses.map(function (verse) {
        return verse.split("\u0001")[0];
      });
    }
    return JSON.stringify(value);
  }

  // An item of a reading with the names of its slurs left out: what tells a
  // voice read before a paste from the same voice after it, where a slur
  // inside the music put in takes a name and every slur after it the next.
  function unslurred(item) {
    const value = JSON.parse(item);
    const strip = function (v) {
      if (Array.isArray(v)) {
        v.forEach(strip);
        return;
      }
      if (!v || typeof v !== "object") return;
      Object.keys(v).forEach(function (k) {
        if (k === "startSlur" && Array.isArray(v[k])) {
          v[k].forEach(function (slur) {
            if (slur && typeof slur === "object") slur.label = 0;
          });
        } else if (k === "endSlur" && Array.isArray(v[k])) {
          v[k] = v[k].map(function () {
            return 0;
          });
        } else {
          strip(v[k]);
        }
      });
    };
    strip(value);
    return JSON.stringify(value);
  }

  // Whether a run of items holds both ends of every slur and of every tie
  // that has one end in it, as "" or the name of what it holds half of: a
  // slur closed in it was opened in it, one opened in it is closed in it,
  // its first note is tied to none before it and its last to none after
  // it. What tells a run that can go, or come in, without leaving the
  // music beside it half a slur, which abcjs would carry on to the next
  // close it met. The slurs are told by the names a reading gives them,
  // counted as they are met, since abcjs gives every slur opened with none
  // open the same one.
  function heldWhole(items) {
    const open = {};
    let loose = false;
    let first = null;
    let last = null;
    items.forEach(function (item) {
      if (item.el_type !== "note") return;
      const holders = [item].concat(item.pitches || []);
      holders.forEach(function (holder) {
        (Array.isArray(holder.startSlur) ? holder.startSlur : []).forEach(function (slur) {
          const name = slur && typeof slur === "object" ? slur.label : slur;
          open[name] = (open[name] || 0) + 1;
        });
      });
      holders.forEach(function (holder) {
        (Array.isArray(holder.endSlur) ? holder.endSlur : []).forEach(function (name) {
          if (open[name] > 0) open[name]--;
          else loose = true;
        });
      });
      if (item.pitches) {
        if (!first) first = item;
        last = item;
      }
    });
    if (
      loose ||
      Object.keys(open).some(function (name) {
        return open[name] > 0;
      })
    ) {
      return "noteSlur";
    }
    const tied = function (item, end) {
      return (
        !!item &&
        item.pitches.some(function (pitch) {
          return !!pitch[end];
        })
      );
    };
    return tied(first, "endTie") || tied(last, "startTie") ? "noteTie" : "";
  }

  // What a paste left, or { refused }. The voice of the plan reads as it
  // did (the names of its slurs apart) without the elements the plan says
  // go (`gone`, each by its system and its index there), and with the
  // music put in, where the plan says there is some (`music`), before the
  // element `first` of the system `s`, or with `side` "after" just after
  // it; every other voice reads as it did. Each item kept stands on the
  // line it stood on, a line that went whole apart, and the music put in
  // on one line. What went, and what came in, each hold both ends of their
  // slurs and ties (heldWhole); the music put in has a note or a rest in
  // it, and brings no warning of abcjs's the score did not have. The items
  // the plan names as `eased` may read with a syllable divided from the
  // next otherwise than it was (undivided). With `free` (the keys raw) the
  // verses are not read, the notes on either side of what went or came in
  // may differ by a tie, and what came in may hold half of one. Returns
  // { after }: where the element after what was put in, or taken out,
  // begins in the new source (-1 for none).
  function verifyPaste(A, before, after, plan) {
    const was = reading(A, before, true, plan.free);
    const now = reading(A, after, true, plan.free);
    if (!was || !now) return refuse("parse");
    const keys = Object.keys(was.voices).sort();
    if (keys.join() !== Object.keys(now.voices).sort().join()) return refuse("noteUnsafe");
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] !== plan.key && was.voices[keys[i]].join("\n") !== now.voices[keys[i]].join("\n")) return refuse("noteUnsafe");
    }
    const a = was.voices[plan.key];
    const b = now.voices[plan.key];
    const places = was.at[plan.key];
    const x = placeIndex(places, plan);
    if (x < 0) return refuse("noteUnsafe");
    // The plain barline written at the head of a line whose first bar was
    // left empty (emptiedCut), the one thing put in: read, and set aside.
    for (let n = 0; n < (plan.opens || []).length; n++) {
      let j = 0;
      while (j < b.length && (now.at[plan.key][j].system !== plan.opens[n] || now.at[plan.key][j].type === "part")) j++;
      if (j >= b.length || JSON.parse(b[j]).type !== "bar_thin") return refuse("noteUnsafe");
      b.splice(j, 1);
      now.at[plan.key].splice(j, 1);
    }
    const going = {};
    const gone = plan.gone || [];
    for (let g = 0; g < gone.length; g++) {
      const j = placeIndex(places, { s: gone[g].s, first: gone[g].e });
      if (j < 0) return refuse("noteUnsafe");
      going[j] = true;
    }
    // The items that stay, and how many of them stand before the music.
    const kept = [];
    let y = 0;
    for (let j = 0; j < a.length; j++) {
      if (going[j]) continue;
      if (j < x || (plan.side === "after" && j === x)) y++;
      kept.push(j);
    }
    // What goes, read first: half a slur or half a tie gone is what the
    // items beside it would be found changed by, and the reason to give.
    const out = Object.keys(going)
      .map(Number)
      .sort(function (p, q) {
        return p - q;
      })
      .map(function (j) {
        return JSON.parse(a[j]);
      });
    const torn = heldWhole(out);
    if (torn && !(plan.loose && torn === "noteTie")) return refuse(torn);
    const k = b.length - kept.length;
    if (plan.music ? k < 1 : k !== 0) return refuse(plan.music ? "pasteText" : "noteUnsafe");
    const eased = {};
    (plan.eased || []).forEach(function (one) {
      const j = placeIndex(places, { s: one.s, first: one.e });
      if (j >= 0) eased[j] = true;
    });
    const near = {};
    if (plan.free) {
      const note = function (n) {
        return JSON.parse(a[kept[n]]).el_type === "note";
      };
      for (let n = y - 1; n >= 0; n--) {
        if (note(n)) {
          near[n] = true;
          break;
        }
      }
      for (let n = y; n < kept.length; n++) {
        if (note(n)) {
          near[n] = true;
          break;
        }
      }
    }
    for (let n = 0; n < kept.length; n++) {
      const there = n < y ? n : n + k;
      const had = eased[kept[n]] ? undivided(a[kept[n]]) : a[kept[n]];
      const has = eased[kept[n]] ? undivided(b[there]) : b[there];
      if (!alike(had, has, near[n]) && unslurred(had) !== unslurred(has)) return refuse("noteUnsafe");
    }
    // The lines, counted among the ones the voice has something on.
    const lines = function (systems) {
      const seen = [];
      return systems
        .map(function (n) {
          if (seen.indexOf(n) < 0) seen.push(n);
          return seen.indexOf(n);
        })
        .join();
    };
    const spots = now.at[plan.key];
    const stood = kept.map(function (j) {
      return places[j].system;
    });
    const stand = kept.map(function (j, n) {
      return spots[n < y ? n : n + k].system;
    });
    if (lines(stood) !== lines(stand)) return refuse("noteUnsafe");
    const put = [];
    for (let j = y; j < y + k; j++) {
      if (spots[j].system !== spots[y].system) return refuse("noteUnsafe");
      put.push(JSON.parse(b[j]));
    }
    const half = heldWhole(put);
    if (half && !(plan.free && half === "noteTie")) return refuse(half);
    if (plan.music) {
      if (
        !put.some(function (item) {
          return item.el_type === "note";
        })
      ) {
        return refuse("pasteText");
      }
      const tuneWas = parsed(A, before);
      const tuneNow = parsed(A, after);
      if (!tuneWas || !tuneNow) return refuse("parse");
      if ((tuneNow.warnings || []).length > (tuneWas.warnings || []).length) return refuse("pasteText");
    }
    // What comes after, in the voice's own elements.
    const next = spots[y + k];
    let at = -1;
    if (next) {
      const tune = parsed(A, after);
      const systems = tune
        ? tune.lines.filter(function (line) {
            return line.staff;
          })
        : [];
      const voice = systems[next.system] ? voiceIn(systems[next.system], plan.key) : null;
      if (voice && voice.elems[next.elem]) at = voice.elems[next.elem].startChar;
    }
    return { after: at };
  }

  // Null when a place or a bar went out as it should, or why it did not.
  // The plan names the elements of the system `s` that go, voice by voice
  // (`voices`, each { key, removed }), and how many bars go from that line
  // in the voice `key` (`bars`, none for a place and one for a bar): each
  // of those voices reads as it did without them, every other voice as it
  // did, and every line has the bars it had but that one, which is gone
  // when it has none left. What goes is notes, rests and barlines and
  // nothing else; the elements a voice names as `eased` may read with a
  // syllable divided from the next otherwise than it was (undivided). What
  // the synth plays is not compared: a note taken out is a note less to
  // play. With `free` (a key written raw) the verses are not read.
  function verifyOut(A, before, after, plan) {
    const was = reading(A, before, true, plan.free);
    const now = reading(A, after, false, plan.free);
    if (!was || !now) return "parse";
    const keys = Object.keys(was.voices).sort();
    if (keys.join() !== Object.keys(now.voices).sort().join()) return "noteUnsafe";
    for (let i = 0; i < keys.length; i++) {
      const a = was.voices[keys[i]];
      const mine = plan.voices.filter(function (v) {
        return v.key === keys[i];
      })[0] || { removed: [] };
      const removed = mine.removed;
      const gone = [];
      for (let r = 0; r < removed.length; r++) {
        const x = placeIndex(was.at[keys[i]], { s: plan.s, first: removed[r] });
        if (x < 0) return "noteUnsafe";
        const item = JSON.parse(a[x]);
        if (item.el_type !== "bar" && item.el_type !== "note") return "noteUnsafe";
        gone.push(x);
      }
      const eased = {};
      (mine.eased || []).forEach(function (e) {
        const x = placeIndex(was.at[keys[i]], { s: plan.s, first: e });
        if (x >= 0) eased[x] = true;
      });
      const b = now.voices[keys[i]];
      let n = 0;
      for (let j = 0; j < a.length; j++) {
        if (gone.indexOf(j) >= 0) continue;
        if (n >= b.length) return "noteUnsafe";
        if (a[j] !== b[n] && !(eased[j] && undivided(a[j]) === undivided(b[n]))) return "noteUnsafe";
        n++;
      }
      if (n !== b.length) return "noteUnsafe";
    }
    const bars = systemBars(before, A, plan.key);
    const next = systemBars(after, A, plan.key);
    if (!bars || !next) return "noteUnsafe";
    const expect = bars.slice();
    if (plan.bars) {
      expect[plan.s] -= plan.bars;
      if (expect[plan.s] <= 0) expect.splice(plan.s, 1);
    }
    if (expect.join() !== next.join()) return "noteUnsafe";
    return null;
  }

  // Null when notes were made rests as they should, or why they were not.
  // The plan names them, each by its voice, its system and its index there
  // ({ key, s, e }): each reads as a rest abcjs draws, as long as the note
  // was; everything else reads as it did, the names of its slurs apart;
  // and every line of every voice has the bars it had. With `free` (the key
  // raw) the verses are not read, and the notes beside a note made a rest
  // may differ by a tie.
  function verifyRests(A, before, after, plan, free) {
    const was = reading(A, before, true, free);
    const now = reading(A, after, false, free);
    if (!was || !now) return "parse";
    const keys = Object.keys(was.voices).sort();
    if (keys.join() !== Object.keys(now.voices).sort().join()) return "noteUnsafe";
    for (let i = 0; i < keys.length; i++) {
      const a = was.voices[keys[i]];
      const b = now.voices[keys[i]];
      if (a.length !== b.length) return "noteUnsafe";
      const turned = {};
      const mine = plan.filter(function (p) {
        return p.key === keys[i];
      });
      for (let n = 0; n < mine.length; n++) {
        const x = placeIndex(was.at[keys[i]], { s: mine[n].s, first: mine[n].e });
        if (x < 0) return "noteUnsafe";
        turned[x] = true;
      }
      const loose = {};
      if (free) {
        Object.keys(turned).forEach(function (x) {
          Object.keys(beside(a, Number(x), Number(x))).forEach(function (j) {
            if (!turned[j]) loose[j] = true;
          });
        });
      }
      for (let j = 0; j < a.length; j++) {
        if (!turned[j]) {
          if (!alike(a[j], b[j], loose[j]) && unslurred(a[j]) !== unslurred(b[j])) return "noteUnsafe";
          continue;
        }
        const note = JSON.parse(a[j]);
        const rest = JSON.parse(b[j]);
        if (!drawnRest(rest) || Math.abs(rest.duration - note.duration) > 1e-6) return "noteUnsafe";
      }
      if (!mine.length) continue;
      const bars = systemBars(before, A, keys[i]);
      const next = systemBars(after, A, keys[i]);
      if (!bars || !next || bars.join() !== next.join()) return "noteUnsafe";
    }
    return null;
  }

  // What a refusal says to the reader, in the words of the score and not of
  // the code, and as short as the names of the buttons it greys out: the
  // owner's call of 2026-09-30, the sentences they were before being too
  // long for a tip. A button that has nothing to act on says so, the two of
  // a pair in the same words: "No bar to bring up" on the upper button of a
  // last line and "No bar to send down" on the lower one of a last line of
  // one bar (the owner's, 2026-09-30, after "Nothing to bring up" and
  // their pick D, "Nothing to send down"); the rest name what stands in the
  // way, without a "here" the tip's place already says (the owner's cut of
  // three of them, 2026-09-30). What the check of a change finds different
  // once it is written says what is kept, "Can't keep the music as
  // written" (the owner's pick, A, 2026-09-30, for "Would change the
  // music").
  const REASONS = {
    first: "Already on the first line",
    // What the lower of a line's two buttons meets on a last line of one
    // bar, which is the only way left to ask for it (main.js).
    last: "No bar to send down",
    next: "No bar to bring up",
    voices: "Voices don't match",
    lyrics: "Lyrics can't split",
    title: "A title keeps them apart",
    fields: "Another voice's field in the way",
    linebreak: "Line breaks set by %%linebreak",
    runsOn: "No barline ends this line",
    unsafe: "Can't keep the music as written",
    parse: "Can't read this score",
    place: "No bar here",
    overlap: "Can't keep the music as written",
    engine: "Can't read this score",
    addPlace: "No bar here",
    addVoices: "Voices don't match",
    addLyrics: "Lyrics can't make room",
    addTie: "A tie crosses here",
    addUnsafe: "Can't keep the music as written",
    // A note written (writeNote), in the words the bars' refusals already
    // have.
    noteTie: "A tie crosses here",
    noteLyrics: "Lyrics can't make room",
    notePlace: "No note here",
    noteUnsafe: "Can't keep the music as written",
    // What a stretch leaves of a note it took a part of, where no one note
    // is that long (lengthOne): my wording of 2026-10-06 until the owner
    // chooses.
    noteLength: "No note is that long",
    // A dot put on a place (dotNote), my wording of 2026-11-16 until the
    // owner chooses: a length that is no figure, which has no dot to
    // put on or take off.
    noteDot: "No dot for this length",
    // A place taken out (takeOut) and a bar (takeBarOut), my wording of
    // 2026-10-02 until the owner chooses: a slur on the place, and the last
    // bar of the score. A stretch that is all of its voice (pasteMusic),
    // of 2026-10-04, likewise.
    noteSlur: "A slur starts or ends here",
    barOnly: "The score's only bar",
    cutAll: "Nothing would be left",
    // Music pasted (pasteMusic), my wording of 2026-10-04 until the owner
    // chooses: a clipboard that holds something else than music, one with
    // nothing in it, and a copy of a voice this score does not have.
    pasteText: "Only music can be pasted here",
    pasteNothing: "Nothing to paste",
    pasteVoice: "No voice of that name here",
    pasteUnit: "Copied under another L:",
    // A barline put in (insertBar), my wording of 2026-11-08 until the
    // owner chooses: the one that ends the tune there already, an
    // accidental the barline would stop from carrying to a note after it,
    // and a tuplet or a broken rhythm it would stand inside.
    barThere: "A barline is already there",
    barAccidental: "An accidental would stop carrying",
    barTuplet: "A tuplet would be cut",
    barRhythm: "A broken rhythm would be cut",
    // A tie put on or taken off (writeTie), my wording of 2026-11-22 until
    // the owner chooses: no note beside the cursor's on that side (a rest,
    // or the end of its voice), none of the same note there, and a repeat's
    // barline between the two.
    tieNext: "No note to tie to",
    tieSame: "Not the same note",
    tieRepeat: "A repeat is in the way",
    // A head of a chord whose own tie abcjs would end on another head, the
    // one written at its place in the next chord (found by the second
    // reading of 2026-11-22): mine as well.
    tieOrder: "The chords' notes don't line up",
  };

  function reasonText(reason) {
    return REASONS[reason] || REASONS.unsafe;
  }

  return {
    moveBars: moveBars,
    addBar: addBar,
    writeNote: writeNote,
    dotNote: dotNote,
    writeSign: writeSign,
    insertPlace: insertPlace,
    insertBar: insertBar,
    takeEmptyBar: takeEmptyBar,
    tightBars: tightBars,
    keepEndings: keepEndings,
    pasteMusic: pasteMusic,
    cutTakes: cutTakes,
    clipParts: clipParts,
    unitAt: unitAt,
    takeOut: takeOut,
    restMusic: restMusic,
    writeTie: writeTie,
    reasonText: reasonText,
    // The checks every move and every bar added pass before they are handed
    // out, for the tests to put to work on their own (score-bars.test.js).
    verify: verify,
    verifyAdd: verifyAdd,
    verifyNote: verifyNote,
    verifySign: verifySign,
    verifyInsert: verifyInsert,
    verifyBar: verifyBar,
    verifyTie: verifyTie,
    verifyPaste: verifyPaste,
    verifyOut: verifyOut,
    verifyRests: verifyRests,
    lyricTokens: lyricTokens,
    alignLyrics: alignLyrics,
    // The bars of a parsed tune made as long in every voice of a line, for
    // the drawing and the sound (not for the text, which none of this reads).
    // Of mdm-rows.js, which the exported page has as well: what the bars of a
    // score are read through once they are made even for the drawing.
    evenBars: rows.evenBars,
  };
});
