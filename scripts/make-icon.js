const fs = require("node:fs");
const path = require("node:path");
const { renderToStaticMarkup } = require("react-dom/server");
const { imagesToIco } = require("png-to-ico");
const sharp = require("sharp");
const { VaultMark } = require("../lib/vault-mark.ts");

const root = path.resolve(__dirname, "..");
const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];

async function renderIcons() {
  const svg = size => Buffer.from(renderToStaticMarkup(VaultMark({ size })));
  const png = await sharp(svg(2048)).resize(1024).png().toBuffer();
  // Render each optical size independently at 8x before downsampling.
  const frames = await Promise.all(sizes.map(async size => ({
    width: size, height: size,
    data: await sharp(svg(size), { density: 576 }).resize(size).ensureAlpha().raw().toBuffer()
  })));
  return { "icon.png": png, "icon.ico": imagesToIco(frames) };
}

if (require.main === module) renderIcons().then(files => {
  const check = process.argv.includes("--check");
  for (const [name, bytes] of Object.entries(files)) {
    const target = path.join(root, "build", name);
    if (check) {
      if (!fs.readFileSync(target).equals(bytes)) throw new Error(name + " is stale. Run npm run make:icon.");
    } else fs.writeFileSync(target, bytes);
  }
  console.log("Card Vault icon " + (check ? "verified" : "generated") + " · " + sizes.join(", ") + " px");
}).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});

module.exports = { renderIcons, sizes };
