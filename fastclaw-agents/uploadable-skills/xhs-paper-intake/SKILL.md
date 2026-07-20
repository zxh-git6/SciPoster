---
name: xhs-paper-intake
description: Normalize and parse uploaded academic paper files for the Xiaohongshu agent. Use when the xiaohongshu-agent receives a PDF, DOC, DOCX, TXT, or Markdown paper and must reliably read the attachment before generating a Xiaohongshu post package.
metadata:
  fastclaw:
    always: true
---

# XHS Paper Intake

Use this skill before any Xiaohongshu paper-to-post generation workflow.

Its job is to:

- find the real uploaded paper file inside the current workspace
- handle session subdirectories and Chinese filenames safely
- copy the source file to a predictable ASCII filename such as `paper.docx`
- parse title, abstract, language, highlights, and body text
- save machine-readable outputs that downstream Xiaohongshu steps can trust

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
python skills/xhs-paper-intake/scripts/prepare_workspace_inputs.py ^
  --workspace . ^
  --output output/workspace-inputs.json

python skills/xhs-paper-intake/scripts/parse_paper.py ^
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
- If no paper file is found, clearly say the attachment did not land in the current workspace or session.
- If a file appears in the chat bubble but not in the workspace, treat that as a session upload or mount issue and ask the user to upload it again in the same chat.

## Downstream Usage

After parsing succeeds:

- the Xiaohongshu workflow should read `output/parsed-paper.json`
- keep the source language detection but still write the requested result language

## Final Reply

When intake succeeds, briefly confirm:

- which paper file was found
- what normalized filename was created
- whether the paper language was detected as Chinese or English
- which output files are ready for the next generation step
