# Bandi Chrome Extension

Static Manifest V3 Chrome extension for developer-mode loading.

## Load

1. Open Chrome `chrome://extensions`.
2. Enable Developer mode.
3. Select Load unpacked.
4. Select the `FE/extension` folder.

## Local Test

Spring must be running.

```text
POST http://localhost:8080/api/v1/jobs
body: { "url": "<current tab url>" }
```

If the Spring address is different, change it in the popup `Spring API` input
or the Options page.
