---
name: xhs-web-search
description: Search the web for the Xiaohongshu agent. Use when xiaohongshu-agent needs current references, terminology checks, or source verification without sharing a generic web-search skill with other agents.
metadata:
  fastclaw:
    always: false
---

# XHS Web Search Skill

Search the web and fetch pages using the available tools.

## Preferred Use

If a web fetch tool is available, use it first.

## Python Fallback

```python
import subprocess
subprocess.check_call(["pip", "install", "-q", "requests", "beautifulsoup4"])

import requests
from bs4 import BeautifulSoup

resp = requests.get("https://example.com", timeout=10)
soup = BeautifulSoup(resp.text, "html.parser")
text = soup.get_text(separator="\n", strip=True)
print(text[:2000])
```

## Guidelines

- Use only when current information or verification is needed
- Limit output to relevant content
- Summarize long pages
- Prefer accurate terminology over noisy web snippets
