# mjp Phase 1 research and design plan

[日本語](../ja/PLAN.md)

Researched: 2026-10-06

Initial target: macOS Apple Silicon. Implementation began after this plan.

On 2026-10-08, the project was renamed from `mdq` to `mjp` (Markdown. Just Preview.) because an existing Homebrew formula already used the `mdq` command. The CLI, packages, and app identifier were renamed together; the GitHub repository was renamed to `mjp` as well, and the history was kept. The design and measurement assumptions below were not changed by the rename. This document also records subsequent implementation decisions where noted.

## 1. Requirements and completion criteria

`mjp <file>` opens one Markdown file and returns the shell prompt without waiting for the GUI. Depending on the search state, `Esc` cancels an open search, clears confirmed search marks, or closes the preview. Phase 1 has no editor or file management features.

| Area | Phase 1 requirement |
| --- | --- |
| CLI | Accept relative and absolute paths, then return the prompt while the GUI remains open. For multiple file arguments, a nonexistent or unreadable file, or a directory, print a clear reason to standard error and exit nonzero before opening a window. Attempt to read non-Markdown extensions as text. Report invalid UTF-8 clearly. |
| Display | Render CommonMark and GFM headings, paragraphs, emphasis, strikethrough, links, quotes, lists, task lists, tables, inline code, fenced code, and horizontal rules. Allow scrolling through long documents and wide tables or code. |
| Code | Highlight fenced code in common languages. Render unknown languages as escaped plain text. |
| Appearance | Follow the OS light/dark setting by default, or fix it through the theme configuration. Prioritize readable content width, line spacing, heading hierarchy, code, and tables. Do not add a toolbar, sidebar, tabs, or settings UI. |
| Reload | Detect saves and redraw automatically. Show a small in-window error if the file is deleted or cannot be read, then recover when it returns. Preserve scroll position if practical. |
| Close | `Esc` cancels open search; with search closed it clears visible search marks, or closes the current window if marks are hidden. `q` outside the search input, macOS `Cmd+W`, and the normal window close action close the current window directly. Exit when no windows or unfinished open requests remain; macOS `Cmd+Q` quits the whole process. Consider `Ctrl+W` when Windows/Linux support is implemented. |
| Performance | Measure startup time. Set a formal threshold after initial measurements on the target machine, and prioritize performance improvements over added features. |

The exclusions in [PROJECT.md](PROJECT.md), sections 6, 7, 12, and 14, still apply except for the subsequent features described below. Mermaid diagrams are now supported; KaTeX, multiple CLI file arguments, and automated distribution remain later-stage work. Finder requests now support separate previews for multiple files as described below. One-shot standard input is now supported as described below. Images were not part of the initial minimum display requirements. Local raster images are now supported for Markdown reading sessions, as described below; remote images and raw HTML remain outside the scope.

A later UX decision added a small set of Vim-style keys so reading and closing can stay keyboard-only. It does not introduce editing modes or mode management.

## 2. Official specifications and technology choices

### Tauri 2

