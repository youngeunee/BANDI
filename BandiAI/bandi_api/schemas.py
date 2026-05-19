from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, Field


class JobRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    job_id: str = Field(alias="jobId")
    url: Optional[str] = None
    source_url: Optional[str] = Field(default=None, alias="sourceUrl")
    bucket: Optional[str] = None
    key: Optional[str] = None
    title: Optional[str] = None


class JobRecord(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    job_id: str = Field(alias="jobId")
    url: Optional[str] = None
    status: str
    stage: Optional[str] = None
    s3_url: Optional[str] = Field(default=None, alias="s3Url")
    error_message: Optional[str] = Field(default=None, alias="errorMessage")
    analysis: Optional[dict[str, Any]] = None
    outputs: Optional[dict[str, str]] = None
    stem_urls: Optional[dict[str, str]] = Field(default=None, alias="stemUrls")
    updated_at: float = Field(alias="updatedAt")
