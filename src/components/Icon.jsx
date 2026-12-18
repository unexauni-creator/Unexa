// Unexa's own icon set (src/assets/icons). Each icon is drawn in currentColor, so it takes the text
// colour of wherever it sits; size it with `size` or with CSS on the className.
//   <Icon name="home" />   <Icon name="save-fill" size={18} className="..." />
const files = import.meta.glob("../assets/icons/*.svg", { eager: true, query: "?raw", import: "default" });
const ICONS = Object.fromEntries(
  Object.entries(files).map(([path, svg]) => [
    path.split("/").pop().replace(".svg", ""),
    svg.replace(/\swidth="\d+"\s+height="\d+"/, ' width="100%" height="100%"').replace("<svg ", '<svg aria-hidden="true" focusable="false" '),
  ]),
);

export const ICON_NAMES = Object.keys(ICONS);

export default function Icon({ name, size = 20, className = "", style, title }) {
  const svg = ICONS[name];
  if (!svg) return null;
  return (
    <span
      className={`ui-icon ${className}`}
      style={{ width: size, height: size, ...style }}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
