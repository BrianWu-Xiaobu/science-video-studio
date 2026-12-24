"""Keep a durable link from writing jobs to the approved structure."""

from alembic import op
import sqlalchemy as sa

revision = "002"
down_revision = "001"


def upgrade():
    op.add_column("drafts", sa.Column("parent", sa.String, nullable=True))
