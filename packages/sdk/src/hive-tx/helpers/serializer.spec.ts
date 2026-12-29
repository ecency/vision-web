import { describe, expect, it } from "vitest";
import { Asset } from "./Asset";
import { ByteBuffer } from "./ByteBuffer";
import { Serializer } from "./serializer";

/** What is signed for an amount, in its smallest unit. */
function units(asset: string | Asset): bigint {
  const buffer = new ByteBuffer(ByteBuffer.DEFAULT_CAPACITY, ByteBuffer.LITTLE_ENDIAN);
  Serializer.Asset(buffer, asset);
  return buffer.readInt64(0);
}

describe("the amount that is signed", () => {
  it.each([
    ["4500021088.287090 VESTS", 4500021088287090n],
    ["9007199254.740993 VESTS", 9007199254740993n],
    ["450000000000.000001 VESTS", 450000000000000001n],
    ["12.112233 VESTS", 12112233n],
    ["0.000000 VESTS", 0n],
    ["1.005 HIVE", 1005n],
    ["42 HBD", 42000n],
    ["0.001 HBD", 1n],
  ])("is the one of the text: %s", (text, expected) => {
    expect(units(text)).toBe(expected);
  });

  it("is still read from a number, and from a text with more digits than there are units", () => {
    expect(units(new Asset(1.005, "HIVE"))).toBe(1005n);
    expect(units("1.0006 HIVE")).toBe(1001n);
    expect(units("-1.500 HIVE")).toBe(-1500n);
  });
});
