# The site

<https://eoth.github.io/yaltaan/> shows every function of the library with an example to change. It is built from this folder and published by [the Site workflow](../.github/workflows/site.yml) at each change of it on `main`.

```sh
bash scripts/build.sh && node site/build.ts
python3 -m http.server --directory site/dist
```

## Add or correct a language

Each file of [`languages/`](languages/) holds every word of the site in one language, examples and search words included.

1. Copy `languages/en.ts` or `languages/fr.ts` under the code of the language: `es.ts`, `de.ts`, `pt-br.ts`.
2. Translate what is between quotes. The names on the left stay as they are.
3. Run `node site/build.ts`. It names each sentence still missing, for instance `tools.found lacks {count}`.

Nothing else has to change: the build finds the file, writes the page in the folder of the language and adds it to the menu of all the others. `node --test site/site.test.ts` then runs every example of the new language.

## Where things are

| File | Holds |
|---|---|
| `languages/*.ts` | The words. `en.ts` is the model of the others. |
| `theme.css` | The look alone: colours, letters, spaces. |
| `index.html` | The page, with the names of the sentences that fill it. |
| `tools.ts` | The families, the order of the tools and the module of each. |
| `app.ts`, `search.ts` | How the page behaves. |
| `worker.ts`, `evaluate.ts` | The thread where the examples run. |
