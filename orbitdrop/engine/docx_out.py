"""PDF to Word through pdf2docx, which rebuilds paragraphs, tables and pictures as real Word content."""
import logging

from common import UserError, main, progress


def convert(a):
    logging.disable(logging.CRITICAL)
    from pdf2docx import Converter
    import pymupdf
    d = pymupdf.open(a["input"])
    if d.needs_pass:
        raise UserError("This PDF is locked. Unlock it first with the Unlock PDF tool.")
    text = sum(len(p.get_text().strip()) for p in d)
    d.close()
    progress(15, "Rebuilding the layout")
    c = Converter(a["input"])
    try:
        c.convert(a["out"], multi_processing=False)
    finally:
        c.close()
    return {"scanned": text == 0}


main({"convert": convert})
