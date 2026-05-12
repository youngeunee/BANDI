from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class JobRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    job_id: str = Field(alias="jobId")
    url: str | None = None
    source_url: str | None = Field(default=None, alias="sourceUrl")
    bucket: str | None = None
    key: str | None = None


class JobRecord(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    job_id: str = Field(alias="jobId")
    url: str | None = None
    status: str
    stage: str | None = None
    s3_url: str | None = Field(default=None, alias="s3Url")
    error_message: str | None = Field(default=None, alias="errorMessage")
    analysis: dict[str, Any] | None = None
    outputs: dict[str, str] | None = None
    updated_at: float = Field(alias="updatedAt")
