"""PDF engine built on MuPDF. Every command reads and writes local files only."""
import base64
import io
import math
import os
import re

import pymupdf as mu

from common import UserError, covers, font_file, main, progress, wide_font

mu.TOOLS.mupdf_display_errors(False)
mu.TOOLS.mupdf_display_warnings(False)

SIZES = {"a3": (842, 1191), "a4": (595, 842), "a5": (420, 595), "letter": (612, 792), "legal": (612, 1008)}


def rgb(h):
    h = (h or "#000000").lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def load(path, password="", name=None):
    label = name or "This PDF"
    try:
        doc = mu.open(path, filetype="pdf")
    except Exception:
        raise UserError(f"{label} could not be opened. It is damaged or not a PDF.")
    if doc.needs_pass:
        opened = doc.authenticate(password or "")
    else:
        # A PDF can open freely and still have an owner password that lifts its restrictions.
        opened = not password or not doc.metadata.get("encryption") or doc.authenticate(password)
    if not opened:
        raise UserError("That password is not correct." if password else f"{label} is locked. Enter its password under Locked PDF.")
    if doc.page_count == 0:
        raise UserError(f"{label} has no pages.")
    return doc


def is_signed(doc):
    return doc.get_sigflags() > 0


def save(doc, out, **kw):
    try:
        doc.subset_fonts()
    except Exception:
        pass  # Purely a size optimisation; some fonts forbid it.
    doc.save(out, garbage=3, deflate=True, use_objstms=1, **kw)


def pick_font(text, family="sans", bold=False, italic=False):
    f = font_file(family, bold, italic)
    return f if covers(mu.Font(fontfile=f), text) else (wide_font(text) or f)


def put_text(page, x, y, text, size, colour, fontfile, angle=0, opacity=1.0, pivot=None, overlay=True, mode=0):
    """Draws one line with its baseline at (x, y). Positive angles turn clockwise on screen."""
    if not text:
        return
    morph = (mu.Point(*pivot) if pivot else mu.Point(x, y), mu.Matrix(-angle)) if angle else None
    name = "F" + re.sub(r"\W", "", os.path.basename(fontfile))[:40]
    page.insert_text((x, y), text, fontsize=size, fontname=name, fontfile=fontfile, color=colour, fill_opacity=opacity,
                     stroke_opacity=opacity, morph=morph, overlay=overlay, render_mode=mode)


def decode_image(data):
    if isinstance(data, str) and data.startswith("data:"):
        try:
            return base64.b64decode(data.split(",", 1)[1])
        except Exception:
            raise UserError("An inserted image could not be read.")
    with open(data, "rb") as f:
        return f.read()


def put_image(page, data, x, y, w, h, angle=0, opacity=1.0):
    from PIL import Image
    raw = decode_image(data)
    if angle % 360 or opacity < 1:
        im = Image.open(io.BytesIO(raw)).convert("RGBA")
        if opacity < 1:
            im.putalpha(im.getchannel("A").point(lambda a: int(a * opacity)))
        if angle % 360:
            # Stretch to the box's shape first, so turning keeps the proportions seen on screen.
            scale = max(im.width / w, im.height / h)
            im = im.resize((max(1, round(w * scale)), max(1, round(h * scale))))
            im = im.rotate(-angle, expand=True, resample=Image.BICUBIC)
            a = math.radians(angle)
            nw, nh = abs(w * math.cos(a)) + abs(h * math.sin(a)), abs(w * math.sin(a)) + abs(h * math.cos(a))
            x, y, w, h = x + w / 2 - nw / 2, y + h / 2 - nh / 2, nw, nh
        buf = io.BytesIO()
        im.save(buf, "PNG")
        raw = buf.getvalue()
    page.insert_image(mu.Rect(x, y, x + w, y + h), stream=raw, keep_proportion=False)


def finish_annot(a, it, author):
    if it.get("comment"):
        a.set_info(content=it["comment"], title=author)
    elif author:
        a.set_info(title=author)
    a.set_opacity(float(it.get("opacity", 1)))
    a.update()


def font_key(name):
    """The same font is spelled differently in the page, the font table and the font file."""
    return re.sub(r"[^a-z0-9]", "", name.split("+")[-1].lower()).removesuffix("regular")


