// Every way of writing a repeat the player is held to, as scores: the forms
// of tipos-de-barra.mdm (the bench of barlines, sections 5 to 13) and the
// ones found around them in the review of 2026-11-21, which is where the
// cursor was seen to walk other bars than the sound plays. Read by
// repeats.test.js (the walk against the synth's own order, in node) and by
// webview-player.test.js (the cursor of an engraving against its sound, in
// the page). Not a test file: `node --test` takes *.test.js only.
//
// `abcjsAlone` marks a form abcjs 6.7.0 times wrong by itself, which is what
// media/mdm-repeats.js is there for; the rest it already timed right, and
// they are here so that the walk that replaces its own keeps them so.

"use strict";

const H = "X:1\nM:4/4\nL:1/8\nK:G\n";

const REPEAT_FORMS = [
  { name: "a repeat |: :|", abc: H + "|: GABc d2B2 | c2A2 B2G2 :| A2F2 G2E2 | G8 |]" },
  { name: "a repeat written [|: :|]", abc: H + "[|: GABc d2B2 | c2A2 B2G2 :|] A2F2 G2E2 | G8 |]" },
  { name: "a :| with no |: after a double bar", abc: H + "GABc d2B2 | c2A2 B4 || e2d2 c2B2 | A2F2 G4 :| D8 |]" },
  { name: "a double repeat ::", abc: H + "|: GABc d2B2 | c2A2 B4 :: e2d2 c2B2 | A2F2 G4 :|" },
  { name: "endings 1 and 2", abc: H + "|: GABc d2B2 | c2A2 B2G2 |1 A2F2 E2D2 :|2 A2F2 G4 |]" },
  { name: "a second ending two bars long", abc: H + "|: GABc d2B2 |1 c2A2 B2G2 :|2 c2A2 F2A2 | G8 |]" },
  { name: "endings opening their lines with [1 and [2", abc: H + "|: GABc d2B2 | c2A2 B2G2 |\n[1 A2F2 E2D2 :|\n[2 A2F2 G4 |]" },
  {
    name: "an ending for turns 1 and 3 (|1,3 :|2 :|4)",
    abcjsAlone: true,
    abc: H + "|: GABc d2B2 |1,3 c2A2 B2G2 :|2 c2e2 d2B2 :|4 A2F2 G4 |]",
  },
  { name: "an ending for turns 1 to 3 (|1-3 :|4)", abcjsAlone: true, abc: H + "|: GABc d2B2 |1-3 c2A2 B2G2 :|4 A2F2 G4 |]" },
  { name: "three endings 1, 2, 3", abcjsAlone: true, abc: H + "|: GABc d2B2 |1 c2A2 B2G2 :|2 c2e2 d2B2 :|3 A2F2 G4 |]" },
  { name: "endings 1-2 and 3", abcjsAlone: true, abc: H + "|: GABc d2B2 |1-2 c2A2 B2G2 :|3 A2F2 G4 |]" },
  { name: "endings 1,2 and 3", abcjsAlone: true, abc: H + "|: GABc d2B2 |1,2 c2A2 B2G2 :|3 A2F2 G4 |]" },
  { name: "endings 1, 2,3 and 4", abcjsAlone: true, abc: H + "|: GABc d2B2 |1 c2A2 B2G2 :|2,3 c2e2 d2B2 :|4 A2F2 G4 |]" },
  {
    name: "endings 1,3, 2 and 4 opening their lines",
    abcjsAlone: true,
    abc: H + "|: GABc d2B2 |\n[1,3 c2A2 B2G2 :|\n[2 c2e2 d2B2 :|\n[4 A2F2 G4 |]",
  },
  { name: "a pickup before the repeat, 6/8", abc: "X:1\nM:6/8\nL:1/8\nK:D\nA | |: d2f a2f | g2e c2A |1 e2c A2A :|2 e2c d3 |]" },
  {
    name: "a pickup and an ending for turns 1 and 3, 6/8",
    abcjsAlone: true,
    abc: "X:1\nM:6/8\nL:1/8\nK:D\nA | |: d2f a2f |1,3 g2e c2A :|2 e2c d2A :|4 e2c d3 |]",
  },
  {
    name: "a piece of two parts, each with its endings",
    abc:
      "X:1\nM:6/8\nL:1/8\nK:D\n|: d2f a2f | g2e c2A | d2f afd |1 e2c A3 :|2 e2c d3 ||\n" +
      "|: f2g a2f | g2e f2d | e2f g2e |1 f2d e3 :|2 e2c d3 |]",
  },
  {
    name: "a second part with an ending for turns 1 to 3",
    abcjsAlone: true,
    abc: H + "|: GABc d2B2 |1 c2A2 B4 :|2 c2A2 G4 ||\n|: e2d2 c2B2 |1-3 A2F2 G4 :|4 F2A2 G4 |]",
  },
  {
    name: "two voices with endings 1 and 2",
    abc:
      "X:1\nM:4/4\nL:1/8\n%%score {1 2}\nK:G\nV:1\n|: GABc d2B2 | c2A2 B2G2 |1 A2F2 E2D2 :|2 A2F2 G4 |]\n" +
      "V:2 clef=bass\n|: G,4 G,4 | A,4 G,4 |1 D,4 D,4 :|2 D,4 G,,4 |]",
  },
  {
    name: "two voices with an ending for turns 1 and 3",
    abcjsAlone: true,
    abc:
      "X:1\nM:4/4\nL:1/8\n%%score {1 2}\nK:G\nV:1\n|: GABc d2B2 |1,3 c2A2 B2G2 :|2 c2e2 d2B2 :|4 A2F2 G4 |]\n" +
      "V:2 clef=bass\n|: G,4 G,4 |1,3 A,4 G,4 :|2 C4 D4 :|4 D,4 G,,4 |]",
  },
  {
    name: "two voices, the lower one resting through the first bar",
    abc:
      "X:1\nM:4/4\nL:1/8\n%%score {1 2}\nK:G\nV:1\n|: GABc d2B2 |1 c2A2 B2G2 :|2 c2A2 G4 |]\n" +
      "V:2 clef=bass\n|: z8 |1 A,4 G,4 :|2 D,4 G,,4 |]",
  },
  { name: "repeats meeting at a line break", abc: H + "|: GABc d2B2 | c2A2 B4 :|\n|: e2d2 c2B2 | A2F2 G4 :|" },
  { name: "a double repeat ending a line", abc: H + "|: GABc d2B2 | c2A2 B4 ::\ne2d2 c2B2 | A2F2 G4 :|" },
  { name: "a :|: that abcjs reads as :|", abc: H + "|: GABc d2B2 | c2A2 B4 :|: e2d2 c2B2 | A2F2 G4 :|" },
  { name: "a |:: ::| that abcjs plays twice", abc: H + "|:: GABc d2B2 | c2A2 B4 ::|" },
  { name: "a note tied over the repeat", abc: H + "|: GABc d2B2- | B2A2 B2G2 :| A2F2 G2E2 | G8 |]" },
  { name: "a note tied into the first ending", abc: H + "|: GABc d2B2- |1 B2A2 B2G2 :|2 c2A2 G4 |]" },
  {
    name: "a change of tempo inside the repeat",
    abc: "X:1\nM:4/4\nL:1/8\nQ:1/4=120\nK:G\n|: GABc d2B2 | [Q:1/4=60] c2A2 B2G2 :| A2F2 G2E2 | G8 |]",
  },
  { name: "a change of metre inside the repeat", abc: H + "|: GABc d2B2 | [M:3/4] c2A2 B2 :| [M:4/4] A2F2 G4 |]" },
  {
    name: "a second ending closed by :: (abcjs plays the part before it once more)",
    abcjsAlone: true,
    abc: H + "|: GABc d2B2 |1 c2A2 B4 :|2 c2A2 G4 :: e2d2 c2B2 |1 A2F2 G4 :|2 F2A2 G4 |]",
  },
  { name: "a repeat after the second ending", abc: H + "|: GABc d2B2 |1 c2A2 B2G2 :|2 c2A2 G4 |: e2d2 c2B2 :| D8 |]" },
  { name: "a bar of rest inside the repeat", abc: H + "|: GABc d2B2 | z8 :| A2F2 G2E2 | G8 |]" },
  { name: "a rest of several bars inside the repeat", abc: H + "|: GABc d2B2 | Z2 | c2A2 B2G2 :| G8 |]" },
  { name: "a repeat of one bar", abc: H + "GABc d2B2 |: c2A2 B2G2 :| G8 |]" },
  { name: "chords inside the repeat", abc: H + "|: [GB]ABc d2B2 |1 c2A2 [B2d2]G2 :|2 c2A2 G4 |]" },
];

module.exports = { REPEAT_FORMS };
