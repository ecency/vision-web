import { parseDate } from "../../utils/parse-date";

describe("Parse date", () => {
  it("Parse hive date", () => {
    const input = "2018-08-28T22:10:21";
    expect(parseDate(input).toUTCString()).toMatchSnapshot();
  });

  describe("in a place that changes its clock", () => {
    const zone = process.env.TZ;
    beforeAll(() => {
      process.env.TZ = "America/New_York";
    });
    afterAll(() => {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    });

    // 02:30 does not exist there on the first of these days, and exists twice on the last.
    it.each(["2026-03-08T02:30:00", "2026-07-01T02:30:00", "2026-11-01T01:30:00"])(
      "reads %s of the chain as UTC",
      (time) => {
        expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(300);
        expect(parseDate(time).toISOString()).toBe(`${time}.000Z`);
      }
    );
  });
});
