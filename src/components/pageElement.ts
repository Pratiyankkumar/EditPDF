/** The id of a page's element, so the app can scroll to it. */
export function pageElementId(pageIndex: number): string {
  return `page-${pageIndex + 1}`;
}
