import { describe, expect, it } from "vitest";
import { kindSays } from "../src/notices/model.js";
import { areasOf, fieldsOf, readable, settingsBody } from "../src/settings/model.js";

const schema = {
  type: "object",
  properties: {
    greeting: { type: "string", description: "What it writes", default: "Hello", maxLength: 100 },
    everyMinutes: { type: "integer", minimum: 5, maximum: 60 },
    loud: { type: "boolean", default: false },
    mode: { type: "string", enum: ["test", "live"], default: "test" },
    apiToken: { type: "string", writeOnly: true },
  },
  required: ["apiToken"],
};

describe("a module's settings", () => {
  const fields = fieldsOf(schema);

  it("are read from the server's schema", () => {
    expect(fields.map(({ name, label, type }) => [name, label, type])).toEqual([
      ["greeting", "Greeting", "string"],
      ["everyMinutes", "Every minutes", "integer"],
      ["loud", "Loud", "boolean"],
      ["mode", "Mode", "enum"],
      ["apiToken", "Api token", "string"],
    ]);
    expect(fields[1]).toMatchObject({ min: 5, max: 60, required: false, secret: false });
    expect(fields[4]).toMatchObject({ required: true, secret: true });
    expect(fieldsOf({})).toEqual([]);
  });

  it("leave out what is empty or as nobody chose it, so it keeps following the module", () => {
    const now = { greeting: "Hello", everyMinutes: "", loud: "false", mode: "test", apiToken: "" };
    expect(settingsBody(fields, now, [])).toEqual({});
    expect(settingsBody(fields, { ...now, greeting: "", everyMinutes: "15", loud: "true" }, [])).toEqual({
      everyMinutes: 15,
      loud: true,
    });
  });

  it("send a secret only when it is typed, or null to forget it", () => {
    expect(settingsBody(fields, { apiToken: "" }, ["apiToken"])).toEqual({ apiToken: null });
    expect(settingsBody(fields, { apiToken: "new" }, ["apiToken"])).toEqual({ apiToken: "new" });
  });

  it("leave a yes or no that nobody chose as it is", () => {
    const sync = fieldsOf({ properties: { sync: { type: "boolean" } } });
    expect(settingsBody(sync, { sync: "" }, [])).toEqual({});
    expect(settingsBody(sync, { sync: "false" }, [])).toEqual({ sync: false });
  });

  it("send a tick taken away where the module ticks it itself", () => {
    const [on] = fieldsOf({ properties: { on: { type: "boolean", default: true } } });
    expect(on && settingsBody([on], { on: "false" }, [])).toEqual({ on: false });
  });
});

it("says what a program may do that everybody else has anyway", () => {
  const scopes = ["olliefms:webhooks:write", "olliefms:gone.thing:read"];
  expect(areasOf(scopes, "olliefms:", true).map(({ label }) => label)).toEqual([
    "Its own webhooks",
    "gone.thing:read",
  ]);
  expect(areasOf(scopes, "olliefms:")).toHaveLength(1);
});

it("makes a setting's name readable", () => {
  expect(readable("api_base-url")).toBe("Api base url");
});

it("names what a webhook sends as the choices do", () => {
  expect(kindSays("stop.running_late")).toBe("A trip is running late");
  expect(kindSays("hello.greeted")).toBe("Hello greeted");
});
