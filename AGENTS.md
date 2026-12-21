# Cosign extension: notes for contributors

Paths are repo-relative. This file lives in the standalone mirror only; it is gitignored so it stays out of the Store PR.

## How it talks to Cosign

- `src/lib/cosign-mcp.ts` is the only network layer. It speaks MCP over HTTP to `https://api.cosign.co/mcp`
  and signs in with OAuth PKCE and dynamic client registration. The authorize and token requests send
  `resource=https://api.cosign.co/mcp`.
- `callTool` opens one initialized session per command process and sends `client_type: "app"` with every call, so
  Cosign needs no `llm_model` or `reason_for_call`. It returns `structuredContent.data` (every tool answers
  `{ schemaVersion: "2.0.0", data }` or `{ schemaVersion, error }`); a tool error throws its message plus `retryAfter`.
- The tool catalog is Cosign's v2 (2026-11-03): no old names survive. Grouped tools take `request: { action, args }`
  (`read_company`, `read_conversations`, `search_companies`, `research_investors`, `find_lists`, `read_list`,
  `edit_list_entries`). Every tool in the MCP tool list advertises an `outputSchema`; read it before guessing a shape.
- The scope is `member:read member:write`. Write access is used for favorites and for accepting or archiving
  connection requests. Changing `SCOPE` forces a re-registration and one re-consent.
- Every request after `initialize` sends `mcp-protocol-version` set to the version the server negotiated. A refresh
  that runs in the background (`LaunchType.Background`, the menu bar) never opens a browser sign-in; it throws
  `SIGN_IN_REQUIRED` instead.
- `src/lib/api.ts` wraps the tools we call; `src/lib/types.ts` holds the parts of each output schema we use.
- Cosign changes this catalog without aliases or notice (2026-11-03, and again before 2026-12-20). Its public
  MCP config and OpenAPI files don't list the tools; only the authenticated MCP tool list does, and a client can hold a stale copy.
- Ids are `personIdentityId` and `organizationIdentityId`. Nominee ids and `organizationId` are retired. Sending an unknown
  or null reference to `read_person_profile` is an error: send one of `personIdentityId` or `profileUrl` (a URL or path).
- People: `handle` is the Cosign handle, not an X handle. Never build an x.com link from it.
- Companies: `read_company` refuses investment firms with `{ error }`; `fetchOrganization` then reads
  `research_investors` `firm_profile`. Both answer with page `sections` ("Details", "People", "Investors"), looked up by
  title in `src/components/entities.tsx`. Portfolios and investments are no longer available. Open roles come from `search_jobs` with `criteria.employerName`, because
  there is no company-id filter.

## Rate limits

Cosign has three account-wide budgets: semantic discovery (30/min, 200/hour, 600/day; topic search and job search),
other AI operations (3/min, 20/hour, 60/day) and list-moderation writes (30/min, 200/hour, 600/day). Name lookups
and ordinary favorite writes spend neither AI pool. Searches stay explicit (Enter) and pagination stays explicit
("Load More"). Funding follows its cursor to the end (50-page cap; a leftover cursor shows "Some older rounds aren’t shown").

## Favorites

Favorites live in two private Cosign lists, "Raycast Favorites: People" and "Raycast Favorites: Companies"
(`src/lib/favorites.ts`). The list ids are cached in LocalStorage. Adding names a plural kind
(`people`, `organizations`) and removing a singular one (`person`, `organization`); both take the identity id. Cosign
refuses investing firms in the companies list. `create_list` requires an `idempotencyKey`.
A cached list id is forgotten only when `read_list` answers null for it (the list was deleted on the web): `readList`
then looks the list up again, and a failed write checks once. A rate limit or a network error keeps it. Sign out (`src/sign-out.tsx`) clears the tokens, the list ids, recent searches and the cached Cosign results on disk, then redraws the menu bar; view settings stay.

## UI conventions

- Failure toasts come from `@chrismessina/raycast-kit` (`showError`, `failToast`), and cached loads use
  `onError: onErrorToast({ title })`. A message a person can't act on (Cosign's "Output validation error" or "Input validation error") is
  thrown as one short sentence with the raw text as `cause` (`serverFault()` in `src/lib/cosign-mcp.ts`); the
  kit copies the cause under Copy Error and never shows it in the toast. Error screens copy the same text through
  `clipboardText()` in `src/lib/errors.ts`.
- Two mounted `useCachedPromise` hooks on the same data don't re-render each other, so `useFavorites()` registers every
  copy and a favorite change refreshes them all.
- Each search command takes an optional `query` argument, which `SearchList`'s `initialQuery` runs once on open.
- `src/components/SearchList.tsx` drives all three search commands: Enter to search, the bar clears and results stay
  so typing filters them, and the selected row's profile loads after a 250 ms debounce.
- `useDetailPane(key)` in `src/components/view-actions.tsx` gives a list its sidebar setting, the "View" action
  section (Show/Hide Sidebar, Show/Hide Description) and `metadata()`, which drops the metadata in description mode.
  The description setting is one shared `useCachedState` key, so it applies in every list.
- `src/components/entities.tsx` holds person and company content, actions and the pushed profile views;
  `funding.tsx` and `jobs.tsx` hold Funding History and Open Roles. Sidebar content is a `Content` (`src/lib/meta.tsx`).
- `node --test test/*.test.mts` runs the pure helpers' tests. `test/` is tracked here but gitignored, so it stays out of
  the Store PR; a new file there needs `git add -f`.

## Inbox

- `src/inbox.tsx` lists conversations (`read_conversations` `inbox`) and pending connection requests
  (`browse_network`). Cosign exposes no tool to send or start a message, so replying opens the thread in the browser.
  Reading a thread (`read_conversations` `messages`) does not mark it read.
- A request has one `id`, which accept and archive both take. `browse_network` returns at most 10 per page.
  Accepting a `private_introduction` reveals the viewer's identity, so it has its own confirmation and is the only
  case that sends `confirmIdentityDisclosure: true`. Accept answers with the new chat's `{ threadId, url }`.
  After either, the requests are re-read; only Accept also re-reads conversations.
- `src/inbox-menu-bar.tsx` refreshes every 10 minutes with one conversation read plus up to five request-page reads, and never reads thread bodies. Its count is
  `unreadCount()` in `src/lib/inbox.ts`; message previews are cut with `truncate()` in `src/lib/format.ts`. A request row's subtitle is `requestSubtitle()` in `src/lib/inbox.ts`: the tagline up to its first " | " (the taglines seen so far are freeform text with hand-typed separators), else the first current role (`endDate` is "Present", or missing beside a `startDate`).
- Server text is untrusted. Links to Cosign go through `absolute()` (https on cosign.co only, else the home page). Everything from
  Cosign that goes into Markdown is escaped with `@chrismessina/raycast-markdown-kit`: `escapeMd()` for one-line text,
  the kit's `escapeMarkdown()` for bios and descriptions with line breaks, `link()` and `image()` for the rest. Message bodies and previews are written in Markdown on Cosign, so
  `quote()` keeps their formatting: it block-quotes every line (CR, LF and CRLF normalized) so a body cannot forge a
  sender line, and `withoutImages()` turns images into text so opening a thread never loads a remote picture. Job descriptions
  keep their Markdown the same way.
