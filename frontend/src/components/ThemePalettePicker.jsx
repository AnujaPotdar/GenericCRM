import { workspaceThemePalettes } from './workspaceThemes';

export default function ThemePalettePicker({ branding, onChange }) {
  return (
    <div className="theme-palette-grid" aria-label="Choose a color theme">
      {workspaceThemePalettes.map((palette) => {
        const selected = branding.themeId === palette.id
          || (!branding.themeId
            && branding.primaryColor === palette.primaryColor
            && branding.secondaryColor === palette.secondaryColor);
        return (
          <button
            type="button"
            className={selected ? 'theme-palette selected' : 'theme-palette'}
            key={palette.name}
            aria-pressed={selected}
            style={{ '--palette-accent': palette.primaryColor }}
            onClick={() => onChange({
              ...branding,
              themeId: palette.id,
              primaryColor: palette.primaryColor,
              secondaryColor: palette.secondaryColor
            })}
          >
            <span className="theme-swatches" aria-hidden="true">
              {palette.swatches.map((color) => <i key={color} style={{ backgroundColor: color }} />)}
            </span>
            <span>{palette.name}</span>
          </button>
        );
      })}
    </div>
  );
}
