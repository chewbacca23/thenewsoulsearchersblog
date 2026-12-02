import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  bodyImagePaths,
  imageBlock,
  isImageBlock,
  planRidePhotos,
  safePhotoSrc,
  splitWideImages,
  weaveStoryMarkdown,
} from './story-photos.js';

describe('safePhotoSrc', () => {
  it('keeps a ride photo and drops junk', () => {
    assert.equal(safePhotoSrc('/stories/img_6440-2.jpg'), '/stories/img_6440-2.jpg');
    assert.equal(safePhotoSrc('javascript:alert(1)'), '');
    assert.equal(safePhotoSrc('/stories/../secret.jpg'), '');
    assert.equal(safePhotoSrc('https://evil.example/x.jpg'), '');
  });
});

describe('bodyImagePaths', () => {
  it('reads markdown and html photos in the story', () => {
    assert.deepEqual(
      bodyImagePaths(
        'Hello\n\n![Patches](/stories/img_6440-2.jpg)\n\nMore\n\n<img src="/stories/img_6441.jpg" alt="">',
      ),
      ['/stories/img_6440-2.jpg', '/stories/img_6441.jpg'],
    );
  });
});

describe('isImageBlock', () => {
  it('spots a photo block', () => {
    assert.equal(isImageBlock('![](/stories/img_6440-2.jpg)'), true);
    assert.equal(isImageBlock('Sitting in front of me are two small patches.'), false);
  });
});

describe('weaveStoryMarkdown', () => {
  it('puts each extra photo just before the paragraph it sits beside', () => {
    const woven = weaveStoryMarkdown(
      'First paragraph.\n\nSecond paragraph.\n\nThird paragraph.\n\nFourth paragraph.',
      ['/stories/a.jpg', '/stories/b.jpg'],
    );
    assert.equal(
      woven,
      [
        'First paragraph.',
        '![](/stories/a.jpg)',
        'Second paragraph.',
        '![](/stories/b.jpg)',
        'Third paragraph.',
        'Fourth paragraph.',
      ].join('\n\n'),
    );
    // Shot lands immediately before its paragraph (float:right sits beside it).
    assert.ok(woven.indexOf('/stories/a.jpg') < woven.indexOf('Second paragraph.'));
    assert.ok(woven.indexOf('/stories/b.jpg') < woven.indexOf('Third paragraph.'));
  });

  it('leaves the story alone when there are no extra photos', () => {
    assert.equal(weaveStoryMarkdown('Just text.', []), 'Just text.');
  });

  it('uses the photos as the story when there is no text yet', () => {
    assert.equal(
      weaveStoryMarkdown('', ['/stories/a.jpg', '/stories/b.jpg']),
      '![](/stories/a.jpg)\n\n![](/stories/b.jpg)',
    );
  });
});

describe('splitWideImages', () => {
  it('lifts a wide band out of the story and keeps the headed parts', () => {
    const split = splitWideImages(
      '![wide: Cervélo S5 cockpit, Dura-Ace, and Reserve wheel](/stories/s5-reef-blue-wide.jpg)\n\n## The bike\n\nA Cervélo S5.',
    );
    assert.deepEqual(split.wide, [
      {
        alt: 'Cervélo S5 cockpit, Dura-Ace, and Reserve wheel',
        src: '/stories/s5-reef-blue-wide.jpg',
      },
    ]);
    assert.match(split.body, /## The bike/);
    assert.doesNotMatch(split.body, /s5-reef-blue-wide/);
  });

  it('reads a title of wide the same way', () => {
    const image = imageBlock('![Cockpit](/stories/s5-reef-blue-wide.jpg "wide")');
    assert.equal(image.wide, true);
    assert.equal(image.alt, 'Cockpit');
  });
});

describe('planRidePhotos', () => {
  it('keeps the first photo at the top and weaves the rest', () => {
    const plan = planRidePhotos(
      ['/stories/cover.jpg', '/stories/a.jpg', '/stories/b.jpg'],
      'One.\n\nTwo.\n\nThree.',
      '/stories/cover.jpg',
    );
    assert.equal(plan.hero, '/stories/cover.jpg');
    assert.deepEqual(plan.inside, ['/stories/a.jpg', '/stories/b.jpg']);
    assert.match(plan.wovenBody, /One\./);
    assert.ok(plan.wovenBody.indexOf('One.') < plan.wovenBody.indexOf('/stories/a.jpg'));
    assert.doesNotMatch(plan.wovenBody, /cover\.jpg/);
  });

  it('does not repeat a photo that is already in the story', () => {
    const plan = planRidePhotos(
      ['/stories/cover.jpg', '/stories/a.jpg'],
      'Hello\n\n![](/stories/a.jpg)\n\nBye',
      '/stories/cover.jpg',
    );
    assert.equal(plan.hero, '/stories/cover.jpg');
    assert.deepEqual(plan.inside, []);
    assert.equal(plan.wovenBody, 'Hello\n\n![](/stories/a.jpg)\n\nBye');
  });

  it('puts the first photo in the story when it is written there', () => {
    const plan = planRidePhotos(
      ['/stories/cover.jpg'],
      'Hello\n\n![](/stories/cover.jpg)',
      '/stories/cover.jpg',
    );
    assert.equal(plan.hero, '');
    assert.deepEqual(plan.inside, []);
  });
});
