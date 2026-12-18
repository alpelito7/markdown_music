// The repeats walked by the playing cursor the way the sound walks them.
// Shared by the editor (media/) and the exported page (the two render trees'
// resources/), three copies pinned byte for byte by packaging.test.js.
//
// abcjs 6.7.0 counts the turns of a repeat twice, by two rules. The sound
// resolves them in src/synth/repeats.js, which reads an ending numbered 1,3
// or 1-3 and any number of endings. Everything that is not the sound is
// timed in Tune.setupEvents (src/data/abc_tune.js), which knows a first
// ending only when it is numbered exactly "1" and takes every later :| back
// to the :| before it. That timing is what TimingCallbacks runs on (the lit
// notes, the progress bar, the end of the tune, where a seek lands) and what
// the editor's own playing line and score mode read (cursorTimings in
// main.js). On `|: A |1,3 B :|2 C :|4 D |]` the sound played 1 2 1 3 1 2 1 4
// in 10.7 s while the cursor walked 1 2 1 2 3 3 4 in 9.3 s: the ink stood in
// another bar from the second turn on, and at 9.3 s the player said the
// tune was over (Play again, the bar back at nought, the ink out) with the
// last ending still sounding, under a second copy if Play was pressed then
// (measured 2026-11-21, tipos-de-barra.mdm section 8; `|1-3` lost 4 s the
// same way). Endings numbered plainly 1 and 2 time alike by both rules.
//
// So the cursor's timing is setupEvents with its walk replaced by the order
// repeats.js gives, ported onto the engraved elements; the rest of it, and
// the helpers it closes over, are abcjs's own (MIT, credited in
// THIRD-PARTY-NOTICES.md). It is installed on a tune once it is engraved and
// before anything times it (timeAsSounded), and leaves a tune alone that is
// not shaped as abcjs 6.7.0 shapes one.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.MDM_REPEATS = factory();
})(typeof globalThis === "object" ? globalThis : this, function () {
  "use strict";

  // The turns an ending is played on, as repeats.js reads its number:
  // "1,3", "1-3" or "2"; a label with no number in it is no ending.
  function endingNumbers(text) {
    const nums = [];
    let parts;
    if (text.indexOf(",") > 0) {
      parts = text.split(",");
      for (let i = 0; i < parts.length; i++) {
        const n = parseInt(parts[i], 10);
        if (n > 0) nums.push(n);
      }
    } else if (text.indexOf("-") > 0) {
      parts = text.split("-");
      const from = parseInt(parts[0], 10);
      const to = parseInt(parts[1], 10);
      for (let i = from; i <= to; i++) nums.push(i);
    } else {
      const n = parseInt(text, 10);
      if (n > 0) nums.push(n);
    }
    return nums;
  }

  // The elements of one voice (makeVoicesArray's items, every line of it in
  // a row) in the order they sound, as spans [start, end] of their indices,
  // both ends in. This is resolveRepeats of repeats.js on the same marks,
  // step for step, its oddities included: what sounds is what the cursor
  // has to walk, even where the sound reads a score in a way of its own (a
  // second ending closed by `::` plays the part before it once more).
  function playOrder(elements) {
    const sections = [{ type: "startRepeat", index: -1 }];
    elements.forEach(function (item, index) {
      const el = item.elem;
      if (!el || el.type !== "bar" || !el.abcelem) return;
      const type = el.abcelem.type;
      const isStart = type === "bar_left_repeat" || type === "bar_dbl_repeat";
      const isEnd = type === "bar_right_repeat" || type === "bar_dbl_repeat";
      const ending = el.abcelem.startEnding ? endingNumbers(el.abcelem.startEnding) : null;
      if (isEnd) {
        // Two ends in a row: abcjs plays as though a start stood between.
        if (sections[sections.length - 1].type === "endRepeat") {
          sections.push({ type: "startRepeat", index: sections[sections.length - 1].index });
        }
        sections.push({ type: "endRepeat", index: index });
      }
      if (ending) sections.push({ type: "startEnding", index: index, endings: ending });
      if (isStart) sections.push({ type: "startRepeat", index: index });
    });
    const lastElement = elements.length - 1;
    const lastSection = sections[sections.length - 1];
    if (lastSection.type === "startRepeat") lastSection.end = lastElement;
    else if (lastSection.index + 1 < lastElement) {
      sections.push({ type: "startRepeat", index: lastSection.index + 1 });
    }
    if (sections.length < 2) return [[0, lastElement]];

    const instructions = [];
    let current = null;
    for (let i = 0; i < sections.length; i++) {
      const section = sections[i];
      if (section.type === "startRepeat") {
        if (current) {
          if (!current.common.end) current.common.end = section.index;
          if (current.endings) {
            current.endings.forEach(function (ending) {
              if (ending && !ending.end && ending.start !== section.index) ending.end = section.index;
            });
          }
          // An end repeat just before: one more turn of the common part,
          // with no ending of its own.
          if (sections[i - 1].type === "endRepeat" && current.endings && current.endings.length) {
            current.endings[current.endings.length] = { start: -1, end: -1 };
          }
          instructions.push(current);
          let lastUsed = current.common.end;
          if (current.endings) {
            current.endings.forEach(function (ending) {
              if (ending) lastUsed = Math.max(lastUsed, ending.end);
            });
          }
          if (lastUsed < section.index - 1) {
            instructions.push({ common: { start: lastUsed + 1, end: section.index } });
          }
        }
        current = { common: { start: section.index } };
      } else if (section.type === "startEnding") {
        if (current) {
          if (!current.common.end) current.common.end = section.index;
          if (!current.endings) current.endings = [];
          section.endings.forEach(function (n) {
            current.endings[n] = { start: section.index + 1 };
          });
        }
      } else if (current) {
        // endRepeat
        if (!current.endings) current.endings = [];
        current.endings.forEach(function (ending) {
          if (ending && !ending.end) ending.end = section.index;
        });
        if (!current.common.end) current.common.end = section.index;
      }
    }
    if (current) {
      if (!current.common.end) current.common.end = lastElement;
      if (current.endings) {
        current.endings.forEach(function (ending) {
          if (ending && !ending.end) ending.end = lastElement;
        });
      }
      instructions.push(current);
    }

    const spans = [];
    function span(start, end) {
      if (start < 0) start = 0;
      if (end >= start) spans.push([start, end]);
    }
    instructions.forEach(function (ins) {
      if (!ins.endings) {
        span(ins.common.start, ins.common.end);
      } else if (ins.endings.length === 0) {
        // A plain repeat, with no endings: twice.
        span(ins.common.start, ins.common.end);
        span(ins.common.start, ins.common.end);
      } else {
        // A sparse array, by the number of the turn: each turn is the
        // common part and then its ending.
        ins.endings.forEach(function (ending) {
          if (!ending) return;
          span(ins.common.start, ins.common.end);
          if (ending.start > 0) span(ending.start, ending.end);
        });
      }
    });
    return spans;
  }

  // ---- abcjs 6.7.0, src/data/abc_tune.js, unchanged (MIT) ----

  function addVerticalInfo(timingEvents) {
    let lastBarTop, lastBarBottom, lastEventTop, lastEventBottom;
    for (let e = timingEvents.length - 1; e >= 0; e--) {
      const ev = timingEvents[e];
      if (ev.type === "bar") {
        ev.top = lastEventTop;
        ev.nextTop = lastBarTop;
        lastBarTop = lastEventTop;
        ev.bottom = lastEventBottom;
        ev.nextBottom = lastBarBottom;
        lastBarBottom = lastEventBottom;
      } else if (ev.type === "event") {
        lastEventTop = ev.top;
        lastEventBottom = ev.top + ev.height;
      }
    }
  }

  function makeSortedArray(hash) {
    const arr = [];
    for (const k in hash) if (Object.prototype.hasOwnProperty.call(hash, k)) arr.push(hash[k]);
    return arr.sort(function (a, b) {
      const diff = a.milliseconds - b.milliseconds;
      if (diff !== 0) return diff;
      return a.type === "bar" ? -1 : 1;
    });
  }

  function skipTies(elements, index) {
    while (index < elements.length && elements[index].left === null) index++;
    return elements[index];
  }

  function addEndPoints(lines, elements) {
    if (elements.length < 1) return;
    for (let i = 0; i < elements.length - 1; i++) {
      const el = elements[i];
      const next = skipTies(elements, i + 1);
      if (el.left !== null) {
        const endX = next && el.top === next.top ? next.left : lines[el.line].staffGroup.w;
        if (el.endX !== undefined) {
          if (endX > el.left) el.endX = Math.min(el.endX, endX);
        } else el.endX = endX;
      }
    }
    const lastEl = elements[elements.length - 1];
    lastEl.endX = lines[lastEl.line].staffGroup.w;
  }

  // ---- end of abcjs's ----

  // Tune.setupEvents, called as a method of the tune by setTiming. Only the
  // walk differs from abcjs's: the elements of each voice are added in the
  // order playOrder gives, where abcjs adds them in the order written and
  // goes back over a stretch at each :| it meets.
  function setupEvents(startingDelay, timeDivider, startingBpm, warp) {
    if (!warp) warp = 1;
    const tune = this;
    const eventHash = {};
    let isTiedState;
    let nextIsBar = true;
    const voices = tune.makeVoicesArray();
    let maxVoiceTimeMilliseconds = 0;
    let bpm = startingBpm;
    for (let v = 0; v < voices.length; v++) {
      const elements = voices[v];
      if (!elements) continue;
      let voiceTime = startingDelay;
      let voiceTimeMilliseconds = Math.round(voiceTime * 1000);
      bpm = startingBpm;
      timeDivider = tune.getBeatLength() * bpm / 60;
      let tempoDone = -1;
      let lastHash = null;
      const spans = playOrder(elements);
      for (let s = 0; s < spans.length; s++) {
        // The music leaves the last span somewhere other than just ahead of
        // this one: back to the head of a repeat, or over an ending. The
        // note it leaves from is walked to the bar it leaves at, as abcjs
        // walks it to a :|, and not back towards the note it goes to, which
        // is what the end points below would give it (the line went
        // backwards across the last note of every turn). A bar on another
        // system than the note, an ending opening a line, is the end of the
        // note's own system.
        if (s > 0 && spans[s][0] !== spans[s - 1][1] + 1 && lastHash && eventHash[lastHash]) {
          const leaving = elements[spans[s - 1][1]];
          const from = eventHash[lastHash];
          if (leaving.elem.type === "bar" && leaving.line === from.line) from.endX = leaving.elem.x;
          else if (tune.lines[from.line] && tune.lines[from.line].staffGroup) {
            from.endX = tune.lines[from.line].staffGroup.w;
          }
          nextIsBar = true;
        }
        for (let i = spans[s][0]; i <= spans[s][1]; i++) {
          const thisMeasure = elements[i].measureNumber;
          if (tempoDone !== thisMeasure && tune.tempoLocations[thisMeasure]) {
            bpm = tune.tempoLocations[thisMeasure];
            timeDivider = warp * tune.getBeatLength() * bpm / 60;
            tempoDone = thisMeasure;
          }
          const element = elements[i].elem;
          const ret = tune.addElementToEvents(
            eventHash,
            element,
            voiceTimeMilliseconds,
            elements[i].top,
            elements[i].height,
            elements[i].line,
            elements[i].measureNumber,
            timeDivider,
            isTiedState,
            nextIsBar
          );
          isTiedState = ret.isTiedState;
          nextIsBar = ret.nextIsBar;
          voiceTime += ret.duration;
          if (element.duration > 0 && eventHash["event" + voiceTimeMilliseconds]) {
            lastHash = "event" + voiceTimeMilliseconds;
          }
          voiceTimeMilliseconds = Math.round(voiceTime * 1000);
        }
      }
      maxVoiceTimeMilliseconds = Math.max(maxVoiceTimeMilliseconds, voiceTimeMilliseconds);
    }
    const timingEvents = makeSortedArray(eventHash);
    addVerticalInfo(timingEvents);
    addEndPoints(tune.lines, timingEvents);
    timingEvents.push({ type: "end", milliseconds: maxVoiceTimeMilliseconds });
    tune.addUsefulCallbackInfo(timingEvents, bpm * warp);
    return timingEvents;
  }

  // The tune (one of what renderAbc returns) timed from now on by the walk
  // of the sound. Before it is timed: SynthController.setTune primes the
  // synth and builds its TimingCallbacks off the tune it is handed, and the
  // editor's cursor times the engraving on screen the first time it walks
  // it. A tune missing any of the methods this leans on is left to abcjs.
  function timeAsSounded(tune) {
    if (
      tune &&
      typeof tune.setupEvents === "function" &&
      typeof tune.makeVoicesArray === "function" &&
      typeof tune.addElementToEvents === "function" &&
      typeof tune.addUsefulCallbackInfo === "function" &&
      typeof tune.getBeatLength === "function"
    ) {
      tune.setupEvents = setupEvents;
    }
    return tune;
  }

  return { timeAsSounded: timeAsSounded, playOrder: playOrder };
});
