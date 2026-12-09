import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone


class RoleChoices(models.TextChoices):
    VISITOR = 'visitor', 'Visitor'
    STUDENT = 'student', 'Student'
    FACULTY_STAFF = 'faculty_staff', 'Faculty and Staff'
    IT_AGENT = 'it_agent', 'IT Agent'
    IT_NOC_INTERN = 'it_noc_intern', 'IT NOC Intern'
    SERVICE_LEAD = 'service_lead', 'Service Lead'
    DESIGNATED_APPROVER = 'designated_approver', 'Designated Approver'
    CONTENT_EDITOR = 'content_editor', 'Content Editor'
    ADMINISTRATOR = 'administrator', 'Administrator'


class ServiceCategory(models.Model):
    class Audience(models.TextChoices):
        PUBLIC = 'public', 'Public'
        STUDENT = 'student', 'Students'
        STAFF = 'staff', 'Faculty and staff'
        ALL = 'all', 'Students and staff'

    name = models.CharField(max_length=100)
    slug = models.SlugField(unique=True)
    summary = models.CharField(max_length=240)
    audience = models.CharField(max_length=20, choices=Audience.choices, default=Audience.ALL)
    icon = models.CharField(max_length=32, default='life-buoy')
    sort_order = models.PositiveSmallIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    form_schema = models.JSONField(default=list, blank=True)
    stages = models.JSONField(
        default=list,
        blank=True,
        help_text='List of stage dicts: [{key, label, description?, icon?}]',
    )
    is_restricted = models.BooleanField(
        default=False,
        help_text=(
            'When True, tickets in this category are only visible to staff '
            'with the service_lead or administrator role, plus the assigned agent. '
            'Use for CCTV review and other sensitive request types.'
        ),
    )

    class Meta:
        ordering = ('sort_order', 'name')

    def __str__(self):
        return self.name


class Ticket(models.Model):
    class Status(models.TextChoices):
        SUBMITTED = 'submitted', 'Submitted'
        TRIAGED = 'triaged', 'Triaged'
        IN_PROGRESS = 'in_progress', 'In progress'
        WAITING_REQUESTER = 'waiting_requester', 'Waiting for requester'
        WAITING_APPROVAL = 'waiting_approval', 'Waiting for approval'
        WAITING_EXTERNAL = 'waiting_external', 'Waiting for external party'
        RESOLVED = 'resolved', 'Resolved'
        CLOSED = 'closed', 'Closed'
        CANCELLED = 'cancelled', 'Cancelled'

    class Priority(models.TextChoices):
        CRITICAL = 'p1', 'Critical'
        HIGH = 'p2', 'High'
        NORMAL = 'p3', 'Normal'
        LOW = 'p4', 'Low'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reference = models.CharField(max_length=20, unique=True, editable=False)
    requester = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='tickets')
    category = models.ForeignKey(ServiceCategory, on_delete=models.PROTECT, related_name='tickets')
    subject = models.CharField(max_length=150, blank=True, default='')
    description = models.TextField(max_length=5000, blank=True, default='')
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.SUBMITTED)
    priority = models.CharField(max_length=2, choices=Priority.choices, default=Priority.NORMAL)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='assigned_tickets',
    )
    team = models.CharField(max_length=100, blank=True, default='')
    extra_fields = models.JSONField(default=dict, blank=True)
    status_reason = models.TextField(max_length=1000, blank=True, default='')
    current_stage = models.CharField(max_length=80, blank=True, default='')

    # ── SLA / overdue tracking ─────────────────────────────────────────────
    is_overdue = models.BooleanField(
        default=False,
        db_index=True,
        help_text='Set by the Celery beat task when the ticket breaches its SLA threshold.',
    )
    last_stale_alert_at = models.DateTimeField(
        null=True,
        blank=True,
        help_text='Timestamp of the last stale-ticket alert sent for this ticket. '
                  'Used to enforce the alert cooldown period.',
    )

    # ── Concurrency + scheduling ───────────────────────────────────────────
    version = models.PositiveIntegerField(
        default=1,
        help_text=(
            'Monotonically incremented on every save. '
            'Clients must echo the current version in PATCH/transition requests '
            'so stale overwrites are rejected with HTTP 409.'
        ),
    )
    due_date = models.DateTimeField(
        null=True,
        blank=True,
        db_index=True,
        help_text='Staff-assigned deadline for this ticket (UTC). '
                  'Used for queue filtering and SLA reporting.',
    )
    idempotency_key = models.CharField(
        max_length=128,
        blank=True,
        default='',
        db_index=True,
        help_text=(
            'Optional client-supplied key (UUID or hash). '
            'A second submission with the same key + requester returns the '
            'existing ticket instead of creating a duplicate.'
        ),
    )

    class Meta:
        ordering = ('-created_at',)

    def save(self, *args, **kwargs):
        if not self.reference:
            self.reference = f'IIC-{uuid.uuid4().hex[:8].upper()}'
        super().save(*args, **kwargs)

    def __str__(self):
        return f'{self.reference} — {self.subject}'


class GuideArticle(models.Model):
    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        PUBLISHED = 'published', 'Published'
        ARCHIVED = 'archived', 'Archived'

    title = models.CharField(max_length=160)
    slug = models.SlugField(unique=True)
    summary = models.CharField(max_length=300)
    pdf_file = models.FileField(upload_to='guides/%Y/%m/', blank=True)
    audience = models.CharField(max_length=20, choices=ServiceCategory.Audience.choices, default=ServiceCategory.Audience.ALL)
    tags = models.JSONField(default=list, blank=True)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.DRAFT)
    reviewed_at = models.DateField(null=True, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name='guides_created')
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name='guides_updated')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ('title',)

    def __str__(self):
        return self.title


class SoftwareResource(models.Model):
    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        ACTIVE = 'active', 'Active'
        ARCHIVED = 'archived', 'Archived'

    name = models.CharField(max_length=140)
    slug = models.SlugField(unique=True)
    description = models.CharField(max_length=400)
    version = models.CharField(max_length=80, blank=True)
    platforms = models.JSONField(default=list, blank=True)
    audience = models.CharField(max_length=20, choices=ServiceCategory.Audience.choices, default=ServiceCategory.Audience.ALL)
    licence_notes = models.CharField(max_length=500, blank=True)
    download_url = models.URLField(blank=True)
    # Optional: upload the actual installer so students can download directly
    # from the helpdesk instead of linking to an external URL.
    file = models.FileField(
        upload_to='software/%Y/%m/',
        blank=True,
        null=True,
        help_text=(
            'Optional installer file hosted on the helpdesk server. '
            'Max 25 GB. When set, a download button appears on the public '
            'software page alongside (or instead of) the external download URL.'
        ),
    )
    guide = models.ForeignKey(GuideArticle, on_delete=models.SET_NULL, null=True, blank=True, related_name='software_resources')
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.DRAFT)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name='software_created')
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name='software_updated')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ('name',)

    def __str__(self):
        return self.name


class DomainRoleMapping(models.Model):
    """Maps an email domain to a role that is automatically assigned on user creation."""

    domain = models.CharField(max_length=253, unique=True, help_text='e.g. iic.edu.np')
    role = models.CharField(max_length=20, choices=RoleChoices.choices)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ('domain',)

    def __str__(self):
        return f'{self.domain} → {self.role}'


class UserProfile(models.Model):
    """One-to-one extension of auth.User storing programme and department."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='profile',
    )
    programme = models.CharField(max_length=200, blank=True)
    department = models.CharField(max_length=200, blank=True)
    is_suspended     = models.BooleanField(default=False, db_index=True,
                          help_text="Marks the account as suspended. The user will see a notice at login.")
    suspension_reason = models.CharField(
        max_length=500, blank=True, default="",
        help_text="Reason shown to the user when their account is suspended.",
    )
    # Email ownership verification — set to True once the user clicks their link
    email_verified    = models.BooleanField(
        default=False, db_index=True,
        help_text="True once the user has clicked their verification link.",
    )
    email_verified_at = models.DateTimeField(
        null=True, blank=True,
        help_text="Timestamp when email was first verified.",
    )
    # Google OAuth profile picture — populated when the user signs in via Google.
    # Stored as a URL so no binary data is kept in the database.
    avatar_url = models.URLField(
        blank=True, default='',
        max_length=500,
        help_text="Google profile picture URL (empty for password-registered users).",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f'Profile({self.user})'


class RoleGrantQuerySet(models.QuerySet):
    """Custom QuerySet for RoleGrant with helpers for active-grant filtering."""

    def active_for(self, user):
        """Return grants for *user* that have not yet expired."""
        now = timezone.now()
        return self.filter(user=user).filter(
            Q(expires_at__isnull=True) | Q(expires_at__gt=now)
        )


class RoleGrant(models.Model):
    """Records a single role assignment for a user, with optional expiry."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='rolegrant_set',
    )
    role = models.CharField(max_length=20, choices=RoleChoices.choices)
    granted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='granted_roles',
    )
    granted_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(null=True, blank=True)

    objects = RoleGrantQuerySet.as_manager()

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'role'],
                condition=Q(expires_at__isnull=True),
                name='unique_active_rolegrant',
            ),
        ]
        indexes = [
            models.Index(fields=['user', 'role'], name='rolegrant_user_role_idx'),
            models.Index(fields=['expires_at'], name='rolegrant_expires_at_idx'),
        ]

    def __str__(self):
        expiry = f' (expires {self.expires_at})' if self.expires_at else ''
        return f'{self.user} — {self.role}{expiry}'


