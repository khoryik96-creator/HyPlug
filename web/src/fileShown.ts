// Which files the browser shows in the page (a PDF, or a picture it can
// draw). An iPhone picture in Apple's HEIC format (1.118.0) is read for its
// text like any picture, but Chrome and Edge cannot draw it: it is offered
// to download instead of shown broken.
export const HEIC = "image/heic";

/** Whether the page can show this file as it is. */
export const browserShows = (contentType: string): boolean =>
  contentType === "application/pdf" || (contentType.startsWith("image/") && contentType !== HEIC);

/** Said where a HEIC picture would be shown. */
export const HEIC_NOT_SHOWN = "An iPhone picture (HEIC): browsers cannot show it here. Download it to look at it; its text is read all the same.";
