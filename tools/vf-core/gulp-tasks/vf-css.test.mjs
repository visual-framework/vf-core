import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import gulp from "gulp";
import * as sass from "sass";
import vfCss from "./vf-css.mjs";

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "vf-css-test-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const components = path.join(directory, "components");
  const output = path.join(directory, "build");
  await fs.mkdir(path.join(components, "vf-componenet-rollup"), { recursive: true });
  return { components, output };
}

async function write(components, file, contents) {
  const target = path.join(components, file);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, contents);
}

function run(gulpInstance, task) {
  gulpInstance.on("error", () => {});
  return new Promise((resolve, reject) => {
    gulpInstance.series(task)(error => error ? reject(error) : resolve());
  });
}

test("rollup resolves scoped and partial imports and reports missing optional imports", async t => {
  const { components, output } = await fixture(t);
  await write(components, "vf-componenet-rollup/index.scss",
    "@import 'theme/colors'; @import '@visual-framework/theme/style.scss'; @import 'missing/index.scss';");
  await write(components, "theme/_colors.scss", "$color: red;");
  await write(components, "theme/style.scss", ".example { color: $color; }");
  const instance = new gulp.Gulp();
  vfCss(instance, path, components, [], output);
  const warnings = [];
  const warn = console.warn;
  console.warn = message => warnings.push(message);
  try {
    await run(instance, "vf-css:build");
  } finally {
    console.warn = warn;
  }
  const css = await fs.readFile(path.join(output, "css/styles.css"), "utf8");
  assert.match(css, /\.example\{color:red\}/);
  assert.match(css, /sourceMappingURL=styles\.css\.map/);
  assert.ok(warnings.some(message => message.includes("missing/index.scss")));
  const map = JSON.parse(await fs.readFile(path.join(output, "css/styles.css.map"), "utf8"));
  assert.ok(map.sources.some(source => source.endsWith("theme/style.scss")));
});

test("rollup propagates Sass errors from component styles", async t => {
  const { components, output } = await fixture(t);
  await write(components, "vf-componenet-rollup/index.scss", "@import 'theme/style.scss';");
  await write(components, "theme/style.scss", ".broken { color: $undefined; }");
  const instance = new gulp.Gulp();
  vfCss(instance, path, components, [], output);
  await assert.rejects(run(instance, "vf-css:build"), /Undefined variable/);
});

test("rollup uses Sass resolution before legacy truncated paths", async t => {
  const { components, output } = await fixture(t);
  await write(components, "vf-componenet-rollup/index.scss", `
    @use 'theme/module' as palette;
    @import 'legacy/theme/colors.scss';
    @import 'theme/only';
    @import 'theme/nested';
    @import 'prefix/theme/priority';
    .module { color: palette.$color; }
  `);
  await write(components, "theme/_module.scss", "$color: purple;");
  await write(components, "theme/_colors.scss", ".legacy { color: red; }");
  await write(components, "theme/_only.import.scss", ".import-only { color: blue; }");
  await write(components, "theme/nested/_index.sass", ".nested\n  color: green\n");
  await write(components, "prefix/theme/priority.scss", ".direct { color: black; }");
  await write(components, "theme/priority.scss", ".fallback { color: white; }");
  const instance = new gulp.Gulp();
  vfCss(instance, path, components, [], output);
  const warnings = [];
  const warn = console.warn;
  console.warn = message => warnings.push(String(message));
  try {
    await run(instance, "vf-css:build");
  } finally {
    console.warn = warn;
  }
  const css = await fs.readFile(path.join(output, "css/styles.css"), "utf8");
  for (const selector of [".legacy", ".import-only", ".nested", ".direct", ".module"]) assert.ok(css.includes(selector));
  assert.ok(!css.includes(".fallback"));
  assert.deepEqual(warnings, []);
});

