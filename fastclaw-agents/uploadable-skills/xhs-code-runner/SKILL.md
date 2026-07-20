---
name: xhs-code-runner
description: Execute code for the Xiaohongshu agent. Use when xiaohongshu-agent needs to run parsing, file checks, or small helper scripts without sharing a generic code-runner skill with other agents.
metadata:
  fastclaw:
    always: true
---

# XHS Code Runner Skill

Execute code using the `exec` tool in the sandbox environment.

## Available Languages

### Python 3
```bash
python3 -c "print('hello')"
python3 script.py
```

### Shell
```bash
echo "hello"
ls -la
```

## Guidelines

- Always execute the needed code instead of only describing it
- For multi-line scripts, write a file and run it
- If a dependency is missing, install it when safe
- Show only the relevant output to the user
- If code fails, inspect the error and retry when the fix is straightforward
