import { describe, expect, it } from "vitest";
import { viewForScope } from "./openView";

describe("viewForScope", () => {
  it("passes an unknown scope through unchanged, including Object keys", () => {
    expect(viewForScope("somethingNew")).toBe("somethingNew");
    expect(viewForScope("constructor")).toBe("constructor");
    expect(viewForScope("__proto__")).toBe("__proto__");
  });
});
