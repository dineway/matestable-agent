"""Verify v2/v3/v4/v5/v6 archive bytes and a handoff signature; does not authorize custody."""

import base64
import hashlib
import json
import sys

import rfc8785
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, utils


def decode64(value):
    return base64.b64decode(value + "=" * (-len(value) % 4), altchars=b"-_", validate=True)


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON member")
        result[key] = value
    return result


def verify(document):
    archive = document["archive"]
    if archive.get("format") != "matie-taste" or archive.get("version") not in (2, 3, 4, 5, 6):
        raise ValueError("This example verifies version-2, version-3 version-4, version-5 and version-6 Taste archives only")
    canonical = rfc8785.dumps(archive)
    if len(canonical) > (32_000_000 if archive["version"] >= 5 else 8_000_000 if "history" in archive else 1_500_000):
        raise ValueError("Archive exceeds the transfer limit")
    if archive["version"] >= 5:
        for avatar in archive["avatars"]:
            file = avatar["file"]
            decoded = base64.b64decode(file["data"], validate=True)
            if (base64.b64encode(decoded).decode("ascii") != file["data"] or
                    len(decoded) != file["size"] or
                    hashlib.sha256(decoded).hexdigest() != file["sha256"]):
                raise ValueError("Avatar file bytes do not match their manifest")
    if archive["version"] == 6:
        for file in archive["transcripts"]["files"]:
            decoded = base64.b64decode(file["data"], validate=True)
            if (base64.b64encode(decoded).decode("ascii") != file["data"] or
                    len(decoded) != file["size"] or
                    hashlib.sha256(decoded).hexdigest() != file["sha256"]):
                raise ValueError("Original attachment bytes do not match their manifest")
    digest = hashlib.sha256(canonical).hexdigest()
    if digest != document["digest"]:
        raise ValueError("Archive digest does not match")
    if "canonical" in document and canonical != document["canonical"].encode("utf-8"):
        raise ValueError("Canonical bytes do not match the fixture")
    release = document.get("release")
    if release is not None:
        handoff = archive["handoff"]
        if not handoff or (release["transferId"], release["digest"], release["destination"]) != (
            handoff["id"], digest, handoff["destination"]
        ):
            raise ValueError("Release belongs to another handoff")
        jwk = handoff["publicKey"]
        if (jwk["kty"], jwk["crv"]) != ("EC", "P-256"):
            raise ValueError("Unsupported verification key")
        key = ec.EllipticCurvePublicNumbers(
            int.from_bytes(decode64(jwk["x"]), "big"),
            int.from_bytes(decode64(jwk["y"]), "big"), ec.SECP256R1()
        ).public_key()
        raw = decode64(release["signature"])
        if len(raw) != 64:
            raise ValueError("Use the 64-byte Web Crypto r || s signature")
        signature = utils.encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big"))
        payload = json.dumps([
            "matie-taste-release-v1", release["transferId"], digest,
            release["destination"], release["issuedAt"],
        ], ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        key.verify(signature, payload, ec.ECDSA(hashes.SHA256()))
    return {"digest": digest, "signatureVerified": release is not None}


if __name__ == "__main__":
    raw = sys.stdin.buffer.read(80_000_001)
    if len(raw) > 80_000_000:
        raise ValueError("Verification envelope is too large")
    data = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_object)
    documents = data["vectors"] if data.get("format") == "matie-archive-conformance/1" else [data]
    print(json.dumps([verify(document) for document in documents]))
