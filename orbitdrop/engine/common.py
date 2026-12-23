"""Shared plumbing for the Python engines: JSON on stdin, progress and one JSON result on stdout."""
import json
import os
import sys
import warnings

warnings.filterwarnings("ignore")


class UserError(Exception):
    """An error whose text is meant for the person using the app."""


def progress(p, msg=""):
    sys.stdout.write("P %s\n" % json.dumps([round(p, 1), msg]))
    sys.stdout.flush()


def main(commands):
    real_out = sys.stdout
    try:
        args = json.load(sys.stdin)
        result = commands[sys.argv[1]](args)
        real_out.write("R %s\n" % json.dumps(result or {}))
    except UserError as e:
        real_out.write("E %s\n" % json.dumps(str(e)))
        sys.exit(3)


FONT_DIRS = ["/usr/share/fonts/truetype/liberation", "/usr/share/fonts/truetype/liberation2", "/usr/share/fonts/liberation"]


def font_file(family="sans", bold=False, italic=False):
    base = {"serif": "LiberationSerif", "mono": "LiberationMono"}.get(family, "LiberationSans")
    style = ("Bold" if bold else "") + ("Italic" if italic else "") or "Regular"
    for d in FONT_DIRS:
        p = f"{d}/{base}-{style}.ttf"
        if os.path.exists(p):
            return p
    raise UserError("The Liberation fonts are not installed.")


def wide_font(text):
    """A font that covers the text, trying the broad ones when Liberation does not."""
    import pymupdf
    for p in ["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
              "/usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf", "/usr/share/fonts/truetype/noto/NotoSansHebrew-Regular.ttf",
              "/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf", "/usr/share/fonts/truetype/noto/NotoSansThai-Regular.ttf"]:
        if os.path.exists(p) and covers(pymupdf.Font(fontfile=p), text):
            return p
    return None


def covers(font, text):
    return all(font.has_glyph(ord(c)) for c in text if not c.isspace())