def native_edit(doc, page, it, report):
    """Replaces a run of existing text: the old characters are removed from the content stream, not covered."""
    # Read the fonts first: removing the last text that uses one drops it from the page.
    want = font_key(it.get("font", ""))
    fonts = []
    for f in doc.get_page_fonts(page.number, full=True):
        if font_key(f[3]) == want:
            try:
                fonts.append((f[0], doc.extract_font(f[0])[3]))
            except Exception:
                pass
    r = mu.Rect(it["bbox"])
    inset = r.height * 0.22
    page.add_redact_annot(mu.Rect(r.x0 + 0.3, r.y0 + inset, r.x1 - 0.3, r.y1 - inset), fill=False, cross_out=False)
    page.apply_redactions(images=0, graphics=0, text=0)
    text = it.get("text", "")
    if not text.strip():
        report.append({"text": it.get("original", ""), "how": "deleted"})
        return
    for xref, buf in fonts:
        try:
            font = mu.Font(fontbuffer=buf) if buf else None
        except Exception:
            font = None
        if font and covers(font, text):
            page.insert_font(fontname=f"E{xref}", fontbuffer=buf)
            page.insert_text(it["origin"], text, fontsize=it["size"], fontname=f"E{xref}", color=rgb(it.get("color")))
            report.append({"text": text, "how": "native", "font": it.get("font", "")})
            return
    flags = it.get("flags", 0)
    low = it.get("font", "").lower()
    fam = "mono" if flags & 8 or "courier" in low or "mono" in low else "serif" if flags & 4 else "sans"
    ff = pick_font(text, fam, bool(flags & 16) or "bold" in low, bool(flags & 2) or "italic" in low or "oblique" in low)
    put_text(page, it["origin"][0], it["origin"][1], text, it["size"], rgb(it.get("color")), ff)
    report.append({"text": text, "how": "substitute", "font": it.get("font", "")})


