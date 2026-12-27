import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vite-plus/test";
import Prose from "./prose";

const html = (text: string) => renderToStaticMarkup(<Prose text={text} />);

it("drops raw HTML and comments", () => {
  const out = html("Hi <!-- secret --> there\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\nbye");
  expect(out).toContain("bye");
  expect(out).not.toMatch(/secret|script|<img|onerror/);
});

it("links only to the web, and never loads an image", () => {
  const out = html("[a](javascript:alert(1)) [b](../docs) [c](https://example.com) ![d](https://example.com/d.png)");
  expect(out.match(/href="[^"]*"/g)).toEqual(['href="https://example.com"', 'href="https://example.com/d.png"']);
  expect(out).not.toContain("<img");
});
