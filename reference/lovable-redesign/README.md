# Lovable redesign — extracted source of truth

Copied verbatim from the Lovable ZIP during Phase 1 so later phases do not need
the archive. **Reference only — nothing here is built or imported.**

- `architecture/` — navigation, page definition/projection, breadcrumb,
  register layout, provider route, and `source-transform.ts`, which is the
  line-by-line specification of every edit to the original Next.js source.
- `cloud/` — the new UI: loan application form + submission, change-password
  form, and the register toolkit / tools bar / row actions / client directory
  (the last four are unreferenced in the Lovable build; see the plan).
- `tools/` — `submodule-map.json` (the 101 dedicated pages),
  `original-navigation.json`, `route-map.json`, and the two generators.
- `register-styles.css` — the 62 appended lines; the rest of the Lovable
  stylesheet is identical to `app/globals.css`.
- `test/` — the Lovable vitest suite, to be ported to our projects.
- `docs/` — Lovable's own knowledge docs.

Omitted deliberately: `src/rsc/`, `src/shims/`, `src/routes/`, `vite.config.ts`,
`.env`, and the unchanged copies of `app/`, `components/`, `lib/`, `types/`.
