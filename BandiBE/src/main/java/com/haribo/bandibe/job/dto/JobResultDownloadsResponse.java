package com.haribo.bandibe.job.dto;

import java.util.List;

public record JobResultDownloadsResponse(
        List<JobResultDownloadItem> files
) {
}
