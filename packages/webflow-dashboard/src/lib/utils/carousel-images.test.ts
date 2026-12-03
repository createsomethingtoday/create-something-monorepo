import { describe, expect, it } from 'vitest';
import {
  CAROUSEL_IMAGES_CHANGE_KEY,
  assetTypeUsesCarouselImages,
  withoutCarouselImagesChange
} from './carousel-images';

describe('assetTypeUsesCarouselImages', () => {
  it('is false for a template only', () => {
    expect(assetTypeUsesCarouselImages('Template')).toBe(false);
    expect(assetTypeUsesCarouselImages('App')).toBe(true);
    expect(assetTypeUsesCarouselImages('Library')).toBe(true);
  });

  it('keeps the control when the type is not known', () => {
    expect(assetTypeUsesCarouselImages(undefined)).toBe(true);
    expect(assetTypeUsesCarouselImages(null)).toBe(true);
  });
});

describe('withoutCarouselImagesChange', () => {
  it('removes the carousel entry and keeps the other entries', () => {
    const changes = {
      [CAROUSEL_IMAGES_CHANGE_KEY]: { added: [{ url: 'https://example.com/a.webp' }], removed: 0 },
      'Short Description': { from: 'Old', to: 'New' }
    };

    expect(withoutCarouselImagesChange(changes)).toEqual({
      'Short Description': { from: 'Old', to: 'New' }
    });
    // The input is not changed.
    expect(Object.keys(changes)).toHaveLength(2);
  });

  it('gives an empty record when the carousel entry was the only change', () => {
    expect(
      withoutCarouselImagesChange({ [CAROUSEL_IMAGES_CHANGE_KEY]: { added: [], removed: 1 } })
    ).toEqual({});
  });

  it('returns other values as they are', () => {
    const untouched = { 'Short Description': { from: 'Old', to: 'New' } };
    expect(withoutCarouselImagesChange(untouched)).toBe(untouched);
    expect(withoutCarouselImagesChange('Changed the description')).toBe('Changed the description');
    expect(withoutCarouselImagesChange(undefined)).toBeUndefined();
  });
});
