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
import re
import secrets

import pyotp
from cryptography.fernet import Fernet
from django.conf import settings
from django.utils import timezone

#: Roles whose members are required to enroll in TOTP 2FA.
STAFF_ROLES_FOR_2FA = frozenset({
    'administrator', 'service_lead', 'it_agent', 'it_noc_intern',
    'designated_approver', 'content_editor',
})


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


# ---------------------------------------------------------------------------
# Enrollment & verification service layer
# ---------------------------------------------------------------------------

BACKUP_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
BACKUP_CODE_COUNT = 8
BACKUP_CODE_LENGTH = 10

ISSUER_NAME = 'IIC IT Helpdesk'


def begin_enrollment(user) -> str:
    """
    Start (or restart) TOTP enrollment for *user*: generate a fresh
    base32 secret, store it Fernet-encrypted on a TwoFactorConfig row
    (is_enabled stays False until confirm), and return the provisioning
    URI for QR-code display.
    """
    from .models import TwoFactorConfig

    secret = pyotp.random_base32()
    config, _created = TwoFactorConfig.objects.get_or_create(user=user)
    config.totp_secret = encrypt_secret(secret)
    config.is_enabled = False
    config.save(update_fields=['totp_secret', 'is_enabled'])
    return pyotp.totp.TOTP(secret).provisioning_uri(
        name=user.email, issuer_name=ISSUER_NAME
    )


def confirm_enrollment(user, otp: str):
    """
    Confirm enrollment with a valid OTP.  On success enable 2FA and
    return the list of 8 plaintext backup codes (the ONLY place they
    ever appear unhashed).  Return None when the code is invalid.
    """
    from .models import TwoFactorBackupCode, TwoFactorConfig

    try:
        config = TwoFactorConfig.objects.get(user=user)
    except TwoFactorConfig.DoesNotExist:
        return None
    if config.is_enabled:
        return None
    totp = pyotp.TOTP(decrypt_secret(config.totp_secret))
    if not totp.verify(otp, valid_window=1):
        return None

    config.is_enabled = True
    config.confirmed_at = timezone.now()
    config.save(update_fields=['is_enabled', 'confirmed_at'])

    # Fresh set of backup codes on every (re-)enrollment.
    TwoFactorBackupCode.objects.filter(user=user).delete()
    plain_codes = []
    for _ in range(BACKUP_CODE_COUNT):
        raw = ''.join(secrets.choice(BACKUP_CODE_ALPHABET)
                      for _ in range(BACKUP_CODE_LENGTH))
        TwoFactorBackupCode.objects.create(
            user=user, code=TwoFactorBackupCode.hash_code(raw)
        )
        plain_codes.append(raw)
    return plain_codes


def verify_totp(user, otp: str) -> bool:
    """Verify a TOTP code for an enrolled user; refresh last_verified_at."""
    from .models import TwoFactorConfig

    try:
        config = TwoFactorConfig.objects.get(user=user, is_enabled=True)
    except TwoFactorConfig.DoesNotExist:
        return False
    totp = pyotp.TOTP(decrypt_secret(config.totp_secret))
    if not totp.verify(otp, valid_window=1):
        return False
    TwoFactorConfig.objects.filter(pk=config.pk).update(
        last_verified_at=timezone.now()
    )
    return True


def verify_backup_code(user, code: str) -> bool:
    """Consume a single-use backup code; True when a fresh match was found."""
    from .models import TwoFactorBackupCode

    digest = TwoFactorBackupCode.hash_code((code or '').strip().upper())
    match = (
        TwoFactorBackupCode.objects
        .filter(user=user, is_used=False, code=digest)
        .first()
    )
    if match is None:
        return False
    match.is_used = True
    match.used_at = timezone.now()
    match.save(update_fields=['is_used', 'used_at'])
    return True


def disable_2fa(user) -> None:
    """Remove all 2FA state for *user* (config, codes, pending logins)."""
    from .models import (TwoFactorBackupCode, TwoFactorConfig,
                         TwoFactorPendingLogin)

    TwoFactorConfig.objects.filter(user=user).delete()
    TwoFactorBackupCode.objects.filter(user=user).delete()
    TwoFactorPendingLogin.objects.filter(user=user).delete()


def audit(actor, target, action: str, reason: str = ''):
    """Append an immutable TwoFactorAuditEvent row."""
    from .models import TwoFactorAuditEvent

    return TwoFactorAuditEvent.objects.create(
        actor=actor, target=target, action=action, reason=reason[:500]
    )


# ---------------------------------------------------------------------------
# Known-device tracking
# ---------------------------------------------------------------------------

def _hash_fingerprint(fingerprint) -> str:
    """SHA-256 hex of the FingerprintJS visitorId ('' for empty input)."""
    fingerprint = (fingerprint or '').strip()
    if not fingerprint:
        return ''
    return hashlib.sha256(fingerprint.encode()).hexdigest()


