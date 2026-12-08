// scripts/check-licenses.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateLicenseList } from './check-licenses.mjs';

describe('validateLicenseList', () => {
  it('allows AGPL-compatible licenses and rejects proprietary/SSPL', () => {
    const ok = validateLicenseList([
      { name: 'fastify', license: 'MIT' },
      { name: 'livekit-server-sdk', license: 'Apache-2.0' },
      { name: 'yjs', license: 'MIT' },
      { name: 'argparse', license: 'Python-2.0' },
      { name: '@csstools/color-helpers', license: 'MIT-0' },
      { name: 'caniuse-lite', license: 'CC-BY-4.0' },
      { name: 'dompurify', license: '(MPL-2.0 OR Apache-2.0)' },
      { name: 'pako', license: '(MIT AND Zlib)' },
      { name: 'khroma', license: 'Unknown' },
      { name: '@sesamecare-oss/redlock', license: 'UNLICENSED' },
      { name: '@img/sharp-libvips-darwin-arm64', license: 'LGPL-3.0-or-later' },
    ]);
    assert.equal(ok.violations.length, 0);

    const bad = validateLicenseList([
      { name: 'tldraw', license: 'SEE LICENSE IN LICENSE.md' },
      { name: 'bad-pkg', license: 'SSPL-1.0' },
    ]);
    assert.equal(bad.violations.length, 2);
  });
});
