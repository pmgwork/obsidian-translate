import { beforeEach, describe, expect, it } from "vitest";
import { getLocale, resolveLocale, setLocale, t } from "../src/i18n";

describe("i18n", () => {
  beforeEach(() => setLocale("en"));

  it.each([
    ["en", "en"],
    ["en-GB", "en"],
    ["ja", "ja"],
    ["ja-JP", "ja"],
    ["ko_KR", "ko"],
    ["zh", "zh-CN"],
    ["zh-CN", "zh-CN"],
    ["zh-Hans", "zh-CN"],
    ["zh-TW", "zh-TW"],
    ["zh-HK", "zh-TW"],
    ["zh-Hant", "zh-TW"],
    ["fr", "en"]
  ] as const)("resolves %s to %s", (input, expected) => {
    expect(resolveLocale(input)).toBe(expected);
  });

  it("uses the selected locale and interpolates variables", () => {
    setLocale("ja-JP");
    expect(getLocale()).toBe("ja");
    expect(t("cacheUsage", { entries: 3, size: "12 KiB" })).toBe("3件、12 KiB");
  });

  it("provides translated language names", () => {
    setLocale("ko");
    expect(t("languageJapanese")).toBe("일본어");
    expect(t("languageKorean")).toBe("한국어");
  });

  it("provides a locale-specific generic dictionary placeholder", () => {
    setLocale("ja");
    expect(t("conversionDictionaryPlaceholder")).toContain('"原語": "優先する訳語"');
    expect(t("conversionDictionaryPlaceholder")).not.toContain("affordance");
  });
});
