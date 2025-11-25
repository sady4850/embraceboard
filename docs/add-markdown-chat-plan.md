# Plan: Add Markdown Rendering to Chat Panel

## Goal
Render assistant messages as safe Markdown in the chat panel (lists, links, code blocks, emphasis) while preserving streaming behavior and avoiding XSS.

## Constraints & Considerations
- Preserve streaming UX: partial tokens should render incrementally without flicker.
- Security: sanitize output; disallow arbitrary HTML. Links must open safely (`rel="noreferrer"`).
- Performance: avoid heavy bundles; lazy-load syntax highlighting if added.
- Consistency: align styles with existing chat typography; keep code blocks legible.
- Compatibility: feature-flag optional; graceful fallback to plain text.

## Implementation Steps
1) **Dependencies**
   - Add `react-markdown`, `remark-gfm`, and a sanitizer (`rehype-sanitize` with custom schema) to `excalidraw-app`.
   - Optional: `highlight.js` (or Prism) for fenced code blocks; defer/lazy-load to keep bundle small.

2) **Renderer Component**
   - Create a small `MarkdownMessage` component that:
     - Uses `react-markdown` + `remark-gfm` + `rehype-sanitize`.
     - Forces links to `target="_blank" rel="noreferrer"`.
     - Optionally maps code blocks to a syntax highlighter; inline code stays monospace.
     - Accepts `text` (string) and renders Markdown safely; supports streaming updates (rerenders on text change).

3) **Sanitization**
   - Start from `rehype-sanitize` default schema.
   - Allow only safe tags/attrs needed for GFM (p, em, strong, a[href], ul/ol/li, blockquote, code/pre, table tags).
   - Disallow raw HTML passthrough (`rehype-raw` off) unless explicitly sanitized.
   - Strip image tags by default, or allow only data-safe URLs if required (likely strip to avoid untrusted images).

4) **Wire Into Chat UI**
   - In `ChatMessageBubble` (and any other message viewers), replace plain text rendering with `MarkdownMessage` for assistant messages. Keep user messages as plain text.
   - Ensure streaming messages use the current buffer (no extra state churn).
   - Preserve existing loading/streaming indicators and layout.

5) **Styling**
   - Add lightweight styles for:
     - Paragraph spacing, lists indentation.
     - Blockquotes (border/italic).
     - Inline code and fenced code blocks (monospace, background, padding, horizontal scroll).
     - Tables (if GFM enabled) with minimal borders & responsive overflow.
   - Keep within current chat typography/colors; avoid large font shifts.

6) **Feature Flag (Optional)**
   - Add a flag (e.g., `VITE_LLM_CHAT_MARKDOWN=true`) to toggle Markdown rendering. Default: enabled.
   - Fallback to plain text when disabled.

7) **Testing / Verification**
   - Manual: send messages covering links, lists, inline code, fenced code, blockquotes, tables.
   - Streaming: confirm partial renders don’t flicker or break layout.
   - Security: verify links open safely; ensure raw HTML isn’t rendered.
   - Size/perf: check bundle impact; consider dynamic import for highlighter.

## Follow-Ups (Optional Enhancements)
- Add copy buttons for code blocks.
- Detect and syntax-highlight common languages.
- Allow opt-in image rendering for trusted content only.
