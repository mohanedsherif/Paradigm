# Design Tokens

Paradigm uses semantic CSS variables in `app/frontend/styles.css` so the interface remains consistent in light mode, dark mode, English/LTR, and Arabic/RTL.

## Rules

- Use a semantic token rather than a literal color in component styles.
- Update both light and dark values when introducing a token.
- Use logical CSS properties for directional layout.
- Keep role accents separate from core semantic colors: Studio uses turquoise/cyan, while Studio Admin may use warm amber where appropriate.

## Core tokens

| Purpose | Token |
| --- | --- |
| Page background | `--bg`, `--bg-soft` |
| Cards and elevated surfaces | `--surface`, `--surface-strong`, `--surface-muted`, `--surface-hover` |
| Borders | `--border`, `--border-strong` |
| Copy | `--text`, `--muted`, `--muted-strong` |
| Primary action | `--primary`, `--primary-deep`, `--primary-soft` |
| Status | `--success`, `--warning`, `--danger`, `--status-draft-*`, `--status-upcoming-*` |
| Elevation | `--shadow-md`, `--shadow-lg`, `--shadow-xl` |

## Theme behavior

The document receives `data-theme="dark"` or `data-theme="light"`. A `SYSTEM` preference resolves live against `prefers-color-scheme`; it is not a third palette. Theme and language choices are saved to authenticated user preferences, while pre-login choices are local and non-sensitive.

`--status-draft-*` is reserved for work that has not yet started, while `--status-upcoming-*` identifies scheduled future work. Both tokens have light and dark values.
