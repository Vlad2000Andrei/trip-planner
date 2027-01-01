import { describe, expect, it } from "vitest";
import indexHtml from "../../index.html?raw";

function parseIndexHead(): Document {
  return new DOMParser().parseFromString(indexHtml, "text/html");
}

describe("PWA index.html metadata", () => {
  it("declares viewport-fit=cover, manifest link, theme-color, and Apple/mobile PWA tags", () => {
    const doc = parseIndexHead();

    const viewport = doc.querySelector('meta[name="viewport"]');
    expect(viewport?.getAttribute("content")).toContain("viewport-fit=cover");

    const description = doc.querySelector('meta[name="description"]');
    expect(description?.getAttribute("content")?.trim().length).toBeGreaterThan(0);

    const themeColor = doc.querySelector('meta[name="theme-color"]');
    expect(themeColor?.getAttribute("content")).toBe("#0284c7");

    const manifest = doc.querySelector('link[rel="manifest"]');
    expect(manifest?.getAttribute("href")).toBe("/manifest.webmanifest");

    const icon = doc.querySelector('link[rel="icon"][type="image/png"]');
    expect(icon?.getAttribute("sizes")).toBe("192x192");
    expect(icon?.getAttribute("href")).toBe("/icons/icon-192.png");

    const appleIcon = doc.querySelector('link[rel="apple-touch-icon"]');
    expect(appleIcon?.getAttribute("sizes")).toBe("180x180");
    expect(appleIcon?.getAttribute("href")).toBe("/icons/apple-touch-icon.png");

    expect(doc.querySelector('meta[name="apple-mobile-web-app-capable"]')?.getAttribute("content")).toBe("yes");
    expect(doc.querySelector('meta[name="mobile-web-app-capable"]')?.getAttribute("content")).toBe("yes");
    expect(doc.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.getAttribute("content")).toBe("default");
    expect(doc.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute("content")).toBe("Trips");
  });
});
