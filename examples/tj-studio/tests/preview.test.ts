import { describe, expect, it } from "vitest";
import { buildPreview } from "../src/routes/app";

describe("project preview builder", () => {
  it("returns null without an index.html", () => {
    expect(
      buildPreview([{ path: "styles.css", content: "body{}" }])
    ).toBeNull();
  });

  it("inlines local stylesheets and scripts", () => {
    const html = [
      "<!doctype html>",
      "<html><head>",
      '<link rel="stylesheet" href="styles.css">',
      "</head><body>",
      "<h1>Hi</h1>",
      '<script src="./app.js"></script>',
      "</body></html>"
    ].join("\n");
    const preview = buildPreview([
      { path: "index.html", content: html },
      { path: "styles.css", content: "h1{color:cyan}" },
      { path: "app.js", content: "document.title = 'preview';" }
    ]);
    expect(preview).toContain("<style>");
    expect(preview).toContain("h1{color:cyan}");
    expect(preview).toContain("document.title = 'preview';");
    expect(preview).not.toContain("styles.css");
    expect(preview).not.toContain("app.js");
  });

  it("leaves remote assets untouched", () => {
    const preview = buildPreview([
      {
        path: "index.html",
        content:
          '<link rel="stylesheet" href="https://cdn.example/x.css"><h1>ok</h1>'
      }
    ]);
    expect(preview).toContain("https://cdn.example/x.css");
  });
});
