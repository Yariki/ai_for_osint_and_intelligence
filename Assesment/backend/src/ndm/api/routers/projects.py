"""Projects and their attested scope (FR-PRJ-1 to FR-PRJ-6).

Every endpoint that changes data writes its audit entry and commits as its last
step, so the change and the entry are one transaction.
"""

from datetime import UTC, datetime

from fastapi import APIRouter, Request
from sqlalchemy import delete, func, insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from ndm.api.deps import CurrentSessionDep, DbDep, SettingsDep
from ndm.api.errors import ApiError
from ndm.api.pagination import Page, PageParamsDep
from ndm.api.schemas.common import ErrorDetail
from ndm.api.schemas.projects import (
    ProjectCreate,
    ProjectOut,
    ProjectUpdate,
    ScopeChangeOut,
    ScopeEntryOut,
    ScopeOut,
    ScopeUpdate,
)
from ndm.core import scope as scope_rules
from ndm.db.audit import record_audit
from ndm.db.models import Account, AuditEvent, Project, ProjectState, ScopeEntry, ScopeEntryKind
from ndm.db.scope import project_scope

router = APIRouter(prefix="/projects", tags=["projects"])


def _project_out(project: Project) -> ProjectOut:
    return ProjectOut(
        id=project.id,
        name=project.name,
        description=project.description,
        state=project.state,
        created_at=project.created_at,
    )


async def _get_project(db: AsyncSession, project_id: int, *, for_write: bool = False) -> Project:
    """Load a project, or answer 404. A deleted project does not exist for any endpoint (I3).

    ``for_write`` locks the row, so two changes to one project run one after the
    other, and rejects an archived project, which is read-only.
    """
    query = select(Project).where(Project.id == project_id, Project.deleted_at.is_(None))
    if for_write:
        query = query.with_for_update()
    project = await db.scalar(query)
    if project is None:
        raise ApiError(404, "not_found", "The project does not exist.")
    if for_write and project.state is not ProjectState.ACTIVE:
        raise ApiError(409, "project_archived", "The project is archived and read-only.")
    return project


# --- Projects ---


@router.get("")
async def list_projects(db: DbDep, page: PageParamsDep) -> Page[ProjectOut]:
    visible = Project.deleted_at.is_(None)
    total = await db.scalar(select(func.count()).select_from(Project).where(visible))
    projects = await db.scalars(
        select(Project).where(visible).order_by(Project.id).limit(page.limit).offset(page.offset)
    )
    return Page(
        items=[_project_out(project) for project in projects],
        total=total or 0,
        limit=page.limit,
        offset=page.offset,
    )


@router.post("", status_code=201)
async def create_project(body: ProjectCreate, current: CurrentSessionDep, db: DbDep) -> ProjectOut:
    project = Project(name=body.name, description=body.description)
    db.add(project)
    await db.flush()
    await db.refresh(project)
    await record_audit(
        db,
        actor=current.account.username,
        action="project.create",
        object_type="project",
        object_id=project.id,
        details={"name": project.name},
    )
    await db.commit()
    return _project_out(project)


@router.get("/{project_id}")
async def get_project(project_id: int, db: DbDep) -> ProjectOut:
    return _project_out(await _get_project(db, project_id))


@router.patch("/{project_id}")
async def update_project(project_id: int, body: ProjectUpdate, db: DbDep) -> ProjectOut:
    """Rename or describe a project."""
    project = await _get_project(db, project_id, for_write=True)
    if body.name is not None:
        project.name = body.name
    if body.description is not None:
        project.description = body.description
    await db.commit()
    return _project_out(project)


@router.post("/{project_id}/archive")
async def archive_project(project_id: int, current: CurrentSessionDep, db: DbDep) -> ProjectOut:
    """Archive a project. It stays readable and rejects every later change."""
    project = await _get_project(db, project_id, for_write=True)
    project.state = ProjectState.ARCHIVED
    await record_audit(
        db,
        actor=current.account.username,
        action="project.archive",
        object_type="project",
        object_id=project.id,
        details={"name": project.name},
    )
    await db.commit()
    return _project_out(project)


@router.delete("/{project_id}", status_code=204)
async def delete_project(
    project_id: int, current: CurrentSessionDep, db: DbDep, confirm: bool = False
) -> None:
    """Delete a project. It is hidden from every endpoint at once; audit entries stay (I3)."""
    if not confirm:
        raise ApiError(
            400, "confirmation_required", "Deleting a project needs explicit confirmation."
        )
    # An archived project can be deleted, so the archive check of for_write is not used.
    project = await db.scalar(
        select(Project)
        .where(Project.id == project_id, Project.deleted_at.is_(None))
        .with_for_update()
    )
    if project is None:
        raise ApiError(404, "not_found", "The project does not exist.")
    project.deleted_at = datetime.now(UTC)
    await record_audit(
        db,
        actor=current.account.username,
        action="project.delete",
        object_type="project",
        object_id=project.id,
        details={"name": project.name},
    )
    await db.commit()


