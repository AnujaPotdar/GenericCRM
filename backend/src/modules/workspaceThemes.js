const workspaceThemeIds = new Set(['ember', 'mocha', 'sky', 'citrus', 'custom']);

export function isWorkspaceThemeId(themeId) {
  return typeof themeId === 'string' && workspaceThemeIds.has(themeId);
}
