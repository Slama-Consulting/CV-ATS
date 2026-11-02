# Panel CV

**Résumé (FR).** Site statique qui confronte votre CV à une offre d'emploi. Vous obtenez un score de compatibilité avec l'offre (un avis, pas une garantie) et, avec votre propre clé Claude, un panel de relecteurs (filtre ATS, puis recruteur, manager, PDG, collègue et rival) puis une version réécrite du CV, éditable et exportable en PDF. Sans clé, une analyse partielle tourne entièrement dans le navigateur. Le projet n'a aucun serveur ; le CV ne quitte le navigateur que vers `api.anthropic.com`, avec votre clé, et seulement en mode complet. Un troisième onglet, « Trouver des missions », cherche des missions à partir du CV : postes proposés, recherche sur les sites (liens à ouvrir et résultats à coller, ou lecture automatique de Free-Work par un moteur local facultatif que vous lancez vous-même), offres notées par des règles locales, puis un CV adapté et une lettre par offre choisie. Rien n'est jamais envoyé à un employeur ou à un site d'offres. Le moteur local n'a pas encore été essayé en direct sur Free-Work, et l'appel direct à l'API Claude depuis un navigateur avec une vraie clé n'a pas encore été testé : voir « Manual checks before launch ». Licence : à choisir par le propriétaire.

---

A static site that checks a CV against a job offer and tells you, as honestly as it can, where it would be rejected and why.

It gives a **compatibility score with the offer**. That is an opinion produced by local heuristics and, optionally, language models. It is not a guarantee of anything: no recruiter, no ATS and no hiring outcome is promised. The site never claims a perfect match and never ranks you against other candidates.

Based on /hiring-panel by Alex Chen (@nocodealex) and career-ops by Santiago Fernández de Valderrama, both MIT (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).

## What it does

