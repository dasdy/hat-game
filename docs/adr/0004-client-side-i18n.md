# Client-side UI internationalization (English and Ukrainian)

All player-facing UI text is translated on the client. The server emits stable error
**codes** (not localized prose); the React app maps them to strings in locale catalogs.

Initial supported locales are **English (`en`)** and **Ukrainian (`uk`)**. The product
title is localized per locale ("Hat" / "Шляпа"). Locale preference is detected from
`localStorage` (`hat.locale`), then `navigator.language`, then falls back to English.

## Consequences

- Translation keys for domain terms align with `CONTEXT.md` (Game, Entry, Hat, Round, etc.)
  so future UI slices stay consistent across languages.
- Adding a locale means new JSON catalogs under `web/src/locales/`; both `en` and `uk`
  should be updated in the same change when new UI ships.
- Server protocol messages remain language-neutral codes the client translates.
- No server-side i18n or `Accept-Language` negotiation — acceptable while the frontend
  is the only user-facing surface and catalogs are small.
