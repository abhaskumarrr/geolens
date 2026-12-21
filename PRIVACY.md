# GeoLens Privacy Policy

Last updated: 22 December 2026

## Overview

GeoLens has no developer server, no accounts, no analytics, and no ads. The developer receives no data from you or from the pages you audit.

## Page capture and auditing

When you click **Capture page**, GeoLens reads the current tab's rendered HTML in the browser and fetches the page URL (without the hash fragment), `/robots.txt`, and `/llms.txt` directly from that site without cookies (`credentials: 'omit'`). If a fetch fails for a reason other than timeout, GeoLens sends one `redirect: 'manual'` probe without cookies to check whether the response was a cross-origin redirect. All parsing, scoring, and fix-prompt generation happen locally in the extension.

## Optional Gemini API integration

AI analysis is off by default and requires your own Google Gemini API key.

- **Listing models:** Only if you save an API key, GeoLens sends that key in the `x-goog-api-key` header to Google's Gemini API (`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200`) to populate the Flash model selector.
- **Analyzing a page:** Only after you click **Analyze with AI**, review the inline preview, and click **Send**, GeoLens sends distilled text from the raw HTML (title, meta description, and visible body text up to 8,000 characters), the page URL (`origin + pathname`, without query parameters or hash fragment), and fixed analysis instructions and JSON schema to Google's Gemini API under Google's terms.
- On the Gemini API free tier, data sent to Google may be used to improve Google's models. Do not send confidential or internal content.

The use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements.

## Local storage

Your optional Gemini API key (`geminiKey`) and selected model (`geminiModel`) are stored in `chrome.storage.local` (restricted to trusted extension contexts via `setAccessLevel`, and not encrypted by the extension). They remain on your device until you click **Remove** or uninstall the extension. GeoLens does not display your saved key back, place it in URLs, or include it in error messages.

## Contact

For questions or privacy issues, open an issue at: https://github.com/abhaskumarrr/geolens/issues
