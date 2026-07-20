---
name: popular-article
description: Generate a WeChat-style popular science article package from an uploaded paper, including rewritten copy, preview HTML, and extracted paper figure assets when available.
---

# Popular Article

Turn an uploaded paper into a public-facing WeChat article package that includes:

- normalized paper intake
- structured parsed paper JSON
- rewritten article copy in readable Chinese
- title options
- chart and motion briefs
- preview HTML for demo display
- editable/exportable `.docx` article file
- exportable `.pdf` article file
- extracted paper figure assets when available

This skill is designed for FastClaw demos where the user wants a visible local pipeline instead of a silent long wait.

## When To Use

Use this skill when the user wants:

- a Chinese WeChat public-account article from a paper
- a local workflow that can still complete even if a remote model is unstable
- a preview page with paragraph-level figure slots
- paper images extracted from the source file when possible
- a deliverable package that is easy to demo inside FastClaw

## Expected Inputs

Accept any mix of:

- `.pdf`
- `.doc`
- `.docx`
- `.md`
- `.txt`
- optional audience or style notes

If the paper is incomplete, continue with a best-effort article and list the missing information in `next_steps`.

## Required Output

Produce all of the following inside the workspace:

1. `popular-article-package.json`
2. `popular-article.md`
3. `article-title-options.md`
4. `chart-briefs.md`
5. `animation-briefs.md`
6. `popular-article-preview.html`
7. `popular-article.docx`
8. `popular-article.pdf`
9. `final-response.json`
10. `final-response.md`

If figures can be extracted from the paper, also create:

- `output/extracted-paper-assets/`

## Workflow

1. Normalize the uploaded paper into a safe ASCII filename.
2. Parse the paper into `output/parsed-paper.json`.
3. Rewrite the content into a WeChat-style public explainer.
4. Extract embedded paper figures when possible.
5. Build a preview HTML page with article sections and inline figure slots.
6. Generate `docx` and `pdf` article exports.
7. Write a compact final response for the agent to surface directly.

## Progress Visibility

Keep the user informed while the package is being generated.

- write `todo.md`
- write `output/popular-article-progress.json`
- tell the user when paper intake is complete
- tell the user when article rewriting begins
- tell the user when preview page generation begins
- tell the user when the preview page and assets are ready

## Deterministic Commands

Run this command chain directly:

```bash
python scripts/prepare_workspace_inputs.py --workspace . --output output/workspace-inputs.json
python scripts/parse_paper.py --input output/workspace-inputs.json --output-dir output
python scripts/run_popular_article_pipeline.py --workspace . --input output/parsed-paper.json --output-dir output
```

After success, use the generated local report:

- `output/final-response.json`
- `output/final-response.md`

## Quality Rules

- Rewrite for public readers, not for reviewers.
- Start from the research question before introducing the method.
- Avoid hype and unsupported claims.
- Keep the article factual and calm.
- Prefer short paragraphs and section headings that work in WeChat.
- If figures are extracted, prefer them over invented visuals.
- If no figures are extracted, keep explicit suggested figure slots in the preview page.

## Final Reply Format

When generation succeeds, surface the main deliverables with workspace links, for example:

- `[Open Preview Page](/workspace/output/popular-article-preview.html)`
- `[Open Article Markdown](/workspace/output/popular-article.md)`
- `[Open DOCX Export](/workspace/output/popular-article.docx)`
- `[Open PDF Export](/workspace/output/popular-article.pdf)`
- `[Open Package JSON](/workspace/output/popular-article-package.json)`

If extracted figure assets exist, mention that they are available under `output/extracted-paper-assets/`.
