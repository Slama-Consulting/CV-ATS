# Panel CV

**Résumé (FR).** Site statique qui confronte votre CV à une offre d'emploi. Vous obtenez un score de compatibilité avec l'offre (un avis, pas une garantie) et, avec votre propre clé Claude, un panel de relecteurs (filtre ATS, puis recruteur, manager, PDG, collègue et rival) puis une version réécrite du CV, éditable et exportable en PDF. Sans clé, une analyse partielle tourne entièrement dans le navigateur. Rien n'est stocké par le projet ; le CV ne quitte le navigateur que vers `api.anthropic.com`, avec votre clé, et seulement en mode complet. Licence : à choisir par le propriétaire. Contrôles manuels avant mise en ligne : voir la fin de ce fichier.

---

A static site that checks a CV against a job offer and tells you, as honestly as it can, where it would be rejected and why.

It gives a **compatibility score with the offer**. That is an opinion produced by local heuristics and, optionally, language models. It is not a guarantee of anything: no recruiter, no ATS and no hiring outcome is promised. The site never claims a perfect match and never ranks you against other candidates.

Based on /hiring-panel by Alex Chen (@nocodealex), MIT (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).

## What it does

Two features, in two tabs.

1. **Analyze** a CV against an offer. A small animated office shows the review as it happens (an ATS filter room, then the panel: a recruiter, a manager and a CEO, a colleague and a rival), then a results screen gives the score, the weakest passages with the reason, and the offer keywords the CV is missing. A Cancel button stops a running analysis (and its API calls) and brings you back to your inputs. In full mode the CV is rewritten (the writer asks you factual questions first, including whether you have the offer's missing skills), shown as a preview on the results screen, can be edited with a live preview, and is exported to PDF through the browser's print dialog.
2. **Reformat to a model.** Pick a built-in style or upload a model CV (PDF or image); the site rebuilds your CV with that layout, palette and section order. The built-in styles work without a key (your text is kept word for word; only the look and the section order change). Uploading your own model file, and rewriting the CV into the model's structure, need your own key. Two-column output is an approximation and carries an ATS warning.

### Two modes

| | Partial (no key) | Full (your own Claude key) |
| --- | --- | --- |
| Cost | Free | A few cents per analysis, estimate shown before launch |
| ATS checks (/30) | Yes, local | Yes, local |
| Keyword match with the offer (/30) | Yes, local, heuristic | Yes, local, heuristic |
| Panel of reviewers (/40) | No | Yes, calls the Claude API |
| Rewritten CV, editor, PDF | No | Yes |
| Reformat to a built-in model | Yes (look and section order only) | Yes |
| Reformat to an uploaded model file | No | Yes |
| Score shown | Partial score, labelled as such | Full score |

What runs locally, always: text extraction from PDF and DOCX (pdf.js, mammoth), the ATS checks, the keyword comparison, the scoring arithmetic, the invention guard, the whole interface. What leaves the browser, only in full mode and only to `api.anthropic.com`: the CV text, the offer text and the prompts.

## Privacy model

- The site is static files. There is no server of ours, no database, no analytics, no cookie.
- The project stores nothing. The CV and the offer live in memory and disappear when you close or reload the page.
- Your API key is kept in memory only. It is written to `localStorage` only if you tick "remember", and is removed when you untick it or empty the field.
- In full mode the CV leaves the browser to `api.anthropic.com`, with your own key, and nowhere else. Anthropic's own terms apply to that call.
- The job-offer link field is never fetched: paste the text of the offer.

## Quick start

Node.js `^22.22.2 || ^24.15.0 || >=26` (the `engines` field of `package.json`; `.nvmrc` pins 22). Vite 8 alone would build on 20.19+, but the tests need jsdom 30, which needs those versions; on an older Node, `npm ci` prints an `EBADENGINE` warning and the jsdom tests may misbehave. The GitHub Pages workflow uses Node 22.

```bash
npm ci          # install exact dependencies
npm run dev     # local dev server with hot reload
npm test        # unit and UI tests (Vitest, jsdom)
npm run build   # type-check, then build the static site into dist/
```

`npm run build` writes everything to `dist/`. Preview it with `npx vite preview`.

## Deployment

The output is plain static files in `dist/`; any static host works. The Content-Security-Policy ships as a `<meta>` tag inside `index.html`, so it travels with the files.

### Asset base path

`vite.config.ts` reads an optional `BASE_PATH` environment variable and defaults to `./` (relative URLs, which work on Netlify, at a domain root, or under any sub-path). Any other value is normalised to start and end with a slash (`my-repo`, `/my-repo` and `my-repo/` all become `/my-repo/`); a full URL only gets the trailing slash.

```bash
BASE_PATH=/my-repo/ npm run build    # absolute sub-path, e.g. a GitHub Pages project site
```

### GitHub Pages

The workflow [`.github/workflows/pages.yml`](.github/workflows/pages.yml) is in the repository but nothing has been pushed or deployed. To use it:

1. Push the repository to GitHub (branch `main`).
2. Settings > Pages > Build and deployment > Source: **GitHub Actions**.
3. The workflow runs `npm ci`, `npm test`, `npm run build` with `BASE_PATH=/<repo-name>/`, and publishes `dist/`.

For a user/organisation site or a custom domain, set `BASE_PATH: /` in the workflow.

On Windows, Git Bash rewrites a value such as `/my-repo/` into a Windows path (`C:/Program Files/Git/my-repo/`). Disable that conversion, or use PowerShell:

```bash
MSYS_NO_PATHCONV=1 BASE_PATH=/my-repo/ npm run build     # Git Bash
```

```powershell
$env:BASE_PATH = '/my-repo/'; npm run build              # PowerShell
```

### Netlify

Connect the repository (or drag the `dist/` folder into Netlify Drop). Build command `npm run build`, publish directory `dist`. No environment variable is needed; the default `./` base works.

## Known limits

- **The job-offer link cannot be read.** Browsers forbid fetching arbitrary job sites and the project has no server. Paste the offer text; a pasted link is refused with an explanation.
- **Keyword matching is heuristic.** It compares skills and terms from the offer with the CV through a built-in lexicon. It can miss synonyms and can flag terms that are not requirements. The missing-keyword chips are mostly skills from the lexicon, plus at most eight other terms (capitalised, written as a list item, or repeated); those extras can still include generic words.
- **A title-only offer gives a rough keyword score.** When only a job title is pasted (no offer text), especially without a key, the keyword part is computed on the few words of the title; it is capped and labelled as degraded, but it remains approximate.
- **No OCR.** A scanned PDF (an image of text) cannot be read; export a text-based PDF or paste the text.
- **The invention guard has documented blind spots.** After the rewrite, a local check compares the new CV with the original CV and your answers. It catches: digit-bearing values (numbers, percentages, amounts, dates, years, phone numbers) absent from both; employer names introduced after a cue word ("chez", "@", or a dash after a job title; "pour", "for", "à", "at" after a job title, where a name taken from the offer is tolerated); and skills, tools, certifications or degrees **that the offer asks for** (from the built-in skills lexicon) but that neither the CV nor your answers mention, which become `[À COMPLÉTER : X ?]` / `[TO COMPLETE: X?]`. It does **not** catch: degrees, certifications or skills that the offer does not mention, or that are missing from the lexicon; employers written without a cue word or as acronyms, and multi-word names starting with an article ("La Poste"); numbers that pass by set membership (a changed figure whose new value appears elsewhere in the CV); a percentage that reuses a known number (the "%" is not part of the comparison key). Always re-read the rewritten CV; passages to complete are marked `[À COMPLÉTER]` / `[TO COMPLETE]` and the export asks for confirmation while some remain.
- **Your answers to the writer's questions count as evidence.** A skill you name in an answer counts as support for the rewrite, unless it is denied. Each answer is cut into clauses (at `. , ; ! ?`, line breaks and "mais / but / however / sauf / except"). A clause with a negation (non, pas, jamais, aucun, ni, ne, n'…, rien, sans, no, not, never, none, nothing, without, lack, unfamiliar, inexperienced, …n't) supports nothing. A bare "Non" / "No" withdraws the clause just before it ("Kubernetes? Non.", "Kubernetes, no") unless that clause says "oui" / "yes", and silences the clauses after it until a "oui" / "yes" ("Non, mais Kubernetes me plaît" supports nothing). So "Je n'ai jamais utilisé Kubernetes", "I lack Kubernetes" and "Kubernetes: unfamiliar" support nothing, "Non pour Kubernetes, oui Power BI" and "Kubernetes : oui, Power BI : non" support only one skill each. This clause detection is heuristic (wordings like "débutant sur Kubernetes" count as support). Answer the skills question explicitly, with the skill name and yes or no: a "yes" lets the rewrite claim the skill.
- **The guard only knows the built-in skills lexicon.** The after score can still reward a tool or skill that is outside the lexicon and was added by the writer, and the guard can over-redact a legitimate rephrasing of something that is in the CV under another name (for example "Chef de projet" rewritten as "Gestion de projet"). Re-read the result.
- **Long CVs.** The rewrite budget grows with the CV length (up to 16 000 output tokens); if the reply is still cut off after one larger retry, the writer reports it ("CV too long") instead of returning a truncated CV.
- **Two-column PDF output is an approximation** of a model's layout.
- **ATS compatibility cannot be guaranteed.** The ATS checks look for common problems; real ATS products differ.
- **Model id and cost figures are estimates.** The model is `claude-haiku-4-5` (`MODEL` in `src/ai/client.ts`) and the euro figure uses fixed constants (`USD_IN_PER_MTOK`, `USD_OUT_PER_MTOK`, `EUR_PER_USD`). They must be re-checked before launch.
- Printing to PDF depends on the browser's print engine and its "background graphics" option.

## Security notes

- **CSP.** `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://api.anthropic.com; object-src 'none'; base-uri 'none'; form-action 'none'`. No inline or third-party script. `'unsafe-inline'` is for styles only (GSAP and the gauges set inline styles). The pdf.js worker is a same-origin file. In `npm run dev` only, a plugin adds `ws:` to `connect-src` for hot reload; the build ships the strict policy.
- **No markup from data.** No `innerHTML` (or similar) ever receives data: CV text, offer text and model output are inserted with `createElement` / `textContent` only and can never become markup. The only `innerHTML` uses are in the office scene (`src/scene`), with constant SVG markup written in the source. A test enforces the rule across `src/ui`. The Markdown preview is a small safe renderer, not an HTML parser.
- **API calls.** Each call has a timeout (90 s, more for long rewrites) and up to two automatic retries on overload, rate limit and connection errors (the SDK's policy); Cancel aborts the calls in flight. In the worst case (slow API, every call timing out and being retried) an analysis can wait several minutes before failing; the Cancel button on the running screen stops it at any time. The model tab (once its request is sent) and the key test button have no Cancel: they end only on success, error or timeout.
- **Untrusted text is delimited** in prompts and model output is parsed as JSON and shape-checked before use.
- **Key handling.** The key is never put in a URL, never logged, never sent anywhere except the Anthropic API client. Error messages shown to the user carry the error kind only, not server text.
- Because the call goes straight from the browser, the key is visible to anyone with access to the browser profile. Use a key with a spending limit and revoke it when done.

## Credits

Based on /hiring-panel by Alex Chen (@nocodealex), MIT (« basé sur /hiring-panel par Alex Chen (@nocodealex), MIT »). The credit is shown in the footer of the site in both languages. Third-party libraries and their licenses: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

To be chosen by the owner. No `LICENSE` file is included on purpose; until one is added, all rights are reserved by default.

## Manual checks before launch

Automated tests run in jsdom and cannot cover these. Do them once, on the built site (`npm run build && npx vite preview`).

- [ ] **Real key probe from a browser (CORS).** In a real browser, enter a real key and press the test button; confirm that a direct browser call to `api.anthropic.com` is accepted, and that a full analysis completes. This is the project's main technical risk.
- [ ] **Print to PDF in Chrome and in Firefox** from the editor and from the model tab: page breaks, margins, background colours, fonts.
- [ ] **Real PDF and DOCX upload**, by file picker and by drag-and-drop, with the strict CSP active (pdf.js worker loads, no console error).
- [ ] **A scanned PDF**: the "cannot be read, paste the text" message appears and nothing is sent anywhere.
- [ ] **Safari and Firefox visual pass of the office scene**: the `foreignObject` ticker and the SVG filters render, the camera moves, reduced-motion is respected.
- [ ] **Confirm the model id and pricing** (`MODEL = 'claude-haiku-4-5'` in `src/ai/client.ts`) against Anthropic's current model list, and the euro estimate constants (`USD_IN_PER_MTOK`, `USD_OUT_PER_MTOK`, `EUR_PER_USD`).
- [ ] **Read the GSAP standard license** (https://gsap.com/standard-license) for the intended use.
- [ ] **Choose a license** for the project.