class RoleAuditEvent(models.Model):
    """Immutable log of every role grant and revocation."""

    ACTION_GRANTED = 'granted'
    ACTION_REVOKED = 'revoked'
    ACTION_CHOICES = [
        (ACTION_GRANTED, 'Granted'),
        (ACTION_REVOKED, 'Revoked'),
    ]

    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='audit_actions',
    )
    target = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='audit_events',
    )
    role = models.CharField(max_length=20)
    action = models.CharField(max_length=10, choices=ACTION_CHOICES)
    timestamp = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ('-timestamp',)

    def save(self, *args, **kwargs):
        if self.pk:
            raise PermissionError("RoleAuditEvent records are immutable.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise PermissionError("RoleAuditEvent records cannot be deleted.")

    def __str__(self):
        return f'{self.timestamp} {self.actor} → {self.target}: {self.action} {self.role}'


class InternCategoryScope(models.Model):
    """Defines which ServiceCategory slugs are accessible to IT NOC Intern users."""

    slug = models.SlugField(unique=True)
    description = models.CharField(max_length=200, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ('slug',)

    def __str__(self):
        return self.slug


class NotificationChannel(models.Model):
    class ChannelType(models.TextChoices):
        DISCORD = 'discord', 'Discord'
        GOOGLE_WORKSPACE = 'google_workspace', 'Google Workspace'
        TEAMS = 'teams', 'Microsoft Teams'
        SLACK = 'slack', 'Slack'
        EMAIL_SMTP = 'email_smtp', 'Email (SMTP)'
        EMAIL_MAILGUN = 'email_mailgun', 'Email (Mailgun)'

    type = models.CharField(max_length=20, choices=ChannelType.choices)
    name = models.CharField(max_length=200, unique=True)
    is_active = models.BooleanField(default=True)
    config = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ('name',)

    def __str__(self):
        return f'{self.name} ({self.type})'


class EmailTemplate(models.Model):
    class EventType(models.TextChoices):
        TICKET_SUBMITTED = 'ticket_submitted', 'Ticket Submitted'
        TICKET_RESOLVED = 'ticket_resolved', 'Ticket Resolved'
        TICKET_ASSIGNED = 'ticket_assigned', 'Ticket Assigned'
        TICKET_REPLY = 'ticket_reply', 'Staff Reply Sent'
        STATUS_CHANGED = 'status_changed', 'Status Changed'
        WAITING_REQUESTER = 'waiting_requester', 'Ticket Waiting for Requester'
        PRIORITY_CHANGED = 'priority_changed', 'Priority Changed (by Requester)'
        ACCOUNT_RECOVERY = 'account_recovery', 'Account Recovery — Send Credentials'
        RECOVERY_UNABLE_TO_VERIFY = 'recovery_unable_to_verify', 'Account Recovery — Unable to Verify'
        TICKET_STALE = 'ticket_stale', 'Ticket Stale / SLA Breach Alert'
        EMAIL_VERIFICATION = 'email_verification', 'Email Verification'
        PASSWORD_RESET = 'password_reset', 'Password Reset'
        ATTACHMENT_SCAN_FAILED = 'attachment_scan_failed', 'Attachment Scan — Infected File Alert'
        NEW_DEVICE_LOGIN = 'new_device_login', 'New Device Login'

    event_type = models.CharField(max_length=30, choices=EventType.choices)
    name = models.CharField(max_length=200)
    subject_template = models.CharField(max_length=500)
    body_html_template = models.TextField()
    is_active = models.BooleanField(default=True)
    use_file_fallback = models.BooleanField(
        default=False,
        help_text=(
            'When enabled, the on-disk HTML template is used instead of this '
            'DB record — even though the record is active. Useful for reverting '
            'to the default layout without deleting custom copy.'
        ),
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ('event_type', 'name')

    def __str__(self):
        return f'{self.name} ({self.event_type})'


class NotificationLog(models.Model):
    class Status(models.TextChoices):
        SENT = 'sent', 'Sent'
        FAILED = 'failed', 'Failed'

    channel = models.ForeignKey(
        NotificationChannel, on_delete=models.SET_NULL,
        null=True, related_name='logs'
    )
    event_type = models.CharField(max_length=30)
    ticket = models.ForeignKey(
        'Ticket', on_delete=models.SET_NULL,
        null=True, blank=True, related_name='notification_logs'
    )
    status = models.CharField(max_length=10, choices=Status.choices)
    error_message = models.TextField(blank=True, default='')
    sent_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ('-sent_at',)

    def __str__(self):
        return f'{self.event_type} via {self.channel} — {self.status}'


class NotificationRule(models.Model):
    """
    Controls which channels receive which events and who the recipients are.
    One rule = one (event_type, channel) pair.
    """

    class RecipientType(models.TextChoices):
        REQUESTER = 'requester', 'Ticket requester'
        ASSIGNEE = 'assignee', 'Assigned staff member'
        ALL_STAFF = 'all_staff', 'All active staff via email'
        CUSTOM = 'custom', 'Custom email list'

    event_type = models.CharField(
        max_length=30,
        choices=EmailTemplate.EventType.choices,
    )
    channel = models.ForeignKey(
        NotificationChannel,
        on_delete=models.CASCADE,
        related_name='rules',
    )
    is_active = models.BooleanField(default=True)
    recipient_type = models.CharField(
        max_length=20,
        choices=RecipientType.choices,
        default=RecipientType.REQUESTER,
    )
    custom_emails = models.TextField(
        blank=True,
        default='',
        help_text='Comma-separated list of email addresses (only used when recipient_type=custom).',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ('event_type', 'channel')
        ordering = ('event_type', 'channel__name')

    def __str__(self):
        return f'{self.event_type} → {self.channel.name} ({self.recipient_type})'


class TicketMessage(models.Model):
    """
    A reply or staff note on a ticket.
    staff_reply=True  → staff sent this; visible to requester
    staff_reply=False → requester sent this
    is_internal=True  → internal staff note; NOT visible to requester
    """
    ticket = models.ForeignKey(
        'Ticket', on_delete=models.CASCADE, related_name='messages'
    )
    sender = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True
    )
    body = models.TextField(max_length=5000)
    is_staff_reply = models.BooleanField(default=False)
    is_internal = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ('created_at',)

    def __str__(self):
        return f'Message on {self.ticket.reference} by {self.sender}'


class TicketAttachment(models.Model):
    """
    A file (PDF or image) attached by the requester when submitting a ticket.
    Files enter quarantine (scan_state=pending) and are not downloadable until
    a scan passes (scan_state=clean). Infected files are rejected.
    """

    class ScanState(models.TextChoices):
        PENDING = 'pending', 'Pending scan'
        CLEAN   = 'clean',   'Clean'
        INFECTED = 'infected', 'Infected — blocked'

    ALLOWED_CONTENT_TYPES = {
        'application/pdf',
        'image/jpeg',
        'image/png',
        'image/gif',
        'image/webp',
    }
    MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB per file

    ticket = models.ForeignKey(
        'Ticket', on_delete=models.CASCADE, related_name='attachments'
    )
    field_key = models.CharField(max_length=64, blank=True, default='',
                                  help_text='The form-schema key this file was submitted for.')
    file = models.FileField(upload_to='ticket_attachments/%Y/%m/')
    original_name = models.CharField(max_length=255)
    content_type = models.CharField(max_length=100)
    file_size = models.PositiveIntegerField()
    scan_state = models.CharField(
        max_length=10,
        choices=ScanState.choices,
        default=ScanState.PENDING,
        db_index=True,
        help_text='Quarantine state. Files are only downloadable when scan_state=clean.',
    )
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
        null=True, related_name='ticket_attachments'
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ('created_at',)

    def __str__(self):
        return f'{self.original_name} → {self.ticket.reference}'


# ---------------------------------------------------------------------------
# Approval
# ---------------------------------------------------------------------------

class Approval(models.Model):
    """
    A formal approval decision on a ticket that requires it (e.g. CCTV review,
    ID replacement). Only the designated_approver role may decide; self-approval
    is blocked at the view layer.

    Decision states:
        pending   — awaiting review
        approved  — approver authorised the action
        rejected  — approver declined; reason is mandatory
    """

    class Decision(models.TextChoices):
        PENDING  = 'pending',  'Pending'
        APPROVED = 'approved', 'Approved'
        REJECTED = 'rejected', 'Rejected'

    ticket = models.ForeignKey(
        'Ticket',
        on_delete=models.CASCADE,
        related_name='approvals',
        help_text='Ticket requiring approval.',
    )
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='approvals_requested',
        help_text='Staff member who triggered the approval request.',
    )
    approver = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='approvals_to_decide',
        help_text='Designated approver assigned to this decision.',
    )
    decision = models.CharField(
        max_length=10,
        choices=Decision.choices,
        default=Decision.PENDING,
        db_index=True,
    )
    reason = models.TextField(
        max_length=2000,
        blank=True,
        default='',
        help_text='Mandatory when decision=rejected; optional when approved.',
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ('-created_at',)

    def save(self, *args, **kwargs):
        if self.pk:
            # Immutable once decided — prevent re-decision
            old = Approval.objects.filter(pk=self.pk).values('decision').first()
            if old and old['decision'] != self.Decision.PENDING and \
               self.decision != old['decision']:
                raise ValueError('Approval decisions are immutable once made.')
        super().save(*args, **kwargs)

    def __str__(self):
        return f'Approval[{self.decision}] on {self.ticket.reference}'


# ---------------------------------------------------------------------------
# NotificationOutbox
# ---------------------------------------------------------------------------

class NotificationOutbox(models.Model):
    """
    Transactional outbox for outgoing notifications.

    Every notification is first written here in the same DB transaction
    as the ticket save. A Celery task then picks up pending rows and
    delivers them, retrying with exponential back-off on failure.

    This ensures notifications are never lost when the email provider is
    temporarily unavailable — the ticket is still saved and the outbox
    row is retried until it succeeds or hits max_attempts.
    """

    class DeliveryState(models.TextChoices):
        PENDING   = 'pending',   'Pending delivery'
        DELIVERED = 'delivered', 'Delivered'
        FAILED    = 'failed',    'Failed — max retries exceeded'

    event_type = models.CharField(max_length=40)
    recipient_email = models.EmailField()
    subject = models.CharField(max_length=500, blank=True, default='')
    context_json = models.JSONField(
        default=dict,
        help_text='Serialized template context. No secrets or passwords.',
    )
    ticket = models.ForeignKey(
        'Ticket',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='outbox_items',
    )
    state = models.CharField(
        max_length=12,
        choices=DeliveryState.choices,
        default=DeliveryState.PENDING,
        db_index=True,
    )
    attempt_count = models.PositiveSmallIntegerField(default=0)
    max_attempts = models.PositiveSmallIntegerField(default=5)
    last_attempt_at = models.DateTimeField(null=True, blank=True)
    next_attempt_at = models.DateTimeField(
        null=True,
        blank=True,
        db_index=True,
        help_text='Earliest time the delivery worker should retry.',
    )
    error_message = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    delivered_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ('next_attempt_at', 'created_at')

    def __str__(self):
        return f'Outbox[{self.state}] {self.event_type} → {self.recipient_email}'


class AccountRecoveryToken(models.Model):
    """
    8-digit backup code generated for account recovery requests.
    Also stores a temporary password that is emailed to the requester.

    Available template context variables:
      {{backup_code}}    — the 8-digit backup code
      {{temp_password}}  — the temporary password
    """
    ticket = models.OneToOneField(
        'Ticket', on_delete=models.CASCADE, related_name='recovery_token'
    )
    backup_code = models.CharField(max_length=8)
    temp_password = models.CharField(max_length=100)
    is_used = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    used_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f'Recovery token for {self.ticket.reference}'


class RoleConfig(models.Model):
    """
    Per-role configuration stored in the database.
    Allows administrators to:
    - toggle whether a role can be granted to new users (is_grantable)
    - customise the description shown in the UI
    """
    role = models.CharField(
        max_length=20,
        choices=RoleChoices.choices,
        unique=True,
    )
    is_grantable = models.BooleanField(
        default=True,
        help_text='If False, this role cannot be assigned to new users via the admin panel.',
    )
    can_export = models.BooleanField(
        default=False,
        help_text='If True, users with this role may download ticket export reports.',
    )
    description = models.CharField(
        max_length=300,
        blank=True,
        default='',
        help_text='Short description shown in the roles admin page.',
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ('role',)

    def __str__(self):
        return f'RoleConfig({self.role})'


class TicketFormSettings(models.Model):
    """
    Singleton model — at most one row.  Controls which built-in fields
    are shown on the ticket submission form, whether they are required,
    and their character limits.

    Built-in fields controlled here:
        subject, description, impact (priority selector)
    """
    # Subject
    subject_visible  = models.BooleanField(default=True)
    subject_required = models.BooleanField(default=True)
    subject_min_len  = models.PositiveSmallIntegerField(default=5)
    subject_max_len  = models.PositiveSmallIntegerField(default=150)

    # Description
    description_visible  = models.BooleanField(default=True)
    description_required = models.BooleanField(default=True)
    description_min_len  = models.PositiveSmallIntegerField(default=20)
    description_max_len  = models.PositiveSmallIntegerField(default=5000)

    # Impact / priority selector
    impact_visible  = models.BooleanField(default=True)
    impact_required = models.BooleanField(default=True)

    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Ticket form settings'
        verbose_name_plural = 'Ticket form settings'

    def __str__(self):
        return 'Ticket form settings'

    @classmethod
    def get(cls) -> 'TicketFormSettings':
        """Return the singleton row, creating it with defaults if absent."""
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj


# ---------------------------------------------------------------------------
# Announcement / welcome modal
# ---------------------------------------------------------------------------

def announcement_image_path(instance, filename):
    """Upload banner images to media/announcements/<campaign_id>/<filename>."""
    return f'announcements/{instance.campaign_id}/{filename}'


class Announcement(models.Model):
    """
    A single active announcement banner shown on the public home page.

    Only one row should have is_active=True at a time — the public endpoint
    always returns the most-recently-updated active announcement so admins
    can swap campaigns by creating a new row and activating it.
    """
    class Audience(models.TextChoices):
        ALL     = 'all',     'Everyone'
        PUBLIC  = 'public',  'Visitors (unauthenticated)'
        STUDENT = 'student', 'Students'
        STAFF   = 'staff',   'Faculty & staff'

    class Priority(models.IntegerChoices):
        LOW    = 0, 'Low'
        NORMAL = 1, 'Normal'
        HIGH   = 2, 'High'
        URGENT = 3, 'Urgent'

    campaign_id = models.SlugField(
        max_length=80, unique=True,
        help_text='Short unique slug identifying this campaign, e.g. "orientation-2026". '
                  'Changing this causes the modal to re-show for users who already dismissed it.',
    )
    title = models.CharField(max_length=160, blank=True, default='',
                             help_text='Internal label — not shown publicly.')
    body = models.TextField(
        blank=True, default='',
        help_text='Optional announcement body text or short HTML shown in the modal.',
    )
    image = models.ImageField(
        upload_to=announcement_image_path,
        blank=True,
        help_text='Banner/flyer image (JPEG, PNG, WebP). Recommended: 800 × 600 px.',
    )
    alt_text = models.CharField(
        max_length=300, blank=True, default='',
        help_text='Descriptive alt text for screen readers.',
    )
    link_url = models.URLField(
        blank=True, default='',
        help_text='Optional URL the banner links to (leave blank for image-only).',
    )
    audience = models.CharField(
        max_length=10, choices=Audience.choices, default=Audience.ALL,
        help_text='Which users should see this announcement.',
    )
    priority = models.PositiveSmallIntegerField(
        choices=Priority.choices, default=Priority.NORMAL,
        help_text='Higher priority announcements are shown first when multiple are active.',
    )
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True, blank=True,
        related_name='owned_announcements',
        help_text='Administrator responsible for this announcement.',
    )
    is_active = models.BooleanField(
        default=False,
        help_text='Only active announcements are served to the public home page.',
    )
    scheduled_start = models.DateTimeField(
        null=True, blank=True,
        help_text='Optional: announcement becomes visible after this UTC datetime.',
    )
    scheduled_end = models.DateTimeField(
        null=True, blank=True,
        help_text='Optional: announcement is hidden after this UTC datetime.',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ('-updated_at',)
        verbose_name = 'Announcement'
        verbose_name_plural = 'Announcements'

    def __str__(self):
        active_label = ' [ACTIVE]' if self.is_active else ''
        return f'{self.title or self.campaign_id}{active_label}'


# ---------------------------------------------------------------------------
# Rate limiting — admin-configurable rules and violation log
# ---------------------------------------------------------------------------

class RateLimitRule(models.Model):
    """
    A named rate-limit rule stored in the database.

    Each rule covers one *scope* (a short identifier that maps to one or more
    endpoint groups) and defines:
      - how many requests are allowed per window
      - what happens when the limit is exceeded (violation_action)

    Scopes understood by the system
    ────────────────────────────────
    auth_login            POST /api/v1/auth/login/
    auth_register         POST /api/v1/auth/register/
    auth_google           POST /api/v1/auth/google/
    ticket_create         POST /api/v1/tickets/
    ticket_message        POST /api/v1/tickets/{pk}/messages/
    ticket_status         POST /api/v1/tickets/{pk}/status/
    public_api            GET  any public read endpoint (services, guides, software)
    admin_user_write      POST/PATCH/DELETE /api/v1/admin/users/*
    admin_bulk            any admin write that is not user-management
    export                GET  /api/v1/admin/tickets/export/
    password_reset        future hook for password-reset endpoints
    """

    class Window(models.TextChoices):
        SECOND  = 'second',  'Per second'
        MINUTE  = 'minute',  'Per minute'
        HOUR    = 'hour',    'Per hour'
        DAY     = 'day',     'Per day'

    class ViolationAction(models.TextChoices):
        BLOCK    = 'block',   'Block the request (429)'
        WARN     = 'warn',    'Allow but log the violation'
        SUSPEND  = 'suspend', 'Suspend the account automatically'

    scope = models.CharField(
        max_length=60,
        unique=True,
        help_text='Short scope key that the throttle class looks up.',
    )
    label = models.CharField(
        max_length=160,
        blank=True,
        help_text='Human-readable label shown in the admin UI.',
    )
    description = models.TextField(
        blank=True,
        help_text='Explains what this rule protects.',
    )
    limit = models.PositiveIntegerField(
        help_text='Maximum number of requests allowed in the window.',
    )
    window = models.CharField(
        max_length=10,
        choices=Window.choices,
        default=Window.MINUTE,
    )
    violation_action = models.CharField(
        max_length=10,
        choices=ViolationAction.choices,
        default=ViolationAction.BLOCK,
    )
    is_active = models.BooleanField(
        default=True,
        help_text='Inactive rules are ignored by the throttle engine.',
    )
    # How many excess requests trigger the violation action.
    # 0 = trigger on the very first request over the limit.
    violation_threshold = models.PositiveSmallIntegerField(
        default=0,
        help_text=(
            'Number of additional requests above the limit before the '
            'violation action fires. 0 = fire immediately on first excess request.'
        ),
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ('scope',)
        verbose_name = 'Rate limit rule'
        verbose_name_plural = 'Rate limit rules'

    def __str__(self):
        return f'{self.scope}: {self.limit}/{self.window} ({self.violation_action})'


class RateLimitViolation(models.Model):
    """
    Audit record created each time a rate-limit rule is exceeded.

    *identifier* is the IP address (for unauthenticated requests) or
    "user:<pk>" for authenticated ones.
    """

    class ActionTaken(models.TextChoices):
        BLOCKED   = 'blocked',   'Request blocked (429)'
        WARNED    = 'warned',    'Allowed but logged'
        SUSPENDED = 'suspended', 'Account suspended'

    rule = models.ForeignKey(
        RateLimitRule,
        on_delete=models.CASCADE,
        related_name='violations',
    )
    identifier = models.CharField(
        max_length=100,
        db_index=True,
        help_text='IP address or "user:<pk>".',
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='rate_limit_violations',
        help_text='Populated when the request is authenticated.',
    )
    request_count = models.PositiveIntegerField(
        default=1,
        help_text='Total requests seen in the window when this violation was logged.',
    )
    action_taken = models.CharField(
        max_length=12,
        choices=ActionTaken.choices,
    )
    request_path = models.CharField(max_length=500, blank=True)
    request_method = models.CharField(max_length=10, blank=True)
    user_agent = models.CharField(max_length=512, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    is_resolved = models.BooleanField(
        default=False,
        help_text='Admins can mark a violation resolved after reviewing it.',
    )
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='resolved_violations',
    )
    resolved_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True, help_text='Admin notes on this violation.')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ('-created_at',)
        verbose_name = 'Rate limit violation'
        verbose_name_plural = 'Rate limit violations'
        indexes = [
            models.Index(fields=['identifier', 'rule'], name='rl_violation_id_rule_idx'),
            models.Index(fields=['created_at'], name='rl_violation_created_idx'),
            models.Index(fields=['is_resolved'], name='rl_violation_resolved_idx'),
        ]

    def __str__(self):
        return f'{self.rule.scope} violation by {self.identifier} at {self.created_at}'


# ---------------------------------------------------------------------------
# Email ownership verification
# ---------------------------------------------------------------------------

import hashlib
import secrets


class EmailVerificationToken(models.Model):
    """
    A single-use, time-limited token sent to a newly registered user to prove
    they control the submitted @iic.edu.np email address.

    Security properties
    ───────────────────
    - The raw token (32 random bytes → 64-char hex string) is NEVER stored in
      the database.  Only a SHA-256 hex digest of it is persisted so that a
      database compromise cannot be used to activate accounts.
    - The token is single-use: verified_at is set on first use and subsequent
      attempts against the same row are rejected.
    - The token expires after VERIFICATION_TOKEN_EXPIRY_HOURS (default 24 h).
    - Each user has at most one pending token at a time; creating a new one
      invalidates previous rows (they are deleted).
    - The token is bound to exactly one user; it cannot activate a different
      account.

    Usage
    ─────
    # Generate and store:
    raw, token = EmailVerificationToken.create_for_user(user)
    # send `raw` in the email — never store it

    # Verify:
    EmailVerificationToken.verify(raw_token_from_email)
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='verification_tokens',
    )
    token_hash = models.CharField(
        max_length=64,
        unique=True,
        help_text='SHA-256 hex digest of the raw token. Raw token is never stored.',
    )
    created_at   = models.DateTimeField(auto_now_add=True)
    expires_at   = models.DateTimeField(db_index=True)
    verified_at  = models.DateTimeField(null=True, blank=True)
    # Track attempt count to support rate-limiting at the model level
    attempt_count = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ('-created_at',)
        verbose_name = 'Email verification token'
        verbose_name_plural = 'Email verification tokens'
        indexes = [
            models.Index(fields=['user', 'verified_at'], name='evtoken_user_verified_idx'),
        ]

    def __str__(self):
        status_label = 'used' if self.verified_at else ('expired' if self.is_expired() else 'pending')
        return f'EmailVerificationToken({self.user}, {status_label})'

    # ── Helpers ───────────────────────────────────────────────────────────────

    def is_expired(self) -> bool:
        return timezone.now() >= self.expires_at

    def is_valid(self) -> bool:
        return self.verified_at is None and not self.is_expired()

    # ── Class-level factory ───────────────────────────────────────────────────

    @classmethod
    def _token_hash(cls, raw_token: str) -> str:
        return hashlib.sha256(raw_token.encode()).hexdigest()

    @classmethod
    def create_for_user(cls, user) -> tuple:
        """
        Generate a new verification token for *user*.

        Deletes any previous unverified tokens for this user (so there is
        always at most one pending token per account).

        Returns (raw_token: str, instance: EmailVerificationToken).
        The raw_token must be sent to the user's email and MUST NOT be stored
        or logged anywhere.
        """
        from django.conf import settings as _s
        expiry_hours = int(getattr(_s, 'VERIFICATION_TOKEN_EXPIRY_HOURS', 24))

        # Delete previous pending tokens for this user (not already verified)
        cls.objects.filter(user=user, verified_at__isnull=True).delete()

        raw_token = secrets.token_hex(32)          # 256 bits of entropy → 64 hex chars
        token_hash = cls._token_hash(raw_token)
        expires_at = timezone.now() + timezone.timedelta(hours=expiry_hours)

        instance = cls.objects.create(
            user=user,
            token_hash=token_hash,
            expires_at=expires_at,
        )
        return raw_token, instance

    @classmethod
    def verify(cls, raw_token: str):
        """
        Validate *raw_token* and return the matching instance if valid.

        Raises ValueError with a deliberately generic message on any failure
        to avoid leaking information about token existence or expiry.
        """
        token_hash = cls._token_hash(raw_token)
        try:
            token = cls.objects.select_related('user').get(token_hash=token_hash)
        except cls.DoesNotExist:
            raise ValueError('Verification link is invalid or has already been used.')

        # Increment attempt counter and save regardless of outcome
        cls.objects.filter(pk=token.pk).update(attempt_count=models.F('attempt_count') + 1)
        token.refresh_from_db(fields=['attempt_count'])

        if token.verified_at is not None:
            raise ValueError('Verification link is invalid or has already been used.')

        if token.is_expired():
            raise ValueError('Verification link has expired. Please request a new one.')

        return token


# ---------------------------------------------------------------------------
# Admin-managed email configuration
# ---------------------------------------------------------------------------

class EmailConfiguration(models.Model):
    """
    Singleton model that allows administrators to override the .env-based
    MAILERS configuration from Django Admin.

    Precedence
    ──────────
    Active DB row → .env fallback → application defaults

    Secret handling
    ───────────────
    The SMTP password is stored as plain text in the database (matching the
    existing NotificationChannel pattern).  The admin UI masks it — the raw
    value is never returned to the browser.  Use database-level encryption or
    a secrets manager at the infrastructure layer for additional protection.

    Only one row should exist (enforced via the save() method).
    """

    class Backend(models.TextChoices):
        CONSOLE  = 'django.core.mail.backends.console.EmailBackend',  'Console (dev/testing)'
        SMTP     = 'django.core.mail.backends.smtp.EmailBackend',     'SMTP'
        DUMMY    = 'django.core.mail.backends.dummy.EmailBackend',    'Dummy (discard all)'
        FILEBASED = 'django.core.mail.backends.filebased.EmailBackend', 'File-based'
        LOCMEM   = 'django.core.mail.backends.locmem.EmailBackend',   'In-memory (testing)'

    # ── Is this configuration active? ─────────────────────────────────────
    is_active = models.BooleanField(
        default=True,
        help_text=(
            'When active, this database configuration overrides .env settings. '
            'Deactivate to fall back to .env.'
        ),
    )

    # ── Backend selection ──────────────────────────────────────────────────
    backend = models.CharField(
        max_length=100,
        choices=Backend.choices,
        default=Backend.CONSOLE,
        help_text='Email backend to use. Only SMTP requires the host/credentials below.',
    )

    # ── SMTP transport (only used when backend == SMTP) ────────────────────
    host = models.CharField(
        max_length=253, blank=True, default='localhost',
        help_text='SMTP server hostname. Required for SMTP backend.',
    )
    port = models.PositiveIntegerField(
        default=587,
        help_text='SMTP port (25 plain, 465 SSL, 587 STARTTLS).',
    )
    use_tls = models.BooleanField(
        default=True,
        help_text='Use STARTTLS. Mutually exclusive with use_ssl.',
    )
    use_ssl = models.BooleanField(
        default=False,
        help_text='Use implicit SSL/TLS. Mutually exclusive with use_tls.',
    )
    username = models.CharField(
        max_length=254, blank=True, default='',
        help_text='SMTP login username (leave blank if not required).',
    )
    # Password stored as plain text — masked in the admin form.
    # Match the existing NotificationChannel.config pattern.
    password = models.CharField(
        max_length=500, blank=True, default='',
        help_text='SMTP password / app password. Masked in the admin interface.',
    )
    timeout = models.PositiveSmallIntegerField(
        default=30,
        help_text='SMTP connection timeout in seconds.',
    )

    # ── Sender identity ────────────────────────────────────────────────────
    from_email = models.EmailField(
        default='noreply@iic.edu.np',
        help_text='The "From:" address on all outgoing emails.',
    )
    reply_to = models.EmailField(
        blank=True, default='',
        help_text='Optional "Reply-To:" address.',
    )

    # ── Verification settings (can be overridden here) ─────────────────────
    verification_enabled = models.BooleanField(
        default=True,
        help_text='Enable email verification for new registrations.',
    )
    verification_token_expiry_hours = models.PositiveSmallIntegerField(
        default=24,
        help_text='Hours before a verification link expires.',
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Email configuration'
        verbose_name_plural = 'Email configuration'

    def __str__(self):
        status = 'active' if self.is_active else 'inactive'
        return f'Email configuration ({self.get_backend_display()}, {status})'

    def clean(self):
        from django.core.exceptions import ValidationError
        # Cannot enable both TLS and SSL simultaneously for SMTP
        if self.backend == self.Backend.SMTP:
            if self.use_tls and self.use_ssl:
                raise ValidationError(
                    {'use_ssl': 'use_tls and use_ssl are mutually exclusive. '
                                'Enable only one.'}
                )
            if not self.host:
                raise ValidationError(
                    {'host': 'A hostname is required for the SMTP backend.'}
                )

    def save(self, *args, **kwargs):
        # Enforce singleton — deactivate other rows when saving an active config
        if self.is_active:
            EmailConfiguration.objects.exclude(pk=self.pk).update(is_active=False)
        super().save(*args, **kwargs)

    # ── Secret masking helpers (follow notifications.py pattern) ──────────

    _SECRET_PLACEHOLDER = '••••••••'

    def password_is_set(self) -> bool:
        return bool(self.password)

    def apply_password_patch(self, submitted_password: str) -> None:
        """
        Update the password only when the admin submits a genuine new value.

        Rules:
          - Empty string  → keep existing password (blank field = no change)
          - Placeholder   → keep existing password (unchanged field = no change)
          - Any other str → replace with new value
        """
        if submitted_password and submitted_password != self._SECRET_PLACEHOLDER:
            self.password = submitted_password
        # else: keep existing password unchanged

    def to_mailer_dict(self) -> dict:
        """
        Return a Django 6.1 MAILERS-compatible dict for this configuration.
        Only SMTP backends receive transport OPTIONS; others get {}.
        """
        smtp_backend = self.Backend.SMTP
        if self.backend == smtp_backend:
            options: dict = {
                'host':    self.host,
                'port':    self.port,
                'use_tls': self.use_tls,
                'use_ssl': self.use_ssl,
                'timeout': self.timeout,
            }
            if self.username:
                options['username'] = self.username
            if self.password:
                options['password'] = self.password
        else:
            options = {}

        return {
            'BACKEND': self.backend,
            'OPTIONS': options,
        }


# ---------------------------------------------------------------------------
# Password reset token
# ---------------------------------------------------------------------------

class PasswordResetToken(models.Model):
    """
    Single-use, time-limited token for password reset.

    Security properties (mirrors EmailVerificationToken):
    - Only the SHA-256 digest is stored; the raw token is never persisted.
    - Single-use: used_at is set on first use.
    - Expires after PASSWORD_RESET_TOKEN_EXPIRY_HOURS (default 2 h).
    - At most one pending token per user; creating a new one deletes previous ones.
    - Bound to exactly one user account.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='password_reset_tokens',
    )
    token_hash = models.CharField(
        max_length=64,
        unique=True,
        help_text='SHA-256 hex digest. Raw token is never stored.',
    )
    created_at  = models.DateTimeField(auto_now_add=True)
    expires_at  = models.DateTimeField(db_index=True)
    used_at     = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ('-created_at',)
        verbose_name = 'Password reset token'
        verbose_name_plural = 'Password reset tokens'

    def __str__(self):
        status = 'used' if self.used_at else ('expired' if self.is_expired() else 'pending')
        return f'PasswordResetToken({self.user}, {status})'

    def is_expired(self) -> bool:
        return timezone.now() >= self.expires_at

    def is_valid(self) -> bool:
        return self.used_at is None and not self.is_expired()

    @classmethod
    def _hash(cls, raw_token: str) -> str:
        return hashlib.sha256(raw_token.encode()).hexdigest()

    @classmethod
    def create_for_user(cls, user) -> tuple:
        """
        Delete any existing pending tokens, generate a new one, return (raw_token, instance).
        raw_token must be sent to the user's email and MUST NOT be stored or logged.
        """
        from django.conf import settings as _s
        expiry_hours = int(getattr(_s, 'PASSWORD_RESET_TOKEN_EXPIRY_HOURS', 2))
        cls.objects.filter(user=user, used_at__isnull=True).delete()
        raw       = secrets.token_hex(32)
        expires   = timezone.now() + timezone.timedelta(hours=expiry_hours)
        instance  = cls.objects.create(
            user=user, token_hash=cls._hash(raw), expires_at=expires
        )
        return raw, instance

    @classmethod
    def verify(cls, raw_token: str):
        """
        Look up by hash, check validity, return instance.
        Raises ValueError with a generic message on any failure.
        """
        import logging
        _log = logging.getLogger(__name__)

        token_hash = cls._hash(raw_token)
        try:
            token = cls.objects.select_related('user').get(token_hash=token_hash)
        except cls.DoesNotExist:
            _log.warning('PasswordResetToken.verify: token not found (hash=%s...)', token_hash[:12])
            raise ValueError('Reset link is invalid or has already been used.')
        if token.used_at is not None:
            _log.warning('PasswordResetToken.verify: token already used (pk=%s)', token.pk)
            raise ValueError('Reset link is invalid or has already been used.')
        if token.is_expired():
            from django.utils import timezone
            _log.warning(
                'PasswordResetToken.verify: token expired (pk=%s, expires_at=%s, now=%s)',
                token.pk, token.expires_at, timezone.now(),
            )
            raise ValueError('Reset link has expired. Please request a new one.')
        return token


# ---------------------------------------------------------------------------
# Two-factor authentication & known-device tracking
# ---------------------------------------------------------------------------

class TwoFactorConfig(models.Model):
    """
    Per-user TOTP configuration.

    The TOTP secret is stored Fernet-encrypted (see helpdesk.twofactor) —
    the plaintext base32 secret is never persisted or logged.
    """

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='twofactor_config',
    )
    totp_secret = models.CharField(
        max_length=512,
        help_text='Fernet-encrypted TOTP secret; plaintext never stored.',
    )
    is_enabled = models.BooleanField(default=False)
    confirmed_at = models.DateTimeField(null=True, blank=True)
    last_verified_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = 'Two-factor configuration'
        verbose_name_plural = 'Two-factor configurations'

    def __str__(self):
        state = 'enabled' if self.is_enabled else 'pending'
        return f'{self.user} — 2FA {state}'


class TwoFactorBackupCode(models.Model):
    """
    A single-use recovery code.  Only the SHA-256 hex digest of the
    10-character alphanumeric code is stored.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='twofactor_backup_codes',
    )
    code = models.CharField(
        max_length=64,
        help_text='SHA-256 hex digest of the recovery code.',
    )
    is_used = models.BooleanField(default=False)
    used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ('-id',)
        verbose_name = 'Two-factor backup code'
        verbose_name_plural = 'Two-factor backup codes'
        indexes = [
            models.Index(fields=['user', 'is_used']),
        ]

    def __str__(self):
        return f'BackupCode({self.user}, used={self.is_used})'

    @staticmethod
    def hash_code(raw_code: str) -> str:
        return hashlib.sha256(raw_code.encode()).hexdigest()


class TwoFactorPendingLogin(models.Model):
    """
    Short-lived, hashed token representing a login that has passed the
    first factor (password) but still awaits the TOTP code.

    Security properties (mirrors PasswordResetToken):
    - Only the SHA-256 digest of a 64-hex-char random token is stored.
    - Expires after 5 minutes.
    - At most one pending login per user; new ones replace old ones.
    - Verification attempts are capped at 5 per token.
    """

    MAX_ATTEMPTS = 5
    EXPIRY_MINUTES = 5

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='twofactor_pending_logins',
    )
    token_hash = models.CharField(
        max_length=64,
        unique=True,
        help_text='SHA-256 hex digest. Raw token is never stored.',
    )
    expires_at = models.DateTimeField(db_index=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ('-created_at',)
        verbose_name = 'Two-factor pending login'
        verbose_name_plural = 'Two-factor pending logins'

    def __str__(self):
        return f'Pending2FA({self.user}, expires {self.expires_at})'

    @classmethod
    def _hash(cls, raw_token: str) -> str:
        return hashlib.sha256(raw_token.encode()).hexdigest()

    def save(self, *args, **kwargs):
        if not self.expires_at:
            self.expires_at = timezone.now() + timezone.timedelta(
                minutes=self.EXPIRY_MINUTES
            )
        super().save(*args, **kwargs)

    @classmethod
    def create_for_user(cls, user) -> str:
        """
        Delete any existing pending logins for the user, generate a new
        token, return the raw token.  The raw token MUST NOT be stored
        or logged anywhere.
        """
        cls.objects.filter(user=user).delete()
        raw = secrets.token_hex(32)
        cls.objects.create(user=user, token_hash=cls._hash(raw))
        return raw

    @classmethod
    def consume(cls, raw_token: str):
        """
        Look up by hash and validate; return the instance when the token
        is valid and attempts remain.  Every failed verification attempt
        increments the counter; once 5 attempts are used the token is
        dead.  Raises ValueError with a generic message on any failure.
        """
        import logging
        _log = logging.getLogger(__name__)

        try:
            token = cls.objects.select_related('user').get(
                token_hash=cls._hash(raw_token)
            )
        except cls.DoesNotExist:
            raise ValueError('Verification session is invalid or has expired.')

        if timezone.now() >= token.expires_at:
            token.delete()
            raise ValueError('Verification session is invalid or has expired.')

        if token.attempts >= cls.MAX_ATTEMPTS:
            token.delete()
            _log.warning(
                'TwoFactorPendingLogin.consume: attempt limit reached (pk=%s)',
                token.pk,
            )
            raise ValueError('Too many incorrect codes. Please sign in again.')

        return token

    def record_failed_attempt(self):
        """Increment and persist the attempt counter; delete the token
        once the limit is reached."""
        self.attempts += 1
        if self.attempts >= self.MAX_ATTEMPTS:
            self.delete()
        else:
            self.save(update_fields=['attempts'])


class UserDevice(models.Model):
    """
    A recognised device/browser for a user, keyed by the HttpOnly
    ``device_id`` cookie set by DeviceCookieMiddleware.  An optional
    fingerprint_hash (SHA-256 of the FingerprintJS visitorId) lets the
    backend detect the same browser across cookie loss.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='devices',
    )
    cookie_id = models.UUIDField(default=uuid.uuid4, db_index=True)
    fingerprint_hash = models.CharField(
        max_length=64, blank=True, db_index=True,
        help_text='SHA-256 hex of FingerprintJS visitorId',
    )
    user_agent_summary = models.CharField(max_length=100, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    first_seen = models.DateTimeField(auto_now_add=True)
    last_seen = models.DateTimeField(auto_now=True)
    is_revoked = models.BooleanField(default=False)

    class Meta:
        ordering = ('-last_seen',)
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'cookie_id'],
                name='uniq_user_device_cookie',
            ),
        ]

    def __str__(self):
        return f'{self.user} — {self.user_agent_summary or self.cookie_id}'


