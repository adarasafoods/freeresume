"""Certificate signatures (PAdES) with pyHanko. Passphrases and keys arrive on stdin, never in the command line."""
import base64
import datetime
import io
import os

from common import UserError, main


def make_cert(a):
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.hazmat.primitives.serialization import pkcs12
    from cryptography.x509.oid import NameOID
    key = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    attrs = [x509.NameAttribute(NameOID.COMMON_NAME, a["name"][:64])]
    if a.get("company"):
        attrs.append(x509.NameAttribute(NameOID.ORGANIZATION_NAME, a["company"][:64]))
    if a.get("email"):
        attrs.append(x509.NameAttribute(NameOID.EMAIL_ADDRESS, a["email"]))
    name, now = x509.Name(attrs), datetime.datetime.now(datetime.timezone.utc)
    end = now + datetime.timedelta(days=365 * 3)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(now - datetime.timedelta(minutes=5)).not_valid_after(end)
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), True)
            .add_extension(x509.KeyUsage(True, True, False, False, False, False, False, False, False), True)
            .sign(key, hashes.SHA256()))
    p12 = pkcs12.serialize_key_and_certificates(a["name"].encode()[:60], key, cert, None, serialization.BestAvailableEncryption(a["pass"].encode()))
    return {"p12": base64.b64encode(p12).decode(), **describe(cert)}


def describe(cert):
    return {"subject": cert.subject.rfc4514_string(), "issuer": cert.issuer.rfc4514_string(), "notAfter": int(cert.not_valid_after_utc.timestamp() * 1000), "selfSigned": cert.subject == cert.issuer}


def read_cert(a):
    from cryptography.hazmat.primitives.serialization import pkcs12
    try:
        key, cert, _ = pkcs12.load_key_and_certificates(base64.b64decode(a["p12"]), a["pass"].encode() or None)
    except Exception:
        raise UserError("That certificate could not be opened. Check the password, and that it is a .p12 or .pfx file.")
    if not key or not cert:
        raise UserError("The file has no private key, so it cannot sign.")
    if cert.not_valid_after_utc < datetime.datetime.now(datetime.timezone.utc):
        raise UserError("That certificate has expired.")
    return describe(cert)


def sign(a):
    from pyhanko import stamp
    from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
    from pyhanko.sign import fields, signers, timestamps
    p12 = os.path.join(a["dir"], "signer.p12")
    with open(p12, "wb") as f:
        f.write(base64.b64decode(a["p12"]))
    try:
        signer = signers.SimpleSigner.load_pkcs12(p12, passphrase=a["pass"].encode())
    finally:
        os.remove(p12)
    if signer is None:
        raise UserError("The certificate could not be opened.")
    with open(a["input"], "rb") as f:
        w = IncrementalPdfFileWriter(f, strict=False)
        if w.prev.encrypted:
            raise UserError("Unlock this PDF before signing it.")
        n = 1 + len(w.prev.embedded_signatures)
        field, style = f"OrbitSignature{n}", None
        spec = fields.SigFieldSpec(field)
        if a.get("visible"):
            pages = int(w.root["/Pages"]["/Count"])
            page = w.root["/Pages"]
            box = (36, 24, 276, 74) if n == 1 else (36 + 250 * ((n - 1) % 2), 24 + 56 * ((n - 1) // 2), 276 + 250 * ((n - 1) % 2), 74 + 56 * ((n - 1) // 2))
            spec = fields.SigFieldSpec(field, on_page=pages - 1, box=box)
            style = stamp.TextStampStyle(stamp_text="Digitally signed by %(signer)s\nDate: %(ts)s", border_width=1)
        fields.append_signature_field(w, spec)
        meta = signers.PdfSignatureMetadata(field_name=field, reason=a.get("reason") or None, location=a.get("location") or None, subfilter=fields.SigSeedSubFilter.PADES)
        tsa = timestamps.HTTPTimeStamper(a["tsa"]) if a.get("tsa") else None
        try:
            out = signers.PdfSigner(meta, signer=signer, stamp_style=style, timestamper=tsa).sign_pdf(w)
        except timestamps.TimestampRequestError:
            raise UserError("The timestamp server did not answer. Try again, or clear ORBIT_TSA_URL.")
    with open(a["out"], "wb") as f:
        f.write(out.getbuffer())
    return {"timestamped": bool(tsa)}


def validate(a):
    import logging
    logging.disable(logging.CRITICAL)
    from pyhanko.pdf_utils.reader import PdfFileReader
    from pyhanko.sign.validation import validate_pdf_signature
    from pyhanko_certvalidator import ValidationContext
    from cryptography import x509
    from pyhanko.keys import load_cert_from_pemder
    roots = []
    folder = a.get("roots")
    if folder and os.path.isdir(folder):
        for n in os.listdir(folder):
            try:
                roots.append(load_cert_from_pemder(os.path.join(folder, n)))
            except Exception:
                pass
    with open(a["input"], "rb") as f:
        try:
            r = PdfFileReader(io.BytesIO(f.read()), strict=False)
            sigs = r.embedded_signatures
        except Exception:
            raise UserError("This PDF could not be read. If it is locked, unlock it first.")
        res = []
        for s in sigs:
            vc = ValidationContext(trust_roots=roots, allow_fetching=False)
            try:
                st = validate_pdf_signature(s, signer_validation_context=vc)
                cov = str(getattr(st.coverage, "name", st.coverage))
                level = str(getattr(st.modification_level, "name", st.modification_level))
                c = x509.load_der_x509_certificate(st.signing_cert.dump())
                res.append({"field": s.field_name, "signer": st.signing_cert.subject.human_friendly, "issuer": st.signing_cert.issuer.human_friendly, "intact": bool(st.intact), "valid": bool(st.valid),
                            "trusted": bool(st.trusted), "selfSigned": c.subject == c.issuer, "notAfter": c.not_valid_after_utc.isoformat(), "wholeFile": cov == "ENTIRE_FILE", "modification": level,
                            "changedAfter": level == "OTHER", "time": st.signer_reported_dt.isoformat() if st.signer_reported_dt else None, "timestamped": st.timestamp_validity is not None})
            except Exception as e:
                res.append({"field": s.field_name, "intact": False, "valid": False, "trusted": False, "error": str(e)[:200] or type(e).__name__})
    return {"signatures": res}


main({"make": make_cert, "read": read_cert, "sign": sign, "validate": validate})
