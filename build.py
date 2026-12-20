"""Bundle ShiftPay iOS src/* into a standalone single-file index.html."""
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
OUT = ROOT / "index.html"

JS_FILES = [
    "holidays.js",
    "state.js",
    "ai.js",
    "ui.js",
]

FORBIDDEN = [
    "shadow-xs",
    "backdrop-blur-xs",
    "rounded-xs",
    "outline-hidden",
    "/*__INLINE_",
]


def read_req(path: Path) -> str:
    if not path.is_file():
        raise FileNotFoundError(path)
    text = path.read_text(encoding="utf-8")
    if not text.strip():
        raise ValueError(f"Empty file: {path}")
    return text


def main() -> int:
    tpl = read_req(SRC / "template.html")
    css = read_req(SRC / "styles.css")
    js = "\n\n".join(f"// ===== {name} =====\n" + read_req(SRC / name) for name in JS_FILES)

    out = tpl.replace("/*__INLINE_CSS__*/", css).replace("/*__INLINE_JS__*/", js)
    for tok in FORBIDDEN:
        if tok in out:
            raise ValueError(f"Forbidden token found: {tok}")

    OUT.write_text(out, encoding="utf-8")
    print(f"Built {OUT}: {out.count(chr(10)) + 1} lines, {OUT.stat().st_size:,} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
