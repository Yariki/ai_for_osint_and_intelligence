"""Store active scope approvals directly on each project entry.

Revision ID: 0008
Revises: 0007
"""

import sqlalchemy as sa
from alembic import op

from ndm.core.settings import Settings

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("scope_entry", sa.Column("project_id", sa.BigInteger))
    op.add_column("scope_entry", sa.Column("account_id", sa.BigInteger))
    op.add_column("scope_entry", sa.Column("approved_at", sa.DateTime(timezone=True)))
    # Old PUTs replaced the complete scope. Only the current approval is active.
    op.execute("""
        UPDATE scope_entry e
        SET project_id = a.project_id, account_id = a.account_id, approved_at = a.created_at
        FROM attestation a JOIN project p
          ON p.id = a.project_id AND p.current_attestation_id = a.id
        WHERE e.attestation_id = a.id
    """)
    op.execute("DELETE FROM scope_entry WHERE project_id IS NULL")
    op.execute("""
        DELETE FROM scope_entry e USING scope_entry kept
        WHERE e.project_id = kept.project_id AND e.original_text = kept.original_text
          AND e.id > kept.id
    """)
    op.alter_column("scope_entry", "account_id", nullable=False)
    op.alter_column("scope_entry", "project_id", nullable=False)
    op.alter_column("scope_entry", "approved_at", nullable=False, server_default=sa.func.now())
    op.create_foreign_key(
        None, "scope_entry", "project", ["project_id"], ["id"], ondelete="CASCADE"
    )
    op.create_foreign_key(None, "scope_entry", "account", ["account_id"], ["id"])
    op.create_unique_constraint(
        "uq_scope_entry_project_text", "scope_entry", ["project_id", "original_text"]
    )
    for table in ("scope_entry", "scan", "traceroute_run"):
        op.drop_column(table, "attestation_id")
    op.drop_column("project", "current_attestation_id")
    op.drop_table("attestation")


def downgrade() -> None:
    # Old scans require an exact, immutable approval version. Fabricating one
    # from today's ranges would give historical work the wrong authorization.
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT FROM scope_entry) OR EXISTS (SELECT FROM scan)
                OR EXISTS (SELECT FROM traceroute_run) THEN
                RAISE EXCEPTION 'Restore a pre-0008 backup to downgrade populated scope data';
            END IF;
        END $$
    """)
    op.create_table(
        "attestation",
        sa.Column("id", sa.BigInteger, sa.Identity(always=True), primary_key=True),
        sa.Column(
            "project_id",
            sa.BigInteger,
            sa.ForeignKey("project.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("account_id", sa.BigInteger, sa.ForeignKey("account.id"), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )
    op.create_index("ix_attestation_project_id", "attestation", ["project_id"])
    op.execute(f'GRANT SELECT, INSERT, UPDATE, DELETE ON attestation TO "{Settings().app_db_role}"')
    op.add_column(
        "project",
        sa.Column(
            "current_attestation_id",
            sa.BigInteger,
            sa.ForeignKey("attestation.id", ondelete="SET NULL"),
        ),
    )
    for table in ("scope_entry", "scan", "traceroute_run"):
        ondelete = "CASCADE" if table == "scope_entry" else None
        op.add_column(
            table,
            sa.Column(
                "attestation_id",
                sa.BigInteger,
                sa.ForeignKey("attestation.id", ondelete=ondelete),
                nullable=False,
            ),
        )
    op.create_index("ix_scope_entry_attestation_id", "scope_entry", ["attestation_id"])
    for column in ("project_id", "account_id", "approved_at"):
        op.drop_column("scope_entry", column)
