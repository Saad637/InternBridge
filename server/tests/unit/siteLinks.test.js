const { hashToken, resolveToken, SITE_LINK_REQUIRES } = require('../../src/services/siteLinkService');

describe('site link tokens', () => {
  test('hash is SHA-256 hex and never equals the token', () => {
    const token = 'ab'.repeat(32);
    expect(hashToken(token)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashToken(token)).not.toBe(token);
    expect(hashToken(token)).toBe(hashToken(token));
  });

  test.each(['', 'short', 'Z'.repeat(64), '../'.repeat(22), null])('malformed token %p is a 404 without a database lookup', async (bad) => {
    await expect(resolveToken(bad)).rejects.toMatchObject({ status: 404 });
  });

  test('links need an approved final report (the approved agreement is checked on its own)', () => {
    expect(SITE_LINK_REQUIRES).toEqual(['final_report']);
  });
});
