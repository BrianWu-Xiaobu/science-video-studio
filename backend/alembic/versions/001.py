from alembic import op
import sqlalchemy as sa

revision = "001"
down_revision = None


def upgrade():
    op.create_table(
        "drafts",
        sa.Column("id", sa.String, primary_key=True),
        *(
            sa.Column(k, sa.String, nullable=False)
            for k in ("owner_id", "title", "mode", "instruction", "status")
        ),
        sa.Column("text", sa.Text, nullable=False),
        sa.Column("consent", sa.Boolean, nullable=False),
        sa.Column("updated", sa.Integer, nullable=False),
        sa.Column("line", sa.Integer),
        sa.Column("choice", sa.Integer),
        sa.Column("error", sa.String),
        sa.Column("result", sa.JSON),
    )