def _normalized_cookie(cookie) -> str:
    """Cookie UUID as a normalised string ('' for missing/blank)."""
    cookie = (cookie or '').strip()
    if not cookie:
        return ''
    try:
        import uuid as _uuid
        return str(_uuid.UUID(cookie))
    except (ValueError, AttributeError, TypeError):
        return ''


def is_device_known(user, cookie_uuid, fingerprint) -> bool:
    """True when an active (non-revoked) UserDevice matches the cookie or
    the browser fingerprint."""
    from django.db.models import Q
    from .models import UserDevice

    cookie = _normalized_cookie(cookie_uuid)
    fp_hash = _hash_fingerprint(fingerprint)
    if not cookie and not fp_hash:
        return False
    # Known when EITHER identifier matches an active (non-revoked) device.
    or_lookup = Q()
    if cookie:
        or_lookup |= Q(cookie_id=cookie)
    if fp_hash:
        or_lookup |= Q(fingerprint_hash=fp_hash)
    return UserDevice.objects.filter(
        user=user, is_revoked=False
    ).filter(or_lookup).exists()


def register_device(user, cookie_uuid, fingerprint, user_agent: str, ip):
    """Create/refresh the UserDevice row for this (user, cookie) pair."""
    from .models import UserDevice

    cookie = _normalized_cookie(cookie_uuid)
    fp_hash = _hash_fingerprint(fingerprint)
    if not cookie:
        return None
    device, _created = UserDevice.objects.get_or_create(
        user=user, cookie_id=cookie
    )
    device.fingerprint_hash = fp_hash
    device.user_agent_summary = parse_user_agent(user_agent)[:100]
    device.ip_address = ip or None
    # NOTE: is_revoked is intentionally left untouched — a device distrusted
    # by its owner or an admin must NOT silently become trusted again just
    # because the user signed in from it.
    device.save()
    return device


# ---------------------------------------------------------------------------
# User-agent parsing (no external library)
# ---------------------------------------------------------------------------

_UA_BROWSER_RULES = [
    # (regex, display) — order matters: most-specific first.
    (re.compile(r'Edg(?:e|A|iOS)?/([\d.]+)'),   'Edge'),
    (re.compile(r'OPR/([\d.]+)'),              'Opera'),
    (re.compile(r'SamsungBrowser/([\d.]+)'),   'Samsung Internet'),
    (re.compile(r'Firefox/([\d.]+)'),          'Firefox'),
    (re.compile(r'Chrome/([\d.]+)'),            'Chrome'),
    (re.compile(r'Version/([\d.]+).*Safari/'),  'Safari'),
]

_UA_OS_RULES = [
    (re.compile(r'Windows NT 10\.[1-9]'), 'Windows 11'),
    (re.compile(r'Windows NT 10\.0'),      'Windows 10'),
    (re.compile(r'Windows NT 6\.3'),        'Windows 8.1'),
    (re.compile(r'Windows NT 6\.[12]'),     'Windows 8'),
    (re.compile(r'Windows NT 6\.0'),        'Windows 7'),
    (re.compile(r'Windows Phone'),          'Windows Phone'),
    (re.compile(r'iPhone'),                 'iPhone'),
    (re.compile(r'iPad'),                   'iPad'),
    (re.compile(r'Android ([\d.]+)'),        'Android'),
    (re.compile(r'Mac OS X ([\d_.]+)'),      'macOS'),
    (re.compile(r'CrOS'),                   'ChromeOS'),
    (re.compile(r'Linux'),                   'Linux'),
]


def parse_user_agent(ua_string: str) -> str:
    """Return a human summary like 'Chrome · Windows 11'."""
    ua = ua_string or ''
    browser = ''
    for rule, label in _UA_BROWSER_RULES:
        match = rule.search(ua)
        if match:
            version = match.group(1).split('.')[0]
            browser = f'{label} {version}' if version.isdigit() else label
            break
    os_name = ''
    for rule, label in _UA_OS_RULES:
        match = rule.search(ua)
        if match:
            os_name = label
            break
    if browser and os_name:
        return f'{browser} · {os_name}'
    if browser:
        return browser
    if os_name:
        return os_name
    return 'Unknown browser/device'


# ---------------------------------------------------------------------------
# New-device login email
# ---------------------------------------------------------------------------

def queue_new_device_email(user, device_summary: str, ip) -> None:
    """Queue the new_device_login notification via NotificationOutbox.

    Never sends synchronously — send_event only writes outbox rows for
    email channels and dispatches webhooks in daemon threads.
    """
    from .notifications import send_event
    from .signals import get_helpdesk_url, get_support_email

    send_event('new_device_login', {
        'to_email':       user.email,
        'requester_email': user.email,
        'user_name':      user.get_full_name() or user.username,
        'device_summary': device_summary,
        'login_time':     timezone.now().strftime('%d %B %Y, %H:%M %Z'),
        'ip_address':      ip or 'unknown',
        'helpdesk_url':   get_helpdesk_url(),
        'support_email':  get_support_email(),
    })

