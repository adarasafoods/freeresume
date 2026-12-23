"""Subject cut-out with a local ONNX segmentation model (IS-Net). Nothing leaves the machine."""
import numpy as np

from common import main, progress


def remove(a):
    import onnxruntime as ort
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = 400_000_000
    im = Image.open(a["input"]).convert("RGBA")
    small = im.convert("RGB").resize((1024, 1024), Image.BILINEAR)
    x = ((np.asarray(small, np.float32) - 128) / 256).transpose(2, 0, 1)[None]
    progress(20, "Finding the subject")
    so = ort.SessionOptions()
    so.intra_op_num_threads = a.get("threads", 2)
    s = ort.InferenceSession(a["model"], so, providers=["CPUExecutionProvider"])
    m = np.squeeze(s.run(None, {s.get_inputs()[0].name: x})[0])
    mask = Image.fromarray((np.clip(m, 0, 1) * 255).astype(np.uint8)).resize(im.size, Image.BILINEAR)
    progress(80, "Cutting out")
    alpha = np.minimum(np.asarray(mask), np.asarray(im.getchannel("A")))
    im.putalpha(Image.fromarray(alpha))
    im.save(a["out"], compress_level=1)
    return {"subject": float((alpha > 128).mean())}


main({"remove": remove})