Three features, in three tabs. The first two are described here; the third has its own section, [Find missions](#find-missions).

1. **Analyze** a CV against an offer. A small animated office shows the review as it happens (an ATS filter room, then the panel: a recruiter, a manager and a CEO, a colleague and a rival), then a results screen gives the score, the weakest passages with the reason, and the offer keywords the CV is missing. A Cancel button stops a running analysis (and its API calls) and brings you back to your inputs. In full mode the CV is rewritten (the writer asks you factual questions first, including whether you have the offer's missing skills), shown as a preview on the results screen, can be edited with a live preview, and is exported to PDF through the browser's print dialog.
2. **Reformat to a model.** Pick a built-in style or upload a model CV (PDF or image); the site rebuilds your CV with that layout, palette and section order. The built-in styles work without a key (your text is kept word for word; only the look and the section order change). Uploading your own model file, and rewriting the CV into the model's structure, need your own key. Two-column output is an approximation and carries an ATS warning.
3. **Find missions** (third tab). From your CV, finds job listings, scores them with local rules, and prepares a tailored CV and a cover letter for the listings you pick. See [Find missions](#find-missions).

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

- The site is static files. There is no server of ours, no database, no analytics, no cookie. (The optional local engine is a server on your own computer, not ours: see Find missions.)
- The CV, the offer and the documents written from them (rewritten CV, tailored CVs, letters) live in memory and disappear when you close or reload the page, except the rewritten CV of an analysis, which the Analyze history keeps (on by default, can be turned off). The "Find missions" tab keeps only its settings (no CV, no listing, no report, no dossier) in this browser's `localStorage`: see [What is stored in the browser](#what-is-stored-in-the-browser).
- Your API key is kept in memory only. It is written to `localStorage` only if you tick "remember", and is removed when you untick it or empty the field.
- In full mode the CV leaves the browser to `api.anthropic.com`, with your own key, and nowhere else. Anthropic's own terms apply to that call.
- The job-offer link field is never fetched: paste the text of the offer.

## Find missions

Third tab. It looks for job listings that match your CV, scores them, and writes a tailored CV and a cover letter for the ones you choose. **Nothing is ever sent to an employer, an agency or a job site**: no application, no e-mail, no form filled in. You read, correct and download the documents yourself.

### The six screens

1. **CV.** Drop a PDF or Word file, or paste the text (the same picker as the Analyze tab). The text is extracted in the browser.
2. **Positions and settings.** Job titles proposed from the CV by the built-in skills lexicon (local, no key needed); with a key, "Refine with AI" can add more. You tick, remove or add titles (10 at most, 60 characters each), then set the contract (freelance, permanent or either), the minimum daily rate (default 400 EUR), the remote-work preference (default: partial remote accepted), and the sites to search: the catalogue below, plus up to 20 sites you add yourself with a search address that contains `{mots}`. Nothing starts before "Confirm and launch the search".
3. **Search.** The animated office shows what really happens: a site read by the local engine, a results page you paste, an offer scored. There is no invented progress. Each site opened as a link has its own desk: you open the pre-filled search in your own browser, copy the results page, paste it here, or skip that site. Cancel stops the reading and the API calls in flight. A site that fails (blocked, timed out, page not recognised) is named with the reason and does not stop the others. Reduced motion is respected and the state is also announced as text.
4. **Scored offers** and 5. **Choice** (one view). Each offer shows title, company, rate, remote policy, age, source, a score out of 5 and a decision (Apply, Consider, Research first, Pass). There are filters, a sort, and a checkbox per offer. With a key, a full report (blocks A to G) is written automatically for the 10 best offers by rule score, and on demand for the others. Without a key there are no reports.
6. **Dossiers.** One section per ticked offer, with a tailored CV and a cover letter (target 350 to 420 words, one page), each editable with a live preview and exportable to PDF through the browser's print dialog. Two optional short fields per offer ("why this mission", "my first move") feed the letter. Anything that neither the CV nor your answers support is written `[À COMPLÉTER : …]` / `[TO COMPLETE: …]`, and the invention guard of the Analyze tab also runs on these documents. Dossiers need a key and are only written when you click "Prepare", with the cost shown first (two at a time at most).

### Two modes

| | Without key | With your Claude key |
| --- | --- | --- |
| Suggested titles | Yes, local lexicon | Yes, plus "Refine with AI" |
| Reading a site with the local engine | Yes | Yes |
| Pasted results | One offer per paste, read by local rules only | A whole results page per paste, split into offers by the model |
| Scoring | Local rules | Local rules (the model does not set the score) |
| Reports A to G | No | Yes (10 best automatically, others on demand) |
| Tailored CV and letter | No | Yes |

### What runs where

- **Always local, in the browser:** CV text extraction, title suggestions from the lexicon, the score rules, de-duplication, filters, the animation, the Markdown preview, the invention guard.
- **Sent to Anthropic (`api.anthropic.com`), only with your key and only when a step needs it:** the CV text for "Refine with AI", for each report and for each dossier; the text of the listing for reports and dossiers; the pasted page for the paste-reading step (the CV is not part of that request). Each of these steps shows an estimated cost before it runs, in the form "about X, up to Y at most", billed to your Anthropic account. The figures are estimates built from fixed constants, not a quote.
- **Sent to the local engine (your own computer, `127.0.0.1`), only if you start it:** the job titles, the chosen engine source, the per-source cap and the zone value stored in the profile ("France" by default; there is no control for it, see Known limits). Never the CV, never your key.
- **With the optional browser extension:** it opens the search addresses and reads the text of the tabs it opened, inside your browser; that text goes to the same places as a pasted page (nothing, or `api.anthropic.com` with your key). The extension itself sends nothing anywhere.
- **Sent to a job site:** only what you do yourself by opening a link (the keywords are in the address of the search page) and, for Free-Work, what the local engine requests from `free-work.com`. Nothing else leaves the browser.

### What is stored in the browser

In `localStorage`, under keys that start with `cvpanel.` (every value read back is validated, and a blocked or full storage is tolerated: the app then works without memory):

- `cvpanel.search.profile`: the settings of screen 2 (titles, contract, rate floor, remote scale, ticked sources, plus the zone value kept for the engine, see Known limits). Written when you confirm a search.
- `cvpanel.search.sources`: the sites you added by hand (name and search address).
- `cvpanel.history`: the Analyze history (rewritten CV, scores, flaws and offer title of each analysis), on by default and can be turned off in the History screen.

The two `cvpanel.search.*` keys are settings, not results: **no search is stored.** The listings, the reports, the tailored CVs and the letters stay in memory and disappear when you close or reload the page. **Never stored:** the CV text (of either tab), the listings, the reports, the dossiers, and your key unless you tick "remember".

The History screen's "Clear all" erases the history **and every `cvpanel.search.*` key** (settings and added sites), after a confirmation; it is offered as soon as one of them exists. Turning the history off saves no further analysis; it does not erase the search settings (use "Clear all"). Earlier builds of this branch wrote the searches to `cvpanel.search.runs`; that key is no longer written or read, and "Clear all" or turning the history off removes it. (`src/search/store.ts` still holds the code for saved searches, unused in lot 1, kept for lot 2.)

### Sites

The catalogue has 12 sites, checked on 2026-11-01 (terms, `robots.txt`, search address): [engine/SOURCES.md](engine/SOURCES.md). For Free-Work, APEC, Upwork, Indeed and LinkedIn the search address was checked by really opening the results page. Seven others (Comet, Crème de la Crème, FreelanceRepublik, LeHibou, Codeur.com, Pylote, Welcome to the Jungle) have no verified search address: their button opens the home page and you search by hand.

- **Free-Work: read by the local engine, by the owner's decision.** Its terms (section 7) forbid extracting a substantial part of the database and give no explicit permission for automated reading; its `robots.txt` does not forbid the search pages. The project owner decided on 2026-11-01 to enable it for personal use on his own computer, accepting the risk with the site's terms. Anyone who starts the engine takes the same responsibility for their own use.
- **APEC: link and paste only.** Its terms (article 7) forbid robots, and it sits behind an anti-bot protection.
- **LinkedIn, Upwork: link and paste only.** Their terms forbid scrapers and automated collection.
- **The others: link and paste only.** Terms unclear or not located, or a `robots.txt` that excludes the search pages (Codeur.com, Welcome to the Jungle); no automated reading was enabled without evidence. Per-site details are in `engine/SOURCES.md`.

### Local engine (optional)

A small Node server (`engine/`) that you start on your own computer. It listens on `127.0.0.1` only, serves the built site, and reads Free-Work with a clean Chromium driven by Playwright. Without it the tab works by links and pasting; the site detects the engine by itself and says which mode it is in.

```bash
npm ci                                              # site dependencies
npm run build                                       # builds dist/ (the engine serves it)
npm --prefix engine install                         # once: engine dependencies
npx --prefix engine playwright install chromium     # once: downloads Playwright's Chromium
npm run engine                                      # starts the engine
```

The engine prints one line with its address (the session token is not printed). **Open the site at that address** (`http://127.0.0.1:8787/` by default), not from `npm run dev` or another server: the token is injected into the page that the engine serves, and the engine refuses any request without it. The token changes at each start. Details, limits and guard-rails: [engine/README.md](engine/README.md).

What the reader does: at most 50 listings, 3 results pages, 1 second between two pages and 90 seconds per run; HTML only (images, fonts, media and stylesheets are blocked); only `free-work.com` is contacted; a clean browser with none of your cookies or profile, and no disguise of its identity; at the first anti-bot check, login wall, or 401, 403 or 429 answer, it stops without retrying. Keep volumes low.

### Browser extension (optional): open all the searches, read the open tabs

For the sites that the engine does not read (Malt, Welcome to the Jungle, Upwork, LinkedIn, Fiverr, Freelancer.com, APEC, Indeed, LeHibou, Comet, FreelanceRepublik, Crème de la Crème, Pylote), a small Chrome/Edge extension (`extension/`, Manifest V3) can replace the copy-and-paste: one click opens every ticked search in its own tab (like "open all bookmarks"); you log in and wait yourself; a second click reads the **visible text of the tabs the extension opened**, after a visible 10-second countdown, and hands it to the same step as a pasted page (the model extracts quote-grounded offers, or the local rules read one listing without a key). The result is labelled with the site. Without the extension the screen says so and everything works as before.

**Install (once):** type `chrome://extensions` (or `edge://extensions`) in the address bar, turn on *Developer mode*, *Load unpacked*, choose the `extension/` folder. Then click the extension's icon and *Allow these sites* (the browser asks; access is optional and limited to the sites listed in `extension/manifest.json`). Open the panel from `http://127.0.0.1:8787/` (the engine), `http://localhost:5173/` (`npm run dev`) or `http://localhost:4173/` (`vite preview`). Chrome since version 137 no longer accepts a command-line `--load-extension`, so install it by hand as above.

**What it does, and nothing more:**

- It opens only the addresses the panel sends **if the extension's own table accepts them**: https, no port, no credentials, and the host AND the path must be in `SITE_TABLE` (`extension/lib/hosts.js`), i.e. the search/list pages of each site, never an account, message or profile page. The panel's list of sites is not trusted.
- After your click on *Read the open tabs* it reads `document.body.innerText` (60,000 characters at most, the paste limit) of the tabs **it opened itself**, one after another. Before each read it checks again that the tab is still on an accepted host and path; otherwise the tab is reported as "no longer on the results page" and nothing is read.
- It makes **no request of its own**, never navigates, clicks, scrolls, paginates, fills a form or logs in, never touches cookies or credentials, changes no user agent and does nothing against bot detection. Only the first results page you loaded in each tab is read. It does not close your tabs.
- Page text is data: it only goes to the paste step, never to a prompt of the extension. A login or check page, an empty page, a page still loading, a closed tab, a missing permission or a failed read each has its own status on screen; none is counted as "0 offers", and the manual paste stays available for that site.
- Messaging: a content script injected only on the pinned panel origins forwards `window.postMessage` requests to the background worker, which checks the sender's exact origin (scheme, host and port), the shape of every message, and that "open" and "arm" come with a recent user click. "Read" is refused unless "arm" was received in the last 5 minutes.
- Permissions: `scripting` and `storage` (session) only; site access is `optional_host_permissions`, granted by you from the toolbar popup, one entry per allowed site. No `<all_urls>`, no `tabs`, no `cookies`.

**To add the production address of the panel** (for example `https://me.github.io/*`): add it to `content_scripts[0].matches` in `extension/manifest.json` (the only place: the worker reads its allowed origins from there), then reload the extension. Add a site: one entry in `SITE_TABLE` and one in `optional_host_permissions` (a test checks that they agree). Sites you add by hand in the panel are not read by the extension (not in its table): paste them.

**Limits.** The table paths of the sites whose search address is not verified (Malt, Fiverr, Welcome to the Jungle, Freelancer.com, LeHibou...) are the usual list pages and were **not checked on the live sites**. Tabs are read in the background (not brought to the front): a site that loads its results only when the tab is visible may come back empty. Sites can change their pages or terms; reading the pages you opened yourself in your own browser remains your responsibility.

Tests: `npx vitest run tests/extension tests/search/extensionClient.test.ts tests/search/extensionSession.test.ts tests/ui/extensionScreen.test.ts` (fake `chrome` API; no browser). `extension/smoke/smoke.mjs` is a Playwright smoke test against a local page (no third-party site) that could **not** be run on the machine where it was written: see the manual checks.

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
- **Find missions: sites without a verified search address open their home page.** Seven catalogue sites (Comet, Crème de la Crème, FreelanceRepublik, LeHibou, Codeur.com, Pylote, Welcome to the Jungle) could not be verified by opening a real search page, so you search by hand and paste the results.
- **Find missions: no place filter.** The zone field was removed from screen 2 because nothing used it. The profile still holds a zone value ("France" by default, or one saved by an earlier build) and sends it to the local engine, but the score rules, the reports and the Free-Work reader ignore it; the Free-Work search is by job titles only. Filter by place in the site's own search, or in the title you add.
- **Find missions: reading Free-Work is fragile and was never run live.** The reader was built and tested against pages saved on 2026-11-01 and a fake browser. If Free-Work changes its page or answers with an anti-bot check, the source reports "no listing recognised" or "access refused" and gives you the search link.
- **Find missions: the empty-results page of Free-Work was never observed.** The phrase that identifies it is a hypothesis; a search with no result may be reported as "page changed" instead of "0 listings" until a real one is saved as a test page.
- **Find missions: scores are estimates from local rules.** Skills match (from the built-in lexicon), remote policy and daily rate, combined with fixed weights. A missing rate or remote policy is marked unknown, not penalised. A permanent-contract or annual-salary listing is capped at "Pass" for a freelance profile. In a pasted page read by the model, the rate, the contract and the remote policy are kept only if the quoted passage of the page supports them; otherwise they are marked unknown.
- **Find missions: the paste reading depends on the model.** With a key, the model splits a pasted results page into offers (60 000 characters read at most, 8000 output tokens); each offer must quote the page or it is dropped. A page that is not a list of offers gives zero offers. Without a key, one offer per paste.
- **Find missions: tables in reports are a subset.** The Markdown preview supports pipe tables with at most 20 columns, 2000 cells per table and 5000 cells per document; beyond that the lines stay paragraphs.
- **Find missions: at most 32 sources in a profile** (12 in the catalogue plus 20 you add), and 10 titles. Searches are not saved: a reload loses the listings and the reports.
- **Find missions: the engine reads one site, one search at a time.** It takes the first 3 titles at most, and 3 results pages in all, so with several titles each gets fewer pages. A new search can wait up to 5 seconds for the previous one to stop.
- **Find missions: the animation does not relabel during a search.** If you switch the language while a search runs, the labels of the office scene are not redrawn in the new language.
- **Find missions: cancelling a dossier loses the work in flight.** Leaving the dossiers screen (including to open the History) cancels the requests being made; texts already written and your edits are kept in memory, but a cancelled request must be started again and may be billed again. "Retry" asks the model for both documents again (the same cost) and keeps the part that was already written.
- **Find missions: no part of lot 1 is hosted.** There is no relay, no job-board API and no feed reader (planned for later lots); the public site works by links and pasting.

## Security notes

- **CSP.** `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://api.anthropic.com; object-src 'none'; base-uri 'none'; form-action 'none'`. No inline or third-party script. `'unsafe-inline'` is for styles only (GSAP and the gauges set inline styles). The pdf.js worker is a same-origin file. In `npm run dev` only, a plugin adds `ws:` to `connect-src` for hot reload; the build ships the strict policy.
- **No markup from data.** No `innerHTML` (or similar) ever receives data: CV text, offer text and model output are inserted with `createElement` / `textContent` only and can never become markup. The only `innerHTML` uses are in the office scene (`src/scene/floorplan.ts`, `src/scene/secretary.ts`), with constant SVG markup written in the source; the PDF export parses the renderer's own HTML in an inert `DOMParser` document and copies it through an allow-list. A test scans every file of `src/` and fails on any markup sink outside that per-file allow-list. The Markdown preview is a small safe renderer, not an HTML parser.
- **API calls.** Each call has a timeout (90 s, more for long rewrites) and up to two automatic retries on overload, rate limit and connection errors (the SDK's policy); Cancel aborts the calls in flight. In the worst case (slow API, every call timing out and being retried) an analysis can wait several minutes before failing; the Cancel button on the running screen stops it at any time. The model tab (once its request is sent) and the key test button have no Cancel: they end only on success, error or timeout.
- **Untrusted text is delimited** in prompts and model output is parsed as JSON and shape-checked before use.
- **Listings and pasted pages are untrusted text too.** They are capped by line (`capAtLine`), fenced in the prompt (`fenceUntrusted`), never treated as instructions, and every offer read from a paste must quote the pasted text or it is dropped. Text read by the local engine is bounded in length and shape before it reaches the page, and is displayed through `textContent` only. Search addresses of sites you add must be `https://` addresses of a public host (no IP address, no local address, no credentials).
- **The local engine** (`engine/`): it listens on `127.0.0.1` only; every request needs the random session token (`X-Engine-Token`, compared in constant time); the `Host` header must be `127.0.0.1:<port>` or `localhost:<port>` (against DNS rebinding) and an `Origin`, if present, must be the engine's own; no CORS header is ever sent, so another site cannot read it from a browser; `X-Frame-Options: DENY` and `frame-ancestors 'none'` on every answer, `nosniff`, `Cache-Control: no-store`; `/search` accepts a 16 KB JSON body, one search at a time, a 10-minute limit, and only the known source list; static files are served from `dist/` only (no path escape, no directory listing). The engine never receives the CV or the API key and writes nothing to disk.
- **Whatever listing text is shown is not an endorsement.** The site cannot tell a real mission from a fake one; the scores say nothing about the legitimacy of an offer.
- **Key handling.** The key is never put in a URL, never logged, never sent anywhere except the Anthropic API client. Error messages shown to the user carry the error kind only, not server text.
- Because the call goes straight from the browser, the key is visible to anyone with access to the browser profile. Use a key with a spending limit and revoke it when done.
- The CSP connect-src is `'self' https://api.anthropic.com`: `'self'` is what lets the page talk to the local engine that served it, and nothing else is allowed.

## Credits

Based on /hiring-panel by Alex Chen (@nocodealex), MIT, and on career-ops by Santiago Fernández de Valderrama, MIT (« basé sur /hiring-panel par Alex Chen (@nocodealex) et career-ops par Santiago Fernández de Valderrama, licence MIT »). From career-ops the "Find missions" tab adapts the evaluation flow, the A-G report structure, the score rules and the cover-letter rules, not its code. The credit is shown in the footer of the site in both languages. The local engine uses Playwright (Apache-2.0). Third-party libraries and their licenses: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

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

Find missions (lot 1). None of these has been done:

- [ ] **A real Free-Work run.** Build, start the engine (`npm run engine`), open the address it prints, search "Android": real listings must arrive. Note the date and the result in `engine/SOURCES.md`.
- [ ] **A nonsense query on Free-Work** (a word with no result), then save the page as a test page in `engine/tests/fixtures/` and check that the engine answers "0 listings" and not "page changed". Adjust the detection if needed.
- [ ] **The real key, from the browser, to Claude.** In a real browser, with a real key: "Refine with AI", a pasted results page, a report and a dossier. The direct call from the browser (CORS) is the main risk of the whole project, and it was never tried with a real key.
- [ ] **Print the tailored CV and the letter to PDF in Chrome and in Firefox**, tables included: page breaks, margins, a letter on one page.
- [ ] **The animation on a real phone**, and with the operating system's reduced-motion setting turned on.
- [ ] **The engine on a machine where the drive letter of the project has another case** (for example `d:` against `D:`), since the engine serves `dist/` by path.
- [ ] **A catalogue results page pasted for two sites** (for example Indeed and Upwork) with a key: offers must come out of the page, without invented ones.
- [ ] **Licenses:** the project license and the GSAP license are still open (see above).

Browser extension (lot 1). None of these has been done:

- [ ] **Load the unpacked `extension/` in a real Chrome and a real Edge** (`chrome://extensions`, Developer mode, Load unpacked), click its icon and allow the sites, then run a search with "Open all searches" and "Read the open tabs". Check the 10-second countdown, one status per tab, Cancel, and that nothing is read before the click.
- [ ] **Run `node extension/smoke/smoke.mjs`** on a machine where Playwright's Chromium can start with an extension (it failed to start in the environment where it was written; Chrome 137+ ignores `--load-extension`).
- [ ] **Real sites, logged in:** Malt, Welcome to the Jungle, Upwork, LinkedIn, Indeed, APEC. For each: is the search address accepted by `SITE_TABLE`, is the text read the results list, is a login wall recognised, does a background tab load its results. Fix the paths in `extension/lib/hosts.js` accordingly.
- [ ] **A results page with the real key:** the text of an opened tab, read by the extension, must give offers quoted from the page, none invented.
- [ ] **Terms of each site** for reading pages you opened yourself in your browser (the extension is not a robot, but the decision is yours).

Not part of lot 1 (lot 5): privacy policy and legal pages (GDPR) in French and English, terms of use, a production plan, the hosted relay and its rate limits.
