// Builds ../media/vendor/cm6/: the single IIFE bundle (window.CM) plus the
// KaTeX stylesheet and fonts; and the export's KaTeX in both render trees
// (resources/katex/: katex.min.js, built from the same KaTeX with the same
// change, katex-rows.js, and the same stylesheet and fonts). Run with
// `npm run vendor`; the output is committed, so the editor itself never
// needs node_modules.
import { build } from "esbuild";
import { mkdirSync, copyFileSync, readdirSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { katexRowsPlugin } from "./katex-rows.js";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "..", "media", "vendor", "cm6");
const trees = [join(here, "..", "render", "mdm"), join(here, "..", "..", "_extensions", "mdm")];

// Both builds are made in memory and checked before anything is written, so
// a build that did not go through katex-rows.js leaves every file as it was.
// The count of loads says the patched KaTeX went in; this says nothing else
// of KaTeX's did: a `require("katex")` beside an import would bring in
// dist/katex.js, which the plugin does not patch, and still count one.
function onlyPatchedKatex(metafile, what) {
  const others = Object.keys(metafile.inputs).filter((p) => /node_modules\/katex\//.test(p) && !/node_modules\/katex\/dist\/katex\.mjs$/.test(p));
  if (others.length) throw new Error(what + ": KaTeX also went in unpatched, from " + others.join(", "));
}
const rows = katexRowsPlugin();
const result = await build({
  entryPoints: [join(here, "src", "index.js")],
  bundle: true,
  format: "iife",
  globalName: "CM",
  minify: true,
  legalComments: "none",
  outfile: join(out, "cm6.bundle.js"),
  write: false,
  logLevel: "warning",
  metafile: true,
  plugins: [rows.plugin],
});
if (rows.state.applied !== 1) throw new Error("cm6.bundle.js: KaTeX was loaded " + rows.state.applied + " times through katex-rows.js, not once");
onlyPatchedKatex(result.metafile, "cm6.bundle.js");

// The export's KaTeX, the same code the editor runs. It used to be KaTeX's
// own dist/katex.min.js, a UMD file; this one sets the global `katex` and
// nothing else, which is all the page (mdm-math.js, through mdm.lua's html
// dependency) and the formula page of the LaTeX road (katex_page in mdm.lua)
// ask of it. `self` where there is no globalThis (Safari before 12.1). The
// page is opened in any browser, not only in VS Code's Chromium, so the
// syntax is held to ES2017, as KaTeX's own file was: left to itself esbuild
// writes `?.`, which a browser older than Chrome 80 or Safari 13.1 cannot
// parse, and every formula would stay source.
const exportRows = katexRowsPlugin();
const exportKatex = await build({
  stdin: {
    contents: 'import katex from "katex";\n(typeof globalThis !== "undefined" ? globalThis : self).katex = katex;\n',
    resolveDir: here,
    loader: "js",
  },
  bundle: true,
  format: "iife",
  target: "es2017",
  minify: true,
  legalComments: "none",
  write: false,
  logLevel: "warning",
  metafile: true,
  plugins: [exportRows.plugin],
});
if (exportRows.state.applied !== 1) throw new Error("katex.min.js: KaTeX was loaded " + exportRows.state.applied + " times through katex-rows.js, not once");
onlyPatchedKatex(exportKatex.metafile, "katex.min.js");

// The bundle, and KaTeX's stylesheet and fonts beside it and in both render
// trees: the stylesheet is KaTeX's version's, and it goes wherever its code
// goes. woff2 is enough for Chromium; the css lists woff2 first and falls
// through.
const katexDist = join(here, "node_modules", "katex", "dist");
mkdirSync(join(out, "fonts"), { recursive: true });
writeFileSync(join(out, "cm6.bundle.js"), result.outputFiles[0].contents);
for (const dir of [out, ...trees.map((t) => join(t, "resources", "katex"))]) {
  mkdirSync(join(dir, "fonts"), { recursive: true });
  copyFileSync(join(katexDist, "katex.min.css"), join(dir, "katex.min.css"));
  for (const f of readdirSync(join(katexDist, "fonts"))) {
    if (f.endsWith(".woff2")) copyFileSync(join(katexDist, "fonts", f), join(dir, "fonts", f));
  }
}
for (const t of trees) writeFileSync(join(t, "resources", "katex", "katex.min.js"), exportKatex.outputFiles[0].contents);

// Version manifest, so the bundle's provenance is readable without npm.
const versions = {};
for (const p of Object.keys(result.metafile.inputs)) {
  const m = p.match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//);
  if (!m || versions[m[1]]) continue;
  try {
    versions[m[1]] = JSON.parse(readFileSync(join(here, "node_modules", m[1], "package.json"), "utf8")).version;
  } catch (e) { /* nested or virtual */ }
}
writeFileSync(join(out, "VERSIONS.json"), JSON.stringify(versions, null, 2) + "\n");
console.log("cm6.bundle.js", result.outputFiles[0].contents.length, "bytes;", Object.keys(versions).length, "packages;",
  "katex.min.js", exportKatex.outputFiles[0].contents.length, "bytes in both render trees");
