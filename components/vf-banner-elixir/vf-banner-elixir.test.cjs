const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const { join } = require("node:path");

async function renderBanner(dataset) {
  const source = await readFile(join(__dirname, "vf-banner-elixir.js"), "utf8");
  const { vfBannerElixir } = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
  const banner = { dataset, innerHTML: "" };
  vfBannerElixir({ querySelectorAll: () => [banner] });
  return banner.innerHTML;
}

test("uses the production CDN ELIXIR logo by default", async () => {
  const html = await renderBanner({});
  assert.match(html, /src="https:\/\/assets\.emblstatic\.net\/vf\/v2\.5\.31\/assets\/ebi-logo\/assets\/ELIXIR\/elixir_kitemark-60px\.png"/);
});

test("uses the production CDN CDR mark by default", async () => {
  const html = await renderBanner({ vfJsBannerElixirLogo: "CDR" });
  assert.match(html, /src="https:\/\/assets\.emblstatic\.net\/vf\/v2\.5\.31\/assets\/ebi-logo\/assets\/ELIXIR\/elixir-cdr\.gif"/);
});

test("uses the CDR mark from the configured asset directory", async () => {
  for (const logo of ["CDR", "cdr"]) {
    const html = await renderBanner({
      vfJsBannerElixirLogo: logo,
      vfJsBannerElixirAssetsPath: "/custom/logos/"
    });
    assert.match(html, /src="\/custom\/logos\/elixir-cdr\.gif"/);
  }
});

test("preserves a custom logo URL", async () => {
  const html = await renderBanner({ vfJsBannerElixirLogo: "https://example.org/logo.svg" });
  assert.match(html, /src="https:\/\/example\.org\/logo\.svg"/);
});
