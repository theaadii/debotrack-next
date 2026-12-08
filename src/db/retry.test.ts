import { afterEach, describe, expect, it, vi } from "vitest";
import { withRetry } from "./retry";

vi.spyOn(console, "warn").mockImplementation(() => {});
afterEach(() => vi.clearAllMocks());

/** A query that fails with `message` `fails` times, then answers; returns it and how often it ran. */
function flaky(message: string, fails = Infinity) {
  const run = vi.fn(async () => {
    if (run.mock.calls.length <= fails) throw new Error(message);
    return "ok";
  });
  return run;
}
const INSERT = "insert into leads (title) values ($1)";
const SELECT = "select * from leads";

describe("withRetry", () => {
  it.each(["Connection terminated unexpectedly", "read ECONNRESET"])("does not retry an INSERT after %s (it may have run)", async (m) => {
    const run = flaky(m);
    await expect(withRetry(run, INSERT)).rejects.toThrow(m);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("retries a SELECT after a dropped connection", async () => {
    const run = flaky("Connection terminated unexpectedly", 1);
    await expect(withRetry(run, SELECT)).resolves.toBe("ok");
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("retries an INSERT when the connect timed out (it was never sent)", async () => {
    const run = flaky("timeout exceeded when trying to connect", 1);
    await expect(withRetry(run, INSERT)).resolves.toBe("ok");
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("stops after 2 retries", async () => {
    const run = flaky("timeout exceeded when trying to connect");
    await expect(withRetry(run, SELECT)).rejects.toThrow("timeout exceeded");
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("does not retry a `with ...` statement", async () => {
    const run = flaky("Connection terminated unexpectedly");
    await expect(withRetry(run, "with x as (select 1) select * from x")).rejects.toThrow();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("does not retry a SELECT after 'Query read timeout' (the server is still running it)", async () => {
    const run = flaky("Query read timeout");
    await expect(withRetry(run, SELECT)).rejects.toThrow("Query read timeout");
    expect(run).toHaveBeenCalledTimes(1);
  });
});
