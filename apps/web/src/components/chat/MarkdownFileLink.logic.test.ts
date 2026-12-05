import { describe, expect, it } from "vite-plus/test";

import { isSystemBrowserHtmlFile } from "./MarkdownFileLink.logic";

describe("isSystemBrowserHtmlFile", () => {
  it("accepts HTML files with literal hash and question marks in the path", () => {
    expect(isSystemBrowserHtmlFile("/tmp/report.html")).toBe(true);
    expect(isSystemBrowserHtmlFile("docs/Index.HTM")).toBe(true);
    expect(isSystemBrowserHtmlFile("/tmp/Q#4/report.html")).toBe(true);
    expect(isSystemBrowserHtmlFile("/tmp/draft?final.htm")).toBe(true);
  });

  it("rejects PDFs and other files", () => {
    expect(isSystemBrowserHtmlFile("/tmp/report.pdf")).toBe(false);
    expect(isSystemBrowserHtmlFile("/tmp/report.html#notes.txt")).toBe(false);
    expect(isSystemBrowserHtmlFile("/tmp/report.html?notes.txt")).toBe(false);
    expect(isSystemBrowserHtmlFile("/tmp/report.html.md")).toBe(false);
    expect(isSystemBrowserHtmlFile("/tmp/html")).toBe(false);
  });
});
