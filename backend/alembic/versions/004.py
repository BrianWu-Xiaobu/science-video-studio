"""Keep pre-key projects private until explicitly migrated by the local owner."""

from alembic import op
import sqlalchemy as sa

revision = "004"
down_revision = "003"


def upgrade():
    op.add_column(
        "episodes",
        sa.Column("owner_id", sa.String, nullable=False, server_default="local"),
    )
    op.create_index("ix_episodes_owner_updated", "episodes", ["owner_id", "updated"])
