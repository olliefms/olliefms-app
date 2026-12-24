import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("the About page names the version of the exception that comes with the app", () => {
  const [, version] =
    /Exception, version ([\d.]+)/.exec(readFileSync("LICENSE-EXTENSION-EXCEPTION.md", "utf8")) ?? [];
  expect(version).toBeDefined();
  expect(readFileSync("src/pages/Legal.tsx", "utf8")).toContain(`Extension Exception ${version}</a>`);
});
