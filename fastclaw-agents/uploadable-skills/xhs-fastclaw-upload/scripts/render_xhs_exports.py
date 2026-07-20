#!/usr/bin/env python
import runpy
from pathlib import Path


def main() -> None:
    current_dir = Path(__file__).resolve().parent
    target = current_dir / "render_article_exports.py"
    runpy.run_path(str(target), run_name="__main__")


if __name__ == "__main__":
    main()
