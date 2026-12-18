// What a score is given between abcjs's reading of it and its drawing, the
// same in the editor (media/) and on the exported page (the two render trees'
// resources/), three copies pinned byte for byte by score-rows.test.js: the
// bars that are short in one voice filled, so that the barlines of a system
// stand together (evenBars), the empty bars counted in the numbers over the
// staff (numberBars), and the rows of a score of several brought to one end
// (evenRows). All three work on the tune abcjs hands to `afterParsing`, and
// none touches the text.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.MDM_ROWS = factory();
})(typeof globalThis === "object" ? globalThis : this, function () {
  "use strict";

  // ---- The rows of a score ended together ----
  //
  // The width of the column, in abcjs's units: the 820px the prose is set in
  // (style.css, mdm-look.css), drawn at the same factor as the score is, so
  // that a row this long reaches as far as the words do.
  const COLUMN = 820;

  // The ground of a fill (mdm.scoreFill), on either side of the drawing: the
  // card spans the column with 0.8em of it beside a drawing while the column
  // has room for both (style.css, mdm-look.css). 0.8em of the prose's 16px,
  // drawn at the factor the score is drawn at, which is the prose's at every
  // zoom: 12.8 units, the 10.368px measured at 100 (0.8em of 12.96).
  const GROUND = 12.8;

  // The rows of one score end together, and the last may end before: the
  // owner's call of 2026-12-17 ("mientras el pentagrama venga del mismo
  // bloque abc, que todos los rows se ajusten al más largo, excepto el
  // último"), on a choir whose rows ended anywhere between 741 and 806. Where
  // they end is the reader's to choose, the owner's of the same evening ("un
  // botón para que el usuario decida si quiere que abarque toda la columna o
  // si quiere que ajuste al row más largo", and "por defecto a la columna"),
  // with the Full-width systems row of the Score menu (mdm.scoreRows):
  //
  // - `column`: at the edge of the column, where the prose ends, as a page of
  //   printed music justifies every system to its margins;
  // - `longest`: where the longest row ends, the one whose notes, names and
  //   words need the most room, and at abcjs's own 740 where none needs more.
  //
  // On a fill the edge is where its ground begins, GROUND inside the column
  // on either side: at the column's own edge the ground gave way to the rows
  // and the staff ran to the edges of the card (measured on example.mdm,
  // 2026-12-17). A `%%staffwidth` in the score is the writer's width and
  // stands for the column's.
  //
  // Either way not past the column: a row that needs more goes past it alone
  // and scrolls, which is the writer's to mend ("será responsabilidad del
  // usuario poner un nombre más corto o ponerle el salto de línea"), and the
  // others stop at the edge. A tie or a slur that goes on into the next row
  // is drawn 3 units past the end of its staff, and would scroll a score that
  // fits: in a score with one, the edge is 4 units short of the column's.
  //
  // This says how wide the rows may grow and the engraver does the rest: the
  // change to abcjs is argued in vendor-src/abcjs-rows.js, with what the last
  // row does (`%%stretchlast` in the source is the writer's word on it).
  function evenRows(tune, mode, filled) {
    if (!tune || !tune.formatting) return tune;
    const edge = filled ? COLUMN - 2 * GROUND : COLUMN;
    tune.formatting.mdmRows = runsOn(tune) ? edge - 4 : edge;
    tune.formatting.mdmLongest = mode === "longest";
    return tune;
  }

  // Whether a tie or a slur of some voice is still open where a row ends.
  // abcjs marks the two on the heads, and a slur of a chord on the chord, a
  // slur by a label that the next slur may use again (read off its parsed
  // tune, 6.7.0; a slur begun on a rest it drops).
  function runsOn(tune) {
    const rows = tune.lines.filter(function (line) {
      return line.staff;
    });
    return rows.some(function (line, row) {
      if (row === rows.length - 1) return false;
      return line.staff.some(function (staff) {
        return (staff.voices || []).some(function (voice) {
          let ties = 0;
          const slurs = [];
          voice.forEach(function (el) {
            [el].concat(el.pitches || []).forEach(function (head) {
              if (head.endTie && ties) ties--;
              (head.endSlur || []).forEach(function (label) {
                const at = slurs.indexOf(label);
                if (at >= 0) slurs.splice(at, 1);
              });
              if (head.startTie) ties++;
              (head.startSlur || []).forEach(function (slur) {
                slurs.push(slur.label);
              });
            });
          });
          return ties > 0 || slurs.length > 0;
        });
      });
    });
  }

  // ---- The barlines of a line kept together ----
  //
  // A bar that is shorter in one voice than in the others. The keys of the
  // score mode leave them on the way to a full one (a figure written over a
  // longer rest takes its own length and nothing more, the owner's rule of
  // 2026-10-04), and abcjs sets every voice of a line by the time its notes
  // add up to: the short voice's barline stood where its notes ended, in the
  // middle of the system, and everything after it on the line was drawn, and
  // sounded, that much early. Seen on an organ score while the README's take
  // of the mode was recorded (2026-10-05): a half note written over the
  // pedal's whole rest, and the pedal's final barline under the third beat
  // of the two manuals.
  //
  // So the time a bar is missing is given back to it as a rest that is not
  // drawn, in the tune abcjs has parsed and never in the text: the bar reads
  // as short in the document, which is what it is, and on the staff its
  // barline stands with the others, the room after its last note empty. The
  // same is done to the tune the synth plays and to the one an audio file is
  // written from (evenScoreBars in main.js), so the gap sounds as the
  // silence it is and the voices are together after it. And to the score of
  // an exported page, which its player plays off the drawing: until
  // 2026-12-17 the page drew and sounded such a score as abcjs reads it, and
  // a bar deleted in one voice of the editor, which stays there as a bar with
  // nothing in it, brought that voice a bar early on the page and on paper.
  //
  // Only where the voices disagree and at least one of them has a bar that
  // is not the length its meter gives it: two voices under two meters (3/4
  // over 4/4) have bars of two lengths that are both right, and an upbeat is
  // short in every voice alike. A line whose voices do not close the same
  // number of bars, or that holds a rest of several bars (Z), is left as
  // abcjs reads it, since nothing there says which bar goes with which. What
  // comes after a line's last barline is left too: no barline is waiting
  // for it. A voice laid over another with `&` is a voice like the rest
  // here, which is how abcjs hands it over.
  //
  // One case is not told apart. abcjs 6.7.0 keeps no meter that a voice
  // names for itself at the head of its line (with no M: in the header it
  // keeps none, with one it gives every staff the header's; measured, and
  // held in score-bars.test.js), so two voices written under two meters
  // that way, with as many bars each, read as bars ill filled and the
  // shorter is filled. Such a score has one voice ending bars before the
  // other, which is not what two meters are written for.
  //
  // The rest is abcjs's `x`: no ink, the room of its length, and its length
  // on the clock. It is given the place of the barline it stands before and
  // no length in the text, so nothing that reads the source by an element's
  // characters (the ink of the playhead, a click, the mode's places) finds
  // it there. It is marked `mdmGap` as well, for the one reader that has to
  // see through it: a bar with nothing written in it, in a voice whose
  // others have music in that bar, is filled whole by one, and the mode
  // still has to find a bar with nothing in it there for the cursor to
  // stand in (scoreTracks in main.js).
  function evenBars(tune) {
    if (!tune || !tune.lines) return tune;
    const meters = {};
    tune.lines.forEach(function (line) {
      if (!line.staff) return;
      const voices = [];
      let plain = true;
      line.staff.forEach(function (staff, s) {
        (staff.voices || []).forEach(function (elems, v) {
          const key = s + "/" + v;
          if (staff.meter) meters[key] = staff.meter;
          const bars = closedBars(elems, meters, key);
          if (!bars) plain = false;
          voices.push({ elems: elems, bars: bars });
        });
      });
      if (!plain || voices.length < 2) return;
      const count = voices[0].bars.length;
      const same = voices.every(function (voice) {
        return voice.bars.length === count;
      });
      if (!same) return;
      hideOpenings(voices);
      // From the last bar back: a rest put into a voice moves every element
      // after it, and the bars before it are still where they were read.
      for (let k = count - 1; k >= 0; k--) {
        let longest = 0;
        let amiss = false;
        voices.forEach(function (voice) {
          const bar = voice.bars[k];
          longest = Math.max(longest, bar.length);
          if (bar.meter === null || Math.abs(bar.length - bar.meter) > 1e-6) amiss = true;
        });
        if (!amiss) continue;
        voices.forEach(function (voice) {
          const bar = voice.bars[k];
          const missing = longest - bar.length;
          if (missing <= 1e-6) return;
          const barline = voice.elems[bar.end];
          voice.elems.splice(bar.end, 0, {
            el_type: "note",
            rest: { type: "invisible" },
            duration: missing,
            startChar: barline.startChar,
            endChar: barline.startChar,
            mdmGap: true,
          });
        });
      }
    });
    return tune;
  }

  // The barline that opens a line for the sake of an empty bar, not drawn
  // where it stands in some of the voices and not in the rest. A bar with
  // nothing in it is the room between two barlines, so at the head of a line
  // it is written with one that the bar of music it was had no need of
  // (headBarline in mdm-bars.js), and abcjs drew it: a barline after the key
  // signature of one staff, with the others' notes under it, in a bar the
  // owner had asked for "sin silencio ni nada más" (2026-12-17). Made abcjs's invisible
  // barline it keeps its place among the elements, and the room it had.
  // Where every voice opens its line so it is drawn, as it has been since
  // the + writes it (2026-11-08): the two barlines are then all there is to
  // see of the bar.
  function hideOpenings(voices) {
    const opening = voices.map(function (voice) {
      for (let i = 0; i < voice.elems.length; i++) {
        const el = voice.elems[i];
        if (el.el_type === "note") return null;
        if (el.el_type === "bar") return el.type === "bar_thin" && !el.startEnding && voice.bars.length && !voice.elems.slice(i, voice.bars[0].end).some(isNote) ? el : null;
      }
      return null;
    });
    const every = opening.every(function (el) {
      return !!el;
    });
    if (every) return;
    opening.forEach(function (el) {
      if (el) el.type = "bar_invisible";
    });
  }

  function isNote(el) {
    return el.el_type === "note";
  }

  // The bars a voice closes on a line, each with where its barline stands
  // among the voice's elements, how long what is written in it lasts and how
  // long its meter says a bar is (null with no meter, or one this does not
  // read). A barline with nothing before it on the line closes no bar: `|:`
  // at the head of one voice and not of another is one bar fewer in neither.
  // Null for a voice this cannot count (a rest of several bars).
  // The meter a voice is under is kept in `meters` from line to line, as
  // abcjs names it only where it is written.
  function closedBars(elems, meters, key) {
    const bars = [];
    let length = 0;
    let factor = 1;
    let begun = false;
    let odd = false;
    elems.forEach(function (el, i) {
      if (el.el_type === "meter") {
        meters[key] = el;
      } else if (el.el_type === "note") {
        if (el.rest && /multimeasure/.test(el.rest.type)) odd = true;
        if (el.startTriplet && el.tripletMultiplier) factor = el.tripletMultiplier;
        length += (el.duration || 0) * factor;
        if (el.endTriplet) factor = 1;
        begun = true;
      } else if (el.el_type === "bar") {
        if (begun) bars.push({ end: i, length: length, meter: meterLength(meters[key]) });
        length = 0;
        begun = true;
      }
    });
    return odd ? null : bars;
  }

  // A bar of a meter, in whole notes (C and C| are a whole note, 2+3/8 is
  // five eighths), or null for no meter and for one this does not read.
  function meterLength(meter) {
    if (!meter) return null;
    if (meter.type === "common_time" || meter.type === "cut_time") return 1;
    if (!meter.value || !meter.value.length) return null;
    let sum = 0;
    for (let i = 0; i < meter.value.length; i++) {
      let num = 0;
      String(meter.value[i].num)
        .split("+")
        .forEach(function (part) {
          num += Number(part);
        });
      const den = Number(meter.value[i].den);
      if (!(num > 0) || !(den > 0)) return null;
      sum += num / den;
    }
    return sum;
  }

  // ---- The numbers of the bars ----
  //
  // `%%barnumbers 4` (and `%%measurenb`) numbers every fourth bar, and abcjs
  // counts the bars of the first voice that hold something: the number over
  // the fourth bar of a row was gone, and every one after it a bar too low,
  // once the first bar of the row was deleted in that voice and left empty
  // (seen on the choir of evenRows, 2026-12-17). An empty bar is a bar.
  //
  // The counting is abcjs's, with its endings, its `%%setbarnb` and the
  // number it carries to the head of the next row, so it is asked to count
  // again, on the text with a rest nobody sees (`x`) in each empty bar of
  // the first voice, and the numbers it gives each barline are put on the
  // same barline here. `source` is the text as written; the tune may have
  // been read from the score mode's, where the two barlines of an empty bar
  // are one double barline that ends where the second did (tightBars in
  // mdm-bars.js), and then wears the number of either.
  function numberBars(A, tune, source) {
    if (!A || !tune || !tune.lines || !/^[ \t]*(?:%%|I:)[ \t]*(?:barnumbers|measurenb)\b/im.test(source)) return tune;
    const written = A.parseOnly(source)[0];
    const pairs = [];
    firstVoice(written, function (elems) {
      elems.forEach(function (el, i) {
        const next = elems[i + 1];
        if (!next || el.el_type !== "bar" || next.el_type !== "bar") return;
        // The end of one repeat beside the start of the next is two signs and
        // no bar: one of an empty bar's two is a plain barline.
        if (el.type === "bar_thin" || next.type === "bar_thin") pairs.push(next.startChar);
      });
    });
    if (!pairs.length) return tune;
    let text = source;
    for (let i = pairs.length - 1; i >= 0; i--) text = text.slice(0, pairs[i]) + " x " + text.slice(pairs[i]);
    const counted = barlines(A.parseOnly(text)[0]);
    const mine = barlines(written);
    if (counted.bars.length !== mine.bars.length || counted.heads.length !== mine.heads.length) return tune;
    const numbers = {};
    mine.bars.forEach(function (el, i) {
      const before = pairs.indexOf(el.startChar) >= 0 ? counted.bars[i - 1].barNumber : undefined;
      numbers[el.endChar] = { own: counted.bars[i].barNumber, either: counted.bars[i].barNumber || before };
    });
    const here = barlines(tune);
    here.bars.forEach(function (el) {
      const found = numbers[el.endChar];
      const number = found && (here.bars.length < mine.bars.length ? found.either : found.own);
      if (number) el.barNumber = number;
      else delete el.barNumber;
    });
    here.heads.forEach(function (staff, i) {
      if (counted.heads[i] && counted.heads[i].barNumber) staff.barNumber = counted.heads[i].barNumber;
      else delete staff.barNumber;
    });
    return tune;
  }

  // The elements of the first voice of each row, which is the one whose bars
  // are numbered; and the barlines of it all, with the staff that wears the
  // number at the head of each row.
  function firstVoice(tune, each) {
    tune.lines.forEach(function (line) {
      const staff = line.staff && line.staff[0];
      if (staff && staff.voices && staff.voices[0]) each(staff.voices[0], staff);
    });
  }

  function barlines(tune) {
    const bars = [];
    const heads = [];
    firstVoice(tune, function (elems, staff) {
      heads.push(staff);
      elems.forEach(function (el) {
        if (el.el_type === "bar") bars.push(el);
      });
    });
    return { bars: bars, heads: heads };
  }

  return { evenBars: evenBars, numberBars: numberBars, evenRows: evenRows };
});
