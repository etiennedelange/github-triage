// A description as its author laid it out. Loaded when first needed (inspector.tsx).

import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const isWeb = (url?: string) => /^(https?|mailto):/i.test(url ?? "");

const COMPONENTS: Components = {
  // The item's title is the h2 above these.
  h1: ({ children }) => <h3>{children}</h3>,
  h2: ({ children }) => <h3>{children}</h3>,
  h3: ({ children }) => <h4>{children}</h4>,
  h4: ({ children }) => <h5>{children}</h5>,
  h5: ({ children }) => <h6>{children}</h6>,
  // GitHub resolves relative links against the repo; here they'd lead into the app.
  a: ({ href, children }) =>
    isWeb(href) ? (
      <a href={href} target="_blank" rel="noreferrer">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  // Linked, not loaded: a private repo's images need GitHub's cookies, and others would see you look.
  img: ({ src, alt }) => {
    const words = `Image${alt ? `: ${alt}` : ""}`;
    return typeof src === "string" && isWeb(src) ? (
      <a href={src} target="_blank" rel="noreferrer">
        {words}
      </a>
    ) : (
      <span>{words}</span>
    );
  },
  // Focusable, so a keyboard can scroll it sideways.
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
  pre: ({ children }) => <pre tabIndex={0}>{children}</pre>,
};

const PLUGINS = [remarkGfm];

/** Raw HTML is dropped, never rendered. */
export default function Prose({ text }: { text: string }) {
  return (
    <div className="prose-body">
      <Markdown remarkPlugins={PLUGINS} components={COMPONENTS} skipHtml>
        {text}
      </Markdown>
    </div>
  );
}
