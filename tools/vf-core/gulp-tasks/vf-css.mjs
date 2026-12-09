import fastglob  from "fast-glob";
import * as sass from "sass";
import autoprefixer  from "gulp-autoprefixer";
import recursive  from "../css-generator/recursive-readdir.mjs";
import source  from "vinyl-source-stream";
import fs  from "fs";
import chalk  from "chalk";
import gulpStylelint from "gulp-stylelint";
import rename  from "gulp-rename";
import _toesmTemp1  from "stream";
import { promisify } from "util";
import { fileURLToPath, pathToFileURL } from "url";
"use strict";

/**
 * Expose vf-css gulp tasks as a JS module
 * This makes dependency management a bit cleaner
 */
export default function(gulp, path, componentPath, componentDirectories, buildDestionation) {


  // Sass and CSS Stuff


  const autoprefixerOptions = { overrideBrowserslist: ["last 2 versions", "> 5%", "Firefox ESR"] };
  const pipeline = promisify(_toesmTemp1.pipeline);
  const silenceDeprecations = ["import", "global-builtin", "mixed-decls", "color-functions"];




  // Build stuff


  // Linting things

  const SassInput = componentPath + "/vf-componenet-rollup/index.scss";
  const SassOutput = buildDestionation + "/css";

  // CSS Gen stuff


  // construct sass import paths
  var sassPaths = fastglob.sync([componentPath,componentPath+"/**","!"+componentPath+"/**/*.*"],{onlyFiles: false});

  // Lookup each component's package.json and make a package.scss
  gulp.task("vf-css:package-info", function(done) {

const Transform  = _toesmTemp1.Transform;


    // Convert part of the package.json to a sass map
    function packageJsonToScss(location) {
      return new Transform({
        objectMode: true,
        transform: (data, _, done) => {
          location = "components/" + location.split(/-components\/(.+)/)[1];
          let name = JSON.parse(data.contents.toString()).name;
          let version = JSON.parse(data.contents.toString()).version;
          var output = `$componentInfo: (
             name: "` + name + `",
             version: "` + version + `",
             location: "` + location + `",
             vfCoreVersion: "` + global.vfVersion + `",
             buildTimeStamp: "` + new Date().toUTCString() + `"
          );`;
          done(null, output);
        }
      });
    }

    recursive(componentPath, ["*.css", "*.scss", "*.md", "*.njk", "_package.json"], function (err, files) {
      // filter components where no package.json is found
      files.forEach(function(file, index) {
        if ((file.file.indexOf("package.json") < 0)) {
          delete files[index];
        }
      });

      var counter = 0;
      // generate the component package.variables.scss
      files.forEach(function(file, index, array) {
        gulp.src(file.dir+"/package.json")
          .pipe(packageJsonToScss(file.dir))
          .pipe(source(file.file_path))
          .pipe(rename("package.variables.scss"))
          .pipe(gulp.dest(file.dir))
          .on("end", function() {
            counter++; // as we have empty items, we need to count and not use index
            if (counter == Object.keys(array).length) { done(); }
          });
      });
    });
  });

  function searchPathImporter(directory, truncate) {
    const base = pathToFileURL(path.resolve(directory) + path.sep);
    return {
      findFileUrl(url, context) {
        if (truncate) {
          if (!url.startsWith("@") && (!context.containingUrl || context.containingUrl.protocol !== "file:" ||
              path.basename(fileURLToPath(context.containingUrl)) !== "index.scss")) return null;
          const slash = url.indexOf("/");
          if (slash < 0) return null;
          if (!url.startsWith("@") && !url.slice(slash + 1).includes("/")) return null;
          url = url.slice(slash + 1);
        }
        const resolved = new URL(url, base);
        return resolved.protocol === "file:" ? resolved : null;
      }
    };
  }

  const sassImporters = [
    ...sassPaths.map(directory => searchPathImporter(directory, false)),
    ...sassPaths.map(directory => searchPathImporter(directory, true)),
    {
      canonicalize(url, context) {
        if (!context.fromImport || !context.containingUrl || context.containingUrl.protocol !== "file:" ||
            path.basename(fileURLToPath(context.containingUrl)) !== "index.scss" || url === "package.variables.scss" ||
            process.env.VF_SASS_STRICT_IMPORTS === "1") {
          return null;
        }
        const previous = fileURLToPath(context.containingUrl);
        console.warn(chalk.yellow(`Notice: Couldn't find ${url} referenced in ${previous}; its CSS won't be included in the build.`));
        return new URL(`vf-missing:${encodeURIComponent(url)}`);
      },
      load() {
        return { contents: "", syntax: "scss" };
      }
    }
  ];

  gulp.task("vf-css:build", async function() {
    const result = await sass.compileAsync(SassInput, {
      importers: sassImporters,
      style: "compressed",
      sourceMap: true,
      silenceDeprecations
    });
    await fs.promises.mkdir(SassOutput, { recursive: true });
    result.sourceMap.file = "styles.css";
    result.sourceMap.sources = result.sourceMap.sources.map(source => source.startsWith("file:")
      ? path.relative(SassOutput, fileURLToPath(source)).replace(/\\/g, "/")
      : source);
    await Promise.all([
      fs.promises.writeFile(SassOutput + "/styles.css", result.css + "\n/*# sourceMappingURL=styles.css.map */"),
      fs.promises.writeFile(SassOutput + "/styles.css.map", JSON.stringify(result.sourceMap))
    ]);
  });

  // Sass Build-Time things
  // Take the built styles.css and autoprefixer it
  gulp.task("vf-css:production", function(done) {
    return gulp
      .src(SassOutput + "/styles.css")
      .pipe(autoprefixer(autoprefixerOptions))
      .pipe(gulp.dest(SassOutput))
      .on("end", function() {
        done();
      });
  });

  // Sass Lint
  // For stylelint config rules see .stylelinrc
  const vfScssLintPaths = [componentPath+"/**/embl-*.scss", componentPath+"/**/vf-*.scss", "!"+componentPath+"/**/index.scss", "!assets/**/*.scss", "!"+componentPath+"/vf-design-tokens/dist/**/*.scss"];

  function vfStylelintFormatter(results) {
    let output = "";
    results.forEach(function(result) {
      if (!result.warnings || result.warnings.length === 0) {
        return;
      }

      output += result.source + "\n";
      result.warnings.forEach(function(warning) {
        output += "  " + warning.line + ":" + warning.column + " " + warning.severity + " " + warning.text + "\n";
      });
    });

    return output;
  }

  gulp.task("vf-lint:scss-soft-fail", function() {
    return gulp
      .src(vfScssLintPaths)
      .pipe(gulpStylelint({
        failAfterError: false,
        reporters: [{formatter: vfStylelintFormatter, console: false}]
      }));
  });
  gulp.task("vf-lint:scss-hard-fail", function() {
    return gulp
      .src(vfScssLintPaths)
      .pipe(gulpStylelint({
        failAfterError: true,
        reporters: [{formatter: vfStylelintFormatter, console: true}]
      }));
  });

  // -----------------------------------------------------------------------------
  // CSS Generator Tasks
  // Generate per-component .css files
  // -----------------------------------------------------------------------------
  var genCss = async function (option) {
    const componentName = path.basename(path.dirname(option.file_path));
    const file_name = componentName + ".css";
    const buildEntry = path.join(option.dir, componentName + ".build.scss");
    const input = fs.existsSync(buildEntry) ? buildEntry : option.file_path;
    const result = await sass.compileAsync(input, {
      loadPaths: sassPaths,
      style: "expanded",
      silenceDeprecations
    });
    await fs.promises.mkdir(option.dir, { recursive: true });
    await fs.promises.writeFile(option.dir+"/"+file_name, result.css);
    await pipeline(gulp.src(option.dir+"/"+file_name), autoprefixer(autoprefixerOptions), gulp.dest(option.dir));
  };

  gulp.task("vf-css:generate-component-css", async function() {
    const files = await new Promise((resolve, reject) => {
      recursive(componentPath, ["*.css", "node_modules"], (err, files) => err ? reject(err) : resolve(files));
    });
    for (const file of files) {
      if (file.file.includes("index.scss") && !file.file_path.replace(/\\/g, "/").endsWith("/vf-componenet-rollup/index.scss")) {
        await genCss(file);
      }
    }
  });

  gulp.task("vf-css", gulp.series(
    "vf-css:package-info", "vf-css:build"
  ));

  return gulp;
};