def apply_items(doc, page, items, author, report):
    # Removing content first keeps later additions out of reach of the redaction.
    for it in items:
        if it["type"] == "textedit":
            native_edit(doc, page, it, report)
    reds = [it for it in items if it["type"] == "redact"]
    for it in reds:
        page.add_redact_annot(mu.Rect(it["x"], it["y"], it["x"] + it["w"], it["y"] + it["h"]), fill=rgb(it.get("fill")), cross_out=False)
    if reds:
        page.apply_redactions(images=2, graphics=2, text=0)
    for it in items:
        t = it["type"]
        x, y, w, h = (float(it.get(k, 0)) for k in "xywh")
        op = float(it.get("opacity", 1))
        col = rgb(it.get("color"))
        if t == "text":
            size = float(it.get("size", 12))
            lines = it["text"].split("\n")
            if it.get("bg"):
                page.draw_rect(mu.Rect(x, y, x + w, y + h), color=None, fill=rgb(it["bg"]), fill_opacity=op)
            ff = pick_font(it["text"], it.get("font", "sans"), it.get("bold"), it.get("italic"))
            f = mu.Font(fontfile=ff)
            for i, line in enumerate(lines):
                lw = f.text_length(line, size)
                dx = {"center": (w - lw) / 2, "right": w - lw}.get(it.get("align"), 0)
                put_text(page, x + dx, y + size * (0.95 + 1.2 * i), line, size, col, ff, float(it.get("rotate", 0)), op, (x + w / 2, y + h / 2))
        elif t == "image":
            put_image(page, it["img"], x, y, w, h, float(it.get("rotate", 0)), op)
        elif t in ("rect", "ellipse"):
            sw = float(it.get("stroke", 2))
            kw = dict(color=col if sw > 0 else None, fill=rgb(it["fill"]) if it.get("fill") else None, width=sw, stroke_opacity=op, fill_opacity=op)
            (page.draw_rect if t == "rect" else page.draw_oval)(mu.Rect(x, y, x + w, y + h), **kw)
        elif t in ("line", "arrow"):
            a, b = mu.Point(it["x1"], it["y1"]), mu.Point(it["x2"], it["y2"])
            sw = float(it.get("stroke", 2))
            if t == "arrow" and abs(b - a) > 0:
                ang = math.atan2(b.y - a.y, b.x - a.x)
                head = max(8, sw * 4)
                wing = [mu.Point(b.x - head * math.cos(ang + s), b.y - head * math.sin(ang + s)) for s in (0.45, -0.45)]
                page.draw_polyline([wing[0], b, wing[1]], color=col, fill=col, width=0.5, closePath=True, stroke_opacity=op, fill_opacity=op)
                b = mu.Point(b.x - head * 0.8 * math.cos(ang), b.y - head * 0.8 * math.sin(ang))
            page.draw_line(a, b, color=col, width=sw, lineCap=0 if t == "arrow" else 1, stroke_opacity=op)
        elif t in ("highlight", "underline", "strike"):
            quads = [mu.Rect(q[0], q[1], q[0] + q[2], q[1] + q[3]).quad for q in it["rects"]]
            a = {"highlight": page.add_highlight_annot, "underline": page.add_underline_annot, "strike": page.add_strikeout_annot}[t](quads)
            a.set_colors(stroke=col)
            finish_annot(a, it, author)
        elif t == "ink":
            for s in it["points"]:
                if len(s) == 1:
                    s = s + [[s[0][0] + 0.1, s[0][1]]]
                page.draw_polyline([mu.Point(p) for p in s], color=col, width=float(it.get("stroke", 2)), lineCap=1, lineJoin=1, stroke_opacity=op)
        elif t == "note":
            a = page.add_text_annot((x, y), it.get("comment", ""), icon="Comment" if it.get("icon") == "comment" else "Note")
            a.set_colors(stroke=col)
            finish_annot(a, it, author)
        elif t == "stamp":
            ff = font_file("sans", True)
            f = mu.Font(fontfile=ff)
            pad = h * 0.18
            size = min((h - 2 * pad) / 0.95, (w - 2 * pad) / max(0.01, f.text_length(it["text"], 1)))
            piv = mu.Point(x + w / 2, y + h / 2)
            ang = float(it.get("rotate", 0))
            page.draw_rect(mu.Rect(x, y, x + w, y + h), color=col, width=max(1.2, h * 0.05), radius=0.12, stroke_opacity=op, morph=(piv, mu.Matrix(-ang)))
            put_text(page, piv.x - f.text_length(it["text"], size) / 2, piv.y + size * 0.35, it["text"], size, col, ff, ang, op, piv)
        elif t in ("formtext", "formdate", "formcheck"):
            wd = mu.Widget()
            wd.rect = mu.Rect(x, y, x + w, y + h)
            wd.field_name = (it.get("name") or t) + "_" + str(it.get("id", ""))
            wd.field_label = it.get("name") or None
            if t == "formcheck":
                wd.field_type = mu.PDF_WIDGET_TYPE_CHECKBOX
                wd.field_value = False
            else:
                wd.field_type = mu.PDF_WIDGET_TYPE_TEXT
                wd.field_value = it.get("value", "")
                wd.text_fontsize = min(12, max(6, h * 0.6))
                if t == "formdate":
                    wd.script_format = 'AFDate_FormatEx("dd/mm/yyyy");'
            wd.border_color, wd.border_width = (0.4, 0.45, 0.6), 0.75
            page.add_widget(wd)
        elif t not in ("textedit", "redact"):
            raise UserError(f"Unknown edit: {t}")


def corner(pos, W, H, w, h, m):
    x = m if "left" in pos else W - w - m if "right" in pos else (W - w) / 2
    y = m if "top" in pos else H - h - m if "bottom" in pos else (H - h) / 2
    return x, y


