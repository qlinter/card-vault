const fs = require("node:fs");
const path = require("node:path");

const sourceDirectories = ["app", "components", "lib", "electron", "prisma", "scripts"];
const rootModules = ["proxy.ts", "next.config.mjs"];

function projectSources(root) {
  const files = sourceDirectories.flatMap(directory =>
    fs.readdirSync(path.join(root, directory), { recursive: true })
      .filter(name => /\.(?:tsx?|[cm]?js|css|prisma)$/.test(name))
      .map(name => `${directory}/${name.replaceAll(path.sep, "/")}`)
  );
  for (const name of rootModules) {
    if (fs.existsSync(path.join(root, name))) files.push(name);
  }
  return files;
}

module.exports = { projectSources, sourceDirectories, rootModules };
