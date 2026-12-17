// Builds the static site into dist/: compiles src/app.jsx (JSX) to plain
// JavaScript and writes config.js from the Supabase environment variables.
// Run: SUPABASE_URL=... SUPABASE_ANON_KEY=... npm run build
const fs = require("fs");
const path = require("path");
const Babel = require("@babel/standalone");

const out = path.join(__dirname, "dist");
fs.mkdirSync(out, { recursive: true });

const src = fs.readFileSync(path.join(__dirname, "src", "app.jsx"), "utf8");
const { code } = Babel.transform(src, { presets: ["react"], filename: "app.jsx", compact: false });
fs.writeFileSync(path.join(out, "app.js"), code);

fs.copyFileSync(path.join(__dirname, "index.html"), path.join(out, "index.html"));

const url = process.env.SUPABASE_URL || "";
const key = process.env.SUPABASE_ANON_KEY || "";
if (!url || !key) console.warn("build: SUPABASE_URL or SUPABASE_ANON_KEY is not set; the app will show its setup screen.");
fs.writeFileSync(path.join(out, "config.js"),
  `window.MARSOOL_CONFIG = ${JSON.stringify({ supabaseUrl: url, supabaseAnonKey: key })};\n`);

console.log("build: dist/ ready");
