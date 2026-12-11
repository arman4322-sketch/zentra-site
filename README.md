# Zentra website

The website for Zentra, a design studio. Static files only: there is no build step.

| Path | What it is |
|---|---|
| `site/` | The pages, styles, script, fonts and images that are served |
| `site/live/` | Working builds of selected projects, served at `/live/<project>`. Each folder is self-contained: its libraries and fonts sit in `vendor/`, with sources and licences listed in `vendor/NOTICE.txt` |
| `vercel.json` | Hosting settings: clean URLs, response headers, redirects, the folder to serve |

Every push to `main` is deployed by Vercel.