def stamp_pages(doc, o, indexes):
    size, col = float(o.get("size", 10)), rgb(o.get("colour", "#333333"))
    wm = o.get("wm", "none")
    wm_img = None
    if wm == "image" and o.get("wmImage"):
        from PIL import Image
        im = Image.open(o["wmImage"]).convert("RGBA")
        buf = io.BytesIO()
        im.save(buf, "PNG")
        wm_img = (im.width / im.height, buf.getvalue())
    total = len(indexes)
    for n, i in enumerate(indexes):
        page = doc[i]
        page.remove_rotation()
        page.wrap_contents()
        W, H = page.rect.width, page.rect.height
        ang, op = float(o.get("wmAngle", 0)), float(o.get("wmOpacity", 25)) / 100
        ww = W * float(o.get("wmSize", 60)) / 100
        if wm == "text" and o.get("wmText"):
            ff = pick_font(o["wmText"], "sans", True)
            unit = mu.Font(fontfile=ff).text_length(o["wmText"], 1)
            fs = ww / unit
            spots = [corner(o.get("wmPos", "center"), W, H, ww, fs, 24)] if o.get("wmPos") != "tile" else \
                [(cx * ww * 1.4 + (ww * 0.5 if r % 2 else 0), r * max(fs * 3, ww * 0.6)) for r in range(int(H / max(fs * 3, ww * 0.6)) + 1) for cx in range(-1, int(W / (ww * 1.4)) + 1)]
            for x, y in spots:
                put_text(page, x, y + fs * 0.8, o["wmText"], fs, rgb(o.get("wmColour", "#888888")), ff, -ang, op, (x + ww / 2, y + fs / 2))
        elif wm_img:
            hh = ww / wm_img[0]
            spots = [corner(o.get("wmPos", "center"), W, H, ww, hh, 24)] if o.get("wmPos") != "tile" else \
                [(cx * ww * 1.3, r * hh * 1.6) for r in range(int(H / (hh * 1.6)) + 1) for cx in range(int(W / (ww * 1.3)) + 1)]
            data = "data:x," + base64.b64encode(wm_img[1]).decode()
            for x, y in spots:
                put_image(page, data, x, y, ww, hh, -ang, op)
        num = int(o.get("first", 1)) + n
        label = {"n": f"{num}", "of": f"{num} of {int(o.get('first', 1)) + total - 1}", "page": f"Page {num}"}.get(o.get("numbers", "none"), "")
        for text, pos in ((o.get("header"), "top"), (o.get("footer"), "bottom"), (label, o.get("numPos", "bottom"))):
            if not text:
                continue
            ff = pick_font(text)
            w = mu.Font(fontfile=ff).text_length(text, size)
            x, y = corner(pos, W, H, w, size, 22)
            if text is label and pos == "bottom" and o.get("footer"):
                y += size * 1.3  # A centred number sits under a centred footer rather than on it.
            put_text(page, x, y + size * 0.8, text, size, col, ff)
        progress(90 * (n + 1) / total)


def refit(doc, i, w, h):
    """Redraws page i, scaled to fit and centred, on a new page of w x h."""
    one = mu.open()
    one.insert_pdf(doc, from_page=i, to_page=i)
    one.bake()
    out = mu.open()
    p = out.new_page(width=w, height=h)
    p.show_pdf_page(p.rect, one, 0)
    doc.insert_pdf(out, start_at=i)
    doc.delete_page(i + 1)


