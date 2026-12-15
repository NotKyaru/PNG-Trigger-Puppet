import { describe, expect, it } from 'vitest';
import { keyName } from './keys';

describe('key names', () => {
  it('names the keys people bind', () => {
    expect([1, 32, 37, 46, 65, 57, 96, 105, 106, 112, 135, 186, 220, 222].map(keyName))
      .toEqual(['Left click', 'Space', '←', 'Delete', 'A', '9', 'Num 0', 'Num 9', 'Num *', 'F1', 'F24', ';', '\\', "'"]);
  });

  it('falls back to the code for anything else', () => {
    expect(keyName(255)).toBe('Key 255');
  });
});
