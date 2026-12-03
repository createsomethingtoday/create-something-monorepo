/**
 * Carousel images and asset types.
 *
 * Template detail pages do not show carousel images, so the dashboard does not
 * ask for them on a template and does not write them. App screenshots use the
 * same Airtable field, and a Library keeps the control. Stored images are not
 * deleted: a template save leaves the field as it is.
 */

/** Key of the carousel images entry in an asset version change record. */
export const CAROUSEL_IMAGES_CHANGE_KEY = 'fldneaPyoRXBAVtS1';

export function assetTypeUsesCarouselImages(type: string | undefined | null): boolean {
  return type !== 'Template';
}

/**
 * Remove the carousel images entry from a structured change record. A change
 * summary that is a string, or any other value, is returned as it is.
 */
export function withoutCarouselImagesChange<T>(changes: T): T {
  if (typeof changes !== 'object' || changes === null || Array.isArray(changes)) return changes;
  if (!(CAROUSEL_IMAGES_CHANGE_KEY in changes)) return changes;
  const { [CAROUSEL_IMAGES_CHANGE_KEY]: _carousel, ...rest } = changes as Record<string, unknown>;
  return rest as T;
}
