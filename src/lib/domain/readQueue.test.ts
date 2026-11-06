import { describe, expect, it } from "vitest";
import { nextRead } from "./readQueue";

describe("nextRead", () => {
  it("is -1 for an empty queue", () => {
    expect(nextRead([], "AAPL")).toBe(-1);
  });

  it("takes the head when nothing is open or the open name is not queued", () => {
    expect(nextRead(["NVDA", "AAPL"], "")).toBe(0);
    expect(nextRead(["NVDA", "AAPL"], "MSFT")).toBe(0);
  });

  it("takes the open name ahead of the rest", () => {
    expect(nextRead(["NVDA", "AAPL", "KO"], "AAPL")).toBe(1);
    expect(nextRead(["NVDA", "AAPL", "KO"], "ko")).toBe(2);
  });
});
