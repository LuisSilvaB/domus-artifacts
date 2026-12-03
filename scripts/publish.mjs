import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { marked } from "marked";

const repoRoot = path.resolve(import.meta.dirname, "..");
const srcDir = path.join(repoRoot, "src");
const manifestPath = path.join(srcDir, "manifest.json");
const passFile = path.join(os.homedir(), ".config", "domus-artifacts-pass");
const templatePath = path.join(repoRoot, "scripts", "login-template.html");
const staticryptBin = path.join(repoRoot, "node_modules", ".bin", "staticrypt");
const baseUrl = "https://luissilvab.github.io/domus-artifacts";

const [, , mdArg, slugArg, ...titleParts] = process.argv;
if (!mdArg || !slugArg) {
  console.error("Usage: bun scripts/publish.mjs <markdown-file> <slug> [title]");
  process.exit(1);
}

const password = fs.readFileSync(passFile, "utf8").trim();
if (!password) {
  console.error(`Empty password in ${passFile}`);
  process.exit(1);
}

const slug = slugArg.replace(/\.html$/i, "").replace(/[^a-zA-Z0-9_-]+/g, "-");
const title = titleParts.join(" ").trim() || slug;
const mdContent = fs.readFileSync(path.resolve(mdArg), "utf8");

function wrapHtml(pageTitle, bodyHtml, showBack = true) {
  const backLink = showBack
    ? `<p class="back"><a href="./index.html">← Todos los artefactos</a></p>`
    : "";
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(pageTitle)} · Domus</title>
  <style>
    :root { color-scheme: light; }
    body {
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #111827;
      background: #f9fafb;
      margin: 0;
      padding: 24px 16px 48px;
      line-height: 1.6;
    }
    main {
      max-width: 900px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      padding: 28px 32px;
      box-shadow: 0 1px 2px rgba(0,0,0,0.04);
    }
    .back { margin: 0 0 16px; font-size: 14px; }
    .back a { color: #374151; text-decoration: none; }
    .back a:hover { text-decoration: underline; }
    h1, h2, h3 { color: #111827; margin-top: 1.4em; margin-bottom: 0.5em; }
    h1:first-of-type { margin-top: 0; }
    code {
      background: #f3f4f6;
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 0.9em;
    }
    pre {
      background: #111827;
      color: #f9fafb;
      padding: 14px 16px;
      border-radius: 8px;
      overflow-x: auto;
    }
    pre code { background: transparent; padding: 0; color: inherit; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 16px 0;
      font-size: 14px;
    }
    th, td {
      border: 1px solid #e5e7eb;
      padding: 8px 10px;
      text-align: left;
      vertical-align: top;
    }
    th { background: #f3f4f6; font-weight: 600; }
    blockquote {
      border-left: 3px solid #111827;
      margin: 12px 0;
      padding: 4px 14px;
      color: #374151;
      background: #f9fafb;
    }
    a { color: #111827; }
    ul, ol { padding-left: 22px; }
  </style>
</head>
<body>
  <main>
    ${backLink}
    ${bodyHtml}
  </main>
</body>
</html>`;
}

function escapeHtml(str) {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function encryptHtmlFile(plainPath, outDir, outName, pageTitle) {
  execFileSync(
    staticryptBin,
    [
      plainPath,
      "-d",
      outDir,
      "-t",
      templatePath,
      "--short",
      "--remember",
      "30",
      "--template-title",
      "Artefacto protegido · Domus",
      "--template-placeholder",
      "Contraseña",
      "--template-instructions",
      "Ingresa la contraseña para desbloquear este documento.",
      "--template-button",
      "Desbloquear",
      "--template-remember",
      "Recordar en este navegador (30 días)",
      "--template-error",
      "Contraseña incorrecta",
    ],
    {
      env: { ...process.env, STATICRYPT_PASSWORD: password },
      stdio: "pipe",
    },
  );
  const generated = path.join(outDir, path.basename(plainPath));
  const dest = path.join(repoRoot, outName);
  if (generated !== dest) {
    fs.renameSync(generated, dest);
  }
}

fs.mkdirSync(srcDir, { recursive: true });
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "domus-art-"));

try {
  // 1. Render and encrypt artifact page
  const plainArtifact = path.join(tmpDir, `${slug}.html`);
  const bodyHtml = marked.parse(mdContent, { gfm: true, breaks: false });
  fs.writeFileSync(plainArtifact, wrapHtml(title, bodyHtml, true), "utf8");
  encryptHtmlFile(plainArtifact, tmpDir, `${slug}.html`, title);

  // 2. Update local gitignored manifest and regenerate encrypted index.html
  const manifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, "utf8"))
    : [];
  const today = new Date().toISOString().slice(0, 10);
  const filtered = manifest.filter((item) => item.slug !== slug);
  filtered.unshift({ slug, title, date: today });
  fs.writeFileSync(manifestPath, JSON.stringify(filtered, null, 2), "utf8");

  const listItems = filtered
    .map(
      (item) =>
        `<li><a href="./${escapeHtml(item.slug)}.html"><strong>${escapeHtml(item.title)}</strong></a> <small>(${escapeHtml(item.date)})</small></li>`,
    )
    .join("\n");
  const indexBody = `<h1>Domus · Artefactos</h1>\n<ul>\n${listItems}\n</ul>`;
  const plainIndex = path.join(tmpDir, "index.html");
  fs.writeFileSync(plainIndex, wrapHtml("Domus · Artefactos", indexBody, false), "utf8");
  encryptHtmlFile(plainIndex, tmpDir, "index.html", "Domus · Artefactos");
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

// 3. Commit and push only encrypted HTML + repo config
execFileSync("git", ["add", ".gitignore", ".nojekyll", "package.json", "bun.lock", "scripts/publish.mjs", "scripts/login-template.html", "index.html", `${slug}.html`], {
  cwd: repoRoot,
  stdio: "inherit",
});
execFileSync("git", ["commit", "-m", `publish: ${slug}`], {
  cwd: repoRoot,
  stdio: "inherit",
});
execFileSync(
  "git",
  ["-c", "credential.helper=!gh auth git-credential", "push", "-u", "origin", "main"],
  {
    cwd: repoRoot,
    stdio: "inherit",
  },
);

console.log(`PUBLISHED_URL=${baseUrl}/${slug}.html`);
console.log(`INDEX_URL=${baseUrl}/`);