# --- Scope ---


async def _scope_out(db: AsyncSession, project_id: int) -> ScopeOut:
    rows = await db.execute(
        select(ScopeEntry, Account.username)
        .join(Account, Account.id == ScopeEntry.account_id)
        .where(ScopeEntry.project_id == project_id)
        .order_by(ScopeEntry.id)
    )
    return ScopeOut(
        entries=[
            ScopeEntryOut(
                id=entry.id,
                project_id=entry.project_id,
                account_id=entry.account_id,
                approved_by=username,
                approved_at=entry.approved_at,
                kind=entry.kind,
                text=entry.original_text,
                start=str(entry.start_address),
                end=str(entry.end_address),
            )
            for entry, username in rows
        ]
    )


@router.get("/{project_id}/scope")
async def get_scope(project_id: int, db: DbDep) -> ScopeOut:
    """All approved scope entries in the project."""
    project = await _get_project(db, project_id)
    return await _scope_out(db, project.id)


@router.post("/{project_id}/scope")
async def add_scope_entries(
    project_id: int,
    body: ScopeUpdate,
    request: Request,
    current: CurrentSessionDep,
    db: DbDep,
    settings: SettingsDep,
) -> ScopeOut:
    """Approve additional entries for this project."""
    return await _save_scope(project_id, body, request, current, db, settings, append=True)


@router.put("/{project_id}/scope")
async def replace_scope(
    project_id: int,
    body: ScopeUpdate,
    request: Request,
    current: CurrentSessionDep,
    db: DbDep,
    settings: SettingsDep,
) -> ScopeOut:
    """Set the complete project scope. Omitted entries are removed."""
    return await _save_scope(project_id, body, request, current, db, settings, append=False)


async def _save_scope(
    project_id: int,
    body: ScopeUpdate,
    request: Request,
    current: CurrentSessionDep,
    db: DbDep,
    settings: SettingsDep,
    *,
    append: bool,
) -> ScopeOut:
    if not body.authorized:
        raise ApiError(
            422,
            "attestation_required",
            "Confirm that you are authorized to scan the listed ranges.",
        )
    project = await _get_project(db, project_id, for_write=True)

    previous = await project_scope(db, project.id)
    try:
        entries = scope_rules.validate_scope(
            body.entries,
            existing=previous if append else (),
            never_scan=request.app.state.never_scan,
            ceiling=settings.project_scope_ceiling,
            allow_non_public=settings.allow_non_public_targets,
        )
    except scope_rules.ScopeRejected as rejected:
        raise ApiError(
            422,
            "scope_rejected",
            "The scope was not saved.",
            details=[
                ErrorDetail(
                    field=None if error.index is None else f"entries.{error.index}",
                    code=error.code,
                    message=error.message,
                )
                for error in rejected.errors
            ],
        ) from rejected

    previous_texts = {entry.text for entry in previous}
    requested = {entry.text: entry for entry in entries}
    if not append and previous_texts.difference(requested):
        await db.execute(
            delete(ScopeEntry).where(
                ScopeEntry.project_id == project.id,
                ScopeEntry.original_text.not_in(list(requested)),
            )
        )
    added = [
        {
            "project_id": project.id,
            "account_id": current.account.id,
            "kind": ScopeEntryKind(entry.kind),
            "original_text": entry.text,
            "start_address": entry.start,
            "end_address": entry.end,
        }
        for entry in requested.values()
        if entry.text not in previous_texts
    ]
    if added:
        await db.execute(insert(ScopeEntry), added)
    result = await _scope_out(db, project.id)
    await record_audit(
        db,
        actor=current.account.username,
        action="scope.change",
        object_type="project",
        object_id=project.id,
        details={
            "account_id": current.account.id,
            "entries": [entry.text for entry in result.entries],
        },
    )
    await db.commit()
    return result


@router.get("/{project_id}/scope/history")
async def scope_history(project_id: int, db: DbDep, page: PageParamsDep) -> Page[ScopeChangeOut]:
    """Scope changes from the project audit log, newest first."""
    project = await _get_project(db, project_id)
    filters = (
        AuditEvent.action == "scope.change",
        AuditEvent.object_type == "project",
        AuditEvent.object_id == str(project.id),
    )
    total = await db.scalar(select(func.count()).select_from(AuditEvent).where(*filters))
    events = await db.scalars(
        select(AuditEvent)
        .where(*filters)
        .order_by(AuditEvent.id.desc())
        .limit(page.limit)
        .offset(page.offset)
    )
    return Page(
        items=[
            ScopeChangeOut(
                id=e.id, changed_at=e.occurred_at, changed_by=e.actor, entries=e.details["entries"]
            )
            for e in events
        ],
        total=total or 0,
        limit=page.limit,
        offset=page.offset,
    )
