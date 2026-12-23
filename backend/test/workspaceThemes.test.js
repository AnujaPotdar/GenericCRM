import assert from 'node:assert/strict';
import test from 'node:test';
import { isWorkspaceThemeId } from '../src/modules/workspaceThemes.js';

test('workspace branding accepts the available presets and custom colors', () => {
  for (const themeId of ['ember', 'mocha', 'sky', 'citrus', 'custom']) {
    assert.equal(isWorkspaceThemeId(themeId), true);
  }
  assert.equal(isWorkspaceThemeId('indigo'), false);
  assert.equal(isWorkspaceThemeId(undefined), false);
});