def edit(a):
    doc = load(a["inputs"][0], a.get("password"))
    signed = is_signed(doc)
    spec, report = a["spec"], []
    originals = doc.page_count
    order, seen = [], set()
    others = {}
    entries = spec["pages"]
    if not entries:
        raise UserError("A PDF needs at least one page.")
    # Give every entry its own physical page before touching any, so duplicates stay independent.
    for e in entries:
        src = e.get("src", "orig")
        if src == "blank":
            doc.new_page(width=float(e.get("w", 595)), height=float(e.get("h", 842)))
            order.append(doc.page_count - 1)
        elif src == "file":
            k = e["file"]
            if k not in others:
                others[k] = load(a["inputs"][k])
            doc.insert_pdf(others[k], from_page=e["page"], to_page=e["page"])
            order.append(doc.page_count - 1)
        else:
            p = int(e["page"])
            if not 0 <= p < originals:
                raise UserError("The page list does not match this PDF.")
            if p in seen:
                doc.fullcopy_page(p)
                order.append(doc.page_count - 1)
            else:
                seen.add(p)
                order.append(p)
    for n, (e, i) in enumerate(zip(entries, order)):
        page = doc[i]
        if e.get("items"):
            page.remove_rotation()
            page.wrap_contents()
            apply_items(doc, page, e["items"], spec.get("author", ""), report)
        c = e.get("crop")
        if c:
            page.remove_rotation()
            r, base = page.rect, page.cropbox
            page.set_cropbox(mu.Rect(base.x0 + c["x"] * r.width, base.y0 + c["y"] * r.height, base.x0 + (c["x"] + c["w"]) * r.width, base.y0 + (c["y"] + c["h"]) * r.height))
        if e.get("rotate"):
            page.set_rotation((page.rotation + int(e["rotate"])) % 360)
        progress(70 * (n + 1) / len(entries), "Applying edits")
    if order != list(range(doc.page_count)):
        doc.select(order)
    for n, e in enumerate(entries):
        if e.get("size"):
            w, h = SIZES[e["size"]]
            r = doc[n].rect
            refit(doc, n, *((h, w) if r.width > r.height else (w, h)))
    if spec.get("stamp"):
        from_pages = list(range(doc.page_count))
        stamp_pages(doc, spec["stamp"], from_pages)
    if spec.get("title") is not None:
        doc.set_metadata({**doc.metadata, "title": spec["title"]})
    progress(92, "Saving")
    save(doc, a["out"], encryption=mu.PDF_ENCRYPT_KEEP)
    return {"pages": doc.page_count, "edits": report, "brokeSignature": signed}


def inspect(a):
    doc = load(a["inputs"][0], a.get("password"))
    if a.get("page") is None:
        m = doc.metadata or {}
        return {"pages": doc.page_count, "metadata": {k: v for k, v in m.items() if v}, "encrypted": bool(m.get("encryption")), "signed": is_signed(doc),
                "forms": bool(doc.is_form_pdf), "permissions": {"print": bool(doc.permissions & mu.PDF_PERM_PRINT), "copy": bool(doc.permissions & mu.PDF_PERM_COPY), "edit": bool(doc.permissions & mu.PDF_PERM_MODIFY)}}
    if not 0 <= int(a["page"]) < doc.page_count:
        raise UserError("That page does not exist.")
    page = doc[int(a["page"])]
    page.remove_rotation()
    embedded = {}
    for f in doc.get_page_fonts(page.number, full=True):
        try:
            buf = doc.extract_font(f[0])[3]
            embedded[font_key(f[3])] = mu.Font(fontbuffer=buf) if buf else None
        except Exception:
            embedded[font_key(f[3])] = None
    spans = []
    for b in page.get_text("dict", flags=mu.TEXTFLAGS_DICT & ~mu.TEXT_PRESERVE_IMAGES)["blocks"]:
        for ln in b.get("lines", []):
            if abs(ln["dir"][0] - 1) > 0.01:
                continue  # Turned text cannot be rebuilt reliably.
            for s in ln["spans"]:
                if s["text"].strip():
                    f = embedded.get(font_key(s["font"]))
                    spans.append({"text": s["text"], "bbox": [round(v, 2) for v in s["bbox"]], "origin": s["origin"], "size": round(s["size"], 2), "font": s["font"],
                                  "flags": s["flags"], "color": "#%06x" % s["color"], "native": bool(f and covers(f, s["text"]))})
    return {"spans": spans[:5000]}


def merge(a):
    out, toc = mu.open(), []
    for n, (p, name) in enumerate(zip(a["inputs"], a["names"])):
        d = load(p, name=name)
        start = out.page_count
        t = d.get_toc()
        out.insert_pdf(d)
        toc.append([1, name, start + 1])
        toc += [[lv + 1, title, pg + start if pg > 0 else pg] for lv, title, pg in t]
        progress(90 * (n + 1) / len(a["inputs"]), name)
    try:
        out.set_toc(toc)
    except Exception:
        pass  # Broken bookmarks in a source file should not stop the merge.
    save(out, a["out"])
    return {"pages": out.page_count}


