from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('helpdesk', '0046_two_factor'),
    ]

    operations = [
        migrations.AddField(
            model_name='sitesettings',
            name='holidays',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text=(
                    'College closure periods as a JSON array: '
                    '[{"label": "...", "start": "YYYY-MM-DD", "end": "YYYY-MM-DD"}, ...]. '
                    'Dates are inclusive. SLA alerts and overdue checks are paused during these periods.'
                ),
            ),
        ),
    ]
