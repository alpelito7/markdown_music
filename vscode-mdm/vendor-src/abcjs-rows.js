// The one place MDM changes abcjs: where the rows of a score end.
//
// abcjs 6.7.0 asks every system for 740 units and draws a system whose notes
// need more as wide as they need, so in a score of long bars each row ended
// wherever its last note fell. On a choir of eight rows, sixteenths with a
// verse under them, the right ends ran from 741.5 to 805.7 (the owner,
// 2026-12-17: "por qué no tienen la misma longitud?", and then "que todos los
// rows se ajusten al más largo, excepto el último"). Its own
// `expandToWidest` does not mend that: it compares the systems without the
// names written on their left, and the first one, which carries the long
// names, was not taken for the widest.
//
// So where the tune's formatting carries `mdmRows`, the width of the column
// (mdm-rows.js sets it, and says what the reader chooses between), the
// systems are laid out again to one end: that width; or, where it carries
// `mdmLongest` as well, the end of the widest system as abcjs laid it out,
// and no less than the 740 abcjs asks for. A `%%staffwidth` in the score is
// the writer's width and stands for the column's. Nothing is scaled and no
// bar changes row: the room is shared out between the notes. A system that
// needs more than that width keeps what it needs and runs on alone.
//
// The last system may end early, and takes the spacing of the one above it:
// three bars under rows of four end at three quarters of them. abcjs drew it
// at a spacing of its own (30, where four bars of eighths to a row come down
// to 20) and let it be where that filled less than two thirds, so the same
// three bars filled the row, each a third wider than the ones over them, and
// one bar alone stood wider than any of those. Where the music at the row
// above's spacing comes within 15% of the end it is drawn out to it, so that
// a last row as full as the rest ends with them: my number, until the owner
// says another. `%%stretchlast` in the source is the writer's word over it,
// with abcjs's meaning (read off its code: a number draws the row out where
// the room left at its end is less than that share of the row): `false`
// never, `true` always, 0.3 within 30%. Last is the last one with a staff
// here, and not the last line of the tune, which a `%%text` under the music
// is. A score of one row is a last row with no row above it, at abcjs's own
// spacing.
//
// The drawing is as wide as the end asked for, or as the widest row where
// one runs past it, and the title is centred over that end: at the column's
// edge a score of one short row begins at the left of the column, as the
// short last system of a printed page begins at its margin, with its title
// over the middle of the column as the titles of the scores of several rows
// are; at the longest row it is in abcjs's box of 740, as abcjs left it. In
// a box as wide as its own row it was centred anew at every note written to
// it under Score navigation, and moved left by half a note under the cursor
// (17.2px, SM71 in tests/webview-score-mode.test.js, 2026-12-17).
//
// Three things of the spacing go with it. abcjs looks for the spacing that
// brings a system to its width by trial, eight times, and takes two units
// off it for arrived: eight left a system of notes close to as near as they
// go 13 units past the end asked for, and two units either way is a ragged
// edge again. Under `mdmRows` it is 64 tries and a tenth of a unit, and no
// more of them once a system has stopped getting shorter (its width never
// falls again below a spacing that did not shorten it: it is the longest of
// the voices' sums). And the title, a subtitle and a centred line of text
// are centred over the end the rows are laid out to, as abcjs centres them
// over the widest row for `expandToWidest`: the column's where a row runs
// past it.
//
// A tune without `mdmRows` is laid out as abcjs lays it out, to the unit.
//
// abcjs ships one built file and no source beside it here, so the edits are
// to that file, by exact text: one that does not find its text exactly once
// stops the script. To vendor another abcjs, or to change an edit:
//
//   node vscode-mdm/vendor-src/abcjs-rows.js <abcjs-basic-min.js as released>
//
// which writes the three copies. tests/score-rows.test.js takes the edits
// back out of every copy and holds what is left to the released file.

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

// The file abcjs 6.7.0 was released as, by its sha256.
export const RELEASED = "b0cde4bc52bb33949181683a245005fff8a024a8c1f07ec6ce3222cd4bd72e51";