def split(a):
    """a.groups: list of page-index lists, one output each."""
    doc = load(a["inputs"][0], a.get("password"))
    outs = []
    for n, g in enumerate(a["groups"]):
        d = mu.open()
        i = 0
        while i < len(g):
            j = i
            while j + 1 < len(g) and g[j + 1] == g[j] + 1:
                j += 1
            d.insert_pdf(doc, from_page=g[i], to_page=g[j])
            i = j + 1
        p = f'{a["outDir"]}/{n}.pdf'
        save(d, p)
        outs.append(p)
        progress(95 * (n + 1) / len(a["groups"]))
    return {"files": outs}


def count(a):
    return {"pages": load(a["inputs"][0], a.get("password")).page_count}


def compress(a):
    doc = load(a["inputs"][0], a.get("password"))
    signed = is_signed(doc)
    if a["dpi"]:
        progress(10, "Compressing images")
        doc.rewrite_images(dpi_threshold=int(a["dpi"] * 1.15) + 1, dpi_target=int(a["dpi"]), quality=int(a["q"]), bitonal=False, set_to_gray=bool(a.get("grey")))
    if a.get("grey"):
        progress(60, "Converting to grayscale")
        doc.recolor(1)
    progress(75, "Rebuilding")
    try:
        doc.subset_fonts()
    except Exception:
        pass
    doc.save(a["out"], garbage=4, deflate=True, deflate_images=True, deflate_fonts=True, use_objstms=1, clean=False)
    return {"brokeSignature": signed}


def stamp(a):
    doc = load(a["inputs"][0], a.get("password"))
    stamp_pages(doc, a, a["indexes"])
    save(doc, a["out"], encryption=mu.PDF_ENCRYPT_KEEP)


def resize(a):
    doc = load(a["inputs"][0], a.get("password"))
    out = mu.open()
    doc.bake()
    w, h = SIZES[a["size"]]
    for p in doc:
        land = a["orientation"] == "landscape" or (a["orientation"] == "auto" and p.rect.width > p.rect.height)
        n = out.new_page(width=h if land else w, height=w if land else h)
        n.show_pdf_page(n.rect, doc, p.number)
        progress(90 * (p.number + 1) / doc.page_count)
    save(out, a["out"])


def from_images(a):
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = 400_000_000
    out = mu.open()
    for n, im in enumerate(a["images"]):
        with Image.open(im["path"]) as pic:
            iw, ih = pic.size
        if a.get("size", "fit") == "fit":
            dpi = im.get("dpi") or 96
            k = min(72 / dpi, 14400 / max(iw, ih))
            page = out.new_page(width=max(3, iw * k), height=max(3, ih * k))
            box = page.rect
        else:
            w, h = SIZES[a["size"]]
            if a["orientation"] == "landscape" or (a["orientation"] == "auto" and iw > ih):
                w, h = h, w
            page = out.new_page(width=w, height=h)
            m = min(a.get("margin", 0) * 72 / 25.4, min(w, h) / 2 - 10)
            box = page.rect + (m, m, -m, -m)
        page.insert_image(box, filename=im["path"])
        progress(90 * (n + 1) / len(a["images"]))
    out.save(a["out"], deflate=True, garbage=2)
    return {"pages": out.page_count}


def ocr_pdf(a):
    """Lays invisible, correctly sized text over each recognised word so the scan can be searched and copied."""
    if a["source"].endswith(".pdf"):
        doc = load(a["source"], a.get("password"))
    else:
        from_images({"images": [{"path": a["source"], "dpi": a.get("dpi")}], "out": a["out"] + ".tmp"})
        doc = mu.open(a["out"] + ".tmp", filetype="pdf")
    for n, pg in enumerate(a["pages"]):
        page = doc[pg["page"]]
        page.remove_rotation()
        page.wrap_contents()
        W, H = page.rect.width, page.rect.height
        for ln in pg["lines"]:
            for w in ln["words"]:
                text = w["t"].strip()
                if not text:
                    continue
                ff = pick_font(text)
                f = mu.Font(fontfile=ff)
                bh = max(1.0, w["h"] * H)
                size = bh * 0.95
                length = f.text_length(text, size) or 1
                x, y = w["x"] * W, (w["y"] + w["h"]) * H - bh * 0.15
                name = "F" + re.sub(r"\W", "", os.path.basename(ff))[:40]
                page.insert_text((x, y), text + " ", fontsize=size, fontname=name, fontfile=ff, render_mode=3, morph=(mu.Point(x, y), mu.Matrix(w["w"] * W / length, 1)))
        progress(90 * (n + 1) / len(a["pages"]))
    save(doc, a["out"])