- Tauri 2 combines a Rust application with the OS WebView. A macOS `.app` stores its executable under `Contents/MacOS`, while the documented CLI installation copies the standalone executable to `~/.local/bin`. During development, test the generated executable directly. Sources: [Tauri architecture](https://v2.tauri.app/concept/architecture/), [macOS application bundle](https://v2.tauri.app/distribute/macos-application-bundle/).
- The Tauri CLI plugin accepts positional arguments, but a single path can be handled by Rust `std::env::args_os` without another plugin or JS argument handling. `OsString` also preserves OS paths that are not UTF-8. Decide whether `--help` and `--version` belong in this minimal CLI during implementation. Source: [CLI plugin](https://v2.tauri.app/plugin/cli/).
- The configured window can use `create: false` and be created from Rust only after validating the file. This prevents an empty window on a CLI error. Source: [Tauri configuration](https://v2.tauri.app/reference/config/).
- Use events to notify the frontend of changes and a narrow command to fetch document content. Keep file reading in Rust. Source: [calling Rust from the frontend](https://v2.tauri.app/develop/calling-rust/).
- Declare app commands in the build manifest and grant each `preview-*` window the four commands it uses. The `perf` feature additionally selects the measurement command and its capability from a separate subdirectory. Normal builds exclude that capability and remove the generated measurement permission left by an earlier feature build, so switching build modes in one checkout is repeatable. The Rust opener wrapper remains the only link-opening interface exposed to the frontend.
- Debug navigation uses the origin from `build.devUrl`, so changing the development server address requires no matching Rust edit. That allowance is compiled only with debug assertions; packaged-page navigation is unchanged.
- Restrict WebView permissions through capabilities. CSP is not active unless configured. Do not give the frontend general filesystem or shell plugin access. Sources: [capabilities](https://v2.tauri.app/security/capabilities/), [CSP](https://v2.tauri.app/security/csp/).

### Markdown renderer candidates

| Candidate | Benefit | Concern | Initial decision |
| --- | --- | --- | --- |
| [Marked](https://github.com/markedjs/marked) | GFM is enabled by default; task lists and tables are easy to cover with one renderer. | Its HTML output is not sanitized, so a separate sanitizer is required. | Initial candidate for broad GFM coverage and simplicity. |
| [markdown-it](https://github.com/markdown-it/markdown-it) | Fast, CommonMark-compliant, can disable HTML, and handles tables and strikethrough. | GFM task lists need another plugin. | Initial fallback if Marked had performance or compatibility problems. |
| [remark-parse + remark-gfm](https://github.com/remarkjs/remark-gfm) | Explicit GFM support and strong AST extensibility. | Requires several packages and processing stages to produce HTML. | More machinery than this viewer needs. |

Marked was the first candidate used in implementation. Large-document parsing proved too slow, so the current app uses `markdown-it` with a task-list plugin. The measurements and reason for this change are in [PERFORMANCE.md](PERFORMANCE.md). The original Marked assessment used [Marked options](https://marked.js.org/using_advanced) and its [README](https://github.com/markedjs/marked).

### Syntax highlighter candidates

| Candidate | Benefit | Concern | Initial decision |
| --- | --- | --- | --- |
| [highlight.js](https://github.com/highlightjs/highlight.js) | Its core and only needed languages can be imported; processing is synchronous. | Registering every language increases bundle size. | Preferred. Start with JS/TS, JSON, Python, Rust, Shell, HTML/CSS, then measure. |
| [Shiki](https://shiki.style/guide/install) | Grammar and theme quality close to VS Code. | Theme, language, and WASM loading may slow first display. | Defer until a substantial quality difference justifies it. |
| [Prism](https://github.com/PrismJS/prism) | Can be configured lightly. | Requires separate language and style management. | Compare only if highlight.js needs replacing. |

Highlight only languages explicitly named on code fences; do not auto-detect. Render unknown languages as safely escaped text. Bundle light and dark highlight colors locally, without a CDN.

Highlighted code uses a separate DOMPurify configuration that preserves text and spans with highlight classes, including nested scopes and embedded languages. Keeping this transformation in a small function with a replaceable highlighter lets tests check both normal formatting and the allowed output structure independently. DOM tests use jsdom only during development; the application continues to use the WebView DOM.

Render Markdown only up to 128 KiB of UTF-8 input. Check this before parsing; larger documents, up to the existing 10 MiB file limit, display their complete source as plain text with a notice. A byte limit keeps the decision inexpensive and independent of Markdown structure. The selected target is an initial render within two seconds on the measured Mac for the three input families in [PERFORMANCE.md](PERFORMANCE.md); this is a measured target, not a guarantee for every document or device. Status updates remain independent of whether the text changed, so read errors and watcher warnings take precedence over the plain-text notice. Keep the existing IPC snapshot format during this change.

### Mermaid diagrams

Recognize a fence only when its first info word is exactly `mermaid`, including `mermaid title`. Other spellings and indented code retain their normal code presentation. Display escaped source first, without highlighting or a copy button, then replace it with one sanitized root SVG after drawing succeeds. Keep the source and add a note when drawing or module loading fails; show only the first error line as literal text and continue with the remaining diagrams.

Load the Mermaid adapter dynamically only when a formatted document has an eligible diagram. Reuse the renderer-loading promise after success and retry after a loading failure. Each preview renderer owns one queue across document replacements: check the generation before loading, again after loading, and after drawing. Keep initialization and drawing together until completion so another generation cannot change Mermaid's shared configuration mid-draw. Replacement and page exit invalidate queued work and ignore old results; late document reads cannot restart a disposed preview. An offscreen, visibility-hidden container permits layout measurements and is removed in `finally`, including when initialization or drawing fails.

Keep Mermaid pinned exactly to 12.3.0. The owner first chose the preceding 12.2.0 to avoid a just-published release, then adopted 12.3.0 on 2026-11-18, about two weeks after its 2026-11-03 release. An exact pin keeps the limits below tied to a reviewed version; review them again with each Mermaid update. Initialize with `startOnLoad: false`, `securityLevel: "strict"`, and `suppressErrorRendering: true`, retaining the default secure configuration keys. Select `dark` or `default` from the WebView's effective `prefers-color-scheme` when each drawing starts. Document theme directives remain effective. Already drawn diagrams do not change when appearance changes; changed Markdown draws them again. Do not cache rendered SVG initially: a future cache must account for theme, configuration, and unique SVG IDs and their references.

The first 20 Mermaid occurrences per formatted document are eligible for drawing, an owner-selected limit to revisit after measurement. Count failed and oversized occurrences toward those first 20. Before loading or drawing, retain source with an explanatory note for later occurrences or sources longer than 50,000 UTF-16 code units, including the parser's trailing newline. This source limit follows Mermaid 12.3.0's default `maxTextSize`, unchanged from 12.2.0; Mermaid otherwise replaces excessive text with a different diagram. Diagram-specific exceptions, such as flowchart's default `maxEdges=500`, use the normal failure path. There is no application-wide edge-count limit, and these limits do not guarantee drawing time.

Use a dedicated DOMPurify profile for SVG, SVG filters, and HTML labels. Preserve `foreignObject` with its HTML integration point so labels survive; remove anchors, images, scripts, event attributes, frames, objects, forms, and their specified controls. Keep `<style>` and `style` attributes for Mermaid's colors and geometry. Mermaid scopes its theme CSS under the generated SVG ID. Allow inline styles only in CSP's `style-src`; leave the remaining directives unchanged. Disabling HTML labels was rejected because some diagram content requires them. Moving SVG styles into CSSOM while retaining the previous CSP was rejected because it adds transformation complexity and requires native CSP verification.

Exclude the entire diagram subtree, including pending source and failure notes, from document search. After each SVG replacement or added note, including limit notes, notify search to reposition its marks and badge in the existing shared animation frame without changing the query, matches, or current match. Explicit notification covers movement within the article's `min-height` where ResizeObserver does not fire. Diagram source has no copy button. DOM tests cover injected drawing and loading APIs, lifecycle transitions, output structure, source limits, and search positioning. Real diagram layout, native appearance, CSP behavior, and rendering cost still require browser and WKWebView verification.

### Copying fenced code

Mark fence tokens through the existing Markdown renderer and add native buttons with DOM APIs after sanitization and highlighting. This distinguishes fences without a language from indented code while retaining the parser's normal escaping. Keep controls outside `pre` and `code`, at the top right in a narrow column beside the horizontally scrollable code. Sharing a row preserves the original top padding; reserving the control column keeps long lines readable even while scrolling. Icons and tooltips convey the result without adding a feedback row. Create the SVG icons with DOM APIs from embedded GitHub Octicons path data, matching GitHub's copy control without adding an icon dependency; [THIRD_PARTY.md](THIRD_PARTY.md) records its MIT notice. Exclude the controls from text selection so copying document text does not pick up tooltip or status text. Copy `code.textContent` without trimming; this preserves displayed whitespace and the parser's normalized line endings. Leave out control characters other than tab and line feed, and other default-ignorable characters, so the clipboard holds what the reader saw; the result names the omission. Keep joiners, variation selectors, and bidirectional formatting, because emoji, scripts such as Persian and Indic, ideographic variants, and right-to-left text display differently without them. Because embedding, override, and isolate controls can make the displayed order differ from the copied order, a code block containing them gets a short note above it instead of a rewritten copy, following how code hosts and editors label such text. Showing the note at display time reaches readers who select text by hand as well as those who use the button. Inline code and the large-file plain-text view keep their existing presentation.

Pass a text-writing function through the preview bridge and invoke `navigator.clipboard.writeText` directly during button activation. This uses the WebView API without another runtime dependency or clipboard-read permission; report unavailable APIs and rejected writes as failures. On 2026-10-21, a separate macOS WKWebView harness loaded the production frontend at `tauri://localhost` with a stubbed Tauri document bridge. Native click, Enter, and Space events each copied the expected text to the system clipboard, including a tab, Japanese characters, symbols, and trailing newlines. Light appearance at 800 px and dark appearance at 360 px were visually checked with the earlier stroke icons; the Octicons icons and GitHub tooltip colors have not yet been checked in that harness. This verifies the frontend and WebView path, not the complete packaged Tauri app or VoiceOver announcements.

Use a stable, numbered accessible button name and a visually hidden polite live region for each block's progress and result. Use a borderless icon button with a visible keyboard focus outline. Show the tooltip to its left after a 200 ms hover delay, and immediately on keyboard focus or during a copy attempt. Hide it immediately when hover and focus end, including after a failure, so no tooltip stays over the code; the error icon remains until the next attempt and the live region announces the failure. Tooltip colors follow GitHub's Primer emphasis tokens for light and dark appearance. On success, show a green checkmark for two seconds before restoring the copy icon. A new attempt cancels the previous reset timer, and document replacement or page exit clears all timers and pending UI updates. Ignore repeat activation while a write is pending using `aria-disabled` rather than disabling focus. File-error messages remain independent. DOM tests inject the writer to cover copying, failure, retry, and replacement without using the system clipboard.

### Local images

Keep image syntax in Markdown while leaving raw HTML disabled. The parser emits inert placeholders, and the frontend inserts image elements only after `get_image` returns raster bytes through Tauri's binary response. This avoids exposing a general file-serving protocol and does not put document-provided URLs into image sources. PNG, JPEG, GIF, and WebP signatures select the image MIME type; decoding stays in the WebView. Failed reads or decoding retain alt text.

The image scope is the nearest ancestor containing a `.git` marker, or the Markdown file's containing directory when there is no marker. This lets translated documents share repository images through parent-relative paths without making arbitrary absolute paths available. On Unix, retain an open scope directory and walk normalized relative components with `openat` and `O_NOFOLLOW`; directory components must be directories, and the opened leaf must be a regular file. Symlinks are not accepted, including ones inside the scope. Other platforms need an equivalent scoped-open implementation before local images are enabled.

Read each image with the existing 10 MiB file-size ceiling, including a bounded read for files that grow. Fetch images sequentially after text rendering, reuse Blob URLs for repeated sources, and revoke them on document replacement or page exit. Ignore old results after replacement. Allow at most 64 image occurrences and 32 MiB of distinct encoded image bytes per rendering; stop fetching new sources when the aggregate limit is reached. These are transfer and retention limits, not a bound on image decoding time or expanded pixel memory. Image-only saves are not watched in this first implementation; closing and reopening the preview or changing the Markdown text reloads images. Images do not load in the large-document plain-text mode.

### Search within the displayed document

Document search (Issue #34) covers the rendered text of one preview in either Markdown or plain-text mode. Its controls follow the existing Vim-style reading keys: open a transient panel with `⌘F` or `/`, confirm with Enter in its input, then navigate with `n`/`N`. Confirmation hides the panel so the document remains the main reading surface. Reading shortcuts do not run in the input, and Enter/Esc remain with the input method during IME composition. Regular expressions, whole-word matching, replacement, history, cross-file search, and backward search with `?` are outside this feature. The [search guide](SEARCH.md) describes the controls.

Draw all matches and the current match as colored overlay boxes in a sibling container, preserving document nodes, syntax highlighting, copy buttons, and link actions. CSS Custom Highlight backgrounds were rejected because WebKit can leave bands at their repaint edges and paint uneven heights across lines; text color and underlines were rejected after native review found them hard to locate. The overlay display needs neither CSS.highlights registration nor a Selection fallback. Collect text segments at block boundaries, list items, table cells, explicit `br` breaks, and excluded subtrees; matches can cross inline nodes within a segment but never these boundaries. Outside `pre`, collapse runs of U+0020, tab, LF, and CR across text nodes to one space and trim segment edges; retain NBSP and U+3000. Inside `pre`, preserve whitespace and newlines. Map a collapsed space to the complete original whitespace run, including both endpoints across nodes, so the Range covers whichever part the layout displays. Keep contiguous text runs instead of a per-character table, particularly for a 10 MiB plain-text node. Exclude code actions, direction notes, and the search panel from collected text.

Fold U+FF01–FF5E to ASCII first, then lowercase each UTF-16 unit only when its lowercase form is one unit. Leave surrogates and length-expanding lowercase forms such as U+0130 unchanged. This equates `Ａ`, `ａ`, `A`, and `a` without changing DOM offsets. Do not use NFKC, which introduces broader compatibility substitutions and can change length, or equate hiragana and katakana, which would broaden the promised case-and-width matching to distinct text.

Exclude the local-image placeholder subtree (`[data-mjp-image]`) and its alt text, whether loading succeeds or fails, because asynchronous image replacement must not change search results. Remote images and references beyond the image-count cap remain ordinary text from the renderer and are searchable.

Keep at most **1000 nonoverlapping matches** and their Ranges in document order. Only finding the 1001st match sets the truncated flag: exactly 1000 displays `3/1000`, more displays `3/1000+`, and navigation wraps within the stored results. An open panel displays the count, including `0/0` for zero results; confirmed search displays a line-end badge such as `[3/1000+]`, hidden when no matches remain. The cap bounds retained match positions and Range creation, not collection or the full scan needed for no-match and sparse-match queries.

The 1000-match cap was selected from Node v24.22.1 and jsdom 30.1.3 measurements on macOS arm64 on 2026-11-01. The inputs were ASCII fixtures of 10 MiB plain text and 128 KiB Markdown, with no matches, ten matches, and repeated `a` text queried with `a`. The Markdown includes headings, emphasis, links, lists, tables, and code, producing 505 segments and 125,695 dense matches. Each condition used two warmups and seven timed trials with a fresh attached DOM clone, excluding rendering and preparation from the timer. Median Range creation times for dense matches were:

| Input | 1000 Ranges | 10000 Ranges | 100000 Ranges |
| --- | ---: | ---: | ---: |
| 10 MiB plain text | 2.12 ms | 12.97 ms | 110.51 ms |
| 128 KiB Markdown | 2.41 ms | 13.93 ms | 109.42 ms |

Keeping 1000 matches leaves more time for box placement and painting. Collection and folding took about 6.7–6.9 ms for plain text and 17.0–18.6 ms for Markdown; no-match and ten-match scans took at most about 0.3 ms. Cache segments and folded strings until the document nodes change, so collection is not repeated on every input. These are jsdom timings, excluding box placement, layout, and painting; they do not establish WKWebView interaction latency or a startup threshold.

#### Search state and navigation

Keep panel visibility separate from mark visibility. Save `origin = { scrollY, query, index, shown }` only on a closed-to-open transition; refocusing an open panel does not replace it. On opening or changing the query, select the first match whose Range top in document coordinates is at or after `origin.scrollY` plus the upper occlusion from the status banner and panel, accounting for horizontal overlap. Wrap to the first match if none remains. Opening selects without requesting scroll; typing reveals the chosen match. This keeps incremental search anchored to the reader's original position even after search scrolling, and reopening an existing query selects from the new origin before an unedited Enter.

Enter, including Shift+Enter, finishes queued search work and confirms the current match without advancing it: close the panel, retain marks, reveal the match if needed, clear the origin, and focus the document with `preventScroll`. A nonempty query with zero matches stays editable as `0/0` and retains the origin for cancellation; an empty query closes the panel with marks hidden. `commit()` returns `"committed"`, `"empty"`, or `"closed"` respectively, so the preview clears its open intent only when the panel actually closes.

Cancellation with Esc first cancels queued search work, restores the origin query, and rebuilds results against the current document without treating the restoration as a new query change. Restore the origin index if it remains in range, otherwise the first match (or no index for zero matches), then restore mark visibility and the saved scroll position, close the panel, return focus, and clear the origin. This also handles document replacement while editing, repeated `⌘F`, and a declined zero-result confirmation. With the panel closed, Esc hides visible marks and the badge while retaining the query and index; the next Esc closes the window. If marks were already hidden, Esc closes immediately. `q` outside the input and `⌘W` close directly regardless of mark visibility.

For `n`/`N`, first refresh results against the current document. If the current match is fully vertically visible and unobscured, step forward/backward with wraparound. Otherwise `n` chooses the first match whose top is at or below the visible area's upper edge; `N` chooses the last match whose bottom is at or above its lower edge. Wrap to the first/last match if none qualifies. This resumes searching from where the reader has scrolled. Restore marks and the badge without reopening the panel. A document replacement retains an in-range index and otherwise returns to the first match, without requesting search scrolling. Track segment freshness separately from result freshness and absorb queued input into a replacement refresh; unchanged text and older revisions do not invalidate results.

Load the search module dynamically on first use; its UI creation and document collection stay off the startup path, and the build emits a separate search chunk. Share one loading/initialization promise and apply the latest open/close intent. Coalesce input searches with `requestAnimationFrame`. Reveal matches using Range geometry, accounting for the status banner, panel, and horizontal code/table scrollers. Center the match vertically when it is outside the middle half of the visible reading area, obscured, or off-screen; a match within that middle half needs no scroll. Centering near-edge matches, not only off-screen ones, keeps the surrounding lines readable when a match lands on the last visible line, while the middle-half band avoids jumping between nearby matches. Page exit cancels work and removes marks; late loading success or failure must not update a disposed search.

The document has `tabIndex=-1` to receive reading shortcuts after confirmation or cancellation. Limit outline suppression to `#document:focus`: this reading surface is not a Tab destination, while buttons and links keep their focus indicators. WebKit's focus-ring appearance is a GUI verification item under the TDD exception.

#### Match overlays

Create an aria-hidden `search-marks` container before the document, with pointer events and text selection disabled. For each match, create one box per nonzero `Range.getClientRects()` rectangle, using page coordinates (`scrollX`/`scrollY` added); window scrolling moves the boxes with the text without recalculation. Clip each rectangle against every enclosing horizontal scroller's visible rectangle, including code blocks and tables, and omit fully clipped rectangles. Reuse box elements and attach them with one DocumentFragment update after reading geometry, without changing the document's class, style, content, or structure.

Use `#ffed99` for other matches and `#ffb347` for the current match, with current boxes above the others. In light appearance, multiply-blend the overlay group with the underlying text so current boxes replace overlapping ordinary boxes before blending; in dark appearance use normal blending with the same colors at alpha 0.35 and 0.55, specified directly in the media query. Geometry updates and current-match changes share the badge's animation frame, including while the input panel is open. Clearing search or emptying results removes the boxes and cancels pending placement; cancellation restores the previous mark visibility, and disposal removes the container and releases its box pool.

#### Line-end count badge

Create `span.search-count` as a sibling of the document, using `createElement` and `textContent`, and position it absolutely in document coordinates so it scrolls with the text. Show `[index+1/count]`, including `[3/1000+]` for truncation, with `aria-live="polite"`. Use smaller, muted text and a background that follows light/dark appearance; make it unselectable and transparent to pointer input. Hide it while the panel is open, marks are hidden, no matches remain, or the search is disposed.

Use the match Range's last rectangle as the reference line. In `pre`, measure a text Range from the match end to just before the next LF, or the segment end if none remains, using the segment mapping across text nodes; take the last rectangle's right edge. Outside `pre`, measure from the match end to its segment end and take the greatest right edge among rectangles overlapping the reference line vertically. Fall back to the match's right edge if the tail has no rectangles. Avoid whole-block rectangles, which may describe boxes wider than the text, and whole-`pre` measurements that scale with the entire document. Put the badge 8 px after the line end, aligned to the line top; if it will not fit, overlay it right-aligned inside the document edge. Use the visible inner right edge of horizontal code/table scrollers as an additional boundary.

Keep placement separate from searching and coalesce box and badge updates into one shared `requestAnimationFrame` per frame, using the latest match geometry. Request placement on confirmation, navigation, cancellation restoring visible marks, visible-result replacement, window resize, `ResizeObserver` changes to the document or status banner, and captured document `scroll`, `load`, and `error` events. Image load/error events are needed because a matching line can move while the document's `min-height: 100vh` keeps its observed size unchanged. Apply queued placement only with marks shown and the search still active; additionally require the panel to be closed for the badge. Page exit cancels placement and disconnects the observer and listeners.

#### Line-end calculation measurements

Line-end calculation was measured on 2026-11-01 on Apple M1 Max, macOS arm64, Node v24.22.1, and jsdom 30.1.3 with 10 MiB of ASCII plain text. The inputs used repeated 80-byte and 4096-byte lines (including LF), plus a single 10 MiB line without LF, with a three-character match near the beginning, middle, or end of the document. Timing excluded segment collection and badge placement; `getClientRects()` returned fixed values because jsdom performs no layout. After 20 warmups per condition, nine batches of 100 calls were timed, forcing GC before each batch outside the timer. The table gives the median batch time divided by 100, in ms per call.

| Line size within 10 MiB | Beginning | Middle | End |
| --- | ---: | ---: | ---: |
| 80 B including LF | 0.00366 ms | 0.00192 ms | 0.00199 ms |
| 4096 B including LF | 0.00248 ms | 0.00231 ms | 0.00234 ms |
| One 10 MiB line, no LF | 0.26324 ms | 0.12879 ms | 0.00230 ms |

For the repeated-line inputs, each measurement Range covers only the 76 or 4092 characters after the match, independent of its position in the 10 MiB document. A single unbroken line requires scanning its remaining length. Median pre-GC heap growth per batch divided by 100 was about 2.0–2.3 KiB per call, including temporary allocations. These jsdom results cover JavaScript line scanning, Range construction, and processing fixed rectangles; WKWebView layout, painting, and interaction latency still require native measurement.

#### Native verification

The overlay display does not inspect `CSS.highlights` or `Highlight` and never sets a search Selection. Preserve the user's document selection across focus changes, and leave `⌘C` to the WebView's normal input/document copying behavior.

DOM tests use controlled promises, frames, Selection, observers, image events, and rectangles to cover box positions, clipping, zero-size exclusion, element reuse, current-match distinction, clearing, and recalculation, together with the existing search state and key contracts. Native checks are still required for color visibility and blending in both themes, absence of residual marks, perceived speed with 1000 matches, multiline and horizontally clipped matches, badge placement in narrow windows, `⌘F` menu handling, IME Enter/Esc, overlay occlusion, cancellation scroll restoration, immediate reading shortcuts after focus returns, document focus-ring suppression, selection preservation and native `⌘C`, and 10 MiB interaction latency. A `VITE_MJP_PERF` `first_render` startup comparison also remains unmeasured; jsdom and a separate search chunk do not establish native startup latency.

### Alternative architecture

SwiftUI plus WKWebView might yield an even smaller macOS-only design, but would require revisiting the Windows/Linux plan. The first choice is Tauri 2, Vanilla TypeScript, and Vite. React adds little for a view with only document, error, and theme state. Vite is needed for builds, not at runtime; installed users should not need Node.js or a development server. If Tauri/WebView startup dominates, measure it before changing frontend frameworks.

## 3. Minimal architecture

```text
terminal: mjp README.md
  └─ Rust CLI: validate arguments → resolve path → validate UTF-8 → spawn GUI → return
       ├─ GUI process: create its initial Tauri window only after validation
       ├─ watch the parent directory
       └─ read command + change event
            └─ Vanilla TypeScript: Markdown parser → sanitize HTML → update DOM
                 ├─ highlight.js (selected languages)
                 └─ CSS: follow OS appearance
```

- On macOS release builds, the CLI starts the same executable as a detached GUI child using the validated absolute path, then exits. The GUI remains while it has windows or unfinished open requests. `tauri dev` stays in the foreground to keep the development server running. There is no daemon, localhost server, sidecar, or single-instance plugin. Two invocations create independent previews. Design and test Windows/Linux startup separately during porting.
- On initial load, each WebView subscribes to its own change events before fetching the text. If an event overlaps a read, reread once to avoid missing a save. Events request a reread rather than carrying the entire document.
- Keep Tauri command and event wiring in `main.ts`, and pass those operations to the preview controller. This lets DOM tests exercise the same loading, rendering, keyboard, and link handlers as the app without starting a native window. Only the latest requested read may update content or its error banner, including when earlier requests finish later.
- Frontend `Esc` handling cancels open search, clears confirmed marks, or requests closing the current window according to search state. Direct window-close shortcuts use the same small frontend close handler. The native window close path uses the same per-window cleanup and idle-exit condition; check for orphaned processes on macOS.
- Use a window about 800 px wide for each document, with a CSS limit on content width. Adapt to narrower screens. Begin with the standard title bar; do not build a custom one before measuring startup and interaction.
- Plain and modifier clicks keep opening supported links in the default application. Auxiliary link clicks and drops have no preview action. DOM drop handlers cover the entire window, including margins. Keep Tauri's native drag-drop handling enabled as before; this setting controls native event handling rather than declaring whether the application accepts drops.

### Startup configuration and theme (Issue #37, slice 1)

Read TOML from the fixed `$HOME/.config/mjp/config.toml` path once in `session::run`, before creating any GUI window. CLI parents, help, version, and rejected inputs do not read it. Require an absolute, nonempty `HOME`; otherwise silently use defaults. Deliberately ignore `XDG_CONFIG_HOME` rather than follow the XDG configuration specification so terminal and Finder entry points can use the same location. A caller that changes `HOME` selects a different location. Retain settings and warnings as immutable application state: document, stdin, Welcome, and Failures windows all use `create_preview`, and later windows keep the process's startup settings. Runtime rereading and a CLI `--theme` option remain outside this slice.

Share the regular-file, nonblocking, bounded UTF-8 reader with Markdown while retaining its 10 MiB ceiling and diagnostics. Configuration has a separate 64 KiB ceiling. Missing files use defaults silently; on NotFound, inspect only the leaf with `symlink_metadata` to report a dangling `config.toml` link when observed. Do not inspect parent links or promise detection across concurrent replacements. Follow links to regular files. Other read failures use defaults and one warning.

Use `toml::de::DeTable::parse` without `preserve_order` to keep unknown top-level warnings in lexical key order and leave nested unknown tables uninterpreted. Invalid TOML, including duplicate keys, discards all settings and reports one single-line issue with a Unicode-aware line and column derived from its byte span. An invalid theme alone falls back to system; valid fields still apply beside unknown keys. The direct parse-only TOML dependency reuses the locked version without changing other versions.

Map `system` to the native builder's `theme(None)` and fixed `light` / `dark` to the corresponding Tauri theme. On macOS tao applies appearance process-wide, matching the common settings for all windows. Keep the existing CSS. Native checks are still required for WKWebView body, syntax colors, scrollbars, OS appearance changes, and Finder startup; automated mapping tests do not establish those behaviors.

Keep raw warnings in document state and derive the snapshot's optional display string once per snapshot. Add live-reload warnings before configuration warnings so the reason reload is unavailable remains visible. Strip controls, show at most three entries separated by ` / `, and report the remaining original count as `(+N more)`. Bound each entry at 200 Unicode characters including `…` when truncated; the owner verified this display limit on the target Mac on 2026-11-06. Each addition advances revision; errors take display precedence without erasing warnings. Determine `first_render` from `lastText === null` before drawing and capture the stage in the frame callback, because startup warnings can advance revision before any text is rendered.

Configuration startup cost and old-versus-new-process settings behavior remain unmeasured on the target machine.

### Initial window dimensions (Issue #37, slice 2)

Recognize optional `window.width` and `window.height` as positive `u32` values, from 1 through 4294967295, without an additional application limit. Require a TOML integer whose original spelling is nonempty ASCII digits only. Slice the original input with the value's own `Spanned` range: `DeInteger::as_str()` normalizes separators and prefixes, while a dotted key's parent-table span can refer to the key rather than its value. This keeps normal, inline, and dotted tables consistent, including Unicode comments and CRLF. Invalid dimensions fall back independently; valid theme and other dimensions survive. A non-table `window` reports one issue and uses default window settings. Invalid TOML still discards all settings. Traverse window children at the window's lexical position among top-level keys, reporting unknown children once without interpreting nested values. Window placement is extended in slice 3 below; other unsupported keys remain warnings.

Derive every preview's `WindowConfig` through a pure `window_config` function. Clone the common template, change its label and only explicitly specified dimensions, and set `prevent_overflow` to `Some(PreventOverflowConfig::Enable(true))` when either dimension is explicit, otherwise `None`. Without an explicit position, keep all other fields, including centering, native drag-drop handling, and deferred creation. Passing overflow prevention through `WindowConfig` makes this choice testable without a native builder branch. Preserve the current centered 800×600 default when neither dimension is valid and no position is configured. Convert with `f64::from(u32)` exactly. Sizes describe the inner content in logical pixels (macOS points), passed through `inner_size(LogicalSize)` to tao's `initWithContentRect`.

Use Tauri's initial overflow prevention rather than add a separate screen-fitting policy. With no configured position, it uses the primary display's work area (`NSScreen.visibleFrame`). On macOS, fitting and centering compare content dimensions without adding the title bar; the complete outer frame is therefore not guaranteed to fit. Manual resizing and moving displays do not refit the window. Accepted configuration values can differ from the actual OS-constrained size. Native checks remain pending for width-only, height-only, both dimensions, no settings, oversize values (including work-area height and `u32::MAX`), title-bar accessibility, Finder and later windows, all preview kinds, and old-versus-new-process behavior. Primary-display selection with multiple displays and Retina versus non-Retina sizing also remain unchecked.

### Initial window position (Issue #37, slice 3)

Recognize only the case-sensitive `window.position = "top-right"`; invalid values use centered placement with one warning. Optional `margin_x` and `margin_y` use the dimensions' original ASCII-digit spelling rule, with a lower bound of zero and an upper bound of `u32::MAX`. Each omitted or invalid margin uses 16 logical pixels (macOS points). Valid margins without a position are retained silently and do not affect placement. Preserve independent valid fields, lexical warning order, and whole-settings fallback for invalid TOML.

For each opted-in window, obtain the primary display's current work area and convert both its physical origin and size using that display's own scale factor. Do not invert coordinates or adjust for the menu bar separately. Keep this I/O outside registry locks. Both a missing monitor and a monitor-query error silently retain centered placement and configured dimensions. Use the content dimensions expected after Tauri's existing overflow prevention only when it is enabled; otherwise use the unchanged template size. Pass explicit coordinates through `window_config` and turn centering off so Tauri does not overwrite them.

Compute offsets within the work area before adding its origin, avoiding cancellation between fractional absolute coordinates when counting positions. For work-area size W×H and content size w×h, use `sx = max(0, W - w)` and `sy = max(0, H - h)`, then `ox = clamp(sx - margin_x, 0, sx)` and `oy = clamp(margin_y, 0, sy)`. Margins yield to fitting, and oversized dimensions constrain only their own axis. The fixed step is 24 points; `N = 1 + floor(min(ox, sy - oy) / 24)` and `k = slot mod N` give position `(L + ox - k*24, T + oy + k*24)`. Do not add an epsilon at boundaries. Coordinates describe the outer top-left corner; title-bar height is unavailable before construction and is excluded from the bottom-edge calculation, retaining slice 2's outer-frame limitation.

Reserve the lowest unused slot for every registry entry under the same lock as its label, including centered windows and builds in progress. Keep the slot in `Entry` so existing build-failure rollback and `Destroyed` removal release it without a second state store. Iteration order cannot change the chosen slot. Watcher startup, monitor queries, and building happen after unlocking. A close request alone does not release a slot. Welcome holds slot 0 until destruction after a successful document build, so that document uses slot 1; Failures shares the same allocation. Duplicate opens focus the existing window without allocating. Moving windows does not change slots, and separate processes do not coordinate. Reuse the smallest free slot, but allow positions to overlap after wrapping.

Native checks remain pending for primary-display top-right placement and zero-margin title-bar accessibility, cascading and smallest-slot reuse after closing, wraparound, Finder and Welcome, oversized configured dimensions, selection of the primary display while another is active, zero and maximum margins, and the appearance of 16-point margins and a 24-point step. Mixed-scale displays and left/right Dock placement are also unchecked. Pure tests cover the calculation and registry contracts; they do not establish native window behavior.

### Always-on-top windows (Issue #37, slice 4)

Recognize `window.always_on_top` as a boolean with a default of `false`. Accept only `DeValue::Boolean`, without inspecting the original spelling or coercing strings or numbers. Other TOML value types use `false` and one field-specific warning, preserving valid independent settings. Handle the key inside the existing window traversal so its warning retains the window's lexical position among top-level keys and lexical order among window children. Normal, inline, and dotted tables have the same interpretation. Invalid TOML, including duplicate keys, still discards all settings.

Always assign `config.always_on_top = window.always_on_top` in the pure `window_config` function, overriding either template value. This keeps omitted, false, and invalid settings consistent with ordinary window behavior and the warning's `using false` fallback. Document, stdin, Welcome, and Failures windows share this path and the process's immutable startup settings, including windows opened later. Preserve the existing dimensions, overflow prevention, positioning, centering, and template; leave `visible_on_all_workspaces` unchanged. No runtime toggle is included.

The intended scope is above ordinary windows in a normal desktop Space. On macOS the current tao implementation uses the floating window level. This does not promise visibility in another Space or above fullscreen apps, priority over windows at the same or a higher level, or a fixed stacking order among mjp windows. Opening order and cascade slots do not determine stacking order. Do not add all-Spaces behavior or fullscreen collection flags in this slice; the owner will decide on fullscreen behavior after native verification. See the [configuration guide](CONFIGURATION.md#always-on-top-configuration) for configuration and limitations.

Native checks remain pending for staying above ordinary apps, keyboard input reaching the active app and clicking mjp to interact, document and Welcome windows, multiple-window overlap and reordering, retaining the level after another preview closes, false or absent settings, Welcome replacement, stdin and later documents, and combining dimensions with top-right placement and cascading. Visibility above fullscreen apps in another Space must be recorded. Also record whether mjp retains its level after entering and leaving fullscreen: tao may reset the level on entry without restoring it on exit. Any observed limitation is for the owner's follow-up decision, without a workaround in this slice. Automated configuration tests do not establish these native behaviors.

### One-shot standard input

Accept `command | mjp` and `mjp < file` without requiring an input flag. An explicit file takes precedence, `mjp -` explicitly selects stdin, and `mjp -- -` selects a file named `-`. With no arguments at a terminal, show help; explicit stdin at a terminal reports an error rather than waiting for interactive input. Read to EOF with the existing 10 MiB ceiling, checking at most one extra byte, and validate UTF-8 before starting a GUI. Preserve whitespace and allow an empty document. The existing 128 KiB rendering threshold still applies.

Represent the document path as optional so standard input shares the existing snapshot and rendering pipeline without inventing a watched file. Use `stdin` as its title and leave its image scope unavailable. Custom titles remain follow-up work; do not infer filesystem access from the caller's working directory.

An explicit image base directory for standard input (for example `--base-dir`) is deferred, not planned. When the Markdown exists as a file, `mjp <file>` already resolves its images and adds live reload. Output from `git show` would pair an old document with current working-tree images, and remote or generated text rarely has local images to show. Alt text keeps the content readable without the images. The option would add CLI rules and a new filesystem read path to standard input for little gain. Reconsider it only for a concrete workflow that needs local images in piped text.

Live previews of editor buffers (Issue #14 stages 3 and 4: Neovim integration and live updates, including the `--stream` proposal) will not be adopted. `mjp <file>` already refreshes after every save, and editor autosave keeps the preview close to the current edits. Live previews would require document framing, update throttling, disconnect handling, process lifetime management, and editor-specific integration code merely to show changes before saving. Keeping file-based reload fits the lightweight, editor-independent direction in [PROJECT.md](PROJECT.md), which excludes Neovim extensions. Reconsider this only for a concrete workflow that needs to preview continuous updates to a document that does not exist as a file.

In macOS release builds, transfer the validated text through an anonymous pipe to the detached GUI child. The child reads and validates its input before initializing the window. Close the pipe after writing so EOF completes the document; return after the handoff without waiting for the window to close. Stop and reap the child if writing fails. This keeps document text out of command arguments, environment variables, and temporary files. File-based startup keeps its existing path handoff, and development builds continue in the foreground. No additional dependencies or frontend IPC commands are needed.

### Documents belong to windows

Every preview has a process-unique `preview-<n>` label and a registry entry containing its document and image scope. Commands resolve the caller's injected WebView label, and reload subscriptions receive only that window's events. A shared template and `preview-*` capabilities keep CLI previews on the same path as OS-opened windows without accepting a frontend-selected document. Window creation and render performance marks carry the injected label; process startup marks remain separate.


Registry entries own stoppable watcher handles, while workers retain only their document. Removal happens on `Destroyed`, after a close can no longer be cancelled. A failed window build rolls back the entry and watcher. The registry lock is released before stopping or joining a worker. Stopping wakes event/debounce waits and serializes with refresh publication so closed previews cannot receive later updates. Labels are never reused during a process lifetime.

Closing one window leaves the others running. Natural exit requires both an empty registry and no unfinished open requests; explicit Quit exits the whole process. Exiting after the last preview is mjp's lightweight reading-session choice, unlike document apps that remain alive with no windows.


### Open-request policy

Treat the request origin separately from the process startup mode: initial CLI failures go to the terminal, while OS-open failures use one guidance window per event, including in a CLI child. Validate local file URLs and reject queries, fragments, and unconvertible paths. Process the first ten inputs of each event and report excess inputs together with read failures; ten is an event-level UX policy, not a total-window limit. Limit guidance to ten details and report the omitted count. Escape line breaks and controls visibly and choose a code fence longer than any backtick run so each path and reason remains literal. Display each entry on two lines: the path, then an indented reason. Keep file-load failures typed with separate path and reason fields until presentation; CLI errors still format them as `path: reason`. This avoids repeating a path in guidance and lets a reason start at the left even when its path is long.

Canonical paths identify open documents and in-flight reservations. An open document is focused; an in-flight duplicate shares the existing load. Failed loads or window builds release reservations and never become open documents, so correcting the file and requesting it again retries naturally. Initial failures have no watcher; live-reload failures of successfully opened files continue to use the existing recoverable banner.

Accepted requests remain pending while queued before Ready, while loading, and until their windows or guidance have been created. Draining the queue does not complete a request. The startup Welcome decision also prevents premature natural exit. Welcome has an explicit kind and is replaced only after a document window is successfully created, never when a read merely starts or fails.


### Finder startup and process lifetime

LaunchServices supplies `MJP_APP=1` through the bundle's merged `Info.plist`. It is a startup hint, not an authority boundary. A GUI child takes priority, followed by explicit CLI arguments, then the no-argument app hint, then the existing terminal-help or stdin behavior. Detached CLI children remove the app hint. The bundle declares `.md` and `.markdown` as a Viewer of `net.daringfireball.markdown` with Alternate rank and does not export that type.

The app builds Tauri before running its event callback. Before Ready it only queues OS requests; workers canonicalize and read files, and the main thread reserves paths, registers results, creates windows, and decides when to exit. No registry/request lock spans I/O, a window operation, a main-thread dispatch, an await, or a watcher join. With no queued files, app startup shows Welcome; Reopen with no visible windows shows Welcome again while the process is still alive. Cmd+W and the close button close one window, while the native Cmd+Q/Quit action exits the process even during a load.

A LaunchServices app instance opens separate windows for documents, matching macOS file-open delivery without a dispatcher and child processes. Ordinary LaunchServices launches are expected to deliver to an existing instance; directly running the executable inside the bundle as a CLI can create multiple instances. A CLI child therefore also handles OS open events by adding windows. CLI invocations remain independent and do not forward to an app or introduce a resident coordinator. Replacing the current document was rejected because opening another file should not discard a preview being read.

Install the Finder bundle in `/Applications` and keep the standalone CLI in `~/.local/bin`. Documenting these separate entry points makes the expected LaunchServices delivery clear without depending on a bundled CLI process being the sole app instance. Setting a default app is an explicit Finder choice for each extension; declaring Alternate rank makes mjp available as a viewer without claiming ownership of the Markdown type. The English and Japanese README describe the same installation, retry, and close behavior.

## 4. File watching

The first choice is Rust [notify](https://docs.rs/notify/latest/notify/) with `recommended_watcher`. Watch the parent directory nonrecursively, not the file itself, and handle events involving the target filename. Editors differ in whether they overwrite, delete and recreate, or replace from a temporary file. Instead of interpreting each event type strictly, reread the target after a short debounce (initially 100–200 ms) and coalesce duplicates.

Retry briefly after a transient read failure. If it persists, retain the last valid content and display an error; clear the error when the file recovers. First preserve the absolute scroll offset, clamping it to the new maximum if the document shrinks. Release watch resources on exit. The `notify` documentation notes that events may fail on network filesystems, so the first release only guarantees local files; consider polling later if needed.

Follow the selected path across saves rather than pinning a file identity. This preserves both editor saves that rename a temporary file over the original and deletion followed by recreation. File type and size checks continue to use the opened handle, keeping validation and reading on the same object. This choice matches a live preview of an editable local file.

Use a 140 ms quiet period after relevant file events, with a 700 ms total debounce limit. Unrelated sibling events do not restart the quiet period. The limit allows up to five quiet periods before attempting a reread, keeping continuous saves visible while retaining the existing brief retries for incomplete writes.

Tauri's [filesystem plugin](https://v2.tauri.app/plugin/file-system/) also has a watch API, but using it would require frontend file-access scope and permissions. Keeping reads and watching in Rust preserves a smaller security boundary.

## 5. Security and link policy

1. Treat input Markdown as untrusted. Sanitize the renderer's output with [DOMPurify](https://github.com/cure53/DOMPurify), limiting HTML to needed tags and attributes before inserting it into the DOM. Exclude scripts, event attributes, forms, iframes, SVG/MathML, inline styles, and dangerous URLs from the Markdown body. Raw HTML is not a Phase 1 feature. The implementation now uses `markdown-it` with raw HTML disabled. Mermaid-generated SVG is inserted afterward through the dedicated diagram sanitizer described above, preserving its styles and HTML labels separately from the Markdown body policy.
2. Add a CSP that allows bundled scripts and styles plus Tauri IPC while blocking remote scripts, frames, objects, and form submissions. Use `img-src blob:` for image bytes returned by the scoped Rust command; remote, data, and file URLs remain unavailable to image elements. Check exact hashes, nonces, and IPC sources produced by Tauri when implementing the policy.
3. Never navigate the app WebView when a document link is clicked. Validate only `https:`, `http:`, and `mailto:`, then pass them to the OS default app. Do not open `javascript:`, `data:`, `file:`, or relative links in Phase 1. If using Tauri's [opener plugin](https://v2.tauri.app/plugin/opener/), recheck URLs in a narrow Rust command rather than granting unrestricted frontend access. Deny other normal navigation and new-window requests.
4. Do not add general filesystem, shell, or HTTP permissions, an external CDN, or a broad asset protocol exposing files to the WebView. Limit inputs to 10 MiB; reject larger files before opening a document window (CLI error or OS-request guidance) and retain the last content with an error during reload. Reject nonregular files such as FIFOs. On Unix, open with `O_NONBLOCK` and inspect the opened handle to avoid blocking. Verify that links and images in Markdown cannot read arbitrary local files.

## 6. Directory layout

The application layout below is a simplified overview; some components are split into additional files.

Keep detailed English documents in `docs/en/` and their Japanese counterparts in `docs/ja/` so language versions are grouped consistently and the repository root stays concise. English remains canonical. Keep the English README at the root as the entry point, alongside `AGENTS.md`, `CLAUDE.md`, and `LICENSE`.

```text
<repository>/
├── README.md
├── AGENTS.md
├── CLAUDE.md
├── LICENSE
├── docs/
│   ├── en/              # PROJECT.md, PLAN.md, PERFORMANCE.md, RELEASING.md, THIRD_PARTY.md
│   └── ja/              # README.md and Japanese counterparts
├── package.json
├── index.html
├── vite.config.ts
├── src/
│   ├── main.ts          # load, reload, and close events
│   ├── render.ts        # renderer, DOMPurify, highlight.js
│   └── style.css        # content, light/dark, scrolling
├── src-tauri/
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   ├── capabilities/default.json
│   └── src/
│       ├── main.rs       # CLI entry point
│       └── lib.rs        # Tauri startup, reads, watching, links
└── tests/               # CLI and security fixtures if needed
```

Split files according to actual complexity. Avoid a UI framework, state-management library, and router.

## 7. Phase 1 implementation order and verification

1. **End-to-end startup:** Create the minimal Tauri 2 + Vanilla TypeScript path from Rust argument validation through a single window displaying plain text, then let the CLI exit. Check absolute and relative paths, zero or multiple arguments, missing or unreadable files, and exit codes. Try both the generated binary and the executable inside the `.app`.
2. **Rendering:** Add a Markdown parser, DOMPurify, and only needed highlight.js languages. Use one fixture with the syntax listed in PROJECT.md. Check unknown languages, long content, and horizontal scrolling of tables and code. The current parser is `markdown-it`.
3. **Appearance and controls:** Check light/dark switching, the standard title bar, scrolling, and process exit after `Esc`, `Cmd+W`, and window close on the target Mac.
4. **Live reload:** Add parent-directory watching and debounce; try ordinary save, atomic save, deletion and recreation, and rapid consecutive saves. Preserve scroll position if feasible.
5. **Security and performance:** Try inputs with `<script>`, event attributes, `javascript:` links, and dangerous image URLs. Confirm there is no arbitrary script execution, external WebView navigation, or arbitrary local file read. On one machine, repeatedly measure clean and successive command-to-render times, memory use, and JS bundle size. Record the values and improve only the slow paths.

### Phase 1 completion criteria

Automated checks cover real local file notifications through document refresh in Rust, and change subscriptions through DOM updates in the frontend. These checks share the application's processing functions. The Tauri event transport, OS link opening, native window lifecycle, and WKWebView behavior still require macOS integration checks; passing the separate suites does not establish that full path.

- `mjp README.md` returns the prompt quickly while the preview remains useful for a short reading session.
- The requested Markdown/GFM syntax and common code languages are readable.
- Saves reload automatically; deletion, replacement, and recovery do not break the window.
- CLI errors are clear, nonzero, and do not open a window.
- Malicious Markdown cannot execute arbitrary JavaScript, navigate to an external page in the WebView, or read arbitrary local files.
- Startup measurements and remaining limitations are recorded for the next phase.

## 8. Release build paths

The `build:release` entry point applies Rust source-path remapping to the application and its dependencies. It derives the home, Cargo, Rustup, and checkout prefixes at build time and uses stable `/build/` destinations, keeping source locations useful without tying shared executables to one developer's directory layout. Cargo's encoded compiler flags preserve spaces in paths and existing environment-supplied flags. Development commands keep their normal source paths.

## 9. Source distribution

The first public distribution contains source only under the MIT License. Use SemVer and bump versions only for releases: before 1.0, new features or behavior changes increment the minor version, and bug fixes alone increment the patch version. Start at 0.2.0 so CLI version output distinguishes the installed 0.1.0 build from configuration support and later additions, including Mermaid.

Keep the six release version values in the five tracked npm, Cargo, and Tauri files equal, as listed in [RELEASING.md](RELEASING.md). Check them in `tests/versioning.test.mjs` through `npm test` so separately maintained manifests and lockfiles cannot silently drift. Derive CLI `--version` and `-V` output from Cargo's package version and test their exact output. Keep change history only in GitHub Releases, without a CHANGELOG.md, to avoid maintaining duplicate release descriptions. After the version-bump PR is merged, the repository owner creates an annotated `vX.Y.Z` tag on the merged `main` commit and a source-only GitHub Release after owner approval. Release descriptions summarize PRs merged since the previous release in English; no binaries are attached.

Handle help and version before document loading, and use `--` to preserve access to file names that look like options. The user-local CLI installation copies the self-contained executable, avoiding a system-wide installer for this first step. The app declares macOS 11.0 as its deployment minimum for Apple Silicon; this is not a claim of testing on every older macOS release.

Dependencies retain their original terms. Binary release notices, Developer ID signing, notarization, and automated publishing are deferred until binary distribution is planned. Source publication keeps the existing Git history; changing repository visibility remains a separate owner action.

## 10. Dependency maintenance and CI

Check Cargo, npm, and GitHub Actions monthly with Dependabot, and review and merge every update manually after CI succeeds. Combine minor and patch updates into one PR per ecosystem: weekly PRs for each dependency took more upkeep than the easier per-dependency review was worth, and adjacent `package.json` lines made them conflict with each other. Keep major updates in separate PRs because they are the most likely to need code changes or manual app checks. Security updates do not wait for the monthly schedule and are not grouped. Cap open version-update PRs at five per ecosystem. Groups do not span ecosystems, so a Tauri minor update still needs its npm and Cargo changes combined by hand.

Use one macOS 15 Apple Silicon CI job for the current target. Keep the platform selection at the job level and Rust working directories explicit so later OS jobs can reuse the checks without claiming Windows/Linux support today. Set up Rust before npm tests because the release-tooling test compiles a small Rust fixture. Pin the CI Rust toolchain to 1.99.0 to keep Clippy diagnostics stable until deliberately upgraded. The declared `rust-version` (1.92) is the lowest version Tauri requires; Cargo's resolver will not select a dependency newer than the declared version supports, so raise the declaration when an update needs it rather than resolving with `--ignore-rust-version`, which would leave a declaration the lock no longer satisfies. CI does not build with the declared minimum. Read Node's supported range from `package.json` to avoid duplicating it. Build frontend assets before Cargo checks because Tauri consumes them. Keep dependency downloads cached and rebuild artifacts to avoid retaining stale application outputs. GitHub-provided actions use full commit SHAs and the workflow needs only read access, allowing ordinary and Dependabot PRs to use the same checks without secrets. See [RELEASING.md](RELEASING.md) for the maintenance procedure and owner-side settings.

Test the CSP directives and sources, application configuration keys, and capability file set, keys, windows, and permissions against the reviewed values so changes to WebView access require an explicit test update. Exact key sets also cover alternate key spellings; reject additional Tauri configuration files so platform overrides cannot change the reviewed configuration. These tests cover repository configuration files; extra configuration supplied at build time through `TAURI_CONFIG` or CLI `--config` is outside their scope. Generated ACL files require a Cargo build, so CI checks them after the Rust tests, switches to `perf` with `cargo check`, checks that mode, then switches back and checks normal output again. This verifies both feature selection and removal of generated measurement permissions in one checkout. Keep the feature-switching checks in CI because they change the checkout's generated files; local verification checks normal output after the Rust tests.

Skip the Rust checks in pull requests that change none of their inputs. Clippy and the Rust tests take about two thirds of a run, and most pull requests do not touch Rust. Unlike caching compiled artifacts, skipping cannot leave stale output behind. Decide per step inside the job, because a workflow-level path filter would leave the required check pending. Run everything on pushes to `main`, and whenever the comparison fails, so that a skipped pull request is still checked after merging. The cost is that a problem between the new frontend assets and the Rust build surfaces only then; if that proves troublesome, remove the condition. Extend the path list when Rust starts reading files outside `src-tauri`.

## 11. Open questions from the initial plan

- Check `mjp` for naming conflicts across GitHub, Homebrew, crates.io, npm, PyPI, web search, and trademarks before distribution. The rename alone does not establish availability in any registry.
- macOS Apple Silicon is the Phase 1 test target, though Windows/Linux influence the design. The [Tauri CLI plugin](https://v2.tauri.app/plugin/cli/) notes a Windows GUI executable limitation for console output; verify CLI errors and `Ctrl+W` on Windows during porting. Production Windows builds use `http://tauri.localhost`, so also check whether the current `on_navigation` policy, which only accepts `tauri:` in release builds, blocks the initial page.
- Relative file links and remote images remain deferred. Local raster images use the scoped reader described above.