class TwoFactorAuditEvent(models.Model):
    """Immutable log of every 2FA enable / disable / reset / device
    revocation, following the RoleAuditEvent pattern."""

    ACTION_ENABLED = 'enabled', 'Enabled'
    ACTION_DISABLED = 'disabled', 'Disabled'
    ACTION_RESET = 'reset', 'Reset'
    ACTION_DEVICE_REVOKED = 'device_revoked', 'Device revoked'
    ACTION_CHOICES = [
        ACTION_ENABLED,
        ACTION_DISABLED,
        ACTION_RESET,
        ACTION_DEVICE_REVOKED,
    ]

    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True, blank=True,
        related_name='twofactor_audit_actions',
    )
    target = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='twofactor_audit_events',
    )
    action = models.CharField(max_length=20, choices=ACTION_CHOICES)
    reason = models.CharField(max_length=500, blank=True, default='')
    timestamp = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ('-timestamp',)
        verbose_name = 'Two-factor audit event'
        verbose_name_plural = 'Two-factor audit events'

    def save(self, *args, **kwargs):
        if self.pk:
            raise PermissionError("TwoFactorAuditEvent records are immutable.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise PermissionError("TwoFactorAuditEvent records cannot be deleted.")

    def __str__(self):
        return f'{self.timestamp} {self.actor} → {self.target}: {self.action}'


# ---------------------------------------------------------------------------
# Ticket event audit log
# ---------------------------------------------------------------------------

class TicketEvent(models.Model):
    """
    Immutable record of every meaningful change to a ticket.

    Each row captures who did what, when, and what changed — providing an
    auditable history of status transitions, priority changes, assignments,
    stage moves, and cancellations/closures.

    Records are append-only; never update or delete a TicketEvent.

    Action constants
    ────────────────
    STATUS_CHANGED     — status field changed (old_value / new_value)
    PRIORITY_CHANGED   — priority field changed
    ASSIGNED           — assigned_to changed (new_value is assignee name or "unassigned")
    STAGE_CHANGED      — current_stage changed
    SUBJECT_CHANGED    — subject edited by staff
    TEAM_CHANGED       — team field changed
    CREATED            — ticket first submitted (actor = requester)
    """

    class Action(models.TextChoices):
        CREATED          = 'created',          'Ticket created'
        STATUS_CHANGED   = 'status_changed',   'Status changed'
        PRIORITY_CHANGED = 'priority_changed', 'Priority changed'
        ASSIGNED         = 'assigned',         'Assigned / reassigned'
        STAGE_CHANGED    = 'stage_changed',    'Stage changed'
        SUBJECT_CHANGED  = 'subject_changed',  'Subject edited'
        TEAM_CHANGED     = 'team_changed',     'Team changed'

    ticket = models.ForeignKey(
        'Ticket',
        on_delete=models.CASCADE,
        related_name='events',
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True, blank=True,
        related_name='ticket_events',
        help_text='User who triggered the change. Null for system-generated events.',
    )
    action = models.CharField(max_length=20, choices=Action.choices)
    old_value = models.CharField(
        max_length=200, blank=True, default='',
        help_text='Value before the change (human-readable label, not a raw key).',
    )
    new_value = models.CharField(
        max_length=200, blank=True, default='',
        help_text='Value after the change.',
    )
    note = models.CharField(
        max_length=500, blank=True, default='',
        help_text='Optional context note (e.g. status reason).',
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ('created_at',)
        verbose_name = 'Ticket event'
        verbose_name_plural = 'Ticket events'
        indexes = [
            models.Index(fields=['ticket', 'created_at'], name='ticket_event_ticket_time_idx'),
            models.Index(fields=['action'],                name='ticket_event_action_idx'),
        ]

    def __str__(self):
        return f'{self.ticket.reference} — {self.action} at {self.created_at}'


# ---------------------------------------------------------------------------
# Site-wide contact & office settings
# ---------------------------------------------------------------------------

class SiteSettings(models.Model):
    """
    Singleton model storing editable site-wide contact and office information.

    One row only (enforced by get()).  Administrators edit this via
    GET/PATCH /api/v1/admin/settings/site/ and the values are served
    publicly at GET /api/v1/settings/site/ so pages like /contact can
    render live data without hardcoding.
    """

    # ── Contact information ────────────────────────────────────────────────
    support_email = models.EmailField(
        default='support@iic.edu.np',
        help_text='Primary support email shown on the contact page and in emails.',
    )
    office_location = models.CharField(
        max_length=300,
        default='IT & NOC Department, Itahari International College, ING, Itahari, Sunsari, Nepal',
        help_text='Full office address shown on the contact page.',
    )
    office_phone = models.CharField(
        max_length=60, blank=True, default='',
        help_text='Optional office phone number.',
    )

    # ── Office hours ────────────────────────────────────────────────────────
    # Stored as a JSON array: [{"day": "Monday", "hours": "10:00 AM – 4:00 PM"}, ...]
    # Empty list = use frontend defaults.
    office_hours = models.JSONField(
        default=list,
        blank=True,
        help_text=(
            'Office hours as a JSON array of {"day": "...", "hours": "..."} objects. '
            'Use "Closed" for hours to mark a closed day. '
            'Leave empty to use the frontend defaults.'
        ),
    )

    # ── Holidays / closures ─────────────────────────────────────────────────
    # Stored as a JSON array of date-range objects:
    #   [{"label": "Dashain Break", "start": "2026-10-02", "end": "2026-10-15"}, ...]
    # start and end are ISO date strings (YYYY-MM-DD), inclusive.
    # During a holiday period:
    #   - The homepage shows a "College closed" banner instead of the normal open/closed indicator.
    #   - Ticket submission shows a "reduced response time" notice.
    #   - SLA stale-ticket alerting is suspended (no overdue emails until reopening).
    holidays = models.JSONField(
        default=list,
        blank=True,
        help_text=(
            'College closure periods as a JSON array: '
            '[{"label": "...", "start": "YYYY-MM-DD", "end": "YYYY-MM-DD"}, ...]. '
            'Dates are inclusive. SLA alerts and overdue checks are paused during these periods.'
        ),
    )

    # ── Additional notes shown on the contact page ──────────────────────────
    walk_in_note = models.TextField(
        blank=True, default='',
        help_text='Walk-in support note shown on the contact page.',
    )
    accessibility_note = models.TextField(
        blank=True, default='',
        help_text='Accessibility support note shown on the contact page.',
    )
    account_recovery_note = models.TextField(
        blank=True, default='',
        help_text='Account recovery walk-in note shown on the contact page.',
    )

    # ── Footer / general ───────────────────────────────────────────────────
    institution_name = models.CharField(
        max_length=160,
        default='Itahari International College',
        help_text='Full institution name used in emails and the footer.',
    )
    department_name = models.CharField(
        max_length=160,
        default='IT & NOC Department',
        help_text='Department name used in emails and the footer.',
    )
    helpdesk_tagline = models.CharField(
        max_length=200,
        blank=True,
        default='Your first point of contact for IT support, account help, and self-service resources at IIC.',
        help_text='Short tagline shown in the site footer.',
    )

    # ── Account recovery email destination ────────────────────────────────────
    class RecoveryDestination(models.TextChoices):
        COLLEGE     = 'college',     'College email (requester account email)'
        ALTERNATIVE = 'alternative', 'Alternative contact email (from ticket form)'

    recovery_credentials_destination = models.CharField(
        max_length=15,
        choices=RecoveryDestination.choices,
        default=RecoveryDestination.COLLEGE,
        help_text=(
            'Where to send account recovery credentials. '
            '"College email" sends to the requester\'s @iic.edu.np address. '
            '"Alternative contact" sends to the personal email they provided on the form.'
        ),
    )

    # ── File upload configuration ──────────────────────────────────────────
    # These values are served publicly so the frontend can read them on load
    # and adjust the chunked upload behaviour without a code deploy.
    chunk_size_mb = models.PositiveSmallIntegerField(
        default=2,
        help_text=(
            'Size of each upload chunk in megabytes (1–50). '
            'Values ≤ 5 MB are recommended behind Cloudflare Tunnel to avoid '
            'proxy read timeouts. Larger values improve throughput on a '
            'direct server connection.'
        ),
    )
    upload_chunk_retries = models.PositiveSmallIntegerField(
        default=3,
        help_text=(
            'How many times to retry a failed chunk before aborting (0–10). '
            'Higher values help on unreliable connections.'
        ),
    )
    max_upload_size_gb = models.PositiveSmallIntegerField(
        default=25,
        help_text='Maximum file upload size in gigabytes (1–100).',
    )

    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Site settings'
        verbose_name_plural = 'Site settings'

    def __str__(self):
        return 'Site settings'

    @classmethod
    def get(cls) -> 'SiteSettings':
        """Return the singleton row, creating it with defaults if absent."""
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj


# ---------------------------------------------------------------------------
# File scan settings
# ---------------------------------------------------------------------------


class FileScanSettings(models.Model):
    """
    Singleton model — admin-configurable file scanning settings.

    Scanning pipeline (background Celery task):
      1. Magic-bytes check (local, instant) — if enabled
      2. VirusTotal scan (async, ~15–60 s) — if enabled and API key set

    The attachment scan_state field tracks: pending → clean | infected.
    Staff can only download clean files.
    """

    _VT_KEY_PLACEHOLDER = '••••••••'

    # ── Feature toggles ───────────────────────────────────────────────────────
    magic_bytes_enabled = models.BooleanField(
        default=True,
        help_text=(
            'Check the actual file signature (magic bytes) against the claimed '
            'MIME type. Catches renamed scripts disguised as PDFs or images. '
            'Fast, local, no external service required.'
        ),
    )
    virustotal_enabled = models.BooleanField(
        default=False,
        help_text=(
            'Upload attachments to VirusTotal for scanning by 70+ antivirus '
            'engines. Requires a valid API key. Files are shared with '
            'VirusTotal\'s database — do not enable for sensitive uploads '
            'such as ID documents.'
        ),
    )
    auto_block_infected = models.BooleanField(
        default=True,
        help_text=(
            'When True, files flagged as infected are blocked from download. '
            'When False, staff are alerted but the file remains accessible '
            '(useful for investigating false positives).'
        ),
    )

    # ── VirusTotal credentials ────────────────────────────────────────────────
    virustotal_api_key = models.CharField(
        max_length=256,
        blank=True,
        default='',
        help_text=(
            'VirusTotal Public API key. Free tier: 500 requests/day, '
            '4 requests/minute. Never echoed back in full — masked after save. '
            'Falls back to VIRUSTOTAL_API_KEY env var if blank.'
        ),
    )

    # ── Alert destination ─────────────────────────────────────────────────────
    alert_email = models.EmailField(
        blank=True,
        default='',
        help_text=(
            'Email address to notify when a file is flagged. '
            'Leave blank to use the site support email.'
        ),
    )

    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'File scan settings'
        verbose_name_plural = 'File scan settings'

    def __str__(self):
        return 'File scan settings'

    @classmethod
    def get(cls) -> 'FileScanSettings':
        """Return the singleton row, creating it with defaults if absent."""
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    def get_virustotal_api_key(self) -> str:
        """
        Return the effective VT API key: DB value first, then env var fallback.
        Never called from serializers — only from the Celery task.
        """
        import os
        return (
            self.virustotal_api_key.strip() or
            os.environ.get('VIRUSTOTAL_API_KEY', '').strip()
        )

    def save(self, *args, **kwargs):
        """Prevent accidental overwrite with the masked placeholder."""
        if self.virustotal_api_key == self._VT_KEY_PLACEHOLDER:
            # Re-read the current value from DB and restore it
            try:
                current = FileScanSettings.objects.get(pk=self.pk)
                self.virustotal_api_key = current.virustotal_api_key
            except FileScanSettings.DoesNotExist:
                self.virustotal_api_key = ''
        super().save(*args, **kwargs)


# ---------------------------------------------------------------------------
# Attachment scan log
# ---------------------------------------------------------------------------


class AttachmentScanLog(models.Model):
    """
    Audit trail for every file-scan decision made by the scan_attachment task.

    One row is written per scan step (magic-bytes check, VirusTotal check)
    so a single file upload can produce two rows.  The attachment FK is
    nullable — rows survive attachment deletion for the audit record.

    result values
    ─────────────
    clean    — scan passed.
    infected — scan flagged the file.
    error    — scan could not complete (e.g. VT API down).
    skipped  — scan step was disabled / no credentials configured.
    """

    class ScanType(models.TextChoices):
        MAGIC_BYTES  = 'magic_bytes',  'Magic Bytes'
        VIRUSTOTAL   = 'virustotal',   'VirusTotal'

    class Result(models.TextChoices):
        CLEAN    = 'clean',    'Clean'
        INFECTED = 'infected', 'Infected'
        ERROR    = 'error',    'Error'
        SKIPPED  = 'skipped',  'Skipped'

    attachment = models.ForeignKey(
        'TicketAttachment',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='scan_logs',
    )
    # Denormalised fields — survive attachment deletion
    ticket_ref = models.CharField(max_length=20, blank=True, default='',
                                  help_text='Ticket reference at time of scan.')
    file_name  = models.CharField(max_length=255, blank=True, default='',
                                  help_text='Original file name at time of scan.')

    scan_type  = models.CharField(max_length=20, choices=ScanType.choices)
    result     = models.CharField(max_length=20, choices=Result.choices, db_index=True)
    detail     = models.TextField(blank=True, default='')
    engine_count = models.PositiveIntegerField(
        null=True, blank=True,
        help_text='Total AV engines checked (VirusTotal only).',
    )
    scanned_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ['-scanned_at']
        verbose_name = 'Attachment scan log'
        verbose_name_plural = 'Attachment scan logs'

    def __str__(self):
        return (
            f'{self.get_scan_type_display()} — '
            f'{self.get_result_display()} — '
            f'{self.file_name or "unknown"} ({self.scanned_at:%Y-%m-%d %H:%M})'
        )


# ---------------------------------------------------------------------------
# Service status board
# ---------------------------------------------------------------------------


class ServiceStatus(models.Model):
    """
    Operational status for a single service category.

    One row per ServiceCategory. Administrators update the status from the
    admin panel; the public /status page renders all rows.

    status values
    ─────────────
    operational       All systems normal.
    degraded          Reduced performance or partial outage.
    outage            Service completely unavailable.
    maintenance       Scheduled maintenance in progress.
    """

    class Status(models.TextChoices):
        OPERATIONAL  = 'operational',  'Operational'
        DEGRADED     = 'degraded',     'Degraded performance'
        OUTAGE       = 'outage',       'Service outage'
        MAINTENANCE  = 'maintenance',  'Under maintenance'

    category = models.OneToOneField(
        'ServiceCategory',
        on_delete=models.CASCADE,
        related_name='service_status',
        help_text='The service category this status applies to.',
    )
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.OPERATIONAL,
    )
    message = models.CharField(
        max_length=500,
        blank=True,
        default='',
        help_text='Optional short message shown on the status page (e.g. "Scheduled downtime until 14:00").',
    )
    # When maintenance/outage started
    incident_started_at = models.DateTimeField(
        null=True, blank=True,
        help_text='When this incident/maintenance window began.',
    )
    # Expected resolution time
    estimated_resolution = models.DateTimeField(
        null=True, blank=True,
        help_text='Estimated time the service will be restored.',
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True, blank=True,
        related_name='service_status_updates',
        help_text='Administrator who last updated this status.',
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ('category__sort_order', 'category__name')
        verbose_name = 'Service status'
        verbose_name_plural = 'Service statuses'

    def __str__(self):
        return f'{self.category.name}: {self.get_status_display()}'


# ---------------------------------------------------------------------------
# Ticket satisfaction feedback
# ---------------------------------------------------------------------------


class TicketFeedback(models.Model):
    """
    Post-resolution satisfaction rating submitted by the ticket requester.

    One row per ticket. A requester can only submit feedback once
    (enforced by OneToOneField to Ticket).

    Rating: 1 (very dissatisfied) → 5 (very satisfied).
    """

    class Rating(models.IntegerChoices):
        VERY_DISSATISFIED = 1, 'Very dissatisfied'
        DISSATISFIED      = 2, 'Dissatisfied'
        NEUTRAL           = 3, 'Neutral'
        SATISFIED         = 4, 'Satisfied'
        VERY_SATISFIED    = 5, 'Very satisfied'

    ticket = models.OneToOneField(
        'Ticket',
        on_delete=models.CASCADE,
        related_name='feedback',
        help_text='The resolved/closed ticket this feedback is for.',
    )
    rating = models.PositiveSmallIntegerField(
        choices=Rating.choices,
        help_text='Satisfaction rating from 1 (worst) to 5 (best).',
    )
    comment = models.TextField(
        max_length=2000,
        blank=True,
        default='',
        help_text='Optional free-text feedback from the requester.',
    )
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='ticket_feedback',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ('-created_at',)
        verbose_name = 'Ticket feedback'
        verbose_name_plural = 'Ticket feedback'

    def __str__(self):
        return f'Feedback {self.rating}/5 on {self.ticket.reference}'


# ---------------------------------------------------------------------------
# Chunked file upload
# ---------------------------------------------------------------------------


import os as _os


def _chunk_upload_path(instance, filename):
    return f'_chunks/{instance.upload_id}/{filename}'


class ChunkedUpload(models.Model):
    """
    Tracks a multi-chunk file upload session.

    Flow
    ────
    1. POST /api/v1/upload/init/
       → creates a ChunkedUpload row, returns upload_id + chunk_size

    2. PUT  /api/v1/upload/{upload_id}/chunk/{index}/   (multipart, one chunk)
       → stores the chunk file, marks the index received

    3. POST /api/v1/upload/{upload_id}/finalize/
       → assembles all chunks in order, writes the final file, deletes chunks,
         marks is_complete=True, returns final_path (relative to MEDIA_ROOT)

    The finalizing view writes the assembled file to MEDIA_ROOT and then the
    caller (e.g. AdminSoftwareDetail PATCH) attaches final_path to the model.

    Stale uploads (is_complete=False, created > 24 h) can be cleaned up by a
    management command or cron.
    """

    class Status(models.TextChoices):
        PENDING   = 'pending',   'Pending'
        UPLOADING = 'uploading', 'Uploading'
        COMPLETE  = 'complete',  'Complete'
        FAILED    = 'failed',    'Failed'

    upload_id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='chunked_uploads',
    )
    original_name = models.CharField(max_length=255)
    total_size    = models.BigIntegerField(help_text='Total file size in bytes')
    total_chunks  = models.PositiveIntegerField()
    chunk_size    = models.PositiveIntegerField(help_text='Expected bytes per chunk (last may be smaller)')
    # Bitmask stored as a JSON list of received chunk indices for quick lookup
    received_chunks = models.JSONField(default=list)
    status   = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    # Populated after successful finalization — relative to MEDIA_ROOT
    final_path = models.CharField(max_length=500, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ('-created_at',)
        verbose_name = 'Chunked upload'
        verbose_name_plural = 'Chunked uploads'

    def __str__(self):
        return f'ChunkedUpload({self.original_name}, {self.status})'

    def chunk_dir(self) -> str:
        """Absolute path to the directory holding the individual chunk files."""
        from django.conf import settings as _s
        return _os.path.join(_s.MEDIA_ROOT, '_chunks', str(self.upload_id))

    def chunk_path(self, index: int) -> str:
        """Absolute path for chunk file at *index*."""
        return _os.path.join(self.chunk_dir(), f'{index:06d}')

    def all_chunks_received(self) -> bool:
        return len(self.received_chunks) == self.total_chunks

    def assemble(self, dest_relative: str) -> str:
        """
        Concatenate all chunk files in order and write to *dest_relative*
        (path relative to MEDIA_ROOT).  Returns the absolute destination path.
        Raises FileNotFoundError if any chunk is missing.
        """
        from django.conf import settings as _s
        dest_abs = _os.path.join(_s.MEDIA_ROOT, dest_relative)
        _os.makedirs(_os.path.dirname(dest_abs), exist_ok=True)
        with open(dest_abs, 'wb') as out:
            for i in range(self.total_chunks):
                chunk = self.chunk_path(i)
                if not _os.path.exists(chunk):
                    raise FileNotFoundError(f'Chunk {i} missing for upload {self.upload_id}')
                with open(chunk, 'rb') as f:
                    while True:
                        buf = f.read(1024 * 1024)  # 1 MB read buffer
                        if not buf:
                            break
                        out.write(buf)
        return dest_abs

    def cleanup_chunks(self):
        """Delete the temporary chunk directory."""
        import shutil
        chunk_dir = self.chunk_dir()
        if _os.path.isdir(chunk_dir):
            shutil.rmtree(chunk_dir, ignore_errors=True)
