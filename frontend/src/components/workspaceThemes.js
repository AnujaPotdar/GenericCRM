export const workspaceThemePalettes = [
  {
    id: 'ember',
    name: 'Crimson & Graphite',
    primaryColor: '#ef4145',
    secondaryColor: '#a5a5a0',
    swatches: ['#171717', '#ef4145', '#a5a5a0', '#242424'],
    variables: {
      '--sidebar-bg': '#171717',
      '--sidebar-active': 'rgba(255,255,255,.14)',
      '--accent': '#ef4145',
      '--workspace-dashboard-blue': '#ef4145',
      '--workspace-dashboard-cyan': '#92938f',
      '--workspace-dashboard-teal': '#282828',
      '--workspace-dashboard-green': '#ef4145',
      '--workspace-dashboard-coral': '#ef4145',
      '--workspace-dashboard-amber': '#a5a5a0',
      '--workspace-dashboard-track': '#e8e8e5',
      '--workspace-icon-blue-bg': '#ffe3e4',
      '--workspace-icon-cyan-bg': '#eeeeeb',
      '--workspace-icon-amber-bg': '#e9e9e6',
      '--workspace-icon-coral-bg': '#dededb',
      '--workspace-highlight-blue-text': '#ffffff',
      '--workspace-highlight-cyan-text': '#ffffff',
      '--workspace-highlight-teal-text': '#ffffff',
      '--workspace-highlight-button-bg': 'rgba(255,255,255,.2)',
      '--workspace-highlight-button-text': '#ffffff'
    }
  },
  {
    id: 'mocha',
    name: 'Mocha & Lavender',
    primaryColor: '#82513f',
    secondaryColor: '#a8adff',
    swatches: ['#151827', '#82513f', '#a8adff', '#d98c73'],
    variables: {
      '--sidebar-bg': '#151827',
      '--sidebar-active': '#744434',
      '--accent': '#d58a6e',
      '--workspace-dashboard-blue': '#82513f',
      '--workspace-dashboard-cyan': '#a8adff',
      '--workspace-dashboard-teal': '#161b2b',
      '--workspace-dashboard-green': '#82513f',
      '--workspace-dashboard-coral': '#8d4e3e',
      '--workspace-dashboard-amber': '#d98c73',
      '--workspace-dashboard-track': '#eeece9',
      '--workspace-icon-blue-bg': '#f3e5e0',
      '--workspace-icon-cyan-bg': '#ececff',
      '--workspace-icon-amber-bg': '#f7e9e1',
      '--workspace-icon-coral-bg': '#eee8e2',
      '--workspace-highlight-blue-text': '#ffffff',
      '--workspace-highlight-cyan-text': '#171827',
      '--workspace-highlight-teal-text': '#ffffff',
      '--workspace-highlight-button-bg': '#151827',
      '--workspace-highlight-button-text': '#ffffff'
    }
  },
  {
    id: 'sky',
    name: 'Sky & Lemon',
    primaryColor: '#a9bbff',
    secondaryColor: '#a7e2ea',
    swatches: ['#171717', '#a9bbff', '#a7e2ea', '#f4d778'],
    variables: {
      '--sidebar-bg': '#171717',
      '--sidebar-active': '#a9bbff',
      '--accent': '#a9bbff',
      '--workspace-dashboard-blue': '#a9bbff',
      '--workspace-dashboard-cyan': '#a7e2ea',
      '--workspace-dashboard-teal': '#f4d778',
      '--workspace-dashboard-green': '#7789d7',
      '--workspace-dashboard-coral': '#a9bbff',
      '--workspace-dashboard-amber': '#f4d778',
      '--workspace-dashboard-track': '#edf0f5',
      '--workspace-icon-blue-bg': '#e8edff',
      '--workspace-icon-cyan-bg': '#e2f7fa',
      '--workspace-icon-amber-bg': '#fff4cf',
      '--workspace-icon-coral-bg': '#e8edff',
      '--workspace-highlight-blue-text': '#171827',
      '--workspace-highlight-cyan-text': '#171827',
      '--workspace-highlight-teal-text': '#171827',
      '--workspace-highlight-button-bg': '#171827',
      '--workspace-highlight-button-text': '#ffffff'
    }
  },
  {
    id: 'citrus',
    name: 'Citrus & Slate',
    primaryColor: '#ff782d',
    secondaryColor: '#ffc943',
    swatches: ['#15231f', '#ff782d', '#626d82', '#ffc943'],
    variables: {
      '--sidebar-bg': '#15231f',
      '--sidebar-active': '#ff782d',
      '--accent': '#ff9a42',
      '--workspace-dashboard-blue': '#ff782d',
      '--workspace-dashboard-cyan': '#626d82',
      '--workspace-dashboard-teal': '#ffc943',
      '--workspace-dashboard-green': '#ff782d',
      '--workspace-dashboard-coral': '#ff782d',
      '--workspace-dashboard-amber': '#ffc943',
      '--workspace-dashboard-track': '#ededea',
      '--workspace-icon-blue-bg': '#fff0e5',
      '--workspace-icon-cyan-bg': '#e8eaf0',
      '--workspace-icon-amber-bg': '#fff4d3',
      '--workspace-icon-coral-bg': '#fff0e5',
      '--workspace-highlight-blue-text': '#ffffff',
      '--workspace-highlight-cyan-text': '#ffffff',
      '--workspace-highlight-teal-text': '#171827',
      '--workspace-highlight-button-bg': '#171827',
      '--workspace-highlight-button-text': '#ffffff'
    }
  }
];

