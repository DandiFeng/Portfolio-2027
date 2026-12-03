# Dandi Feng — Portfolio 2027

A password-protected portfolio site, exported from the Claude design canvas and hosted on GitHub Pages.

## How it works

1. **Design source:** `design/` holds the canvas pages (`HomeV2.dc.html`, `CaseStudy.dc.html`) and their images (`design/assets/`).
2. **Export:** `tools/export.mjs` renders those pages into plain HTML in `site/`: the home page plus `case-study-1.html`, `case-study-2.html` and `case-study-3.html`. Every image is built into its page, so each page is one self-contained file.
3. **Password:** a GitHub Action encrypts every page with [StatiCrypt](https://github.com/robinmoisson/staticrypt), using the password stored in the `STATICRYPT_PASSWORD` repository secret. Visitors see a password box, and the content and images can't be read without the password. "Remember me" keeps them signed in for 30 days.
4. **Hosting:** the encrypted pages are published to GitHub Pages. The unencrypted `site/` folder is never committed.

## One-time setup

1. **Add the password:** Settings → Secrets and variables → Actions → New repository secret. Name it `STATICRYPT_PASSWORD` and use a long password. Without it, the workflow stops and publishes nothing.
2. **Turn on Pages:** Settings → Pages → Build and deployment → Source: **GitHub Actions**.
   - GitHub Pages on a **private** repository needs a paid plan (GitHub Pro or above). On a free plan, the repository must be public. In that case the password still protects the website, but the source files in this repository (the text and images in `design/`) are readable by anyone who browses the repo.
3. **Deploy:** Actions → "Build & deploy password-protected portfolio" → Run workflow. It also runs on every push to `main`.

## Updating the site after canvas changes

Copy the changed canvas files into `design/` (and any new images into `design/assets/`, named by their asset id), commit, then run the workflow again. To preview locally:

```bash
node tools/export.mjs
```

The pages then appear, unencrypted, in `site/`.

## Changing the password

Update the `STATICRYPT_PASSWORD` secret and run the workflow again. Visitors who chose "Remember me" will need the new password.
