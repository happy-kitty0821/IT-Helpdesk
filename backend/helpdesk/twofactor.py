"""
helpdesk.twofactor
════════════════════
Crypto helpers for TOTP two-factor authentication.

The user's base32 TOTP secret is stored on TwoFactorConfig encrypted
with Fernet (symmetric, authenticated).  The key comes from the
TWOFACTOR_ENC_KEY setting when set; otherwise it is deterministically
derived from DJANGO_SECRET_KEY so a default deployment works without
extra configuration (rotating DJANGO_SECRET_KEY invalidates stored
secrets — set TWOFACTOR_ENC_KEY explicitly in production).

The plaintext secret must never be logged or persisted.
"""

import base64
import hashlib
import hmac

from cryptography.fernet import Fernet

from django.conf import settings


def _encryption_key() -> bytes:
    """
    Return the Fernet key bytes.

    Priority:
    1. settings.TWOFACTOR_ENC_KEY (base64-encoded Fernet key)
    2. HMAC-SHA256(DJANGO_SECRET_KEY, b'twofactor-secret-encryption-v1')
       base64url-encoded — the derived-key fallback.
    """
    explicit = getattr(settings, 'TWOFACTOR_ENC_KEY', '')
    if explicit:
        return explicit.encode()
    derived = hmac.new(
        settings.SECRET_KEY.encode(),
        b'twofactor-secret-encryption-v1',
        hashlib.sha256,
    ).digest()
    return base64.urlsafe_b64encode(derived)


def encrypt_secret(plaintext_b32: str) -> str:
    """Encrypt a base32 TOTP secret, returning the Fernet token as text."""
    return Fernet(_encryption_key()).encrypt(plaintext_b32.encode()).decode()


def decrypt_secret(blob: str) -> str:
    """Decrypt a Fernet token back to the base32 TOTP secret."""
    return Fernet(_encryption_key()).decrypt(blob.encode()).decode()
