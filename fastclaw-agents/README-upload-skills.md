# FastClaw Skills Upload Guide

These zip files are prepared for direct upload in the FastClaw UI.

## Uploadable files

- `academic-poster.zip`
- `academic-poster-fastclaw-upload.zip`
- `academic-slides.zip`
- `popular-article.zip`
- `popular-article-fastclaw-upload.zip`
- `code-runner.zip`
- `translation.zip`
- `data-analysis.zip`
- `paper-intake.zip`
- `web-search.zip`

## Recommended agent mounting

- `poster-agent`
  - `academic-poster-fastclaw-upload`
- `poster-fastclaw-upload-agent`
  - `academic-poster-fastclaw-upload`
- `slides-agent`
  - `slides-fastclaw-upload`
- `popular-article-agent`
  - `popular-article-fastclaw-upload`
- `xiaohongshu-agent`
  - `xhs-fastclaw-upload`

## Stability-first mounting

For FastClaw demos, prefer only one upload skill per agent.
Avoid mounting extra generic skills in the normal success path, because each extra planning/tool round increases timeout risk against the upstream model provider.

## FastClaw UI notes

- Upload the zip file itself, not the folder.
- The zip root already contains `SKILL.md`, so it matches FastClaw's upload requirement.
- If FastClaw asks whether to overwrite an existing skill with the same name, choose the newest one from this folder.
