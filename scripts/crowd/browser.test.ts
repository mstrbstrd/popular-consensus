import assert from "node:assert/strict";
import { test } from "node:test";
import { browserOptions, requestRoute } from "./browser.ts";
import { browserSourcePath, localOrigin } from "./browser-app.ts";

test("browser CLI exposes only bounded smoke/default runs, with no arbitrary URL options", () => {
  assert.deepEqual(browserOptions([]), { smoke: false });
  assert.deepEqual(browserOptions(["--smoke"]), { smoke: true });
  for (const args of [["--api", "http://example.invalid"], ["--smoke", "--smoke"], ["--url"], ["--help"]]) assert.throws(() => browserOptions(args));
});
test("origin checks reject remote, credential-bearing, ambiguous and non-loopback inputs", () => {
  assert.equal(localOrigin("http://127.0.0.1:45123"), true);
  for (const origin of ["https://example.invalid", "http://localhost:45123", "http://127.0.0.1:45123/", "http://u:p@127.0.0.1:45123", "http://127.0.0.1", "file:///tmp/a"]) {
    assert.equal(localOrigin(origin), false);
  }
});
test("browser routing permits only the owned frontend and API placeholder", () => {
  const frontend = { origin: "http://127.0.0.1:45123", apiPlaceholderOrigin: "http://127.0.0.1:45124" };
  assert.equal(requestRoute(frontend.origin + "/feed", frontend), "frontend");
  assert.equal(requestRoute(frontend.apiPlaceholderOrigin + "/questions", frontend), "api");
  for (const target of ["http://127.0.0.1:4000/users", "https://example.invalid", "http://u:p@127.0.0.1:45124/users", "file:///tmp/a"]) {
    assert.equal(requestRoute(target, frontend), "blocked");
  }
});
test("isolated builds omit environment files and running or generated app state", () => {
  for (const path of ["app/.env", "app/.env.local", "app/.env.production", "app/.next/server/file", "app/.next-e2e/cache/file", "app/node_modules/next", "app/tsconfig.tsbuildinfo"]) {
    assert.equal(browserSourcePath(path), false);
  }
  for (const path of ["app/app/page.tsx", "app/components/DemoBallot.tsx", "app/next.config.mjs", "app/public/icon.png"]) assert.equal(browserSourcePath(path), true);
});
