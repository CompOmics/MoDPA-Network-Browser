// Gives the site's own files a version in site/index.html (app.js?v=1a2b3c4d), so that a browser
// does not keep an old copy after an update. usage: node scripts/stamp_assets.js
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const SITE = path.join(__dirname, "..", "site");
const FILES = ["style.css", "data/modpa-data.js", "model.js", "export.js", "layout.js", "app.js"];

// Line endings are left out of the hash: git may check a file out with either kind.
const hash = (f) => crypto.createHash("sha256").update(fs.readFileSync(path.join(SITE, f), "utf8").replace(/\r/g, "")).digest("hex").slice(0, 8);

// The text of index.html with the current version on every file of FILES.
exports.stamped = (html) => FILES.reduce((s, f) => {
  const parts = s.split(new RegExp(`"${f.replace(/[.\/]/g, "\\$&")}(?:\\?v=[0-9a-f]*)?"`));
  if (parts.length !== 2) throw new Error(`index.html must refer to ${f} exactly once`);
  return parts.join(`"${f}?v=${hash(f)}"`);
}, html);

if (require.main === module) {
  const file = path.join(SITE, "index.html"), html = fs.readFileSync(file, "utf8"), out = exports.stamped(html);
  if (out !== html) fs.writeFileSync(file, out);
  console.log(out === html ? "index.html is up to date" : "index.html updated");
}