const workspaceBrandingCache = new Map();
const workspaceBrandingStorageKey = (tenantId) => `genericcrm_workspace_branding_${tenantId}`;

export function getCachedWorkspaceBranding(tenantId) {
  const cached = workspaceBrandingCache.get(tenantId);
  if (cached) return cached;

  const storageKey = workspaceBrandingStorageKey(tenantId);
  const serialized = sessionStorage.getItem(storageKey);
  if (!serialized) return null;
  try {
    const branding = JSON.parse(serialized);
    if (!branding || typeof branding !== 'object' || Array.isArray(branding)) {
      throw new Error('Invalid cached workspace branding.');
    }
    workspaceBrandingCache.set(tenantId, branding);
    return branding;
  } catch {
    sessionStorage.removeItem(storageKey);
    return null;
  }
}

export function cacheWorkspaceBranding(tenantId, branding) {
  if (branding) {
    workspaceBrandingCache.set(tenantId, branding);
    sessionStorage.setItem(workspaceBrandingStorageKey(tenantId), JSON.stringify(branding));
  } else {
    workspaceBrandingCache.delete(tenantId);
    sessionStorage.removeItem(workspaceBrandingStorageKey(tenantId));
  }
}

export function getWorkspaceTheme(themeId) {
  return workspaceThemePalettes.find((theme) => theme.id === themeId) || workspaceThemePalettes[0];
}

export function getWorkspaceThemeStyle(themeId, branding = {}) {
  const theme = getWorkspaceTheme(themeId);
  const primaryColor = branding.primaryColor || theme.primaryColor;
  const secondaryColor = branding.secondaryColor || theme.secondaryColor;

  if (themeId === 'custom') {
    return {
      ...workspaceThemePalettes[0].variables,
      '--brand-primary': primaryColor,
      '--brand-secondary': secondaryColor,
      '--accent': primaryColor,
      '--workspace-dashboard-blue': primaryColor,
      '--workspace-dashboard-cyan': secondaryColor,
      '--workspace-dashboard-teal': secondaryColor,
      '--workspace-dashboard-green': primaryColor,
      '--workspace-dashboard-coral': primaryColor,
      '--workspace-dashboard-amber': secondaryColor
    };
  }

  return {
    ...theme.variables,
    '--brand-primary': primaryColor,
    '--brand-secondary': secondaryColor
  };
}