test("strict mode fails for missing imports instead of omitting CSS", async t => {
  const { components, output } = await fixture(t);
  await write(components, "vf-componenet-rollup/index.scss", "@import 'missing/component.scss';");
  const instance = new gulp.Gulp();
  vfCss(instance, path, components, [], output);
  const previous = process.env.VF_SASS_STRICT_IMPORTS;
  process.env.VF_SASS_STRICT_IMPORTS = "1";
  try {
    await assert.rejects(run(instance, "vf-css:build"), /Can't find stylesheet to import/);
  } finally {
    if (previous === undefined) delete process.env.VF_SASS_STRICT_IMPORTS;
    else process.env.VF_SASS_STRICT_IMPORTS = previous;
  }
});

test("component CSS hides selected deprecations but reports Sass warnings", async t => {
  const { components, output } = await fixture(t);
  await write(components, "example/index.scss", `
    @import 'values';
    @warn 'visible warning';
    .example {
      color: darken(map-get($colors, red), 10%);
      & span { color: red; }
      display: block;
    }
  `);
  await write(components, "example/_values.scss", "$colors: (red: red);");
  const instance = new gulp.Gulp();
  vfCss(instance, path, components, [], output);
  const warnings = [];
  const writeStderr = process.stderr.write;
  process.stderr.write = message => { warnings.push(String(message)); return true; };
  try {
    await run(instance, "vf-css:generate-component-css");
  } finally {
    process.stderr.write = writeStderr;
  }
  assert.ok(warnings.some(message => message.includes("visible warning")));
  assert.ok(!warnings.some(message => message.includes("DEPRECATION WARNING")));
});

test("component CSS generation waits for output and propagates errors", async t => {
  const { components, output } = await fixture(t);
  await write(components, "example/index.scss", ".example { color: red; }");
  await write(components, "example/node_modules/dependency/index.scss", ".invalid { color: $undefined; }");
  const instance = new gulp.Gulp();
  vfCss(instance, path, components, [], output);
  await run(instance, "vf-css:generate-component-css");
  assert.match(await fs.readFile(path.join(components, "example/example.css"), "utf8"), /color: red/);
  await write(components, "example/index.scss", ".example { color: $undefined; }");
  await assert.rejects(run(instance, "vf-css:generate-component-css"), /Undefined variable/);
});

test("component CSS generation uses an explicit build entry point when present", async t => {
  const { components, output } = await fixture(t);
  await write(components, "example/index.scss", ".example { color: $color; }");
  await write(components, "example/example.build.scss", "$color: red; @import 'index.scss';");
  const instance = new gulp.Gulp();
  vfCss(instance, path, components, [], output);
  await run(instance, "vf-css:generate-component-css");
  assert.match(await fs.readFile(path.join(components, "example/example.css"), "utf8"), /color: red/);
});

test("list styles compile with both current and older Sass configuration", async t => {
  const { components } = await fixture(t);
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../components");
  await write(components, "package.variables.scss", "$componentInfo: (name: example, version: 1, location: example);");
  const current = await fs.readFile(path.join(root, "vf-sass-config/mixins/_lists.scss"), "utf8");
  const older = `
    @mixin list($classname, $type: null) {
      margin: 0;
      @at-root .#{$classname}__item { margin-bottom: 16px; }
    }
  `;
  const setup = `
    $vf-spacing-map: (vf-spacing--200: 8px, vf-spacing--400: 16px);
    $vf-link--hover-color: red;
    @function color($name) { @return red; }
    @mixin set-type($size, $custom-margin-bottom: auto) { margin: 10px; }
    @mixin inline-link($vf-link--hover-color: null, $vf-link--visited-color: null, $vf-include-normalisations: null) {}
    @mixin divider {}
    @mixin blockquote($spacing) {}
  `;
  for (const component of ["vf-list", "vf-content"]) {
    const source = await fs.readFile(path.join(root, component, `${component}.scss`), "utf8");
    for (const [configuration, mixins] of [["current", current], ["older", older]]) {
      const warnings = [];
      const result = await sass.compileStringAsync(setup + mixins + source, {
        loadPaths: [components],
        style: "compressed",
        logger: { warn(message, options) { warnings.push(options.deprecationType?.id); } }
      });
      if (component === "vf-list") {
        assert.match(result.css, /\.vf-list\{[^}]*margin:0;margin:10px\}\.vf-list__item\{margin-bottom:16px\}/);
      } else {
        assert.match(result.css, /padding-left:20px/);
      }
      if (configuration === "current") assert.ok(!warnings.includes("mixed-decls"));
    }
  }
});