def ocr_docx(a):
    import docx
    d = docx.Document()
    for n, pg in enumerate(a["pages"]):
        if n:
            d.add_page_break()
        para, last = None, None
        for ln in pg["lines"]:
            text = " ".join(w["t"] for w in ln["words"]).strip()
            if not text:
                continue
            if para is None or ln["block"] != last:
                para = d.add_paragraph(text)
            else:
                para.add_run(" " + text)
            last = ln["block"]
    d.save(a["out"])


def finalise(a):
    """Burns completed fields into the document and appends the signing record."""
    doc = load(a["inputs"][0])
    by_page = {}
    for f in a["fields"]:
        by_page.setdefault(int(f["page"]), []).append(f)
    for i, fs in by_page.items():
        page = doc[i]
        page.remove_rotation()
        page.wrap_contents()
        for f in fs:
            v, x, y, w, h = f.get("value"), *(float(f[k]) for k in "xywh")
            if f["type"] in ("signature", "initials"):
                if v:
                    from PIL import Image
                    im = Image.open(io.BytesIO(decode_image(v)))
                    k = min(w / im.width, h / im.height)
                    put_image(page, v, x + (w - im.width * k) / 2, y + (h - im.height * k) / 2, im.width * k, im.height * k)
            elif f["type"] == "checkbox":
                s = min(w, h)
                page.draw_rect(mu.Rect(x, y, x + s, y + s), color=(0.2, 0.2, 0.25), width=0.8)
                if v == "true":
                    page.draw_polyline([(x + s * .2, y + s * .5), (x + s * .42, y + s * .75), (x + s * .82, y + s * .25)], color=(0.05, 0.1, 0.45), width=max(1, s * .1))
            elif v:
                ff = pick_font(v)
                size = min(h * 0.7, 12)
                size = min(size, size * w / max(1, mu.Font(fontfile=ff).text_length(v, size)))
                put_text(page, x + 1, y + h / 2 + size * 0.35, v, size, (0.05, 0.05, 0.1), ff)
    if a.get("audit"):
        audit_page(doc, a["audit"])
    doc.set_metadata({**(doc.metadata or {}), "title": a.get("title") or ""})
    save(doc, a["out"])


def audit_page(doc, au):
    reg, bold = font_file(), font_file("sans", True)
    page, y = doc.new_page(width=595, height=842), 60

    def line(text, size=9, ff=reg, col=(0.15, 0.16, 0.2), x=50, gap=1.55):
        nonlocal page, y
        f = mu.Font(fontfile=ff)
        words, cur, rows = text.split(" "), "", []
        for wd in words:
            if f.text_length((cur + " " + wd).strip(), size) > 545 - x and cur:
                rows.append(cur)
                cur = wd
            else:
                cur = (cur + " " + wd).strip()
        for r in rows + [cur]:
            if y > 800:
                page, y = doc.new_page(width=595, height=842), 50
            put_text(page, x, y, r, size, col, pick_font(r) if ff == reg else ff)
            y += size * gap

    line("Signing record", 20, bold)
    line(au["title"], 11)
    y += 6
    line(au["statement"], 8.5, col=(0.4, 0.42, 0.48))
    y += 8
    for k, v in au["facts"]:
        line(k, 8, bold, (0.4, 0.42, 0.48), gap=1.4)
        line(v, 9)
        y += 3
    y += 8
    line("People", 13, bold)
    for p in au["people"]:
        line(p[0], 10, bold)
        line(p[1], 8.5)
        y += 4
    y += 8
    line("History", 13, bold)
    for e in au["events"]:
        line(e, 8.2)


main({"edit": edit, "inspect": inspect, "merge": merge, "split": split, "count": count, "compress": compress, "stamp": stamp, "resize": resize, "images": from_images,
      "ocr_pdf": ocr_pdf, "ocr_docx": ocr_docx, "finalise": finalise})
