export interface FetchedResource {
  url: string;
  finalUrl: string | null;
  status: number | null;
  contentType: string | null;
  xRobotsTag: string | null;
  body: string | null;
  truncated: boolean;
  redirectBlocked: boolean;
  error: string | null;
}

export interface PageCapture {
  url: string;
  capturedAt: string; // ISO 8601
  renderedHtml: string;
  renderedTruncated: boolean;
  raw: FetchedResource;
  robotsTxt: FetchedResource;
  llmsTxt: FetchedResource;
}