export const EDITS = [
  // setXSpacing: the tries, and what is near enough.
  [
    `u=r,d=0;d<8;d++){var f=i(u,e.minPadding,c,n,l);if(`,
    `u=r,d=0;d<(a.mdmRows?64:8);d++){n.mdmSpace=u;var f=i(u,e.minPadding,c,n,l);if(a.mdmRows&&d&&Math.abs(n.w-n.mdmEnd)<.01)break;if(n.mdmEnd=n.w,`,
  ],
  [`f.spacingUnits,f.minSpace,e.padding.left+e.padding.right),c&&`, `f.spacingUnits,f.minSpace,e.padding.left+e.padding.right,a.mdmRows),c&&`],
  [`function h(e,t,r,n,a,i,s,o){if(e)if(void 0===t)`, `function h(e,t,r,n,a,i,s,o,c){if(e)if(void 0===t)`],
  [`return Math.abs(r-n)<2?null:i>0?`, `return Math.abs(r-n)<(c?.1:2)?null:i>0?`],
  // layout: the last system by its staff, and the second pass. e is the
  // renderer, t the tune, r the width asked for and n the spacing to begin
  // from; a system's w is where it ends, its left padding in it, and its
  // mdmSpace the spacing it was last laid out with. A row above that could
  // not be brought to the end has been tried at less than nothing, and hands
  // the last one a third of abcjs's 30, which is near the tightest that a
  // row of sixteenths with a verse comes to (11 on the owner's choir).
  [
    `e.exports=function(e,t,r,i,s,h){var d,f,p=r;`,
    `function mdmRows(e,t,r,n){var a=e.padding.left,m=t.formatting,i=t.lines.filter((function(e){return e.staff})).map((function(e){return e.staffGroup})),s=function(){return i.reduce((function(e,t){return Math.max(e,t.w-a)}),0)},c=m.staffwidth?r:m.mdmRows,u=i.length-1;m.mdmLongest&&(c=Math.min(c,Math.max(r,s())));i.forEach((function(t,s){s<u?l(e,c,n,t,m,!1,!1):l(e,c,u?Math.max(n/3,i[u-1].mdmSpace):n,t,Object.assign({},m,{stretchlast:void 0===m.stretchlast?.15:m.stretchlast}),!0,!1)}));var o=s();return t.mdmTitle=c,Math.round(o)<=Math.round(c)?c:o}e.exports=function(e,t,r,i,s,h){var d,f,p=r;`,
  ],
  [
    `t.formatting,d===t.lines.length-1,!1),Math.round(m)>Math.round(p)&&(p=m,s&&(d=-1)))}`,
    `t.formatting,t.formatting.mdmRows?!t.lines.slice(d+1).some((function(e){return e.staff})):d===t.lines.length-1,!1),Math.round(m)>Math.round(p)&&(p=m,s&&(d=-1)))}t.formatting.mdmRows&&void 0===h&&(p=mdmRows(e,t,r,i));`,
  ],
  // engraveTune: the title over the rows as wide as they came out.
  [
    `if(this.expandToWidest&&i>this.width+1&&(e.topText=new l(e.metaText,e.metaTextInfo,e.formatting,e.lines,i,`,
    `var mdmT=e.formatting.mdmRows&&e.mdmTitle||i;if((e.formatting.mdmRows?Math.abs(mdmT-this.width)>1:this.expandToWidest&&i>this.width+1)&&(e.topText=new l(e.metaText,e.metaTextInfo,e.formatting,e.lines,mdmT,`,
  ],
  [`(p.left=i/2+this.renderer.padding.left)`, `(p.left=mdmT/2+this.renderer.padding.left)`],
];

// `text` with every edit made, or with every one taken back.
export function edited(text, back) {
  return EDITS.reduce((out, pair) => {
    const [from, to] = back ? [pair[1], pair[0]] : pair;
    const at = out.indexOf(from);
    if (at < 0 || out.indexOf(from, at + 1) >= 0) throw new Error("abcjs-rows: not there exactly once: " + from.slice(0, 80));
    return out.slice(0, at) + to + out.slice(at + from.length);
  }, text);
}

const here = path.dirname(fileURLToPath(import.meta.url));
export const COPIES = ["../media/vendor/abcjs", "../render/mdm/resources", "../../_extensions/mdm/resources"].map((dir) => path.join(here, dir, "abcjs-basic-min.js"));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error("usage: node abcjs-rows.js <abcjs-basic-min.js as released>");
  const made = edited(await readFile(process.argv[2], "utf8"));
  for (const copy of COPIES) await writeFile(copy, made);
}
