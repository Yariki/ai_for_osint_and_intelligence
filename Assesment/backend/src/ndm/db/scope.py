"""Read the approved ranges used at admission and again at dispatch."""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ndm.core import scope as scope_rules
from ndm.db.models import ScopeEntry


async def project_scope(db: AsyncSession, project_id: int) -> list[scope_rules.ScopeEntry]:
    entries = await db.scalars(
        select(ScopeEntry).where(ScopeEntry.project_id == project_id).order_by(ScopeEntry.id)
    )
    return [
        scope_rules.ScopeEntry(e.kind.value, e.original_text, e.start_address, e.end_address)
        for e in entries
    ]
