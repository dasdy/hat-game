# Client-side UI internationalization (English and Ukrainian)

All player-facing UI text is translated on the client. The server emits stable error
**codes** rather than localized prose, and the React app maps them to strings in locale
catalogs.

The initial locales are English (`en`) and Ukrainian (`uk`). The product title is localized
per locale, "Hat" or "Шляпа". The app reads the locale preference from `localStorage`
(`hat.locale`), then `navigator.languages` (falling back to `navigator.language`), then
English.

## Consequences

- Translation keys for domain terms align with `CONTEXT.md` (Game, Entry, Hat, Round, and
  the rest) so future UI slices stay consistent across languages.
- Adding a locale means new JSON catalogs under `web/src/locales/`. Update both `en` and
  `uk` in the same change when new UI ships.
- Server protocol messages stay language-neutral codes that the client translates.
- There is no server-side i18n and no `Accept-Language` negotiation. That is acceptable
  while the frontend is the only thing users see and the catalogs are small.
