"""Project ownership and approval provenance survive the move off attestations."""

import asyncio
from datetime import UTC, datetime

from sqlalchemy import pool, text
from sqlalchemy.ext.asyncio import create_async_engine

from tests.integration.conftest import run_alembic


async def test_only_active_entries_are_migrated_with_their_approver(scratch_database: str) -> None:
    await asyncio.to_thread(run_alembic, scratch_database, "upgrade", "0007")
    engine = create_async_engine(scratch_database, poolclass=pool.NullPool)
    try:
        async with engine.begin() as db:
            for statement in (
                "INSERT INTO account (username, password_hash) VALUES ('a', 'h'), ('b', 'h')",
                "INSERT INTO project (name) VALUES ('A'), ('B'), ('Cleared')",
                """INSERT INTO attestation (project_id, account_id, created_at) VALUES
                    (1, 1, '2026-01-01 UTC'), (1, 2, '2026-01-02 UTC'),
                    (2, 1, '2026-01-03 UTC'), (3, 1, '2026-01-01 UTC'),
                    (3, 1, '2026-01-04 UTC')""",
                """UPDATE project SET current_attestation_id =
                    CASE id WHEN 1 THEN 2 WHEN 2 THEN 3 ELSE 5 END""",
                """INSERT INTO scope_entry
                    (attestation_id, kind, original_text, start_address, end_address)
                    SELECT approval, 'address', addr, addr::inet, addr::inet FROM
                    (VALUES (1, '1.1.1.1'), (2, '8.8.8.8'), (2, '8.8.8.8'),
                            (3, '8.8.8.8'), (4, '9.9.9.9')) AS entries(approval, addr)""",
            ):
                await db.execute(text(statement))

        await asyncio.to_thread(run_alembic, scratch_database, "upgrade", "0008")
        async with engine.connect() as db:
            approved = await db.execute(
                text(
                    "SELECT project_id, account_id, approved_at, original_text "
                    "FROM scope_entry ORDER BY project_id"
                )
            )
            assert approved.all() == [
                (1, 2, datetime(2026, 1, 2, tzinfo=UTC), "8.8.8.8"),
                (2, 1, datetime(2026, 1, 3, tzinfo=UTC), "8.8.8.8"),
            ]
    finally:
        await engine.dispose()
