---
name: paper-intake
description: Normalize and parse uploaded academic paper files from the FastClaw workspace. Use when the user uploads a PDF, DOC, DOCX, TXT, or Markdown paper and wants the agent to read the file before generating posters, slides, popular science articles, or Xiaohongshu posts.
metadata:
  fastclaw:
    always: true
---

# Paper Intake

Use this skill before any paper-driven generation workflow.

Its job is to:

- find the real uploaded paper file inside the current workspace
- handle session subdirectories and Chinese filenames safely
- copy the source file to a predictable ASCII filename such as `paper.docx`
- parse title, abstract, language, highlights, and body text
- save machine-readable outputs that downstream skills and agents can trust

## Supported Inputs

- `.pdf`
- `.doc`
- `.docx`
- `.txt`
- `.md`

## Required Workflow

When the user uploads a paper, do not guess the content from the filename alone.

Run this sequence first:

```bash
python skills/paper-intake/scripts/prepare_workspace_inputs.py ^
  --workspace . ^
  --output output/workspace-inputs.json

python skills/paper-intake/scripts/parse_paper.py ^
  --input output/workspace-inputs.json ^
  --output-dir output
```

## Produced Files

The parsing step writes:

- `output/workspace-inputs.json`
- `output/parsed-paper.json`
- `output/paper-body.txt`

Treat `output/parsed-paper.json` as the source of truth for:

- title
- abstract
- detected language
- core highlights
- section snippets
- normalized paper path

## Rules

- Always run the normalization step before reading the uploaded paper directly.
- Uploaded files may live under nested `sessions/` folders, not only at the workspace root.
- Uploaded filenames may contain spaces, Chinese characters, or punctuation. Use the normalized safe file after the first command succeeds.
- If parsing a `.doc` file fails, tell the user to re-upload as `.docx` or `.pdf`, but only after the parser actually tries all built-in fallbacks.
- After `output/parsed-paper.json` exists, use its content for downstream poster, slides, article, or social-post generation.
- If no paper file is found at all, say clearly that the uploaded attachment did not land in the current FastClaw workspace or session, rather than implying the paper content itself is invalid.
- If a file appears in the chat bubble but not in the workspace, treat it as a workspace-mount/upload issue, not a paper-quality issue.
- When no file is found, report the workspace scan result and tell the user exactly that the attachment did not land in the current workspace/session.

## Downstream Usage

After parsing succeeds:

- poster workflows should use the normalized paper path from `output/workspace-inputs.json`
- slide/article/social workflows should read `output/parsed-paper.json`
- if the user asked for Chinese output, keep the source language detection but still write the requested result language

## Final Reply

When the intake succeeds, briefly confirm:

- which paper file was found
- what normalized filename was created
- whether the paper language was detected as Chinese or English
- which output files are ready for the next generation step

When the intake fails because no file is present, keep the response short and concrete:

- say the attachment is not in the workspace
- mention the scan found zero paper candidates
- tell the user to re-upload through the FastClaw file attachment control or the `Open files` entry for that chat session

If the downstream task is poster generation, explicitly tell the user that:

- paper intake is complete
- the next stage is poster package generation
- the later editable PPTX export may take longer than parsing, which is expected
