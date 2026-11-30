import { tagCreativeVariants } from '../utils/urlNormalizer';

// Same matching rule the mobile app applies (getAdBottomImageUrl / getAdFullscreenImageUrl)
const appBottom = (urls: string[]) => urls.find((u) => u.includes('/bottom'));
const appFullscreen = (urls: string[]) => urls.find((u) => u.includes('/fullscreen'));

const CDN = 'https://d1rjsfuv5lw0hw.cloudfront.net/ad-creatives/admin';

describe('tagCreativeVariants', () => {
  it('makes "-bottom"/"-fullscreen" creatives visible to the app without changing the image path', () => {
    const raw = [`${CDN}/1781264332359-bottom.jpeg`, `${CDN}/1781264332572-fullscreen.jpeg`];
    const out = tagCreativeVariants(raw);

    expect(appBottom(out)).toBe(`${raw[0]}#/bottom`);
    expect(appFullscreen(out)).toBe(`${raw[1]}#/fullscreen`);
    expect(out.map((u) => u.split('#')[0])).toEqual(raw);
  });

  it('treats the first untagged creative as the bottom banner', () => {
    const raw = [`${CDN}/1700000000000-abc123.png`];
    expect(appBottom(tagCreativeVariants(raw))).toBe(`${raw[0]}#/bottom`);
  });

  it('leaves already-tagged URLs and empty input untouched', () => {
    const tagged = ['https://api.example.com/api/ads/image/1/bottom'];
    expect(tagCreativeVariants(tagged)).toEqual(tagged);
    expect(tagCreativeVariants([])).toEqual([]);
  });
});
