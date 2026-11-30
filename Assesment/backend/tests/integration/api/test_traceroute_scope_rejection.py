"""Check 3.6, API part: a traceroute to an address outside the scope, a
non-public address or one on the never-scan list is refused, nothing is
created, and the attempt is in the audit log."""

from typing import Any

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ndm.db.models import AuditEvent, Scan, TracerouteRun, VantagePoint
from ndm.orchestrator.traceroute import dispatch
from tests.integration.api.test_datasets import RecordingPublisher
from tests.integration.orchestrator.conftest import Outbox


@pytest.fixture
def published(app: FastAPI) -> list[Any]:
    publisher = RecordingPublisher()
    app.state.commands = publisher
    return publisher.commands


async def refused(
    client: AsyncClient, db: AsyncSession, project: int, target: str
) -> tuple[Any, AuditEvent | None]:
    response = await client.post(f"/api/v1/projects/{project}/traceroutes", json={"target": target})
    await db.commit()
    entry = await db.scalar(
        select(AuditEvent)
        .where(AuditEvent.action == "traceroute.rejected")
        .order_by(AuditEvent.id.desc())
    )
    return response, entry


@pytest.mark.parametrize(
    ("target", "reason"),
    # The scope of the recorded scan runs from 1.0.0.0 to 200.3.13.255.
    [("201.0.0.1", "out_of_scope"), ("223.1.1.1", "out_of_scope"), ("10.0.0.1", "non_public")],
)
async def test_target_outside_the_scope_is_refused_and_audited(
    client: AsyncClient,
    enriched_scan: Scan,
    published: list[Any],
    db_session: AsyncSession,
    target: str,
    reason: str,
) -> None:
    response, entry = await refused(client, db_session, enriched_scan.project_id, target)

    assert response.status_code == 422
    body = response.json()["error"]
    assert (body["code"], body["details"][0]["code"]) == ("target_rejected", reason)
    assert entry is not None
    assert (entry.actor, entry.object_type, entry.object_id) == (
        "analyst",
        "project",
        str(enriched_scan.project_id),
    )
    assert entry.details == {"point": "api", "target": target, "reason": reason}
    assert await db_session.scalar(select(func.count()).select_from(TracerouteRun)) == 0
    assert published == []


@pytest.mark.parametrize("extra_env", [{"NDM_NEVER_SCAN": "8.8.8.8"}])
async def test_target_on_the_never_scan_list_is_refused_and_audited(
    client: AsyncClient, enriched_scan: Scan, db_session: AsyncSession
) -> None:
    response, entry = await refused(client, db_session, enriched_scan.project_id, "8.8.8.8")

    assert response.status_code == 422
    assert response.json()["error"]["details"][0]["code"] == "never_scan"
    assert entry is not None and entry.details["reason"] == "never_scan"


async def test_a_project_without_a_scope_has_no_target(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    project = (await client.post("/api/v1/projects", json={"name": "No scope"})).json()["id"]

    response, entry = await refused(client, db_session, project, "8.8.8.8")

    assert response.status_code == 422
    assert entry is not None and entry.details["reason"] == "out_of_scope"


async def test_a_target_inside_the_scope_is_accepted(
    client: AsyncClient, enriched_scan: Scan, db_session: AsyncSession
) -> None:
    response, entry = await refused(client, db_session, enriched_scan.project_id, "8.8.8.200")

    assert response.status_code == 201
    assert entry is None


async def test_separately_approved_ranges_are_project_local(
    client: AsyncClient, published: list[Any], db_session: AsyncSession, outbox: Outbox
) -> None:
    async def project(name: str, ranges: list[str]) -> int:
        created: int = (await client.post("/api/v1/projects", json={"name": name})).json()["id"]
        for entry in ranges:
            approval = await client.post(
                f"/api/v1/projects/{created}/scope", json={"entries": [entry], "authorized": True}
            )
            assert approval.status_code == 200
        return created

    first = await project("Edge", ["8.8.8.0/24", "1.1.1.1"])
    await project("Core", ["9.9.9.0/24"])
    url = f"/api/v1/projects/{first}/traceroutes"
    for target in ("8.8.8.1", "1.1.1.1"):
        assert (await client.post(url, json={"target": target})).status_code == 201
    rejected = await client.post(url, json={"target": "9.9.9.9"})
    assert rejected.status_code == 422
    assert rejected.json()["error"]["details"][0]["code"] == "out_of_scope"
    assert len(published) == 2

    vantage = VantagePoint(name="test")
    db_session.add(vantage)
    await db_session.commit()
    await dispatch(
        db_session,
        outbox.publish_traceroute,
        vantage=vantage,
        ceiling=2,
        never_scan=[],
        allow_non_public=False,
    )
    assert [str(job.target) for job in outbox.traceroutes] == ["8.8.8.1", "1.1.1.1"]
    for job in outbox.traceroutes:
        assert [(str(low), str(high)) for low, high in job.scope] == [
            ("8.8.8.0", "8.8.8.255"),
            ("1.1.1.1", "1.1.1.1"),
        ]
