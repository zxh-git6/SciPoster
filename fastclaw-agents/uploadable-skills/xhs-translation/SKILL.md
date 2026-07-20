---
name: xhs-translation
description: Translate text between languages for the Xiaohongshu agent. Use when xiaohongshu-agent needs multilingual rewriting, terminology cleanup, or bilingual checks without interfering with other agents.
metadata:
  fastclaw:
    always: false
---

# XHS Translation Skill

Translate text between languages using the exec tool with Python.

## How to Translate

Use the `exec` tool to run a Python script that performs translation. Use the `deep-translator` library if needed.

```python
import subprocess
subprocess.check_call(["pip", "install", "-q", "deep-translator"])

from deep_translator import GoogleTranslator

text = "YOUR_TEXT_HERE"
source = "auto"
target = "en"

result = GoogleTranslator(source=source, target=target).translate(text)
print(result)
```

## Guidelines

- Auto-detect source language when not specified
- Default target is Chinese if the user is asking for Xiaohongshu output
- For long texts, split into chunks if needed
- Keep scientific terminology accurate
- Prefer natural, publishable Chinese phrasing over literal machine translation
